import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {OrderWriteService} from '../dist/order-write.js';
import {store,session} from './helpers.mjs';

test('factory writes and imports refuse an old server before any mutation',async()=>{
 const state=await store();await state.setup('https://employee.test');await state.saveSession(session('https://employee.test'));
 const file=path.join(state.directory,'synthetic.json');await fs.writeFile(file,JSON.stringify({lineId:'o1'}));const requests=[];
 const service=new OrderWriteService(state,async(url,init)=>{requests.push({url,method:init.method});assert.equal(init.method,'GET');return Response.json(url.endsWith('/data')?{orders:[{id:'o1',version:1,customer:'C1'}]}:{items:[]});});
 await assert.rejects(service.saveFactory('draft',file,'0','1',randomUUID()),{code:'UNSUPPORTED_SERVER'});
 await assert.rejects(service.tableCommit(file),{code:'UNSUPPORTED_SERVER'});
 await assert.rejects(service.tablePreview(file,'nonexistent.xlsx'),{code:'UNSUPPORTED_SERVER'});
 assert.equal(requests.filter(row=>row.method==='POST').length,0);
});

test('factory transport loss does not retry or claim the order was saved',async()=>{
 const state=await store();await state.setup('https://employee.test');await state.saveSession(session('https://employee.test'));
 const file=path.join(state.directory,'synthetic.json');await fs.writeFile(file,JSON.stringify({lineId:'o1',sourceEnglish:'Synthetic'}));let writes=0;
 const service=new OrderWriteService(state,async(url,init)=>{if(init.method==='POST'){writes++;throw Error('Synthetic lost response');}return Response.json(url.endsWith('/data')?{orders:[{id:'o1',version:1,customer:'C1'}]}:{items:[],writeContract:'factory-order-version-token-v1'});});
 await assert.rejects(service.saveFactory('draft',file,'0','1',randomUUID()),error=>error.code==='CONNECTION_FAILED'&&error.details.outcomeUnknown===true&&error.details.retryable===false);assert.equal(writes,1);
});

test('delivery month uses login username candy and the dedicated PMC field',async()=>{
 const state=await store();await state.setup('https://employee.test');await state.saveSession(session('https://employee.test'));
 const file=path.join(state.directory,'delivery-month.json');
 const setInput=deliveryMonth=>fs.writeFile(file,JSON.stringify({id:'o1',deliveryMonth}));
 const posts=[];
 let username='candy',row={id:'o1',version:3,customer:'C1',orderNo:'SYNTHETIC',extra:{'V · 交期月':'26-12'},ledger:{columns:{V:'26-12'}}};
 const service=new OrderWriteService(state,async(url,init)=>{
  if(init.method==='POST'){
   assert(url.endsWith('/api/workspace/pmc-save'));
   const body=JSON.parse(init.body);
   posts.push(body);
   const [{value}]=body.changes;
   row={...row,version:row.version+1,extra:{'V · 交期月':value},ledger:{columns:{V:value}}};
   return Response.json({ok:true,count:1,orders:[row]});
  }
  return Response.json({me:{username},orders:[row]});
 });
 for(const [input,expected] of [['2027-01','27-1'],['　２０２７－０２　','27-2'],[' － ','-'],['',''],['27-12','27-12'],['  ','']]){
  await setInput(input);
  const version=row.version;
  const saved=await service.saveDeliveryMonth(file,String(version));
  assert.equal(saved.record.deliveryMonth,expected);
  assert.deepEqual(posts.at(-1),{changes:[{id:'o1',version,col:'V',value:expected}]});
 }
 await setInput('2027-13');
 await assert.rejects(service.saveDeliveryMonth(file,String(row.version)),{code:'INVALID_INPUT'});
 username='it_admin';
 await setInput('27-3');
 assert.equal((await service.saveDeliveryMonth(file,String(row.version))).record.deliveryMonth,'27-3');
 username='admin';
 await setInput('27-2');
 await assert.rejects(service.saveDeliveryMonth(file,String(row.version)),{code:'FORBIDDEN'});
 assert.equal(posts.length,7);
});
