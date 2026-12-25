import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import * as XLSX from 'xlsx';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';

const syntheticDxf=[
 '0','SECTION','2','ENTITIES',
 '0','TEXT','1','MODEL: SYN-SOURCE',
 '0','MTEXT','3','合成材料甲 MA-123 ','1','×2支',
 '0','ATTRIB','1','合成材料乙 数量:1.5',
 '0','TEXT','1','图纸说明',
 '0','ENDSEC','0','EOF'
].join('\r\n');

async function testDeskQuoteFiles(writeQuoteWorkbook,pass){
 const source=sourceFixture({id:'synthetic',customer:'合成客户',customerCode:'SYN'});
 const input={materialEdits:[],units:[],quantity:100,fees:{labor:3,outsourcing:1,fixed:2,lossPercent:10},includeRack:false,fx:7,
  business:{title:'合成抬头',sales:'测试',reference:'=1+2',terms:'Terms'}};
 const trial={amounts:source.original,sale:{targetCny:25,targetUsd:25/7,productUsd:357,totalUsd:357},materialAmounts:[6,4],issues:[]};
 const processes={outsourcing:{rows:[{id:'synthetic',name:'内部工序',price:1,quantity:1}]}};
 const parts=['C01','C02'].map(color=>({source:{...source,color},input,trial,version:1,processes}));
 const read=async internal=>XLSX.read(await writeQuoteWorkbook(parts,internal,'USD',true),{type:'array'});
 const factory=await read(true);
 assert.equal(factory.SheetNames.length,2);
 for(const sheet of Object.values(factory.Sheets)){
  const rows=JSON.stringify(XLSX.utils.sheet_to_json(sheet,{header:1}));
  assert.match(rows,/内部工序/);assert.match(rows,/材料合计/);assert.match(rows,/成本 \/ 副/);
 }
 const client=await read(false);
 assert.deepEqual(client.SheetNames,['Quotation']);
 const sheet=client.Sheets.Quotation;
 assert.equal(sheet.E4.v,3.57);assert.equal(sheet.H6.v,714);
 assert.equal(sheet.A4.v,'=1+2');assert.equal(sheet.A4.f,undefined);
 assert.doesNotMatch(JSON.stringify(sheet),/内部工序|成本|材料|customerAccountId/);
 pass('工厂出厂表按色分表并带入历史工序，客户单只输出已选对客字段及合计，文本不执行为公式');
}

async function testDeskBomImport(pass){
 const bundle=await build({stdin:{contents:[
  'export * from "./lib/ie-desk-quote-output";','export * from "./lib/ie-desk-bom-io";','export * from "./lib/ie-process-workbook";',
  'export * from "./lib/ie-process-settings";','export * from "./lib/ie-source-process";'
 ].join('\n'),resolveDir:process.cwd()},write:false,bundle:true,format:'esm',platform:'browser',target:'es2022'});
 const {writeQuoteWorkbook,readBomFile,readProcessList,rateValues,rateEntry,ieProcessAmount,platingApprovalIssues}=await import(
  'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
 await testDeskQuoteFiles(writeQuoteWorkbook,pass);
 const catalog={standards:[{name:'合成材料甲',unit:'支'},{name:'合成材料乙',unit:'个'}]};
 const read=(filename,content)=>readBomFile(filename,typeof content==='string'?new TextEncoder().encode(content):content,'SYN-SOURCE','C01',catalog);
 const rows=[
  ['合成报价清单'],
  ['款号','色号','配件名称','配件编码','规格型号','安装部位','单位','用量/副','未税单价','系数','报价A','模具费','供应方式','领料去向','投产计划'],
  ['SYN-SOURCE','C01','合成材料甲','MA-123','S1','部位甲','支',2,1.05,1.1,1.25,0,'外购','去向甲','计划甲'],
  ['SYN-SOURCE','C01','合成材料乙']
 ];
 function workbook(formula=false){
  const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(rows);
  if(formula)sheet.I3.f='1+0.05';
  XLSX.utils.book_append_sheet(book,sheet,'清单');
  return XLSX.write(book,{type:'buffer',bookType:'xlsx'});
 }
 const csv=rows.map(line=>line.join(',')).join('\n');
 const parsed=read('bom.csv',csv);
 assert.deepEqual(read('bom.xlsx',workbook()),parsed);
 assert.equal(parsed.length,2);
 const [{row,...routing},{row:pending}]=parsed;
 assert.deepEqual(routing,{position:'部位甲',supply:'外购',slot:'去向甲',launch:'计划甲'});
 assert.deepEqual([row.name,row.materialCode,row.specification,row.unit,row.unitStatus,row.usage,row.basePrice,row.coefficient,row.bidA,row.tool],
  ['合成材料甲','MA-123','S1','支','confirmed',2,1.05,1.1,1.25,0]);
 assert.deepEqual([pending.unitStatus,pending.usage,pending.basePrice,pending.bidA,pending.tool],['unknown',null,null,null,null]);
 assert.throws(()=>read('bom.xlsx',workbook(true)),/公式/);
 for(const [from,to] of [['C01','C02'],['SYN-SOURCE','SYN-OTHER']])assert.throws(()=>read('bom.csv',csv.replace(from,to)),/款号或色号/);
 assert.throws(()=>read('bom.csv',csv.replace('1.05','-1.05')),/单价无效/);
 assert.throws(()=>read('bom.csv','名称,数量\n甲,1.0000001'),/用量.*无效/);
 const dxf=read('drawing.dxf',syntheticDxf);
 assert.deepEqual(dxf.map(({row})=>[row.name,row.materialCode,row.usage,row.unit,row.basePrice]),
  [['合成材料甲','MA-123',2,'支',null],['合成材料乙','',1.5,'个',null]]);
 assert.match(dxf[0].row.note,/MA-123/);
 const blocks=['0','SECTION','2','BLOCKS','0','TEXT','1','合成材料甲 AX1234 ×99支','0','ENDSEC'].join('\n');
 const drawing=syntheticDxf.replace('MA-123 ','AX1234 ').replace('×2支','X2支').replace('数量:1.5','BX1234');
 assert.deepEqual(read('parts.dxf',blocks+'\n'+drawing).map(({row})=>[row.materialCode,row.usage]),[['AX1234',2],['BX1234',null]]);
 assert.throws(()=>read('drawing.dxf',drawing.replace('SYN-SOURCE','AX1234')),/款号/);
 assert.throws(()=>read('drawing.dxf',syntheticDxf.replace('SYN-SOURCE','SYN-OTHER')),/款号/);
 assert.throws(()=>read('drawing.dxf',syntheticDxf+'\0'),/DXF/);
 assert.throws(()=>read('drawing.dwg',syntheticDxf),/DXF/);
 pass('报价 BOM 支持 XLSX、CSV 与文本 DXF 标注，保留缺失单价和用量，拦截公式、跨款色和错误格式');

 const list=(kind,csv)=>readProcessList(kind,'list.csv',new TextEncoder().encode(csv));
 const grade='编号,难度等级,难度系数\nA,合成等级,1.25';
 assert.deepEqual(list('difficulty',grade),[{kind:'difficulty',code:'A',name:'合成等级',factor:1.25}]);
 assert.throws(()=>list('difficulty',grade+'\na,重复,1.5'),/重复/);
 assert.throws(()=>list('fixed','费用项目,金额\n挂 具,1'),/不完整/);
 const [condition]=list('condition','供应商,电镀条件,加价率 %\n测试供方,测试条件,25%');
 assert.equal(condition.factor,25);
 const [normal,special]=list('rate','供应商,工艺要求,电镀部位,单位,单价,税别,按款询价\n测试供方,合成工艺,测试部位,支,1.13,含税13%,否\n测试供方,定制工艺,合成部位,副,,未税,是');
 const part={...rateValues(normal),quantity:2,condition:condition.name,conditionVendor:condition.vendor,surchargePercent:condition.factor};
 assert.equal(part.name,'测试部位');
 assert.equal(part.price,1);
 assert.equal(ieProcessAmount('plating',part),2.5);
 assert.equal(rateEntry(part).price,1.13);
 assert.equal(rateValues(special).price,null);
 assert.equal(rateEntry({...rateValues(special),price:5}),null);
 const approval=row=>platingApprovalIssues({
  processes:{plating:{rows:[row]}},fees:{plating:2.5},plating:{mode:'net',plan:{source:'已核对',verified:true}}
 });
 assert.deepEqual(approval(part),[]);
 assert.ok(approval({...part,vendor:'其他供方'}).some(s=>s.includes('供应商')));
 assert.ok(approval({...part,price:1.13}).some(s=>s.includes('含税')));
 pass('工序清单导入核对档位及挂具重复项，电镀含税价按条件折算，按款询价不回写通用价，审批拦截供应商和税价冲突');
}

export async function testIeSourceProcesses({rawRecords,rawInsert,rawUpdate,ok,call,pass,files}){
 const records=rawRecords(),policy=records.find(r=>r.kind==='ie_quote_policy');
 const {userId,name,email}=records.find(r=>r.id===policy.engineerMemberId&&r.kind==='member');
 const actor={userId,email,displayName:name,fullName:name};
 const customer={id:'synthetic-source-process-account',kind:'customer_account',customer:'合成工序客户',
  customerCode:'SYN-PROCESS',active:true,salesName:'',serviceName:'',pmcName:'',quoteMemberIds:[],version:1};
 const source=sourceFixture(customer,{id:'synthetic-source-process',precision:6,
  plating:{mode:'once',first:3,yieldPercent:90,rework:4,extra:5,scrap:5}});
 rawInsert(customer);
 rawInsert(source);
 const open=()=>ok('ie-quote-sources?id='+source.id,undefined,actor);
 const detail=await open();
 const defaults={...detail.input,includeRack:false};
 const preview='ie-quote-source-preview';
 const simulate=changes=>ok(preview,{...defaults,...changes},actor);
 assert.equal(defaults.processes,undefined);
 assert.equal((await simulate({fees:{...defaults.fees,labor:5}})).amounts.cost,22.5);
 const processes={
  labor:{description:'合成测试',rows:[{id:'lab',name:'工序甲',price:1.005,quantity:1,factor:1},
   {id:'lab-2',name:'工序乙',price:0.335,quantity:2,factor:1.5}]},
  outsourcing:{rows:[{id:'o',name:'加工',price:1.005,quantity:1}]},
  fixed:{rows:[{id:'f',name:'辅料',price:1.005}]},
  plating:{rows:[{id:'p',name:'部位',price:1.003,quantity:2,condition:'合成附加',surchargePercent:20}]}
 };
 const input={...defaults,processes,fees:{...defaults.fees,labor:99,outsourcing:99,plating:99,fixed:99}};
 const result=await simulate(input);
 assert.equal(result.amounts.plating,2.9072);
 assert.equal(result.amounts.cost,17.9472);
 const noPlate=await simulate({...input,processes:{...processes,plating:{...processes.plating,excluded:true}}});
 assert.equal(noPlate.amounts.plating,0);
 assert.equal(noPlate.amounts.cost,15.04);
 const automatic=await simulate({...input,plating:{...input.plating,reworkFollowsFirst:true,rework:555}});
 assert.ok(Math.abs(automatic.amounts.plating-3.54792)<1e-8);
 const entered=await simulate({...input,plating:{...input.plating,reworkFollowsFirst:false,rework:15}});
 assert.ok(Math.abs(entered.amounts.plating-4.0072)<1e-8);
 assert.equal((await simulate({...input,includeRack:true})).amounts.cost,18.9472);
 const manual=await simulate({...input,processes:{...processes,labor:{...processes.labor,manual:true}}});
 assert.equal(manual.amounts.cost,114.9272);
 assert.equal((await simulate({processes:{outsourcing:{rows:[]}}})).amounts.cost,19.5);
 for(const row of [{price:null},{quantity:null},{factor:null},{name:''}]){
  const pending=await simulate({processes:{labor:{rows:[{...processes.labor.rows[0],...row}]}}});
  assert.equal(pending.amounts.cost,null);
 }
 for(const changes of [
  {fixed:{rows:[{id:'f',name:'挂具费',price:1}]}},
  {labor:{rows:[processes.labor.rows[0],processes.labor.rows[0]]}},
  ...[{quantity:0},{factor:-1},{price:1.0000001},{amount:1}].map(edit=>({labor:{rows:[{...processes.labor.rows[0],...edit}]}}))
 ])assert.equal((await call(preview,{...defaults,processes:changes},actor)).status,400);
 const saved=await ok('ie-quote-source-save',{basisKey:detail.basisKey,draftVersion:0,input},actor);
 assert.deepEqual(saved.input.fees,{...defaults.fees,labor:2.02,outsourcing:1.01,fixed:1.01,plating:2.4072});
 assert.deepEqual(saved.input.processes,processes);
 assert.deepEqual((await open()).input,saved.input);
 assert.deepEqual(saved.initial.input,detail.initial.input);
 pass('四类工序明细逐项核价，服务端重算、手动合计、挂具单列、旧稿兼容和保存回读');

 const data={labor:[{name:'测试工序',base:2,factor:1.5,remark:''}],out:[],plate:[],difficulty:[]};
 const catalogHash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 const catalog={kind:'ie_quote_process_catalog',id:'ie_process_catalog_'+catalogHash,data};
 const original={labor:{rows:[{id:'orig',name:'测试工序',price:2,quantity:1,factor:1.5}]}};
 const bom=[{id:'m1',slot:'',pos:'',launch:'',unit:'件',supply:'自制'}];
 const extras={kind:'ie_quote_source_processes',id:'ie_processes_'+source.id,sourceId:source.id,
  customerAccountId:customer.id,sourceVersion:source.version,sourceSha256:source.sha256,sheetIndex:source.sheetIndex,
  processes:original,catalogHash,bom};
 rawInsert(catalog);
 rawInsert(extras);
 const updated=await open();
 assert.deepEqual(updated.processCatalog,data);
 assert.deepEqual(updated.processes,original);
 assert.deepEqual(updated.inquiryExcluded,['m1']);
 assert.deepEqual(updated.input,saved.input);
 assert.deepEqual(updated.initial,detail.initial);
 for(const mismatch of [{customerAccountId:'unlinked'},{sourceSha256:'b'.repeat(64)},{sheetIndex:2},{sourceVersion:2}]){
  rawUpdate({...extras,...mismatch});
  const result=await open();
  assert.equal(result.processes,undefined);
  assert.equal(result.processCatalog,undefined);
 }
 const rejected=async()=>assert.equal((await call('ie-quote-sources?id='+source.id,undefined,actor)).status,409);
 rawUpdate({...extras,bom:[...bom,...bom]});
 await rejected();
 rawUpdate(extras);
 rawUpdate({...catalog,data:{...data,labor:[]}});
 await rejected();
 rawUpdate(catalog);
 pass('工序与工艺目录按客户、页签、原件和版本读取，拒绝篡改目录与重复生产材料归属，已存明细与来源独立');

 const plan={model:'repeat',margin:25,rates:{electro:'same',grind:2,roll:1,strip:0.5,other:0.5},
  price:9,source:'合成凭证',verified:true};
 const run={...defaults,plating:{...defaults.plating,mode:'repeat',yieldPercent:80,rework:555,plan}};
 const repeat=await simulate(run);
 assert.ok(Math.abs(repeat.amounts.plating-4.85)<1e-8);
 assert.equal((await simulate({...run,fees:{...run.fees,plating:5}})).amounts.plating,7.35);
 assert.equal((await simulate({...run,plating:{...run.plating,yieldPercent:0}})).amounts.plating,null);
 assert.equal((await simulate({...run,plating:{...run.plating,mode:'net',plan:{...plan,model:'net'}}})).amounts.plating,3);
 assert.equal((await call(preview,{...run,plating:{...run.plating,mode:'net'}},actor)).status,400);
 assert.equal((await call(preview,{...run,plating:{...run.plating,plan:{...plan,margin:100}}},actor)).status,400);
 const stored=await ok('ie-quote-source-save',{basisKey:updated.basisKey,draftVersion:1,input:run},actor);
 assert.equal(stored.input.plating.rework,7);
 assert.deepEqual((await open()).input.plating.plan,plan);
 pass('电镀按返电、打磨、滚桶、脱电和其他工费汇总，循环按合格率分摊，已核定净额不重复计费');

 const who=id=>{
  const m=records.find(r=>r.kind==='member'&&r.id===id);
  return {userId:m.userId,email:m.email,displayName:m.name,fullName:m.name};
 };
 const reviewer=who(policy.reviewerMemberId),approver=who(policy.finalApproverMemberId);
 const action='ie-process-settings-save',get='ie-process-settings?id='+source.id;
 const current=await ok(get,undefined,actor);
 const base={version:current.version,basisKey:stored.basisKey,draftVersion:stored.draft.version,id:source.id};
 const defaultsCmd={...base,action:'defaults',defaults:{method:'repeat',margin:25,rates:plan.rates}};
 assert.deepEqual((await ok(action,defaultsCmd,actor)).defaults,defaultsCmd.defaults);
 assert.equal((await ok(action,defaultsCmd,actor)).version,1);
 assert.equal((await call(action,{...defaultsCmd,defaults:{...defaultsCmd.defaults,margin:30}},actor)).status,409);
 const entries=[{kind:'difficulty',name:'测试档位',code:'T',factor:1.5},{kind:'condition',name:'测试加价',vendor:'合成供应商',factor:30},
  {kind:'rate',name:'合成工艺',vendor:'合成供应商',price:1.13,tax:13,unit:'件'},{kind:'fixed',name:'测试固定项',price:1.5}];
 const catalogCmd={...base,version:1,action:'catalog',entries};
 assert.equal((await call(action,{...catalogCmd,entries:[...entries,entries[0]]},actor)).status,400);
 assert.equal((await call(action,{...catalogCmd,entries:[{kind:'fixed',name:'挂具费',price:1}]},actor)).status,400);
 assert.deepEqual((await ok(action,catalogCmd,actor)).entries,entries);
 assert.ok((await ok(get+'&history=1',undefined,actor)).some(item=>item.kind==='labor'&&item.row.price===1.005));
 assert.equal((await call(action,{...base,version:2,action:'review'},actor)).status,403);
 const loadAs=user=>ok('ie-quote-sources?id='+source.id,undefined,user);
 const approval={...base,basisKey:(await loadAs(approver)).basisKey,version:2,action:'approve'};
 assert.equal((await call(action,approval,approver)).status,409);
 const review={...base,basisKey:(await loadAs(reviewer)).basisKey,version:2,action:'review'};
 const reviewed=await ok(action,review,reviewer);
 assert.equal(reviewed.signatures.review.name,reviewer.fullName);
 const approved=await ok(action,{...approval,version:3},approver);
 assert.equal(approved.signatures.approval.name,approver.fullName);
 const actual={sent:100,pass:90,ok:95,repeat:10,scrap:5,paid:380};
 const recap={...base,version:4,action:'actual',actual};
 assert.equal((await call(action,{...recap,actual:{...actual,pass:101}},actor)).status,400);
 assert.equal((await ok(action,recap,actor)).actual.ref,stored.trial.amounts.plating);
 await ok('ie-quote-source-save',{basisKey:stored.basisKey,draftVersion:stored.draft.version,input:{...run,quantity:125}},actor);
 assert.deepEqual((await ok(get,undefined,actor)).signatures,{});
 assert.equal((await call(action,{...approval,version:5},approver)).status,409);
 pass('按客户维护工序、难度与电镀条件，单报按真实角色复核批准，版本变化后撤回签名，复盘保留原成本');

 const fileApi='ie-desk-files',list=fileApi+'?id='+source.id;
 const other=who('ie_test_synthetic-other'),basisKey=(await open()).basisKey;
 const post=(area,fields={},...uploads)=>{
  const data=new FormData();
  for(const [key,value] of Object.entries({id:source.id,basisKey,area,note:'合成原件',...fields}))data.set(key,String(value));
  for(const file of uploads)data.append('file',file);
  return data;
 };
 const cad=new File([syntheticDxf],'合成标注.dxf'),dwg=new File(['AC1027\0synthetic'],'drawing.dwg');
 const png=new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lmyZ1wAAAABJRU5ErkJggg==','base64')],'evidence.png',{type:'image/png'});
 assert.equal((await call(list,undefined,other)).status,403);
 assert.equal((await call(fileApi,post('cad',{},cad),other)).status,403);
 assert.equal((await call(fileApi,post('cad',{basisKey:'a'.repeat(64)},cad),actor)).status,409);
 assert.equal((await call(fileApi,post('cad',{},cad,new File(['invalid'],'bad.dxf')),actor)).status,400);
 assert.equal((await call(fileApi,post('plate',{},dwg),actor)).status,400);
 assert.deepEqual((await ok(list,undefined,actor)).items,[]);
 const upload=()=>ok(fileApi,post('cad',{},cad,cad,dwg),actor);
 const initialFiles=(await upload()).items;
 assert.equal(initialFiles.length,2);
 assert.deepEqual((await upload()).items,initialFiles);
 const drawing=initialFiles.find(r=>r.filename===cad.name);
 assert.equal(drawing.area,'cad');
 assert.equal(drawing.digest,createHash('sha256').update(syntheticDxf).digest('hex'));
 assert.ok(!('fileKey' in drawing));
 const download=list+'&file='+drawing.id;
 const response=await call(download,undefined,actor);
 assert.equal(response.status,200);
 assert.match(response.headers.get('Content-Disposition'),/attachment/);
 assert.match(response.headers.get('Cache-Control'),/no-store/);
 assert.equal(await response.text(),syntheticDxf);
 assert.equal((await call(download,undefined,other)).status,403);
 const another=sourceFixture(customer,{id:'synthetic-other-desk-file-source',color:'C02',sourceFilename:''});
 rawInsert(another);
 const nextSettings='ie-process-settings?id='+another.id;
 assert.deepEqual((await ok(nextSettings,undefined,actor)).inheritedCatalog,data);
 assert.ok((await ok(nextSettings+'&history=1',undefined,actor)).some(r=>r.kind==='labor'&&r.row.name==='测试工序'));
 rawUpdate({...extras,sourceVersion:3});
 assert.equal((await ok(nextSettings,undefined,actor)).inheritedCatalog,undefined);
 rawUpdate(extras);
 assert.equal((await call(fileApi+'?id='+another.id+'&file='+drawing.id,undefined,actor)).status,404);
 const key=rawRecords().find(r=>r.id===drawing.id).fileKey,bytes=files.get(key);
 files.set(key,new TextEncoder().encode('changed'));
 try{assert.equal((await call(download,undefined,actor)).status,409);}
 finally{files.set(key,bytes);}
 const withProof=(await ok(fileApi,post('plate',{},png),actor)).items;
 assert.equal(withProof.length,3);
 assert.ok(withProof.some(r=>r.area==='plate'&&r.contentType==='image/png'));
 const remove={remove:drawing.id,version:drawing.version};
 assert.equal((await call(fileApi,post('cad',remove),other)).status,403);
 assert.equal((await call(fileApi,post('plate',remove),actor)).status,409);
 assert.equal((await call(fileApi,post('cad',{...remove,version:9}),actor)).status,409);
 const remaining=withProof.filter(r=>r.id!==drawing.id);
 assert.deepEqual((await ok(fileApi,post('cad',remove),actor)).items,remaining);
 assert.deepEqual((await ok(list,undefined,actor)).items,remaining);
 assert.equal((await call(download,undefined,actor)).status,404);
 assert.equal((await call(fileApi,post('cad',remove),actor)).status,409);
 assert.equal(rawRecords().find(r=>r.id===drawing.id).removed,true);
 assert.ok(files.has(key));
 pass('报价工作台 CAD 与电镀凭证校验原件、去重、下载和版本移除，禁止跨款色访问和越权操作');
 await testDeskBomImport(pass);
}
