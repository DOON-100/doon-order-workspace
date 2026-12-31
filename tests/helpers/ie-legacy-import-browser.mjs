import assert from 'node:assert/strict';
import {compactLegacyPage,legacyWorkbook,withLegacyPicture} from './ie-legacy-workbook-fixture.mjs';

export async function checkLegacyImport({page,desk,dialog,button,field,result,active,customer}){
 const model='SYN-LEGACY',action='ie-quote-source-import';
 const pages=['col.01','col.02'].map(name=>({name,cells:{
  C7:'SYN-001',H61:{t:'n',v:3.1,f:'SUM(H53:H60)'},H67:'300副订单数量对应最低美金报价'
 }}));
 pages.push(compactLegacyPage({name:'col.03',cells:{
  C7:'SYN-001',B21:2,C21:'SYN-ZERO',D21:'合成零价配件',F21:1,G21:0,H21:0
 }}));
 const buffer=Buffer.from(withLegacyPicture(legacyWorkbook({model,customerCode:customer.customerCode,pages})));
 const file={name:'synthetic-old.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer};
 const choose=field(dialog,'旧报价 Excel 文件');
 const preview=async()=>{
  await button(desk,'导入旧报价').click();
  const body=await result(action,()=>choose.setInputFiles(file));
  await dialog.getByRole('table',{name:'旧报价导入预览'}).waitFor();
  assert(body.preview);
  assert.equal(body.sheetCount,4);
  assert.equal(body.rows.length,3);
  return body.rows;
 };
 await button(desk,'导入旧报价').click();
 await choose.setInputFiles({...file,name:'synthetic.xls'});
 await dialog.getByRole('alert').filter({hasText:'xlsx'}).waitFor();
 await choose.setInputFiles({...file,buffer:Buffer.from(legacyWorkbook({customerCode:'SYN-UNKNOWN'}))});
 await dialog.getByText(/客户编码未匹配/).waitFor();
 assert(await button(dialog,'确认导入 0 份报价').isDisabled());
 await button(dialog,'取消').click();
 assert((await preview()).every(r=>r.status==='ready'));
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 const rows=await preview();
 assert(rows.every(r=>r.status==='ready'));
 assert(rows[0].artwork);
 assert.deepEqual(rows.map(r=>[r.sheetIndex,r.materials,r.cost,r.cny,r.usd]),[
  [2,1,12,15.6,2.4],[3,1,12,15.6,2.4],[4,2,12,15.6,2.4]
 ]);
 const compactRow=dialog.getByRole('row').filter({has:field(page,'导入第 4 页')});
 await compactRow.getByText('col.03',{exact:true}).waitFor();
 await compactRow.getByText('15.6',{exact:true}).waitFor();
 const all=field(dialog,'全选可导入的明细');
 await all.uncheck();
 assert(await button(dialog,'确认导入 0 份报价').isDisabled());
 await all.check();
 await field(dialog,'导入第 3 页').uncheck();
 const saved=await result(action,()=>button(dialog,'确认导入 2 份报价').click());
 assert.deepEqual(saved.insertedIds,[rows[0].id,rows[2].id]);
 await active(model,'01');
 await desk.getByText(/已导入 2 份报价/).waitFor();
 assert.equal(await button(desk.locator('.desk-colors'),'02').count(),0);
 const [download]=await Promise.all([page.waitForEvent('download'),button(desk,'下载整本原件').click()]);
 assert.equal(download.suggestedFilename(),file.name);
 const downloaded=[];
 for await(const part of await download.createReadStream())downloaded.push(part);
 assert(Buffer.concat(downloaded).equals(buffer));
 await download.delete();
 const original=desk.getByRole('region',{name:'原表报价'});
 assert.match(await original.innerText(),/15\.6/);
 await field(desk,'自动保存').uncheck();
 const tabs=desk.locator('.desk-tabs');
 const usage=field(desk.locator('.desk-inquiry-table'),'用量 / 副，第 1 行');
 await button(tabs,'BOM 材料').click();
 assert.equal(await usage.inputValue(),'2');
 const heading=desk.locator('.desk-inquiry-table table.soe-grid thead');
 assert.equal(await heading.locator('tr').count(),2);
 await button(heading,'筛选物料名称').waitFor();
 const toolbar=desk.locator('.desk-inquiry-table .soe-grid-toolbar');
 const selection=toolbar.getByLabel('当前单元格');
 const addRow=button(toolbar,'新增一行');
 assert.equal(await selection.count(),0);
 const before=await addRow.boundingBox();
 await usage.click();
 assert.equal(await selection.innerText(),'第 1 行 · 用量 / 副');
 assert.equal((await addRow.boundingBox()).x,before.x);
 await addRow.focus();
 assert.equal(await selection.count(),0);
 const cell=name=>field(desk.locator('.desk-inquiry-table'),name+'，第 1 行');
 const material=cell('物料名称');
 async function checkMaterial(name,code,abbr,unit){
  assert.equal(await material.inputValue(),name);
  assert.equal(await cell('物料编码').inputValue(),code);
  assert.equal(await cell('字母简称').inputValue(),abbr);
  assert.equal(await cell('单位').inputValue(),unit);
  assert.equal(Number(await cell('未税单价').inputValue()),3.5);
 }
 await checkMaterial('合成镜脚','SYN-001','HJ','支');
 await material.fill('SP');
 await page.getByRole('option',{name:/合成锁片/}).click();
 await checkMaterial('合成锁片','SYN-PL','SP','片');
 await button(desk,'调整报价 BOM').click();
 const dialogName=field(dialog,'物料名称，第 1 行');
 await dialogName.fill('SYN-001');
 await page.getByRole('option',{name:/合成镜脚/}).waitFor();
 await dialogName.press('Enter');
 await button(dialog,'应用至当前报价').click();
 await checkMaterial('合成镜脚','SYN-001','HJ','支');
 await material.fill('锁片');
 await page.getByRole('option',{name:/合成锁片/}).click();
 await checkMaterial('合成锁片','SYN-PL','SP','片');
 await usage.fill('3');
 await usage.press('Enter');
 await button(tabs,'核价总览').click();
 const margin=field(desk,'目标毛利率（%）');
 await margin.fill('35');
 await button(desk,'导入旧报价').click();
 await dialog.getByText(/请先保存或撤销/).waitFor();
 await page.keyboard.press('Escape');
 const revised=await result('ie-quote-source-save',()=>button(desk.locator('.desk-team'),'保存核价草稿').click());
 assert.equal(revised.draft.version,2);
 assert.equal(revised.input.marginPercent,35);
 assert.equal(revised.trial.amounts.material,10.5);
 assert.equal(revised.trial.amounts.cost,15.85);
 await button(desk,'查看报价台账').click();
 await field(desk,'搜索报价台账').fill(model);
 const ledger=desk.getByRole('table',{name:'报价台账',exact:true});
 const visible=ledger.locator('tbody tr').filter({has:button(page,model)});
 await button(visible.filter({has:page.getByText('01',{exact:true})}),'打开').click();
 await active(model,'01');
 assert.equal(await margin.inputValue(),'35');
 await button(tabs,'BOM 材料').click();
 assert.equal(await usage.inputValue(),'3');
 await checkMaterial('合成锁片','SYN-PL','SP','片');
 console.log('PASS 旧表按编码自动匹配，行内及弹窗支持简称、名称和编码点选与键选，改名保留原价且重开不覆盖');
 await button(tabs,'核价总览').click();
 assert.match(await original.innerText(),/15\.6/);
 await button(desk,'报价版本').click();
 await dialog.getByText('核价草稿 v2',{exact:true}).waitFor();
 await dialog.getByText('核价草稿 v1',{exact:true}).waitFor();
 await page.keyboard.press('Escape');
 assert.deepEqual((await preview()).map(r=>r.status),['existing','ready','existing']);
 await button(dialog,'打开已有报价').first().click();
 await dialog.waitFor({state:'hidden'});
 await active(model,'01');
 assert.equal(await margin.inputValue(),'35');
 for(const [color,version] of [['01',2],['03',1]]){
  if(color==='03'){
   await button(desk.locator('.desk-colors'),color).click();
   await active(model,color);
   await original.getByText('原表报价 · col.03',{exact:true}).waitFor();
   assert.match(await original.innerText(),/原表按 420 副计价/);
   assert.deepEqual(await original.locator('b').allTextContents(),['12','15.6','2.4']);
   await button(tabs,'BOM 材料').click();
   const table=desk.locator('.desk-inquiry-table');
   assert.equal(await field(table,'物料名称，第 2 行').inputValue(),'合成零价配件');
   assert.equal(await field(table,'用量 / 副，第 2 行').inputValue(),'1');
   assert.match(await field(table,'未税单价，第 2 行').inputValue(),/^0(?:\.0+)?$/);
   await button(tabs,'核价总览').click();
  }
  await button(desk,'工程复核').click();
  await dialog.getByText('交接与审批 · '+model+' / '+color,{exact:true}).waitFor();
  await dialog.getByText('草稿 V'+version,{exact:true}).waitFor();
  assert.equal(await dialog.getByText(/请先保存报价或重新读取/).count(),0);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await active(model,color);
 }
 console.log('PASS 长短版混合旧表选页、客户校验、取消、导入与防重，下载原件，台账更新至 V2，保留短版原价、计价数量和末行零价');
 const colors=desk.locator('.desk-colors');
 await button(colors,'01').click();
 await active(model,'01');
 await button(tabs,'BOM 材料').click();
 const table=desk.locator('.desk-inquiry-table');
 await field(table,'复制第 1 行').check();
 const synced=await result('ie-desk-manage',()=>button(table,'复制整表到其他配色').click());
 assert.deepEqual(synced.ids,[rows[2].id]);
 assert.equal(synced.changed,1);
 await button(colors,'03').click();
 await button(tabs,'核价总览').click();
 await active(model,'03');
 await button(tabs,'BOM 材料').click();
 await checkMaterial('合成锁片','SYN-PL','SP','片');
 assert.equal(await usage.inputValue(),'3');
 assert.equal(await field(table,'物料名称，第 2 行').count(),0);
 const undo=await result('ie-desk-manage',()=>button(desk,'撤销复制').click());
 assert.deepEqual(undo.ids,[rows[2].id]);
 await button(desk,'撤销复制').waitFor({state:'hidden'});
 await field(table,'物料名称，第 1 行').waitFor();
 await checkMaterial('合成镜脚','SYN-001','HJ','支');
 assert.equal(await usage.inputValue(),'2');
 assert.equal(await field(table,'物料名称，第 2 行').inputValue(),'合成零价配件');
 await button(tabs,'核价总览').click();
 assert.deepEqual(await original.locator('b').allTextContents(),['12','15.6','2.4']);
 console.log('PASS 旧表仅有一行时勾选即整表复制，切色后撤销恢复独有行、草稿和原价');
 await checkSplitPages({page,desk,dialog,button,field,result,active,customer});
}

async function checkSplitPages({page,desk,dialog,button,field,result,active,customer}){
 const model='SYN-DUPLICATE',action='ie-quote-source-import';
 const buffer=Buffer.from(legacyWorkbook({model,customerCode:customer.customerCode,pages:[
  compactLegacyPage({name:'col.01',cells:{E7:'合成规格甲'}}),
  compactLegacyPage({name:'col.01 ',cells:{
   E7:'合成规格乙',G7:4,H7:8,H22:8,H23:0.8,H24:8.8,H47:13.1,I51:16.25,I52:2.5,C58:2.5,D58:16.25,E58:6825
  }}),
  {name:'col.02'}
 ]}));
 const file={name:'synthetic-duplicate.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer};
 const choose=field(dialog,'旧报价 Excel 文件');
 const split=button(dialog,'按页码区分同名页'),restore=button(dialog,'取消按页码区分');
 const checkbox=index=>field(dialog,'导入第 '+index+' 页');
 const preview=async(start,separate=false)=>{
  const response=await result(action,start);
  assert(response.preview);
  assert.deepEqual(response.insertedIds,[]);
  await (separate?restore:split).waitFor();
  const rows=response.rows.slice(0,2);
  assert.deepEqual(rows.map(r=>r.sheetIndex),[2,3]);
  assert.deepEqual(rows.map(r=>r.cost),[12,13.1]);
  for(const row of rows){
   const index=row.sheetIndex;
   assert.equal(row.status,separate?'ready':'conflict');
   assert.equal(await checkbox(index).isDisabled(),!separate);
   const tr=dialog.getByRole('row').filter({has:field(page,'导入第 '+index+' 页')});
   await tr.getByText('第 '+index+' 页',{exact:true}).waitFor();
   if(separate)await tr.getByText('01（第'+index+'页）',{exact:true}).waitFor();
   else assert.equal(row.distinguishable,true);
  }
  return response;
 };
 await button(desk,'导入旧报价').click();
 await preview(()=>choose.setInputFiles(file));
 await dialog.getByText(/工作台配色会标注页码/).waitFor();
 await checkbox(4).uncheck();
 await preview(()=>split.click(),true);
 assert(!await checkbox(4).isChecked());
 await preview(()=>restore.click());
 assert(await button(dialog,'确认导入 0 份报价').isDisabled());
 await preview(()=>split.click(),true);
 await choose.setInputFiles({...file,buffer:Buffer.from('invalid-xlsx')});
 await dialog.getByRole('alert').waitFor();
 assert.equal(await restore.count(),0);
 assert.equal(await dialog.getByRole('table',{name:'旧报价导入预览'}).count(),0);
 await preview(()=>choose.setInputFiles(file));
 await checkbox(4).uncheck();
 const checked=await preview(()=>split.click(),true);
 const saved=await result(action,()=>button(dialog,'确认导入 2 份报价').click());
 assert.deepEqual(saved.insertedIds,checked.rows.slice(0,2).map(row=>row.id));
 const tabs=desk.locator('.desk-tabs'),colors=desk.locator('.desk-colors');
 for(const [index,spec,price] of [[2,'合成规格甲',3.5],[3,'合成规格乙',4]]){
  const color='01（第'+index+'页）';
  if(index===3)await button(colors,color).click();
  await active(model,color);
  await desk.getByRole('region',{name:'原表报价'}).getByText('synthetic-duplicate.xlsx · 第 '+index+' 个页签',{exact:true}).waitFor();
  await button(tabs,'BOM 材料').click();
  const table=desk.locator('.desk-inquiry-table');
  assert.equal(await field(table,'规格，第 1 行').inputValue(),spec);
  assert.equal(Number(await field(table,'未税单价，第 1 行').inputValue()),price);
  await button(tabs,'核价总览').click();
 }
 assert.equal(await button(colors,'02').count(),0);
 console.log('PASS 同名页默认提示冲突，按页码重新预览、撤销和换表后再确认，分别回读规格和原价，保留未选页');
}
