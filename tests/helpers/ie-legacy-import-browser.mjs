import assert from 'node:assert/strict';
import {legacyWorkbook,withLegacyPicture} from './ie-legacy-workbook-fixture.mjs';

export async function checkLegacyImport({page,desk,dialog,button,field,result,active,customer}){
 const model='SYN-LEGACY',action='ie-quote-source-import';
 const buffer=Buffer.from(withLegacyPicture(legacyWorkbook({model,customerCode:customer.customerCode,
  pages:['col.01','col.02','col.03'].map(name=>({name,cells:{
   H61:{t:'n',v:3.1,f:'SUM(H53:H60)'},H67:'300副订单数量对应最低美金报价'
  }}))})));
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
  }
  await button(desk,'工程复核').click();
  await dialog.getByText('交接与审批 · '+model+' / '+color,{exact:true}).waitFor();
  await dialog.getByText('草稿 V'+version,{exact:true}).waitFor();
  assert.equal(await dialog.getByText(/请先保存报价或重新读取/).count(),0);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await active(model,color);
 }
 console.log('PASS 旧表选页、客户校验、取消、导入与防重，下载原件，台账更新用量和毛利至 V2，保留 V1 和原表价格');
}
