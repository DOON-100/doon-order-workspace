# MES 数据映射与指标口径

[主表字段](../../lib/mes-dashboard.ts)和[专题字段](../../lib/mes-admin-sources.ts)定义中台保留的字段。[看板计算](../../lib/mes-dashboard-analytics.ts)处理分组、日期和指标，[PMC 关联](../../lib/mes-pmc-metrics.ts)单独计算入仓与齐料。取数窗口、权限和缓存见[接入与维护](mes-integration-guide.md)。

## 来源与关联键

| 数据 | LightMES 查询方法 | 关联或统计粒度 |
| --- | --- | --- |
| 工单 | `filterWorkorder` | `woid` 和 `workorderNo` 各自唯一。带客户、销售单号、产品编码、规格、数量、单位、状态和日期。 |
| 工序、排产 | `selectWorkorderProcedure`、`selectProductionBackParamsByTime` | 工序用 `wopid`。排产展开子任务，按 `wtid + workorderNo + procedureNo` 去重。 |
| 报工 | `selectWorkorderTaskActionStatistics`、`selectWorkorderReportDataByTime`、`selectProceduresReportDataByTime` | 明细、工单结果、工序结果共用 `wtaid + procedureNo + workorderNo`。 |
| 班次达成 | `selectComplishReport` | 工作日、部门、班次、维度和单位。`status=1` 为任务，`status=2` 为数量。 |
| 个人计件、组织 | `selectPieceWorkDetails`、`getUserList`、`getDepartmentList` | 计件按 `recordNo` 区分，员工按 `employeeNo` 关联姓名、职务和部门。 |
| 生产检验 | `selectInspectionBatches` | 按检验批看类型和判定，按工单、任务、工序、设备及人员工号追溯。 |
| 物料工艺 | `queryCraftHours`、`queryCraftHoursDetails` | `mtid` 关联物料与路线，按工序顺序展开部门、产线和单趟参数。 |
| 设备、灯色 | `getMachineList`、`getMachineDetailById`、`getTrilightCurrentColorList` | `mid` 标识设备，`sim` 关联灯色、在线状态和更新时间。 |
| 灯色历史、脉冲 | `getTrilightSummaryDurationTime`、`getTrilightEfficiencyOneDay`、`getTrilightCountByTimeSim` | 按 SIM 和日期取灯色变化、各色时长及脉冲计数。 |
| 设备效率、停机 | `selectOeeReport`、`selectErrorReport` | OEE 按设备、日期和班次统计。停机优先按 `lwlId` 去重，缺失时按日期、设备、开始时间、原因和工单组合识别。 |
| 安灯呼叫 | `andonApiController`、`selectAndonConfigByDName` | 按呼叫记录统计设备、主题、时间、状态和历时。按部门查标题及颜色配置。 |

## 工单与订单

日期统一使用 `Asia/Shanghai`。订单基准日优先取 `lastSuccessAt`，缺失时依次取 `windowStart` 和当天。报表以 `windowStart` 为查询日，缺失时用订单基准日。近 N 天包含基准日及前 N−1 天。

- **生产订单** 按客户隔离，依次采用 `orderNumber`、`salesorderNo`、合法工单号去末段、`remark`。销售单号单独分组。客户或订单标识不足时按独立工单保留。
- **工单号去尾** 仅接受四位年份、与 `customerNo` 一致的客户段、非空业务段和末尾数字序号。只去掉最后一段，保留中间色号等业务信息。
- **客户订单** 按客户和 `orderNumber`、`salesorderNo`、`remark` 中首个有效值去重。`planFollowWordNo` 只作跟单号。关联不全时保留已知数量，`salesOrderCount` 为 `null`。
- **状态** 返回值 1 待确认、2 异常、3 已确认、5 部分确认、9 已结产。状态为 9 或存在有效 `actualCompleteTime` 即视为完工。部门筛选按排产命中订单，整单状态仍看全部授权子工单。

| 指标 | 规则 |
| --- | --- |
| 在制与完工 | 全部子工单完工才算整单完工。未完工子单中，任一有当前工序、正的工单完工量或正的工序完工量，即为正在生产，其余待投产。所有在制订单保留，已完工订单按最早交期筛选，交期不全时保留。 |
| 在制交期 | 每单取未完工子单最早有效 `endTime`。早于基准日为逾期，当日至第 7 天为临期，之后正常。无有效交期单列。逾期按最长天数分为 1–7、8–30、31 天以上，每单只计一次。 |
| 周期 | 从全部子单最早 `createTime` 算至基准日，已完工订单算至最后实际完工日。建单日缺失或晚于基准日、完工日期不完整或顺序异常时周期未知。在制周期不全时不计算平均值和分布。 |
| 欠数 | 仅未完工工单参与，逐张算 `max(0, planQty − completedQty)`，按单位汇总。缺数保留未知，零值有效。工序完工数和报工良品数不能代替工单完工数。 |
| 进度 | 单位一致、数量完整且计划量大于零时取完工量 ÷ 计划量，上限 100%。否则取完成工序数 ÷ 工序总数，无工序时为零。计划量为正且完工量达到计划的工序计为完成。 |

## 报工与审批

三份报工按工单结果、工序结果、明细的顺序合并，同一组合键只计一次。结果的 `taskStartTime`、`taskEndTime` 映射到 `startTime`、`endTime`。明细缺少结束时间时保留结果时间。生产日期、审批人和审批时间保留在结果数据中。

| 指标 | 规则 |
| --- | --- |
| 统计日期 | 报工用 `endTime`，支持近 1、7、30、90、180 天及全部。缺失或无效时间仅在全部保留。 |
| 审批完成率 | 明细 `approveStatus` 为 0 或“审批中”归待审批，1 或“审批完成”归已审批。完成笔数 ÷ 总笔数。存在未知状态或无样本时不计算，不按审批人推断。 |
| 良率 | 仅已审批报工参与。`goodQty ÷ (goodQty + badQtyManufacturing + badQtyIncoming)`。按工序和单位分组，缺数量、缺单位或分母为零时不计算。顶部按单位汇总时还须为单条或同一工序。 |
| 杂项工单 | 未匹配常规工单的报工保留在全范围管理员台账。零良品、零时长或未匹配工单不足以认定为测试记录。 |

## 计件与质检

- 计件和检验接口按更新时间查询，专题“全部”固定从 `2026-06-01` 至上海当日。计件按绩效归属生产日 `productionDate` 统计，检验趋势用 `inspectionTime`，检验结果按批次计数。
- 工号唯一匹配名册才补姓名和职务。同名附工号，匹配失败保留工号。工时排行按当前职务分组，单人组或工种未知时只显示数值。
- 每日产出按职务和工序分组，任一缺失时按个人隔离。分配数量 `allocatedQty` 和分配工时 `allocatedHours` 分别求和，工单号在每天和当前页分别去重。参与时长 `participationHours` 单列。分配工时不能用于推断薪酬制度。
- 热力图每页最多 7 天，按当前组本页正值的最小值和最大值从蓝到红着色。零值计入人日均值，缺字段和无记录分开标记并排除。报工按执行任务计数，计件按人员分配记录计数，不能相加。

## 车间与设备

- **达成率** 车间产量取班次达成表。数量为 `completedTaskQty ÷ taskQty`，任务为 `completedTaskCount ÷ taskCount`，先汇总再相除，欠量取对应未完成字段。数量单位缺失或混用时采用任务口径。日均按各维度有记录的天数计算。任务计数缺值按零累计。
- **设备状态** 按台账统计设备，区分未接入、停用、离线和无回传。灯码 `001` 绿、`010` 黄、`100` 红、`000` 关灯，状态时间取 `updateDate`。脉冲计数不能替代良品数。
- **加工中** 报工查询传 `status=1`，须已开始、无结束时间且唯一匹配未完工工单。先按 `mid` 关联设备，仅缺 ID 时按唯一设备编号匹配。编号冲突排除。按设备、工单、工序去重，未匹配任务不能推断设备空闲。
- **OEE** 总体 OEE 和绿灯占比取有效样本算术平均，单值封顶 100%。产线灯色构成条将缺值按零处理，四色均值按合计归一。
- **停机与安灯** 停机按 `waitReason` 分组，按次数取前 6 项，`duration` 以分钟累加，缺值按零处理。安灯按呼叫次数统计，标题含“待料”或“缺料”计为待料呼叫。

## 计划与齐料

生产计划按工单交期归日、周或月，各期按生产订单去重。保留未完工需求，已完工工单限交期落在所选时段内。排产任务另按 `workDate` 计数。

确认投产要求全部子单状态为 3 或 9。工艺完备要求每张子单有 `allProcedure` 或按物料匹配到当前工艺清单的工序。排产覆盖要求每张子单在所选范围内有排产记录。工序进度按已完工、滞后、待排产、待核实、正常的优先级归类。停机中的断料、缺料、待料只作预警。

PMC 只读关联同客户下唯一匹配且全部明细可读的厂内订单，含归档，排除已取消和成品外发。按 PMC 订单去重，跨归档身份冲突时入仓指标未知。

| PMC 指标 | 原表字段与规则 |
| --- | --- |
| 入仓欠数 | 单位为副或空，订单量须为正，`BF` 包装入仓量可为零。逐行求 `max(0, 订单量 − BF)` 后累加。 |
| 入仓时效 | 全部明细足量、`BG` 入仓日有效且不晚于今天、`U` 排期有效时，任一 `BG > U` 即逾期。 |
| 齐料登记 | 每行 `AC` 配件、`AD` 板料、`AE` 配套均为有效日期或 `-` 才计入已登记行数。 |
