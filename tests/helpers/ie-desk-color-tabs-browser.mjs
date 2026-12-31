import assert from 'node:assert/strict';

export async function checkDeskColorTabs({context,origin,desk,dialog,button,field,result,manage,active,firstId,source}){
 const model='SYN-CREATED',bar=desk.locator('.desk-colors');
 const tab=name=>button(bar,name);
 const labels=bar.locator('button[aria-pressed]');
 const input=field(bar,'修改配色名称'),undo=button(desk,'撤销删除');
 const change=action=>result('ie-desk-manage',action);
 const read=async(id='')=>{
  const response=await context.request.get(origin+'/api/workspace/ie-quote-sources'+(id?'?id='+encodeURIComponent(id):''));
  assert.equal(response.status(),200);
  return response.json();
 };
 const state=async(names,selected,code)=>{
  await labels.nth(names.length-1).waitFor();
  await labels.nth(names.length).waitFor({state:'detached'});
  await active(model,code);
  assert.deepEqual(await labels.allTextContents(),names);
  assert.equal(await tab(selected).getAttribute('aria-pressed'),'true');
 };
 await tab('新增配色').click();
 await button(dialog,'连续新增三个').click();
 await field(dialog,'每色数量 / 副').fill('125');
 const {ids}=await manage(dialog,'创建配色');
 const [second,third,fourth]=ids;
 await state(['C1','C2','C3','C4'],'C2','C2');
 const snapshot=async()=>Promise.all([firstId,...ids,source.id].map(async id=>{
  const {input,trial,draft}=await read(id);
  return {input,amounts:trial.amounts,version:draft?.version};
 }));
 const before=await snapshot();
 await tab('C2').dblclick();
 await input.fill('不应保存');
 await input.press('Escape');
 await tab('C2').waitFor();
 await tab('C4').dblclick();
 await input.fill('枪色');
 await change(()=>input.press('Enter'));
 await tab('枪色').waitFor();
 const original=['C1','C2','C3','枪色'];
 await state(original,'C2','C2');

 async function remove(name,id){
  await tab(name).hover();
  await button(bar,'删除配色 '+name).click();
  await dialog.filter({hasText:name}).waitFor();
  if(!id){
   await button(dialog,'取消').click();
   await dialog.waitFor({state:'hidden'});
   return;
  }
  assert.deepEqual((await manage(dialog,'确认删除')).ids,[id]);
  await undo.waitFor();
 }
 async function restore(id){
  assert.deepEqual((await manage(desk,'撤销删除')).ids,[id]);
  await state(original,'C2','C2');
 }
 await remove('C1');
 await state(original,'C2','C2');
 await remove('C1',firstId);
 await state(['C1','C2','枪色'],'C1','C2');
 await restore(firstId);
 await remove('C2',second);
 await state(['C1','C2','枪色'],'C2','C3');
 await restore(second);
 console.log('PASS 配色双击改名支持取消，悬停删除确认目标，非当前色删除不切色，当前色删除选邻色，自动补位和撤销保留手动名');

 await change(()=>tab('C3').dragTo(tab('C1')));
 await labels.first().filter({hasText:'C3'}).waitFor();
 assert.deepEqual(await labels.allTextContents(),['C3','C1','C2','枪色']);
 await tab('C3').click();
 await active(model,'C3');
 await tab('C3').dblclick();
 await input.fill('浅灰');
 await change(()=>input.press('Enter'));
 await active(model,'浅灰');
 const {items}=await read();
 const ordered=items.filter(row=>row.model===model);
 assert.deepEqual(ordered.map(row=>row.id),[third,firstId,second,fourth]);
 assert.equal(ordered[0].color,'浅灰');
 assert.equal(ordered[3].color,'枪色');
 assert.equal(items.find(row=>row.id===source.id)?.color,source.color);
 assert.deepEqual(await snapshot(),before);
 console.log('PASS 拖动排序保留原编号，回读改名和顺序，逐色核对草稿、金额及其他款未变');
}
