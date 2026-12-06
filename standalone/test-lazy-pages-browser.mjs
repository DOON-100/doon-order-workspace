// Real browser checks against an isolated build, temporary database and test port.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/loading-after');
const root=path.resolve('test-output');
const dir=await fs.mkdtemp(path.join(root,'lazy-pages-'));
const origin='http://127.0.0.1:18795';
const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^DOON_|^SMTP_|^IE_MAIL_/i.test(key))),DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:'18795',DOON_NO_AUTO_BACKUP:'1',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_STUDIO_SCHEDULES_ENABLED:'0'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
const password=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});
const stopped=new Promise(resolve=>server.once('exit',resolve));
server.stdout.resume();server.stderr.resume();
let browser;
async function auth(action,body,cookie=''){
 const response=await fetch(origin+'/api/auth/'+action,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
 assert.equal(response.status,200,action);
 return response.headers.get('set-cookie')?.split(';')[0]||cookie;
}
function records(){const db=new DatabaseSync(path.join(dir,'workspace.sqlite'),{readOnly:true});try{const digest=createHash('sha256');for(const row of db.prepare("SELECT id,kind,data FROM records WHERE kind NOT IN ('auth_event') ORDER BY id").iterate()){digest.update(row.id);digest.update('\0');digest.update(row.kind);digest.update('\0');digest.update(row.data);digest.update('\n');}return digest.digest('hex');}finally{db.close();}}
try{
 for(let i=0;i<100;i++){try{if((await fetch(origin+'/health')).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
 const signed=await auth('login',{username:'admin',password});
 const cookie=await auth('password',{currentPassword:password,password:'Synthetic-Lazy-Pages-2026!'},signed);
 const member=(await fetch(origin+'/api/workspace/data',{headers:{Cookie:cookie}}).then(r=>r.json())).me;
 // A non-empty ledger catches accidental full-data downloads on the default page.
 const db=new DatabaseSync(path.join(dir,'workspace.sqlite'));
 try{
  const insert=db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)');
  db.exec('BEGIN');
  for(let i=0;i<1000;i++){
   const order={id:'synthetic-lazy-order-'+i,kind:'order',version:1,orderNo:'SYN-LAZY-'+i,customer:'合成加载客户',customerPO:'SYN-PO',drawing:'SYN-DRAWING',color:'C1',lens:'白片',quantity:100,ownerUsername:'admin',requestedDate:'',plannedDate:'',promisedDate:'',promiseConfirmed:false,notes:'合成首屏性能测试记录',extra:{}};
   insert.run(order.id,order.kind,JSON.stringify(order));
  }
  const customer={id:'synthetic-lazy-customer',kind:'customer_account',version:1,customer:'合成加载客户',customerCode:'SYN-LAZY',active:true,salesName:member.name,serviceName:member.name,salesMemberIds:[member.id],serviceMemberIds:[member.id]};
  insert.run(customer.id,customer.kind,JSON.stringify(customer));
  for(let i=0;i<60;i++){
   const project={id:'synthetic-lazy-project-'+i,kind:'customer_project',version:1,customerId:customer.id,code:'SYN-PROJECT-'+i,title:'合成首屏项目 '+i,description:'仅用于隔离性能回归',teamId:'',salesMemberId:member.id,serviceMemberId:member.id,serviceMemberIds:[member.id],dueDate:'',status:'active',createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z'};
   insert.run(project.id,project.kind,JSON.stringify(project));
  }
  const auditCount=Number(process.env.DOON_LAZY_AUDIT_ROWS||0);
  assert(Number.isInteger(auditCount)&&auditCount>=0&&auditCount<=30000);
  const note='x'.repeat(2300);
  for(let i=0;i<auditCount;i++){
   const audit={id:'synthetic-lazy-audit-'+i,kind:'audit',lineId:'synthetic-lazy-order-'+i%1000,targetId:'synthetic-lazy-order-'+i%1000,action:'合成性能记录',before:{kind:'order',note},after:{kind:'order',note},createdAt:'2026-12-01T00:00:00Z'};
   insert.run(audit.id,audit.kind,JSON.stringify(audit));
  }
  const orderAudit={id:'synthetic-lazy-order-audit',kind:'audit',lineId:'synthetic-lazy-order-0',targetId:'synthetic-lazy-order-0',action:'合成订单修改凭证',before:{kind:'order',notes:'旧值'},after:{kind:'order',notes:'新值'}};
  insert.run(orderAudit.id,orderAudit.kind,JSON.stringify(orderAudit));
  db.exec("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'; COMMIT");
 }finally{db.close();}
 const pw=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await pw.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});
 let context=await browser.newContext({viewport:{width:1500,height:1000}});
 let page=await context.newPage();const errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>requests.push(new URL(request.url()).pathname));
 page.setDefaultTimeout(20000);
 await page.goto(origin+'/customer-projects');
 await page.getByRole('button',{name:'登录',exact:true}).waitFor();
 await page.waitForLoadState('networkidle');
 const loginScripts=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.js')).map(r=>new URL(r.name).pathname));
 if(!process.env.DOON_LAZY_BASELINE)assert(!loginScripts.some(url=>/\/workspace-[\w-]{8}\.js$|account-panels-|supplier-portal-/.test(url)),'Login must not download business or account panels: '+loginScripts.join(', '));
 await context.close();
 context=await browser.newContext({viewport:{width:1500,height:1000}});
 const at=cookie.indexOf('=');
 await context.addCookies([{name:cookie.slice(0,at),value:cookie.slice(at+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
 const coldOrderPage=await context.newPage();
 const coldOrderStarted=performance.now();
 await coldOrderPage.goto(origin+'/orders');
 await coldOrderPage.getByRole('button',{name:/^SYN-LAZY-0\s/}).first().waitFor();
 const coldOrderReadyMs=Math.round(performance.now()-coldOrderStarted);
 await context.close();
 context=await browser.newContext({viewport:{width:1500,height:1000}});
 await context.addCookies([{name:cookie.slice(0,at),value:cookie.slice(at+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
 page=await context.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>requests.push(new URL(request.url()).pathname));
 requests.length=0;
 const started=performance.now();
 await page.goto(origin+'/customer-projects');
 await page.getByRole('heading',{name:'项目清单',exact:true}).waitFor();
 await page.getByText('合成首屏项目 0',{exact:true}).first().waitFor();
 const firstPageReadyMs=Math.round(performance.now()-started);
 await page.waitForLoadState('networkidle');
 const firstRequests=[...requests];
 const resources=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.js')).map(r=>({url:new URL(r.name).pathname,bytes:r.decodedBodySize,transferBytes:r.encodedBodySize})));
 if(!process.env.DOON_LAZY_BASELINE){
  for(const module of ['account-panels','service-workspace-panel','ie-quote-panel','ar-redesign-preview-panel','supplier-portal'])assert(!firstRequests.some(url=>url.includes('/assets/'+module+'-')),module+' loaded before being opened');
  assert(!firstRequests.some(url=>/\/(ar-order-pi-data|service-data|ie-quotes|unified-communication-data)(?:$|\?)/.test(url)),'Unopened pages must not issue list requests');
  assert(!firstRequests.includes('/api/workspace/project-finance-data'),'Project list must not read hidden finance data');
 }
 const before=records();
 await page.locator('[data-nav-id="personal-tasks"]').click();
 await page.getByRole('heading',{name:'我的项目跟进与审核',exact:true}).waitFor();
 await page.waitForLoadState('networkidle');
 await page.goBack();
 await page.getByRole('heading',{name:'项目清单',exact:true}).waitFor();
 await page.waitForLoadState('networkidle');
 await page.goto(origin+'/orders');
 const orderLink=page.getByRole('button',{name:/^SYN-LAZY-0\s/}).first();
 await orderLink.click();
 await page.getByRole('dialog').getByRole('heading',{name:/SYN-LAZY-0/}).waitFor();
 if(!process.env.DOON_LAZY_BASELINE){
  assert(!requests.includes('/api/workspace/order-history'),'The order list and default detail tab must not read history');
  await page.getByRole('dialog').getByRole('tab',{name:'修改历史',exact:true}).click();
  await page.getByRole('dialog').getByText('合成订单修改凭证',{exact:true}).waitFor();
  assert(requests.includes('/api/workspace/order-history'),'The visible history tab must request only the authorized order history');
 }
 await page.keyboard.press('Escape');
 await page.getByRole('dialog').waitFor({state:'hidden'});
 assert.deepEqual(records(),before,'Page navigation must preserve all business records');
 const timings=[{page:'orders-cold',readyMs:coldOrderReadyMs},{page:'customer-projects',readyMs:firstPageReadyMs}];
 for(const route of ['root','personal-tasks','customer-projects','orders','personal-tasks']){
  const cold=await browser.newContext({viewport:{width:1500,height:1000}});
  await cold.addCookies([{name:cookie.slice(0,at),value:cookie.slice(at+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
  const tab=await cold.newPage();tab.on('pageerror',error=>errors.push(error.message));
  const apiReads=[];tab.on('request',request=>{if(request.url().includes('/api/workspace/'))apiReads.push(new URL(request.url()).pathname+new URL(request.url()).search);});
  const start=performance.now();await tab.goto(origin+(route==='root'?'/':'/'+route));
  if(route==='orders')await tab.getByRole('button',{name:/^SYN-LAZY-0\s/}).first().waitFor();
  else if(route==='customer-projects')await tab.getByText('合成首屏项目 0',{exact:true}).first().waitFor();
  else {
   await tab.getByRole('heading',{name:'我的项目跟进与审核',exact:true}).waitFor();
   await tab.getByText('当前筛选没有轮到我处理的项目行动或客户跟进。',{exact:true}).waitFor();
  }
  if(['root','personal-tasks'].includes(route)&&!process.env.DOON_LAZY_BASELINE){
   assert(apiReads.includes('/api/workspace/data?scope=navigation'),'Default page must use the lightweight navigation response');
   assert(!apiReads.includes('/api/workspace/data'),'Default page must not read the full order ledger');
  }
  timings.push({page:route,readyMs:Math.round(performance.now()-start)});
  await cold.close();
 }
 if(!process.env.DOON_LAZY_BASELINE){
  for(const timing of timings)assert(timing.readyMs<2000,JSON.stringify(timing)+' exceeded the 2s first-screen budget (local isolated synthetic test)');
  const headers={Cookie:cookie};
  const full=await fetch(origin+'/api/workspace/data',{headers}).then(r=>r.json());
  const list=await fetch(origin+'/api/workspace/data?includeAudit=0',{headers}).then(r=>r.json());
  const small=await fetch(origin+'/api/workspace/data?scope=navigation',{headers}).then(r=>r.json());
  assert.deepEqual(small.me,full.me);assert.deepEqual(small.arModuleAccess,full.arModuleAccess);assert.equal(small.revision,full.revision);
  assert.equal(full.orders.length,1000,'The original full-data endpoint must retain the complete authorized ledger');
  assert.deepEqual(list.orders,full.orders);assert.deepEqual(list.audits,[]);
  for(const key of ['orders','reports','comments','attachments','imports','audits','exports','receipts'])assert.deepEqual(small[key],[],'Navigation response must omit hidden '+key);
 }
 assert.deepEqual(errors,[],'Lazy panels must not throw browser errors');
 const report={baseline:!!process.env.DOON_LAZY_BASELINE,firstPageReadyMs,timings,loginScripts:loginScripts.length,firstPageScripts:resources.length,firstPageJsBytes:resources.reduce((n,r)=>n+r.bytes,0),firstPageJsTransferBytes:resources.reduce((n,r)=>n+r.transferBytes,0),firstPageApiRequests:firstRequests.filter(url=>url.startsWith('/api/')),resources};
 await fs.writeFile(path.join(dist,'lazy-pages-result.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({...report,resources:undefined}));
 console.log('PASS login and unopened panels stay unloaded; actual navigation and browser back work without changing business records');
}finally{
 await browser?.close();server.kill();await stopped;
 if(path.dirname(dir)!==root||!path.basename(dir).startsWith('lazy-pages-'))throw new Error('Unsafe test cleanup');
 await fs.rm(dir,{recursive:true,force:true});
}
