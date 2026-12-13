import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import * as XLSX from 'xlsx';

const output = path.resolve('test-output');
await fs.mkdir(output, {recursive: true});
const dist = await fs.realpath(process.env.DOON_BUILD_DIR || path.join(output, 'ar-history-maintenance-build'));
assert(await fs.realpath(path.join(dist, 'server.mjs')) !== path.join(path.resolve('lan-dist'), 'server.mjs'), 'Use a local test build.');
const playwrightPath = process.env.DOON_PLAYWRIGHT_MODULE;
const {chromium} = await import(playwrightPath ? pathToFileURL(playwrightPath).href : 'playwright');
const port = await new Promise((resolve, reject) => {
 const listener = net.createServer();
 listener.on('error', reject);
 listener.listen(0, '127.0.0.1', () => {
  const {port} = listener.address();
  listener.close(error => error ? reject(error) : resolve(port));
 });
});
assert(![8787, 8797].includes(port));
const origin = `http://127.0.0.1:${port}`;
const dir = await fs.mkdtemp(path.join(output, 'ar-history-maintenance-browser-'));
const env = {
 ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(DOON_|SMTP_|IE_MAIL_)/i.test(key))),
 DOON_BUILD_DIR: dist, DOON_DATA_DIR: dir, DOON_HOST: '127.0.0.1', DOON_PORT: String(port),
 DOON_SERVER_MODE: 'internal', DOON_NO_AUTO_BACKUP: '1', DOON_SYNTHETIC_ONLY: '1',
 DOON_KINGDEE_READONLY_ENABLED: '0', DOON_KINGDEE_SALES_WRITE_ENABLED: '0', DOON_KINGDEE_SUPPLIER_SYNC_ENABLED: '0',
 DOON_KINGDEE_PENDING_SYNC_ENABLED: '0', DOON_STUDIO_SCHEDULES_ENABLED: '0',
};

const filename = '合成历史应收.xlsx';
const tabName = '历史应收维护';
const sourceSheet = '应付款';
const dataAction = 'workspace/ar-history-maintenance-data';
const uploadAction = 'workspace/ar-history-maintenance-upload';
const excluded = 'SYN-OTHER-SHEET-MUST-NOT-BE-INDEXED';
const longNote = '合成记录备注第一行\n完整备注第二行，包含来源、补充说明和靠后行查找凭据。';
const lastInvoice = 'SYN-AR-30';
const syntheticRowCount = 35;
const sourceRowCount = 38;
const displayedRowCount = sourceRowCount - 1;
const sourceHeaders = ['PAYMENT STATUS', 'CUSTOMER CODE', 'Due Date', 'Invoice Date', 'INVOICE NO', 'DEBIT (USD)', 'remark', 'Payment Terms', 'po/PL#'];
const legend = ['合成类别甲', '合成类别乙', '合成类别丙', '合成类别丁'];
const legendColors = ['75BD42', 'FCE6D5', 'FF0000', '7030A0'];
const subtotalColor = 'FFFF00';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const excelSerial = date => (Date.parse(date + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86_400_000;
const rgb = hex => `rgb(${hex.match(/../g).map(channel => parseInt(channel, 16)).join(', ')})`;
const pass = message => console.log(`PASS ${message}`);
let browser, server, stopped, logs = '';

function fixture() {
 const sheet = XLSX.utils.aoa_to_sheet([sourceHeaders]);
 const styles = new Map();
 const color = (address, rgb) => {
  styles.set(address, rgb);
  sheet[address] ||= {t: 's', v: 'SYNTHETIC-STYLE-STUB'};
 };
 const dateCell = (date, formula) => ({t: 'n', v: excelSerial(date), z: 'yyyy-mm-dd', ...(formula && {f: formula})});
 for (let index = 1; index <= 30; index++) {
  const row = index + 1;
  sheet[`B${row}`] = {t: 's', v: 'SYN-CUST-02'};
  sheet[`C${row}`] = index === 30 ? dateCell('2031-11-30', `+D${row}+30`) : dateCell('2031-11-29');
  sheet[`D${row}`] = dateCell('2031-10-31');
  sheet[`E${row}`] = {t: 's', v: `SYN-AR-${String(index).padStart(2, '0')}`};
  if (index !== 3) sheet[`F${row}`] = {t: 'n', v: index === 1 || index === 30 ? 945.125 : index === 2 ? 0 : index, z: '"US$"#,##0.00'};
  sheet[`G${row}`] = {t: 's', v: index === 30 ? longNote : '合成普通备注'};
  sheet[`H${row}`] = {t: 's', v: 'SYN-30-DAY-TERMS'};
  if (index === 30) sheet[`I${row}`] = {t: 's', v: 'SYN-PO-PL-30'};
 }
 sheet.B32 = {t: 's', v: 'SYN-CUST-02 小计'};
 sheet.F32 = {t: 'n', v: 20, f: 'SUBTOTAL(9,F2:F31)'};
 sheet.Q32 = {t: 'n', v: 0, f: 'SUBTOTAL(9,Q2:Q31)'};
 sheet.B33 = {t: 's', v: 'GRAND TOTAL'};
 sheet.F33 = {t: 'n', v: 20, f: 'SUBTOTAL(9,F2:F32)'};
 sheet.B34 = {t: 's', v: 'SYN-OTHER-SOURCE-ROW'};
 sheet.I34 = {t: 's', v: 'SYN-PO-WITHOUT-INVOICE'};
 sheet.B38 = {t: 's', v: 'SYN-OTHER-SOURCE-ROW-38'};
 sheet.B39 = {t: 's', v: 'SYN-LAST-SOURCE-ROW'};
 for (const [index, address] of ['J1', 'L1', 'N1', 'P1'].entries()) color(address, legendColors[index]);
 for (const [index, address] of ['K1', 'M1', 'O1', 'Q1'].entries()) sheet[address] = {t: 's', v: legend[index]};
 color('A2', legendColors[2]);
 for (const column of 'ABCDEFGH') color(`${column}5`, legendColors[0]);
 color('A6', legendColors[1]);
 color('A31', legendColors[3]);
 for (const column of 'ABCDEFGH') color(`${column}32`, subtotalColor);
 color('A33', legendColors[0]);
 for (const column of 'ABCDEFGH') color(`${column}36`, legendColors[1]);
 sheet['!rows'] = [];
 sheet['!rows'][36] = {hidden: true};
 sheet['!ref'] = 'A1:Q39';
 const workbook = XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(workbook, sheet, sourceSheet);
 XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([[excluded]]), '其他页');
 const archive = unzipSync(XLSX.write(workbook, {type: 'buffer', bookType: 'xlsx'}));
 const styleKey = 'xl/styles.xml', sheetKey = 'xl/worksheets/sheet1.xml';
 let styleXml = strFromU8(archive[styleKey]), sheetXml = strFromU8(archive[sheetKey]);
 const fillIndex = new Map(), styleIndex = new Map();
 styleXml = styleXml.replace(/<fills count="(\d+)">([\s\S]+?)<\/fills>/, (_, count, fills) => {
  let next = Number(count);
  for (const rgb of new Set(styles.values())) {
   fillIndex.set(rgb, next++);
   fills += `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  }
  return `<fills count="${next}">${fills}</fills>`;
 });
 styleXml = styleXml.replace(/<cellXfs count="(\d+)">([\s\S]+?)<\/cellXfs>/, (_, count, xfs) => {
  let next = Number(count);
  for (const [rgb, fillId] of fillIndex) {
   styleIndex.set(rgb, next++);
   xfs += `<xf numFmtId="0" fontId="0" fillId="${fillId}" borderId="0" xfId="0" applyFill="1"/>`;
  }
  return `<cellXfs count="${next}">${xfs}</cellXfs>`;
 });
 for (const [address, rgb] of styles) {
  const cellPattern = new RegExp(`<c r="${address}"[^>]*>([\\s\\S]*?)</c>`);
  assert(cellPattern.test(sheetXml), `Missing synthetic style cell ${address}`);
  sheetXml = sheetXml.replace(cellPattern, (_, content) => {
   const start = `<c r="${address}" s="${styleIndex.get(rgb)}"`;
   if (sheet[address].v === 'SYNTHETIC-STYLE-STUB') return `${start}/>`;
   return `${start}${sheet[address].t === 's' ? ' t="str"' : ''}>${content}</c>`;
  });
 }
 archive[styleKey] = strToU8(styleXml);
 archive[sheetKey] = strToU8(sheetXml);
 return Buffer.from(zipSync(archive));
}

async function api(action, {cookie, body, team} = {}) {
 return fetch(`${origin}/api/${action}`, {
  method: body === undefined ? 'GET' : 'POST',
  headers: {Origin: origin, ...(cookie && {Cookie: cookie}), ...(team && {'X-Workspace-Team': team}),
   ...(body !== undefined && !(body instanceof FormData) && {'Content-Type': 'application/json'})},
  body: body instanceof FormData ? body : JSON.stringify(body),
 });
}

async function ok(action, options) {
 const response = await api(action, options);
 const value = await response.json();
 assert.equal(response.status, 200, `${action}: ${value.error || response.status}`);
 return {value, cookie: response.headers.get('set-cookie')?.split(';', 1)[0] || options?.cookie};
}

async function login(username, initialPassword) {
 const {cookie} = await ok('auth/login', {body: {username, password: initialPassword}});
 return (await ok('auth/password', {cookie, body: {currentPassword: initialPassword, password: 'Synthetic-History-Final-2026!'}})).cookie;
}

async function openPage(cookie) {
 const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
 const equal = cookie.indexOf('=');
 await context.addCookies([{name: cookie.slice(0, equal), value: cookie.slice(equal + 1), url: origin}]);
 const page = await context.newPage();
 await page.goto(origin + '/ar-workspace');
 return page;
}

function readRecords() {
 const db = new DatabaseSync(path.join(dir, 'workspace.sqlite'), {readOnly: true});
 try {
  return db.prepare('SELECT id, kind, data FROM records ORDER BY id').all();
 } finally {
  db.close();
 }
}

function seedReader(memberId) {
 const db = new DatabaseSync(path.join(dir, 'workspace.sqlite'));
 try {
  const row = {id: 'synthetic-history-reader', kind: 'ar_access_grant', memberId, active: true, readOnly: true};
  db.prepare('INSERT INTO records(id, kind, data) VALUES(?, ?, ?)').run(row.id, row.kind, JSON.stringify(row));
  db.prepare("UPDATE workspace_revision SET revision = revision + 1 WHERE id = 'main'").run();
 } finally {
  db.close();
 }
}

function writeLegacyProjection(archiveId) {
 const db = new DatabaseSync(path.join(dir, 'workspace.sqlite'));
 try {
  db.exec('BEGIN IMMEDIATE');
  const read = db.prepare("SELECT id, kind, data FROM records WHERE id = ? OR (kind = 'ar_history_maintenance_rows' AND json_extract(data, '$.archiveId') = ?)");
  const update = db.prepare('UPDATE records SET data = ? WHERE id = ?');
  for (const record of read.all(archiveId, archiveId)) {
   const item = JSON.parse(record.data);
   if (record.kind === 'ar_history_maintenance_archive') delete item.sourceRowCount;
   else item.rows = item.rows.filter(row => row.kind !== 'blank');
   update.run(JSON.stringify(item), record.id);
  }
  db.prepare("UPDATE workspace_revision SET revision = revision + 1 WHERE id = 'main'").run();
  db.exec('COMMIT');
 } finally {
  db.close();
 }
}

async function waitForServer() {
 for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
  let response;
  try {response = await fetch(`${origin}/health`);} catch {}
  if (response?.ok) return;
  await new Promise(resolve => setTimeout(resolve, 100));
 }
 assert.fail('The isolated server did not start.');
}

async function uploadThroughBrowser(page, bytes, successMessage) {
 await page.getByRole('button', {name: '导入工作簿', exact: true}).click();
 const dialog = page.getByRole('dialog', {name: '导入历史应收', exact: true});
 await dialog.getByLabel('历史应收工作簿', {exact: true}).setInputFiles({
  name: filename, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: bytes,
 });
 await dialog.getByRole('button', {name: '确认导入', exact: true}).click();
 await page.getByText(successMessage, {exact: true}).waitFor();
 await dialog.waitFor({state: 'hidden'});
}

async function openFilter(page, column) {
 const name = `筛选${column}`;
 await page.getByRole('button', {name, exact: true}).click();
 return page.getByRole('dialog', {name, exact: true});
}

async function filterCondition(page, column, kind, operator, value) {
 const menu = await openFilter(page, column);
 await menu.getByRole('button', {name: '按条件筛选', exact: true}).click();
 await menu.getByLabel(`筛选${column}字段类型`, {exact: true}).selectOption(kind);
 await menu.getByLabel(`筛选${column}条件`, {exact: true}).selectOption(operator);
 if (value !== undefined) await menu.getByLabel(`筛选${column}起始值`, {exact: true}).fill(value);
 await menu.getByRole('button', {name: '确定', exact: true}).click();
 await menu.waitFor({state: 'hidden'});
}

const background = cell => cell.evaluate(node => getComputedStyle(node).backgroundColor);
const sourceCellBackground = (row, columnIndex) => background(row.getByRole('cell').nth(columnIndex + 1));
const rowNeutralBackground = row => background(row.getByRole('cell').last());

async function assertOrdinals(rows, count) {
 const labels = await rows.evaluateAll(elements => elements.map(row => row.cells[0].textContent.trim()));
 assert.deepEqual(labels, Array.from({length: count}, (_, index) => String(index + 1)));
}

function geometry(scrollRegion) {
 return scrollRegion.evaluate(element => {
  const regionTop = element.getBoundingClientRect().top;
  return {
   scrollTop: element.scrollTop,
   overflow: element.scrollHeight - element.clientHeight,
   headerTop: element.querySelector('thead th').getBoundingClientRect().top - regionTop,
   rowTop: element.querySelector('tr[data-row-kind]').getBoundingClientRect().top - regionTop,
  };
 });
}

try {
 const bytes = fixture(), sha256 = digest(bytes);
 execFileSync(process.execPath, [path.join(dist, 'manage.mjs'), 'init'], {env, stdio: 'pipe', windowsHide: true});
 const initial = (await fs.readFile(path.join(dir, '管理员首次登录.txt'), 'utf8')).match(/初始密码：([^\r\n]+)/)[1];
 server = spawn(process.execPath, [path.join(dist, 'server.mjs')], {env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
 server.stderr.on('data', chunk => {logs += chunk;});
 stopped = once(server, 'close');
 await waitForServer();
 const admin = await login('admin', initial);
 const firstPassword = 'Synthetic-History-Start-2026!';
 for (const [username, role] of [['ivy', 'finance'], ['history_outsider', 'viewer']]) {
  await ok('auth/accounts', {cookie: admin, body: {username, name: `Synthetic ${username}`, role, password: firstPassword, customers: []}});
 }
 const reader = await login('ivy', firstPassword), outsider = await login('history_outsider', firstPassword);
 const {value: {me}} = await ok('workspace/data?includeAudit=0', {cookie: reader});
 seedReader(me.id);
 const beforeImport = readRecords();

 browser = await chromium.launch({headless: true, ...(process.env.DOON_CHROMIUM_PATH ? {executablePath: process.env.DOON_CHROMIUM_PATH} : {channel: 'chrome'}), args: ['--no-proxy-server']});
 const page = await openPage(admin), errors = [];
 page.on('pageerror', error => errors.push(error.message));
 const tab = page.getByRole('button', {name: tabName, exact: true});
 await tab.waitFor();
 assert.equal(await tab.evaluate(button => button.previousElementSibling?.textContent?.trim()), '客户对账与核销');
 await tab.click();
 const region = page.getByRole('region', {name: tabName, exact: true});
 await region.getByText('暂无已导入的「应付款」工作表。', {exact: true}).waitFor();
 await uploadThroughBrowser(page, bytes, '「应付款」已导入。');
 const table = region.getByRole('table', {name: '历史应收明细', exact: true});
 await table.waitFor();
 const headers = await table.getByRole('columnheader').allTextContents();
 assert.deepEqual(headers.slice(0, sourceHeaders.length + 1), ['序号', ...sourceHeaders]);
 for (const helper of ['原行号', '原表颜色', '行类型', '操作']) assert(headers.indexOf(helper) > sourceHeaders.length, helper);
 const filterHeaders = [...sourceHeaders, '小计（Q列）', '原表颜色', '行类型', '原行号'];
 await table.getByRole('button', {name: '筛选原行号', exact: true}).waitFor();
 assert.equal(await table.getByRole('button', {name: /^筛选/}).count(), filterHeaders.length);
 for (const column of filterHeaders) {
  const menu = await openFilter(page, column);
  await menu.getByRole('searchbox', {name: `搜索${column}筛选值`, exact: true}).waitFor();
  assert(await menu.getByRole('checkbox').count() > 0, `无候选值：${column}`);
  await menu.getByRole('button', {name: '按条件筛选', exact: true}).waitFor();
  await menu.getByRole('button', {name: '取消', exact: true}).click();
  await menu.waitFor({state: 'hidden'});
 }
 assert.equal(await table.getByRole('button', {name: /^筛选(序号|操作)$/}).count(), 0);
 pass('实际逐一打开 13 个表头筛选，序号和操作列无筛选');
 const {value: snapshot} = await ok(dataAction, {cookie: admin});
 assert.equal(snapshot.archive.sheet, sourceSheet);
 assert.equal(snapshot.archive.sha256, sha256);
 assert.equal(snapshot.archive.rowCount, syntheticRowCount);
 assert.equal(snapshot.sourceRowCount, sourceRowCount);
 assert.equal(snapshot.sourceRange, 'A1:Q39');
 assert.deepEqual(snapshot.rows.filter(row => row.kind === 'blank').map(row => [row.row, row.hidden]), [[35, false], [36, false], [37, true]]);
 assert.deepEqual(snapshot.colorGroups.map(item => item.label), legend);
 assert(!JSON.stringify(snapshot).includes(excluded));
 const afterImport = readRecords();
 assert.deepEqual(afterImport.filter(row => !row.kind.startsWith('ar_history_maintenance_')), beforeImport);
 await uploadThroughBrowser(page, bytes, '该工作簿已归档，已打开原版本。');
 assert.deepEqual(readRecords(), afterImport);
 pass('打开对账旁的历史应收入口并上传，保留原表 A–I 列的列名、大小写和次序，隔离记录并核验原件哈希与重复导入');

 const rowFor = invoice => table.getByRole('row').filter({has: page.getByRole('button', {name: invoice, exact: true})});
 const dataRows = table.locator('tbody > tr[data-row-kind]');
 const scrollRegion = region.getByRole('region', {name: '历史应收表格横向滚动', exact: true});
 const matches = count => region.getByText(`匹配 ${count} / ${displayedRowCount} 条`, {exact: true});
 const last = page.getByRole('button', {name: lastInvoice, exact: true});
 await matches(displayedRowCount).waitFor();
 await region.getByText('工作表 应付款 · A1:Q39 · 表头下 38 行 · 35 行有内容', {exact: true}).waitFor();
 assert.equal(await dataRows.count(), displayedRowCount);
 assert.equal(await region.getByRole('button', {name: /^(上一页|下一页)$/}).count(), 0);
 await assertOrdinals(dataRows, displayedRowCount);
 const blankRows = table.locator('tr[data-row-kind="blank"]');
 assert.equal(await blankRows.count(), 2);
 const blankGap = blankRows.filter({has: page.getByRole('button', {name: '查看第 35 行详情', exact: true})});
 const coloredBlank = blankRows.filter({has: page.getByRole('button', {name: '查看第 36 行详情', exact: true})});
 assert.equal(await blankGap.getByRole('cell').nth(1).textContent(), '');
 assert.equal(await sourceCellBackground(coloredBlank, 0), rgb(legendColors[1]));
 assert.equal(await sourceCellBackground(coloredBlank, 7), rgb(legendColors[1]));
 assert.equal(await coloredBlank.getByRole('cell').nth(1).textContent(), '');
 const showHidden = region.getByRole('checkbox', {name: '显示原表隐藏行列', exact: true});
 await showHidden.check();
 const hiddenRow = blankRows.getByRole('button', {name: '查看第 37 行详情', exact: true});
 await hiddenRow.waitFor();
 await assertOrdinals(dataRows, sourceRowCount);
 await showHidden.uncheck();
 await hiddenRow.waitFor({state: 'hidden'});
 await assertOrdinals(dataRows, displayedRowCount);
 pass('显示源范围内的空白行和底色，原表隐藏空白行可按开关查看');

 await scrollRegion.evaluate(element => element.scrollTo(0, 0));
 await scrollRegion.scrollIntoViewIfNeeded();
 const beforeScroll = await geometry(scrollRegion);
 assert(beforeScroll.overflow > 350);
 const scrollBox = await scrollRegion.boundingBox();
 assert(scrollBox);
 await page.mouse.move(scrollBox.x + 20, scrollBox.y + 130);
 await page.mouse.wheel(0, 350);
 await page.waitForFunction(() => (document.querySelector('.ar-history-grid-scroll')?.scrollTop || 0) >= 250);
 const afterScroll = await geometry(scrollRegion);
 assert(Math.abs(beforeScroll.headerTop - afterScroll.headerTop) <= 2);
 assert(beforeScroll.rowTop - afterScroll.rowTop >= 250);
 const stickyFilter = table.getByRole('button', {name: '筛选PAYMENT STATUS', exact: true});
 const buttonBox = await stickyFilter.boundingBox();
 assert(buttonBox, 'Sticky filter must have a viewport position.');
 const point = {x: buttonBox.x + buttonBox.width / 2, y: buttonBox.y + buttonBox.height / 2};
 assert(await stickyFilter.evaluate((button, {x, y}) => button.contains(document.elementFromPoint(x, y)), point));
 await page.mouse.click(point.x, point.y);
 const stickyMenu = page.getByRole('dialog', {name: '筛选PAYMENT STATUS', exact: true});
 await stickyMenu.getByRole('searchbox', {name: '搜索PAYMENT STATUS筛选值', exact: true}).waitFor();
 const openScroll = await geometry(scrollRegion);
 assert(openScroll.scrollTop >= 250, `Opening sticky filter moved vertical scroll to ${openScroll.scrollTop}.`);
 await stickyMenu.getByRole('button', {name: '取消', exact: true}).click();
 await stickyMenu.waitFor({state: 'hidden'});
 await scrollRegion.evaluate(element => element.scrollTo(0, 0));
 pass('实际纵向滚动时原表表头停在滚动区顶部，仍可操作筛选');

 await last.waitFor();
 const lastRowName = '查看第 39 行详情';
 await dataRows.last().getByRole('button', {name: lastRowName, exact: true}).click();
 const endDetail = page.getByRole('dialog', {name: '历史应收详情', exact: true});
 await endDetail.getByText('SYN-LAST-SOURCE-ROW', {exact: true}).waitFor();
 await page.keyboard.press('Escape');
 await endDetail.waitFor({state: 'hidden'});
 await (await openFilter(page, '原行号')).getByRole('button', {name: '降序 (Z→A)', exact: true}).click();
 await dataRows.first().getByRole('button', {name: lastRowName, exact: true}).waitFor();
 await assertOrdinals(dataRows, displayedRowCount);
 await (await openFilter(page, '原行号')).getByRole('button', {name: '升序 (A→Z)', exact: true}).click();
 await dataRows.last().getByRole('button', {name: lastRowName, exact: true}).waitFor();
 pass('同一页显示全部可见行并可打开最后一条，排序后仍按当前顺序连续编号');

 await page.mouse.move(1, 1);
 await table.evaluate(async element => {
  await Promise.allSettled(element.getAnimations({subtree: true})
   .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
   .map(animation => animation.finished));
 });
 const green = rowFor('SYN-AR-04'), unmarked = rowFor('SYN-AR-02');
 const neutral = await rowNeutralBackground(unmarked);
 assert.equal(await sourceCellBackground(unmarked, 8), neutral);
 assert.equal(await sourceCellBackground(unmarked, 0), neutral);
 assert(![...legendColors, subtotalColor].map(rgb).includes(neutral));
 assert.equal(await sourceCellBackground(green, 0), rgb(legendColors[0]));
 assert.equal(await sourceCellBackground(green, 7), rgb(legendColors[0]));
 assert.equal(await sourceCellBackground(green, 8), await rowNeutralBackground(green));
 for (const [invoice, color] of [['SYN-AR-05', legendColors[1]], ['SYN-AR-01', legendColors[2]]]) {
  const row = rowFor(invoice);
  assert.equal(await sourceCellBackground(row, 0), rgb(color));
  assert.notEqual(await sourceCellBackground(row, 1), await rowNeutralBackground(row));
 }
 await rowFor(lastInvoice).getByText(legend[3], {exact: true}).waitFor();
 assert.equal(await sourceCellBackground(rowFor(lastInvoice), 0), rgb(legendColors[3]));
 assert.notEqual(await sourceCellBackground(rowFor(lastInvoice), 1), await rowNeutralBackground(rowFor(lastInvoice)));
 await table.getByText('客户小计', {exact: true}).waitFor();
 await table.getByText('总计', {exact: true}).waitFor();
 assert.equal(await table.getByText('其他原表行', {exact: true}).count(), 3);
 const subtotal = table.locator('tr[data-row-kind="subtotal"]');
 assert.equal(await sourceCellBackground(subtotal, 0), rgb(subtotalColor));
 assert.equal(await sourceCellBackground(subtotal, 5), rgb(subtotalColor));
 assert.notEqual(await sourceCellBackground(subtotal, 8), rgb(subtotalColor));
 pass('四种原表图例与客户小计直接绘制单元格底色，未标色的单元格仍为中性色');
 const grouped = region.getByRole('checkbox', {name: '按原表颜色分组', exact: true});
 await grouped.check();
 await dataRows.first().getByText(legend[0], {exact: true}).waitFor();
 const colorMenu = await openFilter(page, '原表颜色');
 await colorMenu.getByRole('button', {name: '全不选', exact: true}).click();
 await colorMenu.getByRole('checkbox', {name: legend[0], exact: true}).check();
 await colorMenu.getByRole('checkbox', {name: legend[3], exact: true}).check();
 await colorMenu.getByRole('button', {name: '确定', exact: true}).click();
 await matches(2).waitFor();
 await last.waitFor();
 await assertOrdinals(dataRows, 2);
 await table.getByRole('button', {name: '清除全部筛选', exact: true}).click();
 await grouped.uncheck();
 await matches(displayedRowCount).waitFor();
 pass('颜色分组与颜色多选保留小计、总计及其他原表行，筛选后序号重新连续排列');

 const remark = await openFilter(page, 'remark');
 await remark.getByRole('searchbox', {name: '搜索remark筛选值', exact: true}).fill('靠后行查找凭据');
 await remark.getByRole('button', {name: '仅选搜索结果', exact: true}).click();
 await remark.getByRole('button', {name: '确定', exact: true}).click();
 await matches(1).waitFor();
 await last.waitFor();
 await table.getByRole('button', {name: '清除全部筛选', exact: true}).click();
 await filterCondition(page, 'DEBIT (USD)', 'number', 'equals', '0');
 await matches(1).waitFor();
 await table.getByRole('button', {name: 'SYN-AR-02', exact: true}).waitFor();
 assert.equal(await table.getByRole('button', {name: 'SYN-AR-03', exact: true}).count(), 0);
 await table.getByRole('button', {name: '清除全部筛选', exact: true}).click();
 await filterCondition(page, 'DEBIT (USD)', 'blank', 'empty');
 await matches(6).waitFor();
 assert.equal(await blankRows.count(), 2);
 assert.equal(await table.getByRole('button', {name: 'SYN-AR-02', exact: true}).count(), 0);
 await table.getByRole('button', {name: '清除全部筛选', exact: true}).click();
 await filterCondition(page, 'DEBIT (USD)', 'number', 'equals', '945.125');
 await matches(2).waitFor();
 await filterCondition(page, 'Due Date', 'date', 'equals', '2031-11-30');
 await matches(1).waitFor();
 await last.waitFor();
 await assertOrdinals(dataRows, 1);
 pass('备注查到靠后行，金额区分零与空白，未舍入金额与日期组合筛选正确');

 await last.click();
 const detail = page.getByRole('dialog', {name: '历史应收详情', exact: true});
 await detail.waitFor();
 const detailText = await detail.innerText();
 assert.deepEqual((await detail.locator('dt').allTextContents()).slice(0, sourceHeaders.length).map(label => label.replace(/ [A-I]31$/, '')), sourceHeaders);
 assert(detailText.includes(longNote));
 assert(detailText.includes('SYN-PO-PL-30'));
 assert(detailText.includes('=+D31+30'));
 assert(detailText.includes('第 31 行'));
 await page.keyboard.press('Escape');
 await detail.waitFor({state: 'hidden'});
 await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'SYN-AR-30');
 const source = region.getByRole('button', {name: filename, exact: true});
 await source.click();
 const sourceDetail = page.getByRole('dialog', {name: '历史应收原件', exact: true});
 await sourceDetail.getByText(sha256, {exact: true}).waitFor();
 const downloadEvent = page.waitForEvent('download');
 await sourceDetail.getByRole('button', {name: '下载完整原工作簿', exact: true}).click();
 const download = await downloadEvent;
 const original = await fs.readFile(await download.path());
 assert.equal(download.suggestedFilename(), filename);
 assert.equal(digest(original), sha256);
 const originalBook = XLSX.read(original, {type: 'buffer'});
 assert.equal(originalBook.Sheets['其他页'].A1.v, excluded);
 await sourceDetail.getByRole('button', {name: '关闭', exact: true}).click();
 await sourceDetail.waitFor({state: 'hidden'});
 assert.deepEqual(readRecords(), afterImport);
 pass('点发票号核对长备注、原行和公式，Esc 归还焦点，下载原件字节一致，查阅未写入业务记录');

 await filterCondition(page, 'Due Date', 'date', 'equals', '2031-12-01');
 await matches(0).waitFor();
 await table.getByText('当前条件没有匹配的原表行。', {exact: true}).waitFor();
 await assertOrdinals(dataRows, 0);
 await table.getByRole('button', {name: '清除全部筛选', exact: true}).click();
 await matches(displayedRowCount).waitFor();
 await assertOrdinals(dataRows, displayedRowCount);
 pass('无匹配时显示空态，清除筛选后恢复完整行和序号');

 const readPage = await openPage(reader);
 await readPage.getByRole('button', {name: tabName, exact: true}).click();
 await readPage.getByRole('button', {name: 'SYN-AR-01', exact: true}).click();
 await readPage.getByRole('dialog', {name: '历史应收详情', exact: true}).waitFor();
 assert.equal(await readPage.getByRole('button', {name: '导入工作簿', exact: true}).count(), 0);
 const readOnlyUpload = new FormData();
 readOnlyUpload.set('file', new File([bytes], filename));
 assert.equal((await api(uploadAction, {cookie: reader, body: readOnlyUpload})).status, 403);
 assert.equal((await api(dataAction, {cookie: outsider})).status, 403);
 assert.equal((await api(dataAction, {cookie: admin, team: 'synthetic-other-scope'})).status, 403);
 const fileAction = `workspace/ar-history-maintenance-file?id=${encodeURIComponent(snapshot.archive.id)}`;
 assert.equal((await api(fileAction, {cookie: outsider})).status, 403);
 assert.deepEqual(readRecords(), afterImport);
 assert.deepEqual(errors, []);
 pass('公司只读账号可点详情且无法导入，未授权账号和组范围无法读取原件数据');

 await page.setViewportSize({width: 760, height: 950});
 await scrollRegion.waitFor();
 assert(await scrollRegion.evaluate(element => element.scrollWidth > element.clientWidth));
 assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
 pass('窄视口的横向滚动局限在表格区域');

 writeLegacyProjection(snapshot.archive.id);
 const storedLegacy = readRecords();
 const {value: legacy} = await ok(dataAction, {cookie: admin});
 assert.deepEqual(legacy, snapshot);
 assert.deepEqual(readRecords(), storedLegacy);
 const legacyPage = await openPage(admin);
 await legacyPage.getByRole('button', {name: tabName, exact: true}).click();
 const legacyTable = legacyPage.getByRole('table', {name: '历史应收明细', exact: true});
 const legacyBlank = legacyTable.getByRole('row').filter({has: legacyPage.getByRole('button', {name: '查看第 36 行详情', exact: true})});
 await legacyBlank.waitFor();
 assert.equal(await sourceCellBackground(legacyBlank, 0), rgb(legendColors[1]));
 assert.deepEqual(readRecords(), storedLegacy);
 pass('旧批次从原件还原空白坐标、隐藏状态及填色，旧数据库记录无须修改');

 const total = snapshot.rows.find(row => row.kind === 'total');
 const debit = total.cells.find(cell => cell.column === 6);
 const archiveId = snapshot.archive.id;
 const edit = {id: archiveId + '_total_correction', kind: 'ar_history_maintenance_total_correction', archiveId, sha256,
  row: total.row, originalFormula: debit.formula, originalValue: debit.cachedValue, formula: 'SUM(20,3)', value: 23, display: 'US$23.00'};
 const db = new DatabaseSync(path.join(dir, 'workspace.sqlite'));
 try {
  db.prepare('INSERT INTO records VALUES(?,?,?)').run(edit.id, edit.kind, JSON.stringify(edit));
  db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'").run();
 } finally {db.close();}
 const corrected = await openPage(admin);
 await corrected.getByRole('button', {name: tabName, exact: true}).click();
 await corrected.getByText('已更正', {exact: true}).waitFor();
 await corrected.getByRole('button', {name: '查看第 ' + total.row + ' 行详情', exact: true}).click();
 const correctionDetail = corrected.getByRole('dialog', {name: '历史应收详情', exact: true});
 await correctionDetail.getByText('=SUM(20,3)', {exact: true}).waitFor();
 await correctionDetail.getByText('原表总计 ' + debit.display, {exact: true}).waitFor();
 await correctionDetail.getByText('=' + debit.formula, {exact: true}).waitFor();
 assert.deepEqual(readRecords().filter(item => item.id !== edit.id), storedLegacy);
 pass('总计更正仅显示在对应原表批次，原公式、原值与旧存档保留');
} catch (error) {
 if (logs) console.error(logs);
 throw error;
} finally {
 try {
  if (browser) await browser.close();
 } finally {
  if (server) {server.kill(); await stopped;}
  const resolved = await fs.realpath(dir);
  assert.equal(path.dirname(resolved), await fs.realpath(output));
  assert(path.basename(resolved).startsWith('ar-history-maintenance-browser-'));
  await fs.rm(resolved, {recursive: true, force: true});
 }
}
