import {hasIeCostPrecision,ieCostMultiply,ieCostSum} from './ie-quote-calculation';
import type {IeCatalog} from './ie-quotes';

type MaterialUsage={code:string;unit:string;usage:number|null};
export type SupplierPriceContext=MaterialUsage&{
 customerAccountId:string;date:string;name:string;specification:string;quantity:number|null;
 lines?:readonly MaterialUsage[];
};
export type SupplierPriceMatch={
 item:IeCatalog;status:string;netPrice:number|null;factor:number|null;recommended:boolean;
};

export function isSupplierOffer(c:Pick<IeCatalog,'materialCode'|'customerAccountId'|'supplierCode'|
 'minimumQuantity'|'expiresAt'|'hold'|'exchangeRateCnyPerUnit'>){
 return !!(c.materialCode?.trim()||c.customerAccountId?.trim()||c.supplierCode?.trim()||c.minimumQuantity||
  c.expiresAt?.trim()||c.hold||c.exchangeRateCnyPerUnit);
}

const key=(s:string|undefined)=>s?.normalize('NFKC').trim().toUpperCase()??'';
export const normalizeOfferCode=(code:string|undefined)=>key(code).replace(/\s+/g,'').replace(/[－—‐‑]/g,'-').replace(/^([A-Z]+)-(?=\d)/,'$1');
const root=(code:string)=>code.replace(/-[LR]$/,'');

export function offerState(item:Pick<IeCatalog,'active'|'effectiveDate'|'expiresAt'|'hold'>,date:string):string{
 if(!item.active)return '已停用';
 if(!date||!item.effectiveDate)return '待核实';
 if(item.effectiveDate>date)return '未生效';
 if(item.expiresAt&&item.expiresAt<date)return '已过期';
 return item.hold?'待核实':'启用';
}

type OfferVersion=Pick<IeCatalog,'category'|'active'|'effectiveDate'|'expiresAt'|'hold'|'supplier'|'supplierCode'|
 'materialCode'|'unit'|'specification'|'customerAccountId'|'minimumQuantity'>&{id?:string};

function offerKey(item:OfferVersion){
 const code=normalizeOfferCode(item.materialCode);
 const supplier=item.supplierCode?'#'+key(item.supplierCode):'@'+key(item.supplier);
 // 旧目录没有物料编码或供应商时，不能把不同的材料合并为一条历史。
 if(item.category!=='material'||!code||supplier.length===1)return null;
 return JSON.stringify([supplier,code,key(item.specification),key(item.unit),item.customerAccountId||'',item.minimumQuantity??0]);
}

export function offerStates(items:readonly OfferVersion[],date:string):Map<string,string>{
 const states=new Map<string,string>();
 const latest=new Map<string,OfferVersion>();
 for(const item of items){
  if(!item.id)continue;
  const state=offerState(item,date);
  states.set(item.id,state);
  if(!date||!item.active||!item.effectiveDate||item.effectiveDate>date)continue;
  const group=offerKey(item);
  if(!group)continue;
  // 已过期或待核实的新价仍取代旧价，避免回退到供应商早期报价。
  const previous=latest.get(group);
  const newer=!previous||item.effectiveDate>previous.effectiveDate;
  if(newer)latest.set(group,item);
  const old=newer?previous:item;
  if(old?.id&&states.get(old.id)!=='已过期')states.set(old.id,'历史价');
 }
 return states;
}

function conversion(from:string,to:string){
 if(!from)return null;
 if(!to||from===to)return 1;
 const pairs=['付','对','副'],pieces=['个','粒'];
 if(pairs.includes(from)){
  if(pairs.includes(to))return 1;
  if(pieces.includes(to)||to==='支'||to==='件')return 0.5;
 }
 return pieces.includes(from)&&pieces.includes(to)?1:null;
}

function orderQuantity(ctx:SupplierPriceContext,code:string,unit:string,factor:number){
 if(!ctx.quantity||ctx.quantity<0||!Number.isSafeInteger(ctx.quantity)||!unit||
    ctx.usage===null||ctx.usage<0||!hasIeCostPrecision(ctx.usage))return null;
 const combineSides=factor===0.5&&code!==root(code);
 const usages:number[]=[];
 if(code)for(const line of ctx.lines??[]){
  const other=normalizeOfferCode(line.code);
  if(key(line.unit)!==unit||(combineSides?root(other)!==root(code):other!==code))continue;
  if(line.usage===null||line.usage<0||!hasIeCostPrecision(line.usage))return null;
  usages.push(line.usage);
 }
 const usage=usages.length?ieCostSum(usages):ctx.usage;
 // 单耗最多六位，按对折半时保留第七位后再比较起订量。
 return ieCostMultiply([usage,ctx.quantity,factor],7);
}

export function convertedPrice(item:Pick<IeCatalog,'basePrice'|'currency'|'exchangeRateCnyPerUnit'|'taxBasis'|'taxRate'>,factor:number):number|string{
 const price=item.basePrice;
 if(!Number.isFinite(price)||price<0||!hasIeCostPrecision(price))return '未报价';
 const fx=!item.currency||item.currency==='CNY'?1:item.exchangeRateCnyPerUnit;
 if(!fx||fx<=0||!hasIeCostPrecision(fx))return '汇率待核实';
 const tax=item.taxBasis==='inclusive'?item.taxRate:0;
 if(tax===undefined||!Number.isFinite(tax)||tax<0||tax>1||!hasIeCostPrecision(tax))return '税率待核实';
 // 统一换算到人民币未税价，换汇、折算单位和扣税后仅取一次六位小数。
 const micro=(n:number)=>BigInt(Math.round(n*1e6));
 const numerator=micro(price)*micro(fx);
 const divisor=micro(1+tax)*BigInt(factor===0.5?2:1);
 const net=Number((numerator+divisor/BigInt(2))/divisor)/1e6;
 return net>1e8||net===0&&price>0?'单价待核实':net;
}

export function lookupSupplierPrices(catalog:readonly IeCatalog[],context:SupplierPriceContext):SupplierPriceMatch[]{
 const code=normalizeOfferCode(context.code),name=key(context.name),spec=key(context.specification),unit=key(context.unit);
 const candidates=catalog.filter(item=>{
  if(item.category!=='material'||item.customerAccountId&&item.customerAccountId!==context.customerAccountId)return false;
  if(!code)return true;
  const materialCode=normalizeOfferCode(item.materialCode);
  return !!materialCode&&(materialCode===code||materialCode===root(code));
 });
 const states=offerStates(candidates,context.date);
 const matches=code||!name?candidates:candidates.filter(item=>key(item.name).includes(name));
 const quantities=new Map<number,number|null>();
 const results=matches.map((item):SupplierPriceMatch=>{
  const state=states.get(item.id)??'待核实';
  const factor=conversion(key(item.unit),unit);
  const blocked=(status:string)=>({item,status,netPrice:null,factor,recommended:false});
  if(state!=='启用')return blocked(state);
  if(spec&&spec!==key(item.specification))return blocked('规格不符');
  if(factor===null)return blocked('单位待核实');
  if(item.minimumQuantity){
   if(!quantities.has(factor))quantities.set(factor,orderQuantity(context,code,unit,factor));
   const quantity=quantities.get(factor);
   if(quantity==null||!Number.isFinite(quantity))return blocked('数量待核实');
   if(quantity<item.minimumQuantity)return blocked('未达起订量');
  }
  const netPrice=convertedPrice(item,factor);
  if(typeof netPrice==='string')return blocked(netPrice);
  return {item,status:'可用',netPrice,factor,recommended:false};
 });
 results.sort((a,b)=>(a.netPrice??Infinity)-(b.netPrice??Infinity));
 if(!code||!unit)return results;
 let options=results.filter(row=>row.netPrice!==null);
 if(options.some(row=>row.item.customerAccountId))options=options.filter(row=>row.item.customerAccountId);
 const exact=options.filter(row=>normalizeOfferCode(row.item.materialCode)===code);
 if(exact.length)options=exact;
 // 供应商原版先选客户专价、再选完整编码；同规格批量取价采用适用的最高未税价。
 if(new Set(options.map(row=>key(row.item.specification))).size===1)options[options.length-1].recommended=true;
 return results;
}
