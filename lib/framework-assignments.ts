export const methodNames = {
  discover: '客户发现与身份核对',
  research: '客户背景与价值判断',
  context: '客户与订单上下文关联',
  reply: '回复草稿整理',
  requirements: '工程需求提取与检查',
  versions: '文件版本与影响检查',
  quotation: '工程报价转销售报价',
  pi: '客户订单核对与 PI 准备',
  production: '生产单准备与投产条件检查',
  receipts: '到账与退款依据核对',
  balance: '本票尾款与定金抵扣核算',
  shipping: '实际出货取数与单据准备',
  templates: '模板字段映射与生成',
  handoff: '部门交接完整性检查',
  nda: 'NDA 内部原则比对',
  progress: '进度整理与到期提醒',
} as const;

export const agentMethods = {
  inquiry: ['discover', 'research', 'context', 'reply'],
  development: ['research', 'context', 'reply', 'requirements', 'nda', 'handoff', 'progress'],
  service: ['context', 'reply', 'versions', 'receipts', 'progress'],
  quotation: ['versions', 'quotation', 'templates'],
  pi: ['context', 'pi', 'templates'],
  shipping: ['versions', 'shipping', 'templates'],
  engineering: ['context', 'requirements', 'versions', 'handoff'],
  pmc: ['pi', 'receipts', 'versions', 'production', 'handoff', 'progress'],
  finance: ['pi', 'receipts', 'balance', 'templates', 'handoff'],
} as const satisfies Record<string, readonly (keyof typeof methodNames)[]>;

export const flowAgents = {
  inquiry: ['inquiry'],
  development: ['development'],
  service: ['service'],
  engineering: ['engineering', 'service'],
  quotation: ['quotation', 'service'],
  pi: ['pi', 'finance'],
  production: ['finance', 'pmc', 'engineering'],
  shipment: ['shipping', 'finance'],
  pickup: ['finance', 'shipping', 'service'],
} as const satisfies Record<string, readonly (keyof typeof agentMethods)[]>;
