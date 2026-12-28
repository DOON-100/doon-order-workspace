import {historicalIeQuotes} from '../../helpers/historical-ie-quote.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';
import {testLegacyImport} from '../../helpers/ie-legacy-import.mjs';

export async function testIeQuoteSources({ok,call,pass,rawRecords,rawInsert,rawUpdate,files}){
 const seedQuote=historicalIeQuotes({ok,rawRecords,rawInsert});
 const initial=rawRecords();
 const actor=id=>{
  const {userId,email,name}=initial.find(row=>row.kind==='member'&&row.id===id);
  return {userId,email,displayName:name,fullName:name};
 };
 const policy=initial.find(row=>row.kind==='ie_quote_policy');
 const engineer=actor(policy.engineerMemberId),other=actor('ie_test_synthetic-other');
 const account=(suffix,overrides={})=>({
  id:'synthetic-source-customer-'+suffix,kind:'customer_account',customer:'合成来源客户'+suffix,
  customerCode:'SYN-SRC-'+suffix,active:true,salesName:'',serviceName:'',pmcName:'',quoteMemberIds:[],version:1,...overrides
 });
 const a=account('A'),b=account('B'),inactive=account('C',{active:false}),duplicate=account('D');
 for(const row of [a,b,inactive,duplicate,account('E',{customerCode:' ｓｙｎ－ｓｒｃ－ｄ '})])rawInsert(row);
 const team='synthetic-source-team';
 rawInsert({kind:'customer_project_team',id:team,name:'合成来源组',active:true,customerIds:[a.id,duplicate.id]});
 const source=sourceFixture(a,{sourceFilename:''}),second=sourceFixture(b,{
  id:'synthetic-source-2',sourceFilename:'other.xlsx',customerName:'合成来源客户Ｂ',customerCode:'ＳＹＮ－ＳＲＣ－Ｂ',color:'未知'
 });
 const marker='internal-field-not-for-client';
 rawInsert({...source,internal:marker,materials:source.materials.map(row=>({...row,internal:marker}))});
 rawInsert(second);
 const rejected=[
  sourceFixture(inactive,{id:'source-inactive'}),
  sourceFixture(duplicate,{id:'source-ambiguous'}),
  sourceFixture(duplicate,{id:'source-ambiguous-auto',customerAccountId:''}),
  sourceFixture(a,{id:'source-other-name-auto',customerAccountId:'',customerName:b.customer}),
  sourceFixture(a,{id:'source-orphan',customerAccountId:'nonexistent'}),
  sourceFixture(a,{id:'source-wrong-code',customerCode:b.customerCode}),
  sourceFixture(a,{id:'source-wrong-name',customerName:b.customer}),
  sourceFixture(b,{id:'source-invalid',materials:[null]})
 ];
 for(const row of rejected)rawInsert(row);
 const line=(id,color,overrides={})=>({
  id,model:source.model,color,drawingNo:'D-01',drawingRevision:'R1',quantityMin:100,quantityMax:100,
  materials:[],processes:[],outsourcing:[],...overrides
 });
 const draft={customerAccountId:a.id,quoteNo:'IE-SRC-CURRENT',materialPricingMode:'checklist',manualAdjustments:[],
  exchangeRateCnyPerUsd:7,tooling:[],lines:[line('old','C01')]};
 const old=await seedQuote(draft,engineer);
 const quote=(await ok('ie-quote-save',{...draft,id:old.id,version:old.version,lines:[
  line('exact','C01'),line('range','C-01',{quantityMax:300}),line('short','01'),line('combined','C02/C01'),
  line('empty',''),line('other','C02'),line('unrelated','C01',{model:'OTHER-MODEL'})
 ]},engineer)).quote;
 await seedQuote({...draft,customerAccountId:b.id,quoteNo:'IE-SRC-OTHER',lines:[line('unknown','未知')]},engineer);
 const before=rawRecords();
 const list='ie-quote-sources',preview='ie-quote-source-preview';
 const detail=id=>list+'?id='+encodeURIComponent(id);
 const input={id:source.id,version:source.version,units:[{id:'m2',unit:'个',reason:''}],plating:source.plating,
  quantity:100,includeRack:false,fx:7,marginPercent:20};
 async function scoped(action,body,teamId=team){
  return call(action,body,undefined,body===undefined?'GET':'POST',{'X-Workspace-Team':teamId});
 }
 for(const [action,body] of [[list],[detail(source.id)],[preview,input]]){
  assert.equal((await call(action,body,other)).status,403);
  assert.equal((await scoped(action,body,'unknown-team')).status,403);
 }
 const all=await ok(list,undefined,engineer);
 assert.deepEqual(all.items.map(item=>item.id).sort(),[source.id,second.id]);
 assert.equal(all.items.find(item=>item.id===second.id).filenameMismatch,true);
 for(const row of rejected)assert.equal((await call(detail(row.id),undefined,engineer)).status,403);
 const groupResponse=await scoped(list);
 assert.equal(groupResponse.status,200);
 assert.match(groupResponse.headers.get('Cache-Control'),/no-store/);
 const {items}=await groupResponse.json();
 const {id,version,customerAccountId,customerCode,customerName,model,color,drawingNo,drawingVersion,quantity,basisOnly}=source;
 assert.deepEqual(items,[{id,version,customerAccountId,customerCode,customerName,model,color,drawingNo,drawingVersion,quantity,basisOnly,
  pendingUnits:1,candidateCount:6,filenameMismatch:false,draftVersion:null}]);
 assert.deepEqual((await (await scoped(list,undefined,'__ungrouped')).json()).items.map(row=>row.id),[second.id]);
 assert.equal((await scoped(detail(second.id))).status,403);
 assert.equal((await scoped(preview,{...input,id:second.id})).status,403);
 assert.equal((await call(list+'?id=',undefined,engineer)).status,400);
 pass('来源清单按工程权限、唯一有效客户与工作组筛选，拒绝越组读取、试算、失效主档与不一致关联');

 const result=await ok(detail(source.id),undefined,engineer);
 assert(!JSON.stringify(result).includes(marker));
 assert.deepEqual(result.source.materials,source.materials);
 assert.equal(result.candidates.length,items[0].candidateCount);
 assert(result.candidates.every(row=>row.id===quote.id&&row.version===quote.version));
 assert.deepEqual(Object.fromEntries(result.candidates.map(row=>[row.lineId,row.colorMatch])),{
  exact:'exact',range:'possible',short:'possible',combined:'possible',empty:'different',other:'different'
 });
 assert.deepEqual(result.candidates.find(row=>row.lineId==='range'),{
  id:quote.id,lineId:'range',version:quote.version,quoteNo:draft.quoteNo,model,color:'C-01',drawingNo,drawingVersion,
  quantity:null,quantityMin:100,quantityMax:300,colorMatch:'possible'
 });
 assert.equal(result.candidates.find(row=>row.lineId==='exact').quantity,100);
 const unknown=await ok(detail(second.id),undefined,engineer);
 assert.deepEqual(unknown.candidates.map(row=>row.colorMatch),['different']);
 pass('只列同客户同款的当前款色行，保留数量档和版本，近似色号不自动匹配，过滤来源及报价内部字段');

 const trial=await ok(preview,input,engineer);
 assert.deepEqual(trial.amounts,source.original);
 assert.deepEqual(trial.materialAmounts,[6,4]);
 assert.equal(trial.pendingUnits,0);
 assert.deepEqual(Object.keys(trial).sort(),['amounts','issues','materialAmounts','materialTotal','materialWithLoss','materialWithLossTotal','pendingUnits','sale']);
 assert.deepEqual(trial.materialWithLoss,[6,4]);
 assert.equal(trial.materialWithLossTotal,10);
 assert.equal(trial.materialTotal,11);
 {
  const routes=source.materials.map(({id,unit})=>({id,unit,slot:'',pos:'',launch:'',supply:'外购'}));
  const changes=lossPercent=>({...input,bom:{mode:'ie',routes,rows:[{...source.materials[0],lossPercent},source.materials[1]]},
   priceOverride:{currency:'CNY',unitPrice:25}});
  const marked=await ok(preview,changes(50),engineer);
  assert.deepEqual(marked.materialAmounts,[6,4]);
  assert.deepEqual(marked.materialWithLoss,[9,4]);
  assert.equal(marked.materialWithLossTotal,13);
  assert.equal(marked.materialTotal,14.3);
  assert.equal(marked.amounts.loss,4.3);
  assert.equal(marked.amounts.cost,23.3);
  assert.ok(Math.abs(marked.sale.grossMarginPercent-6.8)<1e-9);
  const waiting=await ok(preview,changes(null),engineer);
  assert.deepEqual(waiting.materialWithLoss,[null,4]);
  assert.equal(waiting.amounts.material,10);
  assert.equal(waiting.materialWithLossTotal,null);
  assert.equal(waiting.materialTotal,null);
  assert.equal(waiting.amounts.cost,null);
  assert.equal(waiting.sale.grossMarginPercent,null);
  assert.match(waiting.issues.join(''),/行损耗/);
  assert.deepEqual((await ok(preview,changes(0),engineer)).amounts,trial.amounts);
  assert.equal((await call(preview,changes(-1),engineer)).status,400);
  assert.equal((await call(preview,changes(0.0000001),engineer)).status,400);
  pass('同一报价调整行损耗立即重算材料、总损耗、成本和毛利，清空待填，填零恢复原价');
 }
 assert.equal((await ok(preview,{...input,includeRack:true,units:[{id:'m2',unit:'个'}]},engineer)).amounts.cost,21);
 const rackPending=await ok(preview,{...input,includeRack:null},engineer);
 assert.equal(rackPending.amounts.cost,null);
 assert(rackPending.issues.length);
 const pending=await ok(preview,{...input,units:[]},engineer);
 assert.equal(pending.pendingUnits,1);
 assert.deepEqual(pending.amounts,source.original);
 assert.equal((await call(preview,{...input,version:source.version+1},engineer)).status,409);
 for(const invalid of [{cost:0},{customerAccountId:b.id},{plating:{...input.plating,first:0}},
  {units:[{...input.units[0],id:'unknown-row'}]},{units:[...input.units,...input.units]}]){
  assert.equal((await call(preview,{...input,...invalid},engineer)).status,400);
 }
 assert.deepEqual(rawRecords(),before);
 pass('来源试算沿用已存依据、显式处理挂具与单位，拒绝过期和篡改请求，读取和试算不写记录');

 assert.deepEqual(result.trial.amounts,source.original);
 assert.equal(result.input.includeRack,false);
 assert.equal(result.trial.pendingUnits,1);
 assert.equal(result.derived.length,1);
 const defaults=result.input;
 const simulate=changes=>ok(preview,{...defaults,...changes},engineer);
 const closeTo=(actual,expected)=>assert(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-10,
  '试算值 '+actual+' 应接近 '+expected);
 assert.deepEqual(defaults.materialEdits,[]);
 assert.deepEqual(defaults.fees,{lossPercent:10,labor:3,outsourcing:1,fixed:2,rack:1,plating:3});
 assert.equal(defaults.discountPercent,0);
 assert.equal(defaults.priceOverride,null);
 assert.deepEqual(trial.sale,result.trial.sale,'旧客户端未传调整字段时，沿用来源试算初值');
 assert.equal(trial.sale.productCny,2500);
 assert.equal(trial.sale.productUsd,357,'对客单价取分后乘数量，不把单列费用计入产品小计');
 const noQuantity=await simulate({quantity:null});
 assert.equal(noQuantity.sale.productCny,null);
 assert.equal(noQuantity.amounts.cost,20);
 const adjusted=await simulate({
  materialEdits:[{id:'m1',usage:2,basePrice:4,coefficient:1.5}],
  fees:{lossPercent:5,labor:11,outsourcing:7,fixed:6,rack:4,plating:2},includeRack:true,
  units:[{id:'m1',unit:'对'}]
 });
 assert.deepEqual(adjusted.materialAmounts,[12,4]);
 assert.equal(adjusted.pendingUnits,1,'改已确认单位不应消掉另一行的待核标记');
 assert.equal(adjusted.amounts.material,16);
 assert.equal(adjusted.amounts.loss,0.8);
 assert.equal(adjusted.amounts.plating,2);
 closeTo(adjusted.amounts.cost,46.8);
 closeTo(adjusted.amounts.cny,58.5);
 const zeroMaterial=await simulate({materialEdits:[{id:'m1',basePrice:0}]});
 assert.deepEqual(zeroMaterial.materialAmounts,[0,4]);
 closeTo(zeroMaterial.amounts.cost,13.4);
 const clearMaterial=await simulate({materialEdits:[{id:'m1',basePrice:null}]});
 assert.deepEqual(clearMaterial.materialAmounts,[null,4]);
 assert.equal(clearMaterial.amounts.cost,null);
 assert.equal(clearMaterial.amounts.cny,null);
 assert.deepEqual(await simulate({}),result.trial,'撤销本轮修改须恢复原材料试算，不能复用改价缓存');
 pass('可改已确认单位、材料用量和单价、系数、损耗和费用，零价与清空分开处理，恢复后沿用原值');

 const discounted=await simulate({discountPercent:10,fx:8});
 assert.equal(discounted.sale.targetCny,25);
 assert.equal(discounted.sale.targetUsd,25/8);
 assert.equal(discounted.sale.unitCny,25);
 assert.equal(discounted.sale.unitUsd,25/8);
 assert.equal(discounted.amounts.cny,22.5);
 assert.equal(discounted.amounts.usd,22.5/8);
 assert.equal(discounted.sale.grossProfit,2.5);
 closeTo(discounted.sale.grossMarginPercent,100/9);
 const priceOverride={currency:'CNY',unitPrice:40};
 const manual=await simulate({priceOverride,marginPercent:50,fx:8,discountPercent:25,fees:{...defaults.fees,labor:7}});
 assert.equal(manual.amounts.cost,24);
 assert.equal(manual.sale.targetCny,48);
 assert.equal(manual.sale.unitCny,40);
 assert.equal(manual.sale.unitUsd,5);
 assert.equal(manual.amounts.cny,30);
 assert.equal(manual.amounts.usd,3.75);
 assert.equal(manual.sale.grossProfit,6);
 closeTo(manual.sale.grossMarginPercent,20);
 const fromUsd={priceOverride:{currency:'USD',unitPrice:3},discountPercent:10,marginPercent:null};
 const below=await simulate(fromUsd);
 assert.equal(below.sale.targetCny,null);
 assert.equal(below.sale.unitCny,21);
 closeTo(below.amounts.cny,18.9);
 closeTo(below.sale.grossProfit,-1.1);
 closeTo(below.sale.grossMarginPercent,-1.1/18.9*100);
 const newRate=await simulate({...fromUsd,fx:8});
 assert.equal(newRate.sale.unitUsd,3);
 closeTo(newRate.amounts.usd,2.7);
 closeTo(newRate.amounts.cny,21.6);
 const restored=await simulate({priceOverride:null,marginPercent:25,discountPercent:10});
 closeTo(restored.sale.unitCny,20/0.75);
 closeTo(restored.amounts.cny,24);
 closeTo(restored.amounts.usd,24/7);
 const markup=await simulate({pricingBasis:'markup',markupPercent:30,marginPercent:20});
 closeTo(markup.sale.targetMarginPercent,30/130*100);
 closeTo(markup.sale.targetMarkupPercent,30);
 closeTo(markup.amounts.cny,26);
 closeTo(restored.sale.targetMarkupPercent,100/3);
 const finalQuote={currency:'USD',unitPrice:4,stage:'final'};
 const lock=await simulate({priceOverride:finalQuote,fx:8,discountPercent:20});
 closeTo(lock.amounts.cny,32);
 closeTo(lock.sale.unitUsd,5);
 closeTo(lock.sale.unitCny,40);
 closeTo(lock.sale.grossMarginPercent,37.5);
 const changedCost=await simulate({priceOverride:finalQuote,fees:{...defaults.fees,labor:7},fx:8,discountPercent:0});
 closeTo(changedCost.amounts.cny,32);
 closeTo(changedCost.sale.unitUsd,4);
 closeTo(changedCost.sale.targetCny,30);
 closeTo(changedCost.sale.grossMarginPercent,25);
 assert.equal(below.issues.some(t=>t.includes('低于工程成本')),true);
 const breakEven=await simulate({priceOverride:{currency:'USD',unitPrice:1.4},
  fees:{...defaults.fees,lossPercent:0,plating:0,labor:1.8,outsourcing:0,fixed:0},
  materialEdits:[{id:'m1',basePrice:4}]});
 assert.equal(breakEven.amounts.cost,9.8);
 assert.equal(breakEven.sale.grossProfit,0);
 assert.equal(breakEven.sale.grossMarginPercent,0);
 assert(!breakEven.issues.some(t=>t.includes('低于工程成本')));
 pass('目标毛利产生折前建议价，手填单价锁定币种，折后价计算实际毛利，恢复自动时按当前目标和折扣重算');

 const missingRate=await simulate({...fromUsd,fx:null});
 closeTo(missingRate.amounts.usd,2.7);
 assert.equal(missingRate.amounts.cny,null);
 assert.equal(missingRate.sale.grossProfit,null);
 const missingCost=await simulate({priceOverride,fx:null,fees:{...defaults.fees,labor:null},discountPercent:10});
 assert.equal(missingCost.amounts.cny,36);
 assert.equal(missingCost.amounts.usd,null);
 assert.equal(missingCost.amounts.cost,null);
 assert.equal(missingCost.sale.grossMarginPercent,null);
 assert.equal(missingCost.sale.grossProfit,null);
 const missingDiscount=await simulate({discountPercent:null});
 assert.equal(missingDiscount.sale.unitCny,25);
 assert.equal(missingDiscount.amounts.cny,null);
 assert.equal(missingDiscount.amounts.usd,null);
 assert.equal(missingDiscount.sale.grossProfit,null);
 for(const change of [{discountPercent:100},{priceOverride:{currency:'CNY',unitPrice:0}}]){
  const free=await simulate(change);
  assert.equal(free.amounts.cny,0);
  assert.equal(free.amounts.usd,0);
  assert.equal(free.sale.grossProfit,-20);
  assert.equal(free.sale.grossMarginPercent,null);
 }
 for(const invalid of [
  {priceOverride:finalQuote,discountPercent:100},{pricingBasis:'other'},{pricingBasis:'markup',markupPercent:-1},
  {discountPercent:-1},{discountPercent:101},{marginPercent:100},{fx:0},
  {priceOverride:{currency:'EUR',unitPrice:1}},{priceOverride:{currency:'USD',unitPrice:-1}},
  {priceOverride:{...priceOverride,grossProfit:9}},{sale:manual.sale},
  {fees:{...defaults.fees,labor:-1}},{fees:{...defaults.fees,fixed:0.0000001}},
  {materialEdits:[{id:'m1',basePrice:0.0000001}]},{materialEdits:[{id:'m1',coefficient:-1}]},
  {materialEdits:[{id:'m1',usage:1e-16}]},
  {materialEdits:[{id:'unrelated',usage:1}]},{materialEdits:[{id:'m1',amount:0}]},
  {materialEdits:[{id:'m1',usage:2},{id:'m1',usage:1}]}
 ]){
  assert.equal((await call(preview,{...defaults,...invalid},engineer)).status,400,JSON.stringify(invalid));
 }
 assert.deepEqual(await ok(detail(source.id),undefined,engineer),result);
 assert.deepEqual(rawRecords(),before);
 pass('人工单价和费用只参与本轮试算，拒绝重复、越界、超精度和伪造结果，缺值或零价不虚构毛利率');

 const check=sourceFixture(a,{id:'source-derived',marginPercent:null,fx:null,unpricedCount:2,
  original:{...source.original,cost:21,cny:30,usd:4}});
 rawInsert(check);
 const review=await ok(detail(check.id),undefined,engineer);
 assert.equal(review.source.unpricedCount,2);
 assert.equal(review.derived.length,3);
 assert.equal(review.input.includeRack,true);
 assert.equal(review.input.marginPercent,30);
 assert.equal(review.input.fx,7.5);
 for(const [field,value] of Object.entries(check.original)){
  const actual=review.trial.amounts[field];
  assert(Number.isFinite(actual)&&Math.abs(actual-value)<1e-10,'来源未舍入值应与原工程金额一致 '+field);
 }
 assert.deepEqual((await ok(preview,review.input,engineer)).amounts,review.trial.amounts);
 const explicit=sourceFixture(a,{...check,version:2,rackIncluded:false,marginPercent:0,fx:8});
 rawUpdate(explicit);
 const revised=await ok(detail(check.id),undefined,engineer);
 assert.deepEqual(revised.derived,[]);
 assert.equal(revised.trial.amounts.cost,20);
 assert.equal(revised.trial.amounts.cny,20);
 assert.equal(revised.trial.amounts.usd,2.5);
 assert.equal((await call(preview,review.input,engineer)).status,409);
 const noFx=await ok(preview,{...revised.input,fx:null},engineer);
 assert.equal(noFx.amounts.cny,20);
 assert.equal(noFx.amounts.usd,null);
 const partial={...explicit,version:3,materials:explicit.materials.map((row,i)=>({...row,basePrice:i?null:7}))};
 rawUpdate(partial);
 const incomplete=await ok(detail(check.id),undefined,engineer);
 assert.deepEqual(incomplete.trial.materialAmounts,[7,null]);
 assert.equal(incomplete.trial.amounts.material,null);
 assert.equal(incomplete.trial.amounts.cost,null);
 assert.equal(incomplete.trial.amounts.plating,3);
 assert.equal(incomplete.trial.amounts.cny,null);
 const pendingPlate={...explicit,version:4,plating:{...explicit.plating,mode:'pending'}};
 rawUpdate(pendingPlate);
 const plating=await ok(detail(check.id),undefined,engineer);
 assert.equal(plating.trial.amounts.material,10);
 assert.equal(plating.trial.amounts.plating,null);
 assert.equal(plating.trial.amounts.cost,null);
 assert.equal((await call(preview,{...plating.input,plating:explicit.plating},engineer)).status,400);
 const repeatInput={...plating.input,plating:{...pendingPlate.plating,mode:'repeat',yieldPercent:80,rework:2,extra:5,scrap:5}};
 const repeated=await ok(preview,repeatInput,engineer);
 assert.equal(repeated.amounts.plating,3.6);
 assert.equal(repeated.amounts.cost,20.6);
 const revisedFirst=await ok(preview,{...repeatInput,fees:{...repeatInput.fees,plating:4}},engineer);
 closeTo(revisedFirst.amounts.plating,4.6);
 closeTo(revisedFirst.amounts.cost,21.6);
 const largerBatch=await ok(preview,{...repeatInput,quantity:200,marginPercent:20},engineer);
 closeTo(largerBatch.amounts.plating,3.55);
 closeTo(largerBatch.amounts.cost,20.55);
 closeTo(largerBatch.amounts.cny,25.6875);
 closeTo(largerBatch.sale.productCny,25.69*200);
 assert.deepEqual(rawRecords().find(r=>r.id===check.id),pendingPlate);
 const micro={...explicit,version:5,materials:[0.00000049,0.000001].map((usage,i)=>({
  ...source.materials[i],usage,basePrice:1_000_000
 }))};
 rawUpdate(micro);
 const {trial:precision,input:microInput}=await ok(detail(check.id),undefined,engineer);
 assert.deepEqual(precision.materialAmounts,[null,1]);
 assert.equal(precision.amounts.cost,null);
 assert(precision.issues.some(reason=>reason.includes('6 位小数')));
 const corrected=await ok(preview,{...microInput,materialEdits:[{id:'m1',usage:0.000001}]},engineer);
 assert.deepEqual(corrected.materialAmounts,[1,1]);
 closeTo(corrected.amounts.cost,11.2);
 assert.deepEqual(rawRecords().find(r=>r.id===check.id),micro);
 pass('打开来源自动核出挂具、毛利和汇率建议，明确的原参数优先，缺价、缺汇率和待定电镀仅阻断依赖它们的金额');
 const save='ie-quote-source-save';
 const imported=sourceFixture(a,{id:'source-no-id',customerAccountId:'',customerName:'合成来源客户Ａ',
  historyPrice:{currency:'USD',unitPrice:4},tooling:{mode:'separate',amountCny:70}});
 rawInsert(imported);
 const open=()=>ok(detail(imported.id),undefined,engineer);
 const fresh=await open();
 assert.equal(fresh.source.customerAccountId,a.id);
 assert.equal(fresh.draft,null);
 assert.deepEqual(fresh.source.historyPrice,imported.historyPrice);
 assert.equal(fresh.input.priceOverride,null);
 assert.equal(fresh.input.toolingCny,70);
 assert.equal(fresh.trial.amounts.cost,20);
 assert.equal(fresh.trial.amounts.cny,25,'保留目标毛利试算，不能将原业务价覆盖建议价');
 assert.equal(fresh.trial.sale.totalCny,2570);
 assert.equal(fresh.trial.sale.totalUsd,367);
 assert.equal((await simulate({})).sale.totalCny,2500);
 assert.equal((await call(preview,{...defaults,toolingCny:20},engineer)).status,400);
 const needsTool=await ok(preview,{...fresh.input,toolingCny:null},engineer);
 assert.equal(needsTool.sale.totalCny,null);
 assert.equal(needsTool.sale.totalUsd,null);
 assert.equal(needsTool.amounts.cost,20);
 const historyInput={...fresh.input,priceOverride:{...fresh.source.historyPrice,stage:'final'},toolingCny:140,
  discountPercent:10,units:[{id:'m2',unit:'个',reason:'按原件'}],materialEdits:[{id:'m1',basePrice:8}]};
 const calculated=await ok(preview,historyInput,engineer);
 assert.equal(calculated.amounts.cost,22.2);
 assert.equal(calculated.amounts.cny,28);
 assert.equal(calculated.amounts.usd,4);
 closeTo(calculated.sale.grossProfit,5.8);
 assert.equal(calculated.sale.totalCny,2940);
 assert.equal(calculated.sale.totalUsd,420);
 pass('未绑定来源按唯一有效客户编号与全名匹配，保留历史人工价，单列模具仅计整单一次且不改变毛利');

 const attempt={basisKey:fresh.basisKey,draftVersion:0,input:historyInput};
 const untouched=rawRecords();
 assert.equal((await call(save,attempt,other)).status,403);
 assert.equal((await scoped(save,attempt,'unknown-team')).status,403);
 assert.equal((await scoped(save,attempt,'__ungrouped')).status,403);
 assert.equal((await call(save,{...attempt,basisKey:'0'.repeat(64)},engineer)).status,409);
 assert.equal((await call(save,{...attempt,input:{...historyInput,version:2}},engineer)).status,409);
 assert.equal((await call(save,{...attempt,trial:calculated},engineer)).status,400);
 assert.equal((await call(save,{...attempt,input:{...historyInput,cost:1}},engineer)).status,400);
 assert.equal((await call(save,{...attempt,input:{...historyInput,materialEdits:[{id:'absent',basePrice:0}]}},engineer)).status,400);
 assert.deepEqual(rawRecords(),untouched);
 const stored=await ok(save,attempt,engineer);
 assert.equal(stored.draft.version,1);
 assert.deepEqual(stored.input,historyInput);
 assert.deepEqual(stored.initial,fresh.initial);
 assert.deepEqual(stored.trial,calculated);
 assert.deepEqual(await open(),stored);
 const index=(await ok(list,undefined,engineer)).items.find(r=>r.id===imported.id);
 assert.equal(index.draftVersion,1);
 assert.equal(index.pendingUnits,0);
 const afterSave=rawRecords();
 const updates=afterSave.filter(r=>!untouched.some(before=>before.id===r.id));
 assert.deepEqual(updates.map(r=>r.kind).sort(),['audit','ie_quote_source_draft','ie_quote_source_revision']);
 assert.deepEqual(afterSave.filter(r=>untouched.some(before=>before.id===r.id)),untouched);
 const v1=updates.find(row=>row.kind==='ie_quote_source_revision');
 assert.equal(v1.formula,'ie-source-cost-v2');
 assert.equal(v1.source.customerAccountId,a.id);
 assert.equal(v1.updatedById,policy.engineerMemberId);
 assert.deepEqual(await ok(save,attempt,engineer),stored);
 assert.deepEqual(await ok(save,{...attempt,draftVersion:1},engineer),stored);
 assert.equal((await call(save,{...attempt,input:fresh.input},engineer)).status,409);
 assert.deepEqual(rawRecords(),afterSave);
 pass('核价草稿与预览、重新读取完全一致，保留单位和计费依据，拒绝过期、越权、伪造金额，重复提交不增加版本');

 const update={...attempt,draftVersion:1,input:{...fresh.input,materialEdits:[{id:'m1',basePrice:null}]}};
 const v2=await ok(save,update,engineer);
 assert.equal(v2.draft.version,2);
 assert.equal(v2.trial.amounts.cost,null,'待核材料不得按旧公式补零');
 assert.equal(v2.trial.amounts.cny,null);
 assert.deepEqual(await open(),v2);
 assert.deepEqual(rawRecords().find(r=>r.id===v1.id),v1);
 assert.equal((await call(save,attempt,engineer)).status,409);
 const reset=await ok(save,{...attempt,draftVersion:2,input:fresh.input},engineer);
 assert.deepEqual(reset.trial,fresh.trial);
 assert.equal(reset.trial.amounts.cny,25,'来源草稿不得套用标准成本乘 1.3');
 const baseline=rawRecords();
 rawUpdate({...imported,labor:99});
 assert.equal((await call(detail(imported.id),undefined,engineer)).status,409);
 assert.equal((await call(save,{...attempt,draftVersion:3},engineer)).status,409);
 rawUpdate(imported);
 assert.deepEqual(rawRecords(),baseline);
 rawUpdate({...imported,version:2});
 const next=await open();
 assert.equal(next.draft,null);
 assert.deepEqual(next.input.units,[]);
 assert.equal((await call(save,attempt,engineer)).status,409);
 rawUpdate(imported);
 assert.deepEqual(rawRecords(),baseline);
 pass('来源重置可恢复 20 元成本对应 25 元建议价，历史版本不可变，更换来源版本不会误用其他版本单位及价格');

 const library='ie-quote-library';
 const libraryUrl=(kind,id,version,lineId='')=>library+'?'+new URLSearchParams({kind,id,version:String(version),lineId});
 const {items:rows}=await ok(library,undefined,engineer);
 const engineering=rows.filter(r=>r.kind==='engineering'&&r.id===quote.id);
 assert.equal(engineering.filter(r=>r.version===quote.version).length,quote.lines.length);
 assert.deepEqual(engineering.filter(r=>r.version===old.version).map(r=>r.lineId),['old']);
 assert.equal((await ok(libraryUrl('engineering',quote.id,old.version,'old'),undefined,engineer)).row.number,draft.quoteNo);
 assert.equal((await call(libraryUrl('engineering',quote.id,old.version,'exact'),undefined,engineer)).status,403);
 const revisions=rows.filter(r=>r.kind==='draft'&&r.id===v1.draftId).sort((a,b)=>a.version-b.version);
 assert.deepEqual(revisions.map(r=>r.cny),[28,null,25]);
 const originalRow=rows.find(r=>r.kind==='source'&&r.id===imported.id);
 assert.equal(originalRow.sourceId,imported.id);
 assert.equal(originalRow.breakdown.material,10);
 assert.equal(originalRow.breakdown.loss,1);
 assert.equal(originalRow.breakdown.unitPrice,4);
 assert.equal(originalRow.breakdown.currency,'USD');
 assert.equal(originalRow.breakdown.fx,7);
 assert(revisions.every(r=>r.sourceId===imported.id));
 assert.equal(revisions[0].breakdown.material,12);
 assert.equal(revisions[0].breakdown.loss,1.2);
 assert.equal(revisions[0].breakdown.plating,3);
 assert.equal(revisions[0].breakdown.fixed,2);
 assert.equal(revisions[0].breakdown.labor,3);
 assert.equal(revisions[0].breakdown.outsourcing,1);
 assert.equal(revisions[0].breakdown.unitPrice,calculated.amounts.usd);
 assert.equal(revisions[1].breakdown.material,null);
 assert.equal(revisions[1].breakdown.unitPrice,null);
 assert.equal(revisions[2].breakdown.material,originalRow.breakdown.material);
 assert.equal(revisions[2].breakdown.marginPercent,fresh.trial.sale.targetMarginPercent);
 assert(engineering.every(r=>!r.sourceId&&!r.breakdown));
 const first=await ok(libraryUrl('draft',v1.draftId,1),undefined,engineer);
 assert.deepEqual(first.row,revisions[0]);
 assert.equal(first.materials[0].basePrice,8);
 assert.equal(first.materials[1].unit,'个');
 assert.equal(first.fields.find(f=>f.label==='总额（元）').value,2940);
 assert.equal(first.fields.find(f=>f.label==='核价规则').value,v1.formula);
 assert.equal((await ok(libraryUrl('source',imported.id,1),undefined,engineer)).row.date,'');
 assert.equal((await call(library,undefined,other)).status,403);
 assert.equal((await call(library+'?kind=draft',undefined,engineer)).status,400);
 assert.equal((await scoped(libraryUrl('source',second.id,1))).status,403);
 assert.equal((await scoped(libraryUrl('draft',v1.draftId,1),undefined,'__ungrouped')).status,403);
 assert(!JSON.stringify(await (await scoped(library)).json()).includes(b.customerCode));
 assert(!JSON.stringify(rows).includes(marker));
 assert.deepEqual(rawRecords(),baseline);
 pass('报价库去除当前工程报价与同版快照重复，历史按当时的价格、单位和费用只读，列表与详情均受工作组权限约束');

 const incoming='ie-quote-source-import',sha256='b'.repeat(64),sourceId='ie_source_'+sha256+'_1';
 const incomingSource=sourceFixture(a,{customerAccountId:'',sha256,id:sourceId,sourceUpdatedDate:'2026-01-02'});
 const post={sources:[incomingSource]};
 assert.equal((await call(incoming,post,engineer)).status,403);
 assert.equal((await call(incoming,post,other)).status,403);
 assert.equal((await call(incoming,{sources:[source]})).status,400);
 assert.equal((await call(incoming,{sources:[{...incomingSource,sourceUpdatedDate:'2026-02-30'}]})).status,400);
 assert.equal((await call(incoming,{sources:[{...incomingSource,materials:[{...incomingSource.materials[0],internal:marker}]}]})).status,400);
 assert.equal((await ok(incoming,{sources:[{...incomingSource,customerName:b.customer}]})).unmatched,1);
 assert.equal((await (await scoped(incoming,post,'__ungrouped')).json()).unmatched,1);
 const batchWithDuplicates={sources:[incomingSource,incomingSource]};
 const duplicateCheck=await ok(incoming,batchWithDuplicates);
 assert.equal(duplicateCheck.conflicts,2);
 assert.equal((await call(incoming,{...batchWithDuplicates,previewKey:duplicateCheck.previewKey})).status,409);
 const checked=await ok(incoming,post);
 assert.equal(checked.preview,true);
 assert.equal(checked.ready,1);
 assert.equal(checked.inserted,0);
 const confirmed={...post,previewKey:checked.previewKey};
 assert.equal((await call(incoming,{...confirmed,sources:[{...incomingSource,labor:99}]})).status,409);
 assert.equal((await scoped(incoming,confirmed)).status,409);
 assert.deepEqual(rawRecords(),baseline);
 assert.equal((await ok(incoming,confirmed)).inserted,1);
 const accepted=rawRecords();
 assert.equal(accepted.find(r=>r.id===sourceId).customerAccountId,a.id);
 assert.equal((await ok(libraryUrl('source',sourceId,1),undefined,engineer)).row.date,'2026-01-02');
 const replay=await ok(incoming,confirmed);
 assert.equal(replay.existing,1);
 assert.equal(replay.inserted,0);
 const changed={sources:[{...incomingSource,labor:99}]};
 const conflict=await ok(incoming,changed);
 assert.equal(conflict.conflicts,1);
 assert.equal((await call(incoming,{...changed,previewKey:conflict.previewKey})).status,409);
 assert.deepEqual(rawRecords(),accepted);
 pass('历史报价接收仅管理员可预检和确认，跳过未匹配客户，保留原日期，重传不增量，同源冲突不覆盖');

 {
  const lookup='ie-quote-price-lookup',catalogSave='ie-quote-catalog-save',priceImport='ie-quote-price-import';
  const material=source.materials[0];
  const supplierPrice={
   category:'material',name:material.name,specification:material.specification,materialCode:'SYN-901',
   supplier:'合成速查供应商',supplierCode:'SYN-SUP-1',unit:'对',basePrice:2.26,standardSeconds:null,
   priceSource:'合成供应商报价',effectiveDate:'2020-01-01',active:true,minimumQuantity:50,
   currency:'USD',exchangeRateCnyPerUnit:7,taxBasis:'inclusive',taxRate:0.13
  };
  const designated={...supplierPrice,customerAccountId:a.id};
  const initial=(await ok(catalogSave,designated,engineer)).catalog;
  const held=(await ok(catalogSave,{...designated,supplierCode:'SYN-SUP-2',hold:true},engineer)).catalog;
  const hidden=(await ok(catalogSave,{...supplierPrice,customerAccountId:b.id},engineer)).catalog;
  const entry={code:'SYN901-L',name:material.name,specification:material.specification,unit:material.unit,usage:1};
  const query={customerAccountId:a.id,quantity:100,lines:[entry],index:0};
  const beforeLookup=rawRecords();
  assert.equal((await call(lookup,query,other)).status,403);
  assert.equal((await scoped(lookup,{...query,customerAccountId:b.id})).status,403);
  assert.equal((await call(lookup,{...query,customerAccountId:inactive.id},engineer)).status,403);
  for(const invalid of [{index:1},{targets:[0]},{index:undefined,targets:[0,0]},{lines:[{...entry,netPrice:0}]}]){
   assert.equal((await call(lookup,{...query,...invalid},engineer)).status,400);
  }
  const response=await scoped(lookup,query);
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const {items}=await response.json();
  assert.deepEqual(items.map(x=>x.id),[initial.id,held.id]);
  const [choice,pending]=items;
  assert.equal(choice.netPrice,7);
  assert.equal(choice.factor,0.5);
  assert.equal(choice.code,entry.code);
  assert.equal(choice.exclusive,true);
  assert.equal(choice.recommended,true);
  assert.equal(pending.netPrice,null);
  assert.equal(pending.status,'待核实');
  assert(!JSON.stringify(items).includes(hidden.id));
  assert.deepEqual((await ok(lookup,query,engineer)).items,items);
  const batch={customerAccountId:a.id,quantity:50,lines:[entry,{...entry,code:'SYN901-R'},{...entry,code:''}],targets:[0,1,2]};
  assert.deepEqual((await ok(lookup,batch,engineer)).items.map(x=>[x.index,x.netPrice]),[[0,7],[1,7]]);
  assert.deepEqual((await ok(lookup,{...batch,quantity:49},engineer)).items,[]);
  assert.deepEqual(rawRecords(),beforeLookup);
  pass('供应商速查只读且按客户、工作组和角色隔离，拒绝重复行，按对合并左右件核实起订量并折算含税外币价');

  const adopted={id:'priced',name:choice.name,specification:choice.specification,unit:entry.unit,usage:1,coefficient:1,
   materialCode:choice.code,basePrice:choice.netPrice,notApplicable:false,catalogId:choice.id,
   catalogVersion:choice.version,priceSource:choice.priceSource};
  const engineeringInput=(patch={})=>({...draft,quoteNo:'IE-SYN-PRICE',lines:[line('price-row','C01',{materials:[{...adopted,...patch}]})]});
  const formalSave='ie-quote-save';
  for(const invalid of [{basePrice:8},{catalogVersion:20},{priceSource:'篡改依据'},{catalogId:hidden.id},
   {catalogId:held.id,priceSource:pending.priceSource},{unit:'对'},{materialCode:'SYN-902'},{specification:'其他规格'}]){
   assert.equal((await call(formalSave,engineeringInput(invalid),engineer)).status,400);
  }
  const sourceDetail=await ok(detail(sourceId),undefined,engineer);
  const offer={id:choice.id,version:choice.version,code:choice.code,priceSource:choice.priceSource};
  const edit={id:material.id,basePrice:choice.netPrice,offer};
  const priced={...sourceDetail.input,materialEdits:[edit]};
  const sourceSave={draftVersion:0,basisKey:sourceDetail.basisKey,input:priced};
  for(const invalid of [{basePrice:8},{offer:{...offer,priceSource:'篡改依据'}},{offer:{...offer,id:hidden.id}},
   {offer:{...offer,version:20}},{offer:{...offer,code:'SYN-902'}}]){
   const input={...priced,materialEdits:[{...edit,...invalid}]};
   assert.equal((await call(preview,input,engineer)).status,400);
   assert.equal((await call(save,{...sourceSave,input},engineer)).status,400);
  }
  assert.equal((await call(save,{...sourceSave,input:{...priced,quantity:99}},engineer)).status,400);
  assert.equal((await call(preview,{...priced,quantity:99},engineer)).status,400);
  assert.deepEqual(rawRecords(),beforeLookup);
  const formal=await seedQuote(engineeringInput(),engineer);
  assert.equal(formal.costs.lines[0].material,7);
  assert.equal(formal.lines[0].materials[0].catalogId,choice.id);
  const saved=await ok(save,sourceSave,engineer);
  assert.equal(saved.trial.materialAmounts[0],7);
  assert.equal(saved.trial.amounts.cost,21.1);
  assert.deepEqual(saved.input.materialEdits,[edit]);
  const afterAdoption=rawRecords();
  assert.deepEqual(await ok(save,sourceSave,engineer),saved);
  assert.deepEqual(rawRecords(),afterAdoption);
  pass('工程材料与来源核价均按目录版本、币种、税率、单位和数量复验，拒绝跨客户、伪造金额或依据，重复保存不新增快照');

  const revised={...designated,id:initial.id,version:initial.version,basePrice:4.52};
  assert.equal((await ok(catalogSave,revised,engineer)).catalog.version,2);
  const nextChoice=(await ok(lookup,query,engineer)).items.find(item=>item.recommended);
  assert.equal(nextChoice.netPrice,14);
  assert.equal(nextChoice.version,2);
  assert.equal((await call(formalSave,{...engineeringInput(),quoteNo:'IE-SYN-STALE'},engineer)).status,400);
  const continued=(await ok(formalSave,{...engineeringInput(),id:formal.id,version:formal.version,notes:'仍按原价'},engineer)).quote;
  assert.equal(continued.costs.lines[0].material,7);
  const updated=await ok(save,{...sourceSave,draftVersion:saved.draft.version,input:{...priced,marginPercent:25}},engineer);
  assert.deepEqual(updated.input.materialEdits,[edit]);
  assert.equal(updated.trial.materialAmounts[0],7);
  assert.equal((await ok(preview,updated.input,engineer)).materialAmounts[0],7);
  assert.equal((await ok(libraryUrl('engineering',formal.id,formal.version,'price-row'),undefined,engineer)).materials[0].basePrice,7);
  const savedDraft=afterAdoption.find(r=>r.kind==='ie_quote_source_draft'&&r.sourceId===sourceId);
  const historic=(await ok(libraryUrl('draft',savedDraft.id,1),undefined,engineer)).materials[0];
  assert.equal(historic.basePrice,7);
  assert.equal(historic.priceSource,choice.priceSource);
  assert.equal(historic.materialCode,choice.code);
  pass('供应商目录调价后新单不能冒用旧价，已采用的工程单和来源草稿继续使用原版，历史回看保留折算单价');

  const incoming={...supplierPrice,externalId:'synthetic-offer-1',customerCode:a.customerCode,customerName:a.customer,
   materialCode:'SYN-903'};
  const unmatched={...incoming,externalId:'synthetic-offer-2',customerName:b.customer};
  const body={offers:[incoming,unmatched]};
  const beforeImport=rawRecords();
  assert.equal((await call(priceImport,body,engineer)).status,403);
  assert.equal((await call(priceImport,{offers:[{...incoming,customerAccountId:a.id}]})).status,400);
  const preflight=await ok(priceImport,body);
  assert.equal(preflight.ready,1);
  assert.equal(preflight.unmatched,1);
  assert.equal(preflight.inserted,0);
  const confirmed={...body,previewKey:preflight.previewKey};
  assert.equal((await call(priceImport,{...confirmed,offers:[{...incoming,basePrice:99},unmatched]})).status,409);
  assert.deepEqual(rawRecords(),beforeImport);
  assert.equal((await ok(priceImport,confirmed)).inserted,1);
  const afterImport=rawRecords();
  const importedRows=afterImport.filter(r=>!beforeImport.some(prior=>prior.id===r.id));
  assert.deepEqual(importedRows.map(r=>r.kind).sort(),['audit','ie_quote_catalog','ie_quote_catalog_revision']);
  assert.equal(importedRows.find(r=>r.kind==='ie_quote_catalog').customerAccountId,a.id);
  assert.equal((await ok(priceImport,confirmed)).existing,1);
  const changed={offers:[{...incoming,basePrice:99}]};
  const conflict=await ok(priceImport,changed);
  assert.equal(conflict.conflicts,1);
  assert.equal((await call(priceImport,{...changed,previewKey:conflict.previewKey})).status,409);
  assert.deepEqual(rawRecords(),afterImport);
  pass('供应商价格接收先预检，按唯一客户增量写入目录及版本，跳过未匹配资料，重传幂等且同源冲突不覆盖');
 }
 {
  const url=detail(source.id)+'&artwork=1';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=','base64');
  const hash=createHash('sha256').update(png).digest('hex');
  const art={kind:'ie_quote_source_artwork',id:'ie_art_'+source.id,sourceId:source.id,
   sourceVersion:source.version,sourceSha256:source.sha256,sheetIndex:source.sheetIndex,
   customerAccountId:a.id,box:[0,0,1,1,1,1],description:'合成图片说明',rfq:'SYN-RFQ-ART',
   fileKey:'ie-quote-artwork/'+source.id+'/'+hash+'.png',sha256:hash};
  assert.equal((await scoped(url)).status,404);
  rawInsert(art);
  assert.equal((await scoped(url)).status,404,'索引存在但原件不存在时不返回来源明细');
  files.set(art.fileKey,png);
  const snapshot=rawRecords();
  const summary=(await (await scoped(list)).json()).items.find(r=>r.id===source.id);
  assert.deepEqual(summary.artworkBox,art.box);
  assert.equal(summary.description,art.description);
  assert.equal(summary.rfq,art.rfq);
  for(const data of [summary,await ok(detail(source.id),undefined,engineer),await ok(library,undefined,engineer)]){
   assert(!JSON.stringify(data).includes('fileKey'));
   assert(!JSON.stringify(data).includes(hash));
  }
  const picture=await scoped(url);
  assert.equal(picture.status,200);
  assert.equal(picture.headers.get('Content-Type'),'image/png');
  assert.equal(picture.headers.get('X-Content-Type-Options'),'nosniff');
  assert.equal(picture.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
  assert.match(picture.headers.get('Cache-Control'),/no-store/);
  assert.match(picture.headers.get('Vary'),/X-Workspace-Team/i);
  assert.deepEqual(Buffer.from(await picture.arrayBuffer()),png);
  assert.equal((await call(url,undefined,other)).status,403);
  assert.equal((await scoped(url,undefined,'__ungrouped')).status,403);
  assert.equal((await scoped(detail(second.id)+'&artwork=1')).status,403);
  assert.equal((await scoped(url+'&id='+second.id)).status,400);
  assert.deepEqual(rawRecords(),snapshot);
  for(const mismatch of [{customerAccountId:b.id},{sourceId:second.id},{sourceVersion:source.version+1},
   {sheetIndex:source.sheetIndex+1},{sourceSha256:'9'.repeat(64)}]){
   rawUpdate({...art,...mismatch});
   assert.equal((await scoped(url)).status,404);
   const item=(await (await scoped(list)).json()).items.find(r=>r.id===source.id);
   assert.equal(item.artworkBox,undefined);
   assert.equal(item.description,undefined);
   assert.equal(item.rfq,undefined);
  }
  for(const invalid of [{box:[0,0,1,1,0,0]},{fileKey:'unrelated/'+hash+'.png'}]){
   rawUpdate({...art,...invalid});
   assert.equal((await scoped(url)).status,404);
   assert.equal((await (await scoped(list)).json()).items.find(r=>r.id===source.id).artworkBox,undefined);
  }
  rawUpdate(art);
  const corrupt=Buffer.from(png);
  corrupt[corrupt.length-1]^=1;
  files.set(art.fileKey,corrupt);
  assert.equal((await scoped(url)).status,409);
  files.set(art.fileKey,png);
  assert.deepEqual(rawRecords(),snapshot);
  pass('来源彩图按授权客户、工作组、原件摘要、工作表与版本隔离，清单不泄露存储键，拦截缺图与损坏原件');
 }
 await testLegacyImport({call,ok,scoped,pass,rawRecords,rawInsert,rawUpdate,files,engineer,other,customer:a});
}
