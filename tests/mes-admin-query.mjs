import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundled=await build({
 stdin:{resolveDir:process.cwd(),contents:`
  export {mesAdminPost} from './lib/mes-dashboard-api';
  export {mesAdminQuery,warmMesAdminQueries} from './lib/mes-admin-query';
  export {mesConfiguration,mesPages} from './lib/mes-dashboard-client';
  export {mesAdminSources} from './lib/mes-admin-sources';
  export {env} from 'cloudflare:workers';
 `},
 bundle:true,platform:'node',format:'esm',write:false,alias:{'@':process.cwd()},
 plugins:[{name:'synthetic-admin-session',setup(b){
  b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'mes-admin-test'}));
  b.onLoad({filter:/.*/,namespace:'mes-admin-test'},()=>({contents:'export const env={}; export const getChatGPTUser=()=>env.user;'}));
 }}],
});
const {mesAdminPost,mesAdminQuery,warmMesAdminQueries,mesAdminSources,env,mesConfiguration,mesPages}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const member={id:'synthetic-admin',kind:'member',userId:'synthetic-admin',active:true,role:'admin',personnelType:'internal'};
const baseUrl='https://mes.example.invalid/lightmesapi';
Object.assign(env,{
 user:{userId:member.id},
 DB:{
  prepare(sql){
   assert.match(sql,/^(INSERT OR IGNORE INTO workspace_revision|SELECT revision FROM workspace_revision)/);
   return {run:async()=>{},first:async()=>({revision:1})};
  },
  async readSnapshot(kinds){assert.deepEqual(kinds,['member']);return [{...member}];},
 },
 DOON_MES_BASE_URL:baseUrl,DOON_MES_READONLY_ENABLED:'1',DOON_MES_WORKORDER_STATUSES:'[1]',
 DOON_MES_ACCESS_KEY_ID:'synthetic-id',DOON_MES_ACCESS_KEY_SECRET:'synthetic-only',
 DOON_MES_MEMBER_SCOPES:JSON.stringify({[member.id]:['synthetic-customer']}),
});
const api=(input,headers)=>mesAdminPost(new Request('https://workspace.example.invalid/api/workspace/mes-admin-query',{
 method:'POST',headers,body:JSON.stringify(input),
}));
const originalFetch=globalThis.fetch,originalNow=Date.now,calls=[],checked=new Set();
const longId='9223372036854775806',hidden='synthetic-unlisted-data';
let reply;
globalThis.fetch=async(url,init)=>{
 const body=JSON.parse(init.body);
 calls.push({url,body,method:init.method,redirect:init.redirect});
 const response=reply(body,url);
 return new Response(JSON.stringify(response).replaceAll('"LONG_ID"',longId));
};

async function check(input,path,body,data,expected){
 const source=mesAdminSources.find(item=>item.key===input.source);
 assert(source&&!checked.has(source.key));
 checked.add(source.key);
 const columns=new Set(source.columns.map(c=>c.key));
 assert.equal(columns.size,source.columns.length,source.key);
 const directory=[{uid:1,employeeNo:'P1',employeeName:'合成甲',position:hidden},{uid:2,employeeNo:'E1',employeeName:'合成乙'},{uid:3,employeeNo:'E2',employeeName:'合成丙'}];
 const rosterUrl=baseUrl+'/open/userController/getUserList';
 const named=['pieceWork','points','workcenterOwners'].includes(input.source);
 reply=(_,url)=>named&&url===rosterUrl?{success:true,data:directory,totalItems:directory.length}
  :{success:true,data,totalItems:body.pageNum?data.length:undefined,message:hidden};
 const start=calls.length,response=await api(input);
 const requests=[{url:baseUrl+'/open/'+path,body,method:'POST',redirect:'error'}];
 if(named)requests.push({url:rosterUrl,body:page,method:'POST',redirect:'error'});
 assert.deepEqual(calls.slice(start),requests);
 assert.equal(response.headers.get('cache-control'),'no-store');
 const result=await response.json();
 assert(Number.isFinite(Date.parse(result.syncedAt)));
 assert.equal(result.total,expected.length);
 assert.equal(result.rows.length,expected.length);
 assert(!JSON.stringify(result).includes(hidden),source.key);
 for(const [index,row] of result.rows.entries()){
  for(const key of Object.keys(row))assert(columns.has(key),source.key+' '+key);
  for(const [key,value] of Object.entries(expected[index]))assert.equal(row[key],value,source.key+' '+key);
 }
}
const page={pageNum:1,pageSize:500},start='2026-06-01',end='2026-06-05';
const period={startTime:start+' 00:00:00',endTime:end+' 23:59:59'};
const byUpdate=(source,path,fields,params={})=>check({source,start,end},path,{...page,...period,...params},
 [{recordNo:'TEST-1',...fields,unlisted:hidden}],[{recordNo:'TEST-1',...fields}]);
const sim='SIM-01',singleDay={ref:sim,start};
const lightTime={sim,startTime:period.startTime,endTime:start+' 23:59:59'};
const count={source:'machineCount'},users={source:'users'};
try{
 const original={...member};
 for(const change of [{role:'sales'},{role:'supplier'},{active:false},{personnelType:'external'}]){
  Object.assign(member,original,change);
  await assert.rejects(api(users),{status:403});
 }
 Object.assign(member,original);
 await assert.rejects(api(users,{'X-Workspace-Team':'team-1'}),{status:403});
 for(const input of [null,{}, {source:'constructor'},{source:'deleteUser'},{...users,url:'https://other.invalid'},
  {...users,pageSize:10000},{...users,tid:'1'},{source:'machineDetail',ref:'9223372036854775808'},
  {source:'materialDetail',ref:2},{source:'fieldDefs',ref:'USER'},{source:'andonConfig',ref:' '},
  {source:'lightDay',ref:sim},{source:'lightDay',...singleDay,end},{source:'pulseCount',start,ref:'bad sim'},
  {source:'points',start:'2026-02-30',end},{source:'points',start:end,end:start}]){
  await assert.rejects(api(input),{status:400});
 }
 assert.equal(calls.length,0);

 await check(count,'machine/getMachineCount',{},0,[{count:0}]);
 await check({source:'machineDetail',ref:longId},'machine/getMachineDetailById',{mid:longId},
  {mid:'LONG_ID',machineNo:'M1',documents:hidden,machineImage:hidden},[{mid:longId,machineNo:'M1'}]);
 await byUpdate('spotInspections','equipmentInspection/selectSpotInspections',{machineNo:'M1',status:1});
 await byUpdate('repairs','equipmentInspection/selectRepairRecords',{repairNo:'R1',status:0},{statusList:[0,1,2,3,4]});
 await byUpdate('maintenance','equipmentInspection/selectMaintenanceTasks',{taskNo:'T1',status:4},{statusList:[0,1,2,3,4]});
 await byUpdate('mouldChanges','equipmentInspection/selectMouldChanges',{mouldNo:'M1',type:2});
 await byUpdate('mouldMaintenance','equipmentInspection/selectMouldMaintenances',{maintainOrder:'M1',state:0},{stateList:[0,1]});
 await byUpdate('inspectionBatches','equipmentInspection/selectInspectionBatches',{inspectionNo:'I1',result:0},{statusList:[1,2,3]});
 await check({source:'points',start,end},'points/selectPointsRecords',{...page,...period},
  [{recordNo:'PT1',operatorEmployeeNo:'P1',points:-1.5}],[{operatorEmployeeNo:'P1',employeeName:'合成甲',points:-1.5}]);
 await byUpdate('pieceWork','points/selectPieceWorkDetails',{allocatedHours:null,allocatedQty:0,participationHours:1.25});
 await check({source:'workcenterOwners'},'points/selectWorkcenterOwners',page,
  [{recordNo:'WC1',ownerEmployeeNo:'E1,E2'}],[{ownerEmployeeNo:'E1,E2',employeeName:'合成乙、合成丙'}]);

 await check({source:'lightCurrent',ref:sim},'trilightSummary/getTrilightCurrentColor',{sim},
  {sim,onLineStatus:false,currentState:'001'},[{sim,onLineStatus:'否',currentState:'001'}]);
 await check({source:'lightChanges',...singleDay},'trilightSummary/getTrilightSummaryDurationTime',lightTime,
  [{startTime:'2026-06-01T00:00:00Z',color:'000'}],[{startTime:'2026-06-01 08:00:00',color:'000'}]);
 await check({source:'lightDay',...singleDay},'trilightSummary/getTrilightEfficiencyOneDay',{sim,date:start},
  {sim,greenTime:0,redTime:100},[{greenTime:0,redTime:100,yellowTime:null}]);
 await check({source:'lightDuration',...singleDay},'trilightSummary/getTrilightEfficiencyDurationTime',lightTime,
  {sim,closeTime:42},[{closeTime:42}]);
 await check({source:'pulseCount',...singleDay},'trilightSummary/getTrilightCountByTimeSim',lightTime,
  {sim,countSize:'LONG_ID'},[{countSize:longId}]);
 const pulse={source:'pulseDetails',...singleDay};
 await check(pulse,'trilightSummary/getTimecountMessagesByTimeSim',lightTime,
  {sim,countMessages:[{sno:1,duration:30,count:[0,1,2,3,4,5,6,7,8,9],unlisted:hidden}]},[{sim,count1:0,count10:9,sno:1}]);
 await check({source:'materialDetail',ref:longId},'material/queryCraftHoursDetails',{mtid:longId},[
  {materialNo:'A',remark:'route',sopPathList:[hidden],fileUrl:hidden,routingsProcedureMsgList:[
   {procedureNo:'A1',remark:'step',routingsProcedureParameterMsgList:[
    {rppid:'LONG_ID',manMachineRatio:'1:2',singleTripTime:0,unlisted:hidden},{rppid:2,singleTripTime:3},
   ]},{procedureNo:'A2',routingsProcedureParameterMsgList:[]},
  ]},{materialNo:'B',routingsProcedureMsgList:[]},
 ],[
  {materialNo:'A',remark:'route',procedureRemark:'step',procedureNo:'A1',rppid:longId,manMachineRatio:'1:2',singleTripTime:0},
  {materialNo:'A',procedureNo:'A1',rppid:'2',singleTripTime:3},{materialNo:'A',procedureNo:'A2'},{materialNo:'B'},
 ]);
 await check(users,'userController/getUserList',page,[{uid:'LONG_ID',employeeNo:'001',unlisted:hidden}],[{uid:longId,employeeNo:'001'}]);
 await check({source:'departments'},'userController/getDepartmentList',{},[{did:3,didType:'00'}],[{did:'3',didType:'00'}]);
 await check({source:'andonConfig',ref:'Dept'},'userController/selectAndonConfigByDName',{departmentName:'Dept'},
  [{andonTitle:'Test'}],[{andonTitle:'Test'}]);
 await check({source:'fieldDefs',ref:'WORKORDER'},'entityCustomFieldDefController/listDefs',{entityType:'WORKORDER'},
  [{fieldCode:'F',enabled:0}],[{fieldCode:'F',enabled:0}]);
 await check({source:'optionalFields',ref:'WORKORDER_PROCEDURE'},'entityCustomFieldDefController/listOptionalCustomFieldCodes',
  {entityType:'WORKORDER_PROCEDURE'},[{fieldLabel:'Label',optionsJson:hidden}],[{fieldLabel:'Label'}]);
 assert.equal(checked.size,23);
 assert.equal(checked.size,mesAdminSources.length);

 const piece={source:'pieceWork',start,end};
 const pieces=['001','1','A','B',null].map((employeeNo,i)=>({recordNo:String(i),employeeNo,allocatedHours:i}));
 const directory=[['001','甲'],['1','乙'],['A','丙'],['A','丁']].map(([employeeNo,employeeName],i)=>({uid:i,employeeNo,employeeName,position:hidden}));
 const paged=data=>({success:true,data,totalItems:data.length});
 reply=(_,url)=>paged(url.endsWith('/getUserList')?directory:pieces);
 const names=await (await api(piece)).json();
 assert.deepEqual(names.rows.map(row=>row.employeeName),['甲','乙',null,null,null]);
 assert.deepEqual(names.rows.map(row=>row.employeeNo),pieces.map(row=>row.employeeNo));
 assert.deepEqual(names.rows.map(row=>row.allocatedHours),[0,1,2,3,4]);
 assert(!JSON.stringify(names).includes(hidden));
 reply=(_,url)=>url.endsWith('/getUserList')?{success:false}:paged(pieces);
 const unmatched=await (await api(piece)).json();
 assert.equal(unmatched.total,pieces.length);
 assert(unmatched.rows.every(row=>row.employeeName===null));
 reply=(_,url)=>{
  if(url.endsWith('/getUserList'))member.active=false;
  return paged(member.active?pieces:directory);
 };
 await assert.rejects(api(piece),{status:403});
 Object.assign(member,original);
 console.log('PASS 计件人员按完整工号关联，缺失、冲突和名册读取失败时保留工号，返回姓名前复核权限。');

 for(const mode of ['complete','duplicate','missing','changed','overflow','noTotal','unknownField']){
  reply=({pageNum})=>{
   const totalItems=mode==='noTotal'?undefined:mode==='overflow'?20001:mode==='changed'&&pageNum===2?3:2;
   const data=mode==='missing'&&pageNum===2?[]:mode==='unknownField'?[{unknown:hidden}]:[{uid:mode==='duplicate'?1:pageNum}];
   return {success:true,data,totalItems};
  };
  if(mode==='complete'){
   const result=await (await api(users)).json();
   assert.deepEqual(result.rows.map(row=>row.uid),['1','2']);
  }else await assert.rejects(api(users),{status:502});
 }
 reply=()=>({success:true,data:[],totalItems:0});
 assert.deepEqual(await mesAdminQuery(mesConfiguration().config,{source:'points'}),{rows:[],total:0});
 assert.equal(calls.at(-1).body.startTime,period.startTime);
 reply=()=>({success:true,data:{sim,countMessages:[{count:[1]}]}});
 await assert.rejects(api(pulse),{status:502});
 reply=()=>({success:false,message:hidden,data:1});
 await assert.rejects(api(count),error=>error.status===502&&!error.message.includes(hidden));
 reply=()=>{member.active=false;return {success:true,data:1};};
 await assert.rejects(api(count),{status:403});
 Object.assign(member,original);
 reply=()=>{member.id='another-admin';return {success:true,data:1};};
 await assert.rejects(api(count),{status:409});
 Object.assign(member,original);
 reply=()=>{env.DOON_MES_ACCESS_KEY_ID='synthetic-rotated';return {success:true,data:1};};
 await assert.rejects(api(count),{status:409});
 console.log('PASS 23 synthetic MES administrator queries, fixed requests, complete pagination, nested details, field filtering and authorization rechecks.');
 const range={startTime:'2026-10-24 00:00:00',endTime:'2026-10-25 00:00:00'};
 for(const name of ['procedures','schedules']){
  const attempts=[];
  globalThis.fetch=async(_,options)=>{
   const {pageNum,pageSize}=JSON.parse(options.body);
   attempts.push([pageNum,pageSize]);
   const offset=(pageNum-1)*pageSize;
   const data=Array.from({length:Math.min(pageSize,501-offset)},(_,i)=>({wopid:pageSize===500?i:offset+i||1}));
   return Response.json({success:true,totalItems:501,data});
  };
  const {rows}=await mesPages(mesConfiguration().config,name,range);
  assert.deepEqual(attempts,[[1,500],[2,500],[1,450],[2,450]]);
  assert.deepEqual(rows.map(row=>row.wopid),Array.from({length:501},(_,i)=>i));
 }
 for(const change of [true,false]){
  globalThis.fetch=async(_,options)=>{
   const {pageNum,pageSize}=JSON.parse(options.body);
   const data=Array.from({length:pageNum===1?pageSize:501-pageSize},(_,i)=>({wopid:i,qty:change?pageSize:1}));
   return Response.json({success:true,totalItems:501,data});
  };
  await assert.rejects(mesPages(mesConfiguration().config,'procedures',range),{status:502});
 }
 console.log('PASS Overlapping MES day pages require consistent task content and a complete set of unique IDs.');
 let now=Date.parse('2030-12-15T17:30:00Z'),active=0,peak=0,quantity=3;
 Date.now=()=>now;
 const reads=[];
 globalThis.fetch=async(url,options)=>{
  const path=url.split('/').at(-1),body=JSON.parse(options.body);
  reads.push({path,body});
  now+=200;
  peak=Math.max(peak,++active);
  await new Promise(resolve=>setImmediate(resolve));
  active--;
  if(path==='getMachineCount')return Response.json({success:true,data:quantity});
  if(path==='getMachineDetailById')return Response.json({success:true,data:{mid:body.mid}});
  return Response.json({success:true,totalItems:0,data:[]});
 };
 const query=async input=>(await api(input)).json();
 await warmMesAdminQueries();
 assert.equal(reads.length,0);
 Object.assign(env,{DOON_MES_SYNC_ENABLED:'1',DOON_MES_SYNC_INTERVAL_SECONDS:'300'});
 await Promise.all([warmMesAdminQueries(),warmMesAdminQueries()]);
 assert.equal(reads.length,16);
 assert(peak<=2);
 assert.deepEqual(reads.filter(r=>r.path==='listDefs').map(r=>r.body.entityType).sort(),['WORKORDER','WORKORDER_PROCEDURE']);
 assert.equal(reads.filter(r=>r.body.startTime===period.startTime&&r.body.endTime==='2030-12-16 23:59:59').length,8);
 const first=await query(count);
 assert.equal(first.rows[0].count,3);
 assert.deepEqual(await query(count),first);
 assert.equal((await query({source:'points',start,end:'2030-12-16'})).total,0);
 await assert.rejects(api({...count,ref:'1'}),{status:400});
 await assert.rejects(api(count,{'X-Workspace-Team':'team-1'}),{status:403});
 member.active=false;
 await assert.rejects(api(count),{status:403});
 Object.assign(member,original);
 assert.equal(reads.length,16);
 const detail=ref=>query({source:'machineDetail',ref});
 const results=await Promise.all([detail('1'),detail('2'),detail('1')]);
 assert.deepEqual(results.map(item=>item.rows[0].mid),['1','2','1']);
 assert.equal(reads.length,18);
 assert.deepEqual(await detail('1'),results[0]);
 await query({source:'points',start,end});
 assert.equal(reads.length,19);
 now=Date.parse(first.syncedAt)+299999;
 assert.deepEqual(await query(count),first);
 now++;
 quantity=-1;
 await assert.rejects(query(count),{status:502});
 quantity=4;
 const next=await query(count);
 assert.equal(next.rows[0].count,4);
 assert.notEqual(next.syncedAt,first.syncedAt);
 now+=295000;
 quantity=8;
 await warmMesAdminQueries();
 assert.equal((await query(count)).rows[0].count,8,'每轮主同步更新专题，即使上一轮的缓存还剩几秒才过期');
 env.DOON_MES_ACCESS_KEY_ID='synthetic-next';
 quantity=5;
 assert.equal((await query(count)).rows[0].count,5);
 env.DOON_MES_SYNC_ENABLED='0';
 for(quantity of [6,7])assert.equal((await query(count)).rows[0].count,quantity);
 console.log('PASS MES background reads, normalized keys, bounded concurrency, authentication on hits, expiry, failure recovery and credential rotation.');
}finally{
 Date.now=originalNow;
 globalThis.fetch=originalFetch;
}
