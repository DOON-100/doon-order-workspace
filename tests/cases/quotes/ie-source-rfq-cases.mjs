import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,strFromU8} from 'fflate';
import {build} from 'esbuild';
import * as XLSX from 'xlsx';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';
import {testIeSrmComparison} from '../../helpers/ie-srm-comparison.mjs';
import {testIeSrmStaff} from '../../helpers/ie-srm-staff.mjs';

export async function testIeSourceRfq({ok,call,pass,rawRecords,rawInsert}){
 const api='ie-quote-sources',save='ie-quote-source-save';
 const records=rawRecords(),policy=records.find(row=>row.kind==='ie_quote_policy');
 const {userId,email,name}=records.find(row=>row.kind==='member'&&row.id===policy.engineerMemberId);
 const engineer={userId,email,displayName:name,fullName:name};
 const customer={id:'synthetic-rfq-account',kind:'customer_account',customer:'合成询价客户',customerCode:'SYN-RFQ',
  active:true,salesName:'',serviceName:'',pmcName:'',quoteMemberIds:[],version:1};
 const source=sourceFixture(customer,{id:'synthetic-rfq-source'});
 rawInsert(customer);rawInsert(source);
 const detail=api+'?id='+source.id;
 const {input,basisKey}=await ok(detail,undefined,engineer);
 const outfile='test-output/ie-source-rfq-test.mjs';
 await build({stdin:{contents:"export * from './lib/ie-source-rfq';export * from './lib/ie-source-rfq-workbook';export {rfqPackageDownload} from './lib/ie-source-rfq-export';export * from './lib/ie-desk-materials';export * from './lib/ie-desk-quote-output';export * from './lib/ie-srm-comparison';",resolveDir:process.cwd()},
  outfile,bundle:true,platform:'node',format:'esm',packages:'external'});
 const {readRfqWorkbook,rfqDownload,rfqPackageDownload,verifyRfqUpload,applyRfqSheet,rfqVendorByMaterial,rfqComparison,rfqMaterials,
  normalizeRfq,mapRfqSibling,rfqToolByMaterial,rfqCatalogTools,rfqPurchase,verifyRfqChange,routeFor,editableBom,
  factoryRows,appliedRfqQuotes,deskLinePrice,materialPriceChoices,compareRfqReplies}=await import('../../../'+outfile);
 const date='2026-01-01';
 testIeSrmComparison({compareRfqReplies,pass});
 await testIeSrmStaff({source,input,basisKey,rfqMaterials,pass});
 const logo=await readFile('public/brand/doon-eyewear-manufacturing.jpg');
 const download=(names,selection=['m1'],excluded=[])=>rfqDownload(source,input,selection,date,excluded,names,logo);
 await assert.rejects(download([],['m2']),/单位/);
 await assert.rejects(download([],['m1'],['m1']),/选择/);
 const template=await download([]);
 assert.ok(template.filename.endsWith('.xlsx'));
 const generic=XLSX.read(template.bytes,{type:'array'}).Sheets['配件询价单'];
 assert.equal(generic.B4?.v??'','');
 const prefilled=await download(['合成甲']);
 const book=XLSX.read(prefilled.bytes,{type:'array'}),sheet=book.Sheets[book.SheetNames[0]];
 assert.equal(sheet.B4.v,'合成甲');assert.equal(sheet.I7?.v??'','');assert.equal(sheet.A8,undefined);
 assert.equal(sheet.C7.v,source.materials[0].name);
 assert.ok(!JSON.stringify(sheet).includes(customer.customer));
 assert.doesNotMatch(JSON.stringify(sheet),/询价行号|供应商编号|"R1"/);
 const special=['合成甲/乙','合成甲:乙','=合成<&>','合成甲/乙'];
 const downloadBatch=await download(special);
 assert.ok(downloadBatch.filename.endsWith('.zip'));
 const entries=unzipSync(downloadBatch.bytes);
 assert.equal(Object.keys(entries).length,3);
 const unchanged=unzipSync(prefilled.bytes);
 delete unchanged['xl/sharedStrings.xml'];
 assert.ok(logo.equals(unchanged['xl/media/doon.jpg']));
 assert.match(strFromU8(unchanged['xl/worksheets/sheet1.xml']),/sqref="J7:J7"/);
 for(const [index,[name,data]] of Object.entries(entries).entries()){
  assert.ok(name.endsWith('.xlsx')&&!name.includes('/')&&!name.includes(':'));
  const supplier=XLSX.read(data,{type:'array'}).Sheets['配件询价单'].B4;
  assert.equal(supplier.v,special[index]);assert.equal(supplier.f,undefined);
  const parts=unzipSync(data);
  delete parts['xl/sharedStrings.xml'];
  assert.deepEqual(parts,unchanged);
 }
 const prefix='供应商'.repeat(20),longNames=[prefix+'甲',prefix+'乙'];
 const longFiles=unzipSync((await rfqDownload({...source,model:'长款号'.repeat(20)},input,['m1'],date,[],longNames,logo)).bytes);
 assert.equal(Object.keys(longFiles).length,2);
 for(const [index,[name,data]] of Object.entries(longFiles).entries()){
  assert.ok(Buffer.byteLength(name)<=255);
  assert.equal(XLSX.read(data,{type:'array'}).Sheets['配件询价单'].B4.v,longNames[index]);
 }
 pass('询价单内嵌中台标志，无内部询价行号和供应商编号，批量文件仅名称不同，特殊字符安全、重名文件不覆盖');
 await testRfqPackages({source,input,rfqPackageDownload,readRfqWorkbook,date,logo,pass});
 XLSX.utils.sheet_add_aoa(sheet,[[11.3,'是',0,'回价备注']],{origin:'I7'});
 const bytes=new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'}));
 const filename='reply.xlsx',file=await readRfqWorkbook(bytes,filename);
 const reply=file.preview(file.names[0],source,input,['m1']).sheet;
 assert.equal(reply.vendor,'合成甲');
 assert.equal(reply.vendorCode,'');
 assert.equal(reply.items[0].id,'m1');
 assert.equal(reply.items[0].row,7);
 reply.vendorCode='A';
 reply.acknowledged=true;
 reply.date=date;
 const next=applyRfqSheet(source,input,reply);
 const converted={...source.materials[0],id:'mapped'};
 const otherColor={...source,id:'synthetic-other-color',color:'C02',materials:[converted]};
 const candidate={source:otherColor,input:{...input,id:otherColor.id}};
 const mapped=mapRfqSibling(source,input,reply,candidate);
 assert.deepEqual(mapped.items,[{...reply.items[0],id:'mapped'}]);
 assert.equal(mapRfqSibling(source,input,reply,{...candidate,inquiryExcluded:['mapped']}),undefined);
 assert.equal(mapRfqSibling(source,input,reply,candidate,['m1']),undefined);
 for(const conflict of [
  {customerAccountId:'other-customer'},{drawingVersion:'other-version'},{model:'other-style'},{color:source.color},
  {historyPrice:{unitPrice:1,currency:'CNY'}},{tooling:{mode:'separate',amountCny:12}},
  {materials:[converted,{...converted,id:'duplicate'}]},{materials:[{...converted,materialCode:'OTHER'}]},
  {materials:[{...converted,specification:'OTHER'}]},{materials:[{...converted,unitStatus:'candidate'}]}
 ])assert.equal(mapRfqSibling(source,input,reply,{...candidate,source:{...otherColor,...conflict}}),undefined);
 for(const conflict of [
  {quantity:1},{toolMode:'separate'},{priceOverride:{currency:'CNY',unitPrice:1}},{materialEdits:[{id:'mapped',basePrice:12}]}
 ])assert.equal(mapRfqSibling(source,input,reply,{...candidate,input:{...candidate.input,...conflict}}),undefined);
 for(const pick of ['manual','skip']){
  const bom={mode:'pair',rows:[{...converted,pick}],routes:[routeFor(converted)]};
  assert.equal(mapRfqSibling(source,input,reply,{...candidate,input:{...candidate.input,bom}}),undefined);
 }
 pass('同款配色仅映射唯一匹配的已确认外购材料，排除异客户、重复配件、单位冲突、已定价、单列模具及人工价');
 assert.deepEqual(next.materialEdits,[{id:'m1',basePrice:10}]);
 assert.equal(next.rfq.sheets[0].items[0].tool,0);
 assert.equal(rfqVendorByMaterial(next).get('m1'),'A · 合成甲');
 await verifyRfqUpload(bytes,filename,source,next);
 await assert.rejects(verifyRfqUpload(bytes,filename,source,next,['m1']),/匹配/);
 const wrongPrice=structuredClone(next);
 wrongPrice.rfq.applied[0].price=8;
 assert.throws(()=>normalizeRfq(source,wrongPrice),/最高未税价/);
 const checkText=async(text,extension='csv')=>{
  const data=new TextEncoder().encode(text);
  const loaded=await readRfqWorkbook(data,'reply.'+extension);
  return loaded.preview(loaded.names[0],source,input,['m1']);
 };
 const part=source.materials[0].name;
 {
  const materials=['left','right'].map(id=>({...source.materials[0],id,materialCode:'RFQ-01'}));
  const routes=materials.map((m,i)=>({...routeFor(m),slot:'',supply:'外购',pos:i?'右侧':'左侧'}));
  const samePart={...input,bom:{mode:'ie',rows:materials,routes}};
  const incomplete=structuredClone(samePart);
  incomplete.bom.routes[0].pos='';
  await assert.rejects(rfqDownload(source,incomplete,['left'],date,[],['合成甲'],logo),/重复配件/);
  incomplete.bom.rows[0].materialCode='';
  await assert.rejects(rfqDownload(source,incomplete,['left'],date,[],['合成甲'],logo),/无法唯一匹配/);
  const header='供应商,合成甲\n款号,物料编码,物料名称,规格,使用部位,单位,单价,是否含税\n';
  const line=(pos,price)=>[source.model,'RFQ-01',part,materials[0].specification,pos,materials[0].unit,price,'否'].join(',');
  const replyBytes=new TextEncoder().encode(header+line('右侧',2)+'\n'+line('左侧',1));
  const parsed=await readRfqWorkbook(replyBytes,'by-position.csv');
  const preview=parsed.preview(parsed.names[0],source,samePart);
  assert.equal(preview.sheet.vendor,'合成甲');
  assert.equal(preview.sheet.vendorCode,'');
  assert.deepEqual(preview.sheet.items.map(m=>[m.id,m.price]),[['right',2],['left',1]]);
  const matched=applyRfqSheet(source,samePart,{...preview.sheet,date,vendorCode:'A'});
  await assert.rejects(verifyRfqUpload(replyBytes,'by-position.csv',source,matched),/核实/);
  matched.rfq.sheets[0].acknowledged=true;
  await verifyRfqUpload(replyBytes,'by-position.csv',source,matched);
  for(const pos of ['','未知部位']){
   const ambiguous=await readRfqWorkbook(new TextEncoder().encode(header+line(pos,3)),'ambiguous.csv');
   assert.throws(()=>ambiguous.preview(ambiguous.names[0],source,samePart),/唯一匹配/);
   assert.throws(()=>ambiguous.preview(ambiguous.names[0],source,samePart,['left']),/唯一匹配/);
  }
  const legacy=await checkText('询价行号,名称,单价,供应商,供应商编号\nR1,'+part+',1,合成甲,A');
  assert.equal(legacy.sheet.items[0].id,'m1');
  assert.equal(legacy.sheet.vendorCode,'A');
  pass('无行号回价按使用部位识别倒序的同名配件，歧义拦截，补供应商编号须核实，旧询价行号仍可读取');
 }
 const blank=await checkText('名称,单价,供应商\n'+part+',,甲');
 assert.equal(blank.sheet.items[0].price,null);
 assert.throws(()=>applyRfqSheet(source,input,{...blank.sheet,date}),/有效单价/);
 const zero=await checkText('名称\t未税单价\t供应商\n'+part+'\t0\t甲','tsv');
 assert.equal(zero.sheet.items[0].price,0);assert.equal(zero.missing,true);
 const free=applyRfqSheet(source,input,{...zero.sheet,date});
 assert.equal(free.materialEdits[0].basePrice,0);
 await assert.rejects(verifyRfqUpload(new TextEncoder().encode('名称\t未税单价\t供应商\n'+part+'\t0\t甲'),'reply.tsv',source,free),/核实/);
 await assert.rejects(checkText('名称,单价,税率\n'+part+',1,9%'),/税别/);
 await assert.rejects(checkText('名称,单价,单价\n'+part+',9,8'),/多个单价/);
 await assert.rejects(checkText('名称,含税单价,是否含税\n'+part+',9,否'),/不一致/);
 await assert.rejects(checkText('名称,单价\n'+part+',-1'),/非负/);
 await assert.rejects(checkText('名称,币种,单价\n'+part+',USD,1'),/人民币/);
 await assert.rejects(checkText('名称,单价\n'+part+',1\n'+part+',2'),/重复/);
 await assert.rejects(checkText('名称,单位,单价\n'+part+',副,1'),/匹配/);
 await assert.rejects(checkText('名称,单价,供应商\n'+part+',1,甲\n'+part+',2,乙'),/不同供应商/);
 pass('回价 XLSX、CSV 和 TSV 预检区分空值与零价，拒绝重复配件、混厂商、异常金额、错税别和单位冲突');
 const form=(data,version=0)=>{
  const body=new FormData();
  body.append('file',new File([bytes],filename));
  body.append('payload',JSON.stringify({input:data,basisKey,draftVersion:version}));
  return body;
 };
 const altered=structuredClone(next);
 altered.rfq.sheets[0].items[0].note='未授权改动';
 assert.equal((await call(save,form(altered),engineer)).status,400);
 assert.equal((await call(save,{input:next,basisKey,draftVersion:0},engineer)).status,400);
 const stored=await ok(save,form(next),engineer);
 assert.equal(stored.draft.version,1);
 assert.equal(stored.trial.materialAmounts[0],10);
 assert.equal((await ok(save,form(next),engineer)).draft.version,1);
 const original=await call(detail+'&reply='+reply.sha256,undefined,engineer);
 assert.equal(original.status,200);assert.deepEqual(new Uint8Array(await original.arrayBuffer()),bytes);
 assert.equal((await call(save,{input:altered,basisKey,draftVersion:1},engineer)).status,400);
 const manual={...reply,vendor:'合成乙',vendorCode:'B',filename:'',sheet:'',sha256:'',
  items:[{...reply.items[0],price:8,tax:0,tool:1}]};
 const compared=applyRfqSheet(source,stored.input,manual);
 const [row]=rfqComparison(rfqMaterials(source,input),compared.rfq.sheets);
 assert.equal(row.best.net,10);assert.equal(row.low.net,8);assert.equal(row.gap,2);
 const [automatic]=rfqPurchase(source,compared,200);
 assert.equal(automatic.chosen.net,8);assert.equal(automatic.required,200);assert.equal(automatic.total,1600);
 assert.equal(rfqPurchase(source,compared,null)[0].total,null);
 assert.equal(rfqToolByMaterial(compared).get('m1'),0);
 const invalid={...compared.rfq,purchase:[{id:'m1',vendorKey:'#MISSING'}]};
 assert.throws(()=>verifyRfqChange(compared.rfq,invalid),/采购/);
 assert.equal((await call(save,{input:{...compared,rfq:invalid},draftVersion:1,basisKey},engineer)).status,400);
 const chosen={...compared,rfq:{...compared.rfq,purchase:[{id:'m1',vendorKey:'#A'}]}};
 const second=await ok(save,{input:chosen,draftVersion:1,basisKey},engineer);
 assert.equal(rfqPurchase(source,second.input,200)[0].total,2000);
 assert.equal(second.input.materialEdits[0].basePrice,10);
 const increased=applyRfqSheet(source,second.input,{...manual,items:[{...manual.items[0],price:11}]});
 assert.equal(increased.rfq.sheets.length,2);
 assert.equal(increased.materialEdits[0].basePrice,11);
 const removed=applyRfqSheet(source,second.input,reply,true);
 assert.equal(removed.materialEdits[0].basePrice,8);
 assert.equal(rfqToolByMaterial(removed).get('m1'),1);
 const pending=rfqPurchase(source,removed,200)[0];
 assert.ok(pending.stale);assert.equal(pending.total,null);
 pass('预填供应商，不回填单价。采购按订单副数 × 用量取最低未税价，手选价独立保存，被移除后需重选，报价模具费随最高价联动');
 const third=await ok(save,{input:removed,draftVersion:2,basisKey},engineer);
 const reverted=applyRfqSheet(source,third.input,manual,true);
 assert.deepEqual(reverted.materialEdits,[]);
 const edited=applyRfqSheet(source,{...compared,materialEdits:[{id:'m1',basePrice:12}]},reply,true);
 assert.equal(edited.materialEdits[0].basePrice,12);
 assert.equal(rfqVendorByMaterial(edited).size,0);
 pass('回价模板仅含勾选材料，原件复核、按最高未税价回填、移除还原与人工价保护通过');

 {
  const custom=sourceFixture(customer,{id:'synthetic-edited-bom',model:'SYN-EDITED'});
  rawInsert(custom);
  const url=api+'?id='+custom.id;
  const start=await ok(url,undefined,engineer);
  const base=editableBom(custom,start.input,start.bomRouting);
  const component={...base.rows[0],id:'new-row',materialCode:'SYN-NEW',name:'合成采购件',usage:2,coefficient:1.5,
   basePrice:.8,bidA:1.13,bidB:.8,pick:'high',tool:70};
  const ignored={...component,id:'excluded-row',materialCode:'SYN-EX',tool:null,pick:'skip',name:'合成排除件',usage:1};
  const routes=[routeFor(component),routeFor(ignored)];
  const pair={...base,mode:'pair',supplierA:'甲',supplierB:'乙',taxA:13,taxB:0,rows:[component,ignored],routes};
  const newInput={...start.input,bom:pair};
  const preview=data=>ok('ie-quote-source-preview',data,engineer);
  const high=await preview(newInput);
  assert.deepEqual(high.materialAmounts,[2,0]);
  assert.equal(high.pendingUnits,0);
  const low=await preview({...newInput,bom:{...pair,rows:[{...component,pick:'low'},ignored]}});
  assert.deepEqual(low.materialAmounts,[1.6,0]);
  const library=await preview({...newInput,bom:{...pair,mode:'library'}});
  assert.deepEqual(library.materialAmounts,[1.6,0]);
  assert.equal((await call('ie-quote-source-preview',{...newInput,bom:{...pair,routes:[...routes].reverse()}},engineer)).status,400);
  const ie={...newInput,bom:{...pair,mode:'ie',rows:[component],routes:[routes[0]]}};
  assert.deepEqual((await preview(ie)).materialAmounts,[2.4]);
  const response={...manual,items:[{...manual.items[0],id:component.id,price:.8,tool:35}]};
  const taxed={...response,items:[{...response.items[0],price:0.01,tax:13}]};
  const hundred={...ie,bom:{...ie.bom,rows:[{...component,usage:100}]}};
  const current=applyRfqSheet(custom,hundred,taxed);
  assert.equal(current.materialEdits[0].basePrice,0.00885);
  assert.deepEqual((await preview(current)).materialAmounts,[0.88]);
  assert.equal(rfqPurchase(custom,current,1)[0].amount,0.88);
  const prior=structuredClone(current);
  delete prior.rfq.netPrecision;
  assert.deepEqual((await preview(prior)).materialAmounts,[0.89]);
  assert.equal(rfqPurchase(custom,prior,1)[0].amount,0.89);
  const receiving=applyRfqSheet(custom,ie,response);
  const replyTrial=await preview(receiving);
  assert.deepEqual(replyTrial.materialAmounts,[1.6]);
  assert.equal(replyTrial.sale.toolTotalCny,35);
  assert.equal(replyTrial.sale.toolingShareCny,0);
  assert.equal(replyTrial.sale.toolingCny,null);
  const share=await preview({...receiving,toolMode:'share'});
  assert.equal(share.sale.toolingShareCny,.35);
  assert.equal(share.sale.toolingCny,null);
  assert.equal(share.amounts.cost,Number((replyTrial.amounts.cost+.35).toFixed(2)));
  const separate=await preview({...receiving,toolMode:'separate'});
  assert.equal(separate.sale.toolingCny,35);
  assert.equal(separate.sale.toolingShareCny,0);
  assert.equal(separate.amounts.cost,replyTrial.amounts.cost);
  assert.equal(separate.sale.totalCny,separate.sale.productCny+35);
  const override=await preview({...receiving,toolMode:'share',toolingCny:50});
  assert.equal(override.sale.toolingShareCny,.5);
  const result=await ok(save,{input:{...receiving,toolMode:'share'},draftVersion:0,basisKey:start.basisKey},engineer);
  assert.deepEqual(result.trial.materialAmounts,[1.6]);
  const reloaded=await ok(url,undefined,engineer);
  assert.deepEqual(reloaded.input.bom.rows.map(row=>row.id),[component.id]);
  assert.equal(reloaded.trial.sale.toolingShareCny,.35);
  assert.equal(reloaded.source.materials.length,custom.materials.length);
  const index=(await ok('ie-quote-library',undefined,engineer)).items;
  const row=index.find(r=>r.kind==='draft'&&r.sourceId===custom.id);
  assert.equal(row.sourceVersion,custom.version);
  assert.equal(row.breakdown.toolingShareCny,.35);
  assert.equal(row.breakdown.targetCny,share.sale.targetCny);
  assert.equal(row.breakdown.plate.first,start.input.fees.plating);
  assert.equal(row.breakdown.plate.total,share.amounts.plating*start.input.quantity);
  assert.equal(row.breakdown.plate.model,'整体核定');
  assert.equal(row.breakdown.total,share.sale.totalUsd);
  assert.equal(row.breakdown.tooling,null);
  assert.equal(row.breakdown.grossMarginPercent,share.sale.grossMarginPercent);
  pass('新增材料清单与两厂比价、跳过计价、RFQ 单价按件不重乘系数、模具随最高价覆盖并可分摊或另计，保存回读保留原始清单');

  const ab={...component,bidA:2,bidB:3},untouched={...ignored,pick:'a',bidA:1.13};
  const dual={...newInput,bom:{...pair,rows:[ab,untouched]}};
  const five={...response,items:[{...response.items[0],price:5.65,tax:13}]};
  const four={...response,vendor:'合成丙',vendorCode:'C',items:[{...response.items[0],price:4,tool:80}]};
  const filled=applyRfqSheet(custom,dual,five);
  assert.deepEqual(filled.bom,dual.bom);
  assert.deepEqual(materialPriceChoices(dual.bom.rows,filled).map(r=>[r.price,r.source,r.fillable]),[[5,'B · 合成乙',false],[1,'甲',false]]);
  const unpriced={...ab,basePrice:null},missing={...unpriced,bidA:null,bidB:null};
  assert.deepEqual(materialPriceChoices([unpriced,missing,{...missing,pick:'skip'},{...missing,pick:'manual'}],dual)
   .map(r=>[r.price,r.fillable]),[[3,false],[null,true],[0,false],[null,false]]);
  assert.deepEqual((await preview(dual)).materialAmounts,[6,1]);
  const priced=await preview(filled);
  assert.deepEqual(priced.materialAmounts,[10,1]);
  assert.equal(priced.sale.toolTotalCny,35);
  assert.equal(appliedRfqQuotes(filled).get(ab.id).net,5);
  const output=factoryRows({source:custom,input:filled,trial:priced,version:2});
  assert.deepEqual(output[4].slice(6,11),[5,'按件',10,'B · 合成乙',35]);
  assert.equal(output[5][9],'甲');
  const comparedPair=applyRfqSheet(custom,filled,four);
  assert.deepEqual((await preview(comparedPair)).materialAmounts,[10,1]);
  assert.equal(rfqPurchase(custom,comparedPair,100)[0].chosen.net,4);
  const reduced=applyRfqSheet(custom,comparedPair,five,true);
  assert.deepEqual((await preview(reduced)).materialAmounts,[8,1]);
  const restored=applyRfqSheet(custom,reduced,four,true);
  assert.deepEqual(restored.bom,dual.bom);
  assert.deepEqual((await preview(restored)).materialAmounts,[6,1]);
  assert.equal((await preview(restored)).sale.toolTotalCny,70);
  const oldPair=structuredClone(filled);
  delete oldPair.rfq.applied[0].pair;
  delete oldPair.rfq.netPrecision;
  assert.deepEqual((await preview(oldPair)).materialAmounts,[6,1]);
  const activated=applyRfqSheet(custom,oldPair,five);
  assert.deepEqual((await preview(activated)).materialAmounts,[10,1]);
  const malformed=structuredClone(activated);
  delete malformed.rfq.netPrecision;
  assert.throws(()=>normalizeRfq(custom,malformed),/十位/);
  const added={...dual,bom:{...dual.bom,rows:[{...ab,bidA:null,bidB:null,usage:100},untouched]}};
  const small=applyRfqSheet(custom,added,taxed);
  assert.deepEqual((await preview(small)).materialAmounts,[.88,1]);
  assert.equal(appliedRfqQuotes(small).get(ab.id).net,.0088495575);
  const adjusted={...small,materialEdits:[{id:ab.id,basePrice:ab.basePrice}]};
  const [manualPrice]=materialPriceChoices(added.bom.rows,adjusted);
  assert.deepEqual([manualPrice.original,manualPrice.draft,manualPrice.price,manualPrice.source],[.0088495575,.00885,.8,'人工调整']);
  assert.deepEqual((await preview(adjusted)).materialAmounts,[80,1]);
  const reset={...adjusted,materialEdits:[{id:ab.id,basePrice:manualPrice.draft}]};
  assert.equal(materialPriceChoices(added.bom.rows,reset)[0].price,.0088495575);
  assert.deepEqual((await preview(reset)).materialAmounts,[.88,1]);
  assert.equal(materialPriceChoices(hundred.bom.rows,{materialEdits:current.materialEdits,rfq:current.rfq})[0].price,.0088495575);
  const zeroReply={...five,items:[{...five.items[0],price:0}]};
  assert.deepEqual((await preview(applyRfqSheet(custom,dual,zeroReply))).materialAmounts,[0,1]);
  for(const [pick,value] of [['manual',12],['skip',0]]){
   const locked={...dual,bom:{...dual.bom,rows:[{...ab,pick,basePrice:6.78},untouched]}};
   const kept=applyRfqSheet(custom,locked,five);
   assert.equal(appliedRfqQuotes(kept).size,0);
   assert.deepEqual((await preview(kept)).materialAmounts,[value,1]);
  }
  const manualChange=applyRfqSheet(custom,{...filled,materialEdits:[{id:ab.id,basePrice:7}]},four);
  assert.deepEqual((await preview(manualChange)).materialAmounts,[14,1]);
  const catalog={id:ab.id,basePrice:9,offer:{id:'synthetic-offer',version:1,code:ab.materialCode,priceSource:'目录'}};
  const chosen=applyRfqSheet(custom,{...filled,materialEdits:[catalog]},four);
  assert.deepEqual(chosen.materialEdits,[catalog]);
  assert.equal(appliedRfqQuotes(chosen).size,0);
  assert.equal(deskLinePrice(chosen,ab,catalog.basePrice,undefined,catalog).price,9);
  assert.equal(materialPriceChoices(chosen.bom.rows,chosen)[0].source,'目录');
  await ok(save,{input:filled,draftVersion:1,basisKey:reloaded.basisKey},engineer);
  assert.deepEqual((await ok(url,undefined,engineer)).trial.materialAmounts,[10,1]);
  const savedPair=await ok('ie-quote-library?kind=draft&id='+row.id+'&version=2',undefined,engineer);
  assert.deepEqual(savedPair.materials.map(m=>[m.basePrice,m.amount,m.priceSource]),[[5,10,'B · 合成乙'],[1,1,'甲']]);
  pass('双供应商表回价按最高未税价计入，未命中、手填、目录选价及原 A/B 保留，撤回、旧版重确认、工厂单与历史明细一致');
 }

 {
  const master={name:'合成询价供应商',quoteCode:'SYN-RFQ-1',quoteAlias:'询价简称',quoteCategory:'合成配件',quoteTax:13,phone:'synthetic'};
  const partner=await ok('supplier-save',master);
  assert.equal((await call('supplier-save',{...master,name:'重复编码'})).status,400);
  const list=await ok('ie-supplier-directory',undefined,engineer);
  const found=list.items.find(item=>item.id===partner.id);
  assert.equal(found.tax,13);assert.equal(found.vendorCode,master.quoteCode);assert.equal(found.alias,master.quoteAlias);
  assert.equal(found.phone,undefined);assert.equal(list.canManage,false);
  const admin=await ok('ie-supplier-directory');
  assert.equal(admin.items.find(item=>item.id===partner.id).phone,master.phone);
  const archive={kind:'kingdee_supplier_catalog',accountId:'synthetic-rfq',instanceId:'synthetic-instance',
   clientId:'synthetic-client',phone:'private-phone',taxRate:'13',groupName:'private-group'};
  const add=(code,name,extra={})=>rawInsert({...archive,id:'rfq-name-'+code,sourceId:'private-'+code,code,name,...extra});
  add('A1','合成 存档甲');add('A2','合成存档甲');add('A3','合成 询价供应商');add('A4',master.quoteAlias);
  add('A5','其他账套',{accountId:'other'});add('A6','其他实例',{instanceId:'other'});add('A7','其他应用',{clientId:'other'});
  add('A8','停用档案',{active:false});add('A9','待核查档案');
  rawInsert({id:'rfq-name-issue',kind:'kingdee_supplier_catalog_issue',accountId:archive.accountId,code:'A9',previousCode:'OLD'});
  const withArchive=async test=>{
   const env=globalThis.__ieSuiteEnv||globalThis.__testEnv,fetch=globalThis.fetch;
   const config={DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_ACCOUNT_ID:archive.accountId,DOON_KINGDEE_INSTANCE_ID:archive.instanceId,
    DOON_KINGDEE_CLIENT_ID:archive.clientId,DOON_KINGDEE_CLIENT_SECRET:undefined};
   const saved={...env},calls=[];
   try{
    Object.assign(env,config);
    globalThis.fetch=async()=>{calls.push(true);throw Error('报价供应商名称不应外连');};
    await test(env);
    assert.equal(calls.length,0);
   }finally{
    globalThis.fetch=fetch;
    for(const key of Object.keys(config))if(key in saved)env[key]=saved[key];else delete env[key];
   }
  };
  await withArchive(async env=>{
   const before=rawRecords().length;
   assert.deepEqual(await ok('ie-supplier-directory',undefined,engineer),{...list,names:[...list.names,'合成 存档甲']});
   assert.deepEqual(await ok('ie-supplier-directory'),{...admin,names:[...admin.names,'合成 存档甲']});
   assert.equal((await call('ie-supplier-directory',undefined,engineer,'GET',{'X-Workspace-Team':'unavailable'})).status,403);
   assert.equal((await call('kingdee-supplier-catalog',undefined,engineer)).status,403);
   delete env.DOON_KINGDEE_ACCOUNT_ID;
   assert.deepEqual(await ok('ie-supplier-directory',undefined,engineer),list);
   assert.equal(rawRecords().length,before);
  });
  const header=['供应商','供应商编号','物料编码','配件名称','规格','单位','单价','含税率%','汇率','币种','模具费','适用客户','起订量','生效日期','有效期至','备注'];
  const first=[master.quoteAlias,master.quoteCode,'000001','合成件','规格一','件',11.3,13,7,'USD',0,customer.customerCode,20,'2026/1/1','2099-01-01','说明'];
  const asRow=(code,price,tax,fx,client)=>[...first.slice(0,2),code,...first.slice(3,6),price,tax,fx,'USD',5,client];
  const contents=[header,first,asRow('000002','','13%',7,''),asRow('000003',0,'0',7,''),asRow('000004',5,'13%','',''),
   asRow('000005',5,'13%',7,'SYN-NOACCOUNT'),asRow('000006',5,'13%',7,''),asRow('000006',6,13,7,'')];
  const upload=(file,name)=>{
   const data=new FormData();data.set('category','material');data.set('file',new File([file],name));data.set('effectiveDate',date);
   return ok('ie-quote-catalog-import-preview',data,engineer);
  };
  const csv=Buffer.from(contents.map(row=>row.join(',')).join('\r\n'));
  const preview=await upload(csv,'mock.csv');
  assert.deepEqual(preview.rows.map(row=>row.status),['new','error','new','error','error','error','error']);
  const original=await call('ie-quote-catalog-source?id='+preview.id,undefined,engineer);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),csv);
  const data=preview.rows[0].entry;
  assert.equal(data.supplier,master.name);assert.equal(data.materialCode,'000001');assert.equal(data.customerAccountId,customer.id);
  assert.equal(data.taxRate,.13);assert.equal(data.taxBasis,'inclusive');assert.equal(data.exchangeRateCnyPerUnit,7);
  assert.equal(data.toolPrice,0);assert.equal(data.minimumQuantity,20);assert.equal(data.effectiveDate,'2026-01-01');
  const imported=await ok('ie-quote-catalog-import-commit',{id:preview.id,selected:[1,3]},engineer);
  assert.equal(imported.inserted,2);
  const originalPrice=rawRecords().find(r=>r.id===imported.ids[0]);
  assert.equal(originalPrice.toolPrice,0);assert.equal(originalPrice.sourceImportId,preview.id);
  {
   const {materialCode:code,name,specification,unit}=originalPrice;
   const line={...source.materials[0],materialCode:code,name,specification,unit};
   const {items}=await ok('ie-quote-price-lookup',{customerAccountId:customer.id,quantity:100,index:0,
    lines:[{code,name,specification,unit,usage:line.usage}]},engineer);
   const selected=items.find(item=>item.id===originalPrice.id);
   assert.equal(selected.netPrice,70);
   const {id,version,priceSource}=selected;
   const materialEdits=[{id:line.id,basePrice:selected.netPrice,offer:{id,version,code,priceSource}}];
   const targets=[];
   for(const color of ['C01','C02']){
    const batchSource=sourceFixture(customer,{id:'synthetic-rfq-batch-'+color,model:'SYN-BATCH',color,materials:[line]});
    rawInsert(batchSource);
    const detail=await ok(api+'?id='+batchSource.id,undefined,engineer);
    await ok(save,{input:{...detail.input,materialEdits},draftVersion:0,basisKey:detail.basisKey},engineer);
    const flow=await ok('ie-desk-flow?id='+batchSource.id,undefined,engineer);
    targets.push({id:flow.id,version:flow.version,draftVersion:flow.draftVersion,basisKey:flow.basisKey});
   }
   const pricing={action:'batch',targets,currency:'CNY',unitPrice:125};
   await ok('ie-desk-flow',pricing,engineer);
   await ok('ie-desk-flow',pricing,engineer);
   for(const target of targets){
    const updated=await ok(api+'?id='+target.id,undefined,engineer);
    assert.equal(updated.draft.version,2);
    assert.equal(updated.trial.amounts.cny,125);
    assert.deepEqual(updated.input.materialEdits,materialEdits);
    assert.deepEqual(updated.trial.materialAmounts,[70]);
   }
   pass('价格库选价后批量定价，复核两个配色的未税价及目录版本，重复提交不增加草稿版本');
  }
  const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet([header,first,asRow('000007',9,'13%',7,'')]);
  ws.H2={t:'n',z:'0%',v:.13};ws.G3={t:'n',f:'3*3',v:9};
  XLSX.utils.book_append_sheet(wb,ws,'供应商价格库');
  const priceSheet=await upload(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}),'mock.xlsx');
  assert.equal(priceSheet.rows[0].status,'duplicate');assert.equal(priceSheet.rows[1].status,'error');
  assert.match(priceSheet.rows[1].issues.join(''),/公式/);
  const offer={id:originalPrice.id,version:originalPrice.version};
  const adopted={materialEdits:[{id:'left',offer},{id:'right',offer}]};
  const adoptedTools=rfqCatalogTools(adopted,[{...originalPrice,toolPrice:11.3}]);
  assert.equal(adoptedTools.total,70);assert.equal(adoptedTools.items.length,1);
  assert.equal(rfqCatalogTools(adopted,[{...originalPrice,version:2,toolPrice:18}]).pending,1);
  const pending=await upload(Buffer.from([header,asRow('000008',1,13,7,'')].map(row=>row.join(',')).join('\n')),'late.csv');
  await ok('supplier-save',{...master,id:partner.id,version:partner.version,active:false});
  await withArchive(async()=>{
   const {names}=await ok('ie-supplier-directory',undefined,engineer);
   assert.deepEqual(names,[...list.names.filter(name=>name!==master.name),'合成 存档甲']);
  });
  pass('报价候选合并中台有效主档与已存当前账套名称，同名一次，停用、冲突和越权排除，不外连也不更新档案');
  assert.equal((await call('ie-quote-catalog-import-commit',{id:pending.id,selected:[1]},engineer)).status,409);
  const expiredBid=applyRfqSheet(source,third.input,{...manual,vendor:master.name,vendorCode:master.quoteCode});
  assert.equal((await call(save,{input:expiredBid,basisKey,draftVersion:3},engineer)).status,400);
  pass('供应商档案税别与别名复用、联系方式权限，V21 CSV / XLSX 价格预览、客户映射、外币汇率、模具费、空价与明确零价、去重及原件回读');
  pass('模具费同一选价只收一次，折算税率和汇率，旧版价格待核，供应商停用后服务端阻止新回价及过期导入');
 }

 const other=sourceFixture(customer,{id:'synthetic-sibling',color:'C05',sheetIndex:5});
 const blocked=sourceFixture(customer,{id:'synthetic-priced',color:'C06',sheetIndex:6,historyPrice:{currency:'CNY',unitPrice:20}});
 const wrong=sourceFixture(customer,{id:'synthetic-other-rfq',color:'C07',sheetIndex:7});
 for(const row of [other,blocked,wrong])rawInsert(row);
 rawInsert({id:'ie_art_'+wrong.id,kind:'ie_quote_source_artwork',sourceId:wrong.id,sourceVersion:wrong.version,
  customerAccountId:customer.id,sourceSha256:wrong.sha256,sheetIndex:wrong.sheetIndex,rfq:'OTHER'});
 const ref=async row=>({id:row.id,version:row.version,draftVersion:0,basisKey:(await ok(api+'?id='+row.id,undefined,engineer)).basisKey});
 const target=await ref(other);
 const reupload=applyRfqSheet(source,third.input,reply);
 const batch=targets=>{
  const result=form(reupload,3);
  const payload=JSON.parse(result.get('payload'));
  payload.input.rfq.sheets.at(-1).sha256='0'.repeat(64);
  result.set('payload',JSON.stringify({...payload,targets}));
  return result;
 };
 assert.equal((await call(save,batch([target,target]),engineer)).status,400);
 assert.equal((await call(save,batch([target,await ref(wrong)]),engineer)).status,409);
 assert.equal((await call(save,batch([target,await ref(blocked)]),engineer)).status,409);
 assert.equal((await call(save,batch([{...target,draftVersion:1}]),engineer)).status,409);
 const otherUrl=api+'?id='+other.id;
 assert.equal((await ok(otherUrl,undefined,engineer)).draft,null);
 assert.equal((await ok(detail,undefined,engineer)).draft.version,3);
 assert.equal((await call(otherUrl+'&reply='+reply.sha256,undefined,engineer)).status,404);
 const batchSaved=await ok(save,batch([target]),engineer);
 assert.equal(batchSaved.draft.version,4);
 assert.equal(batchSaved.updatedTargets[0].draftVersion,1);
 assert.equal((await ok(save,batch([target]),engineer)).draft.version,4);
 const match=await ok(otherUrl,undefined,engineer);
 assert.equal(match.draft.version,1);
 assert.equal(match.trial.materialAmounts[0],10);
 assert.equal(match.input.rfq.sheets[0].sha256,reply.sha256);
 assert.equal((await call(otherUrl+'&reply='+reply.sha256,undefined,engineer)).status,200);
 assert.equal((await call(api+'?id='+wrong.id+'&reply='+reply.sha256,undefined,engineer)).status,404);
 pass('同款回价只更新明确勾选的匹配配色，错单、已定价、重复和过期目标整批不写，重试不增版且原件按来源隔离');
}

async function testRfqPackages({source,input,rfqPackageDownload,readRfqWorkbook,date,logo,pass}){
 const ready={...input,units:[...input.units,{id:'m2',unit:'个'}]};
 const pack=(packs,selected=['m1'],excluded=[])=>rfqPackageDownload(source,ready,selected,date,excluded,packs,logo);
 const file=(name,n)=>({name,bytes:Uint8Array.of(n,0,255,128,10)});
 const uploads=[file('../图纸:甲.PDF',1),file('..\\图纸/甲.pdf',2),file('CON.png',3),file('未选资料.jpg',4)];
 const a={vendor:'合成/一',files:uploads.slice(0,2)},b={vendor:'合成:一',files:[uploads[2]]};
 const read=bytes=>{
  const zip=unzipSync(bytes),names=Object.keys(zip);
  const books=names.filter(name=>name.endsWith('.xlsx'));
  assert.equal(books.length,1);
  const book=XLSX.read(zip[books[0]],{type:'array'});
  const files=names.filter(name=>name!==books[0]);
  for(const path of files){
   assert.match(path,/^附件\/[^/]+$/);
   assert.doesNotMatch(path,/\\|:|(?:^|\/)\.\.|\/CON\.|未选资料/i);
  }
  return {book,sheet:book.Sheets['配件询价单'],files,contents:files.map(name=>zip[name])};
 };
 const batch=unzipSync((await pack([a,b])).bytes);
 assert.equal(Object.keys(batch).length,2);
 for(const [i,[name,data]] of Object.entries(batch).entries()){
  assert.match(name,/^[^/:\\]+\.zip$/);
  const {sheet,files,contents}=read(data);
  assert.equal(sheet.B4.v,[a,b][i].vendor);
  assert.equal(sheet.C7.v,source.materials[0].name);
  assert.equal(sheet.A8,undefined);
  assert.deepEqual(contents,[a,b][i].files.map(f=>f.bytes));
  assert.ok(files.every(path=>path.toLowerCase().endsWith(i?'.png':'.pdf')));
 }
 const originals=['DXF','dwg','jpg','jpeg','webp'].map((ext,i)=>file('文件.'+ext,i));
 const single=await pack([{...a,files:originals}],['m2','m1']);
 assert.match(single.filename,/\.zip$/);
 const {book,sheet,contents}=read(single.bytes);
 assert.deepEqual(contents,originals.map(f=>f.bytes));
 XLSX.utils.sheet_add_aoa(sheet,[[2,'否'],[3,'否']],{origin:'I7'});
 const reply=await readRfqWorkbook(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})),'reply.xlsx');
 assert.deepEqual(reply.preview(reply.names[0],source,ready,['m1','m2']).sheet.items.map(row=>[row.id,row.price]),[['m1',2],['m2',3]]);
 assert.equal(read((await pack([{...a,vendor:''}])).bytes).sheet.B4?.v??'','');
 assert.deepEqual(read((await pack([{...a,files:[]}])).bytes).files,[]);
 pass('按企业独立打包已选配件询价单与已选附件，重名不覆盖，原件字节不改，Excel 可原流程回价');
 await assert.rejects(pack([]),/份询价资料/);
 await assert.rejects(pack(Array(65).fill(a)),/64 份/);
 await assert.rejects(pack([a,{...a,vendor:' 合成／一 '}]),/重复打包/);
 await assert.rejects(pack([a],[]),/选择/);
 await assert.rejects(pack([a],['m1','missing']),/配件已变化/);
 await assert.rejects(pack([a],['m1','m2'],['m2']),/配件已变化/);
 for(const name of ['图纸.pdf.exe','图纸.svg','图纸.stl'])
  await assert.rejects(pack([{...a,files:[file(name,1)]}]),/格式不支持/);
 const chunk=new Uint8Array(1024*1024);
 const drawings=Array.from({length:129},(_,i)=>({name:i+'.pdf',bytes:chunk}));
 await assert.rejects(pack([{...a,files:drawings}]),/128 MB/);
 pass('拒绝空包、重复供应商、超出本款可询价范围的配件、异常附件后缀及超限打包');
}
