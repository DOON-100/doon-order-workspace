import {analyze,isBlankLine,type SalesDraft} from '@/lib/sales-order-entry'
import type {SalesEntryRow} from '@/lib/sales-order-entry-contract'

export const salesDraftLimit = 3

export type SavedSalesDraft = {
  id: string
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
  error?: string
}

const dbName = 'doon_sales_entry_drafts'
const storeName = 'drafts'
const exitQueuePrefix = 'doon:sales-entry-exit-draft:v2:'

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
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

function normalizeList(items: SavedSalesDraft[]): SavedSalesDraft[] {
  const byId = new Map<string, SavedSalesDraft>()
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.draft) continue
    const existing = byId.get(item.id)
    if (!existing || item.savedAt > existing.savedAt) byId.set(item.id, item)
  }
  return [...byId.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

function readPendingExit(scopeKey: string): SavedSalesDraft | null {
  if (!scopeKey || typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(exitQueuePrefix + scopeKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SavedSalesDraft
    return parsed && typeof parsed.id === 'string' && parsed.scopeKey === scopeKey && parsed.draft ? parsed : null
  } catch {
    return null
  }
}

function clearPendingExit(scopeKey: string, id?: string) {
  if (!scopeKey || typeof localStorage === 'undefined') return
  try {
    if (id) {
      const current = readPendingExit(scopeKey)
      if (current && current.id !== id) return
    }
    localStorage.removeItem(exitQueuePrefix + scopeKey)
  } catch {}
}

/** 页面关闭/刷新瞬间同步写入单条退出草稿兜底，不覆写其他标签页的既有草稿。 */
export function saveSalesDraftSyncFallback(item: SavedSalesDraft) {
  if (!item.scopeKey || typeof localStorage === 'undefined') return false
  try {
    localStorage.setItem(exitQueuePrefix + item.scopeKey, JSON.stringify(item))
    return true
  } catch {
    return false
  }
}

/** 原子化单事务增量保存：先读最新记录、淘汰超出上限的最旧记录、写入并回读校验。 */
export async function saveSalesDraft(item: SavedSalesDraft): Promise<SaveSalesDraftResult> {
  if (!item.scopeKey) return {ok: false, items: [], error: '缺少有效账号标识，无法保存草稿。'}
  const db = await openDb()
  if (!db) {
    const ok = saveSalesDraftSyncFallback(item)
    return ok
      ? {ok: true, items: [item]}
      : {ok: false, items: [], error: '草稿保存失败（浏览器存储不可用或空间不足），已保留当前表单内容。'}
  }
  return new Promise(resolve => {
    let items: SavedSalesDraft[] = []
    let replaced: SavedSalesDraft | undefined
    let verified = false
    try {
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      const getAllReq = store.index('scopeKey').getAll(item.scopeKey)
      getAllReq.onsuccess = () => {
        const latest = Array.isArray(getAllReq.result) ? (getAllReq.result as SavedSalesDraft[]) : []
        const merged = normalizeList([item, ...latest.filter(entry => entry.id !== item.id)])
        const kept = merged.slice(0, salesDraftLimit)
        const evicted = merged.slice(salesDraftLimit)
        replaced = evicted[0]
        items = kept
        for (const drop of evicted) store.delete(drop.id)
        store.put(item)
        const readBack = store.get(item.id)
        readBack.onsuccess = () => {
          const stored = readBack.result as SavedSalesDraft | undefined
          verified = !!stored && stored.id === item.id && stored.savedAt === item.savedAt
        }
      }
      tx.oncomplete = () => {
        db.close()
        if (verified) {
          clearPendingExit(item.scopeKey, item.id)
          resolve({ok: true, items, replaced})
        } else {
          resolve({ok: false, items: [], error: '草稿写入回读校验失败，已保留当前表单内容。'})
        }
      }
      tx.onabort = tx.onerror = () => {
        const message = tx.error?.name === 'QuotaExceededError'
          ? '浏览器存储空间不足，草稿保存失败，已保留当前表单内容。'
          : '草稿保存失败，已保留当前表单内容。'
        db.close()
        resolve({ok: false, items: [], error: message})
      }
    } catch {
      db.close()
      resolve({ok: false, items: [], error: '草稿保存失败，已保留当前表单内容。'})
    }
  })
}

export async function listSalesDrafts(scopeKey: string): Promise<SavedSalesDraft[]> {
  if (!scopeKey) return []
  const pendingExit = readPendingExit(scopeKey)
  if (pendingExit) {
    const merged = await saveSalesDraft(pendingExit)
    if (merged.ok) return merged.items
  }
  const db = await openDb()
  if (!db) return pendingExit ? [pendingExit] : []
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly')
      const req = tx.objectStore(storeName).index('scopeKey').getAll(scopeKey)
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedSalesDraft[]) : []
        resolve(normalizeList(rows).slice(0, salesDraftLimit))
      }
      req.onerror = () => resolve(pendingExit ? [pendingExit] : [])
      tx.oncomplete = () => db.close()
    } catch {
      db.close()
      resolve(pendingExit ? [pendingExit] : [])
    }
  })
}

export async function deleteSalesDraft(scopeKey: string, id: string): Promise<SavedSalesDraft[]> {
  if (!scopeKey) return []
  clearPendingExit(scopeKey, id)
  const db = await openDb()
  if (!db) return []
  return new Promise(resolve => {
    let items: SavedSalesDraft[] = []
    try {
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      store.delete(id)
      const req = store.index('scopeKey').getAll(scopeKey)
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedSalesDraft[]) : []
        items = normalizeList(rows).slice(0, salesDraftLimit)
      }
      tx.oncomplete = () => { db.close(); resolve(items) }
      tx.onabort = tx.onerror = () => { db.close(); resolve(items) }
    } catch {
      db.close()
      resolve(items)
    }
  })
}
