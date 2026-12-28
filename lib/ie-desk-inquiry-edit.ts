import {codeKey} from './ie-desk-dxf';
import {clientId} from './client-id';
import {certainUnit,type DeskStandard} from './ie-desk-catalog';
import {defaultBomLineLoss,deskLinePrice,routeFor,type DeskBom,type DeskMaterial} from './ie-desk-materials';
import {bomKey,type BomRouting} from './ie-production-bom';
import {hasIeCostPrecision} from './ie-quote-calculation';
import type {IeSourceInput} from './ie-quote-source';
import {materialPriceChoices,rfqCanAsk} from './ie-source-rfq';

export type InquiryFields=Partial<Pick<DeskMaterial,'name'|'materialCode'|'abbr'|'specification'|'unit'|'usage'|'basePrice'|'lossPercent'> &
 Pick<BomRouting,'slot'|'supply'>>;
export type InquiryMode='buy'|'inquiry';
type LegacyMaterials=readonly Pick<DeskMaterial,'id'|'basePrice'>[];

export function keepLegacyPrice(row:DeskMaterial,legacyMaterials?:LegacyMaterials):boolean{
 return row.basePrice!=null&&row.priceBasis===undefined&&row.bidA==null&&row.bidB==null&&row.pick===undefined&&
  !!legacyMaterials?.some(item=>item.id===row.id&&item.basePrice!=null);
}

export function inquiryLineLock(input:IeSourceInput,id:string){
 if(input.rfq?.sheets.some(sheet=>sheet.items.some(item=>item.id===id)))return '该行已有供应商回价，请先撤回相关回价。';
 if(input.materialEdits.some(edit=>edit.id===id&&edit.offer))return '该行已采用配件报价库单价，请先在 IE 材料明细中取消取价。';
 return '';
}

export function inquiryDefaults(standard:DeskStandard):InquiryFields{
 return {name:standard.name,materialCode:standard.code??'',abbr:standard.abbr,unit:certainUnit(standard.unit),slot:standard.slot};
}

export function standardPrice(standard:DeskStandard|undefined,unit:string,code:string):number|null{
 if(standard?.fixedPrice==null||!unit||bomKey(certainUnit(standard.unit))!==bomKey(unit))return null;
 if(standard.code&&codeKey(standard.code)!==codeKey(code))return null;
 return standard.fixedPrice;
}

export function setStandardPrice(row:DeskMaterial,standard:DeskStandard|undefined){
 const price=standardPrice(standard,row.unit,row.materialCode??'');
 if(price!==null){
  row.basePrice=price;row.priceBasis='standard';
 }else if(row.priceBasis==='standard'){
  row.basePrice=null;delete row.priceBasis;
 }
}

export function newInquiryLine(id:string,standard?:DeskStandard){
 const unit=certainUnit(standard?.unit??'');
 const row:DeskMaterial={id,name:standard?.name??'',materialCode:standard?.code??'',abbr:standard?.abbr??'',
  specification:'',usage:1,basePrice:null,coefficient:1,lossPercent:defaultBomLineLoss,unit,unitStatus:unit?'confirmed':'unknown',candidateUnit:'',alternateUnit:''};
 setStandardPrice(row,standard);
 const route=routeFor(row);
 route.slot=standard?.slot||route.slot;
 route.launch=standard?.launch??'';
 return {row,route};
}

export function inquiryStandardAllowed(item:DeskStandard){
 const {row,route}=newInquiryLine('',item);
 return rfqCanAsk(row)&&route.supply==='外购'&&route.slot!=='semi';
}

export function addInquiryStandards(bom:DeskBom,items:DeskStandard[],mode:InquiryMode='buy'){
 const names=new Set(bom.rows.map(row=>bomKey(row.name)));
 const codes=new Set(bom.rows.map(row=>bomKey(row.materialCode??'')).filter(Boolean));
 const rows=bom.rows.slice(),routes=bom.routes.slice();
 for(const item of items){
  const code=bomKey(item.code??''),name=bomKey(item.name);
  if(codes.has(code)||names.has(name))continue;
  if(mode==='inquiry'&&!inquiryStandardAllowed(item))throw Error('仅外购配件可加入询价清单。');
  const {row,route}=newInquiryLine('part-'+clientId(),item);
  rows.push(row);routes.push(route);names.add(name);
  if(code)codes.add(code);
 }
 if(rows.length===bom.rows.length)throw Error('所选配件已在当前 BOM 中，请在原行修改用量。');
 if(rows.length>1000)throw Error('每份报价最多 1000 行，请减少选择。');
 return {...bom,rows,routes};
}

export function editInquiryLine(input:IeSourceInput,bom:DeskBom,id:string,fields:InquiryFields,standards:DeskStandard[],
 mode:InquiryMode='buy',legacyMaterials?:LegacyMaterials):Partial<IeSourceInput>{
 const index=bom.rows.findIndex(m=>m.id===id);
 const old=bom.rows[index],previous=bom.routes[index];
 if(!old&&bom.rows.length>=1000)throw Error('每份报价最多 1000 行。');
 const name=(fields.name??old?.name??'').trim();
 if(!name)throw Error('请填写物料名称。');
 const standard=(!old||name!==old.name)?standards.find(item=>bomKey(item.name)===bomKey(name)):undefined;
 const data=standard?{...inquiryDefaults(standard),...fields}:fields;
 const change=input.units.find(row=>row.id===id);
 const oldUnit=change?.unit??(old?.unitStatus==='confirmed'?old.unit:'');
 const unit=data.unit?.trim()??oldUnit;
 const materialCode=(data.materialCode??old?.materialCode??'').trim();
 const specification=(data.specification??old?.specification??'').trim();
 const abbr=(data.abbr??old?.abbr??'').trim();
 if(name.length>500||specification.length>500||abbr.length>40||unit.length>40||materialCode.length>240)
  throw Error('名称或规格最多 500 字，编码 240 字，简称和单位 40 字。');
 const edit=input.materialEdits.find(row=>row.id===id);
 const usage=data.usage!==undefined?data.usage:edit?.usage!==undefined?edit.usage:old?old.usage:1;
 if(usage!==null&&(!Number.isFinite(usage)||usage<0||usage>1e9||!hasIeCostPrecision(usage)))
  throw Error('用量应为非负数，最多保留 6 位小数。');
 const row:DeskMaterial={...(old??newInquiryLine(id).row),name,materialCode,specification,abbr,usage};
 if(fields.lossPercent!==undefined){
  const loss=fields.lossPercent;
  if(loss!==null&&(!Number.isFinite(loss)||loss<0||loss>1e9||!hasIeCostPrecision(loss)))
   throw Error('损耗比应为非负百分数，最多保留 6 位小数。');
  row.lossPercent=loss;
 }
 const unitChanged=!old||oldUnit!==unit;
 if(unitChanged){
  row.unit=unit;row.unitStatus=unit?'confirmed':'unknown';row.candidateUnit='';row.alternateUnit='';
 }
 const renamed=!!old&&bomKey(old.name)!==bomKey(name);
 const replaced=renamed&&!keepLegacyPrice(old,legacyMaterials);
 if(renamed)row.tool=null;
 if(replaced||!old||(old.priceBasis==='standard'||old.basePrice===null&&old.bidA==null&&old.bidB==null)&&
    (materialCode!==(old.materialCode??'')||unitChanged)){
  if(replaced){row.basePrice=null;row.bidA=null;row.bidB=null;delete row.pick;}
  setStandardPrice(row,standard??standards.find(item=>bomKey(item.name)===bomKey(name)));
 }
 const route={...(previous??routeFor(row))};
 if(unitChanged)route.unit=unit;
 if(fields.slot!==undefined)route.slot=fields.slot;
 else if(standard?.slot)route.slot=standard.slot;
 if(data.supply!==undefined)route.supply=data.supply;
 if(standard)route.launch=standard.launch;
 if(mode==='inquiry'&&(!rfqCanAsk(row)||route.supply!=='外购'||route.slot==='semi'))
  throw Error('仅外购配件可询价，其他用料请在 BOM 材料中调整。');
 if(old){
  const lock=inquiryLineLock(input,id);
  if(lock&&(name!==old.name||materialCode!==(old.materialCode??'')||specification!==old.specification||
    unitChanged||route.supply!==previous.supply||route.slot==='semi'&&previous.slot!=='semi'))throw Error(lock);
  if(input.rfq?.sheets.some(sheet=>sheet.items.some(item=>item.id===id))&&!usage)throw Error('已有回价的配件用量须大于零。');
 }
 const rows=bom.rows.slice(),routes=bom.routes.slice(),position=old?index:rows.length;
 rows[position]=row;routes[position]=route;
 const patch:Partial<IeSourceInput>={bom:{...bom,rows,routes}};
 if(change&&unitChanged)patch.units=input.units.filter(item=>item.id!==id);
 const next={...edit,id};
 if(edit?.usage!==undefined){
  row.usage=old.usage;next.usage=usage;
 }
 if(replaced){delete next.basePrice;delete next.offer;}
 if(fields.basePrice!==undefined){
  if(row.pick==='skip'&&bom.mode!=='ie')throw Error('不计入的配件不能改价，请先调整取价方式。');
  const price=fields.basePrice;
  if(price!==null&&(!Number.isFinite(price)||price<0||price>1e9||!hasIeCostPrecision(price)))
   throw Error('未税单价应为非负数，最多保留 6 位小数。');
  delete next.offer;
  if(price===null){
   const [pricing]=materialPriceChoices([row],{...input,bom:patch.bom});
   if(pricing.draft===undefined)delete next.basePrice;
   else next.basePrice=pricing.draft;
  }else if(price===row.basePrice&&deskLinePrice({...input,bom:patch.bom},row,price).picked==='standard'&&
    !input.rfq?.applied.some(item=>item.id===id))delete next.basePrice;
  else next.basePrice=price;
 }
 if(replaced||fields.basePrice!==undefined||edit?.usage!==undefined&&edit.usage!==usage){
  patch.materialEdits=input.materialEdits.filter(item=>item.id!==id);
  if(next.usage!==undefined||next.basePrice!==undefined||next.coefficient!==undefined)
   patch.materialEdits.push(next);
 }
 return patch;
}

export type PriceChange={index:number;ids:string[];price:number};

// 仅比较用户刚刚输入的单价，避免编辑数量、恢复原价或粘贴重复行时写回共享清单。
export function fixedPriceChanges(input:IeSourceInput,fields:Partial<IeSourceInput>,bom:DeskBom,standards:DeskStandard[],edited?:Set<string>){
 if(!edited?.size&&!fields.materialEdits?.length)return [];
 const prices=new Map<string,number>();
 const previous=new Map(input.materialEdits.map(item=>[item.id,item]));
 for(const {id,basePrice,offer} of fields.materialEdits??[]){
  if(basePrice==null||offer||previous.get(id)?.basePrice===basePrice)continue;
  if(input.rfq?.applied.some(a=>a.id===id&&a.price===basePrice))continue;
  prices.set(id,basePrice);
 }
 if(!prices.size&&!edited?.size)return [];
 const units=new Map((fields.units??input.units).map(change=>[change.id,change.unit]));
 const indexes=new Map(standards.map((part,index)=>[bomKey(part.name),index]));
 const changes=new Map<number,PriceChange>(),conflicts=new Set<number>();
 for(const row of bom.rows){
  const price=edited?.has(row.id)?row.basePrice:prices.get(row.id);
  if(price==null||price<0||price>1e9||!hasIeCostPrecision(price))continue;
  const index=indexes.get(bomKey(row.name));
  if(index===undefined)continue;
  const unit=units.get(row.id)??(row.unitStatus==='confirmed'?row.unit:'');
  const fixed=standardPrice(standards[index],unit,row.materialCode??'');
  if(fixed==null||fixed===price)continue;
  const prior=changes.get(index);
  if(prior&&prior.price!==price)conflicts.add(index);
  else if(prior)prior.ids.push(row.id);
  else changes.set(index,{index,ids:[row.id],price});
 }
 return [...changes.values()].filter(item=>!conflicts.has(item.index));
}

export function removeInquiryLine(input:IeSourceInput,bom:DeskBom,id:string):Partial<IeSourceInput>{
 if(input.rfq?.sheets.some(sheet=>sheet.items.some(item=>item.id===id)))throw Error(inquiryLineLock(input,id));
 const keep=(item:{id:string})=>item.id!==id;
 const patch:Partial<IeSourceInput>={
  bom:{...bom,rows:bom.rows.filter(keep),routes:bom.routes.filter(keep)},
  units:input.units.filter(keep),materialEdits:input.materialEdits.filter(keep)
 };
 if(input.rfq?.purchase?.some(item=>item.id===id))patch.rfq={...input.rfq,purchase:input.rfq.purchase.filter(keep)};
 return patch;
}
