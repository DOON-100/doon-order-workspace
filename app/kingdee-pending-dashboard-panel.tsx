'use client';

import {useCallback,useMemo,useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowUpRight,RefreshCw,RotateCcw} from 'lucide-react';
import {DashboardGrid, Kpi, MonthChart, fmt, useDashboardLayout, dashboardWidgets, HealthChart, rankList} from './dashboard-grid';
import {Button} from '@/components/ui/button';
import {dateValue,today} from '@/lib/ledger';
import {
  classifyPendingHealth, pendingColumns, type SourceData,
  getPendingSoonCutoff,
  isPendingHealthAlert, isPendingOutstanding, isPendingOverdue,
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
import {useDirtyChange} from './use-dirty-change';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {Data} from './workspace';

type MetricMode = 'rows' | 'orders';
type CardTier = 'severe' | 'warn' | 'soon';
type WidgetId = keyof typeof widgets.labels;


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
  health: PendingHealthBucket;
  overdueDays: number;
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

const widgets = dashboardWidgets({
  kpis: ['核心健康指标 KPI', 12],
  month: ['预计交货月负荷分布', 7],
  health: ['交期健康占比', 5],
  supplier: ['供应商未上货 Top 10', 6],
  buyer: ['采购员负荷与逾期', 6],
  inStatus: ['入库进度结构', 6],
  unit: ['计量单位分布 Top 8', 6],
  poWall: ['在途订单交期分级', 12],
});


const LAYOUT_STORAGE_PREFIX = 'doon:pending-dashboard-layout:v1:';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COMPLETE_COLOR = 'var(--success-fg)';

function diffDays(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86400000);
}

function countMetric(list: EnrichedPending[], mode: MetricMode): number {
  if (mode === 'rows') return list.length;
  const set = new Set<string>();
  for (const x of list) set.add(x.po || `row:${x.sourceRow}`);
  return set.size;
}

function useWallFilter(rows: EnrichedPending[], field: 'buyer'|'supplier'|'itemName', selected: string) {
  const pills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row[field], (counts.get(row[field]) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows, field]);
  const visible = useMemo(() => selected ? rows.filter(row => row[field] === selected) : rows, [rows, field, selected]);
  return [pills, visible] as const;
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

  const dashboard = useDashboardLayout(storageKey, widgets.defaults, widgets.labels);

  useDirtyChange(false, onDirtyChange);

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
    const {index, cell, progress} = pendingColumns(snapshot.headers || []);
    const iDue = index('预计交货日期');
    const list: EnrichedPending[] = [];

    for (const row of snapshot.rows) {
      if (row.rowType !== 'data') continue;
      const fields = progress(row);
      const {closeStatus, rowCloseStatus, inStatus} = fields;
      if (!matchesPendingCloseScope(closeStatus, rowCloseStatus, closeScope)) continue;

      const rawDue = cell(row, '预计交货日期');
      const dueIso = dateValue(rawDue) || (iDue >= 0 ? dateValue(row.values[iDue]) : '');
      if (!matchesPendingTimeRange(dueIso, timeRange, todayStr)) continue;
      const health = classifyPendingHealth(dueIso, todayStr, fields);
      const overdueDays = isPendingHealthAlert(health) ? diffDays(dueIso, todayStr) : 0;

      list.push({
        sourceRow: row.sourceRow,
        po: cell(row, '单据编号') || '未标注单号',
        supplier: cell(row, '供应商') || '未标注供应商',
        buyer: cell(row, '业务员') || '未分配',
        itemName: cell(row, '商品名称') || fields.itemCode || '未标注物料',
        itemCode: fields.itemCode,
        spec: cell(row, '商品规格'),
        unit: cell(row, '单位') || '未填',
        qty: cell(row, '数量'),
        dueIso,
        month: ISO_DATE_RE.test(dueIso) ? dueIso.slice(0, 7) : '未填',
        inStatus,
        health,
        overdueDays,
      });
    }
    return list;
  }, [snapshot, closeScope, timeRange, todayStr]);

  const kpiStats = useMemo(() => {
    const incomplete = enriched.filter(x => isPendingOutstanding(x.health));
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
      if (isPendingOverdue(x.health)) b.lateList.push(x);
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
      {key: 'closed', label: '已关闭未达标', color: 'var(--text-3)'},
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
      if (isPendingOverdue(x.health)) b.late.push(x);
    }
    return [...map.values()]
      .map(b => ({label: b.label, total: countMetric(b.all, metric), late: countMetric(b.late, metric)}))
      .sort((a, b) => b.total - a.total)
      .slice(0, limit);
  }

  const supplierRank = useMemo(() => buildRank(kpiStats.incomplete, x => x.supplier, 10), [kpiStats.incomplete, metric]);
  const buyerRank = useMemo(() => buildRank(enriched, x => x.buyer, 8), [enriched, metric]);
  const inStatusRank = useMemo(() => buildRank(enriched, x => x.health === 'complete' ? '上货完成' : x.health === 'closed' ? '已关闭未达标' : x.inStatus, 6), [enriched, metric]);
  const unitRank = useMemo(() => buildRank(enriched, x => x.unit, 8), [enriched, metric]);

  const alertLines = useMemo(() => {
    return enriched
      .filter(x => isPendingHealthAlert(x.health) && (cardTier === 'all' || x.health === cardTier))
      .sort((a, b) => b.overdueDays - a.overdueDays || a.po.localeCompare(b.po));
  }, [enriched, cardTier]);

  const [wallBuyerPills, linesAfterBuyer] = useWallFilter(alertLines, 'buyer', wallBuyer);
  const [wallSupplierPills, linesAfterSupplier] = useWallFilter(linesAfterBuyer, 'supplier', wallSupplier);
  const [wallItemPills, wallFilteredLines] = useWallFilter(linesAfterSupplier, 'itemName', wallItem);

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
        if (isPendingOverdue(it.health)) lateLines++;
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

  const unit = metric === 'rows' ? '条' : '单';
  const renderRankList = rankList(unit, true);

  function renderWidgetBody(id: WidgetId): ReactNode {
    if (id === 'kpis') {
      return (
        <div className="pmc-dash-kpis" style={{gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))'}}>
          <Kpi label="未上货总计" value={fmt(countMetric(kpiStats.incomplete, metric))} unit={unit} hint="点击查看尚未上货完成明细"
            summary={`${fmt(kpiStats.uniquePOs)} 张采购单 · ${fmt(kpiStats.uniqueSuppliers)} 家供应商`}
            onClick={() => jumpToTable({label: '尚未上货完成明细', preset: {kind: 'incomplete'}})} />
          <Kpi label="上货完成" tone="safe" value={fmt(countMetric(kpiStats.complete, metric))} unit={unit} hint="点击查看上货完成明细"
            summary={`${fmt(kpiStats.complete.length)} 条明细`}
            onClick={() => jumpToTable({label: '上货完成', preset: {kind: 'health', bucket: 'complete'}})} />
          <Kpi label="严重逾期 (≥30天)" tone="danger" value={fmt(countMetric(kpiStats.severe, metric))} unit={unit} hint="点击查看严重逾期明细"
            summary={`${fmt(kpiStats.severe.length)} 条 · 预计交期已超 30 天`}
            onClick={() => jumpToTable({label: '严重逾期（≥30天）', preset: {kind: 'health', bucket: 'severe'}})} />
          <Kpi label="一般逾期 (1~29天)" tone="warn" value={fmt(countMetric(kpiStats.warn, metric))} unit={unit} hint="点击查看一般逾期明细"
            summary={`${fmt(kpiStats.warn.length)} 条 · 近期已过预计交期`}
            onClick={() => jumpToTable({label: '一般逾期（1~29天）', preset: {kind: 'health', bucket: 'warn'}})} />
          <Kpi label="7 天内到期" tone="safe" value={fmt(countMetric(kpiStats.soon, metric))} unit={unit} hint="点击查看 7 天内到期明细"
            summary={`${fmt(kpiStats.soon.length)} 条 · 安全期内（${todayStr} ~ ${soonCutoff}）`}
            onClick={() => jumpToTable({label: `7 天内到期（${todayStr} ~ ${soonCutoff}）`, preset: {kind: 'health', bucket: 'soon'}})} />
          <Kpi label="完全未入库" tone="brand" value={fmt(countMetric(kpiStats.unreceived, metric))} unit={unit} hint="点击查看完全未入库明细"
            summary={`${fmt(kpiStats.unreceived.length)} 条 · 尚未有任何到货记录`}
            onClick={() => jumpToTable({label: '行入库状态：未入库', preset: {kind: 'inStatus', status: '未入库', incompleteOnly: true}})} />
          <Kpi label="部分入库待补尾" value={fmt(countMetric(kpiStats.partial, metric))} unit={unit} hint="点击查看部分入库待补尾明细"
            summary={`${fmt(kpiStats.partial.length)} 条 · 已到部分，待追尾数`}
            onClick={() => jumpToTable({label: '部分入库待补尾', preset: {kind: 'inStatus', status: '部分入库', incompleteOnly: true}})} />
        </div>
      );
    }

    if (id === 'month') {
      return <MonthChart buckets={monthBuckets} unit={unit} completeColor={COMPLETE_COLOR}
        okLabel={closeScope === 'open' ? '正常在期' : '其他（含已关闭未达标）'}
        onSelect={month => jumpToTable({label: `预计交货月：${month}`, preset: {kind: 'month', month, earlierCutoff}})} />;
    }

    if (id === 'health') {
      return <HealthChart buckets={healthBuckets} total={countMetric(enriched, metric)} unit={unit}
        onSelect={h => jumpToTable({label: `交期健康：${h.label}`, preset: {kind: 'health', bucket: h.key}})} />;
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
        : label === '已关闭未达标' ? {label, preset: {kind: 'health', bucket: 'closed'}}
        : {label: `行入库状态：${label}`, preset: {kind: 'inStatus', status: label, incompleteOnly: true}}));
    }
    if (id === 'unit') {
      return renderRankList(unitRank, label => jumpToTable({label: `计量单位：${label}`, preset: {kind: 'unit', unit: label}}));
    }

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

          {dashboard.controls}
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

      <DashboardGrid key={storageKey} dashboard={dashboard} renderWidgetBody={renderWidgetBody} />
    </div>
  );
}
