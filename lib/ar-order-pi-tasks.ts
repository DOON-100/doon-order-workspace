import {z} from 'zod';
import {all,clean,newId,now,recordById,type Entity,type Member,type State} from './domain';
import {AppError,audit,commit,json} from './store';
import {arModuleAccess} from './ar-module-access';
import {piClaimKind,piClaimState} from './ar-order-pi-cash';
import {orderPiVisible} from './ar-order-pi';

export type OrderPiPendingTask={id:string;taskType?:'payment_claim'|'pi_review';claimId:string;submissionId:string;customerId:string;customer:string;piNumbers:string[];amountCents:number;currency:string;submittedBy:string;submittedAt:string};
const openedKind='ar_order_pi_todo_open';
function eligible(s:State,m:Member){const access=arModuleAccess(s,m);return clean(m.username).toLowerCase()==='ivy'&&access.admin&&!access.readOnly;}
/** A bank exception or reversal does not constitute a new customer-service submission. */
function submission(s:State,c:Entity){return all(s,'ar_order_pi_claim_event').filter(e=>e.claimId===c.id&&e.status==='submitted').sort((a,b)=>b.version-a.version)[0]||c;}
function task(s:State,m:Member,c:Entity):OrderPiPendingTask|null{
 const status=piClaimState(s,c).status,pis=(c.piIds||[]).map((id:string)=>recordById(s,id,'ar_order_pi'));
 if(!['submitted','exception'].includes(status)||!pis.length||pis.some((p:Entity|undefined)=>!p||p.status!=='registered'||!orderPiVisible(s,m,p)||!recordById(s,p.teamId,'customer_project_team')?.active)||!recordById(s,c.customerId,'customer_account')?.active)return null;
 const sent=submission(s,c);
 return {id:c.id+':'+sent.id,taskType:'payment_claim',claimId:c.id,submissionId:sent.id,customerId:c.customerId,customer:recordById(s,c.customerId,'customer_account')?.customer||'',piNumbers:pis.map((p:Entity)=>p.piNo),amountCents:c.amountCents,currency:c.currency,submittedBy:sent.createdBy||c.createdBy,submittedAt:sent.createdAt||c.createdAt};
}
function piReviewTask(s:State,m:Member,p:Entity):OrderPiPendingTask|null{
 if(p.status!=='pending_review'||!orderPiVisible(s,m,p)||!recordById(s,p.teamId,'customer_project_team')?.active||!recordById(s,p.customerId,'customer_account')?.active)return null;
 const submissionId='v'+String(p.version||1);
 return {id:'pi_review:'+p.id+':'+submissionId,taskType:'pi_review',claimId:p.id,submissionId,customerId:p.customerId,customer:recordById(s,p.customerId,'customer_account')?.customer||'',piNumbers:[p.piNo],amountCents:p.chargeCents,currency:p.currency,submittedBy:p.submittedBy||p.updatedBy||p.createdBy||'',submittedAt:p.submittedAt||p.updatedAt||p.createdAt||''};
}
export function orderPiPendingTasks(s:State,m:Member):OrderPiPendingTask[]{
 if(!eligible(s,m))return [];
 const opened=new Set(all(s,openedKind).filter(e=>e.actorId===m.id).map(e=>e.claimId+':'+e.submissionId));
 const claimTasks=all(s,piClaimKind).map(c=>task(s,m,c)).filter((t):t is OrderPiPendingTask=>!!t&&!opened.has(t.id));
 const reviewTasks=all(s,'ar_order_pi').map(p=>piReviewTask(s,m,p)).filter((t):t is OrderPiPendingTask=>!!t);
 return [...reviewTasks,...claimTasks].sort((a,b)=>a.submittedAt.localeCompare(b.submittedAt)||a.id.localeCompare(b.id));
}
const schema=z.object({claimId:z.string().min(1).max(160),submissionId:z.string().min(1).max(160)}).strict();
export async function orderPiTodoPost(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(action!=='ar-order-pi-todo-open')return null;
 if(!eligible(s,m))throw new AppError('仅 Ivy 可处理本人的应收待办。',403);
 const parsed=schema.safeParse(await req.json());if(!parsed.success)throw new AppError('待办提交标识无效。');
 const {claimId,submissionId}=parsed.data,c=recordById(s,claimId,piClaimKind);
 if(!c||(c.piIds||[]).some((id:string)=>{const p=recordById(s,id,'ar_order_pi');return !p||!orderPiVisible(s,m,p);}))throw new AppError('待办不存在或无权访问。',403);
 // Retrying a previously opened submission never hides a subsequent submission.
 if(all(s,openedKind).some(e=>e.actorId===m.id&&e.claimId===claimId&&e.submissionId===submissionId))return json({ok:true,idempotent:true,claimId,submissionId});
 const current=task(s,m,c);if(!current||current.submissionId!==submissionId)throw new AppError('这次提交已撤回、已确认或已有新提交，请刷新待办。',409);
 const item:Entity={id:newId(openedKind),kind:openedKind,actorId:m.id,claimId,submissionId,customerId:c.customerId,createdAt:now()};
 await commit(s.revision,[item,audit(m,item,null,action,'打开本次提交待办；不改变银行确认状态')]);
 return json({ok:true,claimId,submissionId});
}
