import {salesEntryMaxRows,type SalesEntryDraftDetail,type SalesEntryRow} from '@/lib/sales-order-entry-contract'
import {hasHiddenOptionalValues,isUrgentDelivery,orderNoteTextLimit,selectedOptionalColumns,syncUrgentNote} from '@/lib/sales-order-entry'
import {zhKey} from '@/lib/sales-order-translate'
import {translationSources} from './sales-order-entry-lines'

type Form=Pick<SalesEntryDraftDetail,'draft'|'rowIds'|'choosing'|'fixedPoYear'>

function sameSource(a?:SalesEntryRow,b?:SalesEntryRow){
  return a?.id===b?.id&&a?.teamId===b?.teamId&&a?.customerId===b?.customerId&&
    a?.version===b?.version&&a?.revision===b?.revision&&a?.status===b?.status
}

// 只把相对上次确认版本实际修改过的字段写回，空字符串和 false 同样是修改。
function fields<T extends object>(base:T,local:T,remote:T):T{
  const result={...remote}
  for(const key of new Set([...Object.keys(base),...Object.keys(local)] as (keyof T)[])){
    if(local[key]===base[key])continue
    if(local[key]===undefined)delete result[key]
    else result[key]=local[key]
  }
  return result
}

function same(a?:string[],b?:string[]){
  return a===b||!!a&&!!b&&a.length===b.length&&a.every((item,i)=>item===b[i])
}

export function reconcileSalesDraft(base:SalesEntryDraftDetail,local:Form,remote:SalesEntryDraftDetail):Form|undefined{
  const a=base.draft,b=local.draft,c=remote.draft
  if(!base.id||base.id!==remote.id||base.version<1||remote.version!==base.version+1||remote.origin!=='cli'||
    base.teamId!==remote.teamId||base.customerId!==remote.customerId||base.customer!==remote.customer||
    a.order.customer!==b.order.customer||a.order.customer!==c.order.customer||
    !sameSource(base.previous,remote.previous)||!sameSource(base.source,remote.source))return

  // CLI 只追加行，网页可在中间插入行。删除、重排行或同时分配了相同 ID 时不能推断对应关系。
  for(const item of [base,local,remote]){
    if(!item.rowIds.length||item.rowIds.length!==item.draft.lines.length||item.rowIds.some(id=>!id)||
      new Set(item.rowIds).size!==item.rowIds.length)return
  }
  const indices=new Map(base.rowIds.map((id,i)=>[id,i]))
  const rowIds=[...local.rowIds,...remote.rowIds.slice(base.rowIds.length)]
  if(!same(base.rowIds,remote.rowIds.slice(0,base.rowIds.length))||
    !same(base.rowIds,local.rowIds.filter(id=>indices.has(id)))||
    rowIds.length>salesEntryMaxRows||new Set(rowIds).size!==rowIds.length)return
  if(!same(base.choosing,remote.choosing)||a.layoutReady!==c.layoutReady||
    !same(a.pColumns,b.pColumns.slice(0,a.pColumns.length))||!same(a.pColumns,c.pColumns.slice(0,a.pColumns.length))||
    local.choosing&&c.pColumns.length!==a.pColumns.length)return
  const original=selectedOptionalColumns(a),mineColumns=selectedOptionalColumns(b),incomingColumns=selectedOptionalColumns(c)
  const remoteLayoutChanged=!same(original,incomingColumns)
  if(remoteLayoutChanged&&(local.choosing||!same(original,mineColumns)&&!same(mineColumns,incomingColumns)))return
  const pColumns=[...new Set([...b.pColumns,...c.pColumns])]
  const autoLensColumns=[...new Set([...b.autoLensColumns??[],...c.autoLensColumns??[]])]
  const draft:Form['draft']={...b,order:fields(a.order,b.order,c.order),pColumns,lines:[],
    optionalColumns:remoteLayoutChanged?incomingColumns:b.optionalColumns,
    autoLensColumns:autoLensColumns.length?autoLensColumns:undefined,zhOverrides:{},enOverrides:undefined}
  const fixedPoYear=b.order.po!==a.order.po||local.fixedPoYear!==base.fixedPoYear?local.fixedPoYear:remote.fixedPoYear
  if(fixedPoYear&&fixedPoYear!==draft.order.billDate.slice(0,4))return
  for(const [i,id] of rowIds.entries()){
    const old=indices.get(id)
    const added=i>=local.rowIds.length
    const incoming=added?i-local.rowIds.length+base.rowIds.length:old
    const line=old===undefined?(incoming===undefined?b.lines[i]:c.lines[incoming]):{
      ...fields(a.lines[old],b.lines[i],c.lines[old]),
      pFields:fields(a.lines[old].pFields,b.lines[i].pFields,c.lines[old].pFields)
    }
    draft.lines.push(line)
    // 译文键按行号存储，先核对原文再映射到合并后的行号，避免把旧译文套到新工艺上。
    const sources=translationSources(line,pColumns)
    const localSources=old!==undefined&&translationSources(b.lines[i],b.pColumns)
    const remoteSources=old!==undefined&&translationSources(c.lines[old],c.pColumns)
    for(const [code,source] of Object.entries(sources)){
      const key=zhKey(i,code)
      for(const lang of ['zhOverrides','enOverrides'] as const){
        const mine=b[lang]?.[key],theirs=incoming===undefined?undefined:c[lang]?.[zhKey(incoming,code)]
        let value=added?theirs:mine
        if(old!==undefined&&localSources&&remoteSources){
          const changed=mine!==a[lang]?.[zhKey(old,code)]
          if(changed&&mine&&source!==localSources[code])return
          value=changed?mine:source===remoteSources[code]?theirs:undefined
        }
        if(source&&value)(draft[lang]??={})[key]=value
      }
    }
  }
  if(hasHiddenOptionalValues(draft))return
  const before=a.note?.images??[],mine=b.note?.images??[],theirs=c.note?.images??[]
  // 备注图只有下标。删图可能使后续图片换号，两端同时改动时不能猜测。
  if((mine.length<before.length||theirs.length<before.length)&&
    !same(mine,before)&&!same(theirs,before)&&!same(mine,theirs))return
  const images=same(mine,before)?theirs:same(theirs,before)?mine:
    Array.from({length:Math.max(mine.length,theirs.length)},(_,i)=>mine[i]!==before[i]?mine[i]:theirs[i])
  const text=(b.note?.text??'')!==(a.note?.text??'')?b.note?.text:c.note?.text
  draft.note=text||images.length?{text:text??'',images}:undefined
  const {urgent,deliveryDate}=draft.order
  if(urgent!==a.order.urgent||deliveryDate!==a.order.deliveryDate){
    draft.note=syncUrgentNote(draft.note,!!urgent||isUrgentDelivery(deliveryDate),deliveryDate)
    if((draft.note?.text.length??0)>orderNoteTextLimit)return
  }
  return {draft,rowIds,choosing:local.choosing,fixedPoYear}
}
