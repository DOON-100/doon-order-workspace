import assert from 'node:assert/strict';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
export async function testIeQuoteChangeLog({pass}){
 await fs.mkdir('test-output',{recursive:true});await build({entryPoints:['lib/ie-quote-change-log.ts'],outfile:'test-output/ie-quote-change-log.mjs',bundle:true,platform:'node',format:'esm'});
 const {compareIeQuoteVersions}=await import('../../../test-output/ie-quote-change-log.mjs');
 const material=(id,name)=>({id,name,specification:'合成规格',unit:'副',basePrice:100,usage:1,coefficient:1,lossRate:.1,lossAdjustmentReason:'',notes:'',notApplicable:false,priceSource:'合成依据'});
 const before={quoteNo:'SYNTH-LOG',customerName:'合成日志客户',status:'draft',lines:[{id:'line',model:'TEST',materials:[material('m1','材料甲'),material('m2','材料乙')],processes:[],outsourcing:[]}],tooling:[],costs:{lines:[{lineId:'line',material:200,materialLoss:20,productionCost:233.7,factoryPriceCny:303.81}]}},after=structuredClone(before);
 after.lines[0].materials.reverse();assert.deepEqual(compareIeQuoteVersions(before,after),[],'稳定行ID应避免因数组换序错误匹配材料');
 const changed=after.lines[0].materials.find(m=>m.id==='m1');changed.lossRate=.25;changed.lossAdjustmentReason='合成额外15%';after.costs.lines[0].materialLoss=35;after.privateBucketKey='must-not-leak';
 const log=compareIeQuoteVersions(before,after);assert(log.some(v=>v.label.includes('材料甲')&&v.label.includes('总损耗率')&&v.before==='10%'&&v.after==='25%'));assert(log.some(v=>v.label.includes('额外损耗百分点')&&v.before==='0%'&&v.after==='15%'));assert(log.some(v=>v.label.includes('材料损耗额')&&v.before==='20'&&v.after==='35'));assert(!JSON.stringify(log).includes('must-not-leak'));
 after.lines[0].materials=after.lines[0].materials.filter(m=>m.id!=='m2');assert(compareIeQuoteVersions(before,after).some(v=>v.label.includes('材料乙')&&v.after==='已删除'));
 after.attachmentRefs=[{attachmentId:'synthetic-attachment',lineId:'line',drawingNo:'TEST-DRAWING',drawingRevision:'R1',filename:'synthetic.png',sha256:'a'.repeat(64),fileKey:'private-file-key'}];
 const uploadLog=compareIeQuoteVersions(before,after);assert(uploadLog.some(v=>v.label.includes('图纸附件')&&v.after==='synthetic.png'));assert(!JSON.stringify(uploadLog).includes('private-file-key'));
 const rebound=structuredClone(after);rebound.attachmentRefs[0].drawingRevision='R2';assert(compareIeQuoteVersions(after,rebound).some(v=>v.label.includes('绑定图纸版本')&&v.before==='R1'&&v.after==='R2'));
 rebound.attachmentRefs=[];assert(compareIeQuoteVersions(after,rebound).some(v=>v.label.includes('图纸附件')&&v.after==='已删除'));
 rebound.lines[0].materials[0].nameReference={catalogId:'synthetic-name-catalog',catalogVersion:2,entryId:'synthetic-entry'};
 rebound.manualAdjustments=[{target:'line:line:material:m1:amount',value:9,reason:'合成逐项人工核价',sourceSignature:'ie-adjust-v1:0000000000000000'}];
 rebound.costs.adjustmentCells=[{target:rebound.manualAdjustments[0].target,label:'TEST / 材料甲 金额',automaticValue:10,effectiveValue:9,adjustment:rebound.manualAdjustments[0],applied:true,stale:false}];
 const manualLog=compareIeQuoteVersions(after,rebound);assert(manualLog.some(v=>v.label.includes('自动金额')&&v.after==='10'));assert(manualLog.some(v=>v.label.includes('人工金额')&&v.after==='9'));assert(manualLog.some(v=>v.label.includes('调整原因')&&v.after==='合成逐项人工核价'));assert(manualLog.some(v=>v.label.includes('名称来源')&&v.label.includes('词库版本')&&v.after==='2'));
 const checklist=structuredClone(rebound);checklist.materialPricingMode='checklist';checklist.costs.formulaVersion='ie-cost-v5-material-checklist';checklist.lines[0].materials[0].nameReference.nameUsage='part-v1';
 const ruleLog=compareIeQuoteVersions(rebound,checklist);assert(ruleLog.some(v=>v.path==='quote/materialPricingMode'&&v.label==='材料计价规则'&&v.before.includes('未填价格待确认')&&v.after.includes('未填价格按 0')));assert(ruleLog.some(v=>v.path==='quote/formulaVersion'&&v.after==='ie-cost-v5-material-checklist'));assert(ruleLog.some(v=>v.path.endsWith('/nameReference/nameUsage')&&v.before==='颜色资料原名'&&v.after==='配件名称（part-v1）'));assert(!ruleLog.some(v=>v.label.includes('基价')),'规则变更不伪造价格单元格改动');
 assert.deepEqual(compareIeQuoteVersions(checklist,structuredClone(checklist)),[]);
 pass('IE版本日志按稳定行编号展示具体前后值、损耗百分点、删除项和计算结果，排除未知存储字段');
 pass('IE版本日志记录材料清单计价规则、公式版本和名称取用方式变化，原名与配件投影可追溯');
}
