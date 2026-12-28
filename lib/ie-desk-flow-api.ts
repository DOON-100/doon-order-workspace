import {z} from 'zod';
import {all,newId,now,type Entity,type State,type Member} from './domain';
import {iePolicyMember,canFinalApproveIeSales,ieQuotePolicy} from './ie-quote-access';
import {visibleCustomers,requireSource} from './ie-quote-source-api';
import type {IeQuoteSource} from './ie-quote-source';
import {readSourceDraft,sourceDraftContext,sourceFormula,stageDraft} from './ie-quote-source-draft';
import {readSourceExtras,inquiryExcluded} from './ie-quote-source-extras';
import {profileFor} from './ie-desk-profile-record';
import {normalizeSourceTrial} from './ie-quote-source-trial';
import {processApprovalIssues} from './ie-source-process';
import {deskSource} from './ie-desk-materials';
import {actions,type FlowView,type FlowAction,type FlowStage} from './ie-desk-flow';
import {sha256Json} from './sha256';
import {AppError,audit,json,commit} from './store';

type RecordIndex=Entity&{
 kind:'ie_desk_flow';sourceId:string;customerAccountId:string;basis:string;stage:FlowStage;version:number;
 actorId:string;requestHash:string;currency:'CNY'|'USD';history:FlowView['history'];submittedBy:string;
};
const id=z.string().trim().min(1).max(120);
const target=z.object({id,draftVersion:z.number().int().positive(),basisKey:z.string().length(64),version:z.number().int().nonnegative()}).strict();
const schema=z.object({action:z.enum(['submit','review','price','approve','return','batch']),
 targets:z.array(target).min(1).max(50),note:z.string().trim().max(500).default(''),
 currency:z.enum(['CNY','USD']),unitPrice:z.number().positive().max(1e9).optional()}).strict();
const transition:Record<FlowAction,FlowStage>={submit:'submitted',review:'reviewed',price:'priced',approve:'approved',return:'returned'};
export async function deskFlowState(s:State,source:IeQuoteSource,sourceDigest:string,
 draft?:{revisionId:string;snapshotHash:string}){
 const profile=profileFor(s,source);
 const basis=await sha256Json([source.id,sourceDigest,profile?.version??0,draft?.revisionId,draft?.snapshotHash,ieQuotePolicy(s)?.version]);
 const prior=(all(s,'ie_desk_flow') as RecordIndex[]).find(r=>r.sourceId===source.id&&r.customerAccountId===source.customerAccountId);
 const stage=prior?.basis===basis?prior.stage:'draft';
 return {basis,prior,stage};
}
async function load(s:State,m:Member,customers:ReturnType<typeof visibleCustomers>,id:unknown){
 const source=await requireSource(customers,id);
 const ctx=await sourceDraftContext(s,m,customers.teamId,source);
 const draft=ctx.current;
 const saved=draft?await readSourceDraft(draft):undefined;
 const {basis,prior,stage}=await deskFlowState(s,source,ctx.sourceDigest,draft);
 const issues:string[]=[];
 if(!saved||!draft)issues.push('请先保存核价草稿。');
 else{
  const {input,trial}=saved;
  if(draft.formula!==sourceFormula)issues.push('核价公式已更新，请复核并保存。');
  if(!source.color||!source.model||!input.quantity)issues.push('请补齐款号、色号和数量。');
  if(!deskSource(source,input).materials.length||!trial.amounts.material)issues.push('请核对材料和用量。');
  if(trial.pendingUnits)issues.push('待确认单位 '+trial.pendingUnits+' 行。');
  const skip=input.bom?.rows.filter(row=>row.pick==='skip').map(row=>row.id)??[];
  const edits=new Map(input.materialEdits.map(e=>[e.id,e]));
  if(deskSource(source,input).materials.some((r,i)=>{
   const edit=edits.get(r.id),qty=edit?.usage===undefined?r.usage:edit.usage;
   return !skip.includes(r.id)&&(!qty||trial.materialAmounts[i]===null);
  }))issues.push('请补齐材料用量和价格。');
  if(input.fees.lossPercent===null||input.bom?.rows.some(row=>row.lossPercent===null))
   issues.push('请补齐报价 BOM 的逐行和整单损耗比，无损耗填 0。');
  issues.push(...processApprovalIssues(input));
  if(!trial.amounts.cost||!trial.sale.targetCny||!trial.sale.totalCny||!trial.amounts.cny)
   issues.push('请补齐核价、模具费用和有效的对客价。');
 }
 const allowed:FlowAction[]=[];
 const final=canFinalApproveIeSales(s,m);
 const reviewer=iePolicyMember(s,'reviewer')?.id;
 const canReview=m.id===(prior?.submittedBy===reviewer?iePolicyMember(s,'finalApprover')?.id:reviewer)&&m.id!==prior?.submittedBy;
 if(!final&&(stage==='draft'||stage==='returned'))allowed.push('submit');
 if(stage==='submitted'&&canReview)allowed.push('review','return');
 if(!final&&stage==='reviewed'&&(m.role==='admin'||m.id===iePolicyMember(s,'engineer')?.id))allowed.push('price');
 if(stage==='priced'&&final&&m.id!==prior?.actorId&&m.id!==prior?.submittedBy)allowed.push('approve','return');
 const view:FlowView={id:source.id,version:prior?.version??0,basisKey:ctx.basisKey,draftVersion:draft?.version??0,
  stage,allowed,issues:[...new Set(issues)],history:prior?.history??[],currency:prior?.basis===basis?prior.currency:saved?.input.business?.currency??saved?.input.priceOverride?.currency??'USD'};
 return {source,ctx,saved,prior,view,basis};
}
export async function readFlow(req:Request,s:State,m:Member){
 const customers=visibleCustomers(req,s,m);
 const {view}=await load(s,m,customers,new URL(req.url).searchParams.get('id'));
 return json(view);
}
export async function saveFlow(req:Request,s:State,m:Member){
 const parsed=schema.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)throw new AppError('请核对操作、单价和报价版本。');
 const {action,targets,currency,note,unitPrice}=parsed.data;
 if(new Set(targets.map(t=>t.id)).size!==targets.length)throw new AppError('配色重复。');
 if(action==='return'&&!note)throw new AppError('退回时请填写原因。');
 const customers=visibleCustomers(req,s,m);
 const records:Entity[]=[],result:FlowView[]=[];
 let group:string|undefined;
 const requestHash=await sha256Json([m.id,parsed.data]);
 for(const ref of targets){
  const {source,ctx,saved,prior,view,basis}=await load(s,m,customers,ref.id);
  const key=JSON.stringify([source.customerAccountId,source.model]);
  if(group&&key!==group)throw new AppError('请仅选择同一客户的同款配色。');
  group=key;
  if(!saved||!ctx.current||ref.basisKey!==ctx.basisKey)throw new AppError('核价依据已变化，请刷新。',409);
  if((action==='batch'&&ctx.current.requestHash===requestHash)||(prior?.basis===basis&&prior.requestHash===requestHash)){result.push(view);continue;}
  if(ref.version!==view.version||ref.draftVersion!==view.draftVersion)throw new AppError('报价版本或审批状态已变化，请刷新。',409);
  if(action==='batch'){
   if(!unitPrice)throw new AppError('请核对统一业务单价。');
   const extras=await readSourceExtras(source);
   const review=normalizeSourceTrial(source,{...saved.input,priceOverride:{currency,unitPrice,stage:'final'}},inquiryExcluded(extras));
   const next=await stageDraft(s,m,source,ctx,review,saved,requestHash,undefined,{records});
   result.push({...view,draftVersion:next.version,stage:'draft'});continue;
  }
  if(!view.allowed.includes(action))throw new AppError('当前审批阶段或账号无权执行此操作。',403);
  if(action!=='return'&&view.issues.length)throw new AppError(view.issues[0]);
  if(action!=='return'&&currency==='USD'&&!saved.trial.sale.totalUsd)throw new AppError('美元报价请先核对汇率和美元总额。');
  if(action==='approve'&&currency!==prior?.currency)throw new AppError('请按业务确认的币种批准报价。');
  const stage=transition[action],version=view.version+1;
  const event={stage,author:m.name,time:now(),note};
  const next:RecordIndex={kind:'ie_desk_flow',id:prior?.id??newId('ie_desk_flow'),sourceId:source.id,customerAccountId:source.customerAccountId,
   version,stage,basis,requestHash,actorId:m.id,currency,submittedBy:action==='submit'?m.id:prior!.submittedBy,history:[...view.history,event]};
  records.push(next,{kind:'ie_desk_flow_revision',id:newId('ie_desk_flow_revision'),flowId:next.id,sourceId:source.id,version,stage,
   draftRevisionId:ctx.current.revisionId,actorId:m.id,basis,event,currency},audit(m,next,prior?{version:prior.version,stage:prior.stage}:null,
   actions[action],'报价工作台',{stage,version,draftVersion:view.draftVersion}));
  result.push({...view,stage,history:next.history,version,currency,allowed:[]});
 }
 if(records.length)await commit(s.revision,records);
 return json({items:result});
}

// 导出前在同一个授权范围内复验整批配色。校验不改变报价或审批状态。
export async function checkDeskOutput(req:Request,s:State,m:Member){
 const parsed=z.object({targets:z.array(target.extend({draftVersion:z.number().int().nonnegative()})).min(1).max(50),currency:z.enum(['CNY','USD']),internal:z.boolean()}).strict()
  .safeParse(await req.json().catch(()=>null));
 if(!parsed.success)throw new AppError('请先保存并核对报价版本。');
 const {targets,currency,internal}=parsed.data;
 const customers=visibleCustomers(req,s,m);
 if(new Set(targets.map(t=>t.id)).size!==targets.length)throw new AppError('请勿重复选择同一报价。');
 let group:string|undefined;
 for(const ref of targets){
  const {view,source,saved}=await load(s,m,customers,ref.id);
  if((!internal&&!saved)||ref.basisKey!==view.basisKey||ref.version!==view.version||ref.draftVersion!==view.draftVersion)
   throw new AppError('报价或审批版本已变化，请重新打开。',409);
  const business=saved?.input.business;
  const key=JSON.stringify([source.customerAccountId,source.model,internal?null:[business?.title||'',business?.terms||'',business?.sales||'']]);
  if(group&&group!==key)throw new AppError('请选择同一客户、同款号且报价抬头和条款一致的配色。');
  group=key;
  if(!internal&&(view.stage!=='approved'||view.issues.length||currency!==view.currency))
   throw new AppError('每个配色均需按所选币种通过审批，才能输出客户报价。',403);
 }
 return json({verified:true});
}
