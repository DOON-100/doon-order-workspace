# 中台文档导航

[仓库目录与开发命令](../README.md) · [开发和样式规范](../AGENTS.md) · [固定本地环境](local-test-environment.md) · [分包和 CI](native-ci.md) · [共享 AI 配置](deepseek-config.md) · [首屏性能](first-screen-performance.md)

## 业务手册

| 业务 | 常用说明 |
| --- | --- |
| [客户与销售](sales/) | [订单导入、原表协作与收货](sales/order-workflow.md) · [客户项目](../standalone/客户项目开发使用说明.md) · [跟进筛选](sales/customer-project-follower-filter.md) · [颜色字段](sales/sales-color-fields.md) |
| [工程与报价](engineering/) | [工程和客户报价](engineering/quotation.md) · [报价总表](engineering/ie-quote-worksheet.md) · [原表公式](engineering/ie-source-excel-formulas.md) · [板料](engineering/acetate-materials.md) · [BOM](engineering/acetate-bom.md) |
| [采购与生产](production/) | [供应商工作台](production/供应商工作台使用说明.md) · [排期](../standalone/PMC排期总表使用说明.md) · [金属外发](production/metal-outsourcing.md) · [MES 接入](production/mes-integration-guide.md) · [指标口径](production/mes-dashboard-metrics-spec.md) |
| [应收与结算](finance/) | [应收流程](finance/accounts-receivable-process.md) · [权限](finance/ar-phase-one-access.md) · [PI 台账](finance/order-pi-workspace.md) · [实收凭据](finance/receipt-ledger-workflow.md) · [对账](finance/collection-workspace.md) |
| [集成](integrations/) | [金蝶采购](integrations/kingdee-readonly-query.md) · [金蝶销售](integrations/kingdee-sales-orders.md) · [供应商档案](integrations/kingdee-supplier-readonly.md) · [Chatwoot 试运行](integrations/chatwoot-trial.md) |

## 开发与维护

- 表格按 [Excel 功能与验收约定](excel-workspace-contract.md) 和 [工作区表格](engineering/excel-workspace-tables.md) 实施。
- [运维](operations/)包含[账号与人员](operations/account-personnel.md)、[访问记录](operations/usage-history-script.md)、[代码更新](operations/code-only-release.md)和[服务器维护入口](operations/alibabacloud-workbench-cli.md)。
- [员工 CLI](../cli/README.md)提供[使用说明](cli-employee-guide.txt)、[自动升级](cli-auto-update.md)、[命令覆盖](cli-write-coverage.md)与[操作追踪](cli-execution-log.md)。
- [固定程序](automation/)包含[数据工具](automation/fixed-data-tools.md)、[操作登记](automation/data-tools-operation-register.md)与[定时任务](automation/fixed-program-scheduling.md)。Agent 参考[阶段清单](phase-one-implementation-checklist.md)和[设计边界](agent-system-design.md)。
- [接口总览](api-inventory.md)对应[生成的工作区清单](api-inventory/workspace-endpoints.md)与[部门映射](api-inventory/department-tools.md)。生成文件由脚本维护，修改接口后重新核对。
