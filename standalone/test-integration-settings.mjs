import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const output=path.resolve('test-output'),dist=path.resolve(process.env.DOON_BUILD_DIR||'');
assert(dist.startsWith(output+path.sep),'Use an isolated DOON_BUILD_DIR under test-output');
await fs.access(path.join(dist,'server.mjs'));
const root=await fs.mkdtemp(path.join(output,'integration-settings-'));
const host='127.0.0.1',endpoint='/api/auth/integrations',database=path.join(root,'workspace.sqlite');
const day=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
const serverKeys={DOON_MES_ACCESS_KEY_ID:randomUUID(),DOON_MES_ACCESS_KEY_SECRET:randomUUID()};
const webKeys={DOON_MES_ACCESS_KEY_ID:randomUUID(),DOON_MES_ACCESS_KEY_SECRET:randomUUID()};
const secrets=[...Object.values(serverKeys),...Object.values(webKeys)];
const pass=message=>console.log('PASS '+message);
const clean=value=>assert(!secrets.some(secret=>value.includes(secret)),'Synthetic integration credential exposed');
let child,done,browser,admin,logs='',rejectReports=false;
const requests=[];
const probes=['filterWorkorder','selectWorkorderProcedure','selectProductionBackParamsByTime','selectWorkorderTaskActionStatistics'];
const allowed=new Set([...probes,'selectWorkorderReportDataByTime','selectProceduresReportDataByTime','getMachineList',
 'selectComplishReport','selectOeeReport','selectErrorReport','andonApiController','queryCraftHours','selectTaskUseMaterial']);
const fake=http.createServer(async(req,res)=>{
 const name=req.url.split('/').at(-1);
 const auth=[serverKeys,webKeys].find(pair=>pair.DOON_MES_ACCESS_KEY_ID===req.headers.accesskeyid&&pair.DOON_MES_ACCESS_KEY_SECRET===req.headers.accesskeysecret);
 const valid=!!auth&&req.method==='POST'&&req.url.startsWith('/lightmesapi/open/')&&allowed.has(name);
 const call={name,valid,auth};
 requests.push(call);
 if(!valid)return res.writeHead(403).end();
 let raw='';for await(const part of req)raw+=part;
 try{call.body=JSON.parse(raw);}catch{call.valid=false;return res.writeHead(400).end();}
 if(name===probes[3]&&rejectReports)return res.writeHead(503).end(webKeys.DOON_MES_ACCESS_KEY_SECRET);
 const data=name===probes[0]?[{woid:'1',workorderNo:'SYN-WO',status:3}]:
  name===probes[3]?[{workorderNo:'SYN-WO',wtaid:'SYN-A',procedureNo:'P1',goodQty:5,approveStatus:'审批中',endTime:day+' 10:00:00'}]:[];
 res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({success:true,code:1000,totalItems:data.length,data}));
});
function checkCalls(from,keys){
 const calls=requests.slice(from);
 assert(calls.every(call=>call.valid&&call.auth===keys),'Unexpected endpoint or credential pair');
 for(const name of probes)assert(calls.some(call=>call.name===name),'Missing read-only query '+name);
 for(const {body} of calls.filter(call=>call.name===probes[3])){
  assert.deepEqual(body.statusList,[0,1]);
  assert.match(body.startTime,/^\d{4}-\d{2}-\d{2}$/);
  assert.match(body.endTime,/^\d{4}-\d{2}-\d{2}$/);
 }
}
async function listen(server){
 server.listen(0,host);await once(server,'listening');
 const {port}=server.address();
 assert(![8787,8797].includes(port));
 return port;
}
const probe=http.createServer(),port=await listen(probe),origin='http://'+host+':'+port;
await new Promise(resolve=>probe.close(resolve));
const env={
 ...Object.fromEntries(Object.entries(process.env).filter(([name])=>/^(systemroot|path|temp|tmp|tz|windir)$/i.test(name))),
 DOON_DATA_DIR:root,DOON_BUILD_DIR:dist,DOON_HOST:host,DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1',
 DOON_SYNTHETIC_ONLY:'1',DOON_SERVER_MODE:'internal',DOON_MES_READONLY_ENABLED:'1',DOON_MES_ALLOW_HTTP:'1',
 DOON_MES_BASE_URL:'http://'+host+':'+await listen(fake)+'/lightmesapi',...serverKeys,
 DOON_MES_ALLOWED_ORIGINS:'https://allowed.example.com/,http://insecure.example.com',
 DOON_MES_WORKORDER_STATUSES:'[99, 9, 3, 3]',DOON_MES_SYNC_ENABLED:'0',DOON_MES_SYNC_INTERVAL_SECONDS:'300',
 DOON_MES_HISTORY_START:day,DOON_MES_PROCEDURE_HISTORY_START:day,DOON_MES_RECENT_RECHECK_DAYS:'1',DOON_MES_ERROR_RECHECK_DAYS:'1',
};
async function until(check,label){
 for(let i=0;i<200;i++){
  assert.equal(child.exitCode,null,'Synthetic service exited');
  if(await check())return;
  await delay(100);
 }
 assert.fail('Timeout waiting for '+label);
}
function httpStatus(url,headers){
 return new Promise((resolve,reject)=>http.get(origin+url,{headers,timeout:3000},res=>{
  res.resume();resolve(res.statusCode);
 }).on('timeout',function(){this.destroy();}).on('error',reject));
}
async function start(extra={},headers={}){
 child=spawn(process.execPath,[path.join(dist,'server.mjs')],{env:{...env,...extra},stdio:'pipe',windowsHide:true});
 done=once(child,'close');
 for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>logs+=chunk);
 await until(async()=>await httpStatus('/health',headers).catch(()=>0)===200,'service startup');
}
async function stop(){
 if(child?.exitCode===null)child.kill();
 await done;
 child=undefined;
}
async function request(route,body,cookie,expected=200){
 const response=await fetch(origin+route,{
  method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},
  body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000),
 });
 const raw=await response.text();
 clean(raw);
 assert([expected].flat().includes(response.status),route+' HTTP '+response.status+' expected '+expected);
 const data=JSON.parse(raw);
 if(!response.ok)assert(data.error);
 return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function firstLogin(username,currentPassword,password){
 const {cookie}=await request('/api/auth/login',{username,password:currentPassword});
 const result=await request('/api/auth/password',{currentPassword,password},cookie);
 assert(result.cookie);
 return result.cookie;
}
const settings=async(body,expected)=> (await request(endpoint,body,admin,expected)).data;
const change=(version,action,changes={})=>({section:'mes',version,action,changes});
const mes=data=>data.sections.find(section=>section.id==='mes');
const field=(data,key)=>mes(data).fields.find(item=>item.key===key);
const interval='DOON_MES_SYNC_INTERVAL_SECONDS';
const dashboard='/api/workspace/mes-dashboard-data';
function checkView(data,source,seconds){
 assert.equal(mes(data).source,source);
 assert.equal(mes(data).configured,true);
 assert.equal(field(data,interval).value,String(seconds));
 for(const key of Object.keys(webKeys)){
  const item=field(data,key);
  assert(item.present&&!item.value);
 }
}
async function browserChecks(state,viewer){
 const pw=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await pw.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server','--disable-background-networking']});
 const errors=[];
 async function session(cookie){
  const context=await browser.newContext({viewport:{width:1366,height:880},serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const [name,value]=cookie.split('=');
  await context.addCookies([{name,value,url:origin}]);
  const page=await context.newPage();
  page.on('pageerror',()=>errors.push('pageerror'));
  page.setDefaultTimeout(12000);
  return page;
 }
 const page=await session(admin);
 await page.goto(origin+'/workbench');
 const management=page.locator('[data-department-id="management"]');
 const toggle=management.locator('.department-navigation-toggle');
 if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 await management.locator('[data-nav-id="settings"]').click();
 const panel=page.locator('[data-integration-settings]');
 const button=name=>panel.getByRole('button',{name,exact:true});
 const group=name=>panel.locator('summary').filter({hasText:name});
 const input=key=>panel.getByLabel(field(state,key).label,{exact:true});
 const gate=Promise.withResolvers();
 await page.route(origin+endpoint,async route=>{await gate.promise;await route.continue();},{times:1});
 try{
  await page.getByRole('button',{name:'集成设置',exact:true}).click();
  await panel.getByRole('status').waitFor();
 }finally{gate.resolve();}
 for(const section of [...state.sections.filter(s=>s.id!=='mes'),mes(state)]){
  await button(section.label).click();
  assert.equal(await button(section.label).getAttribute('aria-pressed'),'true');
  for(const f of section.fields.filter(item=>item.type==='secret')){
   const credential=panel.getByLabel(f.label,{exact:true});
   assert.equal(await credential.getAttribute('type'),'password');
   assert.equal(await credential.inputValue(),'');
  }
  if(section.id==='kingdee'){
   const mode=panel.getByLabel('同步方式',{exact:true}),every=panel.getByLabel('按间隔执行（秒）',{exact:true});
   await group('供应商').click();
   assert.equal(await every.count(),0);
   await mode.selectOption('interval');
   assert.equal(await panel.getByLabel('每日开始时间',{exact:true}).count(),0);
   await every.fill('600');
   await button('保存配置').click();
   await page.getByRole('dialog').getByRole('button',{name:'确认保存'}).click();
   await panel.getByRole('status').waitFor();
   state=await settings();
   const supplier=state.sections.find(item=>item.id==='kingdee');
   assert.equal(supplier.fields.find(f=>f.key==='DOON_KINGDEE_SUPPLIER_SCHEDULE_INTERVAL_SECONDS').value,'600');
   assert.equal(supplier.enabled,false);
  }
 }
 clean(await panel.innerText());
 const seconds=input(interval);
 assert.equal(await panel.locator('details[open]').count(),0);
 assert.match(await group('自动同步').innerText(),/60 秒/);
 const urls=input('DOON_MES_BASE_URL');
 assert.deepEqual(await urls.locator('option').allTextContents(),[env.DOON_MES_BASE_URL,'https://allowed.example.com/lightmesapi']);
 const statuses=panel.getByRole('group',{name:'工单状态',exact:true});
 const status=name=>statuses.getByRole('checkbox',{name,exact:true});
 const labels=['待确认','异常','已确认','无产品','部分排产','未打印','已结产'];
 assert.equal(await statuses.getByRole('checkbox').count(),labels.length+1);
 for(const name of labels)assert.equal(await status(name).isChecked(),['已确认','已结产'].includes(name));
 const legacy=status('旧状态码 99');
 assert(await legacy.isChecked());
 await status('已确认').focus();
 await page.keyboard.press('Tab');
 await page.keyboard.press('Space');
 assert(await status('无产品').isChecked());
 assert(await legacy.isChecked());
 await status('无产品').uncheck();
 await legacy.uncheck();
 await status('已结产').uncheck();
 await status('已确认').uncheck();
 await statuses.getByRole('alert').filter({hasText:'至少勾选一项'}).waitFor();
 assert(await button('测试连接').isDisabled());
 assert(await button('保存配置').isDisabled());
 await status('已确认').check();
 await legacy.check();
 await status('已结产').check();
 assert(await button('保存配置').isDisabled());
 assert(await button('测试连接').isEnabled());
 assert.equal(await button('放弃修改').count(),0);
 const credential=input('DOON_MES_ACCESS_KEY_SECRET');
 async function checkToolbar(width,height){
  await page.setViewportSize({width,height});
  if(width<540)await page.waitForFunction(()=>document.querySelector('[data-integration-settings]').getBoundingClientRect().x<24);
  await credential.evaluate(node=>new Promise(done=>requestAnimationFrame(()=>{
   node.scrollIntoView({block:'center'});
   requestAnimationFrame(done);
  })));
  const secret=await credential.boundingBox(),save=await button('保存配置').boundingBox();
  assert(secret.y>save.y+save.height&&secret.y+secret.height<=height);
  const banner=await page.getByLabel('模拟测试提示').boundingBox();
  assert(save.y>=banner.y+banner.height&&save.y+save.height<=height);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log('Credential and save button visible at '+width+'px, distance '+Math.round(secret.y-save.y)+'px');
 }
 await checkToolbar(1366,768);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:path.join(root,'desktop.png'),fullPage:true});
 await panel.screenshot({path:path.join(root,'mes.png')});
 await checkToolbar(390,844);
 await panel.locator('article').evaluate(el=>{
  const header=document.querySelector('[aria-label="模拟测试提示"]');
  window.scrollBy(0,el.getBoundingClientRect().top-header.getBoundingClientRect().bottom);
 });
 await page.screenshot({path:path.join(root,'mobile.png')});
 await page.setViewportSize({width:1366,height:880});
 console.log('Synthetic screenshots: '+path.relative(process.cwd(),root));
 await group('自动同步').press('Enter');
 assert(await seconds.isVisible());
 assert.equal(await seconds.inputValue(),'60');
 await group('历史回补').click();
 assert(await input('DOON_MES_HISTORY_START').isVisible());
 await group('报工范围').click();
 assert(await input('DOON_MES_DEPARTMENT_ID').isVisible());
 await group('成员授权').click();
 const people=panel.getByLabel('授权成员',{exact:true});
 await people.locator('option').filter({hasText:'合成成员'}).waitFor({state:'attached'});
 const codes=panel.getByLabel('客户代码',{exact:true});
 const customer=panel.getByRole('combobox',{name:'添加客户'});
 await customer.fill('合成客户');
 await page.getByRole('option',{name:'A · 合成客户甲'}).waitFor();
 assert.equal(await page.getByRole('option',{name:/合成客户/}).count(),1);
 await page.getByRole('option',{name:'A · 合成客户甲'}).click();
 assert.equal(await codes.inputValue(),'A');
 await people.evaluate(node=>node.scrollIntoView({block:'center'}));
 await page.screenshot({path:path.join(root,'members.png')});
 await customer.fill('SYN-B');
 await customer.press('ArrowDown');
 await customer.press('Enter');
 assert.equal(await codes.inputValue(),'A\nSYN-B');
 await panel.getByRole('button',{name:'移除客户 SYN-B',exact:true}).click();
 assert.equal(await codes.inputValue(),'A');
 await codes.fill('A\nB');
 await legacy.uncheck();
 await button(state.sections.find(s=>s.id==='mail').label).click();
 const discard=page.getByRole('dialog',{name:'放弃修改',exact:true});
 await discard.getByRole('button',{name:'取消'}).click();
 assert.equal(await codes.inputValue(),'A\nB');
 await button('放弃修改').click();
 await discard.getByRole('button',{name:'确认放弃'}).click();
 assert.equal(await codes.inputValue(),'');
 assert(await legacy.isChecked());
 await credential.fill(webKeys.DOON_MES_ACCESS_KEY_SECRET);
 for(const status of [423,409]){
  const error='模拟冲突 '+status;
  await page.route(origin+endpoint,route=>route.fulfill({status,json:{error}}),{times:1});
  await button('测试连接').click();
  await panel.getByRole('alert').filter({hasText:error}).waitFor();
  assert.equal(await button('测试连接').isDisabled(),status===409);
  assert((await credential.inputValue()).length>0);
  clean(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage])));
 }
 await button('放弃修改').click();
 await discard.getByRole('button',{name:'确认放弃'}).click();
 await button('刷新配置').waitFor();
 await panel.locator('fieldset[disabled]').first().waitFor({state:'hidden'});
 assert.equal(await credential.inputValue(),'');
 await seconds.fill('120');
 await group('自动同步').click();
 assert.match(await group('自动同步').innerText(),/120 秒/);
 assert.match(await group('自动同步').innerText(),/未保存/);
 await group('自动同步').click();
 for(const name of labels)await status(name).check();
 const beforeProbe=requests.length;
 await button('测试连接').click();
 await panel.getByRole('status').waitFor();
 assert.deepEqual(requests.slice(beforeProbe).find(({name})=>name===probes[0]).body.workOrderStatus,[1,2,3,4,5,6,9,99]);
 await legacy.uncheck();
 for(const name of ['待确认','异常','未打印'])await status(name).uncheck();
 await codes.fill('A');
 rejectReports=true;
 await button('测试连接').click();
 await panel.getByRole('alert').waitFor();
 clean(await panel.innerText());
 assert.equal(await seconds.inputValue(),'120');
 assert.equal((await settings()).version,state.version);
 rejectReports=false;
 await button('测试连接').click();
 await panel.getByRole('status').waitFor();
 const dialog=page.getByRole('dialog',{name:'保存配置',exact:true});
 await button('保存配置').click();
 await dialog.waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 assert.equal((await settings()).version,state.version);
 await button('保存配置').click();
 const saved=page.waitForResponse(response=>response.url()===origin+endpoint&&response.request().method()==='POST');
 await dialog.getByRole('button',{name:'确认保存'}).click();
 const response=await saved;
 assert.equal(response.status(),200);
 assert.equal(response.request().postDataJSON().changes.DOON_MES_WORKORDER_STATUSES,'[3,4,5,9]');
 await legacy.waitFor({state:'detached'});
 assert(await status('部分排产').isChecked());
 assert.deepEqual(requests.filter(({name})=>name===probes[0]).at(-1).body.workOrderStatus,[3,4,5,9]);
 const next=await settings();
 checkView(next,'web',120);
 assert.equal(mes(next).canRollback,true);
 await request(dashboard,undefined,viewer);
 await group('操作记录与恢复').click();
 assert(await button('恢复上一版').isEnabled());
 await button('恢复上一版').click();
 await page.getByRole('dialog',{name:'恢复上一版'}).getByRole('button',{name:'取消'}).click();
 assert.equal((await settings()).version,next.version);
 await page.getByRole('button',{name:'工具与连接',exact:true}).click();
 await page.getByRole('button',{name:'前往集成设置',exact:true}).click();
 await panel.locator('article').waitFor();
 assert.equal(await credential.inputValue(),'');
 await page.setViewportSize({width:390,height:844});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.context().close();
 const limited=await session(viewer);
 await limited.goto(origin+'/settings');
 await limited.locator('#workspace-navigation').waitFor();
 assert.equal(await limited.getByRole('button',{name:'集成设置',exact:true}).count(),0);
 await limited.context().close();
 assert.deepEqual(errors,[]);
 pass('Browser: navigation, service tabs, failure, retry, Escape, save, mobile layout and restricted account');
 return next;
}

try{
 execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
 const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
 await start();
 await request(endpoint,undefined,'',401);
 const password=randomUUID();
 admin=await firstLogin('admin',initial,password);
 const cli=(await request('/api/auth/cli-login',{username:'admin',password})).cookie;
 const member={username:'test_viewer',name:'合成成员',role:'viewer',password:randomUUID(),orderScope:'assigned',customers:['A']};
 await request('/api/auth/accounts',member,admin);
 const viewer=await firstLogin(member.username,member.password,randomUUID());
 const external={username:'test_external',name:'合成外部人员',role:'admin',personnelType:'external',password:randomUUID()};
 const {data:{memberId}}=await request('/api/auth/accounts',external,admin);
 const outside=await firstLogin(external.username,external.password,randomUUID());
 const base=await settings();
 assert.deepEqual(base.sections.map(section=>section.id).sort(),['deepseek','kingdee','mail','mes']);
 checkView(base,'server',300);
 for(const cookie of [viewer,cli,outside]){
  await request(endpoint,undefined,cookie,403);
  await request(endpoint,change(base.version,'save',webKeys),cookie,403);
 }
 await request(dashboard,undefined,viewer,403);
 assert.equal(requests.length,0);
 pass('HTTP: only internal administrators with web sessions can view or change integration settings');

 const changes={...webKeys,DOON_MES_SYNC_ENABLED:'1',[interval]:'60'};
 for(const invalid of [{[interval]:'59'},{DOON_MES_ACCESS_KEY_ID:webKeys.DOON_MES_ACCESS_KEY_ID},
  {DOON_MES_WORKORDER_STATUSES:'3,foo'},{DOON_MES_BASE_URL:'https://allowed.example.com/lightmesapi'},
  {DOON_MES_READONLY_ENABLED:'0',DOON_MES_BASE_URL:'https://external.example.com/lightmesapi',...webKeys},
  {DOON_MES_BASE_URL:origin+'/lightmesapi'},{DOON_MES_BASE_URL:origin+'/lightmesapi',...webKeys},
  {DOON_MES_DEPARTMENT_ID:'1'},{DOON_MES_ALLOW_HTTP:'1'},{DOON_MES_MEMBER_SCOPES:JSON.stringify({[memberId]:['A']})}]){
  await settings(change(base.version,'save',invalid),[400,403,422]);
 }
 assert.equal(requests.length,0);
 const tested=await settings(change(base.version,'test',changes));
 assert(tested.message);
 checkCalls(0,webKeys);
 assert.equal(requests.length,probes.length);
 assert(requests.every(({body})=>body.pageNum===1&&body.pageSize===1));
 assert.deepEqual(requests.find(({name})=>name===probes[0]).body.workOrderStatus,[99,9,3]);
 assert.equal((await settings()).version,base.version);
 assert.equal((await request(dashboard,undefined,admin)).data.workorders.length,0);
 rejectReports=true;
 await settings(change(base.version,'save',changes),[400,422,502,503]);
 rejectReports=false;
 const unchanged=await settings();
 assert.equal(unchanged.version,base.version);
 checkView(unchanged,'server',300);
 pass('Read-only probe: restricted parameters, workorders, procedures, schedules, reports, and failure isolation');

 const saved=await settings(change(base.version,'save',changes));
 assert.notEqual(saved.version,base.version);
 checkView(saved,'web',60);
 assert(saved.history.some(item=>item.section==='MES'&&item.action==='保存配置'&&item.at&&item.actor));
 await settings(change(base.version,'reset'),409);
 const from=requests.length;
 const refreshed=(await request('/api/workspace/mes-dashboard-refresh',{date:day},admin)).data;
 assert.equal(refreshed.reports[0].approvalLabel,'审批中');
 checkCalls(from,webKeys);
 await stop();
 clean(await fs.readFile(path.join(root,'integration-settings.enc')));
 clean(await fs.readFile(database));
 pass('Saved credentials are effective without a restart, persisted encrypted and guarded by version');

 // Simulate 65 elapsed seconds while the isolated server is stopped.
 const db=new DatabaseSync(database);
 try{
  for(const [id,customerCode,customer,active] of [
   ['customer_a','A','合成客户甲',true],['customer_b','SYN-B','测试乙',true],
   ['inactive','OFF','合成客户停用',false],['repeat_1','D','合成客户重名',true],['repeat_2','d','合成客户重名',true],
  ]){
   const account={id,kind:'customer_account',customerCode,customer,active,version:1,salesName:'',serviceName:'',pmcName:''};
   db.prepare('INSERT INTO records VALUES(?,?,?)').run(id,account.kind,JSON.stringify(account));
  }
  const updated=db.prepare('UPDATE mes_dashboard_schedule_status_registration SET registered_at=? WHERE mode=? AND last_attempt_at IS NULL').run(Date.now()-65000,'interval');
  assert.equal(updated.changes,1);
 }finally{db.close();}
 const before=requests.length;
 await start();
 const reopened=await settings();
 checkView(reopened,'web',60);
 assert.equal(reopened.version,saved.version);
 const read=new DatabaseSync(database,{readOnly:true});
 try{
  await until(()=>read.prepare("SELECT last_result FROM mes_dashboard_schedule_status WHERE id='scheduler'").get()?.last_result==='complete','automatic MES synchronization');
 }finally{read.close();}
 checkCalls(before,webKeys);
 pass('Restart: saved interval and encrypted credentials drive the automatic MES worker');

 const edited=await browserChecks(reopened,viewer);
 assert.equal(field(edited,'DOON_MES_WORKORDER_STATUSES').value,'[3,4,5,9]');
 const previous=await settings(change(edited.version,'rollback'));
 assert.equal(field(previous,'DOON_MES_WORKORDER_STATUSES').value,env.DOON_MES_WORKORDER_STATUSES);
 checkView(previous,'web',60);
 await request(dashboard,undefined,viewer,403);
 const restored=await settings(change(previous.version,'reset'));
 checkView(restored,'server',300);
 const marker=requests.length;
 await settings(change(restored.version,'test'));
 checkCalls(marker,serverKeys);
 const final=requests.length;
 const disabled=await settings(change(restored.version,'save',{DOON_MES_READONLY_ENABLED:'0'}));
 assert(!mes(disabled).enabled);
 assert.equal((await request(dashboard,undefined,admin)).data.configured,false);
 assert.equal(requests.length,final);
 await stop();
 pass('Rollback revokes the new member grant, reset restores server defaults, and disabling makes no requests');

 await start({DOON_REVIEW_MODE:'1'});
 await request(endpoint,undefined,'',403);
 await stop();
 const headers={Host:'synthetic.test','X-Forwarded-Proto':'https'};
 await start({DOON_SERVER_MODE:'supplier',DOON_SUPPLIER_PUBLIC_ORIGIN:'https://synthetic.test'},headers);
 assert.equal(await httpStatus(endpoint,headers),403);
 await stop();
 pass('Review and supplier entry points reject integration settings');

 const file=path.join(root,'integration-settings.enc');
 const damaged=await fs.readFile(file);
 damaged[damaged.length-1]^=1;
 await fs.writeFile(file,damaged);
 await start();
 await settings(undefined,503);
 assert.equal((await request(dashboard,undefined,admin)).data.configured,false);
 assert.equal(requests.length,final);
 await stop();
 clean(logs);
 pass('Invalid ciphertext disables external connections and logs exclude credentials');
}finally{
 await browser?.close();
 await stop();
 await new Promise(resolve=>{fake.close(resolve);fake.closeAllConnections();});
}
