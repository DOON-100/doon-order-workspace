import {newId} from './domain';
import {sha256Json} from './sha256';
import {calculateIeQuote,ieQuoteCostsForRead,ieQuotePricingKey} from './ie-quote-calculation';
import type {IeQuote,IeQuoteCosts,IeQuoteFields} from './ie-quotes';

type Preview={previewId:string;expiresAt:number;costs:IeQuoteCosts};
type Scope={memberId:string;teamId:string;policyVersion:number};
const lifetimeMs=5*60*1000;
const maxPreviews=32,maxCells=80000;

// 只保留本进程的短期结果，换进程或回收后需重新试算。报价本身不写入缓存。
const previews=new Map<string,Preview>();
function prune(now:number,incoming=0){
 let count=incoming;
 for(const [key,entry] of previews){
  if(entry.expiresAt<=now)previews.delete(key);
  else count+=entry.costs.adjustmentCells.length;
 }
 if(incoming)for(const [key,entry] of previews){
  if(previews.size<maxPreviews&&count<=maxCells)break;
  count-=entry.costs.adjustmentCells.length;
  previews.delete(key);
 }
}
export function ieDraftCosts(fields:IeQuoteFields,before:IeQuote|null,pricingKey=ieQuotePricingKey(fields)){
 return before&&ieQuotePricingKey(before)===pricingKey?ieQuoteCostsForRead(before):calculateIeQuote(fields);
}
export async function ieQuotePreview(scope:Scope,fields:IeQuoteFields,before:IeQuote|null,requiredId?:string){
 const pricingKey=ieQuotePricingKey(fields);
 const key=await sha256Json([scope.memberId,scope.teamId,scope.policyVersion,fields.customerAccountId,before?.id,before?.version,pricingKey]);
 const now=Date.now();
 prune(now);
 const previous=previews.get(key);
 if(requiredId!==undefined)return previous?.previewId===requiredId?previous:null;
 if(previous)return previous;
 const costs=ieDraftCosts(fields,before,pricingKey);
 const entry={previewId:newId('ie_preview'),expiresAt:now+lifetimeMs,costs};
 prune(now,costs.adjustmentCells.length);
 previews.set(key,entry);
 return entry;
}
export function forgetIeQuotePreview(previewId:string){
 for(const [key,entry] of previews)if(entry.previewId===previewId)previews.delete(key);
}
