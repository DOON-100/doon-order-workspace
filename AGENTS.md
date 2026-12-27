# 度昂订单协作中台开发约定

适用于本仓库所有目录。任务明确要求只读、只留本地或暂缓上传时，按任务要求执行。先看本次改动所在模块和对应验收文档，避免每次加载整套历史资料。

## 开始工作

1. 检查 `git status --short --branch`、工作树、当前提交和远程分支。仓库为 `DOON-100/doon-order-workspace`，远程名 `origin`。先安全整合远程变更，保留所有无关的工作区改动，不重置、不强推。
2. 固定业务、通用工具和中台使用 `main`。Agent、LLM、Studio 在独立工作树 `codex/mastra-local-validation` 验证。禁止切换服务工作目录或把试验功能整体合回主线。共同约定可同步，设计基线分开维护。
3. 先搜索同类入口、类型、组件、样式、测试和调用方。能扩展现有实现就直接扩展。跨模块重复的交互放共享组件，具体业务口径、权限和异常留在所属模块。删除前查清动态导入、CLI、构建、维护脚本、测试及文档依赖。

## 项目目录与复用入口

改动前先从下表定位已有实现。构建命令与模块示例见[项目首页](README.md)，业务手册按[文档导航](docs/README.md)归类。移动文件时同步核对引用、CI 选择规则和文档链接。

| 修改内容 | 首选位置 |
| --- | --- |
| 页面导航、页面级数据与懒加载 | `app/workspace.tsx`、`app/workspace-routes.ts`、`lib/department-workspace-navigation.ts` |
| 页面、弹窗和交互 | 页面在 `app/`，优先复用 `components/ui/` 的通用组件 |
| 样式和资源 | 业务样式放 `app/styles/`，由对应模块引入。颜色和字号复用 `app/design-tokens.css`，全局入口为 `app/globals.css`，静态资源在 `public/` |
| 数据类型、校验、计算、权限 | `lib/`，浏览器共享模块不得导入数据库或服务器配置 |
| 工作区接口 | `app/api/workspace/[action]/route.ts` 分发，`lib/*-api.ts` 处理 |
| 数据库结构与兼容 | 原生 SQLite 初始化见 `standalone/runtime.mjs`，对照 `db/`、`drizzle/` 与各模块建表逻辑。改动前核对旧库、旧客户端和回退兼容性 |
| 原生服务与分包 | `standalone/server.mjs` 启动服务，同目录的 `build-client.mjs`、`build-server.mjs`、`build.mjs` 分别生成前端、后端和联合包 |
| 员工 CLI | `cli/src/` 命令目录与路由，`standalone/cli-audit.mjs` 服务端操作记录 |
| 桌面、集成与发布 | `desktop/` 桌面工具，`integrations/` 外部集成，`deploy-tool/` 发布工具，`build/` 构建插件源码 |
| 测试 | 独立入口在 `tests/`，内部用例在 `tests/cases/` 按项目、工程、物料、采购、报价分组，原生回归在 `standalone/test-*.mjs` |
| 脚本与 CI | `scripts/` 维护脚本，`scripts/data-tools/` 数据工具，`scripts/native-ci.mjs` 选择测试，`.github/workflows/` 编排流程 |
| 本机目录 | `lan-data/` 运行数据，`lan-dist/` 运行产物，`test-output/` 临时构建与测试结果。三者均不提交。实际数据目录以运行配置为准 |

## 开发规范

- TypeScript 严格检查。文件名沿用短横线，组件和类型用 PascalCase，函数及变量用 camelCase。新接口明确请求、返回、错误及空值含义，沿用版本校验、冲突提示与幂等处理。优先兼容旧客户端，破坏性变化更新兼容版本并安排联合发布。
- 使用 `app/ui.tsx` 的 `request`、工作组上下文、`workspace-read-queue` 和 `workspace-query-policy`。新页面按需加载，切页取消过期读取，切组、登出、权限变化或保存时撤回旧缓存。服务端每次校验真实身份、授权范围和版本，绝不依赖隐藏按钮限制权限。
- 固定格式在输入边界校验一次，内部统一用约定字段、类型与共享函数。删掉重复解析、无来源的别名和不可达分支。外部文件、旧记录、权限、金额和并发冲突保留必要校验，缺失值不能默认为零。
- 命名表达意图，删除重复解释和注释掉的旧代码。保留许可证、编译及检查指令、必要协议标记。不得靠压行、移动源码到统计范围外或删除测试达成减量。
- 改动业务字段、权限或路由时同步检查 CLI 命令、输入校验、输出和文档。命令使用登记名称和调用编号，区分查看、预览、下载、修改和身份操作。服务端以真实会话确认执行人，保留失败和待核对结果，禁止记录原始参数、正文或凭据。按[自动升级说明](docs/cli/cli-auto-update.md)独立构建与验收。

## 前端沿用现行样式

- 唯一主题入口为 `app/design-tokens.css`。白色画布、浅灰侧栏、深色正文、蓝色操作与选中态。使用 `--canvas`、`--surface`、`--subtle`、`--text`、`--text-2`、`--brand`、`--border`、`--font-ui`，圆角用 `--r-sm/md/lg/xl` 对应 6/10/14/18 px，阴影用 `--sh-sm/md/lg`。状态用 success、warning、danger、info 变量。保留业务图例、原件和打印颜色。
- 优先使用 `components/ui` 的 Button、Input、Dialog、Popover、Tabs、Table，业务表单用 `app/ui.tsx` 的 Field、Choice、Empty、Grid。看板用 `app/dashboard-grid.tsx` 的 useDashboardLayout 和 DashboardGrid。沿用现有页头、工具栏、间距、焦点和紧凑表格。仅局部排版写模块作用域 CSS，禁止新建平行主题、复制控件样式或用全局强制覆盖修补单页。
- 使用 [Excel 页面约定](docs/development/excel-workspace-contract.md) 和 [表格清单](docs/development/excel-workspace-tables.md)。每个授权业务字段支持下拉和组合筛选，在完整授权数据上筛选后分页。保留类型、录入验证、公式关系、原件、打印依据、凭证及作业权限。说明网页、原生工作簿和仍缺能力，禁止把公式缓存当 Excel 引擎。
- 列表有清楚的查看详情入口，名称、单号或文件名可点击。授权只读成员能看完整长字段、备注和来源。查看与编辑分离，查看不得保存或变更业务状态。
- 图片、图纸和 PDF 复用 `app/original-file-preview-dialog.tsx`。立即打开可见窗口，包含加载、失败、原件信息、下载与关闭，图片可缩放。Esc 关闭并归还焦点。版本、工作组或权限变化后撤回旧预览，丢弃迟到请求。

## 数据与环境

- 保护既有业务记录、主键、关联、历史、附件、账号和权限。新增功能独立记录类型，只读引用旧数据。禁止清库、重置、导入演示数据或用旧库覆盖现库。明确授权的业务维护只做范围内的增量，回读并留痕。
- 正式入口为 `http://127.0.0.1:8787/customer-projects`。项目不可见时先核对入口、登录身份、筛选及数据存在性。开发不操作正式 `lan-dist`、`lan-data`、凭据、账号、调度或部署配置，不停止或重启正式服务。
- [日常测试](docs/development/local-test-environment.md) 固定用 8797，复用账号和持久目录。经授权同步的副本标明“本地测试环境 · 服务器数据副本 · 修改不回写”，仅留在本机忽略目录。不得为日常预览另开端口。自动测试只用合成数据、临时库和临时端口，完成后关闭，禁止占用 8787、8797。
- 仓库公开。禁止提交业务原表、私有附件、数据库、备份及其密文和清单、密码、会话、密钥、私有配置或一次性业务脚本。密钥只在本机忽略的 `lan-data/backup-keys/`。不得在命令、URL、日志或报告中泄露凭据或业务内容。保留 `build/` 插件源码，排除构建产物、缓存、依赖及测试输出。

## 固定程序与 Agent

按[第一阶段实施清单](docs/agent/phase-one-implementation-checklist.md)和[设计边界](docs/agent/agent-system-design.md)执行。已授权、边界固定的任务由程序完成，无需逐次审批。字段校验、去重、核算、导入、调度、审计及结果回读使用确定性程序。
模型仅按需辅助非标准提取、歧义与解释，保留来源位置、候选、未知和冲突，模型不可用时保留人工入口。涉及业务取舍、模型提案、新增写入或外发、超范围及来源冲突时，由授权人员核查确认，拒绝、暂缓、超时及未回复均不通过。
审批绑定身份、目标、动作、完整载荷、来源与规则版本、有效期。内容变动重新预览确认，服务端复验权限、范围、版本、幂等，执行后回读留痕，结果不明先查原动作。封装旧 CLI 前审计顶层副作用、默认路径、权限及预览和提交边界。无只读预览不可当作试跑。禁止给模型任意 Shell、文件路径或数据库访问。Agent 仅通过鉴权 API 访问中台，每条业务链路独立验收。

## 验收与交付

- 用户未指定保存位置时，生成或导出的业务表格默认保存在当前项目根目录（与本文件同级）。工具先写入临时目录时，交付前将成品复制到项目根目录并核对文件。回复中提供最终文件的本地链接。业务表格仅保留在本机，不提交到 Git。
- 原生发版 CI 默认按[改动模块](docs/development/native-ci.md)选择测试，比较同分支上次成功的对应包，公共基础、权限、未知范围、三域及以上或缺少基线时自动完整回归。新增模块必须登记可独立执行的测试与跨域影响。不得手动缩减自动选择范围。
- 本地业务改动运行 `node tests/run.mjs` 和 `node node_modules/typescript/bin/tsc --noEmit`。原生运行时改动显式设置 `DOON_BUILD_DIR=test-output/<新目录>`，运行 `npm run build:native` 和 `node standalone/test.mjs`。分包、交叉版本及回退见[原生构建](docs/development/native-ci.md)。按改动补充专项测试。
- 界面改动用合成数据在浏览器实际点击入口、检查键盘、加载、空态、错误和权限。报告区分源码、组件、浏览器及线上验收范围。性能按[首屏约定](docs/development/first-screen-performance.md)固定机器、数据、角色及样本，记录可操作耗时和未通过场景。
- 默认通过适用检查后，只提交本次文件到对应分支并推送。使用已核实的 GitHub 账号对应的 `users.noreply.github.com` 邮箱，先运行 `node scripts/check-public-repository.mjs` 并人工核查暂存内容。遇到失败、保护或权限限制如实报告本地提交及未同步部分，不绕过保护、不改写历史。
- 提交和构建均不触发正式发布、备份或同步。获准发布时中台采用通过检查的最新 `origin/main` 原生包，核对 Agent 鉴权及业务 API 兼容。Agent 独立使用带版本 Docker 镜像，两者分开回退，配置和数据与程序分离。
- 正式更新前保存可回退代码和一致性备份。SQLite 使用在线快照，禁止复制运行中的主文件。校验附件及完整解密还原，发布后核对记录和附件，仅报告摘要与哈希。失败先回退程序，保留期间增量。数据恢复须另有明确授权。服务器只留运行必需内容，核验归档后清理临时材料。
