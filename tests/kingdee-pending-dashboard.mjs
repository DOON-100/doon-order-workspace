import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['lib/kingdee-pending-handoff.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {
 classifyPendingHealth,consumePendingDashboardHandoff,isPendingHealthAlert,isPendingOverdue,isPendingReceiptComplete,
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
const openCases=[
 [row('已全部入库',{inStatus:'全部入库',orderedQuantity:null,dueIso:''}),'complete'],
 [row('正好 95%',{receivedQuantity:95}),'complete'],
 [row('低于 95%',{receivedQuantity:94.99}),'warn'],
 [row('高于 95%',{receivedQuantity:95.01}),'complete'],
 [row('小数正好 95%',{orderedQuantity:'0.3',receivedQuantity:'0.285'}),'complete'],
 [row('精确小数低于 95%',{orderedQuantity:'0.3',receivedQuantity:'0.28499999999999999'}),'warn'],
 [row('精确小数高于 95%',{orderedQuantity:'0.3',receivedQuantity:'0.28500000000000001'}),'complete'],
 [row('跨年未关闭且未入库',{dueIso:'2025-12-18',inStatus:'未入库',receivedQuantity:0}),'severe'],
 [row('待核对已入库量'),'warn'],
 [row('空数量',{receivedQuantity:''}),'warn'],
 [row('零原单数量',{orderedQuantity:0,receivedQuantity:10}),'warn'],
 [row('没有到期日',{dueIso:''}),'noDate'],
 [row('今天到期',{dueIso:today}),'soon'],
 [row('即将到期',{dueIso:'2026-12-14'}),'soon'],
 [row('逾期 29 天',{dueIso:'2026-11-08'}),'warn'],
 [row('逾期 30 天',{dueIso:'2026-11-07'}),'severe'],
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
const closedCases=[
 [row('整单手动关闭的旧单',{closeStatus:'手动关闭',dueIso:'2025-12-18',inStatus:'未入库',receivedQuantity:0}),'closed'],
 [row('整单已关闭且未达标',{closeStatus:'已关闭',receivedQuantity:94.99}),'closed'],
 [row('商品行手动关闭',{rowCloseStatus:'手动关闭'}),'closed'],
 [row('商品行已关闭且今天到期',{rowCloseStatus:'已关闭',dueIso:today}),'closed'],
 [row('已关闭且无交期',{rowCloseStatus:'正常关闭',dueIso:''}),'closed'],
 [row('关闭行正好 95%',{rowCloseStatus:'已关闭',receivedQuantity:95}),'complete'],
 [row('关闭整单中的全部入库行',{closeStatus:'手动关闭',inStatus:'全部入库'}),'complete'],
 [bl('BL 关闭行主数量已足但辅助量未达标',{rowCloseStatus:'手动关闭',receivedQuantity:100,receivedAuxQuantity:'9.4999'}),'closed'],
 [bl('BL 关闭行辅助量正好 95%',{closeStatus:'已关闭',receivedQuantity:10,receivedAuxQuantity:'9.5'}),'complete'],
];

for(const [status,cases] of [['open',openCases],['closed',closedCases]]){
 for(const [fields,expected] of cases){
  const health=classifyPendingHealth(fields.dueIso,today,fields);
  const incomplete=expected!=='complete'&&expected!=='closed';
  const alert=['warn','severe','soon'].includes(expected);
  assert.equal(health,expected,fields.po);
  assert.equal(isPendingOverdue(health),expected==='warn'||expected==='severe',fields.po);
  assert.equal(isPendingHealthAlert(health),alert,fields.po);
  assert.equal(isPendingReceiptComplete(fields),expected==='complete',fields.po);
  for(const scope of ['open','closed','all']){
   const included=scope==='all'||scope===status;
   const matches=preset=>matchesPendingDashboardPreset(fields,preset,scope,today);
   const message=fields.po+' / '+scope;
   assert.equal(matches(undefined),included,message);
   for(const bucket of ['complete','closed','warn','severe','soon','normal','noDate']){
    assert.equal(matches({kind:'health',bucket}),included&&bucket===expected,message+' / '+bucket);
   }
   assert.equal(matches({kind:'incomplete'}),included&&incomplete,message);
   assert.equal(matches({kind:'alert'}),included&&alert,message);
   for(const inStatus of ['未入库','部分入库']){
    assert.equal(matches({kind:'inStatus',status:inStatus,incompleteOnly:true}),included&&incomplete&&fields.inStatus===inStatus,message);
   }
  }
 }
}

setPendingDashboardHandoff({label:'上货完成',closeScope:'open',timeRange:'3m',preset:{kind:'health',bucket:'complete'}});
const drilldown=consumePendingDashboardHandoff();
assert(drilldown);
assert.equal(consumePendingDashboardHandoff(),null);
const visible=fields=>matchesPendingDashboardPreset(fields,drilldown.preset,drilldown.closeScope,today,undefined,drilldown.timeRange);
assert(visible(row('当前范围内完成',{receivedQuantity:96})));
assert(!visible(row('关闭的完成记录',{receivedQuantity:96,rowCloseStatus:'手动关闭'})));
assert(!visible(row('范围之外完成记录',{receivedQuantity:96,dueIso:'2026-07-01'})));
assert(visible(row('范围内完成比例正好 95%',{receivedQuantity:95})));

setPendingDashboardHandoff({label:'已关闭',closeScope:'closed',timeRange:'1y',preset:{kind:'health',bucket:'closed'}});
const closedDrilldown=consumePendingDashboardHandoff();
assert(closedDrilldown);
const closedVisible=fields=>matchesPendingDashboardPreset(fields,closedDrilldown.preset,closedDrilldown.closeScope,today,undefined,closedDrilldown.timeRange);
assert(closedVisible(row('跨年关闭记录',{closeStatus:'手动关闭',dueIso:'2025-12-07'})));
assert(!closedVisible(row('跨年关闭记录超范围',{closeStatus:'手动关闭',dueIso:'2025-12-06'})));
assert(!closedVisible(row('关闭但已完成',{rowCloseStatus:'已关闭',receivedQuantity:95})));
assert(!closedVisible(row('未关闭的逾期记录')));

console.log('PASS purchase dashboard and drilldown agree on overdue lines, closures, 95% thresholds, BL auxiliary quantities and date filters');
