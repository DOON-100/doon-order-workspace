import assert from 'node:assert/strict';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';

export async function testSrm({ok,call,pass,rawRecords,rawInsert,rawUpdate}){
 const members=rawRecords(),policy=members.find(row=>row.kind==='ie_quote_policy');
 const engineer=members.find(row=>row.id===policy.engineerMemberId);
 const account={
  id:'srm-test-customer',kind:'customer_account',customer:'合成内部客户',customerCode:'SYN-SRM-TEST',
  active:true,salesName:'',serviceName:'',pmcName:'',quoteMemberIds:[],version:1
 };
 const source=sourceFixture(account,{id:'srm-test-source'});
 source.materials[1]={...source.materials[1],unit:'个',unitStatus:'confirmed',candidateUnit:'',alternateUnit:''};
 rawInsert(account);
 rawInsert(source);
 function member(suffix,role='supplier',supplierId='srm-co-'+suffix){
  const row={id:'srm-member-'+suffix,userId:'srm-user-'+suffix,email:suffix+'@test.invalid',kind:'member',name:'合成账号'+suffix,
   role,personnelType:'external',supplierId,active:true,orderScope:'assigned',customers:[],departments:[]};
  rawInsert(row);
  return row;
 }
 const a=member('a'),a2=member('a2','supplier',a.supplierId),b=member('b'),visitor=member('outside','admin','');
 for(const m of [a,b])rawInsert({id:m.supplierId,kind:'supplier',active:true,name:'合成企业'+m.supplierId,quoteCode:'TEST-'+m.supplierId});
 const deny=async(action,body,user,status=403)=>{
  const result=await call(action,body,user);
  assert.equal(result.status,status,action+' '+await result.text());
 };
 for(const user of [a,visitor]){
  for(const action of ['read-version','data?scope=navigation','ie-quote-sources','ie-srm-data?sourceId='+source.id,
   'backup','finished-supplier-data','mes-dashboard-data','ar-order-pi-data','admin-management-data?type=member']){
   await deny(action,undefined,user);
  }
  for(const action of ['enroll','member','ie-srm-publish','ie-quote-source-save','admin-member-save','pmc-accessory-followup','finished-supplier-accept']){
   await deny(action,{},user);
  }
 }
 assert.deepEqual(await ok('srm-data',undefined,visitor),{userId:visitor.userId,canQuote:false,company:'',invitations:[]});
 await deny('srm-submit',{},visitor);
 await deny('srm-data',undefined,engineer);
 pass('SRM 人员类型在服务端隔离，外部管理员和供应商均不能读取或操作内部业务及旧外发接口');

 const detail=await ok('ie-quote-sources?id='+source.id,undefined,engineer);
 const inbox=()=>ok('ie-srm-data?sourceId='+source.id,undefined,engineer);
 const draft={sourceId:source.id,version:0,draft:{title:'仅发起人可见的草稿'}};
 assert.equal((await ok('ie-srm-draft',draft,engineer)).version,1);
 assert.deepEqual((await inbox()).staffDraft.draft,draft.draft);
 await deny('ie-srm-draft',draft,engineer,409);
 assert.deepEqual((await ok('srm-data',undefined,a)).invitations,[]);

 const form=new FormData();
 form.set('sourceId',source.id);
 form.set('file',new File(['<html>invalid</html>'],'invalid.pdf'));
 await deny('ie-srm-upload',form,engineer,400);
 form.set('file',new File(['%PDF-1.7\n1 0 obj\n<< /OpenAction 2 0 R >>\nendobj\nstartxref\n2\n%%EOF'],'active.pdf',{type:'application/pdf'}));
 await deny('ie-srm-upload',form,engineer,400);
 form.set('file',new File(['{"kind":"step","meshes":[]}'],'empty.srmcad',{type:'application/json'}));
 await deny('ie-srm-upload',form,engineer,400);
 const geometry={kind:'step',meshes:[{positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2]}]};
 form.set('file',new File([JSON.stringify(geometry)],'model.srmcad',{type:'application/json'}));
 assert.equal((await ok('ie-srm-upload',form,engineer)).type,'application/json');
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XGZkAAAAASUVORK5CYII=','base64');
 form.set('file',new File([bytes],'preview.png'));
 const file=await ok('ie-srm-upload',form,engineer);
 const ask={
  sourceId:source.id,sourceVersion:source.version,draftVersion:0,basisKey:detail.basisKey,
  staffDraftVersion:1,title:'合成对外询价',deadline:new Date(Date.now()+86400000).toISOString(),
  tax:13,freight:'供方承担',leadStart:'订单确认',note:'',token:crypto.randomUUID(),
  items:source.materials.map(row=>({materialId:row.id,name:'公开'+row.id,spec:'对外规格',unit:row.unit,qty:500,requirement:''})),
  recipients:[
   {supplierId:a.supplierId,lines:[{materialId:'m1',fileIds:[]},{materialId:'m2',fileIds:[file.id]}]},
   {supplierId:b.supplierId,lines:[{materialId:'m1',fileIds:[]}]}
  ]
 };
 const publish='ie-srm-publish';
 await deny(publish,{...ask,sourceVersion:2},engineer,409);
 await deny(publish,{...ask,recipients:[ask.recipients[1]]},engineer,400);
 await deny(publish,{...ask,recipients:[ask.recipients[0],ask.recipients[0]]},engineer,400);
 await deny(publish,{...ask,deadline:new Date(0).toISOString()},engineer,400);
 rawUpdate({...b,srmQuote:false});
 await deny(publish,ask,engineer,409);
 rawUpdate(b);
 const publication=await ok(publish,ask,engineer);
 assert.deepEqual(await ok(publish,ask,engineer),publication);
 await deny(publish,{...ask,title:'已改内容'},engineer,409);
 assert.equal((await inbox()).staffDraft.draft,null);
 const invitation=async user=>(await ok('srm-data',undefined,user)).invitations[0];
 const first=await invitation(a),second=await invitation(b);
 assert.equal(first.items.length,2);
 assert.equal(second.items.length,1);
 assert.equal(first.items[1].files[0].id,file.id);
 for(const marker of [source.id,source.customerName,source.materials[0].name,'materialId','supplierId','basePrice',a.supplierId,file.id,'preview.png']){
  assert(!JSON.stringify(second).includes(marker),marker);
 }
 const preview=inv=>'srm-file?id='+inv.id+'&fileId='+file.id;
 assert.deepEqual(Buffer.from(await (await call(preview(first),undefined,a)).arrayBuffer()),bytes);
 await deny(preview(first),undefined,b);
 await deny(preview(second),undefined,b);
 pass('SRM 逐家冻结受邀物料和预览件，校验来源版本、报价授权和分发范围，跨企业链接无效');

 const save={id:first.id,version:1,quoteVersion:0,token:crypto.randomUUID(),
  prices:first.prices.map(price=>({...price,unitPrice:1.123456,moldFee:0,moq:600,leadDays:null,note:'测试草稿保密'}))};
 await deny('srm-save',save,b);
 await deny('srm-save',{...save,expectedUserId:a.userId},a2,409);
 await deny('srm-submit',save,a,400);
 const saved=await ok('srm-save',save,a);
 assert.deepEqual(await ok('srm-save',save,a),saved);
 assert.deepEqual(await invitation(a2),saved);
 await deny('srm-save',{...save,token:crypto.randomUUID()},a2,409);
 const internal=await inbox();
 assert(!JSON.stringify(internal).includes('测试草稿保密'));
 assert.deepEqual(internal.notifications,[]);
 assert.deepEqual(internal.publications[0].invitations[0].prices,[]);
 const submit={...save,token:crypto.randomUUID(),quoteVersion:1,prices:save.prices.map(price=>({...price,leadDays:14,note:'正式报价'}))};
 rawUpdate({...a,srmQuote:false});
 assert.equal((await ok('srm-data',undefined,a)).canQuote,false);
 await deny(preview(first),undefined,a);
 await deny('srm-submit',submit,a);
 rawUpdate(a);
 const sent=await ok('srm-submit',submit,a);
 assert.equal(sent.status,'submitted');
 assert.deepEqual(await ok('srm-submit',submit,a),sent);
 await deny('srm-submit',{...submit,token:crypto.randomUUID()},a,409);
 await deny('srm-save',{...submit,token:crypto.randomUUID()},a,409);
 const received=await inbox();
 assert.equal(received.notifications.length,1);
 assert.equal(received.notifications[0].receiptNo,sent.receipt.receiptNo);
 const receivedA=received.publications[0].invitations[0];
 assert.deepEqual(receivedA.prices,sent.prices);
 assert.deepEqual(receivedA.receipt,sent.receipt);
 assert.equal(receivedA.items[0].materialId,'m1');
 assert.equal(received.publications[0].invitations[1].receipt,null);
 assert.deepEqual(rawRecords().find(row=>row.id===source.id),source);
 assert(!rawRecords().some(row=>row.kind==='ie_quote_source_draft'&&row.sourceId===source.id));
 const original=rawRecords().find(row=>row.id===publication.id);
 rawUpdate({...original,deadline:new Date(0).toISOString()});
 assert.equal((await invitation(a)).status,'submitted');
 assert.equal((await invitation(b)).status,'expired');
 await deny('srm-save',{id:second.id,version:1,quoteVersion:0,prices:second.prices,token:crypto.randomUUID()},b,409);
 pass('报价草稿不对内公开，撤权和截止即时生效，提交只发一次通知，原款自动收到正式明细且不改工程成本');
}
