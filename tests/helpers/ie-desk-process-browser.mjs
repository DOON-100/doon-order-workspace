import assert from 'node:assert/strict';

export async function checkDeskProcess({page,button,pass,capture}){
 const grid=page.locator('.desk-process');
 const go=tab=>button(page.locator('.desk-tabs'),tab).click();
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
 await page.getByLabel('生产工艺及难点说明',{exact:true}).fill('核对左右对称与安装精度');
 await grid.getByText('¥7.53',{exact:true}).first().waitFor();
 await page.getByLabel('人工费 / 副',{exact:true}).fill('9');
 await fill('quantity','3');
 await grid.getByText(/已手动核定.*9\.00/).waitFor();
 await button(grid,'按明细合计').click();
 await grid.getByText('¥11.30',{exact:true}).first().waitFor();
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
 assert.equal(stored.input.processes.labor.rows[0].quantity,3);
 assert.equal(stored.trial.amounts.plating,2.246);
 assert.equal(stored.initial.input.fees.labor,3);
 await go('直接人工');
 assert.equal(await grid.locator('td[data-field="quantity"] input').first().inputValue(),'3');
 assert.equal(await page.getByLabel('生产工艺及难点说明',{exact:true}).inputValue(),'核对左右对称与安装精度');
 pass('工序明细从空态新增，难度与次数联动，手动合计可切回自动，四类明细保存核对通过。');
 await button(grid,'新增难度系数').click();
 const form=page.getByRole('dialog');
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
}
