import {all,clean,recordById,type Entity,type Member,type State} from './domain';
import {arBaseCents,arMoneyMetadata} from './ar-ledger-money';
import {piReceiptActive,piReceiptAvailable,piSourceReserved,piLegacyUsed} from './ar-order-pi-cash';
import {arAccess,arAttribution,arToday,type ArRow} from './ar-workspace';

/** Refunds, other ledgers and source references continue sharing the same finite cash pool. */
function sourceCurrent(s:State,r:Entity){
 if(r.sourceKind==='legacy_workbook'){const g=recordById(s,r.sourceId,'ar_hk_bank_group'),b=g&&recordById(s,g.batchId,'ar_hk_import');return !!g&&b?.hash===g.workbookHash&&g.fingerprint===r.sourceFingerprint;}
 if(r.sourceKind==='manual')return true;const src=recordById(s,r.sourceId,r.sourceKind);if(!src)return false;
 if(r.sourceKind==='project_receipt')return !all(s,'project_receipt_reversal').some(e=>e.receiptId===src.id)&&JSON.stringify([src.version||1,src.amountCents,src.currency,src.date,src.payer,src.reference,src.customerId,src.account,src.receivingEntity||src.legalEntity||''])===r.sourceFingerprint;
 const p=recordById(s,src.proofId,'payment_proof_inbox'),line=src.lines?.[r.sourceLineIndex];
 return src.finalStatus==='confirmed'&&src.category==='receipt'&&!src.duplicateOf&&p?.hash===src.proofHash&&!!line&&JSON.stringify([src.version,src.proofId,src.proofHash,line,src.customerId||'',src.legalEntity||'',src.account||''])===r.sourceFingerprint;
}
export function arUnallocatedRows(s:State,m:Member,teamId='',customerId='',currency=''):ArRow[]{
 const scope=arAccess(s,m),rows:ArRow[]=[];
 const add=(r:Entity,available:number,issue='')=>{
  const team=arAttribution(s,r).teamId,owner=clean(r.customerId);if((!scope.company&&(!team||!scope.teamIds.includes(team)))||(teamId&&team!==teamId)||(customerId&&owner!==customerId)||(currency&&r.currency!==currency))return;
  if(!Number.isSafeInteger(available)||available<0)issue='到账可用余额或占用关系待核对';if(!issue&&available===0)return;
  const c=recordById(s,owner,'customer_account');rows.push({id:r.kind+':'+r.id,canonicalKey:r.kind+':'+r.id,sourceKind:r.kind,sourceId:r.id,customerId:owner,customer:clean(c?.customer)||'待认领',customerCode:clean(c?.customerCode),teamId:team,teamName:clean(recordById(s,team,'customer_project_team')?.name)||'未分组',title:'已确认到账未分配余额',currency:r.currency,amountCents:issue?null:available,balanceCents:issue?null:-available,availableCents:issue?null:available,date:r.date,receivingEntity:r.receivingEntity||r.legalEntity||'',status:issue?'pending':'advance',issues:issue?[issue]:[],...arMoneyMetadata(r,issue?null:available,issue?null:-available)});
 };
 for(const r of all(s,'ar_order_pi_receipt').filter(r=>piReceiptActive(s,r)&&r.sourceKind!=='project_receipt'))add(r,piReceiptAvailable(s,r),sourceCurrent(s,r)?'':'原到账引用已变化，待核对');
 for(const r of all(s,'project_receipt').filter(r=>!all(s,'project_receipt_reversal').some(e=>e.receiptId===r.id))){
  const used=piLegacyUsed(s,{id:r.id,kind:r.kind,sourceKind:r.kind,sourceId:r.id});
  add(r,r.amountCents-used-piSourceReserved(s,r.kind,r.id));
 }
 return rows;
}
export function arAccountSummary(s:State,receivables:ArRow[],advances:ArRow[],asOf=arToday()){
 const groups=new Map<string,Record<string,any>>(),lines:Record<string,any>[]=[];
 for(const row of [...receivables,...advances]){
  const isAdvance=row.status==='advance',key=JSON.stringify([row.customerId||row.id,row.teamId,row.receivingEntity||'',row.currency]);
  let t=groups.get(key);if(!t){t={key,customerId:row.customerId,customer:row.customer,customerCode:row.customerCode,teamId:row.teamId,teamName:row.teamName,receivingEntity:row.receivingEntity||'',currency:row.currency,knownReceivableBalanceCents:0,knownAdvanceCents:0,knownNetBalanceCents:0,netBalanceCents:null,knownBaseBalanceCents:0,baseBalanceCents:null,unknownBaseCount:0,pendingCount:0,historicalCount:0,asOfDates:[],complete:true};groups.set(key,t);}
  const date=clean(row.asOf||row.date),future=date&&date>asOf;
  if(future)continue;
  const eligible=!['draft','pending','cancelled'].includes(row.status)&&row.balanceCents!==null;
  const dateKnown=row.historical?row.asOf===asOf:asOf===arToday();
  const issue=!eligible?'来源未生效、存在冲突或金额待核对':!dateKnown?'截至日口径不一致；不能当作该日完整余额':'';
  lines.push({...row,accountAsOf:asOf,includedInKnownBalance:eligible,confirmedForAsOf:eligible&&dateKnown,statementIssue:issue});
  if(row.status==='cancelled'||row.status==='draft')continue;
  if(!eligible){t.pendingCount++;t.complete=false;continue;}
  if(!dateKnown)t.complete=false;
  if(row.historical){t.historicalCount++;if(!t.asOfDates.includes(row.asOf))t.asOfDates.push(row.asOf);}
  if(isAdvance)t.knownAdvanceCents+=row.availableCents;else t.knownReceivableBalanceCents+=row.balanceCents;
  t.knownNetBalanceCents+=row.balanceCents;
  if(row.baseBalanceCents===null||row.baseBalanceCents===undefined)t.unknownBaseCount++;else t.knownBaseBalanceCents+=row.baseBalanceCents;
 }
 const totals:Record<string,Record<string,any>>={};
 for(const g of groups.values()){
  for(const k of ['knownReceivableBalanceCents','knownAdvanceCents','knownNetBalanceCents','knownBaseBalanceCents'])if(!Number.isSafeInteger(g[k]))throw new Error('余额汇总超出安全范围');
  g.netBalanceCents=g.complete?g.knownNetBalanceCents:null;g.baseBalanceCents=g.complete&&!g.unknownBaseCount?g.knownBaseBalanceCents:null;
  const t=totals[g.currency]??={knownReceivableBalanceCents:0,knownAdvanceCents:0,knownNetBalanceCents:0,netBalanceCents:null,complete:true,pendingCount:0,historicalCount:0};
  for(const k of ['knownReceivableBalanceCents','knownAdvanceCents','knownNetBalanceCents','pendingCount','historicalCount'])t[k]+=g[k];t.complete&&=g.complete;
 }
 for(const t of Object.values(totals)){t.netBalanceCents=t.complete?t.knownNetBalanceCents:null;for(const v of Object.values(t))if(typeof v==='number'&&!Number.isSafeInteger(v))throw new Error('余额汇总超出安全范围');}
 const active=[...groups.values()],unknownBaseCount=active.reduce((n,g)=>n+g.unknownBaseCount,0),knownBaseBalanceCents=active.reduce((n,g)=>n+g.knownBaseBalanceCents,0);
 if(!Number.isSafeInteger(knownBaseBalanceCents))throw new Error('本位币汇总超出安全范围');
 return {asOf,groups:active,lines,totalsByCurrency:totals,baseSummary:{currency:'CNY',knownBalanceCents:knownBaseBalanceCents,balanceCents:!unknownBaseCount&&active.every(g=>g.complete)?knownBaseBalanceCents:null,unknownCount:unknownBaseCount},basis:'按客户、工作组、收款主体及币种分列；已确认应收余额减未分配到账。历史快照保留截至日；缺失和口径不一致明确标为不完整，历史核销不新增现金。'};
}
