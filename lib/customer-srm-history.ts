export type CustomerSrmRow={
 channel:'srm'|'manual'|'upload';
 customerCode:string;customerName:string;model:string;color:string;sourceVersion:number;
 company:string;supplierCode:string;rfqNo:string;receiptNo:string;title:string;
 submittedAt:string;submittedBy:string;
 name:string;spec:string;unit:string;qty:number|null;requirement:string;
 unitPrice:number;tax:0|13;netPrice:number;moldFee:number|null;moq:number|null;leadDays:number|null;note:string;
};

export type CustomerSrmHistory={rows:CustomerSrmRow[]};
