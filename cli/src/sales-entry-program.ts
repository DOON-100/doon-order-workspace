import type {Command} from 'commander';
import type {FoundationService} from './service.js';
import {salesEntryCommands} from './sales-entry-catalog.js';

export function registerSalesEntry(sales: Command, foundation: () => FoundationService, result: (name: string, data: unknown, search?: string) => void) {
  const group = sales.command('entry').description('销售开单页面与同步草稿');
  for (const {action, name, description} of salesEntryCommands) {
    const command = group.command(action).description(description).requiredOption('--team <id>', '业务组 ID');
    if (!['cell-get','draft-find','page-state','progress','rules'].includes(action) && !action.endsWith('-apply'))
      command.option('--limit <number>', '每页 1 至 100 条').option('--offset <number>', '起始偏移，从 0 开始');
    if (action === 'rules' || action === 'draft-show' || action.startsWith('page-') || action.endsWith('-preview'))
      command.option('--output <file.json>', '完整 JSON 新文件，不与分页参数同用');
    if (action === 'draft-find' || action.startsWith('fill-'))
      command.option('--po <production-no>', '附加查重用的完整生产单号，推荐改用输入文件顶层 po，两者不可同时传');
    if (action === 'rules') {
      command.action(async options => result(name, await foundation().salesEntry().rules(options)));
    } else if (action === 'progress') {
      command.action(async options => result(name, await foundation().salesEntry().progress(options)));
    } else if (action === 'page-state') {
      command.action(async options => result(name, await foundation().salesEntry().pageState(options)));
    } else if (action === 'page-show') {
      command.argument('<pageId>', 'page-state 返回的标签页 UUID')
        .option('--draft <local-id>', '指定该页个人草稿箱中的本机编号，默认读取当前表单')
        .action(async (pageId, options) => result(name, await foundation().salesEntry().pageShow(pageId, options)));
    } else if (action === 'customers') {
      command.option('--search <text>', '按客户编号或名称搜索')
        .action(async options => result(name, await foundation().salesEntry().customers(options), options.search));
    } else if (action === 'draft-find') {
      command.requiredOption('--input <file>', '含 customerId 的 UTF-8 JSON 文件，customerPo 和 po 可省略')
        .action(async options => result(name, await foundation().salesEntry().find(options)));
    } else if (action === 'draft-list') {
      command.action(async options => result(name, await foundation().salesEntry().list(options)));
    } else if (action === 'edit-preview' || action === 'edit-apply' || action === 'fill-preview' || action === 'fill-apply') {
      const fill = action.startsWith('fill-');
      command.requiredOption('--input <file>', (fill ? '含 customerId、id 和 operations 的 JSON 文件，customerPo 可省略' : '含 id 和 operations 的 JSON 文件') +
        '，可传 optionalColumns 调整表头，图片 file 相对于此文件')
        .requiredOption('--version <number>', fill ? '继续填写用对应草稿的当前版本，新建用 0' : '正在编辑的草稿版本');
      if (action.endsWith('-apply')) command.requiredOption('--preview-hash <sha256>', '原预览返回的 previewHash')
        .requiredOption('--request-id <uuid>', '本次提交的幂等 UUID');
      command.action(async options => result(name, await foundation().salesEntry().edit(action, options)));
    } else {
      command.argument('<id>', '服务器草稿 ID');
      if (action === 'changes') command.requiredOption('--since-version <number>', '只看高于此版本的格子，0 表示全部已记录变更');
      if (action === 'empty-cells') command.option('--sheet <sheet>', 'header、lines 或 note');
      if (action === 'empty-cells' || action === 'cell-get')
        command.option('--field <field>', '字段名或工艺代码').option('--channel <channel>', '工艺原文 source 或人工改译 zh、en');
      if (action === 'cell-get') command.option('--path <path>', '例如 header.customerPo、optionalColumns.sku、lines.<rowId>.P10.zh 或 note.images.1')
        .option('--row <number>', '明细行号，从 1 开始').option('--row-id <id>', '明细稳定行 ID')
        .option('--output <file>', '仅图片格，下载到新文件');
      command.action(async (id, options) => result(name, await foundation().salesEntry().read(action, id, options)));
    }
  }
}
