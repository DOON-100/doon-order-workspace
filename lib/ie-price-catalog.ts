import {z} from 'zod';
import {strictDate} from './domain';
import {ieNumericValue} from './ie-quote-input';
import {isSupplierOffer} from './ie-supplier-lookup';
import type {IeCatalog} from './ie-quotes';
export {isSupplierOffer};

const text=(length:number)=>z.string().trim().max(length).optional();
const date=z.string().refine(v=>{try{return !!v&&strictDate(v)===v;}catch{return false;}},'日期无效');
export const ieCatalogMetadata={
 supplier:text(240),frameType:text(240),processType:text(240),color:text(500),
 currency:z.string().trim().regex(/^[A-Z]{3}$/).optional(),taxBasis:z.enum(['exclusive','inclusive']).optional(),
 taxRate:z.number().finite().min(0).max(1).optional(),notes:text(4000),evidenceId:text(120),
 materialCode:text(240),customerAccountId:text(120),supplierCode:text(240),minimumQuantity:ieNumericValue.optional(),
 expiresAt:z.union([z.literal(''),date]).optional(),hold:z.boolean().optional(),toolPrice:ieNumericValue.optional(),
 exchangeRateCnyPerUnit:ieNumericValue.refine(v=>v>0,'汇率必须大于 0').optional()
};
export type IeCatalogMetadata=z.infer<z.ZodObject<typeof ieCatalogMetadata>>&{sourceImportId?:string;sourceSheet?:string;sourceRow?:number};
export const ieCatalogFields=z.object({
 id:z.string().trim().min(1).max(120).optional(),version:z.number().int().positive().optional(),
 category:z.enum(['material','process','plating','general']),name:z.string().trim().min(1).max(240),
 specification:z.string().trim().max(1000),unit:z.string().trim().max(40),basePrice:ieNumericValue,standardSeconds:ieNumericValue.nullable(),
 priceSource:z.string().trim().min(1).max(1000),effectiveDate:date,active:z.boolean(),...ieCatalogMetadata
}).strict();
export const ieCatalogInput=ieCatalogFields
 .refine(c=>c.category==='material'||(!isSupplierOffer(c)&&c.toolPrice===undefined),'仅材料报价支持供应商取价条件')
 .refine(c=>!c.expiresAt||c.expiresAt>=c.effectiveDate,'截止日期不能早于生效日期')
 .refine(c=>!c.exchangeRateCnyPerUnit||c.currency!=='CNY'||c.exchangeRateCnyPerUnit===1,'人民币报价汇率应为 1');
export type IeCatalogInput=z.infer<typeof ieCatalogInput>;
export function publicIeCatalog(c:IeCatalog){
 const {id,version,category,name,specification,unit,basePrice,standardSeconds,priceSource,effectiveDate,active,
  supplier,frameType,processType,color,currency,taxBasis,taxRate,notes,evidenceId,sourceImportId,sourceSheet,sourceRow,
  materialCode,customerAccountId,supplierCode,minimumQuantity,expiresAt,hold,exchangeRateCnyPerUnit,toolPrice}=c;
 return {id,version,category,name,specification,unit,basePrice,standardSeconds,priceSource,effectiveDate,active,
  supplier,frameType,processType,color,currency,taxBasis,taxRate,notes,evidenceId,sourceImportId,sourceSheet,sourceRow,
  materialCode,customerAccountId,supplierCode,minimumQuantity,expiresAt,hold,exchangeRateCnyPerUnit,toolPrice};
}
export function ieCatalogIsCnyExclusive(c:Pick<IeCatalog,'currency'|'taxBasis'>){return (!c.currency||c.currency==='CNY')&&(!c.taxBasis||c.taxBasis==='exclusive');}
export function ieCatalogOfferKey(c:IeCatalogInput){
 const conditions=isSupplierOffer(c)?[c.materialCode,c.customerAccountId,c.supplierCode,c.minimumQuantity,c.expiresAt,c.hold,c.exchangeRateCnyPerUnit]:[];
 return JSON.stringify([c.category,c.name,c.specification,c.unit,c.supplier||'',c.frameType||'',c.processType||'',c.color||'',
  c.currency||'CNY',c.taxBasis||'exclusive',c.taxRate??0,c.effectiveDate,c.basePrice,c.standardSeconds,c.toolPrice,...conditions]
  .map(v=>typeof v==='string'?v.normalize('NFKC').trim():v));
}
