import {
  analyze, hasHiddenOptionalValues, inactiveLensColor, isSampleOrder, isUrgentDelivery, lensPartFor, lensTypeFor,
  newLine, optionalColumnFields, optionalLensMaterials, salesPoIssue, salesPoPrefix, selectedOptionalColumns,
  syncUrgentNote, type OptionalColumn, type SalesDraft
} from './sales-order-entry'
import {draftSchema, isSalesEntryImageOperation, salesEntryMaxRows, type SalesEntryDraftDetail, type SalesEntryDraftOperation} from './sales-order-entry-contract'
import {writableHeaderFields as headerFields, writableLineFields as lineFields} from './sales-entry-draft-rules'
import {decodeOrderImage,imageRatio} from './sales-order-image'
import {pOptions, validEnTranslation, validZhTranslation, zhKey} from './sales-order-translate'
import {sha256Hex} from './sha256'
import {AppError} from './store'

type Value = string | boolean
type Stamp = Pick<SalesEntryDraftDetail,'version'|'origin'> & {actorId:string;at:string}
export type CellMeta = Record<string,Stamp>
export type DraftContent = Pick<SalesEntryDraftDetail,'draft'|'rowIds'|'previous'|'source'|'fixedPoYear'|'choosing'>
const parts = new Set(pOptions.map(p=>p.code))
const lineKey=(id:string,field:string)=>'lines.'+id+'.'+field
const cellKey=(rowId:string,field:string,channel?:string)=>lineKey(rowId,field)+(channel && channel!=='source'?'.'+channel:'')

function cellValues({draft,rowIds}:DraftContent) {
  const values=new Map<string,Value>()
  for (const [name,value] of Object.entries(draft.order)) {
    if (headerFields.has(name)||name==='customer') values.set('header.'+name,value as Value)
  }
  for (const field of selectedOptionalColumns(draft)) values.set('optionalColumns.'+field,true)
  values.set('note.text',draft.note?.text??'')
  draft.note?.images.forEach((image,i)=>values.set('note.images.'+(i+1),image))
  draft.lines.forEach((line,i)=>{
    const row=rowIds[i]
    for (const [field,value] of Object.entries(line)) {
      if (field!=='pFields') values.set(lineKey(row,field),value as Value)
    }
    for (const [code,value] of Object.entries(line.pFields)) values.set(lineKey(row,code),value)
  })
  for (const [channel,entries] of [['zh',draft.zhOverrides],['en',draft.enOverrides]] as const) {
    for (const [key,value] of Object.entries(entries??{})) {
      const [index,field]=key.split(':')
      if (rowIds[Number(index)]) values.set(cellKey(rowIds[Number(index)],field,channel),value)
    }
  }
  return values
}

// The web table stores translation overrides by array index. Compare by stable row ID instead.
export function updateCellMeta(previous:(DraftContent & {cellMeta:CellMeta})|undefined,next:DraftContent,stamp:Stamp) {
  const before=previous?cellValues(previous):new Map<string,Value>()
  const after=cellValues(next)
  const meta:CellMeta={...previous?.cellMeta}
  for (const key of new Set([...before.keys(),...after.keys()])) {
    if ((before.get(key)??'')!==(after.get(key)??'')) meta[key]=stamp
  }
  return meta
}

async function imageInfo(value:string) {
  try {
    const {bytes}=decodeOrderImage(value)
    imageRatio(bytes)
    return {sha256:await sha256Hex(bytes),bytes:bytes.byteLength}
  } catch {
    throw new AppError('请提供有效的 PNG 或 JPEG 原图，单张不超过 2 MiB。')
  }
}

export async function projectCells(detail:SalesEntryDraftDetail,cellMeta:CellMeta,digest:string) {
  const {draft,rowIds}=detail
  const report=analyze(draft)
  const mask=(image:string)=>image?'[image]':''
  const imageHashes:Record<string,string>={}
  for (const [i,line] of draft.lines.entries()) {
    if (line.image) imageHashes[lineKey(rowIds[i],'image')]=(await imageInfo(line.image)).sha256
  }
  for (const [i,image] of (draft.note?.images??[]).entries()) {
    imageHashes['note.images.'+(i+1)]=(await imageInfo(image)).sha256
  }
  return {...detail,digest,cellMeta,imageHashes,columns:pOptions,optionalLensMaterials,issues:report.issues,
    computed:report.resolved.map(({sourceRow,sourceAmount,productionQty,lossQty,lensType})=>({
      rowId:rowIds[sourceRow],sourceAmount,productionQty,lossQty,lensType
    })),
    draft:{...draft,optionalColumns:report.optionalColumns,lines:draft.lines.map(line=>({...line,image:mask(line.image)})),
      note:draft.note&&{...draft.note,images:draft.note.images.map(mask)}}}
}

function targetKey(op:SalesEntryDraftOperation) {
  if (op.sheet==='lines' && op.rowId && (parts.has(op.field) || lineFields.has(op.field) && !op.channel))
    return cellKey(op.rowId,op.field,op.channel)
  if (!op.rowId && !op.channel && (
    op.sheet==='header' && headerFields.has(op.field) || op.sheet==='note' && (op.field==='text'||isSalesEntryImageOperation(op))
  )) return op.sheet+'.'+op.field
  throw new AppError('请选择可编辑的草稿单元格。')
}

function nextValue(op:SalesEntryDraftOperation):Value {
  const flag=op.field==='urgent'
  if (op.op==='clear') {
    if (op.expected===undefined || op.value!==undefined) throw new AppError('清空单元格必须指定原值，不能附带新值。')
    return flag?false:''
  }
  if (flag && typeof op.value==='boolean') return op.value
  if (!flag && typeof op.value==='string' && op.value.trim()) return op.value
  throw new AppError('请检查单元格值的类型，清空请使用 clear。')
}

function setCell(draft:SalesDraft,op:SalesEntryDraftOperation,row:number,value:Value) {
  const {field,channel}=op
  if (op.sheet==='header') {
    Object.assign(draft.order,{[field]:value})
  } else if (op.sheet==='note' && isSalesEntryImageOperation(op)) {
    const note=draft.note??={text:'',images:[]}
    const index=Number(field.slice('images.'.length))-1
    if (op.op==='clear') {
      if (index!==note.images.length-1) throw new AppError('请从最后一张开始倒序移除备注图片，避免其他图片换号。')
      note.images.pop()
    } else {
      if (index>note.images.length) throw new AppError('备注图片须从第 1 张开始按顺序追加。')
      note.images[index]=String(value)
    }
  } else if (op.sheet==='note') {
    draft.note={text:String(value),images:draft.note?.images??[]}
  } else if (channel==='zh'||channel==='en') {
    const overrides=channel==='zh'?draft.zhOverrides:(draft.enOverrides??={})
    const key=zhKey(row,field)
    if (value==='') delete overrides[key]
    else overrides[key]=String(value)
  } else if (parts.has(field)) {
    draft.lines[row].pFields[field]=String(value)
    if (value && !draft.pColumns.includes(field)) draft.pColumns.push(field)
  } else {
    Object.assign(draft.lines[row],{[field]:value})
  }
}

function verifyTranslations(before:SalesDraft,draft:SalesDraft,rows:Set<number>,explicit:Set<string>,rowIds:string[]) {
  for (const i of rows) {
    const line=draft.lines[i],old=before.lines[i]
    const lens=lensTypeFor(line,draft.pColumns)
    for (const code of parts) {
      const id=zhKey(i,code)
      if (inactiveLensColor(code,lens) && (explicit.has(cellKey(rowIds[i],code)) && line.pFields[code] ||
        explicit.has(cellKey(rowIds[i],code,'zh')) && draft.zhOverrides[id] ||
        explicit.has(cellKey(rowIds[i],code,'en')) && draft.enOverrides?.[id]))
        throw new AppError('镜片色与类型不符，请核对后明确切换镜片类型。')
      const source=lensPartFor(lens,line.pFields)
      const text=source?.code===code?source.value:line.pFields[code]
      for (const channel of ['zh','en'] as const) {
        const value=(channel==='zh'?draft.zhOverrides:draft.enOverrides)?.[id]
        if (!value) continue
        if (!explicit.has(cellKey(rowIds[i],code,channel))) {
          if ((old?.pFields[code]??'')!==(line.pFields[code]??''))
            throw new AppError('原文已有人工译文，请同时核对该格译文后修改。',409)
        } else if (!text || !(channel==='zh'?validZhTranslation:validEnTranslation)(text,value)) {
          throw new AppError('译文无效，请检查原文、语言及编码。')
        }
      }
    }
  }
}

// Generate the same server row IDs for preview and apply without saving a preview record.
export async function newRowId(id:string,version:number,alias:string) {
  const h=await sha256Hex([id,version,alias].join('/'))
  return [h.slice(0,8),h.slice(8,12),'4'+h.slice(13,16),'a'+h.slice(17,20),h.slice(20,32)].join('-')
}

type Edit = {index:number;key:string}
type CellChange = Edit & {before:Value;after:Value;beforeSha256?:string;sha256?:string;bytes?:number}
type DraftEdit = {operations:SalesEntryDraftOperation[];optionalColumns?:OptionalColumn[];fill:boolean}
export async function editDraftCells(detail:SalesEntryDraftDetail,{operations,optionalColumns,fill}:DraftEdit,
  processed?:(count:number,changed:number,skipped:number)=>void) {
  const {draft:before,previous}=detail
  const draft=structuredClone(before),rowIds=detail.rowIds.slice()
  const positions=new Map(rowIds.map((id,i)=>[id,i]))
  const rows=new Set<number>(),explicit=new Set<string>(),seen=new Set<string>()
  const changes:CellChange[]=[],skipped:Edit[]=[]
  const previousOptionalColumns=selectedOptionalColumns(before)
  const writtenFields=new Set<string>()
  let fixedPoYear=detail.fixedPoYear
  for (const alias of new Set(operations.map(o=>o.rowId).filter((r):r is string=>!!r?.startsWith('new:')))) {
    if (draft.lines.length>=salesEntryMaxRows) throw new AppError('单张订单最多 '+salesEntryMaxRows+' 行。')
    const id=await newRowId(detail.id,detail.version,alias)
    if (positions.has(id)) throw new AppError('新增行编号冲突。',409)
    positions.set(alias,rowIds.length)
    draft.lines.push(newLine())
    rowIds.push(id)
  }
  const original=cellValues({draft,rowIds})
  for (const [index,operation] of operations.entries()) {
    if(index)processed?.(index,changes.length,skipped.length)
    const row=operation.rowId?positions.get(operation.rowId):-1
    if (row===undefined) throw new AppError('目标行已变化，请重新读取该草稿。',409)
    const op=row<0?operation:{...operation,rowId:rowIds[row]}
    const key=targetKey(op),after=nextValue(op)
    if (seen.has(key)) throw new AppError('同一单元格不能在一批内重复修改。')
    seen.add(key)
    const prior=original.get(key)??(op.field==='urgent'?false:'')
    const image=isSalesEntryImageOperation(op)
    const uploaded=image&&after?await imageInfo(String(after)):undefined
    const beforeSha256=image&&prior&&op.expected!==undefined?(await imageInfo(String(prior))).sha256:undefined
    if (op.expected!==undefined && (image?beforeSha256:prior)!==op.expected)
      throw new AppError('第 '+(index+1)+' 个操作的原值不符，请重新读取后核对。',409)
    if (detail.version>0 && op.expected===undefined && prior!=='' && row<before.lines.length) {
      skipped.push({index,key})
      continue
    }
    explicit.add(key)
    if (row>=0) rows.add(row)
    if (detail.version>0 && row<before.lines.length &&
      (prior===after || beforeSha256 && beforeSha256===uploaded?.sha256)) continue
    if (key==='header.po') {
      if (previous?.status==='approved') throw new AppError('修订须保留原生产单号。')
      fixedPoYear=draft.order.billDate.slice(0,4)
    }
    setCell(draft,op,row,after)
    if (op.sheet==='lines' && after) writtenFields.add(op.field)
    // 图片正文只写入草稿对象，预览、回执和通知仅使用占位符及原图摘要。
    changes.push(image?{index,key,before:prior?'[image]':'',after:after?'[image]':'',beforeSha256,...uploaded}
      :{index,key,before:prior,after})
  }
  if (operations.length) processed?.(operations.length,changes.length,skipped.length)
  if (operations.some(o=>o.rowId?.startsWith('new:')&&o.op==='clear'))
    throw new AppError('新增行不能用于清空操作。')
  for (const [i,id] of rowIds.entries()) {
    if (i>=before.lines.length && !rows.has(i)) throw new AppError('新增行缺少填写内容。')
    if (!rows.has(i)) continue
    const lens=draft.lines[i].lensType
    const code=lens==='optical'?'P38':lens==='sun'?'P39':''
    if (code && !draft.pColumns.includes(code) && explicit.has(lineKey(id,'lensType'))) {
      draft.pColumns.push(code)
      draft.autoLensColumns=[...draft.autoLensColumns??[],code]
    }
  }
  // 按整批修改后的值判断，允许核对并清空最后一格后在同一批取消表头。
  const selected=optionalColumnFields.filter(field=>writtenFields.has(field) || optionalColumns?.includes(field) ||
    (fill || !optionalColumns) && previousOptionalColumns.includes(field))
  const columnsChanged=selected.join()!==previousOptionalColumns.join()
  const {choosing}=detail
  if (choosing && (draft.pColumns.length!==before.pColumns.length || columnsChanged ||
    before.optionalColumns && selected.some(field=>writtenFields.has(field) && !choosing.includes(field))))
    throw new AppError('网页有未确认的表头调整，请先核对表头。',409)
  if (columnsChanged) draft.optionalColumns=selected
  if (hasHiddenOptionalValues(draft)) throw new AppError('不能取消有内容的基础列，请核对并清空该列后再调整表头。')
  verifyTranslations(before,draft,rows,explicit,rowIds)
  const {order}=draft
  if (previous?.status==='approved' && (order.billDate.slice(0,4)!==previous.billDate.slice(0,4) ||
    isSampleOrder(order.orderType)!==isSampleOrder(previous.orderType))) throw new AppError('修订不能更换年份或样板大货类别。')
  if (explicit.has('header.po')) {
    fixedPoYear=order.billDate.slice(0,4)
    const issue=order.po && salesPoIssue(order.po,salesPoPrefix(fixedPoYear,order.customer))
    if (issue) throw new AppError(issue)
  }
  if (explicit.has('header.urgent') || explicit.has('header.deliveryDate')) {
    const urgent=!!order.urgent||isUrgentDelivery(order.deliveryDate)
    const wasUrgent=!!before.order.urgent||isUrgentDelivery(before.order.deliveryDate)
    if (urgent||wasUrgent) {
      const note=syncUrgentNote(draft.note,urgent,order.deliveryDate)
      if ((note?.text??'')!==(draft.note?.text??'')) {
        if (before.note?.text && !explicit.has('note.text'))
          throw new AppError('加急信息会修改已填的整单备注，请核对后同时指定备注原值和新值。',409)
        if (explicit.has('note.text')) throw new AppError('请核对加急说明及整单备注。')
        changes.push({index:operations.findIndex(o=>o.sheet==='header'&&['urgent','deliveryDate'].includes(o.field)),
          key:'note.text',before:draft.note?.text??'',after:note?.text??''})
        draft.note=note
      }
    }
  }
  const parsed=draftSchema.safeParse(draft)
  if (!parsed.success) throw new AppError('草稿内容的格式或长度不符合要求。')
  const report=analyze(draft)
  // Incomplete drafts may still have missing required fields. Reject invalid newly supplied values.
  const filled=new Set(changes.filter(c=>c.after!=='').map(c=>c.key))
  for (const issue of report.issues) {
    const key=issue.row===null?'header.'+issue.field:lineKey(rowIds[issue.row],issue.field)
    if (filled.has(key) ||
      issue.field==='requestedDelivery'&&issue.row!==null&&explicit.has(lineKey(rowIds[issue.row],'urgent')) ||
      issue.field==='deliveryDate'&&explicit.has('header.urgent')) throw new AppError(issue.text)
  }
  const content:DraftContent={draft:parsed.data,rowIds,previous,source:detail.source,choosing:detail.choosing,fixedPoYear}
  return {content,changes,protected:skipped,report,previousOptionalColumns,columnsChanged}
}
