import type {z} from 'zod'
import {all, newId, now, recordOfKind, type Entity, type Member, type State} from './domain'
import {AppError, audit, bucket, commit, json} from './store'
import {sha256Hex,sha256Json} from './sha256'
import {markRevisionRollback,publishWithNewObjects} from './workspace-object-publication'
import {analyze,currentSalesFormatVersion,hasHiddenOptionalValues,newLine,newOrder} from './sales-order-entry'
import {
  applyEntryEditsSchema,deleteEntryDraftSchema,previewEntryEditsSchema,saveEntryDraftSchema,
  applyEntryFillSchema,findEntryDraftSchema,previewEntryFillSchema,productionNumberKey,salesEntryNumberMatch,
  type SalesEntryApprove,type SalesEntryDraftDetail,type SalesEntryDraftLive,type SalesEntryDraftSummary
} from './sales-order-entry-contract'
import type {SalesEntryScope} from './sales-order-entry-api'
import {decodeOrderImage,imageRatio} from './sales-order-image'
import {editDraftCells,newRowId,projectCells,updateCellMeta,type CellMeta,type DraftContent} from './sales-entry-draft-cells'
import {beginDraftFill,currentDraftProgress,draftProgressStream,notifyDraftSaved,observeDraftRuns} from './sales-entry-draft-live'
import {pendingPageEdit} from './sales-entry-draft-page'

export const entryDraftKind='sales_entry_draft'
export const entryDraftRequestKind='sales_entry_draft_request'
type StoredDraft = Entity & {
  kind:typeof entryDraftKind
  ownerId:string
  summary:SalesEntryDraftSummary
  digest:string
  fileKey?:string
  deleted?:boolean
}
type Snapshot = DraftContent & {cellMeta:CellMeta;lastEdit?:EditResult}
type Target={id:string;teamId:string;version:number}
type SaveInput=z.infer<typeof saveEntryDraftSchema>
type EditInput=z.infer<typeof previewEntryEditsSchema>
type FindInput=z.infer<typeof findEntryDraftSchema>
type FillInput=z.infer<typeof previewEntryFillSchema>
const recordId=(id:string)=>entryDraftKind+'_'+id
export function closedEntryDraft(s:State,m:Member,id:string,teamId:string,customerId:string) {
  const row=recordOfKind<StoredDraft>(s,entryDraftKind,recordId(id))
  return !!row?.deleted && row.ownerId===m.id && row.summary.teamId===teamId && row.summary.customerId===customerId
}
const conflict=()=>new AppError('同步草稿已更新或删除。当前内容未覆盖，请重新读取最新草稿。',409)
const denied=()=>new AppError('草稿不存在或无权访问。',403)
function visible(item:StoredDraft,m:Member,scope:SalesEntryScope) {
  const row=item.summary
  return item.ownerId===m.id && scope.customers.some(c=>c.teamId===row.teamId&&
    c.id===row.customerId && c.customerCode===row.customer)
}
function owned(s:State,m:Member,scope:SalesEntryScope,id:string) {
  const item=recordOfKind<StoredDraft>(s,entryDraftKind,recordId(id))
  if (!item || !visible(item,m,scope)) throw denied()
  if (item.deleted) throw conflict()
  return item
}
function checkVersion(item:StoredDraft,target:Target) {
  if (item.summary.teamId!==target.teamId || item.summary.version!==target.version) throw conflict()
}

async function load(item:StoredDraft):Promise<Snapshot> {
  const bytes=item.fileKey && await (await bucket().get(item.fileKey))?.arrayBuffer()
  if (!bytes || await sha256Hex(bytes)!==item.digest)
    throw new AppError('同步草稿内容缺失或校验失败，请核对最新版本。',409)
  return JSON.parse(new TextDecoder().decode(bytes))
}

function details(item:StoredDraft,{draft,rowIds,previous,source,choosing,fixedPoYear}:Snapshot):SalesEntryDraftDetail {
  return {...item.summary,draft,rowIds,previous,source,choosing,fixedPoYear}
}

async function matchingDrafts(s:State,m:Member,scope:SalesEntryScope,input:FindInput) {
  const customer=scope.getCustomer(input.customerId)
  const matches:SalesEntryDraftSummary[]=[]
  let conflicting=false
  const requested=productionNumberKey(input.po)
  for (const item of all(s,entryDraftKind) as StoredDraft[]) {
    const row=item.summary
    if (item.deleted || item.ownerId!==m.id || row.teamId!==input.teamId ||
      row.customerId!==customer.id || row.customer!==customer.customerCode) continue
    if (!input.customerPo) {
      if (!requested || productionNumberKey(row.po)===requested) matches.push(row)
      continue
    }
    // 已保存的早期草稿没有把客户单号放在摘要里。
    const customerPo=row.customerPo??(await load(item)).draft.order.customerPo
    const match=salesEntryNumberMatch({customerPo,po:row.po},input)
    if (match) matches.push({...row,customerPo})
    if (match==='conflict') conflicting=true
  }
  // 同一客户可开多张单。自动预填不占号，也不能据此认定是哪张草稿。
  const byCustomerOnly=!input.customerPo && !requested
  if (matches.length===1 && !conflicting && !byCustomerOnly && (!input.customerPo || !matches[0].customerPo)) {
    const saved=await load(owned(s,m,scope,matches[0].id))
    conflicting=saved.fixedPoYear===undefined && saved.previous?.status!=='approved'
  }
  return {matches,ambiguous:conflicting || matches.length>1 || byCustomerOnly && matches.length>0}
}

async function prepareFill(s:State,m:Member,scope:SalesEntryScope,input:FillInput) {
  const creating=input.version===0
  let po=input.po
  for (const op of input.operations) {
    if (op.op!=='set'||op.expected!==undefined||op.sheet==='header'&&op.field==='customerPo')
      throw new AppError('只允许补填空格，不可改动客户单号、覆盖或清空已有值。')
    if (creating&&op.sheet==='lines'&&!op.rowId?.startsWith('new:'))
      throw new AppError('新建草稿需要使用 new:1 等明细行标识。')
    if (op.sheet==='header' && op.field==='po') {
      if (typeof op.value!=='string' || !productionNumberKey(op.value)) throw new AppError('请填写完整生产单号。')
      if (po && productionNumberKey(po)!==productionNumberKey(op.value))
        throw new AppError('查找条件和填写的生产单号不一致，请重新核对。',409)
      po=op.value
    }
  }
  // 已选定的草稿按自己的 ID 和版本接续，不能仅凭客户或自动预填号决定目标。
  if (!creating && !input.customerPo) {
    const selected=owned(s,m,scope,input.id).summary
    if (selected.customerId!==input.customerId ||
        input.po && productionNumberKey(selected.po)!==productionNumberKey(input.po)) throw conflict()
    if (po && !selected.po) {
      const {matches}=await matchingDrafts(s,m,scope,{...input,po})
      if (matches.length) throw conflict()
    }
    return
  }
  const {matches,ambiguous}=await matchingDrafts(s,m,scope,{...input,po})
  // 无单号另开时把当前候选一起绑定到预览，提交前有人新建或修改草稿则须重读。
  if (!input.customerPo && !po) return matches.map(row=>[row.id,row.version])
  if (ambiguous || (creating?matches.length>0:matches[0]?.id!==input.id||matches[0]?.version!==input.version))
    throw new AppError('客户单号或生产单号匹配的草稿已变化、不唯一或单号冲突，请重新查找并核对。',409)
}

async function initialDraft(scope:SalesEntryScope,input:FillInput):Promise<SalesEntryDraftDetail> {
  const {id,teamId,customerId,customerPo}=input
  const account=scope.getCustomer(customerId)
  const order={...newOrder(),customer:account.customerCode,salesperson:account.salesName,customerPo}
  // 如果只填表头，仍为网页保留可输入的一行。明细行由 editDraftCells 按别名创建。
  const rows=input.operations.some(op=>op.sheet==='lines')?[]:[await newRowId(id,0,'blank')]
  return {id,teamId,customerId,customerPo,customer:order.customer,version:0,po:'',orderType:'',
    lineCount:0,totalQuantity:0,total:0,savedAt:'',origin:'cli',rowIds:rows,
    draft:{order,lines:rows.map(()=>newLine()),optionalColumns:[],pColumns:[],zhOverrides:{},layoutReady:true}}
}

export async function readEntryDraft(action:string,params:URLSearchParams,s:State,m:Member,scope:SalesEntryScope,revalidateSession?:()=>boolean) {
  if(action==='sales-entry-draft-live'&&params.get('stream')==='1'&&revalidateSession){
    return draftProgressStream(m.id,scope.customers,revalidateSession)
  }
  if (action==='sales-entry-drafts'||action==='sales-entry-draft-live') {
    const drafts=(all(s,entryDraftKind) as StoredDraft[]).filter(item=>!item.deleted&&visible(item,m,scope))
      .map(item=>item.summary).sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
    const listVersion=await sha256Json(drafts.map(row=>[row.id,row.version]))
    if (action==='sales-entry-draft-live') {
      // 旧网页仍会读取这三个字段，兼容响应不携带任何单元格内容。
      const runs=observeDraftRuns(m.id,scope.teamId,scope.customers,drafts)
        .map(run=>({...run,changes:[],durationMs:0,elapsedMs:0}))
      return json({teamId:scope.teamId,listVersion,runs,inFlight:currentDraftProgress(m.id,scope.customers)} satisfies SalesEntryDraftLive)
    }
    return json({teamId:scope.teamId,listVersion,drafts})
  }
  const item=owned(s,m,scope,params.get('id')||'')
  const snapshot=await load(item)
  if (action==='sales-entry-draft-image') {
    if (Number(params.get('version'))!==item.summary.version) throw conflict()
    const row=params.get('rowId'),note=params.get('noteIndex')
    if (!!row===!!note || note&&!/^[1-4]$/.test(note)) throw new AppError('请选择一张草稿图片。')
    const source=row?snapshot.draft.lines[snapshot.rowIds.indexOf(row)]?.image:snapshot.draft.note?.images[Number(note)-1]
    if (!source) throw new AppError('该格没有图片。',404)
    const {bytes,format}=decodeOrderImage(source)
    return new Response(bytes,{headers:{'Cache-Control':'no-store','Content-Type':'image/'+format,
      'X-Content-Type-Options':'nosniff','X-Content-SHA256':await sha256Hex(bytes)}})
  }
  const detail=details(item,snapshot)
  return json(params.get('view')==='cells'?await projectCells(detail,snapshot.cellMeta,item.digest):detail)
}

function closeRecord(item:StoredDraft):StoredDraft {
  return {...item,deleted:true,fileKey:undefined,summary:{...item.summary,version:item.summary.version+1}}
}

export async function closeApprovedDraft(s:State,m:Member,scope:SalesEntryScope,input:SalesEntryApprove) {
  if (!input.draftId && !input.draftVersion) return
  if (!input.draftId || !input.draftVersion) throw conflict()
  const item=owned(s,m,scope,input.draftId)
  checkVersion(item,{id:input.draftId,version:input.draftVersion,teamId:input.teamId})
  const current=await load(item)
  if (item.summary.customerId!==input.customerId || current.previous?.id!==input.id ||
    current.previous?.version!==input.version || current.previous?.revision!==input.revision ||
    current.source?.id!==input.sourceId || current.source?.version!==input.sourceVersion ||
    await sha256Json(current.draft)!==await sha256Json(input.draft)) throw conflict()
  return {record:closeRecord(item),key:item.fileKey}
}

// Only discard the old draft object after its replacement has committed. Archive objects are independent.
export async function discardDraftObject(key?:string) {
  if (!key) return
  try {await bucket().delete(key)} catch {console.error('旧开单草稿文件未能移除')}
}

function parse<T extends z.ZodTypeAny>(schema:T,body:unknown):z.output<T> {
  const result=schema.safeParse(body)
  if (!result.success) throw new AppError('草稿格式不正确，请核对字段、行数和操作参数。')
  return result.data
}

function checkWebSaveSize(value:object) {
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength>32*1024*1024)
    throw new AppError('修改后草稿超过网页保存上限 32 MiB，请减少图片或文字。',413)
}

function restoredDraft(input:SaveInput,old:Snapshot) {
  const {draft,rowIds}=input
  if (!rowIds) throw new AppError('复用原图需要提供明细行编号。')
  const images=new Map(old.rowIds.map((id,i)=>[id,old.draft.lines[i]?.image]))
  const restore=(image:string,prior?:string)=>{
    if (image!=='[image]') return image
    if (!prior) throw new AppError('草稿原图或行编号已变化，请重新读取最新草稿。',409)
    return prior
  }
  const result={...draft,
    lines:draft.lines.map((line,i)=>({...line,image:restore(line.image,images.get(rowIds[i]))})),
    note:draft.note && {...draft.note,images:draft.note.images.map((image,i)=>restore(image,old.draft.note?.images[i]))}}
  checkWebSaveSize({...input,draft:result})
  return result
}

function webContent(input:SaveInput,scope:SalesEntryScope,old?:Snapshot):DraftContent {
  const {previous,source,choosing,fixedPoYear}=input
  if (previous&&source) throw new AppError('请只选择一个开单来源。')
  const origin=previous||source
  const linked=origin&&scope.getOrder(origin.id,origin).row
  if (linked && (linked.customerId!==input.customerId || source&&linked.status==='void')) throw conflict()
  if (old) {
    const baseline=old.previous||old.source
    if (old.previous?.id!==previous?.id || old.source?.id!==source?.id ||
      baseline?.version!==origin?.version || baseline?.revision!==origin?.revision) throw conflict()
  }
  const rowIds=input.rowIds??input.draft.lines.map((_,i)=>old?.rowIds[i]??crypto.randomUUID())
  if (rowIds.length!==input.draft.lines.length || new Set(rowIds).size!==rowIds.length) throw new AppError('草稿行编号缺失或重复。')
  const draft=input.reuseImages&&old?restoredDraft(input,old):input.draft
  if (!draft.optionalColumns && old?.draft.optionalColumns?.some(field=>field!=='model'))
    throw new AppError('当前页面缺少已保存的基础表头，请刷新后重新读取草稿。',409)
  if (hasHiddenOptionalValues(draft)) throw new AppError('未选的基础列仍有内容，请调整表头后核对。')
  if (new Set(draft.pColumns).size!==draft.pColumns.length) throw new AppError('工艺表头重复。')
  for (const key of [...Object.keys(draft.zhOverrides),...Object.keys(draft.enOverrides??{})]) {
    if (!rowIds[Number(key.split(':')[0])]) throw new AppError('草稿译文行不存在。')
  }
  for (const image of [...draft.lines.map(l=>l.image),...draft.note?.images??[]]) {
    if (!image) continue
    try {imageRatio(decodeOrderImage(image).bytes)} catch {throw new AppError('请核对草稿图片。')}
  }
  return {draft,rowIds,previous:previous&&linked,source:source&&linked,choosing,fixedPoYear}
}

async function planEdits(m:Member,scope:SalesEntryScope,current:SalesEntryDraftDetail,digest:string,input:EditInput|FillInput,
  candidates:Awaited<ReturnType<typeof prepareFill>>,
  progress?:ReturnType<typeof beginDraftFill>) {
  const {operations,optionalColumns}=input
  const {content,changes,protected:protectedCells,report,previousOptionalColumns,columnsChanged}=
    await editDraftCells(current,{operations,optionalColumns,fill:'customerPo' in input},progress?.processed)
  const {order}=content.draft
  const prior=current.draft.order
  const year=order.billDate.slice(0,4)
  const headerChanged=year!==prior.billDate.slice(0,4)||order.orderType!==prior.orderType
  let suggestedPo:string|undefined
  if ((changes.length || !current.version) && content.previous?.status!=='approved' && content.fixedPoYear===undefined &&
      (!order.po || headerChanged)) {
    suggestedPo=await scope.suggestPo(current.customerId,year,order.orderType)
    order.po=suggestedPo
  }
  const webSave={...content,teamId:input.teamId,customerId:current.customerId,
    id:input.id,version:input.version+1,token:input.id}
  checkWebSaveSize(webSave)
  const mode='customerPo' in input?(input.version===0?'create':'fill'):undefined
  const previewHash=await sha256Json({rules:1,salesFormatVersion:currentSalesFormatVersion,actorId:m.id,base:digest,teamId:input.teamId,
    mode,...'customerPo' in input?{customerId:input.customerId,customerPo:input.customerPo,po:input.po}:{},
    id:input.id,version:input.version,operations,optionalColumns,content,candidates})
  const plan={teamId:input.teamId,id:input.id,version:input.version,previewHash,mode,
    suggestedPo,previousOptionalColumns,optionalColumns:report.optionalColumns,columnsChanged,
    changed:changes.length,skipped:protectedCells.length,changes,protected:protectedCells,
    issues:report.issues,totalQuantity:report.totalQuantity,total:report.total}
  return {content,plan}
}
type EditResult=Awaited<ReturnType<typeof planEdits>>['plan']

function validateCustomer(scope:SalesEntryScope,customerId:string,content:DraftContent) {
  const account=scope.getCustomer(customerId)
  if (account.customerCode!==content.draft.order.customer ||
    content.draft.order.salesperson&&!account.salespeople.includes(content.draft.order.salesperson)) throw denied()
  const origin=content.previous||content.source
  if (origin) scope.getOrder(origin.id,origin)
}

function traceDraft(m:Member,record:StoredDraft,before:StoredDraft|undefined,receipt:Entity,action:string) {
  const info=(item:StoredDraft)=>({kind:item.kind,teamId:item.summary.teamId,version:item.summary.version,
    deleted:!!item.deleted,sha256:item.digest})
  const event=audit(m,record,before?info(before):null,action,receipt.action.endsWith('-apply')?'CLI':'网页',info(record))
  return [record,event,{...receipt,version:record.summary.version,auditId:event.id}]
}

function mutationInput(action:string,body:unknown) {
  return action==='sales-entry-draft-save'?{...parse(saveEntryDraftSchema,body),mode:'save' as const}:
    action==='sales-entry-draft-delete'?{...parse(deleteEntryDraftSchema,body),mode:'delete' as const}:
    action==='sales-entry-draft-fill-preview'?{...parse(previewEntryFillSchema,body),mode:'preview' as const}:
    action==='sales-entry-draft-fill-apply'?{...parse(applyEntryFillSchema,body),mode:'apply' as const}:
    action==='sales-entry-draft-edit-preview'?{...parse(previewEntryEditsSchema,body),mode:'preview' as const}:
    {...parse(applyEntryEditsSchema,body),mode:'apply' as const}
}

export async function writeEntryDraft(action:string,body:unknown,s:State,m:Member,
  resolve:(teamId:string)=>SalesEntryScope,revalidateSession?:()=>boolean) {
  if (action==='sales-entry-draft-find') {
    const input=parse(findEntryDraftSchema,body)
    const {teamId,customerId}=input
    const {matches,ambiguous}=await matchingDrafts(s,m,resolve(teamId),input)
    const newDraft=()=>({id:crypto.randomUUID(),version:0})
    const target=ambiguous?null:matches.length?{id:matches[0].id,version:matches[0].version}:newDraft()
    return json({teamId,customerId,matches,target,
      ...(!target && !input.customerPo && !input.po?{newDraft:newDraft()}:{})})
  }
  const input=mutationInput(action,body)
  if ('operations' in input && !input.operations.length &&
    (!input.optionalColumns || input.version===0 && !input.optionalColumns.length))
    throw new AppError('请提供单元格操作或表头调整，新建时至少填写一格或选择一列。')
  if (input.mode==='save' && (input.ownerId || input.reuseImages) && input.ownerId!==m.id) throw denied()
  if (input.mode==='save' && input.reuseImages && (!input.version || input.afterToken))
    throw new AppError('仅可从已确认版本的同一份草稿复用图片。')
  if (input.mode==='save' && input.afterToken===input.token) throw conflict()
  const {id,teamId,version}=input
  const scope=resolve(teamId)
  const before=recordOfKind<StoredDraft>(s,entryDraftKind,recordId(id))
  if (before && !visible(before,m,scope)) throw denied()
  if (!before && (version!==0 || input.mode!=='save' && !('customerPo' in input))) throw denied()
  const receiptId='token' in input?entryDraftRequestKind+'_'+input.token:''
  const prior=recordOfKind(s,entryDraftRequestKind,receiptId)
  const requestHash=await sha256Json({action,input})
  if (prior) {
    if (prior.actorId!==m.id || prior.requestHash!==requestHash || before?.summary.version!==prior.version || !before) throw conflict()
    if (before.deleted) return json({id,version:prior.version,deleted:true})
    const stored=await load(before)
    return json('operations' in input?{...stored.lastEdit,digest:before.digest}:details(before,stored))
  }
  if (before?.deleted) throw conflict()
  if (before) {
    // 关页时可能尚未收到上一笔保存的回执。仅允许紧随同一网页保存产生的那一版。
    if (input.mode==='save' && input.afterToken && before.summary.version===version+1) {
      const preceding=recordOfKind(s,entryDraftRequestKind,entryDraftRequestKind+'_'+input.afterToken)
      if (preceding?.action!=='sales-entry-draft-save' || preceding.actorId!==m.id ||
        preceding.teamId!==teamId || preceding.targetId!==before.id || preceding.version!==before.summary.version ||
        before.summary.teamId!==teamId || before.summary.origin!=='web') throw conflict()
    } else checkVersion(before,input)
  }
  const receipt:Entity={id:receiptId,kind:entryDraftRequestKind,requestHash,action,actorId:m.id,teamId,targetId:recordId(id),createdAt:now()}
  if (input.mode==='delete') {
    if (!before) throw denied()
    const record=closeRecord(before)
    await commit(s.revision,traceDraft(m,record,before,receipt,'删除同步开单草稿'))
    await discardDraftObject(before.fileKey)
    return json({id,version:record.summary.version,deleted:true})
  }
  let progress:ReturnType<typeof beginDraftFill>|undefined
  if(input.mode==='apply'){
    if(before)progress=beginDraftFill(m.id,before.summary,input.operations)
    else if('customerPo' in input){
      const {customerId,customerPo}=input
      const customer=scope.getCustomer(customerId).customerCode
      progress=beginDraftFill(m.id,{id,version,teamId,customerId,customer,customerPo},input.operations)
    }
  }
  try {
    const old=before&&await load(before)
    let content:DraftContent,lastEdit:EditResult|undefined,customerId:string
    if (input.mode==='save') {
      customerId=input.customerId
      if (before && before.summary.customerId!==customerId) throw conflict()
      content=webContent(input,scope,old)
      validateCustomer(scope,customerId,content)
    } else {
      const candidates='customerPo' in input?await prepareFill(s,m,scope,input):undefined
      let current:SalesEntryDraftDetail
      if (before&&old) current=details(before,old)
      else if ('customerPo' in input) current=await initialDraft(scope,input)
      else throw denied()
      customerId=current.customerId
      const digest=before?.digest??await sha256Json(current)
      const result=await planEdits(m,scope,current,digest,input,candidates,progress)
      content=result.content
      validateCustomer(scope,customerId,content)
      if (input.mode==='preview') return json({...result.plan,digest})
      if (result.plan.previewHash!==input.previewHash) throw conflict()
      if (!result.plan.changed && !result.plan.columnsChanged) {
        progress?.phase('unchanged')
        return json({...result.plan,digest})
      }
      lastEdit={...result.plan,version:version+1}
    }
    const {draft}=content
    const report=analyze(draft)
    const summary:SalesEntryDraftSummary={id,teamId,customerId,version:(before?.summary.version??0)+1,savedAt:now(),origin:lastEdit?'cli':'web',
      po:draft.order.po,customerPo:draft.order.customerPo,customer:draft.order.customer,orderType:draft.order.orderType,lineCount:report.resolved.length,
      totalQuantity:report.totalQuantity,total:report.total}
    const pageConflict=()=>lastEdit && pendingPageEdit(m,scope,summary,old?.draft.order,'customerPo' in input?input:undefined)
    const pending=()=>new AppError('开单网页或个人草稿箱有未同步的修改，请先核对网页并重新读取草稿。',409)
    if (pageConflict()) throw pending()
    progress?.phase('saving')
    const cellMeta=updateCellMeta(old,content,{version:summary.version,origin:summary.origin,at:summary.savedAt,actorId:m.id})
    const snapshot:Snapshot={...content,cellMeta,lastEdit}
    const bytes=JSON.stringify(snapshot)
    const fileKey=newId(entryDraftKind)+'.json'
    const record:StoredDraft={id:recordId(id),kind:entryDraftKind,ownerId:m.id,summary,fileKey,digest:await sha256Hex(bytes)}
    await publishWithNewObjects(bucket(),[{key:fileKey,bytes}],()=>{
      if (lastEdit && revalidateSession && !revalidateSession())
        throw markRevisionRollback(new AppError('登录状态已变化，请重新登录后核对草稿。',401))
      // 页面上报不会改变业务库修订号，附件写入期间有新编辑时需再次检查。
      if (pageConflict()) throw markRevisionRollback(pending())
      return commit(s.revision,traceDraft(m,record,before,receipt,
        lastEdit?.mode==='create'?'新建开单草稿':lastEdit?'批量编辑开单草稿':'同步开单草稿'))
    })
    if (lastEdit&&progress) {
      try {notifyDraftSaved(m.id,summary,lastEdit.changed,lastEdit.skipped,progress.runId)}
      catch { /* 草稿已提交。通知不可用时，网页仍可按草稿版本读取最新内容。 */ }
    }
    await discardDraftObject(before?.fileKey)
    return json(lastEdit?{...lastEdit,digest:record.digest}:details(record,snapshot))
  } catch(error) {
    progress?.phase('failed')
    throw error
  }
}
