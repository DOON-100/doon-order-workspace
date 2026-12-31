import {z} from 'zod';
import {bomRoutingSchema,defaultDestination,type BomRouting} from './ie-production-bom';
import {hasIeCostPrecision} from './ie-quote-calculation';
import type {IeQuoteSource,IeSourceInput,IeSourceMaterial,IeSourceMaterialEdit} from './ie-quote-source';

const text=z.string().trim().max(500),unit=text.max(40);
const amount=z.number().nonnegative().max(1e9).refine(hasIeCostPrecision).nullable();
// 只在新增行时写入。旧快照无此字段，仍按原来的一次整单损耗计费。
export const defaultBomLineLoss=10;
const material=z.object({
 roundToCents:z.literal(true).optional(),
 id:text.min(1).max(120),materialCode:text.max(240).optional(),name:text.min(1),specification:text,
 usage:amount,basePrice:amount,coefficient:amount,lossPercent:amount.optional(),unit,candidateUnit:unit,alternateUnit:unit,
 unitStatus:z.enum(['confirmed','candidate','conflict','unknown']),
 priceBasis:z.literal('standard').optional(),note:text.optional(),abbr:unit.optional(),tool:amount.optional(),bidA:amount.optional(),bidB:amount.optional(),
 pick:z.enum(['high','low','a','b','manual','skip']).optional()
}).strict().refine(row=>{
 if(row.priceBasis==='standard'&&row.basePrice===null)return false;
 switch(row.unitStatus){
  case 'confirmed':return !!row.unit;
  case 'candidate':return !!row.candidateUnit&&!row.alternateUnit&&(!row.unit||row.unit===row.candidateUnit);
  case 'conflict':return !!row.candidateUnit&&!!row.alternateUnit&&row.candidateUnit!==row.alternateUnit;
  case 'unknown':return !row.unit&&!row.candidateUnit&&!row.alternateUnit;
 }
});
export const deskBomSchema=z.object({
 rows:z.array(material).max(1000),routes:z.array(bomRoutingSchema).max(1000),mode:z.enum(['ie','pair','library']),
 plan:text.optional(),supplierA:text.optional(),supplierB:text.optional(),
 taxA:z.number().min(0).max(100).optional(),taxB:z.number().min(0).max(100).optional()
}).strict().refine(({rows,routes})=>new Set(rows.map(r=>r.id)).size===rows.length&&
 rows.length===routes.length&&routes.every((r,i)=>r.id===rows[i].id));
export type DeskBom=z.infer<typeof deskBomSchema>;
export type DeskMaterial=DeskBom['rows'][number];
export function deskSource(source:IeQuoteSource,input:Pick<IeSourceInput,'bom'>):IeQuoteSource{
 return input.bom?{...source,materials:input.bom.rows}:source;
}
export function deskRoutes(input:Pick<IeSourceInput,'bom'>,original?:BomRouting[]):BomRouting[]{
 return input.bom?.routes??original??[];
}
export function routeFor(row:IeSourceMaterial):BomRouting{
 const slot=defaultDestination(row.name,row.specification,row.unit,row.coefficient);
 return {id:row.id,slot,unit:row.unit,pos:row.specification,launch:'',
  supply:/客供/.test(row.name)?'客供':slot==='semi'?'自制':/板料|板材|木板|胶脾.*料|胶框拼料|胶圈拼料/.test(row.name)?'板料':'外购'};
}
export function editableBom(source:IeQuoteSource,input:IeSourceInput,routes?:BomRouting[]):DeskBom{
 if(input.bom)return input.bom;
 const byId=new Map(routes?.map(r=>[r.id,r]));
 return {rows:source.materials,routes:source.materials.map(m=>byId.get(m.id)??routeFor(m)),mode:'ie'};
}
export function excludedFor(input:Pick<IeSourceInput,'bom'>,otherwise?:string[]){
 return input.bom?.routes.filter(r=>r.supply!=='外购'||r.slot==='semi').map(r=>r.id)??otherwise;
}
export function pairChoice(bom:DeskBom,row:DeskMaterial,manual:number|null){
 const a=row.bidA,b=row.bidB;
 const left=a==null?null:a/(1+(bom.taxA??13)/100);
 const right=b==null?null:b/(1+(bom.taxB??13)/100);
 let picked=row.pick??'high';
 if(picked==='high'||picked==='low'){
  const useLeft=left!==null&&(right===null||(picked==='high'?left>=right:a!<=b!));
  picked=useLeft?'a':'b';
 }
 const price=picked==='a'?left:picked==='b'?right:picked==='skip'?0:manual==null?null:manual/(1+(bom.taxA??13)/100);
 const vendor=picked==='a'?bom.supplierA||'供应商 A':picked==='b'?bom.supplierB||'供应商 B':picked==='skip'?'不计入':'手填';
 return {price,vendor,picked};
}
export function deskLinePrice(input:Pick<IeSourceInput,'bom'|'rfq'>,row:DeskMaterial,manual:number|null,quote?:{net:number},edit?:IeSourceMaterialEdit){
 const bom=input.bom;
 if((bom?.mode==='pair'||bom?.mode==='library')&&row.pick==='skip')return {price:0,picked:'skip',vendor:'不计入'};
 if(quote)return {price:quote.net,picked:'rfq',vendor:''};
 // 配件固定价按未税单价使用，未取得 A/B 报价时不能重复除税。
 if(row.priceBasis==='standard'&&edit?.basePrice===undefined&&
   (bom?.mode!=='pair'||row.pick==='manual'||(!row.pick||row.pick==='high'||row.pick==='low')&&row.bidA==null&&row.bidB==null))
  return {price:row.basePrice,picked:'standard',vendor:'配件清单固定价'};
 if(bom?.mode==='pair'){
  // 手调和价格库写入的是未税价。未启用的历史回填仍按原 A/B 选择，不能作为手调价。
  const auto=edit?.basePrice!==undefined&&!edit.offer&&input.rfq?.applied.find(a=>a.id===row.id&&a.price===edit.basePrice);
  if(edit?.basePrice!==undefined&&!auto)return {price:edit.basePrice,picked:'manual',vendor:''};
  return pairChoice(bom,row,auto&&auto.pair?row.basePrice:manual);
 }
 return {price:manual,picked:'manual',vendor:''};
}
