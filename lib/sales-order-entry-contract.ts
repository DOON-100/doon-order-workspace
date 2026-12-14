import type {SalesDraft} from './sales-order-entry'

export type SalesEntryCustomer = {
  id:string
  teamId:string
  customer:string
  customerCode:string
  salesName:string
  salespeople:string[]
}

export type SalesEntryRow = {
  id:string
  teamId:string
  customerId:string
  version:number
  revision:number
  status:'approved'|'void'
  po:string
  billDate:string
  customer:string
  customerGrade:string
  customerPo:string
  orderType:string
  styleCode:string
  salesperson:string
  lineCount:number
  totalQuantity:number
  totalProductionQty:number
  total:number
  drawings:string
  models:string
  reviewer:string
  reviewedBy:string
  reviewedAt:string
}

export type SalesEntryGlossary = {glossary:Record<string,string>;glossaryVersion:number}
/** 同年同客户无历史序号时只返回以短横线结尾的前缀，不占号。 */
export type SalesEntryNumber = {po:string}
export type SalesEntryData = SalesEntryGlossary & {
  salesFormatVersion?:number
  teamId:string
  teams:{id:string;name:string}[]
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
type Mutation = {token:string;teamId:string}
export type SalesEntryApprove = Mutation & {
  customerId:string
  glossaryVersion:number
  draft:SalesDraft
  reviewer:string
  id?:string
  version?:number
  revision?:number
  sourceId?:string
  sourceVersion?:number
}
export type SalesEntryStatus = Mutation & Pick<SalesEntryRow,'id'|'version'|'revision'|'status'>
export type SalesEntrySaveGlossary = {token:string} & SalesEntryGlossary
export type SalesEntryTranslate = {texts:string[];direction?:'en-to-zh'|'zh-to-en'}
export type SalesEntryTranslations = {translations:Record<string,string>}
