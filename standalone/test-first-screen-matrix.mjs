// Measure usable business content in cold browser contexts using a disposable LAN server.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const outputRoot=path.resolve('test-output');
const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/first-screen-build');
const auditCount=Number(process.env.DOON_FIRST_SCREEN_AUDIT_ROWS??26264);
const attempts=Number(process.env.DOON_FIRST_SCREEN_RUNS??1);
assert(Number.isInteger(auditCount)&&auditCount>=0&&auditCount<=40000);
assert(Number.isInteger(attempts)&&attempts>=1&&attempts<=5);
const roleFilter=(process.env.DOON_FIRST_SCREEN_ROLES||'').split(',').filter(Boolean);
const pageFilter=(process.env.DOON_FIRST_SCREEN_PAGES||'').split(',').filter(Boolean);
const reportSuffix=process.env.DOON_FIRST_SCREEN_REPORT_SUFFIX||'';
assert(/^[a-z0-9-]*$/.test(reportSuffix));
const port='18844',origin='http://127.0.0.1:'+port;
const password='Synthetic-First-Screen-2026!';
const nextPassword='Synthetic-Personal-First-Screen-2026!';
const customerId='first-screen-customer',teamId='first-screen-team';
const teamTitle='合成首屏业务组',customerName='合成首屏客户';
const date='2026-12-01T00:00:00.000Z';
const roles=['admin','sales','clerk','pmc','viewer','finance'];
const accounts=new Map();
const excludedEnv=/^(?:DOON_|SMTP_|IE_MAIL_)/i;
await fs.mkdir(outputRoot,{recursive:true});
const dir=await fs.mkdtemp(path.join(outputRoot,'first-screen-matrix-'));
const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!excludedEnv.test(key))),DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:port,DOON_NO_AUTO_BACKUP:'1',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_STUDIO_SCHEDULES_ENABLED:'0'};
let browser,server,stopped,serverError='';

async function api(route,body,cookie=''){
 const response=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Connection:'close',...(body===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json();
 assert.equal(response.status,200,`${route} failed: ${data.error||response.status}`);
 return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]||cookie};
}
async function addRole(role,initial,adminCookie){
 const username=role==='admin'?'admin':'firstscreen_'+role;
 if(role!=='admin')await api('auth/accounts',{username,name:'合成首屏'+role,role,password:initial,customers:[]},adminCookie);
 const login=await api('auth/login',{username,password:initial});
 const changed=await api('auth/password',{currentPassword:initial,password:nextPassword},login.cookie);
 const {data}=await api('workspace/data?scope=navigation',undefined,changed.cookie);
 accounts.set(role,{username,cookie:changed.cookie,member:data.me});
}
function openDb(readOnly=false){return new DatabaseSync(path.join(dir,'workspace.sqlite'),{readOnly});}
function seed(){
 const db=openDb();
 const insert=db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)');
 const put=(kind,id,value)=>insert.run(id,kind,JSON.stringify({kind,id,version:1,createdAt:date,updatedAt:date,...value}));
 const member=(role)=>accounts.get(role).member;
 try{
  db.exec('BEGIN');
  put('customer_account',customerId,{customer:customerName,customerCode:'FIRST-SCREEN',active:true,salesName:member('sales').name,serviceName:member('clerk').name,salesMemberIds:[member('sales').id],serviceMemberIds:[member('clerk').id]});
  put('customer_project_team',teamId,{name:teamTitle,active:true,leaderIds:[member('admin').id],salesMemberIds:[member('sales').id],serviceMemberIds:[member('clerk').id],customerIds:[customerId]});
  const owners=['sales','clerk','viewer','admin'];
  for(let i=0;i<1000;i++){
   const owner=owners[i%owners.length];
   put('order','first-screen-order-'+i,{orderNo:`SCREEN-${String(i).padStart(4,'0')}`,customer:customerName,customerPO:'SYN-PO',drawing:'SYN-DRAWING',color:'C1',lens:'白片',quantity:100,ownerUsername:accounts.get(owner).username,requestedDate:'',plannedDate:'',promisedDate:'',promiseConfirmed:false,notes:'合成首屏性能记录',extra:{}});
  }
  for(let i=0;i<60;i++)put('customer_project','first-screen-project-'+i,{customerId,code:'SCREEN-P-'+i,title:'合成首屏项目 '+i,description:'合成首屏性能记录',teamId,salesMemberId:member('sales').id,serviceMemberId:member('clerk').id,serviceMemberIds:[member('clerk').id],dueDate:'',status:'active'});
  put('customer_project_handover','first-screen-handover',{type:'bulk',title:'合成首屏大货交接',projectId:'first-screen-project-0',customerId,scope:[],orderLinks:[0,1].map(i=>({orderId:'first-screen-order-'+i,quantity:100}))});
  const note='x'.repeat(2300);
  for(let i=0;i<auditCount;i++){
   const lineId='first-screen-order-'+i%1000;
   put('audit','first-screen-audit-'+i,{lineId,targetId:lineId,action:'合成订单变更',before:{kind:'order',note},after:{kind:'order',note}});
  }
  db.exec("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'; COMMIT");
 }finally{db.close();}
}
function bumpRevision(){
 const db=openDb();
 try{db.exec("PRAGMA busy_timeout=2500; UPDATE workspace_revision SET revision=revision+1 WHERE id='main'");}finally{db.close();}
}
function businessDigest(){
 const db=openDb(true),digest=createHash('sha256');
 try{
  for(const row of db.prepare("SELECT id,kind,data FROM records WHERE kind!='auth_event' ORDER BY id").iterate())digest.update(JSON.stringify(row));
  return digest.digest('hex');
 }finally{db.close();}
}

const all=roles,projects=['admin','sales','clerk'],technical=['admin','pmc'],documents=['admin','sales','clerk'];
const personalReady=page=>page.getByText('当前筛选没有轮到我处理的项目行动或客户跟进。',{exact:true});
const orderReady=page=>page.getByRole('button',{name:/^SCREEN-\d{4}\s/}).first();
const cases=[
 {id:'session-restore',label:'首页会话恢复',url:'/',roles:all,ready:personalReady},
 {id:'login',label:'登录至个人待办',url:'/login',roles:['admin','sales'],ready:personalReady,login:true},
 {id:'personal-tasks',label:'个人待办',url:'/personal-tasks',roles:all,ready:personalReady},
 {id:'personal-tasks-nav',label:'项目页跳转至个人待办',url:'/customer-projects',roles:projects,ready:personalReady,navigate:'personal-tasks'},
 {id:'customer-projects',label:'客户项目清单',url:'/customer-projects',roles:projects,ready:page=>page.getByText('合成首屏项目 0',{exact:true}).first()},
 {id:'bulk-handover',label:'大货交接（订单进度入口）',url:'/customer-projects?projectId=first-screen-project-0&tab=orders',roles:projects,ready:page=>page.getByRole('button',{name:'订单进度',exact:true}).first(),orderDetails:true},
 {id:'orders',label:'动态订单总表',url:'/orders',roles:all,ready:orderReady},
 {id:'mine',label:'我的订单',url:'/mine',roles:['sales','clerk','viewer'],ready:orderReady},
 {id:'dashboard',label:'欠数与异常看板',url:'/dashboard',roles:technical,ready:page=>page.getByRole('button',{name:/合成首屏客户.*条明细/}).first()},
 {id:'orders-group',label:'订单总表（切换工作组）',url:'/orders',roles:['viewer'],ready:orderReady,group:true},
 {id:'personal-tasks-group',label:'个人待办（沿用工作组）',url:'/personal-tasks',roles:['viewer'],ready:personalReady,savedGroup:true},
 {id:'engineering-drawings',label:'工程画图',url:'/engineering-drawings',roles:technical,ready:page=>page.getByText('暂无画图需求。',{exact:true})},
 {id:'engineering-sop',label:'工程 SOP',url:'/engineering-drawings?tab=sop',roles:technical,ready:page=>page.getByText('当前分类暂无 SOP 任务。',{exact:true})},
 {id:'customer-quotes',label:'客户报价',url:'/customer-quotes',roles:['admin','clerk'],ready:page=>page.getByText(/^暂无可查看的报价。/)},
 {id:'ie-quotes',label:'工程报价',url:'/ie-quotes',roles:['admin'],ready:page=>page.getByText('暂无符合条件的报价',{exact:true})},
 {id:'customer-price-archive',label:'历史报价档案',url:'/customer-price-archive',roles:['admin','clerk'],ready:page=>page.getByText('SKU 行数',{exact:true})},
 {id:'communications',label:'客户沟通',url:'/communications',roles:documents,ready:page=>page.getByRole('heading',{name:/^沟通记录 · 0$/})},
 {id:'customers',label:'客户清单',url:'/customers',roles:['admin','sales'],ready:page=>page.getByText(customerName,{exact:true}).first()},
 {id:'documents',label:'文本与单据',url:'/documents',roles:['admin','sales'],ready:page=>page.getByText(/^当前没有此类资料。/)},
 {id:'production-shipments',label:'生产出货单',url:'/production-shipments',roles:technical,ready:page=>page.getByText(/^当前没有此类资料。/),requiredRead:'/api/workspace/handoff-business-data'},
 {id:'logistics-waybills',label:'物流与出货',url:'/logistics-waybills',roles:['admin','clerk'],ready:page=>page.getByText(/^当前没有此类资料。/),requiredRead:'/api/workspace/handoff-business-data'},
 {id:'mail',label:'邮箱',url:'/mail',roles:['admin','sales'],ready:page=>page.getByRole('heading',{name:'此文件夹没有记录',exact:true})},
 {id:'whatsapp',label:'WhatsApp',url:'/whatsapp',roles:['admin','sales'],ready:page=>page.getByRole('heading',{name:'此文件夹没有记录',exact:true})},
 {id:'business-rules',label:'业务规则',url:'/business-rules',roles:['admin','sales'],ready:page=>page.getByRole('heading',{name:'暂无当前账号可读取的完整文档',exact:true})},
 {id:'service-followups',label:'客服跟进',url:'/service-followups',roles:['admin','clerk'],ready:page=>page.getByRole('heading',{name:'暂无符合条件的记录',exact:true})},
 {id:'service',label:'客服订单工作台',url:'/service',roles:['admin','clerk'],ready:page=>page.getByRole('button',{name:/^SCREEN-\d{4}$/}).first()},
 {id:'shipment-followups',label:'发运与签收',url:'/shipment-followups',roles:['admin','clerk'],ready:page=>page.getByRole('heading',{name:'暂无符合条件的记录',exact:true})},
 {id:'factory-orders',label:'生产订单',url:'/factory-orders',roles:['admin','sales'],ready:page=>page.getByRole('button',{name:'编辑转换',exact:true}).first(),requiredRead:'/api/workspace/factory-orders',convertOrder:true},
 {id:'kingdee-sales',label:'金蝶销售订单',url:'/kingdee-sales',roles:['admin'],ready:page=>page.getByText(/^当前范围暂无销售原单/)},
 {id:'ar-workspace',label:'应收账款',url:'/ar-workspace',roles:projects,ready:(page,role)=>page.getByText(role==='admin'?'暂无待查账收款记录':'当前币种暂无未结清到期数据',{exact:true}),requiredRead:'/api/workspace/ar-order-pi-data'},
 {id:'payment-terms',label:'付款条件库',url:'/payment-terms',roles:projects,ready:page=>page.getByText('公司标准付款条件库',{exact:true})},
 {id:'pmc',label:'PMC 排期总表',url:'/pmc',roles:technical,ready:page=>page.getByRole('button',{name:/^SCREEN-\d{4}$/}).first()},
 {id:'planning-control',label:'计划分析与协调',url:'/planning-control',roles:technical,ready:page=>page.getByRole('heading',{name:'暂无可见产能窗口',exact:true}),requiredRead:'/api/workspace/planning-control-data'},
 {id:'acetate-materials',label:'板料清单',url:'/acetate-materials',roles:technical,ready:page=>page.getByText(/^尚未导入板料资料/),requiredRead:'/api/workspace/acetate-materials'},
 {id:'reports',label:'报表中心',url:'/reports',roles:['admin','finance'],ready:page=>page.getByText(/^SCREEN-\d{4}$/).first(),verifyReport:true},
 {id:'receiving',label:'供应商收货',url:'/receiving',roles:['admin','pmc'],ready:page=>page.getByText(/^当前范围暂无采购明细。/),requiredRead:'/api/workspace/purchase-data'},
 {id:'settings',label:'系统设置',url:'/settings',roles:['admin'],ready:page=>page.getByText('合成首屏clerk',{exact:true}).first(),requiredRead:'/api/auth/accounts'},
 {id:'losses',label:'部门损耗月报',url:'/losses',roles:technical,ready:page=>page.getByText(/^当前月份暂无已确认记录。/)},
 {id:'completed',label:'完工档案',url:'/completed',roles:technical,ready:page=>page.getByText('归档明细',{exact:true})},
 {id:'imports',label:'上传与更新',url:'/imports',roles:technical,ready:page=>page.getByText('选择需要汇总的工作表',{exact:true})},
 {id:'mes-dashboard',label:'MES 看板',url:'/mes-dashboard',roles:['admin'],ready:page=>page.getByText('尚无成功同步快照',{exact:true}).first()},
];

async function measure(test,role,run){
 const account=accounts.get(role);
 const context=await browser.newContext({viewport:{width:1500,height:1000}});
 const page=await context.newPage();
 page.setDefaultTimeout(6500);
 const cookieAt=account.cookie.indexOf('='),apiReads=[],errors=[],statuses=new WeakMap();
 if(!test.login)await context.addCookies([{name:account.cookie.slice(0,cookieAt),value:account.cookie.slice(cookieAt+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
 if(test.savedGroup)await context.addInitScript(({userId,team})=>sessionStorage.setItem('doon-business-team:'+userId,team),{userId:account.member.userId,team:teamId});
 page.on('response',response=>statuses.set(response.request(),response.status()));
 page.on('requestfinished',request=>{
  const url=new URL(request.url());
  if(!url.pathname.startsWith('/api/'))return;
  const elapsed=request.timing().responseEnd;
  apiReads.push({path:url.pathname+url.search,method:request.method(),ms:Math.round(elapsed),status:statuses.get(request),...(request.headers()['x-workspace-team']?{team:request.headers()['x-workspace-team']}:{})});
 });
 page.on('pageerror',e=>errors.push(e.message));
 const result={page:test.id,label:test.label,role,run};
 const ready=test.ready(page,role);
 const requiredResponse=test.requiredRead?page.waitForResponse(r=>new URL(r.url()).pathname===test.requiredRead,{timeout:10000}).catch(error=>error):null;
 let started;
 try{
  bumpRevision();
  if(test.login){
   await page.goto(origin+test.url,{waitUntil:'domcontentloaded'});
   await page.getByLabel('登录账号').fill(account.username);
   await page.getByLabel('登录密码',{exact:true}).fill(nextPassword);
   started=performance.now();
   await page.getByRole('button',{name:'登录',exact:true}).click();
  }else if(test.navigate){
   await page.goto(origin+test.url,{waitUntil:'domcontentloaded'});
   await page.getByText('合成首屏项目 0',{exact:true}).first().waitFor();
   started=performance.now();
   await page.locator(`[data-nav-id="${test.navigate}"]`).click();
  }else{
   started=performance.now();
   await page.goto(origin+test.url,{waitUntil:'domcontentloaded'});
  }
  await ready.waitFor({state:'visible',timeout:6500});
  if(requiredResponse){
   const response=await requiredResponse;
   if(response instanceof Error)throw response;
   assert.equal(response.status(),200,'Visible state requires a successful business API read');
   await response.finished();
  }
  result.readyMs=Math.round(performance.now()-started);
  if(test.convertOrder){
   await ready.click();
   await page.getByRole('heading',{name:/^SCREEN-\d{4} · SYN-DRAWING · C1$/}).waitFor();
   const section=page.locator('section.panel').filter({has:page.getByPlaceholder('搜索订单、客户、PO、产品类型、图号或色号',{exact:true})});
   const rows=section.locator('tbody tr').filter({has:page.getByRole('button',{name:/^SCREEN-\d{4}$/})});
   assert.equal(await rows.count(),50,'The first factory page should render 50 rows');
   const firstRow=await rows.first().innerText();
   await section.getByRole('button',{name:'下一页',exact:true}).click();
   assert.notEqual(await rows.first().innerText(),firstRow,'Paging must show the next factory orders');
   await section.getByRole('button',{name:'筛选订单 / 客户',exact:true}).click();
   const columnFilter=page.locator('.excel-filter-popover');
   await columnFilter.getByRole('searchbox',{name:'搜索订单 / 客户筛选值',exact:true}).fill('SCREEN-0900');
   await columnFilter.getByRole('button',{name:'仅选搜索结果',exact:true}).click();
   await columnFilter.getByRole('button',{name:'确定',exact:true}).click();
   await rows.filter({has:page.getByRole('button',{name:'SCREEN-0900',exact:true})}).waitFor({state:'visible'});
   assert.equal(await rows.count(),1,'The Excel filter must find records beyond the current page');
  }
  if(test.verifyReport){
   const report=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'客户交期回复表',exact:true})});
   const rows=report.locator('tbody tr').filter({has:page.getByRole('button',{name:/^SCREEN-\d{4}$/})});
   assert.equal(await rows.count(),50,'The report displays only one page');
   const firstRow=await rows.first().innerText();
   await report.getByRole('button',{name:'下一页',exact:true}).click();
   assert.notEqual(await rows.first().innerText(),firstRow,'Report paging must show the next orders');
   const filter=report.getByRole('button',{name:'筛选订单号',exact:true});
   await filter.click();
   const popup=page.locator('.excel-filter-popover');
   await popup.getByRole('searchbox',{name:'搜索订单号筛选值',exact:true}).fill('SCREEN-09');
   await popup.getByRole('button',{name:'仅选搜索结果',exact:true}).click();
   await popup.getByRole('button',{name:'确定',exact:true}).click();
   await rows.first().getByText('SCREEN-0900',{exact:true}).waitFor();
   await filter.click();
   await popup.getByRole('button',{name:/^降序/}).click();
   await rows.first().getByText('SCREEN-0999',{exact:true}).waitFor();
   assert.equal(await rows.count(),50,'Filtered and sorted screen rows remain paginated');
   await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
   assert.equal(await rows.count(),100,'Print must contain all filtered rows across pages');
   assert((await rows.first().innerText()).includes('SCREEN-0999'));
   assert((await rows.last().innerText()).includes('SCREEN-0900'));
   await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
   await rows.nth(50).waitFor({state:'hidden'});
   assert.equal(await rows.count(),50,'Leaving print must restore one page');
   assert(await report.getByRole('button',{name:'导出 Excel',exact:true}).isEnabled());
   await report.getByRole('button',{name:'SCREEN-0999',exact:true}).click();
   await page.getByRole('dialog').getByRole('heading',{name:/^SCREEN-0999/}).waitFor();
  }
  if(test.savedGroup)assert(apiReads.some(r=>r.path==='/api/workspace/data?scope=navigation'&&r.team===teamId),'Restored navigation did not send the saved work group');
  if(test.group){
   const chooser=page.getByRole('combobox',{name:'统一工作组',exact:true});
   await chooser.locator('option').filter({hasText:teamTitle}).waitFor({state:'attached',timeout:6500});
   const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/workspace/data'&&r.request().headers()['x-workspace-team']===teamId,{timeout:6500});
   started=performance.now();
   await chooser.selectOption(teamId);
   assert.equal((await response).status(),200,'Stored work group must still permit current business rows');
   await ready.waitFor({state:'visible',timeout:6500});
   result.readyMs=Math.round(performance.now()-started);
  }
  if(test.orderDetails){
   const openStarted=performance.now();
   await ready.click();
   const heading=page.getByRole('heading',{name:/SCREEN-000[01]/});
   const orderDialog=page.getByRole('dialog').filter({has:heading});
   await orderDialog.waitFor();
   result.detailMs=Math.round(performance.now()-openStarted);
   await page.keyboard.press('Escape');
   await orderDialog.waitFor({state:'hidden'});
   await ready.waitFor({state:'visible'});
   await page.waitForFunction(button=>document.activeElement===button,await ready.elementHandle(),{timeout:1500});
  }
  assert.deepEqual(errors,[]);
  result.status=result.readyMs<2000?'pass':'slow';
 }catch(error){
  result.status='unverified';
  result.error=String(error.message).split('\n')[0];
  if(typeof error.actual==='number'&&typeof error.expected==='number')result.assertion={actual:error.actual,expected:error.expected};
  result.screen=(await page.locator('main').first().innerText({timeout:1000}).catch(()=> '')).replace(/\s+/g,' ').slice(0,360);
 }finally{await context.close();}
 return {...result,apiReads};
}

try{
 execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
 const initial=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1].trim();
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});
 stopped=new Promise(resolve=>server.once('exit',resolve));
 server.stdout.resume();
 server.stderr.on('data',data=>{serverError=(serverError+String(data)).slice(-3000);});
 let healthy=false;
 for(let i=0;i<100&&!healthy;i++){
  assert.equal(server.exitCode,null,serverError||'Server exited before health check');
  healthy=await fetch(origin+'/health',{headers:{Connection:'close'}}).then(r=>r.ok).catch(()=>false);
  if(!healthy)await delay(100);
 }
 assert(healthy,serverError||'Isolated server did not start');
 await addRole('admin',initial,'');
 for(const role of roles.slice(1))await addRole(role,password,accounts.get('admin').cookie);
 seed();
 const before=businessDigest();
 const playwright=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await playwright.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});
 const results=[];
 for(let run=1;run<=attempts;run++)for(const test of cases){
  if(pageFilter.length&&!pageFilter.includes(test.id))continue;
  for(const role of test.roles){
   if(roleFilter.length&&!roleFilter.includes(role))continue;
   const result=await measure(test,role,run);
   results.push(result);
   console.log(JSON.stringify(result));
  }
 }
 assert(results.length,'No benchmark scenarios selected');
 assert.equal(businessDigest(),before,'Read-only browser checks changed business records');
 const report={budgetMs:2000,fixture:{orders:1000,projects:60,audits:auditCount},attempts,results};
 await fs.writeFile(path.join(outputRoot,`first-screen-matrix${reportSuffix?'-'+reportSuffix:''}.json`),JSON.stringify(report,null,2));
 const misses=results.filter(row=>row.status!=='pass');
 console.log(`First screens: ${results.length-misses.length}/${results.length} under 2s, ${results.filter(row=>row.status==='slow').length} slow, ${results.filter(row=>row.status==='unverified').length} unverified`);
 if(misses.length&&process.env.DOON_FIRST_SCREEN_ENFORCE==='1')process.exitCode=1;
}finally{
 await browser?.close();
 if(server){server.kill();await stopped;}
 assert.equal(path.dirname(dir),outputRoot);
 assert(path.basename(dir).startsWith('first-screen-matrix-'));
 await fs.rm(dir,{recursive:true,force:true});
}
