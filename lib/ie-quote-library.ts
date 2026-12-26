export type IeQuoteLibraryRow={
 kind:'source'|'draft'|'engineering';id:string;version:number;lineId:string;
 number:string;status:string;date:string;customerCode:string;customerName:string;
 model:string;color:string;drawingNo:string;quantity:string|number|null;
 cost:number|null;cny:number|null;usd:number|null;updatedBy:string;
 sourceId?:string;sourceVersion?:number;
 breakdown?:{
  targetCny?:number|null;toolingShareCny?:number|null;
  targetPrice?:number|null;grossMarginPercent?:number|null;tooling?:number|null;total?:number|null;
  sales?:string;issues?:string;
  plate?:{
   vendor:string;spec:string;first:number|null;yieldPercent:number|null;model:string;rates:(number|null)[];
   extra:number|null;scrap:number|null;count:number|null;total:number|null;margin:number|null;
   suggested:number|null;price:number|null;source:string;reviewer:string;status:string;
  };
  material:number|null;loss:number|null;plating:number|null;labor:number|null;outsourcing:number|null;
  fixed:number|null;marginPercent:number|null;unitPrice:number|null;currency:string;fx?:number|null;
 };
};
export type IeQuoteLibraryDetail={
 row:IeQuoteLibraryRow;
 fields:{label:string;value:string|number|null}[];
 materials:{
  name:string;specification:string;unit:string;usage:number|null;basePrice:number|null;coefficient:number|null;amount:number|null;
  materialCode:string;priceSource:string;lossPercent?:number|null;withLoss?:number|null;
 }[];
};
