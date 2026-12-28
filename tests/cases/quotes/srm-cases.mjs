import assert from 'node:assert/strict';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';

export async function testSrm({ok,call,pass,rawRecords,rawInsert,rawUpdate,files}){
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
 function member(suffix,role='supplier',supplierId='srm-co-'+suffix,personnelType='external'){
  const row={id:'srm-member-'+suffix,userId:'srm-user-'+suffix,email:suffix+'@test.invalid',kind:'member',name:'合成账号'+suffix,
   role,personnelType,supplierId,active:true,orderScope:'assigned',customers:[],departments:[]};
  rawInsert(row);
  return row;
 }
 const a=member('a'),a2=member('a2','supplier',a.supplierId),b=member('b'),visitor=member('outside','admin','');
 for(const m of [a,b])rawInsert({id:m.supplierId,kind:'supplier',active:true,name:'合成企业'+m.supplierId,quoteCode:'TEST-'+m.supplierId});
 const deny=async(action,body,user,status=403)=>{
  const result=await call(action,body,user);
  assert.equal(result.status,status,action+' '+await result.text());
 };
 const history='customer-srm-history';
 for(const user of [a,visitor]){
  for(const action of [history,'read-version','data?scope=navigation','ie-quote-sources','ie-srm-data?sourceId='+source.id,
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
 const pending=await ok(history);
 assert(!pending.rows.some(row=>row.rfqNo===publication.rfqNo));
 assert(!JSON.stringify(pending).includes('测试草稿保密'));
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

 const otherAccount={...account,id:'srm-other-account',customer:'另一合成客户',customerCode:'SYN-SRM-OTHER'};
 const other=sourceFixture(otherAccount,{id:'srm-other-source',model:'SRM-OTHER',color:'C02'});
 rawInsert(otherAccount);
 rawInsert(other);
 async function reply(target,staffDraftVersion){
  const {basisKey}=await ok('ie-quote-sources?id='+target.id,undefined,engineer);
  const round=await ok(publish,{...ask,sourceId:target.id,basisKey,staffDraftVersion,token:crypto.randomUUID(),
   tax:0,items:[ask.items[0]],recipients:[{supplierId:a.supplierId,lines:[ask.recipients[0].lines[0]]}]},engineer);
  const inv=(await ok('srm-data',undefined,a)).invitations.find(row=>row.rfqNo===round.rfqNo);
  await ok('srm-submit',{...submit,id:inv.id,quoteVersion:0,token:crypto.randomUUID(),
   prices:[{...submit.prices[0],id:inv.items[0].id,unitPrice:2}]},a);
  return round;
 }
 const next=await reply(source,received.staffDraft.version),another=await reply(other,0);
 const ours=rows=>rows.filter(row=>[publication.rfqNo,next.rfqNo,another.rfqNo].includes(row.rfqNo));
 const rows=ours((await ok(history)).rows);
 assert.equal(rows.length,4);
 const initial=rows.filter(row=>row.receiptNo===sent.receipt.receiptNo);
 assert.deepEqual(initial.map(row=>row.name).sort(),['公开m1','公开m2']);
 for(const row of initial){
  assert.equal(row.channel,'srm');
  assert.equal(row.company,receivedA.company);
  assert.equal(row.submittedAt,sent.receipt.submittedAt);
  assert.deepEqual([row.customerCode,row.model,row.color,row.rfqNo],[account.customerCode,source.model,source.color,publication.rfqNo]);
  assert.deepEqual([row.unitPrice,row.tax,row.netPrice,row.moldFee,row.moq,row.leadDays,row.note],
   [1.123456,13,Number((1.123456/1.13).toFixed(10)),0,600,14,'正式报价']);
 }
 assert.equal(rows.find(row=>row.rfqNo===next.rfqNo).netPrice,2);
 assert.equal(rows.find(row=>row.rfqNo===another.rfqNo).model,other.model);
 for(const secret of [submit.token,file.id,'测试草稿保密','仅发起人可见的草稿'])assert(!JSON.stringify(rows).includes(secret));
 pass('销售报价按款色和物料保留各轮正式回执，含税折算与零模具费准确，草稿、附件标识与请求令牌不外泄');

 await testDeskFiles({ok,call,pass,rawRecords,rawInsert,files,deny,source,account,engineer,a,b,ask,inbox,bytes});

 const seller=member('seller','sales','','internal'),service=member('service','clerk','','internal');
 let access=members.find(row=>row.kind==='customer_quote_access');
 if(!access){
  access={id:'srm-history-access',kind:'customer_quote_access',memberIds:[],aliasesByMember:{}};
  rawInsert(access);
 }
 const granted={...access,memberIds:[...access.memberIds,seller.id,service.id]};
 rawUpdate({...account,quoteMemberIds:[seller.id,service.id],salesMemberIds:[seller.id],serviceMemberIds:[service.id]});
 try{
  rawUpdate(granted);
  await deny(history,undefined,seller);
  rawUpdate({...granted,internalMemberIds:[...(access.internalMemberIds||[]),seller.id,service.id]});
  assert.deepEqual(ours((await ok(history,undefined,service)).rows),[]);
  const mine=ours((await ok(history,undefined,seller)).rows);
  assert.deepEqual(mine.map(row=>row.rfqNo).sort(),[publication.rfqNo,publication.rfqNo,next.rfqNo].sort());
  const team='srm-history-team';
  rawInsert({kind:'customer_project_team',id:team,name:'合成回价组',active:true,customerIds:[account.id]});
  rawUpdate({...rawRecords().find(row=>row.id===next.id),teamId:team});
  const scoped=id=>call(history,undefined,seller,'GET',{'X-Workspace-Team':id});
  assert.equal((await scoped('srm-nonexistent-team')).status,403);
  const response=await scoped(team);
  assert.equal(response.status,200);
  assert.deepEqual(ours((await response.json()).rows).map(row=>row.rfqNo),[next.rfqNo]);
 }finally{
  rawUpdate(access);
  rawUpdate(account);
 }
 await deny(history,undefined,seller);
 pass('供应商报价历史同时核对内部成本权、客户责任及发布工作组，客服与跨客户不可见，撤权立即生效');
}

async function testDeskFiles({ok,call,pass,rawRecords,rawInsert,files,deny,source,account,engineer,a,b,ask,inbox,bytes}){
 const other=sourceFixture(account,{id:'srm-file-other-color',model:source.model,color:'C09'});
 rawInsert(other);
 const note='仅限内部查看的附件备注',api='ie-desk-files',publish='ie-srm-publish';
 async function edit(target,area,uploads=[],remove){
  const body=new FormData();
  const {basisKey}=await ok('ie-quote-sources?id='+target.id,undefined,engineer);
  for(const [key,value] of Object.entries({id:target.id,area,basisKey,note}))body.set(key,value);
  for(const file of uploads)body.append('file',file);
  if(remove){body.set('remove',remove.id);body.set('version',String(remove.version));}
  return (await ok(api,body,engineer)).items;
 }
 const png=new File([bytes],'共用图.png',{type:'image/png'});
 const [foreign]=await edit(other,'art',[png]);
 const [shared,removed]=await edit(source,'art',[png,new File([bytes],'移除图.png',{type:'image/png'})]);
 const dwg=new File(['AC1027\0synthetic'],'甲厂专用.dwg');
 const drawing=(await edit(source,'cad',[dwg])).find(row=>row.filename===dwg.name);
 await edit(source,removed.area,[],removed);
 await deny(api+'?id='+source.id+'&file='+drawing.id,undefined,a);
 const original=rawRecords().find(row=>row.id===drawing.id);
 const ref=({id,version,digest})=>({id,version,digest});
 const {staffDraft}=await inbox(),token=crypto.randomUUID();
 const request=(mine,theirs=[ref(shared)])=>({...ask,token,staffDraftVersion:staffDraft.version,
  recipients:[{...ask.recipients[0],deskFiles:mine},{...ask.recipients[1],deskFiles:theirs}]});
 const body=request([ref(shared),ref(drawing)]);
 const previews=()=>rawRecords().filter(r=>r.kind==='srm_preview').length;
 const before=previews(),objects=files.size;
 await deny(publish,body,a);
 await deny(publish,request([ref(shared),ref(shared)]),engineer,400);
 for(const invalid of [ref(foreign),ref(removed),{...ref(shared),version:shared.version+1},{...ref(shared),digest:'0'.repeat(64)}]){
  await deny(publish,request([ref(shared)],[invalid]),engineer,409);
 }
 const stored=files.get(original.fileKey);
 files.set(original.fileKey,new Uint8Array(stored.byteLength));
 try{await deny(publish,body,engineer,409);}
 finally{files.set(original.fileKey,stored);}
 assert.equal(previews(),before);
 assert.deepEqual((await inbox()).staffDraft,staffDraft);
 pass('SRM 本单附件拒绝越权、跨配色、重复、已移除及版本或摘要异常的文件，失败不留预览记录或改写草稿');

 const sent=await ok(publish,body,engineer);
 assert.equal(files.size,objects);
 assert.equal(previews(),before+2);
 const received=async user=>(await ok('srm-data',undefined,user)).invitations.find(inv=>inv.rfqNo===sent.rfqNo);
 const first=await received(a),second=await received(b);
 assert.deepEqual(first.files.map(f=>f.name),[png.name,dwg.name]);
 assert.deepEqual(second.files,[first.files[0]]);
 assert.deepEqual(sent.invitations.map(inv=>inv.files),[first.files,second.files]);
 assert.equal(first.items[1].files[0].id,ask.recipients[0].lines[1].fileIds[0]);
 for(const mark of [shared.id,drawing.id,drawing.digest,original.fileKey,note,removed.filename,'deskFiles']){
  assert(!JSON.stringify([first,second]).includes(mark),mark);
 }
 const alias=first.files[1].id;
 assert(!JSON.stringify(second).includes(alias));
 const read=(inv,id)=>'srm-file?id='+inv.id+'&fileId='+id;
 await deny(read(first,drawing.id),undefined,a);
 await deny(read(first,alias),undefined,b);
 await deny(read(second,alias),undefined,b);
 assert.deepEqual(Buffer.from(await (await call(read(second,second.files[0].id),undefined,b)).arrayBuffer()),bytes);
 await edit(source,drawing.area,[],drawing);
 assert.deepEqual(await ok(publish,body,engineer),sent);
 assert.equal(previews(),before+2);
 const external=await call(read(first,alias),undefined,a);
 assert.match(external.headers.get('Content-Disposition'),/^attachment/);
 assert.deepEqual(await external.arrayBuffer(),await dwg.arrayBuffer());
 const internal=await call('ie-srm-file?sourceId='+source.id+'&fileId='+alias,undefined,engineer);
 assert.deepEqual(await internal.arrayBuffer(),await dwg.arrayBuffer());
 const reused={...ask,token:crypto.randomUUID(),staffDraftVersion:(await inbox()).staffDraft.version,
  recipients:[ask.recipients[0],{...ask.recipients[1],lines:[{materialId:'m1',fileIds:[alias]}]}]};
 await deny(publish,reused,engineer,403);
 pass('SRM 同一原件按企业授权且兼容旧行附件，外部隐藏内部标识和备注，移除关联后仍可读取已发快照，禁止跨企业复用');
}
