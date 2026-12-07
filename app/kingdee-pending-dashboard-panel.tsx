'use client';

import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent,type MouseEvent as ReactMouseEvent,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowUpRight,EyeOff,LayoutGrid,MoreHorizontal,RefreshCw,RotateCcw} from 'lucide-react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover,PopoverTrigger} from '@/components/ui/popover';
import {Button} from '@/components/ui/button';
import {dateValue,today} from '@/lib/ledger';
import {
  classifyPendingHealth,
  getPendingSoonCutoff,
  isPendingHealthAlert,
  matchesPendingCloseScope,
  matchesPendingTimeRange,
  setPendingDashboardHandoff,
  type PendingCloseScope,
  type PendingDashboardHandoff,
  type PendingHealthBucket,
  type PendingTimeRange,
} from '@/lib/kingdee-pending-handoff';
import {getBusinessTeamScope} from './business-team-client';
import {request} from './ui';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {Data} from './workspace';

type SourceRow = {sourceRow: number; values: (string | number | boolean | null)[]; displayValues: string[]; rowType: 'data' | 'summary' | 'blank'};
type Metadata = {filename: string; sourceAsOf: string; importedAt: string; rowCount: number; orderCount: number; supplierCount: number};
type Snapshot = {id: string; headers: string[]; rows: SourceRow[]; metadata: Metadata};
type SourceData = {snapshot: Snapshot | null};

type MetricMode = 'rows' | 'orders';
type CardTier = 'severe' | 'warn' | 'soon';
type WidgetId = 'kpis' | 'month' | 'health' | 'supplier' | 'buyer' | 'inStatus' | 'unit' | 'poWall';

type WidgetLayout = {
  id: WidgetId;
  span: number;
  height?: number;
  hidden?: boolean;
};

type EnrichedPending = {
  sourceRow: number;
  po: string;
  supplier: string;
  buyer: string;
  itemName: string;
  itemCode: string;
  spec: string;
  unit: string;
  qty: string;
  dueIso: string;
  month: string;
  inStatus: string;
  closeStatus: string;
  rowCloseStatus: string;
  health: PendingHealthBucket;
  overdueDays: number; // >0 overdue, <=0 remaining days (0..-7 for soon)
};

type PoCard = {
  po: string;
  supplier: string;
  buyer: string;
  lines: number;
  lateLines: number;
  items: string;
  inSummary: string;
  urgencyDays: number;
  tier: CardTier;
};

const WIDGET_LABELS: Record<WidgetId, string> = {
  kpis: '核心健康指标 KPI',
  month: '预计交货月负荷分布',
  health: '交期健康占比',
  supplier: '供应商未上货 Top 10',
  buyer: '采购员负荷与逾期',
  inStatus: '入库进度结构',
  unit: '计量单位分布 Top 8',
  poWall: '在途订单交期分级',
};

const DEFAULT_LAYOUT: WidgetLayout[] = [
  {id: 'kpis', span: 12},
  {id: 'month', span: 7},
  {id: 'health', span: 5},
  {id: 'supplier', span: 6},
  {id: 'buyer', span: 6},
  {id: 'inStatus', span: 6},
  {id: 'unit', span: 6},
  {id: 'poWall', span: 12},
];

const LAYOUT_STORAGE_PREFIX = 'doon:pending-dashboard-layout:v1:';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COMPLETE_COLOR = 'var(--success-fg)';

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

function fmt(n: number): string {
  return n.toLocaleString('zh-CN');
}

function diffDays(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86400000);
}

function countMetric(list: EnrichedPending[], mode: MetricMode): number {
  if (mode === 'rows') return list.length;
  const set = new Set<string>();
  for (const x of list) set.add(x.po || `row:${x.sourceRow}`);
  return set.size;
}

export function KingdeePendingDashboardPanel({
  data,
  onNavigate,
  onDirtyChange,
}: {
  data: Data;
  onNavigate: WorkspaceNavigate;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const storageKey = `${LAYOUT_STORAGE_PREFIX}${data.me.id}`;
  const teamScope = getBusinessTeamScope();
  const query = useQuery<SourceData>({
    queryKey: ['kingdee-pending', '', teamScope],
    queryFn: () => request('kingdee-pending-data'),
  });

  const [closeScope, setCloseScope] = useState<PendingCloseScope>('open');
  const [timeRange, setTimeRange] = useState<PendingTimeRange>('1y');
  const [metric, setMetric] = useState<MetricMode>('rows');
  const [cardTier, setCardTier] = useState<'all' | CardTier>('all');
  const [wallMode, setWallMode] = useState<'line' | 'po'>('line');
  const [wallBuyer, setWallBuyer] = useState('');
  const [wallSupplier, setWallSupplier] = useState('');
  const [wallItem, setWallItem] = useState('');
  const [showAllSuppliers, setShowAllSuppliers] = useState(false);
  const [showAllItems, setShowAllItems] = useState(false);
  const [showAllCards, setShowAllCards] = useState(false);

  const [layout, setLayout] = useState<WidgetLayout[]>(() => loadLayout(storageKey));
  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);
  const [resizingId, setResizingId] = useState<WidgetId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragAllowedRef = useRef(false);

  useEffect(() => {
    onDirtyChange(false);
    return () => onDirtyChange(false);
  }, [onDirtyChange]);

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

  const jumpToTable = useCallback(
    (handoff: Omit<PendingDashboardHandoff, 'createdAt'>) => {
      setPendingDashboardHandoff({closeScope, timeRange, ...handoff});
      onNavigate('supplier-pending');
    },
    [closeScope, timeRange, onNavigate],
  );

  const todayStr = useMemo(() => today(), []);
  const soonCutoff = useMemo(() => getPendingSoonCutoff(todayStr), [todayStr]);
  const snapshot = query.data?.snapshot;

  const enriched = useMemo<EnrichedPending[]>(() => {
    if (!snapshot) return [];
    const headers = snapshot.headers || [];
    const idx = (name: string) => headers.indexOf(name);
    const iPo = idx('单据编号');
    const iSup = idx('供应商');
    const iBuyer = idx('业务员');
    const iName = idx('商品名称');
    const iCode = idx('商品编码');
    const iSpec = idx('商品规格');
    const iUnit = idx('单位');
    const iQty = idx('数量');
    const iReceivedQty = idx('已入库数量');
    const iAuxUnit = idx('辅助单位');
    const iAuxQty = idx('辅助数量');
    const iReceivedAuxQty = idx('已入库辅助数量');
    const iReceivedAuxUnit = idx('已入库辅助单位');
    const iDue = idx('预计交货日期');
    const iIn = idx('行入库状态');
    const iClose = idx('关闭状态');
    const iRowClose = idx('行关闭状态');

    const get = (row: SourceRow, i: number) => (i >= 0 ? String(row.displayValues[i] ?? '').trim() : '');
    const list: EnrichedPending[] = [];

    for (const row of snapshot.rows) {
      if (row.rowType !== 'data') continue;
      const closeStatus = get(row, iClose);
      const rowCloseStatus = get(row, iRowClose);
      if (!matchesPendingCloseScope(closeStatus, rowCloseStatus, closeScope)) continue;

      const rawDue = get(row, iDue);
      const dueIso = dateValue(rawDue) || (iDue >= 0 ? dateValue(row.values[iDue]) : '');
      if (!matchesPendingTimeRange(dueIso, timeRange, todayStr)) continue;
      const inStatus = get(row, iIn) || '未标注';
      const itemCode = get(row, iCode);
      const health = classifyPendingHealth(dueIso, todayStr, {
        inStatus,
        itemCode,
        orderedQuantity: row.values[iQty],
        receivedQuantity: row.values[iReceivedQty],
        orderedAuxQuantity: row.values[iAuxQty],
        receivedAuxQuantity: row.values[iReceivedAuxQty],
        auxiliaryUnit: get(row, iAuxUnit),
        receivedAuxUnit: iReceivedAuxUnit >= 0 ? get(row, iReceivedAuxUnit) : undefined,
      });
      const overdueDays = health !== 'complete' && ISO_DATE_RE.test(dueIso) ? diffDays(dueIso, todayStr) : 0;

      list.push({
        sourceRow: row.sourceRow,
        po: get(row, iPo) || '未标注单号',
        supplier: get(row, iSup) || '未标注供应商',
        buyer: get(row, iBuyer) || '未分配',
        itemName: get(row, iName) || get(row, iCode) || '未标注物料',
        itemCode,
        spec: get(row, iSpec),
        unit: get(row, iUnit) || '未填',
        qty: get(row, iQty),
        dueIso,
        month: ISO_DATE_RE.test(dueIso) ? dueIso.slice(0, 7) : '未填',
        inStatus,
        closeStatus,
        rowCloseStatus,
        health,
        overdueDays,
      });
    }
    return list;
  }, [snapshot, closeScope, timeRange, todayStr]);

  const kpiStats = useMemo(() => {
    const incomplete = enriched.filter(x => x.health !== 'complete');
    const complete = enriched.filter(x => x.health === 'complete');
    const severe = enriched.filter(x => x.health === 'severe');
    const warn = enriched.filter(x => x.health === 'warn');
    const soon = enriched.filter(x => x.health === 'soon');
    const unreceived = incomplete.filter(x => x.inStatus === '未入库');
    const partial = incomplete.filter(x => x.inStatus === '部分入库');
    const uniqueSuppliers = new Set(incomplete.map(x => x.supplier)).size;
    const uniquePOs = new Set(incomplete.map(x => x.po)).size;
    return {incomplete, complete, severe, warn, soon, unreceived, partial, uniqueSuppliers, uniquePOs};
  }, [enriched]);

  // Month buckets: keep latest 9 real months + group earlier into "更早历史"
  const {monthBuckets, earlierCutoff} = useMemo(() => {
    const realMonths = [...new Set(enriched.map(x => x.month).filter(m => m !== '未填'))].sort();
    const keepCount = 9;
    const cutoff = realMonths.length > keepCount ? realMonths[realMonths.length - keepCount] : '';
    const map = new Map<string, {label: string; completeList: EnrichedPending[]; okList: EnrichedPending[]; soonList: EnrichedPending[]; lateList: EnrichedPending[]; all: EnrichedPending[]}>();

    for (const x of enriched) {
      const bucket = x.month !== '未填' && cutoff && x.month < cutoff ? '更早历史' : x.month;
      let b = map.get(bucket);
      if (!b) {
        b = {label: bucket, completeList: [], okList: [], soonList: [], lateList: [], all: []};
        map.set(bucket, b);
      }
      b.all.push(x);
      if (x.health === 'severe' || x.health === 'warn') b.lateList.push(x);
      else if (x.health === 'soon') b.soonList.push(x);
      else if (x.health === 'complete') b.completeList.push(x);
      else b.okList.push(x);
    }

    const keys = [...map.keys()].sort((a, b) => {
      if (a === '更早历史') return -1;
      if (b === '更早历史') return 1;
      if (a === '未填') return 1;
      if (b === '未填') return -1;
      return a.localeCompare(b);
    });

    return {
      earlierCutoff: cutoff,
      monthBuckets: keys.map(k => {
        const b = map.get(k)!;
        const ok = countMetric(b.okList, metric);
        const soon = countMetric(b.soonList, metric);
        const late = countMetric(b.lateList, metric);
        const complete = countMetric(b.completeList, metric);
        return {label: b.label, total: countMetric(b.all, metric), ok, soon, late, complete, rows: b.all.length};
      }),
    };
  }, [enriched, metric]);

  const healthBuckets = useMemo(() => {
    const defs: Array<{key: PendingHealthBucket; label: string; color: string}> = [
      {key: 'complete', label: '上货完成', color: COMPLETE_COLOR},
      {key: 'normal', label: '正常在期', color: 'var(--pmc-chart-main)'},
      {key: 'soon', label: '7天内到期（安全期）', color: 'var(--pmc-chart-safe)'},
      {key: 'warn', label: '一般逾期 (1~29天)', color: 'var(--pmc-chart-warn)'},
      {key: 'severe', label: '严重逾期 (≥30天)', color: 'var(--pmc-chart-late)'},
      {key: 'noDate', label: '未填交期', color: 'var(--pmc-chart-muted)'},
    ];
    return defs
      .map(d => {
        const matched = enriched.filter(x => x.health === d.key);
        return {...d, value: countMetric(matched, metric), rows: matched.length};
      })
      .filter(d => d.rows > 0);
  }, [enriched, metric]);

  function buildRank(rows: EnrichedPending[], pick: (x: EnrichedPending) => string, limit: number) {
    const map = new Map<string, {label: string; all: EnrichedPending[]; late: EnrichedPending[]}>();
    for (const x of rows) {
      const k = pick(x);
      let b = map.get(k);
      if (!b) {
        b = {label: k, all: [], late: []};
        map.set(k, b);
      }
      b.all.push(x);
      if (x.health === 'severe' || x.health === 'warn') b.late.push(x);
    }
    return [...map.values()]
      .map(b => ({label: b.label, total: countMetric(b.all, metric), late: countMetric(b.late, metric)}))
      .sort((a, b) => b.total - a.total)
      .slice(0, limit);
  }

  const supplierRank = useMemo(() => buildRank(kpiStats.incomplete, x => x.supplier, 10), [kpiStats.incomplete, metric]);
  const buyerRank = useMemo(() => buildRank(enriched, x => x.buyer, 8), [enriched, metric]);
  const inStatusRank = useMemo(() => buildRank(enriched, x => x.health === 'complete' ? '上货完成' : x.inStatus, 6), [enriched, metric]);
  const unitRank = useMemo(() => buildRank(enriched, x => x.unit, 8), [enriched, metric]);

  // Alert pool (severe + warn + soon, sorted most urgent first)
  const alertLines = useMemo(() => {
    return enriched
      .filter(x => isPendingHealthAlert(x.health))
      .filter(x => cardTier === 'all' || x.health === cardTier)
      .sort((a, b) => b.overdueDays - a.overdueDays || a.po.localeCompare(b.po));
  }, [enriched, cardTier]);

  const wallBuyerPills = useMemo(() => {
    const map = new Map<string, number>();
    for (const x of alertLines) map.set(x.buyer, (map.get(x.buyer) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [alertLines]);

  const linesAfterBuyer = useMemo(
    () => (wallBuyer ? alertLines.filter(x => x.buyer === wallBuyer) : alertLines),
    [alertLines, wallBuyer],
  );

  const wallSupplierPills = useMemo(() => {
    const map = new Map<string, number>();
    for (const x of linesAfterBuyer) map.set(x.supplier, (map.get(x.supplier) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [linesAfterBuyer]);

  const linesAfterSupplier = useMemo(
    () => (wallSupplier ? linesAfterBuyer.filter(x => x.supplier === wallSupplier) : linesAfterBuyer),
    [linesAfterBuyer, wallSupplier],
  );

  const wallItemPills = useMemo(() => {
    const map = new Map<string, number>();
    for (const x of linesAfterSupplier) map.set(x.itemName, (map.get(x.itemName) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [linesAfterSupplier]);

  const wallFilteredLines = useMemo(
    () => (wallItem ? linesAfterSupplier.filter(x => x.itemName === wallItem) : linesAfterSupplier),
    [linesAfterSupplier, wallItem],
  );

  // Merged PO alert cards (from wallFilteredLines)
  const poCards = useMemo<PoCard[]>(() => {
    const map = new Map<string, EnrichedPending[]>();
    for (const x of wallFilteredLines) {
      let arr = map.get(x.po);
      if (!arr) {
        arr = [];
        map.set(x.po, arr);
      }
      arr.push(x);
    }
    const cards: PoCard[] = [];
    for (const [po, items] of map.entries()) {
      let maxDays = -9999;
      let lateLines = 0;
      const itemNames = new Set<string>();
      const statuses = new Set<string>();
      for (const it of items) {
        if (it.health === 'severe' || it.health === 'warn') lateLines++;
        if (it.overdueDays > maxDays) maxDays = it.overdueDays;
        if (it.itemName) itemNames.add(it.itemName);
        if (it.inStatus) statuses.add(it.inStatus);
      }
      const tier: CardTier = maxDays >= 30 ? 'severe' : maxDays > 0 ? 'warn' : 'soon';
      const namesArr = [...itemNames];
      cards.push({
        po,
        supplier: items[0].supplier,
        buyer: items[0].buyer,
        lines: items.length,
        lateLines,
        items: namesArr.length > 2 ? `${namesArr.slice(0, 2).join(' / ')} 等${namesArr.length}项` : namesArr.join(' / '),
        inSummary: [...statuses].join(' · '),
        urgencyDays: maxDays,
        tier,
      });
    }
    return cards.sort((a, b) => b.urgencyDays - a.urgencyDays || b.lines - a.lines);
  }, [wallFilteredLines]);

  const visibleWallLines = useMemo(
    () => ({total: wallFilteredLines.length, items: showAllCards ? wallFilteredLines : wallFilteredLines.slice(0, 30)}),
    [wallFilteredLines, showAllCards],
  );
  const visibleCards = useMemo(
    () => ({total: poCards.length, items: showAllCards ? poCards : poCards.slice(0, 24)}),
    [poCards, showAllCards],
  );
  const hasWallFilter = Boolean(wallBuyer || wallSupplier || wallItem || cardTier !== 'all');
  const resetWallFilters = () => {
    setCardTier('all');
    setWallBuyer('');
    setWallSupplier('');
    setWallItem('');
    setShowAllCards(false);
  };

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
            ? {...w, span: mode === 'y' ? w.span : latestSpan, height: mode === 'x' ? w.height : latestHeight}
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

  const unit = metric === 'rows' ? '条' : '单';
  const monthMax = Math.max(...monthBuckets.map(m => m.total), 1);
  const healthTotal = healthBuckets.reduce((s, h) => s + h.value, 0) || 1;
  const donutRadius = 58;
  const donutCirc = 2 * Math.PI * donutRadius;
  const hiddenCount = layout.filter(w => w.hidden).length;
  const customized = !isDefaultLayout(layout);

  function renderRankList(rank: Array<{label: string; total: number; late: number}>, onSelect: (label: string) => void, stacked = false) {
    const max = Math.max(...rank.map(x => x.total), 1);
    return (
      <div className={`pmc-dash-hbars${stacked ? ' is-stacked' : ''}`}>
        {rank.map(item => {
          const okW = (Math.max(0, item.total - item.late) / max) * 100;
          const lateW = (item.late / max) * 100;
          return (
            <button
              key={item.label}
              type="button"
              className="pmc-dash-hbar"
              title={`点击查看「${item.label}」对应的 ${fmt(item.total)} ${unit}采购明细`}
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
        <div className="pmc-dash-kpis" style={{gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))'}}>
          <button type="button" className="pmc-dash-kpi" title="点击查看尚未上货完成明细" onClick={() => jumpToTable({label: '尚未上货完成明细', preset: {kind: 'incomplete'}})}>
            <span className="pmc-dash-kpi-label">未上货总计</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.incomplete, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.uniquePOs)} 张采购单 · {fmt(kpiStats.uniqueSuppliers)} 家供应商</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-safe" title="点击查看上货完成明细" onClick={() => jumpToTable({label: '上货完成', preset: {kind: 'health', bucket: 'complete'}})}>
            <span className="pmc-dash-kpi-label">上货完成</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.complete, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.complete.length)} 条明细</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-danger" title="点击查看严重逾期明细" onClick={() => jumpToTable({label: '严重逾期（≥30天）', preset: {kind: 'health', bucket: 'severe'}})}>
            <span className="pmc-dash-kpi-label">严重逾期 (≥30天)</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.severe, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.severe.length)} 条 · 预计交期已超 30 天</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-warn" title="点击查看一般逾期明细" onClick={() => jumpToTable({label: '一般逾期（1~29天）', preset: {kind: 'health', bucket: 'warn'}})}>
            <span className="pmc-dash-kpi-label">一般逾期 (1~29天)</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.warn, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.warn.length)} 条 · 近期已过预计交期</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-safe" title="点击查看 7 天内到期明细" onClick={() => jumpToTable({label: `7 天内到期（${todayStr} ~ ${soonCutoff}）`, preset: {kind: 'health', bucket: 'soon'}})}>
            <span className="pmc-dash-kpi-label">7 天内到期</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.soon, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.soon.length)} 条 · 安全期内（{todayStr} ~ {soonCutoff}）</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-brand" title="点击查看完全未入库明细" onClick={() => jumpToTable({label: '行入库状态：未入库', preset: {kind: 'inStatus', status: '未入库', incompleteOnly: true}})}>
            <span className="pmc-dash-kpi-label">完全未入库</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.unreceived, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.unreceived.length)} 条 · 尚未有任何到货记录</span>
          </button>
          <button type="button" className="pmc-dash-kpi" title="点击查看部分入库待补尾明细" onClick={() => jumpToTable({label: '部分入库待补尾', preset: {kind: 'inStatus', status: '部分入库', incompleteOnly: true}})}>
            <span className="pmc-dash-kpi-label">部分入库待补尾</span>
            <strong className="pmc-dash-kpi-val">{fmt(countMetric(kpiStats.partial, metric))}<small>{unit}</small></strong>
            <span className="pmc-dash-kpi-sub">{fmt(kpiStats.partial.length)} 条 · 已到部分，待追尾数</span>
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
              const sum = Math.max(1, m.ok + m.soon + m.late + m.complete);
              const share = (count: number) => `${count / sum * 100}%`;
              return (
                <button
                  key={m.label}
                  type="button"
                  className="pmc-dash-bar-col"
                  title={`点击查看预计交货月「${m.label}」的 ${m.rows} 条明细`}
                  onClick={() => jumpToTable({label: `预计交货月：${m.label}`, preset: {kind: 'month', month: m.label, earlierCutoff}})}
                >
                  <span className="pmc-dash-bar-val">{fmt(m.total)}</span>
                  <span className="pmc-dash-bar-stack" style={{height: h}}>
                    <span style={{height: share(m.complete), background: COMPLETE_COLOR}} />
                    <span className="seg-ok" style={{height: share(m.ok)}} />
                    <span className="seg-soon" style={{height: share(m.soon)}} />
                    <span className="seg-late" style={{height: share(m.late)}} />
                  </span>
                  <span className="pmc-dash-bar-lbl">{m.label.replace(/^20/, '')}</span>
                </button>
              );
            })}
          </div>
          <div className="pmc-dash-legend">
            <span><i style={{background: COMPLETE_COLOR}} />上货完成</span>
            <span><i className="seg-ok" />正常在期</span>
            <span><i className="seg-soon" />7天内到期（安全期）</span>
            <span><i className="seg-late" />已逾期</span>
          </div>
        </>
      ) : (
        <p className="pmc-dash-empty">当前范围暂无采购未上货数据</p>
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
                      onClick={() => jumpToTable({label: `交期健康：${h.label}`, preset: {kind: 'health', bucket: h.key}})}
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
              <strong>{fmt(countMetric(enriched, metric))}</strong>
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
                  onClick={() => jumpToTable({label: `交期健康：${h.label}`, preset: {kind: 'health', bucket: h.key}})}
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

    if (id === 'supplier') {
      return renderRankList(supplierRank, label => jumpToTable({label: `供应商：${label} · 未上货`, supplier: label, preset: {kind: 'incomplete'}}), true);
    }
    if (id === 'buyer') {
      return renderRankList(buyerRank, label => jumpToTable({label: `采购员：${label}`, buyer: label}));
    }
    if (id === 'inStatus') {
      return renderRankList(inStatusRank, label => jumpToTable(label === '上货完成'
        ? {label, preset: {kind: 'health', bucket: 'complete'}}
        : {label: `行入库状态：${label}`, preset: {kind: 'inStatus', status: label, incompleteOnly: true}}));
    }
    if (id === 'unit') {
      return renderRankList(unitRank, label => jumpToTable({label: `计量单位：${label}`, preset: {kind: 'unit', unit: label}}));
    }

    // poWall: 在途订单交期分级（供应商 + 品名胶囊联动 + 交期分级卡片墙）
    const shownSuppliers = showAllSuppliers ? wallSupplierPills : wallSupplierPills.slice(0, 18);
    const shownItems = showAllItems ? wallItemPills : wallItemPills.slice(0, 20);
    const tierBadgeText = (t: CardTier) => (t === 'severe' ? '严重超期' : t === 'warn' ? '一般超期' : '7天安全期');

    return (
      <div className="pmc-wall-board">
        <div className="pmc-dash-wall-controls">
          <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
            {([['all', '全部'], ['severe', '严重超期 (≥30天)'], ['warn', '一般超期 (1~29天)'], ['soon', '7天内安全期']] as Array<['all' | CardTier, string]>).map(([k, lbl]) => (
              <button key={k} type="button" className={cardTier === k ? 'is-active' : ''} onClick={() => {setCardTier(k); setWallBuyer(''); setWallSupplier(''); setWallItem(''); setShowAllCards(false);}}>{lbl}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="展示粒度">
            <button type="button" className={wallMode === 'line' ? 'is-active' : ''} onClick={() => {setWallMode('line'); setShowAllCards(false);}}>按明细行</button>
            <button type="button" className={wallMode === 'po' ? 'is-active' : ''} onClick={() => {setWallMode('po'); setShowAllCards(false);}}>按采购单合并</button>
          </div>
          <span className="pmc-dash-asof">
            共 <b>{fmt(wallMode === 'line' ? visibleWallLines.total : visibleCards.total)}</b> {wallMode === 'line' ? '行' : '张采购单'} · 最紧急在前 · 点击卡片直达明细
          </span>
          {hasWallFilter && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const parts = [
                    cardTier !== 'all' ? tierBadgeText(cardTier) : '',
                    wallBuyer ? `跟单员：${wallBuyer}` : '',
                    wallSupplier ? `供应商：${wallSupplier}` : '',
                    wallItem ? `品名：${wallItem}` : '',
                  ].filter(Boolean);
                  jumpToTable({
                    label: parts.join(' · ') || '在途交期分级筛选',
                    buyer: wallBuyer || undefined,
                    supplier: wallSupplier || undefined,
                    itemName: wallItem || undefined,
                    preset: cardTier !== 'all' ? {kind: 'health', bucket: cardTier} : {kind: 'alert'},
                  });
                }}
              >
                去总表查看这 {fmt(visibleWallLines.total)} 行 <ArrowUpRight size={13} />
              </Button>
              <Button size="sm" variant="outline" onClick={resetWallFilters}>
                <RotateCcw size={12} />重置筛选
              </Button>
            </>
          )}
        </div>

        {/* Three-row clickable pill cloud: 跟单员 + 供应商 + 品名 */}
        <div className="pmc-wall-facets">
          <div className="pmc-wall-facet-row">
            <span className="pmc-wall-facet-label">跟单员</span>
            <div className="pmc-wall-pills">
              <button
                type="button"
                className={`pmc-wall-pill${!wallBuyer ? ' is-active' : ''}`}
                onClick={() => {setWallBuyer(''); setWallSupplier(''); setWallItem(''); setShowAllCards(false);}}
              >
                全部<em>{fmt(alertLines.length)}</em>
              </button>
              {wallBuyerPills.map(([buyer, cnt]) => (
                <button
                  key={buyer}
                  type="button"
                  className={`pmc-wall-pill${wallBuyer === buyer ? ' is-active' : ''}`}
                  title={`${buyer}（${cnt} 行）`}
                  onClick={() => {setWallBuyer(wallBuyer === buyer ? '' : buyer); setWallSupplier(''); setWallItem(''); setShowAllCards(false);}}
                >
                  <span>{buyer}</span><em>{fmt(cnt)}</em>
                </button>
              ))}
            </div>
          </div>

          <div className="pmc-wall-facet-row">
            <span className="pmc-wall-facet-label">供应商</span>
            <div className="pmc-wall-pills">
              <button
                type="button"
                className={`pmc-wall-pill${!wallSupplier ? ' is-active' : ''}`}
                onClick={() => {setWallSupplier(''); setWallItem(''); setShowAllCards(false);}}
              >
                全部<em>{fmt(linesAfterBuyer.length)}</em>
              </button>
              {shownSuppliers.map(([sup, cnt]) => (
                <button
                  key={sup}
                  type="button"
                  className={`pmc-wall-pill${wallSupplier === sup ? ' is-active' : ''}`}
                  title={`${sup}（${cnt} 行）`}
                  onClick={() => {setWallSupplier(wallSupplier === sup ? '' : sup); setWallItem(''); setShowAllCards(false);}}
                >
                  <span>{sup}</span><em>{fmt(cnt)}</em>
                </button>
              ))}
              {wallSupplierPills.length > 18 && (
                <button type="button" className="pmc-wall-pill is-more" onClick={() => setShowAllSuppliers(v => !v)}>
                  {showAllSuppliers ? '收起' : `展开全部 ${wallSupplierPills.length} 家`}
                </button>
              )}
            </div>
          </div>

          <div className="pmc-wall-facet-row">
            <span className="pmc-wall-facet-label">品名</span>
            <div className="pmc-wall-pills">
              <button
                type="button"
                className={`pmc-wall-pill${!wallItem ? ' is-active' : ''}`}
                onClick={() => {setWallItem(''); setShowAllCards(false);}}
              >
                全部<em>{fmt(linesAfterSupplier.length)}</em>
              </button>
              {shownItems.map(([name, cnt]) => (
                <button
                  key={name}
                  type="button"
                  className={`pmc-wall-pill${wallItem === name ? ' is-active' : ''}`}
                  title={`${name}（${cnt} 行）`}
                  onClick={() => {setWallItem(wallItem === name ? '' : name); setShowAllCards(false);}}
                >
                  <span>{name}</span><em>{fmt(cnt)}</em>
                </button>
              ))}
              {wallItemPills.length > 20 && (
                <button type="button" className="pmc-wall-pill is-more" onClick={() => setShowAllItems(v => !v)}>
                  {showAllItems ? '收起' : `展开全部 ${wallItemPills.length} 种`}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Card wall: per-line (default) or merged PO */}
        {wallMode === 'line' ? (
          visibleWallLines.items.length ? (
            <>
              <div className="pmc-dash-card-wall is-transit">
                {visibleWallLines.items.map(it => {
                  const tier = it.health as CardTier;
                  return (
                    <button
                      key={`${it.po}-${it.sourceRow}`}
                      type="button"
                      className={`pmc-ocard is-line-card tier-${tier}`}
                      title={`点击跳转查看采购单 ${it.po}（${it.supplier} · ${it.itemName}）`}
                      onClick={() => jumpToTable({label: `采购单号：${it.po}`, q: it.po, preset: {kind: 'po', po: it.po}})}
                    >
                      <div className="pmc-ocard-top">
                        <span className="pmc-ocard-po">{it.po}</span>
                        <span className={`pmc-ocard-tier-tag tier-${tier}`}>{tierBadgeText(tier)}</span>
                      </div>
                      <div className="pmc-ocard-supplier" title={it.supplier}>
                        {it.supplier}
                      </div>
                      <div className="pmc-ocard-item" title={it.itemName}>
                        {it.itemName}
                      </div>
                      <div className="pmc-ocard-spec" title={it.spec || it.itemCode || ''}>
                        {it.spec || it.itemCode || '—'} · {it.inStatus}
                      </div>
                      <div className="pmc-ocard-kv-group">
                        <div className="pmc-ocard-kv"><span>跟单员</span><b>{it.buyer}</b></div>
                        <div className="pmc-ocard-kv"><span>数量</span><b>{it.qty || '—'}{it.unit !== '未填' ? ` ${it.unit}` : ''}</b></div>
                        <div className="pmc-ocard-kv"><span>预计交期</span><b>{it.dueIso || '—'}</b></div>
                      </div>
                      <div className="pmc-ocard-days">
                        {it.overdueDays > 0 ? <>-{it.overdueDays}<small>天</small></> : <>剩 {Math.abs(it.overdueDays)}<small>天</small></>}
                      </div>
                    </button>
                  );
                })}
              </div>
              {visibleWallLines.total > 30 && (
                <div className="pmc-dash-wall-more">
                  <Button size="sm" variant="outline" onClick={() => setShowAllCards(v => !v)}>
                    {showAllCards ? '收起至前 30 行' : `展开全部 ${fmt(visibleWallLines.total)} 行在途明细`}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="pmc-dash-empty">当前筛选条件下暂无逾期或 7 天内到期明细</p>
          )
        ) : visibleCards.items.length ? (
          <>
            <div className="pmc-dash-card-wall">
              {visibleCards.items.map(c => (
                <button
                  key={c.po}
                  type="button"
                  className={`pmc-ocard tier-${c.tier}`}
                  title={`点击跳转查看采购单 ${c.po} 的全部 ${c.lines} 条明细`}
                  onClick={() => jumpToTable({label: `采购单号：${c.po}`, q: c.po, preset: {kind: 'po', po: c.po}})}
                >
                  <div className="pmc-ocard-top">
                    <span className="pmc-ocard-k">采购单号</span>
                    <span className="pmc-ocard-badge">{c.lines} 条明细</span>
                  </div>
                  <div className="pmc-ocard-no">{c.po}</div>
                  <div className="pmc-ocard-kv"><span>供应商</span><b title={c.supplier}>{c.supplier}</b></div>
                  <div className="pmc-ocard-kv"><span>采购员</span><b>{c.buyer}</b></div>
                  <div className="pmc-ocard-kv"><span>物料</span><b title={c.items}>{c.items}</b></div>
                  <div className="pmc-ocard-kv"><span>入库状态</span><b>{c.inSummary}</b></div>
                  <div className="pmc-ocard-days">
                    {c.urgencyDays > 0 ? <>-{c.urgencyDays}<small>天</small></> : <>剩 {Math.abs(c.urgencyDays)}<small>天</small></>}
                    {c.lateLines > 0 && <span className="pmc-ocard-sub">{c.lateLines} / {c.lines} 条已逾期</span>}
                  </div>
                </button>
              ))}
            </div>
            {visibleCards.total > 24 && (
              <div className="pmc-dash-wall-more">
                <Button size="sm" variant="outline" onClick={() => setShowAllCards(v => !v)}>
                  {showAllCards ? '收起至前 24 张采购单' : `展开全部 ${fmt(visibleCards.total)} 张预警采购单`}
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="pmc-dash-empty">当前筛选条件下暂无逾期或 7 天内到期采购单</p>
        )}
      </div>
    );
  }

  if (query.isPending && !snapshot) {
    return <div className="workspace-loading-state" role="status" aria-label="正在加载"><span className="workspace-spinner" /></div>;
  }

  return (
    <div className="pmc-dash">
      {query.isError && (
        <div className="error notice" role="alert">
          金蝶采购数据读取失败：{(query.error as Error).message}
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>重试</Button>
        </div>
      )}

      <section className="pmc-dash-bar">
        <div className="pmc-dash-bar-left">
          <div className="pmc-dash-seg" role="group" aria-label="关闭状态范围">
            {([['open', '仅未关闭'], ['closed', '手动关闭'], ['all', '全部明细']] as Array<[PendingCloseScope, string]>).map(([k, label]) => (
              <button key={k} type="button" className={closeScope === k ? 'is-active' : ''} onClick={() => setCloseScope(k)}>{label}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="交期时间范围">
            {([['3m', '近3个月'], ['6m', '近6个月'], ['1y', '近一年'], ['all', '全部时间']] as Array<[PendingTimeRange, string]>).map(([k, label]) => (
              <button key={k} type="button" className={timeRange === k ? 'is-active' : ''} onClick={() => {setTimeRange(k); setWallBuyer(''); setWallSupplier(''); setWallItem(''); setShowAllCards(false);}}>{label}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="统计口径">
            {([['rows', '按明细条数'], ['orders', '按采购单数']] as Array<[MetricMode, string]>).map(([k, label]) => (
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
                <small className="excel-filter-hint">按住标题栏或右上角 ⋯ 可拖动换位；拖动边缘可自由改大小，个人布局自动记忆。</small>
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
          <span className="pmc-dash-asof">数据基准日 {todayStr} · 共 {fmt(enriched.length)} 条</span>
          <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw size={13} />刷新
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigate('supplier-pending')}>
            进入采购未上货总表 <ArrowUpRight size={14} />
          </Button>
        </div>
      </section>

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

            <span className="pmc-dash-resize-e" title="拖动调整宽度" onMouseDown={e => startResize(widget, 'x', e)} />
            <span className="pmc-dash-resize-s" title="拖动调整高度" onMouseDown={e => startResize(widget, 'y', e)} />
            <span className="pmc-dash-resize-se" title="拖动自由调整宽高" onMouseDown={e => startResize(widget, 'xy', e)} />
          </article>
        ))}
      </div>
    </div>
  );
}
