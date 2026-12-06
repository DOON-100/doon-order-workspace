import {all,clean,recordById,type Entity,type State} from './domain';
import {arMoneyMetadata} from './ar-ledger-money';
import type {ArRow} from './ar-workspace';

const stable=(v:any):any=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const equal=(a:unknown,b:unknown)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const signed=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)?v:null;
export const historyInvoiceKey=(v:unknown)=>clean(v).normalize('NFKC').replace(/\s+/g,'').toUpperCase().replace(/\d+$/,d=>d.replace(/^0+(?=\d)/,''));
/** Synchronous snapshot comparison lets every reader reject changed evidence without mutating it. */
export function arHistorySourceCurrent(s:State,r:Entity){
 if(r.sourceKind==='ar_legacy_pending')return equal(recordById(s,r.sourceId,'ar_legacy_pending'),r.sourceSnapshot);
 if(r.sourceKind!=='ar_invoice_group')return false;
 const invoices=all(s,'ar_invoice').filter(i=>i.customerId===r.invoiceSourceCustomerId&&historyInvoiceKey(i.invoiceNo)===r.invoiceKey).sort((a,b)=>a.id.localeCompare(b.id));
 const legacy=(r.additionalSources||[]).map((i:Entity)=>recordById(s,i.id,'ar_legacy_pending')).sort((a:Entity,b:Entity)=>String(a?.id).localeCompare(String(b?.id)));
 const batches=all(s,'ar_invoice_import').filter(b=>invoices.some(i=>i.batchId===b.id)).sort((a,b)=>a.id.localeCompare(b.id)).map(b=>({id:b.id,sourceAsOf:b.sourceAsOf??null,hash:b.hash||''}));
 return equal(invoices,r.sourceSnapshots||[])&&equal(legacy,[...(r.additionalSources||[])].sort((a:Entity,b:Entity)=>a.id.localeCompare(b.id)))&&equal(batches,r.sourceBatchSnapshots||[]);
}
function row(s:State,r:Entity,kind:string,title:string):ArRow{
 const c=recordById(s,r.customerId,'customer_account'),t=recordById(s,r.teamId,'customer_project_team');
 return {id:kind+':'+r.id,sourceId:r.id,sourceKind:kind,canonicalKey:kind+':'+r.id,customerId:r.customerId||'',customer:clean(c?.customer)||'待匹配客户',customerCode:clean(c?.customerCode),teamId:r.teamId||'',teamName:clean(t?.name)||'未分组 / 待确认',title,currency:r.currency||'',amountCents:signed(r.amountCents),receivedCents:signed(r.receivedCents),balanceCents:signed(r.balanceCents),date:r.asOf||'',asOf:r.asOf||'',receivingEntity:r.receivingEntity||'',invoiceNo:clean(r.documentNo||r.sourceSnapshot?.title),dueDate:r.dueDate||'',plan:[],overdueCents:0,pendingDueCents:0,status:'pending',historical:true,contributesToCash:false,issues:[],...arMoneyMetadata(r,signed(r.amountCents),signed(r.balanceCents))};
}
/** Historical snapshots enter balance reads once; they never manufacture a bank receipt. */
export function arHistoryBalanceRows(s:State,formal:ArRow[]):ArRow[]{
 const result:ArRow[]=[],masters=all(s,'ar_master_entry');
 for(const r of masters){
  const same=all(s,'ar_master_source_link').filter(l=>l.entryId===r.id&&l.relation==='same_receivable'&&!all(s,'ar_master_source_link_cancel').some(c=>c.entryId===r.id&&c.linkId===l.id));
  const out=row(s,r,r.kind,clean(r.sourceSnapshot?.title)||'历史应收');out.sourceSnapshot=r.sourceSnapshot;out.sourceSnapshots=r.sourceSnapshots||[];out.note=r.note||'';
  if(same.length){
   const valid=same.length===1&&formal.some(f=>f.sourceKind===same[0].targetKind&&f.sourceId===same[0].targetId&&f.customerId===r.customerId&&f.currency===r.currency);
   if(valid)continue;out.issues.push('同一应收关联不可读取或币种变化，待重新核对');
  }
  if(!arHistorySourceCurrent(s,r))out.issues.push('历史来源已变化或缺失');
  if(r.reviewStatus!=='confirmed')out.issues.push('历史账务尚未确认');
  if(!r.customerId||!r.currency||!r.asOf||r.amountBasis==='unknown'||out.balanceCents===null)out.issues.push('历史余额、客户、币种或截至日待核对');
  out.status=out.issues.length?'pending':out.balanceCents===0?'settled':out.balanceCents!<0?'credit':'open';
  if(out.status!=='pending')out.issues.push('历史截至 '+r.asOf+' 的余额快照；不等同今日完整余额');
  result.push(out);
 }
 // An invoice already represented by a master entry is evidence, not another debt.
 const covered=new Set(masters.filter(r=>r.sourceKind==='ar_invoice_group'&&r.reviewStatus==='confirmed'&&arHistorySourceCurrent(s,r)).flatMap(r=>(r.sourceSnapshots||[]).map((i:Entity)=>i.id)));
 const groups=new Map<string,Entity[]>();for(const r of all(s,'ar_invoice').filter(i=>!covered.has(i.id))){const key=r.customerId+'|'+historyInvoiceKey(r.invoiceNo);groups.set(key,[...(groups.get(key)||[]),r]);}
 for(const versions of groups.values()){
  const confirmed=versions.filter(v=>v.status==='confirmed'),r=confirmed.length===1?confirmed[0]:versions[0],batch=recordById(s,r.batchId,'ar_invoice_import'),received=signed(r.receivedCents),amount=signed(r.amountCents);
  const out=row(s,{...r,asOf:batch?.sourceAsOf||'',balanceCents:amount===null||received===null?null:amount-received},r.kind,r.invoiceNo);out.invoiceNo=r.invoiceNo;out.note=r.note||r.remarks||'';out.source={sheet:r.sourceSheet,cells:r.sourceCells};
  if(confirmed.length!==1||amount===null||received===null||!out.asOf||!r.invoiceDate||r.invoiceDate>out.asOf)out.issues.push('历史发票版本、金额或截至日待核对');
  out.status=out.issues.length?'pending':out.balanceCents===0?'settled':'open';if(out.status!=='pending')out.issues.push('历史截至 '+out.asOf+' 的余额快照；不等同今日完整余额');result.push(out);
 }
 for(const r of all(s,'ar_ledger_document')){
  const out=row(s,r,r.kind,r.documentNo||r.documentType);out.invoiceNo=r.documentType==='opening'?'':r.documentNo;
  const cancelled=all(s,'ar_ledger_cancel').some(c=>c.documentId===r.id);
  out.status=cancelled?'cancelled':r.status!=='confirmed'?'draft':out.balanceCents===0?'settled':out.balanceCents!<0?'credit':'open';
  out.documentType=r.documentType;out.source=r.source;out.note=r.note;out.paymentMethod=r.paymentMethod;out.issues=out.status==='draft'?['历史凭据尚未确认']:[];
  if(r.source?.recordId){const current=recordById(s,r.source.recordId);if(!current||current.version!==r.source.recordVersion){out.status='pending';out.issues.push('关联原记录已变化或缺失，须重新核对');}}
  if(out.status!=='draft'&&!cancelled)out.issues.push('截至 '+out.asOf+' 的账务快照');result.push(out);
 }
 // Matching text identifies a conflict, never permission to merge or pick a winner.
 const candidates=[...formal.filter(r=>!['draft','pending','pending_review','cancelled'].includes(r.status)),...result.filter(r=>!['draft','pending','cancelled'].includes(r.status))];
 for(const r of result.filter(r=>r.invoiceNo&&!['draft','pending','cancelled'].includes(r.status))){
  if(candidates.some(other=>other.id!==r.id&&other.customerId===r.customerId&&other.currency===r.currency&&historyInvoiceKey(other.invoiceNo)===historyInvoiceKey(r.invoiceNo)&&(!other.receivingEntity||!r.receivingEntity||other.receivingEntity===r.receivingEntity))){r.status='pending';r.issues.push('相同客户票号存在其他应收来源，须显式核对关联，未重复计账');}
 }
 return result;
}
