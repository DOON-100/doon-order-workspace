import assert from 'node:assert/strict';

const whole='复制整表到其他配色',one='复制选中行到其他配色';

export async function checkSingleColorSync({desk,tabs,button}){
 for(const title of ['BOM 材料','直接人工','外发工序','固定成本','电镀']){
  await button(tabs,title).click();
  const sync=button(desk,whole);
  await sync.waitFor();
  assert(await sync.isDisabled(),title+' 没有目标配色时不可复制');
 }
 await button(tabs,'核价总览').click();
 console.log('PASS 单色款五个子表都显示复制入口，未新增其他配色前不可执行');
}

export async function checkDeskTableSync({context,origin,desk,tabs,source,colors,button,field,result}){
 const [from,...copies]=colors.ids,others=[source.id,...copies];
 const read=async id=>{
  const response=await context.request.get(origin+'/api/workspace/ie-quote-sources?id='+encodeURIComponent(id));
  assert.equal(response.status(),200);
  return response.json();
 };
 const undo=button(desk,'撤销复制');
 const change=async(action,reverse=false)=>{
  const receipt=await result('ie-desk-manage',action);
  assert.deepEqual(new Set(receipt.ids),new Set(others));
  assert.equal(receipt.changed,3);
  if(!reverse)assert(receipt.undoId);
  await undo.waitFor({state:reverse?'hidden':'visible'});
 };
 const checkTargets=async(material,fixed=2)=>{
  for(const id of others){
   const {input,trial}=await read(id);
   assert.equal(input.marginPercent,27);
   assert.equal(trial.amounts.material,material);
   assert.equal(input.fees.fixed,fixed);
   assert.equal(input.fees.labor,3);
   if(fixed!==2)assert.deepEqual(input.processes.fixed.rows.map(row=>row.name),['合成间接费用乙']);
  }
 };
 const reverse=async()=>{
  await change(()=>undo.press('Enter'),true);
  await checkTargets(10);
 };
 await checkTargets(10);
 await button(tabs,'BOM 材料').click();
 const bom=desk.locator('.desk-inquiry-table');
 const usage=i=>field(bom,'用量 / 副，第 '+i+' 行');
 for(const i of [1,2]){
  await usage(i).fill(String(i+1));
  await usage(i).press('Enter');
 }
 const first=field(bom,'复制第 1 行'),all=field(bom,'全选筛选结果用于复制');
 const copyButton=bom.getByRole('button',{name:/^复制(整表|选中行)到其他配色$/});
 assert.equal(await copyButton.count(),1);
 await first.press('Space');
 assert.equal(await copyButton.count(),1);
 assert.equal(await button(bom,whole).count(),0);
 assert(await first.isChecked());
 assert(await all.evaluate(node=>node.indeterminate));
 await change(()=>button(bom,one).press('Enter'));
 assert.equal((await read(from)).trial.amounts.material,24);
 await checkTargets(16);
 await reverse();
 await all.check();
 await bom.getByText('已选 2 行',{exact:true}).waitFor();
 assert.equal(await copyButton.count(),1);
 assert.equal(await button(bom,one).count(),0);
 await change(()=>button(bom,whole).click());
 await checkTargets(24);
 await reverse();
 await button(bom,'清空勾选').click();
 assert(!await first.isChecked());
 await change(()=>button(bom,whole).click());
 await checkTargets(24);
 const again=await result('ie-desk-manage',()=>button(bom,whole).click());
 assert.equal(again.changed,0);
 await reverse();
 assert.equal((await read(from)).trial.amounts.material,24);
 console.log('PASS BOM 键盘勾选只复制一行，全选和清空勾选都复制整表，重复点击不重写，撤销恢复三色且来源保留修改');

 await button(tabs,'固定成本').click();
 const grid=desk.locator('.desk-process');
 for(const [i,name,amount] of [[1,'甲',1.5],[2,'乙',2.6]]){
  await button(grid,'添加项目').first().click();
  await field(grid,'费用项目，第 '+i+' 行').fill('合成间接费用'+name);
  await field(grid,'金额 / 副，第 '+i+' 行').fill(String(amount));
 }
 await field(grid,'复制第 2 行').check();
 await change(()=>button(grid,one).click());
 await checkTargets(10,2.6);
 await reverse();
 await field(grid,'复制第 2 行').check();
 await button(grid,'删除固定成本，第 2 行').click();
 assert(await button(grid,one).isDisabled());
 await button(grid,'清空勾选').click();
 await button(grid,whole).waitFor();
 await result('ie-quote-source-save',()=>button(desk.locator('.desk-team'),'保存核价草稿').click());
 await button(desk,'已保存').waitFor();
 await button(tabs,'核价总览').click();
 console.log('PASS 工序表只补选中项目，撤销恢复目标原金额，删除已勾选行不会退化为整表复制');

 await button(tabs,'BOM 材料').click();
 await change(()=>button(bom,whole).click());
 await checkTargets(24);
 const changeUsage=async(color,id,n,expected)=>{
  await button(desk.locator('.desk-colors'),color).click();
  await desk.locator('.desk-colors [aria-pressed="true"]').filter({hasText:color}).waitFor();
  assert.equal(await usage(1).inputValue(),'2');
  await usage(1).fill(String(n));
  await usage(1).press('Enter');
  const saved=await result('ie-quote-source-save',()=>button(desk.locator('.desk-team'),'保存核价草稿').click());
  assert.equal(saved.source.id,id);
  assert.equal(saved.trial.amounts.material,expected);
  await button(desk,'已保存').waitFor();
 };
 await changeUsage('C01',source.id,4,36);
 assert.equal((await read(from)).trial.amounts.material,24);
 await changeUsage('C02',from,5,42);
 assert.equal((await read(source.id)).trial.amounts.material,36);
 for(const id of copies)assert.equal((await read(id)).trial.amounts.material,24);
 await button(tabs,'核价总览').click();
 console.log('PASS 一次复制后，目标色和来源色能分别编辑同一行并保存，不回写、不联动，未编辑的两个配色保持复制时的成本');
}
