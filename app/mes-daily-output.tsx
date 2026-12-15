'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {Button} from '@/components/ui/button';
import type {MesRow} from '@/lib/mes-dashboard';
import {mesPieceGroups, mesPieceWeek, type MesPieceMetric} from '@/lib/mes-dashboard-analytics';

const metrics = {allocatedQty: '分配数量', allocatedHours: '分配工时', workorderNo: '工单数'};
const format = (n: number | null) => n === null ? '缺' : n.toLocaleString('zh-CN', {maximumFractionDigits: 6});
const mix = (a: string, b: string, fraction: number) =>
  'color-mix(in srgb, ' + b + ' ' + (fraction * 100).toFixed(2) + '%, ' + a + ')';

const zeroTone = 'var(--surface)';
const coolLow = '#eef4fb';
const coolMid = '#bfdbfe';
const coolHigh = '#3b82f6';
const coolPeak = '#1e40af';
const coolAccent = '#0e7490';

function heatScale(values: number[]) {
  const positive = values.filter(v => v > 0);
  const low = positive.length ? Math.min(...positive) : 0;
  const high = positive.length ? Math.max(...positive) : 0;
  const mean = values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0;
  function styleFor(v: number | null): {background: string; color?: string; kind: 'missing' | 'zero' | 'heat'} {
    if (v === null) return {background: 'var(--warning-bg)', color: 'var(--warning-fg)', kind: 'missing'};
    if (v <= 0) return {background: zeroTone, color: 'var(--text-2)', kind: 'zero'};
    if (high <= low) return {background: coolMid, color: 'var(--text)', kind: 'heat'};
    const t = Math.max(0, Math.min(1, (v - low) / (high - low)));
    if (t < 0.35) {
      return {background: mix(coolLow, coolMid, t / 0.35), color: 'var(--text)', kind: 'heat'};
    }
    if (t < 0.72) {
      const f = (t - 0.35) / 0.37;
      return {background: mix(coolMid, coolHigh, f), color: f >= 0.6 ? 'var(--on-brand)' : 'var(--text)', kind: 'heat'};
    }
    const f = (t - 0.72) / 0.28;
    return {background: mix(coolAccent, coolPeak, f), color: 'var(--on-brand)', kind: 'heat'};
  }
  return {styleFor, low, high, mean, hasSpread: high > low};
}

type Props = {
  rows: MesRow[];
  start: string;
  end: string;
  selected?: string;
  onSelect: (detail: {key: string; label: string; rows: MesRow[]}) => void;
};

export function MesDailyOutput({rows, start, end, selected, onSelect}: Props) {
  const {groups, ignored} = useMemo(() => mesPieceGroups(rows), [rows]);
  const [metric, setMetric] = useState<MesPieceMetric>('allocatedQty');
  const [page, setPage] = useState(0);
  const host = useRef<HTMLElement>(null);
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 600));
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  const groupViews = useMemo(() => groups.map(group => {
    const week = mesPieceWeek(group.rows, metric, start, end, page);
    if (!week) return null;
    const values = week.people.flatMap(p => p.cells.flatMap(c => c.value === null ? [] : [c.value]));
    const scale = heatScale(values);
    const groupTotal = week.people.reduce((sum, p) => sum + (p.total ?? 0), 0);
    return {group, week, values, scale, groupTotal};
  }).filter((item): item is NonNullable<typeof item> => item !== null), [groups, metric, start, end, page]);

  if (!groupViews.length) {
    return <figure ref={host} className="pmc-dash-empty">没有同时提供工号和生产日期的记录。</figure>;
  }

  const maxPages = Math.max(...groupViews.map(v => v.week.pages));
  const currentIndex = Math.min(page, maxPages - 1);
  const firstDays = groupViews[0].week.days;

  return <figure ref={host} role="figure" aria-label="每日个人产出" className="mes-query-chart mes-heatmap tabular-nums">
    <div className="mes-heat-toolbar">
      <div className="mes-heat-controls">
        <div className="pmc-dash-seg" role="group" aria-label="个人产出指标">
          {(Object.keys(metrics) as MesPieceMetric[]).map(m => <button key={m} type="button"
            className={metric === m ? 'is-active' : ''} aria-pressed={metric === m} onClick={() => setMetric(m)}>{metrics[m]}</button>)}
        </div>
        <span className="mes-heat-group-count">共 {groupViews.length} 个工种/工序分组</span>
      </div>
      <div className="mes-heat-pager">
        {maxPages > 1 && <Button size="icon-xs" variant="outline" aria-label="上一期" disabled={currentIndex + 1 >= maxPages}
          onClick={() => setPage(currentIndex + 1)}><ChevronLeft /></Button>}
        <span>生产日 {firstDays[0]}{firstDays.length > 1 && ' 至 ' + firstDays.at(-1)}</span>
        {maxPages > 1 && <span className="mes-heat-page-num">{maxPages - currentIndex}/{maxPages}</span>}
        {maxPages > 1 && <Button size="icon-xs" variant="outline" aria-label="下一期" disabled={!currentIndex}
          onClick={() => setPage(currentIndex - 1)}><ChevronRight /></Button>}
      </div>
    </div>

    <div className="mes-heat-groups">
      {groupViews.map(({group, week, values, scale, groupTotal}) => {
        const {days, people} = week;
        const {styleFor, low, high, mean, hasSpread} = scale;
        const names = people.map(p => p.label);
        const dates = days.map(day => day.slice(5).replace('-', '/'));
        const columns = narrow ? names : dates;
        const labels = narrow ? dates : names;
        const tracks = 'minmax(86px, max-content) repeat(' + columns.length + ', minmax(48px, 1fr))' + (narrow ? '' : ' minmax(60px, max-content)');

        const totalCell = (i: number) => (
          <div role="cell" key={people[i].code} className="mes-heat-total">
            {format(people[i].total)}
          </div>
        );

        function cell(i: number, j: number) {
          const person = people[i], day = days[j], {value, rows: cellRows} = person.cells[j];
          if (!cellRows.length) {
            return <div role="cell" key={j + ':' + i} className="mes-heat-empty">—</div>;
          }
          const id = JSON.stringify([group.key, person.code, day]);
          const tone = styleFor(value);
          return <div role="cell" key={id}>
            <button type="button"
              aria-label={person.label + '，' + day + '，' + metrics[metric] + ' ' + format(value)}
              aria-pressed={selected === id}
              data-kind={tone.kind}
              style={{background: tone.background, color: tone.color}}
              className="mes-heat-btn"
              onClick={() => onSelect({key: id, label: [group.label, person.label, day].join(' · '), rows: cellRows})}>
              {format(value)}
            </button>
          </div>;
        }

        return <section key={group.key} className="mes-heat-card" aria-label={group.label}>
          <header className="mes-heat-card-head">
            <div className="mes-heat-card-title">
              <strong>{group.label}</strong>
              <span className="mes-dept-pill is-muted">{people.length} 人</span>
            </div>
            <div className="mes-heat-card-meta">
              {!!values.length && <span>均值 <b>{format(Number(mean.toFixed(2)))}</b></span>}
              <span>合计 <b>{format(Number(groupTotal.toFixed(2)))}</b></span>
              {hasSpread && <span className="mes-heat-mini-scale">
                {format(low)}
                <i style={{background: `linear-gradient(to right, ${coolLow}, ${coolMid} 35%, ${coolHigh} 68%, ${coolAccent} 85%, ${coolPeak})`}} />
                {format(high)}
              </span>}
            </div>
          </header>
          <div role="table" aria-label={group.label + '每日' + metrics[metric]} style={{gridTemplateColumns: tracks}}
            className="mes-heat-grid">
            <div role="row" className="mes-heat-row is-head">
              <span role="columnheader" className="mes-heat-sticky-col">{narrow ? '生产日' : '姓名'}</span>
              {columns.map((label, i) => <span key={i} role="columnheader">{label}</span>)}
              {!narrow && <span role="columnheader" className="mes-heat-total-head">合计</span>}
            </div>
            {labels.map((label, i) => <div role="row" key={i} className="mes-heat-row">
              <span role="rowheader" className="mes-heat-sticky-col is-label" title={label}>{label}</span>
              {columns.map((_, j) => narrow ? cell(j, i) : cell(i, j))}
              {!narrow && totalCell(i)}
            </div>)}
            {narrow && <div role="row" className="mes-heat-row is-summary">
              <span role="rowheader" className="mes-heat-sticky-col is-label">合计</span>
              {people.map((_, i) => totalCell(i))}
            </div>}
          </div>
        </section>;
      })}
    </div>

    <div className="mes-heat-footer">
      <span className="mes-heat-key"><i className="is-empty" />— 无记录</span>
      <span className="mes-heat-key"><i className="is-zero" />0 已报零值</span>
      <span className="mes-heat-key"><i className="is-missing" />缺 未填数值</span>
      <span>点任意格子可查看该员工当日明细</span>
      {ignored > 0 && <span>{ignored} 条缺工号或生产日</span>}
    </div>
  </figure>;
}
