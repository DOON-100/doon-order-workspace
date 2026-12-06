import {z} from 'zod';
import {all,now,newId,recordById,type Entity,type State,type Member} from './domain';
import {AppError,audit,commit,json} from './store';
import {arModuleAdmin} from './ar-module-access';
import {orderPiCurrencies,orderPiDay,orderPiToday,orderPiDto,orderPiVisible,orderPiWritable} from './ar-order-pi';
import {arRate,arSignedMoney} from './ar-ledger-money';
const text=(max:number)=>z.string().trim().max(max),date=text(10).refine(v=>!v||!!orderPiDay(v),'日期无效');
const schema=z.object({token:z.string().uuid(),id:text(160).min(1),version:z.number().int().positive(),customerId:text(160),teamId:text(160),piNo:text(160).min(1),currency:z.union([z.enum(orderPiCurrencies),z.literal('')]),faceAmount:text(40),issueDate:date,dueDate:date,poNo:text(300),paymentTermsRaw:text(1000),receivingAccount:text(240),exchangeRate:text(40),note:text(6000),supplementNote:text(3000).default(''),reason:text(3000).min(2)}).strict();
export async function orderPiLegacyPost(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(action!=='ar-order-pi-legacy-save')return null;
 if(!orderPiWritable(s,m))throw new AppError('没有PI维护权限。',403);
 const parsed=schema.safeParse(await req.json());if(!parsed.success)throw new AppError(parsed.error.issues.slice(0,4).map(i=>i.path.join('.')+'：'+i.message).join('；'));const v=parsed.data;
 const before=recordById(s,v.id,'ar_order_pi');if(!before||before.sourceKind!=='legacy_workbook'||!orderPiVisible(s,m,before))throw new AppError('历史PI不存在或无权维护。',403);
 const prior=recordById(s,'ar_order_pi_request_'+v.token);if(prior){if(prior.actorId!==m.id||prior.action!==action||prior.fingerprint!==JSON.stringify(v))throw new AppError('操作标识已用于其他内容。',409);return json({ok:true,idempotent:true,item:orderPiDto(s,m,before)});}
 if(before.version!==v.version)throw new AppError('PI已变化，请刷新后重新核对。',409);
 const selected=req.headers.get('X-Workspace-Team')||'';if(selected&&selected!==before.teamId)throw new AppError('PI不在当前业务组内。',403);
 const batch=recordById(s,before.sourceId,'ar_hk_import');if(!batch||batch.hash!==before.sourceHash)throw new AppError('历史原件来源已变化，请核对。',409);
 let faceAmountCents:number|null=null,exchangeRate:string;try{faceAmountCents=v.faceAmount===''?null:arSignedMoney(v.faceAmount);exchangeRate=arRate(v.exchangeRate,v.currency);}catch(e){throw new AppError((e as Error).message);}
 const coreChanged=before.customerId!==v.customerId||before.teamId!==v.teamId||before.piNo!==v.piNo||before.currency!==v.currency||before.faceAmountCents!==faceAmountCents;
 if(before.status!=='draft'&&coreChanged)throw new AppError('已生效PI的客户、票号、币种和金额已锁定；更正须另留修订依据。');
 if(before.historicalBankConfirmed){const checked={customerId:v.customerId,teamId:v.teamId,piNo:v.piNo,currency:v.currency,faceAmountCents,issueDate:v.issueDate,fixedDueDate:v.dueDate,poNo:v.poNo,paymentTermsRaw:v.paymentTermsRaw,receivingAccount:v.receivingAccount,exchangeRate};for(const [field,value] of Object.entries(checked))if(before[field]!==null&&before[field]!==undefined&&before[field]!==''&&before[field]!==value)throw new AppError('已到账记录已锁定，只能补齐空白资料、追加备注或附件。');if(v.note!==(before.note||''))throw new AppError('已到账原备注保留，请使用追加备注。');}
 const note=[v.note,v.supplementNote].filter(Boolean).join('\n');if(note.length>6000)throw new AppError('备注累计超出长度，请改为追加附件说明。');
 if((before.customerId!==v.customerId||before.teamId!==v.teamId)&&!arModuleAdmin(s,m))throw new AppError('客户及历史归属须由应收管理员核对。',403);
 const c=v.customerId?recordById(s,v.customerId,'customer_account'):null,t=v.teamId?recordById(s,v.teamId,'customer_project_team'):null;
 if(v.customerId&&!c?.active||v.teamId&&(!t?.active||!t.customerIds?.includes(v.customerId)))throw new AppError('请选择有效客户及其所属业务组。');
 if(v.issueDate&&v.issueDate>orderPiToday())throw new AppError('发票日期不能晚于今天。');
 if(all(s,'ar_order_pi').some(r=>r.id!==before.id&&r.customerId===v.customerId&&r.piNo.toLowerCase()===v.piNo.toLowerCase()&&r.currency===v.currency))throw new AppError('该客户同币种已有此PI，须核对关联。',409);
 const ready=!!c&&!!t&&!!v.currency&&faceAmountCents!==null;
 const item:Entity={...before,customerId:v.customerId,teamId:v.teamId,piNo:v.piNo,currency:v.currency,faceAmountCents,chargeCents:faceAmountCents,issueDate:v.issueDate,poNo:v.poNo,paymentTermsRaw:v.paymentTermsRaw,receivingAccount:v.receivingAccount,exchangeRate,note,fixedDueDate:v.dueDate,termSnapshot:{id:'legacy',name:v.paymentTermsRaw||'历史付款条件待补',trigger:'fixed',days:0,source:'legacy',version:1},status:ready?'registered':'draft',legacyReviewStatus:ready?'ready':'pending',version:before.version+1,updatedAt:now(),updatedById:m.id,updatedBy:m.name};
 await commit(s.revision,[item,{id:newId('ar_order_pi_history'),kind:'ar_order_pi_history',piId:item.id,customerId:item.customerId,teamId:item.teamId,version:item.version,action,actorId:m.id,actor:m.name,createdAt:now(),reason:v.reason,before:structuredClone(before),snapshot:structuredClone(item)},audit(m,item,before,action,v.reason),{id:'ar_order_pi_request_'+v.token,kind:'ar_order_pi_request',actorId:m.id,action,fingerprint:JSON.stringify(v),piId:item.id,createdAt:now()}]);
 return json({ok:true,item:orderPiDto({...s,records:s.records.map(r=>r.id===item.id?item:r)},m,item)});
}
