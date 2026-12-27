import {createHash} from 'node:crypto';
import {ApiClient} from './client.js';
import {CliError} from './errors.js';
import {collection, failResponse, fields, identifier, object, page, pagination, pick, type Row} from './business.js';
import {writeNewQuoteFile} from './quote-files.js';
import {readWriteInput, type WriteSchema} from './write-input.js';
import {imageOperation, prepareImages, validateImageOperation, verifyImages} from './sales-entry-images.js';
import type {StateStore} from './state.js';

type Options = {
  team: string; limit?: string; offset?: string; output?: string;
  path?: string; row?: string; rowId?: string; field?: string;
  channel?: string; sheet?: string; sinceVersion?: string;
};
type LookupOptions = Options & {input: string; po?: string};
type EditOptions = LookupOptions & {version: string; previewHash?: string; requestId?: string};
type EditAction = 'edit-preview' | 'edit-apply' | 'fill-preview' | 'fill-apply';
type FillMode = 'create' | 'fill';
type Stamp = {version: number; origin: 'web' | 'cli'; at: string; actorId: string};
type Snapshot = {
  id: string; customerId: string; teamId: string; version: number; digest: string; imageHashes?: Record<string, string>;
  draft: {
    order: Row; lines: Row[]; pColumns: string[]; autoLensColumns?: string[]; optionalColumns?: string[];
    zhOverrides: Record<string, string>; enOverrides?: Record<string, string>;
    note?: {text: string; images: string[]}; layoutReady: boolean;
  };
  rowIds: string[]; cellMeta: Record<string, Stamp>; columns: Row[]; issues: Row[];
  computed: Row[]; optionalLensMaterials?: string[]; previous?: unknown; source?: unknown; fixedPoYear?: string; choosing?: string[];
};
const summaryFields = fields('id teamId customerId version savedAt po customerPo customer orderType lineCount totalQuantity total origin');
const formFields = fields('id teamId customerId remoteId version savedAt status choosing previousId sourceId');
const formSummaryFields = [...formFields, ...fields('po customerPo customer orderType lineCount totalQuantity total')];
const formStatuses = ['empty', 'local', 'editing', 'saving', 'synced', 'conflict', 'error', 'approved'];
const pageRoute = '/api/workspace/sales-entry-page-state';
const headerFields = fields('po customerPo salesperson billDate deliveryDate urgent collection orderType styleCode transactionType customerGrade qualityGrade');
const optionalFields = fields('modelName model customerColor sku');
const lineFields = ['drawing', ...optionalFields, ...fields('color material lensType quantity sourcePrice unit requestedDelivery urgent remark')];
const computedFields = fields('sourceAmount productionQty lossQty');
const processField = /^P(?:[1-9]|[1-5]\d|6[0-7])$/;
const digest = /^[a-f0-9]{64}$/i;
const channels = ['source', 'zh', 'en'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ref = {type: 'string', min: 1, max: 160, required: true} as const;
const customerSchema: WriteSchema = {
  customerId: {...ref, max: 256}, customerPo: {type: 'string'}, po: {type: 'string'},
};
const inputSchema: WriteSchema = {
  id: ref,
  optionalColumns: {type:'array', max:optionalFields.length, items:{type:'string', enum:optionalFields}},
  operations: {type: 'array', max: 10000, required: true, items: {type: 'object', properties: {
    op: {...ref, enum: ['set', 'clear']}, sheet: {...ref, enum: ['header', 'lines', 'note']},
    field: ref, rowId: {...ref, required: false}, channel: {type: 'string', enum: channels},
    value: {type: 'json'}, expected: {type: 'json'}, file: {type:'string', min:1, max:4096},
  }}},
};

function invalid(message: string): never { throw new CliError('INVALID_ARGUMENT', message, 2); }
function number(value: string | undefined, label: string, min = 1) {
  if (!value || !/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min)
    invalid(label + '须为不小于 ' + min + ' 的整数。');
  return Number(value);
}
function customerInput(input: Row, productionPo?: string) {
  const customerId = (input.customerId as string).trim(), customerPo = (input.customerPo as string | undefined)?.trim() ?? '';
  if (!customerId || customerPo.length > 256)
    throw new CliError('INVALID_INPUT', '须提供客户 ID，客户原 PO 可留空，最长 256 个字符。', 2);
  if (input.po !== undefined && productionPo !== undefined) invalid('请仅在输入文件或 --po 中提供一次生产单号。');
  const po = (productionPo ?? input.po)?.trim();
  if (po !== undefined && (!po || po.length > 256 || /[-‐‑‒–—―−]$/u.test(po.normalize('NFKC'))))
    throw new CliError(productionPo === undefined ? 'INVALID_INPUT' : 'INVALID_ARGUMENT', '须提供 1 至 256 个字符的完整生产单号，不能只提供单号前缀。', 2);
  return {customerId, customerPo, ...(po && {po})};
}
function validateOperation(op: Row, index: number, mode?: FillMode) {
  const reject = (reason: string) => { throw new CliError('INVALID_INPUT', '第 ' + (index + 1) + ' 项' + reason, 2); };
  const isLine = op.sheet === 'lines', isProcess = isLine && processField.test(op.field);
  if (isLine ? !op.rowId?.trim() || op.rowId !== op.rowId.trim() : op.rowId !== undefined)
    reject('只有明细操作需要 rowId。');
  if (mode && (op.op !== 'set' || op.expected !== undefined || op.field === 'customerPo'))
    reject('补填仅允许 set，不可提供 expected、清空或改写客户 PO。');
  if (mode === 'create' && isLine && !op.rowId.startsWith('new:')) reject('新建草稿的明细须用 new:1 等新增行标识。');
  if (isLine && !uuid.test(op.rowId) && (op.op !== 'set' || !/^new:[1-9]\d{0,3}$/.test(op.rowId)))
    reject('须用稳定行 UUID，新增行使用 new:1 等标识且仅可赋值。');
  if (imageOperation(op)) return validateImageOperation(op,reject);
  if (op.file !== undefined) reject('仅图片格允许 file。');
  if (isLine ? !isProcess && !lineFields.includes(op.field) :
    op.sheet === 'note' ? op.field !== 'text' : !headerFields.includes(op.field)) reject('字段不可编辑。');
  if (!isProcess && op.channel !== undefined) reject('只有工艺字段支持 channel。');
  const type = op.field === 'urgent' ? 'boolean' : 'string';
  if (op.expected !== undefined && typeof op.expected !== type) reject('原值类型不符。');
  if (op.op === 'set' ? typeof op.value !== type : op.value !== undefined || op.expected === undefined)
    reject('赋值须提供正确类型的 value，清空须提供 expected 且不传 value。');
  if (op.op === 'set' && typeof op.value === 'string' && !op.value.trim()) reject('清空须使用 clear。');
  const limit = optionalFields.includes(op.field) ? 256 : 4000;
  if ([op.expected, op.value].some(v => typeof v === 'string' && v.length > limit)) reject('内容过长。');
}

function validColumns(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(field => optionalFields.includes(field)) && new Set(value).size === value.length;
}

function selectedColumns(draft: Snapshot['draft']) {
  // Snapshots from older clients always displayed the customer model column.
  if (draft.optionalColumns === undefined) return ['model'];
  if (!validColumns(draft.optionalColumns)) return failResponse();
  return draft.optionalColumns;
}

function checkOutput(options: Options) {
  if (options.output !== undefined && (!/\.json$/i.test(options.output) || options.limit !== undefined || options.offset !== undefined))
    invalid('完整导出须用 .json 新文件，不能同时分页。');
}
function outputSize(value: unknown) {
  // The JSON envelope escapes non-ASCII characters. Leave space for paging metadata.
  return Buffer.byteLength(JSON.stringify(value).replace(/[\u007f-\uffff]/g, '000000'));
}
function paged(base: Row, rows: Row[], options: Options) {
  const selection = page(rows, pagination(options));
  let available = 508 * 1024 - outputSize(base);
  const visible: Row[] = [];
  for (const row of selection.rows) {
    const size = outputSize(row) + 1;
    if (size > available) {
      if (!visible.length) throw new CliError('OUTPUT_TOO_LARGE', '单行超过终端上限，请用 --output 另存完整 JSON。', 2);
      break;
    }
    visible.push(row);
    available -= size;
  }
  const end = selection.offset + visible.length;
  return {...base, page: {...selection, rows: visible, nextOffset: end < rows.length ? end : null}};
}
async function saveJson(output: string, value: unknown) {
  return writeNewQuoteFile(Buffer.from(JSON.stringify(value) + '\n'), output);
}
function checkSnapshot(data: Row, team: string, id: string): Snapshot {
  if (data?.id !== id || data.teamId !== team || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !digest.test(data.digest) || !Array.isArray(data.draft?.lines) || !Array.isArray(data.draft.pColumns) ||
    !Array.isArray(data.rowIds) || data.rowIds.length !== data.draft.lines.length ||
    new Set(data.rowIds).size !== data.rowIds.length || !Array.isArray(data.columns) ||
    !Array.isArray(data.computed) || !Array.isArray(data.issues)) return failResponse();
  object(data.draft.order);
  object(data.cellMeta);
  selectedColumns(data.draft);
  if (data.optionalLensMaterials !== undefined && (!Array.isArray(data.optionalLensMaterials) ||
      data.optionalLensMaterials.some((value: unknown) => typeof value !== 'string' || !value))) return failResponse();
  if (data.draft.lines.some((line:Row)=>!line || !['','[image]'].includes(line.image)) ||
      data.draft.note && (!Array.isArray(data.draft.note.images) || data.draft.note.images.some((image:unknown)=>image!=='[image]')))
    return failResponse();
  if (data.imageHashes !== undefined && Object.values(object(data.imageHashes)).some(value=>typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)))
    return failResponse();
  return data as Snapshot;
}

function processValue(data: Snapshot, index: number, field: string, channel: string) {
  const {draft} = data;
  if (channel === 'source') return draft.lines[index].pFields[field] ?? '';
  const translations = channel === 'zh' ? draft.zhOverrides : draft.enOverrides;
  return translations?.[index + ':' + field] ?? '';
}
function pathFromOptions(data: Snapshot, options: Options) {
  const {path, row, rowId, field, channel} = options;
  if (path !== undefined) {
    if ([row, rowId, field, channel].some(value => value !== undefined)) invalid('--path 不能与行列参数同时使用。');
    return path;
  }
  if (!field || (row === undefined) === (rowId === undefined)) invalid('请指定 --path，或用 --field 配合 --row 或 --row-id。');
  const id = rowId ?? data.rowIds[number(row, '行号') - 1];
  if (!id || !data.rowIds.includes(id)) invalid('草稿没有这一行。');
  if (channel !== undefined && (!channels.includes(channel) || !processField.test(field))) invalid('工艺字段支持 source、zh 和 en。');
  return 'lines.' + id + '.' + field + (channel && channel !== 'source' ? '.' + channel : '');
}
function getCell(data: Snapshot, key: string, historical = false) {
  const parts = key.split('.'), {draft} = data;
  const meta = Object.hasOwn(data.cellMeta, key) ? data.cellMeta[key] : null;
  const cell = (value: unknown, extra: Row = {}) => ({key, value, meta, ...extra,
    ...(value === '[image]' && data.imageHashes?.[key] && {sha256:data.imageHashes[key]})});
  if (parts[0] === 'header' && parts.length === 2 &&
      (headerFields.includes(parts[1]) || Object.hasOwn(draft.order, parts[1])))
    return cell(draft.order[parts[1]] ?? (parts[1] === 'urgent' ? false : ''));
  if (parts[0] === 'optionalColumns' && parts.length === 2 && optionalFields.includes(parts[1]))
    return cell(selectedColumns(draft).includes(parts[1]));
  if (key === 'note.text') return cell(draft.note?.text ?? '');
  if (/^note\.images\.[1-9]\d*$/.test(key)) {
    const noteIndex = number(parts[2], '备注图片序号');
    const value = draft.note?.images[noteIndex - 1];
    if (value !== undefined) return cell(value, {noteIndex});
  }
  if (parts[0] === 'lines' && (parts.length === 3 || parts.length === 4)) {
    const [, rowId, field, channel = 'source'] = parts, index = data.rowIds.indexOf(rowId);
    if (index !== -1) {
      const line = draft.lines[index], info = {rowId, row: index + 1};
      if (processField.test(field) && channels.includes(channel) && (parts.length === 3 || channel !== 'source'))
        return cell(processValue(data, index, field, channel), {...info, channel});
      if (parts.length === 3 && (field === 'image' || lineFields.includes(field)))
        return cell(line[field] ?? (field === 'urgent' ? false : ''), info);
      if (parts.length === 3 && computedFields.includes(field))
        return cell(data.computed.find(row => row.rowId === rowId)?.[field] ?? null, {...info, computed: true});
    }
  }
  if (historical) return cell(null, {removed: true});
  invalid('请核对表头、备注、有效行 ID、字段名或工艺改译通道。');
}

function emptyCells(data: Snapshot, options: Options) {
  const {sheet, field, channel} = options, result: Row[] = [];
  if (sheet !== undefined && !['header', 'lines', 'note'].includes(sheet)) invalid('表单须为 header、lines 或 note。');
  if (channel !== undefined && (!channels.includes(channel) || sheet && sheet !== 'lines' || field && !processField.test(field)))
    invalid('工艺字段支持 source、zh 和 en。');
  const check = (key: string, value: unknown, extra: Row = {}) => {
    if (value === undefined || typeof value === 'string' && value.trim() === '') result.push({key, ...extra});
  };
  const {draft} = data;
  const header = !channel && (!sheet || sheet === 'header') ? headerFields.filter(f => f !== 'urgent') : [];
  const note = !channel && (!sheet || sheet === 'note');
  const selected = selectedColumns(draft);
  const base = lineFields.filter(f => f !== 'urgent' && (!optionalFields.includes(f) || selected.includes(f)));
  const lines = !sheet || sheet === 'lines' ? [...(channel ? [] : base), ...draft.pColumns] : [];
  if (field && optionalFields.includes(field) && !selected.includes(field) && (!sheet || sheet === 'lines')) return [];
  if (field !== undefined && !(header.includes(field) || note && field === 'text' || lines.includes(field)))
    invalid('字段不属于当前表单的可录入列。');
  for (const name of header) if (!field || field === name) check('header.' + name, draft.order[name]);
  if (note && (!field || field === 'text')) check('note.text', draft.note?.text);
  const resolvedLens = new Map(data.computed.map(row => [row.rowId, row.lensType]));
  for (const [index, line] of draft.lines.entries()) {
    const rowId = data.rowIds[index];
    const lensType = resolvedLens.get(rowId) ?? line.lensType;
    const lensOptional = data.optionalLensMaterials?.includes(line.material) ?? false;
    for (const name of lines) {
      if (field && field !== name || name === 'P38' && lensType === 'sun' || name === 'P39' && lensType === 'optical') continue;
      if (lensOptional && !lensType && (name === 'P38' || name === 'P39')) continue;
      const translation = channel === 'zh' || channel === 'en';
      if (translation && !line.pFields[name]?.trim()) continue;
      const value = processField.test(name) ? processValue(data, index, name, channel ?? 'source') :
        name === 'lensType' ? lensType : line[name];
      const required = name === 'lensType' ? !lensOptional : optionalFields.includes(name) ? false : undefined;
      check('lines.' + rowId + '.' + name + (translation ? '.' + channel : ''), value,
        {row: index + 1, rowId, field: name, requiredForApproval:required});
    }
  }
  return result;
}

function formRows(draft: Snapshot['draft'], rowIds?: string[], computed?: Row[]) {
  const amounts = new Map(computed?.map(row => [row.rowId, row]));
  const translations = (values: Record<string, string> = {}) => {
    const rows: Record<string, string>[] = [];
    for (const [key, value] of Object.entries(values)) {
      const [row, code] = key.split(':');
      if (!processField.test(code) || !/^\d{1,3}$/.test(row)) return failResponse();
      (rows[Number(row)] ??= {})[code] = value;
    }
    return rows;
  };
  const zh = translations(draft.zhOverrides), en = translations(draft.enOverrides);
  return draft.lines.map((line, index) => {
    const rowId = rowIds?.[index];
    return {...line, row: index + 1, rowId, ...(computed && {computed: amounts.get(rowId) ?? null}),
      zhOverrides: zh[index] ?? {}, enOverrides: en[index] ?? {}};
  });
}

function draftPage(data: Snapshot, options: Options, scope: Row) {
  const {draft} = data;
  const record = {
    ...pick(data, summaryFields), digest: data.digest, imageHashes: data.imageHashes,
    order: draft.order, note: draft.note, layoutReady: draft.layoutReady,
    optionalColumns: selectedColumns(draft), pColumns: draft.pColumns, autoLensColumns: draft.autoLensColumns,
    optionalLensMaterials: data.optionalLensMaterials,
    columns: data.columns, choosing: data.choosing, previous: data.previous, source: data.source, fixedPoYear: data.fixedPoYear,
  };
  const rows = formRows(draft, data.rowIds, data.computed);
  return paged({scope, record, issueCount: data.issues.length, issues: data.issues.slice(0, 20)}, rows, options);
}

function pageRevision(value: Row) {
  if (!uuid.test(value?.pageId) || !Number.isSafeInteger(value.seq) || value.seq < 1 || typeof value.updatedAt !== 'string')
    return failResponse();
  return {pageId: value.pageId, seq: value.seq, updatedAt: value.updatedAt};
}

function pageForm(form: Row, team: string, summary = false) {
  if (form?.teamId !== team || typeof form.id !== 'string' || typeof form.customerId !== 'string' ||
      !formStatuses.includes(form.status) || form.remoteId !== undefined && !uuid.test(form.remoteId) ||
      form.version !== undefined && (!Number.isSafeInteger(form.version) || form.version < 0)) return failResponse();
  return pick(form, summary ? formSummaryFields : formFields);
}

function pageSummary(value: Row, team: string) {
  const revision = pageRevision(value);
  if (typeof value.visible !== 'boolean' || !['new','history','trash'].includes(value.view)) return failResponse();
  return {...revision, ...pick(value, fields('view mode modal preview visible')),
    focus: value.focus && pick(value.focus, ['field', 'row']),
    current: value.current === null ? null : pageForm(value.current, team, true),
    drafts: collection(value, 'drafts').map(item => pageForm(item, team, true))};
}

function pageDraft(form: Row) {
  const draft = object(form.draft) as Snapshot['draft'];
  const {lines, note} = draft;
  object(draft.order);
  object(draft.zhOverrides);
  selectedColumns(draft);
  if (draft.enOverrides !== undefined) object(draft.enOverrides);
  if (!Array.isArray(draft.pColumns) || !Array.isArray(lines) || lines.some(line => !line ||
      !['', '[image]'].includes(line.image) || !line.pFields) ||
      note !== undefined && (!Array.isArray(note?.images) || note.images.some(image => image !== '[image]'))) return failResponse();
  const rowIds: string[] | undefined = form.rowIds;
  if (rowIds !== undefined && (!Array.isArray(rowIds) || rowIds.length !== lines.length ||
      !rowIds.every(id => uuid.test(id)) || new Set(rowIds).size !== lines.length)) return failResponse();
  return {draft, rowIds};
}

function verifyEdit(data: Row, team: string, payload: {id:string;version:number;operations:Row[];optionalColumns?:string[]}, mode?: FillMode, previewHash?: string) {
  const {id,version,operations,optionalColumns:requested} = payload;
  if (data?.teamId !== team || data.id !== id || !digest.test(data.digest) || !digest.test(data.previewHash) ||
      !Array.isArray(data.issues) || !Array.isArray(data.changes) || !Array.isArray(data.protected) ||
      data.changed !== data.changes.length || data.skipped !== data.protected.length ||
      data.suggestedPo !== undefined && (typeof data.suggestedPo !== 'string' || !data.suggestedPo.trim() || data.suggestedPo.length > 256) ||
      (mode && data.mode !== mode)) failResponse();
  const {previousOptionalColumns:before, optionalColumns:after} = data;
  const writes = operations.filter(op => op.sheet === 'lines' && optionalFields.includes(op.field));
  const hasColumns = before !== undefined || after !== undefined;
  if (hasColumns || requested !== undefined || writes.some(op => op.field !== 'model')) {
    if (!validColumns(before) || !validColumns(after)) failResponse();
    if (mode === 'create' && before.length) failResponse();
    const expected = new Set(requested);
    if (mode === 'fill' || !requested) for (const field of before) expected.add(field);
    for (const op of writes) if (op.op === 'set') expected.add(op.field);
    if (expected.size !== after.length || after.some(field => !expected.has(field))) failResponse();
  }
  const columnsChanged = hasColumns && before.join() !== after.join();
  if (data.columnsChanged !== undefined && data.columnsChanged !== columnsChanged) failResponse();
  const modified = data.changed > 0 || columnsChanged;
  if (mode === 'create' && !modified || (previewHash
      ? data.previewHash !== previewHash || data.version !== version + (modified ? 1 : 0)
      : data.version !== version)) failResponse();
  return {...pick(data, fields('id version digest previewHash changed skipped totalQuantity total suggestedPo')), ...(mode && {mode}),
    ...(hasColumns && {previousOptionalColumns:before, optionalColumns:after, columnsChanged}),
    issueCount: data.issues.length, issues: data.issues.slice(0, 20)};
}

function summary(row: Row, team: string) {
  if (row.teamId !== team || !Number.isSafeInteger(row.version) || row.version < 1) return failResponse();
  return pick(row, summaryFields);
}

function progressRun(row: Row, team: string, done: boolean) {
  const {runId, id, phase, version, processed, total, changed, skipped, totalChanges} = row;
  const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
  if (row.teamId !== team || typeof runId !== 'string' || !uuid.test(runId) || !uuid.test(id) ||
      !count(version) || !count(skipped)) return failResponse();
  // Older servers may include cell values. Only return identifiers and progress counters.
  if (done) {
    if (phase !== 'done' || !count(totalChanges)) return failResponse();
    return {runId, id, version, phase, totalChanges, skipped};
  }
  if (!['filling','saving','failed','unchanged'].includes(phase) || ![processed,total,changed].every(count) ||
      processed > total || changed + skipped > processed) return failResponse();
  return {runId, id, version, phase, processed, total, changed, skipped};
}

export class SalesEntryService {
  constructor(private store: StateStore, private transport: typeof fetch = fetch) {}

  private async connection(rawTeam: string) {
    const team = identifier(rawTeam, '工作组', true)!;
    const config = await this.store.config(), session = await this.store.session(config);
    if (!session) throw new CliError('AUTH_REQUIRED', '请先运行 doon login。', 4);
    const api = new ApiClient(config, this.transport, 60000);
    const detail = async (id: string) => {
      const {data} = await api.request('/api/workspace/sales-entry-draft', session, undefined,
        {team, query: {id, teamId: team, view: 'cells'}});
      return checkSnapshot(data, team, id);
    };
    return {team, api, session, detail};
  }

  async list(options: Options) {
    const {api, session, team} = await this.connection(options.team);
    const {data} = await api.request('/api/workspace/sales-entry-drafts', session, undefined, {team});
    if (data?.teamId !== team) return failResponse();
    const rows = collection(data, 'drafts').map(row => summary(row, team));
    return paged({scope: {teamId: team, pagination: 'client'}}, rows, options);
  }

  async progress(options: Pick<Options, 'team'>) {
    const {api, session, team} = await this.connection(options.team);
    const {data} = await api.request('/api/workspace/sales-entry-draft-live', session, undefined, {team})
      .catch(error => {
        if (error instanceof CliError && error.code === 'NOT_FOUND')
          throw new CliError(error.code, '当前中台未提供开单进度查询，请用 draft-show 查看已保存的草稿。', error.exitCode, error.details);
        throw error;
      });
    if (data?.teamId !== team) return failResponse();
    const inFlightSupported = data.inFlight !== undefined;
    const inFlight = inFlightSupported ? collection(data, 'inFlight').map(row => progressRun(row, team, false)) : [];
    const runs = collection(data, 'runs').map(row => progressRun(row, team, true));
    return {scope:{teamId:team, readOnly:true}, inFlightSupported, inFlight, runs};
  }

  async rules(options: Options) {
    checkOutput(options);
    const {api, session, team} = await this.connection(options.team);
    const {data} = await api.request('/api/workspace/sales-entry-rules', session, undefined, {team});
    if (data?.teamId !== team || data.schemaVersion !== 1 ||
        !Array.isArray(data.header) || !Array.isArray(data.line) || !Array.isArray(data.parts)) return failResponse();
    if (options.output) return {teamId: team, schemaVersion: data.schemaVersion, file: await saveJson(options.output, data)};
    return data;
  }

  async pageState(options: Options) {
    checkOutput(options);
    const {api, session, team} = await this.connection(options.team);
    const {data} = await api.request(pageRoute, session, undefined, {team});
    if (data?.teamId !== team || !Array.isArray(data.pages)) return failResponse();
    const scope = {teamId: team, source: 'page', readOnly: true};
    const pages = data.pages.map((value: Row) => pageSummary(value, team));
    const state = {scope, teamId: team, pages};
    if (options.output) return {scope, count: pages.length, file: await saveJson(options.output, state)};
    return state;
  }

  async pageShow(pageId: string, options: Options & {draft?: string}) {
    if (!uuid.test(pageId)) invalid('请提供 page-state 返回的标签页 UUID。');
    const draftId = identifier(options.draft, '本机草稿');
    checkOutput(options);
    const {api, session, team} = await this.connection(options.team);
    const query: Record<string, string> = draftId ? {pageId, draftId} : {pageId};
    const {data} = await api.request(pageRoute, session, undefined, {team, query});
    if (data?.teamId !== team || data.pageId !== pageId || (draftId && data.form?.id !== draftId)) return failResponse();
    const form = pageForm(data.form, team);
    const {draft, rowIds} = pageDraft(data.form);
    const scope = {teamId: team, customerId: form.customerId, source: 'page', readOnly: true, pagination: 'client'};
    const base = {scope, ...pageRevision(data)};
    if (options.output) return {...base, file: await saveJson(options.output, {...base, record: {...form, draft, rowIds}})};
    const {order, note, layoutReady, pColumns, autoLensColumns} = draft;
    const record = {...form, order, note, layoutReady, optionalColumns:selectedColumns(draft), pColumns, autoLensColumns};
    return paged({...base, record}, formRows(draft, rowIds), options);
  }

  async customers(options: Options & {search?: string}) {
    const {api, session, team} = await this.connection(options.team);
    const {data} = await api.request('/api/workspace/sales-entry-customers', session, undefined, {team});
    if (data?.teamId !== team) return failResponse();
    const query = options.search?.normalize('NFKC').trim().toLowerCase();
    const rows = collection(data, 'customers').map(row => {
      if (row.teamId !== team || !row.id.trim() || row.id.length > 256 || /[\u0000-\u001f\u007f]/.test(row.id) ||
          typeof row.customerCode !== 'string' || typeof row.customer !== 'string' ||
          !Array.isArray(row.salespeople) || !row.salespeople.every((name: unknown) => typeof name === 'string')) failResponse();
      return pick(row, fields('teamId id customer customerCode salesName salespeople'));
    }).filter(row => !query || [row.customer, row.customerCode].some(value => value.normalize('NFKC').toLowerCase().includes(query)));
    return paged({scope: {teamId: team, pagination: 'client'}}, rows, options);
  }

  async find(options: LookupOptions) {
    const lookup = customerInput(await readWriteInput(options.input, customerSchema), options.po);
    const {api, session, team} = await this.connection(options.team);
    const {data} = await api.request('/api/workspace/sales-entry-draft-find', session, {teamId: team, ...lookup}, {team});
    if (data?.teamId !== team || data.customerId !== lookup.customerId) return failResponse();
    const matches = collection(data, 'matches').map(row => {
      if (row.customerId !== lookup.customerId || typeof row.id !== 'string' || !uuid.test(row.id)) failResponse();
      return summary(row, team);
    });
    const {target, newDraft} = data;
    if (target === null ? !matches.length : matches.length > 1 ||
        !target || typeof target.id !== 'string' || !uuid.test(target.id) || target.version !== (matches[0]?.version ?? 0) || (matches.length && target.id !== matches[0].id))
      failResponse();
    const noNumbers = !lookup.customerPo && !lookup.po;
    if (noNumbers && matches.length) {
      if (target || typeof newDraft?.id !== 'string' || !uuid.test(newDraft.id) ||
          newDraft.version !== 0 || matches.some(row => row.id === newDraft.id)) failResponse();
    } else if (newDraft !== undefined) failResponse();
    const scope = {teamId: team, customerId: lookup.customerId};
    return {scope, ...scope, matches, target: target && pick(target, ['id', 'version']),
      ...(newDraft && {newDraft: pick(newDraft, ['id','version'])}),
      ...(target === null && {warning: noNumbers
        ? '同客户的草稿仅供核对。继续填写用对应草稿的 id 和版本，新开一单用 newDraft 的 id 和版本 0。'
        : '单号不足以唯一确定草稿，请核对候选后再操作。'})};
  }

  async read(action: string, rawId: string, options: Options) {
    const id = identifier(rawId, '草稿', true)!;
    if (action === 'draft-show') checkOutput(options);
    const {detail, team, api, session} = await this.connection(options.team);
    const data = await detail(id);
    const scope = {teamId: team, customerId: data.customerId, pagination: 'client'};
    const base = {scope, id, version: data.version, digest: data.digest};
    if (action === 'draft-show') {
      if (options.output) return {...base, file: await saveJson(options.output, {scope, record: data})};
      return draftPage(data, options, scope);
    }
    if (action === 'empty-cells') return paged(base, emptyCells(data, options), options);
    if (action === 'changes') {
      const since = number(options.sinceVersion, '起始版本', 0);
      if (since > data.version) invalid('起始版本高于当前草稿版本。');
      const rows = Object.entries(data.cellMeta).filter(([, meta]) => meta.version > since)
        .sort(([a, left], [b, right]) => right.version - left.version || a.localeCompare(b))
        .map(([key]) => getCell(data, key, true));
      return paged({...base, sinceVersion: since}, rows, options);
    }
    if (action !== 'cell-get') invalid('未知的草稿读取操作。');
    const key = pathFromOptions(data, options), cell: Row = getCell(data, key);
    if (options.output === undefined) return {...base, cell};
    if (!options.output.trim() || cell.value !== '[image]' || !(cell.noteIndex || key.endsWith('.image')))
      invalid('只有已上传图片的格子可以下载到新文件。');
    const query: Record<string, string> = {id, teamId: team, version: String(data.version)};
    if (cell.rowId) query.rowId = cell.rowId;
    else query.noteIndex = String(cell.noteIndex);
    const result = await api.request('/api/workspace/sales-entry-draft-image', session, undefined, {team, query});
    const sha256 = createHash('sha256').update(result.data).digest('hex');
    if (sha256 !== result.headers.get('X-Content-SHA256') || cell.sha256 && cell.sha256 !== sha256)
      throw new CliError('INVALID_RESPONSE', '草稿图片摘要核验失败，未写入文件。', 5);
    return {...base, cell, file: await writeNewQuoteFile(result.data, options.output)};
  }

  async edit(action: EditAction, options: EditOptions) {
    const fill = action.startsWith('fill-'), apply = action.endsWith('-apply');
    const version = number(options.version, '草稿版本', fill ? 0 : 1);
    const mode = fill ? version === 0 ? 'create' : 'fill' : undefined;
    const {previewHash, requestId} = options;
    if (apply) {
      if (!previewHash || !/^[a-f0-9]{64}$/.test(previewHash) || !requestId || !uuid.test(requestId))
        invalid('提交必须提供预览摘要和本次操作 UUID。');
    } else checkOutput(options);
    const input = await readWriteInput(options.input, fill ? {...inputSchema, ...customerSchema} : inputSchema, 8 * 1024 * 1024);
    const id = input.id as string, operations = input.operations as Row[], optionalColumns = input.optionalColumns as string[] | undefined;
    if (!uuid.test(id)) invalid('输入须提供草稿 UUID。');
    if (optionalColumns && new Set(optionalColumns).size !== optionalColumns.length)
      throw new CliError('INVALID_INPUT', 'optionalColumns 不可重复选择同一列。', 2);
    if (!operations.length && (!optionalColumns || mode === 'create' && !optionalColumns.length))
      throw new CliError('INVALID_INPUT', '请提供操作或要调整的可选表头。新建时至少需有一项操作或一列。', 2);
    const lookup = fill ? customerInput(input, options.po) : undefined;
    operations.forEach((op, index) => validateOperation(op, index, mode));
    const {api, session, team, detail} = await this.connection(options.team);
    const images = await prepareImages(options.input,operations);
    const payload = {teamId: team, id, version, operations, optionalColumns, ...lookup};
    if (!apply) {
      const route = fill ? '/api/workspace/sales-entry-draft-fill-preview' : '/api/workspace/sales-entry-draft-edit-preview';
      const {data} = await api.request(route, session, payload, {team});
      const base = {scope: {teamId: team, customerId: lookup?.customerId, pagination: 'client'}, ...verifyEdit(data, team, payload, mode)};
      verifyImages(data,images,uuid);
      if (options.output) return {...base, file: await saveJson(options.output, data)};
      const rows = [...data.changes, ...data.protected.map((row: Row) => ({...row, protected: true}))];
      return paged(base, rows.sort((a, b) => a.index - b.index), options);
    }
    const route = fill ? '/api/workspace/sales-entry-draft-fill-apply' : '/api/workspace/sales-entry-draft-edit-apply';
    const {data} = await api.request(route, session, {...payload, token: requestId, previewHash}, {team});
    try {
      const result = verifyEdit(data, team, payload, mode, previewHash);
      const receipts = verifyImages(data,images,uuid);
      const current = await detail(id);
      if (current.version !== data.version || current.digest !== data.digest || (lookup && current.customerId !== lookup.customerId)) failResponse();
      if (data.suggestedPo !== undefined && current.draft.order.po !== data.suggestedPo) failResponse();
      if (data.optionalColumns !== undefined && selectedColumns(current.draft).join() !== data.optionalColumns.join()) failResponse();
      for (const change of data.changes) {
        const op = operations[change.index];
        if (!op || op.sheet !== 'lines' || !optionalFields.includes(op.field)) continue;
        const cell: Row = getCell(current, change.key);
        if (!cell.rowId || !change.key.endsWith('.' + op.field) || !op.rowId.startsWith('new:') && op.rowId !== cell.rowId ||
            cell.value !== change.after || change.after !== (op.op === 'clear' ? '' : op.value)) failResponse();
      }
      if (receipts.size && !current.imageHashes) failResponse();
      for (const [key,sha256] of receipts) {
        const cell = getCell(current,key,true);
        const expected = sha256 ? '[image]' : key.startsWith('note.') ? null : '';
        if (current.imageHashes?.[key] !== sha256 || cell.value !== expected) failResponse();
      }
      return {scope: {teamId: team, customerId: current.customerId}, ...result, verified: true};
    } catch {
      throw new CliError('READBACK_FAILED', '草稿提交已响应，版本或摘要回读未完成。请先查询草稿和变更，不要重复提交。', 5,
        {outcomeUnknown: true, retryable: false});
    }
  }
}
