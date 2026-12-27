import {buildServer} from './build-server.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {spawn,execFileSync} from 'node:child_process';

const dir=await fs.mkdtemp(path.resolve('test-output/srm-gateway-'));
const build=path.join(dir,'build'),dataDir=path.join(dir,'data');
await fs.mkdir(build,{recursive:true});await fs.mkdir(path.join(build,'client','assets'),{recursive:true});
await buildServer({root:process.cwd(),out:build});
await fs.writeFile(path.join(build,'client','index.html'),'<html><body>synthetic shared login</body></html>');
await fs.writeFile(path.join(build,'client','assets','test.js'),'/* synthetic asset */');
await fs.writeFile(path.join(build,'workspace-api.mjs'),`import {context,db,saveRecords} from './runtime.mjs';
export async function GET(req,ctx){const {action}=await ctx.params;const current=context.getStore();if(action==='data'||action==='srm-data')return Response.json({role:current.member.role,supplierId:current.member.supplierId||null});return Response.json({error:'synthetic handler not found'}, {status:404});}
export async function POST(req,ctx){const {action}=await ctx.params;const body=await req.json();if(action==='member'||action==='supplier-save'){const row=db.prepare('SELECT data FROM records WHERE id=?').get(body.id);if(!row)return Response.json({error:'missing'}, {status:404});saveRecords([{...JSON.parse(row.data),active:body.active}]);return Response.json({ok:true});}return Response.json({error:'synthetic handler not found'}, {status:404});}
`);
await fs.writeFile(path.join(build,'seed.mjs'),`import {db,saveRecords,memberFor} from './runtime.mjs';import {createAccount} from './auth.mjs';
saveRecords([{id:'supplier_alpha',kind:'supplier',name:'Synthetic Alpha',active:true},{id:'supplier_inactive',kind:'supplier',name:'Synthetic Inactive',active:false}]);
const admin=await createAccount({username:'admin',name:'Synthetic Admin',role:'admin',password:'Synthetic-Admin-2026!'},null,{owner:true});db.prepare('UPDATE local_accounts SET must_change=0 WHERE member_id=?').run(admin.memberId);console.log(JSON.stringify(admin));db.close();`);
const baseEnv={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_(KINGDEE|MES|IE|DEEPSEEK)_/i.test(name))),DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_DATA_DIR:dataDir,DOON_NO_AUTO_BACKUP:'1'};
delete baseEnv.DOON_TLS_CERT;delete baseEnv.DOON_TLS_KEY;delete baseEnv.DOON_SERVER_MODE;delete baseEnv.DOON_EMPLOYEE_PUBLIC_ORIGIN;
const seeded=JSON.parse(execFileSync(process.execPath,[path.join(build,'seed.mjs')],{env:baseEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}));
async function freePort(){return new Promise((resolve,reject)=>{const server=net.createServer();server.on('error',reject);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port));});});}

const port=await freePort(),origin='http://127.0.0.1:'+port;
const child=spawn(process.execPath,[path.join(build,'server.mjs')],{
 env:{...baseEnv,DOON_HOST:'127.0.0.1',DOON_PORT:String(port)},windowsHide:true,stdio:'ignore'
});
const request=(route,body,cookie='')=>fetch(origin+route,{
 headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},method:body===undefined?'GET':'POST',body:JSON.stringify(body)
});
async function ok(route,body,cookie=''){
 const res=await request(route,body,cookie);
 assert.equal(res.status,200,route);
 return {res,value:await res.json()};
}
function cookieOf(res){return res.headers.get('set-cookie').split(';')[0];}
try{
 for(let n=0;n<100;n++){
  if(await fetch(origin+'/health').then(r=>r.ok,()=>false))break;
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 const adminCookie=cookieOf((await ok('/api/auth/login',{username:'admin',password:'Synthetic-Admin-2026!'})).res);
 for(const supplierId of ['missing','supplier_inactive'])assert.equal((await request('/api/auth/accounts',{username:'bad'+supplierId.replace('_',''),name:'Synthetic Invalid',password:'Synthetic-Supplier-2026!',role:'supplier',supplierId},adminCookie)).status,400);
 const created=await ok('/api/auth/accounts',{username:'alpha',name:'Synthetic Supplier',password:'Synthetic-Supplier-2026!',role:'supplier',supplierId:'supplier_alpha',orderScope:'all',customers:['SHOULD-BE-REMOVED'],departments:['finished']},adminCookie);
 await fs.writeFile(path.join(build,'inspect-member.mjs'),`import {db} from './runtime.mjs';const row=db.prepare("SELECT data FROM records WHERE id=? AND kind='member'").get(process.argv[2]);const {role,supplierId,orderScope,customers,departments}=JSON.parse(row.data);console.log(JSON.stringify({role,supplierId,orderScope,customers,departments}));db.close();`);
 const member=JSON.parse(execFileSync(process.execPath,[path.join(build,'inspect-member.mjs'),created.value.memberId],{env:baseEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}));
 assert.deepEqual(member,{role:'supplier',supplierId:'supplier_alpha',orderScope:'assigned',customers:[],departments:[]});
 console.log('PASS Supplier accounts require an active master and cannot inherit internal customer, department or all-order scope');
 const signed=await ok('/api/auth/login',{username:'alpha',password:'Synthetic-Supplier-2026!'});let publicCookie=cookieOf(signed.res);
 assert.equal(signed.value.user.role,'supplier');assert.equal(signed.value.user.supplierId,'supplier_alpha');assert(signed.value.user.mustChange);

 assert.equal(signed.value.user.personnelType,'external');
 assert.equal((await request('/api/workspace/srm-data',undefined,publicCookie)).status,403);
 const changed=await ok('/api/auth/password',{currentPassword:'Synthetic-Supplier-2026!',password:'Synthetic-Supplier-Personal!'},publicCookie);
 assert.equal((await ok('/api/auth/session',undefined,publicCookie)).value.user,null);
 publicCookie=cookieOf(changed.res);
 assert.equal((await ok('/api/workspace/srm-data',undefined,publicCookie)).value.supplierId,'supplier_alpha');
 const roles=['supplier','admin','programmer','clerk'];
 for(const role of roles){
  let cookie=publicCookie;
  if(role!=='supplier'){
   const username='outside_'+role,password='Synthetic-Outside-2026!';
   await ok('/api/auth/accounts',{username,name:'Outside '+role,role,personnelType:'external',password},adminCookie);
   const signed=await ok('/api/auth/login',{username,password});
   cookie=cookieOf((await ok('/api/auth/password',{currentPassword:password,password:password+'changed'},cookieOf(signed.res))).res);
   assert.equal((await ok('/api/workspace/srm-data',undefined,cookie)).value.role,role);
   assert.equal((await request('/api/auth/cli-login',{username,password:password+'changed'})).status,401);
  }
  for(const route of ['workspace/data','workspace/finished-supplier-data','workspace/ie-srm-data','auth/accounts','auth/maintenance','auth/backup','auth/history','cli-update/latest']){
   assert.equal((await request('/api/'+route,undefined,cookie)).status,403);
  }
  assert.equal((await request('/api/workspace/member',{id:seeded.memberId,active:false},cookie)).status,403);
 }
 console.log('PASS all external roles restricted to SRM, including admin and programmer');
 await ok('/api/workspace/member',{id:created.value.memberId,active:false},adminCookie);
 assert.equal((await ok('/api/auth/session',undefined,publicCookie)).value.user,null);
 await ok('/api/workspace/member',{id:created.value.memberId,active:true},adminCookie);
 assert.equal((await ok('/api/auth/session',undefined,publicCookie)).value.user,null);


 let resumed=await ok('/api/auth/login',{username:'alpha',password:'Synthetic-Supplier-Personal!'});publicCookie=cookieOf(resumed.res);
 await ok('/api/workspace/supplier-save',{id:'supplier_alpha',active:false},adminCookie);
 assert.equal((await ok('/api/auth/session',undefined,publicCookie)).value.user,null);

 assert.equal((await request('/api/auth/login',{username:'alpha',password:'Synthetic-Supplier-Personal!'})).status,401);
 await ok('/api/workspace/supplier-save',{id:'supplier_alpha',active:true},adminCookie);
 assert.equal((await ok('/api/auth/session',undefined,publicCookie)).value.user,null);
 console.log('PASS revoked supplier and member sessions never resume');
}finally{
 if(child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve));}
}
