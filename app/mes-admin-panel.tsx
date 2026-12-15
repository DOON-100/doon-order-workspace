'use client';

import {useEffect, useId, useMemo, useRef, useState, type ComponentType} from 'react';
import {RefreshCw} from 'lucide-react';
import {useQueries} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {mesAdminPages, type MesAdminPage} from '@/lib/mes-admin-pages';
import {mesAdminSources, mesEmployeeFields, type MesAdminInput, type MesAdminResult, type MesAdminSource} from '@/lib/mes-admin-sources';
import {mesDate, mesMachineColumns, mesMachineView, mesText, mesValue, type MesColumn, type MesDashboardData, type MesRow} from '@/lib/mes-dashboard';
import {getBusinessTeamScope} from './business-team-client';
import {DashboardGrid, HealthChart, Kpi, dashboardWidgets, useDashboardLayout} from './dashboard-grid';
import {dateTime, Field, request} from './ui';

type PanelProps = {
  actorId: string;
  topic: MesAdminPage;
  data: MesDashboardData;
  Results: ComponentType<{rows: MesRow[]; columns: MesColumn[]; label: string}>;
  onAccessDenied: () => void;
};
const refLabels = {light: '三色灯设备', machine: '设备', material: '物料', department: '部门名称'};
type Source = Pick<MesAdminSource, 'label' | 'columns'> & {key: MesAdminSource['key'] | 'fleet'};

type Chart = {title: string; mode: 'days' | 'rank' | 'share' | 'lights'; field: string; unit: string; measure?: string};
type Bucket = {label: string; value: number; rows: MesRow[]; color: string; key: string};
const days = (title: string, field: string, unit: string, measure?: string): Chart => ({title, mode: 'days', field, unit, measure});
const rank = (title: string, field: string, unit: string, measure?: string): Chart => ({title, mode: 'rank', field, unit, measure});
const share = (title: string, field: string, unit: string): Chart => ({title, mode: 'share', field, unit});
const lights: Chart = {title: '灯色时长分布', mode: 'lights', field: 'sim', unit: '秒'};
const chartsBySource: Partial<Record<Source['key'], Chart[]>> = {
  fleet: [share('设备在线分布', 'onlineLabel', '台'), rank('各部门设备数量', 'departmentName', '台')],
  spotInspections: [share('点检状态分布', 'statusName', '条'), days('按日点检次数', 'inspectionDate', '次')],
  repairs: [share('维修状态分布', 'statusName', '单'), days('按日报修单量', 'reportTime', '单')],
  maintenance: [share('保养状态分布', 'statusName', '条'), days('按计划日保养任务', 'planDate', '条')],
  mouldChanges: [rank('各设备换模记录', 'machineNo', '条'), rank('各模具换模记录', 'mouldNo', '条')],
  mouldMaintenance: [share('模具保养审核状态', 'stateName', '单'), days('按日模具保养', 'maintainTime', '单')],
  lightDay: [lights],
  lightChanges: [share('灯色记录分布', 'color', '段')],
  pieceWork: [
    days('按生产日分配工时', 'productionDate', '工时', 'allocatedHours'),
    rank('员工分配工时排名', mesEmployeeFields.pieceWork, '工时', 'allocatedHours'),
    days('每日计件记录', 'productionDate', '条'), rank('各工序计件记录', 'procedure', '条'),
  ],
  points: [rank('作业员积分排名', mesEmployeeFields.points, '分', 'points'), rank('各积分项分值', 'pointItem', '分', 'points')],
  workcenterOwners: [rank('各责任人关联记录', mesEmployeeFields.workcenterOwners, '条')],
  inspectionBatches: [share('检验结果分布', 'resultName', '批'), days('按日检验批次', 'inspectionTime', '批')],
  materialDetail: [rank('工艺路线明细分布', 'routingsName', '条')],
  andonConfig: [rank('安灯配置分布', 'andonTitle', '项')],
  users: [rank('部门人数分布', 'departmentName', '人'), rank('职务人数分布', 'position', '人')],
  departments: [rank('各上级部门直属部门数', 'parentDid', '个')],
  fieldDefs: [rank('字段类型分布', 'fieldType', '项')],
};
const colors = ['var(--pmc-chart-main)', 'var(--pmc-chart-safe)', 'var(--pmc-chart-warn)', 'var(--pmc-chart-late)', 'var(--text-3)'];
const lightSeries = [
  ['greenTime', '绿灯', colors[1]], ['yellowTime', '黄灯', colors[2]],
  ['redTime', '红灯', colors[3]], ['closeTime', '关灯', colors[4]],
];
const format = (n: number) => n.toLocaleString('zh-CN', {maximumFractionDigits: 6});

function chartData(chart: Chart, rows: MesRow[]) {
  const {mode, field, measure} = chart;
  const grouped = new Map<string, Bucket>();
  const notes: string[] = [];
  if (mode === 'lights') {
    for (const [key, label, color] of lightSeries) {
      const value = rows[0][key];
      if (typeof value === 'number' && value >= 0) grouped.set(key, {label, key, value, color, rows});
      else notes.push(label + '时长待核实');
    }
  } else {
    const departments = field === 'parentDid' ? new Map(rows.map(row => [mesText(row.did), mesText(row.departmentName)])) : null;
    let unknownKey = 0, unknownValue = 0;
    for (const row of rows) {
      const key = mode === 'days' ? mesDate(row[field]) : mesText(row[field]);
      if (!key && mode !== 'share') {unknownKey++; continue;}
      const value = measure ? row[measure] : 1;
      if (typeof value !== 'number' || !Number.isFinite(value)) {unknownValue++; continue;}
      const label = departments ? departments.get(key) || '上级部门 ' + key : key || '未提供';
      const item = grouped.get(key) ?? {key, label, value: 0, rows: [] as MesRow[], color: key ? colors[grouped.size % colors.length] : colors[4]};
      item.value += value;
      item.rows.push(row);
      grouped.set(key, item);
    }
    if (unknownKey) notes.push(unknownKey + ' 条缺少' + (mode === 'days' ? '日期' : '分组信息') + '，未计入');
    if (unknownValue) notes.push(unknownValue + ' 条缺少' + (measure === 'allocatedHours' ? '分配工时' : '分值') + '，未计入');
  }
  const buckets = [...grouped.values()];
  if (mode === 'days') buckets.sort((a, b) => a.key.localeCompare(b.key));
  if (mode === 'rank') rankBuckets(buckets, field);
  return {buckets, note: notes.join('。')};
}

function QueryChart({chart, rows, onSelect}: {chart: Chart; rows: MesRow[]; onSelect: (bucket: Bucket) => void}) {
  const {buckets, note} = useMemo(() => chartData(chart, rows), [chart, rows]);
  const {title, mode, unit} = chart;
  const total = buckets.reduce((sum, bucket) => sum + bucket.value, 0);
  const min = Math.min(0, ...buckets.map(b => b.value));
  const max = Math.max(0, ...buckets.map(b => b.value));
  const scale = max - min || 1;
  const trend = mode === 'days';
  const visible = trend ? buckets.slice(-14) : buckets.slice(0, 10);
  return <figure role="figure" aria-label={title} className="mes-query-chart">
    {!buckets.length ? <p className="pmc-dash-empty">暂无可统计数据。</p>
      : (mode === 'share' || mode === 'lights') && buckets.length <= 6 ? (
        <HealthChart buckets={buckets} total={total} unit={unit} ariaLabel={title}
          totalLabel={mode === 'lights' ? '已知时长（秒）' : '合计（' + unit + '）'} onSelect={onSelect} />
      ) : trend ? (
        <div className="pmc-dash-bars mes-bars-chart mes-plan-bars" style={{gridTemplateColumns: 'repeat(' + visible.length + ', minmax(54px, 1fr))'}}>
          {visible.map(item => <button key={item.key} className="pmc-dash-bar-col" type="button"
            title={item.label + ' · ' + format(item.value) + ' ' + unit} onClick={() => onSelect(item)}>
            <span className="pmc-dash-bar-val">{format(item.value)}</span>
            <span className="pmc-dash-bar-stack" style={{height: Math.abs(item.value) / scale * 118}}>
              <span className={item.value < 0 ? 'seg-late' : 'seg-ok'} style={{height: '100%'}} />
            </span>
            <span className="pmc-dash-bar-lbl">{item.label.slice(5)}</span>
          </button>)}
        </div>
      ) : (
        <div className="pmc-dash-hbars">
          {visible.map(item => <button key={item.key} className="pmc-dash-hbar" type="button" onClick={() => onSelect(item)}>
            <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
            <span className="pmc-dash-hbar-track">
              <span className={item.value < 0 ? 'seg-late' : 'seg-ok'} style={{
                marginLeft: (Math.min(item.value, 0) - min) / scale * 100 + '%', width: Math.abs(item.value) / scale * 100 + '%',
              }} />
            </span>
            <span className="pmc-dash-hbar-val">{format(item.value)} {unit}</span>
          </button>)}
        </div>
      )}
    {trend && visible.length > 0 && <div className="pmc-dash-legend">
      <span><i className="seg-ok" />{unit} · {visible[0].key} 至 {visible[visible.length - 1].key}</span>
    </div>}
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
  if (filter === 'machine' || filter === 'light') {
    for (const row of data.machines) add(filter === 'light' ? row.sim : row.mid, row.machineName, row.machineNo);
  } else if (filter === 'material') {
    for (const row of data.craftHours ?? []) add(row.mtid, row.materialDesc, row.materialNo, row.materialSpec);
  } else if (filter === 'department') {
    for (const rows of [data.machines, data.schedules, data.reports]) for (const row of rows) add(row.departmentName);
  }
  return refs;
}

function QuerySummary({source, rows}: {source: Source; rows: MesRow[]}) {
  const stats = useMemo(() => {
    const metrics = new Map<string, string>();
    const first = rows[0];
    if (source.key === 'machineCount') metrics.set('设备数量', mesValue(first.count));
    else if (source.key === 'lightCurrent') {
      metrics.set('实时灯色', mesValue(mesMachineView(first).lightLabel));
      metrics.set('是否在线', mesValue(first.onLineStatus));
      metrics.set('更新时间', mesValue(first.updateDate));
    } else if (source.key === 'lightDay' || source.key === 'lightDuration' || source.key === 'pulseCount') {
      for (const col of source.columns) if (col.type === 'number') metrics.set(col.label, mesValue(first[col.key]));
    } else metrics.set(source.label, rows.length.toLocaleString('zh-CN') + ' 条');
    for (const [key, label] of [
      ['machineNo', '涉及设备'], ['mouldNo', '涉及模具'], ['employeeNo', '涉及员工'],
      ['operatorEmployeeNo', '涉及作业员'], ['departmentName', '涉及部门'], ['workorderNo', '涉及工单'],
      ['materialNo', '涉及物料'], ['procedureName', '涉及工序'], ['workcenterNo', '工作中心'],
      ['pointItem', '积分项目'], ['fieldCode', '字段编码'],
    ]) {
      if (!source.columns.some(column => column.key === key)) continue;
      const distinct = new Set(rows.map(row => mesText(row[key])).filter(Boolean));
      if (distinct.size) metrics.set(label, distinct.size.toLocaleString('zh-CN'));
    }
    if (source.key === 'pieceWork' || source.key === 'points') {
      const hours = source.key === 'pieceWork';
      const values = rows.map(row => hours ? row.allocatedHours : row.points).filter((n): n is number => typeof n === 'number');
      metrics.set(hours ? '已知分配工时' : '已知积分合计', values.length ? format(values.reduce((a, b) => a + b, 0)) : '未提供');
    }
    return [...metrics];
  }, [source, rows]);
  return <div className="mes-order-banner">
    {stats.map(([label, value]) => <div className="mes-plan-stat" key={label}>
      <span>{label}</span><strong>{value}</strong>
    </div>)}
  </div>;
}

const fleet: Source = {key: 'fleet', label: '设备台账', columns: mesMachineColumns};
const fleetLights = share('设备灯色分布', 'lightLabel', '台');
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
    case 'lightDuration': return {value: mesValue(first.greenTime), summary: '绿灯时长（秒）'};
    case 'pulseCount': return {value: mesValue(first.countSize), unit: '次'};
    default: return {value: format(rows.length), unit: source.key === 'fleet' ? '台' : '条'};
  }
}

function sourceInput(source: MesAdminSource, ref: string, entity: string, start: string, end: string): MesAdminInput {
  const input: MesAdminInput = {source: source.key};
  if (source.filter === 'period') return {...input, start, end};
  if (source.filter === 'entity') return {...input, ref: entity};
  if (source.filter === 'light' && source.key !== 'lightCurrent') return {...input, ref, start};
  return source.filter ? {...input, ref} : input;
}

export default function MesAdminPanel({topic, actorId, data, Results, onAccessDenied}: PanelProps) {
  const sources = useMemo(() => mesAdminSources.filter(s => s.group === topic), [topic]);
  const period = sources.some(s => s.filter === 'period');
  const target = sources.find(s => s.filter && s.filter !== 'entity' && s.filter !== 'period')?.filter;
  const refLabel = target && target !== 'entity' && target !== 'period' ? refLabels[target] : '';
  const refs = useMemo(() => knownRefs(target, data), [target, data]);
  const listId = useId();
  const [choice, setChoice] = useState<string>();
  const selected = choice ?? refs.keys().next().value ?? '';
  const [typed, setTyped] = useState('');
  const ref = refs.get(selected) ?? (typed === selected ? selected.trim() : '');
  const [entity, setEntity] = useState('WORKORDER');
  const today = mesDate(Date.now());
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState<string>();
  const start = from ?? (period ? '2026-06-01' : today);
  const end = to ?? today;
  const invalidDate = period && (!start || !end || start > end);
  const [selection, setSelection] = useState<{key: string; bucket?: Bucket; origin?: MesRow[]}>();
  const records = useRef<HTMLDivElement>(null);
  const interval = data.syncIntervalSeconds ? data.syncIntervalSeconds * 1000 : false;

  useEffect(() => {
    if (refs.has(selected)) return;
    const timer = setTimeout(() => setTyped(selected), 500);
    return () => clearTimeout(timer);
  }, [refs, selected]);

  const requests = sources.map(source => {
    const input = sourceInput(source, ref, entity, start, end);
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
  if (target === 'machine' || target === 'light') items.unshift({source: fleet, rows: data.machines, syncedAt: data.lastSuccessAt});
  const widgets = useMemo(() => {
    const definitions: Record<string, [string, number]> = {summary: ['数据概览', 12]};
    const charts = new Map<string, {chart: Chart; key: Source['key']}>();
    for (const {key} of [fleet, ...sources]) {
      if (key === 'fleet' && target !== 'machine' && target !== 'light') continue;
      const list = key === 'fleet' && target === 'light' ? [fleetLights] : chartsBySource[key];
      list?.forEach((chart, i) => {
        const id = key + '-' + i;
        definitions[id] = [chart.title, 6];
        charts.set(id, {chart, key});
      });
    }
    definitions.records = ['数据明细', 12];
    return {...dashboardWidgets(definitions), charts};
  }, [sources, target]);
  const dashboard = useDashboardLayout('doon:mes-page:' + actorId + ':' + topic, widgets.defaults, widgets.labels, 'mes');
  const current = items.find(item => item.source.key === selection?.key)
    ?? items.find(item => item.source.key !== 'machineCount' && item.source.key !== 'fleet' && item.rows?.length)
    ?? items.find(item => item.rows?.length);
  const bucket = selection?.origin === current?.rows ? selection?.bucket : undefined;
  const populated = [...widgets.charts].filter(([, {key}]) => items.some(item => item.source.key === key && item.rows?.length));
  const loading = queries.some(q => q.isFetching);
  function openRows(item: SourceResult, bucket?: Bucket) {
    setSelection({key: item.source.key, bucket, origin: bucket && item.rows});
    if (!records.current) dashboard.updateLayout(layout => layout.map(w => w.id === 'records' ? {...w, hidden: false} : w));
    requestAnimationFrame(() => records.current?.focus());
  }
  function renderWidget(id: string) {
    if (id === 'summary') return <div className="pmc-dash-kpis">
      {items.map(item => <Kpi key={item.source.key} label={item.source.label} {...headline(item)}
        tone={item.error ? 'danger' : item.rows?.length ? 'brand' : undefined}
        hint={'查看' + item.source.label + '明细'} onClick={() => openRows(item)} />)}
    </div>;
    if (id === 'records' && current) {
      const {source, rows} = current;
      return <div className="min-w-0 space-y-3" tabIndex={-1} ref={records}>
        <div className="flex flex-wrap items-center gap-3">
          <strong>{source.label}{bucket && ' · ' + bucket.label + ' · ' + format(bucket.rows.length) + ' 条'}</strong>
          {current.syncedAt && <span className="muted">更新于 {dateTime(current.syncedAt)}</span>}
          {bucket && <Button type="button" variant="outline" size="sm" onClick={() => openRows(current)}>查看全部明细</Button>}
        </div>
        {!rows?.length ? <p className="subtitle">{current.error || current.waiting || (rows ? '当前范围暂无记录。' : '正在读取…')}</p> : <>
          <QuerySummary source={source} rows={bucket?.rows ?? rows} />
          <Results key={[source.key, current.syncedAt, bucket?.key].join(':')} rows={bucket?.rows ?? rows} columns={source.columns} label={source.label} />
        </>}
      </div>;
    }
    const entry = widgets.charts.get(id);
    const item = items.find(i => i.source.key === entry?.key);
    return entry && item?.rows?.length ? <QueryChart chart={entry.chart} rows={item.rows} onSelect={bucket => openRows(item, bucket)} /> : null;
  }

  if (denied || getBusinessTeamScope()) return null;
  return <section aria-label={mesAdminPages[topic]} className="pmc-dash mes-query-board" data-mes-topic={topic}>
    <div className="pmc-dash-bar">
      <div className="pmc-dash-bar-left mes-query-controls">
        {refLabel && <Field label={refLabel}>
          <Input aria-label={refLabel} list={listId} autoComplete="off" value={selected} onFocus={e => e.target.select()}
            onChange={e => setChoice(e.target.value)} placeholder={'选择或输入' + refLabel} />
          <datalist id={listId}>{Array.from(refs.keys(), label => <option key={label} value={label} />)}</datalist>
        </Field>}
        {sources.some(s => s.filter === 'entity') && <Field label="业务对象">
          <select aria-label="业务对象" value={entity} onChange={e => setEntity(e.target.value)}>
            <option value="WORKORDER">工单</option><option value="WORKORDER_PROCEDURE">工单工序</option>
          </select>
        </Field>}
        {(period || target === 'light') && <Field label={period ? '开始日期' : '查询日期'}>
          <Input type="date" aria-label={period ? '开始日期' : '查询日期'} value={start} onChange={e => setFrom(e.target.value)} />
        </Field>}
        {period && <Field label="结束日期">
          <Input type="date" aria-label="结束日期" value={end} onChange={e => setTo(e.target.value)} />
        </Field>}
        {dashboard.controls}
      </div>
      <div className="pmc-dash-bar-right">
        <span className="pmc-dash-asof" role="status">{loading ? '正在读取…' : interval ? '每 ' + format(interval / 60000) + ' 分钟更新' : '已关闭自动同步'}</span>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => {
          for (const q of queries) if (q.isEnabled) void q.refetch();
        }}><RefreshCw size={14} />刷新</Button>
      </div>
    </div>
    {invalidDate && <p role="alert" className="error notice">请选择有效日期，结束日期不能早于开始日期。</p>}
    {queries.map((query, i) => query.isError && <div role="alert" className="error notice" key={sources[i].key}>
      {sources[i].label} · {query.error.message}
      <Button size="sm" variant="outline" onClick={() => void query.refetch()}>重试</Button>
    </div>)}
    <DashboardGrid dashboard={dashboard} renderWidgetBody={renderWidget}
      visible={id => id === 'summary' || (id === 'records' ? !!current : populated.some(([key]) => key === id))} />
  </section>;
}

function rankBuckets(buckets: Bucket[], field: string) {
  buckets.sort((a, b) => b.value - a.value);
  if (!Object.values(mesEmployeeFields).some(key => key === field)) return;
  const counts = new Map<string, number>();
  for (const bucket of buckets) {
    const name = mesText(bucket.rows[0].employeeName);
    bucket.label = name || '工号 ' + bucket.key;
    counts.set(bucket.label, (counts.get(bucket.label) ?? 0) + 1);
  }
  for (const bucket of buckets) {
    if (counts.get(bucket.label)! > 1) bucket.label += '（' + bucket.key + '）';
  }
}
