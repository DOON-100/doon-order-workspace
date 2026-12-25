export type IeFormulaVersion='ie-cost-v2-line-loss'|'ie-cost-v3-excel'|'ie-cost-v4-manual'|'ie-cost-v5-material-checklist'|'ie-cost-v6-source-excel';
export type IeSourceFormula={version:'ie-source-excel-v1';sourceFilename:string;sourceSha256:string;costExchangeRateCnyPerUsd:number|null;quoteExchangeRateCnyPerUsd:number|null;finalExchangeRateCnyPerUsd:number|null;factoryMarkupRate:number|null;resultBasis:'source-C73-D73'};
export type IeManualAdjustment={target:string;value:number;reason:string;sourceSignature:string};
export type IeAdjustmentCell={target:string;label:string;automaticValue:number|null;effectiveValue:number|null;sourceSignature:string;adjustment?:IeManualAdjustment;stale:boolean;applied:boolean};
export const ieIndirectCosts=[['indirectLabor','间接人工',5],['rent','房租',3],['water','水费',.2],['electricity','电费',2],['depreciation','折旧',2],['supplies','辅料',1.5]] as const;
type IndirectCostKey=typeof ieIndirectCosts[number][0];
const lineAdjustmentKeys=['material','materialLoss','materialWithLoss','process','plating','outsourcing','outsourcingTotal',...ieIndirectCosts.map(([key])=>key),'indirect','laborTotal','productionCost','productionCostUsd','factoryPriceCny','factoryPriceUsd'] as const;
export type IeLineAdjustmentKey=typeof lineAdjustmentKeys[number];
const targetPart=(value:string)=>encodeURIComponent(value);
export const ieAdjustmentTargets={material:(lineId:string,rowId:string)=>`line:${targetPart(lineId)}:material:${targetPart(rowId)}:amount`,process:(lineId:string,rowId:string)=>`line:${targetPart(lineId)}:process:${targetPart(rowId)}:amount`,outsourcing:(lineId:string,rowId:string)=>`line:${targetPart(lineId)}:outsourcing:${targetPart(rowId)}:amount`,line:(lineId:string,key:IeLineAdjustmentKey)=>`line:${targetPart(lineId)}:${key}`,tooling:'toolingChargeCny'};
export type IeCalculationInput={
 materialPricingMode?:'checklist';
 calculationMode?:'standard'|'source-excel-v1';
 sourceFormula?:IeSourceFormula;
 exchangeRateCnyPerUsd:number|null;
 lines:{id:string;model?:string;materials:{id?:string;name?:string;specification?:string;unit?:string;catalogId?:string;catalogVersion?:number|null;nameReference?:{catalogId:string;catalogVersion:number;entryId:string;nameUsage?:'part-v1'};priceSource?:string;basePrice:number|null;usage:number|null;coefficient:number|null;lossRate?:number;notApplicable:boolean}[];processes:{id?:string;name?:string;catalogId?:string;catalogVersion?:number|null;priceSource?:string;basePrice:number|null;difficulty:number|null;usage?:number|null;notApplicable:boolean}[];outsourcing:{id?:string;name?:string;part?:string;catalogId?:string;catalogVersion?:number|null;priceSource?:string;category:'plating'|'general';unitPrice:number|null;usage?:number|null;notApplicable:boolean}[]}[];
 tooling:{id?:string;toolingId?:string;name?:string;lineIds?:string[];chargeMode:string;amount:number|null;chargeQuoteId?:string;chargeVersion?:number|null}[];
 manualAdjustments?:IeManualAdjustment[];
 costs?:{formulaVersion?:string};
};
type AdjustmentRows={id:string;materials:{id?:string}[];processes:{id?:string}[];outsourcing:{id?:string}[]};
export function ieAdjustmentTargetSet(lines:AdjustmentRows[]){
 const targets=new Set([ieAdjustmentTargets.tooling]);
 for(const line of lines){
  for(const key of lineAdjustmentKeys)targets.add(ieAdjustmentTargets.line(line.id,key));
  line.materials.forEach((row,i)=>targets.add(ieAdjustmentTargets.material(line.id,row.id??String(i))));
  line.processes.forEach((row,i)=>targets.add(ieAdjustmentTargets.process(line.id,row.id??String(i))));
  line.outsourcing.forEach((row,i)=>targets.add(ieAdjustmentTargets.outsourcing(line.id,row.id??String(i))));
 }
 return targets;
}

// 普通备注、表头和附件不影响金额。目录版本、来源、调整依据与格位顺序均参与比对。
export function ieQuotePricingKey(fields:IeCalculationInput){
 const lines=fields.lines.map(({id,model,materials,processes,outsourcing})=>({id,model,materials,processes,outsourcing}));
 return JSON.stringify([ieCalculationVersion(fields),fields.exchangeRateCnyPerUsd,fields.sourceFormula,lines,fields.tooling,fields.manualAdjustments],
  (key,value)=>key==='notes'?undefined:value);
}

const SCALE=BigInt(1000000);
export const hasIeCostPrecision=(n:number)=>n===0||(
 Math.abs(n)>=0.000001&&Math.abs(n-Math.round(n*1e6)/1e6)<=Number.EPSILON*Math.max(1,Math.abs(n))*2
);
const micro=(v:number)=>BigInt(Math.round(v*1e6));
const div=(n:bigint,d:bigint)=>(n+d/BigInt(2))/d;
const out=(v:bigint)=>Number(v)/1e6;
const multiply=(values:number[],digits=6)=>{
 const scale=BigInt(10)**BigInt(digits),numerator=values.reduce((p,v)=>p*micro(v),BigInt(1));
 return Number(div(numerator*scale,SCALE**BigInt(values.length)))/Number(scale);
};
const sum=(values:number[])=>out(values.reduce((p,v)=>p+micro(v),BigInt(0)));
const cents=(value:number)=>Number(div(micro(value),BigInt(10000)))/100;
export {multiply as ieCostMultiply,sum as ieCostSum,cents as ieCostRoundCents};
export function ieCalculationVersion(fields:IeCalculationInput):IeFormulaVersion{
 if(fields.calculationMode==='source-excel-v1')return 'ie-cost-v6-source-excel';
 if(fields.calculationMode==='standard')return fields.materialPricingMode==='checklist'?'ie-cost-v5-material-checklist':fields.manualAdjustments===undefined?'ie-cost-v3-excel':'ie-cost-v4-manual';
 const saved=fields.costs?.formulaVersion;
 if(saved==='ie-cost-v2-line-loss'||saved==='ie-cost-v3-excel'||saved==='ie-cost-v4-manual'||saved==='ie-cost-v5-material-checklist'||saved==='ie-cost-v6-source-excel')return saved;
 if(fields.materialPricingMode==='checklist')return 'ie-cost-v5-material-checklist';
 return fields.manualAdjustments===undefined?'ie-cost-v3-excel':'ie-cost-v4-manual';
}
function signature(value:unknown){const text=JSON.stringify(value);let a=2166136261,b=2246822519;for(let i=0;i<text.length;i++){const code=text.charCodeAt(i);a=Math.imul(a^code,16777619);b=Math.imul(b^code,3266489917);}return 'ie-adjust-v1:'+(a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
const completeSum=(values:(number|null)[])=>values.some(v=>v===null)?null:sum(values as number[]);
export function calculateIeQuote(fields:IeCalculationInput){
 const formulaVersion=ieCalculationVersion(fields),excel=formulaVersion!=='ie-cost-v2-line-loss',sourceExcel=formulaVersion==='ie-cost-v6-source-excel',checklist=formulaVersion==='ie-cost-v5-material-checklist',manual=sourceExcel||checklist||formulaVersion==='ie-cost-v4-manual';
 const adjustmentCells:IeAdjustmentCell[]=[],warnings:string[]=[],tokens=new Map<string,[string,number|null,boolean]>();
 const sourceFormula=sourceExcel?fields.sourceFormula:undefined,positive=(value:number|null|undefined):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0;
 if(sourceExcel){warnings.push('已按原 Excel 公式生成工程报价，仍待 IE 工程师审核和修改；计算结果不表示已复核或已释放。');warnings.push('来源文件名与摘要为报价来源记录，不等同于服务器已核验原文件。');if(!sourceFormula||![sourceFormula.costExchangeRateCnyPerUsd,sourceFormula.quoteExchangeRateCnyPerUsd,sourceFormula.finalExchangeRateCnyPerUsd].every(positive)||sourceFormula.factoryMarkupRate===null)warnings.push('原表公式参数尚未填齐，相关币种报价暂不显示。');}
 const overrides=new Map((manual?fields.manualAdjustments||[]:[]).map(a=>[a.target,a]));
 const cell=(target:string,label:string,automaticValue:number|null,source:unknown,eligible=true)=>{
  const sourceSignature=signature(sourceExcel?[formulaVersion,sourceFormula?.sourceSha256||'',target,automaticValue,source]:[target,automaticValue,source]),adjustment=overrides.get(target),stale=!!adjustment&&(!eligible||adjustment.sourceSignature!==sourceSignature),applied=!!adjustment&&!stale;
  const effectiveValue=applied?adjustment!.value:automaticValue;
  adjustmentCells.push({target,label,automaticValue,effectiveValue,sourceSignature,...(adjustment?{adjustment}:{}),stale,applied});
  tokens.set(target,[sourceSignature,effectiveValue,applied]);return effectiveValue;
 };
 const token=(target:string)=>tokens.get(target),applied=(target:string)=>tokens.get(target)?.[2];
 const lines=fields.lines.map(l=>{
  const target=(key:IeLineAdjustmentKey)=>ieAdjustmentTargets.line(l.id,key),label=l.model||l.id;
  if(sourceExcel){const missingMaterials=l.materials.filter(r=>!r.notApplicable&&(r.basePrice===null||r.usage===null||r.coefficient===null)).length,missingProcesses=l.processes.filter(r=>!r.notApplicable&&(r.basePrice===null||r.difficulty===null||r.usage===null)).length,missingOutsourcing=l.outsourcing.filter(r=>!r.notApplicable&&(r.unitPrice===null||r.usage===null)).length;if(missingMaterials||missingProcesses||missingOutsourcing)warnings.push(`${label}：材料 ${missingMaterials} 项、人工 ${missingProcesses} 项、外发 ${missingOutsourcing} 项含空白数值，已按原 Excel 公式以 0 参与计算；原字段仍保留空白供 IE 核对。`);}
  const lineCell=(key:IeLineAdjustmentKey,title:string,automatic:number|null,source:unknown)=>cell(target(key),label+' / '+title,automatic,source);
  const materialRows=l.materials.map((r,i)=>{const t=ieAdjustmentTargets.material(l.id,r.id??String(i)),automatic=r.notApplicable?0:sourceExcel?multiply([r.basePrice??0,r.usage??0,r.coefficient??0],2):checklist?multiply([r.basePrice??0,r.usage??1,r.coefficient??1],2):r.basePrice===null||r.usage===null||r.coefficient===null?null:multiply([r.basePrice,r.usage,r.coefficient],excel?2:6);const source=[r.name,r.specification||'',r.unit||'',r.catalogId||'',r.catalogVersion??null,r.nameReference?[r.nameReference.catalogId,r.nameReference.catalogVersion,r.nameReference.entryId,...(r.nameReference.nameUsage?[r.nameReference.nameUsage]:[])]:null,r.priceSource,r.basePrice,r.usage,r.coefficient,r.notApplicable,...(checklist?['material-checklist']:[])];return {row:r,target:t,value:cell(t,label+' / 材料 '+(r.name||String(i+1))+' 金额',automatic,source,!r.notApplicable)};});
  const processRows=l.processes.map((r,i)=>{const usage=r.usage===undefined?1:r.usage,t=ieAdjustmentTargets.process(l.id,r.id??String(i)),automatic=r.notApplicable?0:sourceExcel?multiply([r.basePrice??0,r.difficulty??0,usage??0]):r.basePrice===null||r.difficulty===null||usage===null?null:multiply([r.basePrice,r.difficulty,usage]);return {row:r,target:t,value:cell(t,label+' / 工序 '+(r.name||String(i+1))+' 金额',automatic,[r.name,r.catalogId||'',r.catalogVersion??null,r.priceSource,r.basePrice,r.difficulty,usage,r.notApplicable],!r.notApplicable)};});
  const outsourcingRows=l.outsourcing.map((r,i)=>{const usage=r.usage===undefined?1:r.usage,t=ieAdjustmentTargets.outsourcing(l.id,r.id??String(i)),automatic=r.notApplicable?0:sourceExcel?multiply([r.unitPrice??0,usage??0]):r.unitPrice===null||usage===null?null:multiply([r.unitPrice,usage]);return {row:r,target:t,value:cell(t,label+' / '+(r.category==='plating'?'电镀':'一般外发')+' '+(r.name||String(i+1))+' 金额',automatic,[r.name,r.part||'',r.catalogId||'',r.catalogVersion??null,r.priceSource,r.category,r.unitPrice,usage,r.notApplicable],!r.notApplicable)};});
  const material=lineCell('material','材料净额',l.materials.length?completeSum(materialRows.map(r=>r.value)):checklist||sourceExcel?0:null,materialRows.map(r=>token(r.target)));
  const process=lineCell('process','直接人工 / 工序',l.processes.length?completeSum(processRows.map(r=>r.value)):sourceExcel?0:null,processRows.map(r=>token(r.target)));
  const categoryRows=(category:'plating'|'general')=>outsourcingRows.filter(r=>r.row.category===category),categoryTotal=(category:'plating'|'general')=>{const rows=categoryRows(category);return rows.length?completeSum(rows.map(r=>r.value)):sourceExcel?0:null;};
  const plating=lineCell('plating','电镀',categoryTotal('plating'),categoryRows('plating').map(r=>token(r.target)));
  const outsourcing=lineCell('outsourcing','一般外发',categoryTotal('general'),categoryRows('general').map(r=>token(r.target)));
  const rawLoss=l.materials.length?completeSum(materialRows.filter(r=>!r.row.notApplicable).map(({row:r,value})=>value===null?null:excel?multiply([value,r.lossRate??.1]):multiply([r.basePrice!,r.usage!,r.coefficient!,r.lossRate??.1]))):checklist||sourceExcel?0:null;
  const materialLoss=lineCell('materialLoss','材料损耗额',rawLoss===null?null:excel?cents(rawLoss):rawLoss,materialRows.map(r=>[token(r.target),r.row.lossRate??.1,r.row.notApplicable]));
  const materialWithLoss=lineCell('materialWithLoss','材料含损耗合计',completeSum([material,materialLoss]),[token(target('material')),token(target('materialLoss'))]);
  const outsourcingTotal=lineCell('outsourcingTotal','电镀及一般外发合计',completeSum([plating,outsourcing]),[token(target('plating')),token(target('outsourcing'))]);
  const charges=Object.fromEntries(ieIndirectCosts.map(([key,title,amount])=>[key,lineCell(key,title,amount,amount)])) as Record<IndirectCostKey,number|null>;
  const indirect=lineCell('indirect','间接费用合计',completeSum(Object.values(charges)),ieIndirectCosts.map(([key])=>token(target(key))));
  const laborTotal=lineCell('laborTotal','直接人工及间接费合计',completeSum([process,indirect]),[token(target('process')),token(target('indirect'))]);
  const productionCost=lineCell('productionCost','生产成本 CNY',completeSum([materialWithLoss,outsourcingTotal,laborTotal]),[token(target('materialWithLoss')),token(target('outsourcingTotal')),token(target('laborTotal'))]);
  const converted=(value:number|null)=>value===null||!fields.exchangeRateCnyPerUsd?null:out(div(micro(value)*SCALE,micro(fields.exchangeRateCnyPerUsd)));
  const sourceRate=sourceFormula?.costExchangeRateCnyPerUsd;
  const productionCostUsd=lineCell('productionCostUsd','生产成本 USD',sourceExcel?(productionCost===null||!positive(sourceRate)?null:out(micro(productionCost/sourceRate))):converted(productionCost),[token(target('productionCost')),sourceExcel?sourceRate:fields.exchangeRateCnyPerUsd]);
  const usdCostAdjusted=applied(target('productionCostUsd'));
  let factoryPriceCny:number|null,factoryPriceUsd:number|null,sourceMarkupPriceCny:number|null=null;
  if(sourceExcel){
   const markup=sourceFormula?.factoryMarkupRate,quoteRate=sourceFormula?.quoteExchangeRateCnyPerUsd,finalRate=sourceFormula?.finalExchangeRateCnyPerUsd;
   const markupRaw=productionCost===null||markup==null||!Number.isFinite(markup)||markup<0?null:productionCost*(1+markup),usdRaw=markupRaw===null||!positive(quoteRate)?null:markupRaw/quoteRate;
   sourceMarkupPriceCny=markupRaw===null?null:out(micro(markupRaw));
   factoryPriceUsd=lineCell('factoryPriceUsd','原表工厂价格 USD / C73',usdRaw===null?null:out(micro(usdRaw)),[token(target('productionCost')),markup,quoteRate]);
   const usdAdjusted=applied(target('factoryPriceUsd')),cnyBasis=usdAdjusted?factoryPriceUsd:usdRaw;
   factoryPriceCny=lineCell('factoryPriceCny','原表工厂价格 CNY / D73',cnyBasis===null||!positive(finalRate)?null:out(micro(cnyBasis*finalRate)),[token(target('factoryPriceUsd')),usdAdjusted?null:usdRaw,finalRate]);
   if(usdCostAdjusted)warnings.push(label+'：原表 H63 美元成本已人工调整；C73/D73 工厂价格仍按 H62 人民币成本和原表报价公式计算。');
   if(usdAdjusted&&applied(target('factoryPriceCny')))warnings.push(label+'：USD 与 CNY 工厂价格均有独立人工调整，请 IE 核对两种币种口径。');
  }else{
   factoryPriceCny=lineCell('factoryPriceCny','IE 出厂价 CNY',productionCost===null?null:multiply([productionCost,1.3]),token(target('productionCost')));
   if(usdCostAdjusted&&applied(target('factoryPriceCny')))warnings.push(label+'：CNY 出厂价和 USD 生产成本分别人工调整，USD 出厂价默认按人工 USD 成本 × 1.3；请审核两种币种口径。');
   factoryPriceUsd=lineCell('factoryPriceUsd','IE 出厂价 USD',usdCostAdjusted?(productionCostUsd===null?null:multiply([productionCostUsd,1.3])):converted(factoryPriceCny),usdCostAdjusted?[token(target('productionCostUsd')),1.3]:[token(target('factoryPriceCny')),fields.exchangeRateCnyPerUsd]);
  }
  return {lineId:l.id,material,materialLoss,materialWithLoss,process,plating,outsourcing,outsourcingTotal,...charges,indirect,laborTotal,productionCost,productionCostUsd,factoryPriceCny,factoryPriceUsd,...(sourceExcel?{sourceMarkupPriceCny}:{})};
 });
 const amounts=fields.tooling.filter(t=>t.chargeMode==='charge').map(t=>t.amount);
 const toolingBasis=fields.tooling.map(t=>[t.id||'',t.toolingId||'',t.name||'',t.lineIds||[],t.chargeMode,t.amount,t.chargeQuoteId||'',t.chargeVersion??null]);
 const toolingChargeCny=cell(ieAdjustmentTargets.tooling,'整单一次性费用合计',completeSum(amounts),toolingBasis,fields.tooling.some(t=>t.chargeMode==='charge'));
 return {formulaVersion,materialLossRate:.1,factoryMultiplier:sourceExcel&&sourceFormula?.factoryMarkupRate!=null?1+sourceFormula.factoryMarkupRate:1.3,lines,toolingChargeCny,adjustmentCells,warnings};
}

// 只用于服务端已保存的版本。外部输入须先经严格校验，不接受客户端传入的 costs。
export function ieQuoteCostsForRead(quote:IeCalculationInput){
 const saved=quote.costs as ReturnType<typeof calculateIeQuote>|undefined;
 // 早期记录可能只替换了版本标记，明细仍是上一种精度。按该历史版本的输入恢复。
 if(!saved||saved.formulaVersion!==ieCalculationVersion({...quote,costs:undefined})||!Array.isArray(saved.lines)||
    saved.lines.length!==quote.lines.length||!Array.isArray(saved.adjustmentCells)||!Array.isArray(saved.warnings)||
    !saved.warnings.every(message=>typeof message==='string')||!Number.isFinite(saved.factoryMultiplier)||!Number.isFinite(saved.materialLossRate)||
    (saved.toolingChargeCny!==null&&!Number.isFinite(saved.toolingChargeCny)))return calculateIeQuote(quote);
 const targets=ieAdjustmentTargetSet(quote.lines);
 const totals=new Map<string,number|null>();
 const adjustments=new Map(quote.manualAdjustments?.map(item=>[item.target,item]));
 if(saved.adjustmentCells.length!==targets.size)return calculateIeQuote(quote);
 for(const cell of saved.adjustmentCells){
  if(!cell?.sourceSignature||typeof cell.label!=='string'||typeof cell.stale!=='boolean'||typeof cell.applied!=='boolean'||
    (cell.effectiveValue!==null&&!Number.isFinite(cell.effectiveValue))||
    (cell.automaticValue!==null&&!Number.isFinite(cell.automaticValue))||!targets.delete(cell.target))return calculateIeQuote(quote);
  const expected=adjustments.get(cell.target),actual=cell.adjustment;
  if(expected){
   if(!actual||actual.target!==cell.target||actual.sourceSignature!==expected.sourceSignature||actual.reason!==expected.reason||
      actual.value!==expected.value||cell.stale===cell.applied||cell.applied&&cell.sourceSignature!==expected.sourceSignature)return calculateIeQuote(quote);
   adjustments.delete(cell.target);
  }else if(actual||cell.stale||cell.applied)return calculateIeQuote(quote);
  if(cell.effectiveValue!==(cell.applied?actual!.value:cell.automaticValue))return calculateIeQuote(quote);
  if(!cell.target.endsWith(':amount'))totals.set(cell.target,cell.effectiveValue);
 }
 if(adjustments.size||totals.get(ieAdjustmentTargets.tooling)!==saved.toolingChargeCny)return calculateIeQuote(quote);
 for(const [i,line] of saved.lines.entries()){
  if(line?.lineId!==quote.lines[i].id||
    saved.formulaVersion==='ie-cost-v6-source-excel'&&line.sourceMarkupPriceCny!==null&&!Number.isFinite(line.sourceMarkupPriceCny)||
    lineAdjustmentKeys.some(key=>totals.get(ieAdjustmentTargets.line(line.lineId,key))!==line[key]))return calculateIeQuote(quote);
 }
 return saved;
}
