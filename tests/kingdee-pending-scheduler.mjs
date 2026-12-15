import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
import {kingdeePendingScheduleConfig,createKingdeePendingScheduler} from '../standalone/kingdee-pending-job.mjs';
const settings={DOON_KINGDEE_PENDING_SYNC_ENABLED:'1',DOON_KINGDEE_READONLY_ENABLED:'1',DOON_KINGDEE_CLIENT_ID:'synthetic-client',DOON_KINGDEE_CLIENT_SECRET:'synthetic-secret',DOON_KINGDEE_INSTANCE_ID:'synthetic-instance',DOON_KINGDEE_ACCOUNT_ID:'synthetic-account'};
assert.equal(kingdeePendingScheduleConfig({}),null);
const config=kingdeePendingScheduleConfig(settings);assert.deepEqual(config.schedule,{kind:'daily',startMinute:480,count:2,spacingMinutes:240,dayInterval:1});
assert.notEqual(config.bindingHash,kingdeePendingScheduleConfig({...settings,DOON_KINGDEE_ACCOUNT_ID:'other'}).bindingHash);
function timers(){
 let queue=[];
 return {
  setTimeout(fn,ms){const t={fn,due:time+ms,unref(){}};queue.push(t);queue.sort((a,b)=>a.due-b.due);return t},
  clearTimeout(t){queue=queue.filter(x=>x!==t)},
  peek(){return {ms:queue[0].due-time}},
  async fire(){await queue.shift().fn()}
 };
}
const scheduleDb=new DatabaseSync(':memory:');let time=Date.parse('2026-01-02T07:59:00+08:00'),runs=0;
const logger={error(){},info(){}},ta=timers(),tb=timers();
const create=t=>createKingdeePendingScheduler({db:scheduleDb,config,clock:()=>time,timers:t,logger,runWorker:async()=>{runs++}});
const a=create(ta),b=create(tb);a.start();b.start();assert.equal(ta.peek().ms,60000);time+=60000;await ta.fire();await tb.fire();assert.equal(runs,1);assert.equal(ta.peek().ms,4*3600000);a.stop();b.stop();
time+=3600000;const tr=timers(),restart=create(tr);restart.start();assert.equal(tr.peek().ms,3*3600000);time+=3*3600000;await tr.fire();assert.equal(runs,2);assert.equal(tr.peek().ms,20*3600000);restart.stop();
time+=24*3600000;const tm=timers(),missed=create(tm);missed.start();assert.equal(tm.peek().ms,1000);await tm.fire();assert.equal(runs,3);
assert.equal(tm.peek().ms,10*3600000);missed.stop();
const weeklyTimers=timers(),triggers=[];
const scheduled=createKingdeePendingScheduler({db:scheduleDb,config,clock:()=>time,timers:weeklyTimers,logger,runWorker:async input=>triggers.push(input.weekly?'weekly':'daily')});
scheduled.start();
time=Date.parse('2026-01-03T22:00:00+08:00');
await weeklyTimers.fire();
assert.deepEqual(triggers,['weekly']);
assert.equal(weeklyTimers.peek().ms,10*3600000);
time+=10*3600000;
await weeklyTimers.fire();
assert.deepEqual(triggers,['weekly','daily']);
assert.equal(scheduleDb.prepare("SELECT last_result FROM kingdee_pending_weekly_status").get().last_result,'complete');
scheduled.stop();scheduleDb.close();

await fs.mkdir('test-output',{recursive:true});const db=new DatabaseSync(':memory:');
for(const name of (await fs.readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())db.exec(await fs.readFile('drizzle/'+name,'utf8'));
db.exec("INSERT OR IGNORE INTO workspace_revision VALUES('main',0);CREATE TABLE kingdee_pending_schedule_lease(id TEXT PRIMARY KEY,worker TEXT,fence INTEGER,expires_at INTEGER)");
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args}bind(...args){return new Statement(this.sql,args)}async first(){return db.prepare(this.sql).get(...this.args)||null}async all(){return {results:db.prepare(this.sql).all(...this.args)}}async run(){return db.prepare(this.sql).run(...this.args)}}
let failCommit='',calls=0,mode='ok';const blobs=new Map();
const batch=async statements=>{if(failCommit==='revision')db.exec("UPDATE workspace_revision SET revision=revision+1");if(failCommit==='lease')db.exec("UPDATE kingdee_pending_schedule_lease SET expires_at=0");db.exec('BEGIN');try{for(const s of statements){if(failCommit==='readback'&&s.sql.startsWith('UPDATE transaction_guards'))db.exec("DELETE FROM records WHERE kind='kingdee_pending_api_row'");db.prepare(s.sql).run(...s.args)}if(failCommit==='storage')throw Error('synthetic storage failure');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}};
globalThis.__pendingTestEnv={...settings,DB:{prepare:sql=>new Statement(sql),batch},BUCKET:{get:async key=>({body:blobs.get(key)})}};
await build({stdin:{contents:"export * from './lib/kingdee-pending-worker';export {appendKingdeeView} from './lib/kingdee-sync-records';export {kingdeePendingWindow} from './lib/kingdee-pending-scope';",resolveDir:process.cwd(),loader:'ts'},outfile:'test-output/kingdee-pending-worker-test.mjs',bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':process.cwd()},plugins:[{name:'synthetic',setup(b){b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},a=>({path:a.path,namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},a=>({contents:a.path==='cloudflare:workers'?'export const env=globalThis.__pendingTestEnv':'export async function getChatGPTUser(){return null}'}))}}]});
const {runKingdeePendingWorker:run,appendKingdeeView,kingdeePendingWindow}=await import('../test-output/kingdee-pending-worker-test.mjs');
assert.deepEqual(kingdeePendingWindow({revision:0,records:[]},{accountId:'synthetic-account'},Date.parse('2024-02-28T16:00:00Z')),{start:'2023-02-28',end:'2024-02-29',initial:true});
const lease={workerId:'synthetic-worker',fence:1};
const renew=()=>db.prepare("INSERT INTO kingdee_pending_schedule_lease VALUES('scheduler',?,?,?) ON CONFLICT(id) DO UPDATE SET worker=excluded.worker,fence=excluded.fence,expires_at=excluded.expires_at").run(lease.workerId,lease.fence,Date.now()+120000);
const rows=()=>db.prepare('SELECT data FROM records ORDER BY id').all().map(x=>JSON.parse(x.data));const insert=r=>db.prepare('INSERT INTO records VALUES(?,?,?)').run(r.id,r.kind,JSON.stringify(r));
const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),[year,month,day]=today.split('-').map(Number);
const anniversary=`${year-1}-${today.slice(5,7)}-${String(Math.min(day,new Date(Date.UTC(year-1,month,0)).getUTCDate())).padStart(2,'0')}`;
const dayAtOffset=days=>new Date(Date.parse(today+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const latestStart=dayAtOffset(-29),dateWindows=[];
const legacy={id:'legacy',kind:'purchase',po:'PO-30',itemCode:'MAT',supplier:'Synthetic supplier',unit:'件',note:'preserve'};insert(legacy);
const originals=JSON.stringify(rows());let count=91;const oldFetch=globalThis.fetch;
const order30Statuses={'whole-complete':['C','Z'],'whole-unexecuted':['Z','A'],'unknown-inbound':['?','Z'],'unknown-execution':['Z','?']};
const summary=i=>{
 let inbound=i<15?'C':'A',execution=i<15?'Z':i<30?'A':'Z';
 if(i===0)execution='?';
 if(i===30)[inbound,execution]=order30Statuses[mode]??['Z','Z'];
 if(i===31)execution='C';
 const billDate=i===32?dayAtOffset(-60):i===30?latestStart:today;
 return {id:String(i),bill_no:'PO-'+i,bill_date:billDate,bill_status:mode==='unapproved'&&i===30?'Z':'C',supplier_id:'SUP',supplier_number:'SYN-SUP-CODE',supplier_name:'Synthetic supplier',real_io_status:inbound,io_status:execution};
};
const linkedReceipt={id:'linked-inbound',bill_no:'SYN-INBOUND',bill_date:today,bill_status:'C',supplier_id:'SUP',supplier_number:'SYN-SUP-CODE'};
const manyReceipts=Array.from({length:301},(_,i)=>({...linkedReceipt,id:'receipt-'+i,bill_no:'SYN-'+i}));
const receiptRequests=[];
function returnDocuments(){
 const repeated=mode!=='return-received';
 const inbound=(id,days,qty,returned)=>({
  ...linkedReceipt,id,bill_no:'SYN-'+id,bill_date:dayAtOffset(days),
  material_entity:[{id:'row',seq:1,src_bill_type_id:'pur_bill_order',src_inter_id:'30',src_entry_id:'line-30',src_bill_no:'PO-30',
   material_number:'BL-SYN',unit_id:'main-unit',qty,base_qty:qty,return_qty:returned,aux_unit_id:'aux-unit',aux_qty:qty*2}]
 });
 const original=inbound('original',-3,10,2),replacement=inbound('replacement',-1,2,repeated?0.4:0);
 const refund=(source,days,qty,status='C')=>({
  ...linkedReceipt,id:'return-'+source.id,bill_no:'RET-'+source.id,bill_date:dayAtOffset(days),bill_status:status,
  material_entity:[{id:'row',seq:1,src_bill_type_id:'pur_bill_inbound',src_inter_id:source.id,src_entry_id:'row',src_bill_no:source.bill_no,
   material_number:'BL-SYN',unit_id:'main-unit',qty,base_qty:qty,aux_unit_id:'aux-unit',aux_qty:qty*2}]
 });
 const refunds=[refund(original,-2,2)];
 if(repeated)refunds.push(refund(replacement,0,0.4,mode==='return-unapproved'?'Z':'C'));
 return {pur_inbound:[replacement,original],pur_ret:refunds};
}
globalThis.fetch=async(input,init)=>{
 calls++;const u=new URL(input);
 if(u.pathname.endsWith('push_app_authorize'))return Response.json({code:200,data:[{clientId:settings.DOON_KINGDEE_CLIENT_ID,outerInstanceId:settings.DOON_KINGDEE_INSTANCE_ID,accountId:settings.DOON_KINGDEE_ACCOUNT_ID,status:1,appKey:'key',appSecret:'secret',domain:'https://tf.jdy.com'}]});
 if(u.pathname.endsWith('kingdee_auth_token'))return Response.json({errcode:0,data:{'app-token':'synthetic-token'}});
 assert.equal(init.method,'GET');
 if(u.pathname.endsWith('/pur_order')){assert.equal(u.searchParams.get('page_size'),'30');assert.equal(u.searchParams.get('bill_status'),'C');assert.equal(u.searchParams.get('io_status'),null);assert.equal(u.searchParams.get('real_io_status'),null);
  const start=u.searchParams.get('start_bill_date'),end=u.searchParams.get('end_bill_date');dateWindows.push([start,end]);
  const page=Number(u.searchParams.get('page')),eligible=Array.from({length:count},(_,i)=>summary(i)).filter(row=>row.bill_date>=start&&row.bill_date<=end),rs=eligible.slice((page-1)*30,page*30);
  if(mode==='short'&&page===2)rs.pop();if(mode==='duplicate'&&page===2)rs[0].id='0';
  if(mode==='source-race'&&page===1){const marker=rows().find(r=>r.kind==='kingdee_pending_sync_state');marker.otherWriter='synthetic-newer-sync';db.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify(marker),marker.id);db.exec('UPDATE workspace_revision SET revision=revision+1')}
  return Response.json({errcode:0,data:{count:eligible.length,page,page_size:30,current_page_size:rs.length,rows:rs}});}
 if(mode.startsWith('return-')&&!u.pathname.endsWith('/pur_order_detail')){
  const [,type,detail]=u.pathname.match(/^\/jdy\/v2\/scm\/(pur_inbound|pur_ret)(_detail)?$/);
  const documents=returnDocuments()[type];
  if(detail){
   const doc=documents.find(d=>d.id===u.searchParams.get('id'));
   assert(doc);
   if(mode==='return-incomplete'&&doc.id==='return-replacement')doc.material_entity=null;
   return Response.json({errcode:0,data:doc});
  }
  assert.equal(u.searchParams.get('supplier_number'),'SYN-SUP-CODE');
  assert.equal(u.searchParams.get('material_number'),'BL-SYN');
  assert.equal(u.searchParams.get('bill_status'),null);
  assert.equal(u.searchParams.get('page'),'1');assert.equal(u.searchParams.get('page_size'),'100');
  const headers=documents.map(({material_entity,...header})=>header);
  return Response.json({errcode:0,data:{count:headers.length,total_page:1,page:1,page_size:100,current_page_size:headers.length,rows:headers}});
 }
 if(u.pathname.endsWith('/pur_inbound')){
  assert.equal(u.searchParams.get('material_number'),'BL-SYN');assert.equal(u.searchParams.get('supplier_number'),'SYN-SUP-CODE');assert.equal(u.searchParams.get('start_bill_date'),latestStart);
  if(mode.startsWith('batch-')){
   const page=Number(u.searchParams.get('page')),headers=manyReceipts.slice((page-1)*100,page*100);
   if(mode==='batch-duplicate'&&page===4)headers[0]=manyReceipts[0];
   return Response.json({errcode:0,data:{count:301,total_page:4,page,page_size:100,current_page_size:headers.length,rows:headers}});
  }
  return Response.json({errcode:0,data:{count:mode==='receipt-incomplete'?2:1,total_page:1,page:1,page_size:Number(u.searchParams.get('page_size')),current_page_size:1,rows:[linkedReceipt]}});
 }
 if(u.pathname.endsWith('/pur_inbound_detail')){
  if(mode.startsWith('batch-')){
   const id=u.searchParams.get('id');
   receiptRequests.push(id);
   if(mode==='batch-retry'&&id==='receipt-298'&&receiptRequests.filter(v=>v===id).length===1)return new Response('',{status:503});
   if(mode==='batch-expired'&&id==='receipt-296')db.exec('UPDATE kingdee_pending_schedule_lease SET expires_at=0');
   const header=manyReceipts.find(h=>h.id===id);
   const material_entity=[{id:'receipt-row',src_bill_type_id:'pur_bill_order',src_inter_id:'30',src_entry_id:'line-30',material_number:'BL-SYN',qty:0.01,return_qty:0,unit_id:'main-unit',aux_qty:0.02,aux_unit_id:'aux-unit'}];
   return Response.json({errcode:0,data:{...header,material_entity}});
  }
  assert.equal(u.searchParams.get('id'),linkedReceipt.id);
  const material_entity=[{id:'linked-row',src_bill_type_id:'pur_bill_order',src_inter_id:'30',src_entry_id:'line-30',material_number:'BL-SYN',qty:9.6,return_qty:0,unit_id:'main-unit',aux_qty:19.05,aux_unit_id:'aux-unit'}];
  return Response.json({errcode:0,data:{...linkedReceipt,material_entity}});
 }
 assert.equal(u.pathname,'/jdy/v2/scm/pur_order_detail');const id=Number(u.searchParams.get('id'));assert(id>=30);const s=summary(id);assert.notEqual(s.io_status,'A');
 const returned=id===30&&mode.startsWith('return-'),received=returned&&mode==='return-received';
 const linked=id===30&&(returned||mode.startsWith('batch-')||['receipt-linked','receipt-incomplete'].includes(mode));
 return Response.json({errcode:0,data:{...s,id:mode==='identity'&&id===30?'wrong':s.id,bill_close_state:'C',material_entity:[{
  id:'line-'+id,material_number:'MAT',material_name:'Synthetic item',unit_name:mode==='missing-field'&&id===30?'':'件',qty:mode==='changed'&&id===30?20:10,delivery_date:'2026-01-05',
  entry_realio_status:id===31||mode==='line-complete'&&id===30?'C':mode==='unknown-line-inbound'&&id===30?'UNKNOWN':id===30?'Z':'A',entry_ios_tatus:id===31?'A':'C',close_state:'1',
  ...(linked?{material_number:'BL-SYN',in_qty:mode.startsWith('batch-')?3.01:9.6,return_qty:0,return_qty_unit:0,unit_id:'main-unit',aux_unit_name:'箱',aux_qty:20,aux_unit_id:'aux-unit'}:{}),
  ...(returned?{base_qty:10,return_qty:received?2:2.4,in_qty:received?10:9.6,un_out_qty:received?0:0.4,
   entry_realio_status:received?'C':'Z',entry_ios_tatus:received?'C':'Z',close_state:received?'0':'1'}:{}),
 }]}});
};
try{
 globalThis.__pendingTestEnv.DOON_KINGDEE_PENDING_SYNC_ENABLED='0';await assert.rejects(()=>run({requestId:randomUUID(),lease}));assert.equal(calls,0);globalThis.__pendingTestEnv.DOON_KINGDEE_PENDING_SYNC_ENABLED='1';renew();
 const requestId=randomUUID(),first=await run({requestId,lease});assert.deepEqual(first,{inserted:61,existing:0,held:0,changed:0,removed:0,total:61});const firstRows=rows().filter(r=>r.kind==='kingdee_pending_api_row');assert.equal(firstRows.length,61);assert.equal(firstRows.find(r=>r.row.values[14]==='30').row.values[11],'部分入库');assert.equal(firstRows.find(r=>r.row.values[14]==='31').row.values[11],'全部入库');assert.deepEqual(rows().find(r=>r.id==='legacy'),legacy);
 assert.deepEqual(dateWindows,Array.from({length:4},()=>[anniversary,today]));
 const olderRow=firstRows.find(r=>r.row.values[14]==='32');assert.equal(olderRow.row.values[1],dayAtOffset(-60));
 const beforeRepeat=JSON.stringify(rows()),beforeCalls=calls;assert.deepEqual(await run({requestId,lease}),first);assert.equal(calls,beforeCalls);assert.equal(JSON.stringify(rows()),beforeRepeat);
 const beforeRolling=dateWindows.length,rolling=await run({requestId:randomUUID(),lease});assert.equal(rolling.inserted,0);assert.equal(rolling.total,60);assert.equal(rolling.removed,0);assert.deepEqual(dateWindows.slice(beforeRolling),Array.from({length:3},()=>[latestStart,today]));
 assert.deepEqual(rows().find(r=>r.id===olderRow.id),olderRow);
 mode='receipt-linked';assert.equal((await run({requestId:randomUUID(),lease})).changed,1);
 const linkedAmounts=()=>{
  const view=appendKingdeeView({revision:0,records:rows()},undefined,[]),line=view.rows.find(r=>r.values[view.headers.indexOf('金蝶单据 ID')]==='30');
  return ['已入库数量','已入库辅助数量'].map(header=>line.displayValues[view.headers.indexOf(header)]);
 };
 assert.deepEqual(linkedAmounts(),['9.6','19.05']);
 for(const failure of ['receipt-incomplete','batch-duplicate','batch-expired']){
  mode=failure;const before=JSON.stringify(rows());
  await assert.rejects(()=>run({requestId:randomUUID(),lease,weekly:true}),failure==='batch-expired'?/租约/:/入库/);
  assert.equal(JSON.stringify(rows()),before);
  assert.deepEqual(linkedAmounts(),['9.6','19.05']);
  assert.deepEqual(rows().find(r=>r.id===olderRow.id),olderRow);
  renew();
 }
 const weeklyId=randomUUID(),startWeekly=dateWindows.length;
 mode='batch-retry';receiptRequests.length=0;
 const weeklyResult=await run({requestId:weeklyId,lease,weekly:true});
 assert.equal(weeklyResult.total,61);
 assert.deepEqual(dateWindows.slice(startWeekly),Array.from({length:4},()=>[anniversary,today]));
 assert.deepEqual(linkedAmounts(),['3.01','6.02']);
 assert.equal(new Set(receiptRequests).size,301);
 assert.equal(receiptRequests.length,302);
 const weeklyReceipt=rows().find(r=>r.kind==='kingdee_pending_schedule_receipt'&&r.weekly);
 assert.deepEqual(weeklyReceipt.receiptReads,{requests:306,batches:2,retries:1});
 const afterWeeklyCalls=calls;
 assert.deepEqual(await run({requestId:weeklyId,lease,weekly:true}),weeklyResult);
 await assert.rejects(()=>run({requestId:weeklyId,lease}),/冲突/);
 assert.equal(calls,afterWeeklyCalls);
 for(const [scenario,expected,requests] of [['return-received',['10','20'],5],['return-repeated',['9.6','19.2'],6]]){
  mode=scenario;
  const input={requestId:randomUUID(),lease,weekly:true};
  const result=await run(input);
  assert.equal(result.changed,1);
  assert.deepEqual(linkedAmounts(),expected);
  const line=rows().find(r=>r.kind==='kingdee_pending_api_row'&&r.row.values[14]==='30');
  const receipt=rows().find(r=>r.id===line.batchId);
  assert.equal(receipt.weekly,true);
  assert.deepEqual(receipt.receiptReads,{requests,batches:1,retries:0});
  const after=calls;
  assert.deepEqual(await run(input),result);
  assert.equal(calls,after);
 }
 mode='return-incomplete';
 const beforeReturns=JSON.stringify(rows());
 await assert.rejects(()=>run({requestId:randomUUID(),lease,weekly:true}),/退货|入库/);
 assert.equal(JSON.stringify(rows()),beforeReturns);
 assert.deepEqual(linkedAmounts(),['9.6','19.2']);
 mode='return-unapproved';
 assert.equal((await run({requestId:randomUUID(),lease,weekly:true})).changed,1);
 assert.deepEqual(linkedAmounts(),['','']);
 console.log('PASS weekly receipts: same-order replacement, another return, net quantities, replay, incomplete and unapproved returns');
 const sameAccount={...settings,accountId:settings.DOON_KINGDEE_ACCOUNT_ID,clientId:settings.DOON_KINGDEE_CLIENT_ID,instanceId:settings.DOON_KINGDEE_INSTANCE_ID};
 const oldest=structuredClone(olderRow);oldest.row.values[1]=dayAtOffset(-400);
 const foreignOld=structuredClone(oldest);foreignOld.accountId='other';foreignOld.row.values[1]=dayAtOffset(-500);
 const state={revision:0,records:[oldest,foreignOld,rows().find(r=>r.kind==='kingdee_pending_sync_state')]};
 const foreignMarker={...state.records[2],accountId:'other',committedRevision:state.records[2].committedRevision+1};
 const boundView=appendKingdeeView({...state,records:[...state.records,foreignMarker]},undefined,[]);
 assert.equal(boundView.rows.length,1);
 assert.equal(boundView.rows[0].values[boundView.headers.indexOf('金蝶账套 ID')],sameAccount.accountId);
 assert.equal(appendKingdeeView({...state,records:[foreignOld,foreignMarker]},undefined,[]).rows.length,0);
 assert.equal(kingdeePendingWindow(state,sameAccount,Date.now(),true).start,dayAtOffset(-400));
 assert.equal(kingdeePendingWindow(state,sameAccount,Date.now()).start,latestStart);
 mode='receipt-linked';assert.equal((await run({requestId:randomUUID(),lease})).changed,1);assert.deepEqual(linkedAmounts(),['9.6','19.05']);
 mode='changed';assert.equal((await run({requestId:randomUUID(),lease})).changed,1);assert.equal(rows().find(r=>r.kind==='kingdee_pending_api_row'&&r.row.values[14]==='30').row.values[9],'20');assert.equal(rows().filter(r=>r.kind==='kingdee_pending_schedule_issue').length,0);assert.equal((await run({requestId:randomUUID(),lease})).changed,0);
 const copiedRow=rows().find(r=>r.kind==='kingdee_pending_api_row');insert({id:'kingdee_pending_schedule_issue_old_copy',kind:'kingdee_pending_schedule_issue',recordId:copiedRow.id,row:copiedRow.row});await run({requestId:randomUUID(),lease});assert(!rows().some(r=>r.kind==='kingdee_pending_schedule_issue'));
 const marker=rows().find(r=>r.kind==='kingdee_pending_sync_state'),collision={...marker,kind:'unrelated'};db.prepare('UPDATE records SET kind=?,data=? WHERE id=?').run(collision.kind,JSON.stringify(collision),marker.id);const collisionState=JSON.stringify(rows());await assert.rejects(()=>run({requestId:randomUUID(),lease}));assert.equal(JSON.stringify(rows()),collisionState);db.prepare('UPDATE records SET kind=?,data=? WHERE id=?').run(marker.kind,JSON.stringify(marker),marker.id);
 for(const excluded of ['whole-unexecuted','whole-complete']){
  mode=excluded;assert.equal((await run({requestId:randomUUID(),lease})).removed,1);assert(!rows().some(r=>r.kind==='kingdee_pending_api_row'&&r.row.values[14]==='30'));
  const beforeReplay=calls;assert.deepEqual(await run({requestId,lease}),first);assert.equal(calls,beforeReplay);
  mode='ok';assert.equal((await run({requestId:randomUUID(),lease})).inserted,1);
 }
 for(const [lineStatus,shown] of [['line-complete','全部入库'],['unknown-line-inbound','待核查（UNKNOWN）']]){
  mode=lineStatus;const result=await run({requestId:randomUUID(),lease});assert.equal(result.removed,0);assert.equal(result.changed,1);assert.equal(rows().find(r=>r.kind==='kingdee_pending_api_row'&&r.row.values[14]==='30').row.values[11],shown);
 }
 for(const failure of ['short','duplicate','unapproved','identity','unknown-execution','unknown-inbound','missing-field']){mode=failure;const before=JSON.stringify(rows());await assert.rejects(()=>run({requestId:randomUUID(),lease}));assert.equal(JSON.stringify(rows()),before);}mode='ok';count++;
 const beforeRace=rows().filter(r=>r.kind!=='kingdee_pending_sync_state');mode='source-race';await assert.rejects(()=>run({requestId:randomUUID(),lease}));assert.deepEqual(rows().filter(r=>r.kind!=='kingdee_pending_sync_state'),beforeRace);assert.equal(rows().find(r=>r.kind==='kingdee_pending_sync_state').otherWriter,'synthetic-newer-sync');mode='ok';
 for(const failure of ['revision','lease','storage','readback']){renew();failCommit=failure;const before=JSON.stringify(rows());await assert.rejects(()=>run({requestId:randomUUID(),lease}));assert.equal(JSON.stringify(rows()),before);}failCommit='';renew();
 assert.equal((await run({requestId:randomUUID(),lease})).inserted,1);
 const text=JSON.stringify([{rowType:'data',values:['PO-92','MAT','Synthetic supplier','件']}]);blobs.set('synthetic',text);insert({id:'snapshot',kind:'kingdee_pending_snapshot',rowsKey:'synthetic',rowsHash:createHash('sha256').update(text).digest('hex'),headers:['单据编号','商品编码','供应商','单位']});count++;
 assert.equal((await run({requestId:randomUUID(),lease})).inserted,1);assert.equal(JSON.stringify(rows().filter(r=>r.id==='legacy')),originals);
 count--;assert.equal((await run({requestId:randomUUID(),lease})).removed,1);assert(!rows().some(r=>r.kind==='kingdee_pending_api_row'&&r.row.values[14]==='92'));
 const foreign={...rows().find(r=>r.kind==='kingdee_pending_api_row'),id:'foreign-cache',accountId:'other-account'};insert(foreign);
 count=0;assert.equal((await run({requestId:randomUUID(),lease})).removed,61);assert.deepEqual(rows().filter(r=>r.kind==='kingdee_pending_api_row'),[foreign,olderRow]);assert(rows().some(r=>r.id==='snapshot'));assert.equal(JSON.stringify(rows().filter(r=>r.id==='legacy')),originals);
 const retainedView=appendKingdeeView({revision:0,records:rows()},rows().find(r=>r.id==='snapshot'),JSON.parse(text));assert.equal(retainedView.rows.length,1);assert.equal(retainedView.rows[0].values[retainedView.headers.indexOf('单据编号')],'PO-32');assert.equal(retainedView.metadata.rowCount,1);assert.equal(retainedView.metadata.syncMode,'full');assert.equal(retainedView.metadata.importedAt,rows().find(r=>r.kind==='kingdee_pending_sync_state').createdAt);assert(retainedView.metadata.fullSyncedAt);
 const beforeExpired=calls;db.exec("UPDATE kingdee_pending_schedule_lease SET expires_at=0");await assert.rejects(()=>run({requestId:randomUUID(),lease}));assert.equal(calls,beforeExpired);
}finally{globalThis.fetch=oldFetch;db.close()}
console.log('PASS pending scheduler: whole-order scope, year bootstrap, 30-day reconciliation, older rows retained, account isolation, replay and failure rollback');
