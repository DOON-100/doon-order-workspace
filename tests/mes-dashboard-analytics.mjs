import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({
  entryPoints: ['lib/mes-dashboard-analytics.ts'],
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const {buildMesAnalytics} = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

const options = {dept: '', timeRange: '30d', trendGranularity: 'day', planGranularity: 'day'};
const snapshot = {
  lastSuccessAt: '2026-12-06T16:30:00Z', windowStart: '2026-12-07 00:00:00',
  workorders: [], procedures: [], schedules: [], reports: [], machines: [],
};
const workorder = (workorderNo, fields = {}) => ({
  woid: workorderNo, workorderNo, customerNo: 'SYN-A', status: 3,
  unit: 'PCS', planQty: 100, completedQty: 0, ...fields,
});
const analyze = (data, overrides = {}) => buildMesAnalytics({...snapshot, ...data}, {...options, ...overrides});

const orders = analyze({workorders: [
  workorder('SYN-ROW-01', {orderNumber: 'O-1', unit: '副'}),
  workorder('SYN-ROW-02', {orderNumber: 'O-1', customerNo: 'syn-a '}),
  workorder('SYN-ROW-03', {orderNumber: 'O-1', customerNo: 'SYN-B'}),
  workorder('SYN-ROW-04', {completedQty: null}),
  workorder('SYN-ROW-05'),
]});
assert.equal(orders.allOrderGroups.length, 4);
const sameCustomer = orders.allOrderGroups.find(order => order.workorderCount === 2);
assert.equal(sameCustomer.orderNo, 'O-1');
assert.equal(sameCustomer.planQty, null);
assert.equal(sameCustomer.doneQty, null);
assert.equal(sameCustomer.qtyPct, null);
assert.equal(orders.kpis.wipPlanQty, null);
assert.equal(orders.allOrderGroups.find(order => order.orderNo === 'SYN-ROW-04').doneQty, null);
assert.equal(orders.allOrderGroups.find(order => order.orderNo === 'SYN-ROW-05').qtyPct, 0);
assert.equal(new Set(orders.allOrderGroups.map(order => order.groupKey)).size, 4);
console.log('PASS MES analytics: customer-qualified order keys, explicit identity, unknown quantities and mixed units.');

const outcomes = analyze({
  complishReports: [{workDate: '2026-12-04'}],
  workorders: [
    workorder('SYN-ONTIME', {status: 9, endTime: '2026-12-05', actualCompleteTime: '2026-12-04'}),
    workorder('SYN-LATE', {status: 9, endTime: '2026-12-01', actualCompleteTime: '2026-12-02'}),
    workorder('SYN-UNKNOWN', {status: 9}),
    workorder('SYN-PAST', {endTime: '2026-12-05'}),
    workorder('SYN-FUTURE', {endTime: '2026-12-28'}),
    workorder('SYN-FUTURE-EVIDENCE', {status: 9, endTime: '2026-12-05', actualCompleteTime: '2026-12-25'}),
    workorder('SYN-PART-01', {orderNumber: 'SYN-PART', status: 9, endTime: '2026-12-02', actualCompleteTime: '2026-12-01'}),
    workorder('SYN-PART-02', {orderNumber: 'SYN-PART', endTime: '2026-12-28'}),
  ],
});
assert.equal(outcomes.asOf, '2026-12-07');
assert.equal(outcomes.kpis.otdSampleCount, 4);
assert.equal(outcomes.kpis.unknownOtdCount, 2);
assert.equal(outcomes.kpis.otdRatePct, null);
const bucket = no => outcomes.allOrderGroups.find(order => order.orderNo === no).otdBucket;
assert.equal(bucket('SYN-LATE'), 'lateDone');
assert.equal(bucket('SYN-PAST'), 'overdueWip');
assert.equal(bucket('SYN-FUTURE-EVIDENCE'), 'unknownDone');
assert.equal(bucket('SYN-PART'), 'normalWip');
assert.equal(analyze({workorders: [workorder('SYN-ONLY', {status: 9})]}).kpis.otdRatePct, null);
console.log('PASS MES analytics: Shanghai core basis, dated OTD sample and outstanding child deadlines.');

const originalShape = analyze({workorders: [
  workorder('SYN-RAW-1', {orderNumber: null, salesorderNo: null, completedQty: null,
    actualCompleteTime: null, startTime: '2025-01-01', createTime: '2026-12-01', endTime: '2026-12-03'}),
  workorder('SYN-RAW-2', {orderNumber: null, salesorderNo: null, completedQty: null,
    status: 9, actualCompleteTime: null, createTime: '2026-12-01', endTime: '2026-12-03'}),
]});
assert.equal(originalShape.workordersScoped.length, 2);
assert.equal(originalShape.allOrderGroups.length, 2);
assert.equal(originalShape.kpis.totalWorkorders, 2);
assert.equal(originalShape.kpis.totalOrders, 2);
assert.equal(originalShape.kpis.unidentifiedOrderCount, 2);
assert.equal(originalShape.kpis.wipOrderCount, 1);
assert.equal(originalShape.kpis.wipWorkorderCount, 1);
assert.equal(originalShape.kpis.wipShortageQty, null);
assert.equal(originalShape.kpis.wipUnitBreakdown[0].shortageQty, null);
assert.equal(originalShape.kpis.avgCycleDays, 6);
assert.equal(originalShape.cycleBuckets[0].count, 1);
assert.equal(originalShape.otdBuckets.reduce((sum, b) => sum + b.count, 0), 2);
assert.equal(originalShape.kpis.otdRatePct, null);
assert.equal(originalShape.allOrderGroups.find(o => o.orderNo === 'SYN-RAW-1').runState, 'waiting');
assert.equal(originalShape.allOrderGroups.find(o => o.orderNo === 'SYN-RAW-1').cycleDays, 6);
assert.equal(originalShape.allOrderGroups.find(o => o.orderNo === 'SYN-RAW-2').cycleDays, null);
const linkedReferences = analyze({workorders: [
  workorder('SYN-REF-1', {remark: 'SYN-CUSTOMER-ORDER', planFollowWordNo: 'SYN-FOLLOW-1'}),
  workorder('SYN-REF-2', {remark: 'SYN-CUSTOMER-ORDER', planFollowWordNo: 'SYN-FOLLOW-2'}),
  workorder('SYN-REF-3', {remark: null, planFollowWordNo: 'SYN-CUSTOMER-ORDER'}),
  workorder('SYN-REF-4', {customerNo: 'SYN-B', remark: 'SYN-CUSTOMER-ORDER'}),
]});
assert.equal(linkedReferences.kpis.totalOrders, 3);
assert.equal(linkedReferences.kpis.totalWorkorders, 4);
assert.equal(linkedReferences.kpis.knownCustomerOrderCount, 2);
assert.equal(linkedReferences.kpis.customerOrderLinkedWorkorderCount, 3);
assert.equal(linkedReferences.kpis.customerOrderUnlinkedWorkorderCount, 1);
assert.equal(linkedReferences.kpis.salesOrderCount, null);
assert.equal(linkedReferences.allWorkorders[0].customerOrderNo, 'SYN-CUSTOMER-ORDER');
assert.equal(linkedReferences.allWorkorders[0].customerOrderNoSource, 'remark');
assert.equal(linkedReferences.allWorkorders[0].remark, 'SYN-CUSTOMER-ORDER');
assert.equal(linkedReferences.allWorkorders[2].customerOrderNo, '');
const completeReferences = analyze({workorders: [
  workorder('SYN-REF-1', {remark: 'SYN-CUSTOMER-ORDER'}),
  workorder('SYN-REF-2', {remark: 'SYN-CUSTOMER-ORDER'}),
]});
assert.equal(completeReferences.kpis.salesOrderCount, 1);
const codedOrder = (number, fields = {}) => workorder(number, {customerNo: 'C01', ...fields});
const encodedOrders = analyze({workorders: [
  codedOrder('2026-C01-001-01-1', {remark: 'EXTERNAL-CUSTOMER-REF', planFollowWordNo: 'SYN-PLAN-A'}),
  codedOrder('2026-C01-001-01-53', {planFollowWordNo: 'SYN-PLAN-B'}),
  codedOrder('-9', {remark: '2026-C01-001-01'}),
  codedOrder('2026-C01-YB-002-01-1'),
  codedOrder('2026-C01-003复色3-1'),
  codedOrder('SYN-TRAINING', {customerNo: ''}),
  codedOrder('2026-C02-001-01-1'),
]});
assert.equal(encodedOrders.kpis.totalWorkorders, 7);
assert.equal(encodedOrders.kpis.totalOrders, 5);
assert.equal(encodedOrders.allOrderGroups.find(o => o.orderNo === '2026-C01-001-01').workorderCount, 3);
assert.equal(encodedOrders.allWorkorders[0].productionOrderNoSource, 'encodedWorkorder');
assert.equal(encodedOrders.allWorkorders[0].customerOrderNo, 'EXTERNAL-CUSTOMER-REF');
assert.equal(encodedOrders.allWorkorders[2].productionOrderNoSource, 'remark');
assert.equal(encodedOrders.allWorkorders.at(-1).productionOrderNoSource, 'workorder');
assert(encodedOrders.allOrderGroups.some(o => o.orderNo === '2026-C01-YB-002-01'));
assert(encodedOrders.allOrderGroups.some(o => o.orderNo === '2026-C01-003复色3'));
assert.equal(analyze({workorders: [codedOrder('2026-C01-001-01-1', {orderNumber: 'EXPLICIT-ORDER'})]}).allOrderGroups[0].orderNo, 'EXPLICIT-ORDER');
const explicitOrder = (no, fields = {}) => workorder(no, {orderNumber: no, ...fields});
const completedOtd = analyze({workorders: [
  explicitOrder('SYN-OTD-ON', {status: 9, endTime: '2026-12-03', actualCompleteTime: '2026-12-03'}),
  explicitOrder('SYN-OTD-LATE', {status: 9, endTime: '2026-12-03', actualCompleteTime: '2026-12-04'}),
  explicitOrder('SYN-OTD-WIP', {endTime: '2026-12-03'}),
  explicitOrder('SYN-OTD-OLD', {status: 9, endTime: '2026-10-01', actualCompleteTime: '2026-10-01'}),
]});
assert.equal(completedOtd.kpis.otdRatePct, 50);
assert.equal(completedOtd.kpis.otdSampleCount, 2);
assert.equal(completedOtd.kpis.overdueOrderCount, 1);
assert.equal(completedOtd.otdBuckets.reduce((n, b) => n + b.count, 0), 3);
assert.equal(analyze({workorders: [explicitOrder('SYN-OTD-NONE', {endTime: '2026-12-03'})]}).kpis.otdRatePct, null);
assert.equal(analyze({workorders: [explicitOrder('SYN-OTD-ZERO', {status: 9, endTime: '2026-12-03', actualCompleteTime: '2026-12-04'})]}).kpis.otdRatePct, 0);
const quantities = analyze({workorders: [
  explicitOrder('SYN-QTY-ZERO', {completedQty: 0}),
  explicitOrder('SYN-QTY-UNKNOWN', {completedQty: null}),
]});
assert.equal(quantities.allOrderGroups.find(o => o.orderNo === 'SYN-QTY-ZERO').shortageQty, 100);
assert.equal(quantities.allOrderGroups.find(o => o.orderNo === 'SYN-QTY-UNKNOWN').shortageQty, null);
assert.equal(quantities.kpis.wipShortageQty, null);
const age = analyze({workorders: [
  explicitOrder('SYN-AGE-CHILD-1', {orderNumber: 'SYN-AGE', status: 9, createTime: '2026-11-01', actualCompleteTime: '2026-11-02'}),
  explicitOrder('SYN-AGE-CHILD-2', {orderNumber: 'SYN-AGE', createTime: '2026-12-01'}),
]});
assert.equal(age.kpis.totalOrders, 1);
assert.equal(age.kpis.totalWorkorders, 2);
assert.equal(age.kpis.avgCycleDays, 36);
for (const date of [null, 'invalid', '2026-12-08']) {
  const invalidAge = analyze({workorders: [explicitOrder('SYN-AGE-MISSING', {createTime: date})]});
  assert.equal(invalidAge.allOrderGroups[0].cycleDays, null);
  assert.equal(invalidAge.kpis.avgCycleDays, null);
  assert(invalidAge.cycleBuckets.every(b => b.count === null));
}
assert.equal(analyze({}).kpis.avgCycleDays, null);
assert.equal(analyze({workorders: [explicitOrder('SYN-AGE-ZERO', {createTime: '2026-12-07'})]}).kpis.avgCycleDays, 0);
assert.equal(analyze({workorders: [explicitOrder('SYN-AGE-VALID', {createTime: '2026-12-01'}), explicitOrder('SYN-AGE-UNKNOWN')]}).kpis.avgCycleDays, null);
const confirmedOnly = analyze({workorders: [explicitOrder('SYN-CONFIRMED')], procedures: [
  {workorderNo: 'SYN-CONFIRMED', procedureNo: 'P1', planQty: 100, arrangedQty: 100, completedQty: null},
]});
assert.equal(confirmedOnly.kpis.producingCount, 0);
const produced = analyze({workorders: [explicitOrder('SYN-PRODUCED')], procedures: [
  {workorderNo: 'SYN-PRODUCED', procedureNo: 'P1', planQty: 100, completedQty: 1},
]});
assert.equal(produced.kpis.producingCount, 1);
const dueCohort = analyze({workorders: [
  explicitOrder('SYN-DUE-EARLY', {orderNumber: 'SYN-DUE-GROUP', endTime: '2026-11-01'}),
  explicitOrder('SYN-DUE-LATER', {orderNumber: 'SYN-DUE-GROUP', endTime: '2026-12-28'}),
]});
assert.equal(dueCohort.allOrderGroups[0].deliveryDueDate, '2026-11-01');
assert.deepEqual(dueCohort.otdBuckets.map(b => [b.key, b.count]), [['overdueWip', 1]]);
const fullyDoneAge = analyze({workorders: [
  explicitOrder('SYN-DONE-AGE-1', {orderNumber: 'SYN-DONE-AGE', status: 9, createTime: '2026-11-01', actualCompleteTime: '2026-11-02'}),
  explicitOrder('SYN-DONE-AGE-2', {orderNumber: 'SYN-DONE-AGE', status: 9, createTime: '2026-12-01', actualCompleteTime: '2026-12-06'}),
]});
assert.equal(fullyDoneAge.allOrderGroups[0].cycleDays, 35);
assert.equal(fullyDoneAge.kpis.avgCycleDays, null);
console.log('PASS MES metrics: unknown source fields stay null; completed OTD, explicit order identity, confirmed status and complete WIP age.');

const source = {
  workorders: [workorder('SYN-SHOP-A', {orderNumber: 'SYN-SHOP-ORDER'}), workorder('SYN-SHOP-B', {orderNumber: 'SYN-SHOP-ORDER'})],
  machines: [
    {machineNo: 'SYN-M-A', departmentName: 'SYN-Shop A / Common Line'},
    {machineNo: 'SYN-M-B', departmentName: 'SYN-Shop B / Common Line'},
    {machineNo: 'SYN-M-C', departmentName: 'SYN-Shop C / Line C'},
  ],
  schedules: [{workorderNo: 'SYN-SHOP-A', departmentName: 'SYN-Shop A / Common Line'}, {workorderNo: 'SYN-SHOP-B', machineNo: 'SYN-M-B', departmentName: 'Common Line'}],
  complishReports: [
    {departmentName: 'SYN-Shop A / Common Line', workDate: '2026-12-07', taskQty: 10, completedTaskQty: 10, unit: 'PCS'},
    {departmentName: 'SYN-Shop B / Common Line', workDate: '2026-12-07', taskQty: 20, completedTaskQty: 20, unit: '副'},
  ],
};
const hierarchy = analyze(source);
const aLine = hierarchy.deptMatrix.find(row => row.workshop === 'SYN-Shop A');
const bLine = hierarchy.deptMatrix.find(row => row.workshop === 'SYN-Shop B');
assert.notEqual(aLine.departmentKey, bLine.departmentKey);
assert.equal(aLine.doneQty, 10);
assert.equal(bLine.doneQty, 20);
assert.equal(hierarchy.kpis.totalDeptDoneQty, null);
assert.equal(analyze(source, {dept: 'SYN-Shop C'}).ordersForCharts.length, 0);
const selectedLine = analyze(source, {dept: bLine.departmentKey});
assert.equal(selectedLine.kpis.totalWorkorders, 1);
assert.equal(selectedLine.kpis.totalDeptDoneQty, 20);
assert.deepEqual(selectedLine.workordersScoped.map(row => row.workorderNo), ['SYN-SHOP-B']);
assert.equal(selectedLine.workshopCards.length, 1);
console.log('PASS MES analytics: department and line selection preserve full hierarchy and apply before aggregation.');

const history = Array.from({length: 20}, (_, index) => {
  const month = new Date(Date.UTC(2023, index, 1)).toISOString().slice(0, 10);
  return workorder(`SYN-HISTORY-${index}`, {status: 9, endTime: month, actualCompleteTime: month});
});
const plan = analyze({workorders: [...history, workorder('SYN-JAN', {endTime: '2027-01-04'})]}, {timeRange: 'all', planGranularity: 'week'});
assert.equal(plan.planRows.length, 21);
assert.equal(plan.planRows.at(-1).key, '2027-W01');
assert.equal(plan.planRows.at(-1).loadPct, null);
const historicalReports = analyze({
  windowStart: '2026-10-01 00:00:00',
  complishReports: [{workDate: '2026-10-01', completedTaskQty: 10, unit: 'PCS'}],
}, {trendGranularity: 'week'});
assert.equal(historicalReports.reportAsOf, '2026-10-01');
assert.equal(historicalReports.outputTrend[0].doneQty, 10);
assert.equal(orders.launchKitMetrics.find(row => row.key === 'material').ready, 0);
assert.equal(orders.launchKitMetrics.find(row => row.key === 'material').unknown, 4);
assert.equal(orders.launchKitMetrics.find(row => row.key === 'material').pct, null);
console.log('PASS MES analytics: current plan periods, ISO weeks, historical report dates and unknown material readiness.');

const sourceStatus = (state, windowStart, windowEnd) => ({state, windowStart, windowEnd});
const datedData = {
  windowEnd: '2026-12-08 00:00:00',
  workorders: [workorder('SYN-DATED', {createTime: '2025-01-06', endTime: '2000-01-01'})],
  schedules: [{workDate: '2027-01-01', estimatedStartTime: '2001-01-01'}],
  complishReports: [{workDate: '2026-06-10'}, {workDate: '2026-06-11'}, {workDate: '2026-12-07'}],
  andonReports: [{createDate: '2020-01-01'}],
  sourceStatus: {
    reports: sourceStatus('current', '2026-06-01', '2026-12-07'),
    complish: sourceStatus('current', '2026-06-11', '2026-12-07'),
    oee: sourceStatus('stale', '2026-06-11', '2026-12-07'),
    andon: sourceStatus('restricted', '2020-01-01', '2026-12-07'),
  },
};
const halfYear = analyze(datedData, {timeRange: '180d'});
const coverageOf = (result, source) => result.coverage.reports.find(row => row.source === source);
assert.deepEqual(halfYear.coverage.reportWindow, {start: '2026-12-07', end: '2026-12-07'});
assert.deepEqual(coverageOf(halfYear, 'reports'), {
  source: 'reports', state: 'current', windowStart: '2026-06-01', windowEnd: '2026-12-07', limited: false,
});
assert.equal(halfYear.coverage.earliestDay, '2025-01-06');
assert.equal(halfYear.coverage.requestedStart, '2026-06-11');
assert.equal(halfYear.coverage.requestedEnd, '2026-12-07');
assert.deepEqual(halfYear.complishScoped.map(row => row.workDate), ['2026-06-11', '2026-12-07']);
assert.equal(coverageOf(halfYear, 'complish').limited, false);
assert.equal(coverageOf(halfYear, 'oee').limited, true);
assert.deepEqual(coverageOf(halfYear, 'errors'), {source: 'errors', state: 'unavailable', windowStart: '', windowEnd: '', limited: true});
assert.deepEqual(coverageOf(halfYear, 'andon'), {source: 'andon', state: 'restricted', windowStart: '', windowEnd: '', limited: true});
const allTime = analyze(datedData, {timeRange: 'all'});
assert.equal(allTime.coverage.requestedStart, '');
assert.equal(coverageOf(allTime, 'complish').limited, true);

const historicalWindow = analyze({
  windowStart: '2026-10-01 00:00:00', windowEnd: '2026-10-02 00:00:00',
  sourceStatus: {
    complish: sourceStatus('current', '2026-09-02', '2026-10-01'),
    oee: sourceStatus('current', '2026-09-01', '2026-09-30'),
    errors: sourceStatus('current', '', '2026-10-01'),
  },
});
assert.equal(historicalWindow.coverage.requestedStart, '2026-09-02');
assert.equal(historicalWindow.coverage.requestedEnd, '2026-10-01');
assert.equal(historicalWindow.coverage.earliestDay, '');
assert.equal(coverageOf(historicalWindow, 'complish').limited, false);
assert.equal(coverageOf(historicalWindow, 'oee').limited, true);
assert.equal(coverageOf(historicalWindow, 'errors').limited, true);
console.log('PASS MES analytics: authorized oldest record, finite coverage, stale/missing/restricted sources and historical range boundaries.');

const report = (unit, fields = {}) => ({
  workorderNo: 'SYN-SHOP-A', unit, procedureName: 'SYN-PROC', approveStatus: '1', endTime: '2026-12-06 12:00:00',
  goodQty: 7, badQtyManufacturing: 1, badQtyIncoming: 0, ...fields,
});
const quality = analyze({reports: [
  report('PCS'),
  report('BOX', {goodQty: 3}),
  report('pcs', {approveStatus: '0', approvalLabel: '审批完成', goodQty: 90}),
  report('KG'),
  report('kg', {goodQty: null}),
  report(null, {approveStatus: null, approvalLabel: '审批完成'}),
]}).reportQuality;
assert.equal(quality.totalRecords, 6);
assert.equal(quality.approvedCount, 5);
assert.equal(quality.approvalPct, 83.3);
const incompleteApprovals = analyze({reports: [
  report('PCS'),
  report('PCS', {approveStatus: '0', approvalLabel: '审批中'}),
  report('PCS', {approveStatus: null, approvalLabel: '未提供', goodQty: 80}),
]}).reportQuality;
assert.equal(incompleteApprovals.totalRecords, 3);
assert.equal(incompleteApprovals.approvedCount, 1);
assert.equal(incompleteApprovals.pendingCount, 1);
assert.equal(incompleteApprovals.unknownCount, 1);
assert.equal(incompleteApprovals.approvalPct, null);
const reportDates = {reports: [
  report('PCS', {endTime: '2026-11-07 23:59:59'}),
  report('PCS', {endTime: '2026-11-08 00:00:00'}),
  report('PCS', {endTime: '2026-12-07 13:00:00', approveStatus: '0'}),
  report('PCS', {endTime: '2026-12-08 00:00:00'}),
]};
assert.equal(analyze(reportDates).reportQuality.totalRecords, 2);
assert.equal(analyze(reportDates).reportQuality.pendingCount, 1);
assert.equal(analyze(reportDates, {timeRange: 'all'}).reportQuality.totalRecords, 3);
const undated = {reports: [
  report('PCS', {endTime: null, workDate: '2026-12-05'}),
  report('PCS', {endTime: '', queryDay: '2026-12-06'}),
  report('PCS', {endTime: 'invalid', approveStatus: null, approvalLabel: '审批中'}),
]};
for (const timeRange of ['30d', '90d', '180d']) {
  assert.equal(analyze(undated, {timeRange}).reportQuality.totalRecords, 0);
}
const allReports = analyze(undated, {timeRange: 'all'}).reportQuality;
assert.equal(allReports.totalRecords, 3);
assert.equal(allReports.pendingCount, 0);
assert.equal(allReports.unknownCount, 1);
assert.equal(incompleteApprovals.byUnit[0].good, 7);
assert.equal(quality.byUnit.find(row => row.unit === 'PCS').good, 7);
assert.equal(quality.byUnit.find(row => row.unit === 'PCS').yieldPct, 87.5);
assert.equal(quality.byUnit.find(row => row.unit === 'KG').yieldPct, null);
assert.equal(quality.byUnit.find(row => row.unit === '未标注单位').good, null);
assert.equal(quality.byProcedure.length, 4);
assert(quality.byProcedure.every(row => row.label === 'SYN-PROC'));
assert.deepEqual(Object.fromEntries(quality.byProcedure.map(row => [row.unit, row.good])), {BOX: 3, PCS: 7, KG: null, 未标注单位: null});
assert.equal(orders.kpis.wipUnitBreakdown.find(row => row.unit === 'PCS').doneQty, null);
const multipleProcedures = analyze({reports: [report('PCS'), report('PCS', {procedureName: 'SYN-PROC-2', goodQty: 9})]}).reportQuality;
assert.deepEqual(multipleProcedures.byUnit.map(row => [row.count, row.good, row.yieldPct]), [[2, null, null]]);
assert.deepEqual(multipleProcedures.byProcedure.map(row => row.good), [7, 9]);
console.log('PASS MES analytics: approval counts are separate from approved quality metrics, with independent units and unknown quantities.');

const materialUse = (useMaterial, useQty, unit, fields = {}) => ({
  workorderNo: 'SYN-SHOP-A', departmentName: 'SYN-Shop A / Common Line', useTime: '2026-10-01', useMaterial, useQty, unit, ...fields,
});
const historicalMaterials = {
  ...source, windowStart: '2026-10-01 00:00:00', windowEnd: '2026-10-02 00:00:00',
  sourceStatus: {materialUses: sourceStatus('stale', '2026-09-02', '2026-10-01')},
  materialUses: [
    materialUse('SYN-KNOWN', 2, 'PCS', {useTime: '2026-09-02'}), materialUse('SYN-KNOWN', 3, 'pcs'),
    materialUse('SYN-UNKNOWN-UNIT', 4, 'PCS'), materialUse('SYN-UNKNOWN-UNIT', 6, null),
    materialUse('SYN-MIXED-UNIT', 7, 'PCS'), materialUse('SYN-MIXED-UNIT', 8, 'BOX'),
    materialUse('SYN-UNKNOWN-QTY', 2, 'KG'), materialUse('SYN-UNKNOWN-QTY', null, 'kg'),
    materialUse('SYN-KNOWN', 99, 'PCS', {departmentName: 'SYN-Shop B / Common Line'}),
    materialUse('SYN-KNOWN', 99, 'PCS', {departmentName: null}),
    materialUse('SYN-KNOWN', 99, 'PCS', {useTime: '2026-09-01'}),
    materialUse('SYN-KNOWN', 99, 'PCS', {useTime: '2026-10-02'}),
    materialUse('SYN-KNOWN', 99, 'PCS', {useTime: null}),
  ],
};
const feeding = analyze(historicalMaterials, {dept: 'SYN-Shop A'});
assert.equal(coverageOf(feeding, 'materialUses').state, 'stale');
assert.equal(coverageOf(feeding, 'materialUses').windowStart, '2026-09-02');
assert.equal(feeding.materialFeeding.totalRecords, 8);
assert.equal(feeding.materialFeeding.orderCoveragePct, 100);
const materialByCode = Object.fromEntries(feeding.materialFeeding.topMaterials.map(row => [row.code, row]));
assert.equal(materialByCode['SYN-KNOWN'].qty, 5);
for (const code of ['SYN-UNKNOWN-UNIT', 'SYN-MIXED-UNIT', 'SYN-UNKNOWN-QTY']) {
  assert.equal(materialByCode[code].qty, null);
  assert.equal(materialByCode[code].count, 2);
}
const unavailableMaterials = analyze({...historicalMaterials, sourceStatus: {materialUses: sourceStatus('unavailable', '', '')}});
assert.deepEqual(unavailableMaterials.materialUsesScoped, []);
assert.equal(unavailableMaterials.materialFeeding.orderCoveragePct, null);
console.log('PASS MES analytics: material date and department scope, stale coverage, and unknown or incompatible units and amounts.');

const crossShop = {
  workorders: [
    workorder('WO-A', {orderNumber: 'SHARED', status: 9, endTime: '2026-12-03', actualCompleteTime: '2026-12-02'}),
    workorder('WO-B', {orderNumber: 'SHARED', endTime: '2026-12-28'}),
    workorder('WO-B2', {orderNumber: 'B-ONLY', endTime: '2026-12-28'}),
  ],
  schedules: [
    {workorderNo: 'WO-A', departmentName: 'SYN-Shop A / Line A'},
    {workorderNo: 'WO-B', departmentName: 'SYN-Shop B / Line B'},
    {workorderNo: 'WO-B2', departmentName: 'SYN-Shop B / Line B'},
  ],
};
const crossShopAll = analyze(crossShop);
assert.equal(crossShopAll.wipOrders.length, 2);
const shopA = crossShopAll.deptMatrix.find(row => row.workshop === 'SYN-Shop A');
const selectedA = analyze(crossShop, {dept: shopA.departmentKey});
assert.equal(selectedA.ordersForCharts.length, 1);
const sharedOrder = selectedA.ordersForCharts[0];
assert.equal(sharedOrder.orderNo, 'SHARED');
assert.deepEqual(sharedOrder.workorders.map(w => w.workorderNo).sort(), ['WO-A', 'WO-B']);
assert.notEqual(sharedOrder.runState, 'done');
assert.equal(sharedOrder.earliestDueDate, '2026-12-28');
assert.equal(sharedOrder.daysToDue, 21);
assert.equal(sharedOrder.otdBucket, 'normalWip');
assert.equal(selectedA.kpis.otdSampleCount, 0);
assert.equal(selectedA.kpis.otdRatePct, null);
console.log('PASS MES analytics: workshop selection keeps whole-order completion and OTD; no false done / 100% OTD.');

const liveAndHistorical = {workorders: [
  explicitOrder('FAR', {createTime: '2025-12-07', endTime: '2026-01-01', completedQty: 10}),
  explicitOrder('NEAR', {createTime: '2026-12-01', endTime: '2026-12-03'}),
  explicitOrder('TODAY', {createTime: '2026-12-01', endTime: '2026-12-07', completedQty: 10}),
  explicitOrder('DAY-7', {createTime: '2026-12-01', endTime: '2026-12-14'}),
  explicitOrder('DAY-8', {createTime: '2026-12-01', endTime: '2026-12-15', completedQty: 10}),
  explicitOrder('UNDATED', {createTime: '2026-12-01'}),
  explicitOrder('DONE', {status: 9, endTime: '2026-12-01', actualCompleteTime: '2026-12-01'}),
  explicitOrder('OLD-DONE', {status: 9, endTime: '2026-10-01', actualCompleteTime: '2026-10-02'}),
  explicitOrder('EARLY-DONE', {status: 9, endTime: '2026-12-15', actualCompleteTime: '2026-12-06'}),
]};
for (const timeRange of ['30d', '90d', '180d', 'all']) {
  const {ordersForCharts, wipOrders, producingOrders, waitingOrders, kpis, otdBuckets} = analyze(liveAndHistorical, {timeRange});
  assert.deepEqual(producingOrders.map(o => o.orderNo).sort(), ['DAY-8', 'FAR', 'TODAY']);
  assert.deepEqual(waitingOrders.map(o => o.orderNo).sort(), ['DAY-7', 'NEAR', 'UNDATED']);
  assert.deepEqual(Object.fromEntries(wipOrders.map(o => [o.orderNo, o.otdBucket])), {
    FAR: 'overdueWip', NEAR: 'overdueWip', TODAY: 'soonWip', 'DAY-7': 'soonWip', 'DAY-8': 'normalWip', UNDATED: 'noDueDate',
  });
  assert.equal(kpis.wipOrderCount, 6);
  assert.equal(kpis.wipShortageQty, 570);
  assert.equal(kpis.avgCycleDays, 65.8);
  assert.equal(kpis.soonOrderCount, 2);
  assert.equal(kpis.normalOrderCount, 1);
  assert.equal(kpis.missingDueOrderCount, 1);
  assert.equal(kpis.overdueOrderCount, 2);
  assert.equal(otdBuckets.find(b => b.key === 'overdueWip').count, kpis.overdueOrderCount);
  assert.equal(ordersForCharts.filter(o => o.overdueDays > 0).length, kpis.overdueOrderCount);
  assert.equal(kpis.otdSampleCount, timeRange === '30d' ? 1 : 2);
  assert.equal(kpis.otdRatePct, timeRange === '30d' ? 100 : 50);
  assert.equal(ordersForCharts.length, kpis.wipOrderCount + kpis.otdSampleCount);
}
console.log('PASS MES analytics: all unfinished orders stay visible across ranges, with only completed OTD samples filtered by date.');

const riskRows = [
  workorder('SHORT', {orderNumber: 'OPEN', endTime: '2026-12-04'}),
  workorder('LONG', {orderNumber: 'OPEN', endTime: '2026-11-06'}),
  workorder('MISSING', {orderNumber: 'OPEN'}),
  workorder('LATE-DONE', {orderNumber: 'OPEN', status: 9, endTime: '2026-10-20', actualCompleteTime: '2026-12-01'}),
  workorder('DUE-TODAY', {endTime: '2026-12-07'}),
  workorder('NO-DUE'),
  workorder('DONE', {status: 9, endTime: '2026-12-03'}),
];
const risk = analyze({workorders: riskRows}, {timeRange: '90d'});
assert.equal(risk.kpis.overdueOrderCount, 1);
assert.equal(risk.kpis.missingDueOrderCount, 1);
assert.deepEqual(risk.ordersForCharts.filter(o => o.overdueDays > 0).map(o => [o.orderNo, o.overdueDays]), [['OPEN', 31]]);
assert.equal(analyze({workorders: riskRows}).kpis.overdueOrderCount, 1);
console.log('PASS MES overdue orders: one count per order, longest unfinished delay, excluding closed, undated and not-yet-overdue workorders.');
