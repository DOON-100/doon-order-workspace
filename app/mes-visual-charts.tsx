'use client';

import {useId, useMemo} from 'react';
import {ArrowRight, Building2, Clock, GitBranch, Layers, UsersRound} from 'lucide-react';
import {mesNumber, mesText, type MesRow} from '@/lib/mes-dashboard';
import {mesCraftRoutes, mesInspectionVerdict, mesLightSegments} from '@/lib/mes-admin-analytics';
import type {MesDepartmentGroup, MesDepartmentStaff} from '@/lib/mes-organization';

export type VisualBucket = {key: string; label: string; value: number; rows: MesRow[]; color: string; hint?: string};

const fmt = (n: number) => n.toLocaleString('zh-CN', {maximumFractionDigits: 2});

export function formatDurationHM(seconds: unknown) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds === 0) return '0分钟';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes <= 0) return '不足1分钟';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0 && mins > 0) return `${hours}小时${mins}分`;
  if (hours > 0) return `${hours}小时`;
  return `${mins}分钟`;
}

function clockLabel(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}

const LIGHT_MAP: Record<string, {label: string; cls: string; color: string}> = {
  '001': {label: '绿灯', cls: 'is-green', color: 'var(--pmc-chart-safe)'},
  '绿灯': {label: '绿灯', cls: 'is-green', color: 'var(--pmc-chart-safe)'},
  'green': {label: '绿灯', cls: 'is-green', color: 'var(--pmc-chart-safe)'},
  '010': {label: '黄灯', cls: 'is-amber', color: 'var(--pmc-chart-warn)'},
  '黄灯': {label: '黄灯', cls: 'is-amber', color: 'var(--pmc-chart-warn)'},
  'yellow': {label: '黄灯', cls: 'is-amber', color: 'var(--pmc-chart-warn)'},
  '100': {label: '红灯', cls: 'is-red', color: 'var(--pmc-chart-late)'},
  '红灯': {label: '红灯', cls: 'is-red', color: 'var(--pmc-chart-late)'},
  'red': {label: '红灯', cls: 'is-red', color: 'var(--pmc-chart-late)'},
  '000': {label: '关灯', cls: 'is-off', color: 'var(--text-3)'},
  '关灯': {label: '关灯', cls: 'is-off', color: 'var(--text-3)'},
  'close': {label: '关灯', cls: 'is-off', color: 'var(--text-3)'},
};

function resolveLight(raw: unknown) {
  const key = mesText(raw).toLowerCase();
  return LIGHT_MAP[key] || {label: mesText(raw) || '未知', cls: 'is-off', color: 'var(--text-3)'};
}

export function TrendAreaChart({buckets, unit, measure, activeKey, onSelect}: {
  buckets: VisualBucket[];
  unit: string;
  measure?: string;
  activeKey?: string;
  onSelect: (bucket: VisualBucket) => void;
}) {
  const toneVar = measure === 'allocatedHours' ? 'var(--pmc-chart-safe)' : 'var(--pmc-chart-main)';
  const gradId = 'mes-area-' + useId().replace(/:/g, '');
  const W = 680, H = 168, padL = 38, padR = 18, padT = 20, padB = 28;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const maxVal = Math.max(1, ...buckets.map(b => Math.max(0, b.value)));
  const minVal = Math.min(0, ...buckets.map(b => b.value));
  const span = maxVal - minVal || 1;
  const mean = buckets.reduce((s, b) => s + b.value, 0) / buckets.length;
  const peak = buckets.reduce((best, b) => b.value > best.value ? b : best, buckets[0]);
  const total = buckets.reduce((s, b) => s + b.value, 0);

  const coords = buckets.map((item, i) => {
    const x = buckets.length === 1 ? padL + innerW / 2 : padL + (i / (buckets.length - 1)) * innerW;
    const y = padT + innerH - ((item.value - minVal) / span) * innerH;
    return {item, x, y};
  });
  const baseY = padT + innerH - ((0 - minVal) / span) * innerH;
  const meanY = padT + innerH - ((mean - minVal) / span) * innerH;
  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length > 1
    ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${coords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`
    : '';
  const step = Math.max(1, Math.ceil(coords.length / 7));
  const axisLabel = (label: string) => /^\d{4}-\d{2}-\d{2}$/.test(label) ? label.slice(5) : label;

  return <div className="mes-trend-wrap">
    <div className="mes-trend-summary">
      <span>合计 <strong>{fmt(total)}</strong> {unit}</span>
      <span>均值 <strong>{fmt(mean)}</strong> {unit}</span>
      <span>峰值 <strong>{axisLabel(peak.label)}</strong>（{fmt(peak.value)} {unit}）</span>
    </div>
    <div className="mes-trend-canvas">
      <svg viewBox={`0 0 ${W} ${H}`} className="mes-trend-svg" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={toneVar} stopOpacity="0.26" />
            <stop offset="100%" stopColor={toneVar} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map(frac => {
          const gy = padT + innerH * (1 - frac);
          const gv = minVal + span * frac;
          return <g key={frac}>
            <line x1={padL} x2={W - padR} y1={gy} y2={gy} className="mes-trend-gridline" />
            <text x={padL - 6} y={gy + 3.5} textAnchor="end" className="mes-trend-axis">{fmt(gv)}</text>
          </g>;
        })}
        <line x1={padL} x2={W - padR} y1={meanY} y2={meanY} className="mes-trend-meanline" />
        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
        {coords.length > 1 && <path d={linePath} fill="none" stroke={toneVar} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
        {coords.map(({item, x}, i) => (i % step === 0 || i === coords.length - 1) && (
          <text key={item.key} x={x} y={H - 7} textAnchor="middle" className="mes-trend-axis">{axisLabel(item.label)}</text>
        ))}
      </svg>
      <div className="mes-trend-points">
        {coords.map(({item, x, y}) => {
          const isCurrent = activeKey !== undefined && activeKey === item.key;
          return (
            <button key={item.key} type="button" className={'mes-trend-hit' + (isCurrent ? ' is-current' : '')}
              style={{left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`}}
              aria-pressed={activeKey !== undefined ? isCurrent : undefined}
              title={item.hint || `${item.label} · ${fmt(item.value)} ${unit}`}
              aria-label={`${item.label} ${fmt(item.value)} ${unit}`}
              onClick={() => onSelect(item)}>
              <span className={'mes-trend-dot ' + (item.value < 0 ? 'seg-late' : 'seg-ok')} />
              {(item === peak || isCurrent) && <span className="mes-trend-peak">{fmt(item.value)}</span>}
            </button>
          );
        })}
      </div>
    </div>
    <div className="pmc-dash-legend">
      <span><i className="seg-ok" />{unit} · {buckets[0].label} 至 {buckets[buckets.length - 1].label}</span>
      <span className="mes-trend-mean-key"><i />虚线为均值（{fmt(mean)}）</span>
    </div>
  </div>;
}

export function TrilightTimelineChart({rows, deviceLabel, dateLabel, onSelect}: {
  rows: MesRow[];
  deviceLabel?: string;
  dateLabel: string;
  onSelect: (bucket: VisualBucket) => void;
}) {
  const {segments, incomplete} = useMemo(() => mesLightSegments(rows, dateLabel), [rows, dateLabel]);

  const byColor = useMemo(() => {
    const map = new Map<string, {label: string; color: string; seconds: number; rows: MesRow[]}>();
    for (const {row, start, end} of segments) {
      const {label, color} = resolveLight(row.color);
      const item = map.get(label) ?? {label, color, seconds: 0, rows: []};
      item.seconds += end - start;
      item.rows.push(row);
      map.set(label, item);
    }
    return [...map.values()];
  }, [segments]);

  const warning = incomplete > 0 && <p className="muted">{incomplete} 段时间缺失或无效，未计时。</p>;
  if (!segments.length) return warning || <p className="pmc-dash-empty">当天暂无灯色记录。</p>;

  return <div className="mes-timeline-wrap">
    <div className="mes-timeline-head">
      <span>
        <Clock size={13} aria-hidden="true" />
        {deviceLabel && <span className="mes-dept-pill is-brand">{deviceLabel}{dateLabel ? ' · ' + dateLabel : ''}</span>}
        <span>24 小时三色灯状态时间轴（共 {segments.length} 段）</span>
      </span>
      <div className="mes-timeline-chips">
        {byColor.map(item => <button key={item.label} type="button" className="mes-timeline-chip"
          onClick={() => onSelect({key: item.label, label: item.label, value: item.rows.length, rows: item.rows, color: item.color})}>
          <i style={{background: item.color}} />
          <span>{item.label}</span>
          <b>{formatDurationHM(item.seconds)}</b>
        </button>)}
      </div>
    </div>
    <div className="mes-timeline-track" role="list" aria-label="24 小时灯色时间轴">
      {segments.map((seg, idx) => {
        const light = resolveLight(seg.row.color);
        const left = seg.start / 86400 * 100;
        const width = (seg.end - seg.start) / 86400 * 100;
        const title = `${light.label} · ${clockLabel(seg.start)} - ${clockLabel(seg.end)}（${formatDurationHM(seg.end - seg.start)}）`;
        return <button key={idx} type="button" role="listitem"
          className={'mes-timeline-seg ' + light.cls}
          style={{left: `${left}%`, width: `${width}%`, background: light.color}}
          title={title} aria-label={title}
          onClick={() => onSelect({key: String(idx), label: title, value: 1, rows: [seg.row], color: light.color})} />;
      })}
    </div>
    <div className="mes-timeline-ticks" aria-hidden="true">
      <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
    </div>
    {warning}
  </div>;
}

export function CraftFlowChart({rows, onSelect}: {
  rows: MesRow[];
  onSelect: (bucket: VisualBucket) => void;
}) {
  const routes = useMemo(() => mesCraftRoutes(rows), [rows]);

  return <div className="mes-craft-wrap">
    {routes.map(({key, head, steps}) => {
      const material = [head.materialNo, head.materialDesc, head.materialSpec].map(mesText).filter(Boolean).join(' · ');
      const rid = mesText(head.rid);
      const routeName = mesText(head.routingsName) || '未命名路线';
      const label = [material, routeName, rid && 'ID ' + rid].filter(Boolean).join(' · ');
      return <section key={key} className="mes-craft-route" aria-label={label}>
        {material && <div className="mes-craft-material">
          <Layers size={14} aria-hidden="true" />
          <strong>{material}</strong>
          {mesText(head.unit) && <span className="mes-dept-pill is-muted">单位：{mesText(head.unit)}</span>}
        </div>}
        <div className="mes-craft-route-head">
          <span><GitBranch size={13} aria-hidden="true" /><strong>{routeName}</strong>{rid && <small>ID {rid}</small>}</span>
          <span className="muted">{steps.length} 道工序</span>
        </div>
        {steps.length > 0 && <div className="mes-craft-steps">
          {steps.map(([stepKey, params], idx) => {
            const step = params[0];
            const name = [step.procedureNo, step.procedureName].map(mesText).filter(Boolean).join(' · ') || '未命名工序';
            const order = mesNumber(step.procedureOrder);
            const lines = params.map(row => [row.departmentName, row.tdepartmentName].map(mesText).filter(Boolean).join(' / '));
            const dept = [...new Set(lines.filter(Boolean))].join('、');
            const qty = mesNumber(step.singleTripQty);
            const time = mesNumber(step.singleTripTime);
            return <div key={stepKey} className="mes-craft-step-wrap">
              <button type="button" className="mes-craft-step"
                onClick={() => onSelect({key: key + ':' + stepKey, label: label + ' · ' + name, value: 1, rows: params, color: 'var(--pmc-chart-main)'})}>
                <div className="mes-craft-step-top">
                  {order !== null && <span className="mes-craft-seq">{order}</span>}
                  <strong title={name}>{name}</strong>
                </div>
                {dept && <span className="mes-craft-dept" title={dept}>{dept}</span>}
                {params.length > 1 ? <span className="mes-craft-specs">{params.length} 条参数</span>
                : (qty !== null || time !== null) && <div className="mes-craft-specs">
                  {qty !== null && <span>单趟数量 {fmt(qty)}</span>}
                  {time !== null && <span>{formatDurationHM(time)}</span>}
                </div>}
              </button>
              {idx < steps.length - 1 && <ArrowRight size={14} className="mes-craft-arrow" aria-hidden="true" />}
            </div>;
          })}
        </div>}
      </section>;
    })}
  </div>;
}

export function InspectionMatrixChart({rows, onSelect}: {
  rows: MesRow[];
  onSelect: (bucket: VisualBucket) => void;
}) {
  const items = useMemo(() => {
    const map = new Map<string, {name: string; pass: number; fail: number; other: number; rows: MesRow[]}>();
    for (const row of rows) {
      const proc = mesText(row.procedure) || '未标注工序';
      const verdict = mesInspectionVerdict(row.resultName);
      const entry = map.get(proc) ?? {name: proc, pass: 0, fail: 0, other: 0, rows: []};
      entry.rows.push(row);
      entry[verdict]++;
      map.set(proc, entry);
    }
    return [...map.values()].sort((a, b) => b.fail - a.fail || b.rows.length - a.rows.length).slice(0, 12);
  }, [rows]);

  if (!items.length) return <p className="pmc-dash-empty">暂无按工序统计的检验批数据。</p>;

  return <div className="mes-qa-matrix">
    {items.map(item => {
      const total = item.rows.length;
      const passRate = (item.pass / total) * 100;
      const failRate = (item.fail / total) * 100;
      const otherRate = (item.other / total) * 100;
      return <button key={item.name} type="button" className="mes-qa-row"
        onClick={() => onSelect({key: item.name, label: item.name, value: total, rows: item.rows, color: 'var(--pmc-chart-main)'})}>
        <div className="mes-qa-head">
          <strong title={item.name}>{item.name}</strong>
          <div className="mes-qa-nums">
            <span className={'mes-dept-pill ' + (item.fail ? 'is-late' : item.other ? 'is-muted' : 'is-ok')}>
              {item.pass + item.fail ? '合格率 ' + passRate.toFixed(1) + '%' : '待判定'}
            </span>
            <span className="muted">{total} 批{item.fail > 0 ? ` · 不良 ${item.fail}` : ''}{item.other > 0 ? ` · 其他 ${item.other}` : ''}</span>
          </div>
        </div>
        <div className="mes-qa-bar" aria-hidden="true">
          {passRate > 0 && <i className="is-pass" style={{width: `${passRate}%`}} />}
          {failRate > 0 && <i className="is-fail" style={{width: `${failRate}%`}} />}
          {otherRate > 0 && <i className="is-other" style={{width: `${otherRate}%`}} />}
        </div>
      </button>;
    })}
    <div className="pmc-dash-legend">
      <span><i style={{background: 'var(--pmc-chart-safe)'}} />合格</span>
      <span><i style={{background: 'var(--pmc-chart-late)'}} />不良/不合格</span>
      <span><i style={{background: 'var(--border-strong)'}} />其他/待判定</span>
    </div>
  </div>;
}

export function OrgDepartmentTree({organization, onSelectDept}: {
  organization: MesDepartmentStaff;
  onSelectDept: (group: MesDepartmentGroup) => void;
}) {
  const tree = useMemo(() => {
    const children = new Map<string, MesDepartmentGroup[]>();
    for (const group of organization.groups) {
      const parent = group.parentKey ?? '';
      const list = children.get(parent) ?? [];
      list.push(group);
      children.set(parent, list);
    }
    return children;
  }, [organization]);

  if (!organization.groups.length) return <p className="pmc-dash-empty">暂无部门数据。</p>;

  function renderCard(group: MesDepartmentGroup) {
    const {key, label, staff, parentKey} = group;
    const subs = tree.get(key);
    const positions = new Map<string, number>();
    for (const u of staff) {
      const pos = mesText(u.position);
      if (pos) positions.set(pos, (positions.get(pos) ?? 0) + 1);
    }
    const topPositions = [...positions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return <div key={key} className={'mes-org-node' + (parentKey ? ' is-child' : '')}>
      <button type="button" className="mes-org-card" onClick={() => onSelectDept(group)}>
        <div className="mes-org-card-top">
          <span className="mes-org-name"><Building2 size={13} aria-hidden="true" /><strong className="break-all">{label}</strong></span>
          <span className="mes-dept-pill is-brand"><UsersRound size={11} aria-hidden="true" />{staff.length} 人</span>
        </div>
        {topPositions.length > 0 && <div className="mes-org-positions">
          {topPositions.map(([pos, count]) => <span key={pos} className="mes-dept-pill is-muted">{pos} {count}</span>)}
        </div>}
      </button>
      {subs && <div className="mes-org-children">{subs.map(renderCard)}</div>}
    </div>;
  }

  return <div className="mes-org-tree">{tree.get('')?.map(renderCard)}</div>;
}
