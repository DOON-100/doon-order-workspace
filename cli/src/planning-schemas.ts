export type PlanningField={key:string;label:string;type:'number'|'text'|'select';min?:number;max?:number;unit?:string;integer?:boolean;options?:string[]};
export type PlanningCheck={kind:'lte'|'eq';left:string;right:string;message:string};
export type PlanningModule={key:string;name:string;titleLabel:string;ownerLabel:string;dueLabel:string;statuses:string[];fields:PlanningField[];checks:PlanningCheck[];finishChecks:PlanningCheck[];progressFields:string[]};
export type PlanningTool={key:'capacityGap'|'setupVariance';title:string;note:string;fields:PlanningField[]};
export type PlanningScenario={id:string;variant:number;edition:string;tagline:string;guide:string;modules:PlanningModule[];analysisTools:PlanningTool[]};

const text = (key: string, label: string): PlanningField => ({key, label, type: 'text'});
const select = (key: string, label: string, options: string[]): PlanningField => ({key, label, type: 'select', options});
const measure = (key: string, label: string, unit: string) => ({key, label, type: 'number' as const, min: 0, max: 1_000_000, unit});
const count = (key: string, label: string, unit: string) => ({...measure(key, label, unit), integer: true});
const limit = (left: string, right: string, message: string): PlanningCheck => ({kind: 'lte', left, right, message});

function tracked(total: ReturnType<typeof measure>, done: ReturnType<typeof measure>, details: PlanningField[],
                 editable: string[] = [], checks: PlanningCheck[] = []) {
  const finish: PlanningCheck = {kind: 'eq', left: done.key, right: total.key, message: '结束前须逐项核对，' + done.label + '应等于' + total.label};
  return {
    fields: [total, done, ...details],
    checks: [limit(done.key, total.key, done.label + '不能超过' + total.label), ...checks],
    finishChecks: [finish],
    progressFields: [done.key, ...editable],
  };
}

function scenario(id: string, edition: string, tagline: string, guide: string, modules: PlanningModule[]): PlanningScenario {
  const analysisTools: PlanningTool[] = [
    {
      key: 'capacityGap', title: '容量与负荷推演',
      note: '输入同一资源、同一窗口与同一工时口径。计算用于讨论，不能直接变更生产计划。',
      fields: [
        {key: 'available', label: '窗口可排工时', type: 'number', unit: '小时'},
        {key: 'existing', label: '已占用工时', type: 'number', unit: '小时'},
        {key: 'newDemand', label: '新增需求工时', type: 'number', unit: '小时'},
      ],
    },
    {
      key: 'setupVariance', title: '换型用时差异',
      note: '输入同一次换型计划与实际时数，不据此推断人员或设备效率。',
      fields: [
        {key: 'planned', label: '计划换型分钟', type: 'number', unit: '分钟'},
        {key: 'actual', label: '实际换型分钟', type: 'number', unit: '分钟'},
      ],
    },
  ];
  return {id, variant: Number(id), edition, tagline, guide, modules, analysisTools};
}

export const planningScenarios: PlanningScenario[] = [
  scenario('02', '订单排产版', '从确认需求到班次容量和实绩范围逐步核对。',
    '可排分钟须先扣除线下确认的停机和休息，所需分钟允许超出容量供协调。实绩核对范围含报废和转返修等去向，合格件单列；本地安排不自动派工、排优化或生产过账。', [
      {
        key: 'demand', name: '订单需求确认', titleLabel: '产品订单需求', ownerLabel: '需求计划员', dueLabel: '需求确认截止日',
        statuses: ['需求登记', '交期与范围对照', '确认依据核对', '需求确认记录完成'],
        ...tracked(count('requestedQty', '本单登记需求件数', '件'), count('confirmedQty', '有确认依据需求件数', '件'),
          [text('customerRef', '客户订单参考'), text('productCode', '产品编号'), select('source', '需求来源', ['客户订单', '备货计划', '内部协作'])]),
      },
      {
        key: 'slots', name: '日班容量安排', titleLabel: '日班排产窗口', ownerLabel: '排产计划员', dueLabel: '班次安排确认日',
        statuses: ['班次窗口登记', '需求工时核对', '安排意见记录', '班次安排记录完成'],
        fields: [
          measure('availableMinutes', '本班人工确认可排分钟', '分钟'), measure('assignedMinutes', '本班登记占用分钟', '分钟'), measure('requestedMinutes', '需求登记所需分钟', '分钟'),
          text('lineName', '生产线别'), text('basisRef', '工时依据编号'),
        ],
        checks: [limit('assignedMinutes', 'availableMinutes', '正式登记占用分钟不得超过本班确认可排分钟；超量需求另行协调')],
        finishChecks: [], progressFields: [],
      },
      {
        key: 'execution', name: '排产实绩范围', titleLabel: '排产实绩事项', ownerLabel: '实绩跟进计划员', dueLabel: '实绩报告截止日',
        statuses: ['计划范围登记', '实绩凭据跟进', '数量去向核对', '实绩范围核对完成'],
        ...tracked(count('plannedQty', '本次排产登记件数', '件'), count('accountedQty', '完工及处置核对件数', '件'),
          [count('goodQty', '实绩登记合格件数', '件'), text('planRef', '排产参考单号'), text('reportRef', '实绩报告编号')], ['goodQty', 'reportRef'],
          [limit('goodQty', 'accountedQty', '合格件数不能超过已有去向凭据件数')]),
      },
    ]),
  scenario('03', '能力负荷版', '对照资源容量、超量需求与扩容措施证据。',
    '所需工时允许大于可用工时以展示超量需求，正式安排才受容量约束。扩容和停机均引用线下确认资料，不自动相互抵扣，不优化资源或批准加班与设备运行。', [
      {
        key: 'capacity', name: '资源负荷登记', titleLabel: '资源负荷窗口', ownerLabel: '能力计划员', dueLabel: '窗口安排确认日',
        statuses: ['容量窗口登记', '需求工时汇集', '安排范围核对', '负荷资料记录完成'],
        fields: [
          measure('availableHours', '窗口确认可用工时', '小时'), measure('requiredHours', '窗口需求所需工时', '小时'), measure('committedHours', '已登记正式安排工时', '小时'),
          text('resource', '瓶颈资源'), text('window', '计划窗口'),
        ],
        checks: [limit('committedHours', 'availableHours', '正式安排工时不能超过已确认可用工时；超量需求保留待协调')],
        finishChecks: [], progressFields: [],
      },
      {
        key: 'expansion', name: '扩容措施资料', titleLabel: '能力协调措施包', ownerLabel: '扩容协调人', dueLabel: '措施确认期限',
        statuses: ['措施建议登记', '资源意见收集', '确认凭据核对', '扩容资料核对完成'],
        ...tracked(count('plannedMeasures', '约定扩容措施数', '项'), count('evidencedMeasures', '已有确认依据措施数', '项'),
          [select('method', '扩容协作方式', ['外协分流', '班次调整', '工装改善', '作业分解']), text('coordinator', '协作负责人')]),
      },
      {
        key: 'downtime', name: '停机窗口资料核对', titleLabel: '资源停机窗口清单', ownerLabel: '能力协调计划员', dueLabel: '停机安排确认日',
        statuses: ['窗口资料建立', '停机范围对照', '调整意见记录', '停机资料核对完成'],
        ...tracked(count('registeredWindows', '本期停机窗口数', '个'), count('verifiedWindows', '有依据确认窗口数', '个'),
          [measure('unavailableHours', '人工登记不可用工时', '小时'), text('equipmentOwner', '设备对接人')]),
      },
    ]),
  scenario('04', '物料齐套版', '把件号齐套、技术资料和缺口处置分开核对。',
    '件号覆盖率不推算数量齐套，替代材料和开工仍需线下审批。缺口处置件数包含已有依据的补料或需求范围调整，须注明去向；不计算可用库存或自动判断可开工。', [
      {
        key: 'materials', name: '开工物料件号核对', titleLabel: '工单物料准备包', ownerLabel: '物料计划员', dueLabel: '开工准备目标日',
        statuses: ['清单范围建立', '到料依据核对', '缺口反馈登记', '齐套资料核对完成'],
        ...tracked(measure('requiredCodes', '开工清单要求件号数', '种'), measure('confirmedCodes', '有确认依据件号数', '种'),
          [text('workOrder', '生产工单参考'), text('bomRev', '物料清单版本'), text('warehouseContact', '仓库对接人')]),
      },
      {
        key: 'technical', name: '开工技术资料核对', titleLabel: '工单技术资料包', ownerLabel: '技术准备协调人', dueLabel: '资料核对截止日',
        statuses: ['资料清单登记', '版本来源核对', '技术回复登记', '技术资料核对完成'],
        ...tracked(count('requiredDocs', '要求开工资料份数', '份'), count('verifiedDocs', '已核对版本资料份数', '份'),
          [text('drawingRev', '图纸受控版本'), text('processRev', '工艺受控版本')]),
      },
      {
        key: 'shortage', name: '缺料处置范围', titleLabel: '工单缺料事项', ownerLabel: '缺料跟进人', dueLabel: '缺料回复期限',
        statuses: ['缺口范围登记', '责任方反馈', '处置依据核对', '缺口资料范围完成'],
        ...tracked(count('gapQty', '本单确认缺口件数', '件'), count('resolvedQty', '有补料或范围调整依据件数', '件'),
          [select('approach', '缺料协作方向', ['供应补充', '需求窗口调整', '替代待评审', '范围修订']), text('materialCode', '缺口物料编号')]),
      },
    ]),
  scenario('05', '插单协调版', '核对插单影响、调整后容量与相关订单反馈。',
    '原任务和插单所需工时独立登记，不强制合计等于正式安排，转出范围写入证据。反馈完成不代表所有客户同意，插单批准、交期承诺和现场派工由公司线下执行。', [
      {
        key: 'impact', name: '插单影响核对', titleLabel: '插单协调事项', ownerLabel: '插单计划员', dueLabel: '影响意见截止日',
        statuses: ['插单申请登记', '相关订单核对', '调整意见汇集', '影响核对记录完成'],
        ...tracked(measure('affectedOrders', '登记受影响订单数', '单'), measure('reviewedOrders', '已有影响核对意见订单数', '单'),
          [text('urgentRef', '插单申请参考'), select('reason', '插单原因', ['客户急需', '返工补产', '样机需求', '内部协作'])]),
      },
      {
        key: 'reschedule', name: '调整后容量记录', titleLabel: '插单容量窗口', ownerLabel: '排程协调人', dueLabel: '调整安排确认日',
        statuses: ['调整窗口建立', '原单急单工时对照', '正式范围确认', '调整安排记录完成'],
        fields: [
          measure('availableHours', '调整后确认可排工时', '小时'), measure('originalHours', '原任务登记所需工时', '小时'), measure('urgentHours', '插单登记所需工时', '小时'), measure('committedHours', '调整后正式占用工时', '小时'),
          text('decisionRef', '线下调整依据编号'),
        ],
        checks: [limit('committedHours', 'availableHours', '调整后的正式占用工时不能超过已确认可排工时')],
        finishChecks: [], progressFields: [],
      },
      {
        key: 'feedback', name: '调整订单反馈资料', titleLabel: '插单变更反馈包', ownerLabel: '变更跟进计划员', dueLabel: '反馈资料截止日',
        statuses: ['反馈清单建立', '责任方意见收集', '变更凭据核对', '调整反馈记录完成'],
        ...tracked(count('requiredReplies', '本单要求反馈份数', '份'), count('receivedReplies', '已收有效反馈份数', '份'),
          [text('businessContact', '业务对接人'), text('changeRef', '计划变更参考')], ['changeRef']),
      },
    ]),
  scenario('06', '委外生产版', '按委外工序范围、资料准备与回厂交接协调计划。',
    '委外去向核对包括有依据的报废或补产调整，不能当作合格回厂量。后工序交接以资料为准，技术版本、质量验收、采购结算和真实库存均由公司相关岗位另行办理。', [
      {
        key: 'outsourcing', name: '委外生产范围', titleLabel: '委外生产批次', ownerLabel: '委外计划员', dueLabel: '委外要求回厂日',
        statuses: ['委外范围建立', '进度反馈登记', '回厂去向核对', '委外范围核对完成'],
        ...tracked(count('assignedQty', '本批委外登记件数', '件'), count('accountedQty', '回厂及处置核对件数', '件'),
          [text('partner', '委外协作方'), text('processCode', '委外工序编号'), measure('plannedDays', '登记工序计划周期', '天')]),
      },
      {
        key: 'documents', name: '委外技术准备', titleLabel: '委外技术资料包', ownerLabel: '委外准备协调人', dueLabel: '外发准备截止日',
        statuses: ['资料清单登记', '技术版本对照', '协作方反馈登记', '资料交接记录完成'],
        ...tracked(count('requiredDocs', '委外要求资料份数', '份'), count('verifiedDocs', '已核对交接份数', '份'),
          [text('drawingRev', '图纸版本'), text('processRev', '工艺版本')]),
      },
      {
        key: 'returns', name: '回厂交接节点', titleLabel: '委外回厂窗口', ownerLabel: '回厂跟进人', dueLabel: '后工序要求交接日',
        statuses: ['节点范围建立', '协作方到货反馈', '后工序交接核对', '回厂节点资料完成'],
        ...tracked(count('plannedBatches', '本窗口约定回厂批数', '批'), count('evidencedBatches', '有交接资料回厂批数', '批'),
          [text('nextOperation', '后续工序'), text('receivingContact', '回厂接收对接人')]),
      },
    ]),
  scenario('07', '换型排程版', '核对换型顺序、准备范围和窗口实际用时。',
    '实际换型用时允许超过计划，差异原因必须在推进证据说明。换型顺序人工决定，不自动优化排程；准备资料完成不是开线许可，工艺和现场安全程序仍由线下负责人员确认。', [
      {
        key: 'sequence', name: '换型顺序资料核对', titleLabel: '产品换型协调任务', ownerLabel: '换型计划员', dueLabel: '换型安排确认日',
        statuses: ['换型需求登记', '上下游意见收集', '顺序依据核对', '换型顺序记录完成'],
        ...tracked(count('requiredPoints', '顺序协调核对点数', '项'), count('agreedPoints', '有确认意见核对点数', '项'),
          [text('fromProduct', '上一产品'), text('toProduct', '目标产品'), text('sequenceRef', '线下顺序依据')]),
      },
      {
        key: 'windows', name: '换型窗口实绩', titleLabel: '换型时间记录事项', ownerLabel: '换型实绩跟进人', dueLabel: '换型实绩报告日',
        statuses: ['窗口资料登记', '实际用时记录', '差异原因核对', '窗口实绩记录完成'],
        fields: [
          measure('plannedMinutes', '登记计划换型分钟', '分钟'), measure('actualMinutes', '登记实际换型分钟', '分钟'),
          text('resource', '换型资源'), text('setupRev', '换型清单版本'), select('varianceReason', '用时差异原因', ['无新增差异', '物料等待', '工装调整', '程序核对']),
        ],
        checks: [],
        finishChecks: [], progressFields: ['actualMinutes', 'varianceReason'],
      },
      {
        key: 'readiness', name: '换型准备清单', titleLabel: '换型准备事项', ownerLabel: '准备协调人', dueLabel: '换型前准备日期',
        statuses: ['准备清单建立', '工具材料对照', '版本反馈记录', '换型准备资料完成'],
        ...tracked(count('requiredItems', '换型准备项目数', '项'), count('verifiedItems', '有准备凭据项目数', '项'),
          [text('lineContact', '线体对接人'), text('planRef', '换型计划参考')]),
      },
    ]),
  scenario('08', '周度滚动版', '按周窗口核对需求变动、计划评议与协调措施。',
    '每周窗口保留版本并人工登记变动，行数只衡量评议覆盖、不汇总不同产品产量。风险措施完成表示反馈完整，计划承诺与派工依据线下确认，不自动滚动日期或推算供需平衡。', [
      {
        key: 'weekly', name: '周计划评议清单', titleLabel: '周计划评议窗口', ownerLabel: '周计划负责人', dueLabel: '周计划评议日期',
        statuses: ['周窗口建立', '相关岗位评议', '调整依据核对', '周评议资料完成'],
        ...tracked(measure('planLines', '本周计划登记行数', '行'), measure('reviewedLines', '有评议意见行数', '行'),
          [text('weekRef', '计划周次'), text('revision', '周计划版本')]),
      },
      {
        key: 'changes', name: '周内需求变动核对', titleLabel: '周内需求变动事项', ownerLabel: '滚动跟进计划员', dueLabel: '变动回复期限',
        statuses: ['变动登记', '需求来源对照', '范围意见登记', '变动资料核对完成'],
        ...tracked(count('changeItems', '本周登记变动项数', '项'), count('confirmedItems', '有范围确认依据项数', '项'),
          [select('changeType', '需求变动类别', ['追加需求', '需求减少', '交期变化', '技术版本变化']), text('basisRef', '变动来源参考')]),
      },
      {
        key: 'risks', name: '周计划风险措施', titleLabel: '周计划协调措施包', ownerLabel: '风险协调计划员', dueLabel: '本周反馈截止日',
        statuses: ['措施清单建立', '责任反馈收集', '实施依据核对', '风险措施记录完成'],
        ...tracked(count('plannedActions', '本周约定协调措施数', '项'), count('evidencedActions', '有反馈凭据措施数', '项'),
          [select('riskType', '风险类别', ['资源不足', '供料延迟', '质量待处理', '版本切换']), text('actionOwner', '协作对接人')]),
      },
    ]),
  scenario('09', '新品试产版', '区分试产准备、批次去向与问题反馈证据。',
    '试产范围可包含失败样件和转测试等有依据去向，满足试验要求件单列，不代表量产合格率。准备或反馈完整不批准量产、工程变更或产品认证，正式评审在线下完成。', [
      {
        key: 'preparation', name: '试产准备清单', titleLabel: '新品试产准备包', ownerLabel: '试产计划员', dueLabel: '试产准备目标日',
        statuses: ['试产清单建立', '材料技术资料对照', '准备意见汇集', '试产准备资料完成'],
        ...tracked(count('requiredItems', '试产准备要求项数', '项'), count('verifiedItems', '有核对凭据项数', '项'),
          [text('engineeringRev', '工程版本'), text('pilotRef', '试产计划编号'), text('projectOwner', '项目对接人')]),
      },
      {
        key: 'pilot', name: '试产批次实绩核对', titleLabel: '新品试产批次', ownerLabel: '试产实绩跟进人', dueLabel: '试产结果提交日',
        statuses: ['试产范围建立', '实绩结果登记', '样件去向核对', '试产实绩记录完成'],
        ...tracked(count('scopeQty', '本次试产登记件数', '件'), count('accountedQty', '完工及处置核对件数', '件'),
          [count('goodQty', '记录满足试验要求件数', '件'), text('pilotRef', '试产批次参考'), measure('usedHours', '登记试产占线时数', '小时')], ['goodQty', 'usedHours'],
          [limit('goodQty', 'accountedQty', '满足试验要求件数不能超过已核对试产去向件数')]),
      },
      {
        key: 'feedback', name: '试产问题反馈范围', titleLabel: '试产问题事项', ownerLabel: '问题协调计划员', dueLabel: '问题回复期限',
        statuses: ['问题清单登记', '责任方反馈收集', '后续依据核对', '问题反馈记录完成'],
        ...tracked(count('issueItems', '本次试产问题项数', '项'), count('repliedItems', '有责任回复问题项数', '项'),
          [select('issueType', '问题类别', ['工艺', '材料', '设计', '测试']), text('changeRef', '工程跟踪参考')], ['changeRef']),
      },
    ]),
  scenario('10', '交付追踪版', '按确认交付范围、完工资料与交期风险跟进订单。',
    '交付凭据量仅计入本单确认范围，追加或取消先修改范围并保存依据。风险反馈完成不保证按期交付，实绩、发运、客户签收分别由各自真实凭据确认，不作自动库存或收入过账。', [
      {
        key: 'delivery', name: '订单交付凭据核对', titleLabel: '产品交付任务', ownerLabel: '交付计划员', dueLabel: '确认交付日期',
        statuses: ['交付范围建立', '生产反馈登记', '交付凭据核对', '交付范围核对完成'],
        ...tracked(count('confirmedQty', '本单确认交付件数', '件'), count('evidencedQty', '有交付凭据核对件数', '件'),
          [text('orderRef', '订单参考编号'), text('customer', '交付客户'), text('dispatchRef', '发运凭据参考')], ['dispatchRef']),
      },
      {
        key: 'completion', name: '完工资料跟进', titleLabel: '产品完工资料包', ownerLabel: '完工跟进计划员', dueLabel: '实绩资料截止日',
        statuses: ['报告清单建立', '班组反馈收集', '数量依据对照', '完工资料核对完成'],
        ...tracked(count('requiredReports', '本窗口应收实绩报告份数', '份'), count('receivedReports', '已核对收到报告份数', '份'),
          [text('productionContact', '生产对接人'), text('window', '报告统计窗口')]),
      },
      {
        key: 'risks', name: '交期风险反馈', titleLabel: '订单交期风险事项', ownerLabel: '交期协调计划员', dueLabel: '交期回复期限',
        statuses: ['风险资料建立', '原因依据核对', '协调回复登记', '交期风险反馈完成'],
        ...tracked(count('requiredReplies', '风险协调要求回复份数', '份'), count('verifiedReplies', '已有有效回复份数', '份'),
          [select('riskCause', '登记风险原因', ['供料延迟', '返工影响', '测试等待', '包装协调']), text('businessOwner', '交期协作人')]),
      },
    ]),
];
