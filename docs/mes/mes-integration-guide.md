# LightMES 接入与维护

云端中台调用固定的 LightMES 只读接口。主看板读取 SQLite 快照，管理员专题复用进程内缓存。浏览器不直连 MES，任何同步都不回写上游。来源字段和计算规则见[数据映射与指标口径](mes-dashboard-metrics-spec.md)。

## 接口与权限

| 中台接口 | 行为 | 服务端授权 |
| --- | --- | --- |
| `GET /api/workspace/mes-dashboard-data` | 读取当前连接的快照，不外呼 | 有效内部成员。普通成员还须有 MES 客户授权、唯一有效的客户档案及相应客户或订单读取权。业务小组进一步缩小范围。 |
| `POST /api/workspace/mes-dashboard-refresh` | 接受 `{"date":"YYYY-MM-DD"}`，按指定日期更新共享快照 | 仅全部授权组下的内部管理员 |
| `POST /api/workspace/mes-admin-query` | 接受 `source` 及该来源允许的 `ref`、`start`、`end`，返回前复验权限和连接 | 仅全部授权组下的内部管理员 |

工序、排产及普通成员的报工按可见工单过滤。设备台账供已授权成员共享。停机有工单号时跟随工单权限，无工单号时仅全部授权组管理员可见。全厂达成率、OEE、安灯、工艺及专题也限该管理员范围。

主看板为 `/mes-dashboard`。旧 `/mes` 指向报工明细，`/mes?tab=history` 保留原包装报工历史。管理员专题为 `/mes-equipment`、`/mes-piecework`、`/mes-quality`、`/mes-organization`。旧 `/mes-lights` 转到设备信息。

## 连接配置

内部管理员通过[集成设置](../operations/integration-settings.md#mes-连接与同步)维护 MES。网页配置覆盖服务启动值，保存后生效并持久化。恢复上一版可撤销最近一次配置变更，恢复服务器配置则移除网页覆盖。以下配置项均带 `DOON_MES_` 前缀。

| 配置项 | 约束与默认值 |
| --- | --- |
| `READONLY_ENABLED`、`BASE_URL` | 默认关闭。服务路径为 `/lightmesapi`，禁止内嵌凭证、查询串或片段。 |
| `ALLOWED_ORIGINS`、`ALLOW_HTTP` | 服务器控制可选 HTTPS 来源，多个源以逗号分隔。HTTP 默认关闭，仅能显式放行受控网络中的服务器原地址。 |
| `ACCESS_KEY_ID`、`ACCESS_KEY_SECRET` | 同账号轮换只填新密钥。更改地址或编号须重填两项。密钥仅存服务端，禁止回显或提交到仓库。 |
| `WORKORDER_STATUSES` | 1–20 项非负整数的 JSON 数组。查询条件为待确认 1、异常 2、已确认 3、无产品 4、部分排产 5、未打印 6、已结产 9。与[返回状态](mes-dashboard-metrics-spec.md#工单与订单)分开解释。 |
| `DEPARTMENT_ID`、`SHIFT_START`、`SHIFT_END` | 全空查账号授权范围，限定时同时提供正整数产线 ID 和两个 `HH:mm:ss` 时间。旧配置只填部分时可能跳过报工。 |
| `MEMBER_SCOPES` | 成员 ID 到 MES 客户代码数组的 JSON 映射，默认 `{}`。 |
| `SYNC_ENABLED`、`SYNC_INTERVAL_SECONDS` | 自动同步默认关闭。间隔可设为 60–86400 秒，默认为 60 秒。例如，设为 300 秒时，每轮完成后至少等待 5 分钟。 |
| `PROCEDURE_HISTORY_START`、`HISTORY_START` | 工序默认从 `2026-01-01` 开始，其余历史来源默认从 `2026-06-01` 开始。 |
| `RECENT_RECHECK_DAYS`、`ERROR_RECHECK_DAYS`、`HISTORY_BATCH_DAYS` | 近期重查、异常重查、历史批次默认分别为 7、14、14 天，允许范围依次为 1–31、1–90、1–31 天。 |

切换来源前在云服务器测试工单、工序、排产和报工的只读权限。连接测试各取首条，不写快照。地址、凭证、工单状态范围或产线班次变化会改变来源绑定，旧快照随即隔离。保存后核对新绑定下的首次同步和各来源覆盖日期。

## 同步与存储

调度按上海日期执行，手动与后台任务互斥。首次登记等待一个间隔，成功后至少再等一个间隔。失败按 1、2、4、8、15 分钟退避，同时受调度间隔限制。手动同步历史日期会替换共享快照，下次后台成功后恢复当日窗口。

| 来源 | 更新范围与合并方式 |
| --- | --- |
| 工单、工序、排产 | 工单按所选状态全量替换。工序按变更窗口、排产按日重查近期数据，并分批复查历史。三项任一失败，保留上次基础快照。 |
| 报工明细 | `statusList: [0, 1]`，每次从 `HISTORY_START` 查到查询日次日零点之前。整段分页成功才替换。 |
| 工单与工序报工结果 | 按日读取，重查近期并回补历史。读取台账时再与明细[合并去重](mes-dashboard-metrics-spec.md#报工与审批)。 |
| 达成率、OEE、安灯、异常停机 | 前三项重查近 90 天，停机按异常重查天数逐日读取。成功后替换相应窗口，保留更早历史。 |
| 设备、灯色、工艺 | 读取完整台账和工艺清单，按已绑定的 SIM 批量读取灯色。各来源独立记录状态。 |
| 管理员专题 | 定时同步成功后异步预取设备数、加工中工单、计件、检验批、员工和部门。手动同步不预取。指定设备、日期、物料或部门按需读取。 |

历史回补从近到远，每轮最多 3 批，失败时保留游标并将批次天数减半，最少 1 天。工序与排产跨日续扫，仅在整轮覆盖起点至当日后移除范围内本轮未出现的旧行。单次空窗口、失败或缩短查询范围均不触发整段删除。

- **持久化** 主看板在 SQLite `records` 表维护当前快照 `mes_dashboard_snapshot_current` 和状态 `mes_dashboard_status_current`。校验来源绑定、版本和后台租约后原子发布。历史进度随快照保存，内容摘要不变时仅更新状态。
- **专题缓存** 按连接、同步间隔、接口和参数复用请求。自动同步开启时按间隔过期，计件、员工名册和检验批明细不写入业务库。
- **读取限制** 主看板报工每页 1,000 条，工序和排产初始 500 条，其他分页来源 100 条。专题分页 500 条。单次分页采集上限 200 次请求、20,000 条、32 MiB，单页 8 MiB，单次请求最长 15 秒，同进程请求起始时间至少间隔 150 毫秒。
- **超时** 主同步总预算 120 秒。报工明细、两类近期报工结果合计、历史回补各有 20 秒预算。专题单次查询最长 60 秒。

## 故障定位

| 现象 | 检查项 |
| --- | --- |
| 连接或调度未启动 | 核对运行版本、服务模式、当前配置来源和开关。构建包的 `mes-config-check.mjs` 只检查环境配置，`--network` 仅测试文档地址可达性。网页覆盖用集成设置测试。 |
| 主看板已更新但报工未变 | `lastSuccessAt` 只代表基础快照。查 `sourceStatus.reports`、查询日、产线班次及历史进度。附加来源失败时沿用同源上次成功数据。 |
| 403 或 409 | 403 查成员、客户及小组授权。409 查小组范围、并发同步、连接变更、版本或租约冲突，先回读状态。 |
| 502 或 504 | 核对 `totalItems`、分页重复、标识、数据规模和耗时。延长调度间隔不会增加单轮预算。 |

## 代码与验证

| 职责 | 路径 |
| --- | --- |
| 配置与调度 | [设置页面](../../app/integration-settings-panel.tsx) · [参数校验](../../lib/mes-dashboard-config.ts) · [配置生效](../../standalone/integration-settings.mjs) · [调度与租约](../../standalone/mes-dashboard-job.mjs) · [配置自检](../../standalone/mes-config-check.mjs) |
| 接口与同步 | [工作区路由](../../app/api/workspace/%5Baction%5D/route.ts) · [权限与快照](../../lib/mes-dashboard-api.ts) · [请求与分页](../../lib/mes-dashboard-client.ts) · [历史复查](../../lib/mes-dashboard-history.ts) · [专题查询](../../lib/mes-admin-query.ts) |
| 导航与加载 | [生产车间](../../lib/department-workspace-navigation.ts) · [旧路由](../../lib/handoff-navigation.ts) · [专题权限](../../lib/mes-admin-pages.ts) · [工作区](../../app/workspace.tsx) |
| 看板与专题 | [主看板](../../app/mes-dashboard-panel.tsx) · [专题](../../app/mes-admin-panel.tsx) · [个人产出](../../app/mes-daily-output.tsx) · [日期范围](../../app/mes-dashboard-ranges.tsx) · [样式](../../app/styles/mes-dashboard.css) |
| 合成数据回归 | [接口](../../tests/mes-dashboard.mjs) · [历史](../../tests/mes-dashboard-history.mjs) · [指标](../../tests/mes-dashboard-analytics.mjs) · [专题](../../tests/mes-admin-query.mjs) · [调度](../../standalone/test-mes-dashboard-scheduler.mjs) · [浏览器](../../standalone/test-mes-dashboard-browser.mjs) |

按[原生构建约定](../development/native-ci.md)在 `test-output/` 隔离构建。真实联调仅从已授权的云服务器进行，核对稳定 ID、数量、权限及查询窗口，不将原始响应、凭证或生产样本写入仓库。
