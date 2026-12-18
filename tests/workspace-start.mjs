import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {setImmediate as settle} from 'node:timers/promises';
import {build} from 'esbuild';

const {outputFiles}=await build({
 stdin:{contents:`export {startWorkspace} from './app/workspace-start';export {workspaceReadQueue} from './app/workspace-read-queue';`,resolveDir:process.cwd()},
 bundle:true,write:false,platform:'browser',format:'iife',globalName:'entry',alias:{'@':process.cwd()},
});
const me={userId:'synthetic-user',id:'synthetic-member',active:true,role:'clerk',departments:['engineering']};
const navigation={me,revision:7},feed={memberId:me.id,revision:7,tasks:[{id:'synthetic-task'}]};
const team='synthetic-team',route='personal-tasks:{}',signal=()=>new AbortController().signal;
const abort=error=>error.name==='AbortError';

// 隔离每次打开页面的浏览器环境，使用真实队列和工作组请求逻辑，手动控制响应先后。
function launch(path='personal-tasks'){
 const location=new URL('https://workspace.test/'+path),calls=[];
 const {startWorkspace,workspaceReadQueue}=runInNewContext(outputFiles[0].text+'\nentry',{
  URL,URLSearchParams,Request,Response,Headers,FormData,AbortController,DOMException,setTimeout,clearTimeout,
  location,window:{location},sessionStorage:{getItem:key=>key==='doon-business-team:'+me.userId?team:null},
  fetch(url,init){
   const response=Promise.withResolvers();
   calls.push({url,signal:init.signal,team:new Headers(init.headers).get('X-Workspace-Team'),
    send:(data,status=200)=>response.resolve(Response.json(data,{status}))});
   return response.promise;
  },
 });
 const start=startWorkspace(me.userId,me.role);
 return {start,queue:workspaceReadQueue,calls};
}

{
 const {start,calls}=launch();
 assert.deepEqual(calls.map(r=>r.url),['/api/workspace/data?scope=navigation','/api/workspace/project-collaboration-data']);
 assert.deepEqual(calls.map(r=>r.team),[team,null]);
 assert(start.matches(me.userId,team,route));
 assert(!start.matches('other-user',team,route));
 assert(!start.matches(me.userId,'other-team',route));
 assert(!start.matches(me.userId,team,'personal-tasks:{"customerId":"other"}'));
 calls[1].send(feed);await settle();
 assert.equal(calls.length,2,'Drawing reads must wait for department authorization');
 assert.equal(start.ready(),undefined);
 calls[0].send(navigation);await settle();
 assert.deepEqual(start.ready(),navigation);
 assert.equal(start.ready(),undefined);assert.equal(start.take(signal()),undefined);
 assert.deepEqual(await start.takePersonal(me.id,7,signal()),feed);
 assert.equal(start.takePersonal(me.id,7,signal()),undefined);
 assert.equal(calls[2].url,'/api/workspace/drawing-todos');assert.equal(calls[2].team,team);
 const drawing=start.takeDrawing(signal());
 assert.equal(start.takeDrawing(signal()),undefined);
 const summary={memberId:me.id,revision:7,todos:[]};
 calls[2].send(summary);assert.deepEqual(await drawing,summary);
 assert.equal(calls.length,3);start.clear();
}
console.log('PASS start reads navigation and personal tasks concurrently, scopes drawings after authorization and consumes each response once');

{
 const {start,calls}=launch();
 calls[0].send(navigation);calls[1].send(feed);await settle();
 calls[2].send({memberId:me.id,revision:7,todos:[]});await settle();
 assert.equal(start.readyPersonal(me.id,8),undefined);
 assert.equal(start.readyDrawing('other-member',7),undefined);
 assert.deepEqual(start.readyPersonal(me.id,7),feed);
 assert.deepEqual(start.readyDrawing(me.id,7),[]);
 assert.equal(start.takePersonal(me.id,7,signal()),undefined);
 assert.equal(start.takeDrawing(signal()),undefined);
 start.clear();
}

for(const changed of [{active:false},{role:'viewer'},{userId:'other-user'}]){
 const {start,calls}=launch();
 const nav=start.take(signal());
 calls[0].send({me:{...me,...changed},revision:7});
 await assert.rejects(nav);
 assert.equal(start.ready(),undefined);assert.equal(calls.length,2);
 start.clear();calls[1].send(feed);
}
for(const path of ['personal-tasks','personal-tasks?customerId=a','personal-tasks?projectId=b']){
 const {start,calls}=launch(path);
 calls[0].send(path==='personal-tasks'?{me:{...me,departments:[]},revision:7}:navigation);
 await start.take(signal());
 assert.equal(calls.length,2);assert.equal(start.takeDrawing(signal()),undefined);
 start.clear();calls[1].send(feed);
}
console.log('PASS wrong identities, inactive members, missing departments and restricted contexts do not start drawing reads');

{
 const {start,calls}=launch('customers');
 assert.deepEqual(calls.map(r=>r.url).sort(),['/api/workspace/customer-directory-page','/api/workspace/data?scope=customer-directory']);
 assert(calls.every(r=>r.team===team));
 start.clear();assert(calls.every(r=>r.signal.aborted));
 for(const r of calls)r.send({});
 assert.equal(start.directory.take(signal()),undefined);
 assert.equal(launch('orders').calls.length,0);
}
{
 const {start,calls}=launch('customers');
 const ready=start.prepareDirectory();
 const page={page:0,memberId:me.id,revision:7,customerAccounts:[]};
 for(const read of calls)read.send(read.url.endsWith('customer-directory-page')?page:navigation);
 await ready;
 assert.deepEqual(start.ready(),navigation);
 assert.deepEqual(start.directory.peek(),page);
 assert.deepEqual(await start.directory.take(signal()),page);
 assert.equal(start.directory.peek(),undefined);
 assert.equal(calls.length,2);
 start.clear();
}
{
 const {start,calls}=launch('customers');
 await start.prepareDirectory();
 assert.equal(start.ready(),undefined);
 const pending=start.take(signal());
 const page=start.directory.take(signal());
 calls.find(r=>r.url.endsWith('customer-directory-page')).send({error:'synthetic'},503);
 calls.find(r=>r.url.includes('scope=customer-directory')).send(navigation);
 await assert.rejects(page,e=>e.status===503);
 assert.deepEqual(await pending,navigation);
 assert.equal(calls.length,2);
 start.clear();
}
console.log('PASS the customer directory reuses ready rows and hands slow or failed reads to the correct queries');

{
 const {start,calls,queue}=launch();
 const nav=start.take(signal()),personal=start.takePersonal(me.id,7,signal());
 queue.setPage('customer-projects:{}');start.clear();
 assert.equal(calls[0].signal.aborted,false,'Navigation already owned by its query can be shared within one team');
 assert(calls[1].signal.aborted);
 calls[0].send(navigation);calls[1].send(feed);
 await assert.rejects(personal,abort);assert.deepEqual(await nav,navigation);
 assert.equal(calls.length,2,'Late navigation must not launch drawing reads on a different page');
 assert(!start.matches(me.userId,team,route));
}
{
 const {start,calls,queue}=launch();
 const nav=start.take(signal()),personal=start.takePersonal(me.id,7,signal());
 queue.setScope(me.userId+':another-team');start.clear();
 assert(calls.every(r=>r.signal.aborted));
 calls[0].send(navigation);calls[1].send(feed);
 await Promise.all([assert.rejects(nav,abort),assert.rejects(personal,abort)]);
 assert.equal(start.ready(),undefined);
}
{
 const {start,calls}=launch();
 calls[0].send(navigation);calls[1].send(feed);await settle();
 start.clear();
 assert(calls[2].signal.aborted);calls[2].send({todos:[]});
 assert.equal(start.ready(),undefined);assert.equal(start.takeDrawing(signal()),undefined);
 assert.equal(start.takePersonal(me.id,7,signal()),undefined);
}
{
 const {start,calls}=launch();
 const controller=new AbortController(),personal=start.takePersonal(me.id,7,controller.signal);
 controller.abort();assert(calls[1].signal.aborted);assert(!calls[0].signal.aborted);
 calls[1].send(feed);await assert.rejects(personal,abort);
 start.clear();assert(calls[0].signal.aborted);calls[0].send(navigation);
 await settle();assert.equal(calls.length,2);
}
console.log('PASS leaving a page cancels its task reads, switching teams cancels all reads and cleanup discards unconsumed results');

for(const mode of ['denied','wrong-member','newer','stale-again','switched','invalid','legacy']){
 const {start,calls}=launch();
 calls[0].send({...navigation,me:{...me,departments:[]}});await start.take(signal());
 const personal=start.takePersonal(me.id,7,signal());
 if(mode==='denied'||mode==='wrong-member'){
  if(mode==='denied')calls[1].send({error:'Synthetic denial'},403);
  else calls[1].send({...feed,memberId:'other-member'});
  await assert.rejects(personal);
  assert.equal(calls.length,2);
 }else{
  calls[1].send(mode==='legacy'?{tasks:[]}:{...feed,revision:6});await settle();
  assert.equal(calls[2].url,calls[1].url);assert.equal(calls[2].team,null);
  const fresh={
   newer:{...feed,revision:8},'stale-again':{...feed,revision:6},switched:{...feed,memberId:'another-member'},
   invalid:{...feed,tasks:null},legacy:{tasks:[{id:'legacy'}]},
  }[mode];
  calls[2].send(fresh);
  if(['stale-again','switched','invalid'].includes(mode))await assert.rejects(personal);
  else assert.deepEqual(await personal,fresh);
  assert.equal(calls.length,3);
 }
 assert.equal(start.takePersonal(me.id,7,signal()),undefined);start.clear();
}
console.log('PASS denied and mismatched feeds never surface stale tasks, revision drift and legacy responses get one verified reread');
