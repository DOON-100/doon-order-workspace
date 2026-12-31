import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compactLegacyPage,legacyWorkbook,withLegacyPicture} from './ie-legacy-workbook-fixture.mjs';
import {sourceFixture} from './ie-quote-source-fixture.mjs';

export async function testLegacyImport({call,ok,scoped,pass,rawRecords,rawInsert,rawUpdate,files,engineer,other,customer}){
 const action='ie-quote-source-import',list='ie-quote-sources';
 const pages=[{name:'col.15-07'},{name:'col.18-95'}],bytes=withLegacyPicture(legacyWorkbook({pages}));
 function upload(data=bytes,previewKey,selected,filename='synthetic.xlsx'){
  const form=new FormData();
  form.set('file',new File([data],filename));
  if(previewKey!==undefined)form.set('previewKey',previewKey);
  if(selected!==undefined)form.set('sheetIndexes',JSON.stringify(selected));
  return form;
 }
 async function read(action,body){
  const response=await scoped(action,body);
  const value=await response.json();
  assert.equal(response.status,200,JSON.stringify(value));
  return value;
 }
 const before=rawRecords(),fileCount=files.size;
 for(const actor of [other,engineer])assert.equal((await call(action,upload(),actor)).status,403);
 const preview=await read(action,upload()),{previewKey,rows}=preview;
 const previewOnly=action+'-preview';
 assert.deepEqual(await read(previewOnly,upload()),preview);
 assert.equal((await scoped(previewOnly,upload(bytes,previewKey,[2]))).status,400);
 assert.equal((await scoped(previewOnly,{sources:[]})).status,400);
 assert.equal((await call(previewOnly,upload(),engineer)).status,403);
 assert.equal(preview.preview,true);
 assert.deepEqual(preview.insertedIds,[]);
 assert.equal(preview.sheetCount,3);
 assert.deepEqual(rows.map(({sheetIndex,status,model,color,materials,cost,cny,usd})=>
  [sheetIndex,status,model,color,materials,cost,cny,usd]),[
  [2,'ready','SYN-OLD','15-07',1,12,15.6,2.4],[3,'ready','SYN-OLD','18-95',1,12,15.6,2.4]
 ]);
 assert.equal(rows[0].customerName,customer.customer);
 assert.deepEqual(rows.map(row=>row.artwork),[true,false]);
 assert.equal(JSON.stringify(preview).includes('sourceFileKey'),false);
 const duplicate=upload();
 duplicate.append('file',new File([bytes],'duplicate.xlsx'));
 const extra=upload(bytes,previewKey,[2]),duplicateKey=upload(bytes,previewKey,[2]);
 extra.append('customerAccountId','someone-else');
 duplicateKey.append('previewKey',previewKey);
 const mixed=legacyWorkbook({pages:[pages[0],{...pages[1],customerCode:'SYN-SRC-B'}]});
 for(const form of [duplicate,extra,duplicateKey,upload(new Uint8Array([1,2])),upload(mixed),upload(bytes,previewKey),
  upload(bytes,undefined,[2]),upload(bytes,previewKey,[]),upload(bytes,previewKey,[2,2]),upload(bytes,previewKey,[2,4]),
  upload(bytes,previewKey,['2']),upload(bytes,undefined,undefined,'synthetic.xlsm')])
  assert.equal((await scoped(action,form)).status,400);
 for(const customerCode of ['NOT-FOUND','SYN-SRC-B','SYN-SRC-C','SYN-SRC-D']){
  const file=legacyWorkbook({customerCode}),result=await read(action,upload(file));
  assert.equal(result.rows[0].status,'unmatched');
  assert.equal(result.rows[0].customerName,'');
  assert.equal((await scoped(action,upload(file,result.previewKey,[2]))).status,409);
 }
 const repeated=legacyWorkbook({pages:[pages[0],{name:'15-07'}]});
 assert.deepEqual((await read(action,upload(repeated))).rows.map(row=>row.status),['conflict','conflict']);
 const altered=legacyWorkbook({pages:[pages[0],{...pages[1],cells:{G7:9}}]});
 assert.equal((await scoped(action,upload(altered,previewKey,[2]))).status,409);
 assert.equal((await scoped(action,upload(bytes,previewKey,[2],'renamed.xlsx'))).status,409);
 assert.equal((await scoped(action,upload(bytes,previewKey,[2]),'__ungrouped')).status,409);
 assert.equal((await call(action,upload(bytes,previewKey,[2]))).status,409);
 rawUpdate({...customer,version:customer.version+1});
 assert.equal((await scoped(action,upload(bytes,previewKey,[2]))).status,409);
 rawUpdate(customer);
 assert.deepEqual(rawRecords(),before);
 assert.equal(files.size,fileCount);
 pass('旧表预览无写入，拒绝无权、跨客户、重码、重复款色、无效选页、换组、客户版本变化及换表确认');

 const first=rows[0].id,second=rows[1].id;
 const saved=await read(action,upload(bytes,previewKey,[2]));
 assert.deepEqual(saved.insertedIds,[first]);
 const snapshot=rawRecords();
 assert.deepEqual((await read(action,upload(bytes,previewKey,[2]))).insertedIds,[]);
 assert.deepEqual(rawRecords(),snapshot);
 assert.equal(files.size,fileCount+2);
 const additions=snapshot.slice(before.length);
 assert.deepEqual(additions.map(row=>row.kind).sort(),['ie_quote_source','ie_quote_source_profile',
  'ie_quote_source_profile_revision','ie_quote_source_draft','ie_quote_source_revision','ie_legacy_workbook',
  'ie_quote_source_artwork','audit','audit','audit'].sort());
 const listed=(await read(list)).items;
 assert.equal(listed.find(row=>row.id===first).draftVersion,1);
 assert.deepEqual(listed.find(row=>row.id===first).artworkBox,[0,0,1,1,1,1]);
 assert(!listed.some(row=>row.id===second));
 const detail=list+'?id='+first,download=detail+'&legacy=1';
 const legacyDownload='ie-quote-legacy-download?id='+first;
 assert.equal((await scoped(legacyDownload)).status,400);
 assert.equal((await call(legacyDownload+'&legacy=1',undefined,engineer)).status,403);
 assert.deepEqual(new Uint8Array(await (await scoped(legacyDownload+'&legacy=1')).arrayBuffer()),bytes);
 const picture=await scoped(detail+'&artwork=1');
 assert.equal(picture.status,200);
 assert.equal(picture.headers.get('Content-Type'),'image/png');
 assert.equal((await scoped(detail+'&artwork=1',undefined,'__ungrouped')).status,403);
 const record=await read(detail);
 assert.equal(record.draft.version,1);
 assert.equal(record.profile.version,1);
 assert.equal(record.source.original.cny,15.6);
 assert.equal(record.source.materials[0].basePrice,3.5);
 assert.deepEqual(record.legacyWorkbook,{canDownload:true});
 assert.deepEqual((await ok(detail,undefined,engineer)).legacyWorkbook,{canDownload:false});
 const original=await scoped(download);
 assert.equal(original.status,200);
 assert.match(original.headers.get('Content-Disposition'),/^attachment/);
 assert.match(original.headers.get('Cache-Control'),/no-store/);
 assert.deepEqual(new Uint8Array(await original.arrayBuffer()),bytes);
 for(const actor of [other,engineer])assert.equal((await call(download,undefined,actor)).status,403);
 assert.equal((await scoped(download,undefined,'__ungrouped')).status,403);
 const updated=await read('ie-quote-source-save',{draftVersion:1,basisKey:record.basisKey,
  input:{...record.input,quantity:725,materialEdits:[{id:record.source.materials[0].id,basePrice:4.2}]}});
 assert.equal(updated.draft.version,2);
 const reopened=await read(detail);
 assert.equal(reopened.input.quantity,725);
 assert.equal(reopened.input.materialEdits[0].basePrice,4.2);
 assert.equal(reopened.source.materials[0].basePrice,3.5);
 assert.deepEqual(reopened.source.original,record.source.original);
 pass('勾选单页生成工作台资料和核价草稿 V1，编辑保存 V2 可回读，原价及原件不变，整本下载按管理员和工作组授权');

 assert.equal((await scoped(action,upload(bytes,previewKey,[3]))).status,409);
 const again=await read(action,upload(bytes));
 assert.deepEqual(again.rows.map(row=>row.status),['existing','ready']);
 assert.equal(again.rows[0].id,first);
 assert.equal((await scoped(action,upload(bytes,again.previewKey,[2,3]))).status,409);
 const key=additions.find(row=>row.kind==='ie_legacy_workbook').sourceFileKey;
 const stored=files.get(key),corrupt=bytes.slice();
 corrupt[0]^=1;
 const prior=rawRecords();
 files.set(key,corrupt);
 assert.equal((await scoped(download)).status,409);
 assert.equal((await scoped(action,upload(bytes,again.previewKey,[3]))).status,409);
 assert.deepEqual(rawRecords(),prior);
 files.set(key,stored);
 const complete=await read(action,upload(bytes,again.previewKey,[3]));
 assert.deepEqual(complete.insertedIds,[second]);
 assert.equal(files.size,fileCount+2);
 assert.equal((await scoped(list+'?id='+second+'&artwork=1')).status,404);
 assert.deepEqual(new Uint8Array(await (await scoped(list+'?id='+second+'&legacy=1')).arrayBuffer()),bytes);
 assert.deepEqual((await read(action,upload(bytes,undefined,undefined,'renamed.xlsx'))).rows.map(row=>row.status),
  ['existing','existing']);
 const conflict=await read(action,upload(altered));
 assert.deepEqual(conflict.rows.map(row=>row.status),['conflict','conflict']);
 assert.equal((await scoped(action,upload(altered,conflict.previewKey,[2]))).status,409);
 assert.deepEqual(await read(detail),reopened);
 const partlyExisting=legacyWorkbook({pages:[pages[0],{name:'col.NEW'}]});
 const partial=await read(action,upload(partlyExisting));
 assert.deepEqual(partial.rows.map(row=>row.status),['conflict','ready']);
 const unchanged=rawRecords();
 assert.equal((await scoped(action,upload(partlyExisting,partial.previewKey,[2,3]))).status,409);
 assert.deepEqual(rawRecords(),unchanged);
 for(const prefix of ['','ie_art_','ie_profile_']){
  const data=legacyWorkbook({model:'SYN-COLLISION-'+prefix});
  const start=await read(action,upload(data));
  rawInsert({id:prefix+start.rows[0].id,kind:'synthetic_collision'});
  assert.equal((await read(action,upload(data))).rows[0].status,'conflict');
  assert.equal((await scoped(action,upload(data,start.previewKey,[2]))).status,409);
 }
 assert.equal(files.size,fileCount+2);
 pass('同一原件按页带图、补导其他配色和安全重试，拒绝损坏原件、同款色及被其他记录占用的编号');

 const reference=sourceFixture(customer,{id:'synthetic-legacy-reference',model:'SYN-REFERENCE'});
 const data={
  labor:[{name:'合成工序',base:1,factor:1,remark:''}],
  out:[{name:'合成外发',part:'配件',unit:'件',price:2}],
  plate:[{code:'S1',name:'合成色',en:''}],
  difficulty:[{code:'D1',name:'合成难度',factor:1.2}]
 };
 const catalogHash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 rawInsert(reference);
 rawInsert({kind:'ie_quote_process_catalog',id:'ie_process_catalog_'+catalogHash,data});
 rawInsert({kind:'ie_quote_source_processes',id:'ie_processes_'+reference.id,sourceId:reference.id,
  customerAccountId:customer.id,sourceVersion:reference.version,sourceSha256:reference.sha256,
  sheetIndex:reference.sheetIndex,processes:{},catalogHash});
 const workbook=additions.find(row=>row.kind==='ie_legacy_workbook');
 const manual=before.find(row=>row.kind==='ie_quote_source'&&row.customerAccountId===customer.id&&!row.sourceFilename);
 const settings=id=>'ie-process-settings?id='+id;
 const beforeRead=rawRecords();
 assert.deepEqual((await read(settings(manual.id))).inheritedCatalog,data);
 assert.deepEqual((await read(settings(first))).inheritedCatalog,data);
 assert.deepEqual((await ok(settings(second),undefined,engineer)).inheritedCatalog,data);
 assert.equal((await scoped(settings(first),undefined,'__ungrouped')).status,403);
 for(const mismatch of [{customerAccountId:'another-customer'},{sourceSha256:'0'.repeat(64)},{sourceIds:[second]}]){
  rawUpdate({...workbook,...mismatch});
  assert.equal((await read(settings(first))).inheritedCatalog,undefined);
 }
 rawUpdate(workbook);
 assert.deepEqual(rawRecords(),beforeRead);
 assert.equal(files.size,fileCount+2);
 pass('旧表导入与手工报价同享本客户四类基础清单，关联错客户、错原件或错页时不继承，读取不改报价');

 const model='SYN-LEGACY-MIXED',fullPage={name:'col.01'};
 const compact=compactLegacyPage({name:'col.03',cells:{
  G7:1.7475,H7:{t:'n',f:'F7*G7*2',v:6.99},
  B8:2,C8:'SYN-CENT',D8:'合成按分计价配件',F8:1,G8:0.0075,H8:{t:'n',f:'ROUND(F8*G8,2)',v:0.01},
  B21:3,C21:'SYN-ZERO',D21:'合成零价配件',F21:1,G21:0,H21:0,
  C29:'合成外发费',H29:0.8,H35:{t:'n',f:'SUM(H27:H34)',v:2},
  H47:{t:'n',f:'H24+H35+H46',v:12.8}
 }});
 const mixedPages=hidden=>legacyWorkbook({model,pages:[fullPage,hidden,compact]});
 const hidden=compactLegacyPage({name:'col.02',hidden:true});
 const mixedBytes=mixedPages(hidden),beforeMixed=rawRecords(),priorFiles=files.size;
 const hiddenOther=mixedPages({...hidden,customerCode:'SYN-SRC-B'});
 assert.equal((await scoped(previewOnly,upload(hiddenOther))).status,400);
 const damaged=legacyWorkbook({model,pages:[fullPage,compactLegacyPage({name:'col.03',cells:{G6:'单价（含税）'}})]});
 assert.equal((await scoped(action,upload(damaged))).status,400);
 const wrongTotal=legacyWorkbook({model,pages:[compactLegacyPage({cells:{H47:{t:'n',f:'H24+H35+H46',v:99}}})]});
 const mismatch=(await read(previewOnly,upload(wrongTotal))).rows[0];
 assert.equal(mismatch.cost,99);
 assert(mismatch.warnings.some(text=>text.includes('H47')));
 const checked=await read(previewOnly,upload(mixedBytes));
 assert.equal(checked.sheetCount,4);
 assert.deepEqual(checked.rows.map(r=>[r.sheetIndex,r.color,r.materials,r.cost,r.cny,r.usd,r.status]),[
  [2,'01',1,12,15.6,2.4,'ready'],[4,'03',3,12.8,15.6,2.4,'ready']
 ]);
 assert.equal((await scoped(action,upload(mixedBytes,checked.previewKey,[2,3,4]))).status,400);
 assert.deepEqual(rawRecords(),beforeMixed);
 assert.equal(files.size,priorFiles);
 const [longRow,shortRow]=checked.rows;
 assert(!shortRow.warnings.some(text=>text.includes('不一致')||text.includes('不符')));
 const applyCompact=()=>read(action,upload(mixedBytes,checked.previewKey,[4]));
 assert.deepEqual((await applyCompact()).insertedIds,[shortRow.id]);
 const afterMixed=rawRecords();
 assert(!afterMixed.some(row=>row.id===longRow.id));
 assert.deepEqual((await applyCompact()).insertedIds,[]);
 assert.deepEqual(rawRecords(),afterMixed);
 assert.equal(files.size,priorFiles+1);
 const shortUrl=list+'?id='+shortRow.id,opened=await read(shortUrl);
 const {source}=opened;
 assert.deepEqual([source.model,source.color,source.sheetIndex,source.quantity,source.fx,source.lossPercent],
  [model,'03',4,420,6.5,10]);
 assert.deepEqual(source.materials.map(row=>[row.materialCode,row.usage,row.basePrice,row.coefficient]),[
  ['SYN-1',2,1.7475,2],['SYN-CENT',1,0.0075,1],['SYN-ZERO',1,0,1]
 ]);
 assert.deepEqual([source.labor,source.fixed,source.outsourcing,source.rack,source.rackIncluded],[2.5,0.6,1,0,true]);
 assert.deepEqual(source.original,{material:7,loss:0.7,plating:1,cost:12.8,cny:15.6,usd:2.4});
 assert.equal(opened.draft.version,1);
 assert.deepEqual(opened.trial.materialAmounts,[6.99,0.01,0]);
 const {material,loss,plating,cost}=opened.trial.amounts;
 assert.deepEqual([material,loss,plating,cost],[7,0.7,1,12.8]);
 assert.deepEqual(new Uint8Array(await (await scoped(shortUrl+'&legacy=1')).arrayBuffer()),mixedBytes);
 assert.deepEqual((await read(previewOnly,upload(mixedBytes))).rows.map(r=>r.status),['ready','existing']);
 pass('长短版混合报价保留页码，拒绝隐藏跨客户页和含税明细，提示成本差异，回读系数、按分取价、末行零价、费用及整本原件');

 const variants=legacyWorkbook({model:'SYN-VARIANTS',pages:[
  compactLegacyPage({name:'A'}),compactLegacyPage({name:'A ',cells:{E7:'另一种规格'}})
 ]});
 function split(file,key,indexes){
  const form=upload(file,key,indexes);
  form.set('splitDuplicates','1');
  return form;
 }
 const blocked=await read(previewOnly,upload(variants));
 assert.ok(blocked.rows.every(row=>row.status==='conflict'&&row.distinguishable));
 assert.ok((await read(previewOnly,split(repeated))).rows.every(row=>row.status==='conflict'&&!row.distinguishable));
 const previewSplit=await read(previewOnly,split(variants));
 assert.deepEqual(previewSplit.rows.map(r=>[r.color,r.status]),[['A（第2页）','ready'],['A（第3页）','ready']]);
 const keep=rawRecords();
 assert.equal((await scoped(action,split(variants,blocked.previewKey,[2]))).status,409);
 assert.equal((await scoped(action,upload(variants,previewSplit.previewKey,[2]))).status,409);
 const unsupported=split(variants);
 unsupported.set('splitDuplicates','yes');
 assert.equal((await scoped(action,unsupported)).status,400);
 assert.deepEqual(rawRecords(),keep);
 const saveVariants=()=>read(action,split(variants,previewSplit.previewKey,[2,3]));
 const savedVariants=await saveVariants();
 assert.equal(savedVariants.insertedIds.length,2);
 assert.deepEqual((await saveVariants()).insertedIds,[]);
 const savedRows=rawRecords().filter(r=>savedVariants.insertedIds.includes(r.id));
 assert.deepEqual(savedRows.map(r=>r.color),['A','A']);
 for(const row of previewSplit.rows){
  const detail=await read(list+'?id='+row.id);
  assert.equal(detail.source.color,row.color);
  assert.equal(detail.draft.version,1);
 }
 assert.ok((await read(previewOnly,upload(variants))).rows.every(row=>row.status==='existing'));
 pass('同名不同规格需按页码重新预览确认，原始配色不变，重复表、篡改选项和重放均不产生重复报价');
}
