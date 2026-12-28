import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const output=path.resolve('test-output'),dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/quote-request-build');
assert(dist.startsWith(output+path.sep),'Use a build inside test-output; never production lan-dist.');
await fs.mkdir(output,{recursive:true});
const root=await fs.mkdtemp(path.join(output,'quote-request-browser-'));
const listener=createServer();await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});
const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));assert(![8787,8797].includes(port));
const origin=`http://127.0.0.1:${port}`;
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_KINGDEE_/i.test(name))),DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_DATA_DIR:root,DOON_BUILD_DIR:dist,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_SERVER_MODE:'internal',DOON_REVIEW_MODE:'0',DOON_NO_AUTO_BACKUP:'1',DOON_TLS_CERT:'',DOON_TLS_KEY:'',DOON_EMPLOYEE_PUBLIC_ORIGIN:'',DOON_STUDIO_SCHEDULES_ENABLED:'0',DOON_IE_MAIL_ENABLED:'0'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const password='Synthetic-Rfq-Personal-2026!',firstPassword='Synthetic-Rfq-Initial-2026!';
const sessions={admin:{cookie:''},sales:{cookie:''},engineer:{cookie:''},other:{cookie:''}};
const errors=[],checks=[],pass=message=>{checks.push(message);console.log('PASS '+message);};
let server,browser,logs='';
async function request(route,body,session=sessions.admin){
 const response=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(session.cookie?{Cookie:session.cookie}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
 if(response.headers.get('set-cookie'))session.cookie=response.headers.get('set-cookie').split(';')[0];return response;
}
async function api(route,body,session){const response=await request(route,body,session),result=await response.json();assert.equal(response.status,200,route+': '+JSON.stringify(result));return result;}
async function postResponse(page,action,click){const pending=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/workspace/'+action&&response.request().method()==='POST');await click();const response=await pending,result=await response.json();assert.equal(response.status(),200,action+': '+JSON.stringify(result));return result;}
async function loginPage(username,path='/'){
 const context=await browser.newContext({viewport:{width:1510,height:1080},acceptDownloads:true}),page=await context.newPage();
 page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
 await page.goto(origin+path);await page.getByLabel('登录账号',{exact:true}).fill(username);await page.getByLabel('登录密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录',exact:true}).click();
 if(path==='/'){
  await page.waitForURL('**/personal-tasks');
  await page.locator('.workspace').waitFor();
 }
 return page;
}
async function openDesk(launcher,click){
 const initial=launcher.url();
 const [page]=await Promise.all([launcher.context().waitForEvent('page',{timeout:15000}),click()]);
 page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
 await page.waitForURL(url=>url.pathname==='/ie-quotes'&&url.searchParams.get('tab')==='desk');
 assert.equal(launcher.url(),initial);
 const fallback=launcher.getByRole('dialog',{name:'报价工作台'});
 await fallback.waitFor();
 assert.equal(new URL(await fallback.getByRole('link',{name:'打开报价工作台'}).getAttribute('href'),origin).href,page.url());
 await launcher.keyboard.press('Escape');
 await fallback.waitFor({state:'hidden'});
 return page;
}
async function checkWorkbenchEntry(launcher){
 const toggle=launcher.locator('[data-department-id="engineering"] .department-navigation-toggle');
 await toggle.waitFor();
 if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 const release=Promise.withResolvers();
 await launcher.context().route(url=>url.pathname==='/api/workspace/ie-quotes'&&url.searchParams.get('includeInactive')==='if-authorized',async route=>{
  await release.promise;
  await route.fulfill({status:503,json:{error:'合成报价读取失败'}});
 },{times:1});
 const page=await openDesk(launcher,()=>launcher.locator('#workspace-navigation a[data-nav-view="ie-quotes"]:visible').click());
 const workbench=page.locator('.ieq-workspace');
 try{
  await page.getByText('正在核对报价权限…',{exact:true}).waitFor();
  assert.equal(await page.locator('#workspace-navigation').count(),0);
  assert.equal(page.url(),origin+'/ie-quotes?tab=desk');
 }finally{release.resolve();}
 await page.getByRole('alert').filter({hasText:'合成报价读取失败'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'新建工程报价'}).count(),0);
 await page.getByRole('button',{name:'重新核对权限'}).click();
 const desk=page.locator('.ie-desk');
 await desk.getByText('当前工作组暂无报价来源',{exact:true}).waitFor();
 assert(await desk.getByRole('button',{name:'工程复核',exact:true}).isDisabled());
 await desk.getByRole('button',{name:'查看工程报价',exact:true}).click();
 const tabs=workbench.getByRole('tablist',{name:'报价工作台',exact:true});
 assert.equal(await tabs.getByRole('tab').first().innerText(),'工程复核');
 await workbench.getByText('暂无符合条件的报价',{exact:true}).waitFor();
 assert.equal(await workbench.getByRole('button',{name:/新建工程报价|导入报价草稿/}).count(),0);
 await page.close();
 pass('工程部打开独立报价页，保留原窗口、重试链接、加载与失败重试，工程复核空清单无旧建单入口。');
}
async function checkDraft(page,record){
 await page.locator('.ieq-product-tabs').getByRole('button').filter({hasText:'SYN-RFQ-FRAME'}).waitFor();
 assert.equal(await page.locator('#workspace-navigation').count(),0);
 const url=new URL(page.url());
 assert.equal(url.pathname,'/ie-quotes');
 assert.deepEqual(Object.fromEntries(url.searchParams),{tab:'desk',recordId:record.ieQuoteId,customerId:record.customerAccountId});
}
async function checkWorkbenchTheme(page){
 const workbench=page.locator('.ieq-workspace');
 await workbench.getByLabel('材料1基价',{exact:true}).waitFor();
 const differences=await workbench.evaluate(root=>{
  const theme=getComputedStyle(document.documentElement),probe=document.createElement('span'),failures=[];
  probe.hidden=true;
  document.body.append(probe);
  try{
   // 通过浏览器把全局变量解析为与 getComputedStyle 相同的颜色和字体格式。
   const tokens={};
   for(const name of ['--surface','--subtle','--brand-50','--brand','--brand-h','--text','--text-2','--excel-head','--input','--border','--font-ui']){
    const value=theme.getPropertyValue(name).trim(),property=name==='--font-ui'?'fontFamily':'color';
    if(!value)throw new Error('缺少中台主题变量 '+name);
    probe.style[property]=value;
    tokens[name]=getComputedStyle(probe)[property];
   }
   const transparent=getComputedStyle(probe).backgroundColor;
   function check(label,selector,properties){
    const nodes=Array.from(root.querySelectorAll(selector)).filter(node=>node.getClientRects().length);
    if(!nodes.length)failures.push(label+' 缺少可见元素');
    for(const node of nodes){
     const style=getComputedStyle(node);
     for(const [property,names] of Object.entries(properties)){
      let actual=style[property];
      if(property==='backgroundColor'){
       for(let parent=node.parentElement;parent&&actual===transparent;parent=parent.parentElement)actual=getComputedStyle(parent).backgroundColor;
      }
      if(!names.some(name=>tokens[name]===actual))failures.push({label,property,actual,expected:names});
     }
    }
   }
   const surface=['--surface','--subtle'],summary={backgroundColor:[...surface,'--brand-50']};
   check('报价列表标题','.ieq-list-heading',{backgroundColor:surface,color:['--text','--text-2']});
   check('已选报价','.ieq-quote-item[aria-current="true"]',{backgroundColor:['--brand-50']});
   const material='.ieq-sheet-table[data-ieq-grid-kind="material"]';
   check('材料表头',material+' thead th',{backgroundColor:['--excel-head'],color:['--text','--text-2']});
   check('材料汇总',material+' tfoot th',summary);
   check('材料合计金额',material+' tfoot td:has(input)',summary);
   check('生产成本','.ieq-sheet-total-grid .production',summary);
   check('出厂报价','.ieq-sheet-total-grid .factory',summary);
   for(const label of ['材料1基价','材料1金额','材料合计金额','生产成本 CNY金额','IE 出厂价 CNY金额']){
    check(label,'.ieq-sheet input[data-slot="input"][type="number"]:enabled:not([readonly])[aria-label="'+label+'"]',{
     ...summary,color:['--text','--brand','--brand-h'],borderTopColor:['--input','--border'],fontFamily:['--font-ui']
    });
   }
   return failures;
  }finally{probe.remove();}
 });
 assert.deepEqual(differences,[],'报价工作台的实际样式或公共输入控件与中台不一致');
 pass('报价清单及选中项、材料表头与合计、生产成本和出厂价沿用中台配色，可编辑数字框使用公共输入控件及主题字体、边框。');
}
async function checkWorkbenchPricing(page,draft){
 const workbench=page.locator('.ieq-workspace'),sheet=workbench.locator('.ieq-sheet');
 const price=sheet.getByLabel('材料1基价',{exact:true});
 const quoteUrl='workspace/ie-quote?id='+encodeURIComponent(draft.id);
 const readCurrent=async()=>(await api(quoteUrl,undefined,sessions.engineer)).quote;
 const posts=[],isPreview=req=>new URL(req.url()).pathname==='/api/workspace/ie-quote-preview';
 const isSave=req=>new URL(req.url()).pathname==='/api/workspace/ie-quote-save';
 const waitMaterialTotal=value=>page.waitForFunction(expected=>document.querySelector('.ieq-sheet input[aria-label="材料合计金额"]')?.value===String(expected),value);
 page.on('request',req=>{
  if(req.method()==='POST'&&(isPreview(req)||isSave(req)))posts.push(req);
 });
 await price.press('Enter');
 assert(await sheet.getByLabel('材料2基价',{exact:true}).evaluate(input=>input===document.activeElement));
 await page.keyboard.press('Shift+Enter');
 assert(await price.evaluate(input=>input===document.activeElement));
 await page.keyboard.press('Tab');
 assert(await sheet.getByLabel('材料1系数',{exact:true}).evaluate(input=>input===document.activeElement));
 await page.keyboard.press('Shift+Tab');
 assert(await price.evaluate(input=>input===document.activeElement));
 assert.equal(posts.length,0);
 const preview=await postResponse(page,'ie-quote-preview',()=>price.fill('20'));
 assert(preview.previewId);
 assert.equal(preview.costs.lines[0].material,20);
 assert.equal(preview.costs.lines[0].materialLoss,2);
 await waitMaterialTotal(20);
 assert.equal(await sheet.getByLabel('材料损耗合计金额',{exact:true}).inputValue(),'2');
 assert.equal((await readCurrent()).version,draft.version);
 assert.equal((await request(quoteUrl,undefined,sessions.other)).status,403);
 for(const action of ['ie-quote-preview','ie-quote-save']){
  assert.equal((await request('workspace/'+action,posts[0].postDataJSON(),sessions.other)).status,403,action);
 }
 pass('材料区 Enter、Tab 和反向移动不触发写入，填价后服务端试算显示材料及损耗且版本未变，无关账号无法查看、试算或保存。');
 const notes=workbench.locator('label.field').filter({hasText:'工程备注'}).locator('textarea');
 const updatedNotes=draft.notes+'\n合成核价备注';
 await notes.fill(updatedNotes);
 const tabs=workbench.getByRole('tablist',{name:'报价工作台',exact:true});
 await tabs.getByRole('tab',{name:'流程与核价规则'}).click();
 await tabs.getByRole('tab',{name:'工程复核',exact:true}).click();
 await price.waitFor();
 // 跨过两次输入防抖窗口，确认修改备注和切换页签均未触发新的试算。
 await assert.rejects(page.waitForRequest(isPreview,{timeout:650}),{name:'TimeoutError'});
 assert.equal(posts.length,1);
 const saved=(await postResponse(page,'ie-quote-save',()=>price.press('Control+s'))).quote;
 assert.equal(posts.length,2);
 assert.equal(await posts[1].headerValue('x-ie-quote-preview'),preview.previewId);
 assert.equal(saved.version,draft.version+1);
 assert.equal(saved.notes,updatedNotes);
 assert.equal(saved.costs.lines[0].materialWithLoss,22);
 await workbench.getByText('当前记录 · v'+saved.version,{exact:true}).waitFor();
 pass('备注和页签切换不重复试算，Ctrl+S 携带同一试算编号，材料含损耗合计和新备注随草稿保存一次。');
 await workbench.getByLabel('查看报价版本',{exact:true}).selectOption(String(draft.version));
 await workbench.getByText('历史快照 · v'+draft.version,{exact:true}).waitFor();
 await workbench.getByRole('button',{name:'工程报价表',exact:true}).click();
 assert(await price.isDisabled());
 assert.equal(await price.inputValue(),'');
 assert.equal(await notes.inputValue(),draft.notes);
 assert.equal(await workbench.getByRole('button',{name:'保存草稿',exact:true}).count(),0);
 await workbench.getByRole('button',{name:'返回当前版本继续'}).click();
 await workbench.getByText('当前记录 · v'+saved.version,{exact:true}).waitFor();
 assert.equal(await price.inputValue(),'20');
 assert.equal((await readCurrent()).version,saved.version);
 assert.equal(posts.length,2);
 pass('历史快照只读，能查看原备注与空价，返回最新记录恢复已保存价格，未触发额外试算或保存。');

 const save=workbench.getByRole('button',{name:'保存草稿',exact:true});
 const countBeforeTyping=posts.length;
 await price.press('Control+a');
 const rapid=await postResponse(page,'ie-quote-preview',()=>page.keyboard.type('123'));
 await waitMaterialTotal(123);
 assert.equal(rapid.costs.lines[0].materialLoss,12.3);
 assert.equal(posts.length,countBeforeTyping+1);
 assert.equal(posts.at(-1).postDataJSON().lines[0].materials[0].basePrice,123);
 pass('连续键入三位基价只发出一次试算，按最后的完整数值核价。');

 const amount=sheet.getByLabel('材料1金额',{exact:true}),reason=sheet.getByLabel('材料1人工调整原因',{exact:true});
 const reasonText='合成核价调整';
 await amount.press('Control+a');
 await page.keyboard.type('130');
 await sheet.getByText('请填写调整原因',{exact:true}).waitFor();
 assert.equal(await amount.inputValue(),'130');
 assert(await save.isDisabled());
 const [adjusted]=await Promise.all([
  page.waitForResponse(response=>isPreview(response.request())&&response.request().postDataJSON().manualAdjustments?.[0]?.reason===reasonText),
  reason.fill(reasonText)
 ]);
 assert.equal(adjusted.status(),200);
 const adjustment=(await adjusted.json()).costs.adjustmentCells.find(cell=>cell.applied);
 assert.equal(adjustment.automaticValue,123);
 assert.equal(adjustment.effectiveValue,130);
 assert.equal(adjustment.adjustment.reason,reasonText);
 await waitMaterialTotal(130);
 assert.equal(await reason.inputValue(),reasonText);
 const restored=await postResponse(page,'ie-quote-preview',()=>sheet.getByRole('button',{name:'材料1恢复自动计算',exact:true}).click());
 await waitMaterialTotal(123);
 assert.equal(await amount.inputValue(),'123');
 assert.equal(await reason.count(),0);
 assert(!restored.costs.adjustmentCells.some(cell=>cell.applied));
 assert.equal(posts.filter(isSave).length,1);
 pass('人工调整时可连续输入金额并补填原因，试算保留自动参考值，恢复自动后移除人工调整且不写入草稿。');

 // 使用已消费的试算编号触发服务端真实冲突，不等待五分钟的缓存期限。
 await page.route(url=>url.pathname==='/api/workspace/ie-quote-save',route=>route.continue({
  headers:{...route.request().headers(),'x-ie-quote-preview':preview.previewId}
 }),{times:1});
 const [expired,refreshed]=await Promise.all([
  page.waitForResponse(response=>isSave(response.request())),
  page.waitForResponse(response=>isPreview(response.request())),
  save.click()
 ]);
 assert.equal(expired.status(),409);
 assert.equal(refreshed.status(),200);
 await workbench.getByRole('alert').filter({hasText:'试算已过期'}).waitFor();
 await waitMaterialTotal(123);
 assert.equal(await price.inputValue(),'123');
 assert(await save.isEnabled());
 await assert.rejects(page.waitForRequest(isSave,{timeout:650}),{name:'TimeoutError'});
 assert.equal(posts.filter(isSave).length,2);
 assert.equal((await readCurrent()).version,saved.version);
 pass('过期试算编号保存被拒绝并返回 409，工作台保留输入并重新试算，等待人工确认后再保存。');

 // 仅把下一次试算请求改成旧版本；重试仍使用页面上的当前版本和最新输入。
 await page.route(url=>url.pathname==='/api/workspace/ie-quote-preview',route=>route.continue({
  postData:JSON.stringify({...route.request().postDataJSON(),version:draft.version})
 }),{times:1});
 const [conflict]=await Promise.all([page.waitForResponse(response=>isPreview(response.request())),price.fill('125')]);
 assert.equal(conflict.status(),409);
 const retry=workbench.getByRole('button',{name:'重新试算',exact:true});
 await retry.waitFor();
 assert(await save.isDisabled());
 await price.press('Control+s');
 const retried=await postResponse(page,'ie-quote-preview',()=>retry.click());
 assert.equal(retried.costs.lines[0].material,125);
 await waitMaterialTotal(125);
 assert(await save.isEnabled());
 assert.equal(posts.filter(isSave).length,2);
 const current=await readCurrent();
 assert.equal(current.version,saved.version);
 assert.equal(current.costs.lines[0].material,20);
 pass('试算版本冲突时阻止快捷键保存，手动重新试算后恢复可保存状态，原版本和金额不变。');
}
try{
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});server.stdout.on('data',value=>logs+=value);server.stderr.on('data',value=>logs+=value);
 let ready=false;for(let i=0;i<100;i++){if(server.exitCode!==null)break;try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}assert(ready,'Synthetic test server did not start.');
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password});
 const actors={};
 for(const [key,name,role] of [['sales','合成业务员','sales'],['engineer','合成 IE 工程师','production'],['reviewer','合成生产复核','production'],['other','合成无关工程师','production']]){
  actors[key]=await api('auth/accounts',{username:'rfq_'+key,name,role,password:firstPassword,customers:[],departments:[]});
  if(sessions[key]){await api('auth/login',{username:'rfq_'+key,password:firstPassword},sessions[key]);await api('auth/password',{currentPassword:firstPassword,password},sessions[key]);}
 }
 const adminMember=(await api('workspace/data')).me;
 const account=(await api('workspace/customer-save',{customer:'SYNTHETIC RFQ CUSTOMER',customerCode:'SYN-RFQ',salesName:'合成业务员',serviceName:'',salesMemberIds:[actors.sales.memberId],quoteMemberIds:[actors.sales.memberId],active:true})).item;
 await api('workspace/customer-quote-access-update',{expectedPolicySha256:null,memberIds:[actors.sales.memberId],aliasesByMember:{},customerMemberIds:{[account.id]:[actors.sales.memberId]},token:crypto.randomUUID()});
 await api('workspace/ie-quote-policy',{version:0,engineerMemberId:actors.engineer.memberId,reviewerMemberId:actors.reviewer.memberId,finalApproverMemberId:adminMember.id,token:crypto.randomUUID()});
 await api('workspace/ie-material-names-import',{version:0,token:crypto.randomUUID(),catalog:{
  sourceFilename:'synthetic-parts.xlsx',sourceSha256:'a'.repeat(64),
  entries:['合成圈料色','合成钉色'].map((name,index)=>({id:String(index+1),code:'SYN-'+index,name,sourceSheet:'Synthetic',sourceRow:index+2}))
 }});
 const legacy=(await api('workspace/process-save',{type:'rfq',customerId:account.id,title:'Synthetic legacy RFQ record',token:crypto.randomUUID()})).record;
 assert(legacy?.id);
 const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});
 const sales=await loginPage('rfq_sales');await sales.goto(origin+'/process-workspace?tab=rfq');
 await sales.getByRole('button',{name:'新增报价需求',exact:true}).click();
 await sales.getByLabel('需求名称',{exact:true}).fill('合成眼镜报价需求');
 await sales.getByLabel('关联客户',{exact:true}).selectOption(account.id);
 await sales.getByLabel('报价截止日',{exact:true}).fill('2027-01-31');
 const sourceText='测试环境，不含正式业务数据。\n客户原文：请核算合成钛架及电镀，不含包装。\n量产交期与模具费用请单列。';
 await sales.getByLabel('客户需求原文',{exact:true}).fill(sourceText);
 await sales.getByLabel('款号 · 第 1 行',{exact:true}).fill('SYN-RFQ-FRAME');
 await sales.getByLabel('数量 · 第 1 行',{exact:true}).fill('300');
 let saved=await postResponse(sales,'quote-request-save',()=>sales.getByRole('button',{name:'保存草稿',exact:true}).click());
 let record=saved.request;assert.equal(record.requirementText,sourceText);assert.equal(record.lines[0].model,'SYN-RFQ-FRAME');assert.equal(record.lines[0].quantity,300);
 const sourceBytes=Buffer.from('Synthetic quotation attachment. Test environment only.\nModel SYN-RFQ-FRAME; quantity 300.\n');
 saved=await postResponse(sales,'quote-request-upload',()=>sales.getByLabel('报价需求附件',{exact:true}).setInputFiles({name:'synthetic-rfq-requirements.txt',mimeType:'text/plain',buffer:sourceBytes}));record=saved.request;assert.equal(record.attachments.length,1);
 const originalVersion=record.version;
 saved=await postResponse(sales,'quote-request-submit',()=>sales.getByRole('button',{name:'发送给 IE 工程师',exact:true}).click());record=saved.request;assert.equal(record.status,'submitted');assert(record.version>originalVersion);
 await sales.screenshot({path:path.join(root,'01-business-submitted.png'),fullPage:true});
 pass('业务在需求表填写款号、数量、原文并上传 TXT 原件后提交给已绑定 IE 工程师。');
 assert.equal((await api('workspace/quote-request-data?mine=1',undefined,sessions.other)).requests.length,0);
 const denied=await request('workspace/quote-request-detail?id='+encodeURIComponent(record.id),undefined,sessions.other);assert.equal(denied.status,403);
 const engineer=await loginPage('rfq_engineer');
 const todo=engineer.getByRole('region',{name:'报价需求待办'});await todo.getByText(record.title,{exact:true}).waitFor();
 await todo.getByText('1 行 · 1 个附件',{exact:true}).waitFor();
 await engineer.screenshot({path:path.join(root,'02-ie-personal-todo.png'),fullPage:true});
 pass('工程师真实登录后落在我的待办并看见需求；无关工程账号没有任务和详情权限。');
 await checkWorkbenchEntry(engineer);
 await engineer.goto(origin+'/personal-tasks');
 await todo.getByRole('button',{name:'查看需求',exact:true}).click();
 await engineer.getByLabel('客户需求原文',{exact:true}).waitFor();assert.equal(await engineer.getByLabel('客户需求原文',{exact:true}).inputValue(),sourceText);
 const download=engineer.waitForEvent('download');await engineer.getByRole('link',{name:/synthetic-rfq-requirements\.txt/}).click();const downloaded=await download,filename=path.join(root,'downloaded-source.txt');await downloaded.saveAs(filename);assert.deepEqual(await fs.readFile(filename),sourceBytes);
 const started=await openDesk(engineer,async()=>{
  saved=await postResponse(engineer,'quote-request-start',()=>engineer.getByRole('button',{name:'开始报价',exact:true}).click());
 });
 record=saved.request;assert(record.ieQuoteId);assert.equal(record.status,'quoting');
 await checkDraft(started,record);
 const detail=(await api('workspace/ie-quote?id='+encodeURIComponent(record.ieQuoteId),undefined,sessions.engineer)).quote;assert.equal(detail.customerAccountId,account.id);assert.equal(detail.lines[0].model,'SYN-RFQ-FRAME');assert.equal(detail.lines[0].quantityMin,300);
 await started.screenshot({path:path.join(root,'03-engineering-quote.png'),fullPage:true});
 pass('工程师从待办查看需求和附件原件，开始报价后进入带出客户、款号、数量的工程报价草稿。');
 await checkWorkbenchTheme(started);
 await started.close();
 const oldLink='/ie-quotes?'+new URLSearchParams({recordId:record.ieQuoteId,customerId:account.id});
 const restored=await loginPage('rfq_engineer',oldLink);
 await checkDraft(restored,record);
 await restored.reload();
 await checkDraft(restored,record);
 await restored.context().close();
 const deniedDesk=await loginPage('rfq_other',oldLink);
 await deniedDesk.getByText('当前账号无权进入工程部报价工作台。',{exact:true}).waitFor();
 assert.equal(await deniedDesk.locator('.ieq-workspace,.ie-desk').count(),0);
 await deniedDesk.context().close();
 pass('登录和刷新恢复旧工程单链接，未授权成员不能进入独立页。');
 await engineer.goto(origin+'/personal-tasks');
 const continued=await openDesk(engineer,()=>todo.getByRole('button',{name:'继续报价',exact:true}).click());
 await checkDraft(continued,record);
 await continued.close();
 const draftCard=engineer.getByRole('region',{name:'IE 工程报价待办'}).getByRole('button',{name:/SYN-RFQ-FRAME/});
 const review=await openDesk(engineer,()=>draftCard.click());
 await checkDraft(review,record);
 pass('报价需求待办显示行数和附件数，开始后可继续报价，IE 待办卡片定位到同一份草稿。');
 await checkWorkbenchPricing(review,detail);
 const repeated=await api('workspace/quote-request-start',{id:record.id,version:record.version,token:crypto.randomUUID()},sessions.engineer);assert.equal(repeated.request.ieQuoteId,record.ieQuoteId);
 const quotes=(await api('workspace/ie-quotes',undefined,sessions.engineer)).quotes;assert.equal(quotes.length,1);
 const finalRecord=(await api('workspace/quote-request-detail?id='+encodeURIComponent(record.id),undefined,sessions.sales)).request;assert.equal(finalRecord.ieQuoteId,record.ieQuoteId);assert.equal(finalRecord.requirementText,sourceText);assert.equal(finalRecord.attachments.length,1);
 const original=(await api('workspace/process-data?type=rfq')).records.find(row=>row.id===legacy.id);assert.equal(original.version,legacy.version);assert.equal(original.title,legacy.title);
 await sales.getByRole('button',{name:'原询价评估记录',exact:true}).click();await sales.locator('.process-list').getByText(legacy.title,{exact:true}).waitFor();
 assert.deepEqual(errors,[]);pass('重复开始不重复建报价，业务端关联同一报价，原需求附件和旧询价评估记录保持完整，页面无运行错误。');
 const result={environment:'测试环境，不含正式业务数据',passed:checks.length,checks,root,port,at:new Date().toISOString()};await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({passed:checks.length,root}));
}catch(error){
 for(const [index,context] of (browser?.contexts()||[]).entries()){const page=context.pages()[0];if(page){await page.screenshot({path:path.join(root,`failure-${index}.png`),fullPage:true}).catch(()=>{});await fs.writeFile(path.join(root,`failure-${index}.txt`),await page.locator('body').innerText().catch(()=>''));}}
 await fs.writeFile(path.join(root,'server.log'),logs);console.error('Synthetic evidence: '+root);throw error;
}finally{await browser?.close();if(server&&server.exitCode===null){server.kill();await new Promise(resolve=>{server.once('exit',resolve);setTimeout(resolve,3000).unref();});}}
