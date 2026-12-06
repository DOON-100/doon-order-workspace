import {all,clean,type Entity,type State} from './domain';
import {legacyOrderKeys} from './ar-pi-legacy-classification';

export const orderPiTypeLabel=(type:unknown)=>type==='prepayment'?'预收订金':type==='receivable'?'出货应收':type==='mixed'?'混合付款阶段':'付款阶段待确认';
/** A workbook batch is provenance, never an order identifier. */
export function orderPiSameOrder(p:Entity,source:Entity){
 if(p.sourceKind!=='legacy_workbook'&&source.kind!=='legacy_workbook'&&p.sourceKind===source.kind&&p.sourceId===source.id)return true;
 if(p.sourceKind==='legacy_workbook'){
  const keys=source.kind==='legacy_workbook'?source.legacyClassification?.orderKeys||[]:legacyOrderKeys(source.orderNo);
  return (p.legacyClassification?.orderKeys||[]).some((key:string)=>keys.includes(key));
 }
 return !!clean(source.orderNo)&&p.kingdeeOrderNo===source.orderNo&&p.sourceSnapshot?.orderNo===source.orderNo;
}
export function orderPiHistoricalLinks(s:State,piId:string){return all(s,'ar_order_pi_legacy_link').filter(r=>r.prepaymentPiId===piId||r.receivablePiId===piId);}
export function orderPiLegacyReservation(s:State,piId:string){
 const links=orderPiHistoricalLinks(s,piId).filter(r=>r.prepaymentPiId===piId);
 return {pending:links.some(r=>!Number.isSafeInteger(r.reservedPrepaymentCents)),amountCents:links.reduce((n,r)=>n+(Number.isSafeInteger(r.reservedPrepaymentCents)?r.reservedPrepaymentCents:0),0)};
}
