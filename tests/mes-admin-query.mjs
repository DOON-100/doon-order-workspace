import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundled=await build({
 stdin:{resolveDir:process.cwd(),contents:`
  export {mesAdminPost} from './lib/mes-dashboard-api';
  export {mesAdminQuery,warmMesAdminQueries} from './lib/mes-admin-query';
  export {mesConfiguration,mesPages} from './lib/mes-dashboard-client';
  export {mesAdminSources} from './lib/mes-admin-sources';
  export {mesCraftRoutes,mesInspectionVerdict,mesLightSegments} from './lib/mes-admin-analytics';
  export {mesDepartmentStaff} from './lib/mes-organization';
  export {env} from 'cloudflare:workers';
 `},
 bundle:true,platform:'node',format:'esm',write:false,alias:{'@':process.cwd()},
 plugins:[{name:'synthetic-admin-session',setup(b){
  b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'mes-admin-test'}));
  b.onLoad({filter:/.*/,namespace:'mes-admin-test'},()=>({contents:'export const env={}; export const getChatGPTUser=()=>env.user;'}));
 }}],
});
const {mesAdminPost,mesAdminQuery,warmMesAdminQueries,mesAdminSources,env,mesConfiguration,mesPages,mesCraftRoutes,mesInspectionVerdict,mesLightSegments,mesDepartmentStaff}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
{
 const verdicts={
  pass:['合格','通过',' OK ','pass'],
  fail:['未通过','不通过','未合格','不合格','NG','NOT OK','不良','报废','异常','fail'],
  other:['特采','待定','待确认是否合格','PENDING','',null],
 };
 for(const [expected,names] of Object.entries(verdicts)){
  for(const name of names)assert.equal(mesInspectionVerdict(name),expected,String(name));
 }
 const day='2026-12-12';
 const light=(startTime,endTime)=>({startTime,endTime,color:'001'});
 const {segments,incomplete}=mesLightSegments([
  light(day+' 23:00:00','2026-12-13 00:00:00'),
  light('2026-12-11 23:45:00',day+' 00:15:00'),
  light(day+' 01:00:00',day+' 01:00:15'),light('2026-12-11 02:00:00','2026-12-11 04:00:00'),
  light(day+' 09:00:00',null),light(day+' 12:00:00',day+' 12:00:00'),light(day+' 11:00',day+' 10:00'),light(day,day),
  light('2026-02-30 00:00:00',day+' 18:00:00'),light(day+' 01:01:00',day+' 24:30:00'),light('01:00:00','01:00:15')
 ],day);
 assert.deepEqual(segments.map(s=>[s.start,s.end]),[[0,900],[3600,3615],[82800,86400]]);
 assert.equal(incomplete,7);
 const step={routingsName:'同名路线',procedureName:'同名工序',routeIndex:1,procedureIndex:1};
 const routes=mesCraftRoutes([step,{...step,rppid:'P2'},{...step,procedureIndex:2},{...step,routeIndex:2},{routeIndex:3}]);
 assert.deepEqual(routes.map(route=>route.steps.map(([,params])=>params.length)),[[2,1],[1],[]]);
 const department=(did,departmentName)=>({did,departmentName});
 const named=department('1','同名组'),other=department('2','同名组'),unique=department('3','唯一组');
 const users=[named,other,department('','同名组'),department('','唯一组'),department('4','唯一组'),department('2','旧名'),unique];
 const {groups,unmatched}=mesDepartmentStaff([named,other,unique],users);
 assert.deepEqual(groups.map(g=>g.staff),[[users[0]],[users[1],users[5]],[users[6]]]);
 assert.deepEqual(unmatched,[users[2],users[3],users[4]]);
 assert.equal(mesDepartmentStaff([named,named],[named]).unmatched.length,1);
 console.log('PASS 质检按明确判定归类，灯色跨日按查询日截取，人员按部门 ID 唯一关联。');
}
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
 const directory=[{uid:1,employeeNo:'P1',employeeName:'合成甲',position:'合成装配工',departmentName:hidden}];
 const rosterUrl=baseUrl+'/open/userController/getUserList';
 const named=input.source==='pieceWork';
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
const sim='SIM-01',singleDay={ref:sim,start};
const lightTime={sim,startTime:period.startTime,endTime:start+' 23:59:59'};
const count={source:'machineCount'},users={source:'users'},activeTasks={source:'activeTasks'};
try{
 const original={...member};
 for(const change of [{role:'supplier'},{active:false},{personnelType:'external'}]){
  Object.assign(member,original,change);
  await assert.rejects(api(users),{status:403});
 }
 Object.assign(member,original);
 await assert.rejects(api(users,{'X-Workspace-Team':'team-1'}),{status:403});
 for(const input of [null,{}, {source:'constructor'},{source:'deleteUser'},{...users,url:'https://other.invalid'},
  {...users,pageSize:10000},{...users,tid:'1'},{source:'machineDetail',ref:'9223372036854775808'},
  {...activeTasks,start},{...activeTasks,ref:'1'},{...activeTasks,status:'1'},{...activeTasks,statusList:'1'},
  {source:'materialDetail',ref:2},{source:'andonConfig',ref:' '},
  {source:'lightDay',ref:sim},{source:'lightDay',...singleDay,end},{source:'pulseCount',start,ref:'bad sim'},
  {source:'workcenterOwners'},{source:'fieldDefs',ref:'WORKORDER'},{source:'optionalFields',ref:'WORKORDER_PROCEDURE'},
  ...['points','spotInspections','repairs','maintenance','mouldChanges','mouldMaintenance','materialUses'].map(source=>({source,start,end})),
  {source:'pieceWork',start:'2026-02-30',end},{source:'pieceWork',start:end,end:start}]){
  await assert.rejects(api(input),{status:400});
 }
 assert.equal(calls.length,0);

 member.role='sales';
 await check(count,'machine/getMachineCount',{},0,[{count:0}]);
 const task={machineNo:'M1',workorderNo:'WO1',taskNo:'T1',procedureNo:'P1',procedureName:'装配',startTime:'2025-12-31 23:50:00'};
 const excluded=[{status:2},{status:null},{endTime:period.startTime},{startTime:null},{startTime:'2026-02-30 12:00:00'},
  {startTime:'2026-01-01'},{startTime:'2099-01-01 00:00:00'},{machineNo:''},{workorderNo:' '}];
 await check(activeTasks,'workorderController/selectWorkorderTaskActionStatistics',{status:1,...page},[
  {...task,wtaid:'LONG_ID',wtid:2,status:1,approveStatus:hidden,employeeName:hidden},
  {workorderNo:'WO2',mid:'LONG_ID',wtaid:3,startTime:'2026-01-01T00:00:00Z',endTime:null},
  ...excluded.map((fields,i)=>({...task,wtaid:i+10,...fields})),
 ],[{...task,wtaid:longId,wtid:'2',endTime:null},{workorderNo:'WO2',mid:longId,wtaid:'3',startTime:'2026-01-01 08:00:00'}]);
 reply=({pageNum})=>({success:true,totalItems:2,data:[{...task,wtaid:pageNum,status:pageNum===1?2:'1'}]});
 const running=await (await api(activeTasks)).json();
 assert.equal(running.total,1);
 assert.deepEqual(running.rows.map(row=>row.wtaid),['2']);
 assert.deepEqual(calls.at(-1).body,{status:1,pageNum:2,pageSize:500});
 reply=()=>({success:true,totalItems:2,data:[{...task,wtaid:1,status:2}]});
 await assert.rejects(api(activeTasks),{status:502});
 await check({source:'machineDetail',ref:longId},'machine/getMachineDetailById',{mid:longId},
  {mid:'LONG_ID',machineNo:'M1',documents:hidden,machineImage:hidden},[{mid:longId,machineNo:'M1'}]);
 const inspection={recordNo:'TEST-1',inspectionNo:'I1',result:0};
 await check({source:'inspectionBatches',start,end},'equipmentInspection/selectInspectionBatches',
  {...page,...period,statusList:[1,2,3]},[{...inspection,unlisted:hidden}],[inspection]);
 const piece={source:'pieceWork',start,end};
 const pieceRow={recordNo:'TEST-1',employeeNo:'P1',allocatedHours:null,allocatedQty:0,participationHours:1.25};
 await check(piece,'points/selectPieceWorkDetails',{...page,...period},
  [{...pieceRow,unlisted:hidden}],[{...pieceRow,employeeName:'合成甲',employeePosition:'合成装配工'}]);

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
  {materialNo:'A',routeIndex:1,procedureIndex:1,remark:'route',procedureRemark:'step',procedureNo:'A1',rppid:longId,manMachineRatio:'1:2',singleTripTime:0},
  {materialNo:'A',routeIndex:1,procedureIndex:1,procedureNo:'A1',rppid:'2',singleTripTime:3},
  {materialNo:'A',routeIndex:1,procedureIndex:2,procedureNo:'A2'},{materialNo:'B',routeIndex:2,procedureIndex:undefined},
 ]);
 reply=()=>({success:true,data:[{routingsProcedureMsgList:[{}]}]});
 await assert.rejects(api({source:'materialDetail',ref:'2'}),{status:502});
 await check(users,'userController/getUserList',page,[{uid:'LONG_ID',employeeNo:'001',unlisted:hidden}],[{uid:longId,employeeNo:'001'}]);
 await check({source:'departments'},'userController/getDepartmentList',{},[{did:3,didType:'00'}],[{did:'3',didType:'00'}]);
 await check({source:'andonConfig',ref:'Dept'},'userController/selectAndonConfigByDName',{departmentName:'Dept'},
  [{andonTitle:'Test'}],[{andonTitle:'Test'}]);
 assert.equal(checked.size,15);
 assert.equal(checked.size,mesAdminSources.length);

 const pieces=['001','1','A','B',null].map((employeeNo,i)=>({recordNo:String(i),employeeNo,allocatedHours:i}));
 const directory=[['001','甲'],['1','乙'],['A','丙'],['A','丁']].map(([employeeNo,employeeName],i)=>({uid:i,employeeNo,employeeName,position:i?'合成装配工':'合成检验工',departmentName:hidden}));
 const paged=data=>({success:true,data,totalItems:data.length});
 reply=(_,url)=>paged(url.endsWith('/getUserList')?directory:pieces);
 const names=await (await api(piece)).json();
 assert.deepEqual(names.rows.map(row=>row.employeeName),['甲','乙',null,null,null]);
 assert.deepEqual(names.rows.map(row=>row.employeePosition),['合成检验工','合成装配工',null,null,null]);
 assert.deepEqual(names.rows.map(row=>row.employeeNo),pieces.map(row=>row.employeeNo));
 assert.deepEqual(names.rows.map(row=>row.allocatedHours),[0,1,2,3,4]);
 assert(!JSON.stringify(names).includes(hidden));
 reply=(_,url)=>url.endsWith('/getUserList')?{success:false}:paged(pieces);
 const unmatched=await (await api(piece)).json();
 assert.equal(unmatched.total,pieces.length);
 assert(unmatched.rows.every(row=>row.employeeName===null&&row.employeePosition===null));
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
 assert.deepEqual(await mesAdminQuery(mesConfiguration().config,{source:'pieceWork'}),{rows:[],total:0});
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
 console.log('PASS 15 synthetic MES staff queries, active task filtering, complete pagination, nested details and authorization rechecks.');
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
 for(const name of ['procedures','schedules']){
  for(const fault of ['','missing','changed','wrongId','duplicate']){
   const calls=[];
   const noon='2026-10-24 12:00:00',six='2026-10-24 06:00:00';
   const task=wopid=>({wopid,qty:1});
   globalThis.fetch=async(_,options)=>{
    const {startTime:a,endTime:b,pageNum,pageSize}=JSON.parse(options.body);
    calls.push([a,b,pageNum]);
    assert.equal(pageSize,500);
    const reply=(data,totalItems=data.length)=>Response.json({success:true,totalItems,data});
    const batch=(first,count)=>Array.from({length:count},(_,i)=>task(first+i));
    if(a===range.startTime&&b===range.endTime)return reply(batch(0,500),1100);
    assert.equal(pageNum,1);
    if(b===noon&&a===range.startTime)return reply(batch(0,500),700);
    if(b===six)return reply(batch(0,400));
    if(a===six)return reply(batch(399,301));
    assert.equal(a,noon);
    const tail=batch(699,401);
    if(fault==='missing')tail.pop();
    if(fault==='changed')tail[0].qty++;
    if(fault==='wrongId')tail[0]=task(2000);
    if(fault==='duplicate')tail[1]=tail[0];
    return reply(tail);
   };
   let checks=0;
   const run=()=>mesPages(mesConfiguration().config,name,range,async()=>{checks++;});
   if(fault)await assert.rejects(run(),{status:502});
   else{
    const {rows}=await run();
    assert.deepEqual(rows.map(r=>r.wopid),Array.from({length:1100},(_,i)=>i));
    assert.equal(calls.length,6);
    assert.equal(checks,calls.length);
   }
  }
 }
 console.log('PASS Dense MES windows reconcile boundary seconds, reject gaps and conflicts, and renew the lease on each read.');
 let retryTime=Date.now()+500;
 Date.now=()=>retryTime;
 for(const [mode,attempts] of [['recovered',3],['exhausted',3],['deadline',1],['forbidden',1],['leaseLost',1]]){
  const requested=[];
  let checks=0;
  globalThis.fetch=async(_,options)=>{
   retryTime+=200;
   const body=JSON.parse(options.body);
   requested.push(body);
   if(body.pageNum===2){
    if(mode==='forbidden')return new Response(null,{status:403});
    if(mode!=='recovered'||requested.length===2)return new Response(null,{status:503});
    if(requested.length===3)throw new TypeError('synthetic network failure');
   }
   return Response.json({success:true,totalItems:2,data:[{wopid:body.pageNum}]});
  };
  const check=async()=>{
   if(++checks===3&&mode==='leaseLost')throw Object.assign(Error('lease expired'),{status:409});
  };
  const run=()=>mesPages(mesConfiguration().config,'procedures',range,check,mode==='deadline'?retryTime+800:Infinity);
  if(mode==='recovered')assert.deepEqual((await run()).rows,[{wopid:1},{wopid:2}]);
  else await assert.rejects(run(),{status:mode==='leaseLost'?409:502});
  assert.deepEqual(requested,[1,...Array(attempts).fill(2)].map(pageNum=>({...range,pageNum,pageSize:500})));
  assert.equal(checks,requested.length+(mode==='leaseLost'?1:0));
 }
 console.log('PASS MES retries transient failures on the same page within the attempt, time and lease limits, and never retries HTTP 403.');
 for(const name of ['procedures','schedules']){
  for(const mode of ['cluster','singleSecond','splitAgain','missing','conflict','changedTotal']){
   const tasks=Array.from({length:1037},(_,wopid)=>({wopid,qty:1,second:mode==='splitAgain'?wopid*20:0}));
   // 每次二分都分出一条稀疏记录，直到剩下同一秒的密集任务。
   if(mode==='singleSecond'){
    for(let span=86400;span>1;span=Math.floor(span/2))tasks.push({wopid:tasks.length,qty:1,second:span-1});
   }
   const seconds=value=>(Date.parse(value.replace(' ','T')+'Z')-Date.parse('2026-10-24T00:00:00Z'))/1000;
   let checks=0,requests=0;
   const retries=[];
   globalThis.fetch=async(_,options)=>{
    retryTime+=200;
    requests++;
    const {startTime,endTime,pageNum,pageSize}=JSON.parse(options.body);
    const from=seconds(startTime),to=seconds(endTime);
    const window=tasks.filter(row=>row.second>=from&&row.second<to);
    const offset=(pageNum-1)*pageSize;
    const data=window.slice(offset,offset+pageSize);
    const retry=pageSize!==500;
    if(retry)retries.push(to-from);
    // 两种页宽各自都有漏行，只有按稳定标识合并才能收齐。
    if(from===0){
     const gap=retry&&mode!=='missing'&&mode!=='splitAgain'?799:600;
     if(offset<=gap&&gap<offset+data.length)data[gap-offset]=tasks[0];
     if(retry&&mode==='conflict'&&pageNum===1)data[0]={...tasks[0],qty:2};
    }
    const totalItems=window.length+(retry&&mode==='changedTotal'?1:0);
    return Response.json({success:true,totalItems,data});
   };
   const run=()=>mesPages(mesConfiguration().config,name,range,async()=>{checks++;});
   if(mode==='cluster'||mode==='singleSecond'||mode==='splitAgain'){
    const {rows}=await run();
    assert.deepEqual(rows.sort((a,b)=>a.wopid-b.wopid),tasks);
    if(mode==='singleSecond')assert(retries.includes(1));
    if(mode==='splitAgain')assert(retries.includes(6*3600));
   }else await assert.rejects(run(),{status:502});
   assert(retries.length>0);
   assert(requests<=200);
   assert.equal(checks,requests);
  }
 }
 console.log('PASS MES per-second task retries reconcile overlapping pages and reject gaps, conflicts and changing totals within the shared read budget.');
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
 const expectedWarm=['getMachineCount','getDepartmentList','getUserList','selectInspectionBatches','selectPieceWorkDetails','selectWorkorderTaskActionStatistics'];
 assert.deepEqual(reads.map(r=>r.path).sort(),expectedWarm.sort());
 assert.deepEqual(reads.filter(r=>r.path==='selectWorkorderTaskActionStatistics').map(r=>r.body),[{status:1,...page}]);
 assert.equal((await query(activeTasks)).total,0);
 assert(peak<=2);
 assert.deepEqual(reads.filter(r=>r.body.startTime===period.startTime&&r.body.endTime==='2030-12-16 23:59:59').map(r=>r.path).sort(),
  ['selectInspectionBatches','selectPieceWorkDetails']);
 const first=await query(count);
 assert.equal(first.rows[0].count,3);
 assert.deepEqual(await query(count),first);
 assert.equal((await query({...piece,end:'2030-12-16'})).total,0);
 await assert.rejects(api({...count,ref:'1'}),{status:400});
 await assert.rejects(api(count,{'X-Workspace-Team':'team-1'}),{status:403});
 member.role='viewer';
 assert.equal((await (await api(count)).json()).rows[0].count,3);
 member.personnelType='external';
 await assert.rejects(api(count),{status:403});
 Object.assign(member,original);
 member.active=false;
 await assert.rejects(api(count),{status:403});
 Object.assign(member,original);
 assert.equal(reads.length,expectedWarm.length);
 const detail=ref=>query({source:'machineDetail',ref});
 const results=await Promise.all([detail('1'),detail('2'),detail('1')]);
 assert.deepEqual(results.map(item=>item.rows[0].mid),['1','2','1']);
 assert.equal(reads.length,expectedWarm.length+2);
 assert.deepEqual(await detail('1'),results[0]);
 await query(piece);
 assert.equal(reads.length,expectedWarm.length+3);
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
