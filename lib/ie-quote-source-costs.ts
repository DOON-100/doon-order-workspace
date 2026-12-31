import {hasIeCostPrecision,ieCostMultiply,ieCostRoundCents,ieCostSum} from './ie-quote-calculation';
import type {IeSourcePrice,IeSourceSale} from './ie-quote-source';

type SourceMaterial={usage:number|null;basePrice:number|null;coefficient:number|null;lossPercent?:number|null;
 perPiece?:boolean;quotedAmount?:number;pair?:boolean;skip?:boolean;roundToCents?:true};
type SourcePlating=
 | {mode:'net';amount:number|null}
 | {mode:'once'|'repeat';first:number|null;quantity:number|null;yieldPercent:number|null;rework:readonly (number|null)[];extra:number|null;scrap:number|null};

function valid(value:number|null):value is number{
 return value!==null&&Number.isFinite(value)&&value>=0;
}

function materialValue(value:number|null):value is number{
 return valid(value)&&hasIeCostPrecision(value);
}

function materialSum(amounts:(number|null)[]){
 if(!amounts.length||!amounts.every((a):a is number=>a!==null))return null;
 const total=ieCostSum(amounts);
 return materialValue(total)?total:null;
}

// 对账沿用来源精度；缺少成本依据时保留待核对状态。
export function ieSourceMaterialBreakdown(rows:readonly SourceMaterial[],lossPercent:number|null,precision:2|6){
 const amounts=rows.map(({usage,basePrice,coefficient,perPiece,quotedAmount,pair,skip,roundToCents})=>{
  if(skip)return 0;
  if(pair&&basePrice!==null&&materialValue(usage)){
   const amount=ieCostRoundCents(usage*basePrice);
   return materialValue(amount)?amount:null;
  }
  if(perPiece&&materialValue(usage)&&materialValue(basePrice)){
   const amount=quotedAmount??ieCostMultiply([usage,basePrice],2);
   return materialValue(amount)?amount:null;
  }
  if(!materialValue(usage)||!materialValue(basePrice)||!materialValue(coefficient))return null;
  const amount=ieCostMultiply([usage,basePrice,coefficient],roundToCents?2:precision);
  return materialValue(amount)?amount:null;
 });
 const raw=materialSum(amounts);
 // 旧行沿用原金额。按件回价和双供应商金额都取分，普通行沿用来源精度。
 const withLoss=rows.some(row=>row.lossPercent!==undefined&&row.lossPercent!==0)?amounts.map((amount,i)=>{
  const {lossPercent:rate,pair,perPiece}=rows[i];
  if(rate===undefined||rate===0)return amount;
  if(amount===null||!materialValue(rate))return null;
  const value=ieCostMultiply([amount,100+rate,0.01],pair||perPiece?2:precision);
  return materialValue(value)?value:null;
 }):amounts;
 const withLossTotal=withLoss===amounts?raw:materialSum(withLoss);
 const result={amounts,raw,withLoss,withLossTotal};
 if(raw===null||withLossTotal===null||!materialValue(lossPercent))return {...result,loss:null,mat:null};
 // 新 BOM 把整单比例直接乘在逐行带损耗合计上，只对最终结果按来源精度舍入。
 if(rows.some(row=>row.lossPercent!==undefined)){
  const mat=ieCostMultiply([withLossTotal,100+lossPercent,0.01],precision);
  if(!materialValue(mat))return {...result,loss:null,mat:null};
  return {...result,loss:ieCostSum([mat,-raw]),mat};
 }
 // 无逐行损耗字段的历史报价沿用原规则，整单损耗直接取分。
 const orderLoss=ieCostMultiply([withLossTotal,lossPercent,0.01],2);
 if(!materialValue(withLossTotal+orderLoss))return {...result,loss:null,mat:null};
 const mat=precision===2?ieCostRoundCents(withLossTotal+orderLoss):ieCostSum([withLossTotal,orderLoss]);
 return {...result,loss:orderLoss,mat};
}

export function ieSourceMaterials(rows:readonly SourceMaterial[],lossPercent:number|null,precision:2|6){
 if(!rows?.length||(precision!==2&&precision!==6))return null;
 const result=ieSourceMaterialBreakdown(rows,lossPercent,precision);
 const {amounts,raw,loss,mat}=result;
 return mat===null?null:{amounts,raw,loss,mat};
}

export function ieSourcePlating(input:SourcePlating){
 if(input.mode==='net')return valid(input.amount)?input.amount:null;
 const {mode,first,quantity,yieldPercent,rework,extra,scrap}=input;
 if((mode!=='once'&&mode!=='repeat')||!valid(first)||!valid(extra)||!valid(scrap)||
    !valid(quantity)||!Number.isSafeInteger(quantity)||quantity===0||
    !valid(yieldPercent)||yieldPercent>100||!rework?.length)return null;
 let reworkPrice=0;
 for(const price of rework){
  if(!valid(price))return null;
  reworkPrice+=price;
 }
 if(mode==='repeat'&&yieldPercent===0)return null;
 const count=quantity*(100-yieldPercent)/(mode==='repeat'?yieldPercent:100);
 const total=first+(reworkPrice*count+extra+scrap)/quantity;
 return Number.isFinite(total)?total:null;
}

export function ieSourceTargetCny(cost:number|null,marginPercent:number|null){
 if(!valid(cost)||!valid(marginPercent)||marginPercent>=100)return null;
 const cny=cost*100/(100-marginPercent);
 return Number.isFinite(cny)?cny:null;
}

export function ieSourceTargetPrice(cost:number|null,marginPercent:number|null,fx:number|null){
 const cny=ieSourceTargetCny(cost,marginPercent);
 const foreign=convertCny(cny,fx);
 return cny===null||foreign===null?null:{cny,foreign};
}

function finite(value:number){
 return Number.isFinite(value)?value:null;
}

function convertCny(cny:number|null,fx:number|null){
 return cny===null||!valid(fx)||fx===0?null:finite(cny/fx);
}

function cents(value:number|null){
 if(value===null)return null;
 const valueCents=Math.round((value+1e-9)*100);
 return Number.isSafeInteger(valueCents)?valueCents:null;
}

// 对客单价先取分再乘数量。单列费用只加到整单总额，不参与单价、折扣和毛利。
function orderAmounts(price:number|null,quantity:number|null,separate:boolean,tooling:number|null){
 const unit=cents(price);
 const product=unit!==null&&unit>0&&quantity!==null?unit*quantity:null;
 const fee=separate?cents(tooling):0;
 const total=product===null||fee===null?null:product+fee;
 return {
  product:product!==null&&Number.isSafeInteger(product)?product/100:null,
  tooling:separate&&fee!==null?fee/100:null,
  total:total!==null&&Number.isSafeInteger(total)?total/100:null
 };
}

// 按一种比例核算，另一个比例只作换算展示，不用展示精度反推未舍入的基价。
export function ieSourceSale(cost:number|null,pricing:{
 pricingBasis:'margin'|'markup';markupPercent:number|null;marginPercent:number|null;
 fx:number|null;priceOverride:IeSourcePrice|null;discountPercent:number|null;quantity:number|null;
 toolingCny?:number|null;
},separate=false){
 const {fx,priceOverride:price,discountPercent,markupPercent,marginPercent}=pricing;
 const markup=pricing.pricingBasis==='markup';
 const targetMarginPercent=!markup?marginPercent:markupPercent===null?null:markupPercent*100/(100+markupPercent);
 const targetMarkupPercent=markup?markupPercent:marginPercent===null?null:marginPercent*100/(100-marginPercent);
 const targetCny=!markup?ieSourceTargetCny(cost,marginPercent)
  :cost===null||markupPercent===null?null:finite(cost*(100+markupPercent)/100);
 const targetUsd=convertCny(targetCny,fx);
 const selectedCny=!price?targetCny:price.currency==='CNY'?price.unitPrice:fx===null?null:finite(price.unitPrice*fx);
 const selectedUsd=!price?targetUsd:price.currency==='USD'?price.unitPrice:convertCny(price.unitPrice,fx);
 // 锁定折前单价时正算成交价，锁定最终报价时只反推折前单价。
 const factor=discountPercent===null?null:(100-discountPercent)/100;
 function prices(value:number|null){
  if(price?.stage==='final'){
   return {unit:value===null||!factor?null:finite(value/factor),final:value};
  }
  return {unit:value,final:value===null||factor===null?null:value*factor};
 }
 const {unit:unitCny,final:cny}=prices(selectedCny);
 const {unit:unitUsd,final:usd}=prices(selectedUsd);
 // 换汇的浮点尾差不应让保本价显示为亏损。
 const grossProfit=cny===null||cost===null?null:
  Math.abs(cny-cost)<=Number.EPSILON*Math.max(cny,cost)*4?0:cny-cost;
 const grossMarginPercent=grossProfit===null||!cny?null:finite(grossProfit/cny*100);
 const domestic=orderAmounts(cny,pricing.quantity,separate,pricing.toolingCny??null);
 const foreign=orderAmounts(usd,pricing.quantity,separate,convertCny(domestic.tooling,fx));
 const sale:IeSourceSale={
  targetCny,targetUsd,unitCny,unitUsd,grossProfit,grossMarginPercent,targetMarginPercent,targetMarkupPercent,
  productCny:domestic.product,productUsd:foreign.product,toolingCny:domestic.tooling,toolingUsd:foreign.tooling,
  totalCny:domestic.total,totalUsd:foreign.total
 };
 return {cny,usd,sale};
}
