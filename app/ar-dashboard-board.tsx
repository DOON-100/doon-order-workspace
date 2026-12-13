'use client';

import {useMemo, useState, type ReactNode} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {DashboardGrid, Kpi, MonthChart, HealthChart, useDashboardLayout, dashboardWidgets} from './dashboard-grid';
import {Button} from '@/components/ui/button';

type Row = Record<string, any>;
export type ArAgingKey = 'all' | 'pending_start' | 'due_soon' | 'late_1_7' | 'late_8_30' | 'late_31';
type MetricMode = 'amount' | 'count';
type WidgetId = keyof typeof widgets.labels;


const widgets = dashboardWidgets({
  kpis: ['核心应收指标', 12],
  month: ['到期月份分布', 7],
  aging: ['账龄健康占比', 5],
  customer: ['重点催收客户 Top 10', 6],
  entity: ['收款主体分布', 6],
  statement: ['Statement 对账单进度', 12],
});


const STORAGE_PREFIX = 'doon:ar-dash-layout:v1:';

export const ENTITY_MAP: Record<string, string> = {
  doon_cn: '深圳度昂',
  moni_cn: '魔你',
  doon_hk: '香港度昂',
  doon_jp: '日本公司',
};

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('zh-CN');
}

function fmtMoney(cents: number, currency = ''): string {
  const v = decimals.format((cents || 0) / 100);
  return currency ? `${currency} ${v}` : v;
}

function fmtCompact(cents: number): string {
  const val = (cents || 0) / 100;
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (Math.abs(val) >= 10_000) return `${(val / 1_000).toFixed(1)}K`;
  return Math.round(val).toLocaleString('en-US');
}

const decimals = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
type Bar = {key: string; label: string; total: number; late: number; rows: number; query?: string};

export function agingOf(r: Row, today: string, strict = false): Exclude<ArAgingKey, 'all'> | 'not_due' {
  if (!r.dueDate) return 'pending_start';
  if (strict && !/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)) return 'due_soon';
  const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${r.dueDate}T12:00:00Z`)) / 86400000);
  if (days > 30) return 'late_31';
  if (days > 7) return 'late_8_30';
  if (days > 0) return 'late_1_7';
  if (days >= -7) return 'due_soon';
  return 'not_due';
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
  const dashboard = useDashboardLayout(storageKey, widgets.defaults, widgets.labels, 'ar');
  const [metric, setMetric] = useState<MetricMode>('amount');
  const [currencyFilter, setCurrencyFilter] = useState<string>('');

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

  const fmtMetric = metric === 'amount' ? fmtCompact : fmtNum;
  const unitLabel = metric === 'amount' ? activeCurrency : '笔';

  const {kpi, monthBuckets, agingBuckets, customerBars, entityBars} = useMemo(() => {
    const months = new Map<string, {label: string; ok: number; soon: number; late: number; total: number; rows: number}>();
    const customers = new Map<string, Bar>();
    const entities = new Map<string, Bar>();
    const defs: Array<{key: ArAgingKey; label: string; color: string}> = [
      {key: 'late_31', label: '逾期 31 天+', color: '#D70015'},
      {key: 'late_8_30', label: '逾期 8–30 天', color: '#E85D04'},
      {key: 'late_1_7', label: '逾期 1–7 天', color: '#D97706'},
      {key: 'due_soon', label: '7 天内到期', color: '#16A34A'},
      {key: 'pending_start', label: '待起算', color: '#8E8E93'},
    ];
    const agingBuckets = defs.map(d => ({...d, value: 0}));
    const byAge = new Map(agingBuckets.map(bucket => [bucket.key, bucket]));
    let receivable = 0, received = 0, balance = 0, overdue = 0, overdueCount = 0, pendingStart = 0;
    for (const r of scopedItems) {
      receivable += r.chargeCents || 0;
      received += r.receivedCents || 0;
      balance += r.balanceCents || 0;
    }
    function accumulate(bars: Map<string, Bar>, key: string, label: string, value: number, late: boolean, query?: string) {
      const bar = bars.get(key) || {key, label, query, total: 0, late: 0, rows: 0};
      bar.total += value;
      bar.rows++;
      if (late) bar.late += value;
      bars.set(key, bar);
    }
    for (const r of scopedOpen) {
      const ag = agingOf(r, today);
      const late = ag.startsWith('late_');
      if (ag === 'pending_start') pendingStart++;
      if (late) {
        overdue += r.balanceCents || 0;
        overdueCount++;
      }
      const value = metric === 'amount' ? Math.max(0, r.balanceCents || 0) : 1;
      const age = ag !== 'not_due' && byAge.get(ag);
      if (age) age.value += value;
      const label = r.dueDate ? String(r.dueDate).slice(0, 7) : '待起算';
      const month = months.get(label) || {label, ok: 0, soon: 0, late: 0, total: 0, rows: 0};
      month.total += value;
      month.rows++;
      month[late ? 'late' : ag === 'due_soon' ? 'soon' : 'ok'] += value;
      months.set(label, month);
      const customer = r.customerCode ? `${r.customerCode} · ${r.customer}` : r.customer || '未标注';
      accumulate(customers, r.customerId || r.customer || '未标注', customer, value, late, r.customerCode || r.customer || '');
      const entity = r.receivingEntity || 'other';
      accumulate(entities, entity, ENTITY_MAP[entity] || entity, value, late);
    }
    const sorted = (bars: Map<string, Bar>) => [...bars.values()].sort((a, b) => b.total - a.total);
    const rate = receivable > 0 ? Math.min(100, Math.round((received / receivable) * 100)) : 0;
    const monthBuckets = [...months.values()]
      .sort((a, b) => (a.label === '待起算' ? 1 : b.label === '待起算' ? -1 : a.label.localeCompare(b.label)))
      .slice(-10);
    return {
      kpi: {receivable, received, balance, overdue, overdueCount, pendingStart, rate},
      monthBuckets, agingBuckets,
      customerBars: sorted(customers).slice(0, 10),
      entityBars: sorted(entities),
    };
  }, [scopedItems, scopedOpen, today, metric]);

  const agingSum = agingBuckets.reduce((s, b) => s + b.value, 0);
  const agingTotal = Math.max(1, agingSum);

  const stmtStats = useMemo(() => {
    const counts = {draft: 0, pending: 0, settled: 0};
    for (const s of statements) {
      if (s.isSettled || s.status === 'approved') counts.settled++;
      else if (s.status === 'pending_review') counts.pending++;
      else if (s.status === 'draft') counts.draft++;
    }
    return counts;
  }, [statements]);

  function renderHbars(list: Bar[], onPick: (item: Bar) => void) {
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

  const drillToAll = () => onDrillToPi({agingKey: 'all', query: ''});
  function renderWidgetBody(id: WidgetId): ReactNode {
    if (id === 'kpis') {
      return (
        <div className="pmc-dash-kpis">
          <Kpi label={`应收总额（${activeCurrency}）`} tone="brand" value={fmtCompact(kpi.receivable)} unit={activeCurrency}
            summary={`${fmtMoney(kpi.receivable, activeCurrency)} · 共 ${scopedItems.length} 张 PI`} onClick={drillToAll} />
          <Kpi label="已确认实收" tone="safe" value={fmtCompact(kpi.received)} unit={kpi.rate + '%'}
            summary={`${fmtMoney(kpi.received, activeCurrency)} · 流水 ${receiptsCount} 笔`} onClick={drillToAll} />
          <Kpi label="待收总额" tone="danger" value={fmtCompact(kpi.balance)} unit={activeCurrency}
            summary={`${fmtMoney(kpi.balance, activeCurrency)} · 未结清 ${scopedOpen.length} 笔`} onClick={drillToAll} />
          <Kpi label="已逾期应收" tone="danger" value={fmtCompact(kpi.overdue)} unit={kpi.overdueCount + '笔'}
            summary={`${fmtMoney(kpi.overdue, activeCurrency)} · 需优先跟进`} onClick={() => onDrillToPi({agingKey:'late_31', query:''})} />
          <Kpi label="对账单待查账" tone="warn" value={stmtStats.pending} unit="份" summary="点击进入 Ivy 对账单查账台" onClick={onGoToIvy} />
          <Kpi label="待起算 / 补出货日" value={kpi.pendingStart} unit="笔" summary="缺起算事件暂不误判逾期"
            onClick={() => onDrillToPi({agingKey:'pending_start', query:''})} />
        </div>
      );
    }

    if (id === 'month') {
      return <MonthChart buckets={monthBuckets} unit={unitLabel} format={fmtMetric}
        empty="当前币种暂无未结清到期数据" okLabel="未到期 / 待起算" soonLabel="7天内到期"
        title={m => `到期月「${m.label}」：${m.rows} 笔，合计 ${fmtMetric(m.total)} ${unitLabel}`}
        onSelect={label => onDrillToPi({agingKey: label === '待起算' ? 'pending_start' : 'all', query: ''})} />;
    }

    if (id === 'aging') {
      return <HealthChart buckets={agingBuckets} total={agingSum} denominator={agingTotal}
        unit={unitLabel} format={fmtMetric} radius={56} ariaLabel="账龄健康占比"
        onSelect={h => onDrillToPi({agingKey: h.key, query: ''})}
        renderItem={(h, pct) => <>
          <i style={{background: h.color}} />
          <span>{h.label}</span>
          <b>{fmtMetric(h.value)}</b>
          <small>{pct}%</small>
        </>} />;
    }

    if (id === 'customer') {
      return renderHbars(customerBars, item => onDrillToPi({agingKey: 'all', query: item.query || item.label}));
    }

    if (id === 'entity') {
      return renderHbars(entityBars, drillToAll);
    }

    return (
      <div className="pmc-dash-kpis" style={{gridTemplateColumns: 'repeat(3, minmax(0, 1fr))'}}>
        <Kpi label="草稿 · 待客户打款" value={stmtStats.draft} unit="份" summary="已制单可直接下载发给客户，点击去管理" onClick={drillToAll} />
        <Kpi label="已报汇 · 待 Ivy 核对" tone="warn" value={stmtStats.pending} unit="份" summary="客服已连同客户水单提交，点击进入核对" onClick={onGoToIvy} />
        <Kpi label="已审核 / 已结清" tone="safe" value={stmtStats.settled} unit="份" summary={`共生成 ${statements.length} 份 Statement 对账单`} onClick={onGoToIvy} />
      </div>
    );
  }

  return (
    <div className="pmc-dash">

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

          {dashboard.controls}
        </div>

        <div className="pmc-dash-bar-right">
          <span className="pmc-dash-asof">拖标题栏或 ⋯ 换位 · 拖边缘改大小 · 数据基准日 {today}</span>
          <Button size="sm" variant="outline" onClick={drillToAll}>
            进入 PI 总表 <ArrowUpRight size={14} />
          </Button>
        </div>
      </section>


      <DashboardGrid key={storageKey} dashboard={dashboard} renderWidgetBody={renderWidgetBody} />
    </div>
  );
}
