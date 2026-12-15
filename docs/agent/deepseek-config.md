# DeepSeek 服务端配置

原生中台的 AI 功能共用服务端 `env.DOON_DEEPSEEK_API_KEY`。各模块通过已鉴权的后端接口调用，保存的密钥不回传浏览器。禁止把凭据写进仓库、构建包、前端代码、请求日志或诊断输出。8797 本地副本和只读验收模式均停用模型请求。

内部管理员在「系统管理 → 系统设置 → [集成设置](../operations/integration-settings.md) → DeepSeek」维护共享模型开关和密钥。「测试连接」仅读取模型列表。网页保存后立即生效并跨重启保留，点「恢复服务器配置」切回服务启动时加载的值。

开单翻译通过 DeepSeek 的 Chat Completions 接口调用 `deepseek-flash`，关闭思考模式并要求返回 JSON。只传销售主动请求补翻的未命中工艺词条。服务端检查料号一致性，整单、图片及账号信息不作为模型输入。

## Linux 服务器初始值

以下离线检查仅验证服务器双文件配置，不读取网页保存的密钥。

1. 在已授权的目标机上将密文与解密密钥分别保存在发布目录和业务数据目录之外，分开授权、保管和备份。文件由运维维护，仅允许服务账号读取，限制其他账号访问父目录。密文为 UTF-8 JSON，字段 `v` 固定为数字 `1`，`iv`、`tag`、`ciphertext` 使用标准 Base64。算法为 AES-256-GCM，IV 12 字节，认证标签 16 字节，无附加认证数据。解密密钥文件存放 32 字节原始二进制，明文为 UTF-8 API Key。
2. 在独立的 systemd 环境文件中只设置两个绝对路径。下列路径仅作示例。

   ```ini
   DOON_DEEPSEEK_SECRET_FILE=/etc/doon/private/deepseek.json
   DOON_DEEPSEEK_KEY_FILE=/var/lib/doon-keys/deepseek.bin
   ```

3. 以实际服务账号和相同的路径配置运行 `node lan-dist/deepseek-config.mjs`。源码环境使用 `node scripts/verify-deepseek-config.mjs`。检查过程只读双文件，不访问数据库或网络。输出 `true` 且退出码为 0 表示能解密出非空值。输出 `false` 且退出码为 1 时核对路径、权限、文件配对和运行模式。离线检查无法证明模型账号有效、额度充足或网络可达。
4. 核对实际中台服务及 8787 监听进程。用独立的 systemd drop-in 在 `[Service]` 追加 `EnvironmentFile=/etc/doon/deepseek.env`，保留原配置。经授权后按[部署流程](../../deploy-tool/README.md)在维护窗口执行 `systemctl daemon-reload` 并重启已核实的服务。更新文件后也要重启才能生效。核对服务健康、业务入口和 AI 可用状态。需要联网验收时只使用获准外发的合成词条。

## 故障与演练

使用服务器配置时，双文件优先。任一文件已配置但读取或认证失败时关闭模型请求，保留手动处理入口。仅在两个路径均未设置时兼容旧的 `DOON_DEEPSEEK_API_KEY` 环境变量。轮换时先在新路径成对验证，再切换路径。失败时恢复之前的文件配对并按授权流程重启。

在源码目录运行 `node tests/deepseek-config.mjs`，使用临时合成文件演练正常读取、认证失败、配置缺失、密钥长度错误和本地环境隔离。演练不需要真实凭据。
