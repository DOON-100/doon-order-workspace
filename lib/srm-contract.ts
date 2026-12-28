// Browser-safe transfer types. Internal source and supplier IDs never enter an external invitation.
export type SrmFile={id:string;name:string;type:string;size:number};
export type SrmLine={
 id:string;lineNo:number;name:string;spec:string;qty:number;unit:string;requirement:string;files:SrmFile[];
};
export type SrmPrice={
 id:string;unitPrice:number|null;moldFee:number|null;moq:number|null;leadDays:number|null;note:string;
};
export type SrmTerms={
 title:string;deadline:string;tax:0|13;freight:string;leadStart:string;note:string;
};
export type SrmReceipt={receiptNo:string;submittedAt:string;submittedBy:string};
export type SrmInvitation=SrmTerms&{
 id:string;rfqNo:string;version:number;publishedAt:string;items:SrmLine[];files?:SrmFile[];
 status:'pending'|'draft'|'submitted'|'expired';quoteVersion:number;prices:SrmPrice[];
 savedAt:string|null;receipt:SrmReceipt|null;
};
export type SrmData={userId:string;company:string;canQuote:boolean;invitations:SrmInvitation[]};
export type SrmQuoteInput={id:string;version:number;quoteVersion:number;prices:SrmPrice[];token:string;expectedUserId?:string};

// Staff submit selected source rows; server checks the saved BOM version and freezes public fields.
export type SrmPublishLine={
 materialId:string;name:string;spec:string;unit:string;qty:number;requirement:string;
};
export type SrmDeskFileRef={id:string;version:number;digest:string};
export type SrmRecipient={supplierId:string;lines:{materialId:string;fileIds:string[]}[];deskFiles?:SrmDeskFileRef[]};
export type SrmPublishInput=SrmTerms&{
 sourceId:string;sourceVersion:number;draftVersion:number;basisKey:string;token:string;
 items:SrmPublishLine[];recipients:SrmRecipient[];staffDraftVersion:number;
};
export type SrmStaffDraftInput={sourceId:string;version:number;draft:unknown|null};
export type SrmStaffInvitation={
 supplierId:string;supplierCode:string;company:string;items:(SrmLine&{materialId:string})[];files?:SrmFile[];
 receipt:SrmReceipt|null;prices:SrmPrice[];
};
export type SrmPublication=SrmTerms&{
 id:string;rfqNo:string;version:number;publishedAt:string;sourceVersion:number;draftVersion:number;
 invitations:SrmStaffInvitation[];
};
export type SrmStaffData={
 suppliers:{id:string;name:string}[];publications:SrmPublication[];staffDraft:SrmStaffDraftInput;
 notifications:{rfqNo:string;company:string;submittedAt:string;receiptNo:string}[];
};

export const srmFileLabel=(name:string)=>name.replace(/\.srmcad$/i,'');
