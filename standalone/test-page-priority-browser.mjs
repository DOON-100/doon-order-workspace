import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {testHttpPort} from './test-http-port.mjs';
const output=path.resolve('test-output'),dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/page-priority-build');
assert(dist.startsWith(output+path.sep));
const dir=await fs.mkdtemp(path.join(output,'page-priority-browser-')),port=await testHttpPort(),origin=`http://127.0.0.1:${port}`;
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_/i.test(name))),
 DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1',DOON_SYNTHETIC_ONLY:'1',
 DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_STUDIO_SCHEDULES_ENABLED:'0',DOON_IE_MAIL_ENABLED:'0'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
const initial=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
let server,browser,page,logs='',cookie='';const errors=[],events=[];
const pass=message=>console.log('PASS '+message);
async function api(route,body){const r=await fetch(origin+'/api/'+route,{method:body?'POST':'GET',headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];assert.equal(r.status,200);return r.json();}
function recordHash(){const db=new DatabaseSync(path.join(dir,'workspace.sqlite'),{readOnly:true});try{return createHash('sha256').update(JSON.stringify(db.prepare('SELECT id,kind,data FROM records ORDER BY id').all())).digest('hex');}finally{db.close();}}
async function openNav(id){
 const item=page.locator(`[data-nav-id="${id}"]`);
 await item.waitFor({state:'attached'});
 const toggle=item.locator('xpath=ancestor::*[@data-department-id]').locator('.department-navigation-toggle');
 if(await toggle.count()&&await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 await item.click();
}
const endpoint=action=>origin+'/api/workspace/'+action;
const count=action=>events.filter(e=>e.action===action).length;
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function whileReadIsPending(action,check){
 const gate=Promise.withResolvers();
 await page.route(endpoint(action),async route=>{await gate.promise;await route.continue();},{times:1});
 try{await check();}finally{gate.resolve();}
}
try{
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});server.stdout.on('data',v=>logs+=v);server.stderr.on('data',v=>logs+=v);
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}await delay(100);}assert(ready);
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password:'Synthetic-Priority-Admin-2026!'});
 const {me,ieQuoteAccess}=await api('workspace/data?scope=navigation');
 assert.equal(ieQuoteAccess,true,'The synthetic admin must exercise both quote task feeds');
 assert.notEqual(me.username,'it_admin');
 const {record}=await api('workspace/drawing-save',{
  token:crypto.randomUUID(),tableEntry:true,customerCode:'SYN-PRIORITY',drawingType:'新款画图',
  modelNo:'SYN-MODEL-17',assigneeId:me.id,drawingNotes:'仅画图详情可见的合成备注',
 });
 const {record:later}=await api('workspace/drawing-save',{
  token:crypto.randomUUID(),tableEntry:true,customerCode:'SYN-PRIORITY',drawingType:'新款画图',
  modelNo:'SYN-LATER-18',assigneeId:me.id,
 });
 const {item:customer}=await api('workspace/customer-save',{
  customer:'合成待办验收客户',customerCode:'SYN-TASK',salesName:me.name,serviceName:me.name,pmcName:'',
  salesMemberIds:[me.id],serviceMemberIds:[me.id],quoteMemberIds:[],notes:'Synthetic only',active:true,
 });
 const {item:project}=await api('workspace/customer-project-save',{
  token:crypto.randomUUID(),customerId:customer.id,code:'SYN-TASK-1',title:'合成待办验收项目',
  salesMemberId:me.id,serviceMemberIds:[me.id],status:'active',
 });
 const taskTitle='合成项目协作待办';
 await api('workspace/project-collaboration-save',{
  token:crypto.randomUUID(),version:0,projectId:project.id,roundId:'',stepKey:'directory',department:'service',
  ownerId:me.id,title:taskTitle,description:'Synthetic only',dueDate:'2026-12-21',
 });
 const before=recordHash();
 const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});
 const context=await browser.newContext({viewport:{width:1536,height:1000}}),split=cookie.indexOf('=');
 await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
 page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(8000);
 const taskScopes=new Map([
  ['data','scope=navigation'],['project-collaboration-data',''],['drawing-todos',''],
  ['ie-quotes','scope=tasks'],['quote-request-data','mine=1&summary=1'],
 ]);
 page.on('request',request=>{
  const url=new URL(request.url());
  if(!url.pathname.startsWith('/api/workspace/'))return;
  const action=url.pathname.split('/').at(-1);
  url.searchParams.sort();
  const scoped=!taskScopes.has(action)||url.searchParams.toString()===taskScopes.get(action);
  events.push({action,method:request.method(),at:Date.now(),scoped});
 });
 const tasks=page.getByRole('region',{name:'我的待办',exact:true});
 const search=tasks.getByRole('searchbox',{name:'搜索待办'});
 const card=tasks.getByRole('article').filter({hasText:record.modelNo});
 const openDrawing=button(card,'前往画图跟进表');
 const openTask=button(tasks,'查看任务 · '+taskTitle);
 const reload=button(tasks,'重新读取');
 const empty=tasks.getByText('当前筛选没有可见任务。',{exact:true});
 const todos=endpoint('drawing-todos');
 const ordinary='project-collaboration-data';
 const entry=()=>page.goto(origin+'/personal-tasks',{waitUntil:'domcontentloaded'});
 const loadInitialTasks=()=>whileReadIsPending('data?scope=navigation',async()=>{
  const [,early]=await Promise.all([
   page.waitForRequest(endpoint('data?scope=navigation')),page.waitForResponse(endpoint(ordinary)),entry(),
  ]);
  assert(early.ok());
  assert((await early.json()).tasks.some(t=>t.title===taskTitle));
  assert.equal(await openTask.count(),0,'Early task results must wait for the authorized navigation data');
  assert.equal(await card.count(),0);
 });
 const waitForFeed=action=>page.waitForResponse(response=>new URL(response.url()).pathname==='/api/workspace/'+action);
 const [summary,ie,requests]=await Promise.all([
  page.waitForResponse(todos),waitForFeed('ie-quotes'),waitForFeed('quote-request-data'),loadInitialTasks(),
 ]);
 assert(ie.ok());assert(requests.ok());
 const ieFeed=await ie.json(),requestFeed=await requests.json();
 assert.deepEqual(Object.keys(ieFeed).sort(),['canUse','quotes'],'IE tasks must omit customer and process catalogs');
 assert.equal(ieFeed.canUse,true);assert(Array.isArray(ieFeed.quotes));
 assert.deepEqual(Object.keys(requestFeed),['requests'],'Quote tasks must omit customers, catalogs and presets');
 assert(Array.isArray(requestFeed.requests));
 assert(summary.ok());assert.equal(summary.request().method(),'GET');
 const feed=await summary.json();
 assert.equal(feed.memberId,me.id);
 assert(feed.todos.some(t=>t.kind==='assigned'&&t.record.id===record.id));
 assert(!JSON.stringify(feed).includes(record.drawingNotes));
 await Promise.all([openTask.waitFor(),openDrawing.waitFor()]);
 await page.waitForLoadState('networkidle');
 const allowed=[...taskScopes.keys(),'business-team-data'];
 assert.equal(count('enroll'),0,'An existing native member should not enroll again');
 assert.equal(count('data'),1);
 assert.deepEqual(events.filter(e=>!allowed.includes(e.action)||!e.scoped||e.method!=='GET'),[],
  'Unrelated pages or out-of-scope reads must not compete with personal tasks');
 assert.equal(count('quote-request-data'),1);
 assert.equal(count('ie-quotes'),1);
 assert.equal(count('project-collaboration-data'),1);assert.equal(count('drawing-todos'),1);
 pass('An enrolled member loads tasks alongside navigation, with no cards shown before authorization.');
 const initialReads=events.length;
 await delay(3500);
 assert.deepEqual(events.slice(initialReads),[],'An idle task page must not preload other pages');
 await search.fill('SYN-NO-MATCH');await card.waitFor({state:'hidden'});await empty.waitFor();
 await search.fill(record.modelNo.toLowerCase());await openDrawing.waitFor();
 assert.equal(events.length,initialReads,'Search must use the loaded task data');
 pass('Only authorized task sources load on entry. Search and idle time make no extra requests.');

 for(const [slow,other,pending,available,loadingText,failureText] of [
  ['drawing-todos',ordinary,openDrawing,openTask,'正在读取画图待办','画图'],
  [ordinary,'drawing-todos',openTask,openDrawing,'正在读取当前授权任务','读取任务失败'],
 ]){
  await whileReadIsPending(slow,async()=>{
   await entry();
   await tasks.getByRole('status').filter({hasText:loadingText}).waitFor();
   await available.waitFor();
   assert(await available.isEnabled());
   assert.equal(await pending.count(),0);
   await search.fill('SYN-NO-MATCH');await available.waitFor({state:'hidden'});
   assert.equal(await empty.count(),0,'A pending source must not produce a false empty state');
   await search.fill('');await available.waitFor();
  });
  await pending.waitFor();
  await page.route(endpoint(slow),route=>route.fulfill({status:503,json:{error:'合成读取失败'}}),{times:1});
  await reload.click();
  const failure=tasks.getByRole('alert').filter({hasText:failureText});
  await failure.waitFor();
  await page.waitForLoadState('networkidle');
  await pending.waitFor({state:'hidden'});
  await available.waitFor();
  assert(await available.isEnabled());
  await search.fill('SYN-NO-MATCH');await available.waitFor({state:'hidden'});
  assert.equal(await empty.count(),0,'A failed source must not produce a false empty state');
  await search.fill('');await available.waitFor();
  const successfulReads=count(other),failedReads=count(slow);
  await reload.press('Enter');await pending.waitFor();await failure.waitFor({state:'hidden'});
  assert.equal(count(other),successfulReads,'Retry must not reload the source that already succeeded');
  assert.equal(count(slow),failedReads+1);
 }
 assert.equal(count('drawing-data'),0);
 pass('Drawing and collaboration tasks stay usable independently during stalls and failures. Enter retries only the failed read.');

 // 模拟首次进入工程页时尚无第二条指派，后续从待办打开时应补取。
 await page.route(endpoint('drawing-data'),async route=>{
  const response=await route.fetch(),data=await response.json();
  await route.fulfill({response,json:{...data,records:data.records.filter(r=>r.id!==later.id)}});
 },{times:1});
 const [full]=await Promise.all([page.waitForResponse(endpoint('drawing-data')),openDrawing.click()]);
 assert(full.ok());
 const target=page.locator('.ed-table tbody tr').filter({hasText:record.modelNo});
 await target.waitFor();
 assert.equal(new URL(page.url()).searchParams.get('recordId'),record.id);
 assert.equal(count('drawing-data'),1);
 await Promise.all([page.waitForResponse(todos),openNav('personal-tasks')]);
 await openDrawing.click();await target.waitFor();await page.waitForLoadState('networkidle');
 assert.equal(count('drawing-data'),1,'Reopening the same drawing should reuse the authorized engineering data');
 pass('The full drawing table loads on the first card click and is reused on return.');
 await Promise.all([page.waitForResponse(todos),openNav('personal-tasks')]);
 const newCard=tasks.getByRole('article').filter({hasText:later.modelNo});
 await button(newCard,'前往画图跟进表').click();
 await page.locator('.ed-table tbody tr').filter({hasText:later.modelNo}).waitFor();
 assert.equal(count('drawing-data'),2);
 assert.equal(new URL(page.url()).searchParams.get('recordId'),later.id);
 pass('Opening a newly assigned drawing missing from the cached table refreshes it once.');

 // 占满两个前台读取位置，直到新页面成功返回才放开旧请求。
 const gate=Promise.withResolvers();
 const held=['drawing-todos','project-collaboration-data'];
 for(const action of held)await page.route(endpoint(action),async route=>{
  await gate.promise;
  await route.abort('aborted').catch(()=>{});
 },{times:1});
 try{
  await Promise.all([...held.map(action=>page.waitForRequest(endpoint(action))),openNav('personal-tasks')]);
  const [projects]=await Promise.all([
   page.waitForResponse(endpoint('customer-project-data'),{timeout:2500}),openNav('customer-projects'),
  ]);
  assert(projects.ok());
 }finally{gate.resolve();}
 await page.getByRole('heading',{name:'项目清单',exact:true}).waitFor();
 assert.equal(count('enroll'),0,'Navigation must not repeatedly enroll');
 pass('Changing pages preempts two stalled reads without another enrollment.');

 for(const key of ['projectId','customerId']){
  const prior=count('drawing-todos');
  await page.goto(origin+'/personal-tasks?'+key+'=synthetic-scope');
  await search.waitFor();await page.waitForLoadState('networkidle');
  assert.equal(count('drawing-todos'),prior,'Scoped tasks must not request unrelated drawing tasks');
  assert.equal(await card.count(),0);
  await button(tasks,'查看全部我的待办').click();
  await openDrawing.waitFor();
  assert.equal(count('drawing-todos'),prior+1);
 }
 pass('Project and customer filters suppress general drawing tasks until the filter is cleared.');
 assert.equal(recordHash(),before,'Reading tasks and switching pages must not edit any business records');assert.deepEqual(errors,[]);
 await fs.writeFile(path.join(dir,'result.json'),JSON.stringify({events,errors,before,after:recordHash()},null,2));
 pass('No browser runtime errors; record hashes remain identical.');console.log('Browser report: '+dir);
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});await fs.writeFile(path.join(dir,'server.log'),logs);throw error;}
finally{await browser?.close();server?.kill();}
