import {kingdeeConfigurationFor, kingdeeProbeConnection} from './kingdee-client';
import {mesDate} from './mes-dashboard';
import {mesPick, mesQuery, mesUnique} from './mes-dashboard-client';
import {mesConfigurationFor, mesReportScope} from './mes-dashboard-config';
import {mesShiftDay} from './mes-dashboard-history';

type Settings = Record<string, string>;

function fail(message: string): never {
  throw Object.assign(new Error(message), {integrationProbe: true});
}

const probeReason = Symbol('probeReason');
function reason(message: string): never {
  throw Object.assign(new Error(message), {[probeReason]: message});
}

function classifyMesError(label: string, error: unknown): string {
  if (error && typeof error === 'object' && probeReason in error) {
    return (error as {[probeReason]: string})[probeReason];
  }
  const status = error && typeof error === 'object' && 'status' in error ? Number((error as {status?: unknown}).status) : 0;
  const text = error instanceof Error ? error.message : '';
  if (status === 504 || text.includes('超时') || text.includes('连接失败')) {
    return `MES ${label}接口连接超时或网络不可达，请检查服务地址和网络状态。`;
  }
  if (/HTTP (?:401|403)\b/.test(text)) {
    return `MES ${label}接口鉴权失败或无只读权限，请检查密钥编号、访问密钥和授权范围。`;
  }
  if (/HTTP (?:404|5\d\d)\b/.test(text)) {
    return `MES ${label}接口服务异常，请检查服务地址和 MES 服务状态。`;
  }
  if (text.includes('JSON') || text.includes('字段类型') || text.includes('稳定标识') || text.includes('业务校验')) {
    return `MES ${label}接口返回格式异常，请核对接口版本和筛选参数。`;
  }
  return `MES ${label}接口测试失败，请检查连接、凭证和查询权限。`;
}

async function check<T>(message: string | ((error: unknown) => string), query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    fail(typeof message === 'function' ? message(error) : message);
  }
}

async function probeMes(settings: Settings) {
  const {config} = mesConfigurationFor(settings);
  if (!config) fail('MES 连接参数无效，请检查只读凭证、服务配置和工单状态。');
  const scope = mesReportScope(config);
  if (!scope) fail('MES 报工产线和班次须全部填写或全部留空。');
  const today = mesDate(Date.now()), tomorrow = mesShiftDay(today, 1);
  const window = {startTime: today + ' 00:00:00', endTime: tomorrow + ' 00:00:00'};
  const queries = [
    ['orders', '工单', {workOrderStatus: config.statuses}],
    ['procedures', '工序', window],
    ['schedules', '排产', window],
    ['reports', '报工明细', {...scope, statusList: [0, 1], startTime: today, endTime: tomorrow}],
  ] as const;
  const deadline = Date.now() + 45000;
  for (const [source, label, body] of queries) {
    await check(error => classifyMesError(label, error), async () => {
      const {rows, total} = await mesQuery(config, source, {...body, pageNum: 1, pageSize: 1}, deadline);
      if (total > 20000) reason(`MES ${label}接口返回记录数超过单次同步上限（20000 条），请缩小筛选范围。`);
      if (rows.length !== Math.min(1, total)) reason(`MES ${label}接口分页返回数量与总数不一致，请核对接口状态。`);
      if (source === 'orders') mesUnique(rows.map(mesPick.order), ['woid', 'workorderNo']);
      if (source === 'procedures') mesUnique(rows.map(mesPick.procedure), ['wopid']);
      if (source === 'reports') mesUnique(rows.map(mesPick.report), ['wtaid', 'procedureNo', 'workorderNo']);
      if (source === 'schedules' && rows.length) {
        const [row] = rows;
        if (!Array.isArray(row.productionBackWorkcenters)) reason(`MES ${label}接口返回格式异常，请核对接口版本。`);
        const tasks = row.productionBackWorkcenters.map(child => {
          if (!child || typeof child !== 'object' || Array.isArray(child)) reason(`MES ${label}接口返回格式异常，请核对接口版本。`);
          return mesPick.schedule({...row, ...child, workorderNo: row.workorderNo, procedureNo: row.procedureNo, procedureName: row.procedureName});
        });
        mesUnique(tasks, ['wtid', 'workorderNo', 'procedureNo']);
      }
    });
  }
  return 'MES 工单、工序、排产和报工明细查询均已通过。';
}

async function probeKingdee(settings: Settings) {
  const config = kingdeeConfigurationFor(settings);
  if (!config) fail('请核对金蝶应用、密钥、实例和账套配置。');
  const read = await check('金蝶授权或令牌验证失败，请核对应用、实例和账套，稍后再试。', () =>
    kingdeeProbeConnection(config, AbortSignal.timeout(45000)));
  const pending = settings.DOON_KINGDEE_PENDING_SYNC_ENABLED === '1';
  const lists = [
    [settings.DOON_KINGDEE_READONLY_ENABLED === '1' || pending, 'list', '采购订单'],
    [pending, 'receiptList', '采购入库'],
    [pending, 'returnList', '采购退货'],
    [settings.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED === '1', 'supplierList', '供应商'],
    [settings.DOON_KINGDEE_SALES_WRITE_ENABLED === '1', 'salesList', '销售订单'],
  ] as const;
  const checked: string[] = [];
  for (const [enabled, source, label] of lists) {
    if (!enabled) continue;
    await check(`金蝶${label}列表测试失败，请检查连接和查询权限。`, () => read(source));
    checked.push(label);
  }
  return checked.length
    ? `金蝶账套验证通过，已验证${checked.join('、')}列表的读取权限。`
    : '金蝶应用授权和账套验证通过，未启用业务列表查询。';
}

async function probeDeepseek(settings: Settings) {
  const key = settings.DOON_DEEPSEEK_API_KEY?.trim();
  if (!key) fail('请填写 DeepSeek 密钥。');
  return check(error => {
    if (error && typeof error === 'object' && 'deepseekReason' in error && typeof (error as {deepseekReason?: unknown}).deepseekReason === 'string') {
      return (error as {deepseekReason: string}).deepseekReason;
    }
    if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return 'DeepSeek 模型列表连接超时，请检查网络后重试。';
    }
    return 'DeepSeek 模型列表测试失败，请检查连接和密钥。';
  }, async () => {
    const response = await fetch('https://api.deepseek.com/models', {
      method: 'GET', headers: {Authorization: 'Bearer ' + key},
      redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(new Error(), {deepseekReason: 'DeepSeek 模型列表鉴权失败，请检查 API 密钥是否正确。'});
    }
    if (!response.ok || !response.body) throw new Error();
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let size = 0, text = '';
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 1024 * 1024) {
        await reader.cancel();
        throw new Error();
      }
      text += decoder.decode(value, {stream: true});
    }
    const models = JSON.parse(text + decoder.decode())?.data;
    if (!Array.isArray(models) || !models.some(model => typeof model?.id === 'string' && model.id.trim())) {
      throw Object.assign(new Error(), {deepseekReason: 'DeepSeek 模型列表返回格式异常，请稍后重试。'});
    }
    return 'DeepSeek 模型列表读取成功，未发起模型推理。';
  });
}

export async function probeIntegration(section: string, settings: Settings): Promise<string> {
  switch (section) {
    case 'mes': return probeMes(settings);
    case 'kingdee': return probeKingdee(settings);
    case 'deepseek': return probeDeepseek(settings);
    default: fail('该集成不支持连接测试。');
  }
}
