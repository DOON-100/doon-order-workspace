import {all,canRead,clean,now,newId,personnelTypeOf,type State,type Entity,type Member,type CustomerAccount,type Order} from './domain';
import {AppError,commit,json,snapshot,actor,database,invalidateSnapshotCache} from './store';
import {assignedServiceCustomer} from './service-workspace';
import {filterBusinessTeamRows,businessTeamData,ungroupedBusinessTeam} from './business-team-scope';
import {mesConfiguration,mesSettings,mesBinding,mesPages,mesPick,mesUnique,mesHash} from './mes-dashboard-client';
import {mesText,mesOrderColumns,mesProcedureColumns,mesScheduleColumns,mesReportColumns,type MesRow,type MesDashboardData} from './mes-dashboard';

const snapshotId='mes_dashboard_snapshot_current',statusId='mes_dashboard_status_current';
let refreshing=false;
type Lease={workerId:string;fence:number};
async function saveCache(revision:number,records:Entity[],lease?:Lease){
 if(!lease)return commit(revision,records);
 const db=database(),guard=newId('txn');
 // Fence and revision are checked in the same transaction as the two cache rows.
 const statements=[db.prepare("INSERT INTO transaction_guards(id,valid) VALUES(?,CASE WHEN (SELECT revision FROM workspace_revision WHERE id='main')=? AND EXISTS(SELECT 1 FROM mes_dashboard_lease WHERE id='scheduler' AND worker=? AND fence=? AND expires_at>(CAST(strftime('%s','now') AS INTEGER)*1000+1000)) THEN 1 ELSE 0 END)").bind(guard,revision,lease.workerId,lease.fence),
  ...records.map(r=>db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,data=excluded.data').bind(r.id,r.kind,JSON.stringify(r))),
  db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'"),db.prepare('DELETE FROM transaction_guards WHERE id=?').bind(guard)];
 try{await db.batch(statements);invalidateSnapshotCache();}catch(error){if(String(error).includes('revision_must_match'))throw new AppError('MES 同步租约或数据版本已变化，本次缓存未发布。',409);throw error;}
}
function scopes():Record<string,string[]>{try{const value=JSON.parse(mesText(mesSettings().DOON_MES_MEMBER_SCOPES)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
function checkAccess(m:Member){if(!m.active||personnelTypeOf(m)!=='internal'||m.role!=='admin'&&(!Array.isArray(scopes()[m.id])||!scopes()[m.id].length))throw new AppError('尚未获授权查看 MES 看板，请联系管理员配置可查看的客户范围。',403);}
function viewRows(s:State,m:Member,rows:MesRow[],req:Request){
 const accounts=all(s,'customer_account') as CustomerAccount[],configured=scopes()[m.id]||[];
 const key=(v:unknown)=>mesText(v).toUpperCase();
 let result=rows.filter(row=>{
  if(m.role==='admin')return true;
  if(!configured.some(code=>typeof code==='string'&&key(code)===key(row.customerNo)))return false;
  const matches=accounts.filter(a=>a.active&&key(a.customerCode)===key(row.customerNo));
  if(matches.length!==1)return false;
  const account=matches[0];
  return assignedServiceCustomer(s,m,account)||(all(s,'order') as Order[]).some(o=>canRead(m,o)&&[account.customer,account.customerCode].some(name=>key(name)===key(o.customer)));
 });
 const team=clean(req.headers.get('X-Workspace-Team'));
 if(team){
  if(team.length>160||team!==ungroupedBusinessTeam&&!businessTeamData(s,m).teams.some(t=>t.id===team))throw new AppError('业务小组不在可见范围内。',403);
  result=filterBusinessTeamRows(s,result.map(row=>{const matches=accounts.filter(a=>key(a.customerCode)===key(row.customerNo));return {...row,customerId:matches.length===1?matches[0].id:''};}),team).map(({customerId,...row})=>row);
 }
 return result;
}
async function data(s:State,m:Member,req:Request):Promise<MesDashboardData>{
 checkAccess(m);const {config,message}=mesConfiguration(),binding=config?await mesBinding(config):'',saved=all(s,'mes_dashboard_snapshot').find(r=>r.id===snapshotId&&r.binding===binding),status=all(s,'mes_dashboard_status').find(r=>r.id===statusId&&r.binding===binding);
 const workorders=viewRows(s,m,saved?.workorders||[],req),numbers=new Set(workorders.map(r=>r.workorderNo));
 const scoped=(rows:MesRow[])=>rows.filter(r=>numbers.has(r.workorderNo));
 return {configured:!!config,configurationMessage:message,canRefresh:m.role==='admin'&&!!config,lastSuccessAt:status?.lastSuccessAt||saved?.completedAt||'',lastAttemptAt:status?.attemptedAt||'',lastError:status?.error||'',sourceLabel:'LightMES · 独立只读来源',windowStart:saved?.windowStart||'',windowEnd:saved?.windowEnd||'',reportMessage:saved?.reportMessage||'报工明细需配置并核实产线 ID 与班次查询参数。',workorders,procedures:scoped(saved?.procedures||[]),schedules:scoped(saved?.schedules||[]),reports:scoped(saved?.reports||[])};
}
export async function mesDashboardGet(action:string,req:Request,s:State,m:Member){
 if(action!=='mes-dashboard-data')return null;
 return json(await data(s,m,req));
}
function dayWindow(date:unknown){
 if(date!==undefined&&typeof date!=='string')throw new AppError('查询日期必须是 YYYY-MM-DD 格式的文本。');
 const day=typeof date==='string'?date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 if(!/^20\d\d-\d\d-\d\d$/.test(day)||Number.isNaN(Date.parse(day))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw new AppError('请选择有效的查询日期。');
 const next=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 return {startTime:day+' 00:00:00',endTime:next+' 00:00:00'};
}
export async function mesDashboardPost(action:string,req:Request,s:State,m:Member){
 if(action!=='mes-dashboard-refresh')return null;
 checkAccess(m);if(m.role!=='admin')throw new AppError('仅管理员可同步 MES 来源；查看权限不包含同步权限。',403);
 if(clean(req.headers.get('X-Workspace-Team')))throw new AppError('请切换到全部业务小组后同步 MES 来源。',409);
 const input=await req.json();if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='date'))throw new AppError('同步参数无效。');
 await refreshMesDashboard((input as Record<string,unknown>).date,m);
 const latest=await snapshot(),current=await actor(latest);checkAccess(current);return json(await data(latest,current,req));
}
/** Native fixed-program task only; no employee session and no HTTP write action. */
export async function runMesDashboardWorker(input:{lease:Lease}){
 if(mesSettings().DOON_MES_SYNC_ENABLED!=='1')throw new AppError('MES 定时同步尚未启用。',503);
 const lease=input?.lease;
 if(!lease||typeof lease.workerId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(lease.workerId)||!Number.isSafeInteger(lease.fence)||lease.fence<1)throw new AppError('MES 同步租约无效。',409);
 return refreshMesDashboard(undefined,undefined,lease);
}
async function refreshMesDashboard(date:unknown,manual?:Member,lease?:Lease){
 const window=dayWindow(date),{config,message}=mesConfiguration();if(!config)throw new AppError(message,409);
 if(refreshing)throw new AppError('MES 同步正在进行，请稍后刷新看板。',409);
 refreshing=true;const binding=await mesBinding(config),attemptedAt=now();
 const deadline=Date.now()+120000;
 const beforePage=async()=>{
  if(Date.now()>deadline)throw new AppError('MES 本轮同步超过两分钟，请缩小查询范围并核对接口耗时。',504);
  if(lease){
   if(mesSettings().DOON_MES_SYNC_ENABLED!=='1')throw new AppError('MES 定时同步已停用。',409);
   const valid=await database().prepare("SELECT 1 AS valid FROM mes_dashboard_lease WHERE id='scheduler' AND worker=? AND fence=? AND expires_at>(CAST(strftime('%s','now') AS INTEGER)*1000+1000)").bind(lease.workerId,lease.fence).first();
   if(!valid)throw new AppError('MES 同步租约已失效。',409);
  }
 };
 try{
  const source=await mesPages(config,'orders',{workOrderStatus:config.statuses},beforePage);
  const workorders=mesUnique(source.rows.map(r=>mesPick(r,mesOrderColumns,['status','allProcedure'])),['woid']);mesUnique(workorders,['workorderNo']);
  const procedureSource=await mesPages(config,'procedures',window,beforePage);
  const procedures=mesUnique(procedureSource.rows.map(r=>mesPick(r,mesProcedureColumns)),['wopid']);
  const scheduleSource=await mesPages(config,'schedules',window,beforePage),schedules:MesRow[]=[];
  for(const raw of scheduleSource.rows){
   if(!Array.isArray(raw.productionBackWorkcenters))throw new AppError('MES 排产子任务结构不完整。',502);
   for(const child of raw.productionBackWorkcenters){if(!child||typeof child!=='object')throw new AppError('MES 排产子任务无效。',502);schedules.push(mesPick({...raw,...child,workorderNo:raw.workorderNo,procedureNo:raw.procedureNo,procedureName:raw.procedureName},mesScheduleColumns));}
  }
  mesUnique(schedules,['wtid','workorderNo','procedureNo']);
  let reports:MesRow[]=[],reportMessage='报工明细尚未启用：需核实产线 ID、班次开始和结束参数。';
  if(config.departmentId!==null&&config.shiftStart&&config.shiftEnd){
   const reportSource=await mesPages(config,'reports',{...window,did:config.departmentId,statusList:[0,1],shiftStartTime:config.shiftStart,shiftEndTime:config.shiftEnd},beforePage);
   reports=mesUnique(reportSource.rows.map(r=>{const row=mesPick(r,mesReportColumns,['approveStatus']);row.approvalLabel=mesText(r.approveStatus)==='1'?'审批完成':mesText(r.approveStatus)==='0'?'审批中':'待核实（'+mesText(r.approveStatus)+'）';return row;}),['wtaid','procedureNo']);
   reportMessage='所选日期及已配置产线、班次范围内的报工明细；逐笔展示，不跨工序或单位相加。';
  }
  await beforePage();
  const fresh=await snapshot();
  if(manual){const current=await actor(fresh);checkAccess(current);if(current.id!==manual.id||current.role!=='admin')throw new AppError('同步期间权限已变化，本次缓存未发布。',409);}
  if(lease&&mesSettings().DOON_MES_SYNC_ENABLED!=='1'||!mesConfiguration().config||await mesBinding(mesConfiguration().config!)!==binding)throw new AppError('同步期间连接配置已变化，本次缓存未发布。',409);
  // MES owns the historical facts. This dashboard keeps one replaceable cache,
  // never a raw-response archive or a new immutable record for every refresh.
  const content={binding,workorders,procedures,schedules,reports,windowStart:window.startTime,windowEnd:window.endTime,reportMessage};
  const contentHash=await mesHash(content),completedAt=now();
  const saved=all(fresh,'mes_dashboard_snapshot').find(r=>r.id===snapshotId);
  await saveCache(fresh.revision,[...(saved?.contentHash===contentHash?[]:[{id:snapshotId,kind:'mes_dashboard_snapshot',...content,contentHash,completedAt}]),
   {id:statusId,kind:'mes_dashboard_status',binding,attemptedAt,lastSuccessAt:completedAt,error:''}],lease);
  return {completedAt};
 }catch(error){
  // Only fixed local messages are stored; upstream text, headers and credentials never enter logs/DTOs.
  const safe=error instanceof AppError?error.message:'MES 同步未完成，上次成功数据仍保留。';
  try{const latest=await snapshot(),saved=all(latest,'mes_dashboard_snapshot').find(r=>r.id===snapshotId&&r.binding===binding),status=all(latest,'mes_dashboard_status').find(r=>r.id===statusId&&r.binding===binding);await saveCache(latest.revision,[{id:statusId,kind:'mes_dashboard_status',binding,attemptedAt,lastSuccessAt:status?.lastSuccessAt||saved?.completedAt||'',error:safe}],lease);}catch{/* A concurrent update must not erase the previous source snapshot. */}
  throw new AppError(safe,error instanceof AppError?error.status:502);
 }finally{refreshing=false;}
}
