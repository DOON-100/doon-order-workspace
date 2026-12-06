import {all,recordById,type State,type Member,type Entity} from './domain';
import {arModuleAdmin} from './ar-module-access';
import {orderPiVisible} from './ar-order-pi';
import {piAllocationNet,piReceiptActive} from './ar-order-pi-cash';

const day=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v?v:null;
function elapsed(start:string|null,end:string|null){if(!start||!end)return null;const n=(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000;return Number.isInteger(n)?n:null;}
/** Derived on read: imported/approval timestamps never substitute for business dates. */
export function orderPiPaymentFacts(s:State,m:Member,p:Entity){
 if(!orderPiVisible(s,m,p))return null;
 const allocations=all(s,'ar_order_pi_allocation').filter(a=>a.piId===p.id).flatMap(a=>{
  const net=piAllocationNet(s,a),receipt=recordById(s,a.receiptId,'ar_order_pi_receipt');
  return net>0&&receipt?[{allocationId:a.id,receiptId:receipt.id,amountCents:net,receivedDate:day(receipt.date),currency:receipt.currency}]:[];
 });
 const dates=allocations.map(a=>a.receivedDate).filter((v):v is string=>!!v).sort();
 const firstKnownReceivedDate=dates[0]||null,firstReceivedDate=dates.length===allocations.length?firstKnownReceivedDate:null,allocatedCents=allocations.reduce((n,a)=>n+a.amountCents,0);
 const timeline=allocations.filter(a=>a.receivedDate).sort((a,b)=>a.receivedDate!.localeCompare(b.receivedDate!));
 let sum=0,fullyReceivedDate:string|null=null;
 if(Number.isSafeInteger(p.chargeCents)&&p.chargeCents>0&&timeline.length===allocations.length)for(const a of timeline){sum+=a.amountCents;if(sum>=p.chargeCents){fullyReceivedDate=a.receivedDate;break;}}
 const invoiceDate=day(p.issueDate),sentDate=day(p.sentDate),shipmentDate=day(p.shipmentDate);
 return {piId:p.id,customerId:p.customerId,teamId:p.teamId,orderKeys:p.legacyClassification?.orderKeys||[p.kingdeeOrderNo].filter(Boolean),piType:p.piType,currency:p.currency,faceAmountCents:p.faceAmountCents,chargeCents:p.chargeCents,amountBasis:p.sourceKind==='legacy_workbook'?'original_invoice_stage_amount':'native_pi_amount',invoiceDate,sentDate,shipmentDate,dueDate:day(p.fixedDueDate),firstKnownReceivedDate,firstReceivedDate,fullyReceivedDate,invoiceToFirstReceiptDays:elapsed(invoiceDate,firstReceivedDate),sentToFirstReceiptDays:elapsed(sentDate,firstReceivedDate),shipmentToFirstReceiptDays:elapsed(shipmentDate,firstReceivedDate),invoiceToFullReceiptDays:elapsed(invoiceDate,fullyReceivedDate),allocatedCents,allocations,sourceApproved:p.historicalBankConfirmed===true,missingDateIsUnknown:true};
}
/** One fact per canonical bank receipt, never one copy per associated PI. Admin-only bank scope. */
export function orderPiBankFacts(s:State,m:Member){
 if(!arModuleAdmin(s,m))return [];
 return all(s,'ar_order_pi_receipt').filter(r=>r.status==='confirmed').map(r=>({receiptId:r.id,active:piReceiptActive(s,r),customerId:r.customerId||null,receivingEntity:r.receivingEntity,account:r.account,bankName:r.bankName||null,currency:r.currency||null,grossAmountCents:r.grossAmountCents??null,netAmountCents:r.amountCents??null,feeAmountCents:r.feeAmountCents??null,exchangeRate:r.exchangeRate||null,receivedDate:day(r.date),dateBasis:'actual_bank_transaction',approvalRecordedAt:r.confirmedAt||null,originalApprovalDate:r.sourceKind==='legacy_workbook'?null:day(r.confirmedAt?.slice(0,10)),sourceKind:r.sourceKind,sourceId:r.sourceId,proofId:r.proofId,proofHash:r.proofHash,originalAmounts:r.sourceOriginalAmounts||null}));
}
