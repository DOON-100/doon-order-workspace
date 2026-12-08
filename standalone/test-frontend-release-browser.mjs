// Exercise a frontend activation and rollback against one isolated Node process.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const output = await fs.realpath('test-output');

async function isolatedDirectory(variable) {
  assert(process.env[variable], `${variable} must name a directory under test-output.`);
  const directory = await fs.realpath(process.env[variable]);
  assert(directory.startsWith(output + path.sep), `${variable} must be under test-output.`);
  return directory;
}

const backend = await isolatedDirectory('DOON_BUILD_DIR');
const candidate = await isolatedDirectory('DOON_TEST_CLIENT_DIR');
const candidateVersion = 'mes-toolbar-trial';
const versionHeader = 'x-doon-frontend-version';
const modulePath = process.env.DOON_PLAYWRIGHT_MODULE;
const {chromium} = await import(modulePath ? pathToFileURL(path.resolve(modulePath)).href : 'playwright');
const socket = createServer();
const port = await new Promise((resolve, reject) => {
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const assigned = socket.address().port;
    socket.close(error => error ? reject(error) : resolve(assigned));
  });
});
const temp = await fs.mkdtemp(path.join(output, 'frontend-release-browser-'));
const releaseRoot = path.join(temp, 'releases');
const data = path.join(temp, 'data');
const statusFile = path.join(data, 'server-status.json');
const origin = `http://127.0.0.1:${port}`;
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:DOON_|SMTP_|IE_MAIL_)/i.test(name))),
  DOON_DATA_DIR: data,
  DOON_HOST: '127.0.0.1',
  DOON_PORT: String(port),
  DOON_NO_AUTO_BACKUP: '1',
  DOON_FRONTEND_RELEASE_DIR: releaseRoot,
};
const errors = [];
let browser, server, stopped;
let serverLogs = '';

function release(action, version, args = []) {
  execFileSync(process.execPath, ['standalone/frontend-release.mjs', action, '--root', releaseRoot, '--version', version, ...args], {env, windowsHide: true});
}

async function newPage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  return page;
}

const mesStylesheet = response => /\/assets\/mes-dashboard-panel-[\w-]+\.css$/.test(new URL(response.url()).pathname);

async function checkMes(page, open, width, version) {
  const [stylesheet, document] = await Promise.all([page.waitForResponse(mesStylesheet), open()]);
  assert.equal(stylesheet.status(), 200);
  if (version) {
    assert.equal(document.headers()[versionHeader], version);
    assert.equal(document.headers()['cache-control'], 'no-store');
  }
  await page.getByRole('heading', {name: 'MES 看板', exact: true}).waitFor();
  await page.getByText('尚无成功同步快照', {exact: true}).first().waitFor();
  const toolbar = page.getByRole('region', {name: 'MES 看板控制栏'});
  assert.equal(await toolbar.evaluate(element => getComputedStyle(element).borderInlineStartWidth), width);
  return new URL(stylesheet.url()).pathname;
}

async function openFromOldPage(page, previousCss, width) {
  const previousDocument = await page.evaluate(() => performance.timeOrigin);
  const usedCss = await checkMes(page, async () => {
    const workgroup = page.locator('[data-department-id="production"]');
    const toggle = workgroup.locator('.department-navigation-toggle');
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await workgroup.locator('[data-nav-id="mes-dashboard"]').click();
    await page.waitForURL('**/mes-dashboard');
  }, width);
  assert.equal(usedCss, previousCss, 'The old page must still load its own lazy stylesheet');
  assert.equal(await page.evaluate(() => performance.timeOrigin), previousDocument, 'The old page must stay on the same document');
}

async function readStatus() {
  return JSON.parse(await fs.readFile(statusFile, 'utf8'));
}

async function assertBackend(initial, context) {
  assert.equal(server.exitCode, null);
  assert.equal(server.signalCode, null);
  const current = await readStatus();
  assert.equal(current.pid, server.pid);
  assert.equal(current.startedAt, initial.startedAt);
  assert.equal(current.port, initial.port);
  assert.equal((await context.request.get(origin + '/health').then(response => response.json())).ok, true);
  assert.equal((await context.request.get(origin + '/api/auth/session').then(response => response.json())).user.username, 'admin');
}

try {
  await fs.mkdir(releaseRoot);
  execFileSync(process.execPath, [path.join(backend, 'manage.mjs'), 'init'], {env, windowsHide: true});
  const initialPasswordFile = await fs.readFile(path.join(data, '管理员首次登录.txt'), 'utf8');
  const initialPassword = initialPasswordFile.match(/初始密码：([^\r\n]+)/)?.[1];
  assert(initialPassword, 'Missing isolated initial password');
  server = spawn(process.execPath, [path.join(backend, 'server.mjs')], {env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
  stopped = new Promise(resolve => server.once('close', resolve));
  server.on('error', error => { serverLogs += error.message; });
  server.stderr.on('data', bytes => { serverLogs += bytes; });
  let initialStatus;
  for (let tryCount = 0; tryCount < 100 && server.exitCode === null; tryCount++) {
    try {
      initialStatus = await readStatus();
      break;
    } catch (error) {
      // Startup writes the status file in place, so the first read may see incomplete JSON.
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    await delay(100);
  }
  assert(initialStatus, 'Isolated backend did not start');

  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOON_CHROMIUM_PATH ? {executablePath: process.env.DOON_CHROMIUM_PATH} : {channel: 'chrome'}),
    args: ['--no-proxy-server'],
  });
  const viewport = {width: 1440, height: 1000};
  const baseline = await browser.newContext({viewport});
  const baselinePage = await newPage(baseline);
  await baselinePage.goto(origin + '/login');
  await baselinePage.getByLabel('登录账号').fill('admin');
  await baselinePage.getByLabel('登录密码').fill(initialPassword);
  await baselinePage.getByRole('button', {name: '登录', exact: true}).click();
  await baselinePage.getByRole('heading', {name: '设置个人密码', exact: true}).waitFor();
  await baselinePage.getByLabel('当前密码').fill(initialPassword);
  await baselinePage.getByPlaceholder('至少 12 位字符', {exact: true}).fill('Synthetic-Frontend-Release-2026!');
  await baselinePage.getByPlaceholder('再次输入新密码', {exact: true}).fill('Synthetic-Frontend-Release-2026!');
  await baselinePage.getByRole('button', {name: '保存密码并进入', exact: true}).click();
  await baselinePage.locator('#workspace-navigation').waitFor();
  await assertBackend(initialStatus, baseline);
  const session = await baseline.storageState();
  const oldCss = await checkMes(baselinePage, () => baselinePage.goto(origin + '/mes-dashboard'), '1px', 'bundled');
  console.log('PASS Browser login and bundled MES toolbar at 1px.');

  const retained = await browser.newContext({viewport, storageState: session});
  const oldPage = await newPage(retained);
  await oldPage.goto(origin + '/department');
  await oldPage.locator('[data-department-id="production"]').waitFor();
  release('publish', candidateVersion, ['--client-dir', candidate]);
  await assertBackend(initialStatus, retained);
  const published = await browser.newContext({viewport, storageState: session});
  const publishedPage = await newPage(published);
  const newCss = await checkMes(publishedPage, () => publishedPage.goto(origin + '/mes-dashboard'), '3px', candidateVersion);
  assert.notEqual(newCss, oldCss, 'Changed CSS must have a new fingerprint');
  await openFromOldPage(oldPage, oldCss, '1px');
  console.log('PASS Frontend-only activation changed the toolbar to 3px and kept the old tab able to lazy-load its own CSS.');

  const priorCandidate = await browser.newContext({viewport, storageState: session});
  const priorCandidatePage = await newPage(priorCandidate);
  const priorCandidateResponse = await priorCandidatePage.goto(origin + '/department');
  assert.equal(priorCandidateResponse.headers()[versionHeader], candidateVersion);
  await priorCandidatePage.locator('[data-department-id="production"]').waitFor();
  release('activate', 'bundled');
  await assertBackend(initialStatus, priorCandidate);
  const rolledBack = await browser.newContext({viewport, storageState: session});
  const rolledBackPage = await newPage(rolledBack);
  assert.equal(await checkMes(rolledBackPage, () => rolledBackPage.goto(origin + '/mes-dashboard'), '1px', 'bundled'), oldCss);
  await openFromOldPage(priorCandidatePage, newCss, '3px');
  assert.deepEqual(errors, []);
  console.log(`PASS Rollback restored 1px, prior tabs kept their assets, and backend PID ${initialStatus.pid} and start time stayed constant.`);
} catch (error) {
  if (serverLogs) console.error(serverLogs);
  throw error;
} finally {
  try { await browser?.close(); } finally {
    if (server?.exitCode === null && server.signalCode === null) server.kill();
    await stopped;
    await fs.rm(temp, {recursive: true, force: true});
  }
}
