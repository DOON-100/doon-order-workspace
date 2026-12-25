import {z} from 'zod';
import {hasIeCostPrecision,ieCostMultiply,ieCostSum} from './ie-quote-calculation';
import type {IeSourceFees,IeSourceInput,IeSourcePlating} from './ie-quote-source';
import {platingNet,sopPlate,sumRework} from './ie-plating-plan';

const name=z.string().max(240);
const amount=z.number().finite().nonnegative().max(1e9).refine(hasIeCostPrecision);
const factor=amount.refine(n=>n>0);
const processRow=z.object({
 id:name.trim().min(1),name,price:amount.nullable(),
 quantity:factor.nullable().optional(),factor:factor.nullable().optional(),grade:name.optional(),
 remark:z.string().max(1000).optional(),part:z.string().max(1000).optional(),unit:name.optional(),vendor:name.optional(),
 colorCode:name.optional(),finish:z.string().max(1000).optional(),gross:amount.nullable().optional(),
 condition:name.optional(),surchargePercent:amount.nullable().optional(),conditionVendor:name.optional(),
 conditionRule:z.string().max(500).optional(),defaultSurcharge:amount.optional(),bespoke:z.boolean().optional(),
 tax:z.union([z.literal(0),z.literal(13)]).optional()
}).strict();
const group=z.object({
 rows:z.array(processRow).max(500).refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length),
 description:z.string().max(2000).optional(),manual:z.boolean().optional()
}).strict();

export const ieSourceProcessesSchema=z.object({
 labor:group.optional(),outsourcing:group.optional(),
 plating:group.extend({excluded:z.boolean().optional(),override:amount.nullable().optional()}).strict().optional(),
 fixed:group.refine(g=>g.rows.every(row=>!row.name.normalize('NFKC').replace(/\s/g,'').includes('挂具'))).optional()
}).strict();
export const ieProcessCatalogSchema=z.object({
 labor:z.array(z.object({name,base:amount,factor,remark:name}).strict()).max(1000),
 out:z.array(z.object({name,part:name,unit:name,price:amount}).strict()).max(1000),
 plate:z.array(z.object({code:name,name,en:name}).strict()).max(1000),
 difficulty:z.array(z.object({code:name,name,factor}).strict()).max(1000)
}).strict();
export type IeProcessCatalog=z.infer<typeof ieProcessCatalogSchema>;
export type IeSourceProcesses=z.infer<typeof ieSourceProcessesSchema>;
export type IeProcessRow=z.infer<typeof processRow>;
export type IeProcessGroup=z.infer<typeof group>;
export type IeProcessKey=keyof IeSourceProcesses;
const keys=['labor','outsourcing','fixed','plating'] as const;

// V21 人工、外发、固定成本逐项到分。首镀保留未税精度，返电和分摊仍由原试算统一计算。
export function ieProcessAmount(key:IeProcessKey,row:IeProcessRow):number|null{
 const {quantity,price,factor,surchargePercent}=row;
 if(!row.name.trim()||price===null||price<0||!hasIeCostPrecision(price))return null;
 const parts=[price];
 if(key!=='fixed'){
  if(quantity==null||quantity<=0||!hasIeCostPrecision(quantity))return null;
  parts.push(quantity);
 }
 if(key==='labor'){
  if(factor==null||factor<=0||!hasIeCostPrecision(factor))return null;
  parts.push(factor);
 }
 if(key==='plating'&&row.condition?.trim()){
  if(surchargePercent==null||surchargePercent<0||!hasIeCostPrecision(surchargePercent))return null;
  parts.push(100+surchargePercent,0.01);
 }
 const result=ieCostMultiply(parts,key==='plating'?6:2);
 return result<=1e9?result:null;
}

export function ieProcessTotal(key:IeProcessKey,rows:readonly IeProcessRow[]){
 if(!rows.length&&key!=='outsourcing')return null;
 const amounts:number[]=[];
 for(const row of rows){
  const amount=ieProcessAmount(key,row);
  if(amount===null)return null;
  amounts.push(amount);
 }
 const total=ieCostSum(amounts);
 return total<=1e9?total:null;
}

export function ieProcessFees(fees:IeSourceFees,processes:IeSourceProcesses|undefined):IeSourceFees{
 if(!processes)return fees;
 const result={...fees};
 for(const key of keys){
  const group=processes[key];
  if(group&&!group.manual)result[key]=ieProcessTotal(key,group.rows);
 }
 return result;
}

// 仅在明确使用 SOP 快算时跟随首镀，已核定的历史返工价及本轮手填值不推断、不覆盖。
export function linkedPlating(plating:IeSourcePlating,first:number|null):IeSourcePlating{
 const rates=plating.plan?.rates??(plating.reworkFollowsFirst?sopPlate.rates:undefined);
 if(!rates||plating.mode==='net')return plating;
 return {...plating,rework:sumRework(rates,first),reworkFollowsFirst:rates.electro==='same'};
}

// 旧版费用栏仍可单独核定价格。调整一类费用不能改变其他工序的计价方式。
export function patchProcessFees(input:IeSourceInput,fields:Partial<IeSourceInput>):Partial<IeSourceInput>{
 const {fees,processes}=fields;
 const result={...fields};
 if(processes)result.fees=ieProcessFees(fees??input.fees,processes);
 else if(fees&&input.processes&&!('processes' in fields)){
  const next={...input.processes};
  for(const key of keys){
   const group=next[key];
   if(group&&fees[key]!==input.fees[key])next[key]={...group,manual:true};
  }
  if(next.plating&&fees.plating!==input.fees.plating)next.plating={...next.plating,override:fees.plating,excluded:false};
  result.processes=next;
 }
 const old=input.plating;
 let p=fields.plating??old;
 const first=(result.fees??input.fees).plating;
 const edited=fields.plating&&p.rework!==old.rework&&p.plan?.rates===old.plan?.rates;
 if(edited)p={...p,reworkFollowsFirst:false,plan:p.plan?{...p.plan,rates:undefined}:undefined};
 if(p.plan?.model&&p.mode!=='pending'&&p.mode!==p.plan.model)p={...p,plan:{...p.plan,model:p.mode}};
 if(p.plan?.rates||p.reworkFollowsFirst)p=linkedPlating(p,first);
 const costChanged=first!==input.fees.plating||fields.quantity!==undefined&&fields.quantity!==input.quantity||
  'processes' in fields&&fields.processes?.plating!==input.processes?.plating||
  p.mode!==old.mode||p.yieldPercent!==old.yieldPercent||p.rework!==old.rework||p.extra!==old.extra||p.scrap!==old.scrap;
 if(p.plan&&costChanged)p={...p,plan:{...p.plan,verified:false,reconciled:false}};
 if(p!==old)result.plating=p;
 return result;
}

export function platingApprovalIssues(input:IeSourceInput,standalone=false){
 const {plating:p,fees,quantity}=input,group=input.processes?.plating;
 if(group?.excluded)return standalone?['当前配色已选择无需电镀。']:[];
 const issues:string[]=[],plan=p.plan;
 const total=group&&ieProcessTotal('plating',group.rows);
 const mismatch=group?.manual&&group.rows.length&&fees.plating!==null&&(total==null||Math.abs(total-fees.plating)>.005);
 if(mismatch&&!plan?.reconciled)issues.push('请核对电镀明细合计与核定金额的差异。');
 if(group&&!group.manual){
  if(total===null||group.rows.some(r=>!r.unit?.trim()||!r.finish?.trim()))
   issues.push('请补全电镀部位、工艺、报价单位、用量及价格。');
  if(group.rows.some(r=>r.conditionVendor&&r.conditionVendor!==r.vendor))
   issues.push('请重新核对所选电镀条件的供应商。');
  if(group.rows.some(r=>r.tax===13&&platingNet(r.gross??null,13)!==r.price))
   issues.push('电镀含税原价与未税价不一致。');
 }
 if(p.mode==='pending'||fees.plating===null)issues.push('请核定电镀计价方式及单价。');
 if(!standalone&&!plan&&!group&&p.mode==='net'&&p.first===fees.plating)return issues;
 if(!plan?.source?.trim())issues.push('请补充电镀成本来源。');
 if(!plan?.verified)issues.push('请确认已核对电镀参数。');
 if(standalone){
  if(!quantity||!Number.isSafeInteger(quantity))issues.push('请核对电镀交付数量。');
  if(plan?.price==null||plan.price<0.005)issues.push('请填写电镀单独审批价。');
 }
 return issues;
}

export function processApprovalIssues(input:IeSourceInput):string[]{
 const issues=platingApprovalIssues(input);
 for(const [key,label] of [['labor','直接人工'],['outsourcing','外发工序'],['fixed','固定成本']] as const){
  const group=input.processes?.[key];
  if(input.fees[key]===null||group&&!group.manual&&ieProcessTotal(key,group.rows)===null)
   issues.push('请核对'+label+'的明细或核定合计。');
 }
 if(input.includeRack===null||input.includeRack&&input.fees.rack===null)issues.push('请核对挂具费及计入方式。');
 return issues;
}
