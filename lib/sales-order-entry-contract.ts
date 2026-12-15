import {z} from 'zod'
import type {CustomerAccount} from './domain'
import {orderNoteTextLimit,orderNoteImageLimit,transactionTypes,type analyze} from './sales-order-entry'

const field=z.string().max(256), id=field.trim().min(1), text=z.string().max(1000)
const version=z.number().int().positive(), glossaryVersion=z.number().int().nonnegative()
const pCode=z.string().regex(/^P(?:[1-9]|[1-5]\d|6[0-7])$/)
const mutation={teamId:id,token:z.string().uuid()}
const imageData=z.string().max(2_796_240)
const translations=z.record(z.string().regex(/^\d{1,3}:P(?:[1-9]|[1-5]\d|6[0-7])$/),text)
const draftSchema=z.object({
  note:z.object({
    text:z.string().max(orderNoteTextLimit),
    images:z.array(imageData.min(1)).max(orderNoteImageLimit)
  }).strict().optional(),
  order:z.object({
    po:field,customerPo:field,customer:field,salesperson:field,billDate:field,deliveryDate:field,urgent:z.boolean().optional(),
    collection:field,orderType:field,styleCode:field,transactionType:field.refine(value=>transactionTypes.includes(value)).optional(),customerGrade:field,qualityGrade:field,reviewedAt:field.optional(),formatVersion:version.optional()
  }).strict(),
  lines:z.array(z.object({
    image:imageData,drawing:field,model:field,color:field,material:field,lensType:field,
    quantity:field,sourcePrice:field,unit:field,requestedDelivery:field,urgent:z.boolean(),remark:z.string().max(4000),
    pFields:z.record(pCode,text)
  }).strict()).min(1).max(1000),
  pColumns:z.array(pCode).max(67),
  // 仅用于翻单和修订保留输入列次序，导出仍按工艺排序。
  autoLensColumns:z.array(z.string().regex(/^P3[89]$/)).max(2).optional(),
  zhOverrides:translations,enOverrides:translations.optional(),
  layoutReady:z.boolean()
}).strict()
export const approveSchema=z.object({
  ...mutation,customerId:id,glossaryVersion,draft:draftSchema,reviewer:field.trim(),
  id:id.optional(),version:version.optional(),revision:version.optional(),restore:z.literal(true).optional(),
  sourceId:id.optional(),sourceVersion:version.optional()
}).strict()
export const statusSchema=z.object({...mutation,id,version,revision:version,status:z.literal('void')}).strict()
export const glossarySchema=z.object({token:mutation.token,teamId:field.optional(),glossaryVersion,glossary:z.record(text.trim().min(1),text.trim().min(1))}).strict()
export const translateSchema=z.object({
  teamId:field.optional(),
  direction:z.enum(['en-to-zh','zh-to-en']).optional(),
  texts:z.array(text.trim().min(1)).min(1).max(50)
}).strict()

export type SalesEntryApprove = z.infer<typeof approveSchema>
export type SalesDraft = SalesEntryApprove['draft']
export type SalesEntryGlossary = Pick<z.infer<typeof glossarySchema>,'glossary'|'glossaryVersion'>
export type SalesEntryCustomer = Pick<CustomerAccount,'id'|'customer'|'customerCode'|'salesName'> & {
  teamId:string
  salespeople:string[]
}

type Summary = Pick<ReturnType<typeof analyze>,'totalQuantity'|'totalProductionQty'|'total'>
type Header = Pick<SalesDraft['order'],'po'|'billDate'|'customer'|'customerGrade'|'customerPo'|'orderType'|'styleCode'|'salesperson'>
export type SalesEntryRow = Omit<z.infer<typeof statusSchema>,'token'|'status'> & Header & Summary & {
  status:'approved'|'void'
  customerId:string
  lineCount:number
  drawings:string
  models:string
  reviewer:string
  reviewedBy:string
  reviewedAt:string
}

/** 同年同客户无历史序号时只返回以短横线结尾的前缀，不占号。 */
export type SalesEntryNumber = {po:string}
export type SalesEntryData = SalesEntryGlossary & {
  salesFormatVersion?:number
  teamId:string
  teams:{id:string;name:string;manualSalespeople?:string[]}[]
  customers:SalesEntryCustomer[]
  orders:SalesEntryRow[]
  aiAvailable:boolean
}
export type SalesEntryDetail = {
  row:SalesEntryRow
  draft:SalesDraft
  glossary:Record<string,string>
  versions:number[]
}
export type SalesEntryTranslations = {translations:Record<string,string>}
