import {salesEntryCommands} from './sales-entry-catalog.js';
import type {Row} from './business.js';

type Command = typeof salesEntryCommands[number];
type Action = Command['action'];
type Status = 'ready' | 'needs_confirmation' | 'needs_input' | 'conflict' | 'blocked' | 'completed';
type Option = {id: string; label: string; version?: number} | {rowIndex: number; label: string};
type Details = {question?: string; options?: Option[]; warnings?: string[]};

// Action names come only from the local command catalog. Never embed argument strings in next.
const names = new Map(salesEntryCommands.map(({name, action}) => [action, name]));
function step(status: Status, message: string, actions: Action[], details: Details = {}) {
  return {status, message, actions: actions.map(action => names.get(action)!), ...details};
}

function customers({rows, total, offset, nextOffset}: {rows: Row[]; total: number; offset: number; nextOffset: number|null}, search?: string) {
  if (!total) return step('needs_input', '没有匹配的授权客户。', ['customers'],
    {question:'请提供正确的客户编号或建档名称。'});
  if (!rows.length) return step('ready','当前页为空，请从第一页重新查看候选客户。',['customers']);
  const normalized = (value:string) => value.normalize('NFKC').trim().toLowerCase();
  const term = normalized(search ?? '');
  if (total === 1 && term && [rows[0].customerCode, rows[0].customer].some(value => normalized(value) === term))
    return step('ready', '已唯一匹配客户，请用客户档案编号查找本人草稿。', ['draft-find']);
  const options = rows.map(({id,customerCode}, i) => {
    const code = customerCode.normalize('NFKC');
    const label = /^[a-z0-9-]{1,40}$/i.test(code) ? code : '客户 ' + (offset+i+1);
    // Nonstandard identifiers stay in data.page.rows and are referenced by position.
    return /^[\p{L}\p{N}_.:-]+$/u.test(id) ? {id,label} : {rowIndex:i,label};
  });
  return step('needs_confirmation','请核对客户编号和名称，不能按排列顺序选定客户。',['customers','draft-find'],{
    question:'这张订单属于哪个客户？', options,
    ...(offset || nextOffset !== null ? {warnings:['选项仅含本页客户，请核对分页结果。']} : {}),
  });
}

function find(data: Row) {
  if (data.target) return data.target.version === 0
    ? step('ready','没有匹配的已保存草稿。核对未同步的同单内容后，使用版本 0 预览新建。',['page-state','fill-preview'])
    : step('ready','已定位草稿，请先读最新内容和稳定行编号。',['draft-show']);
  const options: Option[] = data.matches.map(({id,version,lineCount}:Row, i:number) => ({
    id,version,label:'草稿 ' + (i+1) + (Number.isSafeInteger(lineCount) ? ' · ' + lineCount + ' 行' : ''),
  }));
  if (data.newDraft) options.push({id:data.newDraft.id, version:0, label:'新建订单'});
  return step('needs_confirmation', data.newDraft
    ? '没有提供单号。同一客户可能有多张订单，请核对草稿内容或明确新建。'
    : '单号不足以确定草稿，请核对候选与原单。单号冲突时请先更正查找条件。',
    data.newDraft ? ['draft-show','fill-preview'] : ['draft-show','draft-find'], {
    question:data.newDraft ? '继续填写哪份草稿，还是新建订单？' : '这张订单对应哪份草稿？', options,
  });
}

function batch(action: Action, data: Row) {
  const warnings: string[] = [];
  if (data.skipped) warnings.push('保留已有内容 ' + data.skipped + ' 格，不得自动改用编辑覆盖。');
  if (data.issueCount) warnings.push('有 ' + data.issueCount + ' 项校验提示，请在审核前核对。');
  if (data.suggestedPo?.endsWith('-')) warnings.push('生产单号仅预填了前缀，审核前须补全。');
  const modified = data.changed || data.columnsChanged;
  if (data.verified) return step('completed',modified ? '草稿已保存并回读核验。' : '草稿无改动，已回读核验。',[],{warnings});
  if (!modified) return step('completed','预览未发现需要写入的变更，无需提交。',[],{warnings});
  if (data.columnsChanged) warnings.push('本次将调整可选表头，请核对 previousOptionalColumns 和 optionalColumns。');
  if (data.page?.nextOffset != null)
    return step('ready','请先查看后续变更，或通过 --output 查看完整预览。',[action],{warnings});
  const edit = action === 'edit-preview';
  if (edit) warnings.push('仅可改动用户已明确授权的表头、目标格和值。目标不明确时先询问，原值不符时停止。');
  return step('ready','核对全部预览和授权范围后，使用相同输入、版本、预览摘要和唯一请求号提交。',
    [edit ? 'edit-apply' : 'fill-apply'],{warnings});
}

export function entryNext(command: string, result: unknown, search?: string) {
  const action = salesEntryCommands.find(item => item.name === command)?.action;
  if (!action) return;
  const data = result as Row;
  switch (action) {
    case 'rules': return step('ready','已获取开单规则，请核对当前工作组的客户。',['customers']);
    case 'customers': return customers(data.page, search);
    case 'draft-find': return find(data);
    case 'fill-preview': case 'edit-preview': case 'fill-apply': case 'edit-apply': return batch(action, data);
    case 'page-state':
      return data.pages?.length || data.count
        ? step('ready','页面快照只供核对，写入前读取已保存的草稿。',['page-show','draft-find'])
        : step('ready','没有在线快照，请查看已保存草稿。未上报的离线编辑不可见。',['draft-list','draft-find']);
    case 'page-show':
      if (data.file) return step('ready','请核对导出的只读快照和同步状态，同单未同步时请暂停写入。',['page-state']);
      if (['editing','saving','local','conflict','error'].includes(data.record?.status))
        return step('conflict','表单尚未同步，请保留人工输入，等同步完成后再核对。',['page-state']);
      return step('ready','不要用页面序号或本机编号提交。请重新定位已保存草稿。',['draft-find','draft-show']);
    case 'progress':
      return step('ready',data.inFlight.length ? '正在填写或保存，请勿重复提交。' : '进度仅为即时信息，请以草稿回读为准。',['draft-show']);
    case 'draft-list': return step('ready','请核对草稿，不能仅凭客户相同认定同单。',['draft-show','draft-find']);
    case 'draft-show':
      if (data.page?.nextOffset != null) return step('ready','还有明细，请按相同版本读取后续分页。',['draft-show']);
      return step('ready','请按稳定行编号核对明细，默认只补空格。',['cell-get','empty-cells','fill-preview']);
    case 'cell-get': case 'empty-cells': case 'changes':
      return step('ready','已读取草稿信息。补空用填写预览，明确要求改值时才使用编辑预览。',['draft-show','fill-preview','edit-preview']);
  }
}

export function entryFailure(command: string, error: {code: string; outcomeUnknown?: boolean}) {
  if (!salesEntryCommands.some(item => item.name === command)) return;
  if (error.outcomeUnknown || error.code === 'READBACK_FAILED')
    return step('blocked','提交结果待核对，请查询原草稿和变更，禁止重复写入。',['draft-show','changes']);
  if (error.code === 'CONFLICT')
    return step('conflict','不要覆盖当前内容。请核对网页、草稿和原值，重新读取并预览。',['page-state','draft-find','draft-show']);
  if (['INVALID_INPUT','INVALID_ARGUMENT','OUTPUT_EXISTS','OUTPUT_TOO_LARGE'].includes(error.code))
    return step('needs_input','请按错误提示检查参数或输入文件。',['rules'],{question:'请核对所需的输入信息。'});
  return step('blocked','本次操作未完成，请先处理错误，不能跳过权限或校验。',[]);
}
