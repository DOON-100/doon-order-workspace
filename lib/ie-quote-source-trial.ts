import {z} from 'zod';
import {AppError} from './store';
import {hasIeCostPrecision,ieCostSum,ieCostRoundCents} from './ie-quote-calculation';
import {deskBomSchema,deskSource,deskLinePrice,excludedFor} from './ie-desk-materials';
import {ieSourceRfqSchema,normalizeRfq,rfqLineAmount} from './ie-source-rfq';
import {ieSourceMaterialBreakdown,ieSourcePlating,ieSourceSale} from './ie-quote-source-costs';
import {ieProcessFees,ieSourceProcessesSchema,linkedPlating} from './ie-source-process';
import {iePlatingPlanSchema} from './ie-plating-plan';
import type {IeQuoteSource,IeSourceFees,IeSourceInput,IeSourceMaterialEdit,IeSourceTrial} from './ie-quote-source';

const id=z.string().trim().min(1).max(120);
const name=z.string().trim().min(1).max(500);
const text=z.string().trim().max(500);
const version=z.number().int().positive().safe();
const amount=z.number().finite().nonnegative().max(1e9).nullable();
const fee=amount.refine(value=>value===null||hasIeCostPrecision(value));
const quantity=z.number().int().positive().max(1e9).nullable();
const unit=z.string().trim().max(40);
const plating=z.object({
 mode:z.enum(['pending','net','once','repeat']),first:amount,yieldPercent:z.number().min(0).max(100).nullable(),
 rework:amount,extra:amount,scrap:amount
});
const marginPercent=z.number().min(0).lt(100).nullable();
const fx=z.number().positive().max(1e6).nullable();
const price=z.object({
 currency:z.enum(['CNY','USD']),unitPrice:z.number().finite().nonnegative().max(1e9).refine(hasIeCostPrecision)
});
const material=z.object({
 roundToCents:z.literal(true).optional(),
 id,materialCode:z.string().trim().max(240).optional(),name,specification:text,usage:amount,basePrice:amount,coefficient:amount,
 unit,candidateUnit:unit,alternateUnit:unit,unitStatus:z.enum(['confirmed','candidate','conflict','unknown'])
}).refine(row=>{
 switch(row.unitStatus){
  case 'confirmed':return !!row.unit;
  case 'candidate':return !!row.candidateUnit&&!row.alternateUnit&&(!row.unit||row.unit===row.candidateUnit);
  case 'conflict':return !!row.candidateUnit&&!!row.alternateUnit&&row.candidateUnit!==row.alternateUnit;
  case 'unknown':return !row.unit&&!row.candidateUnit&&!row.alternateUnit;
 }
});
const filename=z.string().trim().max(255).regex(/^[^\\/\u0000-\u001f]*$/);
export const ieSourceSchema=z.object({
 id,kind:z.literal('ie_quote_source'),version,customerAccountId:z.string().trim().max(120).default(''),customerCode:name,customerName:name,
 model:name,color:text,drawingNo:text,drawingVersion:text,quantity,basisOnly:z.boolean(),
 filename:filename.min(1),sourceFilename:filename,sheet:name,sheetIndex:version,sha256:z.string().regex(/^[a-f0-9]{64}$/i),
 precision:z.union([z.literal(2),z.literal(6)]),lossPercent:amount,unpricedCount:z.number().int().nonnegative().safe().optional(),
 materials:z.array(material).max(1000).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length),
 plating,labor:fee,outsourcing:fee,fixed:fee,rack:fee,rackIncluded:z.boolean().nullable().optional(),
 sourceUpdatedDate:z.string().date().optional(),
 historyPrice:price.nullable().optional(),tooling:z.object({mode:z.enum(['off','separate']),amountCny:fee}).optional(),
 fx,marginPercent,original:z.object({material:amount,loss:amount,plating:amount,cost:amount,cny:amount,usd:amount})
});

const materialEdit=z.object({
 id,usage:fee.optional(),basePrice:fee.optional(),coefficient:fee.optional(),
 offer:z.object({id,version,code:z.string().trim().max(240),priceSource:z.string().trim().min(1).max(1000)}).strict().optional()
}).strict().refine(row=>row.usage!==undefined||row.basePrice!==undefined||row.coefficient!==undefined);
const trialFees=z.object({labor:fee,outsourcing:fee,fixed:fee,rack:fee,lossPercent:amount,plating:amount}).strict();
const priceOverride=price.extend({stage:z.literal('final').optional()}).strict().nullable();
const trialInput=z.object({
 bom:deskBomSchema.optional(),toolMode:z.enum(['off','share','separate']).optional(),
 business:z.object({reference:text,customerModel:text,title:text,terms:text.max(4000),sales:text,currency:z.enum(['CNY','USD'])}).strict().optional(),
 id,version,units:z.array(z.object({id,unit:unit.min(1),reason:z.string().trim().max(500).default('')}).strict()).max(1000),
 plating:plating.extend({reworkFollowsFirst:z.boolean().optional(),plan:iePlatingPlanSchema.optional()}).strict(),quantity,includeRack:z.boolean().nullable(),fx,marginPercent,
 materialEdits:z.array(materialEdit).max(1000).default([]),fees:trialFees.optional(),priceOverride:priceOverride.default(null),
 pricingBasis:z.enum(['margin','markup']).default('margin'),markupPercent:fee.default(null),
 discountPercent:z.number().min(0).max(100).nullable().default(0),toolingCny:fee.optional(),
 processes:ieSourceProcessesSchema.optional(),rfq:ieSourceRfqSchema.optional()
}).strict();
export const savedRfqInput=trialInput.pick({bom:true,units:true,materialEdits:true,rfq:true}).strip();

// 只复用同一来源版本的数值运算。每次请求仍先重读授权与来源，不缓存档案或确认信息。
const materialResults=new Map<string,{basis:string;result:ReturnType<typeof ieSourceMaterialBreakdown>;expires:number}>();
function materialBreakdown(source:IeQuoteSource,input:IeSourceInput,lossPercent:number|null,quotes:ReturnType<typeof normalizeRfq>){
 const {id,version,precision}=source;
 const edits=new Map(input.materialEdits.map(row=>[row.id,row]));
 if(edits.size!==input.materialEdits.length)throw new AppError('同一行材料只能调整一次。');
 const active=new Set(input.rfq?.applied.map(row=>row.id));
 const values=source.materials.map((row,index)=>{
  const edit=edits.get(row.id);
  edits.delete(row.id);
  const {usage,basePrice,coefficient}=edit?{...row,...edit}:row;
  const quote=input.rfq?.netPrecision===10?quotes.get(row.id):undefined;
  const choice=deskLinePrice(input,row,basePrice,quote,edit);
  return {usage,basePrice:quote?.draft??choice.price,coefficient,roundToCents:row.roundToCents,lossPercent:input.bom?.rows[index].lossPercent,
   quotedAmount:quote&&usage!=null?rfqLineAmount(quote.net,usage):undefined,
   perPiece:active.has(row.id)||input.bom?.mode==='library',pair:input.bom?.mode==='pair'&&!quote,skip:choice.picked==='skip'};
 });
 if(edits.size)throw new AppError('材料不属于本次核对的来源。');
 const basis=JSON.stringify([version,precision,lossPercent,values]);
 const now=Date.now();
 for(const [key,entry] of materialResults)if(entry.expires<=now)materialResults.delete(key);
 const cached=materialResults.get(id);
 if(cached?.basis===basis)return cached.result;
 const result=ieSourceMaterialBreakdown(values,lossPercent,precision);
 if(materialResults.size>=32)materialResults.delete(materialResults.keys().next().value!);
 materialResults.set(id,{basis,result,expires:now+300_000});
 return result;
}

function sourceFees({lossPercent,labor,outsourcing,fixed,rack,plating}:IeQuoteSource):IeSourceFees{
 return {labor,outsourcing,fixed,rack,lossPercent,plating:plating.first};
}

export function initialSourceReview(source:IeQuoteSource){
 const {id,version,plating,quantity,original,rack,labor,outsourcing,fixed}=source;
 let {fx,marginPercent}=source;
 const derived:string[]=[];
 let includeRack=rack===null?false:source.rackIncluded??null;
 // 只在原价各分项完整、且恰好一种计费方式能对上原成本时带出挂具建议。
 if(includeRack===null&&rack!==null&&rack>0&&original.material!==null&&original.loss!==null&&
    original.plating!==null&&original.cost!==null&&labor!==null&&outsourcing!==null&&fixed!==null){
  const base=ieCostSum([original.material,original.loss,original.plating,labor,outsourcing,fixed]);
  const without=Math.abs(original.cost-base)<0.0000005;
  const withRack=Math.abs(original.cost-base-rack)<0.0000005;
  if(without!==withRack){
   includeRack=withRack;
   derived.push('按原成本推算，挂具费'+(withRack?'已计入':'未计入'));
  }
 }
 if(original.cny!==null&&original.cny>0){
  if(fx===null&&original.usd!==null&&original.usd>0){
   const ratio=Number((original.cny/original.usd).toFixed(6));
   if(ratio>0&&ratio<=1e6){
    fx=ratio;
    derived.push('按原人民币价和美元价折算汇率');
   }
  }
  if(marginPercent===null&&original.cost!==null&&original.cost>0&&original.cost<=original.cny){
   const margin=Number(((1-original.cost/original.cny)*100).toFixed(6));
   if(margin<100){
    marginPercent=margin;
    derived.push('按原成本和人民币价反推毛利率');
   }
  }
 }
 return {derived,...normalizeSourceTrial(source,{id,version,plating,quantity,fx,marginPercent,includeRack,units:[]})};
}

export function normalizeSourceTrial(source:IeQuoteSource,input:unknown,excluded?:string[]):{input:IeSourceInput;trial:IeSourceTrial}{
 const parsed=trialInput.safeParse(input);
 if(!parsed.success){
  const field=parsed.error.issues[0]?.path[0];
  if(field==='discountPercent')throw new AppError('折扣优惠须在 0% 至 100% 之间。');
  if(field==='plating')throw new AppError('请核对电镀费率、合格率和单报毛利率。毛利率须小于 100%。');
  if(field==='marginPercent')throw new AppError('目标毛利率须大于等于 0% 且小于 100%。');
  if(field==='fx')throw new AppError('美元汇率须大于 0 且不超过 1,000,000。');
  if(field==='quantity')throw new AppError('数量须为正整数。');
  if(field==='toolingCny')throw new AppError('单列模具费应为非负数，最多保留 6 位小数。');
  if(field==='processes')throw new AppError('请核对工序明细。次数、用量和系数须大于零，单价须非负，最多保留 6 位小数。挂具费请单列。');
  if(field==='rfq')throw new AppError('请核对供应商回价明细和报价文件信息。');
  throw new AppError('请核对试算参数，材料、费用、加价率和手填单价应为非负数，最多保留 6 位小数。');
 }
 const data=parsed.data;
 if(data.id!==source.id||data.version!==source.version)throw new AppError('来源版本已变化，请重新读取后核对。',409);
 const {tooling}=source;
 const mode=data.toolMode??tooling?.mode??'off';
 const separate=mode==='separate';
 // 旧客户端未传单列费用时沿用原值，手动清空则保持待核。
 const {fees:overrideFees,toolingCny:enteredTooling,...params}=data;
 const toolingCny=enteredTooling===undefined?(tooling?.mode==='separate'?tooling.amountCny:null):enteredTooling;
 if(!data.toolMode&&!separate&&toolingCny!==null)throw new AppError('来源未单列模具费，不能另行计费。');
 const trial:IeSourceInput={...params,fees:ieProcessFees(overrideFees??sourceFees(source),params.processes),toolingCny};
 source=deskSource(source,trial);
 let quotes:ReturnType<typeof normalizeRfq>;
 try{quotes=normalizeRfq(source,trial,excludedFor(trial,excluded));}
 catch(error){throw new AppError(error instanceof Error?error.message:'供应商回价明细有误。');}
 const available=new Set(source.materials.map(row=>row.id));
 const unresolved=new Set(source.materials.filter(row=>row.unitStatus!=='confirmed').map(row=>row.id));
 for(const unit of trial.units){
  if(!available.delete(unit.id))throw new AppError('单位只能确认一次，且必须属于当前来源的材料。');
  unresolved.delete(unit.id);
 }
 trial.plating=linkedPlating(trial.plating,trial.fees.plating);
 const p=trial.plating;
 const fees=trial.fees;
 const {lossPercent,plating:first,labor,outsourcing,fixed}=fees;
 if((first!==source.plating.first&&first!==null&&!hasIeCostPrecision(first))||
    (lossPercent!==source.lossPercent&&lossPercent!==null&&!hasIeCostPrecision(lossPercent)))
  throw new AppError('手填电镀单价和损耗率最多保留 6 位小数。');
 if(trial.priceOverride?.stage==='final'&&trial.discountPercent===100&&trial.priceOverride.unitPrice>0)
  throw new AppError('优惠 100% 时，最终报价只能为零。请调整优惠或恢复按比例报价。');
 if(((p.mode==='net')!==(source.plating.mode==='net')&&p.plan?.model!==p.mode)||p.first!==source.plating.first)
  throw new AppError('请保留来源电镀记录，通过费用栏调整本轮单价。');

 const issues:string[]=[];
 const materials=materialBreakdown(source,trial,lossPercent,quotes);
 if(materials.raw===null)issues.push('请核对材料清单、用量、基价和系数，数值最多保留 6 位小数。');
 if(trial.bom?.rows.some(row=>row.lossPercent===null))issues.push('请补全材料行损耗率，无损耗填 0。');
 if(lossPercent===null)issues.push('缺少材料损耗率。');
 else if(!hasIeCostPrecision(lossPercent))issues.push('材料损耗率最多保留 6 位小数。');
 const plate=trial.processes?.plating?.excluded?0:p.mode==='net'?ieSourcePlating({mode:'net',amount:first}):
  p.mode==='pending'?null:ieSourcePlating({
   mode:p.mode,first,quantity:trial.quantity,yieldPercent:p.yieldPercent,rework:[p.rework],extra:p.extra,scrap:p.scrap
  });
 if(plate===null)issues.push(p.mode==='pending'?'电镀方案待核定。':p.mode==='repeat'&&p.yieldPercent===0?'循环返电的一次合格率须大于零。':'请核对电镀金额、数量与返工费用。');
 const rack=trial.includeRack===false?0:trial.includeRack===true?fees.rack:null;
 if(rack===null)issues.push(trial.includeRack===true?'请填写计入成本的挂具费。':'请确认是否计入挂具费。');
 if(labor===null||outsourcing===null||fixed===null)issues.push('人工、一般外发或固定费用缺少计价依据。');
 // 返电分摊和换汇使用未舍入值，避免把展示金额重新作为计算输入。
 const lineTools=(trial.bom?.rows??source.materials).map(row=>{
  const quote=quotes.get(row.id);
  return quote?quote.item.tool:'tool' in row?row.tool:null;
 });
 const charges=lineTools.filter((v):v is number=>typeof v==='number').map(ieCostRoundCents);
 const toolTotal=toolingCny??(charges.length?ieCostSum(charges):null);
 const share=mode!=='share'?0:toolTotal!==null&&trial.quantity?ieCostRoundCents(toolTotal/trial.quantity):null;
 const cost=materials.mat!==null&&plate!==null&&rack!==null&&labor!==null&&outsourcing!==null&&fixed!==null&&share!==null
  ?ieCostSum([materials.mat,labor,outsourcing,fixed,rack,share])+plate:null;
 const {cny,usd,sale}=ieSourceSale(cost,{...trial,toolingCny:toolTotal},separate);
 if(trial.toolMode||charges.length){
  sale.toolingShareCny=share;
  sale.toolTotalCny=toolTotal;
 }
 if(share===null)issues.push('请核对模具费和分摊数量。');
 if(separate&&toolTotal===null)issues.push('单列模具费待核，对客总额暂不能确认。');
 if(sale.targetMarginPercent===null)issues.push('请填写核算比例以计算建议单价。');
 if(trial.fx===null)issues.push('缺少汇率，暂不能换算另一币种。');
 if(trial.discountPercent===null)issues.push('请填写折扣优惠比例，无优惠填 0。');
 if(cny===0)issues.push('折后报价为零，无法计算实际毛利率。');
 if(sale.grossProfit!==null&&sale.grossProfit<0)issues.push('折后报价低于工程成本。');
 else if(sale.grossMarginPercent!==null&&sale.targetMarginPercent!==null&&sale.grossMarginPercent+1e-8<sale.targetMarginPercent)
  issues.push('折后实际毛利率低于目标毛利率。');
 return {input:trial,trial:{
  amounts:{material:materials.raw,loss:materials.loss,plating:plate,cost,cny,usd},sale,
  materialAmounts:materials.amounts,materialWithLoss:materials.withLoss,materialWithLossTotal:materials.withLossTotal,
  materialTotal:materials.mat,pendingUnits:unresolved.size,issues
 }};
}
