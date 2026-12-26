import {z} from 'zod';
import {today} from './business-date';
import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {all,recordOfKind,type CustomerAccount,type Member,type State} from './domain';
import {canFillIeQuote,canReadIeAccount} from './ie-quote-access';
import {visibleProspects} from './ie-desk-customers';
import {ieCatalogIsCnyExclusive,isSupplierOffer} from './ie-price-catalog';
import {lookupSupplierPrices,normalizeOfferCode,type SupplierPriceContext,type SupplierPriceMatch} from './ie-supplier-lookup';
import type {IeCatalog,IeQuoteFields,IeQuoteLine} from './ie-quotes';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';
import {AppError,json} from './store';

const text=(limit:number)=>z.string().trim().max(limit);
const row=z.object({
 code:text(240),name:text(500),specification:text(1000),unit:text(40),usage:z.number().nonnegative().max(1e9).nullable()
}).strict();
const requestSchema=z.object({
 customerAccountId:text(120).min(1),quantity:z.number().int().positive().max(1e9).nullable(),
 lines:z.array(row).min(1).max(1000),index:z.number().int().nonnegative().optional(),
 targets:z.array(z.number().int().nonnegative()).min(1).max(1000).optional()
}).strict();

export function requirePriceCustomer(req:Request,s:State,m:Member,id:string){
 const team=requireBusinessTeamScope(req,s,m);
 const account=recordOfKind<CustomerAccount>(s,'customer_account',id);
 if(!canFillIeQuote(s,m)||!account?.active||!canReadIeAccount(s,m,account)||!filterBusinessTeamRows(s,[account],team).length)
  throw new AppError('客户不在当前报价授权范围内。',403);
}

const materialOffers=(s:State)=>(all(s,'ie_quote_catalog') as IeCatalog[]).filter(c=>c.category==='material');
function priceSource(c:IeCatalog){
 if(!isSupplierOffer(c))return c.priceSource;
 return [c.supplier,c.materialCode,c.effectiveDate,'v'+c.version,c.priceSource].filter(Boolean).join(' · ').slice(0,1000);
}

function matches(catalog:IeCatalog[],ctx:SupplierPriceContext){
 const result=lookupSupplierPrices(catalog,ctx);
 // 旧目录引用按保存时的原基价、原单位校验，不能把折算后的值冒充旧版基价。
 for(const match of result){
  if(match.netPrice===null||isSupplierOffer(match.item))continue;
  const status=!ieCatalogIsCnyExclusive(match.item)?'需核对未税价':
   ctx.unit&&ctx.unit!==match.item.unit?'单位不符':'';
  if(status){match.netPrice=null;match.status=status;}
 }
 return result;
}

function publicMatch({item:c,netPrice,status,recommended,factor}:SupplierPriceMatch,index:number,code:string){
 return {
  index,id:c.id,version:c.version,code:code||c.materialCode||'',materialCode:c.materialCode||'',name:c.name,
  specification:c.specification,unit:c.unit,supplier:c.supplier||'',supplierCode:c.supplierCode||'',
  exclusive:!!c.customerAccountId,minimumQuantity:c.minimumQuantity??null,effectiveDate:c.effectiveDate,expiresAt:c.expiresAt||'',
  priceSource:priceSource(c),basePrice:c.basePrice,currency:c.currency||'CNY',taxBasis:c.taxBasis||'exclusive',
  taxRate:c.taxRate??null,exchangeRateCnyPerUnit:c.exchangeRateCnyPerUnit??null,netPrice,status,recommended,factor
 };
}
export type SupplierOfferChoice=ReturnType<typeof publicMatch>;

export function supplierPriceLookup(req:Request,s:State,m:Member,body:unknown){
 if(!canFillIeQuote(s,m))throw new AppError('当前账号无权取用供应商价格。',403);
 const parsed=requestSchema.safeParse(body);
 if(!parsed.success)throw new AppError('请核对客户、数量和材料信息。');
 const {customerAccountId,quantity,lines,index,targets}=parsed.data;
 if(recordOfKind(s,'ie_quote_prospect',customerAccountId)){
  if(!visibleProspects(s,m,requireBusinessTeamScope(req,s,m)).has(customerAccountId))
   throw new AppError('客户不在当前报价授权范围内。',403);
 }else requirePriceCustomer(req,s,m,customerAccountId);
 const selected=index===undefined?targets:[index];
 if(!selected||targets&&index!==undefined||new Set(selected).size!==selected.length||selected.some(i=>i>=lines.length))
  throw new AppError('请指定有效的材料行。');
 const date=today(),catalog=materialOffers(s);
 const items:SupplierOfferChoice[]=[];
 for(const i of selected){
  const material=lines[i];
  if(index===undefined&&!material.code)continue;
  const result=matches(catalog,{...material,lines,customerAccountId,quantity,date});
  for(const candidate of result){
   if(index!==undefined||candidate.recommended)items.push(publicMatch(candidate,i,material.code));
  }
 }
 const response=json({items,date});
 response.headers.set('Cache-Control','no-store');
 response.headers.set('Vary',businessTeamHeader);
 return response;
}

// 已保存的单价沿用当时的目录版本。新选价按当前有效目录复核，不能伪造未税价或跨客户引用。
function verifyPrice(catalog:IeCatalog[],ctx:SupplierPriceContext,ref:{id:string;version:number;priceSource:string},price:number|null,pinned?:IeCatalog){
 const candidate=matches(pinned?[pinned]:catalog,ctx)
  .find(v=>v.item.id===ref.id&&v.item.version===ref.version);
 if(!candidate||candidate.netPrice===null||candidate.netPrice!==price||priceSource(candidate.item)!==ref.priceSource)
  throw new AppError('供应商价格或适用条件已变化，请重新速查选价，或改为手填单价。');
 return candidate.item;
}

export function engineeringPriceCheck(s:State,fields:IeQuoteFields,before:IeQuoteFields|null){
 const catalog=materialOffers(s),date=today();
 const previous=new Map(before?.lines.map(l=>[l.id,new Map(l.materials.map(m=>[m.id,m]))]));
 const usage=(value:number|null)=>value??(fields.materialPricingMode==='checklist'&&fields.calculationMode!=='source-excel-v1'?1:null);
 let lastLine:IeQuoteLine|undefined,lines:SupplierPriceContext['lines'];
 return (line:IeQuoteLine,r:IeQuoteLine['materials'][number],c:IeCatalog)=>{
  const prior=previous.get(line.id)?.get(r.id);
  if(lastLine!==line){
   lastLine=line;
   lines=line.materials.filter(item=>!item.notApplicable).map(item=>({code:item.materialCode||'',unit:item.unit,usage:usage(item.usage)}));
  }
  const ctx:SupplierPriceContext={
   customerAccountId:fields.customerAccountId,date,quantity:line.quantityMin,
   code:r.materialCode||'',name:r.name,unit:r.unit,usage:usage(r.usage),specification:r.specification,
   lines
  };
  if(c.name!==r.name||c.specification!==r.specification||!r.unit||c.materialCode&&!ctx.code)
   throw new AppError('材料与所选供应商价格不符，请重新选价。');
  const pinned=prior?.catalogId===c.id&&prior.catalogVersion===c.version&&prior.unit===r.unit
   &&normalizeOfferCode(prior.materialCode||'')===normalizeOfferCode(ctx.code)?c:undefined;
  verifyPrice(catalog,ctx,{id:c.id,version:c.version,priceSource:r.priceSource},r.basePrice,pinned);
 };
}

export function verifySourcePrices(s:State,source:IeQuoteSource,input:IeSourceInput,previous?:IeSourceInput){
 if(!input.materialEdits.some(edit=>edit.offer))return;
 const catalog=materialOffers(s),date=today(),originals=new Map(previous?.materialEdits.map(edit=>[edit.id,edit.offer]));
 const changes=new Map(input.materialEdits.map(edit=>[edit.id,edit]));
 const units=new Map(input.units.map(change=>[change.id,change.unit]));
 const lines=source.materials.map(m=>{
  const edit=changes.get(m.id);
  return {code:edit?.offer?.code||m.materialCode||'',unit:units.get(m.id)??(m.unitStatus==='confirmed'?m.unit:''),
   usage:edit?.usage===undefined?m.usage:edit.usage};
 });
 const snapshots=new Map<string,IeCatalog>();
 for(const revision of all(s,'ie_quote_catalog_revision')){
  const key=JSON.stringify([revision.catalogId,revision.version]);
  snapshots.set(key,revision.snapshot as IeCatalog);
 }
 source.materials.forEach((m,i)=>{
  const edit=changes.get(m.id),offer=edit?.offer;
  if(!offer)return;
  if(!lines[i].unit||m.materialCode&&normalizeOfferCode(m.materialCode)!==normalizeOfferCode(offer.code))
   throw new AppError('请核对材料编码并确认采购计价单位。');
  const old=originals.get(m.id);
  const pinned=old?.id===offer.id&&old.version===offer.version?snapshots.get(JSON.stringify([offer.id,offer.version])):undefined;
  verifyPrice(catalog,{...lines[i],lines,date,customerAccountId:source.customerAccountId,quantity:input.quantity,
   name:'',specification:m.specification},offer,edit.basePrice??null,pinned);
 });
}
