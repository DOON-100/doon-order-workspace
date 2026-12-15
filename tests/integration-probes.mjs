import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export {probeIntegration} from './lib/integration-probes';
               export {prepareKingdeeConnection} from './lib/kingdee-client';`,
    resolveDir: process.cwd(), loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{
    name: 'synthetic-bindings',
    setup(b) {
      b.onResolve({filter: /^cloudflare:workers$|chatgpt-auth$/}, args => ({path: args.path, namespace: 'test'}));
      b.onLoad({filter: /.*/, namespace: 'test'}, () => ({
        contents: `export const env = new Proxy({}, {get(){throw Error('No runtime settings or database allowed')}});
                   export function getChatGPTUser(){throw Error('No live identity allowed')}`,
      }));
    },
  }],
});
const {probeIntegration, prepareKingdeeConnection} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const originalFetch = globalThis.fetch;
const calls = [];
let deny = '', malformed = false, mismatch = false;
const mes = {
  DOON_MES_READONLY_ENABLED: '1', DOON_MES_BASE_URL: 'https://synthetic.test/lightmesapi',
  DOON_MES_ACCESS_KEY_ID: 'synthetic-id', DOON_MES_ACCESS_KEY_SECRET: 'synthetic-secret',
  DOON_MES_WORKORDER_STATUSES: '[1,3]',
};
const kingdee = {
  DOON_KINGDEE_CLIENT_ID: 'synthetic-client', DOON_KINGDEE_CLIENT_SECRET: 'synthetic-secret',
  DOON_KINGDEE_INSTANCE_ID: 'synthetic-instance', DOON_KINGDEE_ACCOUNT_ID: 'synthetic-account',
};
const deepseek = {DOON_DEEPSEEK_API_KEY: 'synthetic-secret'};
const mesRows = {
  filterWorkorder: {woid: 'synthetic-id', workorderNo: 'synthetic-wo'},
  selectWorkorderProcedure: {wopid: 'synthetic-step'},
  selectProductionBackParamsByTime: {workorderNo: 'synthetic-wo', procedureNo: 'p1', productionBackWorkcenters: [{wtid: 'synthetic-task'}]},
  selectWorkorderTaskActionStatistics: {workorderNo: 'synthetic-wo', procedureNo: 'p1', wtaid: 'synthetic-action', goodQty: 2},
};
const purchase = {
  count: 7, total_page: 2, page: 1, page_size: 5, current_page_size: 5,
  rows: Array.from({length: 5}, (_, i) => ({id: 'synthetic-order-' + i, bill_status: 'C'})),
};
const empty = {count: 0, total_page: 1, page: 1, page_size: 5, current_page_size: 0, rows: []};
const kingdeePages = {
  pur_order: purchase, pur_inbound: empty, pur_ret: {...empty, total_page: 0},
  supplier: {count: '1', total_page: '1', rows: [{id: 'synthetic-supplier', number: '01', name: 'synthetic'}]},
  sal_order: {count: '0', total_page: '0', page: '1', rows: []},
};
const overrides = new Map();
const privateText = /synthetic|https?:|upstream|jdy\.com|kingdee\.com|deepseek\.com/i;
const reset = () => {calls.length = 0; overrides.clear(); deny = ''; malformed = false; mismatch = false;};
async function rejected(section, settings, message) {
  await assert.rejects(probeIntegration(section, settings), error => {
    assert.equal(error.integrationProbe, true);
    assert.match(error.message, message);
    assert.doesNotMatch(error.message + JSON.stringify(error), privateText);
    return true;
  });
}
globalThis.fetch = async (input, init) => {
  const url = new URL(input), name = url.pathname.split('/').at(-1);
  calls.push({name, method: init.method, path: url.pathname, origin: url.origin, query: Object.fromEntries(url.searchParams),
    body: init.body && JSON.parse(init.body), headers: init.headers, redirect: init.redirect, signal: init.signal});
  if (name === deny) return new Response('upstream synthetic-secret', {status: 403});
  if (malformed) return Response.json({success: true, errcode: 0, data: {upstream: 'synthetic-secret'}});
  if (url.hostname === 'synthetic.test') {
    return Response.json({success: true, totalItems: 5000, data: [mesRows[name]], ...overrides.get(name)});
  }
  if (name === 'push_app_authorize') return Response.json({code: 200, data: [{
    clientId: init.headers['X-Api-ClientID'], outerInstanceId: 'synthetic-instance',
    accountId: mismatch ? 'synthetic-wrong' : 'synthetic-account', status: 1,
    appKey: 'synthetic-key', appSecret: 'synthetic-secret', domain: 'https://synthetic.jdy.com',
  }]});
  if (name === 'kingdee_auth_token') return Response.json({errcode: 0, data: {'app-token': 'synthetic-token'}});
  if (url.hostname === 'api.kingdee.com') return Response.json({errcode: 0, data: {...kingdeePages[name], ...overrides.get(name)}});
  if (name === 'models') return Response.json({object: 'list', data: [{id: 'synthetic-model'}]});
  throw new Error('synthetic unexpected upstream');
};
try {
  await rejected('unsupported', {}, /不支持/);
  await rejected('mes', {...mes, DOON_MES_ACCESS_KEY_ID: ''}, /MES/);
  await rejected('mes', {...mes, DOON_MES_DEPARTMENT_ID: '5'}, /产线/);
  await rejected('kingdee', {...kingdee, DOON_KINGDEE_CLIENT_ID: ''}, /金蝶/);
  await rejected('deepseek', {}, /密钥/);
  assert.equal(calls.length, 0);
  const today = new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
  const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  assert.doesNotMatch(await probeIntegration('mes', mes), privateText);
  assert.deepEqual(calls.map(call => call.name), [
    'filterWorkorder', 'selectWorkorderProcedure', 'selectProductionBackParamsByTime', 'selectWorkorderTaskActionStatistics',
  ]);
  for (const call of calls) {
    assert.equal(call.method, 'POST');
    assert.equal(call.origin, 'https://synthetic.test');
    assert.equal(call.path, '/lightmesapi/open/workorderController/' + call.name);
    assert.equal(call.headers.AccessKeyId, mes.DOON_MES_ACCESS_KEY_ID);
    assert.equal(call.headers.AccessKeySecret, mes.DOON_MES_ACCESS_KEY_SECRET);
    assert.equal(call.redirect, 'error');
    assert(call.signal instanceof AbortSignal);
  }
  const page = {pageNum: 1, pageSize: 1};
  assert.deepEqual(calls[0].body, {...page, workOrderStatus: [1, 3]});
  for (const call of calls.slice(1, 3)) {
    assert.deepEqual(call.body, {...page, startTime: today + ' 00:00:00', endTime: tomorrow + ' 00:00:00'});
  }
  assert.deepEqual(calls[3].body, {...page, startTime: today, endTime: tomorrow, statusList: [0, 1], shiftStartTime: '', shiftEndTime: ''});
  reset();
  deny = 'selectWorkorderTaskActionStatistics';
  await rejected('mes', {...mes, DOON_MES_DEPARTMENT_ID: '5', DOON_MES_SHIFT_START: '08:00:00', DOON_MES_SHIFT_END: '17:00:00'}, /报工明细.*(?:鉴权|权限)/);
  assert.deepEqual(calls[3].body, {...page, startTime: today, endTime: tomorrow, statusList: [0, 1], did: 5, shiftStartTime: '08:00:00', shiftEndTime: '17:00:00'});
  reset();
  malformed = true;
  await rejected('mes', mes, /工单/);
  assert.equal(calls.length, 1);
  for (const [name, response, label] of [
    ['filterWorkorder', {data: []}, /工单/],
    ['filterWorkorder', {totalItems: 0}, /工单/],
    ['filterWorkorder', {totalItems: 20001}, /工单.*20000/],
    ['filterWorkorder', {data: [mesRows.filterWorkorder, mesRows.filterWorkorder]}, /工单/],
    ['selectWorkorderProcedure', {data: [{}]}, /工序/],
    ['selectProductionBackParamsByTime', {data: [{productionBackWorkcenters: [null]}]}, /排产/],
    ['selectWorkorderTaskActionStatistics', {data: [{...mesRows.selectWorkorderTaskActionStatistics, goodQty: 'synthetic-invalid'}]}, /报工明细/],
  ]) {
    reset();
    overrides.set(name, response);
    await rejected('mes', mes, label);
    assert.equal(calls.at(-1).name, name);
  }
  reset();
  for (const name of Object.keys(mesRows)) overrides.set(name, {totalItems: 0, data: []});
  assert.doesNotMatch(await probeIntegration('mes', mes), privateText);
  assert.equal(calls.length, 4);
  console.log('PASS MES validates each read-only first page, dates, scope and sanitized errors.');

  reset();
  const active = {clientId: 'synthetic-active', clientSecret: 'synthetic-other', instanceId: 'synthetic-instance', accountId: 'synthetic-account'};
  await prepareKingdeeConnection(active);
  reset();
  const enabled = {
    ...kingdee, DOON_KINGDEE_READONLY_ENABLED: '1', DOON_KINGDEE_PENDING_SYNC_ENABLED: '1',
    DOON_KINGDEE_SUPPLIER_SYNC_ENABLED: '1', DOON_KINGDEE_SALES_WRITE_ENABLED: '1',
  };
  const result = await probeIntegration('kingdee', enabled);
  assert.doesNotMatch(result, privateText);
  assert.match(result, /销售订单/);
  assert.deepEqual(calls.map(call => call.name), [
    'push_app_authorize', 'kingdee_auth_token', 'pur_order', 'pur_inbound', 'pur_ret', 'supplier', 'sal_order',
  ]);
  for (const call of calls) {
    assert.equal(call.origin, 'https://api.kingdee.com');
    assert.equal(call.method, call.name === 'push_app_authorize' ? 'POST' : 'GET');
    assert.equal(call.body, undefined);
    assert.equal(call.redirect, 'error');
    assert(call.signal instanceof AbortSignal);
    assert.equal(call.headers['X-Api-ClientID'], 'synthetic-client');
    assert(call.headers['X-Api-Signature']);
  }
  for (const call of calls.slice(2)) {
    assert.equal(call.query.page, '1');
    assert.equal(call.query.page_size, '5');
    assert.equal(call.headers['app-token'], 'synthetic-token');
    assert.equal(call.headers['X-GW-Router-Addr'], 'https://synthetic.jdy.com');
  }
  assert.equal(calls[5].query.show_contact_detail, 'false');
  reset();
  assert.equal(await probeIntegration('kingdee', enabled), result);
  assert.deepEqual(calls.map(call => call.name), ['pur_order', 'pur_inbound', 'pur_ret', 'supplier', 'sal_order']);
  reset();
  deny = 'sal_order';
  await rejected('kingdee', enabled, /销售订单/);
  assert.deepEqual(calls.map(call => call.name), ['pur_order', 'pur_inbound', 'pur_ret', 'supplier', 'sal_order']);
  for (const [name, response, label] of [
    ['pur_order', {count: undefined}, /采购订单/],
    ['pur_order', {count: '7'}, /采购订单/],
    ['pur_order', {total_page: 1}, /采购订单/],
    ['pur_order', {rows: [], current_page_size: 0}, /采购订单/],
    ['pur_order', {rows: [null, ...purchase.rows.slice(1)]}, /采购订单/],
    ['pur_order', {rows: [purchase.rows[1], ...purchase.rows.slice(1)]}, /采购订单/],
    ['pur_order', {rows: [{id: 'synthetic-unapproved', bill_status: 'A'}, ...purchase.rows.slice(1)]}, /采购订单/],
    ['pur_inbound', {current_page_size: 1}, /采购入库/],
    ['pur_ret', {page_size: undefined}, /采购退货/],
    ['supplier', {rows: [{}]}, /供应商/],
    ['supplier', {page: '2'}, /供应商/],
    ['sal_order', {total_page: undefined}, /销售订单/],
  ]) {
    reset();
    overrides.set(name, response);
    await rejected('kingdee', enabled, label);
    assert.equal(calls.at(-1).name, name);
  }
  reset();
  await prepareKingdeeConnection(active);
  assert.equal(calls.length, 0);
  await probeIntegration('kingdee', {...kingdee, DOON_KINGDEE_CLIENT_ID: 'synthetic-idle'});
  assert.deepEqual(calls.map(call => call.name), ['push_app_authorize', 'kingdee_auth_token']);
  reset();
  mismatch = true;
  await rejected('kingdee', {...kingdee, DOON_KINGDEE_CLIENT_ID: 'synthetic-wrong'}, /账套/);
  assert.equal(calls.length, 1);
  reset();
  deny = 'supplier';
  await rejected('kingdee', {...kingdee, DOON_KINGDEE_SUPPLIER_SYNC_ENABLED: '1'}, /供应商/);
  assert.deepEqual(calls.map(call => call.name), ['push_app_authorize', 'kingdee_auth_token', 'supplier']);
  console.log('PASS Kingdee verifies the account and enabled lists without business writes or replacing the live token.');

  reset();
  assert.doesNotMatch(await probeIntegration('deepseek', deepseek), privateText);
  assert.equal(calls.length, 1);
  const modelCall = calls[0];
  assert.equal(modelCall.origin + modelCall.path, 'https://api.deepseek.com/models');
  assert.equal(modelCall.method, 'GET');
  assert.equal(modelCall.body, undefined);
  assert.deepEqual(modelCall.query, {});
  assert.equal(modelCall.redirect, 'error');
  assert(modelCall.signal instanceof AbortSignal);
  assert.equal(modelCall.headers.Authorization, 'Bearer synthetic-secret');
  deny = 'models';
  await rejected('deepseek', deepseek, /模型列表/);
  reset();
  malformed = true;
  await rejected('deepseek', deepseek, /模型列表/);
  globalThis.fetch = async () => {throw Object.assign(new Error('upstream synthetic-secret'), {integrationProbe: true});};
  await rejected('deepseek', deepseek, /模型列表/);
  console.log('PASS DeepSeek uses the fixed model list only and hides provider responses and network failures.');
} finally {
  globalThis.fetch = originalFetch;
}
