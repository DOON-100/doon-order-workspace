import {clean, type CustomerAccount, type Order} from './domain';
import {countValue, dateValue, warehouse} from './ledger';
import {isFinishedOutsource} from './manufacturing';
import {mesParentWorkorderNo, mesText, type MesPmcData, type MesPmcOrderMetrics, type MesRow} from './mes-dashboard';
import {orderIdentities, orderIdentityKey} from './order-identity';

function keyOf(value: unknown) {
  const key = clean(value).toUpperCase();
  return key === '-' || key === '—' ? '' : key;
}

type OrderGroup = {orderNo: string; customerCode: string; rows: Order[]};

// 只补充完整的厂内母单号，保留年份、客户、分单号及复色批次。
function alternateNumbers(parent: string) {
  const repeat = parent.match(/^(\d{4}-[A-Z0-9]+-\d+(?:-\d+)?)[ -]?复色(\d+)$/);
  if (repeat) return ['', ' ', '-'].map(separator => repeat[1] + separator + '复色' + repeat[2]);
  if (/^\d{4}-[A-Z0-9]+-\d+-\d{2}$/.test(parent)) {
    return [parent + '销售办', parent + '大货'];
  }
  const combined = parent.match(/^(\d{4}-[A-Z0-9]+-\d+) *销售办单? *[,，] *\1 *大货单?$/);
  if (!combined) return [];
  const base = combined[1];
  return [base, ...['销售办', '销售办单', '大货', '大货单'].flatMap(suffix => [base + suffix, base + ' ' + suffix])];
}

function matchesDrawing(group: OrderGroup, workorder: MesRow) {
  const material = keyOf(workorder.materialNo);
  if (!material) return false;
  return group.rows.some(row => {
    if (!row.ledger?.columns || row.sourceStatus !== '正式订单') return false;
    const drawing = keyOf(row.drawing);
    return drawing === material || (/^DN\d+[A-Z]?$/.test(material) &&
      (drawing === material + 'TI' || drawing === material + '-TI'));
  });
}

function isUnsubmittedDraft(order: Order) {
  return !order.ledger && order.lifecycle !== 'archived' &&
    order.sourceStatus === '待正式订单确认' && order.workflowStatus === '业务待提交' && order.stage === '待下达' &&
    !order.submittedAt && !order.serviceReviewedAt && !order.pmcAcceptedAt;
}

// 仅为入仓欠数确认同一原表的分行。时效和齐料仍保留跨归档冲突标记。
function separateLedgerLines(rows: Order[], identityKey: string) {
  const source = rows[0].ledger;
  if (!source || !/^[a-f0-9]{64}$/i.test(source.sourceHash) || !clean(source.sheet)) return false;
  const sourceRows = new Set<number>();
  const activeQuantities = new Set<number>();
  const archivedQuantities = new Set<number>();
  for (const order of rows) {
    const ledger = order.ledger;
    if (order.sourceStatus !== '正式订单' || orderIdentityKey(order) !== identityKey ||
        orderIdentities(order).length !== 1 || !ledger?.columns ||
        ledger.sourceHash !== source.sourceHash || ledger.sheet !== source.sheet ||
        !Number.isSafeInteger(ledger.sourceRow) || ledger.sourceRow <= 0 || sourceRows.has(ledger.sourceRow)) return false;
    sourceRows.add(ledger.sourceRow);
    const quantity = countValue(order.quantity);
    if (quantity === null || quantity <= 0) return false;
    if (order.lifecycle === 'archived') {
      const received = warehouse(order);
      if (received === null || received < quantity || activeQuantities.has(quantity)) return false;
      archivedQuantities.add(quantity);
    } else {
      if (archivedQuantities.has(quantity)) return false;
      activeQuantities.add(quantity);
    }
  }
  return true;
}

function summarize(key: string, group: OrderGroup, asOf: string): MesPmcOrderMetrics {
  let shortage = 0;
  const shortageReasons = new Set<string>();
  let timingKnown = true;
  let late = false;
  let kitRecordedLines = 0;
  let lineConflict = false;
  const rowsByIdentity = new Map<string, Order[]>();
  const hasFormalLedger = group.rows.some(order => order.sourceStatus === '正式订单' && order.ledger?.columns);
  const rows = hasFormalLedger ? group.rows.filter(order => !isUnsubmittedDraft(order)) : group.rows;

  for (const order of rows) {
    for (const identity of orderIdentities(order)) {
      const identityKey = orderIdentityKey(identity);
      const matches = rowsByIdentity.get(identityKey);
      if (matches) matches.push(order);
      else rowsByIdentity.set(identityKey, [order]);
    }
    const columns = order.ledger?.columns;
    const quantity = countValue(order.quantity);
    // 与 PMC 排期总表共用入仓口径。只有已有台账的空白 BF 才按零计算。
    const received = columns ? warehouse(order) : null;
    const supportedUnit = !order.unit || order.unit === '副';
    if (!columns) shortageReasons.add('缺少 PMC 台账');
    else if (received === null) shortageReasons.add('BF 包装入仓数量无效');
    if (quantity === null || quantity <= 0) shortageReasons.add('订单数量无效');
    if (!supportedUnit) shortageReasons.add('订单单位不支持按副汇总');
    const validQuantities = quantity !== null && quantity > 0 && received !== null && supportedUnit;
    if (validQuantities) shortage += Math.max(0, quantity - received);

    const arrivedOn = dateValue(columns?.BG);
    const plannedOn = dateValue(order.plannedDate);
    if (!validQuantities || received < quantity || !arrivedOn || arrivedOn > asOf || !plannedOn) timingKnown = false;
    else if (arrivedOn > plannedOn) late = true;

    if (columns && [columns.AC, columns.AD, columns.AE].every(value => clean(value) === '-' || dateValue(value))) {
      kitRecordedLines++;
    }
  }

  for (const [identityKey, matches] of rowsByIdentity) {
    if (!matches.some(row => row.lifecycle === 'archived') || !matches.some(row => row.lifecycle !== 'archived')) continue;
    lineConflict = true;
    if (!separateLedgerLines(matches, identityKey)) {
      shortageReasons.add('在制与归档明细重叠，无法确认是否应分行计数');
    }
  }
  if (!Number.isSafeInteger(shortage)) shortageReasons.add('入仓欠数超出安全计算范围');
  return {
    key,
    orderNo: group.orderNo,
    customerCode: group.customerCode,
    lineCount: rows.length,
    inboundShortage: shortageReasons.size ? null : shortage,
    ...(shortageReasons.size ? {shortageReason: [...shortageReasons].join('、')} : {}),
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
  const unmatchedReasons = new Map<string, string>();
  const readable = (group: OrderGroup) => group.rows.every(row => readableOrderIds.has(row.id));
  // 部分授权时，不通过“无同号单”和“不可读”的区别暴露其他组的订单。
  const visibleNumbers = orders.every(order => readableOrderIds.has(order.id))
    ? new Set([...groups.values()].map(group => keyOf(group.orderNo))) : null;
  for (const workorder of workorders) {
    const workorderNo = mesText(workorder.workorderNo);
    const customerCode = keyOf(workorder.customerNo);
    if (!workorderNo) continue;
    if (!customerCode) {
      unmatchedReasons.set(workorderNo, 'MES 工单缺少客户代码');
      continue;
    }
    const customerReferences = [keyOf(workorder.salesorderNo), keyOf(workorder.remark)].filter(Boolean);
    const productionOrder = mesParentWorkorderNo(keyOf(workorderNo), customerCode);
    const references = [keyOf(workorder.orderNumber), productionOrder, ...customerReferences];
    const candidates = new Set(references.filter(Boolean)
      .map(reference => JSON.stringify([customerCode, reference])).filter(key => groups.has(key)));
    for (const reference of customerReferences) {
      for (const key of groupsByCustomerPO.get(JSON.stringify([customerCode, reference])) ?? []) candidates.add(key);
    }
    if (!candidates.size && productionOrder) {
      const alternatives = alternateNumbers(productionOrder);
      for (const number of alternatives) {
        const candidate = JSON.stringify([customerCode, number]);
        if (groups.has(candidate)) candidates.add(candidate);
      }
      if (candidates.size === 1) {
        const group = groups.get([...candidates][0])!;
        // 复合工单只可归并到共同主号，不能仅凭一个分项就确定整单。
        const combined = /[,，]/.test(productionOrder);
        if ((combined && keyOf(group.orderNo) !== alternatives[0]) || !matchesDrawing(group, workorder)) continue;
      }
    }
    if (!candidates.size && productionOrder && visibleNumbers) {
      const otherCustomer = visibleNumbers.has(productionOrder);
      const repeat = groups.get(JSON.stringify([customerCode, productionOrder + '复色']));
      const reason = otherCustomer ? '同号 PMC 订单客户代码不一致'
        : repeat && readable(repeat) ? '仅找到复色单，需核对原单与复色批次'
        : '同客户下未找到可匹配的 PMC 单号或客户 PO';
      unmatchedReasons.set(workorderNo, reason);
    }
    if (candidates.size !== 1) continue;
    const [key] = candidates;
    if (!matchedOrders.has(key)) {
      const group = groups.get(key)!;
      if (!readable(group)) continue;
      matchedOrders.set(key, summarize(key, group, asOf));
    }
    links.set(workorderNo, key);
  }

  return {orders: [...matchedOrders.values()], links: Object.fromEntries(links),
    ...(unmatchedReasons.size ? {unmatchedReasons: Object.fromEntries(unmatchedReasons)} : {})};
}
