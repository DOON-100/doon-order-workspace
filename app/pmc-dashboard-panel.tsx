'use client';

import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent,type MouseEvent as ReactMouseEvent,type ReactNode} from 'react';
import {ArrowUpRight,EyeOff,LayoutGrid,MoreHorizontal,RotateCcw} from 'lucide-react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover,PopoverTrigger} from '@/components/ui/popover';
import {Button} from '@/components/ui/button';
import {active,balance,currentStage,ownerLabel,today} from '@/lib/ledger';
import {inProductionScope,type ProductionScope} from '@/lib/manufacturing';
import {productTypeOf,type Order} from '@/lib/domain';
import {pmcOrder,pmcValue} from '@/lib/pmc';
import {matchesPmcTimeRange,setPmcDashboardHandoff,type PmcDashboardHandoff,type PmcTimeRange} from '@/lib/pmc-dashboard-handoff';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {Data} from './workspace';

type ScopeMode = 'internal' | 'external' | 'all';
type MetricMode = 'rows' | 'balance' | 'quantity';
type HealthBucket = 'normal' | 'soon' | 'late' | 'unscheduled' | 'ready';
type OrderCardTier = 'severe' | 'warn' | 'soon';

type WidgetId = 'kpis' | 'month' | 'health' | 'stage' | 'owner' | 'customer' | 'productType' | 'kit' | 'orderWall';
type WidgetLayout = {
  id: WidgetId;
  span: number; // 12-column grid span (3..12)
  height?: number; // optional custom px height
  hidden?: boolean;
};

type EnrichedOrder = {
  order: Order;
  qty: number;
  bal: number;
  month: string;
  pmcDate: string;
  reqDate: string;
  stage: string;
  owner: string;
  customer: string;
  productType: string;
  health: HealthBucket;
  delayedVsCustomer: boolean;
  hasAc: boolean;
  hasAd: boolean;
  hasAe: boolean;
  hasAf: boolean;
  missingKit: boolean;
};

type OrderCard = {
  orderNo: string;
  customer: string;
  owner: string;
  lines: number;
  lateLines: number;
  drawings: string;
  colors: string;
  totalBal: number;
  totalQty: number;
  urgencyDays: number;
  tier: OrderCardTier;
};

const WIDGET_LABELS: Record<WidgetId, string> = {
  kpis: '核心健康指标 KPI',
  month: '交期月负荷分布（V 列）',
  health: '交期健康占比（U 列）',
  stage: '当前工序瓶颈排行',
  owner: '跟单员负荷与逾期',
  customer: '客户在制负荷 Top 8',
  productType: '产品类型分布',
  kit: '齐料与投产就绪度（AC~AF）',
  orderWall: '订单快速预警看板',
};

const DEFAULT_LAYOUT: WidgetLayout[] = [
  {id: 'kpis', span: 12},
  {id: 'month', span: 7},
  {id: 'health', span: 5},
  {id: 'stage', span: 6},
  {id: 'owner', span: 6},
  {id: 'customer', span: 4},
  {id: 'productType', span: 4},
  {id: 'kit', span: 4},
  {id: 'orderWall', span: 12},
];

const LAYOUT_STORAGE_PREFIX = 'doon:pmc-dashboard-layout:v1:';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function loadLayout(key: string): WidgetLayout[] {
  if (typeof window === 'undefined') return DEFAULT_LAYOUT;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as WidgetLayout[];
    if (!Array.isArray(parsed)) return DEFAULT_LAYOUT;
    const validIds = new Set<WidgetId>(DEFAULT_LAYOUT.map(w => w.id));
    const seen = new Set<WidgetId>();
    const merged: WidgetLayout[] = [];
    for (const item of parsed) {
      if (!item || !validIds.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const def = DEFAULT_LAYOUT.find(d => d.id === item.id)!;
      merged.push({
        id: item.id,
        span: typeof item.span === 'number' ? Math.max(3, Math.min(12, Math.round(item.span))) : def.span,
        height: typeof item.height === 'number' && item.height >= 140 && item.height <= 960 ? Math.round(item.height) : undefined,
        hidden: Boolean(item.hidden),
      });
    }
    for (const def of DEFAULT_LAYOUT) {
      if (!seen.has(def.id)) merged.push({...def});
    }
    return merged;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function isDefaultLayout(layout: WidgetLayout[]): boolean {
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT);
}

function diffDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T12:00:00Z`);
  const b = Date.parse(`${toIso}T12:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function addDays(iso: string, days: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function sortMonthLabels(a: string, b: string): number {
  if (a === '未填') return 1;
  if (b === '未填') return -1;
  const parse = (s: string) => {
    const m = s.match(/^(\d{2,4})-(\d{1,2})$/);
    if (!m) return null;
    const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
    return y * 100 + Number(m[2]);
  };
  const na = parse(a);
  const nb = parse(b);
  if (na !== null && nb !== null) return na - nb;
  return a.localeCompare(b, 'zh-CN', {numeric: true});
}

function fmt(n: number): string {
  return n.toLocaleString('zh-CN');
}

function metricValue(item: EnrichedOrder, mode: MetricMode): number {
  if (mode === 'rows') return 1;
  if (mode === 'balance') return item.bal;
  return item.qty;
}

function metricUnit(mode: MetricMode): string {
  return mode === 'rows' ? '条' : '副';
}

export function PmcDashboardPanel({data, onNavigate}: {data: Data; onNavigate?: WorkspaceNavigate}) {
  const storageKey = `${LAYOUT_STORAGE_PREFIX}${data.me.id}`;
  const [scope, setScope] = useState<ScopeMode>('internal');
  const [timeRange, setTimeRange] = useState<PmcTimeRange>('1y');
  const [metric, setMetric] = useState<MetricMode>('rows');
  const [cardTier, setCardTier] = useState<'all' | OrderCardTier>('all');
  const [cardSort, setCardSort] = useState<'days' | 'balance'>('days');
  const [showAllCards, setShowAllCards] = useState(false);

  const [layout, setLayout] = useState<WidgetLayout[]>(() => loadLayout(storageKey));
  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);
  const [resizingId, setResizingId] = useState<WidgetId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragAllowedRef = useRef(false);

  const jumpToOrders = useCallback(
    (handoff: Omit<PmcDashboardHandoff, 'createdAt'>) => {
      if (!onNavigate) return;
      setPmcDashboardHandoff({timeRange, ...handoff});
      onNavigate(scope === 'external' ? 'finished-outsourcing' : 'pmc');
    },
    [onNavigate, scope, timeRange],
  );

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

  const todayStr = useMemo(() => today(), []);
  const soonCutoff = useMemo(() => addDays(todayStr, 7), [todayStr]);

  const enriched = useMemo<EnrichedOrder[]>(() => {
    const base = pmcOrder(data.orders).filter(
      o => active(o) && (scope === 'all' || inProductionScope(o, scope as ProductionScope)) && matchesPmcTimeRange(o, timeRange, todayStr),
    );
    return base.map(order => {
      const balRaw = balance(order, data.reports);
      const bal = typeof balRaw === 'number' && Number.isFinite(balRaw) ? Math.max(0, balRaw) : order.quantity;
      const monthRaw = pmcValue(order, 'V').trim();
      const month = !monthRaw || monthRaw === '-' ? '未填' : monthRaw;
      const pmcDate = pmcValue(order, 'U').trim();
      const reqDate = pmcValue(order, 'T').trim();
      const isDate = ISO_DATE_RE.test(pmcDate);
      const isReqDate = ISO_DATE_RE.test(reqDate);

      let health: HealthBucket = 'normal';
      if (bal <= 0) {
        health = 'ready';
      } else if (!isDate) {
        health = 'unscheduled';
      } else if (pmcDate < todayStr) {
        health = 'late';
      } else if (pmcDate <= soonCutoff) {
        health = 'soon';
      }

      const hasAc = Boolean(pmcValue(order, 'AC').trim());
      const hasAd = Boolean(pmcValue(order, 'AD').trim());
      const hasAe = Boolean(pmcValue(order, 'AE').trim());
      const hasAf = Boolean(pmcValue(order, 'AF').trim());
      const missingKit = bal > 0 && isDate && (!hasAc || !hasAd || !hasAe);

      return {
        order,
        qty: order.quantity || 0,
        bal,
        month,
        pmcDate,
        reqDate,
        stage: currentStage(order) || '未标注工序',
        owner: ownerLabel(order) || '未分配',
        customer: order.customer || '未标注客户',
        productType: productTypeOf(order) || '未填写',
        health,
        delayedVsCustomer: bal > 0 && isDate && isReqDate && pmcDate > reqDate,
        hasAc,
        hasAd,
        hasAe,
        hasAf,
        missingKit,
      };
    });
  }, [data.orders, data.reports, scope, timeRange, todayStr, soonCutoff]);

  const sumMetric = useCallback(
    (list: EnrichedOrder[]) => list.reduce((acc, item) => acc + metricValue(item, metric), 0),
    [metric],
  );

  const kpiStats = useMemo(() => {
    const late = enriched.filter(x => x.health === 'late');
    const soon = enriched.filter(x => x.health === 'soon');
    const unscheduled = enriched.filter(x => x.health === 'unscheduled');
    const delayed = enriched.filter(x => x.delayedVsCustomer);
    const missingKit = enriched.filter(x => x.missingKit);
    const totalBal = enriched.reduce((s, x) => s + x.bal, 0);
    const totalQty = enriched.reduce((s, x) => s + x.qty, 0);
    return {late, soon, unscheduled, delayed, missingKit, totalBal, totalQty};
  }, [enriched]);

  const monthBuckets = useMemo(() => {
    const map = new Map<string, {label: string; ok: number; soon: number; late: number; total: number; rows: number}>();
    for (const item of enriched) {
      const cur = map.get(item.month) || {label: item.month, ok: 0, soon: 0, late: 0, total: 0, rows: 0};
      const v = metricValue(item, metric);
      cur.total += v;
      cur.rows += 1;
      if (item.health === 'late') cur.late += v;
      else if (item.health === 'soon') cur.soon += v;
      else cur.ok += v;
      map.set(item.month, cur);
    }
    return [...map.values()].sort((a, b) => sortMonthLabels(a.label, b.label)).slice(0, 10);
  }, [enriched, metric]);

  const healthBuckets = useMemo(() => {
    const defs: Array<{key: HealthBucket; label: string; color: string}> = [
      {key: 'normal', label: '排期正常', color: 'var(--pmc-chart-main)'},
      {key: 'unscheduled', label: '待填排期 (U空)', color: 'var(--pmc-chart-muted)'},
      {key: 'late', label: '已逾期', color: 'var(--pmc-chart-late)'},
      {key: 'soon', label: '7天内到期（安全期）', color: 'var(--pmc-chart-safe)'},
      {key: 'ready', label: '已齐货待结单', color: 'var(--pmc-chart-warn)'},
    ];
    return defs.map(d => {
      const list = enriched.filter(x => x.health === d.key);
      return {...d, value: sumMetric(list), rows: list.length};
    }).filter(d => d.rows > 0);
  }, [enriched, sumMetric]);

  const buildRank = useCallback(
    (getter: (item: EnrichedOrder) => string, limit = 8) => {
      const map = new Map<string, {label: string; total: number; late: number; rows: number}>();
      for (const item of enriched) {
        const key = getter(item);
        const cur = map.get(key) || {label: key, total: 0, late: 0, rows: 0};
        const v = metricValue(item, metric);
        cur.total += v;
        cur.rows += 1;
        if (item.health === 'late') cur.late += v;
        map.set(key, cur);
      }
      return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit);
    },
    [enriched, metric],
  );

  const stageRank = useMemo(() => buildRank(x => x.stage, 8), [buildRank]);
  const ownerRank = useMemo(() => buildRank(x => x.owner, 8), [buildRank]);
  const customerRank = useMemo(() => buildRank(x => x.customer, 8), [buildRank]);
  const productTypeRank = useMemo(() => buildRank(x => x.productType, 8), [buildRank]);

  const kitStats = useMemo(() => {
    const total = enriched.length || 1;
    const build = (col: 'AC' | 'AD' | 'AE' | 'AF', label: string, pred: (x: EnrichedOrder) => boolean) => {
      const readyCount = enriched.filter(pred).length;
      const missingCount = enriched.length - readyCount;
      return {col, label, readyCount, missingCount, pct: Math.round((readyCount / total) * 100)};
    };
    return [
      build('AC', 'AC · 配件齐日期', x => x.hasAc),
      build('AD', 'AD · 板料齐期', x => x.hasAd),
      build('AE', 'AE · 配套齐料期', x => x.hasAe),
      build('AF', 'AF · 投产日', x => x.hasAf),
    ];
  }, [enriched]);

  const orderCards = useMemo<OrderCard[]>(() => {
    const byOrder = new Map<string, EnrichedOrder[]>();
    for (const item of enriched) {
      if (item.health !== 'late' && item.health !== 'soon') continue;
      const list = byOrder.get(item.order.orderNo) || [];
      list.push(item);
      byOrder.set(item.order.orderNo, list);
    }
    const cards: OrderCard[] = [];
    for (const [orderNo, list] of byOrder) {
      const drawingsSet = [...new Set(list.map(x => x.order.drawing).filter(Boolean))];
      const colorsSet = [...new Set(list.map(x => x.order.color).filter(Boolean))];
      const totalBal = list.reduce((s, x) => s + x.bal, 0);
      const totalQty = list.reduce((s, x) => s + x.qty, 0);
      let lateLines = 0;
      let maxOverdue = -9999;
      for (const x of list) {
        const d = diffDays(x.pmcDate, todayStr);
        if (d > 0) lateLines++;
        if (d > maxOverdue) maxOverdue = d;
      }
      const tier: OrderCardTier = maxOverdue >= 30 ? 'severe' : maxOverdue > 0 ? 'warn' : 'soon';
      cards.push({
        orderNo,
        customer: list[0].customer,
        owner: list[0].owner,
        lines: list.length,
        lateLines,
        drawings: drawingsSet.length > 1 ? `${drawingsSet[0]} 等${drawingsSet.length}款` : (drawingsSet[0] || '—'),
        colors: colorsSet.length > 3 ? `${colorsSet.slice(0, 3).join(' / ')} 等` : (colorsSet.join(' / ') || '—'),
        totalBal,
        totalQty,
        urgencyDays: maxOverdue,
        tier,
      });
    }
    return cards;
  }, [enriched, todayStr]);

  const visibleCards = useMemo(() => {
    const filtered = cardTier === 'all' ? orderCards : orderCards.filter(c => c.tier === cardTier);
    const sorted = [...filtered].sort((a, b) => (cardSort === 'days' ? b.urgencyDays - a.urgencyDays : b.totalBal - a.totalBal));
    return {total: sorted.length, items: showAllCards ? sorted : sorted.slice(0, 24)};
  }, [orderCards, cardTier, cardSort, showAllCards]);

  // Drag-and-drop reorder handlers (only allowed from header / ⋯ button so body clicks never hijack)
  function onDragStart(id: WidgetId, event: DragEvent) {
    if (!dragAllowedRef.current) {
      event.preventDefault();
      return;
    }
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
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
    updateLayout(prev => {
      const from = prev.findIndex(w => w.id === draggingId);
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

  // Free drag-to-resize (width snaps cleanly to 12-col grid, height adjusts smoothly in px)
  function startResize(widget: WidgetLayout, mode: 'x' | 'y' | 'xy', event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const cardEl = (event.currentTarget as HTMLElement).closest('.pmc-dash-widget') as HTMLElement | null;
    const gridEl = gridRef.current;
    if (!cardEl || !gridEl) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const startRect = cardEl.getBoundingClientRect();
    const gridW = Math.max(360, gridEl.getBoundingClientRect().width);
    const colW = gridW / 12;
    let latestSpan = widget.span;
    let latestHeight = widget.height ?? Math.round(startRect.height);

    setResizingId(widget.id);

    const onMove = (e: MouseEvent) => {
      if (mode === 'x' || mode === 'xy') {
        const nextW = Math.max(colW * 3, startRect.width + (e.clientX - startX));
        latestSpan = Math.max(3, Math.min(12, Math.round(nextW / colW)));
      }
      if (mode === 'y' || mode === 'xy') {
        latestHeight = Math.max(150, Math.min(920, Math.round(startRect.height + (e.clientY - startY))));
      }
      updateLayout(prev =>
        prev.map(w =>
          w.id === widget.id
            ? {
                ...w,
                span: mode === 'y' ? w.span : latestSpan,
                height: mode === 'x' ? w.height : latestHeight,
              }
            : w,
        ),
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

  const unit = metricUnit(metric);
  const monthMax = Math.max(...monthBuckets.map(m => m.total), 1);
  const healthTotal = healthBuckets.reduce((s, h) => s + h.value, 0) || 1;
  const donutRadius = 58;
  const donutCirc = 2 * Math.PI * donutRadius;
  const hiddenCount = layout.filter(w => w.hidden).length;
  const customized = !isDefaultLayout(layout);

  function renderRankList(
    rank: Array<{label: string; total: number; late: number}>,
    onSelect: (label: string) => void,
    stacked = false,
  ) {
    const max = Math.max(...rank.map(x => x.total), 1);
    return (
      <div className={`pmc-dash-hbars${stacked ? ' is-stacked' : ''}`}>
        {rank.map(item => {
          const okW = ((item.total - item.late) / max) * 100;
          const lateW = (item.late / max) * 100;
          return (
            <button
              key={item.label}
              type="button"
              className="pmc-dash-hbar"
              title={`点击查看「${item.label}」对应的 ${fmt(item.total)} ${unit}明细`}
              onClick={() => onSelect(item.label)}
            >
              <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
              <span className="pmc-dash-hbar-track">
                <span className="seg-ok" style={{width: `${okW}%`}} />
                <span className="seg-late" style={{width: `${lateW}%`}} />
              </span>
              <span className="pmc-dash-hbar-val">{fmt(item.total)}{item.late > 0 && <small>逾{fmt(item.late)}</small>}</span>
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
          <button
            type="button"
            className="pmc-dash-kpi"
            title="点击进入 PMC 排期总表查看全部在制订单"
            onClick={() => jumpToOrders({label: '全部在制订单'})}
          >
            <span className="pmc-dash-kpi-label">在制总计</span>
            <strong className="pmc-dash-kpi-val">{fmt(sumMetric(enriched))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(enriched.length)} 条 · 欠数 {fmt(kpiStats.totalBal)} / 订单 {fmt(kpiStats.totalQty)} 副</span>
          </button>
          <button
            type="button"
            className="pmc-dash-kpi is-danger"
            title="点击查看所有已逾期明细"
            onClick={() => jumpToOrders({label: '已逾期（U 列排期早于今日）', preset: {kind: 'health', bucket: 'late'}})}
          >
            <span className="pmc-dash-kpi-label">已逾期</span>
            <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.late))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.late.length)} 条 · U 列排期早于今日</span>
          </button>
          <button
            type="button"
            className="pmc-dash-kpi is-safe"
            title="点击查看 7 天内到期（安全期内）明细"
            onClick={() => jumpToOrders({label: `7 天内到期（${todayStr} ~ ${soonCutoff}）`, preset: {kind: 'health', bucket: 'soon'}})}
          >
            <span className="pmc-dash-kpi-label">7 天内到期</span>
            <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.soon))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.soon.length)} 条 · 安全期内（{todayStr} ~ {soonCutoff}）</span>
          </button>
          <button
            type="button"
            className="pmc-dash-kpi is-brand"
            title="点击查看待填排期明细"
            onClick={() => jumpToOrders({label: '待填排期（U 列尚未填日期）', preset: {kind: 'health', bucket: 'unscheduled'}})}
          >
            <span className="pmc-dash-kpi-label">待填排期</span>
            <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.unscheduled))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.unscheduled.length)} 条 · U 列尚未填日期</span>
          </button>
          <button
            type="button"
            className="pmc-dash-kpi is-warn"
            title="点击查看排期晚于客原交期的明细"
            onClick={() => jumpToOrders({label: '晚于客原交期（U 排期晚于 T 客原交期）', preset: {kind: 'delayed'}})}
          >
            <span className="pmc-dash-kpi-label">晚于客原交期</span>
            <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.delayed))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.delayed.length)} 条 · U 排期晚于 T 客原交期</span>
          </button>
          <button
            type="button"
            className="pmc-dash-kpi"
            title="点击查看齐料待补明细"
            onClick={() => jumpToOrders({label: '齐料待补（配件/板料/配套未齐）', preset: {kind: 'missingKit'}})}
          >
            <span className="pmc-dash-kpi-label">齐料待补</span>
            <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.missingKit))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.missingKit.length)} 条 · 配件/板料/配套未齐</span>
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
                  title={`点击查看交期月「${m.label}」的 ${m.rows} 条明细（合计 ${fmt(m.total)} ${unit}）`}
                  onClick={() =>
                    m.label === '未填'
                      ? jumpToOrders({label: '交期月（V 列）：未填', preset: {kind: 'monthUnfilled'}})
                      : jumpToOrders({label: `交期月（V 列）：${m.label}`, columnFilters: {V: m.label}})
                  }
                >
                  <span className="pmc-dash-bar-val">{fmt(m.total)}</span>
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
            <span><i className="seg-ok" />正常在制</span>
            <span><i className="seg-soon" />7天内到期（安全期）</span>
            <span><i className="seg-late" />已逾期</span>
          </div>
        </>
      ) : (
        <p className="pmc-dash-empty">当前范围暂无在制排期数据</p>
      );
    }

    if (id === 'health') {
      return (
        <div className="pmc-dash-donut-wrap">
          <div className="pmc-dash-donut-box">
            <svg viewBox="0 0 156 156" width="150" height="150" role="img" aria-label="交期健康占比">
              {(() => {
                let offset = 0;
                return healthBuckets.map(h => {
                  const len = (h.value / healthTotal) * donutCirc;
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
                      onClick={() => jumpToOrders({label: `交期健康：${h.label}`, preset: {kind: 'health', bucket: h.key}})}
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
              <strong>{fmt(sumMetric(enriched))}</strong>
              <small>{unit}</small>
            </div>
          </div>
          <div className="pmc-dash-donut-list">
            {healthBuckets.map(h => {
              const pct = ((h.value / healthTotal) * 100).toFixed(1);
              return (
                <button
                  key={h.key}
                  type="button"
                  className="pmc-dash-donut-item"
                  title={`点击查看「${h.label}」对应明细`}
                  onClick={() => jumpToOrders({label: `交期健康：${h.label}`, preset: {kind: 'health', bucket: h.key}})}
                >
                  <span className="pmc-dash-donut-left"><i style={{background: h.color}} />{h.label}</span>
                  <span className="pmc-dash-donut-right">{fmt(h.value)} {unit}<em>{pct}%</em></span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (id === 'stage') {
      return renderRankList(stageRank, label => jumpToOrders({label: `当前工序：${label}`, stage: label}));
    }
    if (id === 'owner') {
      return renderRankList(ownerRank, label => jumpToOrders({label: `跟单员：${label}`, owner: label}));
    }
    if (id === 'customer') {
      return renderRankList(customerRank, label => jumpToOrders({label: `客户：${label}`, preset: {kind: 'customer', customer: label}}), true);
    }
    if (id === 'productType') {
      return renderRankList(productTypeRank, label => jumpToOrders({label: `产品类型：${label}`, columnFilters: {productType: label}}));
    }

    if (id === 'kit') {
      return (
        <div className="pmc-dash-kits">
          {kitStats.map(k => (
            <button
              key={k.col}
              type="button"
              className="pmc-dash-kit"
              title={`点击查看「${k.label}」待补的 ${fmt(k.missingCount)} 条明细`}
              onClick={() => jumpToOrders({label: `${k.label} · 待补明细`, preset: {kind: 'missingCol', col: k.col}})}
            >
              <div className="pmc-dash-kit-top">
                <span>{k.label}</span>
                <strong>{k.pct}%<small>已填 {fmt(k.readyCount)} · 待补 {fmt(k.missingCount)}</small></strong>
              </div>
              <div className="pmc-dash-hbar-track"><span className="seg-ok" style={{width: `${k.pct}%`}} /></div>
            </button>
          ))}
        </div>
      );
    }

    // orderWall (whole unified block)
    return (
      <>
        <div className="pmc-dash-wall-controls" style={{marginBottom: 4}}>
          <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
            {([['all', '全部'], ['severe', '严重逾期 (≥30天)'], ['warn', '一般逾期 (1~29天)'], ['soon', '7天内安全期']] as Array<['all' | OrderCardTier, string]>).map(([k, lbl]) => (
              <button key={k} type="button" className={cardTier === k ? 'is-active' : ''} onClick={() => {setCardTier(k); setShowAllCards(false);}}>{lbl}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="卡片排序">
            <button type="button" className={cardSort === 'days' ? 'is-active' : ''} onClick={() => setCardSort('days')}>按超期天数</button>
            <button type="button" className={cardSort === 'balance' ? 'is-active' : ''} onClick={() => setCardSort('balance')}>按总欠数</button>
          </div>
          <span className="pmc-dash-asof">按订单号合并 · 共 {fmt(visibleCards.total)} 个订单 · 点击卡片跳转该订单明细</span>
        </div>
        {visibleCards.items.length ? (
          <>
            <div className="pmc-dash-card-wall">
              {visibleCards.items.map(c => (
                <button
                  key={c.orderNo}
                  type="button"
                  className={`pmc-ocard tier-${c.tier}`}
                  title={`点击跳转查看订单 ${c.orderNo} 的全部 ${c.lines} 条 PMC 明细`}
                  onClick={() => jumpToOrders({label: `订单号：${c.orderNo}`, q: c.orderNo, preset: {kind: 'orderNo', orderNo: c.orderNo}})}
                >
                  <div className="pmc-ocard-top">
                    <span className="pmc-ocard-k">订单号</span>
                    <span className="pmc-ocard-badge">{c.lines} 条明细</span>
                  </div>
                  <div className="pmc-ocard-no">{c.orderNo}</div>
                  <div className="pmc-ocard-kv"><span>客户/跟单</span><b>{c.customer} · {c.owner}</b></div>
                  <div className="pmc-ocard-kv"><span>款号</span><b title={c.drawings}>{c.drawings}</b></div>
                  <div className="pmc-ocard-kv"><span>色号</span><b title={c.colors}>{c.colors}</b></div>
                  <div className="pmc-ocard-kv"><span>总欠数</span><b className={c.tier !== 'soon' ? 'is-qty-late' : ''}>{fmt(c.totalBal)} / {fmt(c.totalQty)}</b></div>
                  <div className="pmc-ocard-days">
                    {c.urgencyDays > 0 ? <>最长逾期 {c.urgencyDays}<small>天</small></> : <>安全期内 · 剩 {Math.abs(c.urgencyDays)}<small>天</small></>}
                    {c.lateLines > 0 && <span className="pmc-ocard-sub">{c.lateLines} / {c.lines} 条已逾期</span>}
                  </div>
                </button>
              ))}
            </div>
            {visibleCards.total > 24 && (
              <div className="pmc-dash-wall-more">
                <Button size="sm" variant="outline" onClick={() => setShowAllCards(v => !v)}>
                  {showAllCards ? '收起至前 24 个订单' : `展开全部 ${fmt(visibleCards.total)} 个预警订单`}
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="pmc-dash-empty">当前筛选条件下暂无逾期或 7 天内到期订单</p>
        )}
      </>
    );
  }

  return (
    <div className="pmc-dash">
      {/* Top control bar */}
      <section className="pmc-dash-bar">
        <div className="pmc-dash-bar-left">
          <div className="pmc-dash-seg" role="group" aria-label="生产范围">
            {([['internal', '厂内自制'], ['external', '成品外发'], ['all', '全部在制']] as Array<[ScopeMode, string]>).map(([k, label]) => (
              <button key={k} type="button" className={scope === k ? 'is-active' : ''} onClick={() => setScope(k)}>{label}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="交期时间范围">
            {([['3m', '近3个月'], ['6m', '近6个月'], ['1y', '近一年'], ['all', '全部时间']] as Array<[PmcTimeRange, string]>).map(([k, label]) => (
              <button key={k} type="button" className={timeRange === k ? 'is-active' : ''} onClick={() => {setTimeRange(k); setShowAllCards(false);}}>{label}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="统计口径">
            {([['rows', '按明细条数'], ['balance', '按欠数副数'], ['quantity', '按订单副数']] as Array<[MetricMode, string]>).map(([k, label]) => (
              <button key={k} type="button" className={metric === k ? 'is-active' : ''} onClick={() => setMetric(k)}>{label}</button>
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
                  {hiddenCount > 0 && <button type="button" onClick={() => updateLayout(prev => prev.map(w => ({...w, hidden: false})))}>全部显示</button>}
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
                <small className="excel-filter-hint">拖动模块左上角 ⋮⋮ 可换位；拖动右侧或右下角可自由调整大小，个人布局自动记忆。</small>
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
          <span className="pmc-dash-asof">拖标题栏或 ⋯ 换位 · 拖边缘改大小 · 数据基准日 {todayStr}</span>
          {onNavigate && (
            <Button size="sm" variant="outline" onClick={() => onNavigate('pmc')}>
              进入 PMC 排期总表 <ArrowUpRight size={14} />
            </Button>
          )}
        </div>
      </section>

      {/* Free 12-column draggable + resizable dashboard grid */}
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
                      <EyeOff size={13} /><span>删除 / 隐藏此看板</span>
                    </button>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </Popover>
            </header>

            <div className="pmc-dash-widget-body" onMouseDown={() => {dragAllowedRef.current = false;}}>{renderWidgetBody(widget.id)}</div>

            {/* Free resize handles: right edge (width), bottom edge (height), bottom-right corner (both) */}
            <span className="pmc-dash-resize-e" title="拖动调整宽度" onMouseDown={e => startResize(widget, 'x', e)} />
            <span className="pmc-dash-resize-s" title="拖动调整高度" onMouseDown={e => startResize(widget, 'y', e)} />
            <span className="pmc-dash-resize-se" title="拖动自由调整宽高" onMouseDown={e => startResize(widget, 'xy', e)} />
          </article>
        ))}
      </div>
    </div>
  );
}
