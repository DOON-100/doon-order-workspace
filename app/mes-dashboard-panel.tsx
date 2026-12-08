'use client';

import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent,type MouseEvent as ReactMouseEvent,type ReactNode} from 'react';
import {ArrowLeft,ArrowUpRight,EyeOff,LayoutGrid,MoreHorizontal,RefreshCw,RotateCcw,Search,X} from 'lucide-react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover,PopoverTrigger} from '@/components/ui/popover';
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
  mesMaterialUseColumns,
  mesOeeColumns,
  mesOrderColumns,
  mesProcedureColumns,
  mesReportColumns,
  mesResultColumns,
  mesScheduleColumns,
  mesText,
  mesDate,
  mesValue,
  type MesColumn,
  type MesDashboardData,
  type MesRow,
  type MesSourceStatus,
} from '@/lib/mes-dashboard';
import {
  buildMesAnalytics,
  inTimeRange,
  type EnrichedMesOrder,
  type MesOrderGroup,
  type MesPlanGranularity,
  type MesTimeRange,
  type MesTrendGranularity,
} from '@/lib/mes-dashboard-analytics';
import {mesHistoryLabels} from '@/lib/mes-dashboard-history';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {getBusinessTeamScope} from './business-team-client';
import {request,dateTime,Field} from './ui';
import './metric-details.css';
import './mes-dashboard.css';

type MesViewMode = 'orders' | 'workshop' | 'plan' | 'machines' | 'ledger';
type OtdBucket = MesOrderGroup['otdBucket'];
type OrderWallFilter = 'producing' | 'wip' | 'overdue' | 'soon' | 'waiting' | 'done' | 'all' | OtdBucket;
type OrderWallSort = 'overdue' | 'shortage' | 'due' | 'cycle';
type WidgetId =
  | 'kpis'
  | 'otdDonut'
  | 'cycleDist'
  | 'orderProgress'
  | 'deptCards'
  | 'dailyOutput'
  | 'shortageRank'
  | 'reportQuality'
  | 'planKpis'
  | 'planChart'
  | 'orderFunnel'
  | 'kitHealth'
  | 'materialFeeding'
  | 'machineBoard'
  | 'efficiency';

type WidgetLayout = {
  id: WidgetId;
  span: number;
  height?: number;
  hidden?: boolean;
};

const WIDGET_LABELS: Record<WidgetId, string> = {
  kpis: '核心生产指标 KPI（按订单合并）',
  otdDonut: '订单 OTD 准时率分布',
  cycleDist: '在制订单周期分布',
  orderProgress: '生产订单进度追踪墙（按订单号合并 · 支持搜单号）',
  deptCards: '生产部门绩效卡片（一级车间 → 下属产线分层）',
  dailyOutput: '每日产量与欠数达成趋势',
  shortageRank: '产线 / 工序 / 客户待完成排行',
  reportQuality: '报工审批与良率',
  planKpis: '计划与齐套核心指标 KPI',
  planChart: '月 / 周 / 日 生产计划概览',
  orderFunnel: '订单投产与流转漏斗图',
  kitHealth: '投产齐套与过程配套健康状态',
  materialFeeding: '投料记录与物料消耗',
  machineBoard: '设备三色灯状态快照（按车间 / 产线分组）',
  efficiency: '设备实效管理（三色灯稼动构成 / 停机原因 / 安灯）',
};

const VIEW_WIDGETS: Record<Exclude<MesViewMode, 'ledger'>, Set<WidgetId>> = {
  orders: new Set(['kpis', 'otdDonut', 'cycleDist', 'orderProgress']),
  workshop: new Set(['deptCards', 'dailyOutput', 'shortageRank', 'reportQuality']),
  plan: new Set(['planKpis', 'planChart', 'orderFunnel', 'kitHealth', 'materialFeeding']),
  machines: new Set(['machineBoard', 'efficiency']),
};

const DEFAULT_LAYOUT: WidgetLayout[] = [
  {id: 'kpis', span: 12},
  {id: 'otdDonut', span: 5},
  {id: 'cycleDist', span: 7},
  {id: 'orderProgress', span: 12},
  {id: 'deptCards', span: 12},
  {id: 'dailyOutput', span: 7},
  {id: 'shortageRank', span: 5},
  {id: 'reportQuality', span: 12},
  {id: 'planKpis', span: 12},
  {id: 'planChart', span: 12},
  {id: 'orderFunnel', span: 6},
  {id: 'kitHealth', span: 6},
  {id: 'materialFeeding', span: 12},
  {id: 'machineBoard', span: 12},
  {id: 'efficiency', span: 12},
];

const LAYOUT_STORAGE_PREFIX = 'doon:mes-dashboard-layout:v8:';
const MISSING_CUSTOMER = '␀';
const empty: MesRow[] = [];
const TIME_RANGE_LABELS: Record<MesTimeRange, string> = {'30d': '近30天', '90d': '近90天', '180d': '近半年', all: '全部'};

function fmt(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('zh-CN');
}

function quantity(n: number | null | undefined, unit: string): string {
  return n == null ? '未提供' : `${fmt(n)}${unit ? ` ${unit}` : ''}`;
}

function rate(n: number | null | undefined): string {
  return n == null ? '—' : `${fmt(n)}%`;
}

const SOURCE_LABELS = {
  machines: '设备台账',
  trilights: '三色灯',
  complish: '达成率',
  oee: 'OEE',
  errors: '异常停机',
  andon: '安灯',
  craft: '工艺资料',
  materialUses: '投料明细',
} satisfies Record<keyof MesDashboardData['sourceStatus'], string>;

type Source = keyof typeof SOURCE_LABELS;
type RecordSource = Exclude<Source, 'trilights' | 'craft'> | 'orderResults' | 'procedureResults';
type OpenRow = (row: MesRow, trigger: HTMLElement) => void;

const RECORD_SOURCES = {
  orderResults: {label: '工单报工结果', key: 'workorderNo', columns: mesResultColumns, rows: (data: MesDashboardData) => data.orderResults, identity: ['wtaid','procedureNo']},
  procedureResults: {label: '工序报工结果', key: 'workorderNo', columns: mesResultColumns, rows: (data: MesDashboardData) => data.procedureResults, identity: ['wtaid','procedureNo']},
  machines: {label: '设备', key: 'machineName', columns: mesMachineColumns, rows: (data: MesDashboardData) => data.machines, identity: ['mid']},
  complish: {label: '达成率记录', key: 'workDate', columns: mesComplishColumns, rows: (data: MesDashboardData) => data.complishReports, identity: ['sid', 'workDate', 'dimension', 'departmentName', 'shiftName', 'unit']},
  oee: {label: 'OEE 记录', key: 'machineNo', columns: mesOeeColumns, rows: (data: MesDashboardData) => data.oeeReports, identity: ['mid', 'simDate', 'machineNo', 'departmentName', 'shiftName']},
  errors: {label: '停机记录', key: 'waitReason', columns: mesErrorColumns, rows: (data: MesDashboardData) => data.errorReports, identity: ['lwlId']},
  andon: {label: '安灯记录', key: 'andonTitle', columns: mesAndonColumns, rows: (data: MesDashboardData) => data.andonReports, identity: ['arId']},
  materialUses: {label: '投料记录', key: 'useMaterialName', columns: mesMaterialUseColumns, rows: (data: MesDashboardData) => data.materialUses, identity: ['id']},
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
        <strong>{TIME_RANGE_LABELS[range]}{range === 'all' && '缓存记录'}</strong>
        {coverage?.requestedStart && <span>报表筛选 {sourceWindow(coverage.requestedStart, coverage.requestedEnd)}</span>}
        {coverage?.earliestDay && <span>缓存最早记录日期 {coverage.earliestDay}</span>}
        {coverage?.reportWindow.start
          ? <span>本轮查询基准 {coverage.reportWindow.start}；工序、排产保留历史缓存，报工明细按配置查询</span>
          : <span>暂无工序、排产及报工快照</span>}
        {restrictedByCache && <strong className="mes-time-coverage-warning">所选时段超出部分报表的缓存查询范围</strong>}
      </div>
      {reports.length > 0 && <ul className="mes-time-coverage-sources">
        {reports.map(report => {
          const window = sourceWindow(report.windowStart, report.windowEnd);
          return (
            <li key={report.source}>
              <strong>{SOURCE_LABELS[report.source]}</strong>
              {report.state === 'stale' && <span>沿用上次快照</span>}
              {report.state === 'unavailable'
                ? <span>暂无可用快照</span>
                : <span>{window ? `查询 ${window}` : '未提供查询范围'}</span>}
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
  if (!overview && state === 'current') return null;
  const window = status ? sourceWindow(status.windowStart, status.windowEnd) : '';
  const label = SOURCE_LABELS[source];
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

function loadLayout(key: string): WidgetLayout[] {
  if (typeof window === 'undefined') return DEFAULT_LAYOUT;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as WidgetLayout[];
    if (!Array.isArray(parsed)) return DEFAULT_LAYOUT;
    const validIds = new Set<WidgetId>(DEFAULT_LAYOUT.map(w => w.id));
    const seen = new Set<WidgetId>();
    const merged: WidgetLayout[] = [];
    for (const item of parsed) {
      if (!item || !validIds.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const def = DEFAULT_LAYOUT.find(d => d.id === item.id)!;
      merged.push({
        id: item.id,
        span: typeof item.span === 'number' ? Math.max(4, Math.min(12, Math.round(item.span))) : def.span,
        height: typeof item.height === 'number' && item.height >= 160 && item.height <= 1200 ? Math.round(item.height) : undefined,
        hidden: Boolean(item.hidden),
      });
    }
    for (const def of DEFAULT_LAYOUT) {
      if (!seen.has(def.id)) merged.push({...def});
    }
    return merged;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function isDefaultLayout(layout: WidgetLayout[]): boolean {
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT);
}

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
  rows, columns, label, onOpen, rowDetail, wrapValues,
}: {
  rows: MesRow[];
  columns: MesColumn[];
  label: string;
  onOpen?: OpenRow;
  rowDetail?: {source: RecordSource; onOpen: OpenRow};
  wrapValues?: boolean;
}) {
  const values = useCallback((row: MesRow) => columns.map(col => row[col.key]), [columns]);
  const filters = useExcelColumnFilters(rows, values);
  const [page, setPage] = useState(0);
  const details = rowDetail ? {...RECORD_SOURCES[rowDetail.source], onOpen: rowDetail.onOpen} : null;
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

type DeviceTone = 'red' | 'amber' | 'green' | 'off';
const deviceTone = (row: MesRow): DeviceTone => {
  if (mesText(row.status) !== '1' || !mesText(row.sim)) return 'off';
  const light = mesText(row.currentState);
  return light === '100' ? 'red' : light === '010' ? 'amber' : light === '001' ? 'green' : 'off';
};
const deviceOrder: Record<DeviceTone, number> = {red: 0, amber: 1, green: 2, off: 3};

function MesDeviceBoard({rows, onOpen}: {rows: MesRow[]; onOpen: OpenRow}) {
  const [tone, setTone] = useState<DeviceTone | 'all'>('all');
  const [groupBy, setGroupBy] = useState<'workshop' | 'line'>('workshop');
  const cards = useMemo(() => rows.map(row => ({row, tone: deviceTone(row)})), [rows]);
  const counts = useMemo(() => {
    const c: Record<DeviceTone, number> = {red: 0, amber: 0, green: 0, off: 0};
    for (const card of cards) c[card.tone]++;
    return c;
  }, [cards]);
  const shown = useMemo(
    () => cards.filter(card => tone === 'all' || card.tone === tone).sort((a, b) => deviceOrder[a.tone] - deviceOrder[b.tone] || mesText(a.row.machineName).localeCompare(mesText(b.row.machineName), 'zh-CN')),
    [cards, tone],
  );
  const grouped = useMemo(() => {
    const map = new Map<string, typeof shown>();
    for (const card of shown) {
      const raw = mesText(card.row.departmentName);
      const parts = raw.split('/').map(p => p.trim()).filter(Boolean);
      const key =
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
        red: items.filter(i => i.tone === 'red').length,
        amber: items.filter(i => i.tone === 'amber').length,
        green: items.filter(i => i.tone === 'green').length,
      }))
      .sort((a, b) => b.red - a.red || b.green - a.green || b.items.length - a.items.length);
  }, [shown, groupBy]);

  const filters: {id: DeviceTone | 'all'; label: string}[] = [
    {id: 'all', label: '全部设备'},
    {id: 'red', label: '红灯 · 需处理'},
    {id: 'amber', label: '黄灯 · 关注'},
    {id: 'green', label: '绿灯 · 正常'},
    {id: 'off', label: '无回传 / 停用'},
  ];
  return (
    <section className="min-w-0" aria-label="MES 设备状态看板">
      <div className="panel-tools justify-between flex-wrap gap-2">
        <span className="subtitle">{cards.length} 台 · 共 {grouped.length} 个{groupBy === 'workshop' ? '车间' : '产线/工序'}分组，红灯优先</span>
        <div className="pmc-dash-seg" role="group" aria-label="设备分组方式">
          <button type="button" className={groupBy === 'workshop' ? 'is-active' : ''} onClick={() => setGroupBy('workshop')}>按车间分组</button>
          <button type="button" className={groupBy === 'line' ? 'is-active' : ''} onClick={() => setGroupBy('line')}>按产线/工序分组</button>
        </div>
      </div>
      <div className="device-board-summary">
        {filters.map(f => (
          <button
            type="button"
            key={f.id}
            className={'device-board-filter ' + (tone === f.id ? 'is-active' : '')}
            onClick={() => setTone(f.id)}
            aria-label={'筛选' + f.label}
          >
            <span className={'device-board-dot ' + (f.id === 'all' ? 'is-all' : 'device-board-dot--' + f.id)} />
            {f.label}
            <b>{f.id === 'all' ? cards.length : counts[f.id as DeviceTone]}</b>
          </button>
        ))}
      </div>
      {grouped.length ? (
        <div className="mes-device-groups">
          {grouped.map(g => (
            <div key={g.name} className="mes-device-group">
              <div className="mes-device-group-head">
                <div className="mes-device-group-title">
                  <span>{g.name}</span>
                  <span className="mes-dept-pill is-muted">{g.items.length} 台</span>
                </div>
                <div className="mes-device-group-badges">
                  {g.red > 0 && <span className="mes-dept-pill is-late">红灯 {g.red}</span>}
                  {g.amber > 0 && <span className="mes-dept-pill is-warn">黄灯 {g.amber}</span>}
                  {g.green > 0 && <span className="mes-dept-pill is-ok">绿灯 {g.green}</span>}
                </div>
              </div>
              <div className="device-board-grid">
                {g.items.map(({row, tone: cardTone}, i) => (
                  <article key={mesText(row.mid) + ':' + i} className={'device-card device-card--' + cardTone} aria-label={mesText(row.machineName) + ' ' + mesText(row.lightLabel)}>
                    <div className="device-card-head">
                      <span className="device-card-light">{mesText(row.lightLabel)}</span>
                      <span className="device-card-online">{mesText(row.onlineLabel)}</span>
                    </div>
                    <button type="button" className="device-card-name text-link text-left" aria-label="查看设备详情" aria-description={mesText(row.machineName) || undefined} onClick={e => onOpen(row, e.currentTarget)}>
                      {mesText(row.machineName) || '未命名设备'}
                    </button>
                    <div className="device-card-line" title={mesText(row.departmentName)}>{mesText(row.departmentName) || '未标注车间'}</div>
                    <div className="device-card-foot">
                      <span className="device-card-status">{mesText(row.statusLabel)}</span>
                      <span className="device-card-code">{mesText(row.machineNo)}</span>
                    </div>
                    {mesText(row.lightUpdatedAt) && <div className="device-card-time">更新 {mesText(row.lightUpdatedAt)}</div>}
                  </article>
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

const RUN_STATE_LABEL: Record<MesOrderGroup['runState'], {text: string; cls: string}> = {
  producing: {text: '正在生产', cls: 'is-ok'},
  waiting: {text: '待投产', cls: 'is-muted'},
  done: {text: '已完工', cls: 'is-ok'},
};

export function MesDashboardPanel({actorId}: {actorId: string}) {
  const scope = actorId + '\0' + getBusinessTeamScope();
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const storageKey = `${LAYOUT_STORAGE_PREFIX}${actorId}`;

  const [data, setData] = useState<MesDashboardData | null>(null);
  const [loadedScope, setLoadedScope] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');

  // Visual dashboard state
  const [viewMode, setViewMode] = useState<MesViewMode>('orders');
  const [dept, setDept] = useState('');
  const [timeRange, setTimeRange] = useState<MesTimeRange>('90d');
  const [trendGranularity, setTrendGranularity] = useState<MesTrendGranularity>('day');
  const [planGranularity, setPlanGranularity] = useState<MesPlanGranularity>('month');
  const [selectedPlanKey, setSelectedPlanKey] = useState('');
  const [rankTab, setRankTab] = useState<'dept' | 'procedure' | 'customer'>('dept');

  // Order-centric progress wall controls
  const [orderWallFilter, setOrderWallFilter] = useState<OrderWallFilter>('producing');
  const [orderWallSort, setOrderWallSort] = useState<OrderWallSort>('overdue');
  const [orderQuery, setOrderQuery] = useState('');
  const [showAllOrders, setShowAllOrders] = useState(false);

  const [detail, setDetail] = useState<DetailRequest | null>(null);

  // Ledger state (isolated in "明细台账与设备" tab)
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [customerFilter, setCustomerFilter] = useState('');
  const [syncDate, setSyncDate] = useState(() => new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'}));
  const [ledgerTab, setLedgerTab] = useState('orders');

  // Free 12-col layout
  const [layout, setLayout] = useState<WidgetLayout[]>(() => loadLayout(storageKey));
  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);
  const [resizingId, setResizingId] = useState<WidgetId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragAllowedRef = useRef(false);

  const generation = useRef(0);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const detailRead = useRef<AbortController | null>(null);
  const syncLock = useRef(false);

  useEffect(() => {
    setLayout(loadLayout(storageKey));
  }, [storageKey]);

  const updateLayout = useCallback(
    (updater: (prev: WidgetLayout[]) => WidgetLayout[]) => {
      setLayout(prev => {
        const next = updater(prev);
        try {
          if (isDefaultLayout(next)) window.localStorage.removeItem(storageKey);
          else window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors.
        }
        return next;
      });
    },
    [storageKey],
  );

  const load = useCallback(async (signal?: AbortSignal) => {
    const sequence = ++generation.current;
    const frozen = scopeRef.current;
    try {
      const result = (await request('mes-dashboard-data', undefined, {signal})) as MesDashboardData;
      if (sequence === generation.current && scopeRef.current === frozen) {
        setData(result);
        setLoadedScope(frozen);
        setError('');
        return {ok: true} as const;
      }
    } catch (e) {
      if (signal?.aborted) return;
      if (sequence === generation.current && scopeRef.current === frozen) {
        const message = (e as Error).message;
        setData(null);
        setError(message);
        return {ok: false, message} as const;
      }
    } finally {
      if (sequence === generation.current && scopeRef.current === frozen) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setLoadedScope('');
    setDetail(null);
    setLoading(true);
    setError('');
    void load(controller.signal);
    return () => {
      controller.abort();
      detailRead.current?.abort();
      generation.current++;
    };
  }, [scope, load]);

  const visible = data && loadedScope === scope ? data : null;
  const analytics = useMemo(
    () => (visible ? buildMesAnalytics(visible, {dept, timeRange, trendGranularity, planGranularity}) : null),
    [visible, dept, timeRange, trendGranularity, planGranularity],
  );
  const departmentLine = analytics?.deptMatrix.find(line => line.departmentKey === dept);
  const departmentLabel = departmentLine ? `${departmentLine.workshop} / ${departmentLine.dept}` : dept;

  const customers = useMemo(
    () => (analytics ? [...new Set(analytics.workordersScoped.map(row => mesText(row.customerNo)))].sort() : []),
    [analytics],
  );

  const filteredWorkorders = useMemo(() => {
    if (!analytics) return empty;
    return analytics.workordersScoped.filter(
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
        (!search ||
          row.derivedOrderNo.toLowerCase().includes(search.trim().toLowerCase()) ||
          mesOrderColumns.some(col => mesText(row[col.key]).toLowerCase().includes(search.trim().toLowerCase()))),
    );
  }, [analytics, customerFilter, stateFilter, search]);

  const filteredNumbers = useMemo(() => new Set(filteredWorkorders.map(r => r.workorderNo)), [filteredWorkorders]);
  const filteredProcedures = useMemo(() => analytics?.proceduresScoped.filter(row => filteredNumbers.has(row.workorderNo)) ?? empty, [analytics, filteredNumbers]);
  const filteredSchedules = useMemo(() => analytics?.schedulesScoped.filter(row => filteredNumbers.has(row.workorderNo)) ?? empty, [analytics, filteredNumbers]);
  const filteredReports = useMemo(() => analytics?.reportsScoped.filter(row => filteredNumbers.has(row.workorderNo)) ?? empty, [analytics, filteredNumbers]);

  // Order-centric filtered list
  const visibleOrderGroups = useMemo(() => {
    if (!analytics) return {total: 0, items: [] as MesOrderGroup[]};
    const q = orderQuery.trim().toLowerCase();
    const base = analytics.ordersForCharts.filter(o => {
      if (q) {
        const hit =
          o.orderNo.toLowerCase().includes(q) ||
          o.customerNo.toLowerCase().includes(q) ||
          o.materialCodes.some(m => m.toLowerCase().includes(q)) ||
          o.activeProcedures.some(p => p.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (orderWallFilter === 'producing') return o.runState === 'producing';
      if (orderWallFilter === 'wip') return o.runState !== 'done';
      if (orderWallFilter === 'overdue') return o.otdBucket === 'overdueWip';
      if (orderWallFilter === 'soon') return o.otdBucket === 'soonWip';
      if (orderWallFilter === 'waiting') return o.runState === 'waiting';
      if (orderWallFilter === 'done') return o.runState === 'done';
      return orderWallFilter === 'all' || o.otdBucket === orderWallFilter;
    });
    const sorted = [...base].sort((a, b) =>
      orderWallSort === 'overdue'
          ? b.overdueDays - a.overdueDays || (b.shortageQty ?? -1) - (a.shortageQty ?? -1)
        : orderWallSort === 'shortage'
          ? (b.shortageQty ?? -1) - (a.shortageQty ?? -1) || b.overdueDays - a.overdueDays
          : orderWallSort === 'due'
            ? (a.earliestDueDate || '9999').localeCompare(b.earliestDueDate || '9999')
            : b.cycleDays - a.cycleDays,
    );
    const limit = viewMode === 'orders' ? 48 : 12;
    return {total: sorted.length, items: showAllOrders || q ? sorted : sorted.slice(0, limit)};
  }, [analytics, orderQuery, orderWallFilter, orderWallSort, showAllOrders, viewMode]);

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

  function openLedgerTab(nextTab: string, opts?: {state?: string; customer?: string; q?: string}) {
    setLedgerTab(nextTab);
    if (opts?.state !== undefined) setStateFilter(opts.state);
    if (opts?.customer !== undefined) setCustomerFilter(opts.customer);
    if (opts?.q !== undefined) setSearch(opts.q);
    setViewMode('ledger');
  }

  function jumpToOrdersWall(filter: OrderWallFilter, query = '') {
    setOrderWallFilter(filter);
    setOrderQuery(query);
    setShowAllOrders(false);
    setViewMode('orders');
  }

  async function openDetail(targetToOpen: DetailTarget, trigger: HTMLElement) {
    detailRead.current?.abort();
    const controller = new AbortController();
    detailRead.current = controller;
    const pending: DetailRequest = {target: targetToOpen, scope: scopeRef.current, phase: 'loading'};
    detailTrigger.current = trigger;
    setDetail(pending);
    const result = await load(controller.signal);
    if (controller.signal.aborted || pending.scope !== scopeRef.current) return;
    setDetail(current => current === pending ? {
      ...pending,
      phase: result?.ok ? 'ready' : 'error',
      error: result?.ok === false ? result.message : undefined,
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
    if (!wo) return;
    void openDetail({kind: 'order', groupKey: wo.groupKey, workorderId: mesText(wo.woid)}, trigger);
  }

  const knownNumbers = new Set(analytics?.allWorkorders.map(row => row.workorderNo) || []);
  const resultRows = (source: 'orderResults' | 'procedureResults') => (visible?.[source] || []).filter(row => (filteredNumbers.has(row.workorderNo) || !knownNumbers.has(row.workorderNo) && !search && !customerFilter && stateFilter === 'all' && !dept) && inTimeRange(mesDate(row.workDate) || mesDate(row.queryDay), timeRange, analytics?.reportAsOf || ''));

  function openSourceRecord(source: RecordSource): OpenRow {
    return (row, trigger) => {
      void openDetail({kind: 'record', source, identity: recordIdentity(source, row), submittedRow: JSON.stringify(row)}, trigger);
    };
  }

  function renderSourceTable(source: Exclude<RecordSource,'orderResults'|'procedureResults'>, rows: MesRow[], label: string, onOpen?: OpenRow) {
    const sourceStatus = visible?.sourceStatus?.[source];
    return (
      <>
        <SourceStatus source={source} status={sourceStatus} />
        {sourceHasRows(sourceStatus) && <MesTable
          key={scope + ':' + source}
          rows={rows}
          columns={RECORD_SOURCES[source].columns}
          label={label}
          onOpen={onOpen}
          rowDetail={{source, onOpen: openSourceRecord(source)}}
        />}
      </>
    );
  }

  async function sync() {
    if (syncLock.current || !visible?.canRefresh) return;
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

  // Drag & resize handlers
  function onDragStart(id: WidgetId, event: DragEvent) {
    if (!dragAllowedRef.current) {
      event.preventDefault();
      return;
    }
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  }
  function onDragOver(id: WidgetId, event: DragEvent) {
    if (!draggingId || draggingId === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) setDragOverId(id);
  }
  function onDrop(targetId: WidgetId, event: DragEvent) {
    event.preventDefault();
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    updateLayout(prev => {
      const from = prev.findIndex(w => w.id === draggingId);
      const to = prev.findIndex(w => w.id === targetId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDraggingId(null);
    setDragOverId(null);
  }
  function startResize(widget: WidgetLayout, mode: 'x' | 'y' | 'xy', event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const cardEl = (event.currentTarget as HTMLElement).closest('.pmc-dash-widget') as HTMLElement | null;
    const gridEl = gridRef.current;
    if (!cardEl || !gridEl) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const startRect = cardEl.getBoundingClientRect();
    const gridW = Math.max(360, gridEl.getBoundingClientRect().width);
    const colW = gridW / 12;
    let latestSpan = widget.span;
    let latestHeight = widget.height ?? Math.round(startRect.height);
    setResizingId(widget.id);
    const onMove = (e: MouseEvent) => {
      if (mode === 'x' || mode === 'xy') {
        const nextW = Math.max(colW * 4, startRect.width + (e.clientX - startX));
        latestSpan = Math.max(4, Math.min(12, Math.round(nextW / colW)));
      }
      if (mode === 'y' || mode === 'xy') {
        latestHeight = Math.max(180, Math.min(1100, Math.round(startRect.height + (e.clientY - startY))));
      }
      updateLayout(prev =>
        prev.map(w =>
          w.id === widget.id
            ? {...w, span: mode === 'y' ? w.span : latestSpan, height: mode === 'x' ? w.height : latestHeight}
            : w,
        ),
      );
    };
    const onUp = () => {
      setResizingId(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  const hiddenCount = layout.filter(w => w.hidden).length;
  const customized = !isDefaultLayout(layout);

  function renderWidgetBody(id: WidgetId): ReactNode {
    if (!visible || !analytics) return null;
    const {kpis} = analytics;
    const sources = visible.sourceStatus;
    const hasComplish = sourceHasRows(sources?.complish);
    const hasErrors = sourceHasRows(sources?.errors);
    const hasAndon = sourceHasRows(sources?.andon);

    if (id === 'kpis') {
      return (
        <div className="pmc-dash-kpis">
          <button type="button" className="pmc-dash-kpi is-brand" onClick={() => jumpToOrdersWall('producing')}>
            <span className="pmc-dash-kpi-label">正在生产订单</span>
            <strong className="pmc-dash-kpi-val">{visible.lastSuccessAt ? fmt(kpis.producingCount) : '—'}<small>单</small></strong>
            <span className="pmc-dash-kpi-sub">在制共 {fmt(kpis.wipOrderCount)} 订单（含 {fmt(kpis.totalWorkorders)} 工单）</span>
          </button>
          <button type="button" className={`pmc-dash-kpi ${kpis.overdueOrderCount > 0 ? 'is-danger' : 'is-safe'}`} onClick={() => jumpToOrdersWall('overdue')}>
            <span className="pmc-dash-kpi-label" title="按已取得的交期和完工时间计算，分母包含逾期未完工订单">订单 OTD 准时率（计算）</span>
            <strong className="pmc-dash-kpi-val">{rate(kpis.otdRatePct)}</strong>
            <span className="pmc-dash-kpi-sub">纳入 {fmt(kpis.otdSampleCount)} 单 · 逾期未完工 {fmt(kpis.overdueOrderCount)} 单</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-warn" onClick={() => jumpToOrdersWall('wip')}>
            <span className="pmc-dash-kpi-label">订单总欠数</span>
            {(() => {
              if (!visible.lastSuccessAt) return <strong className="pmc-dash-kpi-val">—</strong>;
              if (kpis.wipShortageQty !== null) {
                return (
                  <>
                    <strong className="pmc-dash-kpi-val">{quantity(kpis.wipShortageQty, kpis.wipUnit)}</strong>
                    <span className="pmc-dash-kpi-sub">总计划 {quantity(kpis.wipPlanQty, kpis.wipUnit)}</span>
                  </>
                );
              }
              const primary = kpis.wipUnitBreakdown[0];
              const others = kpis.wipUnitBreakdown.slice(1);
              if (primary) {
                return (
                  <>
                    <strong className="pmc-dash-kpi-val">{quantity(primary.shortageQty, primary.unit)}</strong>
                    <span className="pmc-dash-kpi-sub" title="不同单位不混加，主值展示主单位汇总">
                      主单位计划 {quantity(primary.planQty, primary.unit)}{others.length ? ` · 另含 ${others.map(u => `${fmt(u.shortageQty)}${u.unit}`).join(' / ')}` : ''}
                    </span>
                  </>
                );
              }
              return (
                <>
                  <strong className="pmc-dash-kpi-val">未提供</strong>
                  <span className="pmc-dash-kpi-sub">总计划 {quantity(kpis.wipPlanQty, kpis.wipUnit)}</span>
                </>
              );
            })()}
          </button>
          <button type="button" className="pmc-dash-kpi" onClick={() => jumpToOrdersWall('wip')}>
            <span className="pmc-dash-kpi-label">订单平均周期</span>
            <strong className="pmc-dash-kpi-val">{fmt(kpis.avgCycleDays)}{kpis.avgCycleDays != null && <small>天</small>}</strong>
            <span className="pmc-dash-kpi-sub">建单至基准日 {analytics.asOf}</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-safe" onClick={() => openLedgerTab('complish')}>
            <span className="pmc-dash-kpi-label">车间日均产出</span>
            {hasComplish && kpis.avgDailyOutput !== null ? (
              <>
                <strong className="pmc-dash-kpi-val">{quantity(kpis.avgDailyOutput, kpis.deptOutputUnit && `${kpis.deptOutputUnit}/日`)}</strong>
                <span className="pmc-dash-kpi-sub">{STATUS_LABELS[sources?.complish.state ?? 'unavailable']}</span>
              </>
            ) : hasComplish && kpis.avgDailyTasks !== null ? (
              <>
                <strong className="pmc-dash-kpi-val">{fmt(kpis.avgDailyTasks)}<small>项/日</small></strong>
                <span className="pmc-dash-kpi-sub">按任务项（08 未提供数量单位）· 欠 {fmt(kpis.deptShortageTasks)} 项</span>
              </>
            ) : (
              <>
                <strong className="pmc-dash-kpi-val">—</strong>
                <span className="pmc-dash-kpi-sub">{STATUS_LABELS[sources?.complish.state ?? 'unavailable']}</span>
              </>
            )}
          </button>
          <button type="button" className="pmc-dash-kpi" onClick={() => setViewMode('machines')}>
            <span className="pmc-dash-kpi-label">设备实效 OEE</span>
            <strong className="pmc-dash-kpi-val">{rate(kpis.avgOee)}</strong>
            <span className="pmc-dash-kpi-sub">{STATUS_LABELS[sources?.oee.state ?? 'unavailable']} · 绿灯 {rate(kpis.avgGreenRate)}</span>
          </button>
        </div>
      );
    }

    if (id === 'orderProgress') {
      const counts = {
        producing: analytics.ordersForCharts.filter(o => o.runState === 'producing').length,
        wip: analytics.ordersForCharts.filter(o => o.runState !== 'done').length,
        overdue: analytics.ordersForCharts.filter(o => o.otdBucket === 'overdueWip').length,
        soon: analytics.ordersForCharts.filter(o => o.otdBucket === 'soonWip').length,
        waiting: analytics.ordersForCharts.filter(o => o.runState === 'waiting').length,
        done: analytics.ordersForCharts.filter(o => o.runState === 'done').length,
        all: analytics.ordersForCharts.length,
      };
      const otdFilter = analytics.otdBuckets.find(bucket => bucket.key === orderWallFilter);
      return (
        <div>
          <div className="mes-order-toolbar">
            <div className="pmc-dash-seg" role="group" aria-label="订单状态筛选">
              {([
                ['producing', `正在生产 (${counts.producing})`],
                ['wip', `全部在制 (${counts.wip})`],
                ['overdue', `已逾期 (${counts.overdue})`],
                ['soon', `7天内 (${counts.soon})`],
                ['waiting', `待投产 (${counts.waiting})`],
                ['done', `已完工 (${counts.done})`],
                ['all', `全部 (${counts.all})`],
              ] as Array<[OrderWallFilter, string]>).map(([k, lbl]) => (
                <button key={k} type="button" className={orderWallFilter === k ? 'is-active' : ''} onClick={() => {setOrderWallFilter(k); setShowAllOrders(false);}}>
                  {lbl}
                </button>
              ))}
              {otdFilter && <button type="button" className="is-active" aria-pressed="true" onClick={() => jumpToOrdersWall('all')}>{otdFilter.label} ({otdFilter.count})</button>}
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
                <button type="button" className={orderWallSort === 'overdue' ? 'is-active' : ''} onClick={() => setOrderWallSort('overdue')}>按逾期</button>
                <button type="button" className={orderWallSort === 'shortage' ? 'is-active' : ''} onClick={() => setOrderWallSort('shortage')}>按欠数</button>
                <button type="button" className={orderWallSort === 'due' ? 'is-active' : ''} onClick={() => setOrderWallSort('due')}>按交期</button>
                <button type="button" className={orderWallSort === 'cycle' ? 'is-active' : ''} onClick={() => setOrderWallSort('cycle')}>按周期</button>
              </div>
            </div>
          </div>

          {visibleOrderGroups.items.length ? (
            <>
              <div className="mes-order-wall">
                {visibleOrderGroups.items.map(o => {
                  const st = RUN_STATE_LABEL[o.runState];
                  const showPct = o.qtyPct ?? (o.totalSteps > 0 ? o.stepPct : null);
                  const cardCls = [
                    'mes-order-card',
                    `state-${o.runState}`,
                    o.tier === 'severe' ? 'tier-severe' : o.tier === 'warn' ? 'tier-warn' : '',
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
                        <span className={`mes-dept-pill ${o.overdueDays > 0 ? 'is-late' : st.cls}`}>
                          {o.overdueDays > 0 ? `逾期 ${o.overdueDays}天` : st.text}
                        </span>
                      </div>

                      <div className="mes-order-meta">
                        <span>客户 <strong>{o.customerNo}</strong> · 含 <strong>{o.workorderCount}</strong> 张工单</span>
                        <span>交期 {o.earliestDueDate || '未填'}</span>
                      </div>

                      <div>
                        <div className="mes-order-progress-row">
                          <span>{o.qtyPct !== null ? `数量进度（完工 ${quantity(o.doneQty, o.unit)} / 计划 ${quantity(o.planQty, o.unit)}）` : o.totalSteps > 0 ? '已取工序进度' : '数量见子工单原值'}</span>
                          <strong>{rate(showPct)}</strong>
                        </div>
                        <div className="pmc-dash-hbar-track" style={{height: 7}}>
                          <span className={o.overdueDays > 0 ? 'seg-late' : 'seg-ok'} style={{width: `${showPct ?? 0}%`}} />
                        </div>
                      </div>

                      <div className="mes-order-meta">
                        <span>欠数 <strong className={o.shortageQty == null ? 'muted' : (o.shortageQty > 0 ? 'is-danger' : 'is-safe')}>{quantity(o.shortageQty, o.unit)}</strong></span>
                        <span>工序 {o.totalSteps ? `${o.completedSteps}/${o.totalSteps}` : '未取得'} · 在制 {o.cycleDays}天</span>
                      </div>

                      <div className="mes-order-tags">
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
              {showAllOrders && visibleOrderGroups.total > (viewMode === 'orders' ? 48 : 12) && (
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
                  title={isSelected ? '点击取消车间筛选' : `点击按「${ws.workshop}」联动筛选`}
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
                      <span>下属生产线（点击可按单产线筛选）</span>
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
          {sourceHasRows(sources?.machines) && <MesDeviceBoard rows={analytics.machinesScoped} onOpen={openSourceRecord('machines')} />}
        </div>
      );
    }

    if (id === 'dailyOutput') {
      const known = analytics.outputTrend.filter(point => point.unit && point.doneQty != null && point.shortageQty != null);
      const units = new Set(known.map(point => point.unit));
      const useQtyMode = hasComplish && known.length > 0 && units.size === 1;
      const taskPoints = analytics.outputTrend.filter(point => point.planTasks > 0 || point.doneTasks > 0 || point.shortageTasks > 0);
      const useTaskMode = !useQtyMode && hasComplish && taskPoints.length > 0;
      const maxVal = useQtyMode
        ? Math.max(...known.map(point => (point.doneQty ?? 0) + (point.shortageQty ?? 0)), 1)
        : Math.max(...taskPoints.map(point => point.doneTasks + point.shortageTasks), 1);
      return (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="pmc-dash-seg" role="group" aria-label="产量趋势粒度">
              {([['day', '按日（近14日）'], ['week', '按周'], ['month', '按月']] as Array<[MesTrendGranularity, string]>).map(([k, lbl]) => (
                <button key={k} type="button" className={trendGranularity === k ? 'is-active' : ''} onClick={() => setTrendGranularity(k)}>{lbl}</button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">
              {departmentLabel || '全部生产部门'}{useTaskMode ? ' · 按任务项（08 未提供数量单位）' : ''} · 点击柱条查看明细
            </span>
          </div>
          <SourceStatus source="complish" status={sources?.complish} />
          {useQtyMode ? (
            <>
              <div className="pmc-dash-bars mes-bars-chart" style={{gridTemplateColumns: `repeat(${analytics.outputTrend.length}, minmax(0, 1fr))`}}>
                {analytics.outputTrend.map(p => {
                  const total = p.doneQty === null || p.shortageQty === null ? null : p.doneQty + p.shortageQty;
                  const h = Math.round(((total ?? 0) / maxVal) * 130);
                  const okH = total ? Math.round(((p.doneQty ?? 0) / total) * h) : 0;
                  const lateH = Math.max(0, h - okH);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      className="pmc-dash-bar-col"
                      title={`${p.key} · 计划 ${quantity(p.planQty, p.unit)} · 完成 ${quantity(p.doneQty, p.unit)} · 欠数 ${quantity(p.shortageQty, p.unit)} · 达成率 ${rate(p.ratePct)}`}
                      onClick={() => openLedgerTab('complish')}
                    >
                      <span className="pmc-dash-bar-val">{quantity(total, p.unit)}</span>
                      <span className="pmc-dash-bar-stack" style={{height: h}}>
                        <span className="seg-ok" style={{height: okH}} />
                        <span className="seg-late" style={{height: lateH}} />
                      </span>
                      <span className="pmc-dash-bar-lbl">{p.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="pmc-dash-legend mes-bars-legend">
                <span><i className="seg-ok" />已完成产量</span>
                <span><i className="seg-late" />未完成欠数</span>
              </div>
            </>
          ) : useTaskMode ? (
            <>
              <div className="pmc-dash-bars mes-bars-chart" style={{gridTemplateColumns: `repeat(${taskPoints.length}, minmax(0, 1fr))`}}>
                {taskPoints.map(p => {
                  const total = p.doneTasks + p.shortageTasks;
                  const h = Math.max(10, Math.round((total / maxVal) * 130));
                  const okH = total ? Math.round((p.doneTasks / total) * h) : 0;
                  const lateH = Math.max(0, h - okH);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      className="pmc-dash-bar-col"
                      title={`${p.key} · 计划任务 ${fmt(p.planTasks)} 项 · 完成 ${fmt(p.doneTasks)} 项 · 欠数 ${fmt(p.shortageTasks)} 项 · 任务达成率 ${rate(p.taskRatePct)}`}
                      onClick={() => openLedgerTab('complish')}
                    >
                      <span className="pmc-dash-bar-val">{fmt(total)} 项</span>
                      <span className="pmc-dash-bar-stack" style={{height: h}}>
                        <span className="seg-ok" style={{height: okH}} />
                        <span className="seg-late" style={{height: lateH}} />
                      </span>
                      <span className="pmc-dash-bar-lbl">{p.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="pmc-dash-legend mes-bars-legend">
                <span><i className="seg-ok" />已完成任务（项）</span>
                <span><i className="seg-late" />未完成欠数任务（项）</span>
              </div>
            </>
          ) : (
            <p className="pmc-dash-empty">当前范围缺少可按同一单位比较的产量趋势数据。<button type="button" className="text-link" onClick={() => openLedgerTab('complish')}>查看达成率明细</button></p>
          )}
        </>
      );
    }

    if (id === 'otdDonut') {
      const totalOtd = analytics.otdBuckets.reduce((s, b) => s + b.count, 0) || 1;
      const r = 56;
      const circ = 2 * Math.PI * r;
      return (
        <div className="pmc-dash-donut-wrap mes-otd-donut">
          <div className="pmc-dash-donut-box">
            <svg viewBox="0 0 148 148" width="144" height="144" role="img" aria-label="订单 OTD 准时交付分布">
              {(() => {
                let offset = 0;
                return analytics.otdBuckets.map(b => {
                  const len = (b.count / totalOtd) * circ;
                  const el = (
                    <circle
                      key={b.key}
                      cx="74"
                      cy="74"
                      r={r}
                      fill="none"
                      stroke={b.color}
                      strokeWidth="17"
                      strokeDasharray={`${len} ${Math.max(0, circ - len)}`}
                      strokeDashoffset={-offset}
                      transform="rotate(-90 74 74)"
                      className="pmc-dash-donut-seg"
                      onClick={() => jumpToOrdersWall(b.key)}
                    >
                      <title>{`${b.label}：${b.count} 订单`}</title>
                    </circle>
                  );
                  offset += len;
                  return el;
                });
              })()}
            </svg>
            <div className="pmc-dash-donut-center">
              <strong>{rate(kpis.otdRatePct)}</strong>
              <small>OTD 样本 {fmt(kpis.otdSampleCount)} 单</small>
            </div>
          </div>
          <div className="pmc-dash-donut-list">
            {analytics.otdBuckets.map(b => (
              <button
                key={b.key}
                type="button"
                className="pmc-dash-donut-item"
                onClick={() => jumpToOrdersWall(b.key)}
              >
                <span className="pmc-dash-donut-left"><i style={{background: b.color}} />{b.label}</span>
                <span className="pmc-dash-donut-right">{fmt(b.count)} 订单<em>{((b.count / totalOtd) * 100).toFixed(1)}%</em></span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (id === 'cycleDist') {
      const maxCycle = Math.max(...analytics.cycleBuckets.map(c => c.count), 1);
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>统计范围：当前在制订单（{fmt(kpis.wipOrderCount)} 单）</span>
            <span>平均在制周期 <strong className="text-foreground">{kpis.avgCycleDays} 天</strong></span>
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
                  <span className={c.tone === 'late' ? 'seg-late' : c.tone === 'warn' ? 'seg-soon' : 'seg-ok'} style={{width: `${(c.count / maxCycle) * 100}%`}} />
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
            <div className="mes-eff-kpi">
              <span>设备 OEE / 绿灯率</span>
              <strong>{rate(kpis.avgOee)}<small>/ {rate(kpis.avgGreenRate)}</small></strong>
            </div>
            <div className="mes-eff-kpi">
              <span>停机异常累计</span>
              <strong>{hasErrors ? fmt(kpis.errorCount) : '—'}{hasErrors && <small>次 · {Math.round(kpis.totalErrorMinutes / 60)}h</small>}</strong>
            </div>
            <div className="mes-eff-kpi">
              <span>安灯呼叫 / 超时</span>
              <strong>{hasAndon ? fmt(analytics.andonSummary.total) : '—'}{hasAndon && <small>次 · 超时 {analytics.andonSummary.processingTimeout}</small>}</strong>
            </div>
          </div>
          <div className="mes-source-grid">
            <SourceStatus source="oee" status={sources?.oee} />
            <SourceStatus source="errors" status={sources?.errors} />
            <SourceStatus source="andon" status={sources?.andon} />
          </div>

          {analytics.oeeDeptBars.length > 0 && (
            <div>
              <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                <strong className="text-foreground">各产线三色灯时间构成（15 OEE 报表）</strong>
                <button type="button" className="text-link" onClick={() => openLedgerTab('oee')}>OEE 明细</button>
              </div>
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
            <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
              <strong className="text-foreground">停机 / 异常原因 Top 6</strong>
              <button type="button" className="text-link" onClick={() => openLedgerTab('errors')}>异常明细</button>
            </div>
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
      const confirmed = analytics.launchKitMetrics.find(k => k.key === 'confirmed');
      const arranged = analytics.launchKitMetrics.find(k => k.key === 'arranged');
      const lagging = analytics.processKitMetrics.find(k => k.key === 'lagging');
      const done = analytics.processKitMetrics.find(k => k.key === 'done');
      return (
        <div className="pmc-dash-kpis">
          <button type="button" className="pmc-dash-kpi is-brand" onClick={() => jumpToOrdersWall('wip')}>
            <span className="pmc-dash-kpi-label">在制计划订单</span>
            <strong className="pmc-dash-kpi-val">{fmt(kpis.wipOrderCount)}<small>单</small></strong>
            <span className="pmc-dash-kpi-sub">总计划 {quantity(kpis.wipPlanQty, kpis.wipUnit)} · 总欠数 {quantity(kpis.wipShortageQty, kpis.wipUnit)}</span>
          </button>
          <button type="button" className="pmc-dash-kpi" onClick={() => jumpToOrdersWall('producing')}>
            <span className="pmc-dash-kpi-label">确认投产率</span>
            <strong className="pmc-dash-kpi-val">{rate(confirmed?.pct)}</strong>
            <span className="pmc-dash-kpi-sub">已确认 {fmt(confirmed?.ready ?? 0)} · 待投产 {fmt(confirmed?.missing ?? 0)}</span>
          </button>
          <button type="button" className="pmc-dash-kpi" onClick={() => openLedgerTab('schedules')}>
            <span className="pmc-dash-kpi-label">工序排产下发率</span>
            <strong className="pmc-dash-kpi-val">{rate(arranged?.pct)}</strong>
            <span className="pmc-dash-kpi-sub">已下发 {fmt(arranged?.ready ?? 0)} 订单 · 排产 {fmt(analytics.schedulesScoped.length)} 项</span>
          </button>
          <button type="button" className={`pmc-dash-kpi ${(lagging?.ready ?? 0) > 0 ? 'is-danger' : 'is-safe'}`} onClick={() => jumpToOrdersWall('overdue')}>
            <span className="pmc-dash-kpi-label">过程滞后 / 不配套</span>
            <strong className="pmc-dash-kpi-val">{fmt(lagging?.ready ?? 0)}<small>单</small></strong>
            <span className="pmc-dash-kpi-sub">占比 {lagging?.pct ?? 0}% · 逾期 {fmt(kpis.overdueOrderCount)} 单</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-safe" onClick={() => jumpToOrdersWall('done')}>
            <span className="pmc-dash-kpi-label">已完工订单</span>
            <strong className="pmc-dash-kpi-val">{fmt(done?.ready ?? 0)}<small>单</small></strong>
            <span className="pmc-dash-kpi-sub">完工率 {done?.pct ?? 0}%</span>
          </button>
          <button type="button" className="pmc-dash-kpi is-warn" onClick={() => openLedgerTab('andon')}>
            <span className="pmc-dash-kpi-label">安灯待料呼叫</span>
            <strong className="pmc-dash-kpi-val">{hasAndon ? fmt(analytics.andonSummary.materialWait) : '—'}{hasAndon && <small>次</small>}</strong>
            <span className="pmc-dash-kpi-sub">安灯共 {hasAndon ? fmt(analytics.andonSummary.total) : '—'} 次 · 响应超时 {hasAndon ? fmt(analytics.andonSummary.responseTimeout) : '—'} 次</span>
          </button>
        </div>
      );
    }

    if (id === 'planChart') {
      const rows = analytics.planRows;
      const maxPlan = Math.max(...rows.map(row => row.orderCount), 1);
      const activePlan = rows.find(r => r.key === selectedPlanKey) || rows[0] || null;
      return (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="pmc-dash-seg" role="group" aria-label="计划周期切换">
              {([['month', '月计划'], ['week', '周计划'], ['day', '日计划']] as Array<[MesPlanGranularity, string]>).map(([k, lbl]) => (
                <button key={k} type="button" className={planGranularity === k ? 'is-active' : ''} onClick={() => {setPlanGranularity(k); setSelectedPlanKey('');}}>{lbl}</button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">柱高按订单数显示 · 点击周期查看数量和排产</span>
          </div>
          {rows.length ? (
            <>
              <div className="pmc-dash-bars mes-bars-chart mes-plan-bars" style={{gridTemplateColumns: `repeat(${rows.length}, minmax(52px, 1fr))`}}>
                {rows.map(row => {
                  const h = Math.round((row.orderCount / maxPlan) * 130);
                  const lateH = row.orderCount ? Math.round((row.overdueCount / row.orderCount) * h) : 0;
                  const isActive = activePlan?.key === row.key;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      className={`pmc-dash-bar-col ${isActive ? 'mes-plan-bar-active' : ''}`}
                      onClick={() => setSelectedPlanKey(row.key)}
                      aria-pressed={isActive}
                      title={`${row.label} · ${row.orderCount} 订单 · ${row.scheduleCount} 排产项 · 计划 ${quantity(row.planQty, row.unit)} · 欠数 ${quantity(row.shortageQty, row.unit)}`}
                    >
                      <span className="pmc-dash-bar-val">{fmt(row.orderCount)} 单</span>
                      <span className="pmc-dash-bar-stack" style={{height: h}}>
                        <span className="seg-ok" style={{height: h - lateH}} />
                        <span className="seg-late" style={{height: lateH}} />
                      </span>
                      <span className="pmc-dash-bar-lbl">{planGranularity === 'day' ? row.label.slice(5) : row.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="pmc-dash-legend mes-bars-legend">
                <span><i className="seg-ok" />其他订单</span>
                <span><i className="seg-late" />逾期未完工订单</span>
              </div>
              {activePlan && (
                <div className="mes-plan-detail-strip">
                  <div className="mes-plan-stats">
                    <div className="mes-plan-stat"><span>选中周期</span><strong>{activePlan.label}</strong></div>
                    <div className="mes-plan-stat"><span>合并订单 / 子工单</span><strong>{fmt(activePlan.orderCount)} 订单 · {fmt(activePlan.workorderCount)} 工单</strong></div>
                    <div className="mes-plan-stat"><span>计划 / 欠数</span><strong>{quantity(activePlan.planQty, activePlan.unit)} / {quantity(activePlan.shortageQty, activePlan.unit)}</strong></div>
                    <div className="mes-plan-stat"><span>排产</span><strong>{fmt(activePlan.scheduleCount)} 项</strong></div>
                    <div className="mes-plan-stat"><span>逾期订单</span><strong style={{color: activePlan.overdueCount > 0 ? '#dc2626' : '#059669'}}>{activePlan.overdueCount} 单</strong></div>
                    <div className="mes-plan-stat"><span>涉及部门</span><strong>{activePlan.depts.length ? activePlan.depts.join('、') : '待排产分配'}</strong></div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => openLedgerTab(planGranularity === 'day' ? 'schedules' : 'orders')}>
                    查看排产台账 <ArrowUpRight size={14} />
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="pmc-dash-empty">当前筛选范围暂无计划数据</p>
          )}
        </div>
      );
    }

    if (id === 'orderFunnel') {
      const steps = analytics.pipelineSteps;
      // Compute step-to-step conversion & locate biggest bottleneck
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

      // SVG geometry: left labels (0..130), centered curved funnel (140..420, center=280, maxW=260), right drop-off metrics (432..560)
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
              {/* Smooth cubic Bézier flow connectors between stages */}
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
                    {/* Step-to-step conversion pill on right */}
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

              {/* Stage bars + left labels + right volume */}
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
                    {/* Left aligned stage label */}
                    <text x={4} y={y + 15} fontSize="12.5" fontWeight="700" fill="#111827">
                      {node.step} {node.label}
                    </text>
                    <text x={4} y={y + 29} fontSize="10.5" fill="#6b7280">
                      {node.sub}
                    </text>

                    {/* Centered funnel stage bar */}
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

                    {/* Right overall percentage */}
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
            <div className="mes-eff-kpi">
              <span>窗口报工笔数</span>
              <strong>{fmt(rq.totalRecords)}<small>笔</small></strong>
            </div>
            <div className="mes-eff-kpi">
              <span>审批完成率</span>
              <strong>{rate(rq.approvalPct)}<small>{fmt(rq.approvedCount)}/{fmt(rq.totalRecords)}</small></strong>
            </div>
            <div className="mes-eff-kpi">
              <span>已审批报工良率</span>
              <strong>{rate(primary?.yieldPct)}<small>{primary?.unit || ''}</small></strong>
            </div>
          </div>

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
              <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                <strong className="text-foreground">已审批工序报工与不良占比</strong>
                <button type="button" className="text-link" onClick={() => openLedgerTab('reports')}>查看报工明细</button>
              </div>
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

    if (id === 'materialFeeding') {
      const mf = analytics.materialFeeding;
      const maxMat = Math.max(...mf.topMaterials.map(m => m.count), 1);
      return (
        <div className="space-y-4">
          <SourceStatus source="materialUses" status={sources?.materialUses} />
          <div className="mes-eff-kpis">
            <div className="mes-eff-kpi">
              <span>投料记录总数</span>
              <strong>{fmt(mf.totalRecords)}<small>条</small></strong>
            </div>
            <div className="mes-eff-kpi">
              <span>有投料记录的订单</span>
              <strong>{rate(mf.orderCoveragePct)}<small>{fmt(mf.coveredOrders)} 订单</small></strong>
            </div>
            <div className="mes-eff-kpi">
              <span>涉及物料种类</span>
              <strong>{fmt(mf.materialTypes)}<small>种</small></strong>
            </div>
          </div>
          {mf.topMaterials.length > 0 && (
            <div className="border-t pt-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                <strong className="text-foreground">高频投料物料 Top 6（07 投料明细）</strong>
                <button type="button" className="text-link" onClick={() => openLedgerTab('materialUses')}>查看投料明细</button>
              </div>
              <div className="pmc-dash-hbars is-stacked">
                {mf.topMaterials.map(m => (
                  <button key={m.code} type="button" className="pmc-dash-hbar" onClick={() => openLedgerTab('materialUses')}>
                    <span className="pmc-dash-hbar-name" title={`${m.code} ${m.name}`}>{m.name}</span>
                    <span className="pmc-dash-hbar-track">
                      <span className="seg-ok" style={{width: `${(m.count / maxMat) * 100}%`}} />
                    </span>
                    <span className="pmc-dash-hbar-val">
                      {m.qty !== null && m.unit ? `${fmt(m.qty)} ${m.unit}` : `${fmt(m.count)} 次`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    // kitHealth
    return (
      <div className="space-y-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <strong className="text-sm text-foreground">投产就绪状态管理</strong>
            <span className="text-muted-foreground">基于工单确认、工艺完备与排产下发</span>
          </div>
          <div className="pmc-dash-kits">
            {analytics.launchKitMetrics.filter(k => k.key !== 'material').map(k => (
              <button
                key={k.key}
                type="button"
                className="pmc-dash-kit"
                onClick={() => (k.key === 'material' ? openLedgerTab('errors') : jumpToOrdersWall('wip'))}
              >
                <div className="pmc-dash-kit-top">
                  <span>{k.label}</span>
                  <strong>{k.pct === null ? '未提供' : rate(k.pct)}
                    <small>{k.key === 'material'
                      ? hasErrors ? `已记录断料预警 ${fmt(k.missing)} 单` : '异常数据暂无可用记录'
                      : `已核得 ${fmt(k.ready)} · 待核对 ${fmt(k.missing)} 单`}</small>
                  </strong>
                </div>
                {k.pct !== null && <div className="pmc-dash-hbar-track"><span className={k.pct >= 80 ? 'seg-ok' : k.pct >= 50 ? 'seg-soon' : 'seg-late'} style={{width: `${k.pct}%`}} /></div>}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 border-t pt-3">
          <div className="flex items-center justify-between text-xs">
            <strong className="text-sm text-foreground">查询窗口内工序状态</strong>
            <span className="text-muted-foreground">合并追踪 {fmt((visible.procedures || []).length)} 条工序</span>
          </div>
          <div className="pmc-dash-kits">
            {analytics.processKitMetrics.map(k => (
              <button
                key={k.key}
                type="button"
                className="pmc-dash-kit"
                onClick={() => jumpToOrdersWall(k.key === 'done' ? 'done' : k.key === 'pending' ? 'waiting' : 'wip')}
              >
                <div className="pmc-dash-kit-top">
                  <span>{k.label}</span>
                  <strong>{k.pct}%<small>{fmt(k.ready)} 订单</small></strong>
                </div>
                <div className="pmc-dash-hbar-track">
                  <span className={k.key === 'lagging' ? 'seg-late' : k.key === 'pending' ? 'seg-soon' : 'seg-ok'} style={{width: `${k.pct}%`}} />
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pmc-dash" data-mes-dashboard>
      {/* Top control bar */}
      <section className="pmc-dash-bar" aria-label="MES 看板控制栏">
        <div className="pmc-dash-bar-left">
          <div className="pmc-dash-seg" role="group" aria-label="看板分屏切换">
            {([
              ['orders', '① 订单进度（计算）'],
              ['workshop', '② 车间与产量'],
              ['plan', '③ 计划与齐套'],
              ['machines', '④ 机器状态与实效'],
              ['ledger', '⑤ MES 明细台账'],
            ] as Array<[MesViewMode, string]>).map(([k, lbl]) => (
              <button key={k} type="button" className={viewMode === k ? 'is-active' : ''} onClick={() => setViewMode(k)}>{lbl}</button>
            ))}
          </div>

          <div className="pmc-dash-seg" role="group" aria-label="统计时间范围">
            {(Object.keys(TIME_RANGE_LABELS) as MesTimeRange[]).map(range => (
              <button key={range} type="button" aria-pressed={timeRange === range} className={timeRange === range ? 'is-active' : ''} onClick={() => setTimeRange(range)}>{TIME_RANGE_LABELS[range]}</button>
            ))}
          </div>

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

          {viewMode !== 'ledger' && (
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline">
                  <LayoutGrid size={13} />看板模块{hiddenCount > 0 ? ` (${layout.length - hiddenCount}/${layout.length})` : ''}
                </Button>
              </PopoverTrigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content className="excel-view-popover" align="start" sideOffset={6} collisionPadding={12}>
                  <div className="excel-view-popover-head">
                    <strong>显示看板模块</strong>
                    {hiddenCount > 0 && <button type="button" onClick={() => updateLayout(prev => prev.map(w => ({...w, hidden: false})))}>全部显示</button>}
                  </div>
                  <div className="excel-view-col-list">
                    {layout.map(w => (
                      <label key={w.id}>
                        <input
                          type="checkbox"
                          checked={!w.hidden}
                          onChange={() => updateLayout(prev => prev.map(item => (item.id === w.id ? {...item, hidden: !item.hidden} : item)))}
                        />
                        <span>{WIDGET_LABELS[w.id]}</span>
                      </label>
                    ))}
                  </div>
                  <small className="excel-filter-hint">拖动标题栏可换位；拖动右侧或右下角可调整大小，布局自动记忆。</small>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </Popover>
          )}

          {viewMode !== 'ledger' && customized && (
            <Button size="sm" variant="outline" onClick={() => updateLayout(() => DEFAULT_LAYOUT)}>
              <RotateCcw size={13} />恢复默认
            </Button>
          )}
        </div>

        <div className="pmc-dash-bar-right">
          {analytics && <span className="pmc-dash-asof">基准日 {analytics.asOf}</span>}
          <Input aria-label="同步查询日期" type="date" value={syncDate} onChange={e => setSyncDate(e.target.value)} className="h-8 w-36 text-xs" />
          <Button size="sm" variant="outline" disabled={loading || syncing} onClick={() => {setLoading(true); void load();}}>
            <RefreshCw size={14} />刷新
          </Button>
          <Button size="sm" disabled={!visible?.canRefresh || syncing || !!getBusinessTeamScope()} aria-busy={syncing} onClick={() => void sync()}>
            {syncing ? '同步中…' : '同步 MES'}
          </Button>
        </div>
        <TimeRangeCoverage range={timeRange} coverage={analytics?.coverage} />
        {visible?.history && <section className="mes-source-status" aria-label="MES 历史回补进度">
          <strong>MES 历史回补与近期重查</strong>
          <span>回补完成前，图表仅反映当前缓存；未取得记录不能视作实际产量为零。</span>
          {Object.entries(visible.history.sources).map(([source, progress]) => progress && <span key={source}>
            {mesHistoryLabels[source as keyof typeof mesHistoryLabels]}：{progress.start} 起，{progress.through ? `已回补 ${progress.coveredFrom || progress.start} 至 ${progress.through}` : '尚未完成首批'} · {progress.state === 'current' ? '已追平历史' : progress.state === 'stale' ? '本批未完成，将重试' : '继续回补'}
          </span>)}
          {Object.entries(visible.history.recent || {}).map(([source, status]) => status && <span key={'recent-'+source}>{mesHistoryLabels[source as keyof typeof mesHistoryLabels]}近期重查：{status.state === 'current' ? `已更新至 ${status.through}` : status.message}</span>)}
        </section>}
      </section>

      {error && <p role="alert" className="error notice">{error}</p>}
      {loading && !visible && <div role="status" className="workspace-loading-state"><span className="workspace-spinner" />正在读取 MES 看板…</div>}

      {visible && analytics && (
        <>
          <div className="pmc-dash-asof flex flex-wrap items-center gap-3 px-1" role="status">
            <strong>{!visible.configured ? '尚未连接' : visible.lastSuccessAt ? '已有工单快照' : '已配置 · 尚未同步'}</strong>
            <span>按客户和已知订单号归组 <strong>{fmt(analytics.allOrderGroups.length)}</strong> 组 · 共 {fmt(analytics.allWorkorders.length)} 张 MES 工单</span>
            {visible.lastSuccessAt ? <span>工单等核心数据最近同步 {dateTime(visible.lastSuccessAt)}</span> : <span>尚无成功同步快照</span>}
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
              其他 MES 来源的取数状态
              {Object.values(visible.sourceStatus ?? {}).some(status => status.state === 'stale' || status.state === 'unavailable') && ' · 部分来源待同步'}
            </summary>
            <div className="mes-source-grid">
              {(Object.keys(SOURCE_LABELS) as Source[]).map(source => <SourceStatus key={source} source={source} status={visible.sourceStatus?.[source]} overview />)}
            </div>
          </details>}

          {viewMode === 'ledger' ? (
            <article className="pmc-dash-card space-y-3">
              {['orders', 'procedures', 'schedules', 'reports','orderResults','procedureResults'].includes(ledgerTab) && <div className="filterbar metric-detail-filters">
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
                      ['orderResults', `工单报工结果 (${resultRows('orderResults').length})`],
                      ['procedureResults', `工序报工结果 (${resultRows('procedureResults').length})`],
                      ['materialUses', `投料明细 (${sourceHasRows(visible.sourceStatus?.materialUses) ? analytics.materialUsesScoped.length : '—'})`],
                      ['machines', `设备三色灯 (${sourceHasRows(visible.sourceStatus?.machines) ? analytics.machinesScoped.length : '—'})`],
                    ].map(([tid, lbl]) => (
                      <TabsTrigger value={tid} key={tid}>{lbl}</TabsTrigger>
                    ))}
                  </TabsList>
                </div>
                <TabsContent value="orders"><MesTable key={scope + ':orders'} rows={filteredWorkorders} columns={mesOrderColumns} label="MES 子工单总览" onOpen={openWorkorderFromTable} /></TabsContent>
                <TabsContent value="procedures">
                  <p className="subtitle px-2 pb-2">显示近期重查与历史回补取得的工序；没有工序记录表示尚未取得，不代表没有工序。</p>
                  <MesTable key={scope + ':procedures'} rows={filteredProcedures} columns={mesProcedureColumns} label="MES 工序进度" onOpen={openWorkorderFromTable} />
                </TabsContent>
                <TabsContent value="schedules"><MesTable key={scope + ':schedules'} rows={filteredSchedules} columns={mesScheduleColumns} label="MES 排产情况" onOpen={openWorkorderFromTable} /></TabsContent>
                <TabsContent value="complish">{renderSourceTable('complish', analytics.complishScoped, 'MES 部门达成率报表')}</TabsContent>
                <TabsContent value="oee">{renderSourceTable('oee', analytics.oeeScoped, 'MES 设备 OEE 报表')}</TabsContent>
                <TabsContent value="errors">{renderSourceTable('errors', analytics.errorScoped, 'MES 异常停机记录', openWorkorderFromTable)}</TabsContent>
                <TabsContent value="andon">{renderSourceTable('andon', analytics.andonScoped, 'MES 安灯报表')}</TabsContent>
                {(['orderResults','procedureResults'] as const).map(source => <TabsContent value={source} key={source}>
                  <p className="subtitle px-2 pb-2">{RECORD_SOURCES[source].label}为独立来源视角，可能与另一报工结果接口重合，不跨接口累加，也不代替工单完工数量。</p>
                  <MesTable key={scope+':'+source} rows={resultRows(source)} columns={mesResultColumns} label={'MES '+RECORD_SOURCES[source].label} onOpen={openSourceRecord(source)} rowDetail={{source,onOpen:openSourceRecord(source)}} />
                </TabsContent>)}
                <TabsContent value="reports">
                  <p className="subtitle px-2 pb-2">{visible.reportMessage}</p>
                  <MesTable key={scope + ':reports'} rows={filteredReports} columns={mesReportColumns} label="MES 报工明细" onOpen={openWorkorderFromTable} />
                </TabsContent>
                <TabsContent value="materialUses">{renderSourceTable('materialUses', analytics.materialUsesScoped, 'MES 投料明细', openWorkorderFromTable)}</TabsContent>
                <TabsContent value="machines">
                  <SourceStatus source="trilights" status={visible.sourceStatus?.trilights} />
                  {visible.machineMessage && <p className="subtitle px-2 pb-2">{visible.machineMessage}</p>}
                  {renderSourceTable('machines', analytics.machinesScoped, 'MES 设备台账')}
                </TabsContent>
              </Tabs>
            </article>
          ) : (
            <div ref={gridRef} className="pmc-dash-grid">
              {layout
                .filter(
                  w =>
                    !w.hidden &&
                    VIEW_WIDGETS[viewMode].has(w.id) &&
                    (w.id !== 'reportQuality' || analytics.reportQuality.totalRecords > 0) &&
                    (w.id !== 'materialFeeding' || analytics.materialFeeding.totalRecords > 0),
                )
                .map(widget => (
                  <article
                    key={widget.id}
                    draggable
                    onDragStart={e => onDragStart(widget.id, e)}
                    onDragOver={e => onDragOver(widget.id, e)}
                    onDragLeave={() => {if (dragOverId === widget.id) setDragOverId(null);}}
                    onDrop={e => onDrop(widget.id, e)}
                    onDragEnd={() => {dragAllowedRef.current = false; setDraggingId(null); setDragOverId(null);}}
                    className={[
                      'pmc-dash-card',
                      'pmc-dash-widget',
                      draggingId === widget.id && 'is-dragging',
                      dragOverId === widget.id && 'is-drag-over',
                      resizingId === widget.id && 'is-resizing',
                    ].filter(Boolean).join(' ')}
                    style={{
                      gridColumn: `span ${widget.span} / span ${widget.span}`,
                      height: widget.height ? `${widget.height}px` : undefined,
                    }}
                  >
                    <header className="pmc-dash-widget-head" onMouseDown={() => {dragAllowedRef.current = true;}}>
                      <h3 className="pmc-dash-drag-handle" title="按住拖动调整模块位置">{WIDGET_LABELS[widget.id]}</h3>
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="pmc-dash-more-btn"
                            title="调整宽度或隐藏此模块"
                            aria-label={WIDGET_LABELS[widget.id] + ' 菜单'}
                            onClick={e => e.stopPropagation()}
                          >
                            <MoreHorizontal size={15} />
                          </button>
                        </PopoverTrigger>
                        <PopoverPrimitive.Portal>
                          <PopoverPrimitive.Content className="pmc-dash-widget-menu" align="end" sideOffset={4} collisionPadding={12} onClick={e => e.stopPropagation()}>
                            <div className="pmc-dash-menu-label">模块宽度</div>
                            <div className="pmc-dash-span-pills" role="group" aria-label="快捷宽度">
                              {([[4, '1/3'], [6, '1/2'], [8, '2/3'], [12, '全宽']] as Array<[number, string]>).map(([sp, lbl]) => (
                                <button
                                  key={sp}
                                  type="button"
                                  className={widget.span === sp ? 'is-active' : ''}
                                  onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, span: sp} : w)))}
                                >
                                  {lbl}
                                </button>
                              ))}
                            </div>
                            {widget.height && (
                              <button
                                type="button"
                                className="pmc-dash-menu-item"
                                onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, height: undefined} : w)))}
                              >
                                <RotateCcw size={13} /><span>恢复自适应高度</span>
                              </button>
                            )}
                            <div className="pmc-dash-menu-sep" />
                            <button
                              type="button"
                              className="pmc-dash-menu-item is-danger"
                              onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, hidden: true} : w)))}
                            >
                              <EyeOff size={13} /><span>隐藏此模块</span>
                            </button>
                          </PopoverPrimitive.Content>
                        </PopoverPrimitive.Portal>
                      </Popover>
                    </header>

                    <div className="pmc-dash-widget-body" onMouseDown={() => {dragAllowedRef.current = false;}}>
                      {renderWidgetBody(widget.id)}
                    </div>

                    <span className="pmc-dash-resize-e" title="拖动调整宽度" onMouseDown={e => startResize(widget, 'x', e)} />
                    <span className="pmc-dash-resize-s" title="拖动调整高度" onMouseDown={e => startResize(widget, 'y', e)} />
                    <span className="pmc-dash-resize-se" title="拖动自由调整宽高" onMouseDown={e => startResize(widget, 'xy', e)} />
                  </article>
                ))}
            </div>
          )}
        </>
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
              {recordTarget.source !== 'orderResults' && recordTarget.source !== 'procedureResults' && <SourceStatus source={recordTarget.source} status={visible?.sourceStatus?.[recordTarget.source]} />}
              {recordTarget.source === 'machines' && <SourceStatus source="trilights" status={visible?.sourceStatus?.trilights} />}
              <MesFields row={selectedRecord} columns={RECORD_SOURCES[recordTarget.source].columns} />
            </div>
          ) : selectedSubWo ? (
            <div className="min-h-0 overflow-auto space-y-5">
              <p className="subtitle">
                {visible?.sourceLabel} · 工序、排产及报工查询窗口 {visible?.windowStart ? sourceWindow(visible.windowStart, visible.windowEnd) : '未提供'}
              </p>
              <MesFields row={selectedSubWo} columns={mesOrderColumns} />
              <h3 className="section-title">查询窗口内有变化的工序</h3>
              <MesTable rows={visible?.procedures.filter(r => r.workorderNo === selectedSubWo.workorderNo) || empty} columns={mesProcedureColumns} label="子工单工序详情" wrapValues />
              <h3 className="section-title">查询窗口内排产</h3>
              <MesTable rows={visible?.schedules.filter(r => r.workorderNo === selectedSubWo.workorderNo) || empty} columns={mesScheduleColumns} label="子工单排产详情" wrapValues />
              {(visible?.reports || []).length > 0 && <>
                <h3 className="section-title">查询窗口内报工明细</h3>
                <p className="subtitle">{visible?.reportMessage}</p>
                <MesTable rows={visible?.reports.filter(r => r.workorderNo === selectedSubWo.workorderNo) || empty} columns={mesReportColumns} label="工单报工详情" wrapValues />
              </>}
              <h3 className="section-title">关联停机 / 异常</h3>
              <SourceStatus source="errors" status={visible?.sourceStatus?.errors} />
              {sourceHasRows(visible?.sourceStatus?.errors) && <MesTable rows={(visible?.errorReports || empty).filter(r => r.workorderNo === selectedSubWo.workorderNo)} columns={mesErrorColumns} label="子工单异常详情" wrapValues />}
            </div>
          ) : selectedOrderGroup && (
            <div className="min-h-0 overflow-auto space-y-5">
              {/* Order Summary Banner */}
              <div className="mes-order-banner">
                <div className="mes-plan-stat"><span>订单状态</span><strong>{RUN_STATE_LABEL[selectedOrderGroup.runState].text}</strong></div>
                <div className="mes-plan-stat"><span>子工单投产</span><strong>{selectedOrderGroup.confirmedWos} / {selectedOrderGroup.workorderCount} 张</strong></div>
                <div className="mes-plan-stat"><span>总计划 / 已完工</span><strong>{quantity(selectedOrderGroup.planQty, selectedOrderGroup.unit)} / {quantity(selectedOrderGroup.doneQty, selectedOrderGroup.unit)}</strong></div>
                <div className="mes-plan-stat"><span>总欠数</span><strong>{quantity(selectedOrderGroup.shortageQty, selectedOrderGroup.unit)}</strong></div>
                <div className="mes-plan-stat"><span>窗口内工序进度</span><strong>{selectedOrderGroup.totalSteps ? `${selectedOrderGroup.completedSteps} / ${selectedOrderGroup.totalSteps}` : '未取得'}</strong></div>
                <div className="mes-plan-stat"><span>交期 / 在制周期</span><strong>{selectedOrderGroup.earliestDueDate || '未填'} · {selectedOrderGroup.cycleDays}天</strong></div>
              </div>

              {/* Visual Sub-workorder Cards */}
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
                            <strong>工序 {wo.totalSteps ? `${wo.completedSteps}/${wo.totalSteps}` : '未取得'}</strong>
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
