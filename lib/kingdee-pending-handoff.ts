export type PendingCloseScope = 'open' | 'closed' | 'all';
export type PendingTimeRange = '3m' | '6m' | '1y' | 'all';

export type PendingDashboardPreset =
  | {kind: 'health'; bucket: 'severe' | 'warn' | 'soon' | 'normal' | 'noDate'}
  | {kind: 'inStatus'; status: string}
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
let cachedToday = '';
let cachedSoonCutoff = '';

export function getPendingSoonCutoff(todayStr: string): string {
  if (cachedToday === todayStr && cachedSoonCutoff) return cachedSoonCutoff;
  const dt = new Date(`${todayStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 7);
  cachedToday = todayStr;
  cachedSoonCutoff = dt.toISOString().slice(0, 10);
  return cachedSoonCutoff;
}

export function setPendingDashboardHandoff(handoff: Omit<PendingDashboardHandoff, 'createdAt'>): void {
  const payload: PendingDashboardHandoff = {...handoff, createdAt: Date.now()};
  pendingHandoff = payload;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors.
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
      // Ignore storage errors.
    }
  }
  if (!item || typeof item.createdAt !== 'number') return null;
  if (Date.now() - item.createdAt > HANDOFF_TTL_MS) return null;
  return item;
}

export function classifyPendingHealth(
  dueIso: string,
  todayStr: string,
): 'severe' | 'warn' | 'soon' | 'normal' | 'noDate' {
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
  fields: {
    po: string;
    dueIso: string;
    inStatus: string;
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
      return classifyPendingHealth(fields.dueIso, todayStr) === preset.bucket;
    case 'inStatus':
      return (fields.inStatus || '未标注') === preset.status;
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
