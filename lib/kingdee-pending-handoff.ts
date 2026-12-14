import {getSoonCutoff as getPendingSoonCutoff} from './business-date';
export type PendingCloseScope = 'open' | 'closed' | 'all';
export type PendingTimeRange = '3m' | '6m' | '1y' | 'all';
export type PendingHealthBucket = 'complete' | 'closed' | 'severe' | 'warn' | 'soon' | 'normal' | 'noDate';
export type PendingReceiptProgress = {
  inStatus: string;
  closeStatus?: string;
  rowCloseStatus?: string;
  itemCode?: string;
  orderedQuantity?: unknown;
  receivedQuantity?: unknown;
  orderedAuxQuantity?: unknown;
  receivedAuxQuantity?: unknown;
  auxiliaryUnit?: string;
  receivedAuxUnit?: string;
};

export type PendingDashboardPreset =
  | {kind: 'health'; bucket: PendingHealthBucket}
  | {kind: 'inStatus'; status: string; incompleteOnly?: boolean}
  | {kind: 'incomplete'}
  | {kind: 'alert'}
  | {kind: 'unit'; unit: string}
  | {kind: 'month'; month: string; earlierCutoff?: string}
  | {kind: 'po'; po: string};

export type PendingDashboardHandoff = {
  label: string;
  closeScope?: PendingCloseScope;
  timeRange?: PendingTimeRange;
  q?: string;
  supplier?: string;
  buyer?: string;
  itemName?: string;
  period?: 'all' | 'late' | 'week';
  preset?: PendingDashboardPreset;
  createdAt: number;
};

const STORAGE_KEY = 'doon:pending-dashboard-handoff:v1';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HANDOFF_TTL_MS = 60_000;

let pendingHandoff: PendingDashboardHandoff | null = null;
export {getPendingSoonCutoff};

export function setPendingDashboardHandoff(handoff: Omit<PendingDashboardHandoff, 'createdAt'>): void {
  const payload: PendingDashboardHandoff = {...handoff, createdAt: Date.now()};
  pendingHandoff = payload;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
    }
  }
}

export function consumePendingDashboardHandoff(): PendingDashboardHandoff | null {
  let item = pendingHandoff;
  pendingHandoff = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        window.sessionStorage.removeItem(STORAGE_KEY);
        if (!item) item = JSON.parse(raw) as PendingDashboardHandoff;
      }
    } catch {
    }
  }
  if (!item || typeof item.createdAt !== 'number') return null;
  if (Date.now() - item.createdAt > HANDOFF_TTL_MS) return null;
  return item;
}

function pendingQuantity(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const match = /^\+?(?:(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(String(value).trim());
  if (!match) return null;
  const exponent = Number(match[4] || 0);
  if (Math.abs(exponent) > 324) return null;
  const fraction = match[2] || match[3] || '';
  const digits = BigInt((match[1] || '0').replaceAll(',', '') + fraction);
  return {digits, exponent: exponent - fraction.length};
}

function reachesPendingReceiptThreshold(orderedQuantity: unknown, receivedQuantity: unknown): boolean {
  const ordered = pendingQuantity(orderedQuantity);
  const received = pendingQuantity(receivedQuantity);
  if (!ordered || !received || ordered.digits === BigInt(0)) return false;
  const scale = Math.min(ordered.exponent, received.exponent);
  const orderedUnits = ordered.digits * BigInt(10) ** BigInt(ordered.exponent - scale);
  const receivedUnits = received.digits * BigInt(10) ** BigInt(received.exponent - scale);
  return receivedUnits * BigInt(100) >= orderedUnits * BigInt(95);
}

export function isPendingReceiptComplete(progress: PendingReceiptProgress): boolean {
  if (progress.itemCode?.trim().toUpperCase().startsWith('BL')) {
    const unit = progress.auxiliaryUnit?.trim();
    const receivedUnit = progress.receivedAuxUnit?.trim() ?? unit;
    return Boolean(unit) && receivedUnit === unit && reachesPendingReceiptThreshold(progress.orderedAuxQuantity, progress.receivedAuxQuantity);
  }
  return progress.inStatus === '全部入库' || reachesPendingReceiptThreshold(progress.orderedQuantity, progress.receivedQuantity);
}

export function isPendingOverdue(health: PendingHealthBucket): boolean {
  return health === 'severe' || health === 'warn';
}

export function isPendingHealthAlert(health: PendingHealthBucket): boolean {
  return isPendingOverdue(health) || health === 'soon';
}

export function isPendingOutstanding(health: PendingHealthBucket): boolean {
  return health !== 'complete' && health !== 'closed';
}

export function classifyPendingHealth(
  dueIso: string,
  todayStr: string,
  progress?: PendingReceiptProgress,
): PendingHealthBucket {
  if (progress && isPendingReceiptComplete(progress)) return 'complete';
  if (progress && matchesPendingCloseScope(progress.closeStatus || '', progress.rowCloseStatus || '', 'closed')) return 'closed';
  if (!ISO_DATE_RE.test(dueIso)) return 'noDate';
  if (dueIso < todayStr) {
    const days = Math.round((Date.parse(`${todayStr}T12:00:00Z`) - Date.parse(`${dueIso}T12:00:00Z`)) / 86400000);
    return days >= 30 ? 'severe' : 'warn';
  }
  const soonCutoff = getPendingSoonCutoff(todayStr);
  return dueIso <= soonCutoff ? 'soon' : 'normal';
}

export function matchesPendingCloseScope(closeStatus: string, rowCloseStatus: string, scope: PendingCloseScope): boolean {
  if (scope === 'all') return true;
  const isClosedValue = (v: string) =>
    Boolean(v) &&
    v !== '未关闭' &&
    !v.startsWith('未') &&
    (v === '手动关闭' || v === '已关闭' || v === '正常关闭' || v.includes('关闭'));
  const closed = isClosedValue(closeStatus) || isClosedValue(rowCloseStatus);
  return scope === 'closed' ? closed : !closed;
}

const timeCutoffCache = new Map<string, string>();
export function getPendingTimeCutoff(range: PendingTimeRange, todayStr: string): string {
  if (range === 'all') return '';
  const key = `${todayStr}:${range}`;
  const hit = timeCutoffCache.get(key);
  if (hit) return hit;
  const daysBack = range === '3m' ? 90 : range === '6m' ? 180 : 365;
  const dt = new Date(`${todayStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - daysBack);
  const iso = dt.toISOString().slice(0, 10);
  timeCutoffCache.set(key, iso);
  return iso;
}

export function matchesPendingTimeRange(dueIso: string, range: PendingTimeRange | undefined, todayStr: string): boolean {
  if (!range || range === 'all') return true;
  if (!ISO_DATE_RE.test(dueIso)) return true;
  return dueIso >= getPendingTimeCutoff(range, todayStr);
}

export function matchesPendingDashboardPreset(
  fields: PendingReceiptProgress & {
    po: string;
    dueIso: string;
    unit: string;
    itemName?: string;
    closeStatus: string;
    rowCloseStatus: string;
  },
  preset: PendingDashboardPreset | undefined,
  closeScope: PendingCloseScope | undefined,
  todayStr: string,
  itemName?: string,
  timeRange?: PendingTimeRange,
): boolean {
  if (closeScope && !matchesPendingCloseScope(fields.closeStatus, fields.rowCloseStatus, closeScope)) {
    return false;
  }
  if (timeRange && !matchesPendingTimeRange(fields.dueIso, timeRange, todayStr)) {
    return false;
  }
  if (itemName && (fields.itemName || '') !== itemName) {
    return false;
  }
  if (!preset) return true;
  switch (preset.kind) {
    case 'health':
      return classifyPendingHealth(fields.dueIso, todayStr, fields) === preset.bucket;
    case 'inStatus':
      return (fields.inStatus || '未标注') === preset.status && (!preset.incompleteOnly || isPendingOutstanding(classifyPendingHealth(fields.dueIso, todayStr, fields)));
    case 'incomplete':
      return isPendingOutstanding(classifyPendingHealth(fields.dueIso, todayStr, fields));
    case 'alert':
      return isPendingHealthAlert(classifyPendingHealth(fields.dueIso, todayStr, fields));
    case 'unit':
      return (fields.unit || '未填') === preset.unit;
    case 'month': {
      const ym = ISO_DATE_RE.test(fields.dueIso) ? fields.dueIso.slice(0, 7) : '未填';
      if (preset.month === '更早历史' && preset.earlierCutoff) {
        return ym !== '未填' && ym < preset.earlierCutoff;
      }
      return ym === preset.month;
    }
    case 'po':
      return fields.po === preset.po;
    default:
      return true;
  }
}

export type SourceRow={sourceRow:number;values:(string|number|boolean|null)[];displayValues:string[];rowType:'data'|'summary'|'blank'};
export type Metadata={filename:string;sourceAsOf:string;sourceFilter:string;sourceSheet:string;sourceAccount?:string;importedAt:string;rowCount:number;orderCount:number;supplierCount:number;quantityMeaning:string;apiAddedCount?:number;syncMode?:string;fullSyncedAt?:string;scope?:'all'|'authorized';fullSyncPending?:boolean;windowFrom?:string;windowTo?:string};
export type Snapshot={id:string;headers:string[];rows:SourceRow[];metadata:Metadata};
export type SourceData={snapshot:Snapshot|null;canImport:boolean;canDownloadOriginal:boolean;history:Array<{id:string;metadata:Metadata}>};
export function pendingColumns(headers: string[]) {
  const positions = new Map<string, number>();
  headers.forEach((label, i) => { if (!positions.has(label)) positions.set(label, i); });
  const index = (label: string) => positions.get(label) ?? -1;
  const cell = (row: SourceRow, label: string) => String(row.displayValues[index(label)] ?? '').trim();
  const receipt = (row: SourceRow) => ({
    itemCode: cell(row, '商品编码'),
    orderedQuantity: row.values[index('数量')],
    receivedQuantity: row.values[index('已入库数量')],
    orderedAuxQuantity: row.values[index('辅助数量')],
    receivedAuxQuantity: row.values[index('已入库辅助数量')],
    auxiliaryUnit: cell(row, '辅助单位'),
    receivedAuxUnit: positions.has('已入库辅助单位') ? cell(row, '已入库辅助单位') : undefined,
  });
  const progress = (row: SourceRow) => ({
    ...receipt(row),
    inStatus: cell(row, '行入库状态') || '未标注',
    closeStatus: cell(row, '关闭状态'),
    rowCloseStatus: cell(row, '行关闭状态'),
  });
  return {index, cell, receipt, progress};
}
