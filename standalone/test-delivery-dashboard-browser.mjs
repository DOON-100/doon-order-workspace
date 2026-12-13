import assert from 'node:assert/strict';
import {once} from 'node:events';
import {execFileSync, spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import * as XLSX from 'xlsx';

const output = path.resolve('test-output');
await fs.mkdir(output, {recursive: true});
const dist = await fs.realpath(process.env.DOON_BUILD_DIR || path.join(output, 'delivery-dashboard-build'));
assert(dist.startsWith(output + path.sep), 'Use an isolated build inside test-output.');
const {chromium} = await import(process.env.DOON_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href : 'playwright');
const port = await new Promise((resolve, reject) => {
 const listener = net.createServer();
 listener.on('error', reject);
 listener.listen(0, '127.0.0.1', () => {
  const {port} = listener.address();
  listener.close(error => error ? reject(error) : resolve(port));
 });
});
assert(![8787, 8797].includes(port), 'Use an isolated test port.');
const origin = `http://127.0.0.1:${port}`;
const dataDir = await fs.mkdtemp(path.join(output, 'delivery-dashboard-browser-'));
const env = {
 ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^DOON_/i.test(name))),
 DOON_DATA_DIR: dataDir, DOON_BUILD_DIR: dist, DOON_HOST: '127.0.0.1', DOON_PORT: String(port),
 DOON_SERVER_MODE: 'internal', DOON_NO_AUTO_BACKUP: '1', DOON_SYNTHETIC_ONLY: '1',
};
const admin = {}, viewer = {};
const customer = 'SYN-DELIVERY-CUSTOMER', otherCustomer = 'SYN-DELIVERY-OTHER';
const orderA = 'SYN-DELIVERY-A', orderB = 'SYN-DELIVERY-B', unknown = 'SYN-DELIVERY-UNKNOWN';
const both = 'SYN-DELIVERY-BOTH', corrected = 'SYN-DELIVERY-CORRECTED', bulk = 'SYN-DELIVERY-BULK';
const fulfilled = 'SYN-DELIVERY-FULFILLED', outside = 'SYN-DELIVERY-OUTSIDE', archived = 'SYN-DELIVERY-ARCHIVED';
const oldDate = '2000-01-01', futureDate = '2099-01-01', correctedPlan = '2099-02-02';
const fullNote = '合成验收第一行\n这段完整状态备注必须可从只读交期详情核对。';
const dataQuery = 'workspace/data?includeAudit=0&deliveryDashboard=1';
const shanghaiDate = value => new Date(value).toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
let browser, server, stopped, logs = '';

async function api(route, body, session = admin) {
 const form = body instanceof FormData;
 const response = await fetch(`${origin}/api/${route}`, {
  method: body === undefined ? 'GET' : 'POST',
  headers: {Origin: origin, ...(session.cookie ? {Cookie: session.cookie} : {}), ...(!form && {'Content-Type': 'application/json'})},
  body: form ? body : JSON.stringify(body),
 });
 const cookie = response.headers.get('set-cookie');
 if (cookie) session.cookie = cookie.split(';', 1)[0];
 const value = await response.json();
 assert.equal(response.status, 200, `${route}: ${value.error || response.status}`);
 return value;
}

async function seedLedger(fixtures, mode) {
 const sheet = {I3: '订单号', M3: '订单数量', BF3: '包装入仓数量'};
 for (const [index, fixture] of fixtures.entries()) {
  const {number, color, requested, planned, quantity, incoming, customerCode = customer, note = '', factory = '度昂'} = fixture;
  const fields = {A: factory, B: '验收跟单员', C: customerCode, H: '白片', I: number, J: '合成款号', L: color, M: quantity,
   T: requested, U: planned, AB: note, BF: incoming};
  for (const [column, value] of Object.entries(fields)) sheet[column + (index + 4)] = value;
 }
 const workbook = XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(workbook, {
  ...Object.fromEntries(Object.entries(sheet).map(([address, value]) => [address, {t: typeof value === 'number' ? 'n' : 's', v: value}])),
  '!ref': `A1:BF${fixtures.length + 3}`,
 }, '动态表');
 const form = new FormData();
 form.set('file', new File([XLSX.write(workbook, {type: 'buffer', bookType: 'xlsx'})], `synthetic-delivery-${mode}.xlsx`));
 form.set('mode', mode);
 let job = await api('workspace/ledger-preview', form);
 while (job.status !== '已完成') job = await api('workspace/ledger-commit', {id: job.id, offset: job.offset});
}

async function seedOrders(day) {
 const row = (number, color, requested, planned, quantity, incoming, extra = {}) => ({number, color, requested, planned, quantity, incoming, ...extra});
 await seedLedger([
  row(orderA, 'C1', oldDate, futureDate, 10, 2, {note: fullNote}),
  row(orderA, 'C2', oldDate, day, 15, 4),
  row(orderB, 'C1', futureDate, oldDate, 20, 9),
  row(unknown, 'C1', '', oldDate, 30, 13),
  row(both, 'C1', oldDate, oldDate, 40, 5, {factory: '合成外发厂'}),
  row(fulfilled, 'C1', oldDate, oldDate, 9, 9),
  row(outside, 'C1', oldDate, oldDate, 10, 3, {customerCode: otherCustomer}),
  ...Array.from({length: 15}, (_, index) => row(bulk, `C${index + 1}`, oldDate, day, 10, 9)),
  row(corrected, 'C1', '', correctedPlan, 10, 3),
 ], 'active');
 await seedLedger([row(archived, 'C1', oldDate, oldDate, 45, 8)], 'archived');
 const correction = (await api('workspace/data?includeAudit=0')).orders.find(order => order.orderNo === corrected);
 await api('workspace/pmc-save', {changes: [{id: correction.id, version: correction.version, col: 'T', value: oldDate}]});
}

async function waitForServer() {
 for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
  try {
   const status = JSON.parse(await fs.readFile(path.join(dataDir, 'server-status.json'), 'utf8'));
   assert.equal(status.pid, server.pid);
   assert.equal(status.port, port);
   return;
  } catch (error) {
   if (error.code !== 'ENOENT') throw error;
  }
  await new Promise(resolve => setTimeout(resolve, 100));
 }
 assert.fail('The isolated server did not start.');
}

async function detailsRows(section) {
 const table = section.getByRole('table');
 const quantityColumn = await table.getByRole('columnheader', {name: /^欠数/}).evaluate(header => header.cellIndex);
 const orderColumn = await table.getByRole('columnheader', {name: /^订单/}).evaluate(header => header.cellIndex);
 const next = section.getByRole('button', {name: '下一页', exact: true});
 const rows = [];
 for (let page = 0; page < 10; page++) {
  rows.push(...await table.locator('tbody tr').evaluateAll((all, {orderColumn, quantityColumn}) => all
   .filter(row => row.cells.length > quantityColumn)
   .map(row => ({
    number: row.cells[orderColumn].innerText.trim().split('\n', 1)[0],
    remaining: Number(row.cells[quantityColumn].innerText.trim().replace(/[^\d.-]/g, '')),
   })), {orderColumn, quantityColumn}));
  if (!await next.count() || await next.isDisabled()) return rows;
  await next.click();
 }
 assert.fail('The delivery test used more than ten pages.');
}

async function expectMetric(page, bucket, values, numbers) {
 const card = page.getByTestId(`delivery-metric-${bucket}`);
 for (const [index, name] of ['orders', 'rows', 'remaining'].entries()) {
  const raw = await card.locator(`[data-metric="${name}"]`).innerText();
  assert.equal(Number(raw.replace(/[^\d.-]/g, '')), values[index], `${bucket}: ${name}`);
 }
 await card.click();
 const rows = await detailsRows(page.getByTestId('delivery-detail'));
 assert.deepEqual(rows.map(row => row.number).sort(), [...numbers].sort(), bucket);
 assert.equal(new Set(rows.map(row => row.number)).size, values[0], bucket);
 assert.equal(rows.length, values[1], bucket);
 assert.equal(rows.reduce((sum, row) => sum + row.remaining, 0), values[2], bucket);
}

async function selectExcelValue(page, column, value) {
 const name = `筛选${column}`;
 await page.getByTestId('delivery-detail').getByRole('button', {name, exact: true}).click();
 const menu = page.getByRole('dialog', {name, exact: true});
 await menu.getByRole('button', {name: '全不选', exact: true}).click();
 await menu.getByRole('checkbox', {name: value, exact: true}).check();
 await menu.getByRole('button', {name: '确定', exact: true}).click();
 await menu.waitFor({state: 'hidden'});
}

function exportURL(snapshot, revision = snapshot.revision) {
 const params = new URLSearchParams({revision: String(revision), asOf: snapshot.asOf, deliveryBucket: 'customer-overdue'});
 return `${origin}/api/workspace/delivery-dashboard-export?${params}`;
}

try {
 execFileSync(process.execPath, [path.join(dist, 'manage.mjs'), 'init'], {env, stdio: 'pipe', windowsHide: true});
 const initial = (await fs.readFile(path.join(dataDir, '管理员首次登录.txt'), 'utf8')).match(/初始密码：([^\n]+)/)[1];
 server = spawn(process.execPath, [path.join(dist, 'server.mjs')], {env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
 server.stderr.on('data', chunk => {logs += chunk;});
 stopped = once(server, 'close');
 await waitForServer();
 await api('auth/login', {username: 'admin', password: initial});
 await api('auth/password', {currentPassword: initial, password: 'Synthetic-Delivery-Admin-2026!'});
 const first = 'Synthetic-Delivery-Viewer-2026!';
 await api('auth/accounts', {username: 'delivery_viewer', name: '合成交期只读验收', role: 'viewer', orderScope: 'assigned', customers: [customer], password: first});
 await api('auth/login', {username: 'delivery_viewer', password: first}, viewer);
 await api('auth/password', {currentPassword: first, password: 'Synthetic-Delivery-Reader-2026!'}, viewer);
 const day = shanghaiDate((await api('workspace/data?includeAudit=0')).asOf);
 await seedOrders(day);
 const before = await api('workspace/data');

 browser = await chromium.launch({headless: true, ...(process.env.DOON_CHROMIUM_PATH ? {executablePath: process.env.DOON_CHROMIUM_PATH} : {channel: 'chrome'}), args: ['--no-proxy-server']});
 const context = await browser.newContext({viewport: {width: 1536, height: 960}});
 const split = viewer.cookie.indexOf('=');
 await context.addCookies([{name: viewer.cookie.slice(0, split), value: viewer.cookie.slice(split + 1), url: origin, httpOnly: true, sameSite: 'Strict'}]);
 const page = await context.newPage();
 const errors = [];
 page.on('pageerror', error => errors.push(error.message));
 const sameSnapshot = page.waitForResponse(response => {
  const url = new URL(response.url());
  return url.pathname === '/api/workspace/data' && url.searchParams.get('deliveryDashboard') === '1' && response.ok();
 });
 await page.goto(`${origin}/personal-tasks`);
 const navigation=page.getByRole('navigation',{name:'部门与工序导航'});
 await navigation.getByRole('button',{name:'展开PMC 计划',exact:true}).click();
 await navigation.getByRole('button',{name:'欠数与异常看板',exact:true}).click();
 await page.waitForURL(`${origin}/dashboard`);
 const snapshot = await (await sameSnapshot).json();
 assert.equal(snapshot.revision, before.revision);
 assert.equal(shanghaiDate(snapshot.asOf), day);
 assert.equal(snapshot.me.role, 'viewer');
 assert(!snapshot.orders.some(order => order.orderNo === outside));
 assert(snapshot.orders.some(order => order.orderNo === archived));
 await page.getByTestId('delivery-metric-customer-overdue').waitFor();
 const requests = [];
 page.on('request', request => {
  if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/workspace/')) requests.push(request.url());
 });

 const overdueNumbers = [orderA, orderA, both, ...Array(15).fill(bulk), corrected];
 await expectMetric(page, 'customer-overdue', [4, 19, 76], overdueNumbers);
 await expectMetric(page, 'customer-pending-plan', [3, 17, 61], [orderA, both, ...Array(15).fill(bulk)]);
 await expectMetric(page, 'customer-rescheduled', [2, 2, 15], [orderA, corrected]);
 await expectMetric(page, 'pmc-overdue', [3, 3, 63], [orderB, unknown, both]);
 await expectMetric(page, 'customer-unverified', [1, 1, 17], [unknown]);
 console.log('PASS 五个交期指标以同一数据版本核对订单数、分页明细和欠数');

 const section = page.getByTestId('delivery-detail');
 const unknownRow = section.locator('tbody tr').filter({hasText: unknown});
 await unknownRow.getByRole('button', {name: '查看详情', exact: true}).click();
 let dialog = page.getByRole('dialog', {name: `交期详情 · ${unknown}`, exact: true});
 await dialog.waitFor();
 assert.match(await dialog.innerText(), /待核实/);
 assert.equal(await dialog.getByRole('button', {name: /保存|编辑/}).count(), 0);
 await page.keyboard.press('Escape');
 await dialog.waitFor({state: 'hidden'});
 await page.waitForFunction(element=>element===document.activeElement,await unknownRow.getByRole('button',{name:'查看详情',exact:true}).elementHandle(),{timeout:1500});

 await page.getByTestId('delivery-metric-customer-rescheduled').click();
 await section.locator('tbody tr').filter({hasText: orderA}).getByText(orderA, {exact: true}).click();
 dialog = page.getByRole('dialog', {name: `交期详情 · ${orderA}`, exact: true});
 await dialog.waitFor();
 const dialogText = await dialog.innerText();
 assert(dialogText.includes(oldDate) && dialogText.includes(futureDate));
 for (const line of fullNote.split('\n')) assert(dialogText.includes(line));
 await page.keyboard.press('Escape');
 await dialog.waitFor({state: 'hidden'});
 console.log('PASS 授权只读成员可实点待核实和已重排原行，核对双日期、完整备注并以 Esc 关闭');

 const exported = await fetch(exportURL(snapshot), {headers: {Cookie: viewer.cookie}});
 if (!exported.ok) assert.fail(`Export ${exported.status}: ${await exported.text()}`);
 const book = XLSX.read(await exported.arrayBuffer());
 const exportedRows = XLSX.utils.sheet_to_json(book.Sheets['交期明细']);
 assert.deepEqual(exportedRows.map(row => row['订单号']).sort(), [...overdueNumbers].sort());
 assert.equal(exportedRows.reduce((sum, row) => sum + row['欠数'], 0), 76);
 assert.equal(new Set(exportedRows.map(row => row['明细编号'])).size, 19);
 const revisions = XLSX.utils.sheet_to_json(book.Sheets['导出说明'], {header: 1});
 assert.equal(String(revisions.find(row => row[0] === '数据版本')?.[1]), String(snapshot.revision));
 assert(book.Sheets['交期明细']['!autofilter']);
 assert.equal((await fetch(exportURL(snapshot, snapshot.revision - 1), {headers: {Cookie: viewer.cookie}})).status, 409);
 console.log('PASS 同版导出订单行和欠数一致，保留原行编号及筛选，并拒绝过期版本');

 await page.getByTestId('delivery-metric-customer-overdue').click();
 assert.equal(await section.locator('tbody tr').filter({hasText: corrected}).count(), 0, 'The corrected row starts beyond page one.');
 await selectExcelValue(page, 'PMC 排期', correctedPlan);
 assert.deepEqual(await detailsRows(section), [{number: corrected, remaining: 7}]);
 await selectExcelValue(page, '欠数', '8');
 await section.getByRole('heading', {name: '暂无数据'}).waitFor();
 await selectExcelValue(page, '欠数', '7');
 assert.deepEqual(await detailsRows(section), [{number: corrected, remaining: 7}]);
 const downloaded = page.waitForEvent('download');
 await section.getByRole('button', {name: '导出当前交期明细', exact: true}).click();
 const filteredBook = XLSX.read(await fs.readFile(await (await downloaded).path()), {cellNF: true});
 const filteredSheet = filteredBook.Sheets['交期明细'];
 const filteredRows = XLSX.utils.sheet_to_json(filteredSheet);
 assert.equal(filteredRows.length, 1);
 assert.equal(filteredRows[0]['订单号'], corrected);
 assert.equal(filteredRows[0]['欠数'], 7);
 for (const address of ['F2', 'H2']) {
  assert.equal(filteredSheet[address].t, 'n');
  assert.equal(filteredSheet[address].z, 'yyyy-mm-dd');
 }
 assert.equal(filteredSheet.H2.w, correctedPlan);
 assert.equal(String(XLSX.utils.sheet_to_json(filteredBook.Sheets['导出说明'], {header: 1}).find(row => row[0] === '数据版本')?.[1]), String(snapshot.revision));
 console.log('PASS 先筛选完整授权明细再分页，双列表头取交集，浏览器下载与表格一致');

 const after = await api('workspace/data');
 assert.equal(after.revision, before.revision);
 for (const key of ['orders', 'audits', 'attachments', 'ledgerImports', 'comments', 'reports', 'members']) assert.deepEqual(after[key], before[key], key);
 assert.deepEqual(requests, []);
 assert.deepEqual(errors, []);
 console.log('PASS 交期查看、筛选、关闭及导出未写入数据或留痕');
} catch (error) {
 if (logs) console.error(logs);
 throw error;
} finally {
 await browser?.close();
 if (server) {
  server.kill();
  await stopped;
 }
 assert.equal(path.dirname(dataDir), output);
 assert(path.basename(dataDir).startsWith('delivery-dashboard-browser-'));
 await fs.rm(dataDir, {recursive: true, force: true});
}
