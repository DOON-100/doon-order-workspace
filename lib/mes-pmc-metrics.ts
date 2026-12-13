import {clean, type CustomerAccount, type Order} from './domain';
import {countValue, dateValue} from './ledger';
import {isFinishedOutsource} from './manufacturing';
import {mesParentWorkorderNo, mesText, type MesPmcData, type MesPmcOrderMetrics, type MesRow} from './mes-dashboard';
import {orderIdentities, orderIdentityKey} from './order-identity';

function keyOf(value: unknown) {
  const key = clean(value).toUpperCase();
  return key === '-' || key === '—' ? '' : key;
}

type OrderGroup = {orderNo: string; customerCode: string; rows: Order[]};

function summarize(key: string, group: OrderGroup, asOf: string): MesPmcOrderMetrics {
  let shortage = 0;
  let shortageKnown = true;
  let timingKnown = true;
  let late = false;
  let kitRecordedLines = 0;
  let lineConflict = false;
  const archivedByIdentity = new Map<string, boolean>();

  for (const order of group.rows) {
    const archived = order.lifecycle === 'archived';
    for (const identity of orderIdentities(order)) {
      const identityKey = orderIdentityKey(identity);
      const previous = archivedByIdentity.get(identityKey);
      if (previous !== undefined && previous !== archived) lineConflict = true;
      archivedByIdentity.set(identityKey, archived);
    }
    const columns = order.ledger?.columns;
    const quantity = countValue(order.quantity);
    const warehouse = countValue(columns?.BF);
    const validQuantities = quantity !== null && quantity > 0 && warehouse !== null
      && (!order.unit || order.unit === '副');
    if (validQuantities) shortage += Math.max(0, quantity - warehouse);
    else shortageKnown = false;

    const arrivedOn = dateValue(columns?.BG);
    const plannedOn = dateValue(order.plannedDate);
    if (!validQuantities || warehouse < quantity || !arrivedOn || arrivedOn > asOf || !plannedOn) timingKnown = false;
    else if (arrivedOn > plannedOn) late = true;

    if (columns && [columns.AC, columns.AD, columns.AE].every(value => clean(value) === '-' || dateValue(value))) {
      kitRecordedLines++;
    }
  }

  return {
    key,
    orderNo: group.orderNo,
    customerCode: group.customerCode,
    lineCount: group.rows.length,
    inboundShortage: !lineConflict && shortageKnown && Number.isSafeInteger(shortage) ? shortage : null,
    inboundTimeliness: !lineConflict && timingKnown ? (late ? 'late' : 'on_time') : null,
    kitRecordedLines,
    ...(lineConflict ? {lineConflict: true} : {}),
  };
}

export function buildMesPmcMetrics(
  workorders: readonly MesRow[],
  orders: readonly Order[],
  accounts: readonly CustomerAccount[],
  readableOrderIds: ReadonlySet<string>,
  asOf: string,
): MesPmcData {
  if (!workorders.length) return {orders: [], links: {}};

  const codesByName = new Map<string, Set<string>>();
  for (const account of accounts) {
    const name = keyOf(account.customer);
    const code = keyOf(account.customerCode);
    if (!name || !code) continue;
    const codes = codesByName.get(name) ?? new Set<string>();
    codes.add(code);
    codesByName.set(name, codes);
  }

  const groups = new Map<string, OrderGroup>();
  const groupsByCustomerPO = new Map<string, Set<string>>();
  for (const order of orders) {
    if (order.sourceStatus === '已取消' || isFinishedOutsource(order)) continue;
    const customer = keyOf(order.customer);
    const codes = codesByName.get(customer);
    const customerCode = keyOf(order.ledger?.columns?.C) || (codes ? (codes.size === 1 ? [...codes][0] : '') : customer);
    const orderNo = keyOf(order.orderNo);
    if (!customerCode || !orderNo) continue;
    const key = JSON.stringify([customerCode, orderNo]);
    const group = groups.get(key);
    if (group) group.rows.push(order);
    else groups.set(key, {orderNo: mesText(order.orderNo), customerCode, rows: [order]});

    const customerPO = keyOf(order.customerPO);
    if (customerPO) {
      const poKey = JSON.stringify([customerCode, customerPO]);
      const candidates = groupsByCustomerPO.get(poKey) ?? new Set<string>();
      candidates.add(key);
      groupsByCustomerPO.set(poKey, candidates);
    }
  }

  const matchedOrders = new Map<string, MesPmcOrderMetrics>();
  const links = new Map<string, string>();
  for (const workorder of workorders) {
    const workorderNo = mesText(workorder.workorderNo);
    const customerCode = keyOf(workorder.customerNo);
    if (!workorderNo || !customerCode) continue;
    const customerReferences = [keyOf(workorder.salesorderNo), keyOf(workorder.remark)].filter(Boolean);
    const productionOrder = mesParentWorkorderNo(keyOf(workorderNo), customerCode);
    const references = [keyOf(workorder.orderNumber), productionOrder, ...customerReferences];
    const candidates = new Set(references.filter(Boolean)
      .map(reference => JSON.stringify([customerCode, reference])).filter(key => groups.has(key)));
    for (const reference of customerReferences) {
      for (const key of groupsByCustomerPO.get(JSON.stringify([customerCode, reference])) ?? []) candidates.add(key);
    }
    if (candidates.size !== 1) continue;
    const [key] = candidates;
    if (!matchedOrders.has(key)) {
      const group = groups.get(key)!;
      if (!group.rows.every(row => readableOrderIds.has(row.id))) continue;
      matchedOrders.set(key, summarize(key, group, asOf));
    }
    links.set(workorderNo, key);
  }

  return {orders: [...matchedOrders.values()], links: Object.fromEntries(links)};
}
