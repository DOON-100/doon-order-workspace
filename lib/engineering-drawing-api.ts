import {z} from 'zod';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {recordOfKind,all,indexReadState,newId,now,personnelTypeOf,type CustomerAccount,type Entity,type Member,type State} from './domain';
import {AppError,audit,commit,database,json} from './store';
import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {canReadDrawingTodos,type DrawingTodo,type DrawingTodoFeed} from './engineering-drawing-todos';
import {sha} from './workbooks';
import {isDrawingChangeType,planSopObligation} from './engineering-sop';
import {drawingRequesters,validateDrawingRequester} from './drawing-requesters';
import {drawingDeadline} from './drawing-deadline';
import {assignedDrawingCustomer,assertDrawingLifecycle,buildImportedDrawings,canApproveDrawings,canCreateDrawings,canEditDrawingRequest,canManageDrawings,canReadDrawing,createDrawing,drawingCustomers,drawingDefaultFields,drawingExecutionFields,drawingFieldsSchema,drawingRequestFields,drawingRevision,drawingSaveSchema,publicDrawing,type DrawingEvent,type EngineeringDrawing} from './engineering-drawings';

function parse<T extends z.ZodTypeAny>(schema:T,value:unknown):z.output<T>{const r=schema.safeParse(value);if(!r.success)throw new AppError(r.error.issues.slice(0,4).map(i=>`${i.path.join('.')||'内容'}：${i.message}`).join('；'));return r.data;}
const id=z.string().trim().min(1).max(800),version=z.number().int().positive();
const text=(max=3000)=>z.string().trim().max(max).default('');
function stable(value:unknown):unknown{if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)]));return value;}
async function fingerprint(value:unknown){return sha(JSON.stringify(stable(value)));}
function readable(s:State,m:Member,id:string,includeDeleted=false,allDrawings=false):EngineeringDrawing{const item=s.records.find(r=>r.id===id&&(r.kind==='engineering_drawing'||includeDeleted&&r.kind==='engineering_drawing_deleted')),r=item?{...item,kind:'engineering_drawing'} as EngineeringDrawing:undefined;if(!r||!allDrawings&&!canReadDrawing(s,m,r))throw new AppError('画图需求不存在或不在你的客户权限范围内。',403);return r;}
function current(r:EngineeringDrawing,v:number|undefined){if(r.version!==v)throw new AppError('这条画图需求已被更新，请刷新核对后再保存；本次没有覆盖。',409);}
function lifecycle(r:EngineeringDrawing){try{assertDrawingLifecycle(r);}catch(e){throw new AppError((e as Error).message);}}
function account(s:State,m:Member,customerId:string){const c=recordOfKind(s,'customer_account',customerId) as CustomerAccount|undefined;if(!c?.active)throw new AppError('请选择有效客户责任档案。');if(!canManageDrawings(m)&&!assignedDrawingCustomer(m,c))throw new AppError('只能提交明确绑定给本人的客户需求。',403);return c;}
function assignableMember(a:Member){return a.active&&personnelTypeOf(a)==='internal'&&!!a.name.trim();}
const personName=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/g,' ');
function assignmentRoster(s:State){return [
 ...['邓铠','郑忠伟','黄智翔','杨林峰'].map((name,index)=>{
  const matches=(all(s,'member') as Member[]).filter(member=>assignableMember(member)&&member.name.trim()===name);
  return {id:matches.length===1?matches[0].id:`drawing_default_${index}`,name};
 }),
 ...all(s,'engineering_drawing_person').filter(a=>a.active!==false).map(a=>({id:a.id,name:String(a.name),custom:true,version:Number(a.version)||1})),
];}
async function selectedAssignees(s:State,m:Member,r:EngineeringDrawing,before:EngineeringDrawing|null){
 const roster=assignmentRoster(s),added:Entity[]=[],selected:{id:string;name:string}[]=[];
 const previous=before?.assignees?.length?before.assignees:before?.assignee?[{id:before.assigneeId,name:before.assignee}]:[];
 for(const entry of r.assignees||[]){
  let option=entry.id?roster.find(a=>a.id===entry.id):undefined;
  if(!option&&previous.some(p=>p.id===entry.id&&p.name===entry.name))option={...entry};
  if(entry.id&&!option)throw new AppError('画图人员已停用或不存在，请刷新后重新选择。');
  if(option&&entry.name!==option.name)throw new AppError('人员姓名已变更或不匹配，请刷新后重新选择。',409);
  if(!option){
   const name=personName(entry.name);
   if(!name||name.length>40||/[\p{Cc}\p{Cf}、,，;；/\\]/u.test(entry.name))throw new AppError('请填写一个有效姓名（最多40字），多人请分别添加。');
   const matches=roster.filter(a=>personName(a.name)===name);
   if(matches.length>1)throw new AppError('有多个同名人员，请从名单中明确选择。');
   option=matches[0];
   if(!option){option={id:`drawing_person_${await sha(name)}`,name};roster.push(option);const prior=all(s,'engineering_drawing_person').find(a=>a.id===option!.id);added.push({...prior,...option,kind:'engineering_drawing_person',active:true,version:(Number(prior?.version)||0)+1,createdAt:prior?.createdAt||now(),createdBy:prior?.createdBy||m.id,updatedAt:now(),updatedBy:m.id});}
  }
  if(!selected.some(a=>a.id===option.id))selected.push({id:option.id,name:option.name});
 }
 r.assignees=selected;r.assignee=selected.map(a=>a.name).join('、');
 if(r.assignee.length>500)throw new AppError('选择的人员姓名过长，请减少人数。');
 r.assigneeId=selected.length===1&&all(s,'member').some(a=>a.id===selected[0].id)?selected[0].id:'';
 return added;
}
async function verifiedLoginUsername(m:Member){const identity=await getChatGPTUser() as {userId?:string;username?:string}|null;if(!identity?.userId||m.userId!==identity.userId)return '';const raw=identity.username!==undefined?identity.username:(m.username??'');return typeof raw==='string'?raw.trim():'';}
async function canAssignAllDrawingMembers(m:Member){return canManageDrawings(m)&&['dengkai','it_admin'].includes(await verifiedLoginUsername(m));}
function assignee(s:State,r:EngineeringDrawing,allMembers=false){
 if(!r.assigneeId)return;
 const a=recordOfKind(s,'member',r.assigneeId) as Member|undefined;
 if(!a||!(allMembers?assignableMember(a):canManageDrawings(a)))throw new AppError(allMembers?'请选择有效的系统内部人员。':'画图人员必须是有效工程画图成员。');
 if(allMembers){if(r.assignee&&r.assignee!==a.name.trim())throw new AppError('人员姓名已变更或不匹配，请刷新后重新选择。',409);r.assignee=a.name.trim();}
 else if(!r.assignee)r.assignee=a.name;
}
function pending(s:State,r:EngineeringDrawing){return all(s,'engineering_drawing_event').some(e=>e.recordId===r.id&&e.status==='pending');}
async function isDrawingOwnerAccount(m:Member){return m.active&&['dengkai','zhengzw','it_admin'].includes(await verifiedLoginUsername(m));}
async function canReviewDrawings(m:Member){return canApproveDrawings(m)&&await isDrawingOwnerAccount(m);}
function scheduledDeadline(r:Pick<EngineeringDrawing,'drawingType'|'requestedDate'>){return r.requestedDate?drawingDeadline(r.drawingType,r.requestedDate):'';}
function advance(r:EngineeringDrawing,m:Member){return {...r,version:r.version+1,updatedAt:now(),updatedBy:m.name};}
function changed(a:unknown,b:unknown){return JSON.stringify(a)!==JSON.stringify(b);}
function adoptedSopApplication(s:State,m:Member,before:EngineeringDrawing,r:EngineeringDrawing):Entity[]|null{
 const fields=['drawingType','requirement'].filter(k=>changed(r[k],before[k]));if(!fields.length)return null;
 const obligations=all(s,'engineering_sop').filter(o=>o.drawingRecordId===r.id&&o.customerId===r.customerId&&o.isCurrent&&o.sourceEventId);
 const candidates=all(s,'engineering_drawing_event').filter(e=>e.recordId===r.id&&e.customerId===r.customerId&&e.status==='accepted'&&obligations.some(o=>o.sourceEventId===e.id)).sort((a,b)=>String(b.reviewedAt||b.createdAt).localeCompare(String(a.reviewedAt||a.createdAt)));
 for(const event of candidates){
  const applied=all(s,'engineering_sop_application').filter(a=>a.eventId===event.id).flatMap(a=>a.fields||[]);
  if(fields.every(k=>!applied.includes(k)&&!changed(r[k],event.request?.[k]))){const obligation=obligations.find(o=>o.sourceEventId===event.id)!;return [{id:newId('sop_application'),kind:'engineering_sop_application',sopId:obligation.id,drawingRecordId:r.id,customerId:r.customerId,eventId:event.id,fields,actorId:m.id,createdAt:now()}];}
 }
 return null;
}
async function persist(s:State,m:Member,r:EngineeringDrawing,before:EngineeringDrawing|null,action:string,extra:Entity[]=[]){await commit(s.revision,[r,drawingRevision(r,m,action),audit(m,r,before,action,'工程画图工作台'),...extra]);return json({ok:true,record:publicDrawing(s,m,r,await isDrawingOwnerAccount(m)),item:publicDrawing(s,m,r,await isDrawingOwnerAccount(m))});}

function drawingAssignedTo(r:EngineeringDrawing,m:Member){
 if(r.assigneeId===m.id)return true;
 const name=m.name?.trim();
 if(r.assignees?.length)return r.assignees.some(p=>p.id===m.id||!!name&&p.name.trim()===name);
 return !!name&&!!r.assignee&&r.assignee.split('、').some(part=>part.trim()===name);
}

export async function drawingTodos(req:Request,s:State,m:Member){
 if(!canReadDrawingTodos(m))throw new AppError('没有画图待办读取权限。',403);
 const team=requireBusinessTeamScope(req,s,m);
 const owner=await isDrawingOwnerAccount(m),canReview=canApproveDrawings(m)&&owner;
 const name=m.name?.trim()||null;
 const {results}=await database().prepare(`
  SELECT data FROM records WHERE kind='engineering_drawing'
   AND json_extract(data,'$.approval') IS NOT '通过'
   AND coalesce(json_extract(data,'$.status'),'') NOT IN ('已完成','已交接','已取消')
   AND CASE WHEN json_extract(data,'$.status')='待审核' THEN ?=1
    ELSE json_extract(data,'$.assigneeId')=? OR instr(json_extract(data,'$.assignee'),?)>0
     OR EXISTS (SELECT 1 FROM json_each(data,'$.assignees') person
       WHERE json_extract(person.value,'$.id')=? OR instr(json_extract(person.value,'$.name'),?)>0)
   END
  ORDER BY rowid
 `).bind(canReview?1:0,m.id,name,m.id,name).all<{data:string}>();
 const candidates:EngineeringDrawing[]=[];
 for(const row of results){
  const record:EngineeringDrawing=JSON.parse(row.data);
  if(record.status==='待审核'?canReview:drawingAssignedTo(record,m))candidates.push(record);
 }
 // 选组时上下文已有客户目录。其余仅在读取权限依赖客户时核对候选客户。
 let access=s;
 if(!team&&!owner&&!canManageDrawings(m)&&candidates.length){
  const ids=[...new Set(candidates.map(r=>r.customerId).filter(Boolean))];
  const accounts=await database().prepare(
   "SELECT data FROM records WHERE kind='customer_account' AND id IN (SELECT value FROM json_each(?))"
  ).bind(JSON.stringify(ids)).all<{data:string}>();
  access=indexReadState({revision:s.revision,records:accounts.results.map(row=>JSON.parse(row.data))});
 }
 const readable=owner?candidates:candidates.filter(r=>canReadDrawing(access,m,r));
 const rows=filterBusinessTeamRows(s,readable,team).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
 const reviews:DrawingTodo[]=[],assigned:DrawingTodo[]=[];
 for(const {id,status,customerCode,drawingType,modelNo,assignee,deadline,completedDate,submittedBy,submittedAt} of rows){
  const record={id,customerCode,drawingType,modelNo,assignee,deadline,completedDate,submittedBy,submittedAt};
  if(status==='待审核')reviews.push({kind:'review',record});
  else assigned.push({kind:'assigned',record});
 }
 const feed:DrawingTodoFeed={memberId:m.id,revision:s.revision,todos:[...reviews,...assigned]};
 const response=json(feed);
 response.headers.set('Vary',businessTeamHeader);
 return response;
}

export async function engineeringDrawingGet(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['drawing-data','drawing-history'].includes(action))return null;
 if(action==='drawing-data'){
  const owner=await isDrawingOwnerAccount(m),canReview=canApproveDrawings(m)&&owner,allAssignments=await canAssignAllDrawingMembers(m);
  const records=(all(s,'engineering_drawing') as EngineeringDrawing[]).filter(r=>owner||canReadDrawing(s,m,r)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),ids=new Set(records.map(r=>r.id));
  return json({records:records.map(r=>({...publicDrawing(s,m,r,owner),canApprove:canReview})),customers:drawingCustomers(s,m).map(c=>({id:c.id,customer:c.customer,customerCode:c.customerCode,active:c.active})),
   members:(all(s,'member') as Member[]).filter(a=>canManageDrawings(a)||canApproveDrawings(a)).map(a=>({id:a.id,name:a.name,active:a.active,canManage:canManageDrawings(a),canApprove:canApproveDrawings(a)})),
   ...(allAssignments?{assignmentMembers:assignmentRoster(s)}:{}),
   requesters:canCreateDrawings(s,m)||canApproveDrawings(m)?await drawingRequesters()||[]:[],
   events:all(s,'engineering_drawing_event').filter(e=>ids.has(e.recordId)&&e.customerId===records.find(r=>r.id===e.recordId)?.customerId),
   details:all(s,'engineering_drawing_detail').filter(e=>ids.has(e.recordId)&&e.customerId===records.find(r=>r.id===e.recordId)?.customerId),
   canCreate:canCreateDrawings(s,m),canManage:canManageDrawings(m),canApprove:canReview,canToggleApproval:owner});
 }
 const owner=await isDrawingOwnerAccount(m),record=readable(s,m,new URL(req.url).searchParams.get('id')||'',true,owner);
 return json({history:all(s,'engineering_drawing_revision').filter(r=>r.recordId===record.id&&r.snapshot&&(owner||canReadDrawing(s,m,r.snapshot))).sort((a,b)=>b.version-a.version),
  events:all(s,'engineering_drawing_event').filter(e=>e.recordId===record.id&&e.customerId===record.customerId),details:all(s,'engineering_drawing_detail').filter(e=>e.recordId===record.id&&e.customerId===record.customerId)});
}

export async function engineeringDrawingPost(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['drawing-save','drawing-person-delete','drawing-delete','drawing-review','drawing-approval-toggle','drawing-event-review','drawing-detail-add','drawing-email-intake','drawing-import'].includes(action))return null;
 if(action==='drawing-person-delete'){
  if(!await canAssignAllDrawingMembers(m))throw new AppError('仅邓铠或 it_admin 账号可以删除自定义画图人员。',403);
  const input=parse(z.object({id,version}).strict(),await req.json()),before=recordOfKind(s,'engineering_drawing_person',input.id);
  if(!before)throw new AppError('只能删除手动添加的姓名，默认人员不能删除。',400);
  const priorVersion=Number(before.version)||1;
  if(before.active===false&&priorVersion===input.version+1&&before.deletedBy===m.id)return json({ok:true,deleted:true,id:before.id});
  if(before.active===false||priorVersion!==input.version)throw new AppError('人员选项已更新，请刷新后重试。',409);
  const next={...before,active:false,version:priorVersion+1,deletedAt:now(),deletedBy:m.id};
  await commit(s.revision,[next,audit(m,next,before,'删除自定义画图人员选项','工程画图工作台')]);
  return json({ok:true,deleted:true,id:before.id});
 }
 if(action==='drawing-delete'){
  const input=parse(z.object({id,version,reason:z.string().trim().min(1).max(1000)}).strict(),await req.json());
  if(!await isDrawingOwnerAccount(m))throw new AppError('仅 dengkai、zhengzw 和 it_admin 登录账号可以删除画图跟进记录。',403);
  const before=readable(s,m,input.id,true,true);
  const archived=s.records.find(r=>r.id===input.id&&r.kind==='engineering_drawing_deleted');
  if(archived){if(archived.deletedBy!==m.id||archived.version!==input.version+1||archived.deleteReason!==input.reason)throw new AppError('这条记录已删除，请刷新核对。',409);return json({ok:true,id:input.id,deleted:true,idempotent:true,version:archived.version});}
  current(before,input.version);

  const next=advance(before,m),deleted={...next,kind:'engineering_drawing_deleted',deletedAt:now(),deletedBy:m.id,deleteReason:input.reason};
  await commit(s.revision,[deleted,drawingRevision(next,m,'删除画图跟进记录：'+input.reason),audit(m,deleted,before,'删除画图跟进记录：'+input.reason,'工程画图工作台')]);
  return json({ok:true,id:input.id,deleted:true,version:deleted.version});
 }
 if(action==='drawing-email-intake')return emailIntake(s,m,await req.json());
 if(action==='drawing-import'){
  if(m.role!=='admin')throw new AppError('只有管理员可导入历史工程表。',403);
  let built:ReturnType<typeof buildImportedDrawings>;try{built=buildImportedDrawings(await req.json(),m);}catch(e){throw new AppError(e instanceof z.ZodError?e.issues.slice(0,3).map(i=>i.message).join('；'):(e as Error).message);}
  const fresh:EngineeringDrawing[]=[];
  for(const r of built.records){if(r.customerId)account(s,m,r.customerId);const existing=s.records.find(e=>e.id===r.id);if(existing){if(!['engineering_drawing','engineering_drawing_deleted'].includes(existing.kind)||existing.source?.hash!==r.source.hash||existing.source?.sheet!==r.source.sheet||existing.source?.row!==r.source.row||JSON.stringify(stable(existing.source?.rawColumns))!==JSON.stringify(stable(r.source.rawColumns)))throw new AppError('历史来源标识或原始单元格内容冲突。',409);}else fresh.push(r);}
  if(fresh.length){const ids=new Set(fresh.map(r=>r.id));await commit(s.revision,[...fresh,...built.revisions.filter(r=>ids.has(r.recordId)),...fresh.map(r=>audit(m,r,null,'导入工程画图原表','历史迁移'))]);}
  return json({ok:true,imported:fresh.length,skipped:built.records.length-fresh.length});
 }
 if(action==='drawing-save')return save(s,m,await req.json());
 if(action==='drawing-approval-toggle'){
  if(!await isDrawingOwnerAccount(m))throw new AppError('仅 dengkai、zhengzw 和 it_admin 登录账号可以勾选画图审批。',403);
  const input=parse(z.object({id,version,checked:z.boolean(),sheetStatus:z.enum(['⌛️','❗❗']).optional()}).strict(),await req.json()),before=readable(s,m,input.id);current(before,input.version);
  if((before.approval==='通过')===input.checked)throw new AppError('审批状态已变化，请刷新后核对。',409);
  if(input.checked){
   if(['已交接','已取消'].includes(before.status))throw new AppError('已交接或取消的需求不能直接确认完成。');
   if(pending(s,before))throw new AppError('邮件变更尚未核对，不能确认。',409);
  }else if(before.status==='已交接')throw new AppError('已交接图纸须先核对下游凭证，不能直接取消审批。');
  const r=advance(before,m);
  r.approval=input.checked?'通过':'待审核';r.approvalBy=input.checked?m.id:'';r.approvalAt=input.checked?now():'';r.approvalNote=input.checked?'画图跟进表勾选确认':'';
  if(!input.checked&&input.sheetStatus)r.sheetStatus=input.sheetStatus;
  r.status=input.checked?'已完成':before.legacyNeedsReview?'历史待核对':'待审核';r.legacyNeedsReview=input.checked?false:before.legacyNeedsReview;
  if(input.checked)lifecycle(r);
  return persist(s,m,r,before,input.checked?'画图跟进表勾选审批确认':'画图跟进表取消审批确认');
 }
 if(action==='drawing-review'){
  if(!await canReviewDrawings(m))throw new AppError('仅具备审图权限的指定账号（dengkai、zhengzw 或 it_admin）可以审批。',403);
  const input=parse(z.object({id,version,approval:z.enum(['通过','退回']),note:z.string().trim().min(1).max(6000)}).strict(),await req.json()),before=readable(s,m,input.id);current(before,input.version);
  if(before.status!=='待审核')throw new AppError('工程须先填写完成信息并送审，才能审批。');
  if(pending(s,before))throw new AppError('邮件变更尚未核对，不能审批。',409);
  const r=advance(before,m);r.approval=input.approval;r.approvalNote=input.note;r.approvalBy=m.id;r.approvalAt=now();r.status=input.approval==='通过'?'已完成':'画图中';r.legacyNeedsReview=false;lifecycle(r);
  return persist(s,m,r,before,'工程审图'+input.approval);
 }
 if(action==='drawing-event-review'){
  if(!canManageDrawings(m))throw new AppError('只有工程成员或管理员可核对邮件变更。',403);
  const input=parse(z.object({eventId:id,recordId:id,version,decision:z.enum(['accepted','rejected']),note:z.string().trim().min(1).max(6000)}).strict(),await req.json());
  const before=readable(s,m,input.recordId);current(before,input.version);const event=all(s,'engineering_drawing_event').find(e=>e.id===input.eventId&&e.recordId===before.id);
  if(!event)throw new AppError('邮件事件不存在。',404);if(event.status!=='pending')throw new AppError('邮件变更已核对，请刷新。',409);
  const r=advance(before,m),updated={...event,status:input.decision,reviewNote:input.note,reviewedBy:m.id,reviewedAt:now()};
  if(input.decision==='accepted'){
   if(r.status==='已取消')throw new AppError('已取消需求不能采纳变更，请先由工程明确恢复或建立新需求。',409);
   r.approval='待审核';r.approvalBy='';r.approvalAt='';r.approvalNote='';r.status='画图中';r.deliveredDate='';r.deliveryNote='';
  }
  const decision={id:newId('drawing_event_decision'),kind:'engineering_drawing_event_decision',recordId:r.id,customerId:r.customerId,eventId:event.id,decision:input.decision,note:input.note,actorId:m.id,createdAt:now()};
  const createsSop=input.decision==='accepted'&&isDrawingChangeType(event.request?.drawingType);if(createsSop&&!r.customerId)throw new AppError('请先明确绑定客户，再采纳改图并建立SOP义务。');
  const sopChanges=createsSop?planSopObligation(s,m,r,{modelNo:r.modelNo,targetVersion:'',requirement:String(event.request?.requirement||input.note)},'change_instruction',event.id).updates:[];
  return persist(s,m,r,before,'核对邮件变更（'+(input.decision==='accepted'?'已采纳':'未采纳')+'）',[updated,decision,...sopChanges]);
 }
 const input=parse(z.object({recordId:id,version,modelNo:text(3000),requirement:z.string().trim().min(1).max(12000),note:text(6000)}).strict(),await req.json()),before=readable(s,m,input.recordId);current(before,input.version);
 if(!canEditDrawingRequest(s,m,before))throw new AppError('没有追加画图明细权限。',403);
 if(['已完成','已交接','已取消'].includes(before.status))throw new AppError('已完成或关闭的需求应建立新的改图需求，不能追加未处理明细。');
 const detail={id:newId('drawing_detail'),kind:'engineering_drawing_detail',recordId:before.id,customerId:before.customerId,modelNo:input.modelNo,requirement:input.requirement,note:input.note,actorId:m.id,actor:m.name,createdAt:now()};
 const r=advance(before,m);if(r.approval==='通过'){r.approval='待审核';r.status='待审核';r.approvalAt='';r.approvalBy='';r.approvalNote='';}
 return persist(s,m,r,before,'追加画图需求明细',[detail]);
}

async function save(s:State,m:Member,body:unknown){
 const input=parse(drawingSaveSchema,body),{id:recordId,version:expected,token,tableEntry,...patch}=input,before=recordId?readable(s,m,recordId):null;
 if(before&&tableEntry!==undefined)throw new AppError('表格录入标识仅用于新增行。');
 if(before)current(before,expected);else if(!canCreateDrawings(s,m))throw new AppError('没有新建画图需求权限。',403);
 if(before&&!canManageDrawings(m)&&!canEditDrawingRequest(s,m,before))throw new AppError('没有当前画图需求的修改权限，请使用对应的审图操作。',403);
 if(!before&&!token)throw new AppError('新建需求须提供操作标识，请刷新后重试。');
 if(!before&&expected!==undefined)throw new AppError('新建需求不能指定历史版本。');
 const previous=before?Object.fromEntries(Object.keys(drawingDefaultFields()).map(k=>[k,before[k]])):{};
 if(before&&!previous.sheetStatus)previous.sheetStatus=before.source?.rawColumns?.['状态']==='❗❗'?'❗❗':'⌛️';
 const fields=parse(drawingFieldsSchema,{...drawingDefaultFields(),...previous,...patch});
 if(!before&&tableEntry&&!['customerCode','drawingType','requestedDate','newCount','revisionCount','requester','modelNo','drawingNotes','assignee','deadline','completedDate'].some(k=>String(fields[k as keyof typeof fields]??'').trim())&&fields.sheetStatus!=='❗❗')throw new AppError('空白行无需保存，请先填写内容。');
 const mutationKey=!before?`drawing_create_${await fingerprint({actorId:m.id,token})}`:'',digest=!before?await fingerprint(tableEntry?{...patch,tableEntry:true}:patch):'';
 if(!before){const prior=s.records.find(e=>e.id===mutationKey);if(prior){if(prior.fingerprint!==digest)throw new AppError('操作标识已用于不同需求，请重新核对。',409);const record=readable(s,m,prior.recordId);return json({ok:true,idempotent:true,record:publicDrawing(s,m,record,await isDrawingOwnerAccount(m)),item:publicDrawing(s,m,record,await isDrawingOwnerAccount(m))});}}
 const defaults=drawingDefaultFields(),comparison=before||defaults;
 for(const key of Object.keys(patch)){
  if(!changed(fields[key as keyof typeof fields],comparison[key as keyof typeof comparison]))continue;
  if(key==='approval')throw new AppError('审批结果只能通过独立审图操作更新。',403);
  if((drawingExecutionFields as readonly string[]).includes(key)&&!canManageDrawings(m))throw new AppError('画图执行字段由工程部门维护。',403);
  if((drawingRequestFields as readonly string[]).includes(key)&&before&&!canEditDrawingRequest(s,m,before))throw new AppError('当前状态或客户范围不允许修改需求信息。',403);
 }
 if(!before&&fields.status!=='待分配')throw new AppError('新需求从待分配开始，接单后再更新进度。');
 if(before&&fields.customerId!==before.customerId&&before.customerId)throw new AppError('已绑定客户的需求不能更换归属，请建立新需求。');
 const resolveCustomer=!before||before.tableEntry&&Object.hasOwn(patch,'customerCode');
 if(resolveCustomer&&!fields.customerId&&fields.customerCode){const matches=drawingCustomers(s,m).filter(c=>c.customerCode?.trim().toLowerCase()===fields.customerCode.trim().toLowerCase());if(matches.length>1)throw new AppError('客户编号对应多个档案，请先核对客户资料。',409);if(matches.length===1)fields.customerId=matches[0].id;}
 if(fields.customerId){const c=account(s,m,fields.customerId);if(!fields.customerCode)fields.customerCode=c.customerCode||c.customer;}
 else if(!canManageDrawings(m)||!fields.customerCode&&!tableEntry&&!before?.tableEntry)throw new AppError('请手动填写客户编号；非工程人员仍需关联本人负责的客户。');
 if(!tableEntry&&!before?.tableEntry&&(!fields.drawingType||!fields.requestedDate||!fields.requester))throw new AppError('请填写画图类型、需求日期与需求者。');
 if(!before||fields.requester!==before.requester)await validateDrawingRequester(fields.requester);
 if(before&&fields.status==='历史待核对'&&before.status!=='历史待核对')throw new AppError('历史待核对仅用于原表迁移。');
 const r:EngineeringDrawing=before?{...advance(before,m),...fields}:createDrawing(fields,m);
 if(r.status==='待审核'&&before?.status!=='待审核'){r.submittedAt=now();r.submittedBy=m.name;}
 const manualDeadline=Object.hasOwn(patch,'deadline')&&(before?fields.deadline!==before.deadline:!!fields.deadline);
 r.deadlineMode=manualDeadline?'manual':before?.deadlineMode||(before?'manual':'auto');
 const basisChanged=!before||r.requestedDate!==before.requestedDate||r.drawingType!==before.drawingType;
 if(r.deadlineMode==='auto'&&basisChanged)r.deadline=scheduledDeadline(r);
 if(!before&&tableEntry)r.tableEntry=true;
 const assignmentUpdates:Entity[]=[];
 const hasSelection=Object.hasOwn(patch,'assignees'),selectionChanged=changed(fields.assignees,before?.assignees||[]);
 const assigneeChanged=!before||fields.assigneeId!==before.assigneeId||fields.assignee!==before.assignee;
 if(hasSelection&&(selectionChanged||assigneeChanged||before&&!before.assignees?.length&&!!before.assignee)){
  if(!await canAssignAllDrawingMembers(m))throw new AppError('仅邓铠账号可以多选画图人员或添加姓名。',403);
  assignmentUpdates.push(...await selectedAssignees(s,m,r,before));
  if(before){
   const old=before.assignees?.length?before.assignees:before.assignee?[{id:before.assigneeId,name:before.assignee}]:[];
   const samePeople=old.length===r.assignees!.length&&old.every(p=>r.assignees!.some(next=>next.name===p.name&&(next.id===p.id||(!before.assignees?.length&&!p.id))));
   if(samePeople){
    r.assignee=before.assignee;r.assigneeId=before.assigneeId;
    if(before.assignees)r.assignees=before.assignees;else delete r.assignees;
    assignmentUpdates.length=0;
   }
  }
 }else if(assigneeChanged){assignee(s,r,await canAssignAllDrawingMembers(m));r.assignees=[];}
 if(before&&!before.assignees&&!r.assignees?.length)delete r.assignees;
 if(before&&hasSelection&&Object.keys(patch).every(key=>['assignee','assigneeId','assignees'].includes(key))&&r.assignee===before.assignee&&r.assigneeId===before.assigneeId&&!changed(r.assignees||[],before.assignees||[])){
  const record=publicDrawing(s,m,before,await isDrawingOwnerAccount(m));
  return json({ok:true,record,item:record});
 }
 const approvalSensitive=['drawingType','newCount','revisionCount','requirement','modelNo','drawingNotes','assigneeId','assignee','assignees','completedDate'];
 if(before?.approval==='通过'&&approvalSensitive.some(k=>changed(r[k],before[k]))){r.approval='待审核';r.approvalAt='';r.approvalBy='';r.approvalNote='';if(['已完成','已交接'].includes(r.status))r.status='待审核';r.deliveredDate='';r.deliveryNote='';}
 if(r.status==='已交接'&&pending(s,r))throw new AppError('邮件变更尚未核对，不能交接。',409);
 if(r.status!=='历史待核对'){
  const executionChanged=!before||drawingExecutionFields.filter(k=>k!=='sheetStatus').some(k=>changed(r[k],before[k]));
  if(!r.legacyNeedsReview||executionChanged)lifecycle(r);
  if(executionChanged)r.legacyNeedsReview=false;
 }
 const extra:Entity[]=[...assignmentUpdates,...(mutationKey?[{id:mutationKey,kind:'engineering_drawing_mutation',recordId:r.id,actorId:m.id,fingerprint:digest,createdAt:now()}]:[])];
 const newlyBoundTableRow=before?.tableEntry&&!before.customerId&&!!r.customerId;
 if(isDrawingChangeType(r.drawingType)&&r.customerId&&(!before||newlyBoundTableRow||['drawingType','requirement'].some(k=>changed(r[k],before[k])))){const applied=before?adoptedSopApplication(s,m,before,r):null;extra.push(...(applied||planSopObligation(s,m,r,{modelNo:r.modelNo,targetVersion:'',requirement:r.requirement||'改图需求待明确SOP版本'},'change_instruction').updates));}
 return persist(s,m,r,before,before?'更新工程画图跟进':'新建画图需求',extra);
}

const emailRequestSchema=drawingFieldsSchema.pick({customerId:true,customerCode:true,drawingType:true,requestedDate:true,newCount:true,revisionCount:true,requester:true,upstreamDepartment:true,priority:true,requirement:true}).strict();
const emailSchema=z.object({messageId:z.string().trim().min(1).max(800),itemKey:z.string().trim().min(1).max(160),threadId:text(800),sender:z.string().trim().email().max(320),subject:text(1000),receivedAt:z.string().datetime({offset:true}),recordId:z.string().trim().max(800).optional(),request:emailRequestSchema}).strict();
async function emailIntake(s:State,m:Member,body:unknown){
 if(!canManageDrawings(m))throw new AppError('邮箱接入只允许已登录的工程授权账号或管理员；此接口不是公开 webhook。',403);
 const input=parse(emailSchema,body),eventId=`drawing_event_${await fingerprint({messageId:input.messageId,itemKey:input.itemKey})}`,digest=await fingerprint(input),prior=recordOfKind(s,'engineering_drawing_event',eventId);
 if(prior){if(prior.fingerprint!==digest)throw new AppError('相同邮件及明细标识已记录不同内容，请人工核对，禁止覆盖。',409);const record=readable(s,m,prior.recordId);return json({ok:true,idempotent:true,record:publicDrawing(s,m,record,await isDrawingOwnerAccount(m)),event:prior});}
 let before:EngineeringDrawing|null=null,r:EngineeringDrawing;
 if(input.recordId){before=readable(s,m,input.recordId);if(input.request.customerId!==before.customerId)throw new AppError('邮件变更的客户与关联需求不一致。');r=advance(before,m);}
 else{const c=account(s,m,input.request.customerId);if(!input.request.drawingType||!input.request.requestedDate||!input.request.requester)throw new AppError('邮件缺少画图类型、需求日期或需求者，请先人工补充。');
  await validateDrawingRequester(input.request.requester);
  r=createDrawing(drawingFieldsSchema.parse({...input.request,customerCode:input.request.customerCode||c.customerCode||c.customer}),m,{type:'email',messageId:input.messageId,itemKey:input.itemKey,threadId:input.threadId});
  r.deadline=scheduledDeadline(r);r.deadlineMode='auto';
 }
 const event:DrawingEvent={id:eventId,kind:'engineering_drawing_event',recordId:r.id,customerId:r.customerId,messageId:input.messageId,itemKey:input.itemKey,threadId:input.threadId,sender:input.sender,subject:input.subject,receivedAt:input.receivedAt,request:input.request,fingerprint:digest,status:before?'pending':'created',reviewNote:'',actorId:m.id,createdAt:now()};
 const sopChanges=!before&&isDrawingChangeType(r.drawingType)?planSopObligation(s,m,r,{modelNo:r.modelNo,targetVersion:'',requirement:r.requirement||'邮件改图需求待明确SOP版本'},'change_instruction',event.id).updates:[];
 await commit(s.revision,[r,drawingRevision(r,m,before?'收取邮件变更（待核对）':'邮件新画图需求'),event,audit(m,r,before,before?'收取邮件变更（待核对）':'邮件新画图需求','授权邮箱接入'),...sopChanges]);
 return json({ok:true,record:publicDrawing(s,m,r,await isDrawingOwnerAccount(m)),event});
}
