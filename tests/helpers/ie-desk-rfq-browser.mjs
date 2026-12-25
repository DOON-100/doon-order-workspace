import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as XLSX from 'xlsx';

export async function checkDeskRfq({page,button,pass,capture}){
 const table=name=>page.getByRole('table',{name,exact:true});
 const dialog=page.getByRole('dialog');
 const submit=async label=>{
  const [response]=await Promise.all([
   page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/workspace/ie-quote-source-save'),
   button(dialog,label).click()
  ]);
  assert.equal(response.status(),200,'确认回价时应保存核价草稿');
  await dialog.waitFor({state:'hidden'});
  return response.json();
 };
 const download=async scope=>{
  const [file]=await Promise.all([page.waitForEvent('download'),scope.click()]);
  return fs.readFile(await file.path());
 };
 const upload=async(name,buffer)=>{
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button(page,'上传供应商回价').click()]);
  await chooser.setFiles({name,buffer,mimeType:name.endsWith('.csv')?'text/csv':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 };
 await button(page.locator('.desk-tabs'),'按款询价').click();
 await table('配件询价清单').waitFor();
 assert.equal(await table('配件询价清单').getByRole('checkbox',{checked:true}).count(),0);
 await button(page,'确认建议单位（1）').click();
 assert.equal(await table('配件询价清单').getByRole('checkbox',{checked:true}).count(),1);
 await button(page,'下载询价单').click();
 await dialog.getByLabel('预填供应商').selectOption('#SYN-V0');
 const template=await download(button(dialog,'下载 Excel')),book=XLSX.read(template,{type:'buffer'});
 const sheet=book.Sheets['配件询价单'];
 assert.equal(sheet.A4.v,'DEMO-3102');assert.equal(sheet.B4.v,'R1');
 assert.equal(sheet.H4.v,'合成配件甲厂');assert.equal(sheet.M4.v,'SYN-V0');
 assert.equal(sheet.I4.v,'');assert.equal(sheet.A5,undefined);
 await upload('invalid.csv',Buffer.from('款号,名称,单价\nOTHER,配件,1'));
 await dialog.getByText(/款号与本款不同/).waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 XLSX.utils.sheet_add_aoa(sheet,[['合成配件甲厂',11.3,'是',0,'合成回价','SYN-V0']],{origin:'H4'});
 const original=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
 await upload('synthetic-rfq.xlsx',original);
 await dialog.getByText('核对供应商回价',{exact:true}).waitFor();
 const verify=dialog.getByRole('checkbox',{name:/已核实本次回价/});
 if(await verify.count())await verify.check();
 await dialog.getByText('10.00',{exact:true}).waitFor();
 const sibling=dialog.getByRole('checkbox',{name:/同时更新同款待核价配色 C04 的匹配项/});
 await sibling.waitFor();
 assert.equal(await sibling.isChecked(),false,'不应默认覆盖同款其他配色');
 await sibling.check();
 await capture(page,'desk-rfq-preview');
 const first=await submit('确认回填 IE 材料');
 assert.equal(first.input.materialEdits.find(m=>m.id==='m1').basePrice,10);
 assert.deepEqual(first.updatedTargets?.map(row=>row.id),['synthetic-extra-11']);
 const targetUrl=new URL('/api/workspace/ie-quote-sources?id=synthetic-extra-11',page.url()).href;
 const siblingResult=await page.request.get(targetUrl);
 assert.equal(siblingResult.status(),200);
 const siblingDetail=await siblingResult.json();
 assert.equal(siblingDetail.draft.version,1);
 assert.equal(siblingDetail.input.materialEdits.find(m=>m.id==='m1').basePrice,10);
 assert.equal(siblingDetail.input.rfq.sheets[0].sha256,first.input.rfq.sheets[0].sha256);
 const saved=await download(button(table('供应商回价'),'synthetic-rfq.xlsx'));
 assert.ok(saved.equals(original),'下载的回价原件应逐字节一致');
 await button(page,'手工录入回价').click();
 await dialog.getByLabel('供应商编号及名称',{exact:true}).fill('合成配件乙厂');
 await dialog.getByLabel('单价 1',{exact:true}).fill('8');
 await dialog.getByLabel('整表税别',{exact:true}).selectOption('0');
 await sibling.waitFor();
 assert.equal(await sibling.isChecked(),false);
 const second=await submit('确认回填 IE 材料');
 assert.equal(second.input.rfq.sheets.length,2);
 assert.equal(second.input.materialEdits.find(m=>m.id==='m1').basePrice,10);
 const matrix=table('供应商横向比价');
 await matrix.waitFor();await matrix.scrollIntoViewIfNeeded();
 assert.match(await matrix.innerText(),/8\.00/);
 assert.match(await matrix.innerText(),/10\.00/);
 await capture(page,'desk-rfq');
 const exported=XLSX.read(await download(button(page,'导出比价表')),{type:'buffer'});
 assert.equal(exported.SheetNames[0],'配件横向比价');
 await button(page.locator('.desk-tabs'),'BOM 材料').click();
 await button(page.locator('.desk-bom-nav'),'采购 BOM').click();
 const purchase=table('外购配件明细');
 const vendor=purchase.getByRole('combobox',{name:/采购供应商$/}).first();
 await vendor.waitFor();
 assert.match(await vendor.locator('option:checked').innerText(),/自动取低.*合成配件乙厂/);
 await vendor.selectOption('#SYN-V0');
 await purchase.getByText('指定供应商',{exact:true}).waitFor();
 const purchased=XLSX.read(await download(button(page,'下载采购 BOM')),{type:'buffer'});
 const parts=purchased.Sheets['外购配件'];
 assert.equal(parts.M2.v,'SYN-V0');assert.equal(parts.Q2.v,10);
 assert.equal(parts.U2.v,'指定供应商');
 await purchase.scrollIntoViewIfNeeded();
 await capture(page,'desk-purchase');
 const [persisted]=await Promise.all([
  page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/workspace/ie-quote-source-save'),
  button(page,'保存核价草稿').first().click()
 ]);
 assert.equal(persisted.status(),200);
 const purchaseResult=await persisted.json();
 assert.deepEqual(purchaseResult.input.rfq.purchase,[{id:'m1',vendorKey:'#SYN-V0'}]);
 assert.equal(purchaseResult.input.materialEdits.find(m=>m.id==='m1').basePrice,10);
 await button(page.locator('.desk-tabs'),'按款询价').click();
 pass('按供应商预填询价单，采购 BOM 默认最低价、指定供应商、独立存档与导出金额核对');
 const firstVendor=table('供应商回价').getByRole('row').filter({hasText:'synthetic-rfq.xlsx'});
 await button(firstVendor,'移除').click();
 const third=await submit('确认移除');
 assert.equal(third.input.materialEdits.find(m=>m.id==='m1').basePrice,8);
 await button(page.locator('.desk-tabs'),'BOM 材料').click();
 await page.locator('#desk-material-lines').getByText('SYN-V1 · 合成配件乙厂',{exact:true}).first().waitFor();
 await button(page.locator('.desk-tabs'),'按款询价').click();
 await table('供应商回价').getByText('合成配件乙厂',{exact:true}).waitFor();
 assert.equal(await table('供应商回价').getByText('synthetic-rfq.xlsx',{exact:true}).count(),0);
 assert.equal((await (await page.request.get(targetUrl)).json()).draft.version,1,'未选联动时不应修改同款其他配色');
 pass('按款询价选择与模板下载、错误纠正、文件预览、显式勾选同款配色、手工回价、按最高未税价回填、原件下载及移除回显');
 const nav=page.locator('.desk-nav');
 await button(nav,'报价台账').click();
 await table('报价台账').waitFor();
 await page.getByLabel('搜索报价台账',{exact:true}).fill('DEMO-3102');
 const ledger=async name=>{
  const book=XLSX.read(await download(button(page,'导出'+name)),{type:'buffer'});
  return XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:null});
 };
 const plates=await ledger('电镀核价表');
 assert.equal(plates[0].length,26);
 assert.equal(plates[0][19],'电镀单位成本');assert.equal(plates[0][24],'复核人');
 assert.ok(plates.some(row=>row[1]==='DEMO-3102'&&typeof row[19]==='number'));
 const costs=await ledger('内部核价表');
 assert.equal(costs[0][11],'模具分摊');assert.equal(costs[0][14],'出厂价CNY');assert.equal(costs[0][21],'报价总额');
 await button(nav,'配件报价库').click();
 await table('配件报价库').waitFor();
 const directory=page.getByRole('button',{name:/^供应商清单 · /});
 await directory.click();
 await dialog.getByLabel('搜索供应商清单').fill('SYN-V0');
 await table('供应商清单').getByText('合成配件甲厂',{exact:true}).waitFor();
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
 const offers=await ledger('报价明细');
 assert.equal(offers[0][10],'模具费');assert.ok(offers.some(row=>row[1]==='SYN-V0'));
 await button(page,'当前 BOM 横向比价').click();
 await table('当前 BOM 横向比价').waitFor();
 const comparison=await ledger('当前 BOM 横向比价');
 assert.equal(comparison[0][5],'当前单价');assert.ok(comparison.some(row=>row[5]===8));
 await capture(page,'desk-offer-matrix');
 await button(page,'供应商价格').click();
 const templateBook=XLSX.read(await download(button(page,'导入模板')),{type:'buffer'});
 const partsTemplate=templateBook.Sheets['供应商价格库'];
 assert.equal(partsTemplate.H1.v,'含税率%');assert.equal(partsTemplate.P1.v,'备注');
 XLSX.utils.sheet_add_aoa(partsTemplate,[
  ['合成配件甲厂','SYN-V0','TST-900','合成件','一号','件',11.3,13,1,'CNY',0,'',1,'2026-01-01'],
  ['合成配件甲厂','SYN-V0','TST-901','待补价','二号','件',null,13,1,'CNY',0,'',1,'2026-01-01']
 ],{origin:'A2'});
 const bytes=XLSX.write(templateBook,{type:'buffer',bookType:'xlsx'});
 await button(page,'Excel / CSV 导入').click();
 const fields=page.locator('.ieq-price-import').filter({has:page.locator('input[type=file][accept*="xlsx"]')});
 await fields.locator('input[type=file]').setInputFiles({name:'synthetic-quote.xlsx',buffer:bytes,
  mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 await button(fields,'读取并预览').click();
 const preview=table('供应商价格导入预览');
 await preview.getByText('可导入',{exact:true}).waitFor();
 await preview.getByText('需核对',{exact:true}).waitFor();
 assert.equal(await preview.getByRole('checkbox',{name:'选择原表第3行'}).isDisabled(),true);
 assert.ok((await download(button(fields,'下载原件'))).equals(bytes));
 assert.equal(await button(fields,'确认导入选中 1 行').isEnabled(),true);
 await button(fields,'取消本次上传').click();
 await preview.waitFor({state:'hidden'});
 assert.equal(await table('配件报价库').getByText('TST-900',{exact:true}).count(),0);
 pass('台账电镀与内部核价导出、供应商清单检索、价格库模板下载、当前 BOM 比价、空价预检、原件回读与取消');
}
