# CLI 验证与操作追踪

[当前版本](../../cli/package.json)和[命令目录](../../cli/docs/commands.md)由 CLI 维护。[导航对照](cli-write-coverage.md)记录页面与命令族的关系。发版按[自动升级流程](cli-auto-update.md)核对来源、包内文件、摘要与回退。

- 本机命令记录默认在 `%LOCALAPPDATA%\Doon\CLI\operations.jsonl`，设置 DOON_CLI_HOME 时使用指定的目录。最多保留 200 条、64 KiB。每条记录时间、已知命令、操作类型、阶段、结果和调用编号。离线或身份未经核验时可能没有用户名。
- 旧会话升级后运行 `doon whoami --json` 确认身份。使用 `invocation` 和可用的 `requestId` 关联错误。不要收集原始参数、载荷、密码或会话文件。
- 只有运行配套后端的环境才能在管理员的账号登录历史中查询 CLI 操作。服务器以认证账号为准，命令和阶段由客户端提供。一个命令可能发起多次请求，写入结果以业务记录回读为准。
- 排查升级时分别确认清单版本、下载结果和 `doon --version`。下载记录无法证明员工电脑已成功安装。
- 旧报价导入的 `legacy-preview` 调用只读预览接口，拒绝确认参数。`legacy-apply` 提交已核对的页签后用同一调用编号回读台账，分别记录修改和查看。`desk-review` 仅读取版本及审批状态，`legacy-download` 读取授权后独立记录下载。预览凭据、文件名、原件内容和价格均不进入操作日志。
