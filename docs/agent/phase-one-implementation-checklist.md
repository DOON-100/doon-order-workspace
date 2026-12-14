# 固定程序与 Agent 接入检查

按[职责边界](agent-system-design.md)核对本次改动涉及的项目。上线状态与授权以实际环境为准。

| 场景 | 验收依据 |
| --- | --- |
| 脚本封装 | 查[工具登记](../automation/data-tools-operation-register.md)，核对默认路径、输入、顶层副作用、权限、预览和提交。只使用受控参数 |
| 表格 | 按 [Excel 约定](../development/excel-workspace-contract.md)核对原件、公式、字段、筛选和授权结果。外部文件先校验再处理 |
| 业务操作 | [流程变更](../production/process-change-confirmation.md)和[采购变更](../purchasing/purchase-change-confirmation.md)分别核对提案、审批、版本冲突、重复提交和执行回读 |
| 例行任务 | [固定调度](../automation/fixed-program-scheduling.md)核对重启、并发、失败、禁用和审计。确认[日历只读接口](agent-schedule-readonly-bridge.md)不会创建或改写调度 |
| 数据来源 | [MES](../mes/mes-integration-guide.md)和[金蝶采购](../integrations/kingdee-readonly-query.md)按各自授权读取。独立核对来源时间、缺失值和异常，写入或外发须另核对权限 |
| 验证环境 | 使用合成数据、隔离目录和临时端口。核对越权、过期、重放、拒绝、结果不明、原件哈希和无关记录。测试结束关闭临时进程 |

涉及模型的判断保留可查的来源和待核项。人工修改提案后重新核对内容。提交、部署、正式数据操作和对外发送分别确认执行范围。
