import {isBlankLine,type SalesDraft} from '@/lib/sales-order-entry'
import type {SalesEntryApprove,SalesEntryRow} from '@/lib/sales-order-entry-contract'

export const salesDraftLimit = 3
export type DraftOrder = Pick<SalesEntryApprove,'draft'|'customerId'> & {
  fixedPoYear?:string
  previous?:SalesEntryRow
  source?:SalesEntryRow
}
export type SalesDraftLink = {
  id:string;version:number;rowIds:string[];synced:boolean
  pending?:{token:string;afterToken?:string;reuse?:{rows:string[];notes:number[]}}
}
export type SavedSalesDraft = DraftOrder & Pick<SalesEntryRow,'id'|'teamId'> & {
  remote?:SalesDraftLink
  version?:string
  baseVersion?:string
  conflictCopy?:boolean
  scopeKey:string
  customerName:string
  choosing?:string[]
  savedAt:string
  reason:'auto'|'manual'
  summary:Pick<SalesEntryRow,'customer'|'po'|'orderType'|'lineCount'|'totalQuantity'|'total'>
}
type Action = {save:SavedSalesDraft} | {remove:SavedSalesDraft}
type Result = {items:SavedSalesDraft[];replaced?:boolean;conflict?:string}
type Pending = {key:string;item:SavedSalesDraft}

export function hasSalesDraftContent({order,lines,pColumns,layoutReady,note}:SalesDraft,customerId:string,choosing?:string[]) {
  return !!(customerId || order.customer.trim() || order.po.trim() || order.customerPo.trim() ||
    pColumns.length || choosing?.length || layoutReady || note?.text.trim() || note?.images.length || lines.some(line=>!isBlankLine(line)))
}

const prefix='doon:sales-entry-exit-draft:v2:'
const queue=(scope:string)=>prefix+encodeURIComponent(scope)+'/'
export const draftVersion=(row:SavedSalesDraft)=>row.version || row.savedAt
const localKey=(row:SavedSalesDraft)=>queue(row.scopeKey)+row.id+'/'+draftVersion(row)
const storageError='草稿保存失败（浏览器存储不可用或空间不足），已保留当前表单内容。'

// 每个版本单独暂存，兼容旧版按工作组保存的退出记录。
function pending(scope:string) {
  const rows:Pending[]=[]
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(queue(scope)) && key!==prefix+scope) continue
      try {
        const item=JSON.parse(localStorage.getItem(key) || 'null')
        if (item?.scopeKey===scope && item.id && typeof item.savedAt==='string' && item.draft && item.summary) rows.push({key,item})
      } catch { /* 跳过损坏的单条记录 */ }
    }
  } catch { /* 禁用本机存储时仍可使用 IndexedDB */ }
  return rows.sort((a,b)=>a.item.savedAt.localeCompare(b.item.savedAt))
}

function writeLocal(item:SavedSalesDraft) {
  const key=localKey(item), value=JSON.stringify(item)
  localStorage.setItem(key,value)
  if (localStorage.getItem(key)!==value) throw new Error(storageError)
}

function clearLocal(entries:Pending[]) {
  for (const {key,item} of entries) {
    try {
      if (localStorage.getItem(key)===JSON.stringify(item)) localStorage.removeItem(key)
    } catch { /* 下次加载按版本去重 */ }
  }
}

function merge(rows:SavedSalesDraft[],local:Pending[],action?:Action):Result {
  const drafts=new Map(rows.map(row=>[row.id,row]))
  for (const {item} of local) {
    const current=drafts.get(item.id)
    if (!current || draftVersion(current)===item.baseVersion) drafts.set(item.id,item)
    else if (draftVersion(current)!==draftVersion(item)) {
      const id=item.version || item.id+'-'+item.savedAt
      if (!drafts.has(id)) drafts.set(id,{...item,id,baseVersion:undefined,conflictCopy:true})
    }
  }
  let conflict:string|undefined
  if (action && 'remove' in action) {
    const current=drafts.get(action.remove.id)
    if (current && draftVersion(current)!==draftVersion(action.remove)) conflict='该草稿已在其他页面更新，已保留最新版本。'
    else drafts.delete(action.remove.id)
  } else if (action) {
    const {save}=action, current=drafts.get(save.id)
    if ((current && draftVersion(current))===save.baseVersion) drafts.set(save.id,save)
    else if (!current || draftVersion(current)!==draftVersion(save))
      conflict='该草稿已在其他页面更新或删除。已保留当前表单，再次暂存可另存为新草稿。'
  }
  const ordered=[...drafts.values()].reverse().sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
  const items=ordered.slice(0,salesDraftLimit)
  if (!conflict && action && 'save' in action && !items.some(row=>row.id===action.save.id)) throw new Error(storageError)
  return {items,conflict,replaced:ordered.length>salesDraftLimit}
}

function localDrafts(scope:string,action?:Action) {
  const local=pending(scope), result=merge([],local,action)
  if (!result.conflict) {
    const keys=new Set(result.items.map(localKey))
    for (const row of result.items) {
      const stored=local.find(entry=>entry.key===localKey(row))
      if (!stored || stored.item!==row) writeLocal(row)
    }
    clearLocal(local.filter(entry=>!keys.has(entry.key)))
  }
  return result
}

const storeName='drafts'
function openDb() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('doon_sales_entry_drafts',1)
    req.onupgradeneeded=()=>req.result.createObjectStore(storeName,{keyPath:'id'}).createIndex('scopeKey','scopeKey')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}

export async function salesDrafts(scope:string,action?:Action):Promise<Result> {
  if (!scope) throw new Error('缺少有效账号标识，无法保存草稿。')
  const db=await openDb().catch(()=>null)
  try {
    if (!db) {
      const update=()=>localDrafts(scope,action)
      return navigator.locks ? await navigator.locks.request(queue(scope),update) : update()
    }
    // 读取、校验版本、淘汰和写回在同一个事务内完成。提交成功后再清理退出队列。
    return await new Promise<Result>((resolve,reject)=>{
      const tx=db.transaction(storeName,'readwrite'), store=tx.objectStore(storeName)
      const index=store.index('scopeKey'), request=index.getAll(scope)
      let local:Pending[], result:Result
      request.onsuccess=()=>{
        const rows:SavedSalesDraft[]=request.result
        local=pending(scope)
        try {result=merge(rows,local,action)} catch {return tx.abort()}
        if (result.conflict || (!local.length && !action && rows.length<=salesDraftLimit)) return
        const keep=new Map(result.items.map(row=>[row.id,draftVersion(row)]))
        for (const row of rows) if (!keep.has(row.id)) store.delete(row.id)
        for (const row of result.items) {
          if (rows.includes(row)) continue
          if (rows.some(old=>old.id===row.id)) store.put(row)
          else store.add(row)
        }
        const check=index.getAll(scope)
        check.onsuccess=()=>{
          if (check.result.length!==keep.size || check.result.some(row=>keep.get(row.id)!==draftVersion(row))) tx.abort()
        }
      }
      tx.onabort=()=>reject(tx.error)
      tx.oncomplete=()=>{
        if (!result.conflict) clearLocal(local)
        resolve(result)
      }
    })
  } catch {
    if (!action) return merge([],pending(scope))
    throw new Error(storageError)
  } finally {db?.close()}
}

export async function saveOnExit(item:SavedSalesDraft) {
  try {writeLocal(item)} catch {
    const saved=await salesDrafts(item.scopeKey,{save:item})
    if (saved.conflict) await salesDrafts(item.scopeKey,{save:{...item,id:draftVersion(item),baseVersion:undefined,conflictCopy:true}})
    return
  }
  await salesDrafts(item.scopeKey)
}
