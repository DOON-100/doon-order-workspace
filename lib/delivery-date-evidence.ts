import type {Order} from './domain';
import {dateValue} from './ledger';
import {database} from './store';

export type DeliveryDateEvidence = {date: string; source: string};

type DateChange = {
 id: string;
 action: string;
 version: number;
 sourceDate: string|null;
 plannedDate: string|null;
 priorVersion: number|null;
 priorDate: string|null;
 priorLedgerDate: string|null;
};

const unverifiable = '缺少可核实的客户交期来源';

function importedDate(order: Order, firstVersionDate?: string): DeliveryDateEvidence {
 const ledger = order.ledger;
 if (ledger?.originalRequestedDate !== undefined) {
  const date = dateValue(ledger.originalRequestedDate);
  return {date, source: date ? '原版工作簿的客原交期（T 列）' : '原版工作簿的客原交期空白或无效'};
 }
 if (ledger?.sheet === '动态表' && /^[a-f0-9]{64}$/.test(ledger.sourceHash) &&
     ['active','archived'].some(mode=>order.id === `ledger_${ledger.sourceHash.slice(0,20)}_${mode}_${ledger.sourceRow}`)) {
  const date = firstVersionDate ?? (order.version === 1 ? dateValue(ledger.columns.T) : '');
  if (date && date === dateValue(order.requestedDate)) return {date, source:'原版工作簿的客原交期（T 列）'};
 }
 return {date:'', source:unverifiable};
}

function auditedDate(change: DateChange): DeliveryDateEvidence {
 const date = dateValue(change.sourceDate);
 if (!date) return {date:'', source:'客户交期已清空或日期无效'};
 if (change.action === 'PMC总表单元格修改') return {date, source:'PMC 总表客原交期更正留痕'};
 if (change.action === '表格导入内部订单') return {date, source:'内部订单导入的客户要求交期'};
 if (change.action === '合并工作表' && date !== dateValue(change.plannedDate)) {
  return {date, source:'工作表导入的客户要求交期'};
 }
 return {date:'', source:'客户交期变更缺少可核实来源'};
}

export async function readDeliveryDateEvidence(orders: readonly Order[]): Promise<Record<string, DeliveryDateEvidence>> {
 if (!orders.length) return {};
 const byId = new Map(orders.map(order=>[order.id,order]));
 const {results} = await database().prepare(`SELECT
  json_extract(data,'$.targetId') AS id,
  json_extract(data,'$.action') AS action,
  json_extract(data,'$.after.version') AS version,
  json_extract(data,'$.after.requestedDate') AS sourceDate,
  json_extract(data,'$.after.plannedDate') AS plannedDate,
  json_extract(data,'$.before.version') AS priorVersion,
  json_extract(data,'$.before.requestedDate') AS priorDate,
  json_extract(data,'$.before.ledger.columns.T') AS priorLedgerDate
 FROM records
 WHERE kind='audit'
  AND json_extract(data,'$.after.kind')='order'
  AND json_extract(data,'$.targetId') IN (SELECT value FROM json_each(?))
  AND (json_extract(data,'$.before.requestedDate') IS NOT json_extract(data,'$.after.requestedDate')
    OR (json_extract(data,'$.before.version')=1 AND substr(json_extract(data,'$.targetId'),1,7)='ledger_'))
 ORDER BY rowid
 `).bind(JSON.stringify([...byId.keys()])).all<DateChange>();
 const latest = new Map<string,DateChange>();
 const conflicts = new Set<string>();
 const firstVersionDates = new Map<string,string>();
 for (const change of results) {
  const order = byId.get(change.id);
  if (!order || !Number.isSafeInteger(change.version) || change.version < 1 || change.version > order.version) continue;
  if (change.priorVersion === 1) {
   const date = dateValue(change.priorLedgerDate);
   const prior = firstVersionDates.get(change.id);
   firstVersionDates.set(change.id,date === dateValue(change.priorDate) && (prior === undefined || date === prior) ? date : '');
  }
  if (change.priorDate === change.sourceDate) continue;
  const previous = latest.get(change.id);
  if (!previous || change.version > previous.version) {
   latest.set(change.id,change);
   conflicts.delete(change.id);
  } else if (change.version === previous.version &&
             (change.action !== previous.action || change.sourceDate !== previous.sourceDate || change.plannedDate !== previous.plannedDate)) {
   conflicts.add(change.id);
  }
 }
 return Object.fromEntries(orders.map(order=>{
  const change = latest.get(order.id);
  const evidence = !change ? importedDate(order,firstVersionDates.get(order.id)) : conflicts.has(order.id) || dateValue(change.sourceDate) !== dateValue(order.requestedDate)
   ? {date:'', source:'客户交期与变更留痕不一致'} : auditedDate(change);
  return [order.id,evidence];
 }));
}
