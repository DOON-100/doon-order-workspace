import {clientId} from './client-id';
import {certainUnit,type DeskStandard} from './ie-desk-catalog';
import {routeFor,type DeskBom,type DeskMaterial} from './ie-desk-materials';
import {bomKey,type BomRouting} from './ie-production-bom';
import {hasIeCostPrecision} from './ie-quote-calculation';
import type {IeSourceInput} from './ie-quote-source';
import {rfqCanAsk} from './ie-source-rfq';

export type InquiryFields=Partial<Pick<DeskMaterial,'name'|'materialCode'|'abbr'|'specification'|'unit'|'usage'> &
 Pick<BomRouting,'slot'|'supply'>>;
export type InquiryMode='buy'|'inquiry';

export function inquiryLineLock(input:IeSourceInput,id:string){
 if(input.rfq?.sheets.some(sheet=>sheet.items.some(item=>item.id===id)))return '该行已有供应商回价，请先撤回相关回价。';
 if(input.materialEdits.some(edit=>edit.id===id&&edit.offer))return '该行已采用配件报价库单价，请先在 IE 材料明细中取消取价。';
 return '';
}

export function inquiryDefaults(standard:DeskStandard):InquiryFields{
 return {name:standard.name,materialCode:standard.code??'',abbr:standard.abbr,unit:certainUnit(standard.unit),slot:standard.slot};
}

export function newInquiryLine(id:string,standard?:DeskStandard){
 const unit=certainUnit(standard?.unit??'');
 const row:DeskMaterial={id,name:standard?.name??'',materialCode:standard?.code??'',abbr:standard?.abbr??'',
  specification:'',usage:1,basePrice:null,coefficient:1,unit,unitStatus:unit?'confirmed':'unknown',candidateUnit:'',alternateUnit:''};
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

export function editInquiryLine(input:IeSourceInput,bom:DeskBom,id:string,fields:InquiryFields,standards:DeskStandard[],mode:InquiryMode='buy'):Partial<IeSourceInput>{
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
 const unitChanged=!old||oldUnit!==unit;
 if(unitChanged){
  row.unit=unit;row.unitStatus=unit?'confirmed':'unknown';row.candidateUnit='';row.alternateUnit='';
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
 // 用量已经在材料核价页调整时，保留原始用量和同一行的单价、系数与取价依据。
 if(edit?.usage!==undefined){
  row.usage=old.usage;
  if(edit.usage!==usage)patch.materialEdits=input.materialEdits.map(item=>item===edit?{...edit,usage}:item);
 }
 return patch;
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
