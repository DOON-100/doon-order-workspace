import assert from 'node:assert/strict';

export async function checkDeskLedgerArchive({page,desk,dialog,source,colors,active,manage,button}){
 await desk.locator('fieldset.desk-edit[aria-busy="false"]').first().waitFor();
 await button(desk.locator('.desk-nav'),'报价台账').click();
 const filter=desk.getByLabel('搜索报价台账',{exact:true});
 await filter.fill(source.model);
 const table=desk.getByRole('table',{name:'报价台账',exact:true});
 const rows=table.locator('tbody tr').filter({has:button(page,source.model)});
 const color=name=>rows.filter({has:page.getByText(name,{exact:true})});
 const target=color('C02');
 await button(target,'打开').waitFor();
 assert.equal(await rows.count(),4);
 let message='';
 page.once('dialog',prompt=>{message=prompt.message();void prompt.dismiss();});
 await button(target,'删除').click();
 assert(message.includes(source.customerCode)&&message.includes(source.model)&&message.includes('C02'));
 assert.equal(await rows.count(),4);
 page.once('dialog',prompt=>void prompt.accept());
 const archived=await manage(target,'删除');
 assert.deepEqual(archived.ids,[colors.ids[0]]);
 await target.waitFor({state:'detached'});
 assert.equal(await filter.inputValue(),source.model);
 assert.equal(await rows.count(),3);
 assert.equal(await button(color('C03'),'打开').count(),1);
 await button(desk,'数据管理').click();
 await dialog.getByText('已删除配色（1）',{exact:true}).click();
 const restored=await manage(dialog,'恢复配色');
 assert.deepEqual(restored.ids,archived.ids);
 await active(source.model,'C02');
 assert.equal(await desk.getByLabel('目标毛利率（%）',{exact:true}).inputValue(),'27');
 console.log('PASS 台账删除支持取消，仅归档所选配色，保留筛选及其他配色，可恢复原核价');
}
