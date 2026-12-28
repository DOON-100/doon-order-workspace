import {IE_QUOTE_STATUS_LABELS} from '../app/ie-quote-confirmation';
import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {assignedCustomerQuoteAccount,canSeeCustomerQuoteInternal,isCustomerQuoteAdministrator} from './customer-quote-access';
import type {CustomerEngineeringItem,CustomerEngineeringResult} from './customer-quote-engineering';
import {all,personnelTypeOf,recordOfKind,type CustomerAccount,type Member,type State} from './domain';
import {stages} from './ie-desk-flow';
import {deskFlowState} from './ie-desk-flow-api';
import {originalSource,profileFor} from './ie-desk-profile-record';
import {canEnterIeDesk,canFillIeQuote,canReadIeQuote} from './ie-quote-access';
import type {IeQuoteSource} from './ie-quote-source';
import {readableSource,sourceCustomerDirectory} from './ie-quote-source-api';
import {sourceFormula} from './ie-quote-source-draft';
import {sourceHistory,validQuoteVersion} from './ie-quote-source-history';
import type {IeQuote} from './ie-quotes';
import {sha256Json} from './sha256';
import {database,json} from './store';

export const customerEngineeringKinds=['ie_quote','ie_quote_source','ie_quote_source_draft','ie_quote_source_profile','ie_desk_flow'];
const amount=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:null;
const notes=(...parts:(string|undefined)[])=>parts.filter(Boolean).join('\n');

function engineeringItem(q:IeQuote):CustomerEngineeringItem{
 const costs=new Map((q.costs?.lines??[]).map(line=>[line.lineId,line]));
 return {
  source:'engineering',id:q.id,sourceId:q.id,version:q.version,customerAccountId:q.customerAccountId,
  customerCode:q.customerCode,customerName:q.customerName,quoteNo:q.quoteNo,quoteDate:q.quoteDate,
  updatedAt:q.updatedAt,updatedBy:q.updatedBy,status:IE_QUOTE_STATUS_LABELS[q.status],
  notes:notes(q.notes,q.reviewReason,...(q.tooling??[]).map(tool=>tool.notes)),
  lines:q.lines.map(line=>{
   const cost=costs.get(line.id);
   const rows=[...(line.materials??[]),...(line.processes??[]),...(line.outsourcing??[])];
   return {
    id:line.id,model:line.model,customerModel:line.customerModel,color:line.color,drawingNo:line.drawingNo,
    quantityMin:amount(line.quantityMin),quantityMax:amount(line.quantityMax),costCny:amount(cost?.productionCost),
    factoryCny:amount(cost?.factoryPriceCny),factoryUsd:amount(cost?.factoryPriceUsd),saleCny:null,saleUsd:null,
    notes:notes(line.structureNotes,line.scopeNotes,...rows.map(row=>row.notes&&[row.name,row.notes].filter(Boolean).join(' · ')))
   };
  })
 };
}

async function deskItems(s:State,customers:ReturnType<typeof sourceCustomerDirectory>,draftAccess:boolean){
 const items:CustomerEngineeringItem[]=[];
 const current=new Map<string,IeQuoteSource>();
 const candidates=all(s,'ie_quote_source_draft');
 const counts=new Map<string,number>();
 for(const draft of candidates){
  const key=JSON.stringify([draft.sourceId,draft.sourceVersion]);
  counts.set(key,(counts.get(key)??0)+1);
 }
 const drafts=candidates.filter(draft=>{
  if(counts.get(JSON.stringify([draft.sourceId,draft.sourceVersion]))!==1)return false;
  if(!customers.byId.has(draft.customerAccountId)||!validQuoteVersion(draft.version)||draft.formula!==sourceFormula)return false;
  const source=readableSource(recordOfKind(s,'ie_quote_source',draft.sourceId),customers);
  if(!source||source.customerAccountId!==draft.customerAccountId||source.version!==draft.sourceVersion)return false;
  current.set(source.id,source);
  return true;
 });
 if(!drafts.length)return items;
 // 只读取当前草稿指向的快照。自动保存产生的旧版本不进入本次清单。
 const result=await database().prepare(
  "SELECT data FROM records WHERE kind='ie_quote_source_revision' AND id IN (SELECT value FROM json_each(?))"
 ).bind(JSON.stringify(drafts.map(d=>d.revisionId))).all<{data:string}>();
 const selected={revision:s.revision,records:[...drafts,...result.results.map(row=>JSON.parse(row.data))]};
 for(const {draft,saved,live} of sourceHistory(selected,customers,current)){
  if(saved.version!==draft.version||saved.formula!==draft.formula||!saved.trial.amounts||
     await sha256Json(saved)!==draft.snapshotHash||await sha256Json(originalSource(live))!==draft.sourceDigest)continue;
  const {stage,prior}=await deskFlowState(s,live,draft.sourceDigest,{revisionId:draft.revisionId,snapshotHash:draft.snapshotHash});
  const event=prior?.history?.at(-1);
  if(!Object.hasOwn(stages,stage)||(stage!=='draft'&&stage!==event?.stage)||(!draftAccess&&stage!=='approved'))continue;
  const fields=profileFor(s,live)?.fields;
  const {business,quantity}=saved.input;
  const {amounts}=saved.trial;
  items.push({
   source:'desk',id:draft.id,sourceId:live.id,version:draft.version,customerAccountId:live.customerAccountId,
   customerCode:live.customerCode,customerName:live.customerName,quoteNo:business?.reference??'',quoteDate:'',
   updatedAt:saved.updatedAt,updatedBy:saved.updatedBy,status:stage==='draft'?'核价草稿':stages[stage],
   notes:notes(business?.title,business?.terms,stage!=='draft'?event?.note:undefined),
   lines:[{
    id:live.id,model:live.model,customerModel:business?.customerModel??'',color:live.color,drawingNo:live.drawingNo,
    quantityMin:amount(quantity),quantityMax:amount(quantity),costCny:amount(amounts.cost),
    factoryCny:null,factoryUsd:null,saleCny:amount(amounts.cny),saleUsd:amount(amounts.usd),
    notes:notes(fields?.description,fields?.design)
   }]
  });
 }
 return items;
}

export async function customerQuoteEngineering(req:Request,s:State,m:Member){
 const allowed=(account:CustomerAccount)=>assignedCustomerQuoteAccount(s,m,account)&&canSeeCustomerQuoteInternal(s,m,account);
 const canView=personnelTypeOf(m)==='internal'&&canSeeCustomerQuoteInternal(s,m)&&
  (isCustomerQuoteAdministrator(m,s)||(all(s,'customer_account') as CustomerAccount[]).some(allowed));
 const items:CustomerEngineeringItem[]=[];
 if(canView){
  const customers=sourceCustomerDirectory(req,s,m,allowed,isCustomerQuoteAdministrator(m,s));
  const deskAccess=canEnterIeDesk(s,m);
  for(const q of filterBusinessTeamRows(s,all(s,'ie_quote') as IeQuote[],customers.teamId)){
   if(!validQuoteVersion(q.version)||!Object.hasOwn(IE_QUOTE_STATUS_LABELS,q.status)||!Array.isArray(q.lines)||
      (!deskAccess&&q.status!=='released')||!canReadIeQuote(s,m,q))continue;
   const account=recordOfKind<CustomerAccount>(s,'customer_account',q.customerAccountId);
   if(account&&allowed(account))items.push(engineeringItem(q));
  }
  items.push(...await deskItems(s,customers,deskAccess&&canFillIeQuote(s,m)));
  items.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
 }else requireBusinessTeamScope(req,s,m);
 const result=json({canView,items} satisfies CustomerEngineeringResult);
 result.headers.set('Vary',businessTeamHeader);
 return result;
}
