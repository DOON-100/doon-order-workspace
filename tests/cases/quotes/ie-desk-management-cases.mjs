import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {build} from 'esbuild';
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
 assert.equal(blank.source.lossPercent,10);
 assert.equal(blank.input.fees.lossPercent,10);
 assert.equal(blank.draft.version,1);
 assert.equal(blank.trial.amounts.cost,null);
 {
  const outfile='test-output/ie-desk-inquiry-edit-test.mjs';
  await build({stdin:{resolveDir:process.cwd(),contents:`
   export * from './lib/ie-desk-inquiry-edit';
   export * from './lib/ie-source-rfq';
   export * from './lib/ie-desk-materials';
   export * from './app/ie-desk-inquiry-paste';
   export * from './lib/ie-legacy-material-match';
  `},
   outfile,bundle:true,platform:'node',format:'esm',packages:'external'});
  const {addInquiryStandards,editInquiryLine,removeInquiryLine,editableBom,deskBomSchema,normalizeRfq,applyRfqSheet,
   deskLinePrice,fixedPriceChanges,pasteInquiryCells,matchLegacyBom}=await import('../../../'+outfile);
  const empty=editableBom(blank.source,blank.input),first={name:'合成部件甲',abbr:'SYN',unit:'粒',code:'001',slot:'pack',launch:'合成计划'};
  const other={...first,name:'合成部件乙',code:'002'},standards=[first,other];
  const priced=[{...first,fixedPrice:1.234567},{...other,fixedPrice:0},{...first,name:'待定价',code:'003'}];
  for(const mode of ['ie','pair','library']){
   const b=addInquiryStandards({...empty,mode},priced,'inquiry'),ref=b.rows[0];
   const base={...blank.input,bom:b};
   assert.deepEqual(b.rows.map(row=>deskLinePrice(base,row,row.basePrice).price),[1.234567,0,null]);
   deskBomSchema.parse(b);
   const savePrice=(row,basePrice)=>editInquiryLine(base,b,row.id,{basePrice},priced);
   const price=savePrice(ref,1.75);
   assert.equal(price.bom.rows[0].basePrice,1.234567);
   assert.equal(price.materialEdits[0].basePrice,1.75);
   assert.equal(fixedPriceChanges(base,price,b,priced).length,1);
   for(const [row,value] of [[ref,1.234567],[ref,null],[b.rows[2],4],[b.rows[1],0]]){
    assert.deepEqual(fixedPriceChanges(base,savePrice(row,value),b,priced),[]);
   }
   assert.equal(fixedPriceChanges(base,savePrice(b.rows[1],4.5),b,priced).length,1);
   const restored=editInquiryLine({...base,...price},price.bom,ref.id,{basePrice:null},priced);
   assert.deepEqual(restored.materialEdits,[]);
   assert.equal(restored.bom.rows[0].basePrice,1.234567);
   for(const bad of [-1,Infinity,0.0000001,1e10])assert.throws(()=>savePrice(ref,bad),/未税单价/);
   const typed=editInquiryLine(base,empty,'new',{name:first.name},priced);
   assert.equal(typed.bom.rows[0].basePrice,1.234567);
   const wrong=editInquiryLine(base,b,ref.id,{unit:'盒'},priced);
   assert.equal(wrong.bom.rows[0].basePrice,null);
  }
  pass('清单固定价按未税单价带入，零与未填分开，手调仅在修改已设固定价时提示，清空恢复且单位冲突不套用');
  const id='manual',manual=editInquiryLine(blank.input,empty,id,{name:'清单外合成件',unit:'个'},standards,'inquiry').bom;
  assert.equal(empty.rows.length,0);
  assert.equal(manual.rows[0].usage,1);assert.equal(manual.routes[0].supply,'外购');
  assert.throws(()=>editInquiryLine(blank.input,empty,id,{name:'合成半成品'},standards,'inquiry'),/外购/);
  const bom=addInquiryStandards(manual,[first,other,first,{...first,name:'合成别名'}],'inquiry');
  assert.deepEqual(bom.rows.map(m=>m.name),['清单外合成件',first.name,other.name]);
  assert.equal(bom.rows[1].materialCode,'001');assert.equal(bom.rows[1].abbr,first.abbr);
  assert.equal(bom.routes[1].slot,first.slot);assert.equal(bom.routes[1].launch,first.launch);
  assert.throws(()=>addInquiryStandards(bom,[first],'inquiry'),/已在/);
  const edited={...blank.input,bom,units:[{id,unit:'盒',reason:'合成调整'}],materialEdits:[{id,usage:2,basePrice:3.4,coefficient:5}]};
  const fields={unit:'克',usage:4.2,slot:'胶圈',specification:'S2',materialCode:'0003'};
  const changed={...edited,...editInquiryLine(edited,bom,id,fields,standards,'inquiry')};
  assert.deepEqual(changed.materialEdits,[{id,usage:4.2,basePrice:3.4,coefficient:5}]);
  assert.equal(changed.units.length,0);assert.equal(changed.bom.routes[0].unit,'克');
  assert.equal(changed.bom.rows[0].materialCode,'0003');assert.equal(changed.bom.rows[0].specification,'S2');
  assert.equal(changed.bom.rows[0].usage,1);assert.equal(edited.materialEdits[0].usage,2);
  deskBomSchema.parse(changed.bom);
  const removed=removeInquiryLine(edited,bom,id);
  assert.equal(removed.units.length,0);assert.equal(removed.materialEdits.length,0);
  assert.deepEqual(removed.bom.rows,bom.rows.slice(1));assert.deepEqual(removed.bom.routes,bom.routes.slice(1));
  const quoted=applyRfqSheet(blank.source,{...blank.input,bom},{vendor:'合成供应商',vendorCode:'SYN',filename:'',sheet:'',sha256:'',
   date:'2026-01-01',acknowledged:true,items:[{id,unit:'个',price:9,tax:0,tool:0,note:'',row:1}]});
  for(const identity of [{unit:'支'},{name:'更名'},{materialCode:'NEW'},{specification:'S1'}])
   assert.throws(()=>editInquiryLine(quoted,bom,id,identity,standards,'inquiry'),/回价/);
  assert.throws(()=>removeInquiryLine(quoted,bom,id),/回价/);
  const updated={...quoted,...editInquiryLine(quoted,bom,id,{usage:2.5},standards,'inquiry')};
  normalizeRfq(blank.source,updated);
  assert.equal(updated.materialEdits[0].basePrice,9);assert.equal(updated.bom.rows[0].usage,2.5);
  pass('询价与 BOM 可直接录入清单外配件，批量去重带出单位和去向，保留取价与调整并保护已回价行');

  const legacy=[{id,basePrice:3.25}],original={...manual.rows[0],basePrice:3.25};
  const rename=(row,input=blank.input,materials=legacy,fields={})=>
   editInquiryLine(input,{...manual,rows:[row]},id,{name:first.name,...fields},priced,'buy',materials);
  const corrected=rename(original);
  const line=corrected.bom.rows[0];
  assert.deepEqual([line.id,line.basePrice,line.abbr,line.materialCode,line.unit,line.priceBasis],
   [id,3.25,first.abbr,first.code,first.unit,undefined]);
  assert.deepEqual(fixedPriceChanges(blank.input,corrected,corrected.bom,priced),[]);
  deskBomSchema.parse(corrected.bom);
  const unpriced=rename(original,blank.input,legacy,{name:priced[2].name}).bom.rows[0];
  assert.equal(unpriced.abbr,priced[2].abbr);
  assert.equal(unpriced.basePrice,3.25);
  assert.equal(rename({...original,basePrice:0},blank.input,[{id,basePrice:0}]).bom.rows[0].basePrice,0);
  assert.equal(rename({...original,basePrice:2.3}).bom.rows[0].basePrice,2.3);
  const adjusted={...blank.input,materialEdits:[{id,usage:2,basePrice:4.5}]};
  const retained={...adjusted,...rename(original,adjusted)};
  assert.deepEqual(retained.materialEdits,adjusted.materialEdits);
  assert.deepEqual(rename(original,adjusted,legacy,{basePrice:0}).materialEdits,[{id,usage:2,basePrice:0}]);
  assert.deepEqual(rename(original,adjusted,legacy,{basePrice:null}).materialEdits,[{id,usage:2}]);
  for(const [row,materials] of [
   [original,[]],[original,[{id:'other',basePrice:3.25}]],[original,[{id,basePrice:null}]],
   [{...original,basePrice:null},legacy],[{...original,priceBasis:'standard'},legacy],
   [{...original,bidA:0},legacy],[{...original,bidB:5},legacy],[{...original,pick:'manual'},legacy]
  ]){
   const reset=rename(row,adjusted,materials);
   assert.equal(reset.bom.rows[0].basePrice,priced[0].fixedPrice);
   assert.equal(reset.bom.rows[0].priceBasis,'standard');
   assert.deepEqual(reset.materialEdits,[{id,usage:2}]);
  }
  assert.throws(()=>rename(original,quoted),/回价/);
  assert.throws(()=>rename(original,{...blank.input,materialEdits:[{id,basePrice:6,offer:{id:'ref'}}]}),/报价库/);
  const paste=legacyWorkbook=>pasteInquiryCells({
   preventDefault(){},clipboardData:{getData:type=>type==='text/plain'?first.name+'\n':''}
  },{id,order:[id],field:'name',fields:{},fresh:false,filtered:false},
  {input:blank.input,detail:{legacyWorkbook},originalSource:{materials:legacy}},
  {...manual,rows:[original]},priced,'inquiry');
  assert.equal(paste({canDownload:false}).bom.rows[0].basePrice,3.25);
  assert.equal(paste(undefined).bom.rows[0].basePrice,priced[0].fixedPrice);
  pass('旧表更名和粘贴保留导入价及手调价，零价有效，换件不继承固定价或供应商报价');

  const parts=[{...first,name:'配件A',code:'AB-123456',fixedPrice:9},{...other,name:'配件B',code:'B2'},
   {...first,name:'配件C',code:'',unit:'粒/支'}];
  const raw={...original,unit:'',unitStatus:'unknown',specification:'原表规格',usage:2,materialCode:''};
  const source={...blank.source,materials:[
   {...raw,id:'m7',name:'旧名',materialCode:'ab123456'},
   {...raw,id:'m8',name:'配件ｂ',basePrice:0},
   {...raw,id:'m9',name:'配件C',materialCode:'KEEP',basePrice:null}
  ]};
  const before=structuredClone({source,input:blank.input,parts});
  const matched=matchLegacyBom(source,blank.input,parts);
  deskBomSchema.parse(matched);
  assert.deepEqual(matched.rows.map(r=>[r.id,r.name,r.materialCode,r.abbr,r.unit,r.unitStatus,r.basePrice]),[
   ['m7','配件A','AB-123456','SYN','粒','confirmed',3.25],['m8','配件B','B2','SYN','粒','confirmed',0],
   ['m9','配件C','KEEP','SYN','','unknown',null]
  ]);
  assert.deepEqual(matched.routes.map(r=>r.unit),['粒','粒','']);
  assert(matched.rows.every(r=>r.usage===2&&r.specification===raw.specification&&!r.priceBasis));
  assert.deepEqual({source,input:blank.input,parts},before);
  assert.equal(matchLegacyBom(source,{...blank.input,bom:matched},parts),undefined);
  const single={...source,materials:[source.materials[0]]};
  const one=editableBom(single,blank.input);
  const match=(fields={},catalog=parts)=>matchLegacyBom(single,{...blank.input,...fields},catalog);
  const routed={...one,rows:[{...one.rows[0],lossPercent:6}],routes:[{...one.routes[0],slot:'semi',launch:'已有计划',supply:'自制'}]};
  const existing=match({bom:routed});
  assert.deepEqual(existing.routes,[{...routed.routes[0],unit:'粒'}]);
  assert.equal(existing.rows[0].lossPercent,6);
  assert.equal(routed.routes[0].unit,'');
  assert.equal(match({bom:empty}),undefined);
  for(const row of [{name:'已修正'},{materialCode:'手改'},{abbr:'M'},{basePrice:2},{bidB:0},{priceBasis:'standard'},
   {unit:'支',unitStatus:'confirmed'},{pick:'manual'},{id:'added'}])
   assert.equal(match({bom:{...one,rows:[{...one.rows[0],...row}]}}),undefined);
  for(const fields of [{units:[{id:'m7',unit:'支'}]},{materialEdits:[{id:'m7',basePrice:0}]},
   {materialEdits:[{id:'m7',offer:{id:'price'}}]},{rfq:{sheets:[{items:[{id:'m7'}]}]}},
   {rfq:{applied:[{id:'m7'}]}},{rfq:{purchase:[{id:'m7'}]}},{id:'other'},{version:2}])
   assert.equal(match(fields),undefined);
  assert.equal(match({},[...parts,{...first,code:'AB123456'}]),undefined);
  assert.equal(match({},[...parts,{...other,name:'旧名'}]),undefined);
  const byName={...single,materials:[source.materials[1]]};
  assert.equal(matchLegacyBom(byName,blank.input,[...parts,{...first,name:'配件B'}]),undefined);
  const conflict={...single,materials:[{...source.materials[1],materialCode:'NO-MATCH'}]};
  assert.equal(matchLegacyBom(conflict,blank.input,parts),undefined);
  pass('旧表配件按唯一编码或名称补资料，保留原价、损耗和已有路线，跳过歧义、手改、回价、采购及已删行');
 }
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
 await exerciseColorTabs({ok,pass,rawInsert,account,read,engineer,outsider,send,denied,ref});
 await exerciseTableSync({call,pass,rawInsert,account,customer2,read,save,engineer,outsider,send,denied,ref});
 await exerciseFlow({ok,call,pass,rawInsert,rawRecords,account,read,save,engineer,outsider,
  reviewer:identity(policy.reviewerMemberId),approver:identity(policy.finalApproverMemberId)});
 await exerciseProspects({ok,call,pass,rawInsert,rawRecords,account,customer2,engineer,outsider,send,denied,save,read,ref});
}

async function exerciseColorTabs({ok,pass,rawInsert,account,read,engineer,outsider,send,denied,ref}){
 const model='SYN-COLOR-TABS';
 const base={action:'create',customerAccountId:account.id,model,quantity:35,rfq:''};
 const first=(await send({...base,colors:['C1'],automatic:true},engineer)).ids[0];
 const from=ref(await read(first));
 const auto={...base,from,automatic:true};
 await denied({...auto,colors:['C9']},engineer,409);
 const [second,third,fourth]=(await send({...auto,colors:['C2','C3','C4']},engineer)).ids;
 const [manual]=(await send({...base,colors:['C06']},engineer)).ids;
 const legacy=sourceFixture(account,{id:'syn-color-legacy',model,color:'C05',filename:'synthetic-import.xlsx'});
 rawInsert(legacy);
 const list=async()=> (await ok('ie-quote-sources',undefined,engineer)).items.filter(row=>row.model===model);
 const labels=async()=> (await list()).map(row=>row.colorLabel??row.color);
 const rename={action:'renameColor',target:ref(await read(fourth)),color:'枪色'};
 await denied(rename,outsider);
 await denied({...rename,color:'ｃ０５'},engineer,409);
 const request=randomUUID();
 const result=await send(rename,engineer,request);
 assert.deepEqual(await send(rename,engineer,request),result);
 await denied(rename,engineer,409);
 const before=await read(third);
 const original=await Promise.all([first,second,third,fourth,manual,legacy.id].map(async id=>ref(await read(id))));
 const order={action:'orderColors',targets:[original[2],original[0],original[1],...original.slice(3)],orderVersion:0};
 await denied(order,outsider);
 await denied({...order,targets:order.targets.slice(1)},engineer,409);
 await denied({...order,targets:[original[0],...order.targets.slice(1)]},engineer,409);
 await send(order,engineer);
 await denied(order,engineer,409);
 await denied({...order,orderVersion:1,targets:[{...original[2],draftVersion:99},...order.targets.slice(1)]},engineer,409);
 assert.deepEqual(await labels(),['C3','C1','C2','枪色','C06','C05']);
 assert.equal((await list())[0].orderVersion,1);
 await send({action:'archive',target:original[1]});
 assert.deepEqual(await labels(),['C2','C1','枪色','C06','C05']);
 const after=await read(third);
 assert.deepEqual(after.source,before.source);
 assert.deepEqual(after.input,before.input);
 assert.equal(after.basisKey,before.basisKey);
 assert.equal((await read(legacy.id)).source.color,'C05');
 const [added]=(await send({...auto,colors:['C3']},engineer)).ids;
 assert.equal((await read(added)).source.color,'C4');
 assert.deepEqual(await labels(),['C2','C1','枪色','C06','C05','C3']);
 const removed=(await ok('ie-quote-sources')).deleted.find(row=>row.id===second);
 await send({action:'undelete',target:{...original[1],profileVersion:removed.profileVersion}});
 assert.deepEqual(await labels(),['C3','C1','C2','枪色','C06','C05','C4']);
 assert.equal((await read(manual)).source.color,'C06');
 pass('配色快捷改名、单款排序冲突和撤销删除，补位后可新增，原始色号、核价、手工名和导入名保持独立');
}

async function exerciseTableSync({call,pass,rawInsert,account,customer2,read,save,engineer,outsider,send,denied,ref}){
 const model='SYN-TABLE-SYNC';
 const make=(color,owner=account)=>sourceFixture(owner,{model,color,id:'desk-sync-'+color});
 const [one,two,three,other]=[make('A'),make('B'),make('C'),make('D',customer2)];
 for(const row of [one,two,three,other])rawInsert(row);
 const line=(id,name,price)=>({id,name,price,quantity:1,factor:1});
 const polish=line('polish','抛光',4),cut=line('cut','开料',2),local=line('local','独立工序',1);
 const from=await save(await read(one.id),{processes:{labor:{rows:[polish,cut]}}});
 const b=await save(await read(two.id),{
  processes:{labor:{rows:[{...polish,id:'local-polish',price:3},local]}},priceOverride:{currency:'CNY',unitPrice:29}
 });
 const c=await read(three.id);
 const targets=()=>Promise.all([two.id,three.id].map(async id=>ref(await read(id))));
 const change={action:'syncTable',table:'labor',rowIds:[polish.id],from:ref(from),targets:await targets()};
 await denied(change,outsider);
 await denied({...change,targets:[ref(b)]},engineer,409);
 await denied({...change,targets:[ref(b),ref(await read(other.id))]},engineer,409);
 await denied({...change,rowIds:[polish.id,polish.id]},engineer,400);
 await denied({...change,rowIds:undefined},engineer,400);
 const bad=await call('ie-desk-manage',{requestId:randomUUID(),change:{...change,rowIds:['missing']}},engineer);
 assert([400,409].includes(bad.status));
 const requestId=randomUUID(),result=await send(change,engineer,requestId);
 assert.equal(result.changed,2);
 assert.deepEqual(await send(change,engineer,requestId),result);
 const after=await read(two.id);
 assert.deepEqual(after.input.processes.labor.rows.map(r=>[r.name,r.price]),[['抛光',4],['独立工序',1]]);
 assert.equal(after.input.fees.labor,5);
 assert.deepEqual(after.input.priceOverride,b.input.priceOverride);
 assert.equal((await read(three.id)).input.fees.labor,4);
 assert.equal((await read(other.id)).draft,null);
 const again=await send({...change,targets:await targets()},engineer);
 assert.equal(again.changed,0);
 assert.equal(again.undoId,undefined);
 const undo={action:'undoSync',undoId:result.undoId},undoRequest=randomUUID();
 await denied(undo,undefined);
 await denied(undo,outsider);
 const scoped=await call('ie-desk-manage',{requestId:randomUUID(),change:undo},engineer,'POST',{'X-Workspace-Team':'synthetic-desk-team'});
 assert.equal(scoped.status,403);
 const undone=await send(undo,engineer,undoRequest);
 assert.deepEqual(await send(undo,engineer,undoRequest),undone);
 assert.deepEqual((await read(two.id)).input,b.input);
 assert.deepEqual((await read(three.id)).input,c.input);
 assert.equal((await read(two.id)).draft.version,b.draft.version+2);
 await denied(undo,engineer,409);
 pass('勾选人工同步到同款全部配色，独立行及业务价保留，防越权、漏色、错误行和重复写入，整批撤销恢复原稿和无草稿来源');

 const all={...change,rowIds:[],targets:await targets()};
 const sync=await send(all,engineer);
 assert.equal(sync.changed,2);
 const current=await read(two.id);
 assert.deepEqual(current.input.processes.labor.rows.map(x=>x.name),['抛光','开料']);
 assert.equal(current.input.fees.labor,6);
 await denied(all,engineer,409);
 const edited=await save(await read(three.id),{marginPercent:31});
 await denied({action:'undoSync',undoId:sync.undoId},engineer,409);
 assert.deepEqual((await read(two.id)).draft,current.draft);
 assert.deepEqual((await read(three.id)).input,edited.input);
 assert.deepEqual((await read(one.id)).draft,from.draft);
 const stale={...all,targets:await targets(),rowIds:[polish.id],table:'materials'};
 await save(from,{marginPercent:33});
 await denied(stale,engineer,409);
 pass('未勾选整表替换并重算，来源版本过期拒绝同步，目标后续被改动时撤销不覆盖也不部分写入');
}

async function exerciseProspects({ok,call,pass,rawInsert,rawRecords,account,customer2,engineer,outsider,send,denied,save,read,ref}){
 const action='ie-desk-manage',sources='ie-quote-sources';
 const team={'X-Workspace-Team':'synthetic-desk-team'},ungrouped={'X-Workspace-Team':'__ungrouped'};
 const missing={...account,id:'synthetic-blank-code',customer:'合成无编号客户',customerCode:''};
 const duplicate={...account,id:'synthetic-code-a',customerCode:'SYN-DUP-01',customer:'合成重码客户甲'};
 for(const row of [missing,duplicate,{...duplicate,id:'synthetic-code-b',customerCode:' ｓｙｎ－ＤＵＰ－０１ ',customer:'合成重码客户乙'}])rawInsert(row);
 const formal=()=>rawRecords().filter(r=>['customer_account','customer_project_team'].includes(r.kind));
 const before=formal();
 const directory=(await ok(sources,undefined,engineer)).customers;
 assert.deepEqual(directory.find(c=>c.id===account.id),{id:account.id,customer:account.customer,customerCode:account.customerCode});
 assert(!directory.some(c=>[missing.id,duplicate.id,'synthetic-code-b'].includes(c.id)));
 const base={action:'create',rfq:'',model:'SYN-LEAD',colors:['C01'],quantity:100};
 const change={...base,prospectName:'　合成　ＡＢＣ 客商　'};
 await denied(change,outsider);
 for(const attempt of [base,{...change,customerAccountId:account.id},{...change,prospectName:' '},
  {...change,prospectName:'a\u0000b'},{...change,prospectName:'x'.repeat(121)},{...change,teamId:'fake'}]){
  await denied(attempt,engineer,400);
 }
 for(const prospectName of [account.customer,'ＳＹＮ－ＤＥＳＫ',missing.customer,duplicate.customer])
  await denied({...base,prospectName},engineer,409);
 for(const id of [missing.id,duplicate.id])await denied({...base,customerAccountId:id},engineer);
 await denied({...change,colors:['C1','c1']},engineer,409);
 const records=()=>rawRecords().filter(r=>r.kind==='ie_quote_prospect');
 assert.deepEqual(records(),[]);
 const requestId=randomUUID(),created=await send(change,engineer,requestId);
 assert.deepEqual(await send(change,engineer,requestId),created);
 const first=await read(created.ids[0]);
 assert.equal(first.source.customerName,'合成 ABC 客商');
 assert.match(first.source.customerCode,/^LS-[A-F0-9]{10}$/);
 const customerAccountId=first.source.customerAccountId;
 const list=await ok(sources,undefined,engineer);
 assert.deepEqual(list.customers.find(c=>c.id===customerAccountId),
  {id:customerAccountId,customer:'合成 ABC 客商',customerCode:first.source.customerCode,prospect:true});
 assert.equal(records().length,1);
 assert.equal(records()[0].teamId,'__ungrouped');
 assert.equal(rawRecords().filter(r=>r.kind==='audit'&&r.targetId===customerAccountId).length,1);
 assert(!(await ok('ie-quotes',undefined,engineer)).customers.some(c=>c.id===customerAccountId));
 assert.deepEqual(formal(),before);
 pass('清单外按名称新建报价，空名、重复编号、正式名称冲突和越权均拦截，幂等重试不改客户清单及分组');

 const other=await send({...change,prospectName:'合成abc客商',model:'SYN-OTHER'},engineer);
 assert.equal((await read(other.ids[0])).source.customerAccountId,customerAccountId);
 assert.equal(records().length,1);
 await denied({...change,prospectName:'合成abc客商'},engineer,409);
 await denied({...change,from:ref(first)},engineer,400);
 await denied({...base,from:ref(first),customerAccountId:account.id},engineer);
 const reviewed=await save(first,{marginPercent:25});
 const next=await send({...base,customerAccountId,from:ref(reviewed),colors:['C02']},engineer);
 const copied=await read(next.ids[0]);
 assert.equal(copied.input.marginPercent,25);
 assert.equal(copied.source.customerAccountId,customerAccountId);
 await ok('ie-quote-source-preview',copied.input,engineer);
 const id=first.source.id,query='?id='+id;
 const library=(await ok('ie-quote-library',undefined,engineer)).items;
 const saved=library.find(r=>r.kind==='draft'&&r.sourceId===id&&r.version===2);
 assert.equal(saved.customerName,first.source.customerName);
 const historical='ie-quote-library?kind=draft&id='+saved.id+'&version=1';
 assert.equal((await ok(historical,undefined,engineer)).row.customerCode,first.source.customerCode);
 for(const path of [historical,sources+query,'ie-desk-files'+query,'ie-production-bom'+query,'ie-desk-flow'+query]){
  await ok(path,undefined,engineer);
  assert.equal((await call(path,undefined,undefined,'GET',team)).status,403);
 }
 const {basisKey,version,draftVersion}=await ok('ie-desk-flow'+query,undefined,engineer);
 const output={targets:[{id,basisKey,version,draftVersion}],internal:true,currency:'CNY'};
 await ok('ie-desk-output',output,engineer);
 assert.equal((await call('ie-desk-output',{...output,internal:false},engineer)).status,403);
 pass('临时客户规范化复用，支持自动保存、试算、加色与版本回读，复制、工序资料、投产和正式出单仍验证授权');

 const response=await call(sources,undefined,undefined,'GET',team);
 assert.equal(response.status,200);
 const scopedList=await response.json();
 assert(!scopedList.customers.some(c=>c.id===customerAccountId||c.id===customer2.id));
 assert(!scopedList.items.some(r=>r.customerAccountId===customerAccountId));
 const scopedWrite=(change)=>call(action,{requestId:randomUUID(),change},undefined,'POST',team);
 assert.equal((await scopedWrite({...base,customerAccountId})).status,403);
 for(const prospectName of [change.prospectName,customer2.customer,customer2.customerCode]){
  const response=await scopedWrite({...base,prospectName});
  assert.equal(response.status,409);
  assert(!(await response.text()).includes(customer2.customer));
 }
 const grouped=await scopedWrite({...base,prospectName:'合成指定组临时客商'});
 assert.equal(grouped.status,200);
 const groupedQuery='?id='+(await grouped.json()).ids[0];
 assert.equal((await call(sources+groupedQuery,undefined,undefined,'GET',team)).status,200);
 assert.equal((await call(sources+groupedQuery,undefined,undefined,'GET',ungrouped)).status,403);
 assert.equal(records().length,2);
 const offer={category:'material',name:'合成通用零件',specification:'SYN',materialCode:'SYN-97811',
  supplier:'合成供应商',supplierCode:'SYN-TEST',unit:'件',basePrice:2,standardSeconds:null,
  priceSource:'合成价格表',effectiveDate:'2020-01-01',active:true,currency:'CNY',taxBasis:'exclusive'};
 const price=await ok('ie-quote-catalog-save',offer,engineer);
 await ok('ie-quote-catalog-save',{...offer,customerAccountId:account.id},engineer);
 const lookup={customerAccountId,quantity:100,index:0,
  lines:[{code:offer.materialCode,name:offer.name,specification:offer.specification,unit:'件',usage:1}]};
 assert.deepEqual((await ok('ie-quote-price-lookup',lookup,engineer)).items.map(x=>x.id),[price.catalog.id]);
 assert.equal((await call('ie-quote-price-lookup',lookup,undefined,'POST',team)).status,403);
 assert.deepEqual(formal(),before);
 pass('临时客户按分组隔离，不可用重名跨组新建，速查仅返回通用价，正式客户专价不复用');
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
