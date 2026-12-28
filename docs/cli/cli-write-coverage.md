# CLI 与中台导航对照

根据[导航检查程序](../../cli/scripts/audit-navigation-coverage.mjs)核对页面与已登记命令族。可用动作、参数和副作用见[命令目录](../../cli/docs/commands.md)。实际权限由服务端确认。一个命令族涉及某页的数据，不代表已经覆盖所有表单、按钮或写入。

在仓库根目录执行 `node cli/scripts/audit-navigation-coverage.mjs --output test-output/navigation-check.json`。输出文件名须未被使用。检查新增路由的处理器、角色、原件、提交与回读，再更新下表。

| 部门 | 页面 | 范围 | 关联命令族 | 说明 |
| --- | --- | --- | --- | --- |
| overview | `workbench` | 有相关命令 | `system workspace`、`system collaboration`、`management communications` | 按命令帮助核对 |
| overview | `business-process` | 页面展示，可查相关数据 | `system workspace` | 端到端总览是导航与解释；不增加跨阶段自动批准或统一完成门禁 |
| overview | `personal-tasks` | 有相关命令 | `system workspace`、`system collaboration` | 按命令帮助核对 |
| overview | `reports` | 有相关命令 | `system workspace` | 按命令帮助核对 |
| sales | `customers` | 有相关命令 | `sales customers`、`sales attachments`、`finance payment-terms` | 按命令帮助核对 |
| sales | `customer-followup-queue` | 有相关命令 | `sales customers`、`sales customer-tasks` | 客户档案的跟进记录、下次安排和客户任务。项目开发中的“我的客户跟进”沿用 sales followups |
| sales | `customer-projects` | 有相关命令 | `sales projects`、`sales followups`、`sales attachments`、`engineering projects`、`finance project`、`system collaboration` | 按命令帮助核对 |
| sales | `process-rfq` | 有相关命令 | `sales inquiries` | 按命令帮助核对 |
| sales | `sales` | 有相关命令 | `sales orders`、`sales sources` | 按命令帮助核对 |
| sales | `customer-quotes` | 有相关命令 | `sales quotes` | 按命令帮助核对 |
| sales | `sales-order-entry` | 部分操作受限 | `sales entry` | 查询开单规则、本人页面和个人草稿箱、授权客户，按客户 PO 与生产单号查重，新建或补填同步草稿，逐格读写、核查空格，按原图摘要上传、替换、清空和下载产品图及备注图，预览、提交、回读和查询变更。审核、归档、修订和导出仍在网页完成 |
| sales | `customer-price-archive` | 有相关命令 | `sales prices` | 按命令帮助核对 |
| sales | `mail` | 部分操作受限 | `management communications`、`sales followups` | 人工邮件与历史档案；没有真实外发SMTP授权 |
| sales | `whatsapp` | 部分操作受限 | `management communications` | 人工WhatsApp登记，canSend=false；不伪装支持真实发送 |
| sales | `communications` | 有相关命令 | `management communications`、`sales followups` | 按命令帮助核对 |
| service | `service` | 有相关命令 | `sales orders`、`service documents`、`service records` | 按命令帮助核对 |
| service | `order-confirmations` | 有相关命令 | `service documents`、`service pi` | 按命令帮助核对 |
| service | `factory-orders` | 有相关命令 | `purchasing factory-orders` | 按命令帮助核对 |
| service | `kingdee-sales` | 暂缓 | 无 | 12条金蝶命令保留但按用户指示暂缓，不纳入本期成品动作 |
| service | `process-complaint` | 有相关命令 | `finance complaints` | 按命令帮助核对 |
| service | `completed` | 有相关命令 | `planning orders`、`sales orders` | 按命令帮助核对 |
| engineering | `ie-quotes` | 有相关命令 | `engineering ie-quotes` | [工作台命令](../../cli/docs/engineering.md#报价工作台与旧表导入)支持按工作组查询台账、明细和当前审批状态，管理员可预览旧表、确认选页导入并下载整本原件。既有工程单的修改仍须 ID 和版本。手工新建和审批在网页完成。工作台、任务和草稿导出须通过[报价中台准入检查](../engineering/quotation.md)。业务交接收件及原件另按客户、版本和收件范围校验。 |
| engineering | `engineering-materials` | 有相关命令 | `service documents`、`engineering drawings`、`engineering sops` | 按命令帮助核对 |
| engineering | `engineering-drawings` | 有相关命令 | `engineering drawings`、`engineering sops` | 按命令帮助核对 |
| engineering | `process-sample` | 有相关命令 | `engineering records` | 按命令帮助核对 |
| engineering | `process-engineering-change` | 有相关命令 | `engineering records` | 按命令帮助核对 |
| planning | `production-planning` | 页面展示，可查相关数据 | `planning orders`、`planning pmc`、`planning rounds`、`planning control` | 保留原生产计划分组和上下文；目录不授予PMC写入权限 |
| planning | `pmc-handoff` | 有相关命令 | `sales orders`、`planning orders` | 按命令帮助核对 |
| planning | `process-material-kit` | 有相关命令 | `warehouse records` | 按命令帮助核对 |
| planning | `pmc` | 有相关命令 | `planning pmc`、`planning rounds` | 按命令帮助核对 |
| planning | `finished-outsourcing` | 部分操作受限 | `operations finished` | 仅限员工侧办理，不代供应商操作。外部人员只使用 SRM 报价功能 |
| planning | `pmc-accessories` | 仅网页操作 | 无 | 配件订单跟进表尚未接入 CLI |
| planning | `pmc-dashboard` | 页面展示，可查相关数据 | `planning pmc`、`planning orders` | 可查询已授权的 PMC 总表和订单，CLI 不提供看板写入或布局同步 |
| planning | `dashboard` | 页面展示，可查相关数据 | `planning orders`、`system workspace` | 可查询原授权记录与固定报告；网页统计可视化不是独立CLI图表接口 |
| planning | `planning-control` | 有相关命令 | `planning control` | 按命令帮助核对 |
| planning | `orders` | 有相关命令 | `planning orders`、`sales orders` | 按命令帮助核对 |
| planning | `mine` | 有相关命令 | `planning orders` | 按命令帮助核对 |
| purchasing | `acetate-materials` | 部分操作受限 | 无 | 板料库尚未接入 CLI；原料资料与报价材料命令不代表板料库维护 |
| purchasing | `supplier-workspace` | 暂缓 | 无 | 供应商待交源表/金蝶工作空间，不能用普通采购台账代替其迁入或同步 |
| purchasing | `supplier-pending` | 暂缓 | 无 | 金蝶待交源表迁入/同步按用户指示暂缓 |
| purchasing | `supplier-pending-dashboard` | 部分操作受限 | 无 | 供应商待交看板未接入 CLI，不提供看板写入或金蝶源表同步 |
| purchasing | `supplier-directory` | 部分操作受限 | `purchasing suppliers` | 现有供应商主档命令只覆盖已接入字段；页面其他目录与供应商待交源表不冒认为完整CLI能力 |
| purchasing | `supplier-followup` | 部分操作受限 | `purchasing purchases` | 历史采购台账可维护；金蝶待交源表跟进不冒认为同表单 |
| purchasing | `supplier-samples` | 暂缓 | 无 | 供应商待交源表的样品视图，源表迁入/同步暂缓 |
| purchasing | `supplier-kit` | 暂缓 | 无 | 供应商待交源表配套视图，不能用process-material-kit冒认同记录 |
| purchasing | `supplier-risk` | 暂缓 | 无 | 供应商待交源表风险视图，源表迁入/同步暂缓 |
| semifinished-outsourcing | `supplier-semifinished` | 部分操作受限 | `purchasing outsource` | 现有外协命令仅按原业务接口处理；半成品外发新工作台的完整字段与联动未作为CLI接入 |
| semifinished-outsourcing | `supplier-semifinished-plastic` | 部分操作受限 | `purchasing outsource` | 塑料半成品外发工作台的原Excel与独立联动未作为CLI完整接入 |
| semifinished-outsourcing | `process-packaging` | 有相关命令 | `warehouse records` | 按命令帮助核对 |
| semifinished-outsourcing | `outsourcing-catalog` | 部分操作受限 | 无 | 公司共享外发基础资料是独立页面；未登记完整CLI读写契约 |
| semifinished-outsourcing | `outsourcing-workbooks` | 部分操作受限 | 无 | 原Excel与字段查询保留网页和工作簿能力；未开放员工CLI对应命令 |
| plating-outsourcing | `supplier-plating` | 部分操作受限 | `purchasing outsource` | 电镀外发工作台的原Excel与独立联动未作为CLI完整接入 |
| warehouse | `receiving` | 有相关命令 | `operations receipts`、`purchasing outsource`、`purchasing purchases` | 按命令帮助核对 |
| warehouse | `process-warehouse` | 有相关命令 | `warehouse records` | 按命令帮助核对 |
| warehouse | `production-shipments` | 有相关命令 | `service documents`、`operations shipments` | 按命令帮助核对 |
| warehouse | `logistics-waybills` | 有相关命令 | `service documents`、`service shipments` | 按命令帮助核对 |
| warehouse | `shipment-followups` | 有相关命令 | `service shipments` | 按命令帮助核对 |
| production | `department` | 有相关命令 | `operations ledger` | 按命令帮助核对 |
| production | `supplier-outsourcing` | 有相关命令 | `purchasing outsource`、`purchasing suppliers`、`purchasing supplier-quotes` | 按命令帮助核对 |
| production | `mes-dashboard` | 部分操作受限 | 无 | MES 看板未接入 CLI，报工和原件命令不提供看板写入或 MES 同步 |
| production | `mes-equipment` | 网页只读 | 无 | 全部已登录的内部员工可查看全厂设备信息和三色灯 |
| production | `mes-piecework` | 网页只读 | 无 | 全部已登录的内部员工可查看全厂生产计件 |
| production | `mes-quality` | 网页只读 | 无 | 全部已登录的内部员工可查看全厂物料与质量 |
| production | `mes-organization` | 网页只读 | 无 | 全部已登录的内部员工可查看全厂组织与配置 |
| production | `mes` | 部分操作受限 | `operations reports`、`operations corrections` | MES来源/更正为固定中台记录与原件链路，无真实MES外呼 |
| production | `losses` | 有相关命令 | `operations losses` | 按命令帮助核对 |
| quality | `process-iqc` | 有相关命令 | `quality records` | 按命令帮助核对 |
| quality | `process-first-article` | 有相关命令 | `quality records` | 按命令帮助核对 |
| quality | `process-process-quality` | 有相关命令 | `quality records` | 按命令帮助核对 |
| quality | `process-outsourcing-quality` | 有相关命令 | `quality records` | 按命令帮助核对 |
| quality | `process-oqc` | 有相关命令 | `quality records` | 按命令帮助核对 |
| quality | `process-shipment-release` | 有相关命令 | `warehouse records` | 按命令帮助核对 |
| finance | `payment-terms` | 有相关命令 | `finance payment-terms` | 按命令帮助核对 |
| finance | `supplier-reconciliation` | 部分操作受限 | `finance reconciliations`、`purchasing purchases` | 独立流程对账与历史采购台账分别保留；金蝶源表视图同步暂缓 |
| finance | `process-supplier-reconciliation` | 有相关命令 | `finance reconciliations` | 按命令帮助核对 |
| finance | `ar-workspace` | 有相关命令 | `finance ar` | 按命令帮助核对 |
| finance | `service-receivables` | 有相关命令 | `finance receivables` | 按命令帮助核对 |
| finance | `project-finance` | 部分操作受限 | `finance project` | 账务凭据登记与核实；不调用银行实际转账 |
| finance | `finance-documents` | 有相关命令 | `finance records`、`service documents`、`finance project` | 按命令帮助核对 |
| management | `business-rules` | 部分操作受限 | `admin management` | 固定规则/政策；不开放任意规则脚本或模型执行 |
| management | `imports` | 部分操作受限 | `system workspace`、`sales sources` | 普通/原版固定导入；初始历史迁入保留本机维护演练，不暴露任意数据路径 |
| management | `settings` | 部分操作受限 | `admin management`、`management communications` | 固定元数据与配置；正式运行/调度/私有托管配置不开放 |
| management | `members` | 部分操作受限 | `admin management` | 内部管理员可为已绑定的供应商账号设置 `srmQuote`，省略时保留原授权。其他外部人员仅可进入 SRM 待授权页。CLI 不创建或重置认证账号密码 |
| management | `maintenance` | 部分操作受限 | `doctor` | 仅健康/身份诊断；不运行部署、备份恢复、密钥或认证维护 |
| management | `business-tools` | 部分操作受限 | `system workspace` | 固定工作簿、归属、费用任务与报告；无任意Shell/SQL/路径执行 |
