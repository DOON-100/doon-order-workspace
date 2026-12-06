import {z} from 'zod';
import {all,clean,newId,now,recordById,type Entity,type Member,type State} from './domain';
import {AppError,audit,commit,json} from './store';
import {arModuleAccess,arModuleAdmin} from './ar-module-access';
import {orderPiDto,orderPiVisible,orderPiWritable,orderPiToday} from './ar-order-pi';
import {arExportRowsAllowed} from './ar-workspace';
import {serviceMoneyCents} from './service-workspace';
import {sha} from './workbooks';
import {arPiStatementDocument} from './ar-pi-statement-document';
import {piReceiptAvailable,piReceiptKind,piClaimKind} from './ar-order-pi-cash';

const kind='ar_pi_statement',id=z.string().trim().min(1).max(160),text=(n:number)=>z.string().trim().max(n),target={token:z.string().uuid(),id,version:z.number().int().positive()};
const save=z.object({token:z.string().uuid(),id:id.optional(),version:z.number().int().positive().optional(),issuerName:text(240).min(1),issuerAddress:text(1000),issuerContact:text(500).default(''),customerReference:text(160).default(''),customerName:text(240).min(1),customerAddress:text(1000),customerNote:text(2000),bank:z.object({beneficiary:text(240),bankName:text(240),accountNumber:text(240),swift:text(80)}).strict(),lines:z.array(z.object({piId:id,piVersion:z.number().int().positive(),amount:text(40)}).strict()).min(1).max(100)}).strict();
const event=z.object({...target,reason:text(2000).default(''),proofIds:z.array(id).max(20).optional(),remittanceNote:text(2000).optional()}).strict();
function codePart(raw:string,fallback:string,max=28):string{const v=clean(raw).replace(/[^A-Za-z0-9_-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').toUpperCase();return (v||fallback).slice(0,max).replace(/-$/,'')||fallback;}
function nextStatementNumber(s:State,customer:Entity,_lines:unknown[],today:string):string{
 const ym=today.replaceAll('-','').slice(0,6);
 const custCode=codePart(customer.code||customer.customerCode||customer.name,'CUST',16);
 const prefix=`ST-DOON-${ym}-${custCode}`;
 const existing=new Set(all(s,kind).map(r=>String(r.number||'')));
 let seq=1;
 while(existing.has(`${prefix}-${String(seq).padStart(3,'0')}`))seq++;
 return `${prefix}-${String(seq).padStart(3,'0')}`;
}
function parse<T extends z.ZodTypeAny>(schema:T,input:unknown):z.output<T>{const r=schema.safeParse(input);if(!r.success)throw new AppError(r.error.issues.slice(0,4).map(i=>i.path.join('.')+'：'+i.message).join('；'));return r.data;}
function visible(s:State,m:Member,d:Entity){return arModuleAccess(s,m).allowed&&d.lines.length>0&&d.lines.every((l:Entity)=>{const p=recordById(s,l.piId,'ar_order_pi');return p&&orderPiVisible(s,m,p)&&orderPiVisible(s,m,{...p,customerId:d.customerId,teamId:l.teamId});});}
function selected(req:Request,d:Entity){const team=new URL(req.url).searchParams.get('teamId')||req.headers.get('X-Workspace-Team');if(team&&!d.lines.every((l:Entity)=>l.teamId===team))throw new AppError('Statement 不在当前业务组内。',403);}
function requireRow(s:State,m:Member,req:Request,id:string){const d=recordById(s,id,kind);if(!d||!visible(s,m,d))throw new AppError('Statement 不存在或已失去相关 PI 权限。',403);selected(req,d);return d;}
function liveLine(s:State,m:Member,piId:string){const p=recordById(s,piId,'ar_order_pi');if(!p||!orderPiVisible(s,m,p))throw new AppError('所选 PI 不存在或无权访问。',403);if(p.status==='cancelled')throw new AppError('已作废的 PI 不能生成 Statement。');const team=recordById(s,p.teamId,'customer_project_team');if(!recordById(s,p.customerId,'customer_account')?.active||!team?.active||!team.customerIds?.includes(p.customerId))throw new AppError('客户或业务组已停用或归属发生变化。',403);const v=orderPiDto(s,m,p);if(!Number.isSafeInteger(v.balanceCents)||v.balanceCents<=0)throw new AppError('PI 待收金额未知或已结清，请重新核对。',409);return {piId:p.id,piVersion:p.version,teamId:p.teamId,customerId:p.customerId,currency:p.currency,receivingEntity:p.receivingEntity,piNo:p.piNo,reference:clean(p.poNo||p.sourceSnapshot?.customerPO||p.kingdeeOrderNo),issueDate:p.issueDate||'',dueDate:v.dueDate,chargeCents:p.chargeCents,receivedCents:v.receivedCents,balanceCents:v.balanceCents,sourceNeedsCorrection:p.sourceKind==='legacy_workbook'&&p.sourceSnapshot?.sheet==='HSBC 收款记录'};}
function currentSources(s:State,m:Member,d:Entity){for(const line of d.lines){const {requestedCents,...saved}=line;const current=liveLine(s,m,line.piId);if(JSON.stringify(current)!==JSON.stringify(saved))throw new AppError('所选 PI 或待收余额已变化，请重新生成并核对 Statement。',409);}}
function allocationReady(s:State,d:Entity){
 const piIds=new Set(d.lines.map((l:Entity)=>l.piId)),claims=new Set(all(s,piClaimKind).filter(c=>c.piIds?.some((id:string)=>piIds.has(id))).map(c=>c.id)),matched=new Set(all(s,'ar_order_pi_claim_match').filter(e=>claims.has(e.claimId)).map(e=>e.receiptId));
 if(all(s,piReceiptKind).some(r=>(r.historicalPiIds?.some((id:string)=>piIds.has(id))||r.claimIds?.some((id:string)=>claims.has(id))||matched.has(r.id))&&piReceiptAvailable(s,r)>0))throw new AppError('所选 PI 关联的收款已到账但尚未分配，请先核销，再生成正式收款 Statement。',409);
}
function dto(s:State,m:Member,d:Entity){const hasWrongSource=d.lines.some((l:Entity)=>l.sourceNeedsCorrection);return {...d,canWrite:orderPiWritable(s,m),canReview:arModuleAdmin(s,m)&&orderPiWritable(s,m),canExport:!hasWrongSource&&arExportRowsAllowed(s,m,d.lines),sourceWarning:hasWrongSource?'当前包含从 HSBC 收款记录迁入的 PI，源表范围待纠正；可预览草稿，不能生成正式客户文件。':''};}
export async function arPiStatementGet(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['ar-pi-statements','ar-pi-statement-detail','ar-pi-statement-file'].includes(action))return null;
 if(!arModuleAccess(s,m).allowed)throw new AppError('没有应收管理权限。',403);
 const q=new URL(req.url).searchParams;
 if(action==='ar-pi-statements'){const team=q.get('teamId')||req.headers.get('X-Workspace-Team')||'';const items=all(s,kind).filter(d=>visible(s,m,d)&&(!team||d.lines.every((l:Entity)=>l.teamId===team))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));return json({items:items.map(d=>dto(s,m,d))});}
 const d=requireRow(s,m,req,q.get('id')||'');
 if(action==='ar-pi-statement-file'){
  if(d.lines.some((l:Entity)=>l.sourceNeedsCorrection))throw new AppError('当前包含待纠正来源的 PI，暂不能导出正式客户 Statement。',409);
  if(!arExportRowsAllowed(s,m,d.lines))throw new AppError('没有此范围的导出权限。',403);
  return new Response(d.customerHtml,{headers:{'Content-Type':'text/html; charset=utf-8','Content-Disposition':`attachment; filename="${d.number}.html"`,'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; sandbox allow-modals",'X-Content-Type-Options':'nosniff'}});
 }
 return json({item:dto(s,m,d),history:all(s,'ar_pi_statement_history').filter(h=>h.statementId===d.id).sort((a,b)=>b.version-a.version)});
}
export async function arPiStatementPost(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['ar-pi-statement-save','ar-pi-statement-submit','ar-pi-statement-approve','ar-pi-statement-reject','ar-pi-statement-cancel'].includes(action))return null;
 if(!orderPiWritable(s,m))throw new AppError('没有 Statement 维护权限。',403);
 const input=action==='ar-pi-statement-save'?parse(save,await req.json()):parse(event,await req.json()),fingerprint=JSON.stringify(input),requestId='ar_pi_statement_request_'+input.token,prior=recordById(s,requestId);
 if(prior){if(prior.actorId!==m.id||prior.action!==action||prior.fingerprint!==fingerprint)throw new AppError('重复操作标识与原提交不一致。',409);const d=requireRow(s,m,req,prior.statementId);return json({ok:true,idempotent:true,item:dto(s,m,d)});}
 const before=input.id?requireRow(s,m,req,input.id):null;if(before&&before.version!==input.version)throw new AppError('Statement 已变化，请刷新后核对。',409);
 let d:Entity;
 if(action==='ar-pi-statement-save'){
  const v=input as z.output<typeof save>;if(before&&before.status!=='draft')throw new AppError('已提交或已审核的 Statement 已锁定，请先退回或生成新清单。',409);
  const keys=new Set<string>(),lines=v.lines.map(l=>{if(keys.has(l.piId))throw new AppError('同一 PI 不能重复选择。');keys.add(l.piId);const r=liveLine(s,m,l.piId);if(r.piVersion!==l.piVersion)throw new AppError('PI 版本已变化，请刷新后重试。',409);let cents:number;try{cents=serviceMoneyCents(l.amount);}catch(e){throw new AppError((e as Error).message);}if(cents<=0||cents>r.balanceCents)throw new AppError('本次收款金额必须大于零，且不能超过该 PI 当前待收。');return {...r,requestedCents:cents};}),first=lines[0];
  if(lines.some(l=>l.customerId!==first.customerId||l.currency!==first.currency||l.receivingEntity!==first.receivingEntity))throw new AppError('一份 Statement 只允许同客户、同币种、同收款主体的 PI。');
  if(before&&(before.customerId!==first.customerId||before.currency!==first.currency||before.receivingEntity!==first.receivingEntity))throw new AppError('草稿不能改换客户、币种或收款主体，请解绑后重新生成。',409);
  const customer=recordById(s,first.customerId,'customer_account');if(!customer?.active||lines.some(l=>!recordById(s,l.teamId,'customer_project_team')?.active))throw new AppError('客户或业务组已停用。',403);
  const key=before?.id||newId(kind),today=orderPiToday(),totalCents=lines.reduce((n,l)=>n+l.requestedCents,0);if(!Number.isSafeInteger(totalCents))throw new AppError('合计金额超过精确范围。');
  d={id:key,kind,version:(before?.version||0)+1,number:before?.number||nextStatementNumber(s,customer,lines,today),date:today,templateVersion:2,status:'draft',customerId:first.customerId,currency:first.currency,receivingEntity:first.receivingEntity,issuerName:v.issuerName,issuerAddress:v.issuerAddress,issuerContact:v.issuerContact,customerReference:v.customerReference,customerName:v.customerName,customerAddress:v.customerAddress,customerNote:v.customerNote,bank:v.bank,lines,totalCents,createdAt:before?.createdAt||now(),createdById:before?.createdById||m.id,createdBy:before?.createdBy||m.name,updatedAt:now(),updatedById:m.id};selected(req,d);
 }else{
  if(!before)throw new AppError('Statement 不存在。',404);const v=input as z.output<typeof event>;d={...before,version:before.version+1,updatedAt:now(),updatedById:m.id};
  if(action==='ar-pi-statement-submit'){
   if(before.status!=='draft')throw new AppError('只有草稿可提交审核。',409);currentSources(s,m,before);allocationReady(s,before);if(before.lines.some((l:Entity)=>l.sourceNeedsCorrection))throw new AppError('HSBC 来源 PI 的迁移范围待纠正，当前只允许草稿预览。',409);if(!before.bank.beneficiary||!before.bank.bankName||!before.bank.accountNumber)throw new AppError('请补齐客户版收款资料：收款人、银行／支付平台、账号。');
   const piIdSet=new Set(before.lines.map((l:Entity)=>l.piId));
   const proofs=(v.proofIds||[]).map((pid:string)=>{const att=recordById(s,pid,'ar_order_pi_attachment');if(!att||!piIdSet.has(att.piId))throw new AppError('关联的客户水单附件无效或不属于本 Statement。',403);return {id:att.id,filename:att.filename,piId:att.piId};});
   if(proofs.length)d.remittanceProofs=[...(before.remittanceProofs||[]).filter((x:Entity)=>!proofs.some(p=>p.id===x.id)),...proofs];
   if(v.remittanceNote!==undefined)d.remittanceNote=v.remittanceNote;
   d.status='pending_review';d.submittedById=m.id;d.submittedAt=now();
  }
  else if(action==='ar-pi-statement-cancel'){
   if(before.status!=='draft')throw new AppError('仅未提交客水单的草稿 Statement 可解绑作废；若已提交查账请先由 Ivy 退回。',409);
   d.status='cancelled';d.cancelledById=m.id;d.cancelledAt=now();d.cancelReason=v.reason||'解除合并草稿';
  }
  else{if(!arModuleAdmin(s,m))throw new AppError('仅 Ivy 或应收管理员可以审核 Statement。',403);if(before.status!=='pending_review')throw new AppError('只有待审核清单可通过或退回。',409);if(action==='ar-pi-statement-approve'){currentSources(s,m,before);allocationReady(s,before);d.status='approved';d.approvedById=m.id;d.approvedAt=now();}else{if(v.reason.length<2)throw new AppError('请填写退回原因。');d.status='draft';d.rejectReason=v.reason;}}
 }
 d.customerHtml=arPiStatementDocument(d,!d.lines.some((l:Entity)=>l.sourceNeedsCorrection));d.contentHash=await sha(new TextEncoder().encode(d.customerHtml).buffer);
 const history={id:newId('ar_pi_statement_history'),kind:'ar_pi_statement_history',statementId:d.id,version:d.version,action,actorId:m.id,actor:m.name,createdAt:now(),reason:(input as any).reason||'',before:before?structuredClone(before):null,snapshot:structuredClone(d)};
 await commit(s.revision,[d,history,audit(m,d,before,action,'客户版 Statement'),{id:requestId,kind:'ar_pi_statement_request',statementId:d.id,actorId:m.id,action,fingerprint,createdAt:now()}]);
 return json({ok:true,item:dto(s,m,d)});
}
