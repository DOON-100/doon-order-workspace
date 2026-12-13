# 数据工具操作登记

[工具手册](../../scripts/data-tools/README.md)说明输入、默认路径、授权和调用方式。[中台固定工具](fixed-data-tools.md)使用独立的会话鉴权和参数校验。下表列出的本机维护脚本只供获授权的操作员使用。

执行前检查目标、原件、备份、写入范围和副作用。预览可能保存批次、文件或审计。没有明确只读入口的工具不得试跑。迁移后核对记录、原件哈希、授权和重复请求。

| 脚本 | 用途 |
| --- | --- |
| [`workbook.py`](../../scripts/data-tools/workbook.py) | 读工作簿，写检查/行数据/图片产物 |
| [`inspect-purchase.py`](../../scripts/data-tools/inspect-purchase.py) | 固定采购模板检查，输出明细 |
| [`split-workbook.mjs`](../../scripts/data-tools/split-workbook.mjs) | 按审核归属生成拆分工作簿与分类结果 |
| [`merge_workbooks.py`](../../scripts/data-tools/merge_workbooks.py) | 生成新工作簿与保全报告 |
| [`prepare-quote.mjs`](../../scripts/data-tools/prepare-quote.mjs) | 复制原件并生成报价任务包 |
| [`customer-price-template-to-json.mjs`](../../scripts/data-tools/customer-price-template-to-json.mjs) | 固定价格模板转 JSON |
| [`import-purchase-live.mjs`](../../scripts/data-tools/import-purchase-live.mjs) | 保存采购导入任务、原件并分批提交 |
| [`import-customer-quote.mjs`](../../scripts/data-tools/import-customer-quote.mjs) | 创建报价草稿并上传原件 |
| [`import-customer-price-archive.mjs`](../../scripts/data-tools/import-customer-price-archive.mjs) | 追加历史价格及原件 |
| [`import-customer-followup.mjs`](../../scripts/data-tools/import-customer-followup.mjs) | 跟进/邮件迁入及选定转项目 |
| [`import-ivy-service.mjs`](../../scripts/data-tools/import-ivy-service.mjs) | 服务历史增量迁入 |
| [`import-engineering-drawings.mjs`](../../scripts/data-tools/import-engineering-drawings.mjs) | 工程画图历史增量迁入 |
| [`export-workspace.mjs`](../../scripts/data-tools/export-workspace.mjs) | 只读库，生成范围化 JSON |
| [`audit-customer-project-relations.mjs`](../../scripts/data-tools/audit-customer-project-relations.mjs) | 全库关系/附件只读检查，写报告 |
| [`quote-maintenance.mjs`](../../scripts/data-tools/quote-maintenance.mjs) | 报价创建/费用维护，副本演练与应用 |
| [`publish-finished-outsourcing.mjs`](../../scripts/data-tools/publish-finished-outsourcing.mjs) | 分类及供应商委外任务发布 |
| [`configure-customer-quote-access.mjs`](../../scripts/data-tools/configure-customer-quote-access.mjs) | 报价权限初始化及首次客户绑定 |
| [`update-customer-quote-access.mjs`](../../scripts/data-tools/update-customer-quote-access.mjs) | 变更报价授权策略 |
| [`set-customer-price-selection.mjs`](../../scripts/data-tools/set-customer-price-selection.mjs) | 更新客户价格选择及说明 |
| [`import-acetate-materials.mjs`](../../scripts/data-tools/import-acetate-materials.mjs) | 板料清单导入 |
| [`import-acetate-bom-catalog.mjs`](../../scripts/data-tools/import-acetate-bom-catalog.mjs) | 板材整副 BOM 目录导入 |
