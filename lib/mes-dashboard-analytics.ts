import {mesDate,mesFinished,mesNumber,mesOrderView,mesText,type MesDashboardData,type MesRow,type MesSourceStatus} from './mes-dashboard';

export type MesTimeRange = '30d' | '90d' | '180d' | 'all';
export type MesPlanGranularity = 'month' | 'week' | 'day';
export type MesTrendGranularity = 'day' | 'week' | 'month';
export type MesOrderRunState = 'producing' | 'waiting' | 'done';
export type MesOtdBucket = 'onTimeDone' | 'lateDone' | 'unknownDone' | 'normalWip' | 'soonWip' | 'overdueWip' | 'noDueDate';
type MesMatchingState = 'done' | 'normal' | 'pending_schedule' | 'lagging' | 'unknown';

export type MesTimeCoverage = {
  earliestDay: string;
  reportWindow: {start: string; end: string};
  requestedStart: string;
  requestedEnd: string;
  reports: Array<{
    source: 'complish' | 'oee' | 'andon' | 'errors' | 'materialUses';
    windowStart: string;
    windowEnd: string;
    state: MesSourceStatus['state'];
    limited: boolean;
  }>;
};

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
  cycleDays: number;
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

/** Production order grouped by explicit source identity and customer. */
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
  latestDueDate: string;
  deliveryDueDate: string;
  createDate: string;
  cycleDays: number;
  overdueDays: number;
  runState: MesOrderRunState;
  otdBucket: MesOtdBucket;
  hasRoute: boolean;
  isConfirmed: boolean;
  hasShortageAlert: boolean;
  matchingState: MesMatchingState;
  tier: 'severe' | 'warn' | 'soon' | 'mismatch' | 'normal';
};

export type DeptPerformanceRow = QuantityTotals & {
  departmentKey: string;
  dept: string;
  workshop: string;
  planTasks: number;
  doneTasks: number;
  shortageTasks: number;
  taskRatePct: number;
  qtyRatePct: number | null;
  activeDays: number;
  dailyCapacity: number | null;
  avgOee: number | null;
  avgGreenRate: number | null;
  errorCount: number;
  errorMinutes: number;
  scheduledCount: number;
  machineCount: number;
};

export type UnitQuantitySummary = QuantityTotals & {count: number};

export type WorkshopPerformanceCard = QuantityTotals & {
  workshop: string;
  machineCount: number;
  onlineMachines: number;
  greenMachines: number;
  redMachines: number;
  planTasks: number;
  doneTasks: number;
  shortageTasks: number;
  taskRatePct: number;
  qtyRatePct: number | null;
  avgOee: number | null;
  avgGreenRate: number | null;
  errorCount: number;
  errorMinutes: number;
  scheduledCount: number;
  lines: DeptPerformanceRow[];
};

export type OutputTrendPoint = QuantityTotals & {
  key: string;
  label: string;
  ratePct: number | null;
  records: number;
  planTasks: number;
  doneTasks: number;
  shortageTasks: number;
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

function groupQuantitiesByUnit(rows: QuantityTotals[]): UnitQuantitySummary[] {
  const byUnit = new Map<string, QuantityTotals[]>();
  for (const row of rows) {
    if (!row.unit) continue;
    const key = row.unit.toUpperCase();
    const group = byUnit.get(key) || [];
    group.push(row);
    byUnit.set(key, group);
  }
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

function sumKnown(values: (number | null)[]): number | null {
  let sum = 0;
  for (const value of values) {
    if (value === null) return null;
    sum += value;
  }
  return values.length && sum <= Number.MAX_SAFE_INTEGER ? sum : null;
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

type Department = {workshop: string; line: string; key: string};
const department = (workshop: string, line: string): Department => ({workshop, line, key: JSON.stringify([workshop, line])});
const departmentParts = (value: unknown): string[] => mesText(value).split(/[/／]/).map(part => part.trim()).filter(Boolean);
const departmentLabel = ({workshop, line}: Department) => workshop === line ? workshop : `${workshop} / ${line}`;

export function deriveOrderNo(row: MesRow): string {
  return mesText(row.orderNumber) || mesText(row.salesorderNo) || mesText(row.workorderNo) || '未命名工单';
}

function orderGroupKey(row: MesRow, index: number): string {
  const customer = mesText(row.customerNo).toUpperCase();
  const order = mesText(row.orderNumber);
  const salesOrder = mesText(row.salesorderNo);
  if (customer && order) return JSON.stringify(['order', customer, order]);
  if (customer && salesOrder) return JSON.stringify(['salesOrder', customer, salesOrder]);
  const woid = mesText(row.woid);
  if (woid) return JSON.stringify(['workorderId', customer, woid]);
  const workorder = mesText(row.workorderNo);
  return workorder ? JSON.stringify(['workorderNo', customer, workorder]) : JSON.stringify(['unknown', index]);
}

export function resolveMesAsOfDay(data: MesDashboardData | null): string {
  return mesDate(data?.lastSuccessAt) || mesDate(data?.windowStart) || new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
}

function rangeStart(range: MesTimeRange, asOf: string): string {
  if (range === 'all') return '';
  const days = range === '30d' ? 30 : range === '90d' ? 90 : 180;
  return addDays(asOf, 1 - days);
}

export function inTimeRange(day: string, range: MesTimeRange, asOf: string): boolean {
  return Boolean(day && day <= asOf && day >= rangeStart(range, asOf));
}

function timeCoverage(data: MesDashboardData, range: MesTimeRange, asOf: string, reportAsOf: string): MesTimeCoverage {
  const requestedStart = rangeStart(range, reportAsOf);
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
    consider(row.endTime);
  }

  const datedSources = [
    {source: 'complish', rows: data.complishReports, dateKey: 'workDate'},
    {source: 'oee', rows: data.oeeReports, dateKey: 'simDate'},
    {source: 'andon', rows: data.andonReports, dateKey: 'createDate'},
    {source: 'errors', rows: data.errorReports, dateKey: 'workDate'},
    {source: 'materialUses', rows: data.materialUses, dateKey: 'useTime'},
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
  const complishAll = data.complishReports || [];
  const oeeAll = data.oeeReports || [];
  const errorAll = data.errorReports || [];
  const andonAll = data.andonReports || [];
  const craftAll = data.craftHours || [];

  const machines = data.machines || [];
  const schedules = data.schedules || [];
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

  const departmentOf = (raw: unknown): Department => {
    const parts = departmentParts(raw);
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

  for (const m of machines) {
    const ref = departmentOf(m.departmentName);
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
    const raw = departmentParts(row.departmentName);
    if (mapped && (raw.length === 0 || raw.length === 1 && (raw[0] === mapped.line || raw[0] === '未分配部门'))) return mapped;
    return departmentOf(row.departmentName);
  };

  const craftByMat = new Set<string>();
  for (const c of data.sourceStatus?.craft?.state === 'current' ? craftAll : []) {
    const no = mesText(c.materialNo);
    if (no && mesText(c.procedureName)) craftByMat.add(no);
  }

  const shortageErrorOrders = new Set<string>();
  for (const e of data.sourceStatus?.errors?.state === 'current' ? errorAll : []) {
    const reason = mesText(e.waitReason);
    if (inTimeRange(mesDate(e.workDate), opts.timeRange, reportAsOf) && /断料|缺料|待料/.test(reason)) {
      const wo = mesText(e.workorderNo);
      if (wo) shortageErrorOrders.add(wo);
    }
  }

  const procsByWo = new Map<string, MesRow[]>();
  for (const p of data.procedures || []) {
    const wo = mesText(p.workorderNo);
    if (!wo) continue;
    const list = procsByWo.get(wo) || [];
    list.push(p);
    procsByWo.set(wo, list);
  }

  const schedsByWo = new Map<string, MesRow[]>();
  for (const s of data.schedules || []) {
    const wo = mesText(s.workorderNo);
    if (!wo) continue;
    const list = schedsByWo.get(wo) || [];
    list.push(s);
    schedsByWo.set(wo, list);
  }

  // Enrich each workorder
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
    const cycleDays = createDate ? Math.max(0, diffDays(createDate, validCompletion ? completeDate : asOf)) : 0;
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

    return {
      ...v,
      derivedOrderNo: deriveOrderNo(v),
      groupKey: orderGroupKey(v, index),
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

  function groupWorkorders(rows: EnrichedMesOrder[], scoped = false): MesOrderGroup[] {
    const groupMap = new Map<string, EnrichedMesOrder[]>();
    for (const wo of rows) {
      const list = groupMap.get(wo.groupKey) || [];
      list.push(wo);
      groupMap.set(wo.groupKey, list);
    }

    return [...groupMap.entries()].map(([groupKey, list]): MesOrderGroup => {
      const orderNo = list[0].derivedOrderNo;
      const customerNo = mesText(list.find(w => mesText(w.customerNo))?.customerNo) || '未提供客户';
      const quantities = sumQuantities(list.map(workorderQuantity));
      const confirmedWos = list.filter(w => w.isConfirmed === 1).length;
      const finishedWos = list.filter(w => mesFinished(w)).length;
      const overdueWos = list.filter(w => w.otdBucket === 'overdueWip').length;
      const totalSteps = list.reduce((s, w) => s + w.totalSteps, 0);
      const arrangedSteps = list.reduce((s, w) => s + w.arrangedSteps, 0);
      const completedSteps = list.reduce((s, w) => s + w.completedSteps, 0);
      const {planQty, doneQty} = quantities;
      const qtyPct = planQty !== null && planQty > 0 && doneQty !== null ? Math.min(100, Math.round(doneQty / planQty * 100)) : null;
      const stepPct = totalSteps > 0 ? Math.round(completedSteps / totalSteps * 100) : 0;

      const dueDates = list.map(w => w.dueDate).filter(Boolean).sort();
      const createDates = list.map(w => w.createDate).filter(Boolean).sort();
      const earliestDueDate = dueDates[0] || '';
      const latestDueDate = dueDates[dueDates.length - 1] || '';
      const deliveryDueDate = dueDates.length === list.length ? latestDueDate : '';
      const createDate = createDates[0] || '';
      const cycleDays = Math.max(0, ...list.map(w => w.cycleDays));
      const overdueDays = Math.max(0, ...list.map(w => w.overdueDays));

      const allDone = finishedWos === list.length && list.length > 0;
      const anyProducing = !allDone && list.some(w => !mesFinished(w) && (w.status === 3 || w.arrangedSteps > 0 || (w.doneNum ?? 0) > 0 || Boolean(mesText(w.currentProcedure))));
      const runState: MesOrderRunState = allDone ? 'done' : anyProducing ? 'producing' : 'waiting';

      let otdBucket: MesOrderGroup['otdBucket'] = 'noDueDate';
      if (allDone) {
        if (list.some(w => w.otdBucket === 'lateDone')) otdBucket = 'lateDone';
        else otdBucket = list.every(w => w.otdBucket === 'onTimeDone') ? 'onTimeDone' : 'unknownDone';
      } else if (overdueWos > 0) {
        otdBucket = 'overdueWip';
      } else if (list.some(w => w.otdBucket === 'soonWip')) {
        otdBucket = 'soonWip';
      } else if (list.some(w => w.otdBucket === 'normalWip')) {
        otdBucket = 'normalWip';
      }

      const activeProcedures = [
        ...new Set(
          list
            .map(w => mesText(w.currentProcedure))
            .filter(Boolean)
            .concat(
              list.flatMap(w =>
                (procsByWo.get(mesText(w.workorderNo)) || [])
                  .filter(p => (mesNumber(p.arrangedQty) ?? 0) > 0 && (mesNumber(p.completedQty) ?? 0) < (mesNumber(p.planQty) ?? 1))
                  .map(p => mesText(p.procedureName))
                  .filter(Boolean),
              ),
            ),
        ),
      ].slice(0, 4);

      const depts = [
        ...new Set(
          list
            .flatMap(w => (schedsByWo.get(mesText(w.workorderNo)) || []).map(departmentForRow))
            .filter(ref => ref.workshop !== '未分配部门' && (!scoped || matchesDept(ref)))
            .map(departmentLabel),
        ),
      ];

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

      const tier: MesOrderGroup['tier'] =
        allDone
          ? 'normal'
          : overdueDays >= 30
            ? 'severe'
            : overdueDays > 0
              ? 'warn'
              : otdBucket === 'soonWip'
                ? 'soon'
                : matchingState === 'lagging'
                  ? 'mismatch'
                  : 'normal';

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

  const complishScoped = complishAll.filter(
    r => inTimeRange(mesDate(r.workDate), opts.timeRange, reportAsOf) && matchesDept(departmentForRow(r)),
  );
  const oeeScoped = oeeAll.filter(
    r => inTimeRange(mesDate(r.simDate), opts.timeRange, reportAsOf) && matchesDept(departmentForRow(r)),
  );
  const errorScoped = errorAll.filter(
    r => inTimeRange(mesDate(r.workDate), opts.timeRange, reportAsOf) && matchesDept(departmentForRow(r)),
  );
  const andonScoped = andonAll.filter(
    r => inTimeRange(mesDate(r.createDate), opts.timeRange, reportAsOf) && matchesDept(departmentForRow(r)),
  );
  const schedulesScoped = schedules.filter(row => matchesDept(departmentForRow(row)));
  const machinesScoped = machines.filter(row => matchesDept(departmentOf(row.departmentName)));

  const scheduledWorkorders = new Set(schedulesScoped.map(row => mesText(row.workorderNo)));
  const workordersScoped = opts.dept ? allWorkorders.filter(row => scheduledWorkorders.has(mesText(row.workorderNo))) : allWorkorders;
  const procedureKey = (row: MesRow) => JSON.stringify([mesText(row.workorderNo), mesText(row.procedureNo)]);
  const scheduledProcedures = new Set(schedulesScoped.filter(row => mesText(row.procedureNo)).map(procedureKey));
  const proceduresScoped = (data.procedures || []).filter(row => !opts.dept || scheduledProcedures.has(procedureKey(row)));
  const reportsScoped = (data.reports || []).filter(row => !opts.dept || matchesDept(departmentForRow(row)));
  const allOrderGroups = groupWorkorders(allWorkorders);
  const ordersForCharts = opts.dept ? groupWorkorders(workordersScoped, true) : allOrderGroups;

  // 1. Level-2 Production Line Performance Matrix (each tagged with its Level-1 Workshop)
  const deptMap = new Map<
    string,
    {
      dept: string;
      workshop: string;
      departmentKey: string;
      planTasks: number;
      doneTasks: number;
      shortageTasks: number;
      quantities: QuantityTotals[];
      days: Set<string>;
      oeeSum: number;
      oeeCount: number;
      greenSum: number;
      greenCount: number;
      errorCount: number;
      errorMinutes: number;
      scheduledCount: number;
    }
  >();
  const ensureLine = ({workshop, line, key}: Department) => {
    let cur = deptMap.get(key);
    if (!cur) {
      cur = {
        dept: line,
        workshop,
        departmentKey: key,
        planTasks: 0,
        doneTasks: 0,
        shortageTasks: 0,
        quantities: [],
        days: new Set(),
        oeeSum: 0,
        oeeCount: 0,
        greenSum: 0,
        greenCount: 0,
        errorCount: 0,
        errorMinutes: 0,
        scheduledCount: 0,
      };
      deptMap.set(key, cur);
    }
    return cur;
  };

  for (const machine of machines) ensureLine(departmentOf(machine.departmentName));

  for (const r of complishAll) {
    const d = mesDate(r.workDate);
    if (!inTimeRange(d, opts.timeRange, reportAsOf)) continue;
    const cur = ensureLine(departmentForRow(r));
    if (mesText(r.dimension) === '任务维度') {
      cur.planTasks += mesNumber(r.taskCount) ?? 0;
      cur.doneTasks += mesNumber(r.completedTaskCount) ?? 0;
      cur.shortageTasks += mesNumber(r.unCompletedTaskCount) ?? 0;
    } else {
      cur.quantities.push(reportQuantity(r));
      if (d) cur.days.add(d);
    }
  }
  for (const r of oeeAll) {
    if (!inTimeRange(mesDate(r.simDate), opts.timeRange, reportAsOf)) continue;
    const cur = ensureLine(departmentForRow(r));
    const oee = mesNumber(r.oeeRate);
    const green = mesNumber(r.greenRate);
    if (oee !== null) {
      cur.oeeSum += Math.min(oee, 100);
      cur.oeeCount += 1;
    }
    if (green !== null) {
      cur.greenSum += Math.min(green, 100);
      cur.greenCount += 1;
    }
  }
  for (const r of errorAll) {
    if (!inTimeRange(mesDate(r.workDate), opts.timeRange, reportAsOf)) continue;
    const cur = ensureLine(departmentForRow(r));
    cur.errorCount += 1;
    cur.errorMinutes += mesNumber(r.duration) ?? 0;
  }
  for (const s of schedules) ensureLine(departmentForRow(s)).scheduledCount += 1;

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
        taskRatePct: d.planTasks > 0 ? Math.round((d.doneTasks / d.planTasks) * 1000) / 10 : 0,
        ...quantities,
        qtyRatePct: completionRate(quantities.planQty, quantities.doneQty),
        activeDays: d.days.size,
        dailyCapacity: d.days.size > 0 && quantities.doneQty !== null ? Math.round(quantities.doneQty / d.days.size) : null,
        avgOee: d.oeeCount > 0 ? Math.round((d.oeeSum / d.oeeCount) * 10) / 10 : null,
        avgGreenRate: d.greenCount > 0 ? Math.round((d.greenSum / d.greenCount) * 10) / 10 : null,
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

  // Level-1 Workshop Performance Cards (strictly separated from level-2 lines)
  const workshopCards: WorkshopPerformanceCard[] = [...new Set(deptMatrixScoped.map(row => row.workshop))]
    .map(workshop => {
      const lines = deptMatrixScoped.filter(l => l.workshop === workshop);
      const mStat = workshopMachineStats.get(workshop) || {total: 0, online: 0, green: 0, red: 0};
      const planTasks = lines.reduce((s, l) => s + l.planTasks, 0);
      const doneTasks = lines.reduce((s, l) => s + l.doneTasks, 0);
      const shortageTasks = lines.reduce((s, l) => s + l.shortageTasks, 0);
      const quantities = sumQuantities(lines.flatMap(line => deptMap.get(line.departmentKey)?.quantities || []));
      const errorCount = lines.reduce((s, l) => s + l.errorCount, 0);
      const errorMinutes = lines.reduce((s, l) => s + l.errorMinutes, 0);
      const scheduledCount = lines.reduce((s, l) => s + l.scheduledCount, 0);
      const oeeLines = lines.filter(l => l.avgOee !== null);
      const greenLines = lines.filter(l => l.avgGreenRate !== null);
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
        avgOee: oeeLines.length ? Math.round((oeeLines.reduce((s, l) => s + (l.avgOee || 0), 0) / oeeLines.length) * 10) / 10 : null,
        avgGreenRate: greenLines.length ? Math.round((greenLines.reduce((s, l) => s + (l.avgGreenRate || 0), 0) / greenLines.length) * 10) / 10 : null,
        errorCount,
        errorMinutes,
        scheduledCount,
        lines,
      };
    })
    .sort((a, b) => b.shortageTasks - a.shortageTasks || b.machineCount - a.machineCount);

  // 2. Output Trend (strictly keeps quantity dimension & task dimension separated)
  const trendMap = new Map<string, {label: string; quantities: QuantityTotals[]; planTasks: number; doneTasks: number; shortageTasks: number}>();
  for (const r of complishScoped) {
    const d = mesDate(r.workDate);
    if (!d) continue;
    const key = opts.trendGranularity === 'day' ? d : opts.trendGranularity === 'week' ? isoWeekKey(d) : d.slice(0, 7);
    const label = opts.trendGranularity === 'day' ? d.slice(5) : key;
    const cur = trendMap.get(key) || {label, quantities: [], planTasks: 0, doneTasks: 0, shortageTasks: 0};
    if (mesText(r.dimension) === '任务维度') {
      cur.planTasks += mesNumber(r.taskCount) ?? 0;
      cur.doneTasks += mesNumber(r.completedTaskCount) ?? 0;
      cur.shortageTasks += mesNumber(r.unCompletedTaskCount) ?? 0;
    } else {
      cur.quantities.push(reportQuantity(r));
    }
    trendMap.set(key, cur);
  }
  const outputTrend: OutputTrendPoint[] = [...trendMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(opts.trendGranularity === 'day' ? -14 : -12)
    .map(([key, {label, quantities, planTasks, doneTasks, shortageTasks}]) => {
      const totals = sumQuantities(quantities);
      return {
        key,
        label,
        ...totals,
        ratePct: completionRate(totals.planQty, totals.doneQty),
        records: quantities.length || (planTasks > 0 ? 1 : 0),
        planTasks,
        doneTasks,
        shortageTasks,
        taskRatePct: completionRate(planTasks, doneTasks),
      };
    });

  // 3. Order-centric KPIs
  const producingOrders = ordersForCharts.filter(o => o.runState === 'producing');
  const waitingOrders = ordersForCharts.filter(o => o.runState === 'waiting');
  const doneOrders = ordersForCharts.filter(o => o.runState === 'done');
  const wipOrders = ordersForCharts.filter(o => o.runState !== 'done');
  const overdueOrders = ordersForCharts.filter(o => o.otdBucket === 'overdueWip');
  const soonOrders = ordersForCharts.filter(o => o.otdBucket === 'soonWip');
  const otdSample = ordersForCharts.filter(order => inTimeRange(order.deliveryDueDate, opts.timeRange, asOf)
    && (order.otdBucket === 'onTimeDone' || order.otdBucket === 'lateDone' || order.otdBucket === 'overdueWip'));
  const onTimeCount = otdSample.filter(order => order.otdBucket === 'onTimeDone').length;
  const otdRatePct = completionRate(otdSample.length, onTimeCount);

  const wipWorkorderQuantities = workordersScoped.filter(row => !mesFinished(row)).map(workorderQuantity);
  const wipQuantities = sumQuantities(wipWorkorderQuantities);
  const wipUnitBreakdown = groupQuantitiesByUnit(wipWorkorderQuantities);
  const knownCycleOrders = wipOrders.filter(o => o.createDate && o.createDate <= asOf);
  const avgCycleDays = knownCycleOrders.length
    ? Math.round((knownCycleOrders.reduce((s, o) => s + o.cycleDays, 0) / knownCycleOrders.length) * 10) / 10
    : 0;

  const qtyComplish = complishScoped.filter(r => mesText(r.dimension) !== '任务维度');
  const taskComplish = complishScoped.filter(r => mesText(r.dimension) === '任务维度');
  const deptQuantities = sumQuantities(qtyComplish.map(reportQuantity));
  const uniqueOutputDays = new Set(qtyComplish.map(r => mesDate(r.workDate)).filter(Boolean)).size;
  const uniqueTaskDays = new Set(taskComplish.map(r => mesDate(r.workDate)).filter(Boolean)).size;
  const deptPlanTasks = taskComplish.reduce((s, r) => s + (mesNumber(r.taskCount) ?? 0), 0);
  const deptDoneTasks = taskComplish.reduce((s, r) => s + (mesNumber(r.completedTaskCount) ?? 0), 0);
  const deptShortageTasks = taskComplish.reduce((s, r) => s + (mesNumber(r.unCompletedTaskCount) ?? 0), 0);
  const avgDailyTasks = uniqueTaskDays > 0 ? Math.round((deptDoneTasks / uniqueTaskDays) * 10) / 10 : null;
  const avgDailyOutput = uniqueOutputDays > 0 && deptQuantities.doneQty !== null ? Math.round(deptQuantities.doneQty / uniqueOutputDays) : null;

  const validOee = oeeScoped.map(r => mesNumber(r.oeeRate)).filter((n): n is number => n !== null);
  const validGreen = oeeScoped.map(r => mesNumber(r.greenRate)).filter((n): n is number => n !== null);
  const avgOee = validOee.length ? Math.round((validOee.reduce((s, n) => s + Math.min(n, 100), 0) / validOee.length) * 10) / 10 : null;
  const avgGreenRate = validGreen.length ? Math.round((validGreen.reduce((s, n) => s + Math.min(n, 100), 0) / validGreen.length) * 10) / 10 : null;
  const totalErrorMinutes = Math.round(errorScoped.reduce((s, r) => s + (mesNumber(r.duration) ?? 0), 0));

  // 4. Order-level OTD & Cycle
  const otdBuckets = ([
    {key: 'onTimeDone', label: '按期完工', color: 'var(--pmc-chart-safe)', count: ordersForCharts.filter(o => o.otdBucket === 'onTimeDone').length},
    {key: 'lateDone', label: '逾期完工', color: 'var(--pmc-chart-late)', count: ordersForCharts.filter(o => o.otdBucket === 'lateDone').length},
    {key: 'unknownDone', label: 'MES 未提供完工时间', color: 'var(--pmc-chart-muted)', count: ordersForCharts.filter(o => o.otdBucket === 'unknownDone').length},
    {key: 'normalWip', label: '正常在制', color: 'var(--pmc-chart-main)', count: ordersForCharts.filter(o => o.otdBucket === 'normalWip').length},
    {key: 'soonWip', label: '7天内到期', color: 'var(--pmc-chart-warn)', count: soonOrders.length},
    {key: 'overdueWip', label: '已逾期', color: 'var(--pmc-chart-late)', count: overdueOrders.length},
    {key: 'noDueDate', label: '交期未提供', color: 'var(--pmc-chart-muted)', count: ordersForCharts.filter(o => o.otdBucket === 'noDueDate').length},
  ] satisfies {key: MesOtdBucket; label: string; color: string; count: number}[]).filter(b => b.count > 0);

  const cycleBuckets = [
    {label: '0~7天（快流）', count: knownCycleOrders.filter(o => o.cycleDays <= 7).length, tone: 'ok'},
    {label: '8~15天（正常）', count: knownCycleOrders.filter(o => o.cycleDays >= 8 && o.cycleDays <= 15).length, tone: 'ok'},
    {label: '16~30天（偏长）', count: knownCycleOrders.filter(o => o.cycleDays >= 16 && o.cycleDays <= 30).length, tone: 'warn'},
    {label: '30天以上（滞留）', count: knownCycleOrders.filter(o => o.cycleDays > 30).length, tone: 'late'},
  ];

  // 5. Efficiency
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

  const oeeLineMap = new Map<string, {dept: string; n: number; oee: number; g: number; y: number; r: number; c: number}>();
  for (const row of oeeScoped) {
    const ref = departmentForRow(row);
    const cur = oeeLineMap.get(ref.key) || {dept: departmentLabel(ref), n: 0, oee: 0, g: 0, y: 0, r: 0, c: 0};
    cur.n += 1;
    cur.oee += Math.min(100, mesNumber(row.oeeRate) ?? 0);
    cur.g += Math.min(100, mesNumber(row.greenRate) ?? 0);
    cur.y += Math.min(100, mesNumber(row.yellowRate) ?? 0);
    cur.r += Math.min(100, mesNumber(row.redRate) ?? 0);
    cur.c += Math.min(100, mesNumber(row.closeRate) ?? 0);
    oeeLineMap.set(ref.key, cur);
  }
  const oeeDeptBars = [...oeeLineMap.values()]
    .map(v => {
      const g = Math.round((v.g / v.n) * 10) / 10;
      const y = Math.round((v.y / v.n) * 10) / 10;
      const r = Math.round((v.r / v.n) * 10) / 10;
      const c = Math.round((v.c / v.n) * 10) / 10;
      const sum = g + y + r + c || 100;
      return {
        dept: v.dept,
        samples: v.n,
        oee: Math.round((v.oee / v.n) * 10) / 10,
        greenPct: Math.round((g / sum) * 1000) / 10,
        yellowPct: Math.round((y / sum) * 1000) / 10,
        redPct: Math.round((r / sum) * 1000) / 10,
        closePct: Math.round((c / sum) * 1000) / 10,
        rawGreen: g,
      };
    })
    .sort((a, b) => b.oee - a.oee || b.samples - a.samples);

  // 6. Bottlenecks
  const procRankMap = new Map<string, {label: string; total: number; late: number}>();
  for (const p of proceduresScoped) {
    const pending = mesNumber(p.pendingQty) ?? 0;
    const plan = mesNumber(p.planQty) ?? 0;
    const done = mesNumber(p.completedQty) ?? 0;
    if (Math.max(0, plan - done) <= 0) continue;
    const label = mesText(p.procedureName) || '未标注工序';
    const cur = procRankMap.get(label) || {label, total: 0, late: 0};
    cur.total += 1;
    if (pending > 0) cur.late += 1;
    procRankMap.set(label, cur);
  }
  const procedureRank = [...procRankMap.values()].sort((a, b) => b.total - a.total).slice(0, 8);

  const custRankMap = new Map<string, {label: string; total: number; late: number; orders: number}>();
  for (const o of wipOrders) {
    const label = o.customerNo;
    const cur = custRankMap.get(label) || {label, total: 0, late: 0, orders: 0};
    cur.total += 1;
    cur.orders += 1;
    if (o.otdBucket === 'overdueWip') cur.late += 1;
    custRankMap.set(label, cur);
  }
  const customerShortageRank = [...custRankMap.values()].sort((a, b) => b.total - a.total).slice(0, 8);

  // Keep current demand even when its due period falls outside the historical selection.
  const planMap = new Map<
    string,
    {key: string; orders: Set<string>; quantities: QuantityTotals[]; scheduleCount: number; overdue: Set<string>; depts: Set<string>}
  >();
  const periodKey = (day: string) => {
    if (!day) return '未定交期';
    if (opts.planGranularity === 'day') return day;
    return opts.planGranularity === 'week' ? isoWeekKey(day) : day.slice(0, 7);
  };
  const ensurePlan = (day: string) => {
    const key = periodKey(day);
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
    if (mesFinished(wo) && !inTimeRange(wo.dueDate, opts.timeRange, asOf)) continue;
    const period = ensurePlan(wo.dueDate);
    period.orders.add(wo.groupKey);
    period.quantities.push(workorderQuantity(wo));
    if (wo.otdBucket === 'overdueWip') period.overdue.add(wo.groupKey);
    for (const schedule of schedsByWo.get(mesText(wo.workorderNo)) || []) addPlanDepartment(period, departmentForRow(schedule));
  }
  for (const schedule of schedulesScoped) {
    const day = mesDate(schedule.workDate);
    if (!day || (day <= reportAsOf && !inTimeRange(day, opts.timeRange, reportAsOf))) continue;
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
      // Historical report throughput can include multiple operations per unit of output.
      // A like-for-like capacity plan needs the resource calendar and standard work times.
      capacityRef: null,
      loadPct: null,
    }));

  // 8. Order-level Kit Readiness & Process Matching
  const totalO = ordersForCharts.length || 1;
  const confirmedCount = ordersForCharts.filter(o => o.isConfirmed).length;
  const routeReadyCount = ordersForCharts.filter(o => o.hasRoute).length;
  const shortageAlertCount = ordersForCharts.filter(o => o.hasShortageAlert).length;
  const arrangedOrderCount = ordersForCharts.filter(o => o.workorders.every(wo => scheduledWorkorders.has(mesText(wo.workorderNo)))).length;

  const launchKitMetrics = [
    {key: 'confirmed', label: '订单已确认投产率', ready: confirmedCount, missing: ordersForCharts.length - confirmedCount, pct: Math.round((confirmedCount / totalO) * 100)},
    {key: 'material', label: 'MES 未提供齐套结论', ready: 0, missing: shortageAlertCount, unknown: ordersForCharts.length - shortageAlertCount, pct: null},
    {key: 'route', label: '已提供工艺路线订单率', ready: routeReadyCount, missing: ordersForCharts.length - routeReadyCount, pct: Math.round((routeReadyCount / totalO) * 100)},
    {key: 'arranged', label: '有排产记录的订单率', ready: arrangedOrderCount, missing: ordersForCharts.length - arrangedOrderCount, pct: Math.round((arrangedOrderCount / totalO) * 100)},
  ];

  const matchingCounts = {
    done: doneOrders.length,
    normal: ordersForCharts.filter(o => o.matchingState === 'normal').length,
    pendingSchedule: ordersForCharts.filter(o => o.matchingState === 'pending_schedule').length,
    lagging: ordersForCharts.filter(o => o.matchingState === 'lagging').length,
    unknown: ordersForCharts.filter(o => o.matchingState === 'unknown').length,
  };
  const processKitMetrics = [
    {key: 'done', label: '已完工订单', ready: matchingCounts.done, missing: ordersForCharts.length - matchingCounts.done, pct: Math.round((matchingCounts.done / totalO) * 100)},
    {key: 'normal', label: '已见工序进展订单', ready: matchingCounts.normal, missing: ordersForCharts.length - matchingCounts.normal, pct: Math.round((matchingCounts.normal / totalO) * 100)},
    {key: 'pending', label: '待排产下发订单', ready: matchingCounts.pendingSchedule, missing: 0, pct: Math.round((matchingCounts.pendingSchedule / totalO) * 100)},
    {key: 'lagging', label: '工序滞后订单', ready: matchingCounts.lagging, missing: 0, pct: Math.round((matchingCounts.lagging / totalO) * 100)},
    {key: 'unknown', label: '未取得工序进度', ready: matchingCounts.unknown, missing: 0, pct: Math.round((matchingCounts.unknown / totalO) * 100)},
  ];

  const pipelineSteps = [
    {key: 'total', step: '01', label: '订单下达', count: ordersForCharts.length, pct: ordersForCharts.length ? 100 : 0, sub: `含 ${workordersScoped.length} 张子工单`, tone: 'brand' as const},
    {key: 'confirmed', step: '02', label: '确认投产', count: confirmedCount, pct: Math.round((confirmedCount / totalO) * 100), sub: `待投产 ${waitingOrders.length} 订单`, tone: (confirmedCount / totalO >= 0.7 ? 'ok' : 'warn') as 'ok' | 'warn'},
    {key: 'producing', step: '03', label: '正在生产', count: producingOrders.length, pct: Math.round((producingOrders.length / totalO) * 100), sub: `已提供工艺 ${routeReadyCount} 订单`, tone: 'brand' as const},
    {key: 'arranged', step: '04', label: '排产协同', count: arrangedOrderCount, pct: Math.round((arrangedOrderCount / totalO) * 100), sub: `滞后预警 ${matchingCounts.lagging} 订单`, tone: (matchingCounts.lagging > 0 ? 'late' : 'ok') as 'ok' | 'late'},
    {key: 'done', step: '05', label: '已完工', count: doneOrders.length, pct: Math.round((doneOrders.length / totalO) * 100), sub: `逾期在制 ${overdueOrders.length} 订单`, tone: (overdueOrders.length > 0 ? 'warn' : 'ok') as 'ok' | 'warn'},
  ];

  const alertOrderGroups = wipOrders.filter(o => o.tier !== 'normal');

  const approvedReportRows = reportsScoped.filter(row => mesText(row.approveStatus) === '1'
    || (!mesText(row.approveStatus) && mesText(row.approvalLabel) === '审批完成'));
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
    approvalPct: completionRate(reportsScoped.length, approvedReportRows.length),
    byUnit: reportByUnit,
    byProcedure: reportByProcedure.slice(0, 6),
  };

  const materialState = data.sourceStatus?.materialUses?.state;
  const materialAvailable = materialState === 'current' || materialState === 'stale';
  const materialUsesScoped = materialAvailable ? (data.materialUses || []).filter(row =>
    inTimeRange(mesDate(row.useTime), opts.timeRange, reportAsOf) && matchesDept(departmentForRow(row)),
  ) : [];
  const fedWorkorderNos = new Set<string>();
  const matCountMap = new Map<string, {code: string; name: string; unit: string; qty: number | null; count: number}>();
  for (const row of materialUsesScoped) {
    const wo = mesText(row.workorderNo);
    if (wo) fedWorkorderNos.add(wo);
    const code = mesText(row.useMaterial) || mesText(row.useMaterialName) || '未标注物料';
    const current = matCountMap.get(code);
    const name = current?.name || mesText(row.useMaterialName) || code;
    const unit = mesText(row.unit);
    const commonUnit = unit && (!current || unit.toUpperCase() === current.unit.toUpperCase());
    const qty = commonUnit ? sumKnown([current ? current.qty : 0, mesNumber(row.useQty)]) : null;
    matCountMap.set(code, {code, name, unit: commonUnit ? current?.unit || unit : '', qty, count: (current?.count || 0) + 1});
  }
  const fedOrdersCount = ordersForCharts.filter(o => o.workorders.some(w => fedWorkorderNos.has(mesText(w.workorderNo)))).length;
  const materialFeeding = {
    totalRecords: materialUsesScoped.length,
    coveredWorkorders: fedWorkorderNos.size,
    coveredOrders: fedOrdersCount,
    orderCoveragePct: materialAvailable ? completionRate(ordersForCharts.length, fedOrdersCount) : null,
    materialTypes: matCountMap.size,
    topMaterials: [...matCountMap.values()].sort((a, b) => b.count - a.count).slice(0, 6),
  };

  return {
    asOf,
    reportAsOf,
    coverage,
    departments,
    allWorkorders,
    workordersScoped,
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
      totalOrders: ordersForCharts.length,
      totalWorkorders: workordersScoped.length,
      producingCount: producingOrders.length,
      waitingCount: waitingOrders.length,
      wipOrderCount: wipOrders.length,
      wipPlanQty: wipQuantities.planQty,
      wipShortageQty: wipQuantities.shortageQty,
      wipUnit: wipQuantities.unit,
      wipUnitBreakdown,
      otdRatePct,
      otdSampleCount: otdSample.length,
      overdueOrderCount: overdueOrders.length,
      soonOrderCount: soonOrders.length,
      avgCycleDays,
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
    materialUsesScoped,
    reportQuality,
    materialFeeding,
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
