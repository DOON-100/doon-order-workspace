# 中台分包构建与验收

`.github/workflows/native-ci.yml` 仅通过 `workflow_dispatch` 手动运行，推送 `main` 或提交 PR 不会自动触发此流程。需在 GitHub 仓库的 Actions → Native middle-platform CI → Run workflow 中选择待检查分支并启动；提交或推送成功不代表本流程已运行或检查通过。使用 GitHub 托管的 Ubuntu 22.04 x64 和 Node 24.14.0，仅授予仓库读取权限，不使用服务器凭据或生产数据，也不执行部署。第三方 Actions 固定到提交 SHA。

## 如何选测试

原生发版不运行通知邮箱、SMTP 配置、报价邮件预览和发送专项。人工沟通记录、站内通知、权限、附件及运行依赖完整性检查保留。需要单独验证邮件时，在未设置 `DOON_RELEASE_MODE` 的环境运行 `node tests/run.mjs` 和 `npm --prefix cli run test:integration`。

一般发版保留 `tests=auto`，只需选打包模式。第一次使用新工作流时没有可信基线，会走一次完整回归。着急验证时也不需要手工列出改了哪些文件。

| 变动 | 自动执行 |
| --- | --- |
| 仅 MES 页面或分析代码 | MES 历史、权限与 API、分析回归 |
| 采购和 PMC 两个模块 | 合并两套测试并去重 |
| `app/styles/` 中的业务样式 | 沿用对应页面的模块选择规则，共享样式完整回归 |
| `tests/cases/` 中的内部用例 | 与运行器共用[模块清单](../../tests/helpers/domain-cases.mjs)，未登记的用例完整回归 |
| 客户项目财务、MES 与 PMC 共用指标 | 分别联测项目与应收、MES 与计划 |
| 仅说明文档，或重打同一版本 | 类型、选择器、构建与成品检查 |
| 三个以上业务域、公共 UI 和样式、鉴权、数据库、共享路由、依赖、构建、CI、未知路径 | 完整回归 |
| 无可验证基线、对比失败、主动选 `tests=full` | 完整回归 |

[选择器](../../scripts/native-ci.mjs)读取[工作流成功记录](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)，只认同仓库、同分支、同类包或联合包的新版手动运行。单独发布前端不会推进后端或联合包的比较基线。比较基线到当前提交的完整差异，包含删除和改名两端。只回读最近 100 次成功记录和检出深度 64 以内的可达历史。读取失败或历史不足会扩大测试范围。基线表示通过构建，不能用来推断服务器实际版本。

模块包括 MES、应收、采购、计划、物料、客户项目、工程、报价、供应商、客服单据、协同、成品、销售、外协和数据工具。新增模块在 `areas` 和 `suites` 同步登记，需有能独立运行且执行实际断言的入口。跨模块引用显式联测，无法确定影响时选择全量。CI 摘要显示判断理由、比较区间、模块与子命令。计划与工序模块同时检查 CLI 字段契约。全量模式执行原有综合测试和打包工具回归，含后端的包另跑 CLI 集成，联合包另测网关。

模块模式保留 TypeScript、包内文件白名单、逐文件哈希、解压后二次校验和 API 兼容检查。包含服务的成品实际启动后测试登录、改密、匿名拒绝、授权读取、静态入口、版本、健康状态及退出。纯前端包验证静态资源和隔离发布。依赖从打包后的服务入口分析，并从根锁文件提取版本和完整性校验。新增未经审核的依赖树会阻止出包。

本地复现模块检查可在新 PowerShell 窗口使用下面的命令。所有夹具必须是合成数据。

```powershell
node --test tests/native-ci.test.mjs
$env:DOON_NATIVE_TEST_SCOPE = 'modules'
$env:DOON_TEST_MODULES = 'mes'
node scripts/native-ci.mjs run
```

## 构建模式

手动选择一个 `mode`。三种模式都在测试成功后打包。独立构建只运行对应的构建程序。

| 模式 | 本地命令 | 交付内容和附加检查 |
| --- | --- | --- |
| `frontend` | `node standalone/build-client.mjs` | 仅静态资源和校验资料，解压后校验入口、指纹、API 版本，在独立临时目录验证发布。无需构建 Node 后端或安装运行依赖 |
| `backend` | `node standalone/build-server.mjs` | Node 服务、API、后台任务和锁定依赖，解压后挂载临时合成前端运行 HTTP 测试，不打包合成前端 |
| `combined`（默认） | `node standalone/build.mjs` | 联合构建，另测账号、网关、代码校验工具和解压后的完整 HTTP 流程 |

API 7 统一独立报价入口，增加销售报价汇总，拒绝通过旧工程报价接口直接新建单据。由 API 6 升级时须发布联合包。已有工程单按原编号与版本复核，无需重新导入。

前后端兼容版本 API 5 增加销售开单可选基础列及挂架镜片规则。旧服务会拒绝新增的草稿字段，旧网页不能完整展示或重导新版订单。API 4 调整了 MES 数据源，移除 9 个旧查询来源并新增加工中工单（`activeTasks`）。跨兼容版本升级须构建、验收并发布 `combined` 联合包，回退时切回上一套前后端并保留数据，新版草稿和单据应使用匹配的版本打开。单独更新前端或后端前，须确认当前前后端和待安装包的 `apiVersion` 一致。

本地先设置 `DOON_BUILD_DIR=test-output/<新目录>`，每次使用新目录。只允许在干净的 Linux x64 工作区生成供发布的压缩包。将 `DOON_RELEASE_MODE` 设为构建时选择的模式后运行 `node scripts/package-native-release.mjs`。若未设置则按联合包核对。脚本需要 npm 和 tar，已有 `test-output/native-release` 时拒绝覆盖。Windows 可运行 `node tests/native-release.mjs` 与 `node --test deploy-tool/safety.test.mjs`，检查合成归档和切换流程。

只有手动选择 `main` 且成功完成的运行上传 `doon-native-<模式>-linux-x64-<完整提交号>-<运行次数>` Artifact。每个下载包只含一个 tar.gz、`SHA256SUMS` 和 `release.json`。v2 清单包含模式、API 版本、提交号、平台、Node 版本、CI 运行标识、源码构建证据摘要、逐文件 SHA-256、长度及内部符号链接目标。

程序包通过明确的路径白名单组装，不上传整个 checkout、测试结果目录、数据库、附件、备份、`.env` 或本机配置。包内含现有中台鉴权/API 及可选调度桥接代码，不含独立 Agent 服务、模型配置或镜像；打包不启用调度桥接。依赖安装禁用生命周期脚本，交付前对解压后的实际文件执行测试。新增运行文件或静态资源类型须同步调整打包白名单并验证。

在 GitHub 仓库的 Actions → Native middle-platform CI → 成功运行 → Artifacts 下载。产物保留 30 天，过期后可对 `main` 手动重新运行；它们是 CI 候选版本，不是永久 Release，也不代表生产发布已批准。未来服务器下载程序须验证仓库、workflow、`main` 来源、成功结论、提交号、运行次数和文件摘要，不得只按文件名或最大版本号安装。SHA-256 用于完整性校验，不能替代来源认证。

目标环境目前限定为 Linux x64，基准为 Ubuntu 22.04、Node 24.14.0；Node 可执行程序不包含在包内。Windows、ARM64 或其他系统/Node 版本需要对应构建与验收，不能直接宣称兼容。服务器必须显式指定独立的绝对 `DOON_DATA_DIR`，保留现有账号、附件、运行配置和服务定义；不得调用 `manage.mjs init` 初始化正式数据。

CI 不连接、停止或重启 8787，也不更新 Docker Agent。正式切换操作见[原生服务部署工具](../../deploy-tool/README.md)。首次接入使用联合包，后续可独立更新。Windows 本地代码更新脚本仍只接受完整构建，不用于 Linux 分包切换。
