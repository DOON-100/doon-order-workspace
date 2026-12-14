# 度昂订单协作中台

中台覆盖从客户项目、工程报价、销售订单、采购和 PMC 排期到生产交付、对账收款的协作流程。原生服务通过同一地址提供登录、业务 API 和静态页面，业务记录存入 SQLite，附件和运行配置独立保管。

从[文档导航](docs/README.md)查找业务手册和接口说明。开发前阅读 [AGENTS.md](AGENTS.md)。[固定本地测试环境](docs/development/local-test-environment.md)使用 [8797](http://127.0.0.1:8797/engineering-drawings)，数据为服务器副本，修改不回写。

## 项目目录

| 范围 | 入口 |
| --- | --- |
| 页面和交互 | [app](app/) 下的 [工作区](app/workspace.tsx)、[路由](app/workspace-routes.ts)、[业务样式](app/styles/) 与 [设计变量](app/design-tokens.css) |
| 复用组件与状态 | [通用组件](components/ui/)、[表单状态](app/use-dirty-change.ts)、[类型声明](types/)、[静态资源](public/) |
| 接口与业务 | [工作区分发](app/api/workspace/%5Baction%5D/route.ts)、[业务规则和计算](lib/)、[原生服务](standalone/server.mjs) |
| 数据和集成 | [数据定义](db/)、[迁移](drizzle/)、[外部集成](integrations/) |
| 员工工具 | [CLI](cli/README.md)、[金蝶桌面工作台](desktop/kingdee-workbench/README.md)、[数据工具](scripts/data-tools/README.md) |
| 构建与发布 | [构建插件源码](build/)、[原生运行时和打包](standalone/)、[部署工具](deploy-tool/README.md)、[CI 工作流](.github/workflows/) |
| 测试与维护 | [测试入口](tests/run.mjs)、[分模块用例](tests/cases/)、[自动选择测试](scripts/native-ci.mjs)、[维护脚本](scripts/) |

以 MES 看板为例，页面在 [app](app/mes-dashboard-panel.tsx)，样式在 [app/styles](app/styles/mes-dashboard.css)，接口和指标计算分别在 [mes-dashboard-api](lib/mes-dashboard-api.ts) 和 [mes-dashboard-analytics](lib/mes-dashboard-analytics.ts)。核对数字看[指标测试](tests/mes-dashboard-analytics.mjs)，核对点击和权限看[浏览器回归](standalone/test-mes-dashboard-browser.mjs)。

## 本地开发与验证

使用 Node.js 22.18 或更高版本。每次构建选择新的隔离输出目录。以下三条构建命令可单独执行。

```powershell
npm run install:ci
node tests/run.mjs
node node_modules/typescript/bin/tsc --noEmit

$env:DOON_BUILD_DIR = "test-output/client-$(New-Guid)"
npm run build:client
$env:DOON_BUILD_DIR = "test-output/server-$(New-Guid)"
npm run build:server
$env:DOON_BUILD_DIR = "test-output/native-$(New-Guid)"
npm run build:native
node standalone/test.mjs
node standalone/test-frontend-release-browser.mjs
node standalone/test-service-host.mjs
```

浏览器回归需要 Playwright 与 Chromium，路径配置和性能测试见[首屏验收](docs/development/first-screen-performance.md)。历史 Sites 的开发和构建命令使用独立环境，不用于原生服务更新。

首次启用分包需要联合发布。后续可分别更新前端或后端，版本不兼容时联合更新。见[构建和 CI 选择规则](docs/development/native-ci.md)、[正式运行说明](docs/operations/内网版使用说明.md)和[发布流程](docs/operations/code-only-release.md)。提交、推送和打包均不会部署或重启服务。

## 数据与仓库

[公开仓库](https://github.com/DOON-100/doon-order-workspace)仅收录源码、合成测试和脱敏说明。提交前按 [AGENTS.md](AGENTS.md) 执行检查。私有配置、业务记录、原件、账号和[备份](encrypted-backups/README.md)均留在受控位置。

`lan-data/` 保存运行数据，`lan-dist/` 保存运行产物，`test-output/` 保存本机测试结果。开发和回归使用隔离目录。自动回归仅使用合成数据，不占用正式服务及固定测试端口。
