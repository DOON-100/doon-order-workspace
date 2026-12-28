import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createProcessChangeHarness} from './helpers/process-change-harness.mjs';
import {historicalIeQuoteRecords} from './helpers/historical-ie-quote.mjs';
import {sourceFixture} from './helpers/ie-quote-source-fixture.mjs';

const t=await createProcessChangeHarness();
try{
 const endpoint='customer-quote-engineering';
 const ok=async(action,body,member=t.admin,team='')=>{
  const res=await t.request(action,body,member,undefined,{'X-Workspace-Team':team});
  const payload=await res.json();
  assert.equal(res.status,200,payload.error);
  if(action===endpoint){
   assert.match(res.headers.get('Cache-Control'),/no-store/);
   assert.match(res.headers.get('Vary'),/X-Workspace-Team/i);
   assert(res.headers.has('X-Workspace-Revision'));
  }
  return payload;
 };
 const read=(member,team)=>ok(endpoint,undefined,member,team);
 const employee=(id,role)=>({...t.viewer,id,userId:id,username:id,email:id+'@example.invalid',name:id,role});
 const sales=employee('SYN-SALES','sales'),service=employee('SYN-SERVICE','clerk');
 const approver=employee('SYN-APPROVER','admin');
 const access={id:'SYN-ACCESS',kind:'customer_quote_access',memberIds:[sales.id,service.id],
  internalMemberIds:[sales.id,service.id],aliasesByMember:{}};
 const policy={id:'SYN-POLICY',kind:'ie_quote_policy',version:1,engineerMemberId:t.admin.id,
  reviewerMemberId:t.other.id,finalApproverMemberId:approver.id};
 const a={...t.rows().find(row=>row.kind==='customer_account'),quoteMemberIds:access.memberIds,
  serviceMemberIds:[service.id],salesMemberIds:[sales.id]};
 const b={...a,id:'SYN-B',customer:'其他合成客户',customerCode:'SYN-B',quoteMemberIds:[],serviceMemberIds:[],salesMemberIds:[]};
 const team={id:'SYN-TEAM',kind:'customer_project_team',customerIds:[a.id],active:true};
 for(const row of [sales,service,approver,a,b,policy,access,team])t.put(row);
 assert.deepEqual(await read(),{canView:true,items:[]});
 assert.equal((await t.request(endpoint,undefined,t.viewer)).status,403);
 assert.equal((await t.request(endpoint,undefined,sales,undefined,{'X-Workspace-Team':'missing'})).status,403);

 const line=(id,color)=>({id,color,model:'SYN-FRAME',drawingNo:'SYN-D',customerModel:'SYN-MODEL',
  quantityMin:100,quantityMax:null,structureNotes:'结构说明',scopeNotes:'供货范围',processes:[],outsourcing:[],
  materials:[{id:'m',name:'合成物料',basePrice:0,usage:1,coefficient:1,notApplicable:false,notes:'测试零价保留'}]});
 const fields={customerAccountId:a.id,quoteNo:'SYN-LEGACY',materialPricingMode:'checklist',
  exchangeRateCnyPerUsd:7,tooling:[],lines:[line('l1','C01'),line('l2','C02')],notes:'工程复核备注'.repeat(300)};
 const [legacy,revision]=await historicalIeQuoteRecords({account:a,member:t.admin,fields});
 t.put(legacy);t.put(revision);
 const released={...legacy,id:'SYN-RELEASED',status:'released',quoteNo:'SYN-PUBLIC',version:3};
 t.put(released);
 t.put({...released,id:'SYN-PRIVATE',customerAccountId:b.id,customerCode:b.customerCode,customerName:b.customer});
 assert.deepEqual((await read(sales)).items.map(r=>r.id),[released.id]);
 assert.deepEqual(await read(service),{canView:false,items:[]});
 t.put({...access,internalMemberIds:[]});
 assert.deepEqual(await read(sales),{canView:false,items:[]});
 t.put(access);
 assert.deepEqual((await read(t.admin,'__ungrouped')).items.map(r=>r.id),['SYN-PRIVATE']);
 const summary=(await read(t.admin,team.id)).items;
 assert.equal(summary.length,2);
 const q=summary.find(r=>r.id===legacy.id);
 assert.equal(q.status,'工程草稿');
 assert.equal(q.version,1);
 assert.equal(q.notes,fields.notes);
 assert.deepEqual(q.lines.map(r=>r.color),['C01','C02']);
 assert.match(q.lines[0].notes,/结构说明\n供货范围\n合成物料 · 测试零价保留/);
 assert.equal(q.lines[0].quantityMax,null);
 assert.equal(q.lines[0].factoryCny,legacy.costs.lines[0].factoryPriceCny);
 assert.equal(q.lines[0].saleCny,null);
 assert.doesNotMatch(JSON.stringify(summary),/basePrice|costs|materials|preparedByIds|attachmentRefs/);

 const source=sourceFixture(a,{rackIncluded:false});
 Object.assign(source.materials[1],{unitStatus:'confirmed',unit:'件',candidateUnit:'',alternateUnit:''});
 t.put(source);
 const initial=await ok('ie-quote-sources?id='+source.id);
 const business={reference:'SYN-DESK',terms:'合成条款',title:'合成抬头',sales:'合成业务',currency:'CNY',customerModel:'SYN-CM'};
 const save=(prior,change)=>ok('ie-quote-source-save',{basisKey:prior.basisKey,draftVersion:prior.draft?.version??0,
  input:{...prior.input,business,priceOverride:{currency:'CNY',unitPrice:40},discountPercent:10,...change}});
 const first=await save(initial,{quantity:120});
 const latest=await save(first,{quantity:130});
 const current=async(member=t.admin)=>(await read(member,team.id)).items.filter(r=>r.source==='desk');
 const drafts=await current();
 assert.equal(drafts.length,1);
 assert.equal(drafts[0].version,2);
 assert.equal(drafts[0].sourceId,source.id);
 assert.equal(drafts[0].quoteNo,business.reference);
 assert.equal(drafts[0].status,'核价草稿');
 assert.equal(drafts[0].lines[0].quantityMin,130);
 assert.equal(drafts[0].lines[0].saleCny,36);
 assert.equal(drafts[0].lines[0].costCny,latest.trial.amounts.cost);
 assert.equal(drafts[0].lines[0].factoryCny,null);
 assert.match(drafts[0].notes,/合成条款/);
 assert.deepEqual(await current(sales),[]);
 assert.doesNotMatch(JSON.stringify(drafts),/snapshotHash|sourceDigest|sha256|basisKey|input|trial|rfq|supplier/);
 for(const [action,member] of [['submit',t.admin],['review',t.other],['price',t.admin],['approve',approver]]){
  const {id,basisKey,draftVersion,version}=await ok('ie-desk-flow?id='+source.id,undefined,member);
  await ok('ie-desk-flow',{action,currency:'CNY',targets:[{id,basisKey,draftVersion,version}],note:'核对完成'},member);
  assert.equal((await current(sales)).length,action==='approve'?1:0);
 }
 const before=t.rows();
 assert.equal((await current(sales))[0].status,'已批准');
 assert.deepEqual(await current(service),[]);
 assert.deepEqual((await read(t.admin,'__ungrouped')).items.map(r=>r.id),['SYN-PRIVATE']);
 assert.deepEqual(t.rows(),before);
 t.put({...policy,version:2});
 assert.deepEqual(await current(sales),[]);
 assert.equal((await current())[0].status,'核价草稿');
 t.put(policy);
 await save(latest,{quantity:140});
 assert.deepEqual(await current(sales),[]);
 const draft=t.rows().find(row=>row.id===drafts[0].id);
 t.put({...draft,snapshotHash:'0'.repeat(64)});
 assert.deepEqual(await current(),[]);
 t.put({...draft,customerAccountId:b.id});
 assert.deepEqual(await current(),[]);
 t.put(draft);
 await ok('ie-desk-manage',{requestId:randomUUID(),change:{action:'archive',
  target:{id:source.id,version:source.version,profileVersion:0,draftVersion:draft.version}}});
 assert.deepEqual(await current(),[]);
 console.log('PASS 销售报价只读引用当前工程及核价版本，校验审批依据、内部权限、客户责任、工作组与归档状态');
}finally{
 await t.close();
}
