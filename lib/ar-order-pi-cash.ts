import {all,clean,recordById,type Entity,type State} from './domain';

export const piReceiptKind='ar_order_pi_receipt';
export const piClaimKind='ar_order_pi_claim';
export function piReceiptActive(s:State,r:Entity){return r.kind===piReceiptKind&&r.status==='confirmed'&&(r.sourceKind!=='legacy_workbook'||Number.isSafeInteger(r.amountCents)&&r.amountCents>0&&!!r.currency)&&!all(s,'ar_order_pi_receipt_cancel').some(e=>e.receiptId===r.id);}
export function piAllocationNet(s:State,a:Entity){const r=recordById(s,a.receiptId,piReceiptKind);if(a.status!=='confirmed'||!r||!piReceiptActive(s,r))return 0;return Math.max(0,a.amountCents-all(s,'ar_order_pi_allocation_release').filter(e=>e.allocationId===a.id).reduce((n,e)=>n+e.amountCents,0));}
export function piReceived(s:State,piId:string){return all(s,'ar_order_pi_allocation').filter(a=>a.piId===piId).reduce((n,a)=>n+piAllocationNet(s,a),0);}
export function piReceiptAllocated(s:State,receiptId:string){return all(s,'ar_order_pi_allocation').filter(a=>a.receiptId===receiptId).reduce((n,a)=>n+piAllocationNet(s,a),0);}
export function piSourceReceipts(s:State,kind:string,id:string,lineIndex=0){return all(s,piReceiptKind).filter(r=>r.sourceKind===kind&&r.sourceId===id&&(r.sourceLineIndex||0)===lineIndex&&piReceiptActive(s,r));}
export function piSourceReserved(s:State,kind:string,id:string,lineIndex=0){return piSourceReceipts(s,kind,id,lineIndex).reduce((n,r)=>n+piReceiptAllocated(s,r.id),0);}
export function piSourceParts(s:State,kind:string,id:string){const ids=new Set(piSourceReceipts(s,kind,id).map(r=>r.id));return all(s,'ar_order_pi_allocation').filter(a=>ids.has(a.receiptId)).map(a=>({teamId:a.teamId,amountCents:piAllocationNet(s,a),chargeId:a.piId})).filter(a=>a.amountCents>0);}
export function piLegacyUsed(s:State,r:Entity){
 if(r.sourceKind==='receipt_master_entry')return all(s,'collection_allocation').filter(a=>a.receiptId===r.sourceId&&a.lineIndex===r.sourceLineIndex&&a.status!=='cancelled').reduce((n,a)=>n+a.amountCents,0);
 if(r.sourceKind==='project_receipt'){
  const allocations=all(s,'project_allocation').filter(a=>a.receiptId===r.sourceId),released=all(s,'project_allocation');
  return allocations.filter(a=>a.entryType==='allocate').reduce((n,a)=>n+a.amountCents-released.filter(e=>e.entryType==='release'&&e.originalId===a.id).reduce((v,e)=>v+e.amountCents,0),0)+all(s,'project_refund').filter(e=>e.receiptId===r.sourceId&&e.status==='executed').reduce((n,e)=>n+e.amountCents,0);
 }
 return 0;
}
export function piReceiptAvailable(s:State,r:Entity){return piReceiptActive(s,r)?r.amountCents-piLegacyUsed(s,r)-piReceiptAllocated(s,r.id):0;}
export function piClaimState(s:State,c:Entity){const events=all(s,'ar_order_pi_claim_event').filter(e=>e.claimId===c.id).sort((a,b)=>a.version-b.version),last=events.at(-1),matched=all(s,piReceiptKind).find(r=>(r.claimIds||[]).includes(c.id)&&(piReceiptActive(s,r)||r.sourceKind==='legacy_workbook'&&r.status==='confirmed'&&r.sourceApproval==='approved'&&!all(s,'ar_order_pi_receipt_cancel').some(e=>e.receiptId===r.id)))||all(s,'ar_order_pi_claim_match').filter(e=>e.claimId===c.id).map(e=>recordById(s,e.receiptId,piReceiptKind)).find(r=>r&&piReceiptActive(s,r));return {version:last?.version||1,status:matched?'matched':last?.status==='withdrawn'?'withdrawn':last?.status==='exception'?'exception':'submitted',receiptId:matched?.id||'',reason:last?.reason||''};}
export const piBankKey=(entity:string,account:string,reference:string)=>JSON.stringify([entity,clean(account).toLowerCase(),clean(reference).toLowerCase()]);
