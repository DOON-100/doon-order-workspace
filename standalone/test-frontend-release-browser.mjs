import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {API_VERSION, verifyClient, writeClientManifest} from './frontend-release.mjs';

const output = await fs.realpath('test-output');
async function isolated(folder) {
  assert(folder, 'Specify DOON_BUILD_DIR under test-output');
  const dir = await fs.realpath(folder);
  assert(dir.startsWith(output + path.sep));
  return dir;
}
const backend = await isolated(process.env.DOON_BUILD_DIR);
const client = await isolated(process.env.DOON_TEST_CLIENT_DIR || path.join(backend, 'client'));
const baseline = process.env.DOON_TEST_CLIENT_DIR ? 'original' : 'bundled';
const modulePath = process.env.DOON_PLAYWRIGHT_MODULE;
const {chromium} = await import(modulePath ? pathToFileURL(path.resolve(modulePath)).href : 'playwright');
await verifyClient(client);
const socket = createServer();
const port = await new Promise((resolve, reject) => {
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const assigned = socket.address().port;
    socket.close(error => error ? reject(error) : resolve(assigned));
  });
});
assert(![8787,8797].includes(port));
const origin = 'http://127.0.0.1:' + port;
const temp = await fs.mkdtemp(path.join(output, 'split-browser-'));
const data = path.join(temp, 'data');
const releaseRoot = path.join(temp, 'releases');
const next = path.join(temp, 'candidate');
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:DOON_|SMTP_|IE_MAIL_)/i.test(name))),
  DOON_PORT:String(port), DOON_HOST:'127.0.0.1', DOON_DATA_DIR:data, DOON_NO_AUTO_BACKUP:'1',
  DOON_FRONTEND_RELEASE_DIR:releaseRoot,
};
const run = (file, ...args) => execFileSync(process.execPath, [path.join(backend, file), ...args], {env, windowsHide:true, stdio:'pipe'});
const release = (version, source) => run('frontend-release.mjs', source ? 'publish' : 'activate', '--root', releaseRoot, '--version', version, ...source ? ['--client-dir', source] : []);
const status = async () => JSON.parse(await fs.readFile(path.join(data, 'server-status.json'), 'utf8'));
const errors = [];
let server, browser, stopped;
try {
  await fs.mkdir(releaseRoot);
  if (baseline !== 'bundled') release(baseline, client);
  await fs.cp(client, next, {recursive:true, filter:name => path.basename(name) !== 'frontend-build.json'});
  const js = 'document.documentElement.dataset.releaseTest="candidate"';
  const marker = 'assets/synthetic-' + createHash('sha256').update(js).digest('hex').slice(0,12) + '.js';
  await fs.writeFile(path.join(next, marker), js, {flag:'wx'});
  const index = path.join(next, 'index.html');
  await fs.writeFile(index, (await fs.readFile(index, 'utf8')).replace('</body>', '<script src="/' + marker + '"></script></body>'));
  await writeClientManifest(next);
  run('manage.mjs', 'init');
  const initial = (await fs.readFile(path.join(data, '管理员首次登录.txt'), 'utf8')).match(/初始密码：([^\r\n]+)/)?.[1];
  assert(initial);
  server = spawn(process.execPath, [path.join(backend, 'server.mjs')], {env, stdio:'ignore', windowsHide:true});
  stopped = new Promise(resolve => server.once('close', resolve));
  let before;
  for (let i=0; i<200 && server.exitCode===null; i++) {
    try { before = await status(); break; } catch { await delay(100); }
  }
  assert(before, 'Isolated API failed to start');
  browser = await chromium.launch({
    headless:true, args:['--no-proxy-server'],
    ...(process.env.DOON_CHROMIUM_PATH ? {executablePath:process.env.DOON_CHROMIUM_PATH} : {}),
  });
  const context = await browser.newContext({viewport:{width:1440,height:1000}});
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const page = await context.newPage();
  await page.goto(origin + '/login');
  await page.getByLabel('登录账号').fill('admin');
  await page.getByLabel('登录密码').fill(initial);
  await page.getByRole('button', {name:'登录', exact:true}).click();
  await page.getByRole('heading', {name:'设置个人密码', exact:true}).waitFor();
  const password = 'Synthetic-' + randomBytes(20).toString('hex') + '!9';
  await page.getByLabel('当前密码').fill(initial);
  await page.getByPlaceholder('至少 12 位字符', {exact:true}).fill(password);
  await page.getByPlaceholder('再次输入新密码', {exact:true}).fill(password);
  await page.getByRole('button', {name:'保存密码并进入', exact:true}).click();
  await page.locator('#workspace-navigation').waitFor();
  async function open(version) {
    const tab = await context.newPage();
    const document = await tab.goto(origin + '/department');
    assert.equal(document.headers()['x-doon-frontend-version'], version);
    assert.equal(document.headers()['x-doon-api-version'], String(API_VERSION));
    assert.equal(document.headers()['cache-control'], 'no-store');
    assert.equal(await tab.locator('html').getAttribute('data-release-test'), version === 'next' ? 'candidate' : null);
    await tab.locator('[data-department-id="production"]').waitFor();
    assert.deepEqual(await status(), before);
    assert.equal((await context.request.get(origin + '/health').then(r => r.json())).apiVersion, API_VERSION);
    assert.equal((await context.request.get(origin + '/api/auth/session').then(r => r.json())).user.username, 'admin');
    return tab;
  }
  async function navigate(tab) {
    const start = await tab.evaluate(() => performance.timeOrigin);
    const group = tab.locator('[data-department-id="production"]');
    const toggle = group.locator('.department-navigation-toggle');
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await group.locator('[data-nav-id="mes-dashboard"]').click();
    await tab.waitForURL('**/mes-dashboard');
    await tab.getByRole('heading', {name:'MES 看板', exact:true}).waitFor();
    await tab.getByText('尚无成功同步快照', {exact:true}).first().waitFor();
    assert.equal(await tab.evaluate(() => performance.timeOrigin), start);
  }
  const oldTab = await open(baseline);
  release('next', next);
  const newTab = await open('next');
  await navigate(oldTab);
  release(baseline);
  await open(baseline);
  await navigate(newTab);
  assert.equal(await (await context.request.get(origin + '/' + marker)).text(), js);
  assert.deepEqual(errors, []);
  console.log('PASS ' + baseline + ' → next → ' + baseline + ', MES navigation from both old tabs, stable process and session');
} finally {
  try { await browser?.close(); } finally {
    if (server?.exitCode === null && server.signalCode === null) server.kill();
    await stopped;
    if (path.dirname(await fs.realpath(temp)) !== output || !path.basename(temp).startsWith('split-browser-')) throw Error('Unexpected test path');
    await fs.rm(temp, {recursive:true, force:true});
  }
}
