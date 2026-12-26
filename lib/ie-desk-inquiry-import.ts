import {codeKey} from './ie-desk-dxf';
import {setStandardPrice} from './ie-desk-inquiry-edit';
import {clientId} from './client-id';
import {certainUnit,type DeskCatalog} from './ie-desk-catalog';
import {productionSlots,bomKey,slotTitle,type BomRouting} from './ie-production-bom';
import {defaultBomLineLoss,deskBomSchema,routeFor,type DeskBom,type DeskMaterial} from './ie-desk-materials';
import type {IncomingMaterial} from './ie-desk-bom-io';
import {rfqCanAsk} from './ie-source-rfq';

export const supply:BomRouting['supply'][]=['板料','外购','客供','自制','委外'];
export function planned(row:DeskMaterial,c:DeskCatalog,position='',given?:IncomingMaterial){
 const ref=c.standards.find(m=>bomKey(m.name)===bomKey(row.name)&&(!row.materialCode||!m.code||bomKey(row.materialCode)===bomKey(m.code)));
 const unit=certainUnit(row.unit||(!given?.warning&&ref?.unit)||'');
 const line={...row,materialCode:row.materialCode||ref?.code||'',abbr:row.abbr||ref?.abbr||'',unit,unitStatus:unit?'confirmed' as const:'unknown' as const};
 if(given&&line.lossPercent===undefined)line.lossPercent=defaultBomLineLoss;
 if(line.basePrice===null&&line.bidA==null&&line.bidB==null)setStandardPrice(line,ref);
 const route=routeFor(line);
 route.pos=position||line.specification;
 route.launch=given?.launch||ref?.launch||'';
 const label=given?.slot??'';
 const found=productionSlots.find(slot=>slot&&(slot===label||slotTitle(slot)===label||slot+'半成品'===label));
 route.slot=found||(/直发包装/.test(label)?'pack':/半成品回货/.test(label)?'semi':ref?.slot||route.slot);
 route.supply=supply.find(s=>s===given?.supply)??route.supply;
 return {line,route};
}

export function inquiryCandidates(incoming:IncomingMaterial[],catalog:DeskCatalog){
 const seen=new Map<string,InquiryCandidate>();
 for(const item of incoming){
  const {line:row,route}=planned({...item.row,id:'part-'+clientId(),basePrice:null,coefficient:1,tool:null,bidA:null,bidB:null,pick:undefined},catalog,item.position,item);
  const key=row.materialCode?'code:'+codeKey(row.materialCode):JSON.stringify([row.name,row.specification,row.unit].map(bomKey));
  const prior=seen.get(key);
  if(!prior){seen.set(key,{row,route,warning:item.warning});continue;}
  const previous=prior.row;
  const differences:string[]=[];
  if(previous.usage!==row.usage){previous.usage=null;differences.push('用量');}
  if(bomKey(previous.unit)!==bomKey(row.unit)){
   previous.unit='';previous.unitStatus='unknown';previous.usage=null;
   prior.route.unit='';differences.push('单位');
  }
  if(bomKey(previous.name)!==bomKey(row.name)||bomKey(previous.specification)!==bomKey(row.specification)){
   previous.name='';differences.push('名称或规格');
  }
  if(!previous.unit||!previous.name)setStandardPrice(previous,undefined);
  if(prior.route.supply!==route.supply||prior.route.slot!==route.slot){
   prior.warning='供应方式或去向冲突，请在报价 BOM 里核对';prior.blocked=true;
  }
  const note=differences.length?differences.join('、')+'冲突，请核对':'重复项合并，不累加用量';
  previous.note=[note,previous.note,row.note].filter(Boolean).join(' · ').slice(0,500);
 }
 return [...seen.values()];
}
export type InquiryCandidate={row:DeskMaterial;route:BomRouting;warning?:string;blocked?:boolean};

export function reviewCandidates(bom:DeskBom,candidates:InquiryCandidate[],units:{id:string;unit:string}[]){
 const codes=new Set<string>(),names=new Set<string>(),uncoded=new Set<string>();
 const confirmed=new Map(units.map(item=>[item.id,item.unit]));
 function remember(row:DeskMaterial,existing=false){
  const code=codeKey(row.materialCode??'');
  const key=JSON.stringify([row.name,row.specification,confirmed.get(row.id)??row.unit].map(bomKey));
  if(!existing&&(code?codes.has(code)||uncoded.has(key):names.has(key)))return false;
  if(code)codes.add(code);
  else uncoded.add(key);
  names.add(key);
  return true;
 }
 for(const row of bom.rows)remember(row,true);
 return candidates.map(({row,route,blocked,warning})=>{
  if(blocked)return warning||'请核对去向';
  if(!row.name.trim())return '请补名称';
  if(!rfqCanAsk(row)||route.supply!=='外购'||route.slot==='semi')return '非外购询价项';
  if(!remember(row))return '已有或重复，已跳过';
  return '';
 });
}
export function appendInquiry(bom:DeskBom,candidates:InquiryCandidate[]){
 if(!candidates.length)throw Error('请勾选需要追加的配件。');
 if(bom.rows.length+candidates.length>1000)throw Error('每份报价最多 1000 行，请减少选择。');
 const next={...bom,rows:bom.rows.concat(candidates.map(c=>c.row)),routes:bom.routes.concat(candidates.map(c=>c.route))};
 if(!deskBomSchema.safeParse(next).success)throw Error('请核对名称、编码、单位与用量，数值最多 6 位小数。');
 return next;
}
