import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:net';
import http from 'node:http';

const base=path.resolve('test-output'),dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/mes-dashboard-build');
await fs.mkdir(base,{recursive:true});
const dir=await fs.mkdtemp(path.join(base,'mes-scheduler-'));
const originalEnv={...process.env},originalFetch=globalThis.fetch;
for(const name of Object.keys(process.env))if(/^DOON_|^IE_MAIL_|^SMTP_/i.test(name))delete process.env[name];
const syncDay=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
Object.assign(process.env,{DOON_DATA_DIR:dir,DOON_NO_AUTO_BACKUP:'1',DOON_MES_HISTORY_START:syncDay,DOON_MES_PROCEDURE_HISTORY_START:'2099-01-01',DOON_MES_RECENT_RECHECK_DAYS:'1',DOON_MES_READONLY_ENABLED:'1',DOON_MES_BASE_URL:'https://mes.scheduler.test/lightmesapi',DOON_MES_ACCESS_KEY_ID:'synthetic-scheduler-id',DOON_MES_ACCESS_KEY_SECRET:'synthetic-scheduler-secret',DOON_MES_WORKORDER_STATUSES:'[3]',DOON_MES_SYNC_ENABLED:'1',DOON_MES_SYNC_INTERVAL_SECONDS:'60'});
const {mesConfigurationFor,mesConfigurationReadiness}=await import(pathToFileURL(path.join(dist,'mes-configuration.mjs')));
const {mesDashboardScheduleConfig,createMesDashboardScheduler,runMesThread}=await import(pathToFileURL(path.join(dist,'mes-dashboard-job.mjs')));
const runtime=await import(pathToFileURL(path.join(dist,'runtime.mjs'))),api=await import(pathToFileURL(path.join(dist,'workspace-api.mjs')));
const {db}=runtime;
let scheduler,calls=0,coreCalls=0,fail=false,qty=10,clock=Date.now(),timerId=0;
const coreEndpoints=new Set(['filterWorkorder','selectWorkorderProcedure','selectProductionBackParamsByTime']);
const reportEndpoint='selectWorkorderTaskActionStatistics';
const reportRequests=[];
const optionalEndpoints=new Set(['selectWorkorderReportDataByTime','selectProceduresReportDataByTime','getMachineList','selectComplishReport','selectOeeReport','selectErrorReport','andonApiController','queryCraftHours']);
const warmedEndpoints=['getDepartmentList','getMachineCount','getUserList','selectInspectionBatches','selectPieceWorkDetails',reportEndpoint];
const unexpectedEndpoints=new Set();
function requestName(url){
 const name=url.split('/').at(-1);
 if(!coreEndpoints.has(name)&&!optionalEndpoints.has(name)&&name!==reportEndpoint)unexpectedEndpoints.add(name);
 return name;
}
const jobs=new Map(),messages=[];
const timers={setTimeout(fn,delay){const timer={id:++timerId,at:clock+delay,fn,unref(){}};jobs.set(timer.id,timer);return timer;},clearTimeout(timer){jobs.delete(timer.id);}};
const logger={info:message=>messages.push(message),error:message=>messages.push(message)};
const cache=()=>db.prepare("SELECT data FROM records WHERE kind='mes_dashboard_snapshot'").get()?.data;
const bounded=()=>{assert.equal(db.prepare("SELECT count(*) AS n FROM records").get().n,2);for(const table of ['mes_dashboard_lease','mes_dashboard_schedule_status','mes_dashboard_schedule_status_registration'])assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,1);};
const advance=async ms=>{clock+=ms;const due=[...jobs.values()].filter(job=>job.at<=clock).sort((a,b)=>a.at-b.at);for(const job of due){jobs.delete(job.id);await job.fn();}};
function mesResponse(name){
 const rows=name==='filterWorkorder'?[{woid:'1',workorderNo:'SYN-SCHEDULED',customerNo:'SYN',planQty:qty,completedQty:0,status:3}]
  :name===reportEndpoint?[{wtaid:'SYN-R1',workorderNo:'SYN-SCHEDULED',procedureNo:'P1',unit:'PCS',goodQty:qty,approveStatus:'审批完成'}]:[];
 return {success:true,code:1000,totalItems:rows.length,data:rows};
}
globalThis.fetch=async(url,init)=>{
 assert.match(String(url),/^https:\/\/mes\.scheduler\.test\/lightmesapi\/open\//);assert.equal(init.method,'POST');assert.equal(init.headers.AccessKeySecret,'synthetic-scheduler-secret');calls++;
 const name=requestName(String(url));
 if(name===reportEndpoint){
  reportRequests.push(JSON.parse(init.body));
  return new Response(null,{status:403});
 }
 if(optionalEndpoints.has(name))return new Response(null,{status:403});
 assert(coreEndpoints.has(name));coreCalls++;
 if(fail)throw Error('synthetic-scheduler-secret');
 return Response.json(mesResponse(name));
};
async function testMesRescan(){
 const day=offset=>new Date(Date.parse(syncDay)+offset*86400000).toISOString().slice(0,10);
 const settings={DOON_MES_SYNC_ENABLED:'1',DOON_MES_HISTORY_START:day(-2),DOON_MES_PROCEDURE_HISTORY_START:day(-2),DOON_MES_HISTORY_BATCH_DAYS:'1',DOON_MES_ERROR_RECHECK_DAYS:'1'};
 const prior=Object.fromEntries(Object.keys(settings).map(key=>[key,runtime.env[key]]));
 const originalBatch=runtime.env.DB.batch,priorFetch=globalThis.fetch;
 const status=()=>runtime.records().find(row=>row.kind==='mes_dashboard_status');
 const order={id:'syn-rescan-order',kind:'order',orderNo:'SYN-RESCAN'};
 let request=true,writes=0,checkpoint;
 const procedureDays=[];
 try{
  Object.assign(runtime.env,settings);
  globalThis.fetch=async(url,init)=>{
   const name=requestName(String(url));
   if(request&&name==='filterWorkorder')return new Response(null,{status:503});
   if(name==='selectWorkorderProcedure')procedureDays.push(JSON.parse(init.body).startTime.slice(0,10));
   return Response.json(mesResponse(name));
  };
  scheduler=createMesDashboardScheduler({db,config:mesDashboardScheduleConfig(runtime.env),clock:()=>clock,timers,logger,
   runWorker:input=>api.runMesDashboardWorker(request?{...input,rescanHistory:true}:input)});
  scheduler.start();
  const stable=cache();
  assert.equal((await scheduler.runOnce()).status,'failed');
  assert.equal(cache(),stable);
  assert.equal(status().rescanPending,true);
  request=false;
  runtime.env.DB.batch=async statements=>{
   if(++writes===3){
    checkpoint=cache();
    db.prepare("UPDATE mes_dashboard_lease SET fence=fence+1 WHERE id='scheduler'").run();
   }
   const result=await originalBatch(statements);
   if(writes===1)runtime.saveRecords([order]);
   return result;
  };
  assert.equal((await scheduler.runOnce()).status,'failed');
  assert.equal(cache(),checkpoint);
  assert.equal(status().rescanPending,undefined);
  const paused=JSON.parse(checkpoint).history;
  assert.equal(paused.rescan,true);
  assert.equal(paused.sources.procedures.nextDay,day(-2));
  clock+=60000;
  procedureDays.length=0;
  assert.equal((await scheduler.runOnce()).status,'complete');
  const done=JSON.parse(cache()).history;
  assert.deepEqual(procedureDays,[syncDay,day(-2)]);
  assert.equal(done.sources.procedures.round,paused.sources.procedures.round);
  assert.equal(done.rescan,undefined);
  assert(Object.values(done.sources).every(source=>source.state==='current'));
  assert.deepEqual(runtime.records().find(row=>row.id===order.id),order);
 }finally{
  scheduler?.stop();runtime.env.DB.batch=originalBatch;globalThis.fetch=priorFetch;Object.assign(runtime.env,prior);
 }
 console.log('PASS MES rescan survives an initial failure, checkpoints batches, rejects a lost lease and resumes without overwriting unrelated changes.');
}
async function testMesThread(){
 let input,arrived,requests=0;
 const server=http.createServer((req,res)=>{
  req.resume();requests++;
  const name=requestName(req.url);
  if(req.method!=='POST'||!req.url.startsWith('/lightmesapi/open/')||req.headers.accesskeysecret!==process.env.DOON_MES_ACCESS_KEY_SECRET||(!coreEndpoints.has(name)&&name!==reportEndpoint))return res.writeHead(403).end();
  const reply=()=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(mesResponse(name)));
  if(name==='filterWorkorder')arrived.resolve(reply);else reply();
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const settings={DOON_MES_BASE_URL:'http://127.0.0.1:'+server.address().port+'/lightmesapi',DOON_MES_ALLOW_HTTP:'1',DOON_MES_SYNC_ENABLED:'1'};
 const prior=Object.fromEntries(Object.keys(settings).map(key=>[key,runtime.env[key]]));
 const schedulerFetch=globalThis.fetch,background=[],warmed=Promise.withResolvers();
 globalThis.fetch=async(url,init)=>{
  background.push({url,method:init.method});
  if(background.length===warmedEndpoints.length)warmed.resolve();
  return new Response(null,{status:403});
 };
 try{
  Object.assign(process.env,settings);Object.assign(runtime.env,settings);
  scheduler=createMesDashboardScheduler({db,config:mesDashboardScheduleConfig(process.env),timers,logger,runWorker:value=>{input=value;return api.runMesDashboardWorker(value,runMesThread);}});
  scheduler.start();
  const order={id:'syn-order',kind:'order',orderNo:'SYN-UNRELATED'};
  const state=()=>({records:runtime.records(),revision:db.prepare("SELECT revision FROM workspace_revision WHERE id='main'").get().revision});
  for(const loseLease of [false,true]){
   qty++;requests=0;arrived=Promise.withResolvers();
   const before=state(),running=scheduler.runOnce();
   const release=await Promise.race([arrived.promise,running.then(({status})=>{throw Error('MES thread ended before first request: '+status);})]);
   let result;
   try{
    if(loseLease)assert.equal(db.prepare("UPDATE mes_dashboard_lease SET fence=fence+1 WHERE id='scheduler'").run().changes,1);
    else{
     await assert.rejects(()=>api.runMesDashboardWorker(input),error=>error.status===409);
     assert.deepEqual(state(),before);assert.equal(requests,1);
     runtime.saveRecords([order]);
    }
   }finally{release();result=await running;}
   assert.equal(result.status,loseLease?'failed':'complete');
   if(loseLease){assert.deepEqual(state(),before);assert.equal(requests,1);assert.equal(background.length,warmedEndpoints.length);}
   else{
    const snapshot=JSON.parse(cache());
    assert.equal(snapshot.workorders[0].planQty,qty);
    assert.deepEqual(snapshot.materialUses??[],[]);
    assert.deepEqual(snapshot.reports.map(row=>[row.wtaid,row.goodQty,row.approveStatus]),[['SYN-R1',qty,'1']]);
    assert.deepEqual(runtime.records().find(row=>row.id===order.id),order);
    const published=state();
    await Promise.race([warmed.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('MES prefetch timeout')),15000).unref())]);
    assert(background.every(({url,method})=>url.startsWith(settings.DOON_MES_BASE_URL+'/open/')&&method==='POST'));
    assert.deepEqual(background.map(({url})=>url.split('/').at(-1)).sort(),warmedEndpoints);
    assert.deepEqual(state(),published);
   }
  }
 }finally{
  globalThis.fetch=schedulerFetch;
  scheduler?.stop();Object.assign(runtime.env,prior);
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
 }
 console.log('PASS MES worker thread publishes independently of optional prefetch errors, rejects a concurrent refresh, preserves unrelated writes and stops after lease loss.');
}
try{
 assert.equal(mesDashboardScheduleConfig({}),null);
 assert.equal(mesDashboardScheduleConfig({...process.env,DOON_MES_SYNC_INTERVAL_SECONDS:'300'}).schedule.intervalMs,300000);
 assert.throws(()=>mesDashboardScheduleConfig({...process.env,DOON_MES_ACCESS_KEY_SECRET:''}));
 assert.throws(()=>mesDashboardScheduleConfig({...process.env,DOON_MES_SYNC_INTERVAL_SECONDS:'59'}));
 for(const interval of ['1e2',' 60 ','86401']){assert.equal(mesConfigurationReadiness({...process.env,DOON_MES_SYNC_INTERVAL_SECONDS:interval}).intervalValid,false);assert.throws(()=>mesDashboardScheduleConfig({...process.env,DOON_MES_SYNC_INTERVAL_SECONDS:interval}));}
 const prepared=mesConfigurationReadiness({...process.env,DOON_MES_ACCESS_KEY_ID:'',DOON_MES_ACCESS_KEY_SECRET:''});assert.equal(prepared.parametersReady,true);assert.equal(prepared.configured,false);assert(!JSON.stringify(prepared).includes('synthetic-scheduler-secret'));
 assert.equal(mesConfigurationFor({...process.env,DOON_MES_SHIFT_START:'25:00:00',DOON_MES_SHIFT_END:'08:00:00'}).config,null);
 assert.equal(mesConfigurationReadiness(process.env).reportsReady,true);
 assert.equal(mesConfigurationReadiness({...process.env,DOON_MES_DEPARTMENT_ID:'1'}).reportsReady,false);
 const check=spawnSync(process.execPath,[path.join(dist,'mes-config-check.mjs')],{env:{...process.env,DOON_DATA_DIR:path.join(dir,'must-not-create')},encoding:'utf8',windowsHide:true});assert.equal(check.status,0,check.stderr);assert(!check.stdout.includes('synthetic-scheduler-secret'));assert.equal(JSON.parse(check.stdout).configured,true);assert.equal(await fs.stat(path.join(dir,'must-not-create')).then(()=>true,()=>false),false);
 console.log('PASS MES readiness validates non-secret parameters before keys, never logs credentials or opens a database, and rejects invalid intervals/shifts.');
 const config=mesDashboardScheduleConfig(process.env);
 scheduler=createMesDashboardScheduler({db,config,runWorker:api.runMesDashboardWorker,clock:()=>clock,timers,logger});scheduler.start();
 assert.equal(calls,0);await advance(59999);assert.equal(calls,0);await advance(1);assert.equal(coreCalls,3);assert(calls>coreCalls);bounded();
 assert.equal(JSON.parse(cache()).workorders[0].planQty,10);
 assert.deepEqual(reportRequests,[{
  startTime:syncDay,endTime:new Date(Date.parse(syncDay+'T00:00:00Z')+86400000).toISOString().slice(0,10),
  statusList:[0,1],shiftStartTime:'',shiftEndTime:'',pageNum:1,pageSize:1000,
 }]);
 assert.equal(JSON.parse(cache()).reports.length,0);
 const reportStatus=JSON.parse(db.prepare("SELECT data FROM records WHERE kind='mes_dashboard_status'").get().data).sourceStatus.reports;
 assert.equal(reportStatus.state,'unavailable');assert.match(reportStatus.message,/未更新/);
 console.log('PASS MES scheduled core snapshot publishes with a credential limited to the original endpoints.');
 const first=cache();await advance(60000);assert.equal(cache(),first);bounded();qty=11;await advance(60000);assert.notEqual(cache(),first);bounded();
 assert.deepEqual(await fs.readdir(path.join(dir,'files')),[]);
 console.log('PASS MES minute scheduler waits until due, writes only one current cache/status, reuses unchanged data and creates no archive files or batches.');
 const stable=cache(),beforeCalls=calls;
 await assert.rejects(()=>api.runMesDashboardWorker({lease:{workerId:'invalid-worker',fence:1}}),error=>error.status===409);assert.equal(calls,beforeCalls);assert.equal(cache(),stable);
 const originalBatch=runtime.env.DB.batch;let invalidate=true;
 runtime.env.DB.batch=async statements=>{if(invalidate){invalidate=false;db.prepare("UPDATE mes_dashboard_lease SET fence=fence+1 WHERE id='scheduler'").run();}return originalBatch(statements);};
 qty=12;try{await advance(60000);}finally{runtime.env.DB.batch=originalBatch;}
 assert.equal(cache(),stable);bounded();
 console.log('PASS expired and superseded scheduler leases cannot issue fresh source reads or publish data after the final lease check.');
 fail=true;await advance(60000);const firstDelay=Math.min(...[...jobs.values()].map(job=>job.at-clock));assert(firstDelay>=60000);await advance(firstDelay);const secondDelay=Math.min(...[...jobs.values()].map(job=>job.at-clock));assert(secondDelay>=120000);
 assert.equal(cache(),stable);bounded();assert(!messages.join('\n').includes('synthetic-scheduler-secret'));
 fail=false;await advance(secondDelay);bounded();assert.equal(JSON.parse(cache()).workorders[0].planQty,12);
 runtime.env.DOON_MES_SYNC_ENABLED='0';const beforeDisabled=calls;await advance(60000);assert.equal(calls,beforeDisabled);bounded();scheduler.stop();assert.equal(jobs.size,0);
 console.log('PASS MES failures back off, keep the last successful data, conceal secrets, recover without growing history and honor a disabled task.');
 await testMesRescan();
 await testMesThread();
 assert.deepEqual([...unexpectedEndpoints],[]);
}finally{scheduler?.stop();globalThis.fetch=originalFetch;db.close();for(const name of Object.keys(process.env))if(!(name in originalEnv))delete process.env[name];Object.assign(process.env,originalEnv);}

const safeEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^DOON_|^IE_MAIL_|^SMTP_/i.test(key)));
for(const mode of ['disabled','missing-keys','review','supplier','ready']){
 const dataDir=await fs.mkdtemp(path.join(base,'mes-mode-'+mode+'-'));
 const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const env={...safeEnv,DOON_DATA_DIR:dataDir,DOON_NO_AUTO_BACKUP:'1',DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_MES_SYNC_ENABLED:mode==='disabled'?'0':'1',DOON_MES_SYNC_INTERVAL_SECONDS:'60',DOON_MES_HISTORY_START:'2099-01-01',DOON_MES_PROCEDURE_HISTORY_START:'2099-01-01',DOON_MES_RECENT_RECHECK_DAYS:'1',DOON_MES_READONLY_ENABLED:'1',DOON_MES_BASE_URL:'https://mes.scheduler.test/lightmesapi',DOON_MES_ACCESS_KEY_ID:'synthetic-id',DOON_MES_ACCESS_KEY_SECRET:mode==='missing-keys'?'':'synthetic-secret',DOON_MES_WORKORDER_STATUSES:'[3]'};
 const init=spawnSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});assert.equal(init.status,0);
 if(mode==='review')env.DOON_REVIEW_MODE='1';
 if(mode==='supplier'){env.DOON_SERVER_MODE='supplier';env.DOON_SUPPLIER_PUBLIC_ORIGIN='https://synthetic.test';}
 const headers=mode==='supplier'?{Host:'synthetic.test','X-Forwarded-Proto':'https'}:{};
 const child=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);const done=new Promise(resolve=>child.once('exit',resolve));
 try{
  let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error('Synthetic mode startup failed');try{const status=await new Promise((resolve,reject)=>http.get({hostname:'127.0.0.1',port,path:'/health',headers},res=>{res.resume();resolve(res.statusCode);}).on('error',reject));if(status===200){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,50));}assert(ready);
  const check=new DatabaseSync(path.join(dataDir,'workspace.sqlite'),{readOnly:true});
  try{assert.equal(check.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='mes_dashboard_lease'").get().n,mode==='ready'?1:0);assert.equal(check.prepare("SELECT count(*) AS n FROM records WHERE kind LIKE 'mes_dashboard_%'").get().n,0);}finally{check.close();}
  assert(!logs.includes('synthetic-secret'));
 }finally{child.kill();await done;}
}
console.log('PASS MES actual server: disabled/missing-key/review/supplier modes never start the task; ready startup waits until the first minute.');
await fs.writeFile(path.join(dir,'result.json'),JSON.stringify({checks:8,syntheticOnly:true,productionTouched:false,cacheRows:2,newSourceFiles:0,newBatchRecords:0},null,2));
