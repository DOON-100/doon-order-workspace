'use client';

import {useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode} from 'react';
import {ArrowUpRight, EyeOff, LayoutGrid, MoreHorizontal, RotateCcw} from 'lucide-react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover, PopoverTrigger} from '@/components/ui/popover';
import {Button} from '@/components/ui/button';

type Row = Record<string, any>;
export type ArAgingKey = 'all' | 'pending_start' | 'due_soon' | 'late_1_7' | 'late_8_30' | 'late_31';
type MetricMode = 'amount' | 'count';
type WidgetId = 'kpis' | 'month' | 'aging' | 'customer' | 'entity' | 'statement';

type WidgetLayout = {
  id: WidgetId;
  span: number;
  height?: number;
  hidden?: boolean;
};

const WIDGET_LABELS: Record<WidgetId, string> = {
  kpis: '核心应收指标',
  month: '到期月份分布',
  aging: '账龄健康占比',
  customer: '重点催收客户 Top 10',
  entity: '收款主体分布',
  statement: 'Statement 对账单进度',
};

const DEFAULT_LAYOUT: WidgetLayout[] = [
  {id: 'kpis', span: 12},
  {id: 'month', span: 7},
  {id: 'aging', span: 5},
  {id: 'customer', span: 6},
  {id: 'entity', span: 6},
  {id: 'statement', span: 12},
];

const STORAGE_PREFIX = 'doon:ar-dash-layout:v1:';

const ENTITY_MAP: Record<string, string> = {
  doon_cn: '深圳度昂',
  moni_cn: '魔你',
  doon_hk: '香港度昂',
  doon_jp: '日本公司',
};

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('zh-CN');
}

function fmtMoney(cents: number, currency = ''): string {
  const v = ((cents || 0) / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  return currency ? `${currency} ${v}` : v;
}

function fmtCompact(cents: number): string {
  const val = (cents || 0) / 100;
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (Math.abs(val) >= 10_000) return `${(val / 1_000).toFixed(1)}K`;
  return Math.round(val).toLocaleString('en-US');
}

function overdueDaysOf(dueDate: string, today: string): number {
  if (!dueDate) return 0;
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${dueDate}T12:00:00Z`)) / 86400000);
}

function agingOf(r: Row, today: string): Exclude<ArAgingKey, 'all'> | 'not_due' {
  if (!r.dueDate) return 'pending_start';
  const days = overdueDaysOf(r.dueDate, today);
  if (days > 30) return 'late_31';
  if (days > 7) return 'late_8_30';
  if (days > 0) return 'late_1_7';
  if (days >= -7) return 'due_soon';
  return 'not_due';
}

function loadLayout(key: string): WidgetLayout[] {
  if (typeof window === 'undefined') return DEFAULT_LAYOUT;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as WidgetLayout[];
    if (!Array.isArray(parsed)) return DEFAULT_LAYOUT;
    const validIds = new Set<WidgetId>(DEFAULT_LAYOUT.map(w => w.id));
    const seen = new Set<WidgetId>();
    const out: WidgetLayout[] = [];
    for (const item of parsed) {
      if (!item || !validIds.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({
        id: item.id,
        span: Math.max(3, Math.min(12, Math.round(Number(item.span) || 6))),
        height: typeof item.height === 'number' && Number.isFinite(item.height) ? Math.max(140, Math.min(720, Math.round(item.height))) : undefined,
        hidden: Boolean(item.hidden),
      });
    }
    for (const def of DEFAULT_LAYOUT) {
      if (!seen.has(def.id)) out.push({...def});
    }
    return out;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function isDefaultLayout(layout: WidgetLayout[]): boolean {
  if (layout.length !== DEFAULT_LAYOUT.length) return false;
  return layout.every(
    (w, i) => w.id === DEFAULT_LAYOUT[i].id && w.span === DEFAULT_LAYOUT[i].span && !w.height && !w.hidden,
  );
}

export function ArDashboardBoard({
  userId,
  today,
  items,
  openItems,
  statements,
  receiptsCount,
  onDrillToPi,
  onGoToIvy,
}: {
  userId: string;
  today: string;
  items: Row[];
  openItems: Row[];
  statements: Row[];
  receiptsCount: number;
  onDrillToPi: (opts: {agingKey?: ArAgingKey; query?: string}) => void;
  onGoToIvy: () => void;
}) {
  const storageKey = `${STORAGE_PREFIX}${userId || 'anon'}`;
  const [layout, setLayout] = useState<WidgetLayout[]>(() => loadLayout(storageKey));
  const [metric, setMetric] = useState<MetricMode>('amount');
  const [currencyFilter, setCurrencyFilter] = useState<string>('');
  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);
  const [resizingId, setResizingId] = useState<WidgetId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragAllowedRef = useRef(false);

  useEffect(() => {
    setLayout(loadLayout(storageKey));
  }, [storageKey]);

  const updateLayout = useCallback(
    (updater: (prev: WidgetLayout[]) => WidgetLayout[]) => {
      setLayout(prev => {
        const next = updater(prev);
        try {
          if (isDefaultLayout(next)) window.localStorage.removeItem(storageKey);
          else window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors.
        }
        return next;
      });
    },
    [storageKey],
  );

  // Available currencies sorted by open balance descending
  const currencies = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of items) {
      if (r.status === 'cancelled') continue;
      const c = r.currency || 'USD';
      map.set(c, (map.get(c) || 0) + (r.balanceCents || 0));
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [items]);

  const activeCurrency = currencyFilter && currencies.includes(currencyFilter) ? currencyFilter : currencies[0] || 'USD';

  const scopedItems = useMemo(
    () => items.filter(r => r.status !== 'cancelled' && (r.currency || 'USD') === activeCurrency),
    [items, activeCurrency],
  );
  const scopedOpen = useMemo(
    () => openItems.filter(r => (r.currency || 'USD') === activeCurrency),
    [openItems, activeCurrency],
  );

  const valOf = useCallback((r: Row) => (metric === 'amount' ? Math.max(0, r.balanceCents || 0) : 1), [metric]);
  const fmtMetric = useCallback((v: number) => (metric === 'amount' ? fmtCompact(v) : fmtNum(v)), [metric]);
  const unitLabel = metric === 'amount' ? activeCurrency : '笔';

  const kpi = useMemo(() => {
    let receivable = 0, received = 0, balance = 0, overdue = 0, overdueCount = 0, pendingStart = 0;
    for (const r of scopedItems) {
      receivable += r.chargeCents || 0;
      received += r.receivedCents || 0;
      balance += r.balanceCents || 0;
    }
    for (const r of scopedOpen) {
      if (!r.dueDate) pendingStart += 1;
      if (overdueDaysOf(r.dueDate, today) > 0) {
        overdue += r.balanceCents || 0;
        overdueCount += 1;
      }
    }
    const pendingStatements = statements.filter(s => s.status === 'pending_review' && !s.isSettled);
    const rate = receivable > 0 ? Math.min(100, Math.round((received / receivable) * 100)) : 0;
    return {receivable, received, balance, overdue, overdueCount, pendingStart, pendingStatements, rate};
  }, [scopedItems, scopedOpen, statements, today]);

  // Due month stacked bar buckets
  const monthBuckets = useMemo(() => {
    const map = new Map<string, {label: string; ok: number; soon: number; late: number; total: number; rows: number}>();
    for (const r of scopedOpen) {
      const lbl = r.dueDate ? String(r.dueDate).slice(0, 7) : '待起算';
      const b = map.get(lbl) || {label: lbl, ok: 0, soon: 0, late: 0, total: 0, rows: 0};
      const v = valOf(r);
      const ag = agingOf(r, today);
      b.total += v;
      b.rows += 1;
      if (ag === 'late_1_7' || ag === 'late_8_30' || ag === 'late_31') b.late += v;
      else if (ag === 'due_soon') b.soon += v;
      else b.ok += v;
      map.set(lbl, b);
    }
    return [...map.values()]
      .sort((a, b) => (a.label === '待起算' ? 1 : b.label === '待起算' ? -1 : a.label.localeCompare(b.label)))
      .slice(-10);
  }, [scopedOpen, today, valOf]);

  const monthMax = Math.max(1, ...monthBuckets.map(m => m.total));

  // Aging donut buckets
  const agingBuckets = useMemo(() => {
    const defs: Array<{key: ArAgingKey; label: string; color: string}> = [
      {key: 'late_31', label: '逾期 31 天+', color: '#D70015'},
      {key: 'late_8_30', label: '逾期 8–30 天', color: '#E85D04'},
      {key: 'late_1_7', label: '逾期 1–7 天', color: '#D97706'},
      {key: 'due_soon', label: '7 天内到期', color: '#16A34A'},
      {key: 'pending_start', label: '待起算', color: '#8E8E93'},
    ];
    return defs.map(d => {
      const matched = scopedOpen.filter(r => agingOf(r, today) === d.key);
      const value = matched.reduce((s, r) => s + valOf(r), 0);
      return {...d, count: matched.length, value};
    });
  }, [scopedOpen, today, valOf]);

  const agingTotal = Math.max(1, agingBuckets.reduce((s, b) => s + b.value, 0));
  const donutRadius = 56;
  const donutCirc = 2 * Math.PI * donutRadius;

  // Top 10 customers
  const customerBars = useMemo(() => {
    const map = new Map<string, {key: string; label: string; query: string; total: number; late: number; rows: number}>();
    for (const r of scopedOpen) {
      const key = r.customerId || r.customer || '未标注';
      const label = r.customerCode ? `${r.customerCode} · ${r.customer}` : r.customer || '未标注';
      const item = map.get(key) || {key, label, query: r.customerCode || r.customer || '', total: 0, late: 0, rows: 0};
      const v = valOf(r);
      item.total += v;
      item.rows += 1;
      if (overdueDaysOf(r.dueDate, today) > 0) item.late += v;
      map.set(key, item);
    }
    return [...map.values()].sort((a, b) => b.total - a.total).slice(0, 10);
  }, [scopedOpen, today, valOf]);

  // Entity breakdown
  const entityBars = useMemo(() => {
    const map = new Map<string, {key: string; label: string; total: number; late: number; rows: number}>();
    for (const r of scopedOpen) {
      const key = r.receivingEntity || 'other';
      const label = ENTITY_MAP[key] || key;
      const item = map.get(key) || {key, label, total: 0, late: 0, rows: 0};
      const v = valOf(r);
      item.total += v;
      item.rows += 1;
      if (overdueDaysOf(r.dueDate, today) > 0) item.late += v;
      map.set(key, item);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [scopedOpen, today, valOf]);

  // Statement progress
  const stmtStats = useMemo(() => {
    const draft = statements.filter(s => !s.isSettled && s.status === 'draft');
    const pending = statements.filter(s => !s.isSettled && s.status === 'pending_review');
    const settled = statements.filter(s => s.isSettled || s.status === 'approved');
    return {draft, pending, settled};
  }, [statements]);

  // Drag & drop reorder (identical to PMC dashboard)
  function onDragStart(id: WidgetId, event: DragEvent) {
    if (!dragAllowedRef.current) {
      event.preventDefault();
      return;
    }
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', id);
    } catch {}
  }

  function onDragOver(id: WidgetId, event: DragEvent) {
    if (!draggingId || draggingId === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) setDragOverId(id);
  }

  function onDrop(targetId: WidgetId, event: DragEvent) {
    event.preventDefault();
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    const sourceId = draggingId;
    updateLayout(prev => {
      const from = prev.findIndex(w => w.id === sourceId);
      const to = prev.findIndex(w => w.id === targetId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDraggingId(null);
    setDragOverId(null);
  }

  function startResize(widget: WidgetLayout, axis: 'x' | 'y' | 'xy', event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const card = (event.currentTarget as HTMLElement).closest('.pmc-dash-widget') as HTMLElement | null;
    const grid = gridRef.current;
    if (!card || !grid) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const startRect = card.getBoundingClientRect();
    const gridRect = grid.getBoundingClientRect();
    const colUnit = Math.max(40, (gridRect.width - 11 * 14) / 12);

    setResizingId(widget.id);
    const onMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      updateLayout(prev =>
        prev.map(w => {
          if (w.id !== widget.id) return w;
          const next = {...w};
          if (axis === 'x' || axis === 'xy') {
            next.span = Math.max(3, Math.min(12, Math.round((startRect.width + dx) / (colUnit + 14))));
          }
          if (axis === 'y' || axis === 'xy') {
            next.height = Math.max(140, Math.min(720, Math.round(startRect.height + dy)));
          }
          return next;
        }),
      );
    };
    const onUp = () => {
      setResizingId(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function renderHbars(list: Array<{key: string; label: string; total: number; late: number; rows: number; query?: string}>, onPick: (item: {label: string; query?: string}) => void) {
    if (!list.length) return <p className="pmc-dash-empty">当前币种暂无未结清应收</p>;
    const max = Math.max(1, list[0].total);
    return (
      <div className="pmc-dash-hbars">
        {list.map(item => {
          const ok = Math.max(0, item.total - item.late);
          const okW = Math.round((ok / max) * 100);
          const lateW = Math.round((item.late / max) * 100);
          return (
            <button
              key={item.key}
              type="button"
              className="pmc-dash-hbar"
              title={`点击前往 PI 台账查看「${item.label}」（${item.rows} 笔）`}
              onClick={() => onPick(item)}
            >
              <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
              <span className="pmc-dash-hbar-track">
                <span className="seg-ok" style={{width: `${okW}%`}} />
                <span className="seg-late" style={{width: `${lateW}%`}} />
              </span>
              <span className="pmc-dash-hbar-val">
                {fmtMetric(item.total)}
                {item.late > 0 && <small>逾{fmtMetric(item.late)}</small>}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  function renderWidgetBody(id: WidgetId): ReactNode {
    if (id === 'kpis') {
      return (
        <div className="pmc-dash-kpis">
          <button type="button" className="pmc-dash-kpi is-brand" onClick={() => onDrillToPi({agingKey: 'all', query: ''})}>
            <span className="pmc-dash-kpi-label">应收总额（{activeCurrency}）</span>
            <strong className="pmc-dash-kpi-val">{fmtCompact(kpi.receivable)}<small>{activeCurrency}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmtMoney(kpi.receivable, activeCurrency)} · 共 {scopedItems.length} 张 PI</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-safe" onClick={() => onDrillToPi({agingKey: 'all', query: ''})}>
            <span className="pmc-dash-kpi-label">已确认实收</span>
            <strong className="pmc-dash-kpi-val">{fmtCompact(kpi.received)}<small>{kpi.rate}%</small></strong>
            <span className="pmc-dash-kpi-sub">{fmtMoney(kpi.received, activeCurrency)} · 流水 {receiptsCount} 笔</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-danger" onClick={() => onDrillToPi({agingKey: 'all', query: ''})}>
            <span className="pmc-dash-kpi-label">待收总额</span>
            <strong className="pmc-dash-kpi-val">{fmtCompact(kpi.balance)}<small>{activeCurrency}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmtMoney(kpi.balance, activeCurrency)} · 未结清 {scopedOpen.length} 笔</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-danger" onClick={() => onDrillToPi({agingKey: 'late_31', query: ''})}>
            <span className="pmc-dash-kpi-label">已逾期应收</span>
            <strong className="pmc-dash-kpi-val">{fmtCompact(kpi.overdue)}<small>{kpi.overdueCount}笔</small></strong>
            <span className="pmc-dash-kpi-sub">{fmtMoney(kpi.overdue, activeCurrency)} · 需优先跟进</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-warn" onClick={onGoToIvy}>
            <span className="pmc-dash-kpi-label">对账单待查账</span>
            <strong className="pmc-dash-kpi-val">{kpi.pendingStatements.length}<small>份</small></strong>
            <span className="pmc-dash-kpi-sub">点击进入 Ivy 对账单查账台</span>
          </button>
          <button type="button" className="pmc-dash-kpi" onClick={() => onDrillToPi({agingKey: 'pending_start', query: ''})}>
            <span className="pmc-dash-kpi-label">待起算 / 补出货日</span>
            <strong className="pmc-dash-kpi-val">{kpi.pendingStart}<small>笔</small></strong>
            <span className="pmc-dash-kpi-sub">缺起算事件暂不误判逾期</span>
          </button>
        </div>
      );
    }

    if (id === 'month') {
      return monthBuckets.length ? (
        <>
          <div className="pmc-dash-bars" style={{gridTemplateColumns: `repeat(${monthBuckets.length}, minmax(0, 1fr))`}}>
            {monthBuckets.map(m => {
              const h = Math.max(8, Math.round((m.total / monthMax) * 130));
              const okH = m.total ? Math.round((m.ok / m.total) * h) : 0;
              const soonH = m.total ? Math.round((m.soon / m.total) * h) : 0;
              const lateH = Math.max(0, h - okH - soonH);
              return (
                <button
                  key={m.label}
                  type="button"
                  className="pmc-dash-bar-col"
                  title={`到期月「${m.label}」：${m.rows} 笔，合计 ${fmtMetric(m.total)} ${unitLabel}`}
                  onClick={() => onDrillToPi({agingKey: m.label === '待起算' ? 'pending_start' : 'all', query: ''})}
                >
                  <span className="pmc-dash-bar-val">{fmtMetric(m.total)}</span>
                  <span className="pmc-dash-bar-stack" style={{height: h}}>
                    <span className="seg-ok" style={{height: okH}} />
                    <span className="seg-soon" style={{height: soonH}} />
                    <span className="seg-late" style={{height: lateH}} />
                  </span>
                  <span className="pmc-dash-bar-lbl">{m.label}</span>
                </button>
              );
            })}
          </div>
          <div className="pmc-dash-legend">
            <span><i className="seg-ok" />未到期 / 待起算</span>
            <span><i className="seg-soon" />7天内到期</span>
            <span><i className="seg-late" />已逾期</span>
          </div>
        </>
      ) : (
        <p className="pmc-dash-empty">当前币种暂无未结清到期数据</p>
      );
    }

    if (id === 'aging') {
      return (
        <div className="pmc-dash-donut-wrap">
          <div className="pmc-dash-donut-box">
            <svg viewBox="0 0 156 156" width="150" height="150" role="img" aria-label="账龄健康占比">
              {(() => {
                let offset = 0;
                return agingBuckets.map(h => {
                  const len = (h.value / agingTotal) * donutCirc;
                  const el = (
                    <circle
                      key={h.key}
                      cx="78"
                      cy="78"
                      r={donutRadius}
                      fill="none"
                      stroke={h.color}
                      strokeWidth="18"
                      strokeDasharray={`${len} ${Math.max(0, donutCirc - len)}`}
                      strokeDashoffset={-offset}
                      transform="rotate(-90 78 78)"
                      className="pmc-dash-donut-seg"
                      onClick={() => onDrillToPi({agingKey: h.key, query: ''})}
                    >
                      <title>{`点击查看「${h.label}」明细`}</title>
                    </circle>
                  );
                  offset += len;
                  return el;
                });
              })()}
            </svg>
            <div className="pmc-dash-donut-center">
              <strong>{fmtMetric(agingBuckets.reduce((s, b) => s + b.value, 0))}</strong>
              <small>{unitLabel}</small>
            </div>
          </div>
          <div className="pmc-dash-donut-list">
            {agingBuckets.map(h => {
              const pct = ((h.value / agingTotal) * 100).toFixed(1);
              return (
                <button
                  key={h.key}
                  type="button"
                  className="pmc-dash-donut-item"
                  onClick={() => onDrillToPi({agingKey: h.key, query: ''})}
                >
                  <i style={{background: h.color}} />
                  <span>{h.label}</span>
                  <b>{fmtMetric(h.value)}</b>
                  <small>{pct}%</small>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (id === 'customer') {
      return renderHbars(customerBars, item => onDrillToPi({agingKey: 'all', query: item.query || item.label}));
    }

    if (id === 'entity') {
      return renderHbars(entityBars, () => onDrillToPi({agingKey: 'all', query: ''}));
    }

    // Statement progress
    return (
      <div className="pmc-dash-kpis" style={{gridTemplateColumns: 'repeat(3, minmax(0, 1fr))'}}>
        <button type="button" className="pmc-dash-kpi" onClick={() => onDrillToPi({agingKey: 'all', query: ''})}>
          <span className="pmc-dash-kpi-label">草稿 · 待客户打款</span>
          <strong className="pmc-dash-kpi-val">{stmtStats.draft.length}<small>份</small></strong>
          <span className="pmc-dash-kpi-sub">已制单可直接下载发给客户，点击去管理</span>
        </button>
        <button type="button" className="pmc-dash-kpi is-warn" onClick={onGoToIvy}>
          <span className="pmc-dash-kpi-label">已报汇 · 待 Ivy 核对</span>
          <strong className="pmc-dash-kpi-val">{stmtStats.pending.length}<small>份</small></strong>
          <span className="pmc-dash-kpi-sub">客服已连同客户水单提交，点击进入核对</span>
        </button>
        <button type="button" className="pmc-dash-kpi is-safe" onClick={onGoToIvy}>
          <span className="pmc-dash-kpi-label">已审核 / 已结清</span>
          <strong className="pmc-dash-kpi-val">{stmtStats.settled.length}<small>份</small></strong>
          <span className="pmc-dash-kpi-sub">共生成 {statements.length} 份 Statement 对账单</span>
        </button>
      </div>
    );
  }

  const hiddenCount = layout.filter(w => w.hidden).length;
  const customized = !isDefaultLayout(layout);

  return (
    <div className="pmc-dash">
      {/* Unified PMC-style top control bar */}
      <section className="pmc-dash-bar">
        <div className="pmc-dash-bar-left">
          {currencies.length > 0 && (
            <div className="pmc-dash-seg" role="group" aria-label="币种切换">
              {currencies.map(c => (
                <button key={c} type="button" className={activeCurrency === c ? 'is-active' : ''} onClick={() => setCurrencyFilter(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}

          <div className="pmc-dash-seg" role="group" aria-label="统计口径">
            {([['amount', '按待收金额'], ['count', '按 PI 笔数']] as Array<[MetricMode, string]>).map(([k, label]) => (
              <button key={k} type="button" className={metric === k ? 'is-active' : ''} onClick={() => setMetric(k)}>
                {label}
              </button>
            ))}
          </div>

          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline">
                <LayoutGrid size={13} />看板模块{hiddenCount > 0 ? ` (${layout.length - hiddenCount}/${layout.length})` : ''}
              </Button>
            </PopoverTrigger>
            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content className="excel-view-popover" align="start" sideOffset={6} collisionPadding={12}>
                <div className="excel-view-popover-head">
                  <strong>显示看板模块</strong>
                  {hiddenCount > 0 && (
                    <button type="button" onClick={() => updateLayout(prev => prev.map(w => ({...w, hidden: false})))}>全部显示</button>
                  )}
                </div>
                <div className="excel-view-col-list">
                  {layout.map(w => (
                    <label key={w.id}>
                      <input
                        type="checkbox"
                        checked={!w.hidden}
                        onChange={() => updateLayout(prev => prev.map(item => (item.id === w.id ? {...item, hidden: !item.hidden} : item)))}
                      />
                      <span>{WIDGET_LABELS[w.id]}</span>
                    </label>
                  ))}
                </div>
                <small className="excel-filter-hint">拖动模块标题栏可换位；拖动右侧或右下角可自由调整大小，个人布局自动记忆。</small>
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </Popover>

          {customized && (
            <Button size="sm" variant="outline" onClick={() => updateLayout(() => DEFAULT_LAYOUT)}>
              <RotateCcw size={13} />恢复默认布局
            </Button>
          )}
        </div>

        <div className="pmc-dash-bar-right">
          <span className="pmc-dash-asof">拖标题栏或 ⋯ 换位 · 拖边缘改大小 · 数据基准日 {today}</span>
          <Button size="sm" variant="outline" onClick={() => onDrillToPi({agingKey: 'all', query: ''})}>
            进入 PI 总表 <ArrowUpRight size={14} />
          </Button>
        </div>
      </section>

      {/* Free 12-column draggable + resizable grid (identical to PMC) */}
      <div ref={gridRef} className="pmc-dash-grid">
        {layout.filter(w => !w.hidden).map(widget => (
          <article
            key={widget.id}
            draggable
            onDragStart={e => onDragStart(widget.id, e)}
            onDragOver={e => onDragOver(widget.id, e)}
            onDragLeave={() => {if (dragOverId === widget.id) setDragOverId(null);}}
            onDrop={e => onDrop(widget.id, e)}
            onDragEnd={() => {dragAllowedRef.current = false; setDraggingId(null); setDragOverId(null);}}
            className={[
              'pmc-dash-card',
              'pmc-dash-widget',
              draggingId === widget.id && 'is-dragging',
              dragOverId === widget.id && 'is-drag-over',
              resizingId === widget.id && 'is-resizing',
            ].filter(Boolean).join(' ')}
            style={{
              gridColumn: `span ${widget.span} / span ${widget.span}`,
              height: widget.height ? `${widget.height}px` : undefined,
            }}
          >
            <header className="pmc-dash-widget-head" onMouseDown={() => {dragAllowedRef.current = true;}}>
              <h3 className="pmc-dash-drag-handle" title="按住拖动调整模块位置">{WIDGET_LABELS[widget.id]}</h3>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="pmc-dash-more-btn"
                    title="点击打开菜单 / 按住拖动换位"
                    aria-label={WIDGET_LABELS[widget.id] + ' 菜单'}
                    onClick={e => e.stopPropagation()}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </PopoverTrigger>
                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content className="pmc-dash-widget-menu" align="end" sideOffset={4} collisionPadding={12} onClick={e => e.stopPropagation()}>
                    <div className="pmc-dash-menu-label">模块宽度</div>
                    <div className="pmc-dash-span-pills" role="group" aria-label="快捷宽度">
                      {([[4, '1/3'], [6, '1/2'], [8, '2/3'], [12, '全宽']] as Array<[number, string]>).map(([sp, lbl]) => (
                        <button
                          key={sp}
                          type="button"
                          className={widget.span === sp ? 'is-active' : ''}
                          onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, span: sp} : w)))}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {widget.height && (
                      <button
                        type="button"
                        className="pmc-dash-menu-item"
                        onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, height: undefined} : w)))}
                      >
                        <RotateCcw size={13} /><span>恢复自适应高度</span>
                      </button>
                    )}
                    <div className="pmc-dash-menu-sep" />
                    <button
                      type="button"
                      className="pmc-dash-menu-item is-danger"
                      onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, hidden: true} : w)))}
                    >
                      <EyeOff size={13} /><span>隐藏此看板</span>
                    </button>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </Popover>
            </header>

            <div className="pmc-dash-widget-body" onMouseDown={() => {dragAllowedRef.current = false;}}>
              {renderWidgetBody(widget.id)}
            </div>

            <span className="pmc-dash-resize-e" title="拖动调整宽度" onMouseDown={e => startResize(widget, 'x', e)} />
            <span className="pmc-dash-resize-s" title="拖动调整高度" onMouseDown={e => startResize(widget, 'y', e)} />
            <span className="pmc-dash-resize-se" title="拖动自由调整宽高" onMouseDown={e => startResize(widget, 'xy', e)} />
          </article>
        ))}
      </div>
    </div>
  );
}
