'use client';

import {useId, useMemo} from 'react';
import {ArrowRight, Building2, Clock, GitBranch, Layers, UsersRound} from 'lucide-react';
import {mesText, type MesRow} from '@/lib/mes-dashboard';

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

function parseClockMinutes(value: unknown): number | null {
  const text = mesText(value);
  const match = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]), s = Number(match[3] || 0);
  if (h > 24 || m > 59 || s > 59) return null;
  return Math.min(1440, h * 60 + m + s / 60);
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
  dateLabel?: string;
  onSelect: (bucket: VisualBucket) => void;
}) {
  const segments = useMemo(() => {
    const list: {start: number; end: number; row: MesRow; light: ReturnType<typeof resolveLight>}[] = [];
    for (const row of rows) {
      const s = parseClockMinutes(row.startTime);
      const e = parseClockMinutes(row.endTime);
      if (s === null) continue;
      const end = e !== null && e > s ? e : Math.min(1440, s + 15);
      list.push({start: s, end, row, light: resolveLight(row.color)});
    }
    return list.sort((a, b) => a.start - b.start);
  }, [rows]);

  const byColor = useMemo(() => {
    const map = new Map<string, {label: string; color: string; minutes: number; rows: MesRow[]}>();
    for (const seg of segments) {
      const item = map.get(seg.light.label) ?? {label: seg.light.label, color: seg.light.color, minutes: 0, rows: []};
      item.minutes += Math.max(0, seg.end - seg.start);
      item.rows.push(seg.row);
      map.set(seg.light.label, item);
    }
    return [...map.values()];
  }, [segments]);

  if (!segments.length) return <p className="pmc-dash-empty">暂无可绘制时间轴的灯色分段记录。</p>;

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
          <b>{formatDurationHM(item.minutes * 60)}</b>
        </button>)}
      </div>
    </div>
    <div className="mes-timeline-track" role="list" aria-label="24 小时灯色时间轴">
      {segments.map((seg, idx) => {
        const left = (seg.start / 1440) * 100;
        const width = Math.max(0.8, ((seg.end - seg.start) / 1440) * 100);
        const startLabel = mesText(seg.row.startTime).slice(-8, -3) || '';
        const endLabel = mesText(seg.row.endTime).slice(-8, -3) || '';
        const title = `${seg.light.label} · ${startLabel}${endLabel ? ' - ' + endLabel : ''}（${formatDurationHM((seg.end - seg.start) * 60)}）`;
        return <button key={idx} type="button" role="listitem"
          className={'mes-timeline-seg ' + seg.light.cls}
          style={{left: `${left}%`, width: `${width}%`, background: seg.light.color}}
          title={title} aria-label={title}
          onClick={() => onSelect({key: String(idx), label: title, value: 1, rows: [seg.row], color: seg.light.color})} />;
      })}
    </div>
    <div className="mes-timeline-ticks" aria-hidden="true">
      <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
    </div>
  </div>;
}

export function CraftFlowChart({rows, onSelect}: {
  rows: MesRow[];
  onSelect: (bucket: VisualBucket) => void;
}) {
  const routes = useMemo(() => {
    const map = new Map<string, MesRow[]>();
    for (const row of rows) {
      const name = mesText(row.routingsName) || '默认工艺路线';
      const list = map.get(name) ?? [];
      list.push(row);
      map.set(name, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (Number(a.procedureOrder) || 0) - (Number(b.procedureOrder) || 0));
    }
    return [...map.entries()];
  }, [rows]);

  const head = rows[0];
  const materialTitle = [mesText(head?.materialNo), mesText(head?.materialDesc), mesText(head?.materialSpec)].filter(Boolean).join(' · ');

  return <div className="mes-craft-wrap">
    {materialTitle && <div className="mes-craft-material">
      <Layers size={14} aria-hidden="true" />
      <strong>{materialTitle}</strong>
      {mesText(head?.unit) && <span className="mes-dept-pill is-muted">单位：{mesText(head?.unit)}</span>}
    </div>}
    {routes.map(([routeName, steps]) => (
      <section key={routeName} className="mes-craft-route" aria-label={routeName}>
        <div className="mes-craft-route-head">
          <span><GitBranch size={13} aria-hidden="true" /><strong>{routeName}</strong></span>
          <span className="muted">{steps.length} 道工序</span>
        </div>
        <div className="mes-craft-steps">
          {steps.map((step, idx) => {
            const name = mesText(step.procedureName) || mesText(step.procedureNo) || `工序 ${idx + 1}`;
            const order = typeof step.procedureOrder === 'number' ? step.procedureOrder : idx + 1;
            const dept = [mesText(step.departmentName), mesText(step.tdepartmentName)].filter(Boolean).join(' / ');
            const qty = typeof step.singleTripQty === 'number' ? `${fmt(step.singleTripQty)} 件/趟` : '';
            const time = typeof step.singleTripTime === 'number' ? formatDurationHM(step.singleTripTime) : '';
            return <div key={idx} className="mes-craft-step-wrap">
              <button type="button" className="mes-craft-step"
                onClick={() => onSelect({key: routeName + ':' + idx, label: `${routeName} · ${name}`, value: 1, rows: [step], color: 'var(--pmc-chart-main)'})}>
                <div className="mes-craft-step-top">
                  <span className="mes-craft-seq">{order}</span>
                  <strong title={name}>{name}</strong>
                </div>
                {dept && <span className="mes-craft-dept" title={dept}>{dept}</span>}
                {(qty || time) && <div className="mes-craft-specs">
                  {qty && <span>{qty}</span>}
                  {time && <span>{time}</span>}
                </div>}
              </button>
              {idx < steps.length - 1 && <ArrowRight size={14} className="mes-craft-arrow" aria-hidden="true" />}
            </div>;
          })}
        </div>
      </section>
    ))}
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
      const res = mesText(row.resultName);
      const entry = map.get(proc) ?? {name: proc, pass: 0, fail: 0, other: 0, rows: []};
      entry.rows.push(row);
      if (/合格|通过|OK/i.test(res) && !/不合格|异常|NG/i.test(res)) entry.pass++;
      else if (/不合格|不良|异常|报废|NG/i.test(res)) entry.fail++;
      else entry.other++;
      map.set(proc, entry);
    }
    return [...map.values()].sort((a, b) => b.fail - a.fail || b.rows.length - a.rows.length).slice(0, 12);
  }, [rows]);

  if (!items.length) return <p className="pmc-dash-empty">暂无按工序统计的检验批数据。</p>;

  return <div className="mes-qa-matrix">
    {items.map(item => {
      const total = item.rows.length;
      const passRate = total ? (item.pass / total) * 100 : 0;
      const failRate = total ? (item.fail / total) * 100 : 0;
      const otherRate = Math.max(0, 100 - passRate - failRate);
      return <button key={item.name} type="button" className="mes-qa-row"
        onClick={() => onSelect({key: item.name, label: item.name, value: total, rows: item.rows, color: 'var(--pmc-chart-main)'})}>
        <div className="mes-qa-head">
          <strong title={item.name}>{item.name}</strong>
          <div className="mes-qa-nums">
            <span className={item.fail > 0 ? 'mes-dept-pill is-late' : 'mes-dept-pill is-ok'}>
              合格率 {passRate.toFixed(1)}%
            </span>
            <span className="muted">{total} 批{item.fail > 0 ? ` · 不良 ${item.fail}` : ''}</span>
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

export function OrgDepartmentTree({departments, users, onSelectDept}: {
  departments: MesRow[];
  users: MesRow[];
  onSelectDept: (name: string, staffRows: MesRow[], deptRows: MesRow[]) => void;
}) {
  const tree = useMemo(() => {
    const staffByDept = new Map<string, MesRow[]>();
    for (const u of users) {
      const d = mesText(u.departmentName) || '未分配部门';
      const list = staffByDept.get(d) ?? [];
      list.push(u);
      staffByDept.set(d, list);
    }
    const byId = new Map<string, MesRow>();
    const children = new Map<string, MesRow[]>();
    for (const dept of departments) {
      const did = mesText(dept.did);
      if (did) byId.set(did, dept);
    }
    const roots: MesRow[] = [];
    for (const dept of departments) {
      const pid = mesText(dept.parentDid);
      if (pid && byId.has(pid) && pid !== mesText(dept.did)) {
        const list = children.get(pid) ?? [];
        list.push(dept);
        children.set(pid, list);
      } else {
        roots.push(dept);
      }
    }
    return {roots, children, staffByDept};
  }, [departments, users]);

  if (!departments.length) return <p className="pmc-dash-empty">暂无部门数据。</p>;

  function renderCard(dept: MesRow, depth = 0) {
    const did = mesText(dept.did);
    const name = mesText(dept.departmentName) || '未命名部门';
    const staff = tree.staffByDept.get(name) ?? [];
    const subs = tree.children.get(did) ?? [];
    const positions = new Map<string, number>();
    for (const u of staff) {
      const pos = mesText(u.position);
      if (pos) positions.set(pos, (positions.get(pos) ?? 0) + 1);
    }
    const topPositions = [...positions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return <div key={did || name} className={'mes-org-node' + (depth > 0 ? ' is-child' : '')}>
      <button type="button" className="mes-org-card" onClick={() => onSelectDept(name, staff, [dept])}>
        <div className="mes-org-card-top">
          <span className="mes-org-name"><Building2 size={13} aria-hidden="true" /><strong>{name}</strong></span>
          <span className="mes-dept-pill is-brand"><UsersRound size={11} aria-hidden="true" />{staff.length} 人</span>
        </div>
        {topPositions.length > 0 && <div className="mes-org-positions">
          {topPositions.map(([pos, count]) => <span key={pos} className="mes-dept-pill is-muted">{pos} {count}</span>)}
        </div>}
      </button>
      {subs.length > 0 && <div className="mes-org-children">{subs.map(child => renderCard(child, depth + 1))}</div>}
    </div>;
  }

  return <div className="mes-org-tree">{tree.roots.map(root => renderCard(root, 0))}</div>;
}
