import {z} from 'zod';
import {all,clean,newId,now,recordById,type Entity,type Member,type State} from './domain';
import {AppError,audit,commit,json} from './store';
import {arAccess,arCurrencies,arDay,arExportRowsAllowed,arToday} from './ar-workspace';
import {arModuleRecordAllowed} from './ar-module-access';
import {arMoneyMetadata,arPaymentMethods,arRate,arSignedMoney} from './ar-ledger-money';
import {sha} from './workbooks';

const id=z.string().trim().min(1).max(160),text=(n:number)=>z.string().trim().max(n).default('');
const nullableMoney=z.string().transform((v,c)=>{try{return v.trim()===''?null:arSignedMoney(v);}catch(e){c.addIssue({code:'custom',message:(e as Error).message});return z.NEVER;}});
const date=z.string().refine(v=>!!arDay(v)&&v<=arToday(),'请选择有效且不晚于今天的日期');
const common={token:z.string().uuid()},target={...common,id,version:z.number().int().positive()};
export const arLedgerSaveSchema=z.object({...common,id:id.optional(),version:z.number().int().positive().optional(),customerId:text(160),teamId:text(160),documentType:z.enum(['opening','invoice','shipment','credit','freight','tooling','drawing','advance']),documentNo:text(300),poNo:text(300).optional(),packingListNo:text(300).optional(),paymentTermsRaw:text(1000).optional(),salesNameRaw:text(200).optional(),serviceNameRaw:text(200).optional(),invoiceDate:z.string().max(10).refine(v=>!v||!!arDay(v),'发票日期无效').optional(),currency:z.union([z.enum(arCurrencies),z.literal('')]),receivingEntity:z.enum(['doon_cn','moni_cn','doon_hk','doon_jp']),asOf:z.union([date,z.literal('')]),dueDate:z.string().refine(v=>!v||!!arDay(v),'到期日无效').default(''),amount:nullableMoney,receivedAmount:nullableMoney,balanceAmount:nullableMoney,exchangeRate:text(40),baseAmount:nullableMoney.default(''),baseBalance:nullableMoney.default(''),paymentMethod:z.union([z.enum(arPaymentMethods),z.literal('')]).default(''),account:text(240),basis:z.string().trim().min(2).max(6000),note:text(10000),source:z.object({sourceKey:z.string().trim().min(1).max(300),filename:text(240),fileHash:z.string().regex(/^[a-f0-9]{64}$/).or(z.literal('')).default(''),sheet:text(100),rows:z.array(z.number().int().positive()).max(500).default([]),cells:z.array(z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,5}$/)).max(500).default([]),recordId:text(160),recordVersion:z.number().int().nonnegative().default(0)}).strict()}).strict();
const confirmSchema=z.object({...target,previewHash:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().trim().min(2).max(3000)}).strict();
const cancelSchema=z.object({...target,reason:z.string().trim().min(2).max(3000)}).strict();
function parse<T extends z.ZodTypeAny>(schema:T,input:unknown):z.output<T>{const r=schema.safeParse(input);if(!r.success)throw new AppError(r.error.issues.map(i=>i.path.join('.')+'：'+i.message).slice(0,6).join('；'));return r.data;}
function readable(s:State,m:Member,r:Entity){return arAccess(s,m).company||!!r.customerId&&!!r.teamId&&arModuleRecordAllowed(s,m,r);}
function find(s:State,m:Member,id:string){const r=recordById(s,id,'ar_ledger_document');if(!r||!readable(s,m,r))throw new AppError('历史凭据不存在或无权读取。',403);return r;}
function mapping(s:State,r:Entity,required:boolean){
 if(required&&(!arCurrencies.includes(r.currency)||!arDay(r.asOf)||r.asOf>arToday()))throw new AppError('币种或金额截至日待核对，只能保留草稿，不能确认计账。');
 const c=recordById(s,r.customerId,'customer_account'),t=recordById(s,r.teamId,'customer_project_team');
 if(r.customerId&&!c||r.teamId&&!t)throw new AppError('请选择现有客户及业务组，不能用名称替代 ID。');
 if(required&&(!c?.active||!t?.active||!t.customerIds?.includes(c.id)))throw new AppError('客户或历史所属组待映射，当前凭据只能保留草稿。');
 if(r.source.recordId){const source=recordById(s,r.source.recordId);if(!source||source.version!==r.source.recordVersion||source.customerId&&r.customerId!==source.customerId)throw new AppError('关联原记录已变化、客户不同或不存在，请重新预览。',409);}
}
function amounts(r:Entity,confirm=false){
 const {amountCents:a,receivedCents:p,balanceCents:b}=r;if(b===null){if(confirm)throw new AppError('请明确截至日余额，不能把未知当零。');return;}
 if(a!==null&&p!==null&&a-p!==b)throw new AppError('应收减累计核销须等于余额；不自动补差。');
 if(['invoice','shipment','freight','tooling','drawing'].includes(r.documentType)&&(a===null||a<0||p===null||p<0||b<0))throw new AppError('正向应收或费用须明确非负应收、核销及余额；纯预收请独立登记。');
 if(r.documentType==='credit'&&(a===null||a>=0||p!==0||b!==a))throw new AppError('退货／折让须为负数，应收及余额一致、累计核销为零；不生成现金收款。');
 if(r.documentType==='advance'&&(b>=0||a!==null||p!==null))throw new AppError('历史预收须为负余额，原应收及累计核销留空；它不是新增银行流水。');
 if(a===null&&r.baseAmountCents!==null)throw new AppError('原币应收未知时，本位币应收也须留空。');
}
function duplicate(s:State,r:Entity){if(all(s,'ar_ledger_document').some(d=>d.id!==r.id&&d.receivingEntity===r.receivingEntity&&d.customerId===r.customerId&&d.source.sourceKey===r.source.sourceKey&&!all(s,'ar_ledger_cancel').some(c=>c.documentId===d.id)))throw new AppError('该来源已有凭据，请读取原记录，不可重复登记。',409);}
const fingerprint=(r:Entity)=>sha(JSON.stringify(r));
async function dto(s:State,m:Member,r:Entity):Promise<Entity>{return {...r,...arMoneyMetadata(r,r.amountCents,r.balanceCents),cancelled:all(s,'ar_ledger_cancel').some(c=>c.documentId===r.id),customer:clean(recordById(s,r.customerId,'customer_account')?.customer),teamName:clean(recordById(s,r.teamId,'customer_project_team')?.name),previewHash:await fingerprint(r),canWrite:arAccess(s,m).canConfigure};}
export async function arLedgerGet(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['ar-ledger-data','ar-ledger-detail'].includes(action))return null;const access=arAccess(s,m);if(!access.allowed)throw new AppError('请联系管理员开通',403);
 const p=new URL(req.url).searchParams,teamId=p.get('teamId')||req.headers.get('X-Workspace-Team')||'';
 if(teamId&&!access.company&&!access.teamIds.includes(teamId))throw new AppError('没有该组权限。',403);
 if(action==='ar-ledger-detail'){const r=find(s,m,p.get('id')||'');if(teamId&&r.teamId!==teamId)throw new AppError('凭据不在当前组内。',403);return json({item:await dto(s,m,r),history:all(s,'ar_ledger_history').filter(h=>h.documentId===r.id),cancellations:all(s,'ar_ledger_cancel').filter(c=>c.documentId===r.id)});}
 const items=await Promise.all(all(s,'ar_ledger_document').filter(r=>readable(s,m,r)&&(!teamId||r.teamId===teamId)).map(r=>dto(s,m,r)));
 return json({items,canWrite:access.canConfigure,canExport:arExportRowsAllowed(s,m,items),scopeKey:JSON.stringify([m.id,access,teamId]),customers:all(s,'customer_account').filter(c=>access.company||items.some(r=>r.customerId===c.id)).map(c=>({id:c.id,customer:c.customer,customerCode:c.customerCode})),teams:all(s,'customer_project_team').filter(t=>access.company||access.teamIds.includes(t.id)).map(t=>({id:t.id,name:t.name,customerIds:t.customerIds||[]}))});
}
export async function arLedgerPost(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['ar-ledger-save','ar-ledger-confirm','ar-ledger-cancel'].includes(action))return null;if(!arAccess(s,m).canConfigure)throw new AppError('仅 Ivy 或应收管理员可维护历史凭据。',403);
 const raw=await req.json(),v=parse(action==='ar-ledger-save'?arLedgerSaveSchema:action==='ar-ledger-confirm'?confirmSchema:cancelSchema,raw) as any;
 const selected=req.headers.get('X-Workspace-Team')||'',before=v.id?find(s,m,v.id):null;if(selected&&selected!==(before?.teamId??v.teamId))throw new AppError('凭据不在当前业务组内。',403);
 const fp=await sha(JSON.stringify(v)),prior=recordById(s,'ar_ledger_request_'+v.token);
 if(prior){if(prior.actorId!==m.id||prior.action!==action||prior.fingerprint!==fp)throw new AppError('请求标识已用于其他操作。',409);return json({ok:true,idempotent:true,item:await dto(s,m,find(s,m,prior.documentId))});}
 if(before&&before.version!==v.version)throw new AppError('凭据已变化，请刷新重新核对。',409);let item:Entity,updates:Entity[]=[];
 if(action==='ar-ledger-save'){
  if(before&&before.status!=='draft')throw new AppError('已确认凭据不能覆盖金额或来源，请保留原件并追加更正。',409);
  const {token,id,version,amount,receivedAmount,balanceAmount,baseAmount,baseBalance,...fields}=v;
  let exchangeRate;try{exchangeRate=arRate(fields.exchangeRate,fields.currency);}catch(e){throw new AppError((e as Error).message);}
  item={...before,...fields,exchangeRate,id:before?.id||newId('ar_ledger_document'),kind:'ar_ledger_document',version:(before?.version||0)+1,status:'draft',amountCents:amount,receivedCents:receivedAmount,balanceCents:balanceAmount,baseAmountCents:baseAmount,baseBalanceCents:baseBalance,createdAt:before?.createdAt||now(),createdById:before?.createdById||m.id,updatedAt:now(),updatedById:m.id};mapping(s,item,false);amounts(item);duplicate(s,item);
 }else{
  if(!before)throw new AppError('凭据不存在。',404);item=before;
  if(action==='ar-ledger-confirm'){
   if(before.status!=='draft'||await fingerprint(before)!==v.previewHash)throw new AppError('凭据或预览已变化，须重新查看后确认。',409);mapping(s,before,true);amounts(before,true);duplicate(s,before);
   item={...before,status:'confirmed',version:before.version+1,confirmedAt:now(),confirmedById:m.id,updatedAt:now(),updatedById:m.id};
  }else{
   if(before.status!=='confirmed'||all(s,'ar_ledger_cancel').some(c=>c.documentId===before.id))throw new AppError('仅有效的已确认凭据可追加冲回。',409);
   updates.push({id:newId('ar_ledger_cancel'),kind:'ar_ledger_cancel',documentId:before.id,documentVersion:before.version,customerId:before.customerId,teamId:before.teamId,reason:v.reason,createdAt:now(),createdById:m.id});
  }
 }
 if(action!=='ar-ledger-cancel')updates.push(item);
 updates.push({id:newId('ar_ledger_history'),kind:'ar_ledger_history',documentId:item.id,customerId:item.customerId,teamId:item.teamId,action,reason:v.reason||v.basis,createdAt:now(),actorId:m.id,before:before?structuredClone(before):null,snapshot:structuredClone(item)},audit(m,item,before,action,v.reason||v.basis),{id:'ar_ledger_request_'+v.token,kind:'ar_ledger_request',actorId:m.id,action,fingerprint:fp,documentId:item.id,createdAt:now()});
 await commit(s.revision,updates);return json({ok:true,item:await dto({...s,records:[...s.records.filter(r=>!updates.some(u=>u.id===r.id)),...updates]},m,item)});
}
