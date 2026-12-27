import {z} from 'zod'
import type {CustomerAccount} from './domain'
import {hasHiddenOptionalValues,optionalColumnFields,orderNoteTextLimit,orderNoteImageLimit,transactionTypes,type analyze} from './sales-order-entry'

const field=z.string().max(256), id=field.trim().min(1), text=z.string().max(1000)
const version=z.number().int().positive(), glossaryVersion=z.number().int().nonnegative()
const pCode=z.string().regex(/^P(?:[1-9]|[1-5]\d|6[0-7])$/)
const optionalColumn=z.enum(optionalColumnFields)
const optionalColumns=z.array(optionalColumn).max(optionalColumnFields.length)
  .refine(keys=>new Set(keys).size===keys.length,'基础表头重复。')
const choosing=z.array(z.union([pCode,optionalColumn])).max(67+optionalColumnFields.length)
  .refine(keys=>new Set(keys).size===keys.length).optional()
const mutation={teamId:id,token:z.string().uuid()}
const imageData=z.string().max(2_796_240)
const translations=z.record(z.string().regex(/^\d{1,3}:P(?:[1-9]|[1-5]\d|6[0-7])$/),text)
export const salesEntryMaxRows=1000
export const salesEntryMaxOperations=10000
export const draftSchema=z.object({
  note:z.object({
    text:z.string().max(orderNoteTextLimit),
    images:z.array(imageData.min(1)).max(orderNoteImageLimit)
  }).strict().optional(),
  order:z.object({
    po:field,customerPo:field,customer:field,salesperson:field,billDate:field,deliveryDate:field,urgent:z.boolean().optional(),
    collection:field,orderType:field,styleCode:field,transactionType:field.refine(value=>transactionTypes.includes(value)).optional(),customerGrade:field,qualityGrade:field,reviewedAt:field.optional(),formatVersion:version.optional()
  }).strict(),
  lines:z.array(z.object({
    image:imageData,drawing:field,model:field,modelName:field.optional(),customerColor:field.optional(),sku:field.optional(),
    color:field,material:field,lensType:field,
    quantity:field,sourcePrice:field,unit:field,requestedDelivery:field,urgent:z.boolean(),remark:z.string().max(4000),
    pFields:z.record(pCode,text)
  }).strict()).min(1).max(salesEntryMaxRows),
  optionalColumns:optionalColumns.optional(),pColumns:z.array(pCode).max(67),
  // 仅用于翻单和修订保留输入列次序，导出仍按工艺排序。
  autoLensColumns:z.array(z.string().regex(/^P3[89]$/)).max(2).optional(),
  zhOverrides:translations,enOverrides:translations.optional(),
  layoutReady:z.boolean()
}).strict()
export const approveSchema=z.object({
  ...mutation,customerId:id,glossaryVersion,draft:draftSchema,reviewer:field.trim(),
  draftId:z.string().uuid().optional(),draftVersion:version.optional(),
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
  modelNames?:string
  customerColors?:string
  skus?:string
  reviewer:string
  reviewedBy:string
  reviewedAt:string
}

/** 同年同客户无历史序号时只返回以短横线结尾的前缀，不占号。 */
export type SalesEntryNumber = {po:string}
export type SalesEntryData = SalesEntryGlossary & {
  salesFormatVersion?:number
  draftSync?:boolean
  draftLive?:boolean
  draftPage?:boolean
  draftImageReuse?:boolean
  draftPageOwnerId?:string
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
export type SalesEntryTranslations = {translations:Record<string,string>}

export type SalesEntryDraftSummary = Pick<SalesEntryRow,
  'id'|'teamId'|'customerId'|'version'|'po'|'customer'|'orderType'|'lineCount'|'totalQuantity'|'total'> & {
  customerPo?:string
  savedAt:string
  origin:'web'|'cli'
}
export type SalesEntryDraftDetail = SalesEntryDraftSummary & {
  draft:SalesDraft
  rowIds:string[]
  previous?:SalesEntryRow
  source?:SalesEntryRow
  fixedPoYear?:string
  choosing?:string[]
}
export type SalesEntryDraftLiveRun = {
  runId:string
  id:string
  teamId:string
  customer:string
  customerPo:string
  version:number
  phase:'done'
  totalChanges:number
  skipped:number
}
export type SalesEntryDraftProgress = Pick<SalesEntryDraftLiveRun,'runId'|'id'|'teamId'|'customer'|'customerPo'|'version'|'skipped'> & {
  phase:'filling'|'saving'|'failed'|'unchanged'
  processed:number
  total:number
  processedRows:number
  totalRows:number
  changed:number
}
export type SalesEntryDraftCounts = Pick<SalesEntryDraftProgress,
  'runId'|'phase'|'processed'|'total'|'processedRows'|'totalRows'|'changed'|'skipped'>
export type SalesEntryDraftSignal = SalesEntryDraftCounts | Pick<SalesEntryDraftLiveRun,'runId'|'phase'|'totalChanges'|'skipped'>
export type SalesEntryDraftLive = {
  teamId:string
  listVersion:string
  runs:SalesEntryDraftLiveRun[]
  inFlight?:SalesEntryDraftProgress[]
}

const localFormId=z.string().max(160)
const pageForm=z.object({
  id:localFormId,teamId:field.trim(),customerId:field.trim(),remoteId:z.string().uuid().optional(),
  version:z.number().int().nonnegative().optional(),savedAt:field.optional(),
  status:z.enum(['empty','local','editing','saving','synced','conflict','error','approved']),
  draft:draftSchema.refine(draft=>!hasHiddenOptionalValues(draft) && draft.lines.every(line=>!line.image||line.image==='[image]') &&
    (!draft.note||draft.note.images.every(image=>image==='[image]'))),
  choosing,rowIds:z.array(z.string().uuid()).max(1000).optional(),
  previousId:id.optional(),sourceId:id.optional()
}).strict().refine(form=>!form.rowIds || (form.rowIds.length===form.draft.lines.length &&
  new Set(form.rowIds).size===form.rowIds.length))
export const salesEntryPageSchema=z.object({
  pageId:z.string().uuid(),ownerId:id,seq:version,teamId:field.trim(),closed:z.literal(true).optional(),
  state:z.object({
    view:z.enum(['new','history','trash']),mode:field,modal:field,preview:field,visible:z.boolean(),
    focus:z.object({field:id,row:z.number().int().min(0).max(1000).optional()}).strict().optional(),
    current:pageForm,drafts:z.array(pageForm).max(3)
  }).strict().refine(state=>state.drafts.every(item=>item.id.trim()) &&
    new Set(state.drafts.map(item=>item.id)).size===state.drafts.length).optional()
}).strict().refine(input=>!input.closed||!input.state)
export type PageForm = z.infer<typeof pageForm>
export type SalesEntryPageInput = z.infer<typeof salesEntryPageSchema>
export type SalesEntryPageState = NonNullable<SalesEntryPageInput['state']>
export type SalesEntryPageAck = {accepted:boolean}
export type SalesEntryPageFormSummary = Omit<PageForm,'draft'|'rowIds'> &
  Pick<SalesEntryRow,'po'|'customerPo'|'customer'|'orderType'|'lineCount'|'totalQuantity'|'total'>
type PageRevision = {pageId:string;seq:number;updatedAt:string}
export type SalesEntryPageSummary = PageRevision & Omit<SalesEntryPageState,'current'|'drafts'> & {
  current:SalesEntryPageFormSummary|null
  drafts:SalesEntryPageFormSummary[]
}
export type SalesEntryPageList = {teamId:string;pages:SalesEntryPageSummary[]}
export type SalesEntryPageDetail = PageRevision & {teamId:string;form:PageForm}

const savedOrder=z.object({id,version,revision:version})
const draftTarget={teamId:id,id:z.string().uuid(),version}
export const saveEntryDraftSchema=z.object({
  ...draftTarget,token:mutation.token,version:version.or(z.literal(0)),customerId:id,ownerId:id.optional(),draft:draftSchema,
  afterToken:mutation.token.optional(),reuseImages:z.literal(true).optional(),
  rowIds:z.array(z.string().uuid()).max(1000).optional(),
  previous:savedOrder.optional(),source:savedOrder.optional(),fixedPoYear:z.string().max(4).optional(),
  choosing
}).strict()
export const deleteEntryDraftSchema=z.object({...draftTarget,token:mutation.token}).strict()
const maxCellText=4000
const cellValue=z.union([z.string().max(maxCellText),z.boolean()])
export function isSalesEntryImageOperation(op:{sheet:string;field:string}) {
  return op.sheet==='lines' && op.field==='image' || op.sheet==='note' && /^images\.[1-4]$/.test(op.field)
}
const editOperation=z.object({
  op:z.enum(['set','clear']),sheet:z.enum(['header','lines','note']),
  rowId:z.union([z.string().uuid(),z.string().regex(/^new:[1-9]\d{0,3}$/)]).optional(),
  field:id,channel:z.enum(['source','zh','en']).optional(),value:z.union([imageData,z.boolean()]).optional(),expected:cellValue.optional()
}).strict().refine(op=>{
  if (!isSalesEntryImageOperation(op)) return op.field!=='image' && !op.field.startsWith('images.') &&
    (typeof op.value!=='string' || op.value.length<=maxCellText)
  if ((op.sheet==='lines')!==!!op.rowId || op.channel) return false
  if (op.expected!==undefined && (typeof op.expected!=='string' || !/^[a-f0-9]{64}$/.test(op.expected))) return false
  if (op.op==='clear') return op.expected!==undefined && op.value===undefined
  return typeof op.value==='string' && /^data:image\/(?:png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(op.value) &&
    (op.value.length-op.value.indexOf(',')-1)%4===0
})
export type SalesEntryDraftOperation=z.infer<typeof editOperation>
export const previewEntryEditsSchema=z.object({
  ...draftTarget,optionalColumns:optionalColumns.optional(),operations:z.array(editOperation).max(salesEntryMaxOperations)
}).strict()
export const applyEntryEditsSchema=previewEntryEditsSchema.extend({
  token:mutation.token,previewHash:z.string().regex(/^[a-f0-9]{64}$/)
})

type OrderNumbers={po?:string;customerPo?:string}
const numberKey=(value='')=>value.normalize('NFKC').replace(/\s+/gu,'').replace(/[‐‑‒–—―−]/gu,'-').toUpperCase()
export function productionNumberKey(value?:string) {
  const key=numberKey(value)
  return key.endsWith('-')?'':key
}

// 一个非空单号相同即可提示核对。另一项如有冲突，不能自动合并两张订单。
export function salesEntryNumberMatch(a:OrderNumbers,b:OrderNumbers) {
  const left=numberKey(a.customerPo),right=numberKey(b.customerPo)
  const po=productionNumberKey(a.po),other=productionNumberKey(b.po)
  if (!(left && left===right || po && po===other || !left && po && po===right || !right && other && other===left))
    return
  return left && right && left!==right || po && other && po!==other?'conflict':'match'
}

export const findEntryDraftSchema=z.object({
  teamId:id,customerId:id,customerPo:field.trim().default(''),po:field.trim().refine(value=>!!productionNumberKey(value)).optional()
}).strict()
export const previewEntryFillSchema=findEntryDraftSchema.extend({
  id:draftTarget.id,version:version.or(z.literal(0)),optionalColumns:optionalColumns.optional(),operations:previewEntryEditsSchema.shape.operations
})
export const applyEntryFillSchema=previewEntryFillSchema.extend({
  token:mutation.token,previewHash:applyEntryEditsSchema.shape.previewHash
})
