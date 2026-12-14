import {analyze,isBlankLine,type SalesDraft} from '@/lib/sales-order-entry'
import type {SalesEntryRow} from '@/lib/sales-order-entry-contract'
import {clientId} from '@/lib/client-id'

export const salesDraftLimit = 3

export type SavedSalesDraft = {
  id: string
  version?: string
  baseVersion?: string
  conflictCopy?: boolean
  scopeKey: string
  teamId: string
  customerId: string
  customerName: string
  fixedPoYear?: string
  choosing?: string[]
  previous?: SalesEntryRow
  source?: SalesEntryRow
  draft: SalesDraft
  savedAt: string
  reason: 'auto' | 'manual'
  summary: {
    customer: string
    po: string
    orderType: string
    lineCount: number
    totalQuantity: number
    total: number
  }
}

export type SaveSalesDraftResult = {
  ok: boolean
  items: SavedSalesDraft[]
  replaced?: SavedSalesDraft
  conflict?: boolean
  error?: string
}

const dbName = 'doon_sales_entry_drafts'
const storeName = 'drafts'
const exitQueuePrefix = 'doon:sales-entry-exit-draft:v2:'

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(dbName, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(storeName)) {
          const store = db.createObjectStore(storeName, {keyPath: 'id'})
          store.createIndex('scopeKey', 'scopeKey', {unique: false})
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

/** 强制以用户唯一 ID + 工作组 ID 隔离草稿，不接受空用户 ID。 */
export function salesDraftScopeKey(userId: string, teamId: string) {
  const uid = userId.trim()
  if (!uid) return ''
  return uid + '::' + (teamId.trim() || 'default')
}

export function hasSalesDraftContent(draft: SalesDraft, customerId: string, choosing?: string[]) {
  if (customerId || draft.order.customer.trim() || draft.order.po.trim() || draft.order.customerPo.trim()) return true
  if (draft.pColumns.length > 0 || (choosing && choosing.length > 0) || draft.layoutReady) return true
  if (draft.note?.text.trim() || draft.note?.images.length) return true
  return draft.lines.some(line => !isBlankLine(line))
}

export function buildSavedSalesDraft(input: {
  id: string
  baseVersion?: string
  scopeKey: string
  teamId: string
  customerId: string
  customerName: string
  fixedPoYear?: string
  choosing?: string[]
  previous?: SalesEntryRow
  source?: SalesEntryRow
  draft: SalesDraft
  reason: 'auto' | 'manual'
}): SavedSalesDraft {
  const report = analyze(input.draft)
  return {
    ...input,
    version: clientId(),
    savedAt: new Date().toISOString(),
    summary: {
      customer: input.draft.order.customer.trim() || input.customerName || '未选客户',
      po: input.draft.order.po.trim(),
      orderType: input.draft.order.orderType.trim(),
      lineCount: report.resolved.length,
      totalQuantity: report.totalQuantity,
      total: report.total
    }
  }
}

export const salesDraftVersion = (item: SavedSalesDraft) => item.version || item.savedAt

type DraftAction = {save: SavedSalesDraft} | {remove: SavedSalesDraft}
type LocalEntry = {key: string; item: SavedSalesDraft}

const localPrefix = (scopeKey: string) => exitQueuePrefix + encodeURIComponent(scopeKey) + '/'
const localKey = (item: SavedSalesDraft) => localPrefix(item.scopeKey) + item.id + '/' + salesDraftVersion(item)

// 退出时只能同步落盘。按版本分开写，防止另一个标签页同时退出时覆盖整份队列。
function readLocal(scopeKey: string): LocalEntry[] {
  const entries: LocalEntry[] = []
  const prefix = localPrefix(scopeKey)
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix) && key !== exitQueuePrefix + scopeKey) continue
      try {
        const item = JSON.parse(localStorage.getItem(key) || 'null') as SavedSalesDraft | null
        if (item?.scopeKey === scopeKey && item.id && item.savedAt && item.draft) entries.push({key,item})
      } catch { /* 保留无法解析的旧条目，不影响其他草稿。 */ }
    }
  } catch { /* 禁用 localStorage 时仍可使用 IndexedDB。 */ }
  return entries
}

function clearLocal(entries: LocalEntry[]) {
  for (const {key,item} of entries) {
    try {
      if (localStorage.getItem(key) === JSON.stringify(item)) localStorage.removeItem(key)
    } catch { /* 下次载入时按同一版本去重。 */ }
  }
}

export function saveSalesDraftSyncFallback(item: SavedSalesDraft) {
  if (!item.scopeKey) return false
  try {
    const key = localKey(item), value = JSON.stringify(item)
    localStorage.setItem(key,value)
    return localStorage.getItem(key) === value
  } catch {
    return false
  }
}

function mergeDrafts(rows: SavedSalesDraft[], local: LocalEntry[], action?: DraftAction): SaveSalesDraftResult {
  const byId = new Map(rows.map(row => [row.id,row]))
  function apply(item: SavedSalesDraft, interactive: boolean) {
    const current = byId.get(item.id)
    if (current && salesDraftVersion(current) === salesDraftVersion(item)) return true
    const changed = current ? salesDraftVersion(current) !== item.baseVersion : interactive && !!item.baseVersion
    if (changed) {
      if (interactive) return false
      // 页面已退出，无法弹出冲突提示。保留另一页保存的版本，改动另存副本。
      const copyId = item.version || item.id + '-' + item.savedAt
      if (!byId.has(copyId)) byId.set(copyId,{...item,id:copyId,baseVersion:undefined,conflictCopy:true})
    } else byId.set(item.id,item)
    return true
  }
  for (const {item} of local.sort((a,b)=>a.item.savedAt.localeCompare(b.item.savedAt))) apply(item,false)
  const latest = () => [...byId.values()].reverse().sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
  if (action && 'remove' in action) {
    const current = byId.get(action.remove.id)
    if (current && salesDraftVersion(current) !== salesDraftVersion(action.remove))
      return {ok:false,items:latest().slice(0,salesDraftLimit),conflict:true,error:'该草稿已在其他页面更新，已保留最新版本。'}
    byId.delete(action.remove.id)
  }
  if (action && 'save' in action && !apply(action.save,true))
    return {ok:false,items:latest().slice(0,salesDraftLimit),conflict:true,error:'该草稿已在其他页面更新或删除。已保留当前表单，再次暂存可另存为新草稿。'}
  const ordered = latest()
  return {ok:true,items:ordered.slice(0,salesDraftLimit),replaced:ordered[salesDraftLimit]}
}

const failure = (error = '草稿保存失败（浏览器存储不可用或空间不足），已保留当前表单内容。'): SaveSalesDraftResult =>
  ({ok:false,items:[],error})

function updateLocal(scopeKey: string, action?: DraftAction): SaveSalesDraftResult {
  const local = readLocal(scopeKey)
  const result = mergeDrafts([],local,action)
  if (!result.ok) return result
  const kept = new Set(result.items.map(localKey))
  if (action && 'save' in action && !kept.has(localKey(action.save))) return failure()
  for (const item of result.items) {
    if (!local.some(entry => entry.key === localKey(item)) && !saveSalesDraftSyncFallback(item)) return failure()
  }
  clearLocal(local.filter(entry => !kept.has(entry.key)))
  return result
}

async function updateDrafts(scopeKey: string, action?: DraftAction): Promise<SaveSalesDraftResult> {
  if (!scopeKey) return failure('缺少有效账号标识，无法保存草稿。')
  const db = await openDb()
  if (!db) {
    const write = () => updateLocal(scopeKey,action)
    try {
      return typeof navigator !== 'undefined' && navigator.locks
        ? await navigator.locks.request(localPrefix(scopeKey),write) : write()
    } catch {
      return failure()
    }
  }
  return new Promise(resolve => {
    let local: LocalEntry[] = []
    let result = failure()
    try {
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      const index = store.index('scopeKey')
      const request = index.getAll(scopeKey)
      request.onsuccess = () => {
        const rows = request.result as SavedSalesDraft[]
        local = readLocal(scopeKey)
        result = mergeDrafts(rows,local,action)
        if (!result.ok) return
        const kept = new Map(result.items.map(item => [item.id,item]))
        if (action && 'save' in action && !kept.has(action.save.id)) {
          result = failure()
          return
        }
        for (const row of rows) if (!kept.has(row.id)) store.delete(row.id)
        for (const item of result.items) {
          if (rows.includes(item)) continue
          if (rows.some(row => row.id === item.id)) store.put(item)
          else store.add(item)
        }
        if (local.length || action) {
          const verify = index.getAll(scopeKey)
          verify.onsuccess = () => {
            const saved = verify.result as SavedSalesDraft[]
            if (saved.length !== kept.size || saved.some(item => {
              const expected = kept.get(item.id)
              return !expected || salesDraftVersion(item) !== salesDraftVersion(expected)
            })) tx.abort()
          }
        }
      }
      tx.oncomplete = () => {
        db.close()
        if (result.ok) clearLocal(local)
        resolve(result)
      }
      tx.onabort = () => {
        db.close()
        resolve(failure(tx.error?.name === 'QuotaExceededError' ? '浏览器存储空间不足，草稿保存失败，已保留当前表单内容。' : undefined))
      }
    } catch {
      db.close()
      resolve(failure())
    }
  })
}

export function saveSalesDraft(item: SavedSalesDraft) {
  return updateDrafts(item.scopeKey,{save:item})
}

export async function listSalesDrafts(scopeKey: string) {
  const result = await updateDrafts(scopeKey)
  return result.ok ? result.items : updateLocal(scopeKey).items
}

export function deleteSalesDraft(item: SavedSalesDraft) {
  return updateDrafts(item.scopeKey,{remove:item})
}
