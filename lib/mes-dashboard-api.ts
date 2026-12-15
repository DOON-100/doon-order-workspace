import {recordOfKind,all,canRead,clean,now,newId,personnelTypeOf,type State,type Entity,type Member,type CustomerAccount,type Order} from './domain';
import {AppError,commit,json,snapshot,actor,database,invalidateSnapshotCache} from './store';
import {assignedServiceCustomer} from './service-workspace';
import {filterBusinessTeamRows,businessTeamData,ungroupedBusinessTeam} from './business-team-scope';
import {mesHistoryPolicy,mesHistoryBatch,mesTaskRows,mesShiftDay,type MesHistory} from './mes-dashboard-history';
import {MesRangeError} from './mes-dashboard-client';
import {mesReportScope} from './mes-dashboard-config';
import {mesConfiguration,mesSettings,mesBinding,mesPages,mesQuery,mesPick,mesUnique,mesHash,mesFormatTimestamp} from './mes-dashboard-client';
import {mesDate,mesText,mesNumber,mesMachineView,mesSourceLabels,type MesRow,type MesDashboardData,type MesOptionalSource,type MesSourceStatus} from './mes-dashboard';
import {buildMesPmcMetrics} from './mes-pmc-metrics';
import {mesAdminQuery,mesAutomaticInterval,warmMesAdminQueries} from './mes-admin-query';
import {today} from './ledger';

const snapshotId='mes_dashboard_snapshot_current',statusId='mes_dashboard_status_current';
const cacheKinds=['mes_dashboard_snapshot','mes_dashboard_status'];
const reportIdentity=['wtaid','procedureNo','workorderNo'];
export const mesReadKinds=['member','customer_account','customer_project_team','customer_quote_access','order',...cacheKinds];

let refreshing=false;
async function exclusiveRefresh<T>(run:()=>Promise<T>){
 if(refreshing)throw new AppError('MES 同步正在进行，请稍后刷新看板。',409);
 refreshing=true;
 try{return await run();}finally{refreshing=false;}
}
type Lease={workerId:string;fence:number};
async function saveCache(revision:number,records:Entity[],lease?:Lease){
 if(!lease)return commit(revision,records);
 const db=database(),guard=newId('txn');
 const statements=[db.prepare("INSERT INTO transaction_guards(id,valid) VALUES(?,CASE WHEN (SELECT revision FROM workspace_revision WHERE id='main')=? AND EXISTS(SELECT 1 FROM mes_dashboard_lease WHERE id='scheduler' AND worker=? AND fence=? AND expires_at>(CAST(strftime('%s','now') AS INTEGER)*1000+1000)) THEN 1 ELSE 0 END)").bind(guard,revision,lease.workerId,lease.fence),
  ...records.map(r=>db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,data=excluded.data').bind(r.id,r.kind,JSON.stringify(r))),
  db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'"),db.prepare('DELETE FROM transaction_guards WHERE id=?').bind(guard)];
 try{await db.batch(statements);invalidateSnapshotCache();}catch(error){if(String(error).includes('revision_must_match'))throw new AppError('MES 同步租约或数据版本已变化，本次缓存未发布。',409);throw error;}
}
function scopes():Record<string,string[]>{try{const value=JSON.parse(mesText(mesSettings().DOON_MES_MEMBER_SCOPES)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
function checkAccess(m:Member){
 const configured=m.role==='admin'?[]:scopes()[m.id];
 if(!m.active||personnelTypeOf(m)!=='internal'||m.role!=='admin'&&(!Array.isArray(configured)||!configured.length))throw new AppError('尚未获授权查看 MES 看板，请联系管理员配置可查看的客户范围。',403);
 return configured;
}
function viewRows(s:State,m:Member,rows:MesRow[],team:string,configured:string[],accounts:CustomerAccount[],readable:Order[]):MesRow[]{
 if(m.role==='admin'&&!team)return rows;
 if(team&&(team.length>160||team!==ungroupedBusinessTeam&&!businessTeamData(s,m).teams.some(t=>t.id===team)))throw new AppError('业务小组不在可见范围内。',403);
 if(!rows.length)return [];
 const key=(v:unknown)=>mesText(v).toUpperCase();
 const byCode=new Map<string,CustomerAccount[]>();
 for(const account of accounts){
  const code=key(account.customerCode),group=byCode.get(code);
  if(group)group.push(account);else byCode.set(code,[account]);
 }
 if(m.role!=='admin'){
  const orderCustomers=new Set(readable.map(o=>key(o.customer)));
  const allowed=new Set(configured.filter(code=>typeof code==='string').map(key));
  for(const code of allowed){
   const matches=byCode.get(code)?.filter(a=>a.active);
   if(matches?.length!==1||!orderCustomers.has(code)&&!orderCustomers.has(key(matches[0].customer))&&!assignedServiceCustomer(s,m,matches[0]))allowed.delete(code);
  }
  rows=rows.filter(row=>allowed.has(key(row.customerNo)));
 }
 if(!team)return rows;
 return filterBusinessTeamRows(s,rows.map(row=>{
  const matches=byCode.get(key(row.customerNo));
  return {...row,customerId:matches?.length===1?matches[0].id:''};
 }),team).map(({customerId,...row})=>row);
}
async function data(s:State,m:Member,req:Request):Promise<MesDashboardData>{
 const configured=checkAccess(m),{config,message}=mesConfiguration(),binding=config?await mesBinding(config):'',saved=all(s,'mes_dashboard_snapshot').find(r=>r.id===snapshotId&&r.binding===binding),status=all(s,'mes_dashboard_status').find(r=>r.id===statusId&&r.binding===binding);
 const team=clean(req.headers.get('X-Workspace-Team')),fullScope=m.role==='admin'&&!team;
 const accounts=all(s,'customer_account') as CustomerAccount[],orders=saved?.workorders?.length?all(s,'order') as Order[]:[];
 const readable=orders.filter(order=>canRead(m,order));
 const workorders=viewRows(s,m,saved?.workorders||[],team,configured,accounts,readable),numbers=new Set(workorders.map(r=>r.workorderNo));
 const scoped=(rows:MesRow[])=>rows.filter(r=>numbers.has(r.workorderNo)).map(row=>{
  if(!('_seen' in row||'_from' in row))return row;
  const {_seen,_from,...fields}=row;
  return fields;
 });
 const readablePmcOrders=workorders.length?filterBusinessTeamRows(s,readable,team):[];
 const pmc=buildMesPmcMetrics(workorders,orders,accounts,new Set(readablePmcOrders.map(order=>order.id)),today());
 const combinedReports=new Map<string,MesRow>();
 for(const rows of [saved?.orderResults||[],saved?.procedureResults||[],saved?.reports||[]])for(const row of rows as MesRow[]){
  const key=JSON.stringify(reportIdentity.map(field=>mesText(row[field])));
  const previous=combinedReports.get(key);
  combinedReports.set(key,previous?{...previous,...row,endTime:row.endTime??previous.endTime}:row);
 }
 const reportRows=[...combinedReports.values()];
 const visibleReports=fullScope?reportRows:scoped(reportRows);

 const machines=(saved?.machines||[]) as MesRow[];
 const savedErrors=(saved?.errorReports||[]) as MesRow[];
 const day=mesDate(saved?.windowStart);
 const errorReports=savedErrors.filter(row=>{
  const number=mesText(row.workorderNo),workDate=mesDate(row.workDate);
  return !!workDate&&(!day||workDate<=day)&&(number?numbers.has(number):fullScope);
 });
 const savedMaterialUses=(saved?.materialUses||[]) as MesRow[];
 const materialUses=savedMaterialUses.filter(row=>{
  const number=mesText(row.workorderNo);
  return number?numbers.has(number):fullScope;
 });
 const sourceStatus={
  reports:getSourceStatus(status,'reports',!!saved?.reports?.length),
  machines:getSourceStatus(status,'machines',machines.length>0),
  trilights:getSourceStatus(status,'trilights',machines.some(hasLightData)),
  complish:fullScope?getSourceStatus(status,'complish',!!saved?.complishReports?.length):restrictedSource,
  oee:fullScope?getSourceStatus(status,'oee',!!saved?.oeeReports?.length):restrictedSource,
  errors:getSourceStatus(status,'errors',errorReports.length>0),
  andon:fullScope?getSourceStatus(status,'andon',!!saved?.andonReports?.length):restrictedSource,
  craft:fullScope?getSourceStatus(status,'craft',!!saved?.craftHours?.length):restrictedSource,
  materialUses:getSourceStatus(status,'materialUses',materialUses.length>0),
 };
 if(!fullScope)for(const source of ['errors','materialUses'] as const){
  sourceStatus[source]={...sourceStatus[source],message:[sourceStatus[source].message,'仅显示已获授权的关联工单。'].filter(Boolean).join(' ')};
 }
 return {configured:!!config,configurationMessage:message,canRefresh:fullScope&&!!config,syncIntervalSeconds:config?mesAutomaticInterval():null,lastSuccessAt:status?.lastSuccessAt||saved?.completedAt||'',lastAttemptAt:status?.attemptedAt||'',lastError:status?.error||'',sourceLabel:'LightMES · 独立只读来源',windowStart:saved?.windowStart||'',windowEnd:saved?.windowEnd||'',reportMessage:sourceStatus.reports.message,machineMessage:'设备台账为授权成员共享资料。三色灯为同步时刻的快照。',sourceStatus,history:fullScope?saved?.history:undefined,orderResults:fullScope?saved?.orderResults||[]:scoped(saved?.orderResults||[]),procedureResults:fullScope?saved?.procedureResults||[]:scoped(saved?.procedureResults||[]),workorders,procedures:scoped(saved?.procedures||[]),schedules:scoped(saved?.schedules||[]),reports:visibleReports,machines:machines.map(mesMachineView),complishReports:fullScope?saved?.complishReports||[]:[],oeeReports:fullScope?saved?.oeeReports||[]:[],errorReports,andonReports:fullScope?saved?.andonReports||[]:[],craftHours:fullScope?saved?.craftHours||[]:[],materialUses,pmc};
}
const sourceWindow={windowStart:'',windowEnd:''};
const restrictedSource:MesSourceStatus={state:'restricted',message:'仅全部业务小组范围的管理员可查看。',lastAttemptAt:'',lastSuccessAt:'',...sourceWindow};
function getSourceStatus(status:Entity|undefined,source:MesOptionalSource,hasLegacyRows:boolean):MesSourceStatus{
 const saved=status?.sourceStatus?.[source] as MesSourceStatus|undefined;
 if(saved)return saved;
 return {state:hasLegacyRows?'stale':'unavailable',message:hasLegacyRows?'旧缓存的取数时间和覆盖范围待核实。':'尚无成功同步的'+mesSourceLabels[source]+'数据。',lastAttemptAt:'',lastSuccessAt:'',...sourceWindow};
}
function hasLightData(row:MesRow){return !!(mesText(row.currentState)||mesText(row.updateDate)||mesText(row.onLineStatus));}
export async function mesDashboardGet(action:string,req:Request,s:State,m:Member){
 if(action!=='mes-dashboard-data')return null;
 return json(await data(s,m,req));
}
export async function mesAdminPost(req:Request){
 const authorize=async()=>{
  const m=await actor(await snapshot(['member']));
  checkAccess(m);
  if(m.role!=='admin'||clean(req.headers.get('X-Workspace-Team')))throw new AppError('仅全部业务小组范围的内部管理员可查询。',403);
  return m.id;
 };
 const user=await authorize();
 const {config,message}=mesConfiguration();
 if(!config)throw new AppError(message,409);
 const result=await mesAdminQuery(config,await req.json(),mesAutomaticInterval());
 const sameUser=user===await authorize();
 const current=mesConfiguration().config;
 if(!sameUser||!current||await mesBinding(config)!==await mesBinding(current))throw new AppError('身份或 MES 连接已变化，请重新查询。',409);
 return json(result);
}
function dedupeRows(rows:MesRow[],keyFn:(r:MesRow)=>string){
 const map=new Map<string,MesRow>();for(const r of rows){const k=keyFn(r);if(k)map.set(k,r);}return [...map.values()];
}
const scheduleIdentity=['wtid','workorderNo','procedureNo'];
function scheduleRows(rows:Record<string,unknown>[],day:string){
 const result:MesRow[]=[];
 const parents:MesRow[]=[];
 for(const raw of rows){
  if(!Array.isArray(raw.productionBackWorkcenters))throw new AppError('MES 排产子任务结构不完整。',502);
  if(mesText(raw.wopid)||!raw.productionBackWorkcenters.length){
   parents.push({wopid:mesText(raw.wopid),workorderNo:mesText(raw.workorderNo),procedureNo:mesText(raw.procedureNo)});
  }
  for(const child of raw.productionBackWorkcenters){
   if(!child||typeof child!=='object'||Array.isArray(child))throw new AppError('MES 排产子任务无效。',502);
   const row=mesPick.schedule({...raw,...child,wtid:child.wtid,workorderNo:raw.workorderNo,procedureNo:raw.procedureNo,procedureName:raw.procedureName});
   result.push({...row,_from:day});
  }
 }
 mesUnique(parents,['wopid','workorderNo','procedureNo']);
 return mesUnique(result,scheduleIdentity);
}
function mergeDated(previous:MesRow[],incoming:MesRow[],dateKey:string,start:string,end:string,keys:string[]){
 const older:MesRow[]=[],newer:MesRow[]=[];
 for(const row of previous){
  const date=mesDate(row[dateKey]);
  if(!date||date<start)older.push(row);
  else if(date>end)newer.push(row);
 }
 const rows=dedupeRows([...older,...incoming,...newer],r=>JSON.stringify(keys.map(k=>r[k]??'')));
 if(rows.length>100000)throw new AppError('MES 历史缓存超过单来源上限，请缩小回补范围。',502);
 return rows;
}
function dateInWindow(value:unknown,start:string,end:string){
 const date=mesFormatTimestamp(value,true);
 if(!date||date<start||date>end)throw new AppError('MES 报表日期与查询范围不符。',502);
 return date;
}
function timeoutLabel(value:unknown){
 const status=mesText(value).toLowerCase();
 return status==='true'||status==='1'?'超时':status==='false'||status==='0'?'正常':null;
}
// 达成率按 (起日, 止日]，安灯会跨上海自然日，OEE 包含两端。
function summaryWindow(source:'complish'|'andon'|'oee',start:string,end:string){
 return source==='complish'?{startTime:mesShiftDay(start,-1),endTime:end}:
  source==='andon'?{startDate:mesShiftDay(start,-1),endDate:mesShiftDay(end,1)}:{startDate:start,endDate:end};
}
function inAndonWindow(value:unknown,start:string,end:string){
 const day=dateInWindow(value,mesShiftDay(start,-1),mesShiftDay(end,1));
 return day>=start&&day<=end;
}
function dayWindow(date:unknown){
 if(date!==undefined&&typeof date!=='string')throw new AppError('查询日期必须是 YYYY-MM-DD 格式的文本。');
 const day=typeof date==='string'?date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 if(!/^20\d\d-\d\d-\d\d$/.test(day)||Number.isNaN(Date.parse(day))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw new AppError('请选择有效的查询日期。');
 return {startTime:day+' 00:00:00',endTime:mesShiftDay(day,1)+' 00:00:00'};
}
export async function mesDashboardPost(req:Request,m:Member){
 checkAccess(m);if(m.role!=='admin')throw new AppError('仅管理员可同步 MES 来源；查看权限不包含同步权限。',403);
 if(clean(req.headers.get('X-Workspace-Team')))throw new AppError('请切换到全部业务小组后同步 MES 来源。',409);
 const input=await req.json();if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='date'))throw new AppError('同步参数无效。');
 await exclusiveRefresh(()=>refreshMesDashboard((input as Record<string,unknown>).date,m));
 const latest=await snapshot(mesReadKinds);
 return json(await data(latest,await actor(latest),req));
}
type MesTask={lease:Lease};
export async function runMesDashboardWorker(input:MesTask,dispatch?:(task:MesTask)=>Promise<{completedAt:string}>){
 if(mesSettings().DOON_MES_SYNC_ENABLED!=='1')throw new AppError('MES 定时同步尚未启用。',503);
 const lease=input?.lease;
 if(!lease||typeof lease.workerId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(lease.workerId)||!Number.isSafeInteger(lease.fence)||lease.fence<1)throw new AppError('MES 同步租约无效。',409);
 return exclusiveRefresh(async()=>{
  if(!dispatch)return refreshMesDashboard(undefined,undefined,lease);
  try{
   const result=await dispatch({lease});
   void warmMesAdminQueries().catch(()=>{});
   return result;
  }finally{invalidateSnapshotCache();}
 });
}
async function refreshMesDashboard(date:unknown,manual?:Member,lease?:Lease){
 const window=dayWindow(date),{config,message}=mesConfiguration(),policy=mesHistoryPolicy(mesSettings());if(!config)throw new AppError(message,409);
 const binding=await mesBinding(config),attemptedAt=now();
 const deadline=Date.now()+120000;
 const verifyLease=async()=>{
  if(lease){
   if(mesSettings().DOON_MES_SYNC_ENABLED!=='1')throw new AppError('MES 定时同步已停用。',409);
   const valid=await database().prepare("SELECT 1 AS valid FROM mes_dashboard_lease WHERE id='scheduler' AND worker=? AND fence=? AND expires_at>(CAST(strftime('%s','now') AS INTEGER)*1000+1000)").bind(lease.workerId,lease.fence).first();
   if(!valid)throw new AppError('MES 同步租约已失效。',409);
  }
 };
 const beforePage=async()=>{
  if(Date.now()>=deadline)throw new AppError('MES 本轮同步超过两分钟，请缩小查询范围并核对接口耗时。',504);
  await verifyLease();
 };
 await verifyLease();
 const cached=await snapshot(cacheKinds);
 const initial=recordOfKind(cached,'mes_dashboard_snapshot',snapshotId);
 const status=recordOfKind(cached,'mes_dashboard_status',statusId);
 const prevSnap=initial?.binding===binding?initial:undefined;
 const prevStatus=status?.binding===binding?status:undefined;
 async function publicationRevision(){
  await verifyLease();
  const currentConfig=mesConfiguration().config;
  if(!currentConfig||await mesBinding(currentConfig)!==binding)throw new AppError('同步期间连接配置已变化，本次缓存未发布。',409);
  const kinds=manual?['member']:[];
  let fresh=await snapshot(kinds);
  if(fresh.revision!==cached.revision){
   fresh=await snapshot([...kinds,...cacheKinds]);
   const other=recordOfKind(fresh,'mes_dashboard_snapshot',snapshotId),latest=recordOfKind(fresh,'mes_dashboard_status',statusId);
   if(other?.contentHash!==initial?.contentHash||latest?.attemptedAt!==status?.attemptedAt||other?.binding!==initial?.binding||latest?.binding!==status?.binding)
    throw new AppError('MES 快照已经更新，请刷新看板。',409);
  }
  if(manual){
   const current=await actor(fresh);
   checkAccess(current);
   if(current.id!==manual.id||current.role!=='admin')throw new AppError('同步期间权限已变化，本次缓存未发布。',409);
  }
  return fresh.revision;
 }
 try{
  const prevRows=(key:string):MesRow[]=>Array.isArray(prevSnap?.[key])?prevSnap[key]:[];
  const queryDay=window.startTime.slice(0,10),recentStart=mesShiftDay(queryDay,1-policy.recentDays);
  const source=await mesPages(config,'orders',{workOrderStatus:config.statuses},beforePage,deadline);
  const workorders=mesUnique(source.rows.map(mesPick.order),['woid']);mesUnique(workorders,['workorderNo']);
  const currentDay=queryDay===today();
  const previousHistory=prevSnap?.history as MesHistory|undefined;
  const procedureRows=async(start:string,end:string,check:()=>Promise<void>,until:number):Promise<MesRow[]>=>{
   const result=await mesPages(config,'procedures',{startTime:start+' 00:00:00',endTime:mesShiftDay(end,1)+' 00:00:00'},check,until);
   const rows=mesUnique(result.rows.map(mesPick.procedure),['wopid']);
   return rows.map(row=>({...row,_from:start}));
  };
  const recentProcedureRows=async(start:string,end:string):Promise<MesRow[]>=>{
   try{return await procedureRows(start,end,beforePage,deadline);}
   catch(error){
    if(!(error instanceof MesRangeError)||start===end)throw error;
    const middle=mesShiftDay(start,Math.floor((Date.parse(end)-Date.parse(start))/172800000));
    const older=await recentProcedureRows(start,middle);
    return older.concat(await recentProcedureRows(mesShiftDay(middle,1),end));
   }
  };
  const recentProcedures=await recentProcedureRows(recentStart,queryDay);
  const recentSchedules:MesRow[]=[];
  for(let d=recentStart;d<=queryDay;d=mesShiftDay(d,1)){
   const scheduleSource=await mesPages(config,'schedules',dayWindow(d),beforePage,deadline);
   recentSchedules.push(...scheduleRows(scheduleSource.rows,d));
  }
  await beforePage();
  const coreCompletedAt=now(),start90=mesShiftDay(queryDay,-89);
  const recent90={windowStart:start90,windowEnd:queryDay};
  let optionalDeadline=Math.min(Date.now()+20000,deadline-3000);
  const beforeOptionalPage=async()=>{
   if(Date.now()>=optionalDeadline)throw new AppError('MES 附加来源查询已达到本轮时间上限。',504);
   await verifyLease();
  };
  const sourceStatus={} as Record<MesOptionalSource,MesSourceStatus>;
  async function readOptional<T>(name:MesOptionalSource,fallback:T,hasLegacyRows:boolean,read:()=>Promise<T>,coverage=sourceWindow,successMessage=''){
   const previous=getSourceStatus(prevStatus,name,hasLegacyRows);
   let lastAttemptAt=previous.lastAttemptAt;
   try{
    await beforeOptionalPage();
    lastAttemptAt=now();
    const rows=await read();
    if(Date.now()>=optionalDeadline)throw new AppError('MES 附加来源查询已达到本轮时间上限。',504);
    sourceStatus[name]={state:'current',message:successMessage,lastAttemptAt,lastSuccessAt:now(),...coverage};
    return rows;
   }catch{
    const available=previous.state==='current'||previous.state==='stale';
    sourceStatus[name]={...previous,lastAttemptAt,state:available?'stale':'unavailable',message:mesSourceLabels[name]+(available?'本轮未更新，保留上次数据。':'本轮未更新，暂无可用数据。')};
    return fallback;
   }
  }
  const readPages=(name:MesOptionalSource,body:Record<string,unknown>)=>mesPages(config!,name,body,beforeOptionalPage,optionalDeadline);
  const scope=mesReportScope(config);
  let reports=prevRows('reports');
  if(scope&&policy.start<=queryDay){
   const range={windowStart:policy.start,windowEnd:queryDay};
   reports=await readOptional('reports',reports,reports.length>0,async()=>{
    const source=await readPages('reports',{
     ...scope,statusList:[0,1],startTime:policy.start,endTime:mesShiftDay(queryDay,1),
    });
    return mesUnique(source.rows.map(mesPick.report),reportIdentity);
   },range,config.departmentId===null?'':'仅限指定产线和班次');
  }else{
   const previous=getSourceStatus(prevStatus,'reports',reports.length>0);
   const reason=scope?'查询日早于历史起点':'产线和班次配置不完整';
   sourceStatus.reports={...previous,state:previous.lastSuccessAt||reports.length?'stale':'unavailable',message:`报工明细本轮未更新，${reason}。`};
  }
  optionalDeadline=Math.min(Date.now()+30000,deadline-3000);
  const previousMachines=prevRows('machines');
  const machines=await readOptional('machines',previousMachines.map(row=>({...row})),previousMachines.length>0,async()=>{
   const source=await readPages('machines',{});
   return mesUnique(source.rows.map(mesPick.machine),['mid']);
  });
  const lightKey=(machine:MesRow)=>JSON.stringify([machine.mid,machine.sim]);
  const oldLights=new Map(previousMachines.filter(hasLightData).map(machine=>[lightKey(machine),machine]));
  const sims=[...new Set(machines.map(r=>mesText(r.sim)).filter(Boolean))];
  const lights=await readOptional('trilights',null,oldLights.size>0,async()=>{
   if(sourceStatus.machines.state!=='current')throw new AppError('设备台账本轮未更新。',502);
   if(!sims.length)return [];
   const result=await mesQuery(config,'trilights',{simList:sims},optionalDeadline);
   if(result.rows.length!==result.total)throw new AppError('MES 三色灯结果未完整返回。',502);
   return mesUnique(result.rows.map(row=>({
    sim:mesText(row.sim),currentState:mesText(row.currentState)||null,
    updateDate:mesFormatTimestamp(row.updateDate),
    onLineStatus:mesText(row.onLineStatus).toLowerCase()||null,
   })),['sim']);
  },sourceWindow,sims.length?'':'当前设备台账无已绑定的三色灯。');
  const lightBySim=new Map(lights?.map(row=>[mesText(row.sim),row]));
  for(const machine of machines){
   const light=lights===null?oldLights.get(lightKey(machine)):lightBySim.get(mesText(machine.sim));
   if(light){machine.currentState=light.currentState;machine.updateDate=light.updateDate;machine.onLineStatus=light.onLineStatus;}
  }

  const previousComplish=prevRows('complishReports');
  let complishReports=await readOptional('complish',previousComplish,previousComplish.length>0,async()=>{
   const period=summaryWindow('complish',start90,queryDay);
   const taskDim=await readPages('complish',{...period,status:1});
   const qtyDim=await readPages('complish',{...period,status:2});
   const mapComplish=(rows:Record<string,unknown>[],dimension:string)=>rows.map(r=>({
    sid:mesText(r.sid)||null,workDate:dateInWindow(r.workDate,start90,queryDay),departmentName:mesText(r.departmentName)||'未分配部门',
    shiftName:mesText(r.shiftName)||null,dimension,unit:mesText(r.unit)||null,taskCount:mesNumber(r.taskCount),completedTaskCount:mesNumber(r.completedTaskCount),
    unCompletedTaskCount:mesNumber(r.unCompletedTaskCount),taskQty:mesNumber(r.taskQty),completedTaskQty:mesNumber(r.completedTaskQty),
    unCompletedTaskQty:mesNumber(r.unCompletedTaskQty),completeRate:mesNumber(r.completeRate),qtyCompleteRate:mesNumber(r.qtyCompleteRate),
   }));
   return mergeDated(previousComplish,[...mapComplish(taskDim.rows,'任务维度'),...mapComplish(qtyDim.rows,'数量维度')],'workDate',start90,queryDay,['sid','workDate','dimension','departmentName','shiftName','unit']);
  },recent90);

  const previousOee=prevRows('oeeReports');
  let oeeReports=await readOptional('oee',previousOee,previousOee.length>0,async()=>{
   const source=await readPages('oee',summaryWindow('oee',start90,queryDay));
   const incoming=source.rows.map(r=>({
    mid:mesText(r.mid)||null,simDate:dateInWindow(r.simDate,start90,queryDay),departmentName:mesText(r.departmentName)||'未分配部门',
    machineNo:mesText(r.machineNo)||null,machineName:mesText(r.machineName)||null,shiftName:mesText(r.shiftName)||null,
    oeeRate:mesNumber(r.oeeRate),greenRate:mesNumber(r.greenRate),yellowRate:mesNumber(r.yellowRate),redRate:mesNumber(r.redRate),
    closeRate:mesNumber(r.closeRate),goodQty:mesNumber(r.goodQty),waitCount:mesNumber(r.waitCount),faultCount:mesNumber(r.faultCount),
   }));
   return mergeDated(previousOee,incoming,'simDate',start90,queryDay,['mid','simDate','machineNo','departmentName','shiftName']);
  },recent90);

  const previousErrors=prevRows('errorReports'),errorWindowStart=mesShiftDay(queryDay,1-policy.errorDays);
  let errorReports=await readOptional('errors',previousErrors,previousErrors.length>0,async()=>{
   const fetchedErrors:MesRow[]=[];
   for(let offset=0;offset<policy.errorDays;offset++){
    const d=mesShiftDay(queryDay,-offset);
    const errSource=await readPages('errors',{date:d});
    for(const r of errSource.rows){
     const workDate=dateInWindow(r.workDate??d,d,d);
     fetchedErrors.push({
      lwlId:mesText(r.lwlId)||JSON.stringify([workDate,r.machineNo,r.waitStartTime,r.waitReason,r.workorderNo]),
      workDate,machineNo:mesText(r.machineNo)||null,machineName:mesText(r.machineName)||null,
      waitReason:mesText(r.waitReason)||'未分类',reasonClassification:mesText(r.reasonClassification)||null,
      duration:mesNumber(r.duration),workorderNo:mesText(r.workorderNo)||null,materialNo:mesText(r.materialNo)||null,
      userName:mesText(r.userName)||null,description:mesText(r.description)||null,
     });
    }
   }
   const retained=previousErrors.filter(row=>{
    const d=mesDate(row.workDate);
    return d<errorWindowStart||d>queryDay;
   });
   return dedupeRows([...retained,...fetchedErrors],r=>mesText(r.lwlId));
  },{windowStart:errorWindowStart,windowEnd:queryDay},'覆盖范围为本轮重查的日期，较早记录来自历史缓存。');

  const previousAndon=prevRows('andonReports');
  let andonReports=await readOptional('andon',previousAndon,previousAndon.length>0,async()=>{
   const source=await readPages('andon',summaryWindow('andon',start90,queryDay));
   const incoming=source.rows.filter(r=>inAndonWindow(r.createDate,start90,queryDay)).map(r=>{
    return {
     arId:mesText(r.arId)||JSON.stringify([r.machineNo,r.createDate,r.andonTitle]),
     createDate:mesFormatTimestamp(r.createDate),machineNo:mesText(r.machineNo)||null,andonTitle:mesText(r.andonTitle)||'未分类',
     andonStatus:mesText(r.andonStatus)||null,allTime:mesNumber(r.allTime),
     responseTimeout:timeoutLabel(r.responseTimeout),processingTimeout:timeoutLabel(r.processingTimeout),
     submitName:mesText(r.submitName)||null,finishName:mesText(r.finishName)||null,
    };
   });
   return mergeDated(previousAndon,incoming,'createDate',start90,queryDay,['arId']);
  },recent90);

  const previousCraft=prevRows('craftHours');
  const craftHours=await readOptional('craft',previousCraft,previousCraft.length>0,async()=>{
   const source=await readPages('craft',{});
   return dedupeRows(source.rows.map(r=>({
    mtid:mesText(r.mtid),materialNo:mesText(r.materialNo)||null,materialDesc:mesText(r.materialDesc)||null,
    materialSpec:mesText(r.materialSpec)||null,unit:mesText(r.unit)||null,procedureName:mesText(r.procedureName)||null,
   })),r=>mesText(r.mtid));
  });

  const start30=mesShiftDay(queryDay,-29),previousMaterialUses=prevRows('materialUses');
  const materialUses=await readOptional('materialUses',previousMaterialUses,previousMaterialUses.length>0,async()=>{
   const source=await readPages('materialUses',{startTime:start30+' 00:00:00',endTime:queryDay+' 23:59:59'});
   return dedupeRows(source.rows.map(r=>{
    dateInWindow(r.useTime,start30,queryDay);
    return {
     id:mesText(r.id)||JSON.stringify([r.workorderNo,r.useMaterial,r.useTime,r.useQty]),
     useTime:mesFormatTimestamp(r.useTime),workorderNo:mesText(r.workorderNo)||null,
     departmentName:mesText(r.departmentName)||null,machineName:mesText(r.machineName)||null,
     procedureName:mesText(r.procedureName)||null,useMaterial:mesText(r.useMaterial)||null,
     useMaterialName:mesText(r.useMaterialName)||null,useQty:mesNumber(r.useQty),
     unit:mesText(r.unit)||null,batchNo:mesText(r.batchNo)||null,userName:mesText(r.userName)||null,
    };
   }),r=>mesText(r.id));
  },{windowStart:start30,windowEnd:queryDay});

  let orderResults=prevRows('orderResults'),procedureResults=prevRows('procedureResults');
  let olderProcedures:MesRow[]=[],olderSchedules:MesRow[]=[];
  let historyDeadline=Math.min(Date.now()+20000,deadline-3000);
  const readHistory=async(name:import('./mes-dashboard-history').MesHistorySource,start:string,end:string)=>{
   const check=async()=>{if(Date.now()>=historyDeadline)throw new AppError('MES 历史回补达到本批时间上限。',504);await verifyLease();};
   const pages=(collection:Parameters<typeof mesPages>[1],body:Record<string,unknown>)=>mesPages(config,collection,body,check,historyDeadline);
   const incoming:MesRow[]=[];
   if(name==='procedures'){
    const rows=await procedureRows(start,end,check,historyDeadline);
    await check();
    olderProcedures=rows;
    return;
   }
   for(let d=start;d<=end;d=mesShiftDay(d,1)){
    if(name==='schedules'){
     const result=await pages(name,dayWindow(d));
     incoming.push(...scheduleRows(result.rows,d));
    }else if(name==='orderResults'||name==='procedureResults'){
     const result=await pages(name,dayWindow(d));
     incoming.push(...mesUnique(result.rows.map(r=>{const row=mesPick.result({...r,startTime:r.taskStartTime,endTime:r.taskEndTime,departmentName:r.workshopName,queryDay:d});row.approvalLabel='未提供';return row;}),reportIdentity));
    }else if(name==='errors'){
     const result=await pages(name,{date:d});
     incoming.push(...result.rows.map(r=>({lwlId:mesText(r.lwlId)||JSON.stringify([d,r.machineNo,r.waitStartTime,r.waitReason,r.workorderNo]),workDate:dateInWindow(r.workDate??d,d,d),machineNo:mesText(r.machineNo)||null,machineName:mesText(r.machineName)||null,waitReason:mesText(r.waitReason)||'未分类',reasonClassification:mesText(r.reasonClassification)||null,duration:mesNumber(r.duration),workorderNo:mesText(r.workorderNo)||null,materialNo:mesText(r.materialNo)||null,userName:mesText(r.userName)||null,description:mesText(r.description)||null})));
    }else{
     const body=summaryWindow(name,d,d);
     const dateKey=name==='complish'?'workDate':name==='oee'?'simDate':'createDate';
     const current=name==='complish'?complishReports:name==='oee'?oeeReports:andonReports;
     for(const dimension of name==='complish'?[1,2]:[0]){
      const result=await pages(name,{...body,...(dimension?{status:dimension}:{})});
      for(const r of result.rows){
       if(name==='andon'){
        if(!inAndonWindow(r[dateKey],d,d))continue;
       }else dateInWindow(r[dateKey],d,d);
       const keys=name==='complish'?['sid','workDate','departmentName','shiftName','unit','taskCount','completedTaskCount','unCompletedTaskCount','taskQty','completedTaskQty','unCompletedTaskQty','completeRate','qtyCompleteRate']:name==='oee'?['mid','simDate','departmentName','machineNo','machineName','shiftName','oeeRate','greenRate','yellowRate','redRate','closeRate','goodQty','waitCount','faultCount']:['arId','machineNo','createDate','andonTitle','andonStatus','allTime','responseTimeout','processingTimeout','submitName','finishName'];
       const exemplar=current[0];
       const row:MesRow={};for(const key of keys){const value=r[key];if(value!==null&&value!==undefined&&!['number','string','boolean'].includes(typeof value))throw new AppError('MES 历史字段类型无效。',502);row[key]=['workDate','simDate'].includes(key)?mesDate(value):key==='createDate'?mesFormatTimestamp(value):['responseTimeout','processingTimeout'].includes(key)?timeoutLabel(value):typeof exemplar?.[key]==='number'||/Qty$|Count$|Rate$|^duration$|^allTime$/.test(key)?mesNumber(value):mesText(value)||null;}
       if(name==='complish')row.dimension=dimension===1?'任务维度':'数量维度';
       if(name==='andon'&&!row.arId)row.arId=JSON.stringify([r.machineNo,r.createDate,r.andonTitle]);
       incoming.push(row);
      }
     }
    }
   }
   await check();
   if(name==='schedules')olderSchedules=incoming;
   else if(name==='orderResults')orderResults=mergeDated(orderResults,incoming,'queryDay',start,end,reportIdentity);
   else if(name==='procedureResults')procedureResults=mergeDated(procedureResults,incoming,'queryDay',start,end,reportIdentity);
   else if(name==='errors')errorReports=mergeDated(errorReports,incoming,'workDate',start,end,['lwlId']);
   else if(name==='complish')complishReports=mergeDated(complishReports,incoming,'workDate',start,end,['sid','workDate','dimension','departmentName','shiftName','unit']);
   else if(name==='oee')oeeReports=mergeDated(oeeReports,incoming,'simDate',start,end,['mid','simDate','machineNo','departmentName','shiftName']);
   else andonReports=mergeDated(andonReports,incoming,'createDate',start,end,['arId']);
  };
  const recentResults:NonNullable<MesHistory['recent']>={};
  for(const name of ['orderResults','procedureResults'] as const){
   try{await readHistory(name,recentStart,queryDay);recentResults[name]={state:'current',through:queryDay,message:''};}
   catch{recentResults[name]={state:'stale',through:prevSnap?.history?.recent?.[name]?.through||'',message:'近期报工结果未完成，保留上次缓存。'};}
  }
  historyDeadline=Math.min(Date.now()+20000,deadline-3000);
  const history={...await mesHistoryBatch(previousHistory,policy,queryDay,readHistory,{currentDay,maxBatches:3,deadline:historyDeadline}),recent:recentResults};
  const procedures=mesTaskRows(prevRows('procedures'),olderProcedures,recentProcedures,['wopid'],previousHistory?.sources.procedures,history.sources.procedures!,queryDay,currentDay);
  const schedules=mesTaskRows(prevRows('schedules'),olderSchedules,recentSchedules,scheduleIdentity,previousHistory?.sources.schedules,history.sources.schedules!,queryDay,currentDay);

  for(const name of ['complish','oee','errors','andon'] as const){
   const progress=history.sources[name];
   if(progress?.through&&sourceStatus[name].state==='unavailable')sourceStatus[name]={...sourceStatus[name],state:'stale',message:'近期取数未完成，显示已成功回补的历史缓存。',windowStart:progress.coveredFrom||progress.start,windowEnd:progress.through,lastSuccessAt:now()};
  }

  const content={binding,history,orderResults,procedureResults,workorders,procedures,schedules,reports,machines,complishReports,oeeReports,errorReports,andonReports,craftHours,materialUses,windowStart:window.startTime,windowEnd:window.endTime};
  const contentHash=await mesHash(content);
  await saveCache(await publicationRevision(),[...(prevSnap?.contentHash===contentHash?[]:[{id:snapshotId,kind:'mes_dashboard_snapshot',...content,contentHash,completedAt:coreCompletedAt}]),
   {id:statusId,kind:'mes_dashboard_status',binding,attemptedAt,lastSuccessAt:coreCompletedAt,error:'',sourceStatus}],lease);
  return {completedAt:coreCompletedAt};
 }catch(error){
  const safe=error instanceof AppError?error.message:'MES 同步未完成，上次成功数据仍保留。';
  if(!(error instanceof AppError&&[401,403,409].includes(error.status))){
   try{await saveCache(await publicationRevision(),[{id:statusId,kind:'mes_dashboard_status',binding,attemptedAt,lastSuccessAt:prevStatus?.lastSuccessAt||prevSnap?.completedAt||'',error:safe,sourceStatus:prevStatus?.sourceStatus}],lease);}catch{}
  }
  throw new AppError(safe,error instanceof AppError?error.status:502);
 }
}
