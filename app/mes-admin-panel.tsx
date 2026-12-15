'use client';

import {useEffect, useId, useMemo, useRef, useState, type ComponentType} from 'react';
import {RefreshCw, UsersRound} from 'lucide-react';
import {useQueries} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {mesAdminPages, type MesAdminPage} from '@/lib/mes-admin-pages';
import {mesAdminSources, type MesAdminInput, type MesAdminResult, type MesAdminSource} from '@/lib/mes-admin-sources';
import {mesDate, mesMachineColumns, mesMachineView, mesText, mesValue, type MesColumn, type MesDashboardData, type MesRow} from '@/lib/mes-dashboard';
import {mesActiveTasksByMachine, mesEmployeeLabels, mesRangeStart} from '@/lib/mes-dashboard-analytics';
import {mesCraftRoutes} from '@/lib/mes-admin-analytics';
import {mesDepartmentStaff, type MesDepartmentGroup, type MesDepartmentStaff} from '@/lib/mes-organization';
import {MesDailyOutput} from './mes-daily-output';
import {MesRangeButtons, recordRanges} from './mes-dashboard-ranges';
import {CraftFlowChart, formatDurationHM, InspectionMatrixChart, OrgDepartmentTree, TrendAreaChart, TrilightTimelineChart} from './mes-visual-charts';
import {getBusinessTeamScope} from './business-team-client';
import type {MesDeviceBoardProps} from './mes-dashboard-panel';
import {DashboardGrid, HealthChart, Kpi, dashboardWidgets, useDashboardLayout} from './dashboard-grid';
import {dateTime, Field, request} from './ui';

type PanelProps = {
  actorId: string;
  topic: MesAdminPage;
  data: MesDashboardData;
  Results: ComponentType<{rows: MesRow[]; columns: MesColumn[]; label: string}>;
  DeviceBoard: ComponentType<MesDeviceBoardProps>;
  onAccessDenied: () => void;
};
const refLabels = {machine: '设备', material: '物料', department: '部门名称'};
type Source = Pick<MesAdminSource, 'label' | 'columns'> & {key: MesAdminSource['key'] | 'fleet'; filter?: MesAdminSource['filter']};

type Chart = {title: string; mode: 'days' | 'rank' | 'share' | 'lights' | 'timeline' | 'craftFlow' | 'qaMatrix' | 'orgTree' | 'staff'; field: string; unit: string; measure?: string};
type DetailGroup = {key: string; label: string; rows: MesRow[]};
type Bucket = DetailGroup & {value: number; color: string};
const days = (title: string, field: string, unit: string, measure?: string): Chart => ({title, mode: 'days', field, unit, measure});
const rank = (title: string, field: string, unit: string, measure?: string): Chart => ({title, mode: 'rank', field, unit, measure});
const share = (title: string, field: string, unit: string): Chart => ({title, mode: 'share', field, unit});
const lights: Chart = {title: '灯色时长分布', mode: 'lights', field: 'sim', unit: ''};
const chartsBySource: Partial<Record<Source['key'], Chart[]>> = {
  fleet: [share('设备在线分布', 'onlineLabel', '台'), rank('各部门设备数量', 'departmentName', '台')],
  lightDay: [lights],
  lightChanges: [{title: '24 小时灯色时间轴', mode: 'timeline', field: 'color', unit: '段'}],
  pieceWork: [
    days('按生产日分配工时', 'productionDate', '工时', 'allocatedHours'),
    rank('各工种员工分配工时', 'employeeNo', '工时', 'allocatedHours'),
    days('每日计件记录', 'productionDate', '条'), rank('各工序计件记录', 'procedure', '条'),
  ],
  inspectionBatches: [
    share('检验结果分布', 'resultName', '批'),
    days('按日检验批次', 'inspectionTime', '批'),
    {title: '各工序质检合格率', mode: 'qaMatrix', field: 'procedure', unit: '批'},
  ],
  materialDetail: [{title: '物料工艺路线流程图', mode: 'craftFlow', field: 'routingsName', unit: '道'}],
  andonConfig: [rank('安灯配置分布', 'andonTitle', '项')],
  users: [{title: '部门人数分布', mode: 'staff', field: 'did', unit: '人'}, rank('职务人数分布', 'position', '人')],
  departments: [{title: '部门组织架构视图', mode: 'orgTree', field: 'parentDid', unit: '个'}],
};
const colors = ['var(--pmc-chart-main)', 'var(--pmc-chart-safe)', 'var(--pmc-chart-warn)', 'var(--pmc-chart-late)', 'var(--text-3)'];
const lightSeries = [
  ['greenTime', '绿灯', colors[1]], ['yellowTime', '黄灯', colors[2]],
  ['redTime', '红灯', colors[3]], ['closeTime', '关灯', colors[4]],
];
const format = (n: number) => n.toLocaleString('zh-CN', {maximumFractionDigits: 6});

function chartData(chart: Chart, rows: MesRow[], organization?: MesDepartmentStaff) {
  const {mode, field, measure} = chart;
  const grouped = new Map<string, Bucket>();
  const notes: string[] = [];
  if (mode === 'staff' && organization) {
    const {groups, unmatched} = organization;
    const buckets = groups.filter(g => g.staff.length).map(({key, label, staff}, i) =>
      ({key, label, value: staff.length, rows: staff, color: colors[i % colors.length]}));
    if (unmatched.length) buckets.push({key: 'unmatched', label: '部门待核实', value: unmatched.length, rows: unmatched, color: colors[4]});
    return {buckets: buckets.sort((a, b) => b.value - a.value), note: ''};
  }
  if (mode === 'lights') {
    for (const [key, label, color] of lightSeries) {
      const value = rows[0][key];
      if (typeof value === 'number' && value >= 0) grouped.set(key, {label, key, value, color, rows});
      else notes.push(label + '时长待核实');
    }
  } else if (mode === 'days' || mode === 'rank' || mode === 'share') {
    let unknownKey = 0, unknownValue = 0;
    for (const row of rows) {
      const key = mode === 'days' ? mesDate(row[field])
        : field === 'onlineLabel' && !mesText(row.sim) ? '未接入' : mesText(row[field]);
      if (!key && mode !== 'share') {unknownKey++; continue;}
      const value = measure ? row[measure] : 1;
      if (typeof value !== 'number' || !Number.isFinite(value)) {unknownValue++; continue;}
      const label = key || '未提供';
      const item = grouped.get(key) ?? {key, label, value: 0, rows: [] as MesRow[], color: key ? colors[grouped.size % colors.length] : colors[4]};
      item.value += value;
      item.rows.push(row);
      grouped.set(key, item);
    }
    if (unknownKey) notes.push(unknownKey + ' 条缺少' + (mode === 'days' ? '日期' : '分组信息') + '，未计入');
    if (unknownValue) notes.push(unknownValue + ' 条缺少分配工时，未计入');
  }
  const buckets = [...grouped.values()];
  if (mode === 'days') buckets.sort((a, b) => a.key.localeCompare(b.key));
  if (mode === 'rank' && !byPosition(chart)) buckets.sort((a, b) => b.value - a.value);
  return {buckets, note: notes.join('。')};
}

function QueryChart({chart, rows, organization, deviceLabel, dateLabel, onSelect, onSelectDept}: {
  chart: Chart;
  rows: MesRow[];
  organization?: MesDepartmentStaff;
  deviceLabel?: string;
  dateLabel: string;
  onSelect: (bucket: Bucket) => void;
  onSelectDept: (group: MesDepartmentGroup) => void;
}) {
  const {buckets, note} = useMemo(() => chartData(chart, rows, organization), [chart, rows, organization]);
  const {title, mode, unit} = chart;
  if (mode === 'timeline') {
    return <figure role="figure" aria-label={title} className="mes-query-chart">
      <TrilightTimelineChart rows={rows} deviceLabel={deviceLabel} dateLabel={dateLabel} onSelect={onSelect} />
    </figure>;
  }
  if (mode === 'craftFlow') {
    return <figure role="figure" aria-label={title} className="mes-query-chart">
      <CraftFlowChart rows={rows} onSelect={onSelect} />
    </figure>;
  }
  if (mode === 'qaMatrix') {
    return <figure role="figure" aria-label={title} className="mes-query-chart">
      <InspectionMatrixChart rows={rows} onSelect={onSelect} />
    </figure>;
  }
  if ((mode === 'orgTree' || mode === 'staff') && !organization) {
    return <p className="pmc-dash-empty">部门或员工数据暂不可用。</p>;
  }
  if (mode === 'orgTree' && organization) {
    return <figure role="figure" aria-label={title} className="mes-query-chart">
      <OrgDepartmentTree organization={organization} onSelectDept={onSelectDept} />
    </figure>;
  }
  const total = buckets.reduce((sum, bucket) => sum + bucket.value, 0);
  const trend = mode === 'days';
  const visible = trend ? buckets.slice(-14) : byPosition(chart) ? buckets : buckets.slice(0, 10);
  return <figure role="figure" aria-label={title} className="mes-query-chart" data-measure={chart.measure}>
    {mode === 'lights' && deviceLabel && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="mes-dept-pill is-brand">{deviceLabel}{dateLabel ? ' · ' + dateLabel : ''}</span>
      <span>单台设备当日三色灯时长占比</span>
    </div>}
    {!buckets.length ? <p className="pmc-dash-empty">暂无可统计数据。</p>
      : byPosition(chart) ? <PositionGroups buckets={buckets} unit={unit} onSelect={onSelect} />
      : (mode === 'share' || mode === 'lights') && buckets.length <= 6 ? (
        <HealthChart buckets={buckets} total={total} unit={unit} ariaLabel={title}
          format={mode === 'lights' ? formatDurationHM : format}
          totalLabel={mode === 'lights' ? '已知时长' : '合计（' + unit + '）'} onSelect={onSelect} />
      ) : trend ? (
        <TrendAreaChart buckets={visible} unit={unit} measure={chart.measure} onSelect={onSelect} />
      ) : <BarList buckets={visible} unit={unit} onSelect={onSelect} />}
    {buckets.length > visible.length && <p className="muted">{trend ? '展示最近 14 个有记录的日期' : '展示前 10 项'}，共 {buckets.length} 项。</p>}
    {note && <p className="muted">{note}</p>}
  </figure>;
}

function knownRefs(filter: MesAdminSource['filter'], data: MesDashboardData) {
  const refs = new Map<string, string>();
  function add(value: unknown, ...fields: unknown[]) {
    const id = mesText(value);
    if (!id) return;
    const label = [...fields.map(mesText).filter(Boolean), id].join(' · ');
    refs.set(label, id);
  }
  if (filter === 'machine') {
    for (const row of data.machines) add(row.mid, row.machineName, row.machineNo);
  } else if (filter === 'material') {
    for (const row of data.craftHours ?? []) add(row.mtid, row.materialDesc, row.materialNo, row.materialSpec);
  } else if (filter === 'department') {
    for (const rows of [data.machines, data.schedules, data.reports]) for (const row of rows) add(row.departmentName);
  }
  return refs;
}

function QuerySummary({source, rows, organization, onOpen}: {
  source: Source; rows: MesRow[]; organization?: MesDepartmentStaff; onOpen?: () => void
}) {
  const stats = useMemo(() => {
    const metrics = new Map<string, string>();
    const first = rows[0];
    if (source.key === 'machineCount') metrics.set('设备数量', mesValue(first.count));
    else if (source.key === 'lightCurrent') {
      metrics.set('实时灯色', mesValue(mesMachineView(first).lightLabel));
      metrics.set('是否在线', mesValue(first.onLineStatus));
      metrics.set('更新时间', mesValue(first.updateDate));
    } else if (source.key === 'lightDay' || source.key === 'lightDuration') {
      for (const col of source.columns) if (col.type === 'number') {
        const val = first[col.key];
        metrics.set(col.label.replace(/（秒）$/, ''), typeof val === 'number' ? formatDurationHM(val) : mesValue(val));
      }
    } else if (source.key === 'pulseCount') {
      for (const col of source.columns) if (col.type === 'number') metrics.set(col.label, mesValue(first[col.key]));
    } else metrics.set(source.label, rows.length.toLocaleString('zh-CN') + ' 条');
    for (const [key, label] of [
      ['machineNo', '涉及设备'], ['employeeNo', '涉及员工'], ['departmentName', '涉及部门'],
      ['workorderNo', '涉及工单'], ['materialNo', '涉及物料'], ['procedureName', '涉及工序'],
    ]) {
      if (!source.columns.some(column => column.key === key)) continue;
      if (key === 'departmentName' && source.key === 'users') {
        const departments = new Set(rows.map(row => organization?.departmentById(row.did)));
        metrics.set(label, departments.has(undefined) ? '待核实' : format(departments.size));
        continue;
      }
      if (key === 'departmentName' && source.key === 'departments') {
        metrics.set(label, format(rows.length));
        continue;
      }
      if (key === 'procedureName' && source.key === 'materialDetail') {
        metrics.set(label, format(mesCraftRoutes(rows).reduce((n, route) => n + route.steps.length, 0)));
        continue;
      }
      const distinct = new Set(rows.map(row => mesText(row[key])).filter(Boolean));
      if (distinct.size) metrics.set(label, distinct.size.toLocaleString('zh-CN'));
    }
    if (source.key === 'pieceWork') {
      const values = rows.map(row => row.allocatedHours).filter((n): n is number => typeof n === 'number');
      metrics.set('已知分配工时', values.length ? format(values.reduce((a, b) => a + b, 0)) : '未提供');
    }
    return [...metrics];
  }, [source, rows, organization]);
  if (onOpen) return stats.map(([label, value]) => label !== source.label && <Kpi key={label} label={label}
    value={value} hint={'查看' + source.label + '明细'} onClick={onOpen} />);
  return <div className="mes-order-banner">
    {stats.map(([label, value]) => <div className="mes-plan-stat" key={label}>
      <span>{label}</span><strong>{value}</strong>
    </div>)}
  </div>;
}

const fleet: Source = {key: 'fleet', label: '设备台账', columns: mesMachineColumns};
type SourceResult = {
  source: Source;
  rows?: MesRow[];
  syncedAt?: string;
  error?: string;
  waiting?: string;
};

function headline({source, rows, error, waiting}: SourceResult) {
  if (error || waiting || !rows) return {value: '—', summary: error ? '读取失败' : waiting || '正在读取…'};
  const first = rows[0];
  if (!first) return {value: '0', summary: '暂无记录'};
  switch (source.key) {
    case 'machineCount': return {value: mesValue(first.count), unit: '台'};
    case 'machineDetail': return {value: mesValue(first.machineNo), summary: mesValue(first.machineName)};
    case 'lightCurrent': return {value: mesValue(mesMachineView(first).lightLabel), summary: mesValue(first.updateDate)};
    case 'lightDay':
    case 'lightDuration': {
      const val = first.greenTime;
      return {value: typeof val === 'number' ? formatDurationHM(val) : mesValue(val), summary: '绿灯时长'};
    }
    case 'pulseCount': return {value: mesValue(first.countSize), unit: '次'};
    default: return {value: format(rows.length), unit: source.key === 'fleet' ? '台' : '条'};
  }
}

function sourceInput(source: MesAdminSource, ref: string, start: string, end: string): MesAdminInput {
  const input: MesAdminInput = {source: source.key};
  if (source.filter === 'period') return {...input, start, end};
  if (source.filter === 'light' && source.key !== 'lightCurrent') return {...input, ref, start};
  return source.filter ? {...input, ref} : input;
}

export default function MesAdminPanel({topic, actorId, data, Results, DeviceBoard, onAccessDenied}: PanelProps) {
  const sources = useMemo(() => mesAdminSources.filter(s => s.group === topic), [topic]);
  const period = sources.some(s => s.filter === 'period');
  const target = sources.map(s => s.filter).find(f => f === 'machine' || f === 'material' || f === 'department');
  const refLabel = target ? refLabels[target] : '';
  const refs = useMemo(() => knownRefs(target, data), [target, data]);
  const listId = useId();
  const [choice, setChoice] = useState<string>();
  const hasDevices = target === 'machine';
  const devices = data.machines;
  const [scope, setScope] = useState<'all' | 'connected' | 'active'>('all');
  const selected = choice ?? (hasDevices ? '' : refs.keys().next().value ?? '');
  const [typed, setTyped] = useState('');
  const ref = refs.get(selected) ?? (typed === selected && (!hasDevices || !devices.length) ? selected.trim() : '');
  const sim = hasDevices && ref ? mesText(devices.find(row => mesText(row.mid) === ref)?.sim) : '';
  const today = mesDate(Date.now());
  const [lightDay, setLightDay] = useState<string>();
  const selectedDevice = hasDevices && ref ? devices.find(row => mesText(row.mid) === ref) : undefined;
  const selectedDeviceLabel = selectedDevice
    ? [mesText(selectedDevice.machineName), mesText(selectedDevice.machineNo)].filter(Boolean).join(' · ')
    : selected;
  const activeLightDay = lightDay ?? today;
  const [dates, setDates] = useState<keyof typeof recordRanges | {start: string; end: string}>('all');
  const {start, end} = typeof dates === 'string'
    ? {start: period ? mesRangeStart(dates, today) || '2026-06-01' : today, end: today}
    : dates;
  const invalidDate = period && (!start || !end || start > end);
  const [selection, setSelection] = useState<{key: string; bucket?: DetailGroup; origin?: MesRow[]}>();
  const records = useRef<HTMLDivElement>(null);
  const interval = data.syncIntervalSeconds ? data.syncIntervalSeconds * 1000 : false;

  useEffect(() => {
    if (hasDevices && devices.length || refs.has(selected)) return;
    const timer = setTimeout(() => setTyped(selected), 500);
    return () => clearTimeout(timer);
  }, [refs, selected, hasDevices, devices.length]);

  const requests = sources.map(source => {
    const input = source.filter === 'light'
      ? sourceInput(source, sim, lightDay ?? today, end)
      : sourceInput(source, ref, start, end);
    const waiting = source.filter === 'period' && invalidDate ? '请检查日期'
      : 'start' in input && !input.start ? '请选择日期'
      : 'ref' in input && !input.ref ? '请选择' + refLabel : '';
    return {source, input, waiting};
  });
  const queries = useQueries({queries: requests.map(({input, waiting}) => ({
    queryKey: ['mes-admin-query', actorId, input],
    gcTime: 0,
    enabled: !waiting && data.canRefresh && !getBusinessTeamScope(),
    refetchInterval: interval,
    queryFn: async ({signal}: {signal: AbortSignal}) => {
      const result: MesAdminResult = await request('mes-admin-query', input, {signal});
      if (!Array.isArray(result?.rows) || result.total !== result.rows.length) throw Error('MES 未返回完整结果。');
      return result;
    },
  }))});
  const denied = queries.some(q => [401, 403, 409].includes((q.error as {status?: number} | null)?.status ?? 0));
  useEffect(() => {if (denied) onAccessDenied();}, [denied, onAccessDenied]);

  const items: SourceResult[] = requests.map(({source, waiting}, i) => ({
    source, waiting, rows: queries[i].isError ? undefined : queries[i].data?.rows,
    syncedAt: queries[i].data?.syncedAt, error: queries[i].error?.message,
  }));
  const usersItem = items.find(item => item.source.key === 'users');
  const departments = items.find(item => item.source.key === 'departments')?.rows;
  const users = usersItem?.rows;
  const organization = useMemo(() => departments && users && mesDepartmentStaff(departments, users), [departments, users]);
  const activeItem = items.find(item => item.source.key === 'activeTasks');
  const pieceWork = items.find(item => item.source.key === 'pieceWork');
  const activeRows = activeItem?.rows;
  const tasks = useMemo(() => mesActiveTasksByMachine(data, activeRows ?? []), [data, activeRows]);
  const matchedTasks = useMemo(() => Array.from(tasks.values()).flat(), [tasks]);
  if (activeItem && activeRows) activeItem.rows = matchedTasks;
  const connected = useMemo(() => devices.filter(row => mesText(row.sim)), [devices]);
  const shown = scope === 'connected' ? connected : scope === 'active' ? devices.filter(row => tasks.has(mesText(row.mid))) : devices;
  const scopeLabel = scope === 'connected' ? '已接入' : scope === 'active' ? '加工中' : '';
  const fleetItem: SourceResult = {source: fleet, rows: devices, syncedAt: data.sourceStatus.machines?.lastSuccessAt || data.lastSuccessAt};
  if (hasDevices) items.unshift(fleetItem);
  const lightStatus = data.sourceStatus.trilights;
  const staleLights = lightStatus?.state !== 'current' || !!data.lastError;
  const lightTitle = !staleLights ? '实时状态' : lightStatus?.lastSuccessAt ? '上次快照' : '暂无状态';
  const widgets = useMemo(() => {
    const definitions: Record<string, [string, number]> = {};
    if (hasDevices) {
      definitions.devices = [lightTitle, 12];
      definitions.lights = ['三色灯明细', 12];
    }
    definitions.summary = [hasDevices ? '设备记录' : '数据概览', 12];
    if (sources.some(source => source.key === 'pieceWork')) definitions.dailyOutput = ['每日个人产出', 12];
    const charts = new Map<string, {chart: Chart; key: Source['key']}>();
    for (const {key} of hasDevices ? [fleet, ...sources] : sources) {
      chartsBySource[key]?.forEach((chart, i) => {
        const id = key + '-' + i;
        charts.set(id, {chart, key});
      });
    }
    const fullWidth = (chart: Chart) => byPosition(chart) || chart.mode === 'timeline' || chart.mode === 'craftFlow' || chart.mode === 'orgTree';
    for (const [id, {chart}] of charts) if (fullWidth(chart)) definitions[id] = [chart.title, 12];
    for (const [id, {chart}] of charts) if (!fullWidth(chart)) definitions[id] = [chart.title, 6];
    definitions.records = ['数据明细', 12];
    return {...dashboardWidgets(definitions), charts};
  }, [sources, hasDevices, lightTitle]);
  const dashboard = useDashboardLayout('doon:mes-page:' + actorId + ':' + topic, widgets.defaults, widgets.labels, 'mes');
  const current = items.find(item => item.source.key === selection?.key && !item.waiting)
    ?? (hasDevices ? fleetItem : undefined)
    ?? items.find(item => item.source.key !== 'machineCount' && item.source.key !== 'fleet' && item.rows?.length)
    ?? items.find(item => item.rows?.length);
  const bucket = selection?.origin === current?.rows ? selection?.bucket : undefined;
  const populated = [...widgets.charts].filter(([, {key, chart}]) =>
    !(key === 'fleet' && staleLights && chart.field === 'onlineLabel')
    && items.some(item => item.source.key === key && item.rows?.length));
  const loading = queries.some(q => q.isFetching);
  function openRows(item: SourceResult, bucket?: DetailGroup) {
    setSelection({key: item.source.key, bucket, origin: bucket && item.rows});
    if (!records.current) dashboard.updateLayout(layout => layout.map(w => w.id === 'records' ? {...w, hidden: false} : w));
    requestAnimationFrame(() => records.current?.focus());
  }
  const dateControls = period && <>
    <MesRangeButtons labels={recordRanges} value={typeof dates === 'string' ? dates : undefined} onChange={setDates} />
    <Field label="开始日期">
      <Input type="date" aria-label="开始日期" value={start} onChange={e => setDates({start: e.target.value, end})} />
    </Field>
    <Field label="结束日期">
      <Input type="date" aria-label="结束日期" value={end} onChange={e => setDates({start, end: e.target.value})} />
    </Field>
  </>;
  function renderWidget(id: string) {
    if (id === 'dailyOutput') return pieceWork?.rows?.length ? <MesDailyOutput key={start + end}
      rows={pieceWork.rows} start={start} end={end} selected={bucket?.key}
      onSelect={detail => openRows(pieceWork, detail)} /> : null;
    if (id === 'devices') return <>
      {data.sourceStatus.machines?.state !== 'current' && <p className="notice">{data.sourceStatus.machines?.message || '设备台账未更新'}</p>}
      <DeviceBoard key={scope} compact scopeLabel={scopeLabel} selectedId={ref} rows={shown} stale={staleLights}
        tasks={tasks} onReset={() => setScope('all')}
        onViewRows={(rows, label) => openRows(fleetItem, label ? {key: label, label, rows} : undefined)}
        onOpen={row => {
          const code = mesText(row.mid);
          const label = Array.from(refs).find(([, value]) => value === code)?.[0];
          const item = items.find(i => i.source.key === 'machineDetail');
          if (label && item) {
            setChoice(label);
            openRows(item);
          }
        }} />
    </>;
    if (id === 'summary' || id === 'lights') return <>
      {id === 'lights' && <div className="mes-lights-bar">
        <div className="flex flex-wrap items-center gap-2">
          {selectedDeviceLabel && <span className="mes-dept-pill is-brand">{selectedDeviceLabel} · {activeLightDay}</span>}
          <label className="mes-lights-date">
            <span>历史记录</span>
            <Input type="date" className="h-8 w-36" aria-label="查询日期" value={activeLightDay} onChange={e => setLightDay(e.target.value)} />
          </label>
        </div>
        <span className="muted">当前仅展示该设备的单日三色灯时长、分段灯色变化与脉冲计数</span>
      </div>}
      <div className="pmc-dash-kpis">
        {items.filter(({source, waiting}) => !hasDevices || (source.key !== 'machineCount' && !waiting && (source.filter === 'light') === (id === 'lights'))).map(item => <Kpi key={item.source.key} label={item.source.label} {...headline(item)}
          tone={item.error ? 'danger' : item.rows?.length ? 'brand' : undefined}
          hint={'查看' + item.source.label + '明细'} onClick={() => openRows(item)} />)}
        {!!pieceWork?.rows?.length && <QuerySummary source={pieceWork.source} rows={pieceWork.rows} onOpen={() => openRows(pieceWork)} />}
      </div>
    </>;
    if (id === 'records' && current) {
      const {source, rows} = current;
      return <div className="min-w-0 space-y-3" tabIndex={-1} ref={records}>
        <div className="mes-records-head">
          <div className="mes-records-title">
            <strong>{source.label}</strong>
            {bucket && <span className="mes-dept-pill is-brand">{bucket.label} · {format(bucket.rows.length)} 条</span>}
          </div>
          <div className="mes-records-meta">
            {current.syncedAt && <span className="muted">更新于 {dateTime(current.syncedAt)}</span>}
            {bucket && <Button type="button" variant="outline" size="sm" onClick={() => openRows(current)}>查看全部明细</Button>}
          </div>
        </div>
        {!rows?.length ? <p className="subtitle">{current.error || current.waiting || (rows ? '当前范围暂无记录。' : '正在读取…')}</p> : <>
          {(bucket || !pieceWork) && <QuerySummary source={source} rows={bucket?.rows ?? rows} organization={organization} />}
          <Results key={[source.key, current.syncedAt, bucket?.key].join(':')} rows={bucket?.rows ?? rows} columns={source.columns} label={source.label} />
        </>}
      </div>;
    }
    const entry = widgets.charts.get(id);
    const item = items.find(i => i.source.key === entry?.key);
    return entry && item?.rows?.length ? <QueryChart chart={entry.chart} rows={item.rows} organization={organization}
      deviceLabel={selectedDeviceLabel || undefined} dateLabel={activeLightDay}
      onSelect={bucket => openRows(item, bucket)}
      onSelectDept={({key, label, staff, department}) => {
        if (usersItem && staff.length) openRows(usersItem, {key, label, rows: staff});
        else openRows(item, {key, label, rows: [department]});
      }} /> : null;
  }

  if (denied || getBusinessTeamScope()) return null;
  return <section aria-label={mesAdminPages[topic]} className="pmc-dash mes-query-board" data-mes-topic={topic}>
    <div className="pmc-dash-bar">
      <div className="pmc-dash-bar-left mes-query-controls">
        {hasDevices && <div className="pmc-dash-seg" role="group" aria-label="设备范围">
          <button type="button" className={scope === 'all' ? 'is-active' : ''} aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}>全部设备 {devices.length}</button>
          <button type="button" className={scope === 'connected' ? 'is-active' : ''} aria-pressed={scope === 'connected'}
            aria-label="只看已接入" onClick={() => setScope('connected')}>已接入三色灯 {connected.length}</button>
          <button type="button" className={scope === 'active' ? 'is-active' : ''} aria-pressed={scope === 'active'}
            onClick={() => setScope('active')}>加工中 {activeRows ? tasks.size : '—'}</button>
        </div>}
        {refLabel && (!hasDevices || !devices.length) && <Field label={refLabel}>
          <Input aria-label={refLabel} list={listId} autoComplete="off" value={selected} onFocus={e => e.target.select()}
            onChange={e => setChoice(e.target.value)} placeholder={'选择或输入' + refLabel} />
          <datalist id={listId}>{Array.from(refs.keys(), label => <option key={label} value={label} />)}</datalist>
        </Field>}
        {dateControls}
        {dashboard.controls}
      </div>
      <div className="pmc-dash-bar-right">
        <span className="pmc-dash-asof" role="status">{loading ? '正在读取…' : interval ? '每 ' + format(interval / 60000) + ' 分钟更新' : '已关闭自动同步'}</span>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => {
          for (const q of queries) if (q.isEnabled) void q.refetch();
        }}><RefreshCw size={14} />刷新</Button>
      </div>
    </div>
    {hasDevices && selected && <div className="mes-selected-device-bar" role="region" aria-label="当前选中设备">
      <div className="mes-selected-device-info">
        <span className="mes-dept-pill is-brand">当前查看设备</span>
        <strong>{selected}</strong>
        {sim ? <span className="muted">三色灯已接入</span> : <span className="muted">未接入三色灯</span>}
      </div>
      <Button size="sm" variant="outline" onClick={() => {
        setChoice(undefined);
        setSelection(undefined);
      }}>返回全部设备</Button>
    </div>}
    {invalidDate && <p role="alert" className="error notice">请选择有效日期，结束日期不能早于开始日期。</p>}
    {queries.map((query, i) => query.isError && <div role="alert" className="error notice" key={sources[i].key}>
      {sources[i].label} · {query.error.message}
      <Button size="sm" variant="outline" onClick={() => void query.refetch()}>重试</Button>
    </div>)}
    <DashboardGrid dashboard={dashboard} renderWidgetBody={renderWidget} visible={id => {
      if (id === 'devices') return true;
      if (id === 'summary') return true;
      if (id === 'dailyOutput') return !!pieceWork?.rows?.length;
      if (id === 'lights') return !!sim;
      if (id === 'records') return !!current;
      return populated.some(([key]) => key === id);
    }} />
  </section>;
}

function byPosition(chart: Chart) {
  return chart.field === 'employeeNo';
}

type BarProps = {buckets: Bucket[]; unit: string; onSelect: (bucket: Bucket) => void};

function BarList({buckets, unit, onSelect, compare = true}: BarProps & {compare?: boolean}) {
  const min = Math.min(0, ...buckets.map(b => b.value));
  const scale = Math.max(0, ...buckets.map(b => b.value)) - min || 1;
  return <div className="pmc-dash-hbars">
    {buckets.map(item => <button key={item.key} className="pmc-dash-hbar" type="button" onClick={() => onSelect(item)}>
      <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
      {compare && <span className="pmc-dash-hbar-track">
        <span className={item.value < 0 ? 'seg-late' : 'seg-ok'} style={{
          marginLeft: (Math.min(item.value, 0) - min) / scale * 100 + '%', width: Math.abs(item.value) / scale * 100 + '%',
        }} />
      </span>}
      <span className="pmc-dash-hbar-val">{format(item.value)} {unit}</span>
    </button>)}
  </div>;
}

function PositionGroups({buckets, unit, onSelect}: BarProps) {
  const groups = new Map<string, Bucket[]>();
  const names = mesEmployeeLabels(buckets);
  for (const bucket of buckets) {
    const employee = bucket.rows[0];
    const position = mesText(employee.employeePosition);
    const label = names.get(bucket.key)!;
    const group = groups.get(position) ?? [];
    group.push({...bucket, label});
    groups.set(position, group);
  }
  const teams: React.ReactNode[] = [], individuals: React.ReactNode[] = [];
  const ordered = [...groups].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, 'zh-CN'));
  for (const [position, rows] of ordered) {
    const compare = !!position && rows.length > 1;
    const title = position || '工种未提供';
    rows.sort((a, b) => (compare ? b.value - a.value : 0) || a.label.localeCompare(b.label, 'zh-CN'));
    const list = compare ? teams : individuals;
    list.push(<section key={position} className={compare ? 'pmc-dash-card' : undefined} role="group" aria-label={title}>
      <div className="mes-position-heading">
        <strong>{title}</strong>
        {compare && <span><UsersRound size={14} aria-hidden="true" />{rows.length} 人</span>}
      </div>
      <BarList buckets={rows} unit={unit} onSelect={onSelect} compare={compare} />
    </section>);
  }
  return <div className="mes-positions">
    {teams.length > 0 && <div className="mes-position-groups">{teams}</div>}
    {individuals.length > 0 && <div className="mes-position-individuals">{individuals}</div>}
  </div>;
}
