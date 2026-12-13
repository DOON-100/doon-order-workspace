# 中台接口索引

从[部门分组](api-inventory/department-tools.md)找业务入口，再到[工作区接口清单](api-inventory/workspace-endpoints.md)查方法、动作名和处理器。基础接口包括登录、会话、员工 CLI 和调度。当前数量由脚本生成，跨部门共用的接口只计一次。历史版本见[首次清点记录](https://github.com/DOON-100/doon-order-workspace/blob/6e2ce13c78ce1882c7b69bf80a7949b0f9dfd224/docs/api-inventory.md)。

| 工作 | 依据 |
| --- | --- |
| 定位请求与处理器 | [工作区分发](../app/api/workspace/%5Baction%5D/route.ts)、[分发证据和源码摘要](api-inventory/workspace-endpoints.json) |
| 核对原生入口 | [服务](../standalone/server.mjs)、[身份与会话](../standalone/auth.mjs)、[CLI 操作记录](../standalone/cli-audit.mjs) |
| 维护部门归属 | 编辑[分组配置](api-inventory/department-mapping.json)，核对[机器可读结果](api-inventory/department-tools.json) |
| 设计写入与人工确认 | [阶段清单](phase-one-implementation-checklist.md)、[流程变更](production/process-change-confirmation.md)、[采购变更](production/purchase-change-confirmation.md) |

## 接入时需要核对的行为

- 部门分组只负责导航。服务端校验会话和真实操作者，再按模块核对角色、客户、工作组、部门、记录状态和字段权限。综合查询按授权裁剪，单条记录的权限不会扩展到整个客户。
- 逐个核对动作的 JSON、查询参数或表单定义。上传要保留文件类型、大小、原件哈希、所属单据和表单字段。导出、PDF 和原件下载按文件响应处理。
- 区分业务修改、任务、文件和审计。导入预览可能保存文件或批次，固定工具可能保存任务结果。[报价模板导出](../lib/customer-quote-template-api.ts)在特定条件下可生成并归档文件。仅凭 HTTP 方法或动作名无法判断副作用。
- 保留预览、确认、提交和审核顺序。在服务端重新校验权限、请求标识、记录版本和工作区修订号，执行后回读。回收、恢复、停用、取消和冲销各有独立条件。

## 更新清单

在仓库根目录执行下面的命令。前两条重新生成文件，最后一条会同时检查工作区和部门结果。

```powershell
node scripts/audit-api-inventory.mjs
node scripts/group-api-inventory.mjs
node scripts/group-api-inventory.mjs --check
```

[源码扫描](../scripts/audit-api-inventory.mjs)使用 TypeScript 语法树追踪动态路由和下游处理器。[分组脚本](../scripts/group-api-inventory.mjs)结合导航、原生入口和人工配置生成部门表。新增动态分发时，检查未展开的允许列表、页面未匹配路径和动态前缀，再用合成数据验证实际权限、参数和回读结果。静态索引不证明服务已上线，也不授予 Agent 调用或业务写入权限。
