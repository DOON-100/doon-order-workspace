import assert from 'node:assert/strict';
import {sourceFixture} from './helpers/ie-quote-source-fixture.mjs';
import {createProcessChangeHarness} from './helpers/process-change-harness.mjs';

const test=await createProcessChangeHarness();
try{
 const account=test.rows().find(row=>row.kind==='customer_account');
 const line={id:'m1',unit:'件',row:1,price:10,tax:13,tool:null,note:'合成报价'};
 const manual={vendor:'合成企业甲',vendorCode:'A',filename:'',sha256:'',sheet:'',date:'2026-10-07',acknowledged:false,items:[line]};
 const revised={...manual,items:[{...line,price:11.3,tool:12}]};
 const uploaded={...manual,vendor:'合成企业乙',vendorCode:'B',filename:'合成.xlsx',sha256:'d'.repeat(64),sheet:'配件',
  items:[{...line,price:0,tax:0,tool:0},{...line,row:2,id:'m2',unit:'个',price:null}]};
 function save(id,versions){
  const source=sourceFixture(account,{id,model:id});
  const draft={id:'draft-'+id,kind:'ie_quote_source_draft',sourceId:id,sourceVersion:1,customerAccountId:account.id,
   version:versions.length,revisionId:id+'-'+versions.length};
  test.put(source);
  test.put(draft);
  // 倒序写入，检验判重逻辑不依赖数据库返回顺序。
  for(let version=versions.length;version>0;version--){
   const input={id,version:1,units:[{id:'m2',unit:'个'}],materialEdits:[],rfq:{sheets:versions[version-1],applied:[],netPrecision:10}};
   test.put({id:id+'-'+version,kind:'ie_quote_source_revision',draftId:draft.id,version,source,input,
    updatedBy:'SYN-PRIVATE',trial:{internal:'SYN-PRIVATE'}});
  }
  return {source,draft};
 }
 save('style-A',[[manual],[manual,uploaded],[uploaded,revised],[uploaded,revised],[uploaded],[uploaded,revised]]);
 save('style-B',[[manual]]);
 const other=save('new-binding',[[manual]]);
 test.put({...other.draft,customerAccountId:'unrelated'});
 const dangling=save('wrong-revision',[[manual]]);
 test.put({...dangling.draft,revisionId:'wrong'});
 save('wrong-unit',[[{...manual,items:[{...line,unit:'副'}]}]]);
 save('missing-tax',[[{...manual,items:[{...line,tax:null}]}]]);
 const before=test.rows();
 const response=await test.request('customer-srm-history');
 assert.equal(response.status,200);
 const {rows}=await response.json();
 assert.deepEqual(test.rows(),before);
 assert.equal(rows.length,5);
 const a=rows.filter(row=>row.model==='style-A'&&row.channel==='manual');
 assert.deepEqual(a.map(row=>row.unitPrice).sort((x,y)=>x-y),[10,11.3,11.3]);
 const b=rows.find(row=>row.model==='style-B');
 assert.equal(b.netPrice,Number((10/1.13).toFixed(10)));
 assert.equal(b.moldFee,null);
 assert.equal(b.submittedAt,manual.date);
 assert.equal(b.qty,null);
 const file=rows.find(row=>row.channel==='upload');
 assert.equal(file.company,uploaded.vendor);
 assert.equal(file.unitPrice,0);
 assert.equal(file.netPrice,0);
 assert.equal(file.moldFee,0);
 assert.equal(file.title,'合成.xlsx · 配件');
 assert.doesNotMatch(JSON.stringify(rows),/SYN-PRIVATE|sha256|basePrice|materialEdits|trial/);
 console.log('PASS 跨款线下回价只计独立回价版本，保留改价、撤回后重录、零价和已核对的原件，隔离错误归属和内部核价数据');
}finally{
 await test.close();
}
