import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';

export async function testIeDeskManagement({ok,call,pass,rawRecords,rawInsert,rawUpdate}){
 const rows=rawRecords();
 const identity=id=>{
  const {userId,email,name}=rows.find(row=>row.kind==='member'&&row.id===id);
  return {userId,email,displayName:name,fullName:name};
 };
 const engineer=identity(rows.find(row=>row.kind==='ie_quote_policy').engineerMemberId);
 const outsider=identity('ie_test_synthetic-other');
 const account={kind:'customer_account',id:'synthetic-desk-customer',customer:'合成报价客户',customerCode:'SYN-DESK',
  active:true,salesName:'',serviceName:'',pmcName:'',quoteMemberIds:[],version:1};
 const customer2={...account,id:account.id+'-other',customer:'合成报价客户乙',customerCode:'SYN-DESK-B'};
 const src=sourceFixture(account,{id:'synthetic-desk-fixture',model:'SYN-DESK-STYLE'});
 for(const row of [account,customer2,src])rawInsert(row);
 rawInsert({kind:'customer_project_team',id:'synthetic-desk-team',name:'合成报价组',active:true,customerIds:[account.id]});
 const endpoint='ie-desk-manage',sources='ie-quote-sources';
 const read=(id,user=engineer)=>ok(sources+'?id='+encodeURIComponent(id),undefined,user);
 const ref=d=>({id:d.source.id,version:d.source.version,draftVersion:d.draft?.version??0,profileVersion:d.profile.version});
 const send=(change,user,requestId=randomUUID())=>ok(endpoint,{requestId,change},user);
 const denied=async(change,user,status=403)=>{
  const res=await call(endpoint,{requestId:randomUUID(),change},user);
  assert.equal(res.status,status,await res.text());
 };
 const save=(d,fields)=>ok('ie-quote-source-save',{basisKey:d.basisKey,draftVersion:d.draft?.version??0,input:{...d.input,...fields}},engineer);
 const create={action:'create',model:'SYN-NEW',rfq:'SYN-RFQ',quantity:300,colors:['C1'],customerAccountId:account.id};
 await denied(create,outsider);
 const id=randomUUID(),newQuote=await send(create,engineer,id);
 assert.deepEqual(await send(create,engineer,id),newQuote);
 await denied(create,engineer,409);
 const blank=await read(newQuote.ids[0]);
 assert.equal(blank.source.materials.length,0);
 assert.equal(blank.source.model,create.model);
 assert.equal(blank.input.quantity,300);
 assert.equal(blank.draft.version,1);
 assert.equal(blank.trial.amounts.cost,null);
 const detail=await read(src.id);
 const labor={rows:[{id:'labor-1',name:'合成工序',price:8,quantity:1,factor:1}]};
 const draft=await save(detail,{materialEdits:[{id:'m1',usage:3}],processes:{labor},
  priceOverride:{currency:'CNY',unitPrice:42},discountPercent:2});
 const {version:_,...fields}=draft.profile;
 const update={action:'profile',target:ref(draft),fields:{...fields,drawingNo:'D-APPROVED',description:'合成配色说明',rfq:'RFQ-NEW'}};
 await send(update,engineer);
 await denied(update,engineer,409);
 const corrected=await read(src.id);
 assert.notEqual(corrected.basisKey,draft.basisKey);
 assert.equal(corrected.source.drawingNo,update.fields.drawingNo);
 assert.equal(corrected.profile.description,update.fields.description);
 assert.deepEqual(corrected.input,draft.input);
 assert.deepEqual(rawRecords().find(row=>row.id===src.id),src);
 assert.equal((await call('ie-quote-source-save',{basisKey:draft.basisKey,draftVersion:1,input:draft.input},engineer)).status,409);
 pass('工作台原地新建、幂等重试、权限和资料版本校验，修改资料不覆盖原始报价');

 const clone={...create,from:ref(corrected),model:src.model,colors:['C02','C03','C04'],quantity:120};
 await denied({...clone,customerAccountId:customer2.id},engineer);
 await denied({...clone,colors:['C02','c02']},engineer,409);
 const group=await send(clone,engineer);
 assert.equal(group.ids.length,3);
 const copies=await Promise.all(group.ids.map(id=>read(id)));
 for(const copy of copies){
  assert.equal(copy.source.drawingNo,corrected.source.drawingNo);
  assert.equal(copy.profile.description,corrected.profile.description);
  assert.equal(copy.input.quantity,120);
  assert.equal(copy.input.priceOverride,null);
  assert.equal(copy.input.materialEdits[0].usage,3);
  assert.deepEqual(copy.input.processes.labor,labor);
 }
 const other=(await send({...clone,model:'SYN-OTHER',colors:['C01']},engineer)).ids[0];
 assert.equal((await read(other)).source.drawingNo,'');
 const changed=await save(corrected,{processes:{labor:{rows:[{...labor.rows[0],price:12}]}},marginPercent:27,
   materialEdits:[{id:'m1',usage:5}]});
 const sync={action:'sync',from:ref(changed),targets:copies.map(ref),fields:['materials','labor','margin']};
 await denied({...sync,targets:[...sync.targets,ref(await read(other))]},engineer,409);
 assert.equal((await read(group.ids[0])).draft.version,1);
 await send(sync,engineer);
 await denied(sync,engineer,409);
 for(const id of group.ids){
  const updated=await read(id);
  assert.equal(updated.input.processes.labor.rows[0].price,12);
  assert.equal(updated.input.fees.labor,12);
  assert.equal(updated.input.marginPercent,27);
  assert.equal(updated.input.materialEdits[0].usage,5);
  assert.equal(updated.input.bom.rows.length,src.materials.length);
  assert.equal(updated.input.quantity,120);
  assert.equal(updated.input.priceOverride,null);
 }
 pass('同客户选色批量复制、跨款复制和跨配色同步材料与工序，异常不产生部分写入');

 const handoff=await ok('ie-desk-package?id='+src.id,undefined,engineer);
 assert.equal(handoff.items.length,1);
 assert.equal((await call('ie-desk-package?all=1',undefined,engineer)).status,403);
 const restore={action:'restore',target:ref(changed),version:1};
 await denied(restore,engineer);
 await send(restore);
 const restored=await read(src.id);
 assert.equal(restored.draft.version,3);
 assert.deepEqual(restored.input,draft.input);
 assert.equal(restored.source.drawingNo,corrected.source.drawingNo);
 const upload={action:'import',package:handoff};
 await denied(upload,engineer);
 const preview=await send(upload);
 assert.equal(preview.added,1);
 assert.equal((await read(src.id)).draft.version,3);
 const invalid=structuredClone(upload);invalid.package.items[0].input.quantity=999;
 await denied(invalid,undefined,400);
 await send({...upload,previewKey:preview.previewKey});
 assert.deepEqual((await read(src.id)).input,changed.input);
 await denied({...upload,previewKey:preview.previewKey},undefined,409);
 const arch={action:'archive',target:ref(await read(src.id))};
 await denied(arch,engineer);
 await send(arch);
 assert.equal((await call(sources+'?id='+src.id)).status,403);
 const list=await ok(sources);
 assert(!list.items.some(row=>row.id===src.id));
 const removed=list.deleted.find(row=>row.id===src.id);
 assert(removed);
 const undelete={action:'undelete',target:{...arch.target,profileVersion:removed.profileVersion}};
 await denied(undelete,engineer);
 await send(undelete);
 assert.deepEqual((await read(src.id)).input,changed.input);
 assert.deepEqual(rawRecords().find(row=>row.id===src.id),src);
 pass('授权交接包预检、核价版本恢复、管理员软删除与恢复，旧版和附件关联保留');

 const all=rawRecords(),legacy=all.find(row=>row.kind==='ie_quote_source_draft'&&row.sourceId===blank.source.id);
 const saved=all.find(row=>row.id===legacy.revisionId);
 saved.formula='ie-source-cost-v1';legacy.formula=saved.formula;
 legacy.snapshotHash=createHash('sha256').update(JSON.stringify(saved)).digest('hex');
 rawUpdate(saved);rawUpdate(legacy);
 const old=await read(blank.source.id);
 assert.equal(old.needsReview,true);
 const confirmed=await save(old,{});
 assert.equal(confirmed.draft.version,2);
 const revisions=rawRecords().filter(row=>row.kind==='ie_quote_source_revision'&&row.draftId===legacy.id);
 assert.deepEqual(revisions.map(row=>row.formula),['ie-source-cost-v1','ie-source-cost-v2']);
 pass('旧公式快照继续可读，重新核对后另存 v2，历史金额和公式不覆写');

 const policy=rows.find(row=>row.kind==='ie_quote_policy');
 await exerciseFlow({ok,call,pass,rawInsert,rawRecords,account,read,save,engineer,outsider,
  reviewer:identity(policy.reviewerMemberId),approver:identity(policy.finalApproverMemberId)});
}

async function exerciseFlow({ok,call,pass,rawInsert,rawRecords,account,read,save,engineer,outsider,reviewer,approver}){
 const action='ie-desk-flow';
 const view=(id,user)=>ok(action+'?id='+encodeURIComponent(id),undefined,user);
 const target=({id,basisKey,draftVersion,version})=>({id,basisKey,draftVersion,version});
 const output=async(views,status,extra={},user=engineer)=>{
  const response=await call('ie-desk-output',{targets:views.map(target),currency:'CNY',internal:false,...extra},user);
  const body=await response.json();
  assert.equal(response.status,status,JSON.stringify(body));
  if(status===200)assert.deepEqual(body,{verified:true});
 };
 const body=(action,views,extra={})=>({action,targets:views.map(target),currency:'CNY',...extra});
 const blocked=async(payload,user,status)=>{
  const r=await call(action,payload,user);
  assert.equal(r.status,status,await r.text());
 };
 const ids=[];
 for(const color of ['C01','C02','C03']){
  const source=sourceFixture(account,{id:'synthetic-flow-'+color,model:color==='C03'?'SYN-ALT':'SYN-FLOW',color,rackIncluded:false});
  Object.assign(source.materials[1],{unitStatus:'confirmed',unit:'件',candidateUnit:'',alternateUnit:''});
  rawInsert(source);
  ids.push(source.id);
  const original=await read(source.id);
  assert.equal(original.draft,null);
  const saved=await save(original,{quantity:120,...(color==='C01'?{fx:null}:{})});
  assert.equal(saved.draft.version,1);
 }
 const [id,other,alt]=ids;
 assert.equal((await call(action+'?id='+id,undefined,outsider)).status,403);
 const first=await view(id,engineer);
 assert.equal(first.stage,'draft');assert.deepEqual(first.issues,[]);
 await output([first],403);
 await output([first],200,{internal:true});
 const submit=body('submit',[first]);
 await blocked({...submit,currency:'USD'},engineer,400);
 await blocked(submit,outsider,403);
 await blocked(body('submit',[await view(id,approver)]),approver,403);
 const submitted=await ok(action,submit,engineer);
 assert.equal(submitted.items[0].stage,'submitted');
 assert.equal((await ok(action,submit,engineer)).items[0].version,1);
 await blocked(body('review',[await view(id,engineer)]),engineer,403);
 await blocked(body('return',[await view(id,reviewer)]),reviewer,400);
 await blocked(body('approve',[await view(id,approver)]),approver,403);
 await blocked(body('price',[await view(id,engineer)]),engineer,403);
 const reviewed=await ok(action,body('review',[await view(id,reviewer)]),reviewer);
 assert.equal(reviewed.items[0].stage,'reviewed');
 for(const user of [reviewer,approver])await blocked(body('price',[await view(id,user)]),user,403);
 const priced=await ok(action,body('price',[await view(id,engineer)]),engineer);
 assert.equal(priced.items[0].stage,'priced');
 await output([priced.items[0]],403);
 for(const user of [engineer,reviewer])await blocked(body('approve',[await view(id,user)]),user,403);
 const approve=body('approve',[await view(id,approver)]);
 await blocked({...approve,currency:'USD'},approver,400);
 assert.equal((await ok(action,approve,approver)).items[0].stage,'approved');
 assert.equal((await ok(action,approve,approver)).items[0].version,4);
 const approved=await view(id,engineer);
 await output([approved],200);
 await output([approved],403,{currency:'USD'});
 await output([approved],403,{},outsider);
 await output([approved,approved],400);
 await output([approved,await view(other,engineer)],403);
 await output([approved,await view(alt,engineer)],400);
 await output([{...approved,version:approved.version-1}],409);
 await output([{...approved,draftVersion:approved.draftVersion+1}],409);
 assert.deepEqual(await view(id,engineer),approved);
 assert.deepEqual(approved.history.map(event=>event.stage),['submitted','reviewed','priced','approved']);
 assert.equal(rawRecords().filter(row=>row.kind==='ie_desk_flow_revision'&&row.sourceId===id).length,4);
 const modified=await save(await read(id),{quantity:240});
 const after=await view(id,engineer);
 await output([approved],409);
 await output([after],403);
 pass('客户报价输出逐色复验角色、审批、币种与版本，未批准和失效记录被拒绝，内部复核不改变审批状态');
 assert.equal(after.stage,'draft');assert.equal(after.draftVersion,modified.draft.version);
 assert.equal(after.history.length,4);
 await blocked(approve,approver,409);
 pass('核价提交、独立复核、代录业务价和最终审批按身份与版本校验，重复审批不增版，审批后修改失效');

 const otherBefore=await view(other,engineer);
 const pricing=body('batch',[after,otherBefore],{unitPrice:36.5});
 await blocked(pricing,outsider,403);
 await blocked({...pricing,targets:[pricing.targets[0],pricing.targets[0]]},engineer,400);
 await blocked(body('batch',[after,await view(alt,engineer)],{unitPrice:36.5}),engineer,400);
 await blocked({...pricing,targets:[pricing.targets[0],{...pricing.targets[1],version:99}]},engineer,409);
 assert.equal((await read(id)).draft.version,modified.draft.version);
 const result=await ok(action,pricing,engineer);
 await ok(action,pricing,engineer);
 assert.equal(result.items.length,2);
 for(const before of [after,otherBefore]){
  const actual=await read(before.id);
  assert.equal(actual.draft.version,before.draftVersion+1);
  assert.deepEqual(actual.input.priceOverride,{currency:'CNY',unitPrice:36.5,stage:'final'});
  assert.equal(actual.trial.amounts.cny,36.5);
  assert.equal((await view(before.id,reviewer)).stage,'draft');
 }
 await ok(action,body('submit',[await view(other,engineer)]),engineer);
 await ok(action,body('return',[await view(other,reviewer)],{note:'合成退回原因'}),reviewer);
 assert.equal((await view(other,engineer)).stage,'returned');
 await ok(action,body('submit',[await view(other,engineer)]),engineer);
 await ok(action,body('review',[await view(other,reviewer)]),reviewer);
 await ok(action,body('price',[await view(other)]));
 assert.equal((await view(other,approver)).stage,'priced');
 pass('同款批量定价验证重复目标、款号、版本和权限，失败整批不写，退回复核后可由管理员代录');
}
