import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {testHttpPort} from './test-http-port.mjs';
const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/ar-phase1-build');
const dir=await fs.mkdtemp(path.resolve('test-output/ar-auth-browser-'));
const shots=path.resolve('test-output/ar-group-screenshots');await fs.mkdir(shots,{recursive:true});
const port=await testHttpPort(),origin='http://127.0.0.1:'+port;
const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^DOON_|^SMTP_|^IE_MAIL_/i.test(key))),DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SALES_WRITE_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_STUDIO_SCHEDULES_ENABLED:'0'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
const initial=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});
const stopped=new Promise(resolve=>server.once('exit',resolve));let logs='',browser;
server.stdout.on('data',()=>{});server.stderr.on('data',b=>logs+=b);
const checks=[],pass=name=>{checks.push(name);console.log('PASS '+name);};
async function request(action,cookie,body){return fetch(origin+'/api/'+action,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});}
async function ok(action,cookie,body){const res=await request(action,cookie,body),data=await res.json();assert.equal(res.status,200,action+' '+JSON.stringify(data));return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]||cookie};}
async function login(username,password){let r=await ok('auth/login','',{username,password});r=await ok('auth/password',r.cookie,{currentPassword:password,password:'Synthetic-AR-Personal-2026!'});return {cookie:r.cookie,member:(await ok('workspace/data',r.cookie)).data.me};}
function mutate(fn){const db=new DatabaseSync(path.join(dir,'workspace.sqlite'));try{db.exec('BEGIN IMMEDIATE');fn(db);db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'").run();db.exec('COMMIT');}finally{db.close();}}
const put=(db,r)=>db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(r.id,r.kind,JSON.stringify(r));
function snapshot(){const db=new DatabaseSync(path.join(dir,'workspace.sqlite'),{readOnly:true});try{return db.prepare('SELECT id,kind,data FROM records ORDER BY id').all();}finally{db.close();}}
try{
 for(let i=0;i<80;i++){try{if((await fetch(origin+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 const admin=await login('admin',initial),users={admin};
 for(const [username,name,role] of [['ivy','合成 Ivy','finance'],['it_admin','合成专用管理员','admin'],['ar_team_a','合成一组客服','admin'],['ar_team_b','合成二组客服','admin'],['ar_pending','合成待授权账号','admin']]){
  await ok('auth/accounts',admin.cookie,{username,name,role,password:'Synthetic-AR-Initial-2026!',customers:[]});users[username]=await login(username,'Synthetic-AR-Initial-2026!');
 }
 const customer=(id,name,owner)=>({id,kind:'customer_account',customer:name,customerCode:id,active:true,version:1,salesMemberIds:[users.admin.member.id],serviceMemberIds:[owner.id]});
 const team=(id,name,customerId,memberId)=>({id,kind:'customer_project_team',name,active:true,version:1,customerIds:[customerId],leaderIds:[],salesMemberIds:[],serviceMemberIds:[memberId]});
 const groupA=team('syn-team-a','合成一组','SYN-AR-A',users.ar_team_a.member.id),groupB=team('syn-team-b','合成二组','SYN-AR-B',users.ar_team_b.member.id);
 const receivable=(id,customerId,teamId,title,amountCents)=>({id,kind:'service_record',type:'receivable',customerId,teamId,title,orderId:'',ownerId:'',status:'open',version:1,dueDate:'2026-12-01',details:{invoiceNo:id,currency:'USD',amountCents,terms:'合成条款'},createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z'});
 const original={id:'syn-preserved',kind:'ar_legacy_pending',title:'合成原始资料',amountCents:700,sourceCells:{A1:'SYNTHETIC'},version:1};
 mutate(db=>{for(const r of [customer('SYN-AR-A','合成客户甲',users.ar_team_a.member),customer('SYN-AR-B','合成客户乙',users.ar_team_b.member),groupA,groupB,receivable('SYN-PI-A','SYN-AR-A',groupA.id,'合成一组预收款 PI',300000),receivable('SYN-PI-B','SYN-AR-B',groupB.id,'合成二组出货应收 PI',700000),original,{id:'syn-old-grant',kind:'ar_access_grant',memberId:users.ar_pending.member.id,scopeType:'company',capabilities:['read','export'],readOnly:true,active:true}])put(db,r);});
 await ok('workspace/project-receipt-verify',users.ivy.cookie,{token:crypto.randomUUID(),customerId:'SYN-AR-A',amount:'100.00',currency:'USD',date:'2026-12-01',reference:'SYNTHETIC-IVY-BANK',account:'SYNTHETIC-ACCOUNT',payer:'合成付款人',note:'合成到账，仅验证权限',noticeIds:[]});
 const project=(id,customerId,teamId,owner)=>({id,kind:'customer_project',customerId,teamId,salesMemberId:users.admin.member.id,serviceMemberIds:[owner],status:'active',title:id,version:1});
 const ownProject=project('SYN-PROJECT-A','SYN-AR-A',groupA.id,users.ar_team_a.member.id),foreignProject=project('SYN-PROJECT-B-SHARED','SYN-AR-A',groupB.id,users.ar_team_b.member.id);
 const foreignCharge={id:'SYN-CHARGE-B-SHARED',kind:'project_charge',customerId:'SYN-AR-A',projectId:foreignProject.id,title:'合成共享客户二组费用',status:'draft',currency:'USD',amountCents:12300,prepayCents:0,version:1,plan:[]};
 const foreignDocument={id:'SYN-DOC-B-SHARED',kind:'project_billing_document',customerId:'SYN-AR-A',projectId:foreignProject.id,documentType:'CI',status:'draft',version:1,chargeIds:[foreignCharge.id],lines:[]};
 mutate(db=>{put(db,{...groupB,customerIds:['SYN-AR-B','SYN-AR-A']});for(const r of [ownProject,foreignProject,foreignCharge,foreignDocument])put(db,r);});
 const ownDoc=(await ok('workspace/project-document-save',users.ar_team_a.cookie,{token:crypto.randomUUID(),customerId:'SYN-AR-A',projectId:ownProject.id,documentType:'PI',documentNo:'SYN-PI-OWN-DRAFT',manualTitle:'合成一组草稿',manualAmount:'10.00',chargeIds:[],adjustmentIds:[],currency:'USD'})).data.record;
 assert.equal((await request('workspace/ar-document-review',users.ar_team_a.cookie,{token:crypto.randomUUID(),sourceKind:'project_billing_document',sourceId:ownDoc.id,expectedVersion:ownDoc.version,teamId:groupA.id,paymentTermId:'SYN-TERM',category:'bulk'})).status,403);
 const before=snapshot();
 for(const who of ['admin','it_admin','ivy']){
  const scope=(await ok('workspace/data',users[who].cookie)).data.arModuleAccess;assert.equal(scope.admin,true);
  const ar=(await ok('workspace/ar-workspace-data',users[who].cookie)).data;assert.equal(ar.receivables.filter(r=>r.sourceKind==='service_record').length,2);assert.equal(ar.scope.canConfigure,true);
  const projectFinance=(await ok('workspace/project-finance-data',users[who].cookie)).data;assert.equal(projectFinance.grantCustomers.length,2);
  const receipts=(await ok('workspace/receipt-ledger-data',users[who].cookie)).data;assert.equal(receipts.canWrite,true);assert.equal(receipts.canConfirm,true);
  const terms=(await ok('workspace/payment-terms-data',users[who].cookie)).data;assert.equal(terms.capabilities.configure,true);assert.equal(terms.capabilities.authorize,true);
 }
 pass('Ivy uses a finance system role yet has the same AR management/confirmation capabilities as admin');
 for(const [who,visible,hidden] of [['ar_team_a','SYN-PI-A','SYN-PI-B'],['ar_team_b','SYN-PI-B','SYN-PI-A']]){
  const workspace=(await ok('workspace/data',users[who].cookie)).data;assert.equal(workspace.me.role,'admin');assert.equal(workspace.arModuleAccess.admin,false);
  const feed=(await ok('workspace/ar-workspace-data',users[who].cookie)).data;assert.equal(feed.receivables.filter(r=>r.sourceKind==='service_record').length,1);assert(feed.receivables.some(r=>r.sourceId===visible));assert(!JSON.stringify(feed).includes(hidden));assert.equal(feed.scope.canConfigure,false);
  assert.equal((await request('workspace/ar-workspace-data?teamId='+ (who==='ar_team_a'?groupB.id:groupA.id),users[who].cookie)).status,403);
  assert.equal((await request('workspace/payment-proof-file?id=unknown',users[who].cookie)).status,403);
 }
 const finance=(await ok('workspace/project-finance-data',users.ar_team_a.cookie)).data;assert(finance.projects.some(p=>p.id===ownProject.id));assert(!JSON.stringify(finance).includes(foreignCharge.id));assert(!JSON.stringify(finance).includes(foreignProject.id));assert.equal(finance.grantCustomers.length,0);
 for(const action of ['project-finance-data?projectId='+foreignProject.id,'project-finance-history?id='+foreignCharge.id,'project-document-print?id='+foreignDocument.id])assert.equal((await request('workspace/'+action,users.ar_team_a.cookie)).status,403,action);
 const terms=(await ok('workspace/payment-terms-data',users.ar_team_a.cookie)).data;assert.equal(terms.capabilities.create,true);assert.equal(terms.capabilities.configure,false);
 const financialService=(await ok('workspace/service-data?arOnly=1',users.ar_team_a.cookie)).data;assert.deepEqual(financialService.customers.map(c=>c.id),['SYN-AR-A']);assert(financialService.teams.every(t=>t.id===groupA.id));
 const business=(await ok('workspace/handoff-business-data?arOnly=1',users.ar_team_a.cookie)).data;assert(business.customers.every(c=>c.id==='SYN-AR-A'));assert(business.projects.every(p=>p.id!==foreignProject.id));
 const originalBusiness=(await ok('workspace/handoff-business-data',users.ar_team_a.cookie)).data;assert.equal(originalBusiness.customers.length,2);const originalService=(await ok('workspace/service-data',users.ar_team_a.cookie)).data;assert.equal(originalService.customers.length,2);
 assert.equal((await ok('workspace/data',users.ar_pending.cookie)).data.me.role,'admin');assert.equal((await ok('workspace/service-data',users.ar_pending.cookie)).data.customers.length,2);
 pass('system-admin roster staff remain group-scoped in AR, including shared-customer sources, history, printing, selectors and PI draft writes; unrelated CRM retains original admin access');
 for(const action of ['ar-workspace-data','ar-master-data','ar-invoice-data','ar-cli-contract','payment-terms-data','receipt-ledger-data','payment-proof-inbox','payment-proof-file?id=unknown','collection-data','collection-file?id=unknown','project-finance-data'])assert.equal((await request('workspace/'+action,users.ar_pending.cookie)).status,403,action);
 for(const action of ['ar-access-grant-save','payment-proof-upload','receipt-ledger-confirm','collection-allocation-confirm','project-charge-save'])assert.equal((await request('workspace/'+action,users.ar_pending.cookie,{})).status,403,action);
 assert.equal((await ok('workspace/data',users.ar_pending.cookie)).data.arModuleAccess.allowed,false);
 assert.deepEqual(snapshot(),before);pass('off-roster users remain pending despite old company grants; read/write/download denials leave records unchanged');
 const pw=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await pw.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});
 const errors=[];
 async function pageFor(who){const c=await browser.newContext({viewport:{width:1536,height:1050}}),cookie=users[who].cookie,split=cookie.indexOf('=');await c.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin,httpOnly:true,sameSite:'Strict'}]);const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));return p;}
 const pendingPage=await pageFor('ar_pending');await pendingPage.goto(origin+'/ar-workspace');await pendingPage.getByRole('heading',{name:'待授权',exact:true}).waitFor();assert.equal(await pendingPage.getByRole('button',{name:'客户对账与核销',exact:true}).count(),0);assert.equal(await pendingPage.getByRole('button',{name:'PI 台账与开单',exact:true}).count(),0);assert.equal(await pendingPage.getByRole('button',{name:'上传附件',exact:true}).count(),0);await pendingPage.waitForLoadState('networkidle');await pendingPage.screenshot({path:path.join(shots,'pending.png'),fullPage:true});
 async function checkReceivables(who,company,screenshot){
  const page=await pageFor(who);
  const feed=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/workspace/ar-workspace-data');
  await page.goto(origin+'/ar-workspace');
  await page.getByRole('button',{name:'客户对账与核销',exact:true}).click();
  const balances=page.getByRole('region',{name:'统一余额与历史凭据',exact:true});
  const view=customer=>balances.getByRole('row').filter({hasText:customer});
  await view('合成客户甲').first().waitFor();
  if(company)await view('合成客户乙').first().waitFor();
  else assert.equal(await view('合成客户乙').count(),0);
  const rows=(await (await feed).json()).receivables.filter(row=>row.sourceKind==='service_record');
  const expected=[['合成客户甲','SYN-PI-A','合成一组预收款 PI','合成一组']];
  if(company)expected.push(['合成客户乙','SYN-PI-B','合成二组出货应收 PI','合成二组']);
  assert.deepEqual(rows.map(r=>r.title).sort(),expected.map(r=>r[2]).sort());
  for(const [customer,id,,team] of expected){
   await view(customer).filter({hasText:team}).getByRole('button',{name:customer,exact:true}).click();
   const detail=page.getByRole('dialog',{name:'客户余额详情',exact:true});
   await detail.getByText('service_record · '+id,{exact:false}).waitFor();
   await detail.getByRole('button',{name:id+' · 查看详情',exact:true}).click();
   await detail.getByText(id,{exact:true}).waitFor();
   await detail.getByRole('button',{name:'关闭项目窗口',exact:true}).click();
   await detail.waitFor({state:'hidden'});
  }
  await page.waitForLoadState('networkidle');
  await page.screenshot({path:path.join(shots,screenshot),fullPage:true});
  return page;
 }
 const teamPage=await checkReceivables('ar_team_a',false,'team.png');
 await checkReceivables('ivy',true,'ivy.png');
 pass('browser clicks verify pending, group-only and Ivy company views; three screenshots captured');
 mutate(db=>put(db,{...groupA,salesMemberIds:[],serviceMemberIds:[]}));
 await teamPage.getByRole('button',{name:'刷新共享资料',exact:true}).click();await teamPage.getByRole('heading',{name:'待授权',exact:true}).waitFor();assert.equal(await teamPage.getByText('合成一组预收款 PI',{exact:true}).count(),0);assert.equal(await teamPage.getByRole('region',{name:'统一余额与历史凭据',exact:true}).count(),0);assert.equal((await request('workspace/ar-workspace-data',users.ar_team_a.cookie)).status,403);pass('removing roster membership revokes UI and API access without changing historical ownership');
 assert.deepEqual(errors,[]);const preserved=snapshot().find(r=>r.id===original.id);assert.deepEqual(JSON.parse(preserved.data),original);
 await fs.writeFile(path.join(shots,'result.json'),JSON.stringify({passed:checks.length,checks,scope:'synthetic isolated server; no live credentials or business data',screenshots:['pending.png','team.png','ivy.png']},null,2));
 console.log(JSON.stringify({passed:checks.length,screenshots:shots}));
}finally{
 if(browser)await browser.close();server.kill();await stopped;
 const base=path.resolve('test-output');if(path.dirname(dir)!==base||!path.basename(dir).startsWith('ar-auth-browser-'))throw Error('Unsafe test cleanup path');await fs.rm(dir,{recursive:true,force:true});
 if(logs)await fs.writeFile(path.join(shots,'server-stderr.log'),logs);
}
