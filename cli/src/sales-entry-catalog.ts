const page = ' [--limit <number>] [--offset <number>]';
const edit = '--team <id> --input <file> --version <number>';
const read = 'business-read-and-session-last-seen';
const withFile = 'business-read-and-optional-local-file';
const productionPo = ' [--po <production-no>]';
const preview = edit + page + ' [--output <file.json>]';
const apply = edit + ' --preview-hash <sha256> --request-id <uuid>';

export const salesEntryCommands = ([
  ['rules', '--team <id> [--output <file.json>]', '查看工作组销售开单规则，包含表头、明细和全部工艺列', withFile],
  ['progress', '--team <id>', '一次查询本人的开单填写进度和最近结果。预览不通知，网页未打开也会直接保存草稿', read],
  ['page-state', '--team <id> [--output <file.json>]', '查看本人销售开单各标签页、当前表单及本机草稿箱摘要', withFile],
  ['page-show', '<pageId> --team <id> [--draft <local-id>]' + page + ' [--output <file.json>]', '逐行查看当前表单或本机草稿的只读快照，图片只显示有无', withFile],
  ['customers', '--team <id> [--search <text>]' + page, '按客户编号或名称查询工作组中有开单权限的客户', read],
  ['draft-find', '--team <id> --input <file>' + productionPo, '按客户查找本人草稿，客户原 PO 可留空，两个单号都没有时列出同客户草稿', read],
  ['draft-list', '--team <id>' + page, '查询本人工作组中可访问的开单草稿', read],
  ['draft-show', '<id> --team <id>' + page + ' [--output <file.json>]', '查看表头、备注、工艺列、逐行内容和计算结果，可另存完整草稿', withFile],
  ['cell-get', '<id> --team <id> [--path <path>] [--row-id <id>] [--row <number>] [--field <field>] [--channel <channel>] [--output <file>]', '读取单元格和修改来源，图片显示原图摘要并可核验下载', withFile],
  ['empty-cells', '<id> --team <id> [--sheet <sheet>] [--field <field>] [--channel <channel>]' + page, '查找草稿中未填写的可录入格', read],
  ['changes', '<id> --team <id> --since-version <number>' + page, '查询指定版本后各单元格的最后变更，包括已清空的格子', read],
  ['fill-preview', preview + productionPo, '预览新建或补填及自动预填的生产单号，已有内容和图片保留', 'business-preview-and-optional-local-file'],
  ['fill-apply', apply + productionPo, '按预览补填或新建草稿，回读核验版本、预填生产单号和图片', 'business-write'],
  ['edit-preview', preview, '预览批量补填、替换或清空，图片改动按原图摘要核对', 'business-preview-and-optional-local-file'],
  ['edit-apply', apply, '按原预览和版本提交草稿修改，回读核验版本和图片', 'business-write'],
] as const).map(([action, args, description, effect]) => {
  const name = 'sales entry ' + action;
  return {name, action, usage: name + ' ' + args, description, effect};
});
