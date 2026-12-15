import {groupByKey} from './mes-dashboard-analytics';
import {mesLocalTimestamp, mesNumber, mesText, type MesRow} from './mes-dashboard';

const accepted = new Set(['合格', '通过', 'OK', 'PASS']);
const rejected = new Set(['未通过', '不通过', '未合格', '不合格', '不良', '异常', '报废', 'NG', 'NOT OK', 'FAIL']);

export function mesInspectionVerdict(resultName: unknown) {
  const name = mesText(resultName).normalize('NFKC').toUpperCase().replace(/\s+/g, ' ');
  return accepted.has(name) ? 'pass' : rejected.has(name) ? 'fail' : 'other';
}

export function mesLightSegments(rows: MesRow[], day: string) {
  const midnight = Date.parse(day + 'T00:00:00+08:00');
  const segments: {row: MesRow; start: number; end: number}[] = [];
  let incomplete = 0;
  for (const row of rows) {
    const from = mesLocalTimestamp(row.startTime);
    const to = mesLocalTimestamp(row.endTime);
    if (from === null || to === null || to <= from) {
      incomplete++;
      continue;
    }
    const start = Math.max(0, (from - midnight) / 1000);
    const end = Math.min(86400, (to - midnight) / 1000);
    if (end > start) segments.push({row, start, end});
  }
  return {segments: segments.sort((a, b) => a.start - b.start), incomplete};
}

export function mesCraftRoutes(rows: MesRow[]) {
  const routes = groupByKey(rows, row => mesText(row.routeIndex));
  const orderOf = (step: MesRow) => mesNumber(step.procedureOrder) ?? Infinity;
  return [...routes].map(([key, route]) => {
    const steps = groupByKey(route, row => mesText(row.procedureIndex));
    return {key, head: route[0], steps: [...steps].sort(([, a], [, b]) => orderOf(a[0]) - orderOf(b[0]))};
  });
}
