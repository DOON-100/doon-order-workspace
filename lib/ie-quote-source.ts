import type {IeSourceProcesses,IeProcessCatalog} from './ie-source-process';
import type {IePlatingPlan} from './ie-plating-plan';
import type {IeSourceRfq} from './ie-source-rfq';
import type {BomRouting} from './ie-production-bom';
import type {DeskBom} from './ie-desk-materials';

export type IeSourceMaterial = {
 roundToCents?:true;
 id:string;materialCode?:string;name:string;specification:string;usage:number|null;basePrice:number|null;coefficient:number|null;
 unit:string;candidateUnit:string;alternateUnit:string;unitStatus:'confirmed'|'candidate'|'conflict'|'unknown';
};
export type IeSourcePlating = {
 plan?:IePlatingPlan;
 reworkFollowsFirst?:boolean;
 mode:'pending'|'net'|'once'|'repeat';
 first:number|null;yieldPercent:number|null;rework:number|null;extra:number|null;scrap:number|null;
};
export type IeSourceAmounts = {
 material:number|null;loss:number|null;plating:number|null;cost:number|null;cny:number|null;usd:number|null;
};
export type IeQuoteSource = {
 id:string;kind:'ie_quote_source';version:number;customerAccountId:string;customerCode:string;customerName:string;
 model:string;color:string;drawingNo:string;drawingVersion:string;quantity:number|null;basisOnly:boolean;
 filename:string;sheet:string;sheetIndex:number;sourceFilename:string;sha256:string;
 precision:2|6;lossPercent:number|null;materials:IeSourceMaterial[];unpricedCount?:number;plating:IeSourcePlating;
 labor:number|null;outsourcing:number|null;fixed:number|null;rack:number|null;rackIncluded?:boolean|null;fx:number|null;marginPercent:number|null;
 sourceUpdatedDate?:string;historyPrice?:{currency:'CNY'|'USD';unitPrice:number}|null;
 tooling?:{mode:'off'|'separate';amountCny:number|null};
 original:IeSourceAmounts;
};
export type IeSourceCandidate = {
 id:string;lineId:string;version:number;quoteNo:string;model:string;color:string;drawingNo:string;drawingVersion:string;
 quantity:number|null;quantityMin:number|null;quantityMax:number|null;colorMatch:'exact'|'possible'|'different';
};
export type IeSourceSummary = Pick<IeQuoteSource,'id'|'version'|'customerAccountId'|'customerCode'|'customerName'|'model'|'color'|'drawingNo'|'drawingVersion'|'quantity'|'basisOnly'> & {
 pendingUnits:number;candidateCount:number;filenameMismatch:boolean;draftVersion:number|null;
 profileVersion?:number;orderVersion?:number;colorLabel?:string;
 description?:string;rfq?:string;artworkBox?:number[];
};
export type IeRfqTarget={id:string;version:number;draftVersion:number;basisKey:string};
export type IeSourceDetail = {
 legacyWorkbook?:{canDownload:boolean};
 needsReview?:boolean;
 bomRouting?:BomRouting[];
 updatedTargets?:{id:string;draftVersion:number;pendingUnits:number}[];
 processes?:IeSourceProcesses;processCatalog?:IeProcessCatalog;inquiryExcluded?:string[];
 source:IeQuoteSource;candidates:IeSourceCandidate[];input:IeSourceInput;trial:IeSourceTrial;derived:string[];
 initial:{input:IeSourceInput;trial:IeSourceTrial};basisKey:string;
 draft:{version:number;updatedAt:string;updatedBy:string}|null;
};
export type IeSourceMaterialEdit = Pick<IeSourceMaterial,'id'>&Partial<Pick<IeSourceMaterial,'usage'|'basePrice'|'coefficient'>>&{
 offer?:{id:string;version:number;code:string;priceSource:string};
};
export type IeSourceFees = Pick<IeQuoteSource,'labor'|'outsourcing'|'fixed'|'rack'|'lossPercent'>&{plating:number|null};
export type IeSourcePrice = {currency:'CNY'|'USD';unitPrice:number;stage?:'final'};
export type IeSourceSale = {
 toolingShareCny?:number|null;toolTotalCny?:number|null;
 targetCny:number|null;targetUsd:number|null;unitCny:number|null;unitUsd:number|null;
 grossProfit:number|null;grossMarginPercent:number|null;
 targetMarginPercent:number|null;targetMarkupPercent:number|null;
 productCny:number|null;productUsd:number|null;
 toolingCny:number|null;toolingUsd:number|null;totalCny:number|null;totalUsd:number|null;
};
export type IeSourceInput = {
 bom?:DeskBom;toolMode?:'off'|'share'|'separate';
 business?:{reference:string;customerModel:string;title:string;terms:string;sales:string;currency:'CNY'|'USD'};
 processes?:IeSourceProcesses;rfq?:IeSourceRfq;
 id:string;version:number;
 units:{id:string;unit:string;reason:string}[];
 plating:IeSourcePlating;quantity:number|null;includeRack:boolean|null;fx:number|null;marginPercent:number|null;
 materialEdits:IeSourceMaterialEdit[];fees:IeSourceFees;priceOverride:IeSourcePrice|null;discountPercent:number|null;
 pricingBasis:'margin'|'markup';markupPercent:number|null;
 toolingCny:number|null;
};
export type IeSourceTrial = {
 amounts:IeSourceAmounts;sale:IeSourceSale;issues:string[];pendingUnits:number;materialAmounts:(number|null)[];
 materialWithLoss?:(number|null)[];materialWithLossTotal?:number|null;materialTotal?:number|null;
};
