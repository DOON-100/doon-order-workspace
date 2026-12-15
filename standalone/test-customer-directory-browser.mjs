import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {testHttpPort} from './test-http-port.mjs';
import {verifyCustomerPriceBuildEvidence} from '../scripts/customer-price-build-evidence.mjs';

const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/customer-directory-build');
await verifyCustomerPriceBuildEvidence(dist);
const playwright=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const dir=await fs.mkdtemp(path.resolve('test-output/customer-directory-browser-'));
const port=await testHttpPort(),origin='http://127.0.0.1:'+port;
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_/i.test(name))),
 DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1',DOON_SYNTHETIC_ONLY:'1',
 DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_STUDIO_SCHEDULES_ENABLED:'0',DOON_IE_MAIL_ENABLED:'0'};
const pass=name=>console.log('PASS '+name);
function sourceRecords(){
 const db=new DatabaseSync(path.join(dir,'workspace.sqlite'),{readOnly:true});
 try{return db.prepare("SELECT id,data FROM records WHERE kind IN ('member','customer_account','customer_project_team') ORDER BY id").all();}
 finally{db.close();}
}
async function api(page,route,data){
 const response=await page.request.fetch(origin+'/api/'+route,{method:data?'POST':'GET',headers:{Origin:origin},data});
 assert.equal(response.status(),200,route);
 return response.json();
}
const errors=[];
async function session(browser,username,password){
 const page=await browser.newPage({viewport:{width:1280,height:600}});
 page.setDefaultTimeout(8000);
 page.on('pageerror',error=>errors.push(error.message));
 await api(page,'auth/login',{username,password});
 await api(page,'auth/password',{currentPassword:password,password:'Synthetic!'+crypto.randomUUID()});
 return page;
}

const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const textbox=(page,name)=>page.getByRole('textbox',{name,exact:true});
const customerRow=(page,code)=>page.locator('.directory-table tbody tr').filter({hasText:code});

async function trackCustomerTable(page){
 const table=await page.locator('.directory-table table').elementHandle();
 return async search=>{
  assert(await table.evaluate(node=>node.isConnected&&node===document.querySelector('.directory-table table')),'客户总表应保持挂载');
  assert.equal(await page.locator('[aria-label="筛选当前客户列表"]').inputValue(),search);
 };
}

async function expectUnavailable(scope,label){
 for(const action of await button(scope,label).all())assert(await action.isDisabled(),label+' 不应可用');
}

async function expectFocused(page,field){
 await field.and(page.locator(':focus')).waitFor({timeout:5000});
 await page.waitForFunction(node=>{
  const box=node.getBoundingClientRect();
  return node===document.activeElement&&node===document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
 },await field.elementHandle(),{timeout:5000});
}

async function customerDirectoryMaintenance(page,customer){
 const row=customerRow(page,customer.customerCode),panel=page.getByRole('dialog');
 const edit=button(row,'编辑'),name=textbox(panel,'客户名称'),search=textbox(page,'筛选当前客户列表');
 const gate=Promise.withResolvers();
 await page.route('**/api/workspace/customer-master-capabilities',async route=>{
  await gate.promise;
  await route.fulfill({status:503,json:{error:'合成权限读取失败'}});
 },{times:1});
 try{
  await page.goto(origin+'/customers');
  await page.getByText('正在读取客户编辑权限').waitFor();
  await row.waitFor();
  await expectUnavailable(row,'编辑');
 }finally{gate.resolve();}
 const retry=button(page,'重试读取权限');
 await retry.waitFor();
 await expectUnavailable(row,'编辑');
 await retry.click();
 await edit.waitFor();
 assert.match(await edit.evaluate(node=>{
  const cell=node.closest('td');
  return cell.closest('table').tHead.rows[0].cells[cell.cellIndex].textContent;
 }),/操作/);
 await search.fill('SYN-NO-MATCH');
 await page.getByText('没有符合条件的客户').waitFor();
 await search.fill(customer.customerCode);
 pass('编辑权限读取中和失败时保留总表，重试恢复授权入口，筛选空态可返回');

 const expectTable=await trackCustomerTable(page);
 await button(row,'查看联系方式').click();
 await panel.filter({hasText:'联系方式'}).waitFor();
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 const writes=[];
 const observe=request=>{
  const path=new URL(request.url()).pathname;
  if(request.method()==='POST'&&path.startsWith('/api/workspace/customer-'))writes.push(path);
 };
 page.on('request',observe);
 await edit.click();
 await panel.getByRole('heading',{name:'编辑客户',exact:true}).waitFor();
 await expectFocused(page,name);
 await expectTable(customer.customerCode);
 assert.equal(await name.inputValue(),customer.customer);
 assert(await button(panel,'保存客户').isDisabled());
 await name.fill('SYN-放弃的名称');
 await page.keyboard.press('Escape');
 await panel.getByText(/请先保存或放弃/).first().waitFor();
 assert.equal(await name.inputValue(),'SYN-放弃的名称');
 await button(panel,'放弃本次编辑').click();
 await name.waitFor({state:'hidden'});
 if(await panel.and(page.locator('[data-state="open"]')).isVisible())await button(panel,'关闭').click();
 await panel.waitFor({state:'hidden'});
 await expectTable(customer.customerCode);
 await button(row,customer.customer).click();
 const nda=panel.getByRole('heading',{name:'NDA 与长期要求',exact:true}).locator('..');
 await nda.waitFor();
 await expectTable(customer.customerCode);
 assert.equal(await button(panel,'保存客户').count(),0);
 await button(nda,'编辑').click();
 const status=panel.getByRole('combobox',{name:'NDA 状态',exact:true});
 await expectFocused(page,status);
 await status.selectOption('签署中');
 const editCustomer=button(panel,'编辑客户');
 const hint=panel.getByText(/请先保存或放弃/).first();
 await hint.waitFor();
 assert(await editCustomer.isDisabled());
 await button(panel,'放弃本次编辑').click();
 await hint.waitFor({state:'hidden'});
 await editCustomer.press('Enter');
 await expectFocused(page,name);
 assert.equal(await name.inputValue(),customer.customer);
 assert.equal(await textbox(panel,'客户编号').inputValue(),customer.customerCode);
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 await expectTable(customer.customerCode);
 await row.waitFor();
 page.off('request',observe);
 assert.deepEqual(writes,[]);
 await search.clear();
 pass('行内编辑与点击名称查看共用原总表。草稿阻止 Esc 和切换，放弃后可用键盘打开编辑并关闭，筛选保留且没有写入');
}

async function customerDirectoryIdentity(page,foundations){
 const panel=page.getByRole('dialog'),expectTable=await trackCustomerTable(page);
 const name=textbox(panel,'客户名称'),code=textbox(panel,'客户编号');
 const search=textbox(page,'筛选当前客户列表');
 const basics=panel.getByRole('region',{name:'客户基础信息',exact:true});
 const save=async(customer,customerCode)=>{
  await name.fill(customer);
  await code.fill(customerCode);
  const submit=button(panel,'保存客户');
  assert.equal(await submit.count(),1);
  await submit.click();
  await panel.getByText(customer).first().waitFor();
  await basics.getByText(customerCode,{exact:true}).waitFor();
  await expectTable(customerCode);
 };
 await search.fill('SYN-DIR-A');
 await button(page.locator('.customer-directory > header'),'新增客户').click();
 await panel.getByRole('heading',{name:'新增客户',exact:true}).waitFor();
 await expectFocused(page,name);
 await expectTable('SYN-DIR-A');
 await save('SYN-新建合成客户','SYN-DIR-A');
 const created=sourceRecords().map(row=>JSON.parse(row.data)).find(row=>row.kind==='customer_account'&&row.customerCode==='SYN-DIR-A');
 assert(created?.id);
 await button(panel,'编辑客户').click();
 await expectFocused(page,name);
 assert.equal(await name.inputValue(),created.customer);
 assert.equal(await code.inputValue(),created.customerCode);
 const customer='SYN-更名合成客户',customerCode='SYN-DIR-B';
 await name.fill(customer);
 await code.fill('SYN-FIRST');
 await button(panel,'保存客户').click();
 await panel.getByRole('alert').filter({hasText:'身份冲突'}).waitFor();
 assert.equal(await name.inputValue(),customer);
 await expectTable(created.customerCode);
 await save(customer,customerCode);
 await button(panel,'关闭').click();
 await panel.waitFor({state:'hidden'});
 await expectTable(customerCode);
 const row=customerRow(page,customerCode).filter({hasText:customer});
 await row.waitFor();
 await page.reload();
 await row.waitFor();
 assert.equal(await customerRow(page,created.customerCode).count(),0);
 const after=sourceRecords();
 assert.deepEqual(after.filter(record=>record.id!==created.id),foundations);
 const updated=JSON.parse(after.find(record=>record.id===created.id).data);
 assert.deepEqual(updated,{...created,customer,customerCode,version:created.version+1,updatedAt:updated.updatedAt});
 pass('在同一张总表新增、查看和改名改号。冲突时保留草稿，保存后回显详情，刷新后客户 ID 和原有资料、成员与工作组保持不变');
}

async function customerFollowupQueue(page,customer){
 const before=sourceRecords(),sales=page.locator('[data-department-id="sales"]');
 const management=button(sales,'客户管理'),queue=button(sales,'客户跟进');
 const row=customerRow(page,customer.customerCode),panel=page.getByRole('dialog');
 assert.equal(new URL(page.url()).pathname,'/customers');
 assert.equal(await management.getAttribute('aria-current'),'page');
 await button(row,'编辑').waitFor();
 assert.equal(await button(page,'跟进视图').count(),0);
 assert.equal(await button(page,'客户任务').count(),0);
 await button(row,customer.customer).click();
 await panel.getByRole('heading',{name:'NDA 与长期要求'}).waitFor();
 assert.equal(await button(panel,'记录跟进').count(),0);
 assert.equal(await button(panel,'安排下次跟进').count(),0);
 await button(panel,'关闭').click();
 await panel.waitFor({state:'hidden'});
 await queue.click();
 await button(row,'跟进详情').waitFor();
 assert.equal(new URL(page.url()).pathname,'/customer-followup-queue');
 assert.equal(await queue.getAttribute('aria-current'),'page');
 assert.equal(await button(page,'新增客户').count(),0);
 assert.equal(await button(row,'编辑').count(),0);
 await page.getByRole('combobox',{name:'跟进队列',exact:true}).selectOption('已安排');
 await page.getByText('没有符合条件的跟进客户').waitFor();
 await button(page,'重置筛选').click();
 await button(row,'跟进详情').click();
 await button(page,'安排下次跟进').waitFor();
 assert.equal(new URL(page.url()).searchParams.get('customerId'),customer.id);
 assert.equal(await button(page,'编辑客户').count(),0);
 pass('业务部的客户管理和客户跟进各有独立入口，主档编辑与跟进表单分开，队列支持筛选和重置');

 const next=textbox(page,'下一步 *'),back=button(page,'返回跟进清单'),tasks=button(page,'该客户的任务');
 const plan='SYN-确认交期',content='SYN-已沟通交期',followup='SYN-跟进样品';
 await button(page,'安排下次跟进').click();
 await expectFocused(page,next);
 await next.fill(plan);
 await page.getByLabel('下次跟进日期 *',{exact:true}).fill('2099-04-15');
 await page.getByText('请先保存或放弃当前编辑').waitFor();
 assert(await back.isDisabled());
 assert(await tasks.isDisabled());
 await management.click();
 await page.getByRole('alert').filter({hasText:'当前页面还有未保存内容'}).waitFor();
 assert.equal(await queue.getAttribute('aria-current'),'page');
 assert.equal(await next.inputValue(),plan);
 await button(page,'保存').click();
 await page.getByText(plan,{exact:true}).waitFor();
 await button(page,'记录跟进').click();
 assert.equal(await next.inputValue(),plan);
 await textbox(page,'沟通内容 *').fill(content);
 await textbox(page,'跟进结果 / 暂停原因 *').fill('已确认');
 await next.fill(followup);
 await button(page,'保存').click();
 await page.getByText(content,{exact:true}).waitFor();
 const id=encodeURIComponent(customer.id);
 const feed=await api(page,'workspace/customer-workflow-data?customerId='+id);
 assert.equal(feed.workflow.version,2);
 assert.equal(feed.workflow.next,followup);
 assert.equal(feed.workflow.nextDate,'2099-04-15');
 assert.deepEqual(feed.followups.map(item=>item.content),[content]);
 pass('跟进草稿阻止离页，保存安排后可登记跟进，历史和下一步按同一客户回读');

 await tasks.click();
 await button(page,'新建客户任务').click();
 const title=textbox(page,'任务名称'),taskName='SYN-核对样品';
 await expectFocused(page,title);
 await title.fill(taskName);
 await button(page,'保存任务').click();
 await page.getByText(taskName,{exact:true}).waitFor();
 const {tasks:[task]}=await api(page,'workspace/customer-workflow-tasks?customerId='+id);
 assert.equal(task.customerId,customer.id);
 assert.equal(task.title,taskName);
 await back.click();
 await row.getByText(followup,{exact:true}).waitFor();
 await row.getByText('已安排',{exact:true}).waitFor();
 await button(page,'客户任务').click();
 await page.getByText(taskName,{exact:true}).waitFor();
 await page.goto(origin+'/customers?tab=tasks&recordId='+encodeURIComponent(task.id)+'&customerId='+id);
 assert.equal(await title.inputValue(),taskName);
 assert.equal(await queue.getAttribute('aria-current'),'page');
 await button(page,'放弃本次编辑').click();
 await page.goto(origin+'/customers?tab=workflow&customerId='+id+'&recordId='+id);
 await page.getByText(content,{exact:true}).waitFor();
 assert.equal(await queue.getAttribute('aria-current'),'page');
 await page.goto(origin+'/customers?tab=workflow&customerId='+id+'&recordId=SYN-HANDOFF');
 await page.getByRole('heading',{name:'交接与领取',exact:true}).waitFor();
 assert.equal(await management.getAttribute('aria-current'),'page');
 assert.deepEqual(sourceRecords(),before);
 pass('客户任务与提醒旧链接定位到对应跟进，交接仍归客户管理，跟进和任务均未改写主档');
}

async function checkPermissions(page,pmc,customer){
 await page.goto(origin+'/customers');
 await button(page,'新增客户').waitFor();
 const row=customerRow(page,customer.customerCode),panel=page.getByRole('dialog');
 await expectUnavailable(row,'编辑');
 await button(row,customer.customer).click();
 await panel.getByText('当前账号无权修改此客户的名称和编号。').waitFor();
 await expectUnavailable(panel,'编辑客户');
 await expectUnavailable(panel,'编辑目录');
 await button(panel,'关闭').click();
 pass('有新建权限的业务员能查看未负责客户的主档，不能从行内或详情编辑');
 await pmc.goto(origin+'/customers');
 const pmcRow=customerRow(pmc,customer.customerCode),pmcPanel=pmc.getByRole('dialog');
 await button(pmcRow,'编辑').waitFor();
 await expectUnavailable(pmc,'新增客户');
 await button(pmcRow,customer.customer).click();
 await button(pmcPanel,'编辑目录').click();
 assert(await textbox(pmcPanel,'客户名称').isDisabled());
 assert(await textbox(pmcPanel,'客户编号').isDisabled());
 assert(await textbox(pmcPanel,'国家或市场').isEnabled());
 pass('仅有目录权限的 PMC 可从详情编辑目录，不能改名、改编号或新建');
}

async function customerTablePosition(page){
 for(let i=0;i<12;i++){
  await api(page,'workspace/customer-save',{customer:'合成滚动客户'+i,customerCode:'SYN-ROW-'+i,active:true});
 }
 await page.goto(origin+'/customers');
 const table=page.getByRole('region',{name:'客户总表'}),panel=page.getByRole('dialog');
 await customerRow(page,'SYN-ROW-11').waitFor();
 const row=table.locator('tbody tr').last();
 const view=button(row,'查看');
 await view.scrollIntoViewIfNeeded();
 const position=()=>table.evaluate(node=>[node.scrollTop,node.scrollLeft]);
 const before=await position();
 assert(before[0]>0,'测试数据需要触发滚动');
 await view.click();
 await panel.getByRole('region',{name:'客户基础信息'}).waitFor();
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 await expectFocused(page,view);
 assert.deepEqual(await position(),before);
 pass('从总表末行查看客户，关闭侧栏后焦点和滚动位置保持不变');
}

async function narrowCustomerPanel(page,customer){
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+'/customers');
 const panel=page.getByRole('dialog'),row=customerRow(page,customer.customerCode);
 const expectTable=await trackCustomerTable(page);
 const edit=button(row,'编辑');
 await edit.waitFor();
 assert(await edit.evaluate(node=>{
  const rect=node.getBoundingClientRect();
  return rect.left>=0&&rect.right<=node.closest('.directory-table').getBoundingClientRect().right;
 }),'窄屏下无需左右滚动即可看到编辑');
 await button(row,customer.customer).click();
 await button(panel,'编辑客户').click();
 await expectFocused(page,textbox(panel,'客户名称'));
 await expectTable('');
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 await button(page.locator('.customer-directory > header'),'新增客户').click();
 await expectFocused(page,textbox(panel,'客户名称'));
 assert(await button(panel,'保存客户').evaluate(node=>{
  const rect=node.getBoundingClientRect();
  return rect.bottom<=innerHeight&&rect.top>=0&&rect.left>=0&&rect.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;
 }),'窄屏新建时能直接看到保存按钮且页面不横向溢出');
 await button(panel,'放弃本次编辑').click();
 await panel.waitFor({state:'hidden'});
 await expectTable('');
 pass('窄屏从总表打开详情、编辑和新建，名称与保存入口在视口内，关闭后原表保留');
}

execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
const initial=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'ignore',windowsHide:true});
const done=new Promise(resolve=>server.once('exit',resolve));
let browser;
try{
 let ready=false;
 for(let i=0;i<100;i++){
  if(await fetch(origin+'/health').then(response=>response.ok,()=>false)){ready=true;break;}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 assert(ready,'Isolated test server did not start');
 browser=await playwright.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});
 const admin=await session(browser,'admin',initial);
 const password='Synthetic!'+crypto.randomUUID();
 await api(admin,'auth/accounts',{username:'synthetic_sales',name:'合成业务',role:'sales',password,customers:[]});
 const sales=await session(browser,'synthetic_sales',password);
 await api(admin,'auth/accounts',{username:'synthetic_pmc',name:'合成计划',role:'pmc',password,customers:[]});
 const pmc=await session(browser,'synthetic_pmc',password);
 const customer=(await api(admin,'workspace/customer-save',{customer:'合成客户甲',customerCode:'SYN-FIRST',active:true})).item;
 const foundations=sourceRecords();
 await customerDirectoryMaintenance(admin,customer);
 await checkPermissions(sales,pmc,customer);
 assert.deepEqual(sourceRecords(),foundations);
 await customerDirectoryIdentity(admin,foundations);
 await customerFollowupQueue(admin,customer);
 await customerTablePosition(admin);
 await narrowCustomerPanel(admin,customer);
 assert.deepEqual(errors,[]);
}finally{
 await browser?.close();
 server.kill();
 await done;
}
