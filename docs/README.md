# 中台文档导航

[项目首页](../README.md) · [开发规范](../AGENTS.md) · [云端员工入口](operations/云端员工入口.md) · [内网版](operations/内网版使用说明.md)

## 业务手册

| 功能区 | 手册 |
| --- | --- |
| 客户项目 | [项目开发](sales/客户项目开发使用说明.md) · [跟进人筛选](sales/customer-project-follower-filter.md) |
| 业务跟进 | [附件与沟通](sales/business-followup.md) · [报价需求与 IE 待办](sales/quote-request-workflow.md) |
| 销售资料 | [销售原单](sales/sales-order-sources.md) · [颜色字段](sales/sales-color-fields.md) |
| 订单协作 | [订单流程](sales/order-workflow.md) · [汇总明细](sales/汇总明细使用说明.md) · [负责人匹配](sales/order-owner-usernames.md) |
| 工程协作 | [画图协作](engineering/工程画图协作与自动化方案.md) · [工程与客户报价流程](engineering/quotation.md) |
| 板材物料 | [板料清单](engineering/acetate-materials.md) · [整副 BOM](engineering/acetate-bom.md) |
| 工程报价 | [IE 报价总表](engineering/ie-quote-worksheet.md) · [主管线下确认](engineering/ie-offline-confirmation.md) |
| 报价依据 | [原表公式](engineering/ie-source-excel-formulas.md) · [价格与工艺库](engineering/ie-price-library.md) |
| 客户报价 | [特殊格式报价](engineering/客户特殊格式报价操作说明.md) · [历史模板导入](engineering/客户历史报价模板导入说明.md) |
| 历史价格 | [客户价格档案维护](engineering/客户历史价格档案维护.md) |
| 采购跟单 | [跟单总表](purchasing/采购跟单总表使用说明.md) · [供应商工作台](purchasing/供应商工作台使用说明.md) |
| 生产计划 | [PMC 排期总表](production/PMC排期总表使用说明.md) · [部门与工序](production/department-process-workspace.md) |
| 生产外协 | [金属外发](production/metal-outsourcing.md) |
| MES 报工 | [看板与台账](mes/mes-dashboard.md) · [指标计算](mes/mes-dashboard-metrics-spec.md) |
| 应收账款 | [业务流程](finance/accounts-receivable-process.md) · [权限](finance/ar-phase-one-access.md) |
| 客服 PI | [台账登记与到期计算](finance/order-pi-workspace.md) |
| 收款对账 | [实收与凭据](finance/receipt-ledger-workflow.md) · [三主体对账](finance/collection-workspace.md) |

## 系统接入与自动化

| 功能区 | 手册 |
| --- | --- |
| 系统管理 | [集成设置](operations/integration-settings.md) |
| 金蝶订单 | [采购同步](integrations/kingdee-readonly-query.md) · [销售订单](integrations/kingdee-sales-orders.md) |
| 金蝶档案 | [供应商来源](integrations/kingdee-supplier-readonly.md) · [桌面工作台](../desktop/kingdee-workbench/README.md) |
| MES 接入 | [LightMES 接入与维护](mes/mes-integration-guide.md) · [指标字段映射](mes/mes-metric-mapping.md) |
| 客户沟通 | [Chatwoot](integrations/chatwoot-trial.md) · [Gmail](../integrations/gmail-desktop-connector/README.md) |
| 员工 CLI | [使用说明](cli/cli-employee-guide.txt) · [命令手册](../cli/README.md) · [自动升级](cli/cli-auto-update.md) |
| CLI 维护 | [命令与导航对照](cli/cli-write-coverage.md) · [操作追踪](cli/cli-execution-log.md) |
| 数据工具 | [固定程序](automation/fixed-data-tools.md) · [操作登记](automation/data-tools-operation-register.md) |
| 程序调度 | [工具脚本](../scripts/data-tools/README.md) · [定时任务](automation/fixed-program-scheduling.md) |
| Agent 设计 | [职责边界](agent/agent-system-design.md) · [接入清单](agent/phase-one-implementation-checklist.md) |
| Agent 配置 | [DeepSeek 服务端](agent/deepseek-config.md) · [日历只读接口](agent/agent-schedule-readonly-bridge.md) |

## 开发与运维

| 功能区 | 手册 |
| --- | --- |
| 开发验收 | [本地测试](development/local-test-environment.md) · [首屏性能](development/first-screen-performance.md) |
| Excel 页面 | [验收约定](development/excel-workspace-contract.md) · [工作区表格清单](development/excel-workspace-tables.md) |
| 中台接口 | [接口索引](api-inventory/README.md) · [工作区清单](api-inventory/workspace-endpoints.md) |
| 部门工具 | [部门分组与接口映射](api-inventory/department-tools.md) |
| 业务数据 | [客户项目接口](sales/customer-project-contract.md) · [应收台账模型](finance/ar-unified-ledger-model.md) |
| 变更确认 | [采购变更](purchasing/purchase-change-confirmation.md) · [流程变更](production/process-change-confirmation.md) |
| 账号管理 | [人员类型](operations/account-personnel.md) · [登录历史](operations/账号登录历史.md) |
| 审计与备份 | [使用记录](operations/usage-history-script.md) · [加密备份](../encrypted-backups/README.md) |
| 构建验收 | [分包与 CI](development/native-ci.md) |
| 代码发布 | [发布流程](operations/code-only-release.md) · [部署工具](../deploy-tool/README.md) |
| 服务器维护 | [云端 Workbench](operations/alibabacloud-workbench-cli.md) · [网站巡检与恢复](operations/网站巡检与恢复.md) |
