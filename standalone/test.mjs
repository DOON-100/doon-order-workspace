import fs from 'node:fs/promises';
import path from 'node:path';
import {testHttpPort} from './test-http-port.mjs';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {API_VERSION} from './frontend-release.mjs';
const scope=process.env.DOON_NATIVE_TEST_SCOPE||'full',modules=scope==='modules';
assert(modules||scope==='full','DOON_NATIVE_TEST_SCOPE must be modules or full');
if(modules)assert(process.env.DOON_BUILD_DIR,'Specify an isolated DOON_BUILD_DIR');
const start=performance.now(),dist=path.resolve(process.env.DOON_BUILD_DIR||'lan-dist');
const output=path.resolve('test-output');
await fs.mkdir(output,{recursive:true});
assert.equal(await fs.realpath(output),output);
const port=await testHttpPort();
const dir=await fs.mkdtemp(path.join(output,'lan-test-')),origin='http://127.0.0.1:'+port;
const releaseDir=await fs.mkdtemp(path.resolve('test-output/cli-release-test-')),releaseBytes=Buffer.from('synthetic-cli-archive'),releaseFile='doon-cli-0.43.0-aaaaaaaaaaaa-windows-x64.zip',release={format:'doon-cli-update-v1',version:'0.43.0',commit:'a'.repeat(40),file:releaseFile,bytes:releaseBytes.length,sha256:createHash('sha256').update(releaseBytes).digest('hex'),sourceDirty:false};
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_/i.test(name))),DOON_DATA_DIR:dir,DOON_CLI_RELEASE_DIR:releaseDir,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1'};
if(process.env.DOON_FRONTEND_RELEASE_DIR)env.DOON_FRONTEND_RELEASE_DIR=process.env.DOON_FRONTEND_RELEASE_DIR;
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe'});
const text=await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8'),initial=text.match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'ignore',windowsHide:true});const serverDone=new Promise(resolve=>server.once('exit',resolve));
const checks=[];function pass(s){checks.push(s);console.log('PASS '+s);}
let adminCookie='',clerkCookie='';
async function request(route,body,cookie='',extra={}){return fetch(origin+route,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{Origin:origin}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{}),...extra},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});}
async function ok(route,body,cookie){const res=await request(route,body,cookie);const data=await res.json();assert.equal(res.status,200,JSON.stringify(data));return {res,data};}
try{
 let started;
 for(let i=0;i<100&&server.exitCode===null;i++){
  try{started=JSON.parse(await fs.readFile(path.join(dir,'server-status.json'),'utf8'));break;}
  catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
  await new Promise(r=>setTimeout(r,100));
 }
 assert.equal(started?.pid,server.pid,'Isolated HTTP process did not start');
 const health=await ok('/health');assert.equal(health.data.ok,true);
 if(modules)assert.equal(health.data.apiVersion,API_VERSION);
 assert.equal((await request('/api/workspace/data')).status,401);
 assert.equal((await request('/api/workspace/read-version')).status,401);
 assert.equal((await request('/api/workspace/data',undefined,'',{'oai-authenticated-user-id':'spoof','oai-authenticated-user-email':'admin@doon.local'})).status,401);
 assert.equal((await request('/api/auth/login',{username:'admin',password:initial},'',{Origin:'https://evil.example'})).status,403);pass('匿名、伪造身份头及跨站登录均无法进入');
 const login=await ok('/api/auth/login',{username:'admin',password:initial});adminCookie=login.res.headers.get('set-cookie').split(';')[0];assert(login.data.user.mustChange);assert.match(login.res.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);assert.equal((await request('/api/workspace/data',undefined,adminCookie)).status,403);
 const changed=await ok('/api/auth/password',{currentPassword:initial,password:'Test-Only-Admin-2026!'},adminCookie);const old=adminCookie;adminCookie=changed.res.headers.get('set-cookie').split(';')[0];assert.equal((await request('/api/workspace/data',undefined,old)).status,401);pass('首次改密后才可操作，旧会话失效');
 if(!modules){
 await fs.writeFile(path.join(releaseDir,releaseFile),releaseBytes);await fs.writeFile(path.join(releaseDir,'latest.json'),JSON.stringify(release));
 const updateRevision=(await ok('/api/workspace/read-version',undefined,adminCookie)).data.revision;
 assert.equal((await request('/api/cli-update/latest')).status,401);
 const latest=await ok('/api/cli-update/latest',undefined,adminCookie);assert.deepEqual(latest.data,release);
 const archive=await request('/api/cli-update/package',undefined,adminCookie);assert.equal(archive.status,200);assert.deepEqual(Buffer.from(await archive.arrayBuffer()),releaseBytes);
 const history=await ok('/api/cli-update/history',undefined,adminCookie);assert.equal(history.data.events[0].username,'admin');assert.equal(history.data.events[0].event,'download');assert.equal(history.data.events[1].event,'check');assert(!JSON.stringify(history.data.events).includes('Test-Only-Admin-2026!'));
 await fs.writeFile(path.join(releaseDir,releaseFile),'tampered');assert.equal((await request('/api/cli-update/package',undefined,adminCookie)).status,503);
 assert.equal((await ok('/api/cli-update/history',undefined,adminCookie)).data.events.length,2);assert.equal((await ok('/api/workspace/read-version',undefined,adminCookie)).data.revision,updateRevision);pass('CLI更新仅登录员工可下载，账号与版本审计留痕，篡改包拒绝且不记成功下载');
 }
 const version=await ok('/api/workspace/read-version',undefined,adminCookie),read=await ok('/api/workspace/data',undefined,adminCookie);assert.equal(String(version.data.revision),read.res.headers.get('X-Workspace-Revision'));
 assert.equal(read.data.me.role,'admin');
 const document=await request('/'),html=await document.text(),asset=html.match(/src="([^\"]+\.js)"/)[1];assert.equal(document.headers.get('cache-control'),'no-store');
 assert.equal(document.status,200);
 if(modules)assert.equal(document.headers.get('x-doon-api-version'),String(API_VERSION));
 const pagePolicy=new Map((document.headers.get('content-security-policy')||'').split(';').map(rule=>rule.trim().split(/\s+/)).filter(rule=>rule[0]).map(([directive,...sources])=>[directive,sources]));
 assert.deepEqual(pagePolicy.get('frame-src'),["'self'",'blob:'],'Authorized original PDFs use same-origin or fetched blob frames');
 assert.deepEqual(pagePolicy.get('script-src'),["'self'"]);assert.deepEqual(pagePolicy.get('object-src'),["'none'"]);assert.deepEqual(pagePolicy.get('frame-ancestors'),["'none'"]);assert.equal(document.headers.get('x-frame-options'),'DENY');
 pass('页面允许同源及已鉴权原件blob PDF预览，外部框架、脚本来源和被嵌入限制保持');
 const brand=await request('/brand/doon-eyewear-manufacturing.jpg');assert.match(brand.headers.get('cache-control'),/private.*max-age=3600/);await brand.arrayBuffer();
 // 入口拆包后，逐个校验入口和预加载脚本的完整性，按首屏脚本总量检查压缩率。
 const scripts=new Set([asset,...Array.from(html.matchAll(/href="(\/assets\/[^"]+\.js)"/g),match=>match[1])]);
 let plainSize=0,wireSize=0;
 for(const script of scripts){
  const plainAsset=await request(script,undefined,'',{'Accept-Encoding':'identity'}),plainBytes=Buffer.from(await plainAsset.arrayBuffer());
  const zippedAsset=await request(script,undefined,'',{'Accept-Encoding':'gzip'}),zippedBytes=Buffer.from(await zippedAsset.arrayBuffer());
  assert.equal(plainAsset.status,200);assert.equal(zippedAsset.status,200);
  assert.deepEqual(zippedBytes,plainBytes);
  assert.match(zippedAsset.headers.get('cache-control'),/public.*immutable/);
  const size=Number(zippedAsset.headers.get('content-length'));
  assert(size>0);plainSize+=plainBytes.length;wireSize+=size;
  if(plainBytes.length>=1024){
   assert.equal(zippedAsset.headers.get('content-encoding'),'gzip');
   assert.match(zippedAsset.headers.get('vary'),/Accept-Encoding/);
   assert(size<plainBytes.length);
  }
 }
 assert(wireSize<plainSize*.5);assert.equal(read.res.headers.get('cache-control'),'no-store');
 const uncompressed=await request(asset,undefined,'',{'Accept-Encoding':'gzip;q=0'});assert.equal(uncompressed.headers.get('content-encoding'),null);await uncompressed.arrayBuffer();
 pass('页面资源与JSON支持无损gzip，指纹资源可缓存，HTML和业务API仍不缓存');
 if(!modules){
 const XLSX=await import('xlsx');
 const largeIeForm=new FormData();largeIeForm.set('file',new File([new Uint8Array(12*1024*1024)],'synthetic-boundary.pdf',{type:'application/pdf'}));largeIeForm.set('quoteId','synthetic-missing-quote');largeIeForm.set('version','1');largeIeForm.set('lineId','synthetic-line');
 const permittedIe=await request('/api/workspace/ie-quote-attachment-upload',largeIeForm,adminCookie,{'Connection':'close'});assert.equal(permittedIe.status,403);await permittedIe.arrayBuffer();
 const unrelatedLarge=await request('/api/workspace/receipt-photo',largeIeForm,adminCookie,{'Connection':'close'});assert.equal(unrelatedLarge.status,413);await unrelatedLarge.arrayBuffer();
 largeIeForm.set('file',new File([new Uint8Array(13*1024*1024)],'synthetic-too-large.pdf',{type:'application/pdf'}));const tooLargeIe=await request('/api/workspace/ie-quote-attachment-upload',largeIeForm,adminCookie,{'Connection':'close'});assert.equal(tooLargeIe.status,413);await tooLargeIe.arrayBuffer();
 pass('工程上传允许12MB文件通过HTTP边界并继续权限校验，超限及其他附件限额仍拒绝');
 const requestForm=new FormData();requestForm.set('id','synthetic-missing-request');requestForm.set('version','1');requestForm.set('token',crypto.randomUUID());requestForm.set('file',new File([new Uint8Array(12*1024*1024)],'synthetic-request.pdf',{type:'application/pdf'}));
 const requestBoundary=await request('/api/workspace/quote-request-upload',requestForm,adminCookie,{'Connection':'close'});assert.equal(requestBoundary.status,403);await requestBoundary.arrayBuffer();
 requestForm.set('file',new File([new Uint8Array(13*1024*1024)],'synthetic-request-too-large.pdf',{type:'application/pdf'}));const requestOver=await request('/api/workspace/quote-request-upload',requestForm,adminCookie,{'Connection':'close'});assert.equal(requestOver.status,413);await requestOver.arrayBuffer();
 pass('报价需求附件12MB请求进入记录权限校验，超限请求被HTTP边界拒绝');
 const followupForm=new FormData();for(const [key,value] of Object.entries({token:crypto.randomUUID(),module:'orders',collection:'orders',recordId:'synthetic-missing-order',sectionKey:'record',note:'Synthetic upload boundary'}))followupForm.set(key,value);
 followupForm.set('files',new File([new Uint8Array(20*1024*1024)],'synthetic-followup.txt'));
 const followupBoundary=await request('/api/workspace/business-followup-save',followupForm,adminCookie,{'Connection':'close'});assert.equal(followupBoundary.status,403);await followupBoundary.arrayBuffer();
 followupForm.set('files',new File([new Uint8Array(50*1024*1024)],'synthetic-over-limit.txt'));
 const followupOver=await request('/api/workspace/business-followup-save',followupForm,adminCookie,{'Connection':'close'});assert.equal(followupOver.status,413);await followupOver.arrayBuffer();
 pass('业务跟进20MiB附件通过独立HTTP边界后仍须记录授权，50MiB整请求上限拒绝超限');
 const expandedCustomers=Array.from({length:209},(_,i)=>'TEST-CUSTOMER-'+i);
 await ok('/api/auth/accounts',{username:'scope_test',name:'客户范围容量测试',password:'Test-Scope-Initial!',role:'sales',customers:expandedCustomers},adminCookie);
 const expandedState=await ok('/api/workspace/data',undefined,adminCookie);assert.equal(expandedState.res.headers.get('content-encoding'),'gzip');assert.equal(expandedState.res.headers.get('cache-control'),'no-store');
 assert.deepEqual(expandedState.data.members.find(m=>m.name==='客户范围容量测试').customers,expandedCustomers);
 assert.equal((await request('/api/auth/accounts',{username:'scope_overflow',name:'超限测试',password:'Test-Scope-Initial!',role:'sales',customers:Array.from({length:1001},(_,i)=>'TEST-CUSTOMER-'+i)},adminCookie)).status,400);
 pass('员工账号创建支持超过200个客户身份，超1000项仍拒绝');
 await ok('/api/auth/accounts',{username:'clerk',name:'电镀测试',password:'Test-Clerk-Initial!',role:'clerk',departments:['plating'],customers:[]},adminCookie);
 const cl=await ok('/api/auth/login',{username:'clerk',password:'Test-Clerk-Initial!'});clerkCookie=cl.res.headers.get('set-cookie').split(';')[0];const cc=await ok('/api/auth/password',{currentPassword:'Test-Clerk-Initial!',password:'Test-Clerk-Personal!'},clerkCookie);clerkCookie=cc.res.headers.get('set-cookie').split(';')[0];
 assert.equal((await request('/api/auth/accounts',{username:'attack',name:'提升',password:'No-Permissions-12345!',role:'admin'},clerkCookie)).status,403);pass('文员不能创建账号或提升自身权限');
 const book=XLSX.utils.book_new(),sheet={};for(const [address,v] of Object.entries({I3:'订单号',M3:'订单数量',BF3:'包装入仓数量',I4:'LAN-TEST',J4:'DN-TEST',C4:'TEST',M4:100,BF4:0,AL4:10}))sheet[address]={t:typeof v==='number'?'n':'s',v};sheet['!ref']='A1:BF4';XLSX.utils.book_append_sheet(book,sheet,'动态表');const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});const form=new FormData();form.set('file',new File([bytes],'test.xlsx'));form.set('mode','active');let job=(await ok('/api/workspace/ledger-preview',form,adminCookie)).data;await ok('/api/workspace/ledger-commit',{id:job.id,offset:0},adminCookie);await ok('/api/workspace/ledger-commit',{id:job.id,offset:0},adminCookie);
 let state=(await ok('/api/workspace/data',undefined,clerkCookie)).data;assert.equal(state.orders.length,1);let order=state.orders[0];
 {
 const cliHistory='/api/auth/cli-history',invocation=crypto.randomUUID();
 const headers={'User-Agent':'doon-cli/0.47.0','X-Doon-CLI-Invocation':invocation,'X-Doon-CLI-Command':'operations ledger save'};
 const cliLogin=await request('/api/auth/cli-login',{username:'clerk',password:'Test-Clerk-Personal!'},'',{...headers,'X-Doon-CLI-Command':'login','X-Doon-CLI-Invocation':crypto.randomUUID()});
 assert.equal(cliLogin.status,200);
 const cliCookie=cliLogin.headers.get('set-cookie').split(';')[0];
 const startRevision=(await ok('/api/workspace/read-version',undefined,adminCookie)).data.revision;
 const lookup=await request('/api/workspace/data?includeAudit=0&extra=SYNTHETIC_PRIVATE',undefined,cliCookie,headers);
 assert.equal(lookup.status,200);await lookup.arrayBuffer();
 const check=await request(cliHistory,undefined,cliCookie);
 assert.equal(check.status,403);
 assert.equal((await request(cliHistory)).status,401);
 const forged=await request('/api/workspace/read-version',undefined,cliCookie,{'X-Doon-CLI-Command':'login --password SYNTHETIC_PRIVATE','X-Doon-CLI-Invocation':'SYNTHETIC_PRIVATE','X-Doon-CLI-Phase':'SYNTHETIC_PRIVATE'});
 assert.equal(forged.status,200);
 assert.equal((await ok('/api/workspace/read-version',undefined,adminCookie)).data.revision,startRevision);
 const changedViaCli=await request('/api/workspace/ledger-edit',{id:order.id,version:order.version,patch:{AL:'20'},reason:'本部门核对'},cliCookie,headers);
 assert.equal(changedViaCli.status,200);
 const traced=(await ok(cliHistory+'?trace='+invocation,undefined,adminCookie)).data.events;
 assert.deepEqual(traced.map(row=>row.operation),['change','view']);
 assert.deepEqual(traced.map(row=>row.id),[changedViaCli,lookup].map(r=>r.headers.get('X-Doon-Request-Id')));
 assert(traced.every(row=>row.command==='operations ledger save'&&row.status===200&&row.result==='success'&&row.source==='cli'&&row.version==='0.47.0'&&row.username==='clerk'&&row.actor==='电镀测试'&&row.actorId&&row.accountId&&row.durationMs>=0&&Date.parse(row.createdAt)));
 const auditUrl=cliHistory+'?username=clerk',auditRows=(await ok(auditUrl,undefined,adminCookie)).data.events;
 const unlabelled=auditRows.find(row=>row.id===forged.headers.get('X-Doon-Request-Id'));
 assert(unlabelled&&!unlabelled.command&&!unlabelled.phase&&!unlabelled.invocationId);
 assert(auditRows.some(row=>row.command==='login'&&row.operation==='auth'&&row.source==='cli'&&row.actorId===traced[0].actorId));
 assert(auditRows.some(row=>row.status===403&&row.result==='failure'&&row.id===check.headers.get('X-Doon-Request-Id')));
 const serialized=JSON.stringify(auditRows);
 const refusedId=crypto.randomUUID();
 const refusedHeaders={...headers,'X-Doon-CLI-Command':'login','X-Doon-CLI-Invocation':refusedId};
 const refused=await request('/api/auth/cli-login',{},'',{...refusedHeaders,Origin:'https://synthetic.invalid'});
 assert.equal(refused.status,403);
 const malformed=await fetch(origin+'/api/auth/cli-login',{method:'POST',headers:{...refusedHeaders,Origin:origin,'Content-Type':'application/json'},body:'SYNTHETIC_PRIVATE'});
 assert.equal(malformed.status,400);
 assert(!JSON.stringify(await malformed.json()).includes('SYNTHETIC_PRIVATE'));
 const failures=(await ok(cliHistory+'?trace='+refusedId,undefined,adminCookie)).data.events;
 assert.deepEqual(failures.map(row=>row.status),[400,403]);
 assert(failures.every(row=>row.result==='failure'&&!row.username&&row.operation==='auth'));
 assert(!JSON.stringify(failures).includes('SYNTHETIC_PRIVATE'));
 for(const secret of ['SYNTHETIC_PRIVATE','Test-Clerk-Personal!',cliCookie.split('=')[1],'本部门核对','includeAudit'])assert(!serialized.includes(secret));
 const first=(await ok(auditUrl+'&limit=1',undefined,adminCookie)).data;
 assert(first.nextBefore);
 assert.deepEqual((await ok(auditUrl+'&before='+first.nextBefore,undefined,adminCookie)).data.events,auditRows.slice(1));
 assert.deepEqual((await ok(auditUrl+'&operation=change&result=success&command=operations+ledger&trace='+traced[0].id,undefined,adminCookie)).data.events,[traced[0]]);
 for(const arg of ['trace=no','command=bad%25','limit=101','before=1.1','result=maybe'])assert.equal((await request(cliHistory+'?'+arg,undefined,adminCookie)).status,400);
 pass('CLI 查询和真实修改按同一命令追溯，登录、拒绝及旧客户端有记录，分页和管理员权限有效，不存参数、凭据或业务正文');
 }
 assert.equal((await request('/api/workspace/ledger-edit',{id:order.id,version:2,patch:{AG:'90'},reason:'跨部门'},clerkCookie)).status,403);
 assert.equal((await request('/api/workspace/ledger-edit',{id:order.id,version:1,patch:{AL:'30'},reason:'旧版本'},clerkCookie)).status,409);
 state=(await ok('/api/workspace/data',undefined,adminCookie)).data;assert.equal(state.orders[0].ledger.columns.AL,'20');pass('独立账号共享总表，工序越权与旧版本覆盖被拒绝');
 const clash=await Promise.all([request('/api/workspace/ledger-edit',{id:order.id,version:2,patch:{AL:'21'},reason:'并发甲'},clerkCookie),request('/api/workspace/ledger-edit',{id:order.id,version:2,patch:{AL:'22'},reason:'并发乙'},adminCookie)]);assert.deepEqual(clash.map(r=>r.status).sort(),[200,409]);pass('真实 HTTP 并发提交仅一个成功');
 const saved=await ok('/api/auth/backup',{},adminCookie),bdir=saved.data.folder;const check=new DatabaseSync(path.join(bdir,'workspace.sqlite'),{readOnly:true});assert.equal(Object.values(check.prepare('PRAGMA integrity_check').get())[0],'ok');assert.equal(check.prepare("SELECT COUNT(*) n FROM records WHERE kind='order'").get().n,1);check.close();assert((await fs.readdir(path.join(bdir,'files'))).length>=2);pass('完整备份包含可读取数据库和源文件');

 async function roleUser(username,role){await ok('/api/auth/accounts',{username,name:username,password:'Role-Initial-2026!',role,customers:[],departments:[]},adminCookie);const signed=await ok('/api/auth/login',{username,password:'Role-Initial-2026!'});const c=signed.res.headers.get('set-cookie').split(';')[0];return (await ok('/api/auth/password',{currentPassword:'Role-Initial-2026!',password:'Role-Personal-2026!'},c)).res.headers.get('set-cookie').split(';')[0];}
 const productionCookie=await roleUser('production','production'),financeCookie=await roleUser('finance','finance');
 let productionState=(await ok('/api/workspace/data',undefined,productionCookie)).data;
 assert.equal(productionState.orders.length,1);assert.equal(productionState.me.role,'production');
 let po=productionState.orders[0];await ok('/api/workspace/ledger-edit',{id:po.id,version:po.version,patch:{AG:'35',AL:'25'},reason:'生产管理核对'},productionCookie);
 po=(await ok('/api/workspace/data',undefined,productionCookie)).data.orders[0];await ok('/api/workspace/edit-order',{id:po.id,version:po.version,patch:{stage:'装配中',notes:'生产管理跟进'}},productionCookie);
 po=(await ok('/api/workspace/data',undefined,productionCookie)).data.orders[0];
 for(const patch of [{quantity:999},{ownerUsername:'clerk'},{promisedDate:'2026-10-01'}])assert.equal((await request('/api/workspace/edit-order',{id:po.id,version:po.version,patch},productionCookie)).status,403);
 assert.equal((await request('/api/workspace/ledger-lifecycle',{id:po.id,version:po.version,mode:'archived',reason:'生产管理尝试结单',closedDate:'2026-09-14'},productionCookie)).status,403);
 assert.equal((await request('/api/workspace/ledger-preview',form,productionCookie)).status,403);
 assert.equal((await request('/api/auth/accounts',undefined,productionCookie)).status,403);
 await ok('/api/workspace/outsource-create',{lineId:po.id,supplier:'角色测试供应商',process:'plating',quantity:10,sentDate:'2026-09-14',dueDate:'2026-09-16',reference:'ROLE-OUT-1',token:crypto.randomUUID()},adminCookie);
 assert.equal((await request('/api/workspace/outsource-create',{},productionCookie)).status,403);
 const photoForm=new FormData();photoForm.set('file',new File([Uint8Array.from([255,216,255,224,1,2,3,4])],'role-receipt.jpg'));const photo=(await ok('/api/workspace/receipt-photo',photoForm,productionCookie)).data;
 const out=(await ok('/api/workspace/data',undefined,productionCookie)).data.outsource[0];await ok('/api/workspace/receipt-confirm',{photoId:photo.id,supplier:'角色测试供应商',deliveryNo:'ROLE-DEL-1',receivedDate:'2026-09-14',note:'角色收货测试',token:crypto.randomUUID(),lines:[{outsourceId:out.id,accepted:5,rejected:0}]},productionCookie);
 pass('生产管理可查看全部订单、维护跨部门工序和收货，不能改源单、归档或管理账号');
 const financialState=(await ok('/api/workspace/data',undefined,financeCookie)).data;assert.equal(financialState.orders.length,1);assert.equal(financialState.receipts.length,1);assert.equal(financialState.outsource[0].received,5);assert.equal(financialState.orders[0].ledger.columns.AL,'30');
 assert.equal((await request('/api/workspace/ledger-file?id='+photo.id,undefined,financeCookie)).status,200);
 for(const action of ['ledger-edit','edit-order','ledger-preview','ledger-commit','outsource-create','receipt-photo','receipt-confirm','comment','member','ledger-lifecycle','correction','review','commit-import','attachment'])assert.equal((await request('/api/workspace/'+action,{},financeCookie)).status,403,action);
 assert.equal((await request('/api/workspace/export',{type:'working',filters:{}},financeCookie)).status,403);
 const financialExport=await request('/api/workspace/export',{type:'summary',filters:{}},financeCookie);assert.equal(financialExport.status,200);const finBook=XLSX.read(await financialExport.arrayBuffer());assert.equal(XLSX.utils.sheet_to_json(finBook.Sheets[finBook.SheetNames[0]]).length,1);
 assert.equal((await request('/api/workspace/ledger-export?mode=active',undefined,financeCookie)).status,200);
 assert.equal((await request('/api/auth/accounts',undefined,financeCookie)).status,403);pass('财务无需客户分配即可查询订单及收货凭证、导出报表，所有业务写入被后台拒绝');
 const prodMember=(await ok('/api/workspace/data',undefined,adminCookie)).data.members.find(m=>m.role==='production');
 await ok('/api/workspace/member',{...prodMember,role:'finance',departments:['plating']},adminCookie);
 assert.equal((await ok('/api/workspace/data',undefined,productionCookie)).data.me.role,'finance');
 assert.equal((await request('/api/workspace/ledger-edit',{id:po.id,version:financialState.orders[0].version,patch:{AL:'999'},reason:'旧身份越权'},productionCookie)).status,403);
 await ok('/api/workspace/member',{...prodMember,role:'production'},adminCookie);pass('编辑成员支持两个新角色，角色变更立即作用于已有登录会话');

 const programmerCookie=await roleUser('programmer','programmer');
 const maintenance=(await ok('/api/auth/maintenance',undefined,programmerCookie)).data;assert(maintenance.databaseReady);assert(maintenance.backup.integrity==='ok');assert(!JSON.stringify(maintenance).includes('folder'));assert.equal((await request('/api/auth/maintenance',undefined,clerkCookie)).status,403);
 assert.equal((await ok('/api/workspace/data',undefined,programmerCookie)).data.orders.length,0);
 const programmer=(await ok('/api/workspace/data',undefined,adminCookie)).data.members.find(m=>m.role==='programmer');await ok('/api/workspace/member',{...programmer,customers:['TEST'],departments:['plating']},adminCookie);
 assert.equal((await ok('/api/workspace/data',undefined,programmerCookie)).data.orders.length,1);
 assert.equal((await request('/api/workspace/ledger-edit',{},programmerCookie)).status,403);assert.equal((await request('/api/auth/accounts',undefined,programmerCookie)).status,403);assert.equal((await request('/api/auth/backup',{},programmerCookie)).status,403);
 assert.equal((await request('/api/workspace/export',{type:'working',filters:{}},programmerCookie)).status,403);assert.equal((await request('/api/workspace/export',{type:'summary',filters:{}},programmerCookie)).status,200);
 pass('程序员可查看维护状态，订单需另行授权，不能改业务、管理账号或操作备份');
 const adminState=(await ok('/api/workspace/data',undefined,adminCookie)).data;const member=adminState.members.find(m=>m.name==='电镀测试');await ok('/api/workspace/member',{...member,active:false},adminCookie);assert.equal((await request('/api/workspace/data',undefined,clerkCookie)).status,401);await ok('/api/workspace/member',{...member,active:true},adminCookie);assert.equal((await request('/api/workspace/data',undefined,clerkCookie)).status,401);pass('停用账号立即撤销会话，重新启用后旧会话仍失效');
 const list=(await ok('/api/auth/accounts',undefined,adminCookie)).data;assert(!JSON.stringify(list).includes('password_hash'));const acct=list.accounts.find(a=>a.username==='clerk');await ok('/api/auth/reset',{id:acct.id,password:'Reset-Clerk-Initial!'},adminCookie);const resetLogin=await ok('/api/auth/login',{username:'clerk',password:'Reset-Clerk-Initial!'});assert(resetLogin.data.user.mustChange);pass('密码摘要不出现在 API，重置后强制改密');
 for(let i=0;i<8;i++)assert.equal((await request('/api/auth/login',{username:'nobody',password:'wrong'})).status,401);assert.equal((await request('/api/auth/login',{username:'nobody',password:'wrong'})).status,429);pass('错误登录次数限制生效');
 }
 assert.equal((await request('/lan-data/workspace.sqlite')).status,404);assert.equal((await request('/api/auth/backup',undefined,clerkCookie)).status,401);await ok('/api/auth/logout',{},adminCookie);assert.equal((await request('/api/workspace/data',undefined,adminCookie)).status,401);pass('数据文件不静态公开，退出后不可继续操作');
 if(!modules)await fs.writeFile(path.join(dir,'results.json'),JSON.stringify({checks,at:new Date().toISOString()},null,2));
 console.log('完成 '+checks.length+' 项内网 HTTP 测试，范围 '+scope+'，耗时 '+Math.round(performance.now()-start)+' ms');
}finally{
 server.kill();await serverDone;
 if(path.dirname(releaseDir)===path.resolve('test-output')&&path.basename(releaseDir).startsWith('cli-release-test-'))await fs.rm(releaseDir,{recursive:true,force:true});
 if(modules||process.env.DOON_TEST_CLEANUP==='1'){
  const base=path.resolve('test-output'),target=path.resolve(dir);
  if(path.dirname(target)!==base||!path.basename(target).startsWith('lan-test-'))throw Error('Unsafe native test cleanup');
  await fs.rm(target,{recursive:true,force:true});assert.equal(await fs.stat(target).then(()=>true,()=>false),false);
 }
}
const isolatedEnv={...process.env};
delete isolatedEnv.DOON_FRONTEND_RELEASE_DIR;
if(!modules)for(const suite of ['snapshot-responsiveness','native-backup-integrity','supplier-catalog-scheduler','kingdee-pending-scheduler','mes-dashboard-scheduler','frontend-release']){
 execFileSync(process.execPath,['standalone/test-'+suite+'.mjs'],{env:isolatedEnv,stdio:'inherit',windowsHide:true});
}
