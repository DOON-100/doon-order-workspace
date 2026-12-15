import {testMail} from './helpers/release-checks.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';

const bundle = await build({
  entryPoints: ['standalone/integration-settings.mjs'],
  bundle: true, write: false, platform: 'node', format: 'esm',
  define: {setTimeout: 'globalThis.__integrationTimer', clearTimeout: 'globalThis.__cancelIntegrationTimer'},
  plugins: [{
    name: 'isolated-controller',
    setup(b) {
      b.onResolve({filter: /^\.\/mes-configuration\.mjs$/}, () => ({path: path.resolve('lib/mes-dashboard-config.ts')}));
      b.onResolve({filter: /^nodemailer$|^\.\/(?:runtime|workspace-api|supplier-catalog-worker|kingdee-pending-worker)\.mjs$/},
        ({path}) => ({path, namespace: 'synthetic'}));
      b.onLoad({filter: /.*/, namespace: 'synthetic'}, ({path}) => ({
        contents: path === 'nodemailer'
          ? 'export default {createTransport: options => globalThis.__integrationTransport(options)}'
          : 'throw Error("Workers and live bindings are disabled in the controller test")',
      }));
    },
  }],
});
const {createIntegrationSettings} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const root = path.resolve('test-output');
await fs.mkdir(root, {recursive: true});
const dataDir = await fs.mkdtemp(path.join(root, 'integration-controller-'));
const encrypted = path.join(dataDir, 'integration-settings.enc');
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL)');
const timers = new Set(), controllers = new Set(), probes = [], log = [];
const smtp = {verified: [], closed: 0, sent: 0, fail: false};
const secrets = {
  serverKey: randomUUID(), newKey: randomUUID(), application: randomUUID(), newApplication: randomUUID(),
  serverMail: randomUUID(), newMail: randomUUID(), mesId: randomUUID(), mesSecret: randomUUID(), upstream: randomUUID(),
};
const environment = Object.freeze({
  DOON_MES_READONLY_ENABLED: '1', DOON_MES_BASE_URL: 'https://mes.example.com/lightmesapi',
  DOON_MES_MEMBER_SCOPES: '{"legacy-reader":["CUSTOMER-A"]}',
  DOON_MES_ACCESS_KEY_ID: secrets.mesId, DOON_MES_ACCESS_KEY_SECRET: secrets.mesSecret, DOON_MES_WORKORDER_STATUSES: '[3]',
  DOON_KINGDEE_CLIENT_ID: 'synthetic-client', DOON_KINGDEE_CLIENT_SECRET: secrets.application,
  DOON_KINGDEE_ACCOUNT_ID: 'synthetic-account', DOON_KINGDEE_INSTANCE_ID: 'synthetic-instance',
  DOON_KINGDEE_READONLY_ENABLED: '1', DOON_IE_MAIL_ENABLED: '1', DOON_IE_MAIL_FROM: 'original@example.com',
  DOON_IE_MAIL_AUTH_CODE: secrets.serverMail, DOON_IE_WORKSPACE_URL: 'https://workspace.example.com',
});
const actor = {id: 'synthetic-admin', name: 'Synthetic admin'};
const authorize = () => actor;
const idle = () => false;
const originalFetch = globalThis.fetch, originalError = console.error;
let probeHook, unexpectedNetwork = 0;
const api = {
  async probeIntegration(section, settings) {
    probes.push({section, settings: {...settings}});
    await probeHook?.();
    return '合成连接测试通过。';
  },
};
function redacted(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  assert(!Object.values(secrets).some(secret => text.includes(secret)), 'A credential escaped the controller');
}
function start(options = {}) {
  const env = {DOON_DEEPSEEK_API_KEY: secrets.serverKey};
  const controller = createIntegrationSettings({dataDir, db, env, api, environment, port: 0, restricted: false, ...options});
  controllers.add(controller);
  controller.start();
  async function request(body, auth = authorize, inUse = idle) {
    const result = await controller.handle(body, auth, inUse);
    redacted(result);
    assert(!JSON.stringify(result).includes('legacy-reader'));
    assert(!section(result, 'mes').fields.some(field => field.key === 'DOON_MES_MEMBER_SCOPES'));
    for (const section of result.sections) {
      for (const field of section.fields.filter(field => field.type === 'secret')) {
        assert.equal(field.value, '');
        assert.equal(typeof field.present, 'boolean');
      }
    }
    return result;
  }
  return {env, request, stop: () => controller.stop()};
}
const section = (snapshot, id) => snapshot.sections.find(item => item.id === id);
const change = ({version}, section, changes, action = 'save') => ({version, section, changes, action});
const rejected = (promise, status) => assert.rejects(promise, error => {
  redacted(error.message);
  assert.equal(error.status, status);
  return true;
});

try {
  globalThis.fetch = async () => {unexpectedNetwork++; throw Error('No outbound requests allowed');};
  console.error = (...values) => log.push(values.join(' '));
  globalThis.__integrationTimer = (_callback, delay) => {
    const timer = {delay};
    timers.add(timer);
    return timer;
  };
  globalThis.__cancelIntegrationTimer = timer => timers.delete(timer);
  globalThis.__integrationTransport = options => ({
    async verify() {
      smtp.verified.push(options);
      if (smtp.fail) throw Error(secrets.upstream);
      return true;
    },
    async sendMail() {smtp.sent++; throw Error('Unexpected mail delivery');},
    close() {smtp.closed++;},
  });
  for (const [id, missing] of [
    ['mes', {DOON_MES_ACCESS_KEY_ID: ''}],
    ['mes', {DOON_MES_ACCESS_KEY_SECRET: '   '}],
    ['mes', {DOON_MES_BASE_URL: ''}],
    ['mes', {DOON_MES_WORKORDER_STATUSES: '[]'}],
    ['mes', {DOON_MES_DEPARTMENT_ID: '5'}],
    ['mes', {DOON_MES_SYNC_INTERVAL_SECONDS: '59'}],
    ['mail', {DOON_IE_MAIL_FROM: 'invalid'}],
    ['mail', {DOON_IE_MAIL_AUTH_CODE: '   '}],
    ['mail', {DOON_IE_WORKSPACE_URL: ''}],
    ['kingdee', {DOON_KINGDEE_ACCOUNT_ID: '   '}],
  ]) {
    if (!testMail && id === 'mail') continue;
    const incomplete = start({environment: {...environment, ...missing}});
    const item = section(await incomplete.request(), id);
    assert.equal(item.enabled, true);
    assert.equal(item.configured, false, Object.keys(missing)[0]);
    for (const field of item.fields.filter(f => f.type === 'secret' && f.key in missing)) assert.equal(field.present, false);
    incomplete.stop();
  }
  const first = start();
  const base = await first.request();
  assert.equal(base.history.length, 0);
  assert(base.sections.every(item => item.source === 'server' && !item.canRollback));
  assert(base.sections.every(item => item.enabled && item.configured));
  const mesLabels = group => section(base, 'mes').fields.filter(field => field.group === group).map(field => field.label);
  assert.deepEqual(mesLabels('连接'), [
    '启用只读连接', 'MES 服务地址', '工单状态', 'MES 密钥编号（AccessKey ID）', '访问密钥（AccessKey Secret）',
  ]);
  assert.deepEqual(mesLabels('自动同步'), ['启用自动同步', '同步间隔（秒）']);
  assert.deepEqual(mesLabels('历史回补'), ['报工历史开始日期', '工序历史开始日期', '近期重查天数', '异常重查天数', '每批回补天数']);
  assert.deepEqual(mesLabels('成员授权'), []);
  for (const invalid of [
    change(base, 'mes', {DOON_MES_MEMBER_SCOPES: '{}'}),
    ...['', '[]', '[1,-2]', '["3"]', '[1,2.5]', JSON.stringify(Array(21).fill(3))].map(value =>
      change(base, 'mes', {DOON_MES_READONLY_ENABLED: '0', DOON_MES_WORKORDER_STATUSES: value})),
    {...change(base, 'deepseek', {}), extra: 'ignored'},
    change(base, '__proto__', {}),
    ...(testMail ? [
      change(base, 'mail', {DOON_IE_MAIL_HOST: 'outside.example.com'}),
      change(base, 'mail', {DOON_IE_MAIL_FROM: 'different@example.com'}),
      change(base, 'mail', {}, 'rollback'),
    ] : []),
    change(base, 'deepseek', {DOON_KINGDEE_READONLY_ENABLED: '1'}),
    change(base, 'deepseek', {DOON_DEEPSEEK_ENABLED: true}),
    change(base, 'kingdee', {DOON_KINGDEE_CLIENT_ID: 'another-app'}),
    change(base, 'deepseek', {DOON_DEEPSEEK_ENABLED: '1'}, 'reset'),
  ]) await rejected(first.request(invalid), 400);
  assert.equal(probes.length, 0);
  for (const value of ['3，5,9,99', '[3,5,9,99,3]']) {
    const result = await first.request(change(base, 'mes', {DOON_MES_WORKORDER_STATUSES: value}, 'test'));
    assert.equal(result.version, base.version);
    assert.equal(probes.at(-1).settings.DOON_MES_WORKORDER_STATUSES, '[3,5,9,99]');
    assert.equal(first.env.DOON_MES_WORKORDER_STATUSES, '[3]');
  }
  if (testMail) {
    const mail = {DOON_IE_MAIL_FROM: 'new@example.com', DOON_IE_MAIL_AUTH_CODE: secrets.newMail};
    const trial = await first.request(change(base, 'mail', mail, 'test'));
    assert.equal(trial.version, base.version);
    assert.equal(trial.history.length, 0);
    assert.equal(first.env.IE_MAIL.from, environment.DOON_IE_MAIL_FROM);
    assert.equal(smtp.verified.length, 1);
    assert.equal(smtp.verified[0].auth.pass, secrets.newMail);
    assert.equal(smtp.verified[0].host, 'smtp.exmail.qq.com');
    assert.equal(smtp.verified[0].secure, true);
    await assert.rejects(fs.stat(encrypted), {code: 'ENOENT'});
    smtp.fail = true;
    await rejected(first.request(change(base, 'mail', mail)), 502);
    assert.deepEqual(await first.request(), base);
    smtp.fail = false;
    const savedMail = await first.request(change(base, 'mail', mail));
    assert.equal(section(savedMail, 'mail').source, 'web');
    assert.equal(first.env.IE_MAIL.from, mail.DOON_IE_MAIL_FROM);
    assert.notEqual(savedMail.version, base.version);
    await rejected(first.request(change(base, 'mail', {})), 409);
    const originalMail = await first.request(change(savedMail, 'mail', {}, 'rollback'));
    assert.equal(first.env.IE_MAIL.from, environment.DOON_IE_MAIL_FROM);
    assert.equal(section(originalMail, 'mail').source, 'server');
    assert.equal(smtp.verified.at(-1).auth.pass, secrets.serverMail);
    assert.equal(smtp.closed, smtp.verified.length);
    assert.equal(smtp.sent, 0);
    console.log('PASS Settings reject unknown fields and stale versions. SMTP tests and saves verify login without sending.');
  }
  const beforeModel = await first.request();

  const model = change(beforeModel, 'deepseek', {DOON_DEEPSEEK_API_KEY: secrets.newKey});
  const gate = Promise.withResolvers();
  probeHook = () => gate.promise;
  let mayEdit = true;
  const pending = first.request(model, () => {
    if (!mayEdit) throw Object.assign(Error('已撤销管理权限。'), {status: 403});
    return actor;
  });
  await rejected(first.request(model), 423);
  mayEdit = false;
  gate.resolve();
  await rejected(pending, 403);
  probeHook = undefined;
  let checks = 0;
  await rejected(first.request(model, () => ++checks === 1 ? actor : {...actor, id: 'other'}), 403);
  await rejected(first.request(model, authorize, () => true), 423);
  probeHook = () => {throw Error(secrets.upstream);};
  await rejected(first.request(model), 502);
  probeHook = undefined;
  assert.equal(first.env.DOON_DEEPSEEK_API_KEY, secrets.serverKey);
  assert.deepEqual(await first.request(), beforeModel);
  const parallel = start();
  const parallelBase = await parallel.request();
  const modelSaved = await first.request(model);
  assert.equal(first.env.DOON_DEEPSEEK_API_KEY, secrets.newKey);
  assert.equal(probes.at(-1).section, 'deepseek');
  assert.equal(probes.at(-1).settings.DOON_DEEPSEEK_API_KEY, secrets.newKey);
  assert.equal(modelSaved.history[0].actorId, actor.id);
  assert.deepEqual(modelSaved.history[0].fields, ['DeepSeek API 密钥']);
  const bytes = await fs.readFile(encrypted);
  redacted(bytes.toString('latin1'));
  assert.equal((await fs.stat(path.join(dataDir, 'backup-keys', 'integration-settings.key'))).size, 32);
  await rejected(parallel.request(change(parallelBase, 'deepseek', {DOON_DEEPSEEK_ENABLED: '0'})), 409);
  assert.equal(parallel.env.DOON_DEEPSEEK_API_KEY, secrets.serverKey);
  assert.deepEqual(await fs.readFile(encrypted), bytes);
  parallel.stop();
  const checksBeforeDisable = probes.length;
  const disabled = await first.request(change(modelSaved, 'deepseek', {DOON_DEEPSEEK_ENABLED: '0', DOON_DEEPSEEK_API_KEY: ''}));
  assert.equal(first.env.DOON_DEEPSEEK_API_KEY, undefined);
  assert.equal(section(disabled, 'deepseek').enabled, false);
  assert.equal(section(disabled, 'deepseek').configured, true);
  assert.equal(probes.length, checksBeforeDisable);
  first.stop();
  const second = start();
  assert.equal(second.env.DOON_DEEPSEEK_API_KEY, undefined);
  assert.equal((await second.request()).version, disabled.version);
  const restored = await second.request(change(disabled, 'deepseek', {}, 'rollback'));
  assert.equal(second.env.DOON_DEEPSEEK_API_KEY, secrets.newKey);
  const reset = await second.request(change(restored, 'deepseek', {}, 'reset'));
  assert.equal(second.env.DOON_DEEPSEEK_API_KEY, secrets.serverKey);
  assert.equal(section(reset, 'deepseek').source, 'server');
  console.log('PASS Settings recheck authorization, reject concurrent writes, redact errors and persist encrypted model settings across restarts.');

  const kingdee = {
    DOON_KINGDEE_CLIENT_SECRET: secrets.newApplication, DOON_KINGDEE_PENDING_SYNC_ENABLED: '1',
    DOON_KINGDEE_SUPPLIER_SYNC_ENABLED: '1', DOON_KINGDEE_SUPPLIER_SCHEDULE_MODE: 'interval',
    DOON_KINGDEE_SUPPLIER_SCHEDULE_INTERVAL_SECONDS: '120', DOON_KINGDEE_SUPPLIER_SCHEDULE_MAX_RUNS: '3',
  };
  const priorProbes = probes.length;
  db.prepare("INSERT INTO records VALUES ('old', 'kingdee_pending_api_row', ?)").run(JSON.stringify({
    clientId: environment.DOON_KINGDEE_CLIENT_ID, accountId: environment.DOON_KINGDEE_ACCOUNT_ID,
    instanceId: environment.DOON_KINGDEE_INSTANCE_ID,
  }));
  const beforeSwitch = db.prepare('SELECT * FROM records').all();
  for (const bad of [
    {DOON_KINGDEE_INSTANCE_ID: 'another-instance'}, {DOON_KINGDEE_CLIENT_ID: 'other-client'},
    {DOON_KINGDEE_READONLY_ENABLED: '0'}, {DOON_KINGDEE_PENDING_START_TIME: '23:50'},
    {DOON_KINGDEE_SUPPLIER_SCHEDULE_INTERVAL_SECONDS: '59'}, {DOON_KINGDEE_PENDING_WEEKDAY: '7'},
  ]) await rejected(second.request(change(reset, 'kingdee', {...kingdee, ...bad})), 400);
  assert.equal(probes.length, priorProbes);
  assert.equal(timers.size, 0);
  const configured = await second.request(change(reset, 'kingdee', kingdee));
  assert.equal(second.env.DOON_KINGDEE_CLIENT_SECRET, secrets.newApplication);
  assert.equal(probes.at(-1).section, 'kingdee');
  assert.equal(probes.at(-1).settings.DOON_KINGDEE_CLIENT_SECRET, secrets.newApplication);
  assert.equal(timers.size, 3);
  for (const [table, mode] of [
    ['kingdee_supplier_catalog_schedule_status', 'interval'],
    ['kingdee_pending_schedule_status', 'daily'],
    ['kingdee_pending_weekly_status', 'weekly'],
  ]) {
    assert.equal(db.prepare('SELECT mode FROM ' + table + '_registration').get().mode, mode);
    assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0);
  }
  const resetSchedule = await second.request(change(configured, 'kingdee', {}, 'reset'));
  assert.equal(second.env.DOON_KINGDEE_CLIENT_SECRET, secrets.application);
  assert.equal(timers.size, 0);
  const scheduled = await second.request(change(resetSchedule, 'kingdee', {}, 'rollback'));
  assert.equal(timers.size, 3);
  assert.equal(section(scheduled, 'kingdee').source, 'web');
  second.stop();
  assert.equal(timers.size, 0);
  const reopened = start();
  assert.equal(timers.size, 3);
  assert.equal(reopened.env.DOON_KINGDEE_CLIENT_SECRET, secrets.newApplication);
  const offline = await reopened.request(change(scheduled, 'kingdee', {
    DOON_KINGDEE_READONLY_ENABLED: '0', DOON_KINGDEE_PENDING_SYNC_ENABLED: '0', DOON_KINGDEE_SUPPLIER_SYNC_ENABLED: '0',
  }));
  assert.equal(section(offline, 'kingdee').enabled, false);
  assert.equal(section(offline, 'kingdee').configured, true);
  assert.equal(reopened.env.DOON_KINGDEE_CLIENT_SECRET, '');
  assert.equal(timers.size, 0);
  const connected = await reopened.request(change(offline, 'kingdee', {DOON_KINGDEE_READONLY_ENABLED: '1', DOON_KINGDEE_ACCOUNT_ID: 'other'}));
  assert.equal(reopened.env.DOON_KINGDEE_CLIENT_SECRET, secrets.newApplication);
  assert.equal(timers.size, 0);
  const probesBeforeLocal = probes.length;
  const mesLocal = await reopened.request(change(connected, 'mes', {DOON_MES_SYNC_INTERVAL_SECONDS: '180'}));
  assert.equal(probes.length, probesBeforeLocal);
  assert.deepEqual(mesLocal.history[0].fields, ['同步间隔（秒）']);
  assert.equal(reopened.env.DOON_MES_MEMBER_SCOPES, environment.DOON_MES_MEMBER_SCOPES);
  const lockFile = encrypted + '.lock';
  await fs.writeFile(lockFile, '');
  await rejected(reopened.request(change(mesLocal, 'mes', {DOON_MES_SYNC_INTERVAL_SECONDS: '240'})), 423);
  const staleAt = new Date(Date.now() - 60000);
  await fs.utimes(lockFile, staleAt, staleAt);
  const recovered = await reopened.request(change(mesLocal, 'mes', {DOON_MES_SYNC_INTERVAL_SECONDS: '240'}));
  assert.equal(probes.length, probesBeforeLocal);
  assert.equal(section(recovered, 'mes').fields.find(f => f.key === 'DOON_MES_SYNC_INTERVAL_SECONDS').value, '240');
  console.log('PASS Kingdee schedule validation, registration, stop, rollback, local-only MES edit and stale lock recovery.');

  const probeCount = probes.length, smtpCount = smtp.verified.length;
  probeHook = () => {throw Error(secrets.upstream);};
  smtp.fail = true;
  const mesDisabled = await reopened.request(change(recovered, 'mes', {DOON_MES_READONLY_ENABLED: '0'}));
  const disabledSettings = testMail
    ? await reopened.request(change(mesDisabled, 'mail', {DOON_IE_MAIL_ENABLED: '0'}))
    : mesDisabled;
  reopened.stop();
  const restarted = start({environment: {...environment, DOON_MES_MEMBER_SCOPES: '{}'}});
  assert.equal(restarted.env.DOON_MES_MEMBER_SCOPES, environment.DOON_MES_MEMBER_SCOPES);
  for (const snapshot of [disabledSettings, await restarted.request()]) {
    for (const id of testMail ? ['mes', 'mail'] : ['mes']) {
      const item = section(snapshot, id);
      assert.equal(item.enabled, false);
      assert.equal(item.configured, true);
      assert.equal(item.status, '已停用');
      assert(item.fields.filter(field => field.type === 'secret').every(field => field.present));
    }
  }
  assert.equal(restarted.env.DOON_MES_READONLY_ENABLED, '0');
  if (testMail) assert.equal(restarted.env.IE_MAIL.configured, false);
  assert.equal(probes.length, probeCount);
  assert.equal(smtp.verified.length, smtpCount);
  assert.equal(timers.size, 0);
  restarted.stop();
  console.log('PASS Disabled integrations stay configured after restart without activating a connection.');

  const vault = await fs.readFile(encrypted);
  const beforeProtection = probes.length;
  const assertIsolated = async (options, status) => {
    const isolated = start(options);
    await rejected(isolated.request(), status);
    await rejected(isolated.request(change(scheduled, 'mes', {})), status);
    assert.equal(isolated.env.DOON_DEEPSEEK_API_KEY, undefined);
    assert.equal(isolated.env.IE_MAIL.configured, false);
    assert.notEqual(isolated.env.DOON_KINGDEE_READONLY_ENABLED, '1');
    assert.notEqual(isolated.env.DOON_KINGDEE_CLIENT_SECRET, secrets.application);
    assert.equal(timers.size, 0);
    isolated.stop();
  };
  await assertIsolated({restricted: true}, 403);
  assert.deepEqual(await fs.readFile(encrypted), vault);
  vault[vault.length - 1] ^= 1;
  await fs.writeFile(encrypted, vault);
  await assertIsolated({}, 503);
  assert.deepEqual(await fs.readFile(encrypted), vault);
  assert.equal(probes.length, beforeProtection);
  assert.equal(smtp.sent, 0);
  assert.equal(unexpectedNetwork, 0);
  redacted(log);
  assert.deepEqual(db.prepare('SELECT * FROM records').all(), beforeSwitch);
  console.log('PASS Restricted controllers stay offline. Tampered ciphertext blocks access without activating server defaults.');
} finally {
  for (const controller of controllers) controller.stop();
  globalThis.fetch = originalFetch;
  console.error = originalError;
  delete globalThis.__integrationTimer;
  delete globalThis.__cancelIntegrationTimer;
  delete globalThis.__integrationTransport;
  db.close();
  assert.equal(path.dirname(dataDir), root);
  await fs.rm(dataDir, {recursive: true, force: true});
}
