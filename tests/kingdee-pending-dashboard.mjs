import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['lib/kingdee-pending-handoff.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {
 classifyPendingHealth,consumePendingDashboardHandoff,isPendingHealthAlert,isPendingReceiptComplete,
 matchesPendingDashboardPreset,setPendingDashboardHandoff,pendingColumns,
}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const today='2026-12-07';
const columns=pendingColumns(['商品编码','数量','数量','已入库数量','辅助单位']);
const sample={displayValues:[' BL01 ','10','20','0',' 箱 '],values:['BL01',10,20,0,'箱']};
assert.deepEqual(columns.receipt(sample),{
 itemCode:'BL01',orderedQuantity:10,receivedQuantity:0,auxiliaryUnit:'箱',
 orderedAuxQuantity:undefined,receivedAuxQuantity:undefined,receivedAuxUnit:undefined,
});
assert.equal(columns.cell(sample,'未提供'),'');
const yesterday='2026-12-06';
const row=(po,patch={})=>({
 po,dueIso:yesterday,inStatus:'部分入库',orderedQuantity:100,receivedQuantity:null,unit:'件',itemCode:'SYN-MAT',itemName:'Synthetic material',
 closeStatus:'未关闭',rowCloseStatus:'未关闭',...patch,
});
const bl=(po,patch={})=>row(po,{itemCode:'BL-SYN',orderedAuxQuantity:'10',receivedAuxQuantity:'9.5001',auxiliaryUnit:'箱',receivedAuxUnit:'箱',...patch});
const cases=[
 [row('已全部入库',{inStatus:'全部入库',orderedQuantity:null,dueIso:''}),'complete'],
 [row('正好 95%',{receivedQuantity:95}),'complete'],
 [row('低于 95%',{receivedQuantity:94.99}),'warn'],
 [row('高于 95%',{receivedQuantity:95.01}),'complete'],
 [row('小数正好 95%',{orderedQuantity:'0.3',receivedQuantity:'0.285'}),'complete'],
 [row('精确小数低于 95%',{orderedQuantity:'0.3',receivedQuantity:'0.28499999999999999'}),'warn'],
 [row('精确小数高于 95%',{orderedQuantity:'0.3',receivedQuantity:'0.28500000000000001'}),'complete'],
 [row('待核对已入库量'),'warn'],
 [row('空数量',{receivedQuantity:''}),'warn'],
 [row('零原单数量',{orderedQuantity:0,receivedQuantity:10}),'warn'],
 [row('没有到期日',{dueIso:''}),'noDate'],
 [row('即将到期',{dueIso:'2026-12-14'}),'soon'],
 [row('严重逾期',{dueIso:'2026-11-06'}),'severe'],
 [row('后续到期',{dueIso:'2026-12-15'}),'normal'],
 [bl('BL 辅助数量高于 95%',{itemCode:'  bl-syn',receivedQuantity:10}),'complete'],
 [bl('BL 辅助数量正好 95%',{receivedAuxQuantity:'9.5',receivedQuantity:100}),'complete'],
 [bl('BL 辅助数量低于 95%',{receivedAuxQuantity:'9.4999',receivedQuantity:100}),'warn'],
 [bl('BL 无实际入库辅助量',{receivedAuxQuantity:null,receivedQuantity:100}),'warn'],
 [bl('BL 无原单辅助量',{orderedAuxQuantity:null,receivedQuantity:100}),'warn'],
 [bl('BL 无法确认辅助单位',{auxiliaryUnit:'',receivedQuantity:100}),'warn'],
 [bl('BL 入库辅助单位不同',{receivedAuxUnit:'包',receivedQuantity:100}),'warn'],
 [bl('BL 行状态全部入库但辅助量未知',{inStatus:'全部入库',receivedAuxQuantity:null}),'warn'],
 [bl('编码不以 BL 开头且主数量不足',{itemCode:'AB-BL-SYN',receivedQuantity:10}),'warn'],
 [bl('非 BL 主数量高于阈值',{itemCode:'SYN-MAT',receivedAuxQuantity:0,receivedQuantity:96}),'complete'],
];

for(const [fields,expected] of cases){
 assert.equal(isPendingReceiptComplete(fields),expected==='complete',fields.po);
 assert.equal(classifyPendingHealth(fields.dueIso,today,fields),expected,fields.po);
 assert.equal(matchesPendingDashboardPreset(fields,{kind:'health',bucket:expected},'open',today),true,fields.po);
 assert.equal(matchesPendingDashboardPreset(fields,{kind:'health',bucket:'complete'},'open',today),expected==='complete',fields.po);
 assert.equal(matchesPendingDashboardPreset(fields,{kind:'incomplete'},'open',today),expected!=='complete',fields.po);
 assert.equal(matchesPendingDashboardPreset(fields,{kind:'alert'},'open',today),['warn','severe','soon'].includes(expected),fields.po);
 assert.equal(matchesPendingDashboardPreset(fields,{kind:'inStatus',status:'部分入库',incompleteOnly:true},'open',today),fields.inStatus==='部分入库'&&expected!=='complete',fields.po);
}
assert.equal(isPendingHealthAlert('complete'),false);

setPendingDashboardHandoff({label:'上货完成',closeScope:'open',timeRange:'3m',preset:{kind:'health',bucket:'complete'}});
const drilldown=consumePendingDashboardHandoff();
assert(drilldown);
assert.equal(consumePendingDashboardHandoff(),null);
const visible=fields=>matchesPendingDashboardPreset(fields,drilldown.preset,drilldown.closeScope,today,undefined,drilldown.timeRange);
assert(visible(row('当前范围内完成',{receivedQuantity:96})));
assert(!visible(row('关闭的完成记录',{receivedQuantity:96,rowCloseStatus:'手动关闭'})));
assert(!visible(row('范围之外完成记录',{receivedQuantity:96,dueIso:'2026-07-01'})));
assert(visible(row('范围内完成比例正好 95%',{receivedQuantity:95})));

console.log('PASS purchase dashboard and drilldown share the inclusive 95% threshold, BL auxiliary quantities, and close and date filters');
