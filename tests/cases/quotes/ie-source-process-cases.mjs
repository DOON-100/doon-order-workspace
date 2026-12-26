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

function testDrawingMarks(readBomFile,pass){
 const catalog={standards:[{name:'合成配件',code:'MA-123456',unit:'支',abbr:'MA',slot:'pack',launch:'装配'},
  {name:'测试夹片',unit:'片',abbr:'CP'},{name:'待查配件',unit:'待核'}]};
 const text=(...marks)=>['0','SECTION','2','ENTITIES',...marks.flatMap(s=>['0','TEXT','1',s]),'0','ENDSEC','0','EOF'].join('\n');
 const read=(s,file='drawing.dxf')=>readBomFile(file,typeof s==='string'?new TextEncoder().encode(s):s,'DN12345A','C01',catalog);
 const detail=({row})=>[row.materialCode,row.name,row.usage,row.unit];
 const row=s=>read(text(s))[0];
 const labels=read(text('款号：DN-12345A','MA123456，数量：2支，测试夹片 CP-100001A ×1.5片；零件丙 ZZ123456 ×3件'));
 assert.deepEqual(labels.map(detail),[['MA-123456','合成配件',2,'支'],['CP-100001A','测试夹片',1.5,'片'],['ZZ-123456','零件丙',3,'件']]);
 assert.deepEqual([labels[0].row.abbr,labels[0].slot,labels[0].launch,labels[0].warning],['MA','pack','装配',undefined]);
 assert.deepEqual(detail(row('MA-123456')),['MA-123456','合成配件',null,'支']);
 assert.deepEqual(detail(row('测试夹片 2片')),['','测试夹片',2,'片']);
 assert.deepEqual(detail(row('合成配件 用量=1.5')),['MA-123456','合成配件',1.5,'支']);
 assert.deepEqual(detail(row('合成配件 MA123456-L 各2支')),['MA-123456-L','合成配件',2,'支']);
 const missing=row('BX-765432');
 assert.deepEqual(detail(missing),['BX-765432','',null,'']);
 assert.match(missing.warning,/名称.*单位.*用量/);
 assert.equal(row('待查配件 ×2').row.unitStatus,'unknown');
 const escaped=String.raw`{\fArial;测试\U+5939片}\P×2片`;
 assert.deepEqual(detail(row(escaped)),['','测试夹片',2,'片']);
 assert.deepEqual(read(text('MA123456-l/r 各用2支')).map(detail),[
  ['MA-123456-L','合成配件',2,'支'],['MA-123456-R','合成配件',2,'支']
 ]);
 for(const r of read(text('MA-123456-L、-R 数量 2支'))){
  assert.equal(r.row.usage,null);assert.match(r.warning,/左右件/);
 }
 const duplicate=read(text('MA-123456 ×2支','ma123456 QTY:2','合成配件 ×2支'));
 assert.equal(duplicate.length,1);assert.equal(duplicate[0].row.usage,2);assert.match(duplicate[0].warning,/重复/);
 const conflict=read(text('MA-123456 ×2支','MA123456 ×3支'))[0];
 assert.equal(conflict.row.usage,null);assert.match(conflict.warning,/用量冲突/);
 for(const r of [row('MA123456 ×2箱'),row('MA123456 ×2片'),read(text('零件 QQ123456 ×2片','零件 QQ123456 ×2支'))[0]]){
  assert.equal(r.row.unit,'');assert.equal(r.row.usage,null);assert.equal(r.row.unitStatus,'unknown');assert.match(r.warning,/单位/);
 }
 for(const amount of ['0','-1','1.0000001','1/2'])assert.equal(row('MA123456 ×'+amount+'支').row.usage,null);
 assert.equal(read(text('MA123456'),'图纸_DN-12345A.dxf').length,1);
 assert.throws(()=>read(text('MA123456'),'图纸_DN-12346A.dxf'),/款号/);
 assert.throws(()=>read(text('DN12346A','MA123456')),/款号/);
 assert.throws(()=>read(text('DN12345A','MODEL: DN12346A','MA123456')),/款号/);
 assert.throws(()=>read(text('MA123456').replace('ENTITIES','BLOCKS')),/展开/);
 assert.throws(()=>read(text('MA123456').replace('TEXT','LWPOLYLINE')),/未识别/);
 assert.throws(()=>read(text('测试夹片其它说明')),/未识别/);
 assert.throws(()=>read('AutoCAD Binary DXF'),/ASCII DXF/);
 assert.throws(()=>read(new Uint8Array(40*1024*1024+1)),/40 MB/);
 const large='999\n'+'A'.repeat(10*1024*1024)+'\n'+text('MA-123456');
 assert.equal(read(large).length,1);
 pass('DXF 识别款号、左右件与多条料号，按清单补单位，合并重复标注并留空冲突项，拦截纯块、轮廓和超限文件');
}

async function testDeskQuoteFiles(writeQuoteWorkbook,pass){
 const source=sourceFixture({id:'synthetic',customer:'合成客户',customerCode:'SYN'});
 const input={materialEdits:[],units:[],quantity:100,fees:{labor:3,outsourcing:1,fixed:2,lossPercent:10},includeRack:false,fx:7,
  business:{title:'合成抬头',sales:'测试',reference:'=1+2',terms:'Terms'}};
 const trial={amounts:source.original,sale:{targetCny:25,targetUsd:25/7,productUsd:357,totalUsd:357},materialAmounts:[6,4],issues:[]};
 const processes={outsourcing:{rows:[{id:'synthetic',name:'内部工序',price:1,quantity:1}]}};
 const parts=['C01','C02'].map(color=>({source:{...source,color},input,trial,version:1,processes}));
 const read=async internal=>XLSX.read(await writeQuoteWorkbook(parts,internal,'USD',true),{type:'array',cellNF:true});
 const factory=await read(true);
 assert.equal(factory.SheetNames.length,2);
 for(const sheet of Object.values(factory.Sheets)){
  assert.equal(sheet.I5.z,'#,##0.00');
  const rows=JSON.stringify(XLSX.utils.sheet_to_json(sheet,{header:1}));
  assert.match(rows,/内部工序/);assert.match(rows,/材料合计/);assert.match(rows,/成本 \/ 副/);
 }
 const client=await read(false);
 assert.deepEqual(client.SheetNames,['Quotation']);
 assert.equal(client.Sheets.Quotation.H4.z,'#,##0.00');
 const sheet=client.Sheets.Quotation;
 assert.equal(sheet.E4.v,3.57);assert.equal(sheet.H6.v,714);
 assert.equal(sheet.A4.v,'=1+2');assert.equal(sheet.A4.f,undefined);
 assert.doesNotMatch(JSON.stringify(sheet),/内部工序|成本|材料|customerAccountId/);
 pass('工厂出厂表按色分表并带入历史工序，客户单只输出已选对客字段及合计，文本不执行为公式');
}

async function testDeskBomImport(pass){
 const bundle=await build({stdin:{contents:[
  'export * from "./lib/ie-desk-inquiry-import";',
  'export * from "./lib/ie-desk-quote-output";','export * from "./lib/ie-desk-bom-io";','export * from "./lib/ie-process-workbook";',
  'export * from "./lib/ie-process-settings";','export * from "./lib/ie-source-process";','export * from "./lib/ie-desk-parts-io";'
 ].join('\n'),resolveDir:process.cwd()},write:false,bundle:true,format:'esm',platform:'browser',target:'es2022'});
 const {inquiryCandidates,reviewCandidates,appendInquiry,writeQuoteWorkbook,readBomFile,readProcessList,readPartsSheets,partsWorkbook,rateValues,rateEntry,ieProcessAmount,platingApprovalIssues}=await import(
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
 const pair=read('parts.dxf',syntheticDxf.replace('MA-123 ','MA123456-L/R ').replace('×2支','各1支'));
 const candidates=inquiryCandidates(pair,catalog);
 const empty={mode:'pair',rows:[],routes:[]};
 assert.deepEqual(reviewCandidates(empty,candidates,[]),['','','']);
 const added=appendInquiry(empty,candidates);
 assert.equal(added.mode,'pair');
 assert.equal(added.rows.length,3);
 assert.equal(added.rows[0].basePrice,null);
 assert(reviewCandidates(added,candidates,[]).every(reason=>reason.includes('重复')));
 const second=structuredClone(pair[0]);second.row.usage=5;second.row.unit='件';
 const merged=inquiryCandidates([pair[0],second],catalog);
 assert.equal(merged.length,1);assert.equal(merged[0].row.usage,null);assert.equal(merged[0].row.unit,'');
 pass('询价预览保留同名的左右件，重读不重复追加，多份图纸用量或单位冲突时留空待核');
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
 testDrawingMarks(readBomFile,pass);

 const list=(kind,csv)=>readProcessList(kind,'list.csv',new TextEncoder().encode(csv));
 const grade='编号,难度等级,难度系数\nA,合成等级,1.25';
 assert.deepEqual(list('difficulty',grade),[{kind:'difficulty',code:'A',name:'合成等级',factor:1.25}]);
 assert.deepEqual(readProcessList('difficulty','系数.tsv',new TextEncoder().encode(grade.replaceAll(',','\t'))),list('difficulty',grade));
 assert.deepEqual(list('difficulty','难度代码,难度名称,难度系数\nA,合成等级,1.25'),list('difficulty',grade));
 assert.deepEqual(list('labor','工序 / 工艺路线,基准人工（元）\n测试工序,￥2.3'),[{kind:'labor',name:'测试工序',price:2.3,factor:1}]);
 assert.deepEqual(list('out','外发项目,单价（元）,计数单位,货物名称\n测试外发,1.5,,合成件'),[
  {kind:'out',name:'测试外发',price:1.5,part:'合成件'}
 ]);
 assert.deepEqual(list('plate','颜色编号,中文描述字段,英文描述字段\nc1,测试色,Test\nC2,,'),[
  {kind:'plate',code:'C1',name:'测试色',remark:'Test'},{kind:'plate',code:'C2',name:''}
 ]);
 assert.throws(()=>list('labor','工序,基准人工,难度系数\n测试,1,0'),/不完整/);
 const combined='工序/工艺路线列表,标准单位人工成本（元）,,,,,,工序难易系数代码,工序难易系数\n测试,3.4,,,,,,A,合成等级 × 1.25';
 assert.deepEqual(list('difficulty',combined),list('difficulty',grade));
 assert.equal(list('labor',combined)[0].price,3.4);
 assert.throws(()=>list('out',combined),/清单/);
 assert.throws(()=>list('labor','工序,单价,货物名称,计数单位\n测试,1,合成件,支'),/清单/);
 const precision=XLSX.utils.book_new();
 const sheet=XLSX.utils.aoa_to_sheet([['难度代码','难度名称','难度系数'],[1,'合成难度',1.234567]]);
 sheet.A2.z='000';sheet.C2.z='0.00';
 XLSX.utils.book_append_sheet(precision,sheet,'难度');
 const raw=XLSX.write(precision,{type:'array',bookType:'xlsx'});
 assert.deepEqual(readProcessList('difficulty','难度.xlsx',new Uint8Array(raw)),[
  {kind:'difficulty',code:'001',name:'合成难度',factor:1.234567}
 ]);
 const grades=XLSX.utils.book_new();
 for(const code of ['A','B'])XLSX.utils.book_append_sheet(grades,XLSX.utils.aoa_to_sheet([
  ['编号','难度等级','难度系数'],[code,'合成难度',1.2]
 ]),code);
 const gradeBytes=XLSX.write(grades,{type:'array',bookType:'xlsx'});
 assert.deepEqual(readProcessList('difficulty','系数.xlsx',new Uint8Array(gradeBytes),'B').map(row=>row.code),['B']);
 const standard={name:'合成零件',abbr:'ABC',unit:'副',code:'T-1',slot:'pack',launch:'齐套'};
 const partList=(csv,ext='csv')=>readPartsSheets('parts.'+ext,new TextEncoder().encode(csv),[standard])[0];
 const lines='配件名称,字母简称,单位,物料编码,BOM 层级,半成品分类\n合成零件,abc,片,,,\n新配件,abc,粒,001,一级,胶脾';
 const preview=partList((lines+'\n新配件,abc,粒,001,一级,胶脾').replaceAll(',','\t'),'tsv');
 assert.deepEqual([preview.added,preview.updated,preview.duplicates,preview.issues.length],[1,1,1,0]);
 assert.deepEqual(preview.next,[{...standard,unit:'片'},{name:'新配件',abbr:'ABC',unit:'粒',code:'001',slot:'胶脾',launch:''}]);
 assert.equal(standard.unit,'副');
 assert.match(partList(lines+'\n新配件,ABC,副,001,一级,胶脾').issues[0],/重复/);
 assert.match(partList(lines+'\n坏行,X1,个,,,').issues[0],/英文字母/);
 assert.throws(()=>partList(lines+'\n公式,ABC,=8,,,\n'),/公式/);
 assert.throws(()=>readPartsSheets('清单.xlsx',workbook(true),[]),/公式/);
 pass('清单支持 TSV、XLSX 选表，配件按编码或名称合并，保留选填项与前导零，拦截重复冲突和公式');
 const fixed={...standard,fixedPrice:0.123456};
 const priced=partsWorkbook([fixed,{...standard,name:'明确零价',code:'T-2',fixedPrice:0},{...standard,name:'无价格',code:'T-3'}]);
 priced.Sheets['配件清单'].H2.z='0.00';
 const [prices]=readPartsSheets('固定价.xlsx',XLSX.write(priced,{type:'buffer',bookType:'xlsx'}),[]);
 assert.deepEqual(prices.issues,[]);
 assert.deepEqual(prices.next.map(row=>row.fixedPrice),[0.123456,0,undefined]);
 const importPrice=(title,value)=>readPartsSheets('清单.csv',new TextEncoder().encode(
  '配件名称,字母简称,单位,'+title+'\n合成零件,abc,副,'+value),[fixed])[0];
 for(const title of ['固定价格','旧清单无此列'])assert.equal(importPrice(title,'').same,1);
 for(const invalid of ['1.2345678','-1','0x10','1e3','1000000001','NaN'])
  assert.match(importPrice('固定价格',invalid).issues[0],/固定价格/);
 assert.match(importPrice('固定价格（含税）','1').issues[0],/税别/);
 const zero=importPrice('固定价格','0');
 assert.equal(zero.updated,1);
 assert.equal(zero.next[0].fixedPrice,0);
 assert.equal(zero.changes[0].before.fixedPrice,fixed.fixedPrice);
 pass('配件固定价格保留 Excel 数值原精度，旧表及空单元格不清价，允许零价，拒绝非法价格和含税列');
 assert.throws(()=>list('difficulty',grade+'\na,重复,1.5'),/重复/);
 assert.throws(()=>list('fixed','费用项目,金额\n挂 具,1'),/不完整/);
 const [condition]=list('condition','供应商,电镀条件,加价率 %\n测试供方,测试条件,25%');
 assert.equal(condition.factor,25);
 const [normal,special]=list('rate','供应商,工艺要求,电镀部位,单位,单价,税别,按款询价\n测试供方,合成工艺,测试部位,支,1.13,含税13%,否\n测试供方,定制工艺,合成部位,副,,未税,是');
 assert.equal(rateValues(normal).quantity,2);
 const [noUnit]=list('rate','供应商,工艺要求,电镀部位,单位,单价,税别\n测试供方,测试工艺,测试部位,,1.2,未税');
 assert.equal(noUnit.unit,'副');
 assert.equal(rateValues(noUnit).quantity,1);
 assert.equal(rateValues({...normal,unit:''}).unit,'副');
 for(const unit of ['副','付','对'])assert.equal(rateValues({...normal,unit}).quantity,1);
 for(const unit of ['个','件','粒'])assert.equal(rateValues({...normal,unit}).quantity,null);
 const part={...rateValues(normal),condition:condition.name,conditionVendor:condition.vendor,surchargePercent:condition.factor};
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

async function testLaborTemplates({rawRecords,rawInsert,rawUpdate,ok,call,pass,source,another,customer,actor,approver,other,basisKey}){
 const action='ie-process-settings-save',url=id=>'ie-process-settings?id='+id+'&laborTemplates=1';
 const list=(id=source.id,user=actor)=>ok(url(id),undefined,user);
 const unchanged=()=>rawRecords().filter(row=>['ie_quote_source_draft','ie_process_settings','ie_process_revision','ie_plate_review'].includes(row.kind));
 const before=unchanged();
 const row={id:'labor-1',name:'合成工序',remark:'难度说明',price:1.005,factor:1.5,grade:'T',quantity:2};
 const input={action:'laborTemplate',id:source.id,basisKey,version:0,name:'合成 A',description:'合成工艺说明',rows:[row,{...row,id:'labor-2',price:0}]};
 assert.deepEqual(await list(),{canEdit:true,items:[]});
 assert.equal((await call(url(source.id),undefined,other)).status,403);
 assert.equal((await call(url('missing'),undefined,actor)).status,403);
 assert.equal((await call(url(source.id),undefined,actor,'GET',{'X-Workspace-Team':'missing'})).status,403);
 assert.equal((await call(action,input,actor,'POST',{'X-Workspace-Team':'missing'})).status,403);
 assert.equal((await call(action,{...input,basisKey:'0'.repeat(64)},actor)).status,409);
 const approvalBasis=(await ok('ie-quote-sources?id='+source.id,undefined,approver)).basisKey;
 assert.equal((await call(action,{...input,basisKey:approvalBasis},approver)).status,403);
 for(const bad of [{name:' '},{rows:[]},{rows:[row,row]},{manual:true},{attachments:[]},{customerAccountId:customer.id},
  ...[{name:''},{price:null},{price:1.0000001},{quantity:0},{factor:null},{vendor:'不应保存'},{amount:100}].map(edit=>({rows:[{...row,...edit}]}))]){
  assert.equal((await call(action,{...input,...bad},actor)).status,400);
 }
 const created=await ok(action,input,actor),[item]=created.items;
 assert.deepEqual(item,{id:item.id,name:input.name,description:input.description,rows:input.rows,version:1,canManage:true,customerCode:customer.customerCode});
 assert.deepEqual(await ok(action,input,actor),created);
 assert.deepEqual(await list(another.id),created);
 assert.deepEqual(await list(source.id,approver),{canEdit:false,items:[{...item,canManage:false}]});
 assert.equal((await call(action,{...input,name:'合成ａ'},actor)).status,409);
 const edit={...input,templateId:item.id,version:1,rows:[{...row,price:1.5}]};
 const updated=await ok(action,edit,actor);
 assert.deepEqual(updated.items,[{...item,version:2,rows:edit.rows}]);
 assert.deepEqual(await ok(action,edit,actor),updated);
 assert.equal((await call(action,{...edit,description:'旧版本'},actor)).status,409);

 const account={...customer,id:'synthetic-labor-account',customerCode:'SYN-LAB',customer:'合成模板客户'};
 const second=sourceFixture(account,{id:'synthetic-labor-source'});
 rawInsert(account);rawInsert(second);
 const foreign={id:second.id,basisKey:(await ok('ie-quote-sources?id='+second.id,undefined,actor)).basisKey};
 assert.deepEqual((await list(second.id)).items,[{...updated.items[0],canManage:false}]);
 const remove={action:'laborTemplate',id:source.id,basisKey,templateId:item.id,version:2,remove:true};
 assert.equal((await call(action,{...edit,...foreign,version:2},actor)).status,403);
 assert.equal((await call(action,{...remove,...foreign},actor)).status,403);
 const copy=await ok(action,{...input,...foreign},actor);
 assert.equal(copy.items.length,2);
 const own=copy.items.find(template=>template.canManage);
 assert.notEqual(own.id,item.id);
 rawUpdate({...account,active:false});
 assert.deepEqual(await list(),updated);
 assert.equal((await call(url(second.id),undefined,actor)).status,403);
 assert.equal((await call(action,{...remove,templateId:own.id,version:1},actor)).status,403);
 assert.deepEqual(await ok(action,remove,actor),{canEdit:true,items:[]});
 assert.deepEqual(await ok(action,remove,actor),{canEdit:true,items:[]});
 assert.equal((await call(action,{...edit,version:3},actor)).status,409);
 const rows=rawRecords();
 assert.equal(rows.find(record=>record.id===item.id).deleted,true);
 assert.equal(rows.filter(record=>record.kind==='ie_labor_template_revision'&&record.templateId===item.id).length,3);
 assert.equal(rows.filter(record=>record.kind==='audit'&&record.targetId===item.id).length,3);
 assert.deepEqual(unchanged(),before);
 pass('直接人工模板仅保存完整明细，跨报价套用、按客户和角色限制维护，停用客户不可见，覆盖与软删除可重试且不改报价或工序设置');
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
 await testLaborTemplates({rawRecords,rawInsert,rawUpdate,ok,call,pass,source,another,customer,actor,approver,other,basisKey});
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
 await testDeskStandards({ok,call,actor,rawRecords,rawUpdate,pass});
 await testDeskBomImport(pass);
}

async function testDeskStandards({ok,call,actor,rawRecords,rawUpdate,pass}){
 const plansApi='ie-desk-catalog';
 const standard={name:'合成测试配件',abbr:'abc',code:'t-1',unit:'支',slot:'pack',launch:'合成计划'};
 const partsRequest={standards:[standard],version:0};
 assert.equal((await call(plansApi,partsRequest,actor)).status,403);
 const standalone=await ok(plansApi,partsRequest);
 assert.deepEqual(standalone.catalog.standards,[{...standard,abbr:'ABC',code:'T-1'}]);
 assert.equal((await ok(plansApi,partsRequest)).version,standalone.version);
 const plan={id:'test-1',family:'',code:'T',kind:'',variant:'',title:'合成方案',hint:'',parts:[0]};
 const part={name:standard.name,group:'基础',position:'',abbr:'ABC',unit:'支',hint:'',source:'合成'};
 const full=await ok(plansApi,{version:standalone.version,catalog:{...standalone.catalog,parts:[part],plans:[plan]}});
 assert.equal((await call(plansApi,{version:standalone.version,standards:[]})).status,409);
 assert.equal((await call(plansApi,{version:full.version,catalog:standalone.catalog})).status,400);
 for(const standards of [[standard,{...standard,name:'乙'}],[{...standard,unit:'待补'}],[{...standard,abbr:'A1'}]])
  assert.equal((await call(plansApi,{version:full.version,standards})).status,400);
 const partPrice=(version,fixedPrice)=>({version,standards:[{...standard,fixedPrice}]});
 for(const invalid of [-1,1.0000001,1e10,'1',true])
  assert.equal((await call(plansApi,partPrice(full.version,invalid))).status,400);
 assert.equal((await call(plansApi,partPrice(full.version,1),actor)).status,403);
 const priced=await ok(plansApi,partPrice(full.version,0.123456));
 assert.equal((await ok(plansApi,undefined,actor)).catalog.standards[0].fixedPrice,0.123456);
 assert.equal((await ok(plansApi,{version:priced.version,catalog:full.catalog})).version,priced.version);
 const legacy=await ok(plansApi,{version:priced.version,standards:[{...standard,launch:'更新计划'}]});
 assert.equal(legacy.catalog.standards[0].fixedPrice,0.123456);
 const free=await ok(plansApi,partPrice(legacy.version,0));
 assert.equal(free.catalog.standards[0].fixedPrice,0);
 const clear=await ok(plansApi,partPrice(free.version,null));
 assert.equal(clear.catalog.standards[0].fixedPrice,null);
 const existing=rawRecords().find(r=>r.kind==='ie_desk_catalog');
 const incomplete={...existing.catalog.standards[0],abbr:'',unit:'待补'};
 rawUpdate({...existing,catalog:{...existing.catalog,standards:[incomplete]}});
 const onlyPrice=await ok(plansApi,{version:clear.version,standards:[{...incomplete,fixedPrice:1.5}]});
 assert.deepEqual(onlyPrice.catalog.standards,[{...incomplete,fixedPrice:1.5}]);
 pass('配件清单可保存、调整及清空固定价格，旧客户端保留原价，旧表待补项允许只改价格，权限与数值校验生效');
 const removed=await ok(plansApi,{version:onlyPrice.version,standards:[]});
 assert.deepEqual(removed.catalog,{...full.catalog,standards:[]});
 assert.deepEqual((await ok(plansApi,undefined,actor)).catalog,removed.catalog);
 assert(rawRecords().some(r=>r.kind==='ie_desk_catalog_revision'&&r.version===full.version&&r.catalog.standards.length===1));
 pass('空库独立新增标准配件，权限、重复和版本冲突检查通过，删除仅更改现行配件清单并保留用料方案和历史版本');
}
