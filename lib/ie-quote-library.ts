export type IeQuoteLibraryRow={
 kind:'source'|'draft'|'engineering';id:string;version:number;lineId:string;
 number:string;status:string;date:string;customerCode:string;customerName:string;
 model:string;color:string;drawingNo:string;quantity:string|number|null;
 cost:number|null;cny:number|null;usd:number|null;updatedBy:string;
};
export type IeQuoteLibraryDetail={
 row:IeQuoteLibraryRow;
 fields:{label:string;value:string|number|null}[];
 materials:{
  name:string;specification:string;unit:string;usage:number|null;basePrice:number|null;coefficient:number|null;amount:number|null;
  materialCode:string;priceSource:string;
 }[];
};
