import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp} from 'node:fs/promises';
import {createServer} from 'node:net';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';

const dist=path.resolve(process.env.DOON_BUILD_DIR||'lan-dist'),dir=await mkdtemp(path.resolve('test-output/pending-scheduler-server-'));
let port;
do{
 const probe=createServer();
 await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
 port=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
}while(port===8787||port===8797);
const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_/i.test(name)));
Object.assign(env,{DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1',DOON_SYNTHETIC_ONLY:'1',DOON_KINGDEE_READONLY_ENABLED:'0'});
async function start(extra={},headers={}){
 const child=spawn(process.execPath,[path.join(dist,'server.mjs')],{env:{...env,...extra},stdio:'pipe',windowsHide:true});let exited=false,output='',lastStatus='unreachable';const done=new Promise(resolve=>child.once('exit',code=>{exited=true;resolve(code)}));child.stdout.on('data',chunk=>{output+=chunk});child.stderr.on('data',chunk=>{output+=chunk});
 for(let i=0;i<100&&!exited;i++){try{const status=await new Promise((resolve,reject)=>http.get({hostname:'127.0.0.1',port,path:'/health',headers},res=>{res.resume();resolve(res.statusCode)}).on('error',reject));lastStatus=String(status);if(status===200)return {child,done,getOutput:()=>output}}catch{}await new Promise(resolve=>setTimeout(resolve,50));}
 if(!exited)child.kill();await done;throw Error('Synthetic server did not start ('+lastStatus+'): '+output.slice(0,1000));
}
async function stop(server){server.child.kill();await server.done;}
async function expectOutput(server,message){for(let i=0;i<40;i++){if(server.getOutput().includes(message))return;await new Promise(resolve=>setTimeout(resolve,25));}assert(server.getOutput().includes(message));}

const enabled={DOON_KINGDEE_PENDING_SYNC_ENABLED:'1'};
const statuses={daily:'kingdee_pending_schedule_status',weekly:'kingdee_pending_weekly_status'};
const tables=['kingdee_pending_schedule_lease',...Object.values(statuses).flatMap(name=>[name,name+'_registration'])];
function checkSchedules(active){
 const db=new DatabaseSync(path.join(dir,'workspace.sqlite'),{readOnly:true});
 try{
  const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  for(const table of tables)assert.equal(Boolean(exists.get(table)),active,table);
  assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind IN ('kingdee_pending_api_row','kingdee_pending_sync_state')").get().n,0);
  if(!active)return;
  return Object.entries(statuses).map(([mode,table])=>{
   assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE last_result='complete'`).get().n,0);
   const rows=db.prepare(`SELECT mode,binding_hash,registered_at FROM ${table}_registration`).all();
   assert.equal(rows.length,1);
   assert.equal(rows[0].mode,mode);
   return rows[0];
  });
 }finally{db.close();}
}
for(const [extra,headers] of [
 [{}],
 [{DOON_KINGDEE_PENDING_SYNC_ENABLED:'0'}],
 [{...enabled,DOON_REVIEW_MODE:'1'}],
 [{...enabled,DOON_SERVER_MODE:'supplier',DOON_SUPPLIER_PUBLIC_ORIGIN:'https://example.test'},{Host:'example.test','X-Forwarded-Proto':'https'}]
]){
 const server=await start(extra,headers);
 try{
  if(extra.DOON_KINGDEE_PENDING_SYNC_ENABLED==='1')await expectOutput(server,'当前入口未启动金蝶采购未上货定时同步');
 }finally{await stop(server);}
 checkSchedules(false);
}
async function startEnabled(){
 const server=await start(enabled);
 try{await new Promise(resolve=>setTimeout(resolve,1500));}finally{await stop(server);}
 return checkSchedules(true);
}
const registered=await startEnabled();
assert.equal(registered[0].binding_hash,registered[1].binding_hash);
assert.deepEqual(await startEnabled(),registered);
console.log('PASS pending schedules: daily and weekly registrations persist, default/off/review/supplier never schedule, no business writes');
