import {mesDate,mesFinished,mesNumber,mesOrderView,mesParentWorkorderNo,mesText,type MesDashboardData,type MesRow,type MesSourceStatus} from './mes-dashboard';

const rangeDays = {'1d': 1, '7d': 7, '30d': 30, '90d': 90, '180d': 180};
export type MesTimeRange = keyof typeof rangeDays | 'all';
export type MesPlanGranularity = 'month' | 'week' | 'day';
export type MesTrendGranularity = MesPlanGranularity;
export type MesOrderRunState = 'producing' | 'waiting' | 'done';
export type MesOtdBucket = 'onTimeDone' | 'lateDone' | 'unknownDone' | 'normalWip' | 'soonWip' | 'overdueWip' | 'noDueDate';
type MesMatchingState = 'done' | 'normal' | 'pending_schedule' | 'lagging' | 'unknown';

export type MesTimeCoverage = {
  earliestDay: string;
  reportWindow: {start: string; end: string};
  requestedStart: string;
  requestedEnd: string;
  reports: Array<{
    source: 'reports' | 'complish' | 'oee' | 'andon' | 'errors';
    windowStart: string;
    windowEnd: string;
    state: MesSourceStatus['state'];
    limited: boolean;
  }>;
};

// 多个子工单可以指向同一张 PMC 订单，只有关联成功后才能按订单去重。
export function mesInboundSummary(pmc: MesDashboardData['pmc'], workorders: readonly MesRow[]) {
  const byKey = new Map(pmc?.orders.map(order => [order.key, order]));
  const linked = new Map<string, string[]>();
  const unmatched: MesRow[] = [], accessories: MesRow[] = [];
  for (const row of workorders) {
    const no = mesText(row.workorderNo);
    const key = pmc && Object.hasOwn(pmc.links, no) ? pmc.links[no] : undefined;
    if (pmc?.accessoryLinks && Object.hasOwn(pmc.accessoryLinks, no)) {
      accessories.push({workorders:no,orderNo:pmc.accessoryLinks[no],customerCode:mesText(row.customerNo),
        material:mesText(row.materialDesc),unit:mesText(row.unit),planQty:mesNumber(row.planQty)});
      // 混合订单仍保留其原有成品关联。独立配件不进入按副统计的异常队列。
      if (!key || !byKey.has(key)) continue;
    }
    if (!key || !byKey.has(key)) {
      const reasons = pmc?.unmatchedReasons;
      unmatched.push({customerCode: mesText(row.customerNo), orderNo: '', workorders: no,
        reason: reasons && Object.hasOwn(reasons, no) ? reasons[no] : '未能唯一关联可查看的 PMC 订单'});
      continue;
    }
    const numbers = linked.get(key) ?? [];
    numbers.push(no);
    linked.set(key, numbers);
  }
  const orders = (pmc?.orders ?? []).filter(order => linked.has(order.key));
  const ready: MesRow[] = [], pending: MesRow[] = [];
  let total = 0;
  for (const order of orders) {
    const row = {customerCode: order.customerCode, orderNo: order.orderNo,
      workorders: linked.get(order.key)!.join('、'), lines: order.lineCount};
    if (order.inboundShortage === null) {
      pending.push({...row, reason: order.shortageReason || '请核对 PMC 明细和包装入仓量'});
    } else {
      total += order.inboundShortage;
      ready.push({...row, shortage: order.inboundShortage});
    }
  }
  ready.sort((a, b) => Number(b.shortage) - Number(a.shortage));
  return {
    orders, ready, accessories, pending: [...pending, ...unmatched], unknownOrders: pending.length, unmatched: unmatched.length,
    total: ready.length && Number.isSafeInteger(total) ? total : null,
  };
}

type QuantityTotals = {
  unit: string;
  planQty: number | null;
  doneQty: number | null;
  shortageQty: number | null;
};

export type EnrichedMesOrder = MesRow & {
  derivedOrderNo: string;
  groupKey: string;
  dueDate: string;
  createDate: string;
  completeDate: string;
  planNum: number | null;
  doneNum: number | null;
  shortageNum: number | null;
  cycleDays: number | null;
  overdueDays: number;
  otdBucket: MesOtdBucket;
  hasRoute: 0 | 1;
  isConfirmed: 0 | 1;
  hasShortageAlert: 0 | 1;
  totalSteps: number;
  arrangedSteps: number;
  completedSteps: number;
  matchingState: MesMatchingState;
};

export type MesOrderGroup = QuantityTotals & {
  groupKey: string;
  orderNo: string;
  customerNo: string;
  workorders: EnrichedMesOrder[];
  workorderCount: number;
  confirmedWos: number;
  finishedWos: number;
  overdueWos: number;
  materialCodes: string[];
  materialSummary: string;
  qtyPct: number | null;
  stepPct: number;
  totalSteps: number;
  arrangedSteps: number;
  completedSteps: number;
  activeProcedures: string[];
  depts: string[];
  earliestDueDate: string;
  daysToDue: number | null;
  latestDueDate: string;
  deliveryDueDate: string;
  createDate: string;
  cycleDays: number | null;
  overdueDays: number;
  runState: MesOrderRunState;
  otdBucket: MesOtdBucket;
  hasRoute: boolean;
  isConfirmed: boolean;
  hasShortageAlert: boolean;
  matchingState: MesMatchingState;
  tier: 'severe' | 'warn' | 'soon' | 'mismatch' | 'normal';
};

type TaskTotals = {
  planTasks: number;
  doneTasks: number;
  shortageTasks: number;
};

type PerformanceTotals = QuantityTotals & TaskTotals & {
  workshop: string;
  taskRatePct: number;
  qtyRatePct: number | null;
  avgOee: number | null;
  avgGreenRate: number | null;
  errorCount: number;
  errorMinutes: number;
  scheduledCount: number;
  machineCount: number;
};

export type DeptPerformanceRow = PerformanceTotals & {
  departmentKey: string;
  dept: string;
  activeDays: number;
  dailyCapacity: number | null;
};

export type UnitQuantitySummary = QuantityTotals & {count: number};

export type WorkshopPerformanceCard = PerformanceTotals & {
  onlineMachines: number;
  greenMachines: number;
  redMachines: number;
  lines: DeptPerformanceRow[];
};

export type OutputTrendPoint = QuantityTotals & TaskTotals & {
  key: string;
  label: string;
  ratePct: number | null;
  records: number;
  taskRatePct: number | null;
};

export type PlanPeriodRow = QuantityTotals & {
  key: string;
  label: string;
  orderCount: number;
  workorderCount: number;
  scheduleCount: number;
  overdueCount: number;
  depts: string[];
  capacityRef: number | null;
  loadPct: number | null;
};

export function groupByKey<T>(rows: T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function groupQuantitiesByUnit(rows: QuantityTotals[]): UnitQuantitySummary[] {
  const byUnit = groupByKey(rows, row => row.unit.toUpperCase());
  return [...byUnit.values()].map(group => ({...sumQuantities(group), count: group.length}))
    .sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit));
}

function diffDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T12:00:00Z`);
  const b = Date.parse(`${toIso}T12:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

function addDays(iso: string, days: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function isoWeekKey(iso: string): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '未排周';
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function sumKnown(values: (number | null)[]): number | null {
  let sum = 0;
  for (const value of values) {
    if (value === null) return null;
    sum += value;
  }
  return values.length && sum <= Number.MAX_SAFE_INTEGER ? sum : null;
}

export function mesEmployeeLabels(employees: {key: string; rows: MesRow[]}[]) {
  const labels = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const {key, rows} of employees) {
    const name = mesText(rows[0].employeeName);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    labels.set(key, name);
  }
  for (const [code, name] of labels) {
    if (!name) labels.set(code, '工号 ' + code);
    else if (counts.get(name)! > 1) labels.set(code, name + '（' + code + '）');
  }
  return labels;
}

export function mesPieceGroups(rows: MesRow[]) {
  let ignored = 0;
  const dates = new Set<string>();
  const grouped = groupByKey(rows, row => {
    const code = mesText(row.employeeNo), day = mesDate(row.productionDate);
    if (!code || !day) {ignored++; return '';}
    dates.add(day);
    const position = mesText(row.employeePosition), procedure = mesText(row.procedure);
    return JSON.stringify([position, procedure, position && procedure ? '' : code]);
  });
  const groups = Array.from(grouped, ([key, rows]) => {
    const {employeePosition, procedure, employeeName, employeeNo} = rows[0];
    const label = [employeePosition || '工种未提供', procedure || '工序未提供'];
    if (!employeePosition || !procedure) label.push(employeeName ? employeeName + '（' + employeeNo + '）' : '工号 ' + employeeNo);
    return {key, label: label.join(' · '), rows};
  }).sort((a, b) => b.rows.length - a.rows.length || a.label.localeCompare(b.label, 'zh-CN'));
  return {groups, ignored, dates: [...dates].sort()};
}

export type MesPieceMetric = 'allocatedQty' | 'allocatedHours' | 'workorderNo';

function pieceTotals(rows: MesRow[], metric: MesPieceMetric) {
  let value: number | null, incomplete: boolean;
  if (metric === 'workorderNo') {
    const orders = new Set(rows.map(row => mesText(row.workorderNo)));
    incomplete = orders.delete('');
    value = orders.size || null;
  } else {
    const known = rows.map(row => mesNumber(row[metric])).filter(value => value !== null);
    incomplete = known.length !== rows.length;
    value = sumKnown(known);
  }
  return {total: incomplete ? null : value, knownTotal: incomplete ? value : null};
}

function piecePeople(rows: MesRow[], metric: MesPieceMetric, days: string[]) {
  const employees = groupByKey(rows, row => mesText(row.employeeNo));
  const names = mesEmployeeLabels(Array.from(employees, ([key, rows]) => ({key, rows})));
  return Array.from(employees, ([code, records]) => {
    const daily = groupByKey(records, row => mesDate(row.productionDate));
    const cells = days.map(day => {
      const rows = daily.get(day) ?? [];
      return {rows, value: pieceTotals(rows, metric).total};
    });
    return {code, label: names.get(code)!, cells, total: pieceTotals(records, metric).total};
  }).sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
}

export function mesPieceWeek(data: ReturnType<typeof mesPieceGroups>, metric: MesPieceMetric, start: string, end: string, page: number) {
  const {groups, dates} = data;
  // 查询范围按更新时间，生产日可能落在范围外。所有分组共用有记录的周次。
  if (!dates.length) return {days: [], groups: [], pages: 0, index: 0};
  const last = dates[dates.length - 1];
  const anchor = last > end ? last : end;
  const first = dates[0] < start ? dates[0] : start;
  const offsets = [...new Set(dates.map(day => Math.floor(diffDays(day, anchor) / 7)))].reverse();
  const index = Math.min(page, offsets.length - 1);
  const until = addDays(anchor, -7 * offsets[index]);
  const days = Array.from({length: 7}, (_, i) => addDays(until, i - 6)).filter(day => day >= first);
  const active = groups.flatMap(({key, label, rows}) => {
    const records = rows.filter(row => days.includes(mesDate(row.productionDate)));
    if (!records.length) return [];
    return [{key, label, people: piecePeople(records, metric, days), ...pieceTotals(records, metric)}];
  });
  return {days, groups: active, pages: offsets.length, index};
}

function sumQuantities(rows: QuantityTotals[]): QuantityTotals {
  const unit = rows[0]?.unit || '';
  if (!unit || rows.some(row => row.unit.toUpperCase() !== unit.toUpperCase())) {
    return {unit: '', planQty: null, doneQty: null, shortageQty: null};
  }
  return {
    unit,
    planQty: sumKnown(rows.map(row => row.planQty)),
    doneQty: sumKnown(rows.map(row => row.doneQty)),
    shortageQty: sumKnown(rows.map(row => row.shortageQty)),
  };
}

function workorderQuantity(row: EnrichedMesOrder): QuantityTotals {
  return {unit: mesText(row.unit), planQty: row.planNum, doneQty: row.doneNum, shortageQty: row.shortageNum};
}

function reportQuantity(row: MesRow): QuantityTotals {
  return {unit: mesText(row.unit), planQty: mesNumber(row.taskQty), doneQty: mesNumber(row.completedTaskQty), shortageQty: mesNumber(row.unCompletedTaskQty)};
}

function reportQualityAmounts(rows: MesRow[], unit: string) {
  const good = unit ? sumKnown(rows.map(row => mesNumber(row.goodQty))) : null;
  const badMfg = unit ? sumKnown(rows.map(row => mesNumber(row.badQtyManufacturing))) : null;
  const badInc = unit ? sumKnown(rows.map(row => mesNumber(row.badQtyIncoming))) : null;
  const bad = sumKnown([badMfg, badInc]);
  const total = sumKnown([good, bad]);
  return {good, badMfg, badInc, bad, total};
}

function completionRate(plan: number | null, done: number | null): number | null {
  return plan !== null && plan > 0 && done !== null ? Math.round(done / plan * 1000) / 10 : null;
}

function averageRate<T>(rows: T[], getRate: (row: T) => number | null) {
  let sum = 0;
  let count = 0;
  for (const row of rows) {
    const rate = getRate(row);
    if (rate === null) continue;
    sum += Math.min(rate, 100);
    count++;
  }
  return count ? Math.round(sum / count * 10) / 10 : null;
}

const averageOee = (rows: MesRow[]) => averageRate(rows, row => mesNumber(row.oeeRate));
const averageGreen = (rows: MesRow[]) => averageRate(rows, row => mesNumber(row.greenRate));

type Department = {workshop: string; line: string; key: string};
const department = (workshop: string, line: string): Department => ({workshop, line, key: JSON.stringify([workshop, line])});
const departmentParts = (value: unknown): string[] => mesText(value).split(/[/／]/).map(part => part.trim()).filter(Boolean);
const departmentLabel = ({workshop, line}: Department) => workshop === line ? workshop : `${workshop} / ${line}`;

export function deriveOrderNo(row: MesRow): string {
  return productionOrderReference(row).number || '未命名工单';
}

function productionOrderReference(row: MesRow) {
  for (const source of ['orderNumber', 'salesorderNo'] as const) {
    if (mesText(row[source])) return {number: mesText(row[source]), source};
  }
  const workorder = mesText(row.workorderNo);
  const parent = mesParentWorkorderNo(workorder, row.customerNo);
  if (parent) return {number: parent, source: 'encodedWorkorder'};
  if (mesText(row.customerNo) && mesText(row.remark)) return {number: mesText(row.remark), source: 'remark'};
  return {number: workorder, source: 'workorder'};
}

function hasOrderIdentity(row: MesRow): boolean {
  return Boolean(mesText(row.customerNo) && productionOrderReference(row).source !== 'workorder');
}

function customerOrderReference(row: MesRow) {
  const source = (['orderNumber', 'salesorderNo', 'remark'] as const).find(key => mesText(row[key]));
  return {number: source ? mesText(row[source]) : '', source: source || ''};
}

function orderGroupKey(row: MesRow, index: number, reference: ReturnType<typeof productionOrderReference>): string {
  const customer = mesText(row.customerNo).toUpperCase();
  if (customer && reference.source !== 'workorder') return JSON.stringify([
    reference.source === 'salesorderNo' ? 'salesOrder' : 'order', customer, reference.number,
  ]);
  const woid = mesText(row.woid);
  if (woid) return JSON.stringify(['workorderId', customer, woid]);
  const workorder = mesText(row.workorderNo);
  return workorder ? JSON.stringify(['workorderNo', customer, workorder]) : JSON.stringify(['unknown', index]);
}

export function resolveMesAsOfDay(data: MesDashboardData | null): string {
  return mesDate(data?.lastSuccessAt) || mesDate(data?.windowStart) || new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
}

export function mesActiveTasksByMachine(data: MesDashboardData, rows: MesRow[]): Map<string, MesRow[]> {
  const result = new Map<string, MesRow[]>();
  if (!rows.length) return result;
  const machines = groupByKey(data.machines, row => mesText(row.mid));
  const numbers = groupByKey(data.machines, row => mesText(row.machineNo));
  const orders = groupByKey(data.workorders, row => mesText(row.workorderNo));
  const seen = new Set<string>();
  for (const row of rows) {
    const mid = mesText(row.mid), no = mesText(row.machineNo);
    const candidates = mid ? machines.get(mid) : numbers.get(no);
    if (candidates?.length !== 1) continue;
    const id = mesText(candidates[0].mid), machineNo = mesText(candidates[0].machineNo);
    if (machines.get(id)?.length !== 1 || (no && machineNo && no !== machineNo)) continue;
    const workorderNo = mesText(row.workorderNo), order = orders.get(workorderNo);
    if (order?.length !== 1 || mesFinished(order[0])) continue;
    const key = JSON.stringify([id, workorderNo, mesText(row.procedureNo) || mesText(row.procedureName)]);
    if (seen.has(key)) continue;
    seen.add(key);
    const tasks = result.get(id);
    if (tasks) tasks.push(row);
    else result.set(id, [row]);
  }
  return result;
}

export function mesRangeStart(range: MesTimeRange, asOf: string): string {
  return range === 'all' ? '' : addDays(asOf, 1 - rangeDays[range]);
}

function periodKey(day: string, granularity: MesPlanGranularity) {
  if (!day) return '未定交期';
  return granularity === 'day' ? day : granularity === 'week' ? isoWeekKey(day) : day.slice(0, 7);
}

function timeCoverage(data: MesDashboardData, range: MesTimeRange, asOf: string, reportAsOf: string): MesTimeCoverage {
  const requestedStart = mesRangeStart(range, reportAsOf);
  const requestedEnd = reportAsOf;
  const coreStart = mesDate(data.windowStart);
  const coreEnd = mesDate(data.windowEnd);
  const reportWindow = {start: coreStart, end: coreStart && coreEnd > coreStart ? addDays(coreEnd, -1) : ''};
  let earliestDay = '';
  const consider = (value: unknown) => {
    const day = mesDate(value);
    if (day && day <= asOf && (!earliestDay || day < earliestDay)) earliestDay = day;
  };
  for (const row of data.workorders || []) {
    consider(row.createTime);
    consider(row.actualCompleteTime);
  }
  for (const row of data.schedules || []) consider(row.workDate);
  for (const row of data.reports || []) {
    consider(row.startTime);
  }

  const datedSources = [
    {source: 'reports', rows: data.reports, dateKey: 'endTime'},
    {source: 'complish', rows: data.complishReports, dateKey: 'workDate'},
    {source: 'oee', rows: data.oeeReports, dateKey: 'simDate'},
    {source: 'andon', rows: data.andonReports, dateKey: 'createDate'},
    {source: 'errors', rows: data.errorReports, dateKey: 'workDate'},
  ] as const;
  const reports: MesTimeCoverage['reports'] = datedSources.map(({source, rows, dateKey}) => {
    const status = data.sourceStatus?.[source];
    const state = status?.state || 'unavailable';
    if (state === 'restricted') return {source, state, windowStart: '', windowEnd: '', limited: true};
    for (const row of rows || []) consider(row[dateKey]);
    const start = mesDate(status?.windowStart);
    const end = mesDate(status?.windowEnd);
    const valid = Boolean(start && end && start <= end);
    return {
      source, state,
      windowStart: valid ? start : '',
      windowEnd: valid ? end : '',
      limited: state !== 'current' || !valid || !requestedStart || start > requestedStart || end < requestedEnd,
    };
  });
  return {earliestDay, reportWindow, requestedStart, requestedEnd, reports};
}

export function buildMesAnalytics(
  data: MesDashboardData,
  opts: {dept: string; timeRange: MesTimeRange; trendGranularity: MesTrendGranularity; planGranularity: MesPlanGranularity},
) {
  const asOf = resolveMesAsOfDay(data);
  const reportAsOf = mesDate(data.windowStart) || asOf;
  const coverage = timeCoverage(data, opts.timeRange, asOf, reportAsOf);
  const soonCutoff = addDays(asOf, 7);
  const orderStart = mesRangeStart(opts.timeRange, asOf);
  const inOrderRange = (day: string) => Boolean(day && day <= asOf && day >= orderStart);
  const inReportRange = (day: string) => Boolean(day && day <= reportAsOf && day >= coverage.requestedStart);
  const complishAll = data.complishReports || [];
  const oeeAll = data.oeeReports || [];
  const errorAll = data.errorReports || [];
  const machines = data.machines || [];
  const schedules = data.schedules || [];
  const procedures = data.procedures || [];
  const workshopsByLine = new Map<string, Set<string>>();
  const namedWorkshops = new Set<string>();
  const machineDeptMap = new Map<string, Department>();
  const ambiguousMachines = new Set<string>();
  const workshopMachineStats = new Map<string, {total: number; online: number; green: number; red: number}>();
  const lineMachineCount = new Map<string, number>();

  for (const row of [...machines, ...oeeAll, ...schedules, ...complishAll]) {
    const parts = departmentParts(row.departmentName);
    if (parts.length < 2) continue;
    const workshop = parts[0];
    const line = parts.slice(1).join(' / ');
    const known = workshopsByLine.get(line) || new Set<string>();
    known.add(workshop);
    workshopsByLine.set(line, known);
    namedWorkshops.add(workshop);
  }

  const departmentOf = (parts: string[]): Department => {
    const name = parts[0];
    if (!name) return department('未分配部门', '未分配产线');
    if (parts.length > 1) return department(name, parts.slice(1).join(' / '));
    if (namedWorkshops.has(name)) return department(name, name);
    const known = workshopsByLine.get(name);
    if (!known) return department(name, name);
    if (known.size !== 1) return department('未分配部门', name);
    return department([...known][0], name);
  };
  const matchesDept = (ref: Department) => !opts.dept || ref.workshop === opts.dept || ref.key === opts.dept;

  const machineDepartments = machines.map(row => departmentOf(departmentParts(row.departmentName)));
  for (const [index, m] of machines.entries()) {
    const ref = machineDepartments[index];
    const {workshop, key} = ref;
    const no = mesText(m.machineNo);
    const previous = machineDeptMap.get(no);
    if (no && previous && previous.key !== key) ambiguousMachines.add(no);
    if (no) machineDeptMap.set(no, ref);
    lineMachineCount.set(key, (lineMachineCount.get(key) || 0) + 1);
    if (!matchesDept(ref)) continue;
    const st = workshopMachineStats.get(workshop) || {total: 0, online: 0, green: 0, red: 0};
    st.total += 1;
    if (mesText(m.onLineStatus) === 'true' || mesText(m.onlineLabel) === '在线') st.online += 1;
    if (mesText(m.currentState) === '001') st.green += 1;
    if (mesText(m.currentState) === '100') st.red += 1;
    workshopMachineStats.set(workshop, st);
  }
  const departmentForRow = (row: MesRow): Department => {
    const no = mesText(row.machineNo);
    const mapped = ambiguousMachines.has(no) ? undefined : machineDeptMap.get(no);
    const parts = departmentParts(row.departmentName);
    if (mapped && (!parts.length || parts.length === 1 && (parts[0] === mapped.line || parts[0] === '未分配部门'))) return mapped;
    return departmentOf(parts);
  };

  const craftByMat = new Set<string>();
  for (const c of data.sourceStatus?.craft?.state === 'current' ? data.craftHours || [] : []) {
    const no = mesText(c.materialNo);
    if (no && mesText(c.procedureName)) craftByMat.add(no);
  }

  const shortageErrorOrders = new Set<string>();
  for (const e of data.sourceStatus?.errors?.state === 'current' ? errorAll : []) {
    const reason = mesText(e.waitReason);
    if (inReportRange(mesDate(e.workDate)) && /断料|缺料|待料/.test(reason)) {
      const wo = mesText(e.workorderNo);
      if (wo) shortageErrorOrders.add(wo);
    }
  }

  const workorderNo = (row: MesRow) => mesText(row.workorderNo);
  const procsByWo = groupByKey(procedures, workorderNo);
  const schedsByWo = groupByKey(schedules, workorderNo);

  const allWorkorders: EnrichedMesOrder[] = (data.workorders || []).map((raw, index) => {
    const v = mesOrderView(raw, asOf);
    const woNo = mesText(v.workorderNo);
    const dueDate = mesDate(v.endTime);
    const createDate = mesDate(v.createTime);
    const completeDate = mesDate(v.actualCompleteTime);
    const planNum = mesNumber(v.planQty);
    const doneNum = mesNumber(v.completedQty);
    const finished = mesFinished(v);
    const validCompletion = Boolean(completeDate && completeDate <= asOf && (!createDate || completeDate >= createDate));
    const shortageNum = planNum === null || doneNum === null ? null : Math.max(0, planNum - doneNum);
    const cycleDays = !createDate || createDate > asOf || (finished && !validCompletion)
      ? null : diffDays(createDate, finished ? completeDate : asOf);
    const overdueDays = dueDate && !finished ? Math.max(0, diffDays(dueDate, asOf)) : 0;

    let otdBucket: EnrichedMesOrder['otdBucket'] = 'noDueDate';
    if (finished) {
      otdBucket = !dueDate || !validCompletion ? 'unknownDone' : completeDate > dueDate ? 'lateDone' : 'onTimeDone';
    } else if (!dueDate) {
      otdBucket = 'noDueDate';
    } else if (dueDate < asOf) {
      otdBucket = 'overdueWip';
    } else if (dueDate <= soonCutoff) {
      otdBucket = 'soonWip';
    } else {
      otdBucket = 'normalWip';
    }

    const woProcs = procsByWo.get(woNo) || [];
    const totalSteps = woProcs.length;
    const arrangedSteps = woProcs.filter(p => (mesNumber(p.arrangedQty) ?? 0) > 0 || (mesNumber(p.completedQty) ?? 0) > 0).length;
    const completedSteps = woProcs.filter(p => {
      const pq = mesNumber(p.planQty) ?? 0;
      const cq = mesNumber(p.completedQty) ?? 0;
      return pq > 0 && cq >= pq;
    }).length;
    let matchingState: EnrichedMesOrder['matchingState'] = 'unknown';
    if (finished) matchingState = 'done';
    else if (totalSteps > 0 && woProcs.every(p => mesNumber(p.arrangedQty) === 0 && mesNumber(p.completedQty) === 0)) {
      matchingState = 'pending_schedule';
    } else if (arrangedSteps > 0 && ((completedSteps > 0 && arrangedSteps < totalSteps) || (overdueDays > 0 && completedSteps < totalSteps))) {
      matchingState = 'lagging';
    } else if (arrangedSteps > 0) matchingState = 'normal';

    const production = productionOrderReference(v);
    const customer = customerOrderReference(v);
    return {
      ...v,
      productionOrderNoSource: production.source,
      customerOrderNo: customer.number,
      customerOrderNoSource: customer.source,
      derivedOrderNo: production.number || '未命名工单',
      groupKey: orderGroupKey(v, index, production),
      dueDate,
      createDate,
      completeDate,
      planNum,
      doneNum,
      shortageNum,
      cycleDays,
      overdueDays,
      otdBucket,
      hasRoute: (Boolean(mesText(v.allProcedure)) || craftByMat.has(mesText(v.materialNo)) ? 1 : 0) as 0 | 1,
      isConfirmed: (v.status === 3 || v.status === 9 ? 1 : 0) as 0 | 1,
      hasShortageAlert: (shortageErrorOrders.has(woNo) ? 1 : 0) as 0 | 1,
      totalSteps,
      arrangedSteps,
      completedSteps,
      matchingState,
    };
  });

  function groupWorkorders(rows: EnrichedMesOrder[]): MesOrderGroup[] {
    const groupMap = groupByKey(rows, row => row.groupKey);
    return [...groupMap.entries()].map(([groupKey, list]): MesOrderGroup => {
      const orderNo = list[0].derivedOrderNo;
      const customerNo = mesText(list.find(w => mesText(w.customerNo))?.customerNo) || '未提供客户';
      const quantities = sumQuantities(list.map(workorderQuantity));
      const confirmedWos = list.filter(w => w.isConfirmed === 1).length;
      const unfinished = list.filter(w => !mesFinished(w));
      const allDone = !unfinished.length;
      const finishedWos = list.length - unfinished.length;
      const overdueWos = unfinished.filter(w => w.otdBucket === 'overdueWip').length;
      const totalSteps = list.reduce((s, w) => s + w.totalSteps, 0);
      const arrangedSteps = list.reduce((s, w) => s + w.arrangedSteps, 0);
      const completedSteps = list.reduce((s, w) => s + w.completedSteps, 0);
      const {planQty, doneQty} = quantities;
      const qtyPct = planQty !== null && planQty > 0 && doneQty !== null ? Math.min(100, Math.round(doneQty / planQty * 100)) : null;
      const stepPct = totalSteps > 0 ? Math.round(completedSteps / totalSteps * 100) : 0;

      const dueDates = list.map(w => w.dueDate).filter(Boolean).sort();
      const createDates = list.map(w => w.createDate).filter(Boolean).sort();
      const openDue = unfinished.filter(w => w.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      const earliestDueDate = allDone ? dueDates[0] || '' : openDue?.dueDate || '';
      const daysToDue = earliestDueDate ? diffDays(asOf, earliestDueDate) : null;
      const latestDueDate = dueDates[dueDates.length - 1] || '';
      const deliveryDueDate = dueDates.length === list.length ? dueDates[0] : '';
      const createDate = createDates[0] || '';
      const cycleDays = createDates.length !== list.length || list.some(w => w.createDate > asOf)
        ? null : allDone
          ? list.some(w => w.cycleDays === null) ? null
            : diffDays(createDate, list.map(w => w.completeDate).sort().at(-1)!)
          : diffDays(createDate, asOf);
      const overdueDays = openDue?.overdueDays ?? 0;

      const anyProducing = unfinished.some(w => (w.doneNum ?? 0) > 0 || Boolean(mesText(w.currentProcedure))
        || (procsByWo.get(mesText(w.workorderNo)) || []).some(p => (mesNumber(p.completedQty) ?? 0) > 0));
      const runState: MesOrderRunState = allDone ? 'done' : anyProducing ? 'producing' : 'waiting';

      let otdBucket: MesOrderGroup['otdBucket'] = openDue?.otdBucket ?? 'noDueDate';
      if (allDone) {
        if (list.some(w => w.otdBucket === 'lateDone')) otdBucket = 'lateDone';
        else otdBucket = list.every(w => w.otdBucket === 'onTimeDone') ? 'onTimeDone' : 'unknownDone';
      }

      const procedures = new Set(list.map(w => mesText(w.currentProcedure)).filter(Boolean));
      const departments = new Set<string>();
      for (const order of list) {
        const no = workorderNo(order);
        for (const step of procsByWo.get(no) || []) {
          if (procedures.size >= 4) break;
          const name = mesText(step.procedureName);
          if (name && (mesNumber(step.arrangedQty) ?? 0) > 0 && (mesNumber(step.completedQty) ?? 0) < (mesNumber(step.planQty) ?? 1)) {
            procedures.add(name);
          }
        }
        for (const schedule of schedsByWo.get(no) || []) {
          const ref = departmentForRow(schedule);
          if (ref.workshop !== '未分配部门') departments.add(departmentLabel(ref));
        }
      }
      const activeProcedures = [...procedures].slice(0, 4);
      const depts = [...departments];

      const materialCodes = [...new Set(list.map(w => mesText(w.materialNo)).filter(Boolean))];
      const materialSummary =
        materialCodes.length > 2
          ? `${materialCodes.slice(0, 2).join('、')} 等 ${materialCodes.length} 款`
          : materialCodes.join('、') || '—';

      const hasRoute = list.every(w => w.hasRoute === 1);
      const isConfirmed = confirmedWos === list.length;
      const hasShortageAlert = list.some(w => w.hasShortageAlert === 1);

      let matchingState: MesOrderGroup['matchingState'] = 'normal';
      if (allDone) matchingState = 'done';
      else if (list.some(w => w.matchingState === 'lagging')) matchingState = 'lagging';
      else if (list.some(w => w.matchingState === 'pending_schedule')) matchingState = 'pending_schedule';
      else if (list.some(w => w.matchingState === 'unknown')) matchingState = 'unknown';

      let tier: MesOrderGroup['tier'] = 'normal';
      if (overdueDays >= 30) tier = 'severe';
      else if (overdueDays > 0) tier = 'warn';
      else if (otdBucket === 'soonWip') tier = 'soon';
      else if (matchingState === 'lagging') tier = 'mismatch';

      return {
        groupKey,
        orderNo,
        customerNo,
        workorders: list.sort((a, b) => mesText(a.workorderNo).localeCompare(mesText(b.workorderNo), 'zh-CN', {numeric: true})),
        workorderCount: list.length,
        confirmedWos,
        finishedWos,
        overdueWos,
        materialCodes,
        materialSummary,
        ...quantities,
        qtyPct,
        stepPct,
        totalSteps,
        arrangedSteps,
        completedSteps,
        activeProcedures,
        depts,
        earliestDueDate,
        daysToDue,
        latestDueDate,
        deliveryDueDate,
        createDate,
        cycleDays,
        overdueDays,
        runState,
        otdBucket,
        hasRoute,
        isConfirmed,
        hasShortageAlert,
        matchingState,
        tier,
      };
    }).sort((a, b) => {
      const rank = (o: MesOrderGroup) => (o.runState === 'producing' ? 0 : o.runState === 'waiting' ? 1 : 2);
      return rank(a) - rank(b) || b.overdueDays - a.overdueDays || a.orderNo.localeCompare(b.orderNo, 'zh-CN', {numeric: true});
    });
  }

  const machinesScoped = machines.filter((_, index) => matchesDept(machineDepartments[index]));
  const schedulesScoped = schedules.filter(row => matchesDept(departmentForRow(row)));

  const scheduledWorkorders = new Set(schedulesScoped.map(row => mesText(row.workorderNo)));
  const workordersScoped = opts.dept ? allWorkorders.filter(row => scheduledWorkorders.has(mesText(row.workorderNo))) : allWorkorders;
  const procedureKey = (row: MesRow) => JSON.stringify([mesText(row.workorderNo), mesText(row.procedureNo)]);
  const scheduledProcedures = new Set(schedulesScoped.filter(row => mesText(row.procedureNo)).map(procedureKey));
  const proceduresScoped = procedures.filter(row => !opts.dept || scheduledProcedures.has(procedureKey(row)));
  const allOrderGroups = groupWorkorders(allWorkorders);
  const deptOrderGroups = opts.dept
    ? allOrderGroups.filter(order => order.workorders.some(wo => scheduledWorkorders.has(mesText(wo.workorderNo))))
    : allOrderGroups;
  const ordersForCharts = deptOrderGroups.filter(
    order => order.runState !== 'done' || !order.deliveryDueDate || inOrderRange(order.deliveryDueDate),
  );

  const output = () => ({planTasks: 0, doneTasks: 0, shortageTasks: 0, quantities: [] as QuantityTotals[]});
  const trendMap = new Map<string, ReturnType<typeof output>>();
  const selected = output();
  const taskDays = new Set<string>();
  const outputDays = new Set<string>();
  const lineStats = ({workshop, line, key}: Department) => ({
    ...output(),
    dept: line,
    workshop,
    departmentKey: key,
    days: new Set<string>(),
    rates: [] as MesRow[],
    errorCount: 0,
    errorMinutes: 0,
    scheduledCount: 0,
  });
  const deptMap = new Map<string, ReturnType<typeof lineStats>>();
  const ensureLine = (ref: Department) => {
    const existing = deptMap.get(ref.key);
    if (existing) return existing;
    const line = lineStats(ref);
    deptMap.set(ref.key, line);
    return line;
  };

  for (const ref of machineDepartments) ensureLine(ref);
  function scopedReports(
    rows: MesRow[],
    dateKey: 'endTime' | 'workDate' | 'simDate' | 'createDate' | 'useTime',
    collect?: (row: MesRow, line: ReturnType<typeof lineStats>, day: string, included: boolean) => void,
  ) {
    const includeUndated = dateKey === 'endTime' && opts.timeRange === 'all';
    return rows.filter(row => {
      const day = mesDate(row[dateKey]);
      if (day ? !inReportRange(day) : !includeUndated) return false;
      const ref = departmentForRow(row);
      const included = matchesDept(ref);
      collect?.(row, ensureLine(ref), day, included);
      return included;
    });
  }

  const reportsScoped = scopedReports(data.reports || [], 'endTime');
  const complishScoped = scopedReports(complishAll, 'workDate', (row, line, day, included) => {
    const targets: ReturnType<typeof output>[] = [line];
    const isTask = mesText(row.dimension) === '任务维度';
    if (included) {
      const key = periodKey(day, opts.trendGranularity);
      const period = trendMap.get(key) || output();
      trendMap.set(key, period);
      targets.push(period, selected);
      (isTask ? taskDays : outputDays).add(day);
    }
    if (isTask) {
      const plan = mesNumber(row.taskCount) ?? 0;
      const done = mesNumber(row.completedTaskCount) ?? 0;
      const shortage = mesNumber(row.unCompletedTaskCount) ?? 0;
      for (const target of targets) {
        target.planTasks += plan;
        target.doneTasks += done;
        target.shortageTasks += shortage;
      }
    } else {
      line.days.add(day);
      const quantity = reportQuantity(row);
      for (const target of targets) target.quantities.push(quantity);
    }
  });
  const ratedLines: ReturnType<typeof lineStats>[] = [];
  const oeeScoped = scopedReports(oeeAll, 'simDate', (row, line, _, included) => {
    if (included && !line.rates.length) ratedLines.push(line);
    line.rates.push(row);
  });
  const errorScoped = scopedReports(errorAll, 'workDate', (row, line) => {
    line.errorCount++;
    line.errorMinutes += mesNumber(row.duration) ?? 0;
  });
  const andonScoped = scopedReports(data.andonReports || [], 'createDate');
  for (const s of schedules) ensureLine(departmentForRow(s)).scheduledCount++;

  const deptMatrix: DeptPerformanceRow[] = [...deptMap.values()]
    .map(d => {
      const quantities = sumQuantities(d.quantities);
      return {
        dept: d.dept,
        workshop: d.workshop,
        departmentKey: d.departmentKey,
        planTasks: d.planTasks,
        doneTasks: d.doneTasks,
        shortageTasks: d.shortageTasks,
        taskRatePct: completionRate(d.planTasks, d.doneTasks) ?? 0,
        ...quantities,
        qtyRatePct: completionRate(quantities.planQty, quantities.doneQty),
        activeDays: d.days.size,
        dailyCapacity: d.days.size > 0 && quantities.doneQty !== null ? Math.round(quantities.doneQty / d.days.size) : null,
        avgOee: averageOee(d.rates),
        avgGreenRate: averageGreen(d.rates),
        errorCount: d.errorCount,
        errorMinutes: Math.round(d.errorMinutes),
        scheduledCount: d.scheduledCount,
        machineCount: lineMachineCount.get(d.departmentKey) || 0,
      };
    })
    .sort((a, b) => b.shortageTasks - a.shortageTasks || b.planTasks - a.planTasks || b.machineCount - a.machineCount);

  const departments = [...new Set(deptMatrix.map(row => row.workshop))]
    .filter(workshop => workshop !== '未分配部门').sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const deptMatrixScoped = deptMatrix.filter(row => !opts.dept || row.workshop === opts.dept || row.departmentKey === opts.dept);

  const workshopCards: WorkshopPerformanceCard[] = [...groupByKey(deptMatrixScoped, line => line.workshop)]
    .map(([workshop, lines]) => {
      const mStat = workshopMachineStats.get(workshop) || {total: 0, online: 0, green: 0, red: 0};
      const planTasks = lines.reduce((s, l) => s + l.planTasks, 0);
      const doneTasks = lines.reduce((s, l) => s + l.doneTasks, 0);
      const shortageTasks = lines.reduce((s, l) => s + l.shortageTasks, 0);
      const quantities = sumQuantities(lines.flatMap(line => deptMap.get(line.departmentKey)?.quantities || []));
      const errorCount = lines.reduce((s, l) => s + l.errorCount, 0);
      const errorMinutes = lines.reduce((s, l) => s + l.errorMinutes, 0);
      const scheduledCount = lines.reduce((s, l) => s + l.scheduledCount, 0);
      return {
        workshop,
        machineCount: mStat.total,
        onlineMachines: mStat.online,
        greenMachines: mStat.green,
        redMachines: mStat.red,
        planTasks,
        doneTasks,
        shortageTasks,
        ...quantities,
        taskRatePct: completionRate(planTasks, doneTasks) ?? 0,
        qtyRatePct: completionRate(quantities.planQty, quantities.doneQty),
        avgOee: averageRate(lines, line => line.avgOee),
        avgGreenRate: averageRate(lines, line => line.avgGreenRate),
        errorCount,
        errorMinutes,
        scheduledCount,
        lines,
      };
    })
    .sort((a, b) => b.shortageTasks - a.shortageTasks || b.machineCount - a.machineCount);

  const outputTrend: OutputTrendPoint[] = [...trendMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(opts.trendGranularity === 'day' ? -14 : -12)
    .map(([key, {quantities, planTasks, doneTasks, shortageTasks}]) => {
      const totals = sumQuantities(quantities);
      return {
        key,
        label: opts.trendGranularity === 'day' ? key.slice(5) : key,
        ...totals,
        ratePct: completionRate(totals.planQty, totals.doneQty),
        records: quantities.length || (planTasks > 0 ? 1 : 0),
        planTasks,
        doneTasks,
        shortageTasks,
        taskRatePct: completionRate(planTasks, doneTasks),
      };
    });

  const producingOrders = ordersForCharts.filter(o => o.runState === 'producing');
  const waitingOrders = ordersForCharts.filter(o => o.runState === 'waiting');
  const doneOrders = ordersForCharts.filter(o => o.runState === 'done');
  const wipOrders = ordersForCharts.filter(o => o.runState !== 'done');
  const otdCounts: Partial<Record<MesOtdBucket, number>> = {};
  const matchingCounts: Record<MesMatchingState, number> = {done: 0, normal: 0, pending_schedule: 0, lagging: 0, unknown: 0};
  for (const order of ordersForCharts) {
    otdCounts[order.otdBucket] = (otdCounts[order.otdBucket] || 0) + 1;
    matchingCounts[order.matchingState]++;
  }
  const overdueOrderCount = otdCounts.overdueWip || 0;
  const onTimeCount = otdCounts.onTimeDone || 0;
  const unknownOtdCount = otdCounts.unknownDone || 0;
  const unidentifiedOrderCount = ordersForCharts.filter(order => !order.workorders.every(hasOrderIdentity)).length;
  const customerOrderWorkorders = workordersScoped.filter(row => mesText(row.customerNo) && mesText(row.customerOrderNo));
  const knownCustomerOrderCount = new Set(customerOrderWorkorders.map(row => JSON.stringify([
    mesText(row.customerNo).toUpperCase(), mesText(row.customerOrderNo),
  ]))).size;
  const unlinkedWorkorderCount = workordersScoped.length - customerOrderWorkorders.length;
  const otdRatePct = unknownOtdCount ? null : completionRate(doneOrders.length, onTimeCount);

  const wipWorkorderQuantities = workordersScoped.filter(row => !mesFinished(row)).map(workorderQuantity);
  const wipQuantities = sumQuantities(wipWorkorderQuantities);
  const wipUnitBreakdown = groupQuantitiesByUnit(wipWorkorderQuantities);
  const knownCycleOrders = wipOrders.filter((o): o is MesOrderGroup & {cycleDays: number} => o.cycleDays !== null);
  const avgCycleDays = knownCycleOrders.length && knownCycleOrders.length === wipOrders.length
    ? Math.round((knownCycleOrders.reduce((s, o) => s + o.cycleDays, 0) / knownCycleOrders.length) * 10) / 10
    : null;

  const deptQuantities = sumQuantities(selected.quantities);
  const {planTasks: deptPlanTasks, doneTasks: deptDoneTasks, shortageTasks: deptShortageTasks} = selected;
  const avgDailyTasks = taskDays.size ? Math.round(deptDoneTasks / taskDays.size * 10) / 10 : null;
  const avgDailyOutput = outputDays.size && deptQuantities.doneQty !== null ? Math.round(deptQuantities.doneQty / outputDays.size) : null;
  const avgOee = averageOee(oeeScoped);
  const avgGreenRate = averageGreen(oeeScoped);
  const totalErrorMinutes = Math.round(errorScoped.reduce((s, r) => s + (mesNumber(r.duration) ?? 0), 0));

  const otdBucket = (key: MesOtdBucket, label: string, color: string) => ({
    key, label, color: `var(--pmc-chart-${color})`, count: otdCounts[key] || 0,
  });
  const otdBuckets = [
    otdBucket('onTimeDone', '按期完工', 'safe'),
    otdBucket('lateDone', '逾期完工', 'late'),
    otdBucket('unknownDone', '完工时效待核实', 'muted'),
    otdBucket('normalWip', '正常在制', 'main'),
    otdBucket('soonWip', '7天内到期', 'warn'),
    otdBucket('overdueWip', '已逾期', 'late'),
    otdBucket('noDueDate', '交期未提供', 'muted'),
  ].filter(bucket => bucket.count > 0);

  const cycleBuckets = [
    {label: '0~7天（快流）', count: knownCycleOrders.filter(o => o.cycleDays <= 7).length, tone: 'ok'},
    {label: '8~15天（正常）', count: knownCycleOrders.filter(o => o.cycleDays >= 8 && o.cycleDays <= 15).length, tone: 'ok'},
    {label: '16~30天（偏长）', count: knownCycleOrders.filter(o => o.cycleDays >= 16 && o.cycleDays <= 30).length, tone: 'warn'},
    {label: '30天以上（滞留）', count: knownCycleOrders.filter(o => o.cycleDays > 30).length, tone: 'late'},
  ].map(b => ({...b, count: knownCycleOrders.length !== wipOrders.length ? null : b.count}));

  const reasonMap = new Map<string, {label: string; count: number; minutes: number}>();
  for (const e of errorScoped) {
    const label = mesText(e.waitReason) || '未分类';
    const cur = reasonMap.get(label) || {label, count: 0, minutes: 0};
    cur.count += 1;
    cur.minutes += Math.round(mesNumber(e.duration) ?? 0);
    reasonMap.set(label, cur);
  }
  const errorReasons = [...reasonMap.values()].sort((a, b) => b.count - a.count).slice(0, 8);

  const andonSummary = {
    total: andonScoped.length,
    responseTimeout: andonScoped.filter(a => a.responseTimeout === '超时').length,
    processingTimeout: andonScoped.filter(a => a.processingTimeout === '超时').length,
    materialWait: andonScoped.filter(a => /待料|缺料/.test(mesText(a.andonTitle))).length,
  };

  const oeeDeptBars = ratedLines
    .map(({workshop, dept, departmentKey, rates}) => {
      const sampleRate = (key: string) => averageRate(rates, row => mesNumber(row[key]) ?? 0)!;
      const green = sampleRate('greenRate');
      const yellow = sampleRate('yellowRate');
      const red = sampleRate('redRate');
      const closed = sampleRate('closeRate');
      const sum = green + yellow + red + closed || 100;
      const share = (rate: number) => Math.round(rate / sum * 1000) / 10;
      return {
        dept: departmentLabel({workshop, line: dept, key: departmentKey}),
        samples: rates.length,
        oee: sampleRate('oeeRate'),
        greenPct: share(green),
        yellowPct: share(yellow),
        redPct: share(red),
        closePct: share(closed),
        rawGreen: green,
      };
    })
    .sort((a, b) => b.oee - a.oee || b.samples - a.samples);

  function rankByLabel<T>(rows: T[], name: (row: T) => string, late: (row: T) => boolean) {
    return [...groupByKey(rows, name)]
      .map(([label, group]) => ({label, total: group.length, late: group.filter(late).length}))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
  }
  const procedureRank = rankByLabel(
    proceduresScoped.filter(row => (mesNumber(row.planQty) ?? 0) > (mesNumber(row.completedQty) ?? 0)),
    row => mesText(row.procedureName) || '未标注工序',
    row => (mesNumber(row.pendingQty) ?? 0) > 0,
  );
  const customerShortageRank = rankByLabel(wipOrders, order => order.customerNo, order => order.otdBucket === 'overdueWip')
    .map(row => ({...row, orders: row.total}));

  const planMap = new Map<
    string,
    {key: string; orders: Set<string>; quantities: QuantityTotals[]; scheduleCount: number; overdue: Set<string>; depts: Set<string>}
  >();
  const ensurePlan = (day: string) => {
    const key = periodKey(day, opts.planGranularity);
    let cur = planMap.get(key);
    if (!cur) {
      cur = {key, orders: new Set(), quantities: [], scheduleCount: 0, overdue: new Set(), depts: new Set()};
      planMap.set(key, cur);
    }
    return cur;
  };
  const addPlanDepartment = (row: ReturnType<typeof ensurePlan>, ref: Department) => {
    if (ref.workshop !== '未分配部门' && matchesDept(ref)) {
      row.depts.add(departmentLabel(ref));
    }
  };

  for (const wo of workordersScoped) {
    if (mesFinished(wo) && !inOrderRange(wo.dueDate)) continue;
    const period = ensurePlan(wo.dueDate);
    period.orders.add(wo.groupKey);
    period.quantities.push(workorderQuantity(wo));
    if (wo.otdBucket === 'overdueWip') period.overdue.add(wo.groupKey);
    for (const schedule of schedsByWo.get(mesText(wo.workorderNo)) || []) addPlanDepartment(period, departmentForRow(schedule));
  }
  for (const schedule of schedulesScoped) {
    const day = mesDate(schedule.workDate);
    if (!day || day < coverage.requestedStart) continue;
    const period = ensurePlan(day);
    period.scheduleCount += 1;
    addPlanDepartment(period, departmentForRow(schedule));
  }

  const planRows: PlanPeriodRow[] = [...planMap.values()]
    .sort((a, b) => (a.key === '未定交期' ? 1 : b.key === '未定交期' ? -1 : a.key.localeCompare(b.key)))
    .map(period => ({
      key: period.key,
      label: period.key,
      orderCount: period.orders.size,
      workorderCount: period.quantities.length,
      scheduleCount: period.scheduleCount,
      ...sumQuantities(period.quantities),
      overdueCount: period.overdue.size,
      depts: [...period.depts],
      capacityRef: null,
      loadPct: null,
    }));

  const totalO = ordersForCharts.length || 1;
  const confirmedCount = ordersForCharts.filter(o => o.isConfirmed).length;
  const routeReadyCount = ordersForCharts.filter(o => o.hasRoute).length;
  const shortageAlertCount = ordersForCharts.filter(o => o.hasShortageAlert).length;
  const arrangedOrderCount = ordersForCharts.filter(o => o.workorders.every(wo => scheduledWorkorders.has(mesText(wo.workorderNo)))).length;

  const orderPercent = (count: number) => Math.round(count / totalO * 100);
  const kitMetric = (key: string, label: string, ready: number, missing = ordersForCharts.length - ready) =>
    ({key, label, ready, missing, pct: orderPercent(ready)});
  const launchKitMetrics = [
    kitMetric('confirmed', '订单已确认投产率', confirmedCount),
    {key: 'material', label: '物料齐套待核实', ready: 0, missing: shortageAlertCount, unknown: ordersForCharts.length - shortageAlertCount, pct: null},
    kitMetric('route', '已提供工艺路线订单率', routeReadyCount),
    kitMetric('arranged', '有排产记录的订单率', arrangedOrderCount),
  ];
  const processKitMetrics = [
    kitMetric('done', '已完工订单', doneOrders.length),
    kitMetric('normal', '已见工序进展订单', matchingCounts.normal),
    kitMetric('pending', '待排产下发订单', matchingCounts.pending_schedule, 0),
    kitMetric('lagging', '工序滞后订单', matchingCounts.lagging, 0),
    kitMetric('unknown', '工序进度待核实', matchingCounts.unknown, 0),
  ];

  const step = (key: string, step: string, label: string, count: number, sub: string, tone: 'brand' | 'ok' | 'warn' | 'late') =>
    ({key, step, label, count, pct: orderPercent(count), sub, tone});
  const pipelineSteps = [
    step('total', '01', '订单下达', ordersForCharts.length, `含 ${workordersScoped.length} 张子工单`, 'brand'),
    step('confirmed', '02', '确认投产', confirmedCount, `待投产 ${waitingOrders.length} 订单`, confirmedCount / totalO >= 0.7 ? 'ok' : 'warn'),
    step('producing', '03', '正在生产', producingOrders.length, `已提供工艺 ${routeReadyCount} 订单`, 'brand'),
    step('arranged', '04', '排产协同', arrangedOrderCount, `滞后预警 ${matchingCounts.lagging} 订单`, matchingCounts.lagging > 0 ? 'late' : 'ok'),
    step('done', '05', '已完工', doneOrders.length, `逾期在制 ${overdueOrderCount} 订单`, overdueOrderCount > 0 ? 'warn' : 'ok'),
  ];

  const alertOrderGroups = wipOrders.filter(o => o.tier !== 'normal');

  const approvedReportRows = reportsScoped.filter(row => mesText(row.approveStatus) === '1'
    || (!mesText(row.approveStatus) && mesText(row.approvalLabel) === '审批完成'));
  const pendingCount = reportsScoped.filter(row => mesText(row.approveStatus) === '0').length;
  const unknownCount = reportsScoped.length - approvedReportRows.length - pendingCount;
  const reportUnitMap = new Map<string, {unit: string; rows: MesRow[]}>();
  const reportProcedureMap = new Map<string, {label: string; unit: string; rows: MesRow[]}>();
  for (const row of approvedReportRows) {
    const unit = mesText(row.unit);
    const unitKey = unit.toUpperCase();
    const unitGroup = reportUnitMap.get(unitKey) || {unit, rows: []};
    unitGroup.rows.push(row);
    reportUnitMap.set(unitKey, unitGroup);

    const label = mesText(row.procedureName) || '未标注工序';
    const procedureKey = JSON.stringify([label, unitKey]);
    const procedureGroup = reportProcedureMap.get(procedureKey) || {label, unit: unitGroup.unit, rows: []};
    procedureGroup.rows.push(row);
    reportProcedureMap.set(procedureKey, procedureGroup);
  }
  const reportByUnit = [...reportUnitMap.values()]
    .map(({unit, rows}) => {
      const procedureKeys = new Set(rows.map(row => mesText(row.procedureNo) || mesText(row.procedureName)));
      const sameProcedure = rows.length === 1 || (procedureKeys.size === 1 && !procedureKeys.has(''));
      const {good, badMfg, badInc, total} = reportQualityAmounts(rows, sameProcedure ? unit : '');
      return {
        unit: unit || '未标注单位', count: rows.length, good, badMfg, badInc, total,
        yieldPct: completionRate(total, good), badMfgPct: completionRate(total, badMfg), badIncPct: completionRate(total, badInc),
      };
    })
    .sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit));
  const reportByProcedure = [...reportProcedureMap.values()]
    .map(({label, unit, rows}) => {
      const {good, bad} = reportQualityAmounts(rows, unit);
      return {label, unit: unit || '未标注单位', count: rows.length, good, bad};
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label) || a.unit.localeCompare(b.unit));
  const reportQuality = {
    totalRecords: reportsScoped.length,
    approvedCount: approvedReportRows.length,
    pendingCount, unknownCount,
    approvalPct: unknownCount ? null : completionRate(reportsScoped.length, approvedReportRows.length),
    byUnit: reportByUnit,
    byProcedure: reportByProcedure.slice(0, 6),
  };

  return {
    asOf,
    reportAsOf,
    coverage,
    departments,
    allWorkorders,
    workordersScoped,
    inboundWip: mesInboundSummary(data.pmc, workordersScoped.filter(row => !mesFinished(row))),
    inboundPeriod: mesInboundSummary(data.pmc, ordersForCharts.flatMap(order => order.workorders)),
    allOrderGroups,
    ordersForCharts,
    producingOrders,
    waitingOrders,
    wipOrders,
    doneOrders,
    deptMatrix,
    deptMatrixScoped,
    workshopCards,
    machinesScoped,
    outputTrend,
    kpis: {
      orderCountBasis: 'mes-parent-order-with-source-fallback' as const,
      totalOrders: ordersForCharts.length,
      identifiedOrderCount: ordersForCharts.length - unidentifiedOrderCount,
      unidentifiedOrderCount,
      customerOrderLinkedWorkorderCount: customerOrderWorkorders.length,
      customerOrderUnlinkedWorkorderCount: unlinkedWorkorderCount,
      knownCustomerOrderCount,
      salesOrderCount: unlinkedWorkorderCount ? null : knownCustomerOrderCount,
      totalWorkorders: workordersScoped.length,
      producingCount: producingOrders.length,
      waitingCount: waitingOrders.length,
      wipOrderCount: wipOrders.length,
      wipWorkorderCount: wipWorkorderQuantities.length,
      wipPlanQty: wipQuantities.planQty,
      wipShortageQty: wipQuantities.shortageQty,
      wipUnit: wipQuantities.unit,
      wipUnitBreakdown,
      otdRatePct,
      otdSampleCount: doneOrders.length,
      unknownOtdCount,
      overdueOrderCount,
      soonOrderCount: otdCounts.soonWip || 0,
      normalOrderCount: otdCounts.normalWip || 0,
      missingDueOrderCount: otdCounts.noDueDate || 0,
      avgCycleDays,
      cycleSampleCount: knownCycleOrders.length,
      unknownCycleCount: wipOrders.length - knownCycleOrders.length,
      totalDeptPlanQty: deptQuantities.planQty,
      totalDeptDoneQty: deptQuantities.doneQty,
      totalDeptShortageQty: deptQuantities.shortageQty,
      deptOutputUnit: deptQuantities.unit,
      deptQtyRatePct: completionRate(deptQuantities.planQty, deptQuantities.doneQty),
      deptPlanTasks,
      deptDoneTasks,
      deptShortageTasks,
      avgDailyTasks,
      avgDailyOutput,
      avgOee,
      avgGreenRate,
      errorCount: errorScoped.length,
      totalErrorMinutes,
      andonCount: andonScoped.length,
    },
    otdBuckets,
    cycleBuckets,
    errorReasons,
    andonSummary,
    oeeDeptBars,
    procedureRank,
    customerShortageRank,
    planRows,
    proceduresScoped,
    reportsScoped,
    schedulesScoped,
    reportQuality,
    launchKitMetrics,
    processKitMetrics,
    pipelineSteps,
    alertOrderGroups,
    complishScoped,
    oeeScoped,
    errorScoped,
    andonScoped,
  };
}
