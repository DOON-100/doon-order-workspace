// Exercise the dynamic order table against an isolated native server and synthetic orders.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import * as XLSX from 'xlsx';

const output = await fs.realpath('test-output');
const dist = await fs.realpath(process.env.DOON_BUILD_DIR || path.join(output, 'delivery-month-build'));
assert(dist.startsWith(output + path.sep), 'Use an isolated build inside test-output.');
const {chromium} = await import(process.env.DOON_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href : 'playwright');
const port = await new Promise((resolve, reject) => {
 const socket = net.createServer();
 socket.on('error', reject);
 socket.listen(0, '127.0.0.1', () => {
  const {port} = socket.address();
  socket.close(error => error ? reject(error) : resolve(port));
 });
});
assert(![8787, 8797].includes(port), 'Use an isolated test port.');
const origin = `http://127.0.0.1:${port}`;
const dataDir = await fs.mkdtemp(path.join(output, 'delivery-month-browser-'));
const env = {
 ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^DOON_/i.test(name))),
 DOON_DATA_DIR: dataDir, DOON_BUILD_DIR: dist, DOON_HOST: '127.0.0.1', DOON_PORT: String(port),
 DOON_SERVER_MODE: 'internal', DOON_NO_AUTO_BACKUP: '1', DOON_SYNTHETIC_ONLY: '1',
};
const admin = {};
const orderA = 'SYN-V-001', orderB = 'SYN-V-002', external = 'SYN-V-003', standard = 'SYN-V-004';
const monthKey = 'V · 交期月';
let server, serverDone, browser, logs = '';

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

function workbookForm(sheet, name) {
 const book = XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book, sheet, name);
 const form = new FormData();
 form.set('file', new File([XLSX.write(book, {type: 'buffer', bookType: 'xlsx'})], 'synthetic-delivery-month.xlsx'));
 return form;
}

async function seedOrders() {
 const cells = {I3: '订单号', M3: '订单数量', BF3: '包装入仓数量'};
 for (const [index, number] of [orderA, orderB, external].entries()) {
  for (const [col, value] of Object.entries({
   A: number === external ? '合成外发工厂' : '度昂', C: 'SYN-V-CUSTOMER', I: number,
   J: '合成款号', M: 50, U: '2026-12-20', AB: '保留的合成备注', AP: '2026-12-16', BB: '2026-12-17', BF: 0,
  })) cells[col + (index + 4)] = value;
 }
 const sheet = Object.fromEntries(Object.entries(cells).map(([address, v]) => [address, {t: typeof v === 'number' ? 'n' : 's', v}]));
 const ledgerForm = workbookForm({...sheet, '!ref': 'A1:BF6'}, '动态表');
 ledgerForm.set('mode', 'active');
 let ledger = await api('workspace/ledger-preview', ledgerForm);
 while (ledger.status !== '已完成') ledger = await api('workspace/ledger-commit', {id: ledger.id, offset: ledger.offset});

 const standardForm = workbookForm(XLSX.utils.aoa_to_sheet([
  ['订单号', '客户', '图纸编号', '色号', '镜片类型', '订单数量'],
  [standard, 'SYN-V-CUSTOMER', '合成普通款号', 'C1', '白片', 50],
 ]), 'Orders');
 standardForm.set('mapping', JSON.stringify({orderNo: '订单号', customer: '客户', drawing: '图纸编号', color: '色号', lens: '镜片类型', quantity: '订单数量'}));
 const preview = await api('workspace/preview', standardForm);
 assert.equal(preview.rows[0].status, 'new');
 await api('workspace/commit-import', {id: preview.id, selected: [preview.rows[0].index]});
}

async function signIn(username) {
 const session = {};
 const first = 'Synthetic-V-Initial-2026!', personal = 'Synthetic-V-Personal-2026!';
 await api('auth/accounts', {username, name: `合成测试 ${username}`, role: username==='it_admin'?'admin':'pmc', password: first, customers: []});
 await api('auth/login', {username, password: first}, session);
 await api('auth/password', {currentPassword: first, password: personal}, session);
 const context = await browser.newContext({viewport: {width: 1536, height: 960}});
 const split = session.cookie.indexOf('=');
 await context.addCookies([{name: session.cookie.slice(0, split), value: session.cookie.slice(split + 1), url: origin, httpOnly: true, sameSite: 'Strict'}]);
 const page = await context.newPage();
 await page.goto(`${origin}/orders`);
 await page.getByRole('button', {name: '显示列', exact: true}).click();
 await page.getByRole('menuitemcheckbox', {name: monthKey, exact: true}).click();
 await page.locator('.order-table thead').getByRole('button', {name: monthKey, exact: true}).waitFor();
 return page;
}

function row(page, number) {return page.locator('.order-table tbody tr').filter({hasText: number});}
function editButton(page, number) {return row(page, number).getByRole('button', {name: new RegExp(`^${number} 当前交期月 `)});}
function editor(page, number) {return row(page, number).getByRole('textbox', {name: `${number} 交期月`, exact: true});}
async function orders() {return (await api('workspace/data')).orders;}

try {
 execFileSync(process.execPath, [path.join(dist, 'manage.mjs'), 'init'], {env, stdio: 'pipe', windowsHide: true});
 const initial = (await fs.readFile(path.join(dataDir, '管理员首次登录.txt'), 'utf8')).match(/初始密码：([^\n]+)/)[1];
 server = spawn(process.execPath, [path.join(dist, 'server.mjs')], {env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
 server.stderr.on('data', chunk => {logs += chunk;});
 server.on('error', error => {logs += error.message;});
 serverDone = new Promise(resolve => server.once('close', resolve));
 let status;
 for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
  try {status = JSON.parse(await fs.readFile(path.join(dataDir, 'server-status.json'), 'utf8')); break;} catch {}
  await new Promise(resolve => setTimeout(resolve, 100));
 }
 assert.equal(status?.pid, server.pid, 'The isolated server must own its test port.');
 await api('auth/login', {username: 'admin', password: initial});
 await api('auth/password', {currentPassword: initial, password: 'Synthetic-V-Admin-2026!'});
 await seedOrders();
 const before = await orders();
 assert.equal(before.length, 4);
 assert(before.every(order => !order.ledger?.columns.V && !order.extra[monthKey]));

 browser = await chromium.launch({headless: true, ...(process.env.DOON_CHROMIUM_PATH ? {executablePath: process.env.DOON_CHROMIUM_PATH} : {channel: 'chrome'}), args: ['--no-proxy-server']});
 const page = await signIn('candy');
 for (const number of [external, standard]) {
  await row(page, number).waitFor();
  assert.equal(await editButton(page, number).count(), 0, `${number} must display V as read-only.`);
 }
 const other = await signIn('other_pmc');
 await row(other, orderA).waitFor();
 assert.equal(await editButton(other, orderA).count(), 0, 'Other PMC accounts must display V as read-only.');
 console.log('PASS V is available when every order is blank; unsupported orders and other PMC accounts are read-only.');

 assert.match(await page.locator('.order-table tbody tr').first().innerText(), new RegExp(orderA), 'Filtering must put B in the same first position previously occupied by A.');
 await editButton(page, orderA).click();
 await editor(page, orderA).fill('26-8');
 await page.getByRole('textbox', {name: '搜索订单', exact: true}).fill(orderB);
 await row(page, orderA).waitFor({state: 'detached'});
 await editButton(page, orderB).waitFor();
 assert.equal(await editor(page, orderB).count(), 0, 'B must not inherit the textbox or draft when A is filtered out.');
 assert.deepEqual(await orders(), before, 'Filtering and typing do not write to a record.');

 await editButton(page, orderB).click();
 assert.equal(await editor(page, orderB).inputValue(), '');
 await editor(page, orderB).fill('2027-01');
 const [saved] = await Promise.all([
  page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspace/pmc-save' && response.request().method() === 'POST'),
  editor(page, orderB).press('Enter'),
 ]);
 assert.equal(saved.status(), 200);
 const original = before.find(order => order.orderNo === orderB);
 assert.deepEqual(saved.request().postDataJSON().changes.map(({id, col}) => ({id, col})), [{id: original.id, col: 'V'}]);
 await editButton(page, orderB).filter({hasText: '27-1'}).waitFor();
 const after = await orders();
 assert.deepEqual(after.filter(order => order.id !== original.id), before.filter(order => order.id !== original.id));
 const changed = after.find(order => order.id === original.id);
 assert.deepEqual(changed, {
  ...original, version: original.version + 1, updatedAt: changed.updatedAt, updatedBy: changed.updatedBy,
  extra: {...original.extra, [monthKey]: '27-1'}, ledger: {...original.ledger, columns: {...original.ledger.columns, V: '27-1'}},
 });
 console.log('PASS Filtering does not transfer a draft to another order. Enter saves only order B and only its V column.');

 await editButton(page, orderB).click();
 await editor(page, orderB).fill('');
 await row(page, orderB).getByRole('button', {name: '保存交期月', exact: true}).click();
 await editButton(page, orderB).filter({hasText: '—'}).waitFor();
 const cleared = (await orders()).find(order => order.id === original.id);
 assert.deepEqual(cleared, {
  ...original, version: original.version + 2, updatedAt: cleared.updatedAt, updatedBy: cleared.updatedBy,
  extra: {...original.extra, [monthKey]: ''}, ledger: {...original.ledger, columns: {...original.ledger.columns, V: ''}},
 });
 console.log('PASS The save button clears V and preserves all other order fields.');

 const pmcRow=(target,number)=>target.locator('.pmc-sheet tr[data-line-id]').filter({hasText:number});
 const pmcCell=(target,number)=>pmcRow(target,number).getByRole('button',{name:/^原表.*行 交期月：/});
 const pmcEditor=(target,number)=>pmcRow(target,number).getByRole('textbox',{name:/^编辑 .* 交期月$/});
 async function setMonth(target,number,value,expectedStatus=200){
  await pmcCell(target,number).click();await pmcEditor(target,number).fill(value);
  const [response]=await Promise.all([target.waitForResponse(r=>new URL(r.url()).pathname==='/api/workspace/pmc-save'&&r.request().method()==='POST'),target.getByLabel('搜索PMC总表',{exact:true}).click()]);
  assert.equal(response.status(),expectedStatus);return response;
 }
 await page.goto(origin+'/pmc');
 const response=await setMonth(page,orderA,'2027-03');assert.equal(response.request().postDataJSON().changes[0].col,'V');
 await pmcCell(page,orderA).filter({hasText:'27-3'}).waitFor();
 const tester=await signIn('it_admin');assert.equal(await editButton(tester,orderA).count(),1,'it_admin can edit V in the order list too');
 await tester.goto(origin+'/pmc');
 assert.equal(await pmcCell(tester,standard).isDisabled(),true);
 await setMonth(tester,orderB,'2027-04');await pmcCell(tester,orderB).filter({hasText:'27-4'}).waitFor();
 await tester.reload();await pmcCell(tester,orderB).filter({hasText:'27-4'}).waitFor();
 await setMonth(tester,orderB,'27-13',400);
 const conflict=tester.locator('.pmc-conflict');await conflict.waitFor();assert.match(await conflict.innerText(),/27-13/);assert.match(await conflict.innerText(),/27-4/);
 await conflict.getByRole('button',{name:'继续编辑',exact:true}).click();await pmcEditor(tester,orderB).fill('2027-05');
 await tester.getByLabel('搜索PMC总表',{exact:true}).click();await pmcCell(tester,orderB).filter({hasText:'27-5'}).waitFor();await conflict.waitFor({state:'detached'});
 await other.goto(origin+'/pmc');assert.equal(await pmcCell(other,orderA).isDisabled(),true,'Other PMC accounts cannot edit V');
 await tester.getByRole('button',{name:'筛选交期月',exact:true}).click();const filter=tester.getByRole('dialog',{name:'筛选交期月',exact:true});await filter.getByRole('button',{name:'27-5',exact:true}).click();
 assert.equal(await tester.locator('.pmc-sheet tr[data-line-id]').count(),1);assert.match(await tester.locator('.pmc-sheet tr[data-line-id]').innerText(),new RegExp(orderB));
 console.log('PASS PMC: candy and it_admin save V, reload persists it, other accounts are read-only, invalid input stays visible, correction and V filtering work.');

 await tester.getByRole('button',{name:'清除筛选',exact:true}).click();
 let releaseRead,signalRead,finishRead;
 const readGate=new Promise(resolve=>{releaseRead=resolve;}),readStarted=new Promise(resolve=>{signalRead=resolve;}),readFinished=new Promise(resolve=>{finishRead=resolve;});
 let firstRead=true;
 const delayedRead=async route=>{
  if(!firstRead){await route.continue();return;}
  firstRead=false;const response=await route.fetch();signalRead();
  try{await readGate;await route.fulfill({response});}catch{}finally{finishRead();}
 };
 await tester.route('**/api/workspace/data',delayedRead);
 try{
  await setMonth(tester,orderA,'27-6');await pmcCell(tester,orderA).filter({hasText:'27-6'}).waitFor();
  await Promise.race([readStarted,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Background read did not start')),8000))]);
  const first=(await orders()).find(o=>o.orderNo===orderA);assert.equal(first.ledger.columns.V,'27-6');
  const fresh=tester.waitForResponse(async response=>new URL(response.url()).pathname==='/api/workspace/data'&&response.status()===200&&(await response.json()).orders.some(o=>o.orderNo===orderB&&o.ledger?.columns.V==='27-7'));
  const began=Date.now();await setMonth(tester,orderB,'27-7');await pmcCell(tester,orderB).filter({hasText:'27-7'}).waitFor();
  assert.equal((await orders()).find(o=>o.orderNo===orderB).ledger.columns.V,'27-7','Second write must be durable while the first background read is held');
  console.log('PASS Sequential saves finish while background refresh is paused; second save ms: '+(Date.now()-began));
  releaseRead();await readFinished;await fresh;await pmcCell(tester,orderB).filter({hasText:'27-7'}).waitFor();
 }finally{releaseRead();await tester.unroute('**/api/workspace/data',delayedRead);}
 const failedRead=route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic background refresh failure'})});
 await tester.route('**/api/workspace/data',failedRead);
 try{
  await setMonth(tester,orderB,'27-8');await pmcCell(tester,orderB).filter({hasText:'27-8'}).waitFor();
  await tester.getByRole('alert').filter({hasText:'数据已保存，但后台刷新未完成'}).waitFor();
  assert.equal(await tester.locator('.pmc-conflict').count(),0,'A failed refresh must not turn a successful write into an unsaved draft');
  assert.doesNotMatch(await tester.locator('.pmc-sheet-status').innerText(),/待保存/);
  assert.equal((await orders()).find(o=>o.orderNo===orderB).ledger.columns.V,'27-8');
 }finally{await tester.unroute('**/api/workspace/data',failedRead);}
 console.log('PASS Late refreshes cannot revert a newer saved value; failed background refresh preserves saved data and reports a refresh warning only.');
} catch (error) {
 if (logs) console.error(logs);
 throw error;
} finally {
 await browser?.close();
 if (server) {server.kill(); await serverDone;}
 await fs.rm(dataDir, {recursive: true, force: true});
}
