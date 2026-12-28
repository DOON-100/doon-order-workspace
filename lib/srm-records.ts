import {all,clean,personnelTypeOf,recordOfKind,type Entity,type Member,type State} from './domain';
import {AppError} from './store';
import type {SrmInvitation,SrmPrice,SrmPublication,SrmReceipt,SrmStaffInvitation,SrmTerms} from './srm-contract';

export type SourceScope={sourceId:string;customerAccountId:string;teamId:string};
export type InvitationSnapshot=Omit<SrmStaffInvitation,'receipt'|'prices'>&{id:string};
export type PublicationRecord=Entity&SourceScope&SrmTerms&{
 kind:'srm_publication';sourceVersion:number;draftVersion:number;revisionId:string|null;publishedBy:string;
 rfqNo:string;version:number;publishedAt:string;invitations:InvitationSnapshot[];fingerprint:string;
};
export type QuoteRecord=Entity&{
 kind:'srm_quote';invitationId:string;supplierId:string;version:number;savedAt:string;savedBy:string;
 prices:SrmPrice[];receipt:SrmReceipt|null;token:string;fingerprint:string;
};

export function sameScope(row:Entity,scope:SourceScope){
 return row.sourceId===scope.sourceId&&row.customerAccountId===scope.customerAccountId&&row.teamId===scope.teamId;
}

export function eligibleSupplier(s:State,m:Member){
 if(!m.active||!m.userId||personnelTypeOf(m)!=='external'||m.role!=='supplier'||m.srmQuote===false||!m.supplierId)return;
 const supplier=recordOfKind(s,'supplier',m.supplierId);
 if(supplier?.active===true&&clean(supplier.name))return supplier;
}

export function quoteSuppliers(s:State){
 const byId=new Map<string,Entity>();
 for(const member of all(s,'member') as Member[]){
  const supplier=eligibleSupplier(s,member);
  if(supplier)byId.set(supplier.id,supplier);
 }
 return byId;
}

export function publications(s:State){
 return (all(s,'srm_publication') as PublicationRecord[]).reverse();
}
export function ownInvitation(s:State,m:Member,id:string|null){
 const supplier=eligibleSupplier(s,m);
 if(supplier&&id){
  for(const publication of publications(s)){
   const invitation=publication.invitations.find(row=>row.id===id&&row.supplierId===supplier.id);
   if(invitation)return {publication,invitation};
  }
 }
 throw new AppError('该询价不存在或当前账号无权访问。',403);
}

export function quoteFor(s:State,invitation:InvitationSnapshot){
 const quote=recordOfKind<QuoteRecord>(s,'srm_quote','srm_quote_'+invitation.id);
 if(quote&&(quote.supplierId!==invitation.supplierId||quote.invitationId!==invitation.id))
  throw new AppError('报价与邀请不匹配，请联系管理员。',409);
 return quote;
}

export function publicTerms({title,deadline,tax,freight,leadStart,note}:SrmTerms):SrmTerms{
 return {title,deadline,tax,freight,leadStart,note};
}

export function externalInvitation(p:PublicationRecord,invitation:InvitationSnapshot,quote?:QuoteRecord):SrmInvitation{
 const items=invitation.items.map(({id,lineNo,name,spec,qty,unit,requirement,files})=>
  ({id,lineNo,name,spec,qty,unit,requirement,files}));
 const prices=quote?.prices??items.map(({id})=>({id,unitPrice:null,moldFee:null,moq:null,leadDays:null,note:''}));
 return {
  ...publicTerms(p),rfqNo:p.rfqNo,version:p.version,publishedAt:p.publishedAt,id:invitation.id,
  status:quote?.receipt?'submitted':Date.now()>=Date.parse(p.deadline)?'expired':quote?'draft':'pending',
  items,files:invitation.files,prices,quoteVersion:quote?.version??0,savedAt:quote?.savedAt??null,receipt:quote?.receipt??null
 };
}

export function staffPublication(s:State,p:PublicationRecord):SrmPublication{
 return {
  ...publicTerms(p),id:p.id,rfqNo:p.rfqNo,version:p.version,publishedAt:p.publishedAt,
  sourceVersion:p.sourceVersion,draftVersion:p.draftVersion,
  invitations:p.invitations.map(entry=>{
   const {supplierId,supplierCode,company,items,files}=entry;
   const quote=quoteFor(s,entry);
   return {supplierId,supplierCode,company,items,files,receipt:quote?.receipt??null,prices:quote?.receipt?quote.prices:[]};
  })
 };
}
