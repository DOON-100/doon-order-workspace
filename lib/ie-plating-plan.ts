import {z} from 'zod';
import {hasIeCostPrecision,ieCostSum} from './ie-quote-calculation';
import type {IeSourcePlating} from './ie-quote-source';
import {ieSourcePlating,ieSourceTargetCny} from './ie-quote-source-costs';

const rate=z.number().finite().min(0).max(1e9).refine(hasIeCostPrecision);
const margin=z.number().min(0).lt(100);
const method=z.enum(['once','repeat']);
const text=z.string().max(500);
export const platingRatesSchema=z.object({
 electro:z.union([z.literal('same'),rate]),grind:rate,roll:rate,strip:rate,other:rate
}).strict();
export const plateDefaultsSchema=z.object({method,margin,rates:platingRatesSchema}).strict();
export const iePlatingPlanSchema=z.object({
 rates:platingRatesSchema.optional(),margin:margin.optional(),source:text.optional(),vendor:text.optional(),
 spec:text.optional(),responsibility:text.optional(),validUntil:z.string().date().or(z.literal('')).optional(),
 price:rate.nullable().optional(),verified:z.boolean().optional(),reconciled:z.boolean().optional(),
 // 只有在电镀页明确切换计价依据时，才允许从完整核定价改为首镀加返电，或反向切换。
 model:z.enum(['once','repeat','net']).optional()
}).strict();
export type IePlatingPlan=z.infer<typeof iePlatingPlanSchema>;
export type PlateDefaults=z.infer<typeof plateDefaultsSchema>;
export type PlatingRates=z.infer<typeof platingRatesSchema>;
export const sopPlate:PlateDefaults={method:'repeat',margin:20,rates:{electro:'same',grind:5,roll:3,strip:0,other:0}};
export const rateLabels={electro:'返电',grind:'打磨',roll:'滚桶',strip:'脱电',other:'其他返工'};
export const rateKeys=Object.keys(rateLabels) as (keyof PlatingRates)[];

export function resolvedRates(rates:PlatingRates,first:number|null){
 return rateKeys.map(key=>rates[key]==='same'?first:rates[key]);
}
export function sumRework(rates:PlatingRates,first:number|null){
 const items=resolvedRates(rates,first);
 if(items.some(item=>item===null))return null;
 const result=ieCostSum(items as number[]);
 return result>1e9?null:result;
}
export function withPlateDefaults(p:IeSourcePlating,defaults:PlateDefaults,first:number|null):IeSourcePlating{
 const {rates,method:mode,margin}=defaults;
 return {...p,mode,reworkFollowsFirst:rates.electro==='same',rework:sumRework(rates,first),
  extra:p.extra??0,scrap:p.scrap??0,plan:{...p.plan,rates,margin,model:mode,verified:false}};
}
// 仅切入明细计价时补首次测算参数。后续主动清空的合格率、费用仍需据实填写。
export function detailPlating(p:IeSourcePlating,first:number|null,defaults:PlateDefaults=sopPlate):
 IeSourcePlating&{mode:PlateDefaults['method']}{
 const mode=p.mode==='once'||p.mode==='repeat'?p.mode:defaults.method;
 const initial=p.mode==='pending'||p.mode==='net';
 const base=initial&&p.rework===null&&!p.plan?.rates&&!p.reworkFollowsFirst?
  withPlateDefaults(p,defaults,first):p;
 return {...base,mode,yieldPercent:initial?p.yieldPercent??85:p.yieldPercent,
  extra:initial?p.extra??0:p.extra,scrap:initial?p.scrap??0:p.scrap,
  plan:{...base.plan,margin:p.plan?.margin??base.plan?.margin??defaults.margin,
   source:p.plan?.source??'按电镀部位和供应商未税价汇总',model:mode}};
}
export function platingSimulation(p:IeSourcePlating,first:number|null,quantity:number|null,mode:PlateDefaults['method']){
 const {extra,scrap,yieldPercent}=p;
 const rates=p.plan?.rates??(p.reworkFollowsFirst?sopPlate.rates:undefined);
 const rework=rates?sumRework(rates,first):p.rework;
 const cost=ieSourcePlating({mode,first,quantity,yieldPercent,rework:[rework],extra,scrap});
 const count=cost===null||quantity===null||yieldPercent===null?null:quantity*(100-yieldPercent)/(mode==='repeat'?yieldPercent:100);
 return {cost,count,rework,price:ieSourceTargetCny(cost,p.plan?.margin??sopPlate.margin),
  total:cost===null||quantity===null?null:cost*quantity,
  parts:rates?resolvedRates(rates,first).map(value=>value===null||count===null?null:value*count):undefined};
}
export function platingNet(gross:number|null,tax:0|13){
 return gross===null?null:Number((gross/(tax===13?1.13:1)).toFixed(6));
}
