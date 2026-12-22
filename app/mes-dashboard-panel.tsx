'use client';

import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowLeft,ArrowUpRight,RefreshCw,Search,WifiOff,X} from 'lucide-react';
import {DashboardGrid, HealthChart, Kpi, useDashboardLayout, dashboardWidgets} from './dashboard-grid';
import {dashboardRanges, MesRangeButtons} from './mes-dashboard-ranges';
import {TrendAreaChart} from './mes-visual-charts';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogClose} from '@/components/ui/dialog';
import {
  mesAndonColumns,
  mesComplishColumns,
  mesErrorColumns,
  mesMachineColumns,
  mesOeeColumns,
  mesOrderColumns,
  mesProcedureColumns,
  mesReportColumns,
  mesScheduleColumns,
  mesSourceLabels,
  mesText,
  mesValue,
  type MesColumn,
  type MesDashboardData,
  type MesOptionalSource as Source,
  type MesPmcData,
  type MesRow,
  type MesSourceStatus,
} from '@/lib/mes-dashboard';
import {
  buildMesAnalytics,
  type EnrichedMesOrder,
  type MesOrderGroup,
  type MesPlanGranularity,
  type MesTimeRange,
  type MesTrendGranularity,
} from '@/lib/mes-dashboard-analytics';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {getBusinessTeamScope} from './business-team-client';
import {request,dateTime,Field} from './ui';
import './styles/metric-details.css';
import './styles/mes-dashboard.css';

import type {MesAdminPage} from '@/lib/mes-admin-pages';

const MesAdminPanel = lazy(() => import('./mes-admin-panel'));
type MesViewMode = 'orders' | 'workshop' | 'plan' | 'machines' | 'ledger';
type OrderWallFilter = MesOrderGroup['runState'] | 'wip' | 'overdue' | 'soonWip' | 'normalWip' | 'noDueDate' | 'all' | typeof overdueBands[number]['key'];
type OrderWallSort = 'near' | 'overdue' | 'shortage' | 'due' | 'cycle';
type WidgetId = keyof typeof widgets.labels;
const overdueBands = [
  {key: 'lateWeek', label: '逾期 1–7 天', through: 7, color: 'var(--pmc-chart-main)'},
  {key: 'lateMonth', label: '逾期 8–30 天', through: 30, color: 'var(--pmc-chart-warn)'},
  {key: 'lateLong', label: '逾期 31 天及以上', through: Infinity, color: 'var(--pmc-chart-late)'},
] as const;

function overdueBandIndex(days: number) {
  return days > 0 ? overdueBands.findIndex(band => days <= band.through) : -1;
}

const widgets = dashboardWidgets({
  kpis: ['核心生产指标 KPI（按订单合并）', 12],
  pmcInbound: ['PMC 总表 · 入仓与齐料', 12],
  otdDonut: ['未完工订单逾期天数分布', 5],
  cycleDist: ['在制订单周期分布', 7],
  orderProgress: ['生产订单进度追踪墙（按订单号合并 · 支持搜单号）', 12],
  deptCards: ['生产部门绩效卡片（一级车间 → 下属产线分层）', 12],
  dailyOutput: ['每日产量与欠数达成趋势', 7],
  shortageRank: ['产线 / 工序 / 客户待完成排行', 5],
  reportQuality: ['报工审批与良率', 12],
  planKpis: ['计划与齐套核心指标 KPI', 12],
  planChart: ['月 / 周 / 日 生产计划概览', 12],
  orderFunnel: ['订单投产与流转漏斗图', 6],
  kitHealth: ['投产齐套与过程配套健康状态', 6],
  machineBoard: ['设备三色灯状态快照（按车间 / 产线分组）', 12],
  efficiency: ['设备实效管理（三色灯稼动构成 / 停机原因 / 安灯）', 12],
});

const VIEW_WIDGETS: Record<Exclude<MesViewMode, 'ledger'>, Set<WidgetId>> = {
  orders: new Set(['kpis', 'pmcInbound', 'otdDonut', 'cycleDist', 'orderProgress']),
  workshop: new Set(['deptCards', 'dailyOutput', 'shortageRank', 'reportQuality']),
  plan: new Set(['pmcInbound', 'planKpis', 'planChart', 'orderFunnel', 'kitHealth']),
  machines: new Set(['machineBoard', 'efficiency']),
};


const LAYOUT_STORAGE_PREFIX = 'doon:mes-dashboard-layout:v8:';
const ORDER_WALL_LIMIT = 48;
const MISSING_CUSTOMER = '␀';
const empty: MesRow[] = [];

function fmt(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('zh-CN');
}

function quantity(n: number | null | undefined, unit: string): string {
  return n == null ? '待核实' : `${fmt(n)}${unit ? ` ${unit}` : ''}`;
}

function rate(n: number | null | undefined): string {
  return n == null ? '—' : `${fmt(n)}%`;
}

function metric(label: string, value: string, detail?: string) {
  return (
    <div className="mes-eff-kpi">
      <span>{label}</span>
      <strong>{value}{detail !== undefined && <small>{detail}</small>}</strong>
    </div>
  );
}

function pmcOrderKey(pmc: MesPmcData | undefined, workorder: MesRow): string | undefined {
  const number = mesText(workorder.workorderNo);
  return pmc && Object.hasOwn(pmc.links, number) ? pmc.links[number] : undefined;
}

type InboundScope = 'inboundWip' | 'inboundPeriod';
type InboundSummary = ReturnType<typeof buildMesAnalytics>['inboundWip'];

const inboundColumns: MesColumn[] = [
  {key: 'orderNo', label: 'PMC 订单号'},
  {key: 'customerCode', label: '客户代码'},
  {key: 'lines', label: '明细行数', type: 'number'},
  {key: 'workorders', label: '关联范围内的 MES 工单号'},
];
const pendingColumns = [{key: 'reason', label: '待核实原因'}, ...inboundColumns];
const calculatedColumns = [{key: 'quantity', label: '入仓欠数'}, ...inboundColumns];

function InboundDetails({summary, period, onClose, trigger}: {
  summary: InboundSummary; period: boolean; onClose: () => void; trigger: HTMLElement | null;
}) {
  const [pending, setPending] = useState(summary.pending.length > 0);
  const [parts,setParts] = useState(false);
  const [search, setSearch] = useState('');
  const rows = useMemo(() => {
    const query = search.trim().toUpperCase();
    const source = parts ? summary.accessories : pending ? summary.pending : summary.ready.map(row => ({
      ...row, quantity: quantity(Number(row.shortage), '副'),
    }));
    return source.filter(row => [row.customerCode, row.orderNo, row.workorders].some(value => mesText(value).toUpperCase().includes(query)));
  }, [parts, pending, search, summary]);
  return (
    <Dialog open onOpenChange={open => {if (!open) onClose();}}>
      <DialogContent className="mes-record-dialog" onCloseAutoFocus={e => {
        if (trigger?.isConnected) {e.preventDefault(); trigger.focus({preventScroll: true});}
      }}>
        <DialogHeader>
          <DialogTitle>订单入仓欠数明细</DialogTitle>
          <DialogDescription>
            {period ? '当前看板范围（含完工订单）' : '当前部门范围内的未完工工单'} · 同一 PMC 订单只计一次。逐行用订单数量减包装入仓量，负数按 0 计。已有台账的空白入仓量按 0 计。
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-auto space-y-3">
          <div className="mes-order-banner">
            <PlanStat label="已计算入仓欠数" value={quantity(summary.total, '副')}><span>{fmt(summary.ready.length)} 个 PMC 订单</span></PlanStat>
            <PlanStat label="待核实订单" value={fmt(summary.unknownOrders) + ' 单'}><span>整单暂不计入合计</span></PlanStat>
            <PlanStat label="未关联工单" value={fmt(summary.unmatched) + ' 张'}><span>按 MES 工单列出</span></PlanStat>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={!parts && pending ? 'default' : 'outline'} aria-pressed={!parts && pending} onClick={() => {setParts(false);setPending(true);}}>待核实（{fmt(summary.pending.length)}）</Button>
            <Button size="sm" variant={parts || pending ? 'outline' : 'default'} aria-pressed={!parts && !pending} onClick={() => {setParts(false);setPending(false);}}>已计算（{fmt(summary.ready.length)}）</Button>
            {!!summary.accessories.length && <Button size="sm" variant={parts?'default':'outline'} aria-pressed={parts} onClick={()=>setParts(true)}>已关联配件（{fmt(summary.accessories.length)}）</Button>}
            <Input className="min-w-0 flex-1 basis-56" type="search" aria-label="搜索入仓欠数明细" placeholder="搜索客户、订单号或工单号" value={search} onChange={event => setSearch(event.target.value)} />
          </div>
          {parts ? <MesTable rows={rows} columns={[
            {key:'workorders',label:'MES 工单'},{key:'orderNo',label:'金蝶销售单'},{key:'customerCode',label:'客户代码'},
            {key:'material',label:'配件'},{key:'planQty',label:'计划数量',type:'number'},{key:'unit',label:'单位'},
          ]} label="已关联配件工单 · 数量单独核算" wrapValues /> :
          <MesTable key={String(pending)} rows={rows} columns={pending ? pendingColumns : calculatedColumns}
            label={pending ? '待核实订单和工单' : '已计算入仓欠数'} wrapValues />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PlanStat({label, value, color, children}: {label: string; value: string; color?: string; children?: ReactNode}) {
  return (
    <div className="mes-plan-stat">
      <span>{label}</span>
      <strong style={color ? {color} : undefined}>{value}</strong>
      {children}
    </div>
  );
}

function PmcOrderMetrics({pmc, workorders}: {pmc: MesPmcData | undefined; workorders: readonly MesRow[]}) {
  const keys = new Set(workorders.map(workorder => pmcOrderKey(pmc, workorder)));
  const match = keys.size === 1 ? pmc?.orders.find(item => keys.has(item.key)) : undefined;
  const timing = match?.inboundTimeliness;
  const kitRecorded = match && !match.lineConflict && match.kitRecordedLines === match.lineCount;

  return (
    <section className="space-y-2" aria-label="PMC 排期总表订单指标">
      <h3 className="section-title">PMC 排期总表 · 整单指标</h3>
      <p className="subtitle break-words">
        {match ? `订单 ${match.orderNo} · 厂内 ${fmt(match.lineCount)} 条明细（含归档）` : '当前工单组未能唯一关联到可查看的 PMC 订单。'}
      </p>
      {match?.lineConflict && <p className="muted">{match.inboundShortage === null
        ? match.shortageReason || '在制与归档明细重叠，整单待核实。'
        : '在制与归档明细已按原表分行计算欠数，入仓时效和齐料仍待核实。'}</p>}
      <div className="mes-order-banner">
        <PlanStat label="入仓欠数" value={quantity(match?.inboundShortage, '副')}>
          <span>{match?.shortageReason || (match ? '逐条汇总余欠，已有台账的空白包装入仓量按 0 计' : '请核对客户和订单关联')}</span>
        </PlanStat>
        <PlanStat label="入仓准时" value={timing === 'on_time' ? '按期入仓' : timing === 'late' ? '逾期入仓' : '待核实'}>
          <span>{match && !timing ? '需核对足量入仓记录、BG 入仓日期和 U 排期' : '全部明细足量入仓后，用 BG 入仓日期与 U 排期逐条比较'}</span>
        </PlanStat>
        <PlanStat label="齐料进度" value={kitRecorded ? '已登记' : '待核实'}>
          {match && !match.lineConflict && <span>{fmt(match.kitRecordedLines)} / {fmt(match.lineCount)} 条明细已登记</span>}
          <span>按 AC 配件、AD 板料、AE 配套齐料日期或不适用记录</span>
        </PlanStat>
      </div>
    </section>
  );
}

const dashboardSources = Object.keys(mesSourceLabels) as Source[];
type RecordSource = Exclude<Source, 'trilights' | 'craft'>;
type OpenRow = (row: MesRow, trigger: HTMLElement) => void;

const RECORD_SOURCES = {
  reports: {label: '报工', key: 'taskNo', columns: mesReportColumns, rows: (data: MesDashboardData) => data.reports, identity: ['wtaid', 'procedureNo', 'workorderNo']},
  machines: {label: '设备', key: 'machineName', columns: mesMachineColumns, rows: (data: MesDashboardData) => data.machines, identity: ['mid']},
  complish: {label: '达成率记录', key: 'workDate', columns: mesComplishColumns, rows: (data: MesDashboardData) => data.complishReports, identity: ['sid', 'workDate', 'dimension', 'departmentName', 'shiftName', 'unit']},
  oee: {label: 'OEE 记录', key: 'machineNo', columns: mesOeeColumns, rows: (data: MesDashboardData) => data.oeeReports, identity: ['mid', 'simDate', 'machineNo', 'departmentName', 'shiftName']},
  errors: {label: '停机记录', key: 'waitReason', columns: mesErrorColumns, rows: (data: MesDashboardData) => data.errorReports, identity: ['lwlId']},
  andon: {label: '安灯记录', key: 'andonTitle', columns: mesAndonColumns, rows: (data: MesDashboardData) => data.andonReports, identity: ['arId']},
} satisfies Record<RecordSource, {label: string; key: string; columns: MesColumn[]; rows: (data: MesDashboardData) => MesRow[] | undefined; identity: string[]}>;

const STATUS_LABELS: Record<MesSourceStatus['state'], string> = {
  current: '已同步',
  stale: '同步未完成，使用上次数据',
  unavailable: '暂无可用数据',
  restricted: '当前范围无查看权限',
};

function sourceHasRows(status: MesSourceStatus | undefined): boolean {
  return status?.state === 'current' || status?.state === 'stale';
}

function sourceWindow(start: string, end: string): string {
  if (!start && !end) return '';
  return start === end || !end ? start : `${start || '起始日期未提供'} 至 ${end}`;
}

function TimeRangeCoverage({range, coverage}: {
  range: MesTimeRange;
  coverage: ReturnType<typeof buildMesAnalytics>['coverage'] | undefined;
}) {
  const reports = coverage?.reports.filter(report => report.state !== 'restricted') ?? [];
  const windowClipsSelection = (report: typeof reports[number]) => Boolean(
    coverage && report.windowStart && report.windowEnd &&
    (!coverage.requestedStart || report.windowStart > coverage.requestedStart || report.windowEnd < coverage.requestedEnd),
  );
  const restrictedByCache = reports.some(windowClipsSelection);
  return (
    <section className="mes-time-coverage" aria-label="MES 时间范围覆盖" aria-live="polite">
      <div className="mes-time-coverage-summary">
        <strong>{dashboardRanges[range]}{range === 'all' && '缓存记录'}</strong>
        {coverage?.requestedStart && <span>报表筛选 {sourceWindow(coverage.requestedStart, coverage.requestedEnd)}</span>}
        {coverage?.earliestDay && <span>缓存最早记录日期 {coverage.earliestDay}</span>}
        {coverage?.reportWindow.start
          ? <span>工序、排产查询基准日 {coverage.reportWindow.start}</span>
          : <span>暂无工序、排产及报工快照</span>}
        {restrictedByCache && <strong className="mes-time-coverage-warning">所选时段超出部分报表的缓存查询范围</strong>}
      </div>
      {reports.length > 0 && <ul className="mes-time-coverage-sources">
        {reports.map(report => {
          const window = sourceWindow(report.windowStart, report.windowEnd);
          return (
            <li key={report.source}>
              <strong>{mesSourceLabels[report.source]}</strong>
              {report.state === 'stale' && <span>沿用上次快照</span>}
              {report.state === 'unavailable'
                ? <span>暂无可用快照</span>
                : <span>{window ? `查询 ${window}` : '查询范围待核实'}</span>}
              {windowClipsSelection(report) && <span className="mes-time-coverage-warning">已确认查询范围有限</span>}
            </li>
          );
        })}
      </ul>}
    </section>
  );
}

function SourceStatus({source, status, overview}: {source: Source; status: MesSourceStatus | undefined; overview?: boolean}) {
  const state = status?.state ?? 'unavailable';
  if (!overview && state === 'current' && !(source === 'reports' && status?.message)) return null;
  const window = status ? sourceWindow(status.windowStart, status.windowEnd) : '';
  const label = mesSourceLabels[source];
  return (
    <section className="mes-source-status" data-state={state} aria-label={`MES ${label}数据状态${overview ? '总览' : ''}`}>
      <strong>{label} · {STATUS_LABELS[state]}</strong>
      {status?.message && <span>{status.message}</span>}
      {status?.lastSuccessAt && <span>最近成功 {dateTime(status.lastSuccessAt)}</span>}
      {status?.lastAttemptAt && status.state !== 'current' && <span>最近尝试 {dateTime(status.lastAttemptAt)}</span>}
      {window && <span>查询范围 {window}</span>}
    </section>
  );
}

function MesFields({row, columns}: {row: MesRow; columns: MesColumn[]}) {
  return (
    <dl className="customer-form mes-detail-fields">
      {columns.map(col => (
        <div key={col.key} className="field">
          <dt className="muted">{col.label}</dt>
          <dd>{mesValue(row[col.key])}</dd>
        </div>
      ))}
    </dl>
  );
}

function recordIdentity(source: RecordSource, row: MesRow): string {
  return JSON.stringify(RECORD_SOURCES[source].identity.map(key => row[key] ?? null));
}

type DetailTarget =
  | {kind: 'order'; groupKey: string; workorderId: string}
  | {kind: 'record'; source: RecordSource; identity: string; submittedRow: string};
type DetailRequest = {
  target: DetailTarget;
  scope: string;
  phase: 'loading' | 'ready' | 'error';
  error?: string;
};

function MiniRing({pct, color}: {pct: number | null; color: string}) {
  const r = 22;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct ?? 0));
  const len = (clamped / 100) * circ;
  return (
    <div className="mes-ring-wrap">
      <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--border, #e5e7eb)" strokeWidth="5.5" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={`${len} ${Math.max(0, circ - len)}`}
          transform="rotate(-90 28 28)"
        />
      </svg>
      <div className="mes-ring-center">{pct === null ? '—' : `${Math.round(clamped)}%`}</div>
    </div>
  );
}

function MesTable({
  rows, columns, label, onOpen, rowDetail: details, wrapValues,
}: {
  rows: MesRow[];
  columns: MesColumn[];
  label: string;
  onOpen?: OpenRow;
  rowDetail?: {key: string; label: string; onOpen: OpenRow};
  wrapValues?: boolean;
}) {
  const values = useCallback((row: MesRow) => columns.map(col => row[col.key]), [columns]);
  const filters = useExcelColumnFilters(rows, values);
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(filters.rows.length / 25));
  useEffect(() => setPage(0), [filters.filters]);
  useEffect(() => setPage(current => Math.min(current, pageCount - 1)), [pageCount]);
  const visiblePage = Math.min(page, pageCount - 1);
  return (
    <section className="min-w-0" aria-label={label}>
      <div className="panel-tools justify-between">
        <span className="subtitle">{filters.rows.length} / {rows.length} 条 · 每页 25 条</span>
        <Button size="sm" variant="ghost" onClick={filters.clearFilters}>清除列筛选</Button>
      </div>
      <div className="metric-sheet-scroll max-h-96">
        <ExcelTable aria-label={label} filterModel={filters} className="metric-sheet">
          <TableHeader>
            <TableRow>{columns.map(col => <TableHead key={col.key} className="!px-3">{col.label}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {filters.rows.slice(visiblePage * 25, (visiblePage + 1) * 25).map((row, i) => (
              <TableRow key={[row.woid, row.wopid, row.wtid, row.wtaid, row.sid, row.lwlId, row.arId, row.procedureNo, i].join(':')}>
                {columns.map(col => {
                  return (
                    <TableCell key={col.key} data-filter-value={row[col.key] ?? ''} className={col.type === 'number' ? 'text-right tabular-nums' : ''}>
                      {details && col.key === details.key ? (
                        <button
                          type="button"
                          className="text-link mes-record-link"
                          aria-label={`查看${details.label}详情`}
                          aria-description={mesText(row[col.key]) || undefined}
                          onClick={e => details.onOpen(row, e.currentTarget)}
                        >
                          {mesText(row[col.key]) || '查看详情'}
                        </button>
                      ) : col.key === 'workorderNo' && onOpen && mesText(row[col.key]) ? (
                        <button
                          type="button"
                          className="text-link mes-order-link"
                          aria-label={'查看工单 ' + mesText(row.workorderNo) + ' 详情'}
                          onClick={e => onOpen(row, e.currentTarget)}
                        >
                          {mesValue(row[col.key])}
                        </button>
                      ) : (
                        <span className={wrapValues ? 'block mes-wrapped-value' : 'block max-w-xs truncate'}>{mesValue(row[col.key])}</span>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </ExcelTable>
      </div>
      {!filters.rows.length && <p className="empty subtitle">当前范围暂无记录。</p>}
      <div className="table-footer justify-end gap-3">
        <Button size="sm" variant="outline" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>上一页</Button>
        <span>{visiblePage + 1} / {pageCount}</span>
        <Button size="sm" variant="outline" disabled={visiblePage + 1 >= pageCount} onClick={() => setPage(visiblePage + 1)}>下一页</Button>
      </div>
    </section>
  );
}

function AdminResults({rows, columns, label}: {rows: MesRow[]; columns: MesColumn[]; label: string}) {
  const [row, setRow] = useState<MesRow | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const key = (columns.find(col => ['employeeName', 'machineName', 'materialDesc', 'workcenterName', 'fieldLabel', 'andonTitle'].includes(col.key))
    ?? columns.find(col => /名称|姓名|单号|编号|编码|批号|工号/.test(col.label)) ?? columns[0]).key;
  const detailLabel = label.replace(/(列表|详情)$/, '');
  return <>
    <MesTable rows={rows} columns={columns} label={'MES ' + label} rowDetail={{
      key, label: detailLabel, onOpen: (record, button) => {trigger.current = button; setRow(record);},
    }} />
    <Dialog open={!!row} onOpenChange={open => {if (!open) setRow(null);}}>
      <DialogContent className="mes-record-dialog" onCloseAutoFocus={event => {
        event.preventDefault();
        if (trigger.current?.isConnected) trigger.current.focus();
        trigger.current = null;
      }}>
        <DialogHeader>
          <DialogTitle>{detailLabel}详情</DialogTitle>
          <DialogDescription>LightMES · 本次只读查询</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-auto">{row && <MesFields row={row} columns={columns} />}</div>
      </DialogContent>
    </Dialog>
  </>;
}

const deviceLabels = {
  red: '红灯', amber: '黄灯', green: '绿灯', closed: '关灯', offline: '离线',
  unbound: '未接入', disabled: '停用', off: '无回传', stale: '上次快照',
};
type DeviceTone = keyof typeof deviceLabels;
const deviceOrder = Object.keys(deviceLabels) as DeviceTone[];
const deviceColors: Record<DeviceTone, string> = {
  red: 'var(--pmc-chart-late)', amber: 'var(--pmc-chart-warn)', green: 'var(--pmc-chart-safe)',
  closed: 'var(--text-3)', offline: 'var(--text-2)', unbound: 'var(--pmc-chart-muted)',
  disabled: 'var(--border-strong)', off: 'var(--pmc-chart-muted)', stale: 'var(--text-3)',
};
function deviceTone(row: MesRow, stale: boolean): DeviceTone {
  if (mesText(row.status) === '0') return 'disabled';
  if (!mesText(row.sim)) return 'unbound';
  if (stale) return 'stale';
  if (row.onlineLabel === '离线') return 'offline';
  if (mesText(row.status) !== '1' || row.onlineLabel !== '在线') return 'off';
  const light = mesText(row.currentState);
  return light === '100' ? 'red' : light === '010' ? 'amber' : light === '001' ? 'green' : light === '000' ? 'closed' : 'off';
}

export type MesDeviceBoardProps = {
  rows: MesRow[];
  onOpen: (row: MesRow, trigger: HTMLButtonElement) => void;
  onViewRows?: (rows: MesRow[], filter: string) => void;
  compact?: boolean;
  stale?: boolean;
  scopeLabel?: string;
  tasks?: Map<string, MesRow[]>;
  onReset?: () => void;
  selectedId?: string;
};

function MesDeviceBoard({rows, onOpen, onViewRows, compact = false, stale = false, scopeLabel, tasks, onReset, selectedId}: MesDeviceBoardProps) {
  const [tone, setTone] = useState<DeviceTone | 'all'>('all');
  const [search, setSearch] = useState('');
  const [groupBy, setGroupBy] = useState<'workshop' | 'line'>('workshop');
  const cards = useMemo(() => rows.map(row => ({
    row, tone: deviceTone(row, stale), name: mesText(row.machineName) || mesText(row.machineNo) || '未命名设备',
    active: tasks?.get(mesText(row.mid)),
  })), [rows, stale, tasks]);
  const counts = useMemo(() => {
    const c = new Map<DeviceTone, number>();
    for (const card of cards) c.set(card.tone, (c.get(card.tone) ?? 0) + 1);
    return c;
  }, [cards]);
  const keyword = search.trim().toLowerCase();
  const shown = useMemo(
    () => cards.filter(({row, tone: state, name, active}) => (tone === 'all' || state === tone)
      && (!keyword || [name, row.machineNo, row.departmentName].some(value => mesText(value).toLowerCase().includes(keyword))
        || active?.some(job => mesText(job.workorderNo).toLowerCase().includes(keyword))))
      .sort((a, b) => Number(!!b.active) - Number(!!a.active) || deviceOrder.indexOf(a.tone) - deviceOrder.indexOf(b.tone)
        || a.name.localeCompare(b.name, 'zh-CN', {numeric: true})),
    [cards, tone, keyword],
  );
  const grouped = useMemo(() => {
    const map = new Map<string, typeof shown>();
    for (const card of shown) {
      const raw = mesText(card.row.departmentName);
      const parts = raw.split('/').map(p => p.trim()).filter(Boolean);
      const key = compact ? raw || '未标注部门' :
        groupBy === 'workshop'
          ? parts[0] || '未标注车间'
          : parts.length >= 2
            ? `${parts[0]} / ${parts[parts.length - 1]}`
            : parts[0] || '未标注产线';
      const list = map.get(key) || [];
      list.push(card);
      map.set(key, list);
    }
    return [...map.entries()]
      .map(([name, items]) => ({
        name,
        items,
        processing: items.filter(i => i.active).length,
        red: items.filter(i => i.tone === 'red').length,
        amber: items.filter(i => i.tone === 'amber').length,
        green: items.filter(i => i.tone === 'green').length,
      }))
      .sort((a, b) => b.processing - a.processing || b.red - a.red || b.green - a.green || b.items.length - a.items.length);
  }, [shown, groupBy, compact]);

  const states = deviceOrder.filter(id => counts.has(id) || tone === id);
  const filter = [scopeLabel, tone === 'all' ? '' : deviceLabels[tone], search.trim()].filter(Boolean).join(' · ');
  const reset = () => {setSearch(''); setTone('all'); onReset?.();};
  return (
    <section className="mes-device-compact min-w-0" data-subset={!!scopeLabel} aria-label="MES 设备状态看板">
      <div className="mes-fleet-strip">
        <div className="mes-fleet-pills" role="group" aria-label="设备状态筛选">
          <button type="button" className={'mes-fleet-pill is-total' + (tone === 'all' ? ' is-active' : '')}
            onClick={reset} aria-label="筛选全部设备" aria-pressed={tone === 'all'}>
            <span>{scopeLabel || '全部设备'}</span>
            <strong>{cards.length}</strong>
          </button>
          {states.map(id => <button key={id} type="button"
            className={'mes-fleet-pill' + (tone === id ? ' is-active' : '')}
            aria-label={'筛选' + deviceLabels[id]} aria-pressed={tone === id}
            onClick={() => setTone(tone === id ? 'all' : id)}>
            <i style={{background: deviceColors[id]}} />
            <span>{deviceLabels[id]}</span>
            <strong>{counts.get(id) ?? 0}</strong>
          </button>)}
        </div>
        <div className="mes-fleet-search">
          {!compact && <div className="pmc-dash-seg" role="group" aria-label="设备分组方式">
            <button type="button" className={groupBy === 'workshop' ? 'is-active' : ''} onClick={() => setGroupBy('workshop')}>按车间</button>
            <button type="button" className={groupBy === 'line' ? 'is-active' : ''} onClick={() => setGroupBy('line')}>按产线</button>
          </div>}
          <label><Search size={14} aria-hidden="true" />
            <Input type="search" aria-label="搜索设备" placeholder="设备名、编号、部门或工单号" value={search}
              onChange={event => setSearch(event.target.value)} />
          </label>
          <div className="mes-fleet-meta" aria-live="polite">
            <span>{grouped.length} 个部门 · {shown.length} 台</span>
            {onViewRows && shown.length > 0 && <Button size="sm" variant="link" aria-label="查看筛选设备明细"
              onClick={() => onViewRows(shown.map(card => card.row), filter)}>查看明细</Button>}
            {filter && <Button size="sm" variant="link" onClick={reset}>清除筛选</Button>}
          </div>
        </div>
      </div>
      {grouped.length ? (
        <div className="mes-device-groups">
          {grouped.map(g => (
            <div key={g.name} className={'mes-device-group' + (g.items.length > 3 ? ' is-wide' : '')}>
              <div className="mes-device-group-head">
                <div className="mes-device-group-title">
                  <span>{g.name}</span>
                  <span className="mes-dept-pill is-muted">{g.items.length} 台</span>
                </div>
                <div className="mes-device-group-badges">
                  {g.processing > 0 && <span className="mes-dept-pill is-brand">加工中 {g.processing}</span>}
                  {g.red > 0 && <span className="mes-dept-pill is-late">红灯 {g.red}</span>}
                  {g.amber > 0 && <span className="mes-dept-pill is-warn">黄灯 {g.amber}</span>}
                  {g.green > 0 && <span className="mes-dept-pill is-ok">绿灯 {g.green}</span>}
                </div>
              </div>
              <div className="device-board-grid">
                {g.items.map(({row, name, tone: cardTone, active}) => (
                  <button key={row.mid} type="button" className={'mes-compact-card device-card device-card-name device-card--' + cardTone}
                    title={[name, row.machineNo, deviceLabels[cardTone]].filter(Boolean).join(' · ')}
                    aria-pressed={!!selectedId && selectedId === mesText(row.mid)}
                    onClick={e => onOpen(row, e.currentTarget)}>
                    <div className="mes-compact-card-top">
                      <strong>{name}</strong>
                      <span className="mes-machine-state">
                        {cardTone === 'offline' ? <WifiOff size={12} /> : cardTone !== 'unbound' && <i />}
                        {deviceLabels[cardTone]}
                      </span>
                    </div>
                    <span className="mes-machine-code">{mesText(row.machineNo) || '—'}</span>
                    {active?.map(job => <span className="mes-machine-job" key={JSON.stringify([job.workorderNo, job.procedureNo, job.procedureName])}>
                      <b>{job.workorderNo}</b>
                      <span>加工中{job.procedureName || job.procedureNo ? ' · ' + (job.procedureName || job.procedureNo) : ''}</span>
                    </span>)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty subtitle">当前筛选下暂无设备。</p>
      )}
    </section>
  );
}

const RUN_STATE_LABEL = {producing: '正在生产', waiting: '待投产', done: '已完工'};

function orderTiming(order: MesOrderGroup) {
  switch (order.otdBucket) {
    case 'overdueWip': return {text: `逾期 ${order.overdueDays}天`, cls: 'is-late'};
    case 'soonWip': return {text: order.daysToDue === 0 ? '今天到期' : `${order.daysToDue} 天后到期`, cls: 'is-warn'};
    case 'normalWip': return {text: '正常在制', cls: 'is-ok'};
    case 'noDueDate': return {text: '缺交期', cls: 'is-muted'};
    default: return {text: RUN_STATE_LABEL.done, cls: 'is-ok'};
  }
}

export function MesDashboardPanel({actorId, initialLedgerTab, topic}: {actorId: string; initialLedgerTab?: 'reports'; topic?: MesAdminPage}) {
  const scope = actorId + '\0' + getBusinessTeamScope();
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const storageKey = `${LAYOUT_STORAGE_PREFIX}${actorId}`;

  const [denied, setDenied] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setError] = useState('');

  const [viewMode, setViewMode] = useState<MesViewMode>(initialLedgerTab ? 'ledger' : 'orders');
  const [dept, setDept] = useState('');
  const [timeRange, setTimeRange] = useState<MesTimeRange>('90d');
  const [trendGranularity, setTrendGranularity] = useState<MesTrendGranularity>('day');
  const [planGranularity, setPlanGranularity] = useState<MesPlanGranularity>('month');
  const [selectedPlanKey, setSelectedPlanKey] = useState('');
  const [rankTab, setRankTab] = useState<'dept' | 'procedure' | 'customer'>('dept');

  const [orderWallFilter, setOrderWallFilter] = useState<OrderWallFilter>('wip');
  const orderToolbar = useRef<HTMLDivElement>(null);
  const [orderWallSort, setOrderWallSort] = useState<OrderWallSort>('near');
  const [orderQuery, setOrderQuery] = useState('');
  const [showAllOrders, setShowAllOrders] = useState(false);

  const [detail, setDetail] = useState<DetailRequest | null>(null);

  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [customerFilter, setCustomerFilter] = useState('');
  const [syncDate, setSyncDate] = useState(() => new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'}));
  const [ledgerTab, setLedgerTab] = useState<string>(initialLedgerTab ?? 'orders');

  const dashboard = useDashboardLayout(storageKey, widgets.defaults, widgets.labels, 'mes');

  const detailTrigger = useRef<HTMLElement | null>(null);
  const detailRead = useRef<AbortController | null>(null);
  const syncLock = useRef(false);

  const snapshot = useQuery<MesDashboardData>({
    queryKey: ['mes-dashboard-data', scope, topic],
    queryFn: ({signal}) => request(topic ? 'mes-dashboard-data?topic=' + topic : 'mes-dashboard-data', undefined, {signal}),
    gcTime: 0,
    enabled: !denied,
    refetchInterval: query => {
      const seconds = query.state.data?.syncIntervalSeconds;
      return seconds && !syncing ? seconds * 1000 : false;
    },
  });
  const loading = snapshot.isFetching;
  const visible = denied || snapshot.isError ? null : snapshot.data ?? null;
  const error = denied ? '查询权限已变化，请重新加载。' : snapshot.error?.message || syncError;

  async function load() {
    const result = await snapshot.refetch();
    if (scopeRef.current === scope) {
      setDenied(false);
      setError('');
    }
    return result.error;
  }

  useEffect(() => {
    setDetail(null);
    setDenied(false);
    setError('');
    return () => detailRead.current?.abort();
  }, [scope]);
  const [inbound, setInbound] = useState<{scope: string; source: InboundScope; trigger: HTMLElement | null} | null>(null);
  function showInbound(source: InboundScope) {
    setInbound({scope, source, trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null});
  }
  useEffect(() => {setInbound(null);}, [scope, dept, timeRange, viewMode]);
  const canSync = visible?.canRefresh && !getBusinessTeamScope();
  const analytics = useMemo(
    () => (visible && !topic ? buildMesAnalytics(visible, {dept, timeRange, trendGranularity, planGranularity}) : null),
    [visible, topic, dept, timeRange, trendGranularity, planGranularity],
  );
  const pmcByKey = useMemo(() => new Map(visible?.pmc?.orders.map(order => [order.key, order])), [visible?.pmc]);
  const groupShortage = useCallback((group: MesOrderGroup) => {
    const keys = new Set(group.workorders.map(row => pmcOrderKey(visible?.pmc, row)));
    const [key] = keys;
    return keys.size === 1 && key ? pmcByKey.get(key)?.inboundShortage ?? null : null;
  }, [visible?.pmc, pmcByKey]);
  const departmentLine = analytics?.deptMatrix.find(line => line.departmentKey === dept);
  const departmentLabel = departmentLine ? `${departmentLine.workshop} / ${departmentLine.dept}` : dept;

  const overdueBuckets = useMemo(() => {
    const buckets = overdueBands.map(band => ({...band, value: 0}));
    for (const order of analytics?.wipOrders ?? []) {
      const index = overdueBandIndex(order.overdueDays);
      if (index >= 0) buckets[index].value++;
    }
    return buckets;
  }, [analytics]);

  const ledger = viewMode === 'ledger' ? analytics : null;
  const customerOrders = ledgerTab === 'reports' ? ledger?.allWorkorders : ledger?.workordersScoped;
  const customers = useMemo(() => [...new Set(customerOrders?.map(row => mesText(row.customerNo)))].sort(), [customerOrders]);

  const {filteredWorkorders, filteredProcedures, filteredSchedules, filteredReports} = useMemo(() => {
    if (!ledger) return {filteredWorkorders: empty, filteredProcedures: empty, filteredSchedules: empty, filteredReports: empty};
    const query = search.trim().toLowerCase();
    const matching = ledger.allWorkorders.filter(
      row =>
        (!customerFilter || mesText(row.customerNo) === (customerFilter === MISSING_CUSTOMER ? '' : customerFilter)) &&
        (stateFilter === 'all' ||
          (stateFilter === 'exception'
            ? row.status === 2 || !!row.errorInfo || row.hasShortageAlert === 1
            : stateFilter === 'late'
              ? row.otdBucket === 'overdueWip'
              : stateFilter === 'soon'
                ? row.otdBucket === 'soonWip'
                : stateFilter === 'mismatch'
                  ? row.matchingState === 'lagging' || row.matchingState === 'pending_schedule'
                  : row.productionState === stateFilter)) &&
        (!query ||
          row.derivedOrderNo.toLowerCase().includes(query) ||
          mesOrderColumns.some(col => mesText(row[col.key]).toLowerCase().includes(query))),
    );
    const numbers = new Set(matching.map(row => row.workorderNo));
    const matches = (row: MesRow) => numbers.has(row.workorderNo);
    const orderRequired = !!customerFilter || stateFilter !== 'all';
    return {
      filteredWorkorders: ledger.workordersScoped.filter(matches),
      filteredProcedures: ledger.proceduresScoped.filter(matches),
      filteredSchedules: ledger.schedulesScoped.filter(matches),
      filteredReports: !orderRequired && !query ? ledger.reportsScoped : ledger.reportsScoped.filter(
        row => matches(row) || (!orderRequired && mesText(row.workorderNo).toLowerCase().includes(query)),
      ),
    };
  }, [ledger, customerFilter, stateFilter, search]);

  const visibleOrderGroups = useMemo(() => {
    if (viewMode !== 'orders' || !analytics) return {total: 0, items: [] as MesOrderGroup[]};
    const q = orderQuery.trim().toLowerCase();
    const sorted = analytics.ordersForCharts.filter(o => {
      if (q) {
        const hit =
          o.orderNo.toLowerCase().includes(q) ||
          o.customerNo.toLowerCase().includes(q) ||
          o.materialCodes.some(m => m.toLowerCase().includes(q)) ||
          o.activeProcedures.some(p => p.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (orderWallFilter === 'wip') return o.runState !== 'done';
      if (orderWallFilter === 'overdue') return o.overdueDays > 0;
      return orderWallFilter === 'all' || o.runState === orderWallFilter || o.otdBucket === orderWallFilter ||
        overdueBands[overdueBandIndex(o.overdueDays)]?.key === orderWallFilter;
    }).sort((a, b) => {
      const byDelay = b.overdueDays - a.overdueDays;
      const byShortage = (groupShortage(b) ?? -1) - (groupShortage(a) ?? -1);
      switch (orderWallSort) {
        case 'near': return Math.abs(a.daysToDue ?? Infinity) - Math.abs(b.daysToDue ?? Infinity) || byDelay;
        case 'overdue': return byDelay || byShortage;
        case 'shortage': return byShortage || byDelay;
        case 'due': return (a.earliestDueDate || '9999').localeCompare(b.earliestDueDate || '9999');
        case 'cycle': return (b.cycleDays ?? -1) - (a.cycleDays ?? -1);
      }
    });
    return {total: sorted.length, items: showAllOrders || q ? sorted : sorted.slice(0, ORDER_WALL_LIMIT)};
  }, [analytics, orderQuery, orderWallFilter, orderWallSort, showAllOrders, viewMode, groupShortage]);

  const activeDetail = detail?.scope === scope ? detail : null;
  const target = activeDetail?.phase === 'ready' ? activeDetail.target : null;
  const orderTarget = target?.kind === 'order' ? target : null;
  const recordTarget = target?.kind === 'record' ? target : null;
  const selectedOrderGroup = orderTarget && analytics?.allOrderGroups.find(order => order.groupKey === orderTarget.groupKey);
  const selectedSubWo: EnrichedMesOrder | undefined | null =
    orderTarget?.workorderId && selectedOrderGroup
      ? selectedOrderGroup.workorders.find(row => mesText(row.woid) === orderTarget.workorderId)
      : null;
  const selectedRecord = useMemo(() => {
    if (!visible || !recordTarget) return null;
    const matches = RECORD_SOURCES[recordTarget.source].rows(visible)?.filter(row => recordIdentity(recordTarget.source, row) === recordTarget.identity);
    if (matches?.length === 1) return matches[0];
    return matches?.find(row => JSON.stringify(row) === recordTarget.submittedRow) ?? null;
  }, [visible, recordTarget]);
  const detailMissing = Boolean(target && (target.kind === 'record' ? !selectedRecord : !selectedOrderGroup || target.workorderId && !selectedSubWo));

  function openLedgerTab(nextTab: string) {
    setLedgerTab(nextTab);
    setViewMode('ledger');
  }

  function ledgerHeading(title: string, tab: string, link: string) {
    return (
      <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
        <strong className="text-foreground">{title}</strong>
        <button type="button" className="text-link" onClick={() => openLedgerTab(tab)}>{link}</button>
      </div>
    );
  }

  function jumpToOrdersWall(filter: OrderWallFilter, query = '') {
    setOrderWallFilter(filter);
    setOrderQuery(query);
    setShowAllOrders(false);
    setViewMode('orders');
    if (dashboard.layout.some(widget => widget.id === 'orderProgress' && widget.hidden)) {
      dashboard.updateLayout(layout => layout.map(widget => widget.id === 'orderProgress' ? {...widget, hidden: false} : widget));
    }
    requestAnimationFrame(() => {
      orderToolbar.current?.focus({preventScroll: true});
      orderToolbar.current?.scrollIntoView({block: 'center'});
    });
  }

  async function openDetail(targetToOpen: DetailTarget, trigger: HTMLElement) {
    detailRead.current?.abort();
    const controller = new AbortController();
    detailRead.current = controller;
    const pending: DetailRequest = {target: targetToOpen, scope: scopeRef.current, phase: 'loading'};
    detailTrigger.current = trigger;
    setDetail(pending);
    const failure = await load();
    if (controller.signal.aborted || pending.scope !== scopeRef.current) return;
    setDetail(current => current === pending ? {
      ...pending,
      phase: failure ? 'error' : 'ready',
      error: failure?.message,
    } : current);
  }

  function chooseSubWorkorder(workorderId: string) {
    setDetail(current => current?.phase === 'ready' && current.target.kind === 'order'
      ? {...current, target: {...current.target, workorderId}}
      : current);
  }

  function openWorkorderFromTable(row: MesRow, trigger: HTMLElement) {
    if (!analytics) return;
    const wo = analytics.allWorkorders.find(
      w => mesText(w.workorderNo) === mesText(row.workorderNo) || (row.woid && mesText(w.woid) === mesText(row.woid)),
    );
    if (wo) void openDetail({kind: 'order', groupKey: wo.groupKey, workorderId: mesText(wo.woid)}, trigger);
    else if (row.wtaid != null) openSourceRecord('reports')(row, trigger);
  }

  function openSourceRecord(source: RecordSource): OpenRow {
    return (row, trigger) => {
      void openDetail({kind: 'record', source, identity: recordIdentity(source, row), submittedRow: JSON.stringify(row)}, trigger);
    };
  }

  function renderSourceTable(source: RecordSource, rows: MesRow[], label: string, onOpen?: OpenRow) {
    const sourceStatus = visible?.sourceStatus?.[source];
    return (
      <>
        <SourceStatus source={source} status={sourceStatus} />
        {(source === 'reports' || sourceHasRows(sourceStatus)) && <MesTable
          key={scope + ':' + source}
          rows={rows}
          columns={RECORD_SOURCES[source].columns}
          label={label}
          onOpen={onOpen}
          rowDetail={{...RECORD_SOURCES[source], onOpen: openSourceRecord(source)}}
        />}
      </>
    );
  }

  async function sync() {
    if (syncLock.current || !canSync) return;
    syncLock.current = true;
    setSyncing(true);
    setError('');
    const frozen = scopeRef.current;
    try {
      await request('mes-dashboard-refresh', {date: syncDate});
      if (frozen === scopeRef.current) await load();
    } catch (e) {
      if (frozen === scopeRef.current) {
        await load();
        setError((e as Error).message);
      }
    } finally {
      syncLock.current = false;
      setSyncing(false);
    }
  }


  function renderWidgetBody(id: WidgetId): ReactNode {
    if (!visible || !analytics) return null;
    const {kpis} = analytics;
    const orderPeriod = visible.lastSuccessAt ? `全部在制 · 基准日 ${analytics.asOf}` : '尚无成功同步快照';
    const overdueRule = '按未完工子工单的最早有效交期计算，每张订单只计一次。';
    const overdueCount = visible.lastSuccessAt && (!kpis.wipOrderCount || kpis.missingDueOrderCount < kpis.wipOrderCount)
      ? kpis.overdueOrderCount : null;
    const sources = visible.sourceStatus;
    const hasComplish = sourceHasRows(sources?.complish);
    const hasErrors = sourceHasRows(sources?.errors);
    const hasAndon = sourceHasRows(sources?.andon);

    if (id === 'pmcInbound') {
      const {orders, ready, unknownOrders, unmatched, total} = analytics.inboundPeriod;
      const onTime = orders.filter(order => order.inboundTimeliness === 'on_time').length;
      const late = orders.filter(order => order.inboundTimeliness === 'late').length;
      const kitCount = orders.filter(order => !order.lineConflict && order.kitRecordedLines === order.lineCount).length;
      return (
        <section className="space-y-2" aria-label="PMC 排期总表汇总指标">
          <p className="subtitle">
            来源 · PMC 排期总表 · 已关联 {fmt(orders.length)} 单 · {fmt(unmatched)} 张 MES 工单关联待核实
          </p>
          <div className="mes-order-banner">
            <PlanStat label="入仓欠数" value={quantity(total, '副')}>
              <span>{fmt(ready.length)} 单可计算 · {fmt(unknownOrders)} 单待核实</span>
              <button type="button" className="text-link" onClick={() => showInbound('inboundPeriod')}>查看入仓欠数明细</button>
            </PlanStat>
            <PlanStat label="入仓准时" value={onTime + late > 0 ? `${fmt(onTime)} 单按期 · ${fmt(late)} 单逾期` : '待核实'}>
              <span>{fmt(orders.length - onTime - late)} 单待核实</span>
            </PlanStat>
            <PlanStat label="齐料进度" value={kitCount > 0 ? `${fmt(kitCount)} 单已登记` : '待核实'}>
              <span>{fmt(orders.length - kitCount)} 单待核实</span>
            </PlanStat>
          </div>
          <p className="subtitle">含所选时段的完工订单，按 PMC 厂内订单去重，含归档明细。</p>
        </section>
      );
    }

    if (id === 'kpis') {
      const hasSnapshot = Boolean(visible.lastSuccessAt);
      const inboundWip = analytics.inboundWip;
      const dailyQty = hasComplish && kpis.avgDailyOutput !== null;
      const dailyTasks = hasComplish && !dailyQty && kpis.avgDailyTasks !== null;
      return (
        <div className="pmc-dash-kpis">
          <Kpi label="正在生产订单" tone="brand" value={hasSnapshot ? fmt(kpis.producingCount) : '—'} unit="单"
            onClick={() => jumpToOrdersWall('producing')}
            summary={`在制 ${fmt(kpis.wipOrderCount)} 单 · 未完工 ${fmt(kpis.wipWorkorderCount)} 张工单`}>
            {visible.lastSuccessAt && (
              <span className="pmc-dash-kpi-sub" title={
                kpis.customerOrderUnlinkedWorkorderCount > 0
                  ? `MES 订单数按生产工单归并。客户订单号来自 remark 等字段，覆盖 ${fmt(kpis.customerOrderLinkedWorkorderCount)}/${fmt(kpis.totalWorkorders)} 工单，已识别 ${fmt(kpis.knownCustomerOrderCount)} 个客户订单；另有 ${fmt(kpis.customerOrderUnlinkedWorkorderCount)} 工单未关联，不强行归并，因此无法给出准确销售订单数。`
                  : `MES 订单数按生产工单归并。客户订单号已覆盖全部 ${fmt(kpis.totalWorkorders)} 工单，共 ${fmt(kpis.knownCustomerOrderCount)} 个客户订单，销售订单数据此统计。`
              }>
                客户订单关联 {fmt(kpis.customerOrderLinkedWorkorderCount)}/{fmt(kpis.totalWorkorders)} · 已知 {fmt(kpis.knownCustomerOrderCount)} 单
              </span>
            )}
          </Kpi>
          <Kpi label="逾期未完工订单" tone={overdueCount ? 'danger' : kpis.missingDueOrderCount ? 'warn' : undefined}
            value={fmt(overdueCount)} unit={overdueCount === null ? undefined : '单'} onClick={() => jumpToOrdersWall('overdue')}
            hint={overdueRule} summary={orderPeriod}>
            {kpis.missingDueOrderCount > 0 && <span className="pmc-dash-kpi-sub">另有 {fmt(kpis.missingDueOrderCount)} 单缺少工单交期</span>}
          </Kpi>
          <Kpi label="订单总欠数" tone="warn" onClick={() => showInbound('inboundWip')}
            value={hasSnapshot ? quantity(inboundWip.total, '副') : '—'}
            hint="查看 PMC 订单入仓欠数及待核实明细"
            summary={hasSnapshot ? `PMC 入仓 · 已计算 ${fmt(inboundWip.ready.length)} 单` : undefined}>
            {hasSnapshot && <span className="pmc-dash-kpi-sub">待核实 {fmt(inboundWip.unknownOrders)} 单 · 未关联 {fmt(inboundWip.unmatched)} 张工单{inboundWip.accessories.length > 0 && ' · 配件已关联 '+fmt(inboundWip.accessories.length)+' 张'}</span>}
          </Kpi>
          <Kpi label="订单平均周期" value={fmt(kpis.avgCycleDays)} unit={kpis.avgCycleDays != null ? '天' : undefined}
            onClick={() => jumpToOrdersWall('wip')} summary={`建单至基准日 ${analytics.asOf}`} />
          <Kpi label="车间日均产出" tone="safe" onClick={() => openLedgerTab('complish')}
            value={dailyQty ? quantity(kpis.avgDailyOutput, kpis.deptOutputUnit && `${kpis.deptOutputUnit}/日`) : dailyTasks ? fmt(kpis.avgDailyTasks) : '—'}
            unit={dailyTasks ? '项/日' : undefined}
            summary={dailyTasks ? `未提供数量单位 · 欠 ${fmt(kpis.deptShortageTasks)} 项` : STATUS_LABELS[sources?.complish?.state ?? 'unavailable']} />
          <Kpi label="设备实效 OEE" value={rate(kpis.avgOee)} onClick={() => setViewMode('machines')}
            summary={`${STATUS_LABELS[sources?.oee?.state ?? 'unavailable']} · 绿灯 ${rate(kpis.avgGreenRate)}`} />
        </div>
      );
    }

    if (id === 'orderProgress') {
      const band = overdueBuckets.find(bucket => bucket.key === orderWallFilter);
      return (
        <div>
          <div className="mes-order-toolbar" ref={orderToolbar} tabIndex={-1}>
            <div className="pmc-dash-seg" role="group" aria-label="订单状态筛选">
              {([
                ['wip', `全部在制 (${kpis.wipOrderCount})`],
                ['producing', `正在生产 (${kpis.producingCount})`],
                ['waiting', `待投产 (${kpis.waitingCount})`],
                ['overdue', `逾期未完工 (${overdueCount ?? '—'})`],
                ['soonWip', `7天内到期 (${kpis.soonOrderCount})`],
                ['normalWip', `正常在制 (${kpis.normalOrderCount})`],
                ['noDueDate', `缺交期 (${kpis.missingDueOrderCount})`],
                ['done', `已完工 · ${dashboardRanges[timeRange]} (${analytics.doneOrders.length})`],
                ['all', `全部 (${kpis.totalOrders})`],
              ] as Array<[OrderWallFilter, string]>).map(([k, lbl]) => (
                <button key={k} type="button" aria-pressed={orderWallFilter === k} className={orderWallFilter === k ? 'is-active' : ''} onClick={() => {setOrderWallFilter(k); setShowAllOrders(false);}}>
                  {lbl}
                </button>
              ))}
              {band && <button type="button" className="is-active" aria-pressed="true" onClick={() => jumpToOrdersWall('overdue')}>{band.label} ({band.value})</button>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="mes-order-search">
                <Search size={14} className="mes-order-search-icon" />
                <input
                  type="text"
                  aria-label="搜索订单号、客户代码或款号"
                  placeholder="搜订单号 / 客户 / 料号（如 C13U）…"
                  value={orderQuery}
                  onChange={e => setOrderQuery(e.target.value)}
                  className="mes-order-search-input"
                />
              </div>
              <div className="pmc-dash-seg" role="group" aria-label="订单排序">
                {([['near', '临近优先'], ['overdue', '按逾期'], ['shortage', '按欠数'], ['due', '按交期'], ['cycle', '按周期']] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={orderWallSort === key} className={orderWallSort === key ? 'is-active' : ''}
                    onClick={() => setOrderWallSort(key)}>{label}</button>
                ))}
              </div>
            </div>
          </div>

          {(band || orderWallFilter === 'overdue') && (
            <p className="subtitle mb-2">{orderPeriod} · 匹配 {fmt(visibleOrderGroups.total)} 单。{overdueRule}</p>
          )}
          {visibleOrderGroups.items.length ? (
            <>
              <div className="mes-order-wall">
                {visibleOrderGroups.items.map(o => {
                  const timing = orderTiming(o);
                  const shortage = groupShortage(o);
                  const showPct = o.qtyPct ?? (o.totalSteps > 0 ? o.stepPct : null);
                  const cardCls = [
                    'mes-order-card',
                    `state-${o.runState}`,
                    `tier-${o.tier}`,
                  ].filter(Boolean).join(' ');
                  return (
                    <button
                      key={o.groupKey}
                      type="button"
                      className={cardCls}
                      onClick={e => void openDetail({kind: 'order', groupKey: o.groupKey, workorderId: ''}, e.currentTarget)}
                      title={`查看订单 ${o.orderNo} 的 ${o.workorderCount} 张子工单及工序快照`}
                    >
                      <div className="mes-order-card-top">
                        <span className="mes-order-no">{o.orderNo}</span>
                        <span className={`mes-dept-pill ${timing.cls}`}>{timing.text}</span>
                      </div>

                      <div className="mes-order-meta">
                        <span>客户 <strong>{o.customerNo}</strong> · 含 <strong>{o.workorderCount}</strong> 张工单</span>
                        <span>交期 {o.earliestDueDate || '未填'}</span>
                      </div>

                      <div>
                        <div className="mes-order-progress-row">
                          <span>{o.qtyPct !== null ? `数量进度（完工 ${quantity(o.doneQty, o.unit)} / 计划 ${quantity(o.planQty, o.unit)}）` : o.totalSteps > 0 ? '查询窗口内工序进度' : '进度待核实'}</span>
                          <strong>{rate(showPct)}</strong>
                        </div>
                        <div className="pmc-dash-hbar-track" style={{height: 7}}>
                          <span className={o.overdueDays > 0 ? 'seg-late' : 'seg-ok'} style={{width: `${showPct ?? 0}%`}} />
                        </div>
                      </div>

                      <div className="mes-order-meta">
                        <span>PMC 入仓欠数 <strong className={shortage == null ? 'muted' : (shortage > 0 ? 'is-danger' : 'is-safe')}>{quantity(shortage, '副')}</strong></span>
                        <span>工序 {o.completedSteps}/{o.totalSteps || '—'} · {o.runState === 'done' ? '周期' : '在制'} {fmt(o.cycleDays)}天</span>
                      </div>

                      <div className="mes-order-tags">
                        {o.runState !== 'done' && <span className="mes-order-tag">{RUN_STATE_LABEL[o.runState]}</span>}
                        {o.confirmedWos > 0 && <span className="mes-order-tag is-brand">已投产 {o.confirmedWos}/{o.workorderCount}</span>}
                        {o.activeProcedures.slice(0, 2).map(p => <span key={p} className="mes-order-tag">{p}</span>)}
                        {o.hasShortageAlert && <span className="mes-order-tag is-late">断料预警</span>}
                        {!o.activeProcedures.length && <span className="mes-order-tag">{o.materialSummary}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>

              {visibleOrderGroups.total > visibleOrderGroups.items.length && (
                <div className="pmc-dash-wall-more">
                  <Button size="sm" variant="outline" onClick={() => setShowAllOrders(true)}>
                    展开全部 {fmt(visibleOrderGroups.total)} 张订单
                  </Button>
                </div>
              )}
              {showAllOrders && visibleOrderGroups.total > ORDER_WALL_LIMIT && (
                <div className="pmc-dash-wall-more">
                  <Button size="sm" variant="outline" onClick={() => setShowAllOrders(false)}>收起列表</Button>
                </div>
              )}
            </>
          ) : (
            <p className="pmc-dash-empty">当前筛选或搜索条件下暂无匹配订单</p>
          )}
        </div>
      );
    }

    if (id === 'deptCards') {
      return analytics.workshopCards.length ? (
        <div className="mes-workshop-grid">
          {analytics.workshopCards.map(ws => {
            const isSelected = dept === ws.workshop;
            const useTaskMode = ws.qtyRatePct === null && hasComplish;
            const displayRate = useTaskMode ? (ws.planTasks > 0 ? ws.taskRatePct : null) : ws.qtyRatePct;
            const ringColor = (displayRate ?? 0) >= 80 ? '#10b981' : (displayRate ?? 0) >= 30 ? '#f59e0b' : (ws.shortageTasks > 0 ? '#ef4444' : '#3b82f6');
            const pill =
              ws.avgOee !== null
                ? {text: `OEE ${ws.avgOee}%`, cls: ws.avgOee >= 60 ? 'is-ok' : 'is-warn'}
                : ws.redMachines > 0
                  ? {text: `${ws.redMachines} 台红灯`, cls: 'is-late'}
                  : ws.greenMachines > 0
                    ? {text: `${ws.greenMachines} 台绿灯`, cls: 'is-ok'}
                    : ws.shortageTasks > 0
                      ? {text: `欠 ${fmt(ws.shortageTasks)} 任务`, cls: 'is-warn'}
                      : {text: '平稳', cls: 'is-muted'};
            const maxLineTasks = Math.max(...ws.lines.map(l => l.planTasks), 1);
            return (
              <div key={ws.workshop} className={`mes-workshop-card ${isSelected ? 'is-active' : ''}`}>
                <button
                  type="button"
                  className="mes-workshop-head"
                  onClick={() => setDept(isSelected ? '' : ws.workshop)}
                  title={isSelected ? '取消车间筛选' : `筛选「${ws.workshop}」`}
                >
                  <div className="mes-workshop-title">
                    <strong>{ws.workshop}</strong>
                    <span className="mes-workshop-sub">{ws.machineCount} 台设备 · {ws.lines.length} 条产线</span>
                  </div>
                  <span className={`mes-dept-pill ${pill.cls}`}>{pill.text}</span>
                </button>

                <div className="mes-dept-card-body">
                  <MiniRing pct={displayRate} color={ringColor} />
                  <div className="mes-dept-metrics">
                    <div className="mes-dept-kv">
                      <span>{useTaskMode ? '欠数任务' : '部门总欠数'}</span>
                      <strong className={(useTaskMode ? ws.shortageTasks : (ws.shortageQty ?? 0)) > 0 ? 'is-danger' : 'is-safe'}>
                        {useTaskMode ? `${fmt(ws.shortageTasks)} 项` : quantity(ws.shortageQty, ws.unit)}
                      </strong>
                    </div>
                    <div className="mes-dept-kv">
                      <span>{useTaskMode ? '计划 / 完成任务' : '计划 / 完成'}</span>
                      <strong>
                        {useTaskMode ? `${fmt(ws.planTasks)} / ${fmt(ws.doneTasks)} 项` : `${quantity(ws.planQty, ws.unit)} / ${quantity(ws.doneQty, ws.unit)}`}
                      </strong>
                    </div>
                    <div className="mes-dept-kv">
                      <span>排产任务</span>
                      <strong>{fmt(ws.scheduledCount)} 项</strong>
                    </div>
                    <div className="mes-dept-kv">
                      <span>异常停机</span>
                      <strong>{hasErrors ? `${ws.errorCount}次 · ${Math.round(ws.errorMinutes / 60)}h` : '—'}</strong>
                    </div>
                  </div>
                </div>

                {ws.lines.length > 0 && (
                  <div className="mes-workshop-lines">
                    <div className="mes-workshop-lines-title">
                      <span>下属生产线</span>
                      <span>{useTaskMode ? '欠数任务 / 设备' : '欠数 / 设备'}</span>
                    </div>
                    {ws.lines.map(line => {
                      const lineActive = dept === line.departmentKey;
                      const barW = useTaskMode
                        ? (line.planTasks > 0 ? Math.max(8, Math.round((line.planTasks / maxLineTasks) * 100)) : 0)
                        : Math.min(100, line.qtyRatePct ?? 0);
                      const okW = useTaskMode ? Math.round((line.taskRatePct / 100) * barW) : barW;
                      const lateW = useTaskMode ? Math.max(0, barW - okW) : 0;
                      return (
                        <button
                          key={line.departmentKey}
                          type="button"
                          className={`mes-line-row ${lineActive ? 'is-active' : ''}`}
                          onClick={() => setDept(lineActive ? '' : line.departmentKey)}
                          title={`${ws.workshop} / ${line.dept} · 任务达成 ${line.taskRatePct}%（${fmt(line.doneTasks)}/${fmt(line.planTasks)} 项）· ${line.machineCount} 台设备`}
                        >
                          <span className="mes-line-name">{line.dept}</span>
                          <span className="pmc-dash-hbar-track" style={{height: 6}}>
                            {okW > 0 && <span className="seg-ok" style={{width: `${okW}%`}} />}
                            {lateW > 0 && <span className="seg-late" style={{width: `${lateW}%`, opacity: 0.78}} />}
                          </span>
                          <span className="mes-line-val">
                            {useTaskMode
                              ? (line.shortageTasks > 0 ? `欠 ${fmt(line.shortageTasks)} 项` : line.planTasks > 0 ? `完 ${fmt(line.doneTasks)} 项` : `${line.machineCount} 台`)
                              : (line.shortageQty === null ? `${line.machineCount} 台` : `欠 ${quantity(line.shortageQty, line.unit)}`)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="pmc-dash-empty">当前时间范围暂无生产部门数据</p>
      );
    }

    if (id === 'machineBoard') {
      return (
        <div className="space-y-3">
          <SourceStatus source="machines" status={sources?.machines} />
          <SourceStatus source="trilights" status={sources?.trilights} />
          {visible.machineMessage && <p className="subtitle">{visible.machineMessage}</p>}
          {sourceHasRows(sources?.machines) && <MesDeviceBoard rows={analytics.machinesScoped} stale={sources?.trilights?.state !== 'current'} onOpen={openSourceRecord('machines')} />}
        </div>
      );
    }

    if (id === 'dailyOutput') {
      const known = analytics.outputTrend.filter(point => point.unit && point.doneQty != null && point.shortageQty != null);
      const units = new Set(known.map(point => point.unit));
      const useQtyMode = hasComplish && units.size === 1;
      const points = useQtyMode ? analytics.outputTrend : analytics.outputTrend.filter(p => p.planTasks > 0 || p.doneTasks > 0 || p.shortageTasks > 0);
      const useTaskMode = !useQtyMode && hasComplish && points.length > 0;
      const trendUnit = useQtyMode ? (known[0]?.unit || '件') : '项';
      const trendBuckets = points.map(p => ({
        key: p.key,
        label: p.label,
        value: useQtyMode ? (p.doneQty ?? 0) : p.doneTasks,
        rows: empty,
        color: 'var(--pmc-chart-main)',
        hint: useQtyMode
          ? `${p.key} · 计划 ${quantity(p.planQty, p.unit)} · 完成 ${quantity(p.doneQty, p.unit)} · 欠数 ${quantity(p.shortageQty, p.unit)} · 达成率 ${rate(p.ratePct)}`
          : `${p.key} · 计划任务 ${fmt(p.planTasks)} 项 · 完成 ${fmt(p.doneTasks)} 项 · 欠数 ${fmt(p.shortageTasks)} 项 · 任务达成率 ${rate(p.taskRatePct)}`,
      }));
      return (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="pmc-dash-seg" role="group" aria-label="产量趋势粒度">
              {([['day', '按日（近14日）'], ['week', '按周'], ['month', '按月']] as Array<[MesTrendGranularity, string]>).map(([k, lbl]) => (
                <button key={k} type="button" className={trendGranularity === k ? 'is-active' : ''} onClick={() => setTrendGranularity(k)}>{lbl}</button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">
              {departmentLabel || '全部生产部门'}{useTaskMode ? ' · 按完成任务项' : ' · 按已完成产量'}
            </span>
          </div>
          <SourceStatus source="complish" status={sources?.complish} />
          {(useQtyMode || useTaskMode) && trendBuckets.length > 0 ? (
            <TrendAreaChart buckets={trendBuckets} unit={trendUnit} onSelect={() => openLedgerTab('complish')} />
          ) : (
            <p className="pmc-dash-empty">当前范围缺少可按同一单位比较的产量趋势数据。<button type="button" className="text-link" onClick={() => openLedgerTab('complish')}>查看达成率明细</button></p>
          )}
        </>
      );
    }

    if (id === 'otdDonut') {
      if (!visible.lastSuccessAt) return <p className="pmc-dash-empty">尚无成功同步快照</p>;
      const buckets = overdueBuckets.filter(bucket => bucket.value > 0);
      return (
        <div className="mes-overdue-donut">
          <p className="subtitle mb-2">{orderPeriod} · 按订单统计</p>
          {overdueCount ? (
            <HealthChart buckets={buckets} total={overdueCount} unit="单" totalLabel="逾期未完工（单）"
              ariaLabel={widgets.labels.otdDonut} radius={56} format={fmt}
              onSelect={bucket => jumpToOrdersWall(bucket.key)} />
          ) : (
            <p className="pmc-dash-empty">
              {overdueCount === null ? '未完工工单缺少交期，无法判断是否逾期' : '当前范围暂无逾期未完工订单'}
            </p>
          )}
          <p className="subtitle mt-2">{overdueRule}</p>
        </div>
      );
    }

    if (id === 'cycleDist') {
      const maxCycle = Math.max(...analytics.cycleBuckets.map(c => c.count ?? 0), 1);
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>统计范围：当前在制订单（{fmt(kpis.wipOrderCount)} 单）</span>
            <span>平均在制周期 <strong className="text-foreground">{fmt(kpis.avgCycleDays)} 天</strong></span>
          </div>
          <div className="pmc-dash-hbars is-stacked">
            {analytics.cycleBuckets.map(c => (
              <button
                key={c.label}
                type="button"
                className="pmc-dash-hbar"
                onClick={() => {
                  setOrderWallFilter('wip');
                  setOrderWallSort('cycle');
                }}
              >
                <span className="pmc-dash-hbar-name">{c.label}</span>
                <span className="pmc-dash-hbar-track">
                  <span className={c.tone === 'late' ? 'seg-late' : c.tone === 'warn' ? 'seg-soon' : 'seg-ok'} style={{width: c.count === null ? '0%' : `${(c.count / maxCycle) * 100}%`}} />
                </span>
                <span className="pmc-dash-hbar-val">{fmt(c.count)} 订单</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (id === 'efficiency') {
      const maxErr = Math.max(...analytics.errorReasons.map(e => e.count), 1);
      return (
        <div className="space-y-4">
          <div className="mes-eff-kpis">
            {metric('设备 OEE / 绿灯率', rate(kpis.avgOee), `/ ${rate(kpis.avgGreenRate)}`)}
            {metric('停机异常累计', hasErrors ? fmt(kpis.errorCount) : '—', hasErrors ? `次 · ${Math.round(kpis.totalErrorMinutes / 60)}h` : undefined)}
            {metric('安灯呼叫 / 超时', hasAndon ? fmt(analytics.andonSummary.total) : '—', hasAndon ? `次 · 超时 ${analytics.andonSummary.processingTimeout}` : undefined)}
          </div>
          <div className="mes-source-grid">
            <SourceStatus source="oee" status={sources?.oee} />
            <SourceStatus source="errors" status={sources?.errors} />
            <SourceStatus source="andon" status={sources?.andon} />
          </div>

          {analytics.oeeDeptBars.length > 0 && (
            <div>
              {ledgerHeading('各产线三色灯时间构成', 'oee', 'OEE 明细')}
              <div className="mes-oee-list">
                {analytics.oeeDeptBars.map(line => (
                  <div key={line.dept} className="mes-oee-row" title={`${line.dept}：OEE ${line.oee}% · 绿灯 ${line.rawGreen}% · 关机/无信号 ${line.closePct}%`}>
                    <div className="mes-oee-head">
                      <strong>{line.dept}</strong>
                      <span>OEE {line.oee}% · 绿灯 {line.rawGreen}%</span>
                    </div>
                    <div className="mes-oee-bar">
                      {line.greenPct > 0 && <span className="mes-oee-seg-green" style={{width: `${line.greenPct}%`}} />}
                      {line.yellowPct > 0 && <span className="mes-oee-seg-yellow" style={{width: `${line.yellowPct}%`}} />}
                      {line.redPct > 0 && <span className="mes-oee-seg-red" style={{width: `${line.redPct}%`}} />}
                      {line.closePct > 0 && <span className="mes-oee-seg-close" style={{width: `${line.closePct}%`}} />}
                    </div>
                  </div>
                ))}
              </div>
              <div className="pmc-dash-legend" style={{marginTop: 8}}>
                <span><i style={{background: '#10b981'}} />绿灯运行</span>
                <span><i style={{background: '#f59e0b'}} />黄灯待机</span>
                <span><i style={{background: '#ef4444'}} />红灯故障</span>
                <span><i style={{background: '#cbd5e1'}} />关机/未回传</span>
              </div>
            </div>
          )}

          <div className="border-t pt-3">
            {ledgerHeading('停机 / 异常原因 Top 6', 'errors', '异常明细')}
            {analytics.errorReasons.length ? (
              <div className="pmc-dash-hbars is-stacked">
                {analytics.errorReasons.slice(0, 6).map(r => (
                  <button key={r.label} type="button" className="pmc-dash-hbar" onClick={() => openLedgerTab('errors')}>
                    <span className="pmc-dash-hbar-name">{r.label}</span>
                    <span className="pmc-dash-hbar-track">
                      <span className={/断料|缺料|故障|断刀/.test(r.label) ? 'seg-late' : 'seg-soon'} style={{width: `${(r.count / maxErr) * 100}%`}} />
                    </span>
                    <span className="pmc-dash-hbar-val">{fmt(r.count)}次 · {Math.round(r.minutes / 60)}h</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="pmc-dash-empty">{hasErrors ? '当前筛选范围暂无异常记录' : '当前范围暂无可用异常数据'}</p>
            )}
          </div>
        </div>
      );
    }

    if (id === 'shortageRank') {
      const items =
        rankTab === 'dept'
          ? analytics.deptMatrixScoped.filter(line => line.planTasks > 0)
            .sort((a, b) => b.shortageTasks - a.shortageTasks)
            .slice(0, 8)
            .map(line => ({key: line.departmentKey, label: `${line.workshop} / ${line.dept}`, total: line.planTasks, late: line.shortageTasks, valText: `欠 ${fmt(line.shortageTasks)} 项`}))
          : rankTab === 'procedure'
            ? analytics.procedureRank.map(p => ({key: p.label, label: p.label, total: p.total, late: p.late, valText: `${fmt(p.total)} 任务`}))
            : analytics.customerShortageRank.map(c => ({key: c.label, label: c.label, total: c.total, late: c.late, valText: `待完成 ${fmt(c.total)} 单 · 逾期 ${fmt(c.late)} 单`}));
      const max = Math.max(...items.map(i => i.total), 1);
      return (
        <div className="space-y-3">
          <div className="pmc-dash-seg" role="group" aria-label="排行维度">
            <button type="button" className={rankTab === 'dept' ? 'is-active' : ''} onClick={() => setRankTab('dept')}>部门未完成任务</button>
            <button type="button" className={rankTab === 'procedure' ? 'is-active' : ''} onClick={() => setRankTab('procedure')}>工序在制瓶颈</button>
            <button type="button" className={rankTab === 'customer' ? 'is-active' : ''} onClick={() => setRankTab('customer')}>客户待完成订单 Top 8</button>
          </div>
          {items.length ? (
            <div className="pmc-dash-hbars is-stacked">
              {items.map(item => {
                const pct = (item.total / max) * 100;
                const latePct = item.total ? Math.min(pct, (item.late / item.total) * pct) : 0;
                const okPct = Math.max(0, pct - latePct);
                return (
                  <button
                    key={item.key}
                    type="button"
                    className="pmc-dash-hbar"
                    onClick={() => {
                      if (rankTab === 'dept') setDept(dept === item.key ? '' : item.key);
                      else if (rankTab === 'customer') jumpToOrdersWall('wip', item.label === '未提供客户' ? '' : item.label);
                      else openLedgerTab('procedures');
                    }}
                  >
                    <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
                    <span className="pmc-dash-hbar-track">
                      <span className="seg-ok" style={{width: `${okPct}%`}} />
                      <span className="seg-late" style={{width: `${latePct}%`}} />
                    </span>
                    <span className="pmc-dash-hbar-val">{item.valText}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="pmc-dash-empty">当前筛选范围暂无排行数据</p>
          )}
        </div>
      );
    }

    if (id === 'planKpis') {
      const {confirmed, arranged} = Object.fromEntries(analytics.launchKitMetrics.map(k => [k.key, k]));
      const {lagging, done} = Object.fromEntries(analytics.processKitMetrics.map(k => [k.key, k]));
      const andonCount = (n: number) => hasAndon ? fmt(n) : '—';
      return (
        <div className="pmc-dash-kpis">
          <Kpi label="在制计划订单" tone="brand" value={fmt(kpis.wipOrderCount)} unit="单" onClick={() => jumpToOrdersWall('wip')}
            summary={`PMC 入仓欠数 ${quantity(analytics.inboundWip.total, '副')} · 已计算 ${fmt(analytics.inboundWip.ready.length)} 单`} />
          <Kpi label="确认投产率" value={rate(confirmed.pct)} onClick={() => jumpToOrdersWall('producing')}
            summary={`已确认 ${fmt(confirmed.ready)} · 待投产 ${fmt(confirmed.missing)}`} />
          <Kpi label="工序排产下发率" value={rate(arranged.pct)} onClick={() => openLedgerTab('schedules')}
            summary={`已下发 ${fmt(arranged.ready)} 订单 · 排产 ${fmt(analytics.schedulesScoped.length)} 项`} />
          <Kpi label="过程滞后 / 不配套" tone={lagging.ready > 0 ? 'danger' : 'safe'}
            value={fmt(lagging.ready)} unit="单" onClick={() => jumpToOrdersWall('overdue')}
            summary={`占比 ${lagging.pct}% · 逾期 ${fmt(kpis.overdueOrderCount)} 单`} />
          <Kpi label="已完工订单" tone="safe" value={fmt(done.ready)} unit="单" onClick={() => jumpToOrdersWall('done')}
            summary={`完工率 ${done.pct}%`} />
          <Kpi label="安灯待料呼叫" tone="warn" onClick={() => openLedgerTab('andon')}
            value={andonCount(analytics.andonSummary.materialWait)} unit={hasAndon ? '次' : undefined}
            summary={`安灯共 ${andonCount(analytics.andonSummary.total)} 次 · 响应超时 ${andonCount(analytics.andonSummary.responseTimeout)} 次`} />
        </div>
      );
    }

    if (id === 'planChart') {
      const rows = analytics.planRows;
      const activePlan = rows.find(r => r.key === selectedPlanKey) ?? rows[0];
      const planBuckets = rows.map(row => ({
        key: row.key,
        label: row.label,
        value: row.orderCount,
        rows: empty,
        color: 'var(--pmc-chart-main)',
        hint: `${row.label} · ${row.orderCount} 订单 · ${row.scheduleCount} 排产项 · 计划 ${quantity(row.planQty, row.unit)} · 欠数 ${quantity(row.shortageQty, row.unit)} · 逾期 ${row.overdueCount} 单`,
      }));
      return (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="pmc-dash-seg" role="group" aria-label="计划周期切换">
              {([['month', '月计划'], ['week', '周计划'], ['day', '日计划']] as Array<[MesPlanGranularity, string]>).map(([k, lbl]) => (
                <button key={k} type="button" className={planGranularity === k ? 'is-active' : ''} onClick={() => {setPlanGranularity(k); setSelectedPlanKey('');}}>{lbl}</button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">点击周期节点查看计划详情</span>
          </div>
          {activePlan ? (
            <>
              <TrendAreaChart buckets={planBuckets} unit="单" activeKey={activePlan.key}
                onSelect={bucket => setSelectedPlanKey(bucket.key)} />
              <div className="mes-plan-detail-strip">
                <div className="mes-plan-stats">
                  <PlanStat label="选中周期" value={activePlan.label} />
                  <PlanStat label="合并订单 / 子工单" value={`${fmt(activePlan.orderCount)} 订单 · ${fmt(activePlan.workorderCount)} 工单`} />
                  <PlanStat label="计划 / 欠数" value={`${quantity(activePlan.planQty, activePlan.unit)} / ${quantity(activePlan.shortageQty, activePlan.unit)}`} />
                  <PlanStat label="排产" value={`${fmt(activePlan.scheduleCount)} 项`} />
                  <PlanStat label="逾期订单" value={`${activePlan.overdueCount} 单`} color={activePlan.overdueCount > 0 ? '#dc2626' : '#059669'} />
                  <PlanStat label="涉及部门" value={activePlan.depts.length ? activePlan.depts.join('、') : '待排产分配'} />
                </div>
                <Button size="sm" variant="outline" onClick={() => openLedgerTab(planGranularity === 'day' ? 'schedules' : 'orders')}>
                  查看排产台账 <ArrowUpRight size={14} />
                </Button>
              </div>
            </>
          ) : (
            <p className="pmc-dash-empty">当前筛选范围暂无计划数据</p>
          )}
        </div>
      );
    }

    if (id === 'orderFunnel') {
      const steps = analytics.pipelineSteps;
      let maxDrop = -1;
      let bottleneck: {from: string; to: string; dropped: number; convPct: number} | null = null;
      const transitions = steps.map((node, i) => {
        if (i === 0) return {dropped: 0, convPct: 100};
        const prev = steps[i - 1];
        const dropped = Math.max(0, prev.count - node.count);
        const convPct = prev.count > 0 ? Math.min(100, Math.round((node.count / prev.count) * 1000) / 10) : 0;
        if (dropped > maxDrop && prev.count > 0) {
          maxDrop = dropped;
          bottleneck = {from: prev.label, to: node.label, dropped, convPct};
        }
        return {dropped, convPct};
      });

      const centerX = 280;
      const maxW = 256;
      const minW = 54;
      const barH = 34;
      const gapH = 22;
      const topPad = 8;
      const totalH = topPad * 2 + steps.length * barH + (steps.length - 1) * gapH;
      const fills = ['#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#10b981'];
      const widths = steps.map((s, i) => (i === 0 ? maxW : Math.max(minW, Math.round(minW + (Math.min(100, s.pct) / 100) * (maxW - minW)))));

      const handleNodeClick = (key: string) =>
        jumpToOrdersWall(
          key === 'done' ? 'done' : key === 'producing' ? 'producing' : key === 'confirmed' ? 'waiting' : 'wip',
        );

      const bn = bottleneck as {from: string; to: string; dropped: number; convPct: number} | null;

      return (
        <div>
          {bn && bn.dropped > 0 ? (
            <div className="mes-funnel-insight">
              <span>
                <strong>当前最大卡点：</strong>
                {bn.from} → {bn.to}，滞留 <strong>{fmt(bn.dropped)} 单</strong>（步间转化 {bn.convPct}%）
              </span>
              <button type="button" className="underline font-semibold whitespace-nowrap" onClick={() => jumpToOrdersWall('waiting')}>
                去查看
              </button>
            </div>
          ) : (
            <div className="mes-funnel-insight is-ok">
              <span><strong>流转顺畅：</strong>各生产阶段订单转化平稳，无明显断崖卡点</span>
            </div>
          )}

          <div className="mes-funnel-svg-box">
            <svg viewBox={`0 0 568 ${totalH}`} className="mes-funnel-svg" role="img" aria-label="订单投产与流转漏斗图">

              {steps.map((node, i) => {
                if (i >= steps.length - 1) return null;
                const y1 = topPad + i * (barH + gapH) + barH;
                const y2 = topPad + (i + 1) * (barH + gapH);
                const ym = (y1 + y2) / 2;
                const x1L = centerX - widths[i] / 2;
                const x1R = centerX + widths[i] / 2;
                const x2L = centerX - widths[i + 1] / 2;
                const x2R = centerX + widths[i + 1] / 2;
                const tr = transitions[i + 1];
                const isSevere = tr.dropped > 0 && tr.convPct < 55;
                return (
                  <g key={`conn-${node.key}`}>
                    <path
                      d={`M ${x1L} ${y1} C ${x1L} ${ym}, ${x2L} ${ym}, ${x2L} ${y2} L ${x2R} ${y2} C ${x2R} ${ym}, ${x1R} ${ym}, ${x1R} ${y1} Z`}
                      fill={isSevere ? '#fee2e2' : '#dbeafe'}
                      opacity={isSevere ? 0.72 : 0.65}
                    />

                    <rect
                      x={436}
                      y={ym - 9}
                      width={124}
                      height={18}
                      rx={9}
                      fill={isSevere ? '#fef2f2' : '#f1f5f9'}
                      stroke={isSevere ? '#fca5a5' : '#e2e8f0'}
                    />
                    <text
                      x={498}
                      y={ym + 3.5}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight={isSevere ? '700' : '600'}
                      fill={isSevere ? '#dc2626' : '#475569'}
                    >
                      {isSevere ? `卡住 ${fmt(tr.dropped)} 单 (${tr.convPct}%)` : `↓ 转化 ${tr.convPct}%`}
                    </text>
                  </g>
                );
              })}


              {steps.map((node, i) => {
                const y = topPad + i * (barH + gapH);
                const w = widths[i];
                const x = centerX - w / 2;
                const fill = fills[i] || fills[fills.length - 1];
                return (
                  <g
                    key={node.key}
                    className="mes-funnel-hit"
                    onClick={() => handleNodeClick(node.key)}
                  >
                    <title>{`${node.label}：${fmt(node.count)} 订单（占总订单 ${node.pct}%）· ${node.sub}`}</title>

                    <text x={4} y={y + 15} fontSize="12.5" fontWeight="700" fill="#111827">
                      {node.step} {node.label}
                    </text>
                    <text x={4} y={y + 29} fontSize="10.5" fill="#6b7280">
                      {node.sub}
                    </text>


                    <rect x={x} y={y} width={w} height={barH} rx={7} fill={fill} />
                    <text
                      x={centerX}
                      y={y + 21}
                      textAnchor="middle"
                      fontSize="12.5"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      {fmt(node.count)} 单
                    </text>


                    <text x={436} y={y + 21} fontSize="12" fontWeight="700" fill="#1e293b">
                      {node.pct}%
                    </text>
                    <text x={476} y={y + 21} fontSize="10.5" fill="#64748b">
                      总占比
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      );
    }

    if (id === 'reportQuality') {
      const rq = analytics.reportQuality;
      const primary = rq.byUnit.find(unit => unit.yieldPct !== null);
      return (
        <div className="space-y-4">
          <div className="mes-eff-kpis">
            {metric('报工笔数', fmt(rq.totalRecords), '笔')}
            {metric('审批完成率', rate(rq.approvalPct), rq.unknownCount ? `${fmt(rq.unknownCount)} 笔未提供状态` : `${fmt(rq.approvedCount)}/${fmt(rq.totalRecords)}`)}
            {metric('已审批报工良率', rate(primary?.yieldPct), primary?.unit || '')}
          </div>
          <SourceStatus source="reports" status={sources?.reports} />
          <button type="button" className="text-link" onClick={() => openLedgerTab('reports')}>
            查看报工明细 · 审批中 {fmt(rq.pendingCount)} 笔 · 审批完成 {fmt(rq.approvedCount)} 笔
          </button>

          {rq.byUnit.length > 0 && (
            <div className="mes-oee-list">
              {rq.byUnit.map(u => (
                <div key={u.unit} className="mes-oee-row">
                  <div className="mes-oee-head">
                    <strong>{u.unit} · {fmt(u.count)} 笔已审批</strong>
                    <span>良品 {fmt(u.good)} · 加工不良 {fmt(u.badMfg)} · 来料不良 {fmt(u.badInc)}</span>
                  </div>
                  <div className="mes-oee-bar">
                    {(u.yieldPct ?? 0) > 0 && <span className="mes-oee-seg-green" style={{width: `${u.yieldPct}%`}} />}
                    {(u.badMfgPct ?? 0) > 0 && <span className="mes-oee-seg-red" style={{width: `${u.badMfgPct}%`}} />}
                    {(u.badIncPct ?? 0) > 0 && <span className="mes-oee-seg-yellow" style={{width: `${u.badIncPct}%`}} />}
                  </div>
                </div>
              ))}
              <div className="pmc-dash-legend" style={{marginTop: 6}}>
                <span><i style={{background: '#10b981'}} />良品</span>
                <span><i style={{background: '#ef4444'}} />加工不良</span>
                <span><i style={{background: '#f59e0b'}} />来料不良</span>
              </div>
            </div>
          )}

          {rq.byProcedure.length > 0 && (
            <div className="border-t pt-3">
              <h3 className="section-title">已审批工序报工与不良占比</h3>
              <div className="pmc-dash-hbars is-stacked">
                {rq.byProcedure.map(p => {
                  const total = p.good === null || p.bad === null ? 0 : p.good + p.bad;
                  const goodPct = total > 0 && p.good !== null ? p.good / total * 100 : 0;
                  const badPct = total > 0 && p.bad !== null ? p.bad / total * 100 : 0;
                  return (
                    <button key={JSON.stringify([p.label, p.unit])} type="button" className="pmc-dash-hbar" onClick={() => openLedgerTab('reports')}>
                      <span className="pmc-dash-hbar-name">{p.label} · {p.unit}</span>
                      <span className="pmc-dash-hbar-track">
                        <span className="seg-ok" style={{width: `${goodPct}%`}} />
                        <span className="seg-late" style={{width: `${badPct}%`}} />
                      </span>
                      <span className="pmc-dash-hbar-val">良 {fmt(p.good)} · 坏 {fmt(p.bad)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      );
    }

    const kitSection = (stage: 'launch' | 'process') => {
      const launch = stage === 'launch';
      const metrics = launch ? analytics.launchKitMetrics.filter(k => k.key !== 'material') : analytics.processKitMetrics;
      return (
        <div className={launch ? 'space-y-2.5' : 'space-y-2.5 border-t pt-3'}>
          <div className="flex items-center justify-between text-xs">
            <strong className="text-sm text-foreground">{launch ? '投产就绪状态管理' : '查询窗口内工序状态'}</strong>
            <span className="text-muted-foreground">
              {launch ? '基于工单确认、工艺完备与排产下发' : `合并追踪 ${fmt(visible.procedures?.length ?? 0)} 条工序`}
            </span>
          </div>
          <div className="pmc-dash-kits">
            {metrics.map(k => {
              const segment = k.pct === null ? null : launch
                ? k.pct >= 80 ? 'seg-ok' : k.pct >= 50 ? 'seg-soon' : 'seg-late'
                : k.key === 'lagging' ? 'seg-late' : k.key === 'pending' ? 'seg-soon' : 'seg-ok';
              const filter = k.key === 'done' ? 'done' : k.key === 'pending' ? 'waiting' : 'wip';
              return (
                <button key={k.key} type="button" className="pmc-dash-kit" onClick={() => jumpToOrdersWall(filter)}>
                  <div className="pmc-dash-kit-top">
                    <span>{k.label}</span>
                    <strong>{k.pct === null ? '待核实' : launch ? rate(k.pct) : `${k.pct}%`}
                      <small>{launch ? `已核得 ${fmt(k.ready)} · 待核对 ${fmt(k.missing)} 单` : `${fmt(k.ready)} 订单`}</small>
                    </strong>
                  </div>
                  {segment && <div className="pmc-dash-hbar-track">
                    <span className={segment} style={{width: `${k.pct}%`}} />
                  </div>}
                </button>
              );
            })}
          </div>
        </div>
      );
    };
    return (
      <div className="space-y-4">
        {kitSection('launch')}
        {kitSection('process')}
      </div>
    );
  }

  if (topic) {
    if (loading && !visible) return <p role="status" className="workspace-loading-state">正在读取 MES 看板…</p>;
    if (!visible?.configured) return <div className="error notice" role="alert">
      {error || visible?.configurationMessage || 'MES 连接暂不可用。'}
      <Button variant="outline" size="sm" onClick={() => void load()}>重新加载</Button>
    </div>;
    return <Suspense fallback={<p role="status">正在加载看板…</p>}>
      <MesAdminPanel key={scope + topic} topic={topic} actorId={actorId} data={visible} Results={AdminResults} DeviceBoard={MesDeviceBoard}
        onAccessDenied={() => setDenied(true)} />
    </Suspense>;
  }

  return (
    <div className="pmc-dash" data-mes-dashboard>

      <section className="pmc-dash-bar" aria-label="MES 看板控制栏">
        <div className="pmc-dash-bar-left">
          <div className="pmc-dash-seg" role="group" aria-label="看板分屏切换">
            {([
              ['orders', '① 订单进度'],
              ['workshop', '② 车间与产量'],
              ['plan', '③ 计划与齐套'],
              ['machines', '④ 机器状态与实效'],
              ['ledger', '⑤ 明细台账'],
            ] as Array<[MesViewMode, string]>).map(([k, lbl]) => (
              <button key={k} type="button" className={viewMode === k ? 'is-active' : ''} onClick={() => setViewMode(k)}>{lbl}</button>
            ))}
          </div>

          <MesRangeButtons labels={dashboardRanges} value={timeRange} onChange={setTimeRange} />

          {analytics && analytics.departments.length > 0 && (
            <select
              aria-label="按生产部门筛选"
              value={dept}
              onChange={e => setDept(e.target.value)}
              className="h-8 rounded-md border bg-background px-2.5 text-xs"
            >
              <option value="">全部部门（{analytics.departments.length}）</option>
              {analytics.departments.map(d => <option key={d} value={d}>{d}</option>)}
              {analytics.deptMatrix.length > 0 && <optgroup label="产线">
                {analytics.deptMatrix.map(line => <option key={line.departmentKey} value={line.departmentKey}>{line.workshop} / {line.dept}</option>)}
              </optgroup>}
            </select>
          )}

          {viewMode !== 'ledger' && dashboard.controls}
        </div>

        <div className="pmc-dash-bar-right">
          {analytics && <span className="pmc-dash-asof">基准日 {analytics.asOf}</span>}
          <Button size="sm" variant="outline" disabled={loading || syncing} onClick={() => void load()}>
            <RefreshCw size={14} />刷新
          </Button>
          {canSync && <>
            <Input aria-label="同步查询日期" type="date" value={syncDate} onChange={e => setSyncDate(e.target.value)} className="h-8 w-36 text-xs" />
            <Button size="sm" disabled={syncing} aria-busy={syncing} onClick={() => void sync()}>
              {syncing ? '同步中…' : '同步 MES'}
            </Button>
          </>}
        </div>
        <TimeRangeCoverage range={timeRange} coverage={analytics?.coverage} />
      </section>

      {error && <p role="alert" className="error notice">{error}</p>}
      {loading && !visible && <div role="status" className="workspace-loading-state"><span className="workspace-spinner" />正在读取 MES 看板…</div>}

      {visible && analytics && (
        <>
          <div className="pmc-dash-asof flex flex-wrap items-center gap-3 px-1" role="status">
            <span>按客户和订单号归组 <strong>{fmt(analytics.allOrderGroups.length)}</strong> 组 · {fmt(analytics.allWorkorders.length)} 张 MES 工单</span>
            {visible.lastSuccessAt ? <span>工单同步于 {dateTime(visible.lastSuccessAt)}</span> : visible.configured && <strong>尚未同步</strong>}
            {dept && (
              <span className="text-blue-700 font-medium">
                当前部门 {departmentLabel}
                <button type="button" className="ml-1 underline" onClick={() => setDept('')}>清除</button>
              </span>
            )}
          </div>

          {!visible.configured && (
            <div className="note">
              <h3 className="font-semibold">尚未配置 MES 只读凭证</h3>
              <p>{visible.configurationMessage}</p>
            </div>
          )}
          {visible.lastError && <p role="alert" className="error notice">最近同步未完成：{visible.lastError} 当前保留上次成功快照。</p>}
          {visible.configured && <details className="mes-source-summary">
            <summary>
              同步状态
              {dashboardSources.some(source => ['stale', 'unavailable'].includes(visible.sourceStatus?.[source]?.state)) && ' · 部分来源待同步'}
            </summary>
            <div className="mes-source-grid">
              {dashboardSources.map(source => <SourceStatus key={source} source={source} status={visible.sourceStatus?.[source]} overview />)}
            </div>
          </details>}

          {viewMode === 'ledger' ? (
            <article className="pmc-dash-card space-y-3">
              {['orders', 'procedures', 'schedules', 'reports'].includes(ledgerTab) && <div className="filterbar metric-detail-filters">
                <Field label="搜索订单号或工单">
                  <Input aria-label="搜索 MES 订单或工单" placeholder="订单号、工单号、产品、备注…" value={search} onChange={e => setSearch(e.target.value)} />
                </Field>
                <Field label="客户代码">
                  <select aria-label="MES 客户筛选" value={customerFilter} onChange={e => setCustomerFilter(e.target.value)}>
                    <option value="">全部客户</option>
                    {customers.map(code => <option key={code} value={code || MISSING_CUSTOMER}>{code || '未提供客户代码'}</option>)}
                  </select>
                </Field>
                <Field label="工单状态">
                  <select aria-label="MES 生产情况筛选" value={stateFilter} onChange={e => setStateFilter(e.target.value)}>
                    <option value="all">全部情况</option>
                    <option value="生产中">生产中</option>
                    <option value="待生产">待生产</option>
                    <option value="已完成">已完成</option>
                    <option value="late">已逾期</option>
                    <option value="soon">7天内到期</option>
                    <option value="mismatch">过程待排/滞后</option>
                    <option value="exception">异常/断料</option>
                  </select>
                </Field>
                <Button variant="ghost" onClick={() => {setSearch(''); setCustomerFilter(''); setStateFilter('all');}}>重置条件</Button>
              </div>}
              <Tabs value={ledgerTab} onValueChange={setLedgerTab} className="min-w-0">
                <div className="panel-tools overflow-x-auto">
                  <TabsList variant="line" aria-label="MES 台账分类">
                    {[
                      ['orders', `MES 子工单 (${filteredWorkorders.length})`],
                      ['procedures', `工序进度 (${filteredProcedures.length})`],
                      ['schedules', `排产情况 (${filteredSchedules.length})`],
                      ['complish', `达成率报表 (${sourceHasRows(visible.sourceStatus?.complish) ? analytics.complishScoped.length : '—'})`],
                      ['oee', `设备 OEE (${sourceHasRows(visible.sourceStatus?.oee) ? analytics.oeeScoped.length : '—'})`],
                      ['errors', `异常停机 (${sourceHasRows(visible.sourceStatus?.errors) ? analytics.errorScoped.length : '—'})`],
                      ['andon', `安灯记录 (${sourceHasRows(visible.sourceStatus?.andon) ? analytics.andonScoped.length : '—'})`],
                      ['reports', `报工明细 (${filteredReports.length})`],
                      ['machines', `设备三色灯 (${sourceHasRows(visible.sourceStatus?.machines) ? analytics.machinesScoped.length : '—'})`],
                    ].map(([tid, lbl]) => (
                      <TabsTrigger value={tid} key={tid}>{lbl}</TabsTrigger>
                    ))}
                  </TabsList>
                </div>
                <TabsContent value="orders"><MesTable key={scope + ':orders'} rows={filteredWorkorders} columns={mesOrderColumns} label="MES 子工单总览" onOpen={openWorkorderFromTable} /></TabsContent>
                <TabsContent value="procedures">
                  <p className="subtitle px-2 pb-2">仅显示查询窗口内有变化的工序。</p>
                  <MesTable key={scope + ':procedures'} rows={filteredProcedures} columns={mesProcedureColumns} label="MES 工序进度" onOpen={openWorkorderFromTable} />
                </TabsContent>
                <TabsContent value="schedules"><MesTable key={scope + ':schedules'} rows={filteredSchedules} columns={mesScheduleColumns} label="MES 排产情况" onOpen={openWorkorderFromTable} /></TabsContent>
                <TabsContent value="complish">{renderSourceTable('complish', analytics.complishScoped, 'MES 部门达成率报表')}</TabsContent>
                <TabsContent value="oee">{renderSourceTable('oee', analytics.oeeScoped, 'MES 设备 OEE 报表')}</TabsContent>
                <TabsContent value="errors">{renderSourceTable('errors', analytics.errorScoped, 'MES 异常停机记录', openWorkorderFromTable)}</TabsContent>
                <TabsContent value="andon">{renderSourceTable('andon', analytics.andonScoped, 'MES 安灯报表')}</TabsContent>
                <TabsContent value="reports">{renderSourceTable('reports', filteredReports, 'MES 报工明细', openWorkorderFromTable)}</TabsContent>
                <TabsContent value="machines">
                  <SourceStatus source="trilights" status={visible.sourceStatus?.trilights} />
                  {visible.machineMessage && <p className="subtitle px-2 pb-2">{visible.machineMessage}</p>}
                  {renderSourceTable('machines', analytics.machinesScoped, 'MES 设备台账')}
                </TabsContent>
              </Tabs>
            </article>
          ) : (
            <DashboardGrid key={storageKey} dashboard={dashboard} renderWidgetBody={renderWidgetBody}
              visible={id => VIEW_WIDGETS[viewMode].has(id) &&
                (id !== 'reportQuality' || analytics.reportQuality.totalRecords > 0)} />
          )}
        </>
      )}

      {inbound?.scope === scope && analytics && (
        <InboundDetails summary={analytics[inbound.source]} period={inbound.source === 'inboundPeriod'}
          trigger={inbound.trigger} onClose={() => setInbound(null)} />
      )}

      <Dialog
        open={!!activeDetail}
        onOpenChange={open => {
          if (!open) {
            detailRead.current?.abort();
            setDetail(null);
          }
        }}
      >
        <DialogContent
          className={activeDetail?.target.kind === 'record' ? 'mes-record-dialog' : 'metric-dialog'}
          showCloseButton={false}
          onCloseAutoFocus={e => {
            e.preventDefault();
            const trigger = detailTrigger.current;
            if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus();
            detailTrigger.current = null;
          }}
        >
          <div className="metric-detail-heading">
            <DialogHeader>
              <DialogTitle>
                {recordTarget && selectedRecord
                  ? `${RECORD_SOURCES[recordTarget.source].label}详情`
                  : selectedSubWo ? `子工单详情 · ${mesText(selectedSubWo.workorderNo)}`
                    : selectedOrderGroup ? `订单生产进度 · ${selectedOrderGroup.orderNo}` : 'MES 记录详情'}
              </DialogTitle>
              <DialogDescription>
                {selectedOrderGroup
                  ? `客户 ${selectedOrderGroup.customerNo} · 订单 ${selectedOrderGroup.orderNo} · ${selectedOrderGroup.workorderCount} 张 MES 工单`
                  : visible?.sourceLabel || 'MES 只读快照'}
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-2">
              {selectedSubWo && (
                <Button size="sm" variant="outline" onClick={() => chooseSubWorkorder('')}>
                  <ArrowLeft size={14} />返回订单总览
                </Button>
              )}
              <DialogClose asChild>
                <Button variant="ghost" size="icon" aria-label={activeDetail?.target.kind === 'record' ? '关闭记录详情' : '关闭订单进度详情'}><X size={18} /></Button>
              </DialogClose>
            </div>
          </div>

          {activeDetail?.phase === 'loading' ? (
            <p role="status" className="empty subtitle">正在核对读取权限…</p>
          ) : activeDetail?.phase === 'error' || detailMissing ? (
            <p role="alert" className="error notice">{activeDetail?.error || '该记录在当前快照或授权范围内不可用。'}</p>
          ) : recordTarget && selectedRecord ? (
            <div className="min-h-0 overflow-auto space-y-3">
              <SourceStatus source={recordTarget.source} status={visible?.sourceStatus?.[recordTarget.source]} />
              {recordTarget.source === 'machines' && <SourceStatus source="trilights" status={visible?.sourceStatus?.trilights} />}
              <MesFields row={selectedRecord} columns={RECORD_SOURCES[recordTarget.source].columns} />
            </div>
          ) : selectedSubWo ? (
            <div className="min-h-0 overflow-auto space-y-5">
              <p className="subtitle">
                {visible?.sourceLabel} · 工序、排产查询窗口 {visible?.windowStart ? sourceWindow(visible.windowStart, visible.windowEnd) : '未提供'}
              </p>
              <MesFields row={selectedSubWo} columns={mesOrderColumns} />
              <PmcOrderMetrics pmc={visible?.pmc} workorders={[selectedSubWo]} />
              <h3 className="section-title">查询窗口内有变化的工序</h3>
              <MesTable rows={visible?.procedures.filter(r => r.workorderNo === selectedSubWo.workorderNo) || empty} columns={mesProcedureColumns} label="子工单工序详情" wrapValues />
              <h3 className="section-title">查询窗口内排产</h3>
              <MesTable rows={visible?.schedules.filter(r => r.workorderNo === selectedSubWo.workorderNo) || empty} columns={mesScheduleColumns} label="子工单排产详情" wrapValues />
              {(visible?.reports || []).length > 0 && <>
                <h3 className="section-title">报工明细</h3>
                <SourceStatus source="reports" status={visible?.sourceStatus?.reports} />
                <MesTable rows={visible?.reports.filter(r => r.workorderNo === selectedSubWo.workorderNo) || empty} columns={mesReportColumns} label="工单报工详情" wrapValues />
              </>}
              <h3 className="section-title">关联停机 / 异常</h3>
              <SourceStatus source="errors" status={visible?.sourceStatus?.errors} />
              {sourceHasRows(visible?.sourceStatus?.errors) && <MesTable rows={(visible?.errorReports || empty).filter(r => r.workorderNo === selectedSubWo.workorderNo)} columns={mesErrorColumns} label="子工单异常详情" wrapValues />}
            </div>
          ) : selectedOrderGroup && (
            <div className="min-h-0 overflow-auto space-y-5">

              <div className="mes-order-banner">
                <PlanStat label="订单状态" value={selectedOrderGroup.runState === 'done' ? RUN_STATE_LABEL.done
                  : `${RUN_STATE_LABEL[selectedOrderGroup.runState]} · ${orderTiming(selectedOrderGroup).text}`} />
                <PlanStat label="子工单投产" value={`${selectedOrderGroup.confirmedWos} / ${selectedOrderGroup.workorderCount} 张`} />
                <PlanStat label="总计划 / 已完工" value={`${quantity(selectedOrderGroup.planQty, selectedOrderGroup.unit)} / ${quantity(selectedOrderGroup.doneQty, selectedOrderGroup.unit)}`} />
                <PlanStat label="PMC 入仓欠数" value={quantity(groupShortage(selectedOrderGroup), '副')} />
                <PlanStat label="窗口内工序进度" value={`${selectedOrderGroup.completedSteps} / ${selectedOrderGroup.totalSteps || '—'}`} />
                <PlanStat label={selectedOrderGroup.runState === 'done' ? '交期 / 完工周期' : '在制交期 / 周期'} value={`${selectedOrderGroup.earliestDueDate || '未填'} · ${fmt(selectedOrderGroup.cycleDays)}天`} />
              </div>

              <PmcOrderMetrics pmc={visible?.pmc} workorders={selectedOrderGroup.workorders} />


              <div>
                <h3 className="section-title" style={{marginBottom: 10}}>下属 MES 子工单进度</h3>
                <div className="mes-subwo-list">
                  {selectedOrderGroup.workorders.map(wo => {
                    const unit = mesText(wo.unit);
                    const stepPct = wo.totalSteps > 0 ? Math.min(100, Math.round((wo.completedSteps / wo.totalSteps) * 100)) : 0;
                    return (
                      <button
                        key={mesText(wo.woid) || mesText(wo.workorderNo)}
                        type="button"
                        className="mes-subwo-card"
                        onClick={() => chooseSubWorkorder(mesText(wo.woid))}
                      >
                        <div className="mes-order-card-top">
                          <strong style={{fontSize: 13}}>{mesText(wo.workorderNo)}</strong>
                          <span className={`mes-dept-pill ${wo.overdueDays > 0 ? 'is-late' : wo.status === 9 ? 'is-ok' : wo.status === 3 ? 'is-ok' : 'is-muted'}`}>
                            {mesText(wo.statusLabel)}
                          </span>
                        </div>
                        <div className="mes-order-meta">
                          <span title={mesText(wo.materialDesc)}>{mesText(wo.materialNo)} · {mesText(wo.materialDesc)}</span>
                          <span>交期 {wo.dueDate || '未填'}</span>
                        </div>
                        <div>
                          <div className="mes-order-progress-row">
                            <span>计划 {quantity(wo.planNum, unit)} · 完工 {quantity(wo.doneNum, unit)} · 欠 {quantity(wo.shortageNum, unit)}</span>
                            <strong>工序 {wo.completedSteps}/{wo.totalSteps || '—'}</strong>
                          </div>
                          <div className="pmc-dash-hbar-track" style={{height: 6}}>
                            <span className={wo.overdueDays > 0 ? 'seg-late' : 'seg-ok'} style={{width: `${stepPct}%`}} />
                          </div>
                        </div>
                        <div className="mes-order-meta">
                          <span>当前：{mesText(wo.currentProcedure) || '待开工'} → {mesText(wo.nextProcedure) || '—'}</span>
                          <span className="text-link">查看详情</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
