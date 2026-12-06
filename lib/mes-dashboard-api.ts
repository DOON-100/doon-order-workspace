import {all,canRead,clean,now,newId,personnelTypeOf,type State,type Member,type CustomerAccount,type Order} from './domain';
import {AppError,commit,json,bucket,snapshot,actor} from './store';
import {assignedServiceCustomer} from './service-workspace';
import {filterBusinessTeamRows,businessTeamData,ungroupedBusinessTeam} from './business-team-scope';
import {mesConfiguration,mesSettings,mesBinding,mesPages,mesPick,mesUnique,mesHash} from './mes-dashboard-client';
import {mesText,mesOrderColumns,mesProcedureColumns,mesScheduleColumns,mesReportColumns,type MesRow,type MesDashboardData} from './mes-dashboard';

const snapshotId='mes_dashboard_snapshot_current',statusId='mes_dashboard_status_current';
let refreshing=false;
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
 return {configured:!!config,configurationMessage:message,canRefresh:m.role==='admin'&&!!config,lastSuccessAt:saved?.completedAt||'',lastAttemptAt:status?.attemptedAt||'',lastError:status?.error||'',sourceLabel:'LightMES · 独立只读来源',windowStart:saved?.windowStart||'',windowEnd:saved?.windowEnd||'',reportMessage:saved?.reportMessage||'报工明细需配置并核实产线 ID 与班次查询参数。',workorders,procedures:scoped(saved?.procedures||[]),schedules:scoped(saved?.schedules||[]),reports:scoped(saved?.reports||[])};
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
 const window=dayWindow((input as Record<string,unknown>).date),{config,message}=mesConfiguration();if(!config)throw new AppError(message,409);
 if(refreshing)throw new AppError('MES 同步正在进行，请稍后刷新看板。',409);
 refreshing=true;const binding=await mesBinding(config),attemptedAt=now();
 try{
  const source=await mesPages(config,'orders',{workOrderStatus:config.statuses});
  const workorders=mesUnique(source.rows.map(r=>mesPick(r,mesOrderColumns,['status','allProcedure'])),['woid']);mesUnique(workorders,['workorderNo']);
  const procedureSource=await mesPages(config,'procedures',window);
  const procedures=mesUnique(procedureSource.rows.map(r=>mesPick(r,mesProcedureColumns)),['wopid']);
  const scheduleSource=await mesPages(config,'schedules',window),schedules:MesRow[]=[];
  for(const raw of scheduleSource.rows){
   if(!Array.isArray(raw.productionBackWorkcenters))throw new AppError('MES 排产子任务结构不完整。',502);
   for(const child of raw.productionBackWorkcenters){if(!child||typeof child!=='object')throw new AppError('MES 排产子任务无效。',502);schedules.push(mesPick({...raw,...child,workorderNo:raw.workorderNo,procedureNo:raw.procedureNo,procedureName:raw.procedureName},mesScheduleColumns));}
  }
  mesUnique(schedules,['wtid','workorderNo','procedureNo']);
  let reports:MesRow[]=[],reportRaw:string[]=[],reportMessage='报工明细尚未启用：需核实产线 ID、班次开始和结束参数。';
  if(config.departmentId!==null&&config.shiftStart&&config.shiftEnd){
   const reportSource=await mesPages(config,'reports',{...window,did:config.departmentId,statusList:[0,1],shiftStartTime:config.shiftStart,shiftEndTime:config.shiftEnd});
   reports=mesUnique(reportSource.rows.map(r=>{const row=mesPick(r,mesReportColumns,['approveStatus']);row.approvalLabel=mesText(r.approveStatus)==='1'?'审批完成':mesText(r.approveStatus)==='0'?'审批中':'待核实（'+mesText(r.approveStatus)+'）';return row;}),['wtaid','procedureNo']);
   reportRaw=reportSource.raw;reportMessage='所选日期及已配置产线、班次范围内的报工明细；逐笔展示，不跨工序或单位相加。';
  }
  const fresh=await snapshot(),current=await actor(fresh);checkAccess(current);
  if(current.id!==m.id||current.role!=='admin'||!mesConfiguration().config||await mesBinding(mesConfiguration().config!)!==binding)throw new AppError('同步期间权限或连接配置已变化，本批次未发布。',409);
  const raw=JSON.stringify({orders:source.raw,procedures:procedureSource.raw,schedules:scheduleSource.raw,reports:reportRaw}),rawHash=await mesHash(raw),rawKey='mes-dashboard/'+crypto.randomUUID()+'.json';
  await bucket().put(rawKey,raw);const completedAt=now(),id=newId('mes_dashboard_batch');
  try{
   await commit(fresh.revision,[{id:snapshotId,kind:'mes_dashboard_snapshot',binding,workorders,procedures,schedules,reports,completedAt,windowStart:window.startTime,windowEnd:window.endTime,reportMessage,batchId:id},
    {id:statusId,kind:'mes_dashboard_status',binding,attemptedAt,error:''},
    {id,kind:'mes_dashboard_batch',binding,rawHash,rawKey,actorId:m.id,completedAt,windowStart:window.startTime,windowEnd:window.endTime,counts:{workorders:workorders.length,procedures:procedures.length,schedules:schedules.length,reports:reports.length}}]);
  }catch(error){
   // The revision guard rolls back the whole batch. Other failures can have an unknown commit outcome.
   if(error instanceof AppError&&error.status===409){
    try{await bucket().delete(rawKey);}
    catch{throw new AppError('同步版本冲突，本批次未发布；临时来源文件清理失败，请联系管理员。',503);}
   }
   throw error;
  }
  return json(await data(await snapshot(),current,req));
 }catch(error){
  // Only fixed local messages are stored; upstream text, headers and credentials never enter logs/DTOs.
  const safe=error instanceof AppError?error.message:'MES 同步未完成，上次成功数据仍保留。';
  try{const latest=await snapshot();await commit(latest.revision,[{id:statusId,kind:'mes_dashboard_status',binding,attemptedAt,error:safe}]);}catch{/* A concurrent update must not erase the previous source snapshot. */}
  throw new AppError(safe,error instanceof AppError?error.status:502);
 }finally{refreshing=false;}
}
