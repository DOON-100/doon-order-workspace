'use client';

import {useEffect, useId, useMemo, useRef, useState, type ComponentType} from 'react';
import {Search} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/components/ui/tabs';
import {mesAdminSources, type MesAdminInput, type MesAdminResult, type MesAdminSource} from '@/lib/mes-admin-sources';
import {mesDate, mesMachineView, mesText, mesValue, type MesColumn, type MesDashboardData, type MesRow} from '@/lib/mes-dashboard';
import {getBusinessTeamScope} from './business-team-client';
import {DashboardGrid, HealthChart, dashboardWidgets, useDashboardLayout} from './dashboard-grid';
import {Field, request} from './ui';

type PanelProps = {
  actorId: string;
  data: MesDashboardData;
  Results: ComponentType<{rows: MesRow[]; columns: MesColumn[]; label: string}>;
  onAccessDenied: () => void;
};
const groups = [...new Set(mesAdminSources.map(source => source.group))];
const refLabels = {light: '三色灯 SIM', machine: '设备 ID', material: '物料 ID', department: '部门名称'};

type Chart = {title: string; mode: 'days' | 'rank' | 'share' | 'lights'; field: string; unit: string; measure?: string};
type Bucket = {label: string; value: number; rows: MesRow[]; color: string; key: string};
const days = (title: string, field: string, unit: string, measure?: string): Chart => ({title, mode: 'days', field, unit, measure});
const rank = (title: string, field: string, unit: string, measure?: string): Chart => ({title, mode: 'rank', field, unit, measure});
const share = (title: string, field: string, unit: string): Chart => ({title, mode: 'share', field, unit});
const lights: Chart = {title: '灯色时长分布', mode: 'lights', field: 'sim', unit: '秒'};
const chartsBySource: Partial<Record<MesAdminSource['key'], Chart[]>> = {
  spotInspections: [share('点检状态分布', 'statusName', '条'), days('按日点检次数', 'inspectionDate', '次')],
  repairs: [share('维修状态分布', 'statusName', '单'), days('按日报修单量', 'reportTime', '单')],
  maintenance: [share('保养状态分布', 'statusName', '条'), days('按计划日保养任务', 'planDate', '条')],
  mouldChanges: [rank('各设备换模记录', 'machineNo', '条'), rank('各模具换模记录', 'mouldNo', '条')],
  mouldMaintenance: [share('模具保养审核状态', 'stateName', '单'), days('按日模具保养', 'maintainTime', '单')],
  lightDay: [lights], lightDuration: [lights],
  lightChanges: [share('灯色记录分布', 'color', '段')],
  pieceWork: [days('按生产日分配工时', 'productionDate', '工时', 'allocatedHours'), rank('员工分配工时排名', 'employeeNo', '工时', 'allocatedHours')],
  points: [rank('作业员积分排名', 'operatorEmployeeNo', '分', 'points'), rank('各积分项分值', 'pointItem', '分', 'points')],
  workcenterOwners: [rank('各责任人关联记录', 'ownerEmployeeNo', '条')],
  inspectionBatches: [share('检验结果分布', 'resultName', '批'), days('按日检验批次', 'inspectionTime', '批')],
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
  if (mode === 'rank') buckets.sort((a, b) => b.value - a.value);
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

function QuerySummary({source, rows}: {source: MesAdminSource; rows: MesRow[]}) {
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

function QueryPage({source, actorId, data, Results, onAccessDenied}: PanelProps & {source: MesAdminSource}) {
  const {filter} = source;
  const today = new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
  const [start, setStart] = useState(filter === 'period' ? '2026-06-01' : today);
  const [end, setEnd] = useState(today);
  const [ref, setRef] = useState(filter === 'entity' ? 'WORKORDER' : '');
  const [result, setResult] = useState<MesAdminResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const listId = useId();
  const refs = useMemo(() => knownRefs(filter, data), [filter, data]);
  const refLabel = filter && filter !== 'entity' && filter !== 'period' ? refLabels[filter] : '';
  const singleDate = filter === 'light' && source.key !== 'lightCurrent';
  const [selection, setSelection] = useState<Bucket | null>(null);
  const records = useRef<HTMLDivElement>(null);
  const charts = chartsBySource[source.key];
  const widgets = useMemo(() => {
    const definitions: Record<string, [string, number]> = {summary: ['本次查询概览', 12]};
    charts?.forEach((chart, index) => {definitions['chart' + index] = [chart.title, charts.length === 1 ? 12 : 6];});
    definitions.records = ['查询明细', 12];
    return dashboardWidgets(definitions);
  }, [charts]);
  const dashboard = useDashboardLayout('doon:mes-admin:' + actorId + ':' + source.key, widgets.defaults, widgets.labels, 'mes');

  function selectBucket(bucket: Bucket) {
    setSelection(bucket);
    if (!records.current) dashboard.updateLayout(layout => layout.map(w => w.id === 'records' ? {...w, hidden: false} : w));
    requestAnimationFrame(() => records.current?.focus());
  }
  function renderWidget(id: string) {
    if (!result) return null;
    if (id === 'summary') return <QuerySummary source={source} rows={result.rows} />;
    if (id === 'records') return <div className="min-w-0" tabIndex={-1} ref={records}>
      {selection && <div className="hf-actions">
        <strong>{selection.label} · {selection.rows.length} 条</strong>
        <Button type="button" variant="outline" size="sm" onClick={() => setSelection(null)}>查看全部明细</Button>
      </div>}
      <Results key={selection?.key ?? 'all'} rows={selection?.rows ?? result.rows} columns={source.columns} label={source.label} />
    </div>;
    const chart = charts?.[Number(id.slice(5))];
    return chart && <QueryChart chart={chart} rows={result.rows} onSelect={selectBucket} />;
  }

  useEffect(() => () => pending.current?.abort(), []);
  function clear() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setSelection(null);
    setError('');
    setResult(null);
  }
  async function query() {
    if (pending.current || !data.canRefresh || getBusinessTeamScope()) return;
    setSelection(null);
    setResult(null);
    setError('');
    const input: MesAdminInput = {source: source.key};
    if (refLabel || filter === 'entity') {
      input.ref = refs.get(ref) ?? ref.trim();
      if (!input.ref) return setError('请选择或填写' + refLabel + '。');
      if ((filter === 'machine' || filter === 'material') && !/^\d+$/.test(input.ref)) {
        return setError('请从列表选择，或填写数字形式的' + refLabel + '。');
      }
    }
    if (filter === 'period') {
      if (end < start) return setError('结束日期不能早于开始日期。');
      input.start = start;
      input.end = end;
    } else if (singleDate) input.start = start;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const response: MesAdminResult = await request('mes-admin-query', input, {signal: controller.signal});
      if (controller.signal.aborted || getBusinessTeamScope()) return;
      if (!Array.isArray(response?.rows) || response.total !== response.rows.length) {
        setError('MES 未返回完整的查询结果，请重试。');
      } else setResult(response);
    } catch (cause) {
      if (controller.signal.aborted || getBusinessTeamScope()) return;
      const status = (cause as {status?: number}).status;
      if (status === 401 || status === 403) onAccessDenied();
      else setError((cause as Error).message);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return <div className="space-y-3 min-w-0">
    <form className="mes-query-controls" autoComplete="off" onSubmit={e => {e.preventDefault(); void query();}}>
      {refLabel && <Field label={refLabel}>
        <Input aria-label={refLabel} list={listId} required value={ref} onChange={e => {clear(); setRef(e.target.value);}}
          placeholder={refs.size ? '按名称选择或输入' + refLabel : '请输入' + refLabel} />
        <datalist id={listId}>{Array.from(refs.keys(), label => <option key={label} value={label} />)}</datalist>
      </Field>}
      {filter === 'entity' && <Field label="业务对象">
        <select aria-label="业务对象" value={ref} onChange={e => {clear(); setRef(e.target.value);}}>
          <option value="WORKORDER">工单</option><option value="WORKORDER_PROCEDURE">工单工序</option>
        </select>
      </Field>}
      {(filter === 'period' || singleDate) && <Field label={singleDate ? '查询日期' : '开始日期'}>
        <Input type="date" required aria-label={singleDate ? '查询日期' : '开始日期'} value={start}
          onChange={e => {clear(); setStart(e.target.value);}} />
      </Field>}
      {filter === 'period' && <Field label="结束日期">
        <Input type="date" required aria-label="结束日期" value={end} onChange={e => {clear(); setEnd(e.target.value);}} />
      </Field>}
      <Button type="submit" disabled={busy}><Search size={15} />查询</Button>
      {busy && <Button type="button" variant="outline" onClick={clear}>取消查询</Button>}
      {result && dashboard.controls}
    </form>
    {busy && <p role="status" className="workspace-loading-state"><span className="workspace-spinner" />正在查询{source.label}…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!result && !error && !busy && <p className="subtitle">点击「查询」从 MES 实时读取{source.label}，结果仅在本页显示。</p>}
    {result && (result.total === 0
      ? <p role="status" className="empty subtitle">当前范围暂无记录。</p>
      : <DashboardGrid dashboard={dashboard} renderWidgetBody={renderWidget} />)}
  </div>;
}

export default function MesAdminPanel(props: PanelProps) {
  const [source, setSource] = useState(mesAdminSources[0]);
  return <section aria-label="MES 专题看板" className="mes-query-board">
    <Tabs value={source.group} onValueChange={group => setSource(mesAdminSources.find(item => item.group === group)!)}>
      <div className="panel-tools overflow-x-auto">
        <TabsList variant="line" aria-label="MES 查询看板">
          {groups.map(group => <TabsTrigger key={group} value={group}>{group}</TabsTrigger>)}
        </TabsList>
      </div>
      <TabsContent key={source.group} value={source.group} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="查询项目">
          {mesAdminSources.filter(item => item.group === source.group).map(item =>
            <Button key={item.key} type="button" variant={item === source ? 'default' : 'outline'} size="sm"
              aria-pressed={item === source} onClick={() => setSource(item)}>{item.label}</Button>)}
        </div>
        <QueryPage key={source.key} source={source} {...props} />
      </TabsContent>
    </Tabs>
  </section>;
}
