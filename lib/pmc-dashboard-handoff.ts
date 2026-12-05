import type {Order, Report} from './domain';
import {balance} from './ledger';
import {pmcValue} from './pmc';
import type {PmcColumnFilters} from './pmc-column-filters';

export type PmcTimeRange = '3m' | '6m' | '1y' | 'all';

export type PmcDashboardPreset =
  | {kind: 'health'; bucket: 'normal' | 'soon' | 'late' | 'unscheduled' | 'ready'}
  | {kind: 'delayed'}
  | {kind: 'missingKit'}
  | {kind: 'missingCol'; col: 'AC' | 'AD' | 'AE' | 'AF'}
  | {kind: 'customer'; customer: string}
  | {kind: 'monthUnfilled'}
  | {kind: 'orderNo'; orderNo: string};

export type PmcDashboardHandoff = {
  label: string;
  timeRange?: PmcTimeRange;
  q?: string;
  owner?: string;
  stage?: string;
  columnFilters?: PmcColumnFilters;
  preset?: PmcDashboardPreset;
  createdAt: number;
};

const STORAGE_KEY = 'doon:pmc-dashboard-handoff:v1';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HANDOFF_TTL_MS = 60_000;

let pendingHandoff: PmcDashboardHandoff | null = null;

let cachedToday = '';
let cachedSoonCutoff = '';

function getSoonCutoff(todayStr: string): string {
  if (cachedToday === todayStr && cachedSoonCutoff) return cachedSoonCutoff;
  const dt = new Date(`${todayStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 7);
  cachedToday = todayStr;
  cachedSoonCutoff = dt.toISOString().slice(0, 10);
  return cachedSoonCutoff;
}

export function setPmcDashboardHandoff(handoff: Omit<PmcDashboardHandoff, 'createdAt'>): void {
  const payload: PmcDashboardHandoff = {...handoff, createdAt: Date.now()};
  pendingHandoff = payload;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors.
    }
  }
}

export function consumePmcDashboardHandoff(): PmcDashboardHandoff | null {
  let item = pendingHandoff;
  pendingHandoff = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        window.sessionStorage.removeItem(STORAGE_KEY);
        if (!item) item = JSON.parse(raw) as PmcDashboardHandoff;
      }
    } catch {
      // Ignore storage errors.
    }
  }
  if (!item || typeof item.createdAt !== 'number') return null;
  if (Date.now() - item.createdAt > HANDOFF_TTL_MS) return null;
  return item;
}

const pmcTimeCutoffCache = new Map<string, string>();
export function getPmcTimeCutoff(range: PmcTimeRange, todayStr: string): string {
  if (range === 'all') return '';
  const key = `${todayStr}:${range}`;
  const hit = pmcTimeCutoffCache.get(key);
  if (hit) return hit;
  const daysBack = range === '3m' ? 90 : range === '6m' ? 180 : 365;
  const dt = new Date(`${todayStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - daysBack);
  const iso = dt.toISOString().slice(0, 10);
  pmcTimeCutoffCache.set(key, iso);
  return iso;
}

export function matchesPmcTimeRange(order: Order, range: PmcTimeRange | undefined, todayStr: string): boolean {
  if (!range || range === 'all') return true;
  const u = pmcValue(order, 'U').trim();
  const t = pmcValue(order, 'T').trim();
  const refDate = ISO_DATE_RE.test(u) ? u : ISO_DATE_RE.test(t) ? t : '';
  if (!refDate) return true; // Keep unscheduled rows visible
  return refDate >= getPmcTimeCutoff(range, todayStr);
}

export function matchesPmcDashboardPreset(
  order: Order,
  preset: PmcDashboardPreset | undefined,
  reports: Report[],
  todayStr: string,
  timeRange?: PmcTimeRange,
): boolean {
  if (timeRange && !matchesPmcTimeRange(order, timeRange, todayStr)) return false;
  if (!preset) return true;
  const balRaw = balance(order, reports);
  const bal = typeof balRaw === 'number' && Number.isFinite(balRaw) ? Math.max(0, balRaw) : order.quantity;
  const pmcDate = pmcValue(order, 'U').trim();
  const reqDate = pmcValue(order, 'T').trim();
  const isDate = ISO_DATE_RE.test(pmcDate);
  const isReqDate = ISO_DATE_RE.test(reqDate);

  switch (preset.kind) {
    case 'health': {
      const soonCutoff = getSoonCutoff(todayStr);
      let bucket: 'normal' | 'soon' | 'late' | 'unscheduled' | 'ready' = 'normal';
      if (bal <= 0) bucket = 'ready';
      else if (!isDate) bucket = 'unscheduled';
      else if (pmcDate < todayStr) bucket = 'late';
      else if (pmcDate <= soonCutoff) bucket = 'soon';
      return bucket === preset.bucket;
    }
    case 'delayed':
      return bal > 0 && isDate && isReqDate && pmcDate > reqDate;
    case 'missingKit':
      return (
        bal > 0 &&
        isDate &&
        (!pmcValue(order, 'AC').trim() || !pmcValue(order, 'AD').trim() || !pmcValue(order, 'AE').trim())
      );
    case 'missingCol':
      return bal > 0 && !pmcValue(order, preset.col).trim();
    case 'customer':
      return (order.customer || '未标注客户') === preset.customer;
    case 'monthUnfilled': {
      const v = pmcValue(order, 'V').trim();
      return !v || v === '-';
    }
    case 'orderNo':
      return order.orderNo === preset.orderNo;
    default:
      return true;
  }
}
