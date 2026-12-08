# 本地前端独立发布验证

这条验证分支的首个提交接入独立前端发布，后续提交用 MES 看板控制栏的左边框验证切换。两份构建使用同一套 Vite 配置。全量包仍带内置前端，`DOON_FRONTEND_RELEASE_DIR` 指向独立目录时才启用版本切换。页面入口随版本指针更新，现有 Node 服务处理同源页面、登录和 API。

## 构建和浏览器验证

1. 用验证分支首个提交构建基线，将 `DOON_BUILD_DIR` 指向验证工作区 `test-output` 下的新目录，再运行 `node standalone/build.mjs`。这个构建包含原来 1 px 的 MES 控制栏边框和支持独立发布的后端。
2. 在含 3 px 样式的提交上运行 `node standalone/build-client.mjs --out-dir test-output/frontend-mes-trial`。该目录应为新目录，产物只含 Vite 前端文件。
3. 将 `DOON_BUILD_DIR` 和 `DOON_TEST_CLIENT_DIR` 分别指向上述两份产物。安装 Playwright 和 Chrome 后运行 `node standalone/test-frontend-release-browser.mjs`。可用 `DOON_PLAYWRIGHT_MODULE` 或 `DOON_CHROMIUM_PATH` 指定本地 Playwright 模块或 Chromium 可执行文件。测试使用独立回环端口和合成 SQLite，自动发布、回退并关闭测试进程。实际检查包括浏览器登录、1 → 3 → 1 px、两次切换前打开的标签页、`/health`、会话，以及后端 PID 和启动时间。

## 手动切换

在现有的隔离后端启动时，将 `DOON_FRONTEND_RELEASE_DIR` 设为 `test-output` 下预先创建的绝对路径，且与程序和数据目录分开。以下命令的目录参数使用示例路径。

```powershell
node standalone/frontend-release.mjs publish --root test-output/frontend-releases --version mes-toolbar-trial --client-dir test-output/frontend-mes-trial
node standalone/frontend-release.mjs activate --root test-output/frontend-releases --version bundled
```

发布器核对静态文件及入口引用，再以原子重命名更新 `current.json`。HTML 响应的 `X-DOON-Frontend-Version` 显示当前版本。已有版本也可用 `activate` 切回，已发布的指纹资源可继续供打开的标签页使用。发布器只接受当前工作区 `test-output` 内的试验目录；正式部署仍按现有流程执行。
