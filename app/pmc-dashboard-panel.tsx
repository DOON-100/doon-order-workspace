'use client';

import {useCallback,useEffect,useMemo,useState} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {active,balance,currentStage,ownerLabel,today} from '@/lib/ledger';
import {inProductionScope,type ProductionScope} from '@/lib/manufacturing';
import {productTypeOf,type Order} from '@/lib/domain';
import {pmcOrder,pmcValue} from '@/lib/pmc';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {Data} from './workspace';

type ScopeMode = 'internal' | 'external' | 'all';
type MetricMode = 'rows' | 'balance' | 'quantity';
type HealthBucket = 'normal' | 'soon' | 'late' | 'unscheduled' | 'ready';

type BoardFilter =
  | {kind: 'kpi'; key: 'late' | 'soon' | 'unscheduled' | 'delayed' | 'missingKit' | 'ready'; label: string}
  | {kind: 'month'; value: string; label: string}
  | {kind: 'stage'; value: string; label: string}
  | {kind: 'owner'; value: string; label: string}
  | {kind: 'customer'; value: string; label: string}
  | {kind: 'productType'; value: string; label: string}
  | {kind: 'order'; value: string; label: string}
  | {kind: 'kitGap'; col: 'AC' | 'AD' | 'AE' | 'AF'; label: string};

type OrderCardTier = 'severe' | 'warn' | 'soon';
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
  /** Positive = overdue days (max across lines); negative/zero = remaining days until soonest due date */
  urgencyDays: number;
  tier: OrderCardTier;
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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
  const [scope, setScope] = useState<ScopeMode>('internal');
  const [metric, setMetric] = useState<MetricMode>('rows');
  const [boardFilter, setBoardFilter] = useState<BoardFilter | null>(null);
  const [cardTier, setCardTier] = useState<'all' | OrderCardTier>('all');
  const [cardSort, setCardSort] = useState<'days' | 'balance'>('days');
  const [showAllCards, setShowAllCards] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);

  const todayStr = useMemo(() => today(), []);
  const soonCutoff = useMemo(() => addDays(todayStr, 7), [todayStr]);

  const enriched = useMemo<EnrichedOrder[]>(() => {
    const base = pmcOrder(data.orders).filter(
      o => active(o) && (scope === 'all' || inProductionScope(o, scope as ProductionScope)),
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
  }, [data.orders, data.reports, scope, todayStr, soonCutoff]);

  const sumMetric = useCallback(
    (list: EnrichedOrder[]) => list.reduce((acc, item) => acc + metricValue(item, metric), 0),
    [metric],
  );

  // 1. Core KPI metrics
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

  // 2. Delivery month stacked distribution (V column)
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

  // 3. Health donut distribution (U column, P3 palette: 7-day due = safe green)
  const healthBuckets = useMemo(() => {
    const defs: Array<{key: HealthBucket; label: string; color: string; filterKey: 'late' | 'soon' | 'unscheduled' | 'ready' | null}> = [
      {key: 'normal', label: '排期正常', color: 'var(--pmc-chart-main)', filterKey: null},
      {key: 'unscheduled', label: '待填排期 (U空)', color: 'var(--pmc-chart-muted)', filterKey: 'unscheduled'},
      {key: 'late', label: '已逾期', color: 'var(--pmc-chart-late)', filterKey: 'late'},
      {key: 'soon', label: '7天内到期（安全期）', color: 'var(--pmc-chart-safe)', filterKey: 'soon'},
      {key: 'ready', label: '已齐货待结单', color: 'var(--pmc-chart-warn)', filterKey: 'ready'},
    ];
    return defs.map(d => {
      const list = enriched.filter(x => x.health === d.key);
      return {...d, value: sumMetric(list), rows: list.length};
    }).filter(d => d.rows > 0);
  }, [enriched, sumMetric]);

  // 8b. Merged-by-orderNo quick alert cards (severe >=30d overdue, warn 1~29d overdue, soon 0~7d remaining green)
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
        const d = diffDays(x.pmcDate, todayStr); // >0 overdue, <=0 remaining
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

  // 4~7. Rankings: Stage, Owner, Customer, Product Type
  const stageRank = useMemo(() => buildRank(x => x.stage, 8), [buildRank]);
  const ownerRank = useMemo(() => buildRank(x => x.owner, 8), [buildRank]);
  const customerRank = useMemo(() => buildRank(x => x.customer, 8), [buildRank]);
  const productTypeRank = useMemo(() => buildRank(x => x.productType, 8), [buildRank]);

  // 8. Material kit & start readiness (AC / AD / AE / AF)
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

  // Drill-down rows matching clicked board filter
  const drilldownRows = useMemo(() => {
    if (!boardFilter) return enriched;
    return enriched.filter(x => {
      if (boardFilter.kind === 'kpi') {
        if (boardFilter.key === 'delayed') return x.delayedVsCustomer;
        if (boardFilter.key === 'missingKit') return x.missingKit;
        return x.health === boardFilter.key;
      }
      if (boardFilter.kind === 'month') return x.month === boardFilter.value;
      if (boardFilter.kind === 'stage') return x.stage === boardFilter.value;
      if (boardFilter.kind === 'owner') return x.owner === boardFilter.value;
      if (boardFilter.kind === 'customer') return x.customer === boardFilter.value;
      if (boardFilter.kind === 'productType') return x.productType === boardFilter.value;
      if (boardFilter.kind === 'order') return x.order.orderNo === boardFilter.value;
      if (boardFilter.kind === 'kitGap') {
        if (boardFilter.col === 'AC') return !x.hasAc;
        if (boardFilter.col === 'AD') return !x.hasAd;
        if (boardFilter.col === 'AE') return !x.hasAe;
        return !x.hasAf;
      }
      return true;
    });
  }, [enriched, boardFilter]);

  const getTableValues = useCallback(
    (x: EnrichedOrder) => [
      x.order.ledger?.sourceRow ?? '新',
      x.order.orderNo,
      x.customer,
      x.order.drawing,
      x.productType,
      x.owner,
      x.month,
      x.pmcDate || '待排期',
      x.reqDate || '—',
      x.qty,
      x.bal,
      x.stage,
      pmcValue(x.order, 'AB') || '—',
    ],
    [],
  );

  const filterModel = useExcelColumnFilters(drilldownRows, getTableValues);
  const totalPages = Math.max(1, Math.ceil(filterModel.rows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filterModel.rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filterModel.rows, safePage, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [scope, boardFilter, filterModel.filters, pageSize]);

  function toggleBoardFilter(next: BoardFilter) {
    setBoardFilter(prev => (prev && JSON.stringify(prev) === JSON.stringify(next) ? null : next));
  }

  const unit = metricUnit(metric);
  const monthMax = Math.max(...monthBuckets.map(m => m.total), 1);
  const healthTotal = healthBuckets.reduce((s, h) => s + h.value, 0) || 1;
  const donutRadius = 58;
  const donutCirc = 2 * Math.PI * donutRadius;

  return (
    <div className="pmc-dash">
      {/* Top control bar */}
      <section className="pmc-dash-bar">
        <div className="pmc-dash-bar-left">
          <div className="pmc-dash-seg" role="group" aria-label="生产范围">
            {([['internal', '厂内自制'], ['external', '成品外发'], ['all', '全部在制']] as Array<[ScopeMode, string]>).map(([k, label]) => (
              <button key={k} type="button" className={scope === k ? 'is-active' : ''} onClick={() => {setScope(k); setBoardFilter(null);}}>{label}</button>
            ))}
          </div>
          <div className="pmc-dash-seg" role="group" aria-label="统计口径">
            {([['rows', '按明细条数'], ['balance', '按欠数副数'], ['quantity', '按订单副数']] as Array<[MetricMode, string]>).map(([k, label]) => (
              <button key={k} type="button" className={metric === k ? 'is-active' : ''} onClick={() => setMetric(k)}>{label}</button>
            ))}
          </div>
          {boardFilter && (
            <span className="pmc-dash-chip">
              <span>已联动：{boardFilter.label}</span>
              <button type="button" aria-label="清除看板联动" onClick={() => setBoardFilter(null)}>×</button>
            </span>
          )}
        </div>
        <div className="pmc-dash-bar-right">
          <span className="pmc-dash-asof">数据基准日：{todayStr} · 实时汇总自 PMC 排期总表</span>
          {onNavigate && (
            <Button size="sm" variant="outline" onClick={() => onNavigate('pmc')}>
              进入 PMC 排期总表 <ArrowUpRight size={14} />
            </Button>
          )}
        </div>
      </section>

      {/* 1. Core 6-card KPI strip */}
      <section className="pmc-dash-kpis" aria-label="PMC 核心健康指标">
        <button type="button" className={'pmc-dash-kpi' + (!boardFilter ? ' is-active' : '')} onClick={() => setBoardFilter(null)}>
          <span className="pmc-dash-kpi-label">在制总计</span>
          <strong className="pmc-dash-kpi-val">{fmt(sumMetric(enriched))}<small>{unit}</small></strong>
          <span className="pmc-dash-kpi-sub">{fmt(enriched.length)} 条 · 欠数 {fmt(kpiStats.totalBal)} / 订单 {fmt(kpiStats.totalQty)} 副</span>
        </button>

        <button
          type="button"
          className={'pmc-dash-kpi is-danger' + (boardFilter?.kind === 'kpi' && boardFilter.key === 'late' ? ' is-active' : '')}
          onClick={() => toggleBoardFilter({kind: 'kpi', key: 'late', label: '已逾期'})}
        >
          <span className="pmc-dash-kpi-label">已逾期</span>
          <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.late))}<small>{unit}</small></strong>
          <span className="pmc-dash-kpi-sub">{fmt(kpiStats.late.length)} 条 · U 列排期早于今日</span>
        </button>

        <button
          type="button"
          className={'pmc-dash-kpi is-safe' + (boardFilter?.kind === 'kpi' && boardFilter.key === 'soon' ? ' is-active' : '')}
          onClick={() => toggleBoardFilter({kind: 'kpi', key: 'soon', label: '7天内到期（安全期）'})}
        >
          <span className="pmc-dash-kpi-label">7 天内到期</span>
          <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.soon))}<small>{unit}</small></strong>
          <span className="pmc-dash-kpi-sub">{fmt(kpiStats.soon.length)} 条 · 安全期内（{todayStr} ~ {soonCutoff}）</span>
        </button>

        <button
          type="button"
          className={'pmc-dash-kpi is-brand' + (boardFilter?.kind === 'kpi' && boardFilter.key === 'unscheduled' ? ' is-active' : '')}
          onClick={() => toggleBoardFilter({kind: 'kpi', key: 'unscheduled', label: '待填排期 (U列空)'})}
        >
          <span className="pmc-dash-kpi-label">待填排期</span>
          <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.unscheduled))}<small>{unit}</small></strong>
          <span className="pmc-dash-kpi-sub">{fmt(kpiStats.unscheduled.length)} 条 · U 列尚未填日期</span>
        </button>

        <button
          type="button"
          className={'pmc-dash-kpi is-warn' + (boardFilter?.kind === 'kpi' && boardFilter.key === 'delayed' ? ' is-active' : '')}
          onClick={() => toggleBoardFilter({kind: 'kpi', key: 'delayed', label: '排期晚于客原交期 (U > T)'})}
        >
          <span className="pmc-dash-kpi-label">晚于客原交期</span>
          <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.delayed))}<small>{unit}</small></strong>
          <span className="pmc-dash-kpi-sub">{fmt(kpiStats.delayed.length)} 条 · U 排期晚于 T 客原交期</span>
        </button>

        <button
          type="button"
          className={'pmc-dash-kpi' + (boardFilter?.kind === 'kpi' && boardFilter.key === 'missingKit' ? ' is-active' : '')}
          onClick={() => toggleBoardFilter({kind: 'kpi', key: 'missingKit', label: '齐料信息待补'})}
        >
          <span className="pmc-dash-kpi-label">齐料待补</span>
          <strong className="pmc-dash-kpi-val">{fmt(sumMetric(kpiStats.missingKit))}<small>{unit}</small></strong>
          <span className="pmc-dash-kpi-sub">{fmt(kpiStats.missingKit.length)} 条 · 配件/板料/配套未齐</span>
        </button>
      </section>

      {/* Row 1: Delivery Month Stacked Bar + Health Donut */}
      <section className="pmc-dash-row pmc-dash-row-wide">
        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>交期月负荷分布（按 V · 交期月）</h3>
            <span>点击柱子联动筛选下方明细</span>
          </div>
          {monthBuckets.length ? (
            <>
              <div className="pmc-dash-bars" style={{gridTemplateColumns: `repeat(${monthBuckets.length}, minmax(0, 1fr))`}}>
                {monthBuckets.map(m => {
                  const h = Math.max(8, Math.round((m.total / monthMax) * 130));
                  const okH = m.total ? Math.round((m.ok / m.total) * h) : 0;
                  const soonH = m.total ? Math.round((m.soon / m.total) * h) : 0;
                  const lateH = Math.max(0, h - okH - soonH);
                  const activeCol = boardFilter?.kind === 'month' && boardFilter.value === m.label;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      className={'pmc-dash-bar-col' + (activeCol ? ' is-active' : '')}
                      title={`${m.label}：合计 ${fmt(m.total)} ${unit}（${m.rows} 条）`}
                      onClick={() => toggleBoardFilter({kind: 'month', value: m.label, label: `交期月「${m.label}」`})}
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
                <span><i className="seg-soon" />7天内到期</span>
                <span><i className="seg-late" />已逾期</span>
              </div>
            </>
          ) : (
            <p className="pmc-dash-empty">当前范围暂无在制排期数据</p>
          )}
        </article>

        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>交期健康占比（按 U · PMC 排期）</h3>
            <span>{metric === 'rows' ? '按明细条数' : metric === 'balance' ? '按欠数副数' : '按订单副数'}</span>
          </div>
          <div className="pmc-dash-donut-wrap">
            <div className="pmc-dash-donut-box">
              <svg viewBox="0 0 156 156" width="150" height="150" aria-hidden="true">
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
                      />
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
                const activeItem = h.filterKey && boardFilter?.kind === 'kpi' && boardFilter.key === h.filterKey;
                return (
                  <button
                    key={h.key}
                    type="button"
                    className={'pmc-dash-donut-item' + (activeItem ? ' is-active' : '')}
                    onClick={() => h.filterKey ? toggleBoardFilter({kind: 'kpi', key: h.filterKey, label: h.label}) : setBoardFilter(null)}
                  >
                    <span className="pmc-dash-donut-left"><i style={{background: h.color}} />{h.label}</span>
                    <span className="pmc-dash-donut-right">{fmt(h.value)} {unit}<em>{pct}%</em></span>
                  </button>
                );
              })}
            </div>
          </div>
        </article>
      </section>

      {/* Row 2: Current Stage Bottleneck + Owner Workload */}
      <section className="pmc-dash-row">
        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>当前工序瓶颈排行（Top 8）</h3>
            <span>蓝=在制 · 红=逾期 · 点击直筛</span>
          </div>
          <div className="pmc-dash-hbars">
            {stageRank.map(item => {
              const max = Math.max(...stageRank.map(x => x.total), 1);
              const okW = ((item.total - item.late) / max) * 100;
              const lateW = (item.late / max) * 100;
              const isAct = boardFilter?.kind === 'stage' && boardFilter.value === item.label;
              return (
                <button key={item.label} type="button" className={'pmc-dash-hbar' + (isAct ? ' is-active' : '')} onClick={() => toggleBoardFilter({kind: 'stage', value: item.label, label: `当前工序「${item.label}」`})}>
                  <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
                  <span className="pmc-dash-hbar-track"><span className="seg-ok" style={{width: `${okW}%`}} /><span className="seg-late" style={{width: `${lateW}%`}} /></span>
                  <span className="pmc-dash-hbar-val">{fmt(item.total)}{item.late > 0 && <small>逾{fmt(item.late)}</small>}</span>
                </button>
              );
            })}
          </div>
        </article>

        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>跟单员负荷与逾期分布（Top 8）</h3>
            <span>点击姓名直筛本人订单</span>
          </div>
          <div className="pmc-dash-hbars">
            {ownerRank.map(item => {
              const max = Math.max(...ownerRank.map(x => x.total), 1);
              const okW = ((item.total - item.late) / max) * 100;
              const lateW = (item.late / max) * 100;
              const isAct = boardFilter?.kind === 'owner' && boardFilter.value === item.label;
              return (
                <button key={item.label} type="button" className={'pmc-dash-hbar' + (isAct ? ' is-active' : '')} onClick={() => toggleBoardFilter({kind: 'owner', value: item.label, label: `跟单员「${item.label}」`})}>
                  <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
                  <span className="pmc-dash-hbar-track"><span className="seg-ok" style={{width: `${okW}%`}} /><span className="seg-late" style={{width: `${lateW}%`}} /></span>
                  <span className="pmc-dash-hbar-val">{fmt(item.total)}{item.late > 0 && <small>逾{fmt(item.late)}</small>}</span>
                </button>
              );
            })}
          </div>
        </article>
      </section>

      {/* Row 3: Customer Top 8 + Product Type + Kit Readiness */}
      <section className="pmc-dash-row pmc-dash-row-3">
        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>客户在制负荷 Top 8</h3>
            <span>按客户代码汇总</span>
          </div>
          <div className="pmc-dash-hbars">
            {customerRank.map(item => {
              const max = Math.max(...customerRank.map(x => x.total), 1);
              const okW = ((item.total - item.late) / max) * 100;
              const lateW = (item.late / max) * 100;
              const isAct = boardFilter?.kind === 'customer' && boardFilter.value === item.label;
              return (
                <button key={item.label} type="button" className={'pmc-dash-hbar' + (isAct ? ' is-active' : '')} onClick={() => toggleBoardFilter({kind: 'customer', value: item.label, label: `客户「${item.label}」`})}>
                  <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
                  <span className="pmc-dash-hbar-track"><span className="seg-ok" style={{width: `${okW}%`}} /><span className="seg-late" style={{width: `${lateW}%`}} /></span>
                  <span className="pmc-dash-hbar-val">{fmt(item.total)}{item.late > 0 && <small>逾{fmt(item.late)}</small>}</span>
                </button>
              );
            })}
          </div>
        </article>

        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>产品类型分布</h3>
            <span>点击直筛对应类型</span>
          </div>
          <div className="pmc-dash-hbars">
            {productTypeRank.map(item => {
              const max = Math.max(...productTypeRank.map(x => x.total), 1);
              const okW = ((item.total - item.late) / max) * 100;
              const lateW = (item.late / max) * 100;
              const isAct = boardFilter?.kind === 'productType' && boardFilter.value === item.label;
              return (
                <button key={item.label} type="button" className={'pmc-dash-hbar' + (isAct ? ' is-active' : '')} onClick={() => toggleBoardFilter({kind: 'productType', value: item.label, label: `产品类型「${item.label}」`})}>
                  <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
                  <span className="pmc-dash-hbar-track"><span className="seg-ok" style={{width: `${okW}%`}} /><span className="seg-late" style={{width: `${lateW}%`}} /></span>
                  <span className="pmc-dash-hbar-val">{fmt(item.total)}{item.late > 0 && <small>逾{fmt(item.late)}</small>}</span>
                </button>
              );
            })}
          </div>
        </article>

        <article className="pmc-dash-card">
          <div className="pmc-dash-card-head">
            <h3>齐料与投产就绪度（AC~AF）</h3>
            <span>点击筛出待补齐明细</span>
          </div>
          <div className="pmc-dash-kits">
            {kitStats.map(k => {
              const isAct = boardFilter?.kind === 'kitGap' && boardFilter.col === k.col;
              return (
                <button
                  key={k.col}
                  type="button"
                  className={'pmc-dash-kit' + (isAct ? ' is-active' : '')}
                  onClick={() => toggleBoardFilter({kind: 'kitGap', col: k.col, label: `${k.label} 待补齐`})}
                >
                  <div className="pmc-dash-kit-top">
                    <span>{k.label}</span>
                    <strong>{k.pct}%<small>已填 {fmt(k.readyCount)} · 待补 {fmt(k.missingCount)}</small></strong>
                  </div>
                  <div className="pmc-dash-hbar-track"><span className="seg-ok" style={{width: `${k.pct}%`}} /></div>
                </button>
              );
            })}
          </div>
        </article>
      </section>

      {/* Order Quick Alert Card Wall (merged by orderNo, placed below charts) */}
      <section className="pmc-dash-card pmc-dash-wall-section">
        <div className="pmc-dash-wall-head">
          <div className="pmc-dash-card-head">
            <h3>订单快速预警看板</h3>
            <span>按订单号合并 · 共 {fmt(visibleCards.total)} 个订单 · 点击卡片展开该单全部明细</span>
          </div>
          <div className="pmc-dash-wall-controls">
            <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
              {([['all', '全部'], ['severe', '严重逾期 (≥30天)'], ['warn', '一般逾期 (1~29天)'], ['soon', '7天内安全期']] as Array<['all' | OrderCardTier, string]>).map(([k, lbl]) => (
                <button key={k} type="button" className={cardTier === k ? 'is-active' : ''} onClick={() => {setCardTier(k); setShowAllCards(false);}}>{lbl}</button>
              ))}
            </div>
            <div className="pmc-dash-seg" role="group" aria-label="卡片排序">
              <button type="button" className={cardSort === 'days' ? 'is-active' : ''} onClick={() => setCardSort('days')}>按超期天数</button>
              <button type="button" className={cardSort === 'balance' ? 'is-active' : ''} onClick={() => setCardSort('balance')}>按总欠数</button>
            </div>
          </div>
        </div>
        {visibleCards.items.length ? (
          <>
            <div className="pmc-dash-card-wall">
              {visibleCards.items.map(c => {
                const isAct = boardFilter?.kind === 'order' && boardFilter.value === c.orderNo;
                return (
                  <button
                    key={c.orderNo}
                    type="button"
                    className={`pmc-ocard tier-${c.tier}${isAct ? ' is-active' : ''}`}
                    title={`点击展开订单 ${c.orderNo} 全部 ${c.lines} 条 PMC 明细`}
                    onClick={() => toggleBoardFilter({kind: 'order', value: c.orderNo, label: `订单「${c.orderNo}」`})}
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
                );
              })}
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
      </section>

      {/* Drill-down table using unified ExcelTable */}
      <section className="panel pmc-dash-table-panel">
        <div className="panel-tools">
          <b>看板联动明细 <span className="muted">{fmt(filterModel.rows.length)} 条{boardFilter ? ` · ${boardFilter.label}` : ''}</span></b>
          {boardFilter && <Button size="sm" variant="outline" onClick={() => setBoardFilter(null)}>查看全部在制</Button>}
        </div>
        <div className="order-table">
          <ExcelTable filterModel={filterModel}>
            <thead>
              <tr>
                <th>原行</th>
                <th>订单号</th>
                <th>客户</th>
                <th>图纸编号</th>
                <th>产品类型</th>
                <th>跟单员</th>
                <th>交期月</th>
                <th>PMC 排期</th>
                <th>客原交期</th>
                <th>订单数</th>
                <th>欠数</th>
                <th>当前工序</th>
                <th>状态备注</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.length ? pagedRows.map(x => (
                <tr key={x.order.id}>
                  <td>{x.order.ledger?.sourceRow ?? '新'}</td>
                  <td><b className="order-id">{x.order.orderNo}</b></td>
                  <td>{x.customer}</td>
                  <td>{x.order.drawing}</td>
                  <td>{x.productType}</td>
                  <td>{x.owner}</td>
                  <td>{x.month}</td>
                  <td className={x.health === 'late' ? 'pmc-dash-cell-late' : x.health === 'soon' ? 'pmc-dash-cell-soon' : undefined}>{x.pmcDate || '待排期'}</td>
                  <td>{x.reqDate || '—'}</td>
                  <td>{fmt(x.qty)}</td>
                  <td>{fmt(x.bal)}</td>
                  <td>{x.stage}</td>
                  <td className="pmc-dash-note-cell" title={pmcValue(x.order, 'AB')}>{pmcValue(x.order, 'AB') || '—'}</td>
                </tr>
              )) : (
                <tr><td colSpan={13} style={{textAlign: 'center', padding: 32, color: 'var(--text-3)'}}>当前条件下暂无匹配明细</td></tr>
              )}
            </tbody>
          </ExcelTable>
        </div>
        {filterModel.rows.length > 0 && (
          <div className="table-footer">
            <span>共 {fmt(filterModel.rows.length)} 条 · 第 {safePage} / {totalPages} 页</span>
            <div className="flex items-center gap-2">
              <select aria-label="每页显示条数" value={pageSize} onChange={e => setPageSize(Number(e.target.value))} style={{height: 30, padding: '0 8px', fontSize: 12}}>
                {[30, 50, 100].map(n => <option key={n} value={n}>每页 {n} 条</option>)}
              </select>
              <Button variant="outline" size="sm" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>上一页</Button>
              <Button variant="outline" size="sm" disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>下一页</Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
