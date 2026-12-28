import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {strFromU8,unzipSync} from 'fflate';
import * as XLSX from 'xlsx';

function readInquiry(bytes,vendor,logo){
 const files=unzipSync(bytes);
 assert.ok(logo.equals(files['xl/media/doon.jpg']),'询价单应嵌入中台原版 LOGO');
 assert.match(strFromU8(files['xl/worksheets/sheet1.xml']),/<drawing\b/);
 assert.match(strFromU8(files['xl/styles.xml']),/0071E3/i);
 const book=XLSX.read(bytes,{type:'buffer'});
 assert.deepEqual(book.SheetNames,['配件询价单']);
 const sheet=book.Sheets['配件询价单'];
 const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});
 const header=rows.findIndex(row=>row.includes('款号')&&row.includes('物料名称')&&row.includes('单价'));
 assert.ok(header>=0);
 assert.doesNotMatch(JSON.stringify(rows),/询价行号|询价编号|供应商编号|供应商编码|SYN-V\d|"R1"/);
 assert.equal(rows.slice(0,header).flat().filter(value=>value===vendor).length,1);
 const data=rows[header+1],price=rows[header].indexOf('单价'),model=rows[header].indexOf('款号');
 assert.equal(data[model],'DEMO-3102');
 assert.deepEqual(data.slice(price,price+4),['','','','']);
 assert.equal(rows.slice(header+1).filter(row=>row[model]==='DEMO-3102').length,1);
 return {book,sheet,origin:{r:header+1,c:price},normalized:rows.map(row=>row.map(value=>value===vendor?'':value))};
}

async function checkOnline({page,button,pass,capture,loginSupplier,download}){
 const origin=new URL(page.url()).origin;
 const url=origin+'/api/workspace/';
 const source=async()=>await (await page.request.get(url+'ie-quote-sources?id=synthetic-extra-8')).json();
 const before=await source();
 const dialog=page.getByRole('dialog');
 const quotes=[
  {name:'合成在线报价厂',price:12.345678,net:10.9253787611,tool:0},
  {name:'合成在线乙公司',price:6.78,net:6,tool:130}
 ];
 const matrix=page.getByRole('table',{name:'供应商横向比价',exact:true});
 const exportRows=async()=>{
  const book=XLSX.read(await download(button(page,'导出比价表'),'.xlsx'),{type:'buffer'});
  return XLSX.utils.sheet_to_json(book.Sheets['配件横向比价'],{header:1,defval:''});
 };
 const field=label=>dialog.getByLabel(label,{exact:true});
 await button(page,'发布到 SRM').click();
 await field('询价标题').fill('合成发布询价');
 await field('报价截止时间').fill('2099-01-01T12:00');
 await field('运费承担').fill('供方');
 await field('交期起算点').fill('订单确认日');
 await button(dialog,'保存询价草稿').click();
 await dialog.getByText(/已保存为草稿/).waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 await button(page,'发布到 SRM').click();
 await dialog.getByText(/已载入本款/).waitFor();
 assert.equal(await field('询价标题').inputValue(),'合成发布询价');
 const next=button(dialog,'分配给企业');
 const problem=dialog.locator('.ie-srm-footer [role=alert]');
 const name=dialog.locator('input[aria-label^="对外名称 "]').first();
 const qty=field('需求量 合成材料甲');
 const originalQty=await qty.inputValue();
 await name.fill('');
 await next.click();
 await problem.filter({hasText:/第 1 行.*名称/}).waitFor();
 assert.ok(await name.evaluate(el=>el===document.activeElement&&el.getAttribute('aria-invalid')==='true'));
 await button(dialog,'删除第 1 行 空白物料').click();
 assert.ok(await next.isDisabled());
 await button(dialog,'撤销删除').click();
 await name.fill('合成材料甲');
 await qty.fill('');
 await next.click();
 await problem.filter({hasText:/第 1 行.*需求量/}).waitFor();
 assert.ok(await qty.evaluate(el=>el===document.activeElement));
 await qty.fill(originalQty);
 assert.equal(await problem.count(),0);
 pass('SRM 空白行在分配按钮旁提示并聚焦，删除后不能发空单，撤销删除可继续填写');
 await button(dialog,'分配给企业').click();
 await button(dialog,'预览分发内容').click();
 await problem.filter({hasText:/请先选择要邀请的企业/}).waitFor();
 for(const {name} of quotes){
  await dialog.getByRole('checkbox',{name,exact:true}).check();
  const company=dialog.locator('.ie-srm-company').filter({hasText:name});
  await button(company,'全选物料').click();
 }
 await button(dialog,'预览分发内容').click();
 const publish=button(dialog,'确认发布给 2 家企业');
 for(const {name} of quotes){
  assert.ok(await publish.isDisabled());
  await dialog.getByRole('checkbox',{name:new RegExp('已核对 '+name)}).check();
 }
 await publish.click();
 await dialog.waitFor({state:'hidden'});
 const progress=n=>page.getByText('SRM 已收 '+n+' / 2 份',{exact:true}).waitFor({timeout:35000});
 await progress(0);
 async function submitOnline(supplier,n){
  const {name,price,tool}=quotes[n];
  const {invitations,company}=await (await supplier.request.get(url+'srm-data')).json();
  assert.equal(company,name);
  assert.equal(invitations.length,1);
  assert.equal(invitations[0].items.length,1);
  assert.equal(invitations[0].items[0].name,'合成材料甲');
  const work=await supplier.newPage();
  const blocked=[];
  work.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(path.startsWith('/api/workspace/')&&!path.startsWith('/api/workspace/srm-'))blocked.push(path);
  });
  await work.goto(origin+'/personal-tasks');
  const click=label=>work.getByRole('button',{name:label,exact:true}).first().click();
  await work.getByRole('button',{name:'开始报价',exact:true}).first().waitFor();
  assert.deepEqual(await work.locator('.srm-pipeline button span').allTextContents(),['未完成','已完成']);
  assert.doesNotMatch(await work.locator('.srm-shell').innerText(),/采购|中标|采纳/);
  await click('开始报价');
  assert.equal(new URL(work.url()).pathname,'/srm');
  for(const row of invitations[0].items){
   for(const [label,value] of [['单价 (元)',String(price)],['模具费 (元)',String(tool)],['起订量','110'],['交期 (天)','5'],['备注','合成报价条件']]){
    await work.getByLabel('第 '+row.lineNo+' 行 '+label,{exact:true}).fill(value);
   }
  }
  await click('保存草稿');
  await work.getByText(/草稿已保存，仅本企业可见/).first().waitFor();
  const waiting=await (await page.request.get(url+'ie-srm-data?sourceId=synthetic-extra-8')).json();
  const own=waiting.publications[0].invitations.find(inv=>inv.company===name);
  assert.equal(own.prices.length,0);
  assert.equal(own.receipt,null);
  await page.bringToFront();
  await button(page,'SRM 收件').click();
  await dialog.getByRole('table',{name:'SRM 询价进度',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await progress(n);
  assert.ok(!(await matrix.innerText()).includes(name),'未提交的企业不可进入横向比价');
  const [headers]=await exportRows();
  assert.ok(!headers.some(label=>label.includes(name)),'草稿不可产生导出比价列');
  await work.bringToFront();
  await work.reload();
  await click('继续填写');
  await work.getByText('未完成',{exact:true}).first().waitFor();
  assert.equal(await work.locator('.srm-quote-head .srm-tag').innerText(),'未完成');
  const response=work.waitForResponse(r=>r.url()===url+'srm-submit'&&r.request().method()==='POST');
  await click('正式提交');
  await click('确认提交');
  const result=await response;
  assert.equal(result.status(),200);
  const {receipt}=await result.json();
  await work.getByText(receipt.receiptNo,{exact:true}).first().waitFor();
  assert.match(await work.locator('.srm-quote-head').innerText(),/已完成/);
  assert.doesNotMatch(await work.locator('.srm-shell').innerText(),/采购|中标|采纳|待确认/);
  assert.deepEqual(blocked,[]);
  await work.close();
  return receipt.receiptNo;
 }
 for(const [n,quote] of quotes.entries()){
  const supplier=await loginSupplier(n);
  try{quote.receiptNo=await submitOnline(supplier,n);}
  finally{await supplier.close();}
  await page.bringToFront();
  await progress(n+1);
  const table=page.getByRole('table',{name:'SRM 正式报价',exact:true});
  assert.ok((await table.innerText()).includes(String(quote.price)));
  const receiptButton=button(table,quote.receiptNo).first();
  assert.ok(await receiptButton.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
   el.getBoundingClientRect().right<=el.closest('td').getBoundingClientRect().right+1),'回执编号不可覆盖相邻供应商名称');
  await receiptButton.click();
  await dialog.getByText(new RegExp('合成报价员'+n)).waitFor();
  assert.equal(await button(dialog,'确认回填 IE 材料').count(),0);
  if(n===1)await capture(page,'desk-srm-receipt');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await progress(n+1);
 }
 const columns=await matrix.locator('thead th').allTextContents();
 const line=matrix.locator('tbody tr').filter({hasText:'合成材料甲'});
 const cells=line.locator('td');
 const vendorCell=name=>{
  const index=columns.findIndex(label=>label.includes(name));
  assert.ok(index>=0,'原比价表应保留 '+name+' 的列');
  return cells.nth(index);
 };
 assert.match(await vendorCell('合成配件乙厂').innerText(),/8\.0000/);
 for(const quote of quotes){
  const cell=vendorCell(quote.name);
  assert.ok((await cell.innerText()).includes(quote.net.toFixed(4)));
  assert.match(await cell.innerText(),/SRM/);
 }
 const [high,low,gap]=(await cells.allInnerTexts()).slice(-3);
 assert.ok(high.includes(quotes[0].name)&&high.includes('10.9254'));
 assert.ok(low.includes(quotes[1].name)&&low.includes('6.0000'));
 assert.equal(gap.trim(),'4.93');
 assert.doesNotMatch(await matrix.innerText(),/采购推荐/);
 await matrix.scrollIntoViewIfNeeded();
 await capture(page,'desk-srm-matrix');
 const [labels,...rows]=await exportRows();
 const row=rows.find(values=>values[labels.indexOf('物料名称')]==='合成材料甲');
 assert.ok(row,'比价导出缺少本次询价配件');
 const amount=label=>row[labels.indexOf(label)];
 for(const {name,price,net,tool,receiptNo} of quotes){
  const read=key=>row[labels.findIndex(label=>label.includes(name)&&label.endsWith(' '+key))];
  assert.equal(read('原价'),price);
  assert.equal(read('税别'),'含税 13%');
  assert.ok(Math.abs(read('未税价')-net)<1e-9);
  assert.equal(read('模具费'),tool);
  assert.equal(read('SRM 回执'),receiptNo);
 }
 assert.ok(amount('最高价供应商').includes(quotes[0].name));
 assert.ok(amount('最低价供应商').includes(quotes[1].name));
 assert.ok(Math.abs(amount('最高未税价')-quotes[0].net)<1e-9);
 assert.equal(amount('最低未税价'),6);
 assert.equal(amount('最高价模具费'),0);
 assert.equal(amount('最低价模具费'),130);
 assert.equal(amount('最高与最低差额 / 副'),4.93);
 await vendorCell(quotes[1].name).getByRole('button').first().click();
 await dialog.getByText(/合成报价员1/).waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 const after=await source();
 assert.equal(after.draft.version,before.draft.version);
 assert.deepEqual(after.input,before.input,'正式报价仅用于收件和比价，不能自动修改核价或采购 BOM');
 pass('按款询价逐家发布，草稿不参与比价，两家正式报价自动收件、横向比价并导出，核价与采购 BOM 保持不变');
}

export async function checkDeskRfq({page,button,pass,capture,loginSupplier}){
 const table=name=>page.getByRole('table',{name,exact:true});
 const dialog=page.getByRole('dialog');
 await page.getByLabel('自动保存',{exact:true}).uncheck();
 const submit=async label=>{
  const [response]=await Promise.all([
   page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/workspace/ie-quote-source-save'),
   button(dialog,label).click()
  ]);
  assert.equal(response.status(),200,'确认回价时应保存核价草稿');
  await dialog.waitFor({state:'hidden'});
  return response.json();
 };
 const download=async (scope,suffix)=>{
  const [file]=await Promise.all([page.waitForEvent('download'),scope.click()]);
  if(suffix)assert.ok(file.suggestedFilename().endsWith(suffix));
  return fs.readFile(await file.path());
 };
 const upload=async(name,buffer)=>{
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button(page,'上传供应商回价').click()]);
  await chooser.setFiles({name,buffer,mimeType:name.endsWith('.csv')?'text/csv':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 };
 await page.route(url=>url.pathname==='/api/workspace/ie-supplier-directory',async route=>{
  const response=await route.fetch(),body=await response.json();
  const names=[...new Set([...(body.names??[]),'合成配件甲厂','合成金蝶候选厂'])];
  await route.fulfill({response,json:{...body,names}});
 },{times:1});
 await button(page.locator('.desk-tabs'),'按款询价').click();
 await table('配件询价清单').waitFor();
 assert.equal(await table('配件询价清单').getByRole('checkbox',{checked:true}).count(),0);
 await button(page,'确认建议单位（1）').click();
 assert.equal(await table('配件询价清单').getByRole('checkbox',{checked:true}).count(),1);
 await button(page,'供应商清单').click();
 const suppliers=table('供应商清单');
 await dialog.getByLabel('搜索供应商清单').fill('金蝶候选');
 const candidate=suppliers.getByRole('row').filter({hasText:'合成金蝶候选厂'});
 await candidate.waitFor();
 assert.equal(await candidate.getByRole('button',{name:/编辑/}).count(),0);
 await button(candidate,'预填询价单').click();
 const nameA='合成配件甲厂',nameB='合成金蝶候选厂';
 const prefill=dialog.getByLabel('搜索供应商名称',{exact:true});
 const vendorBox=name=>dialog.getByRole('checkbox',{name,exact:true});
 const chosen=dialog.getByLabel('已选供应商',{exact:true});
 await vendorBox(nameB).waitFor();
 assert.ok(await vendorBox(nameB).isChecked());
 await button(dialog,'取消').click();
 await button(page,'下载询价单').click();
 const blankInquiry=XLSX.read(await download(button(dialog,'下载通用询价单'),'.xlsx'),{type:'buffer'});
 assert.equal(blankInquiry.Sheets['配件询价单'].B4?.v??'','','通用表应支持自行填写供应商名称');
 await button(page,'下载询价单').click();
 await prefill.fill('配件 甲厂');
 await vendorBox(nameA).waitFor();
 assert.equal(await vendorBox(nameA).count(),1);
 await vendorBox(nameA).press('Space');
 await prefill.fill('无匹配供方001');
 await dialog.getByText(/没有匹配的供应商/).waitFor();
 assert.ok((await chosen.innerText()).includes(nameA));
 await prefill.fill('金蝶候选');
 const selectResults=vendorBox('全选筛选结果');
 await selectResults.check();
 assert.ok(await vendorBox(nameB).isChecked());
 await selectResults.uncheck();
 assert.ok((await chosen.innerText()).includes(nameA));
 await selectResults.check();
 await prefill.clear();
 for(const name of [nameA,nameB]){
  assert.ok(await vendorBox(name).isChecked());
  assert.ok((await chosen.innerText()).includes(name));
 }
 await capture(page,'desk-rfq-download');
 const archive=unzipSync(await download(button(dialog,'下载 ZIP'),'.zip'));
 const logo=await fs.readFile('public/brand/doon-eyewear-manufacturing.jpg');
 assert.equal(Object.keys(archive).length,2);
 const [a,b]=[nameA,nameB].map(name=>{
  const file=Object.keys(archive).find(f=>f.includes(name)&&f.endsWith('.xlsx'));
  assert.ok(file&&!/[\\/]/.test(file),'每家供应商独立下载一份具名 Excel');
  return readInquiry(archive[file],name,logo);
 });
 assert.deepEqual(a.normalized,b.normalized,'两家供应商的询价单应仅有供应商名称不同');
 await button(page,'下载询价单').click();
 await vendorBox(nameA).check();
 const {book,sheet,origin}=readInquiry(await download(button(dialog,'下载 Excel'),'.xlsx'),nameA,logo);
 pass('供应商库按名称预填、跨搜索多选、批量 ZIP 和单家 Excel，内嵌中台 LOGO，无询价行号及供应商编码');
 await upload('invalid.csv',Buffer.from('款号,名称,单价\nOTHER,配件,1'));
 await dialog.getByText(/款号与本款不同/).waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 XLSX.utils.sheet_add_aoa(sheet,[[11.3,'是',0,'合成回价']],{origin});
 const original=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
 await upload('synthetic-rfq.xlsx',original);
 await dialog.getByText('核对供应商回价',{exact:true}).waitFor();
 assert.equal(await dialog.getByLabel('供应商名称',{exact:true}).inputValue(),nameA);
 const verify=dialog.getByRole('checkbox',{name:/已核实本次回价/});
 if(await verify.count())await verify.check();
 await dialog.getByText('11.3000',{exact:true}).waitFor();
 await dialog.getByText('10.0000',{exact:true}).waitFor();
 await dialog.getByText('0.00',{exact:true}).waitFor();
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
 const supplierName=dialog.getByLabel('供应商名称',{exact:true});
 await supplierName.fill('合成清单外新厂');
 await dialog.getByLabel('单价 1',{exact:true}).fill('8');
 assert.equal(await supplierName.inputValue(),'合成清单外新厂');
 await supplierName.fill('合成配件乙厂');
 await dialog.getByLabel('整表税别',{exact:true}).selectOption('0');
 await sibling.waitFor();
 assert.equal(await sibling.isChecked(),false);
 const second=await submit('确认回填 IE 材料');
 assert.equal(second.input.rfq.sheets.length,2);
 assert.equal(second.input.materialEdits.find(m=>m.id==='m1').basePrice,10);
 const matrix=table('供应商横向比价');
 await matrix.waitFor();await matrix.scrollIntoViewIfNeeded();
 assert.match(await matrix.innerText(),/8\.0000\b/);
 assert.match(await matrix.innerText(),/10\.0000\b/);
 await capture(page,'desk-rfq');
 const exported=XLSX.read(await download(button(page,'导出比价表')),{type:'buffer'});
 assert.equal(exported.SheetNames[0],'配件横向比价');
 await button(page.locator('.desk-tabs'),'BOM 材料').click();
 await button(page.locator('.desk-bom-nav'),'采购 BOM').click();
 const purchase=table('外购配件明细');
 const vendor=purchase.getByRole('combobox',{name:/采购供应商$/}).first();
 await vendor.waitFor();
 assert.match(await vendor.inputValue(),/自动取低.*合成配件乙厂/);
 await vendor.fill('件甲');
 await page.getByRole('option',{name:/SYN-V0.*合成配件甲厂/}).click();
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
 await checkOnline({page,button,pass,capture,loginSupplier,download});
 const nav=page.locator('.desk-nav');
 await button(nav,'报价台账').click();
 await table('报价台账').waitFor();
 assert.equal(await button(table('报价台账'),'删除').count(),0,'未获删除权限时不得显示台账删除按钮');
 const client=page.getByRole('combobox',{name:'按客户筛选台账'});
 await client.fill('光学 syn-01');
 await page.getByRole('option',{name:/SYN-01.*光学/}).click();
 assert.match(await client.inputValue(),/光学/);
 await client.fill('全部');
 await page.getByRole('option',{name:'全部客户',exact:true}).click();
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
 await dialog.getByLabel('搜索供应商清单').fill('配件甲');
 await suppliers.getByText('合成配件甲厂',{exact:true}).waitFor();
 assert.equal(await suppliers.getByRole('columnheader').count(),2);
 assert.doesNotMatch(await suppliers.innerText(),/SYN-V0|供应商编号|税别|合成配件乙厂/);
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
