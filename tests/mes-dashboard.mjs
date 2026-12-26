import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
const db=new DatabaseSync(':memory:'),identity=new AsyncLocalStorage(),files=new Map(),persisted=[];
for(const name of (await fs.readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())db.exec(await fs.readFile('drizzle/'+name,'utf8'));
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args;}bind(...args){return new Statement(this.sql,args);}async first(){return db.prepare(this.sql).get(...this.args)||null;}async all(){return {results:db.prepare(this.sql).all(...this.args)};}async run(){return db.prepare(this.sql).run(...this.args);}}
const settings={DB:{prepare:sql=>new Statement(sql),batch:async rows=>{db.exec('BEGIN');try{const result=rows.map(r=>db.prepare(r.sql).run(...r.args));db.exec('COMMIT');persisted.push(...rows.filter(r=>r.sql.startsWith('INSERT INTO records')).map(r=>JSON.parse(r.args[2])));return result;}catch(e){db.exec('ROLLBACK');throw e;}}},BUCKET:{put:async()=>{throw Error('MES cache must not create source files');},get:async key=>files.has(key)?{json:async()=>JSON.parse(files.get(key))}:null}};
globalThis.__mesTestIdentity=identity;globalThis.__mesTestEnv=settings;
await fs.mkdir('test-output',{recursive:true});
await build({entryPoints:['app/api/workspace/[action]/route.ts'],outfile:'test-output/mes-dashboard-api-test.mjs',bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':process.cwd()},plugins:[{name:'synthetic-mes-bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'mes-test'}));b.onResolve({filter:/chatgpt-auth$/},()=>({path:'auth',namespace:'mes-test'}));b.onLoad({filter:/.*/,namespace:'mes-test'},a=>({contents:a.path==='auth'?'export async function getChatGPTUser(){return globalThis.__mesTestIdentity.getStore()||null;}':'export const env=globalThis.__mesTestEnv;'}));}}]});
const api=await import('../test-output/mes-dashboard-api-test.mjs');
const admin={userId:'mes-admin'},sales={userId:'mes-sales'},viewer={userId:'mes-viewer'},supplier={userId:'mes-supplier'},production={userId:'mes-production'};
const insert=r=>db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)').run(r.id,r.kind,JSON.stringify(r));
for(const [id,role] of [['mes-admin','admin'],['mes-sales','sales'],['mes-viewer','viewer'],['mes-supplier','supplier'],['mes-production','production']])insert({id,kind:'member',userId:id,username:id,name:'Synthetic '+role,email:id+'@test.invalid',role,customers:[],active:true,personnelType:'internal',createdAt:'2026-01-01'});
insert({id:'mes-customer-a',kind:'customer_account',customer:'Synthetic A',customerCode:'A',active:true,salesMemberIds:['mes-sales']});
insert({id:'mes-customer-b',kind:'customer_account',customer:'Synthetic B',customerCode:'B',active:true,salesMemberIds:[]});
insert({id:'mes-team-a',kind:'customer_project_team',name:'Synthetic team A',active:true,customerIds:['mes-customer-a'],leaderIds:[],salesMemberIds:['mes-sales'],serviceMemberIds:[]});
insert({id:'existing-order',kind:'order',version:7,customer:'Synthetic A',orderNo:'OLD',quantity:23,ledger:{columns:{BF:'4'},sourceHash:'synthetic'}});
insert({id:'existing-report',kind:'report',version:2,lineId:'existing-order',quantity:9,approval:'已审批'});
insert({id:'existing-original',kind:'attachment',lineId:'existing-order',hash:'synthetic-original-hash',fileKey:'synthetic-original'});
const pmcKit={AC:'2025-12-01',AD:'-',AE:'2025-12-02'};
function insertPmc(id,orderNo,columns,overrides={}){
 const {customerCode='A',...order}=overrides;
 insert({id:'existing-pmc-'+id,kind:'order',version:1,customer:'Synthetic '+customerCode,orderNo,quantity:10,
  lifecycle:'active',sourceStatus:'正式订单',plannedDate:'2025-12-05',
  ledger:{columns:{A:'度昂',C:customerCode,...columns},sourceHash:'synthetic-pmc'},...order});
}
insertPmc('shared-1','SYN-MES-000',{BF:'0',...pmcKit},{drawing:'SYN-DRAWING-1',ownerUsername:'mes-sales'});
insertPmc('shared-2','SYN-MES-000',{BF:'4'},{drawing:'SYN-DRAWING-2',quantity:3,lifecycle:'archived'});
insertPmc('coded','2026-A-001-01',{BF:'10',BG:'2025-12-05',...pmcKit},{ownerUsername:'mes-sales'});
insertPmc('outsource','2026-A-001-01',{A:'Synthetic outside factory',BF:'0'});
insertPmc('cancelled','2026-A-001-01',{BF:'0'},{sourceStatus:'已取消'});
insertPmc('blank','SYN-MES-002',{BF:'',BG:'2025-12-03',AC:'2025-02-30'});
insertPmc('late','SYN-MES-003',{BF:'10',BG:'2025-12-06',...pmcKit});
insertPmc('conflict-1','SYN-MES-005',{BF:'10'});
insertPmc('conflict-2','SYN-MES-006',{BF:'10'});
insertPmc('customer-po','PMC-SYN-007',{BF:'10',BG:'2099-01-01',...pmcKit},{customerPO:'PO-SYN-007'});
insertPmc('archive-conflict-1','SYN-MES-008',{BF:'10',BG:'2025-12-05',...pmcKit},{drawing:'SYN-DUPLICATE'});
insertPmc('archive-conflict-2','SYN-MES-008',{BF:'10',BG:'2025-12-05',...pmcKit},{drawing:'SYN-DUPLICATE',lifecycle:'archived'});
insertPmc('other-customer','SYN-MES-010',{C:'',BF:'10',BG:'2025-12-05',...pmcKit},{customerCode:'B'});
insertPmc('wrong-customer','SYN-MES-011',{BF:'10'},{customerCode:'B'});
insertPmc('no-ledger','SYN-MES-012',{}, {ledger:undefined});
insertPmc('partial','SYN-MES-012',{BF:'5'});
insertPmc('bad-inbound','SYN-MES-013',{BF:'-'});
insertPmc('bad-order-qty','SYN-MES-014',{BF:'0'},{quantity:0});
insertPmc('bad-unit','SYN-MES-015',{BF:'2'},{unit:'付'});
insertPmc('missing-bf','SYN-MES-016',{},{unit:'副'});
insertPmc('over-inbound','SYN-MES-016',{BF:'12'},{unit:'副'});
insertPmc('over-limit','SYN-MES-017',{BF:''},{quantity:Number.MAX_SAFE_INTEGER});
insertPmc('over-limit-extra','SYN-MES-017',{BF:'0'});
files.set('synthetic-original',Buffer.from('Synthetic immutable original attachment bytes.'));
const legacyRaw=JSON.stringify({synthetic:'Historical MES source retained without new archives'});
files.set('mes-dashboard/legacy.json',legacyRaw);
const legacyBatch={id:'legacy-mes-batch',kind:'mes_dashboard_batch',rawKey:'mes-dashboard/legacy.json',rawHash:createHash('sha256').update(legacyRaw).digest('hex')};insert(legacyBatch);
const originalFiles=new Map(files);
const originalBytes=Buffer.from(files.get('synthetic-original'));
const original=()=>db.prepare("SELECT data FROM records WHERE id LIKE 'existing-%' ORDER BY id").all();
const before=original();let calls=[],mode='',blockedResolve;
const deniedSources=new Set(),removedErrors=new Set();
const realNow=Date.now;
let requestTime=realNow();
const simulatedNow=()=>requestTime;
const workorders=Array.from({length:131},(_,i)=>({woid:i===0?'BIG_ID':String(i+100),workorderNo:'SYN-MES-'+String(i).padStart(3,'0'),customerNo:i===10?'B':'A',materialNo:'MAT-'+i,materialDesc:'Synthetic product '+i,materialSpec:'Synthetic spec',unit:i===2?'PCS':'副',planQty:i===1?null:100,completedQty:i===1?0:i===2?100:12,status:i===2?9:i===3?2:3,currentProcedure:i===2?'':'包装',endTime:'2020-01-01 00:00:00',actualCompleteTime:i===2?'2026-12-01 12:00:00':null,remark:i===130?'ONLY-LAST-PAGE '+('完整备注\n'.repeat(80)):'Synthetic note',customerRequirement:'Synthetic requirement',errorInfo:i===3?'Synthetic exception':'',allProcedure:'焊接 → 包装'}));
workorders[0].createTime=' 2026-12-05T19:02:03Z ';
workorders[0].planFollowWordNo='SYN-FOLLOW-000';
for(const [i,row] of workorders.entries()){
  if(i===1){row.workorderNo='2026-A-001-01-1';row.remark='2026-A-001-01';continue;}
  row.orderNumber=row.workorderNo;
}
workorders[4].orderNumber=workorders[0].orderNumber;
workorders[5].remark=workorders[6].orderNumber;
workorders[7].orderNumber=null;
workorders[7].remark='PO-SYN-007';
const reportEndpoint='selectWorkorderTaskActionStatistics';
const reportBodies=()=>calls.filter(request=>request.name===reportEndpoint).map(request=>request.body);
const reportRequest={startTime:'2026-12-06',endTime:'2026-12-07',statusList:[0,1],shiftStartTime:'',shiftEndTime:'',pageNum:1,pageSize:1000};
const reportRows=[
 {wtaid:1,workorderNo:'SYN-MES-000',procedureNo:'P1',procedureName:'包装',unit:'副',goodQty:12,approveStatus:'1'},
 {wtaid:2,workorderNo:'SYN-MES-010',procedureNo:'P2',procedureName:'焊接',unit:'PCS',goodQty:20,approveStatus:'0'},
];
const historyReports=[
 {...reportRows[0],wtaid:'SYN-RESULT',approveStatus:'审批完成',goodQty:6},
 {...reportRows[1],approveStatus:'审批中（合成附加信息）'},
 {...reportRows[0],wtaid:3,approveStatus:1},
 {...reportRows[1],wtaid:4,approveStatus:0},
 {...reportRows[1],wtaid:5,approveStatus:'审批中(合成附加信息)'},
];
const approvalStates=rows=>rows.map(row=>[row.approveStatus,row.approvalLabel]);
const fakeFetch=async(url,init)=>{
 requestTime+=160;
 assert.match(String(url),/^https:\/\/mes\.test\/lightmesapi\/open\//);
 assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.headers.AccessKeyId,'synthetic-key-id');assert.equal(init.headers.AccessKeySecret,'synthetic-key-secret');
 const body=JSON.parse(init.body),name=String(url).split('/').at(-1);calls.push({name,body});
 assert(['selectWorkorderReportDataByTime','selectProceduresReportDataByTime','filterWorkorder','selectWorkorderProcedure','selectProductionBackParamsByTime','selectWorkorderTaskActionStatistics','getMachineList','getTrilightCurrentColorList','selectComplishReport','selectOeeReport','selectErrorReport','andonApiController','queryCraftHours'].includes(name));
 if(mode==='network')throw Error('synthetic-key-secret must never appear');
 if(mode==='hold'&&name==='filterWorkorder')await new Promise(resolve=>{blockedResolve=resolve;});
 if(deniedSources.has(name))return new Response('synthetic upstream text must not escape',{status:403});
 if(mode==='optional-timeout'&&name==='getMachineList')Date.now=()=>requestTime+121000;
 const machines=[{mid:'9001',machineNo:'M1',machineName:'Synthetic machine 1',sim:'SIM-1',status:1,departmentName:'板材车间 / 开料'},{mid:'9002',machineNo:'M2',machineName:'Synthetic machine 2',sim:'SIM-2',status:1,departmentName:'CNC / CNC线'},{mid:'9003',machineNo:'M3',machineName:'Synthetic machine 3',sim:'',status:0,departmentName:'包装车间 / 包装线'}];
 const trilights=[{sim:'SIM-1',currentState:'001',updateDate:1764988800000,onLineStatus:true},{sim:'SIM-2',currentState:'100',updateDate:1764988800000,onLineStatus:false}];
 const summaryDay=name==='andonApiController'?new Date(Date.parse(body.endDate)-86400000).toISOString().slice(0,10):(body.endDate||body.endTime||'2026-12-06').slice(0,10);
 const summaryInstant=Date.parse(summaryDay+'T00:30:00+08:00');
 const complishRows=[{sid:'C1',shiftName:'白班',workDate:summaryInstant,departmentName:'CNC线',unit:'副',taskCount:10,completedTaskCount:6,unCompletedTaskCount:4,taskQty:100,completedTaskQty:60,unCompletedTaskQty:40,completeRate:60,qtyCompleteRate:60}];
 const oeeRows=[{mid:'9002',departmentName:'CNC/CNC线',machineNo:'M2',machineName:'Synthetic machine 2',simDate:new Date(summaryInstant).toISOString(),shiftName:'白班',oeeRate:52.5,greenRate:60,yellowRate:10,redRate:5,closeRate:25,goodQty:60,faultCount:0}];
 const stop={lwlId:'E1',machineNo:'M2',machineName:'Synthetic machine 2',workDate:body.date,waitReason:'调机',reasonClassification:'工艺',duration:25,workorderNo:'SYN-MES-000',materialNo:'MAT-0',userName:'Op',description:'Synthetic stop'};
 const errorRows=(body.date==='2026-12-06'?[stop,{...stop,lwlId:'E-B',workorderNo:'SYN-MES-010',materialNo:'MAT-10',userName:'Synthetic other customer',description:'Other scope stop'},{...stop,lwlId:'E-U',workorderNo:null,description:'Unlinked stop'}]:body.date==='2026-11-23'?[{...stop,lwlId:'E-OLD'}]:[]).filter(row=>!removedErrors.has(row.lwlId));
 const andonRows=[{arId:'A1',machineNo:'M2',createDate:summaryDay+' 09:00:00',andonTitle:'首检确认',andonStatus:'已完成',allTime:12,responseTimeout:'0',processingTimeout:false,submitName:'Op',finishName:'QA'},
  {arId:'outside',createDate:body.endDate+' 01:00:00'}];
 const craftRows=[{mtid:'MT1',materialNo:'MAT-0',materialDesc:'Synthetic product 0',materialSpec:'Synthetic spec',unit:'副',procedureName:'焊接 → 包装'}];
 let rows=name==='filterWorkorder'?workorders:name==='selectWorkorderProcedure'?[{wopid:1,workorderNo:'SYN-MES-000',procedureNo:'P1',procedureName:'包装',planQty:100,pendingQty:10,arrangedQty:90,completedQty:12}]:name==='selectProductionBackParamsByTime'?[{wopid:1,workorderNo:'SYN-MES-000',procedureNo:'P1',procedureName:'包装',productionBackWorkcenters:[{wtid:'S1',workcenterName:'Synthetic WC',machineNo:'M1',machineName:'Synthetic machine',planQty:90,workDate:'2026-12-06',estimatedStartTime:'2026-12-06 08:00:00',estimatedEndTime:'2026-12-06 18:00:00'}]}]:name==='getMachineList'?machines:name==='getTrilightCurrentColorList'?trilights:name==='selectComplishReport'?complishRows:name==='selectOeeReport'?oeeRows:name==='selectErrorReport'?errorRows:name==='andonApiController'?andonRows:name==='queryCraftHours'?craftRows:[];
 if(name===reportEndpoint){
  if(mode==='incomplete-reports'&&body.pageNum===2)return new Response('synthetic upstream text',{status:502});
  rows=mode==='incomplete-reports'?Array.from({length:1001},(_,index)=>({...reportRows[0],wtaid:'partial-'+index})):mode==='history-results'?historyReports:reportRows;
 }
 if(['selectWorkorderReportDataByTime','selectProceduresReportDataByTime'].includes(name))rows=mode==='history-results'?[{wtaid:'SYN-RESULT',workorderNo:'SYN-MES-000',procedureNo:'P1',unit:'副',goodQty:6,taskEndTime:body.startTime,workDate:body.startTime.slice(0,10)},{wtaid:'SYN-RESULT-OLD',workorderNo:'SYN-HISTORY-ONLY',procedureNo:'P2',unit:'副',goodQty:3,workDate:body.startTime.slice(0,10)}]:[];
 if(mode==='shared-task'&&['selectWorkorderReportDataByTime','selectProceduresReportDataByTime'].includes(name)){
  rows=['SYN-MES-000','SYN-MES-010'].map(workorderNo=>({wtaid:'shared',workorderNo,procedureNo:'P1',taskEndTime:body.startTime,goodQty:1}));
 }
 if(mode==='empty-detail'&&['selectWorkorderProcedure','selectProductionBackParamsByTime'].includes(name))rows=[];
 let total=rows.length;if(name==='filterWorkorder'&&mode==='changing'&&body.pageNum>1)total++;
 const unpaged=['selectWorkorderReportDataByTime','selectProceduresReportDataByTime'].includes(name);
 if(unpaged)assert.deepEqual(Object.keys(body).sort(),['endTime','startTime']);
 if(name!=='getTrilightCurrentColorList'&&!unpaged)rows=rows.slice((body.pageNum-1)*body.pageSize,body.pageNum*body.pageSize);
 if(name==='filterWorkorder'&&mode==='duplicate'&&body.pageNum===2)rows=[workorders[0],...rows.slice(1)];
 return new Response(JSON.stringify({success:true,code:1000,totalItems:unpaged?undefined:total,data:rows}).replace('"BIG_ID"','9223372036854775806'),{headers:{'Content-Type':'application/json'}});
};
const realFetch=globalThis.fetch;globalThis.fetch=fakeFetch;Date.now=simulatedNow;
const results=[];function pass(message){results.push(message);console.log('PASS '+message);}
async function checkPmcOrderMatching(){
 const bundle=await build({entryPoints:['lib/mes-pmc-metrics.ts'],bundle:true,platform:'node',format:'esm',write:false});
 const {buildMesPmcMetrics}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
 const sourceHash=createHash('sha256').update('Synthetic PMC order sheet').digest('hex');
 const base='2026-C7-001';
 const accounts=[{customer:'Synthetic C7',customerCode:'C7'}];
 const work=(workorderNo,fields={})=>({workorderNo,customerNo:'C7',materialNo:'DN101',...fields});
 const line=(id,orderNo,fields={},ledger={})=>({
  id,kind:'order',orderNo,customer:'Synthetic C7',sourceStatus:'正式订单',lifecycle:'active',
  drawing:'DN101TI',color:'SYN-COLOR',lens:'SYN-LENS',batch:'',quantity:20,unit:'副',
  ledger:{sourceHash,sheet:'动态表',sourceRow:7,columns:{A:'度昂',C:'C7',BF:'5'},...ledger},...fields,
 });
 const lookup=(task,orders,readable=orders.map(o=>o.id))=>buildMesPmcMetrics([task],orders,accounts,new Set(readable),'2026-12-01');
 function linked(task,orders){
  const data=lookup(task,orders);
  assert.equal(data.orders.length,1,task.workorderNo);
  assert.equal(data.links[task.workorderNo],data.orders[0].key);
  return data.orders[0];
 }
 function unlinked(task,orders,readable){
  const data=lookup(task,orders,readable);
  assert.deepEqual(data.orders,[],task.workorderNo);
  assert.deepEqual(data.links,{},task.workorderNo);
 }
 const repeat=work(base+' 复色1-3');
 const repeatLine=line('repeat',base+'-复色1');
 const split=work(base+'-01-3');
 const sample=line('sample',base+'-01销售办');
 const bulk=line('bulk',base+'-01大货');
 const combined=work(base+' 销售办单,'+base+'大货单-3');
 const main=line('main',base);
 for(const [task,order] of [
  [repeat,repeatLine],[split,sample],[work(base+'-02-3'),line('bulk-2',base+'-02大货',{drawing:'DN101-TI'})],
  [combined,main],
 ]){
  const match=linked(task,[order]);
  assert.equal(match.orderNo,order.orderNo);
  assert.equal(match.inboundShortage,15);
 }
 const exact=line('exact',base+'-01',{drawing:'OTHER'});
 assert.equal(linked(split,[sample,exact]).orderNo,exact.orderNo);
 unlinked(split,[sample,exact],[sample.id]);
 assert.equal(lookup(split,[sample,exact],[sample.id]).unmatchedReasons,undefined);
 assert.equal(lookup(work('TEST',{customerNo:''}),[]).unmatchedReasons.TEST,'MES 工单缺少客户代码');
 unlinked(split,[sample,bulk]);
 unlinked(split,[sample,bulk],[sample.id]);
 unlinked(split,[sample,line('second',sample.orderNo,{color:'OTHER'})],[sample.id]);
 unlinked({...split,customerNo:'C8'},[sample]);
 unlinked({...split,materialNo:'DN102'},[sample]);
 unlinked(repeat,[line('other-repeat',base+'-复色2')]);
 unlinked(split,[line('other-split',base+'-02销售办')]);
 unlinked(split,[{...sample,ledger:undefined}]);
 unlinked(split,[{...sample,sourceStatus:'待正式订单确认'}]);
 unlinked(work(base+' 销售办单,2026-C7-002大货单-3'),[main]);
 unlinked(combined,[main,line('other-bulk',base+'大货')]);
 const onePart=line('one-part',base+' 销售办单');
 unlinked(combined,[onePart]);
 unlinked(combined,[main,onePart]);
 for(const no of ['C7-001-01-3','2026-C8-001-01-3','2026-C7-001-01-X',base+'-01-3尾注']){
  unlinked(work(no),[sample]);
 }
 pass('MES 仅在无精确关联时按完整工单号、同客户及图号补查唯一的正式 PMC 台账，歧义和权限不足均不关联。');

 const task=work(base+'-3');
 const draft=line('draft',base,{ledger:undefined,sourceStatus:'待正式订单确认',workflowStatus:'业务待提交',stage:'待下达'});
 for(const orders of [[draft,main],[main,draft]]){
  const result=linked(task,orders);
  assert.deepEqual([result.lineCount,result.inboundShortage],[1,15]);
 }
 assert.equal(linked(task,[main,{...draft,submittedAt:'2026-11-01T00:00:00Z'}]).inboundShortage,null);
 const archived=line('archived',base,{lifecycle:'archived',quantity:10},{sourceRow:8,columns:{A:'度昂',C:'C7',BF:'10'}});
 for(const orders of [[main,archived],[archived,main]]){
  const result=linked(task,orders);
  assert.deepEqual([result.lineCount,result.inboundShortage,result.lineConflict,result.inboundTimeliness],[2,15,true,null]);
  assert.equal(result.shortageReason,undefined);
 }
 const change=(row,ledger)=>({...row,ledger:{...row.ledger,...ledger}});
 const invalidHash='z'.repeat(64);
 for(const pair of [
  [main,change(archived,{sourceRow:7})],[main,change(archived,{sourceRow:0})],
  [main,change(archived,{sheet:'另一工作表'})],[main,change(archived,{sourceHash:'f'.repeat(64)})],
  [change(main,{sourceHash:invalidHash}),change(archived,{sourceHash:invalidHash})],
  [main,{...archived,identityHistory:[{orderNo:base,drawing:'OLD-DRAWING'}]}],
  [main,change(archived,{columns:{...archived.ledger.columns,BF:'9'}})],
  [{...main,quantity:10},archived],
 ]){
  const result=linked(task,pair);
  assert.equal(result.lineConflict,true);
  assert.equal(result.inboundShortage,null);
 }
 pass('未提交草稿不影响正式台账。同一原件同表的不同有效行、数量不同且归档已足量时可分行计算欠数，时效和齐料仍保留冲突标记。');
}
async function call(action,body,user=admin,headers={}){return identity.run(user,()=>api[body===undefined?'GET':'POST'](new Request('https://workspace.test/api/workspace/'+action,{method:body===undefined?'GET':'POST',headers:{Origin:'https://workspace.test','Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)}),{params:Promise.resolve({action:action.split('?')[0]})}));}
async function ok(action,body,user=admin,headers){const response=await call(action,body,user,headers),data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;}
try{
 await checkPmcOrderMatching();
 assert.equal((await call('mes-dashboard-data',undefined,null)).status,401);
 const external={userId:'mes-external'};
 insert({id:external.userId,kind:'member',userId:external.userId,username:'mes-external',name:'Synthetic external',role:'admin',customers:[],active:true,personnelType:'external'});
 for(const user of [supplier,external]){
  assert.equal((await call('mes-dashboard-data',undefined,user)).status,403);
  assert.equal((await call('mes-dashboard-data?topic=mes-equipment',undefined,user)).status,403);
 }
 for(const user of [viewer,production,sales])assert.equal((await ok('mes-dashboard-data',undefined,user)).canRefresh,false);
 const disconnected=await ok('mes-dashboard-data');assert.equal(disconnected.configured,false);assert.deepEqual(disconnected.workorders,[]);assert.equal(calls.length,0);
 assert.equal(disconnected.syncIntervalSeconds,null);
 assert.equal((await call('mes-dashboard-refresh',{date:'2026-12-06'})).status,409);assert.equal(calls.length,0);pass('Missing credentials expose an honest disconnected state and make no network or business writes.');
 Object.assign(settings,{DOON_MES_HISTORY_START:'2026-12-06',DOON_MES_PROCEDURE_HISTORY_START:'2099-01-01',DOON_MES_RECENT_RECHECK_DAYS:'1',DOON_MES_READONLY_ENABLED:'1',DOON_MES_BASE_URL:'https://mes.test/lightmesapi',DOON_MES_ACCESS_KEY_ID:'synthetic-key-id',DOON_MES_ACCESS_KEY_SECRET:'synthetic-key-secret',DOON_MES_WORKORDER_STATUSES:'[1,2,3,5,9]',DOON_MES_DEPARTMENT_ID:'1',DOON_MES_SHIFT_START:'08:00:00',DOON_MES_SHIFT_END:'20:00:00',DOON_MES_MEMBER_SCOPES:JSON.stringify({'mes-sales':['A']})});
 const query='mes-admin-query',people={source:'users'};
 assert.equal((await ok('mes-dashboard-data')).syncIntervalSeconds,null);
 Object.assign(settings,{DOON_MES_SYNC_ENABLED:'1',DOON_MES_SYNC_INTERVAL_SECONDS:'300'});
 assert.equal((await ok('mes-dashboard-data')).syncIntervalSeconds,300);
 delete settings.DOON_MES_SYNC_ENABLED;
 delete settings.DOON_MES_SYNC_INTERVAL_SECONDS;
 assert.equal((await call(query,people,null)).status,401);
 for(const user of [supplier,external])assert.equal((await call(query,people,user)).status,403);
 for(const user of [supplier,external,viewer,production,sales])assert.equal((await call('mes-dashboard-refresh',{},user)).status,403);
 assert.equal((await call(query,people,admin,{'X-Workspace-Team':'mes-team-a'})).status,403);
 assert.equal((await call(query,people,admin,{Origin:'https://other.test'})).status,403);
 for(const input of [{source:'constructor'},{source:'deleteUser'},{...people,url:'https://other.test'},{source:'machineDetail',ref:'abc'},{source:'pieceWork',start:'2026-02-30',end:'2026-03-01'}]){
  assert.equal((await call(query,input)).status,400);
 }
 assert.equal(calls.length,0);
 const adminCalls=[];
 globalThis.fetch=async(url,init)=>{
  requestTime+=160;
  const body=JSON.parse(init.body);
  adminCalls.push(body);
  assert.equal(init.redirect,'error');
  if(url.endsWith('/getMachineCount'))return Response.json({success:true,data:0});
  assert.equal(url,'https://mes.test/lightmesapi/open/userController/getUserList');
  const data=Array.from({length:body.pageNum===1?500:1},(_,index)=>({uid:String((body.pageNum-1)*500+index+1),employeeName:'Synthetic',unlisted:'private'}));
  return Response.json({success:true,totalItems:501,data});
 };
 try{
  const response=await call(query,people,viewer);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const peopleData=await response.json();
  assert.equal(peopleData.total,501);
  assert.equal(peopleData.rows.at(-1).employeeName,'Synthetic');
  assert(!JSON.stringify(peopleData).includes('private'));
  assert.deepEqual(adminCalls.map(row=>row.pageNum),[1,2]);
  for(const user of [production,sales])assert.equal((await ok(query,people,user)).total,501);
  assert.equal((await ok(query,{source:'machineCount'})).rows[0].count,0);
  assert.equal(persisted.length,0);
 }finally{globalThis.fetch=fakeFetch;}
 pass('Internal members can read plant-wide MES topics without customer grants. Only declared fields are returned and nothing is written.');
 assert.equal((await call('mes-dashboard-refresh',{date:'2026-02-30'})).status,400);
 assert.equal((await call('mes-dashboard-refresh',{date:123})).status,400);
 assert.equal((await call('mes-dashboard-refresh',{date:'2026-12-06',url:'https://evil.test'})).status,400);
 assert.equal((await call('mes-dashboard-refresh',{date:'2026-12-06'},admin,{Origin:'https://evil.test'})).status,403);
 deniedSources.add('getMachineList');deniedSources.add('selectComplishReport');
 const partial=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.equal(partial.workorders.length,131);assert(partial.lastSuccessAt);assert.equal(partial.lastError,'');
 assert.equal(partial.workorders[0].planFollowWordNo,'SYN-FOLLOW-000');
 assert.equal(partial.workorders[0].remark,'Synthetic note');
 assert.equal(partial.sourceStatus.machines.state,'unavailable');assert.equal(partial.sourceStatus.trilights.state,'unavailable');
 assert.equal(partial.sourceStatus.complish.state,'unavailable');assert.equal(partial.sourceStatus.complish.lastSuccessAt,'');
 assert(partial.sourceStatus.complish.lastAttemptAt);assert.equal(partial.sourceStatus.oee.state,'current');
 assert.deepEqual(partial.complishReports,[]);assert(!JSON.stringify(partial).includes('synthetic upstream text'));
 deniedSources.clear();calls=[];pass('Missing optional permissions preserve the core snapshot and mark individual sources unavailable.');
 let data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.equal(calls.find(r=>r.name==='selectComplishReport').body.startTime,'2026-09-07');
 assert.equal(calls.find(r=>r.name==='andonApiController').body.endDate,'2026-12-07');
 assert.equal(calls.find(r=>r.name==='andonApiController').body.startDate,'2026-09-07');
 assert(!data.andonReports.some(row=>row.arId==='outside'));
 assert.equal(calls.find(r=>r.name==='selectOeeReport').body.endDate,'2026-12-06');
 for(const name of ['selectWorkorderProcedure','selectProductionBackParamsByTime']){
  assert.equal(calls.find(call=>call.name===name)?.body.pageSize,500);
 }
 assert.deepEqual(reportBodies(),[{...reportRequest,did:1,shiftStartTime:'08:00:00',shiftEndTime:'20:00:00'}]);
 assert.deepEqual(approvalStates(data.reports),[['1','审批完成'],['0','审批中']]);
 assert.equal(data.workorders[0].createTime,'2026-12-06 03:02:03');
 assert.equal(data.workorders.length,131);assert.equal(data.workorders[0].woid,'9223372036854775806');assert.equal(data.workorders[1].planQty,null);assert.equal(data.workorders[1].completedQty,0);assert.equal(data.procedures.length,1);assert.equal(data.schedules.length,1);assert.equal(data.reports.length,2);
 assert.equal(data.machines.length,3);assert.equal(data.machines[0].statusLabel,'启用');assert.equal(data.machines[0].lightLabel,'绿灯');assert.equal(data.machines[0].onlineLabel,'在线');assert.equal(data.machines[1].lightLabel,'红灯');assert.equal(data.machines[1].onlineLabel,'离线');assert.equal(data.machines[2].lightLabel,'未绑定三色灯');assert.equal(data.machines[2].statusLabel,'停用');assert(data.machines.every(r=>!('customerNo' in r)));assert(calls.some(r=>r.name==='getMachineList'));assert(calls.some(r=>r.name==='getTrilightCurrentColorList'));
 assert.equal(data.complishReports.length,2);assert.equal(data.oeeReports.length,1);assert.equal(data.errorReports.length,4);assert.equal(data.andonReports.length,1);assert.equal(data.craftHours.length,1);assert.equal(data.complishReports[0].workDate,'2026-12-06');assert.equal(data.complishReports[0].unit,'副');assert.equal(data.oeeReports[0].simDate,'2026-12-06');assert.equal(data.oeeReports[0].waitCount,null);assert.equal(data.oeeReports[0].faultCount,0);assert.equal(data.andonReports[0].responseTimeout,'正常');
 assert(!calls.some(r=>r.name==='selectTaskUseMaterial'));
 assert(!('materialUses' in data||'materialUses' in data.sourceStatus));
 assert.deepEqual(calls.filter(r=>r.name==='filterWorkorder').map(r=>r.body.pageNum),[1,2]);assert.equal(data.windowEnd,'2026-12-07 00:00:00');assert(!JSON.stringify(data).includes('synthetic-key'));assert(!JSON.stringify(data).includes('rawKey'));pass('Complete paginated snapshots preserve int64 IDs, unknown vs zero, dated tasks, schedules and individual reports.');
 const pmcFor=(feed,workorderNo)=>feed.pmc.orders.find(order=>order.key===feed.pmc.links[workorderNo]);
 const sharedPmc=pmcFor(data,'SYN-MES-000');
 assert.equal(pmcFor(data,'SYN-MES-004'),sharedPmc);
 assert.deepEqual([sharedPmc.lineCount,sharedPmc.inboundShortage,sharedPmc.inboundTimeliness,sharedPmc.kitRecordedLines],[2,10,null,1]);
 const codedPmc=pmcFor(data,'2026-A-001-01-1');
 assert.deepEqual([codedPmc.lineCount,codedPmc.inboundShortage,codedPmc.inboundTimeliness,codedPmc.kitRecordedLines],[1,0,'on_time',1]);
 const blankPmc=pmcFor(data,'SYN-MES-002');
 assert.deepEqual([blankPmc.inboundShortage,blankPmc.inboundTimeliness,blankPmc.kitRecordedLines],[10,null,0]);
 assert(!('shortageReason' in blankPmc));
 assert.equal(pmcFor(data,'SYN-MES-003').inboundTimeliness,'late');
 assert.equal(pmcFor(data,'SYN-MES-005'),undefined);
 const poPmc=pmcFor(data,'SYN-MES-007');
 assert.deepEqual([poPmc.orderNo,poPmc.inboundShortage,poPmc.inboundTimeliness],['PMC-SYN-007',0,null]);
 const duplicatePmc=pmcFor(data,'SYN-MES-008');
 assert.deepEqual([duplicatePmc.lineConflict,duplicatePmc.inboundShortage,duplicatePmc.inboundTimeliness],[true,null,null]);
 assert.match(duplicatePmc.shortageReason,/在制与归档/);
 const mixedPmc=pmcFor(data,'SYN-MES-016');
 assert.deepEqual([mixedPmc.lineCount,mixedPmc.inboundShortage,mixedPmc.inboundTimeliness],[2,10,null]);
 for(const [no,reason] of [['012',/缺少 PMC 台账/],['013',/包装入仓数量无效/],['014',/订单数量无效/],['015',/单位/],['017',/安全计算范围/]]){
  const pending=pmcFor(data,'SYN-MES-'+no);
  assert.equal(pending.inboundShortage,null);
  assert.match(pending.shortageReason,reason);
 }
 pass('PMC shortages treat blank BF as zero only on a ledger, clamp each line and explain pending orders.');
 assert.equal(pmcFor(data,'SYN-MES-011'),undefined);
 assert.equal(pmcFor(data,'SYN-MES-010').customerCode,'B');
 const writesBeforePmcRead=persisted.length,mesCallsBeforePmcRead=calls.length;
 const pmcSales=await ok('mes-dashboard-data',undefined,sales);
 const pmcTeam=await ok('mes-dashboard-data',undefined,admin,{'X-Workspace-Team':'mes-team-a'});
 assert.equal(pmcFor(pmcSales,'SYN-MES-000'),undefined);
 assert.equal(pmcFor(pmcSales,'2026-A-001-01-1').inboundTimeliness,'on_time');
 assert.equal(pmcFor(pmcTeam,'SYN-MES-000').inboundShortage,10);
 for(const feed of [pmcSales,pmcTeam])assert(!feed.pmc.orders.some(row=>row.customerCode==='B'));
 assert.equal(persisted.length,writesBeforePmcRead);
 assert.equal(calls.length,mesCallsBeforePmcRead);
 pass('PMC metrics use complete authorized order groups, distinct MES and warehouse quantities, and read-only scoped source facts.');
 assert.deepEqual(original(),before);assert.deepEqual(files.get('synthetic-original'),originalBytes);assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='report'").get().n,1);pass('Orders, original attachments, legacy reports, versions and BF warehouse quantities remain byte-for-byte unchanged.');
 const cacheBytes=()=>db.prepare("SELECT data FROM records WHERE id='mes_dashboard_snapshot_current'").get().data;
 assert(!('materialUses' in JSON.parse(cacheBytes())));
 const assertBoundedStorage=()=>{assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='mes_dashboard_snapshot'").get().n,1);assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='mes_dashboard_status'").get().n,1);assert.deepEqual(db.prepare("SELECT data FROM records WHERE kind='mes_dashboard_batch'").all().map(row=>row.data),[JSON.stringify(legacyBatch)]);assert.deepEqual(files,originalFiles);};
 assertBoundedStorage();assert(!cacheBytes().includes('batchId'));pass('Sync stores one current cache and one status, creates no source file or batch, and preserves historical MES evidence.');
 const unchangedCache=cacheBytes(),initialSuccess=data.lastSuccessAt,cacheWrites=persisted.filter(r=>r.kind==='mes_dashboard_snapshot').length;
 for(let repeat=0;repeat<3;repeat++){data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});assert.equal(cacheBytes(),unchangedCache);assertBoundedStorage();}
 assert(data.lastSuccessAt>initialSuccess);assert.equal(persisted.filter(r=>r.kind==='mes_dashboard_snapshot').length,cacheWrites);pass('Repeated identical syncs update the last successful check without rewriting the large cache or growing records/files.');
 workorders[0].remark='Synthetic updated MES note';data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});assert.equal(data.workorders[0].remark,workorders[0].remark);assert.notEqual(cacheBytes(),unchangedCache);assertBoundedStorage();pass('Changed MES facts replace the same cache atomically without appending full snapshots or raw-response archives.');
 calls=[];
 data=await ok('mes-dashboard-refresh',{date:'2026-12-05'});
 assert.equal(data.windowStart,'2026-12-05 00:00:00');assert.deepEqual(reportBodies(),[]);assertBoundedStorage();
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.equal(data.windowStart,'2026-12-06 00:00:00');assert.equal(reportBodies().length,1);assertBoundedStorage();
 pass('Switching query windows keeps one cache and skips report details before the configured history start.');
 for(const user of [sales,production,viewer]){
  const full=await ok('mes-dashboard-data',undefined,user);
  assert.equal(full.canRefresh,false);
  for(const field of ['workorders','reports','procedures','schedules','machines','errorReports','complishReports','oeeReports','andonReports','craftHours','history']){
   assert.deepEqual(full[field],data[field],field);
  }
 }
 const teamHeader={'X-Workspace-Team':'mes-team-a'};
 for(const topic of ['mes-equipment','mes-piecework','mes-quality','mes-organization']){
  const topicData=await ok('mes-dashboard-data?topic='+topic,undefined,sales,teamHeader);
  assert.deepEqual(topicData.workorders,data.workorders);
  assert.equal(topicData.canRefresh,false);
  assert.equal(topicData.pmc,undefined);
 }
 const scoped=await ok('mes-dashboard-data',undefined,sales,teamHeader);
 assert.equal(scoped.workorders.length,130);assert(scoped.workorders.every(r=>r.customerNo==='A'));assert.equal(scoped.machines.length,3);assert.equal(scoped.canRefresh,false);
 assert.equal((await call('mes-dashboard-refresh',{date:'2026-12-06'},sales)).status,403);
 pass('MES data is plant-wide for internal staff; team filtering remains optional on the main board and never authorizes sync.');
 const team=await ok('mes-dashboard-data',undefined,admin,{'X-Workspace-Team':'mes-team-a'});assert.equal(team.workorders.length,130);assert.equal(team.canRefresh,false);
 for(const limited of [scoped,team]){
  assert.deepEqual(limited.reports.map(r=>r.workorderNo),['SYN-MES-000']);
  assert.deepEqual(limited.errorReports.map(r=>r.lwlId).sort(),['E-OLD','E1']);
  assert.match(limited.sourceStatus.errors.message,/仅显示已获授权的关联工单/);
  for(const [source,field] of [['complish','complishReports'],['oee','oeeReports'],['andon','andonReports'],['craft','craftHours']]){
   assert.deepEqual(limited[field],[]);assert.equal(limited.sourceStatus[source].state,'restricted');
  }
 }
 assert.equal((await call('mes-dashboard-data',undefined,admin,{'X-Workspace-Team':'unknown'})).status,403);
 assert.equal((await call('mes-dashboard-data?topic=unknown',undefined,sales,{'X-Workspace-Team':'unknown'})).status,403);
 pass('The main board enforces valid business-team selections for internal staff.');
 deniedSources.add('getTrilightCurrentColorList');deniedSources.add('selectComplishReport');removedErrors.add('E1');
 const degraded=await ok('mes-dashboard-refresh',{date:'2026-12-07'});
 assert.deepEqual(reportBodies().at(-1),{...reportRequest,endTime:'2026-12-08',did:1,shiftStartTime:'08:00:00',shiftEndTime:'20:00:00'});
 assert(degraded.lastSuccessAt>data.lastSuccessAt);assert.equal(degraded.windowStart,'2026-12-07 00:00:00');assert.equal(degraded.lastError,'');
 assert.equal(degraded.sourceStatus.machines.state,'current');assert.equal(degraded.sourceStatus.trilights.state,'stale');
 assert.equal(degraded.machines[0].lightLabel,'绿灯');
 assert.equal(degraded.sourceStatus.complish.state,'stale');assert.equal(degraded.sourceStatus.complish.lastSuccessAt,data.sourceStatus.complish.lastSuccessAt);
 assert.equal(degraded.sourceStatus.complish.windowEnd,'2026-12-06');assert.equal(degraded.sourceStatus.oee.windowEnd,'2026-12-07');
 assert.equal(degraded.sourceStatus.errors.windowStart,'2026-11-24');assert.deepEqual(degraded.errorReports.map(r=>r.lwlId).sort(),['E-B','E-OLD','E-U']);
 deniedSources.clear();removedErrors.clear();
 pass('Optional failures preserve explicitly stale rows and prior coverage; a reread removes withdrawn stops while retaining older cached days.');
 mode='optional-timeout';
 try{
  const budgeted=await ok('mes-dashboard-refresh',{date:'2026-12-07'});
  assert.equal(budgeted.workorders.length,131);assert.equal(budgeted.lastError,'');assert.equal(budgeted.sourceStatus.machines.state,'stale');assert.equal(budgeted.sourceStatus.oee.state,'stale');
 }finally{Date.now=simulatedNow;mode='';}
 pass('Even an exhausted optional query budget cannot veto a completed core sync.');
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 db.prepare("UPDATE records SET data=json_set(data,'$.active',json('false')) WHERE id='mes-sales'").run();assert.equal((await call('mes-dashboard-data',undefined,sales)).status,403);
 db.prepare("UPDATE records SET data=json_set(data,'$.active',json('true')) WHERE id='mes-sales'").run();
 settings.DOON_MES_ACCESS_KEY_SECRET='different-synthetic-secret';assert.equal((await ok('mes-dashboard-data')).workorders.length,0);settings.DOON_MES_ACCESS_KEY_SECRET='synthetic-key-secret';pass('Revoked membership and changed source credentials cannot reveal old snapshots.');
 const previous=data.lastSuccessAt;
 const archiveRows=()=>db.prepare("SELECT data FROM records WHERE kind IN ('mes_dashboard_snapshot','mes_dashboard_batch') ORDER BY id").all();
 const previousArchive=archiveRows(),previousFiles=new Map(files);
 const commitBatch=settings.DB.batch;let conflict=false;
 settings.DB.batch=async rows=>{if(conflict){conflict=false;db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'").run();}return commitBatch(rows);};
 try{
  for(let attempt=0;attempt<2;attempt++){
   conflict=true;
   assert.equal((await call('mes-dashboard-refresh',{date:'2026-12-06'})).status,409);
   assert.deepEqual(archiveRows(),previousArchive);
   assert.deepEqual(files,previousFiles);
  }
 }finally{settings.DB.batch=commitBatch;}
 pass('Repeated revision conflicts preserve the previous complete cache, historical batches and original files without creating orphan source files.');
 for(const failure of ['changing','duplicate','network']){mode=failure;const response=await call('mes-dashboard-refresh',{date:'2026-12-06'});assert.equal(response.status,502);assert(!(await response.text()).includes('synthetic-key-secret'));data=await ok('mes-dashboard-data');assert.equal(data.lastSuccessAt,previous);assert.equal(data.workorders.length,131);assert(data.lastError);}
 pass('Changing/duplicate pagination and network failure never publish partial data or disclose upstream secrets.');
 async function heldRefresh(during){
  mode='hold';blockedResolve=undefined;
  const inFlight=call('mes-dashboard-refresh',{date:'2026-12-06'});
  while(!blockedResolve)await new Promise(r=>setTimeout(r,10));
  try{await during();}finally{mode='';blockedResolve();}
  return (await inFlight).status;
 }
 assert.equal(await heldRefresh(async()=>assert.equal((await call('mes-dashboard-refresh',{date:'2026-12-06'})).status,409)),200);
 pass('Concurrent manual refresh is serialized and repeated snapshots do not duplicate business facts.');
 const statusRow=()=>db.prepare("SELECT data FROM records WHERE kind='mes_dashboard_status'").get().data;
 function concurrentChange(sql){
  db.exec(sql+";UPDATE workspace_revision SET revision=revision+1 WHERE id='main'");
 }
 const priorStatus=statusRow(),priorRows=archiveRows();
 try{
  assert.equal(await heldRefresh(()=>concurrentChange("UPDATE records SET data=json_set(data,'$.active',json('false')) WHERE id='mes-admin'")),403);
  assert.equal(statusRow(),priorStatus);
 }finally{concurrentChange("UPDATE records SET data=json_set(data,'$.active',json('true')) WHERE id='mes-admin'");}
 assert.equal(await heldRefresh(()=>concurrentChange("UPDATE records SET data=json_set(data,'$.attemptedAt','2026-12-07T03:00:00Z') WHERE kind='mes_dashboard_status'")),409);
 assert.equal(JSON.parse(statusRow()).attemptedAt,'2026-12-07T03:00:00Z');
 assert.deepEqual(archiveRows(),priorRows);
 pass('Revoked administrators and stale manual refreshes cannot replace the cache or the latest sync status.');
 calls=[];settings.DOON_MES_DEPARTMENT_ID='';
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.deepEqual(reportBodies(),[]);assert.equal(data.reports.length,0);assert.match(data.reportMessage,/不完整/);
 assert.equal(data.workorders.length,131);
 pass('A partial report scope never broadens to all production lines or blocks workorder refresh.');
 delete settings.DOON_MES_DEPARTMENT_ID;
 delete settings.DOON_MES_SHIFT_START;
 delete settings.DOON_MES_SHIFT_END;
 deniedSources.add(reportEndpoint);
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.deepEqual(reportBodies(),[reportRequest]);
 assert.equal(data.sourceStatus.reports.state,'unavailable');assert.match(data.reportMessage,/未更新/);
 assert.equal(data.workorders.length,131);assert.deepEqual(data.reports,[]);
 assert(!JSON.stringify(data).includes('synthetic upstream text'));
 deniedSources.clear();calls=[];
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.deepEqual(reportBodies(),[reportRequest]);
 assert.equal(data.sourceStatus.reports.state,'current');assert.doesNotMatch(data.reportMessage,/未更新/);
 assert.deepEqual(approvalStates(data.reports),[['1','审批完成'],['0','审批中']]);
 pass('Missing production-line and shift settings request all report details automatically and recover from an initial access failure.');
 mode='empty-detail';data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});assert.equal(data.procedures.length,1);assert.equal(data.schedules.length,1);mode='';pass('Empty recent change windows preserve previously acquired tasks and schedules.');
 Object.assign(settings,{DOON_MES_HISTORY_START:'2026-12-05',DOON_MES_PROCEDURE_HISTORY_START:'2026-12-05',DOON_MES_HISTORY_BATCH_DAYS:'1'});
 const bindingBefore=JSON.parse(cacheBytes()).binding;
 calls=[];mode='history-results';data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.deepEqual(reportBodies(),[{...reportRequest,startTime:'2026-12-05'}]);
 const reportStatus=data.sourceStatus.reports;
 assert.equal(reportStatus.state,'current');assert.equal(reportStatus.windowStart,'2026-12-05');assert.equal(reportStatus.windowEnd,'2026-12-06');
 const savedReports=JSON.parse(cacheBytes()).reports;
 assert.deepEqual(approvalStates(savedReports),[['1','审批完成'],['0','审批中'],['1','审批完成'],['0','审批中'],['0','审批中']]);
 assert(!cacheBytes().includes('合成附加信息'));
 assert.equal(JSON.parse(cacheBytes()).binding,bindingBefore);assert.equal(data.history.sources.procedures.through,'2026-12-05');
 assert.equal(data.orderResults.length,2);assert.equal(data.procedureResults.length,2);assert.equal(data.orderResults[0].goodQty,6);assert.equal(data.workorders[0].completedQty,12);
 const limitedResults=await ok('mes-dashboard-data',undefined,sales,teamHeader);assert.equal(limitedResults.history,undefined);assert.equal(limitedResults.orderResults.length,1);
 assert.equal(data.reports.length,6);
 const overlapping=data.reports.filter(row=>row.wtaid==='SYN-RESULT');
 assert.deepEqual(approvalStates(overlapping),[['1','审批完成']]);
 assert.ok(data.orderResults[0].endTime);
 assert.equal(overlapping[0].endTime,data.orderResults[0].endTime);
 assert.equal(overlapping[0].goodQty,6);
 assert.deepEqual(limitedResults.reports.map(row=>row.wtaid).sort(),['3','SYN-RESULT']);
 pass('Report details normalize numeric and Chinese statuses and supply approval for matching results without double counting or expanding customer scope.');
 calls=[];mode='incomplete-reports';
 workorders[0].remark='Synthetic new workorder while report pagination fails';
 const interrupted=await ok('mes-dashboard-refresh',{date:'2026-12-07'});
 assert.deepEqual(reportBodies().map(body=>body.pageNum),[1,2,2,2]);
 assert.equal(interrupted.workorders[0].remark,workorders[0].remark);
 assert.equal(interrupted.lastError,'');assert(interrupted.lastSuccessAt>data.lastSuccessAt);
 assert.equal(interrupted.sourceStatus.reports.state,'stale');
 for(const field of ['windowStart','windowEnd','lastSuccessAt'])assert.equal(interrupted.sourceStatus.reports[field],reportStatus[field]);
 assert.deepEqual(JSON.parse(cacheBytes()).reports,savedReports);
 assert.match(interrupted.reportMessage,/未更新/);assert.match((await ok('mes-dashboard-data')).reportMessage,/未更新/);
 assert(!JSON.stringify(interrupted).includes('synthetic upstream text'));
 assert.deepEqual(approvalStates(interrupted.reports.filter(row=>row.wtaid==='SYN-RESULT')),[['1','审批完成']]);
 pass('Interrupted report pagination retains the complete same-source detail snapshot and coverage while other MES facts still update.');
 calls=[];mode='';delete settings.DOON_MES_HISTORY_START;
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 assert.deepEqual(reportBodies(),[{...reportRequest,startTime:'2026-06-01'}]);
 assert.equal(data.sourceStatus.reports.state,'current');
 assert.equal(data.sourceStatus.reports.windowStart,'2026-06-01');assert.equal(data.sourceStatus.reports.windowEnd,'2026-12-06');
 assert.doesNotMatch(data.reportMessage,/未更新/);
 assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='report'").get().n,1);
 pass('The default history window starts on June 1 and a recovered dashboard never writes legacy packaging reports.');
 mode='shared-task';
 data=await ok('mes-dashboard-refresh',{date:'2026-12-06'});
 for(const rows of [data.orderResults,data.procedureResults,data.reports]){
  assert.deepEqual(rows.filter(r=>r.wtaid==='shared').map(r=>r.workorderNo).sort(),['SYN-MES-000','SYN-MES-010']);
 }
 const scopedShared=await ok('mes-dashboard-data',undefined,sales,teamHeader);
 assert.deepEqual(scopedShared.reports.filter(r=>r.wtaid==='shared').map(r=>r.workorderNo),['SYN-MES-000']);
 pass('A reused task and operation across workorders stays separate in both result feeds, the ledger and member scope.');
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 const day=offset=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10);
 const procedure=(wopid,workorderNo='SYN-MES-000')=>({wopid,workorderNo,procedureNo:'P1',completedQty:0});
 const schedule=(row,wtid)=>({...row,productionBackWorkcenters:[{wtid}]});
 const retained=procedure('keep','SYN-MES-010'),withdrawn=procedure('delete');
 const taskCalls=[];
 let stage='seed';
 globalThis.fetch=async(url,init)=>{
  const name=String(url).split('/').at(-1);
  const isProcedure=name==='selectWorkorderProcedure';
  if(!isProcedure&&name!=='selectProductionBackParamsByTime')return fakeFetch(url,init);
  requestTime+=160;
  const {startTime,endTime,pageNum,pageSize}=JSON.parse(init.body);
  const start=startTime.slice(0,10),end=endTime.slice(0,10);
  taskCalls.push([name,start,end,pageNum]);
  assert.equal(pageSize,500);
  if(!isProcedure)assert.equal(Date.parse(end)-Date.parse(start),86400000);
  const respond=(rows,total=rows.length)=>Response.json({success:true,totalItems:total,data:rows});
  if(stage==='seed')return respond(isProcedure?[retained,withdrawn]:[schedule(retained,'shared'),schedule(withdrawn,'shared')]);
  if(stage==='malformed'&&!isProcedure)return respond([{...schedule(retained,null),wtid:'parent-must-not-fill-child'}]);
  if(stage==='failed'){
   if(isProcedure&&start===day(-1)&&end===day(1)){
    return respond(Array.from({length:pageNum===1?500:1},(_,i)=>procedure('duplicate-'+i)),501);
   }
   if(isProcedure&&start===day(-1))return respond([procedure('new')]);
   if(isProcedure&&start===day(-5))return respond([],20001);
   if(!isProcedure&&start===day(-5))return respond([schedule(procedure('partial'),'partial')]);
   if(!isProcedure&&start===day(-4))return respond([schedule(retained,'repeat'),schedule(retained,'repeat')]);
  }
  if(stage==='recovered'&&start===day(-3))return respond(isProcedure?[{...retained,completedQty:9}]:[schedule(retained,'shared')]);
  return respond([]);
 };
 try{
  mode='';
  Object.assign(settings,{DOON_MES_WORKORDER_STATUSES:'[1,3]',DOON_MES_PROCEDURE_HISTORY_START:today,DOON_MES_HISTORY_START:today,DOON_MES_RECENT_RECHECK_DAYS:'2',DOON_MES_HISTORY_BATCH_DAYS:'4',DOON_MES_ERROR_RECHECK_DAYS:'1'});
  const seed=await ok('mes-dashboard-refresh',{date:day(-3)});
  assert.equal(seed.procedures.length,2);
  assert.equal(seed.schedules.length,2);
  Object.assign(settings,{DOON_MES_PROCEDURE_HISTORY_START:day(-5),DOON_MES_HISTORY_START:day(-5)});
  stage='failed';taskCalls.length=0;
  let refreshed=await ok('mes-dashboard-refresh',{});
  assert.deepEqual(taskCalls.filter(([name])=>name==='selectWorkorderProcedure').map(([,start,end,page])=>[start,end,page]),[
   [day(-1),day(1),1],[day(-1),day(1),2],[day(-1),today,1],[today,day(1),1],[day(-5),day(-1),1],
  ]);
  for(const name of ['procedures','schedules']){
   const progress=refreshed.history.sources[name];
   assert.equal(progress.state,'stale');
   assert.equal(progress.nextDay,day(-2));
   assert.equal(progress.batchDays,2);
   assert.equal(progress.reconciledThrough,undefined);
  }
  assert.deepEqual(refreshed.procedures.map(row=>row.wopid).sort(),['delete','keep','new']);
  assert.deepEqual(refreshed.schedules.map(row=>row.wtid),['shared','shared']);
  assert(!JSON.stringify(refreshed).includes('_seen'));assert(!JSON.stringify(refreshed).includes('_from'));
  stage='malformed';
  const priorCache=cacheBytes();
  assert.equal((await call('mes-dashboard-refresh',{})).status,502);
  assert.equal(cacheBytes(),priorCache);
  stage='empty';
  const historical=await ok('mes-dashboard-refresh',{date:day(-4)});
  assert.deepEqual(historical.procedures,refreshed.procedures);
  assert.deepEqual(historical.schedules,refreshed.schedules);
  assert.deepEqual(historical.history.sources.procedures,refreshed.history.sources.procedures);
  assert.deepEqual(historical.history.sources.schedules,refreshed.history.sources.schedules);
  stage='recovered';
  for(let turn=0;turn<10;turn++){
   refreshed=await ok('mes-dashboard-refresh',{});
   const procedureDone=refreshed.history.sources.procedures.reconciledThrough===today;
   const scheduleDone=refreshed.history.sources.schedules.reconciledThrough===today;
   assert.equal(refreshed.procedures.some(row=>row.wopid==='delete'),!procedureDone);
   assert.equal(refreshed.schedules.some(row=>row.workorderNo===withdrawn.workorderNo),!scheduleDone);
   if(procedureDone&&scheduleDone)break;
  }
  assert.deepEqual(refreshed.procedures.map(row=>row.wopid).sort(),['keep','new']);
  assert.equal(refreshed.procedures.find(row=>row.wopid==='keep').completedQty,9);
  assert.deepEqual(refreshed.schedules.map(row=>row.workorderNo),[retained.workorderNo]);
  assert.deepEqual((await ok('mes-dashboard-data',undefined,sales,teamHeader)).schedules,[]);
  assert.deepEqual((await ok('mes-dashboard-data',undefined,sales)).schedules,refreshed.schedules);
  taskCalls.length=0;stage='empty';
  const stable=await ok('mes-dashboard-refresh',{});
  assert.equal(taskCalls.length,3);
  assert.deepEqual(stable.procedures,refreshed.procedures);
  assert.deepEqual(stable.schedules,refreshed.schedules);
  pass('MES task history splits duplicated pages, retries oversized and invalid batches, protects historical queries and deletes only verified missing rows.');
 }finally{globalThis.fetch=fakeFetch;}
 settings.DOON_MES_BASE_URL='http://mes.test/lightmesapi';assert.equal((await ok('mes-dashboard-data')).configured,false);pass('Plain HTTP credentials require an explicit controlled-network setting.');
 assert.deepEqual(original(),before);assert.deepEqual(files.get('synthetic-original'),originalBytes);assertBoundedStorage();
 const storage={cacheRecords:1,statusRecords:1,currentCacheBytes:Buffer.byteLength(cacheBytes()),statusBytes:Buffer.byteLength(db.prepare("SELECT data FROM records WHERE id='mes_dashboard_status_current'").get().data),newSourceFiles:files.size-originalFiles.size,newBatchRecords:db.prepare("SELECT count(*) AS n FROM records WHERE kind='mes_dashboard_batch'").get().n-1};
 await fs.writeFile('test-output/mes-dashboard-result.json',JSON.stringify({passed:results.length,checks:results,storage,realMesRequests:0,productionTouched:false},null,2));
 console.log(`${results.length} MES dashboard checks passed.`);
}finally{Date.now=realNow;globalThis.fetch=realFetch;db.close();delete globalThis.__mesTestEnv;delete globalThis.__mesTestIdentity;}
