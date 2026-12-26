import assert from 'node:assert/strict';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
export async function testIeQuoteExcelCalculation({pass}){
 await fs.mkdir('test-output',{recursive:true});await build({entryPoints:['lib/ie-quote-calculation.ts'],outfile:'test-output/ie-quote-calculation-test.mjs',bundle:true,platform:'node',format:'esm'});
 const {calculateIeQuote,ieCostMultiply,ieAdjustmentTargets:T,ieAdjustmentTargetSet,ieQuoteCostsForRead,ieQuotePricingKey}=await import('../../../test-output/ie-quote-calculation-test.mjs');
 const material=(price,rate=.1)=>({basePrice:price,usage:1,coefficient:1,lossRate:rate,notApplicable:false});
 const fields={exchangeRateCnyPerUsd:7,lines:[{id:'line',materials:[material(1.005),material(2.004)],processes:[{basePrice:.123456,difficulty:1.5,notApplicable:false}],outsourcing:[{category:'plating',unitPrice:.5,notApplicable:false},{category:'general',unitPrice:0,notApplicable:false}]}],tooling:[]};
 const result=calculateIeQuote(fields),line=result.lines[0];
 const stored={...fields,costs:result};
 assert.equal(ieQuoteCostsForRead(stored),result,'完整服务端快照复用原结果');
 assert.deepEqual(ieAdjustmentTargetSet(fields.lines),new Set(result.adjustmentCells.map(c=>c.target)));
 const renamed=structuredClone(fields);renamed.lines[0].materials[0].notes='只改备注';
 assert.equal(ieQuotePricingKey(renamed),ieQuotePricingKey(fields));
 renamed.lines[0].materials[0].usage=0;
 assert.notEqual(ieQuotePricingKey(renamed),ieQuotePricingKey(fields));
 for(const damage of [
  costs=>{costs.lines[0].factoryPriceCny=99;},
  costs=>{costs.toolingChargeCny=2;},
  costs=>{costs.adjustmentCells.pop();},
  costs=>{costs.adjustmentCells[0].target='missing';},
 ]){
  const damaged=structuredClone(stored);damage(damaged.costs);
  assert.deepEqual(ieQuoteCostsForRead(damaged),result,'缺项或明细与合计不一致须按原公式补算');
 }
 assert.equal(result.formulaVersion,'ie-cost-v3-excel');assert.equal(line.material,3.01);assert.equal(line.materialLoss,.3);assert.equal(line.process,.185184);assert.equal(line.productionCost,17.695184);assert.equal(line.factoryPriceCny,23.003739);assert.equal(line.factoryPriceUsd,3.286248);
 assert.equal(ieCostMultiply([1.005,1,1],2),1.01,'Excel positive .5 cent boundary');
 const extra=structuredClone(fields);extra.lines[0].materials[0].lossRate=.25;assert.equal(calculateIeQuote(extra).lines[0].materialLoss,.45);assert.equal(extra.lines[0].materials[1].lossRate,.1);
 const aggregate=structuredClone(fields);aggregate.lines[0].materials=[material(.05),material(.05),material(.05)];assert.equal(calculateIeQuote(aggregate).lines[0].materialLoss,.02,'Round total loss once, not each row');
 const saved={...structuredClone(fields),costs:{formulaVersion:'ie-cost-v2-line-loss'}};
 const legacy=calculateIeQuote(saved);assert.equal(legacy.formulaVersion,'ie-cost-v2-line-loss');assert.equal(legacy.lines[0].material,3.009);assert.equal(legacy.lines[0].materialLoss,.3009);assert.equal(legacy.lines[0].productionCost,17.695084);assert.equal(legacy.lines[0].factoryPriceCny,23.003609);
 const old=JSON.stringify(saved);calculateIeQuote(saved);assert.equal(JSON.stringify(saved),old,'Historical input never mutated');
 const missing=structuredClone(fields);missing.lines[0].materials[0].basePrice=null;assert.equal(calculateIeQuote(missing).lines[0].factoryPriceCny,null);
 missing.lines[0].materials[0].basePrice=0;assert.equal(calculateIeQuote(missing).lines[0].material,2);missing.exchangeRateCnyPerUsd=null;assert.notEqual(calculateIeQuote(missing).lines[0].factoryPriceCny,null);assert.equal(calculateIeQuote(missing).lines[0].factoryPriceUsd,null);
 const standaloneFees=structuredClone(fields);standaloneFees.tooling=[{chargeMode:'charge',amount:5000},{chargeMode:'already_charged',amount:999}];const fees=calculateIeQuote(standaloneFees);assert.equal(fees.toolingChargeCny,5000);assert.deepEqual(fees.lines,result.lines);
 pass('IE Excel公式：材料逐行分位、损耗加权汇总后分位、单项额外损耗、未填与零价、统一汇率、模具单列正确；历史v2保持原六位金额');
 const editable={...structuredClone(fields),manualAdjustments:[]};editable.lines[0].materials.forEach((r,i)=>r.id='m'+i);editable.lines[0].processes[0].id='p';editable.lines[0].outsourcing.forEach((r,i)=>r.id='o'+i);
 const set=(input,target,value,reason='合成手工核价依据')=>{const c=calculateIeQuote(input).adjustmentCells.find(c=>c.target===target);assert(c,'target exists');input.manualAdjustments=input.manualAdjustments.filter(a=>a.target!==target);input.manualAdjustments.push({target,value,reason,sourceSignature:c.sourceSignature});};
 set(editable,T.material('line','m0'),10);let manual=calculateIeQuote(editable);assert.equal(manual.formulaVersion,'ie-cost-v4-manual');assert.equal(manual.lines[0].material,12);assert.equal(manual.lines[0].materialLoss,1.2);assert.equal(manual.adjustmentCells.find(c=>c.target===T.material('line','m0')).automaticValue,1.01);
 set(editable,T.line('line','rent'),8);manual=calculateIeQuote(editable);assert.equal(manual.lines[0].indirect,18.7);assert.equal(manual.lines[0].productionCost,32.585184);
 set(editable,T.line('line','materialWithLoss'),50);set(editable,T.line('line','outsourcingTotal'),3);set(editable,T.line('line','laborTotal'),20);manual=calculateIeQuote(editable);assert.equal(manual.lines[0].productionCost,73);assert.equal(manual.lines[0].factoryPriceCny,94.9);
 set(editable,T.line('line','productionCost'),100);set(editable,T.line('line','factoryPriceCny'),140);set(editable,T.line('line','productionCostUsd'),10);manual=calculateIeQuote(editable);assert.equal(manual.lines[0].factoryPriceCny,140);assert.equal(manual.lines[0].factoryPriceUsd,13);assert.equal(manual.warnings.length,1);
 set(editable,T.line('line','factoryPriceUsd'),0);assert.equal(calculateIeQuote(editable).lines[0].factoryPriceUsd,0,'Explicit manual zero is retained');
 editable.manualAdjustments=editable.manualAdjustments.filter(a=>a.target!==T.line('line','factoryPriceUsd'));assert.equal(calculateIeQuote(editable).lines[0].factoryPriceUsd,13,'Removing an override restores automatic value');
 const oldManual=JSON.stringify(editable);editable.lines[0].materials[0].basePrice=2;manual=calculateIeQuote(editable);assert(manual.adjustmentCells.find(c=>c.target===T.material('line','m0')).stale);assert.equal(manual.adjustmentCells.find(c=>c.target===T.material('line','m0')).effectiveValue,2);assert(manual.adjustmentCells.find(c=>c.target===T.line('line','materialWithLoss')).stale);assert(!manual.adjustmentCells.find(c=>c.target===T.line('line','rent')).stale,'Unrelated fixed fee does not require re-confirmation');assert(!JSON.stringify(editable).includes('"applied"'),'Calculation never mutates inputs');assert.notEqual(JSON.stringify(editable),oldManual);
 const other={...structuredClone(fields),manualAdjustments:[]};other.lines[0].processes[0].usage=3;other.lines[0].outsourcing[0].usage=2;assert.equal(calculateIeQuote(other).lines[0].process,.555552);assert.equal(calculateIeQuote(other).lines[0].plating,1);other.lines[0].outsourcing[0].usage=null;assert.equal(calculateIeQuote(other).lines[0].plating,null);set(other,T.outsourcing('line','0'),3);assert.equal(calculateIeQuote(other).lines[0].plating,3);
 const noCharge={...structuredClone(fields),manualAdjustments:[]};set(noCharge,T.tooling,100);assert.equal(calculateIeQuote(noCharge).toolingChargeCny,0);assert(calculateIeQuote(noCharge).adjustmentCells.find(c=>c.target===T.tooling).stale,'A total override cannot turn an already-paid/non-applicable mold into a new charge');
 const feeBasis={...structuredClone(fields),manualAdjustments:[],tooling:[{id:'new-tool',toolingId:'new-registry',name:'new',lineIds:['line'],chargeMode:'charge',amount:100},{id:'reuse-tool',toolingId:'shared-registry',name:'reuse',lineIds:['line'],chargeMode:'included_in_batch',amount:null,chargeQuoteId:'source',chargeVersion:3,evidence:'',notes:''}]};set(feeBasis,T.tooling,80);feeBasis.tooling[1].evidence='Display source quote / R1 / V3';feeBasis.tooling[1].notes='Additional receipt notes';assert.equal(calculateIeQuote(feeBasis).toolingChargeCny,80);assert(!calculateIeQuote(feeBasis).adjustmentCells.find(c=>c.target===T.tooling).stale);feeBasis.tooling[1].chargeVersion=4;assert(calculateIeQuote(feeBasis).adjustmentCells.find(c=>c.target===T.tooling).stale,'Changing actual charging source still requires reconfirmation');
 for(const [key,value] of [['specification','changed-spec'],['unit','changed-unit'],['catalogId','changed-catalog'],['catalogVersion',2],['nameReference',{catalogId:'names-v2',catalogVersion:2,entryId:'name-entry'}]]){const changed={...structuredClone(fields),manualAdjustments:[]};set(changed,T.material('line','0'),3);changed.lines[0].materials[0][key]=value;assert(calculateIeQuote(changed).adjustmentCells.find(c=>c.target===T.material('line','0')).stale,key+' change requires manual amount re-confirmation');}
 const historical={...structuredClone(fields),costs:{formulaVersion:'ie-cost-v3-excel'},manualAdjustments:editable.manualAdjustments};assert.equal(calculateIeQuote(historical).lines[0].factoryPriceCny,line.factoryPriceCny,'Historical v3 rule does not reinterpret injected new overrides');
 pass('IE人工核价：逐行及各级汇总覆盖向下传递、原因/自动金额可审阅、上游改变只失效依赖项、零价与恢复自动明确、两币种优先口径和分表用量正确');

 const sourceModule=await build({entryPoints:['lib/ie-quote-source-costs.ts'],bundle:true,platform:'node',format:'esm',write:false});
 const {ieSourceMaterials,ieSourceMaterialBreakdown,ieSourcePlating,ieSourceTargetPrice}=await import('data:text/javascript;base64,'+Buffer.from(sourceModule.outputFiles[0].contents).toString('base64'));
 const rows=[{usage:1.5,basePrice:0.67,coefficient:1},{usage:2,basePrice:0.012345,coefficient:1.5}];
 assert.deepEqual(ieSourceMaterials(rows,10,2),{amounts:[1.01,0.04],raw:1.05,loss:0.11,mat:1.16});
 assert.deepEqual(ieSourceMaterials(rows,10,6),{amounts:[1.005,0.037035],raw:1.042035,loss:0.1,mat:1.142035});
 assert.deepEqual(ieSourceMaterials([{usage:1,basePrice:0.049999,coefficient:1}],10,6),
  {amounts:[0.049999],raw:0.049999,loss:0,mat:0.049999},'损耗未到半分不能二次舍入进位');
 assert.deepEqual(ieSourceMaterials([{usage:0.5,basePrice:0.000001,coefficient:1}],0,6),
  {amounts:[0.000001],raw:0.000001,loss:0,mat:0.000001});
 assert.deepEqual(ieSourceMaterials([{...rows[0],basePrice:0}],0,2),{amounts:[0],raw:0,loss:0,mat:0});
 assert.equal(ieSourceMaterials([],10,2),null);
 assert.equal(ieSourceMaterials(rows,10,3),null);
 for(const invalid of [null,-1,NaN,Infinity,0.00000049]){
  assert.equal(ieSourceMaterials(rows,invalid,2),null);
  for(const key of ['usage','basePrice','coefficient']){
   assert.equal(ieSourceMaterials([rows[0],{...rows[1],[key]:invalid}],10,6),null);
  }
 }
 pass('来源材料逐行保留两位或六位小数，损耗按汇总额一次取分，区分零价与缺项');

 const withRate=(rate,index=0)=>({...rows[index],lossPercent:rate});
 assert.deepEqual(ieSourceMaterialBreakdown([{usage:1,basePrice:100,coefficient:1,lossPercent:10}],5,6),{
  amounts:[100],raw:100,withLoss:[110],withLossTotal:110,loss:15.5,mat:115.5
 });
 assert.equal(ieSourceMaterialBreakdown(rows,10,6).mat,1.142035);
 assert.equal(ieSourceMaterialBreakdown([withRate(0),withRate(0,1)],10,6).mat,1.146239);
 assert.deepEqual(ieSourceMaterialBreakdown([withRate(10),withRate(25,1)],10,2),{
  amounts:[1.01,0.04],raw:1.05,withLoss:[1.11,0.05],withLossTotal:1.16,loss:0.23,mat:1.28
 });
 assert.deepEqual(ieSourceMaterialBreakdown([withRate(10),withRate(10,1)],10,6),{
  amounts:[1.005,0.037035],raw:1.042035,withLoss:[1.1055,0.040739],withLossTotal:1.146239,loss:0.218828,mat:1.260863
 });
 const small={usage:1,basePrice:0.05,coefficient:1,lossPercent:10};
 assert.deepEqual(ieSourceMaterialBreakdown([{...small,perPiece:true,quotedAmount:0.15},{...small,pair:true},{...small,skip:true}],10,6),{
  amounts:[0.15,0.05,0],raw:0.2,withLoss:[0.17,0.06,0],withLossTotal:0.23,loss:0.053,mat:0.253
 });
 assert.equal(ieSourceMaterialBreakdown([{...small,basePrice:1e6,lossPercent:0.000001}],0,6).mat,1000000.01);
 assert.deepEqual(ieSourceMaterialBreakdown([small],null,6),{
  amounts:[0.05],raw:0.05,withLoss:[0.055],withLossTotal:0.055,loss:null,mat:null
 });
 for(const rate of [null,-1,NaN,Infinity,0.00000049]){
  assert.deepEqual(ieSourceMaterialBreakdown([rows[0],withRate(rate,1)],10,2),{
   amounts:[1.01,0.04],raw:1.05,withLoss:[1.01,null],withLossTotal:null,loss:null,mat:null
  });
 }
 pass('BOM 行损耗按原金额精度计算，回价和双厂家取分，整单损耗基于带损耗合计，旧行及缺失值分别处理');

 const plating={mode:'once',first:2,quantity:12,yieldPercent:75,rework:[0.5,1.5],extra:0.75,scrap:0.25};
 assert.equal(ieSourcePlating({...plating,mode:'net',amount:2.29}),2.29,'已核定净额不再叠加返工、补费或报废');
 assert.equal(ieSourcePlating({mode:'net',amount:0}),0);
 assert.equal(ieSourcePlating(plating),2+7/12);
 assert.equal(ieSourcePlating({...plating,mode:'repeat'}),2.75);
 assert.equal(ieSourcePlating({...plating,quantity:11}),2+6.5/11,'返工量保留小数');
 assert.equal(ieSourcePlating({...plating,yieldPercent:0}),2+25/12);
 assert.equal(ieSourcePlating({...plating,mode:'repeat',yieldPercent:0}),null);
 assert.equal(ieSourcePlating({...plating,mode:'repeat',yieldPercent:100}),2+1/12);
 assert.equal(ieSourcePlating({...plating,rework:[0],extra:0,scrap:0}),2);
 for(const invalid of [{quantity:0},{quantity:1.5},{yieldPercent:101},{rework:[]}]){
  assert.equal(ieSourcePlating({...plating,...invalid}),null);
 }
 for(const invalid of [null,-1,NaN,Infinity]){
  assert.equal(ieSourcePlating({mode:'net',amount:invalid}),null);
  assert.equal(ieSourcePlating({...plating,rework:[1,invalid]}),null);
  for(const key of ['first','quantity','yieldPercent','extra','scrap']){
   assert.equal(ieSourcePlating({...plating,[key]:invalid}),null);
  }
 }
 pass('来源电镀区分核定净额、一次返工与循环返工，按交付量分摊附加成本并保留未舍入单价');

 assert.deepEqual(ieSourceTargetPrice(80,20,7),{cny:100,foreign:100/7});
 assert.deepEqual(ieSourceTargetPrice(10,25,6.5),{cny:10/0.75,foreign:10/0.75/6.5});
 assert.deepEqual(ieSourceTargetPrice(0,0,7),{cny:0,foreign:0});
 for(const invalid of [null,-1,NaN,Infinity]){
  assert.equal(ieSourceTargetPrice(invalid,20,7),null);
  assert.equal(ieSourceTargetPrice(80,invalid,7),null);
  assert.equal(ieSourceTargetPrice(80,20,invalid),null);
 }
 assert.equal(ieSourceTargetPrice(80,20,0),null);
 assert.equal(ieSourceTargetPrice(80,100,7),null);
 assert.equal(ieSourceTargetPrice(80,101,7),null);
 pass('来源目标价按毛利率倒推，原币与外币均不提前舍入，拒绝无效毛利率和汇率');
}
