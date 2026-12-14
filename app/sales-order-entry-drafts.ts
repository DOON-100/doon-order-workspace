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

const dbName = 'doon_sales_entry_drafts'
const storeName = 'drafts'
const fallbackPrefix = 'doon:sales-entry-drafts:v1:'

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

export function salesDraftScopeKey(userId: string, teamId: string) {
  return (userId || 'anonymous') + '::' + (teamId || 'default')
}

export function hasSalesDraftContent(draft: SalesDraft, customerId: string) {
  if (customerId || draft.order.customer.trim() || draft.order.po.trim() || draft.order.customerPo.trim()) return true
  if (draft.pColumns.length > 0 || draft.layoutReady) return true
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

function sortAndTrim(items: SavedSalesDraft[]): SavedSalesDraft[] {
  const byId = new Map<string, SavedSalesDraft>()
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.draft) continue
    const existing = byId.get(item.id)
    if (!existing || item.savedAt > existing.savedAt) byId.set(item.id, item)
  }
  return [...byId.values()]
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, salesDraftLimit)
}

function readFallback(scopeKey: string): SavedSalesDraft[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(fallbackPrefix + scopeKey)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeFallback(scopeKey: string, items: SavedSalesDraft[]) {
  if (typeof localStorage === 'undefined') return
  try {
    if (!items.length) {
      localStorage.removeItem(fallbackPrefix + scopeKey)
      return
    }
    localStorage.setItem(fallbackPrefix + scopeKey, JSON.stringify(items))
  } catch {
    // 含大图时可能超过 localStorage 限额，主存储由 IndexedDB 承担。
  }
}

export async function listSalesDrafts(scopeKey: string): Promise<SavedSalesDraft[]> {
  const fallback = readFallback(scopeKey)
  const db = await openDb()
  if (!db) return sortAndTrim(fallback)
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly')
      const req = tx.objectStore(storeName).index('scopeKey').getAll(scopeKey)
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedSalesDraft[]) : []
        resolve(sortAndTrim([...rows, ...fallback]))
      }
      req.onerror = () => resolve(sortAndTrim(fallback))
      tx.oncomplete = () => db.close()
    } catch {
      db.close()
      resolve(sortAndTrim(fallback))
    }
  })
}

export async function persistSalesDrafts(scopeKey: string, items: SavedSalesDraft[]): Promise<SavedSalesDraft[]> {
  const trimmed = sortAndTrim(items)
  writeFallback(scopeKey, trimmed)
  const db = await openDb()
  if (!db) return trimmed
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      const index = store.index('scopeKey')
      const keysReq = index.getAllKeys(scopeKey)
      keysReq.onsuccess = () => {
        const keep = new Set(trimmed.map(item => item.id))
        for (const key of keysReq.result) {
          if (!keep.has(String(key))) store.delete(key)
        }
        for (const item of trimmed) store.put(item)
      }
      tx.oncomplete = () => { db.close(); resolve(trimmed) }
      tx.onerror = () => { db.close(); resolve(trimmed) }
    } catch {
      db.close()
      resolve(trimmed)
    }
  })
}

export async function saveSalesDraft(item: SavedSalesDraft, current?: SavedSalesDraft[]): Promise<{
  items: SavedSalesDraft[]
  replaced?: SavedSalesDraft
}> {
  const base = current ?? await listSalesDrafts(item.scopeKey)
  const existing = base.filter(entry => entry.id !== item.id)
  const sorted = [item, ...existing].sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  const replaced = sorted.length > salesDraftLimit ? sorted[salesDraftLimit] : undefined
  const items = await persistSalesDrafts(item.scopeKey, sorted.slice(0, salesDraftLimit))
  return {items, replaced}
}

export async function deleteSalesDraft(scopeKey: string, id: string, current?: SavedSalesDraft[]): Promise<SavedSalesDraft[]> {
  const base = current ?? await listSalesDrafts(scopeKey)
  return persistSalesDrafts(scopeKey, base.filter(entry => entry.id !== id))
}

export function saveSalesDraftSyncFallback(item: SavedSalesDraft, current: SavedSalesDraft[]) {
  const next = sortAndTrim([item, ...current.filter(entry => entry.id !== item.id)])
  writeFallback(item.scopeKey, next)
}
