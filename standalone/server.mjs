import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {supplierGatewayConfig,supplierEndpoint} from './supplier-gateway.mjs';
import {employeeGatewayConfig,employeeEndpoint} from './employee-gateway.mjs';
import {scheduleBridgeConfig,createScheduleBridge} from './agent-schedules.mjs';

const bundledClientRoot=path.join(path.dirname(fileURLToPath(import.meta.url)),'client');
const compress=promisify(gzip);
const reviewMode=process.env.DOON_REVIEW_MODE==='1';
const supplierOnly=process.env.DOON_SERVER_MODE==='supplier',gateway=supplierOnly?supplierGatewayConfig():null;
const employeeGateway=employeeGatewayConfig();
const port=gateway?.port||employeeGateway?.port||Number(process.env.DOON_PORT||8787),host=gateway?.host||employeeGateway?.host||process.env.DOON_HOST||'0.0.0.0';
const reviewMessage='验收副本只读，不与正式系统同步；此操作不会保存。';
let reviewAsOf=null;
if(reviewMode){
 if(supplierOnly||!['127.0.0.1','::1','localhost'].includes(host)||!Number.isInteger(port)||port<1||port>65535||port===8787)throw new Error('只读验收模式必须使用本机回环地址和非 8787 的独立端口。');
 if(!process.env.DOON_DATA_DIR)throw new Error('只读验收模式需要显式指定已存在的独立数据副本。');
 if(process.env.DOON_REVIEW_AS_OF){const parsed=new Date(process.env.DOON_REVIEW_AS_OF);if(Number.isNaN(parsed.getTime()))throw new Error('验收副本截至时间无效。');reviewAsOf=parsed.toISOString();}
 // Validate the snapshot before runtime imports can initialize or alter a database.
 let snapshot;
 try{snapshot=new DatabaseSync(path.join(path.resolve(process.env.DOON_DATA_DIR),'workspace.sqlite'),{readOnly:true});
  const tables=new Set(snapshot.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
  if(['records','workspace_revision','transaction_guards','local_accounts','local_sessions','login_attempts','local_meta'].some(name=>!tables.has(name))||!snapshot.prepare("SELECT revision FROM workspace_revision WHERE id='main'").get()||!snapshot.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_records_kind'").get())throw new Error('incomplete snapshot');
 }catch{throw new Error('验收数据副本不存在或结构不完整；不会创建、修复或升级数据库。');}finally{snapshot?.close();}
}
const runtime=await import('./runtime.mjs');
const {db,context,makeBackup,dataDir}=runtime;
const frontendReleaseDir=await resolveFrontendReleaseDir(process.env.DOON_FRONTEND_RELEASE_DIR);
if(reviewMode){
 // Authentication sessions and rate-limit bookkeeping are the only mutable tables.
 const quote=value=>'"'+value.replaceAll('"','""')+'"';
 const protectedTables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(r=>r.name).filter(name=>!['local_sessions','login_attempts'].includes(name));
 for(const [index,name] of protectedTables.entries())for(const action of ['INSERT','UPDATE','DELETE']){
  const condition=name==='workspace_revision'&&action==='INSERT'?' WHEN NOT EXISTS (SELECT 1 FROM workspace_revision WHERE id=NEW.id)':'';
  db.exec(`CREATE TEMP TRIGGER ${quote('review_readonly_'+index+'_'+action)} BEFORE ${action} ON ${quote(name)}${condition} BEGIN SELECT RAISE(ABORT,'review_mode_read_only'); END;`);
 }
 runtime.env.BUCKET.put=async()=>{throw Object.assign(new Error(reviewMessage),{status:403});};
}
const {session,publicSession,login,logout,changePassword,createAccount,resetPassword,revokeInactiveSessions,supplierSessionName,authHistory,cliSessionOptions,cliSessionPolicy}=await import('./auth.mjs');
const api=await import('./workspace-api.mjs');
let supplierCatalogScheduler=null;
if(process.env.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED==='1'){
 if(supplierOnly||reviewMode){runtime.env.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED='0';console.error('当前入口未启动金蝶供应商定时同步。');}
 else try{const {supplierCatalogScheduleConfig,createSupplierCatalogScheduler}=await import('./supplier-catalog-job.mjs');const config=supplierCatalogScheduleConfig();supplierCatalogScheduler=createSupplierCatalogScheduler({db,config,runWorker:(await import('./supplier-catalog-worker.mjs')).runKingdeeSupplierCatalogWorker});}
 catch{runtime.env.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED='0';console.error('金蝶供应商定时同步未启动，请检查服务端配置。');}
}
let kingdeePendingScheduler=null;
if(process.env.DOON_KINGDEE_PENDING_SYNC_ENABLED==='1'){
 if(supplierOnly||reviewMode){runtime.env.DOON_KINGDEE_PENDING_SYNC_ENABLED='0';console.error('当前入口未启动金蝶采购未上货定时同步。');}
 else try{const {kingdeePendingScheduleConfig,createKingdeePendingScheduler}=await import('./kingdee-pending-job.mjs');kingdeePendingScheduler=createKingdeePendingScheduler({db,config:kingdeePendingScheduleConfig(),runWorker:(await import('./kingdee-pending-worker.mjs')).runKingdeePendingWorker});}
 catch{runtime.env.DOON_KINGDEE_PENDING_SYNC_ENABLED='0';console.error('金蝶采购未上货定时同步未启动，请检查服务端配置。');}
}
let mesDashboardScheduler=null;
if(process.env.DOON_MES_SYNC_ENABLED==='1'){
 if(supplierOnly||reviewMode){runtime.env.DOON_MES_SYNC_ENABLED='0';console.error('当前入口未启动 MES 定时同步。');}
 else try{const {mesDashboardScheduleConfig,createMesDashboardScheduler}=await import('./mes-dashboard-job.mjs');mesDashboardScheduler=createMesDashboardScheduler({db,config:mesDashboardScheduleConfig(),runWorker:api.runMesDashboardWorker});}
 catch{runtime.env.DOON_MES_SYNC_ENABLED='0';console.error('MES 定时同步未启动，请检查服务端配置。');}
}
const scheduleConfig=await scheduleBridgeConfig();
if(scheduleConfig&&(supplierOnly||reviewMode))throw Error('此入口不允许启用后台只读调度');
const scheduleBridge=scheduleConfig?createScheduleBridge({db,config:scheduleConfig,currentForOwner:async ownerId=>{
 const member=db.prepare("SELECT data FROM records WHERE kind='member' ORDER BY rowid").all().map(row=>JSON.parse(row.data)).find(r=>r.kind==='member'&&r.userId===ownerId),account=member&&db.prepare('SELECT id,username,must_change FROM local_accounts WHERE member_id=?').get(member.id);
 return member&&account?{member,account,identity:{userId:member.userId,email:member.email,displayName:member.name,fullName:member.name}}:null;
},readView:async(current,action,scope)=>{
 const url=new URL('/api/workspace/'+action,'http://127.0.0.1:'+port);for(const [key,value] of Object.entries(scope))if(value)url.searchParams.set(key,value);
 const response=await context.run(current,()=>api.GET(new Request(url),{params:Promise.resolve({action})}));
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Object.assign(new Error('当前业务视图不可用。'),{status:response.status===403?403:503});return response.json();
}}):null;

const localTLS=!supplierOnly&&!!(process.env.DOON_TLS_CERT&&process.env.DOON_TLS_KEY),secure=supplierOnly||!!employeeGateway||localTLS,protocol=localTLS?'https':'http';
const authOptions={recordHistory:!reviewMode,...(supplierOnly?{cookieName:supplierSessionName,supplierOnly:true}:reviewMode?{cookieName:'doon_review_session'}:employeeGateway?{cookieName:'doon_employee_session',employeeOnly:true}:{})};
const supplierAuth=new Set(['session','login','logout','password']);
const supplierActions=new Set(['data','file','accept','progress','promise','exception','shipment','rework-confirm','attachment'].map(a=>'finished-supplier-'+a));
const addresses=Object.values(os.networkInterfaces()).flat().filter(a=>a?.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map(a=>a.address);
const hosts=new Set((reviewMode?['localhost','127.0.0.1','[::1]']:['localhost','127.0.0.1',os.hostname().toLowerCase(),...addresses]).map(h=>h+':'+port));
const security={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"};
// Fingerprinted build assets never change in place. Share their gzip result across requests.
const immutableGzip=new Map();
const cliReleaseDir=process.env.DOON_CLI_RELEASE_DIR?path.resolve(process.env.DOON_CLI_RELEASE_DIR):null;
if(cliReleaseDir&&(!path.isAbsolute(process.env.DOON_CLI_RELEASE_DIR)||cliReleaseDir===path.resolve(dataDir)||cliReleaseDir.startsWith(path.resolve(dataDir)+path.sep)))throw Error('CLI 发布目录必须是业务数据目录外的绝对路径。');
async function cliRelease(){
 if(!cliReleaseDir)fail('CLI 更新服务未启用。',404);
 const folder=await fs.realpath(cliReleaseDir);if(folder!==cliReleaseDir)fail('CLI 发布目录无效。',503);
 const manifestPath=path.join(folder,'latest.json'),stat=await fs.lstat(manifestPath);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)fail('CLI 发布清单无效。',503);
 const raw=await fs.readFile(manifestPath,'utf8');
 let item;try{item=JSON.parse(raw);}catch{fail('CLI 发布清单无效。',503);}
 if(item?.format!=='doon-cli-update-v1'||!/^\d+\.\d+\.\d+$/.test(item.version)||!(/^[a-f0-9]{40}$/.test(item.commit))||item.file!==`doon-cli-${item.version}-${item.commit.slice(0,12)}-windows-x64.zip`||!Number.isInteger(item.bytes)||item.bytes<1||item.bytes>128*1024*1024||!(/^[a-f0-9]{64}$/.test(item.sha256))||item.sourceDirty!==false)fail('CLI 发布清单无效。',503);
 return {item,folder};
}
function cliAudit(current,event,endpoint,item){const record={id:'cli_update_'+randomUUID(),kind:'cli_update_event',event,action:event==='download'?'下载CLI安装包':'检查CLI版本',username:current.account.username,accountId:current.account.id,actorId:current.member.id,actor:current.member.name,ip:String(endpoint.ip||'').replace(/^::ffff:/,''),version:item.version,commit:item.commit,sha256:item.sha256,createdAt:new Date().toISOString()};db.prepare('INSERT INTO records VALUES(?,?,?)').run(record.id,record.kind,JSON.stringify(record));}
const rates=new Map();
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
async function resolveFrontendReleaseDir(configured){
 if(!configured)return null;
 if(!path.isAbsolute(configured))throw Error('前端发布目录必须是独立的绝对路径。');
 const folder=await fs.realpath(configured);
 const protectedFolders=await Promise.all([fs.realpath(path.dirname(bundledClientRoot)),fs.realpath(dataDir)]);
 const contains=(parent,child)=>{
  const relative=path.relative(parent,child);
  return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
 };
 if(!(await fs.stat(folder)).isDirectory()||protectedFolders.some(other=>contains(folder,other)||contains(other,folder))){
  throw Error('前端发布目录必须与服务程序和业务数据目录分开。');
 }
 return folder;
}
async function checkFrontendReleaseFile(filename,maxBytes=Infinity){
 const actual=await fs.realpath(filename);
 const stat=await fs.lstat(filename);
 if(actual!==filename||!stat.isFile()||stat.size>maxBytes)fail('前端发布文件无效。',503);
}
async function activeFrontendVersion(){
 const pointer=path.join(frontendReleaseDir,'current.json');
 try{
  await checkFrontendReleaseFile(pointer,1024);
  const {version}=JSON.parse(await fs.readFile(pointer,'utf8'));
  if(typeof version==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(version))return version;
 }catch(error){
  if(error.code==='ENOENT')return 'bundled';
 }
 fail('当前前端版本无效。',503);
}
async function frontendFile(relative,bundledTarget,versioned){
 if(!frontendReleaseDir)return {target:bundledTarget};
 if(versioned){
  // Keep the bundled files authoritative for their hashes and retain other published assets for open tabs.
  try{
   if((await fs.stat(bundledTarget)).isFile())return {target:bundledTarget};
  }catch(error){
   if(error.code!=='ENOENT')throw error;
  }
  const target=path.join(frontendReleaseDir,relative);
  await checkFrontendReleaseFile(target);
  return {target};
 }
 const version=await activeFrontendVersion();
 if(version==='bundled')return {target:bundledTarget,version};
 const target=path.join(frontendReleaseDir,'releases',version,relative);
 await checkFrontendReleaseFile(target);
 return {target,version};
}
const reply=(body,status=200,headers={})=>Response.json(body,{status,headers});
function localIP(ip){return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.replace(/^::ffff:/,''))||ip==='::1';}
function throttle(key,limit=60){const now=Date.now();for(const [entry,r] of rates)if(r.until<now)rates.delete(entry);const r=rates.get(key)||{until:now+60000,count:0};r.count++;rates.set(key,r);if(r.count>limit)fail('操作过于频繁，请稍后再试。',429);}
async function handle(req,res){
 try{
  let immutableAsset='';
  let endpoint;
  if(supplierOnly)endpoint=supplierEndpoint(gateway,req.socket.remoteAddress,req.headers);
  else if(employeeGateway)endpoint=employeeEndpoint(employeeGateway,req.socket.remoteAddress,req.headers);
  else{const ip=(req.socket.remoteAddress||'').replace(/^::ffff:/,'');if(reviewMode&&ip!=='::1'&&!/^127\./.test(ip))fail('验收副本仅允许本机访问。',403);if(!localIP(ip))fail('此站点仅供公司内网访问。',403);const hostHeader=String(req.headers.host||'').toLowerCase();if(!hosts.has(hostHeader))fail('访问地址未获授权，请使用主机显示的内网地址。',403);endpoint={origin:protocol+'://'+hostHeader,ip:req.socket.remoteAddress};}
  const url=new URL(req.url,endpoint.origin);if(url.origin!==endpoint.origin)fail('访问地址未获授权。',403);if(!['GET','POST','HEAD'].includes(req.method))fail('不支持的请求方法。',405);
  if(req.method==='POST'&&req.headers.origin!==url.origin)fail('不允许跨站提交，请刷新登录页面。',403);
  if(reviewMode&&req.method==='POST'&&!['/api/auth/login','/api/auth/logout','/api/workspace/enroll'].includes(url.pathname))fail(reviewMessage,403);
  if(reviewMode&&url.pathname.startsWith('/api/auth/')&&!['/api/auth/session','/api/auth/login','/api/auth/logout','/api/auth/maintenance','/api/auth/accounts','/api/auth/history'].includes(url.pathname))fail(reviewMessage,403);
  if(supplierOnly){
   const authAction=url.pathname.startsWith('/api/auth/')?url.pathname.slice('/api/auth/'.length):null,workspaceAction=url.pathname.startsWith('/api/workspace/')?url.pathname.slice('/api/workspace/'.length):null;
   const allowed=authAction!==null?supplierAuth.has(authAction):workspaceAction!==null?supplierActions.has(workspaceAction):['/','/login','/supplier-portal','/index.html','/health','/api/review-mode'].includes(url.pathname)||/^\/(assets|brand)\//.test(url.pathname);
   if(!allowed)fail('供应商入口不提供此功能。',403);
  }
   const largeArchiveUpload=req.method==='POST'&&url.pathname==='/api/workspace/customer-price-archive-file-upload';
   const projectUpload=req.method==='POST'&&url.pathname==='/api/workspace/customer-project-attachment';
   const followupImport=req.method==='POST'&&url.pathname==='/api/workspace/customer-project-followup-import';
   const customerWorkflowUpload=req.method==='POST'&&url.pathname==='/api/workspace/customer-workflow-file-upload';
   const businessFollowupUpload=req.method==='POST'&&url.pathname==='/api/workspace/business-followup-save';
   const invoiceUpload=req.method==='POST'&&['/api/workspace/ar-invoice-import','/api/workspace/ar-invoice-proof','/api/workspace/collection-import','/api/workspace/collection-invoice','/api/workspace/collection-intercompany'].includes(url.pathname);
   const ieUpload=req.method==='POST'&&['/api/workspace/ie-quote-attachment-upload','/api/workspace/ie-quote-template-register','/api/workspace/ie-quote-catalog-import-preview','/api/workspace/ie-supplier-evidence-upload','/api/workspace/quote-request-upload'].includes(url.pathname);
   const requestLimit=(followupImport?80:largeArchiveUpload?65:projectUpload?51:businessFollowupUpload?50:invoiceUpload?25:customerWorkflowUpload?21:ieUpload?13:11)*1024*1024;
   const parts=[];let size=0;for await(const part of req){size+=part.length;if(size>requestLimit)fail(followupImport?'跟进迁移 JSON 不能超过 80 MiB；原件每件 20 MiB、合计 50 MiB。':largeArchiveUpload?'归档原件不能超过 64 MB。':projectUpload?'项目附件每件不能超过 50 MiB。':businessFollowupUpload?'附件与沟通一次提交不能超过 50 MiB，每个附件不能超过 20 MiB。':invoiceUpload?'发票原件或付款凭证不能超过 20 MiB，含解析清单的请求不能超过 25 MiB。':customerWorkflowUpload?'客户原始附件不能超过 20 MiB。':ieUpload?'工程图纸或模板不能超过 12 MB。':'文件不能超过 10 MB。',413);parts.push(part);}
  const request=new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?Buffer.concat(parts):undefined});
  let response;
  if(supplierOnly&&['GET','HEAD'].includes(req.method)&&['/','/login','/index.html'].includes(url.pathname))response=new Response(null,{status:302,headers:{Location:'/supplier-portal'}});
  else if(url.pathname==='/health')response=reply({ok:true,service:reviewMode?'度昂订单协作中台·只读验收副本':supplierOnly?'度昂供应商协作门户':'度昂订单协作中台·内网版'});
  else if(url.pathname==='/api/review-mode'&&req.method==='GET')response=reply({readOnly:reviewMode,asOf:reviewMode?reviewAsOf:null,...(process.env.DOON_SYNTHETIC_ONLY==='1'?{syntheticOnly:true}:{})});
  else if(url.pathname.startsWith('/api/')){
   const current=session(request,authOptions);
   if(url.pathname.startsWith('/api/cli-update/')){
    if(supplierOnly||reviewMode)fail('当前入口不提供CLI更新。',403);
    if(!current)fail('请先登录。',401);if(current.account.must_change)fail('请先修改初始密码。',403);
    throttle('cli-update:'+current.digest,30);
    const action=url.pathname.slice('/api/cli-update/'.length);
    if(action==='history'&&req.method==='GET'){
     if(current.member.role!=='admin')fail('需要管理员权限。',403);
     const limit=Number(url.searchParams.get('limit')||50);if(!Number.isInteger(limit)||limit<1||limit>200)fail('查询数量无效。');
     response=reply({events:db.prepare("SELECT data FROM records WHERE kind='cli_update_event' ORDER BY rowid DESC LIMIT ?").all(limit).map(row=>JSON.parse(row.data))});
    }else if((action==='latest'||action==='package')&&req.method==='GET'){
     const {item,folder}=await cliRelease();if(url.search)fail('更新接口不接受查询参数。');
     if(action==='latest'){cliAudit(current,'check',endpoint,item);response=reply(item);}
     else{const target=path.join(folder,item.file),real=await fs.realpath(target);if(path.dirname(real)!==folder)fail('CLI 安装包路径无效。',503);
      const bytes=await fs.readFile(real);if(bytes.length!==item.bytes||createHash('sha256').update(bytes).digest('hex')!==item.sha256)fail('CLI 安装包校验失败。',503);
      cliAudit(current,'download',endpoint,item);response=new Response(bytes,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+item.file+'"'}});
     }
    }else fail('接口不存在。',404);
   }else if(url.pathname.startsWith('/api/agent-schedules/')){
    if(!scheduleBridge)fail('后台只读调度尚未启用。',404);
    response=await scheduleBridge.handle(request,current);
   }else if(url.pathname.startsWith('/api/auth/')){
    const action=url.pathname.slice('/api/auth/'.length);
    // Studio revalidates every asset/API request through one proxy IP. Only a
    // freshly verified session gets its own bounded read budget; login and all
    // other auth operations retain the original per-IP protection.
    const sessionRead=action==='session'&&req.method==='GET'&&current;
    throttle(sessionRead?'session:'+current.digest:endpoint.ip,sessionRead?600:60);
    if(current?.member.role==='supplier'&&!supplierAuth.has(action))fail('供应商账号不提供此功能。',403);
    if(action==='session'&&req.method==='GET')response=reply({user:publicSession(current),cliSessionSupported:!supplierOnly&&!reviewMode});
    else if(action==='login'&&req.method==='POST'){const result=await login(await request.json(),endpoint.ip,secure,authOptions);response=reply({user:result.user},200,{'Set-Cookie':result.cookie});}
    else if(action==='cli-login'&&req.method==='POST'){const result=await login(await request.json(),endpoint.ip,secure,cliSessionOptions(authOptions));response=reply({user:result.user,sessionPolicy:cliSessionPolicy},200,{'Set-Cookie':result.cookie});}
    else if(action==='logout'&&req.method==='POST')response=reply({ok:true},200,{'Set-Cookie':logout(current,secure,{...authOptions,ip:endpoint.ip})});
    else {
     if(!current)fail('请先登录。',401);
     if(action==='password'&&req.method==='POST')response=reply({ok:true},200,{'Set-Cookie':await changePassword(current,await request.json(),secure,authOptions)});
     else{
      if(current.account.must_change)fail('请先修改初始密码。',403);
      if(action==='maintenance'&&req.method==='GET'){
       if(!['admin','programmer'].includes(current.member.role))fail('需要管理员或程序员权限。',403);
       const saved=JSON.parse(db.prepare("SELECT value FROM local_meta WHERE key='last_backup'").get()?.value||'null');
       response=reply({service:'度昂订单协作中台 · 内网版',serverTime:new Date().toISOString(),uptimeSeconds:Math.floor(process.uptime()),runtime:process.versions.node,database:'SQLite WAL',databaseReady:!!db.prepare('SELECT 1 ok').get().ok,revision:db.prepare("SELECT revision FROM workspace_revision WHERE id='main'").get().revision,backup:saved?{at:saved.at,integrity:saved.integrity}:null});
      }else {
      if(current.member.role!=='admin')fail('需要管理员权限。',403);
      if(action==='accounts'&&req.method==='GET')response=reply({accounts:db.prepare('SELECT id,username,member_id,must_change,created_at FROM local_accounts').all()});
      else if(action==='history'&&req.method==='GET')response=reply(authHistory(url.searchParams));
      else if(action==='accounts'&&req.method==='POST')response=reply(await createAccount(await request.json(),current.member));
      else if(action==='reset'&&req.method==='POST'){await resetPassword(current,await request.json());response=reply({ok:true});}
      else if(action==='backup'&&req.method==='POST')response=reply(await makeBackup());
      else if(action==='backup'&&req.method==='GET')response=reply({last:JSON.parse(db.prepare("SELECT value FROM local_meta WHERE key='last_backup'").get()?.value||'null')});
      else fail('接口不存在。',404);
      }
     }
    }
   }else if(url.pathname.startsWith('/api/workspace/')){
    if(!current)fail('请先登录。',401);if(current.account.must_change)fail('请先修改初始密码。',403);
    const action=url.pathname.slice('/api/workspace/'.length);if(!/^[a-z-]+$/.test(action))fail('接口不存在。',404);
    if(current.member.role==='supplier'&&!supplierActions.has(action))fail('供应商账号无权访问内部工作台。',403);
    if(action==='member'&&req.method==='POST'){if(current.member.role!=='admin')fail('需要管理员权限。',403);const b=await request.clone().json();if(!b.id)fail('请通过“创建员工账号”新增成员。');}
    if(reviewMode&&req.method==='POST'){
     if(action!=='enroll'||!current.member.active||!current.member.userId||current.member.userId!==current.identity.userId)fail(reviewMessage,403);
     response=reply({ok:true,readOnly:true});
    }else response=await context.run(current,()=>api[req.method==='POST'?'POST':'GET'](request,{params:Promise.resolve({action})}));
    if(!reviewMode&&req.method==='POST'&&response.ok&&['admin','pmc'].includes(current.member.role))revokeInactiveSessions();
   }else fail('接口不存在。',404);
  }else{
   let relative=decodeURIComponent(url.pathname).replace(/^\//,'');
   if(!relative||!path.extname(relative))relative='index.html';
   const bundledTarget=path.resolve(bundledClientRoot,relative);if(!bundledTarget.startsWith(bundledClientRoot+path.sep)||relative.split(/[\\/]/).some(p=>p.startsWith('.')))fail('文件不存在。',404);
   const extension=path.extname(bundledTarget);
   const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.woff2':'font/woff2'}[extension];if(!mime)fail('文件不存在。',404);
   const versioned=/^assets\/[\w-][\w.-]*-[\w-]{8,}\.(?:js|css)$/.test(relative);
   const brandImage=relative.startsWith('brand/')&&['.svg','.png','.jpg','.jpeg'].includes(extension);
   try{
    const {target,version}=await frontendFile(relative,bundledTarget,versioned);
    if(versioned)immutableAsset=target;
    const headers={'Content-Type':mime};
    if(versioned)headers['Cache-Control']='public, max-age=31536000, immutable';
    else if(brandImage)headers['Cache-Control']='private, max-age=3600';
    if(version&&extension==='.html')headers['X-DOON-Frontend-Version']=version;
    response=new Response(req.method==='HEAD'?null:await fs.readFile(target),{headers});
   }catch(error){if(error.code==='ENOENT')fail('文件不存在。',404);throw error;}
  }
  const outgoing=new Headers(security);for(const [name,value] of response.headers)outgoing.set(name,value);
  let payload=Buffer.from(await response.arrayBuffer());
  const acceptsGzip=String(req.headers['accept-encoding']||'').split(',').some(value=>/^\s*gzip\s*(?:;\s*q=(0(?:\.\d+)?|1(?:\.0+)?))?\s*$/.test(value)&&!/[;]\s*q=0(?:\.0*)?\s*$/.test(value));
  if(payload.length>=1024&&response.status===200&&!outgoing.has('Content-Encoding')&&/^(?:text\/|application\/json|image\/svg)/.test(outgoing.get('Content-Type')||'')){
   const vary=outgoing.get('Vary')||'';if(vary!=='*'&&!vary.toLowerCase().split(',').some(value=>value.trim()==='accept-encoding'))outgoing.set('Vary',[vary,'Accept-Encoding'].filter(Boolean).join(', '));
   if(acceptsGzip){try{
    if(immutableAsset){
     let zipped=immutableGzip.get(immutableAsset);
     if(!zipped){if(immutableGzip.size>=64)immutableGzip.clear();zipped=compress(payload,{level:4});immutableGzip.set(immutableAsset,zipped);}
     try{payload=await zipped;}catch(error){immutableGzip.delete(immutableAsset);throw error;}
    }else payload=await compress(payload,{level:4});
    outgoing.set('Content-Encoding','gzip');outgoing.set('Content-Length',String(payload.length));
   }catch{/* Compression is optional; keep the complete original response. */}}
  }
  res.writeHead(response.status,Object.fromEntries(outgoing));res.end(payload);
 }catch(e){const status=e.status||500;if(status===500)console.error('请求失败',e.message);res.writeHead(status,{...security,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:status===500?'服务暂不可用，请稍后重试。':e.message}));}
}
const server=localTLS?https.createServer({cert:await fs.readFile(process.env.DOON_TLS_CERT),key:await fs.readFile(process.env.DOON_TLS_KEY)},handle):http.createServer(handle);
server.requestTimeout=30000;server.headersTimeout=15000;server.maxHeadersCount=60;
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'网站已在运行，或端口被占用。':e.message);process.exitCode=1;});
server.listen(port,host,async()=>{
 const status={pid:process.pid,port,startedAt:new Date().toISOString(),localUrl:`${protocol}://${host==='::1'?'[::1]':'127.0.0.1'}:${port}`,...(reviewMode?{mode:'review',readOnly:true,asOf:reviewAsOf}:supplierOnly?{mode:'supplier',publicOrigin:gateway.origin}:employeeGateway?{mode:'employee',publicOrigin:employeeGateway.origin}:{lanUrls:addresses.map(a=>`${protocol}://${a}:${port}`)})};
 await fs.writeFile(path.join(dataDir,reviewMode?'review-server-status.json':supplierOnly?'supplier-server-status.json':'server-status.json'),JSON.stringify(status,null,2));console.log(JSON.stringify(status));
 supplierCatalogScheduler?.start();
 kingdeePendingScheduler?.start();
 mesDashboardScheduler?.start();
 if(!supplierOnly&&!reviewMode&&process.env.DOON_NO_AUTO_BACKUP!=='1')makeBackup().catch(e=>console.error('启动备份失败',e.message));
});
if(!supplierOnly&&!reviewMode&&process.env.DOON_NO_AUTO_BACKUP!=='1'){const timer=setInterval(()=>makeBackup().catch(e=>console.error('自动备份失败',e.message)),24*3600000);timer.unref();}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{supplierCatalogScheduler?.stop();kingdeePendingScheduler?.stop();mesDashboardScheduler?.stop();server.close(()=>{db.close();process.exit(0);});});
