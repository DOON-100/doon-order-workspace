import assert from 'node:assert/strict';

export async function checkDeskProcess({page,button,pass,capture}){
 const grid=page.locator('.desk-process');
 const form=page.getByRole('dialog');
 const go=async tab=>{
  await button(page.locator('.desk-tabs'),tab).click();
  if(['外发工序','固定成本','电镀'].includes(tab)){
   assert.equal(await page.getByRole('button',{name:/^(存为模板|模板库)$/}).count(),0,tab+'不应提供直接人工模板');
  }
 };
 await page.getByLabel('自动保存',{exact:true}).uncheck();
 async function fill(key,value){
  const cell=grid.locator('td[data-field="'+key+'"]').first();
  const picker=cell.getByRole('combobox');
  if(await picker.count()){
   const query=key==='factor'?'自定义':'手动录入';
   await picker.fill(query);
   await page.getByRole('option',{name:new RegExp(query)}).click();
  }
  await cell.locator('input').first().fill(value);
 }
 const save=async()=>{
  const [response]=await Promise.all([
   page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/workspace/ie-quote-source-save'),
   button(page.locator('.desk-feedback'),'保存核价草稿').click()
  ]);
  assert.equal(response.status(),200);
  await page.locator('.desk-feedback').waitFor({state:'hidden'});
  return response.json();
 };
 await go('直接人工');
 await button(grid,'选择工序').first().click();
 await page.getByRole('dialog').waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('dialog').waitFor({state:'hidden'});
 await button(grid,'新增一行').press('Enter');
 await fill('name','合成装配');
 await fill('remark','按左右两次装配');
 await fill('price','2.51');
 await fill('factor','1.5');
 await fill('quantity','2');
 const description=page.getByLabel('生产工艺及难点说明',{exact:true});
 await description.fill('核对左右对称与安装精度');
 await grid.getByText('¥7.53',{exact:true}).first().waitFor();
 const templateName='合成左右装配模板';
 await button(page,'存为模板').click();
 await form.getByLabel('模板名称',{exact:true}).fill(templateName);
 const [savedTemplate]=await Promise.all([
  page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/workspace/ie-process-settings-save'),
  button(form,'保存模板').click()
 ]);
 assert.ok(savedTemplate.ok());
 await form.waitFor({state:'hidden'});
 await page.getByLabel('人工费 / 副',{exact:true}).fill('9');
 await fill('quantity','3');
 await grid.getByText(/已手动核定.*9\.00/).waitFor();
 await description.fill('临时工艺说明');
 await fill('remark','临时备注');
 const preview=async()=>{
  await button(page,'模板库').click();
  const match=button(form,templateName),search=form.getByLabel('搜索模板',{exact:true});
  await match.waitFor();
  await search.fill('无此合成模板');
  await match.waitFor({state:'hidden'});
  await search.fill('左右装配');
  await match.click();
  await form.getByText('合成装配',{exact:true}).waitFor();
 };
 await preview();
 await capture(page,'desk-labor-templates');
 await button(form,'取消').click();
 await form.waitFor({state:'hidden'});
 assert.equal(await description.inputValue(),'临时工艺说明');
 assert.equal(await grid.locator('td[data-field="remark"] input').first().inputValue(),'临时备注');
 await grid.getByText(/已手动核定.*9\.00/).waitFor();
 await button(grid,'按明细合计').click();
 await grid.getByText('¥11.30',{exact:true}).first().waitFor();
 await page.getByLabel('人工费 / 副',{exact:true}).fill('9');
 await button(grid,'新增一行').click();
 assert.equal(await grid.locator('td[data-field="quantity"]').count(),2);
 await preview();
 await button(form,'确认载入').click();
 await form.waitFor({state:'hidden'});
 await grid.getByText(/按明细计入.*7\.53/).waitFor();
 assert.equal(await grid.locator('td[data-field="quantity"]').count(),1);
 assert.equal(await grid.locator('td[data-field="quantity"] input').inputValue(),'2');
 assert.equal(await grid.locator('td[data-field="remark"] input').inputValue(),'按左右两次装配');
 assert.equal(await description.inputValue(),'核对左右对称与安装精度');
 await fill('quantity','3');
 await grid.getByText(/按明细计入.*11\.30/).waitFor();
 await page.locator('.desk-feedback button.primary:enabled').waitFor();
 await page.locator('.desk-tabs').evaluate(node=>node.scrollIntoView({block:'start'}));
 await capture(page,'desk-process');
 await go('外发工序');
 await button(grid,'新增一行').click();
 await fill('name','合成外发');
 await fill('price','0.7');
 await fill('quantity','2');
 await go('固定成本');
 await button(grid,'添加项目').first().click();
 await fill('name','合成固定项');
 await fill('price','1.05');
 await go('电镀');
 await button(grid,'新增一行').click();
 assert.equal(await grid.getByLabel('报价单位，第 1 行',{exact:true}).inputValue(),'副');
 assert.equal(await grid.getByLabel('用量 / 副，第 1 行',{exact:true}).inputValue(),'1');
 await fill('name','合成镜圈');
 await fill('quantity','2');
 await fill('price','1.123');
 const byParts=button(grid,'按部位明细合计');
 if(await byParts.count())await byParts.click();
 await page.locator('summary').filter({hasText:'电镀设置'}).click();
 const basis=page.getByLabel('首镀原价来源',{exact:true});
 await basis.selectOption('none');
 await grid.waitFor({state:'hidden'});
 await page.getByText(/已选无需电镀/).waitFor();
 await basis.selectOption('manual');
 assert.equal(await page.getByLabel('核定完整成本 / 副',{exact:true}).inputValue(),'3');
 await basis.selectOption('detail');
 await grid.locator('td[data-field="amount"]').getByText('¥2.25',{exact:true}).first().waitFor();
 const stored=await save();
 assert.equal(stored.input.fees.labor,11.3);
 assert.equal(stored.input.fees.outsourcing,1.4);
 assert.equal(stored.input.fees.fixed,1.05);
 assert.equal(stored.input.fees.plating,2.246);
 const [labor]=stored.input.processes.labor.rows;
 assert.deepEqual([labor.name,labor.price,labor.factor,labor.quantity,labor.remark],['合成装配',2.51,1.5,3,'按左右两次装配']);
 pass('直接人工模板可命名保存、检索预览、取消或整表载入，载入后恢复工艺说明和备注，按明细重新计价并可继续修改。');
 assert.equal(stored.trial.amounts.plating,2.246);
 assert.equal(stored.initial.input.fees.labor,3);
 await go('直接人工');
 assert.equal(await grid.locator('td[data-field="quantity"] input').first().inputValue(),'3');
 assert.equal(await page.getByLabel('生产工艺及难点说明',{exact:true}).inputValue(),'核对左右对称与安装精度');
 pass('工序明细从空态新增，难度与次数联动，手动合计可切回自动，四类明细保存核对通过。');
 await button(grid,'新增难度系数').click();
 await form.getByLabel('编号',{exact:true}).fill('SYN-G');
 await form.getByLabel('难度等级',{exact:true}).fill('测试难度');
 await form.getByLabel('难度系数',{exact:true}).fill('1.75');
 await button(form,'保存到清单').click();
 await form.waitFor({state:'hidden'});
 await button(grid,'选择难度系数，第 1 行').click();
 await form.getByRole('button',{name:/测试难度/}).click();
 await grid.getByText('¥13.18',{exact:true}).first().waitFor();
 const grade=grid.locator('td[data-field="factor"]').first().getByRole('combobox');
 await grade.fill('syn 难度');
 await page.getByRole('option',{name:/SYN-G.*测试难度/}).waitFor();
 await grade.press('Escape');
 assert.match(await grade.inputValue(),/测试难度/);
 await go('电镀');
 await page.locator('summary').filter({hasText:'电镀设置'}).click();
 page.once('dialog',dialog=>dialog.accept());
 await page.getByLabel('返电模型',{exact:true}).selectOption('repeat');
 await page.getByLabel('一次合格率（%）',{exact:true}).fill('80');
 await page.getByLabel('打磨 / 次',{exact:true}).fill('2');
 await page.getByLabel('滚桶 / 次',{exact:true}).fill('1');
 await page.getByLabel('单报毛利率 %',{exact:true}).fill('25');
 await page.getByText('两种模型对比',{exact:true}).waitFor();
 await page.locator('summary').filter({hasText:'复核与单独报价'}).click();
 await button(page,'采用原表来源').click();
 await page.getByLabel('审批单价 · 元 / 副',{exact:true}).fill('10');
 assert.equal(await button(page,'预览电镀单独报价').isDisabled(),true);
 const expanded=await save();
 assert.equal(expanded.input.plating.rework,5.246);
 assert.equal(expanded.input.plating.plan.margin,25);
 assert.equal(expanded.input.plating.plan.price,10);
 assert.ok(Math.abs(expanded.trial.amounts.plating-3.5575)<1e-8);
 pass('难度档位保存后可选，电镀分项返工、合格率和单报毛利率保存回读，未审批不能预览单报。');
 await grid.getByRole('button',{name:/^清单管理/}).click();
 await form.getByLabel('导入清单',{exact:true}).setInputFiles({
  name:'synthetic-plate.csv',mimeType:'text/csv',
  buffer:Buffer.from('颜色编号,中文描述字段,英文描述字段\nSYN-PL-1,合成甲,One\nSYN-PL-2,合成乙,Two\nSYN-PL-3,合成丙,Three')
 });
 await button(form,'确认保存 3 项').click();
 await form.waitFor({state:'hidden'});
 const vendorA='合成精密电镀表面处理有限公司甲厂',vendorB='合成精密电镀表面处理有限公司乙厂';
 await button(grid,'电镀供应商报价库').click();
 await button(form,'导入或维护清单').click();
 await button(form,'新增电镀供应商报价').click();
 const bookUnit=form.getByRole('combobox',{name:'报价单位',exact:true});
 assert.equal(await bookUnit.inputValue(),'副');
 await button(form,'展开报价单位选项').click();
 await page.getByRole('option',{name:'对',exact:true}).click();
 assert.equal(await bookUnit.inputValue(),'对');
 await button(form,'返回清单').click();
 await form.getByLabel('导入清单',{exact:true}).setInputFiles({
  name:'synthetic-plating-rates.csv',mimeType:'text/csv',
  buffer:Buffer.from([
   '供应商,颜色 / 工艺要求,适用部位,报价单位,原单价,税别',
   vendorA+',合成亮金,合成甲,副,1.25,未税',
   vendorA+',合成哑金,合成甲,副,2.25,未税',
   vendorB+',合成银,合成乙,副,3.25,未税'
  ].join('\n'))
 });
 await button(form,'确认保存 3 项').click();
 await form.waitFor({state:'hidden'});
 await button(grid,'从颜色编号添加电镀部位').click();
 const search=form.getByLabel('搜索清单',{exact:true});
 const all=form.getByRole('checkbox',{name:'全选筛选结果'});
 const color=n=>form.getByRole('checkbox',{name:new RegExp('SYN-PL-'+n)});
 await search.fill('syn-pl 丙');
 await color(3).press('Space');
 await search.fill('SYN-PL');
 assert.equal(await all.evaluate(el=>el.indeterminate),true);
 await all.check();
 await search.fill('合成甲');
 await all.uncheck();
 await search.fill('SYN-PL');
 assert.equal(await color(1).isChecked(),false);
 assert.equal(await color(2).isChecked(),true);
 assert.equal(await color(3).isChecked(),true);
 await button(form,'加入报价 · 2').click();
 await form.waitFor({state:'hidden'});
 const codes=grid.locator('td[data-field="colorCode"] input');
 assert.deepEqual(await codes.evaluateAll(nodes=>nodes.map(n=>n.value)),['','SYN-PL-3','SYN-PL-2']);
 await button(grid,'选择颜色编号，第 2 行').click();
 await form.waitFor();
 assert.equal(await form.getByRole('checkbox').count(),0);
 await form.getByRole('button',{name:/SYN-PL-1/}).click();
 assert.deepEqual(await codes.evaluateAll(nodes=>nodes.map(n=>n.value)),['','SYN-PL-1','SYN-PL-2']);
 for(const name of ['电镀供应商报价库','历史单价']){
  await button(grid,name).click();
  await all.waitFor();
  await button(form,'取消').click();
  await form.waitFor({state:'hidden'});
 }
 pass('颜色编号支持键盘勾选、筛选全选及跨筛选保留，按勾选顺序加入电镀明细，单行替换保持单选。');
 const chooseVendor=button(grid,'选择供应商，第 2 行');
 await chooseVendor.click();
 await form.getByRole('button',{name:/合成哑金/}).click();
 await form.waitFor({state:'hidden'});
 const vendors=grid.locator('td[data-field="vendor"] input');
 const plateField=(label,row)=>grid.getByLabel(label+'，第 '+row+' 行',{exact:true});
 const checkPlateAmount=async(row,quantity,amount)=>{
  assert.equal(await plateField('用量 / 副',row).inputValue(),String(quantity));
  assert.equal(await grid.locator('td[data-field="amount"] b').nth(row-1).innerText(),'¥'+amount.toFixed(2));
 };
 assert.equal(await vendors.nth(1).inputValue(),vendorA);
 await checkPlateAmount(2,1,2.25);
 const current=grid.getByLabel('当前供应商，第 2 行',{exact:true});
 await current.waitFor();
 assert.ok((await current.innerText()).includes(vendorA));
 await current.scrollIntoViewIfNeeded();
 const bounds=await current.boundingBox();
 assert.ok(bounds.width>=180&&bounds.height<=90,'供应商全名应横向显示，避免被挤成竖排文字');
 await capture(page,'desk-plating-current');
 await chooseVendor.click();
 assert.ok((await form.getByLabel('本行供应商',{exact:true}).innerText()).includes(vendorA));
 const active=form.getByRole('button',{pressed:true});
 assert.equal(await active.count(),1);
 assert.match(await active.innerText(),/合成哑金/);
 await capture(page,'desk-plating-selected');
 await button(form,'取消').click();
 await form.waitFor({state:'hidden'});
 await button(grid,'电镀供应商报价库').click();
 await search.fill('甲厂 亮金');
 await form.getByRole('checkbox',{name:/合成亮金/}).check();
 await search.fill('乙厂');
 await form.getByRole('checkbox',{name:/合成银/}).check();
 const selected=form.getByRole('group',{name:'已选电镀报价'});
 await selected.waitFor();
 const names=await selected.innerText();
 assert.ok(names.includes(vendorA)&&names.includes(vendorB));
 await capture(page,'desk-plating-suppliers');
 await button(form,'加入报价 · 2').click();
 await form.waitFor({state:'hidden'});
 assert.deepEqual(await vendors.evaluateAll(nodes=>nodes.slice(3).map(node=>node.value)),[vendorA,vendorB]);
 await checkPlateAmount(4,1,1.25);
 await checkPlateAmount(5,1,3.25);
 const summary=page.getByLabel('明细供应商',{exact:true});
 if(!await summary.isVisible())await page.locator('summary').filter({hasText:'复核与单独报价'}).click();
 await summary.waitFor();
 assert.equal(await summary.innerText(),vendorA+'、'+vendorB);
 pass('电镀明细显示供应商全名，重开时仅标记当前工艺报价，跨筛选多选保留已选厂商并按顺序带入。');
 await plateField('用量 / 副',2).fill('2');
 await checkPlateAmount(2,2,4.5);
 await plateField('电镀条件',4).fill('甲厂特殊加价');
 assert.equal(Number(await plateField('加价率 %',4).inputValue()),0);
 await grid.getByText('默认 0%，可修改').waitFor();
 await checkPlateAmount(4,1,1.25);
 await plateField('加价率 %',4).fill('20');
 await checkPlateAmount(4,1,1.5);
 await button(grid,'选择供应商，第 4 行').click();
 page.once('dialog',dialog=>dialog.accept());
 await form.getByRole('button',{name:/合成银/}).click();
 await form.waitFor({state:'hidden'});
 assert.equal(await vendors.nth(3).inputValue(),vendorB);
 assert.equal(await plateField('电镀条件',4).inputValue(),'');
 assert.equal(await plateField('加价率 %',4).count(),0);
 await checkPlateAmount(4,1,3.25);
 await button(grid,'展开报价单位，第 1 行选项').click();
 await page.getByRole('option',{name:'支',exact:true}).click();
 assert.equal(await plateField('报价单位',1).inputValue(),'支');
 await checkPlateAmount(1,2,2.25);
 await plateField('报价单位',1).fill('');
 await plateField('报价单位',1).press('Escape');
 await button(grid,'补齐电镀空项').click();
 assert.equal(await plateField('报价单位',1).inputValue(),'副');
 await checkPlateAmount(1,1,1.12);
 await checkPlateAmount(2,2,4.5);
 await button(grid,'选择供应商，第 3 行').click();
 await form.getByRole('button',{name:/合成银/}).click();
 await form.waitFor({state:'hidden'});
 const run=page.getByRole('heading',{name:'电镀返电测算'}).locator('../..');
 const estimate=run.locator('.desk-stats strong').first();
 const cost=run.locator('.desk-stats strong').nth(2);
 const counted=run.getByText(/^当前计入/);
 const checkCounted=async value=>{
  const text='¥'+value.toFixed(2);
  await counted.filter({hasText:text}).waitFor();
  assert.equal(await cost.innerText(),text);
 };
 assert.equal(await button(page,'采用测算成本').count(),0);
 await plateField('电镀条件',4).fill('合成附加条件');
 await checkPlateAmount(4,1,3.25);
 await checkCounted(19.97);
 await plateField('加价率 %',4).fill('20');
 await checkCounted(20.78);
 await plateField('加价率 %',4).fill('');
 await page.getByText(/1 行未含加价/).waitFor();
 await estimate.scrollIntoViewIfNeeded();
 assert.match(await estimate.innerText(),/15\.37/);
 assert.equal(await cost.innerText(),'¥19.97');
 assert.doesNotMatch(await counted.innerText(),/19\.97/,'缺少加价率时预估成本不能计入报价');
 await capture(page,'desk-plating-preview');
 await button(grid,'补齐电镀空项').click();
 await checkPlateAmount(4,1,3.25);
 await checkCounted(19.97);
 await run.getByLabel('电镀一次合格率',{exact:true}).fill('60');
 await checkCounted(27.62);
 await run.getByLabel('返电方式',{exact:true}).selectOption('once');
 await checkCounted(22.72);
 await estimate.scrollIntoViewIfNeeded();
 await capture(page,'desk-plating-amount');
 await plateField('电镀条件',4).fill('');
 await checkCounted(22.72);
 const priced=await save();
 assert.equal(priced.input.processes.plating.manual,false);
 assert.equal(priced.input.fees.plating,15.373);
 assert.equal(priced.input.plating.mode,'once');
 assert.equal(priced.input.plating.yieldPercent,60);
 assert.equal(priced.input.plating.rework,18.373);
 assert.ok(Math.abs(priced.trial.amounts.plating-22.7222)<1e-8);
 await checkCounted(22.72);
 pass('电镀明细、合格率和返电方式修改后自动计入本色，漏填加价率时只预估，补齐后恢复，保存回读与测算一致。');
 const plateRows=priced.input.processes.plating.rows;
 assert.deepEqual(plateRows.slice(1).map(row=>[row.vendor,row.quantity,row.price]),[
  [vendorA,2,2.25],[vendorB,1,3.25],[vendorB,1,3.25],[vendorB,1,3.25]
 ]);
 assert.ok(!plateRows[3].condition&&plateRows[3].surchargePercent==null);
 await checkPlateAmount(2,2,4.5);
 pass('按副计价的电镀报价单选和多选均自动带入用量 1 并即时计价，手改用量保存后保留，换厂清除旧条件及加价。');
 await go('直接人工');
 await checkLaborPicker({page,grid,form,button,save});
 pass('直接人工按工序、单价和难度组合筛选，跨页全选受行数限制，已选工序和明细均支持拖动与键盘调序，保存后顺序、行标识和金额正确，单行替换仅改目标行。');
}

async function checkLaborPicker({page,grid,form,button,save}){
 const handle=(scope,n)=>scope.getByRole('button',{name:'调整工序顺序，第 '+n+' 行',exact:true});
 async function drag(scope,from,to){
  const source=handle(scope,from),target=handle(scope,to);
  await target.scrollIntoViewIfNeeded();
  await source.hover();
  const box=await target.boundingBox();
  assert.ok(box);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:8});
  await page.mouse.up();
 }
 const before=await grid.locator('td[data-field="quantity"]').count();
 await grid.getByRole('button',{name:/^清单管理/}).click();
 await form.getByLabel('导入清单',{exact:true}).setInputFiles({
  name:'synthetic-labor.csv',mimeType:'text/csv',
  buffer:Buffer.from([
   '工序名称,基准人工,难度系数,工艺说明',
   '合成批选甲,1.234567,1.5,焊接','合成批选乙,10,1.5,装配','合成批选丙,0,1,校正','合成批选丁,2.2,2,打磨',
   ...Array.from({length:497},(_,i)=>'合成分页'+i+',0.2,1,校正')
  ].join('\n'))
 });
 await button(form,'确认保存 501 项').click();
 await form.waitFor({state:'hidden'});
 await button(grid,'选择工序').first().click();
 const search=form.getByLabel('搜索清单',{exact:true});
 const all=form.getByRole('checkbox',{name:'全选筛选结果'});
 const check=name=>form.getByRole('checkbox',{name:'选择工序 '+name,exact:true});
 await search.fill('合成');
 await all.check();
 await form.getByRole('alert').filter({hasText:'单类工序最多 500 行'}).waitFor();
 assert(await form.getByRole('button',{name:/^加入报价/}).isDisabled());
 await button(form,'下一页').click();
 assert.equal(await form.locator('td input[type=checkbox]:checked').count(),20);
 await button(form,'清空已选').click();
 await search.fill('合成批选丙');
 await check('合成批选丙').press('Space');
 assert.equal(await handle(form,1).count(),0);
 await search.fill('');
 async function filter(column,kind,operator,value){
  const title='筛选'+column;
  await button(form,title).click();
  const menu=page.getByRole('dialog',{name:title,exact:true});
  await button(menu,'按条件筛选').click();
  await menu.getByLabel(title+'字段类型',{exact:true}).selectOption(kind);
  await menu.getByLabel(title+'条件',{exact:true}).selectOption(operator);
  await menu.getByLabel(title+'起始值',{exact:true}).fill(value);
  await button(menu,'确定').click();
  await menu.waitFor({state:'hidden'});
 }
 await filter('工序名称','text','contains','合成批选');
 await filter('单价（元）','number','gte','1.234567');
 await filter('难度系数','number','equals','1.5');
 await button(form,'筛选单价（元）').click();
 await page.getByRole('dialog',{name:'筛选单价（元）'}).getByRole('button',{name:/^降序/}).click();
 await form.getByText('全选筛选结果（0 / 2）',{exact:true}).waitFor();
 await all.check();
 await all.uncheck();
 await button(form,'加入报价 · 1').waitFor();
 await all.check();
 await button(form,'清除全部筛选').click();
 await search.fill('合成批选丙');
 assert(await check('合成批选丙').isChecked());
 const picked=form.getByRole('group',{name:'已选工序',exact:true});
 const order=async()=> (await picked.innerText()).match(/合成批选[甲乙丙]/g);
 assert.deepEqual(await order(),['合成批选丙','合成批选乙','合成批选甲']);
 await drag(picked,1,2);
 assert.deepEqual(await order(),['合成批选乙','合成批选丙','合成批选甲']);
 await handle(picked,3).press('ArrowUp');
 assert.deepEqual(await order(),['合成批选乙','合成批选甲','合成批选丙']);
 await button(form,'加入报价 · 3').click();
 await form.waitFor({state:'hidden'});
 const added=(await save()).input,rows=added.processes.labor.rows;
 assert.equal(rows.length,before+3);
 assert.deepEqual(rows.slice(before).map(r=>[r.name,r.price,r.factor,r.remark,r.quantity]),[
  ['合成批选乙',10,1.5,'装配',1],['合成批选甲',1.234567,1.5,'焊接',1],['合成批选丙',0,1,'校正',1]
 ]);
 await drag(grid,before+1,before+2);
 const moved=(await save()).input;
 const expected=[...rows.slice(0,before),rows[before+1],rows[before],rows[before+2]];
 assert.deepEqual(moved.processes.labor,{...added.processes.labor,rows:expected});
 assert.equal(moved.fees.labor,added.fees.labor);
 await handle(grid,before+1).press('ArrowDown');
 assert.equal(await grid.locator('td[data-field="remark"] input').nth(before).inputValue(),'装配');
 await button(grid,'选择工序 / 工艺路线，第 '+(before+1)+' 行').click();
 await search.fill('合成批选丁');
 assert.equal(await all.count(),0);
 await button(form,'合成批选丁').click();
 await form.waitFor({state:'hidden'});
 const replaced=(await save()).input.processes.labor.rows;
 assert.equal(replaced.length,rows.length);
 assert.equal(replaced[before].name,'合成批选丁');
 assert.equal(replaced[before].id,rows[before].id);
 assert.deepEqual(replaced.slice(before+1),rows.slice(before+1));
}
