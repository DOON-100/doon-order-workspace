import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import * as XLSX from 'xlsx';
import {testHttpPort} from './test-http-port.mjs';
import {verifyCustomerPriceBuildEvidence} from '../scripts/customer-price-build-evidence.mjs';

const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/customer-directory-build');
await verifyCustomerPriceBuildEvidence(dist);
const playwright=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const dir=await fs.mkdtemp(path.resolve('test-output/customer-directory-browser-'));
const port=await testHttpPort(),origin='http://127.0.0.1:'+port;
const directoryPath='/api/workspace/customer-directory-page';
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

async function checkDirectoryStart(page,customer){
 const directory=origin+directoryPath;
 const shell=origin+'/api/workspace/data?scope=customer-directory';
 const row=customerRow(page,customer.customerCode);
 await page.route(shell,async route=>{
  const response=await route.fetch(),data=await response.json();
  await route.fulfill({response,json:{...data,me:{...data.me,userId:'different-synthetic-user'}}});
 },{times:2});
 await page.goto(origin+'/customers',{waitUntil:'domcontentloaded'});
 const rejected=page.getByText(/当前登录身份已变化/);
 await rejected.waitFor();
 await Promise.all([page.waitForResponse(shell),button(page,'重新加载').click()]);
 await rejected.waitFor();
 assert.equal(await row.count(),0);
 pass('会话与客户上下文身份不一致时，首次加载和重试均不展示客户');

 const first=Promise.withResolvers(),second=Promise.withResolvers();
 let attempts=0;
 const servePage=async route=>{
  attempts++;
  const response=await route.fetch();
  const data=await response.json();
  if(attempts===1){
   data.customerAccounts[0].customerCode='SYN-DISCARDED';
   await route.fulfill({response,json:data});
   first.resolve();
  }else{
   await second.promise;
   await route.fulfill({response,json:{...data,customerAccounts:null}});
  }
 };
 await page.route(directory,servePage,{times:2});
 await page.route(shell,async route=>{
  await first.promise;
  await route.fulfill({status:503,json:{error:'合成上下文不可用'}});
 },{times:1});
 try{
  await page.goto(origin+'/customers',{waitUntil:'domcontentloaded'});
  await button(page,'重新加载').click();
  await page.getByText('正在读取客户清单…').waitFor();
  assert.equal(await customerRow(page,'SYN-DISCARDED').count(),0);
 }finally{first.resolve();second.resolve();}
 await button(page,'重试读取客户').click();
 await button(row,'编辑').waitFor();
 assert.equal(attempts,2);
 pass('首次进入并行请求上下文和清单，上下文失败不复用旧页，异常清单可在表内重试');

 const picker=page.getByRole('combobox',{name:'统一工作组'});
 for(const team of ['__ungrouped','']){
  const [read]=await Promise.all([page.waitForRequest(req=>req.url()===directory),picker.selectOption(team)]);
  assert.equal(read.headers()['x-workspace-team']??'',team);
  await button(row,'编辑').waitFor();
 }
 pass('切换工作组和切回全部时均按当前范围重新读取客户');
}

async function customerDirectoryMaintenance(page,customer){
 const row=customerRow(page,customer.customerCode),panel=page.getByRole('dialog');
 const edit=button(row,'编辑'),name=textbox(panel,'客户名称'),search=textbox(page,'筛选当前客户列表');
 // 模拟旧服务端没有随页返回权限的情况，仍需阻止误编辑并允许重试。
 await page.route(origin+directoryPath,async route=>{
  const response=await route.fetch();
  const {master,paymentTermLabels,...legacy}=await response.json();
  assert(master&&paymentTermLabels);
  await route.fulfill({response,json:legacy});
 },{times:1});
 const gate=Promise.withResolvers();
 await page.route(/\/api\/workspace\/customer-master-capabilities(?:\?.*)?$/,async route=>{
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
 const actions=row.locator('.directory-row-actions');
 assert(await button(actions,'查看').isEnabled());
 assert(await button(actions,'编辑').isEnabled());
 assert.equal(await actions.getByText('报价档案',{exact:true}).count(),0);
 assert.equal(await actions.locator('a[href*="/customer-price-archive"]').count(),0);
 assert.deepEqual(await edit.evaluate(node=>{
  const cell=node.closest('td'),head=cell.closest('table').tHead.rows[0];
  return [cell.cellIndex,cell.parentElement.cells.length,head.cells.length,...Array.from(head.cells,h=>h.innerText.trim())];
 }),[13,14,14,'客户编号','客户名称','国家','客户等级','品质等级','产品难度','联系方式','客户经理','客服','PMC','建档日期','移交日期','付款条件','操作']);
 await search.fill('SYN-NO-MATCH');
 await page.getByText('没有符合条件的客户').waitFor();
 await search.fill(customer.customerCode);
 pass('编辑权限读取中和失败时保留总表，重试后最右列可查看和编辑，不再显示报价档案，筛选空态可返回');

 const expectTable=await trackCustomerTable(page);
 await button(row,'查看联系方式').click();
 await panel.filter({hasText:'联系方式'}).waitFor();
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 const writes=[];
 const observe=request=>{
  const path=new URL(request.url()).pathname;
  if(request.method()==='POST'&&path.startsWith('/api/workspace/customer-')&&path!==directoryPath)writes.push(path);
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
 await button(row,'查看').waitFor();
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
 assert(await row.evaluate(tr=>{
  const table=tr.closest('.directory-table'),bounds=table.getBoundingClientRect();
  return table.scrollLeft===0&&[tr.cells[0],tr.cells[1]].every(cell=>{
   const rect=cell.getBoundingClientRect();
   return rect.left>=bounds.left-1&&rect.right<=Math.min(innerWidth,bounds.right)+1;
  });
 }),'窄屏初始位置应能看到客户编号及名称');
 await button(row,customer.customer).click();
 await button(panel,'编辑客户').click();
 await expectFocused(page,textbox(panel,'客户名称'));
 await expectTable('');
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 const table=page.getByRole('region',{name:'客户总表'});
 await table.evaluate(node=>node.scrollLeft=node.scrollWidth);
 assert(await edit.evaluate(node=>{
  const table=node.closest('.directory-table'),bounds=table.getBoundingClientRect(),rect=node.getBoundingClientRect();
  return table.scrollLeft>0&&rect.left>=bounds.left-1&&rect.right<=Math.min(innerWidth,bounds.right)+1;
 }),'窄屏向右滚动至末列后应能看到编辑按钮');
 await edit.click();
 const name=textbox(panel,'客户名称'),updated='合成窄屏编辑客户';
 await expectFocused(page,name);
 await name.fill(updated);
 await button(panel,'保存客户').click();
 await panel.getByRole('heading',{name:updated,exact:true}).waitFor();
 await button(panel,'关闭').click();
 await panel.waitFor({state:'hidden'});
 await button(row,updated).waitFor();
 assert.equal(JSON.parse(sourceRecords().find(record=>record.id===customer.id).data).customer,updated);
 await expectTable('');
 await button(page.locator('.customer-directory > header'),'新增客户').click();
 await expectFocused(page,textbox(panel,'客户名称'));
 assert(await button(panel,'保存客户').evaluate(node=>{
  const rect=node.getBoundingClientRect();
  return rect.bottom<=innerHeight&&rect.top>=0&&rect.left>=0&&rect.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;
 }),'窄屏新建时能直接看到保存按钮且页面不横向溢出');
 await button(panel,'放弃本次编辑').click();
 await panel.waitFor({state:'hidden'});
 await expectTable('');
 pass('窄屏首屏展示客户编号和名称，向右滚至操作列可编辑并保存，详情和新建关闭后保留原表');
}

async function customerDirectoryPages(page){
 for(let i=1;i<=31;i++){
  const no=String(i).padStart(2,'0');
  await api(page,'workspace/customer-save',{customer:'合成翻页客户'+no,customerCode:'SYN-PAGE-'+no,active:true,directory:{country:'合成国家'+no,grade:'AA',qualityGrade:'A'}});
 }
 const expected=sourceRecords().map(row=>JSON.parse(row.data)).filter(row=>row.kind==='customer_account').map(row=>row.customerCode).sort();
 assert(expected.length>30&&expected.length<60);
 await page.setViewportSize({width:1280,height:800});
 const directory=page.locator('.customer-directory'),table=page.getByRole('region',{name:'客户总表'});
 const rows=table.locator('tbody:not([data-excel-ui]) > tr');
 const codes=()=>rows.locator('td:first-child').allInnerTexts();
 const next=button(directory,'下一页'),previous=button(directory,'上一页');
 const reads=[];
 const extraReads=[];
 const observe=request=>{
  const path=new URL(request.url()).pathname;
  if(path===directoryPath)reads.push(request);
  if(['/api/workspace/customer-master-capabilities','/api/workspace/payment-terms-data'].includes(path))extraReads.push(path);
 };
 page.on('request',observe);
 async function checkExport(numbers){
  const [download]=await Promise.all([page.waitForEvent('download'),button(directory,'导出清单').click()]);
  const book=XLSX.read(await fs.readFile(await download.path()),{type:'buffer'});
  const records=XLSX.utils.sheet_to_json(book.Sheets['客户资料']);
  assert.deepEqual(records.map(row=>row['正式客户编号']).sort(),numbers);
 }
 async function readPage(index,action){
  const [response]=await Promise.all([page.waitForResponse(res=>{
   if(res.request().method()!=='POST'||res.url()!==origin+directoryPath)return false;
   const body=res.request().postDataJSON();
   return body.options===undefined&&!body.id&&(body.page??0)===index;
  }),action()]);
  assert.equal(response.status(),200);
  const {customerAccounts,page:current,total,filtered}=await response.json();
  assert.deepEqual([current,total,filtered],[index,expected.length,expected.length]);
  assert.equal(customerAccounts.length,index===0?30:expected.length-30);
  const numbers=customerAccounts.map(a=>a.customerCode);
  await table.getByText(numbers[0],{exact:true}).waitFor();
  assert.deepEqual(await codes(),numbers);
  return numbers;
 }
 const first=await readPage(0,()=>page.goto(origin+'/customers'));
 assert(await previous.isDisabled());
 await button(customerRow(page,first[0]),'编辑').waitFor();
 assert.deepEqual(extraReads,[],'首屏不应请求全量客户权限或付款条件库');
 assert.equal(reads.length,1,'首屏只请求一次客户分页');
 pass('首屏一页同时获得客户、权限和付款标签');
 await button(table,'冻结首列').waitFor();
 const layout=await table.evaluate(async node=>{
  node.scrollIntoView({block:'center'});
  const [code,name]=node.querySelectorAll('thead th');
  const [firstCell,secondCell]=node.querySelector('tbody tr').cells;
  const positions=()=>[code,name,firstCell,secondCell].map(cell=>cell.getBoundingClientRect().left);
  node.scrollTop=220;
  await new Promise(requestAnimationFrame);
  const box=code.getBoundingClientRect(),bounds=node.getBoundingClientRect();
  const visible=box.top>=bounds.top-1&&box.bottom<=bounds.bottom&&code.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  const before=positions();
  node.scrollLeft=260;
  await new Promise(requestAnimationFrame);
  const result={visible,top:node.scrollTop,left:node.scrollLeft,shift:positions().map((left,i)=>before[i]-left)};
  node.scrollLeft=0;node.scrollTop=0;
  return result;
 });
 assert(layout.top>0&&layout.visible,'纵向滚动时客户编号表头仍需可见');
 assert(layout.left>0&&layout.shift.every(dx=>Math.abs(dx-layout.left)<2),'客户编号与名称的表头和内容应随表格横向移动');
 await button(table,'冻结首列').click();
 await table.locator('tbody tr:first-child td:first-child[data-excel-sticky="1"]').waitFor();
 await button(table,'已冻结 1 列').click();
 await table.locator('tbody tr:first-child td:first-child[data-excel-sticky="1"]').waitFor({state:'detached'});
 pass('客户总表默认不固定前两列，纵向滚动保留表头，可手动冻结及取消');

 const second=await readPage(1,()=>next.click());
 assert(await next.isDisabled());
 assert.deepEqual([...first,...second].sort(),expected);
 const editSecond=button(customerRow(page,second[0]),'编辑');
 await editSecond.waitFor();
 assert.deepEqual(extraReads,[],'切页不应请求全量权限或付款条件库');
 await Promise.all([page.waitForResponse(res=>new URL(res.url()).pathname==='/api/workspace/payment-terms-data'),editSecond.click()]);
 const editor=page.getByRole('dialog');
 await expectFocused(page,textbox(editor,'客户名称'));
 await page.keyboard.press('Escape');
 await editor.waitFor({state:'hidden'});
 assert.deepEqual(extraReads,['/api/workspace/payment-terms-data'],'打开编辑器后再取付款条件库');
 await checkExport(expected);
 assert.deepEqual(await codes(),second);
 const target=second.find(code=>code.startsWith('SYN-PAGE-'));
 assert(target);
 await previous.click();
 await table.getByText(first[0],{exact:true}).waitFor();
 assert.deepEqual(await codes(),first);
 const search=textbox(page,'筛选当前客户列表');
 await search.fill(target);
 await table.getByText(target,{exact:true}).waitFor();
 assert.deepEqual(await codes(),[target]);
 assert(!page.url().includes(target));
 assert(reads.some(req=>req.postDataJSON().search===target),'搜索词应只通过分页请求正文传递');
 await search.clear();
 await table.getByText(first[0],{exact:true}).waitFor();
 const optionsRead=()=>reads.map(req=>req.postDataJSON().options).filter(value=>value!==undefined);
 assert.deepEqual(optionsRead(),[],'未打开列筛选时不应加载筛选值');
 const failOptions=route=>route.request().postDataJSON().options===0
  ?route.fulfill({status:503,json:{error:'合成筛选值读取失败'}}):route.continue();
 await page.route(origin+directoryPath,failOptions);
 await button(table,'筛选客户编号').click();
 const popover=page.getByRole('dialog',{name:'筛选客户编号',exact:true});
 await popover.getByRole('alert').filter({hasText:'合成筛选值读取失败'}).waitFor();
 assert(await button(popover,'确定').isDisabled());
 assert.deepEqual(await codes(),first);
 await page.unroute(origin+directoryPath,failOptions);
 await button(popover,'重试').click();
 const choice=popover.getByRole('checkbox',{name:target,exact:true});
 await choice.waitFor();
 assert.deepEqual(optionsRead(),[0,0]);
 await button(popover,'全不选').click();
 await choice.check();
 await button(popover,'确定').click();
 await table.getByText(target,{exact:true}).waitFor();
 assert.deepEqual(await codes(),[target]);
 await checkExport([target]);
 await button(table,'清除全部筛选').click();
 await table.getByText(first[0],{exact:true}).waitFor();
 assert.deepEqual(await codes(),first);
 const sample=rows.filter({hasText:/SYN-PAGE-/}).first();
 const checkCountry=async()=>{
  const state=await sample.evaluate(async row=>{
   row.scrollIntoView({block:'center'});
   const region=row.closest('.directory-master'),head=row.closest('table').tHead.rows[0];
   region.scrollLeft=223;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const rect=head.cells[2].getBoundingClientRect(),box=row.cells[2].getBoundingClientRect();
   const hit=y=>document.elementFromPoint(rect.left+rect.width/2,y)?.closest('td,th')?.innerText.trim();
   return [hit(rect.top+rect.height/2),hit(box.top+box.height/2),row.cells[0].innerText.slice(-2)];
  });
  assert.deepEqual(state.slice(0,2),['国家','合成国家'+state[2]]);
 };
 await checkCountry();
 const countryFilter=button(table,'筛选国家');
 await countryFilter.focus();
 await page.keyboard.press('Enter');
 await page.getByRole('dialog',{name:'筛选国家',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await countryFilter.and(page.locator(':focus')).waitFor();
 assert(await countryFilter.evaluate(button=>{
  const rect=button.getBoundingClientRect();
  return button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
 }),'退出筛选后，键盘焦点应回到可操作的国家筛选按钮');
 await countryFilter.click();
 const countries=page.getByRole('dialog',{name:'筛选国家',exact:true});
 await countries.getByRole('checkbox',{name:'合成国家31',exact:true}).waitFor();
 await button(countries,'冻结至此列').click();
 await button(table,'筛选客户名称').click();
 await button(page.getByRole('dialog',{name:'筛选客户名称',exact:true}),'隐藏').click();
 await table.getByTitle('显示或隐藏列（仅影响个人视图）').click();
 await button(page,'全部显示').click();
 await page.keyboard.press('Escape');
 await checkCountry();
 assert(await sample.evaluate(row=>[row,row.closest('table').tHead.rows[0]].every(tr=>{
  const cells=Array.from(tr.cells).slice(0,3).map(cell=>cell.getBoundingClientRect());
  return cells.every((c,i)=>i===0||Math.abs(c.left-cells[i-1].right)<1);
 })),'恢复隐藏列后，冻结的客户编号、名称和国家不能重叠');
 await button(table,'已冻结 3 列').click();
 pass('横向滚动后国家表头和单元格对应，冻结三列再隐藏及恢复客户名称后仍对齐');
 page.off('request',observe);
 assert(reads.every(req=>req.method()==='POST'&&req.url()===origin+directoryPath),'客户分页及筛选请求不得携带查询串');
 pass('搜索词通过请求正文传递，筛选值按需读取且失败可重试，末页导出全部客户，列筛选后只导出命中客户');
 pass('客户总表接口和页面每页最多 30 条，往返无重复遗漏，搜索和列筛选可命中末页客户');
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
 await checkDirectoryStart(admin,customer);
 await customerDirectoryMaintenance(admin,customer);
 await checkPermissions(sales,pmc,customer);
 assert.deepEqual(sourceRecords(),foundations);
 await customerDirectoryIdentity(admin,foundations);
 await customerFollowupQueue(admin,customer);
 await customerTablePosition(admin);
 await narrowCustomerPanel(admin,customer);
 await customerDirectoryPages(admin);
 assert.deepEqual(errors,[]);
}finally{
 await browser?.close();
 server.kill();
 await done;
}
