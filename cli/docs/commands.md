# CLI 命令目录

由命令登记自动生成，客户端版本 0.57.0。所有命令均支持 `--json`；帮助支持 `--help`。本目录只列实际命令，栏目状态不代表员工授权。

| 用法 | 行为 | 副作用 |
| --- | --- | --- |
| `doon setup --server <origin> [--allow-local-http]` | 保存公司 HTTPS 地址；HTTP 仅供显式启用的本机测试 | local-config |
| `doon login [--username <name>]` | 交互登录员工账号；有效会话直接复用 | auth-session-and-audit |
| `doon logout [--local-only]` | 注销服务器会话并清除本机凭据；可显式只清本机 | auth-session-and-audit |
| `doon whoami` | 向服务器核对当前身份和初始密码状态 | session-last-seen |
| `doon doctor` | 检查连接、服务响应、运行模式和当前会话 | session-last-seen |
| `doon commands` | 列出实际实现的命令及其作用 | none |
| `doon modules` | 按中台顺序列出栏目及接入进度 | none |
| `doon update check` | 使用本人会话检查服务器发布的最新CLI版本 | session-last-seen-and-audit |
| `doon update install` | 下载校验并安装新版CLI，本机会话和旧程序保留 | local-install-and-audit |
| `doon sales followups backup-schema` | 查询历史原件、可见快照与旧浏览器恢复规则 | local-read |
| `doon sales followups source-files [--owner <id>] [--limit <number>] [--offset <number>]` | 查询授权来源原件及完整性元数据 | business-read-and-session-last-seen |
| `doon sales followups source-download <id> --output <file>` | 二次授权并校验摘要下载来源原件 | local-file-and-session-last-seen |
| `doon sales followups backup-export --output <file> [--owner <id>]` | 导出当前可见跟进和邮件字段快照到新文件 | local-file-and-session-last-seen |
| `doon sales followups backup-preview --input <file> --owner <id> --source-key <key> --output <file> [--limit <number>] [--offset <number>]` | 只读匹配旧备份并生成绑定来源版本的恢复计划 | local-file-and-session-last-seen |
| `doon sales followups backup-apply --input <file> --plan <file> --preview-hash <sha256> --selection <file> --report <file>` | 仅恢复明确选中的旧跟进字段，逐条回读并追加执行日志 | business-write |
| `doon system followups schema` | 查询独立业务沟通与原件字段 | local-read |
| `doon system followups targets --module <module> [--project <id>] [--team <id>] [--limit <number>] [--offset <number>]` | 查询原权限内可跟进目标四元组 | business-read-and-session-last-seen |
| `doon system followups list --input <file> [--team <id>] [--limit <number>] [--offset <number>]` | 读取指定目标不可变跟进记录 | business-read-and-session-last-seen |
| `doon system followups show <id> --input <file> [--team <id>]` | 读取指定目标的单条跟进 | business-read-and-session-last-seen |
| `doon system followups save --input <file> --request-id <uuid> [--files <paths...>] [--team <id>]` | 追加沟通及原件并回读，不修改原业务单据 | business-write |
| `doon system followups files <entryId> --input <file> [--team <id>]` | 查询跟进记录的原件清单 | business-read-and-session-last-seen |
| `doon system followups file-download <entryId> <fileId> --input <file> --output <file> [--team <id>]` | 校验并下载授权原件到新文件 | local-file-and-session-last-seen |
| `doon system collaboration schema [--type <type>]` | 查询协作任务字段与真实动作规则 | local-read |
| `doon system collaboration list [--project <id>] [--limit <number>] [--offset <number>]` | 查询本人任务或明确项目授权内任务 | business-read-and-session-last-seen |
| `doon system collaboration references --project <id>` | 查询项目可指派人员及当前职责能力 | business-read-and-session-last-seen |
| `doon system collaboration form <id>` | 按原任务权限读取字段与可编辑载荷 | business-read-and-session-last-seen |
| `doon system collaboration history <id> [--limit <number>] [--offset <number>]` | 读取当前授权内协作任务事件 | business-read-and-session-last-seen |
| `doon system collaboration save --input <file> --version <number> --request-id <uuid>` | 明确创建或完整修改/改派独立协作任务并回读 | business-write |
| `doon system collaboration action --type <action> --input <file> --version <number> --request-id <uuid>` | 按原职责跟进/本人完成/取消/收阅并回读 | business-write |
| `doon service records schema --type <customer_profile|followup|project|sample>` | 查询客服记录登记字段及来源版本规则 | local-read |
| `doon service records list [--team <id>] [--customer <id>] [--order <id>] [--limit <number>] [--offset <number>] --type <customer_profile|followup|project|sample>` | 查询授权客服记录及物流跟进记录 | business-read-and-session-last-seen |
| `doon service records references [--team <id>] [--customer <id>] [--limit <number>] [--offset <number>] --type <customer_profile|followup|project|sample>` | 查询客服记录关联订单、版本与责任候选 | business-read-and-session-last-seen |
| `doon service records form <id> [--team <id>] --type <customer_profile|followup|project|sample>` | 读取当前客服记录字段和来源版本 | business-read-and-session-last-seen |
| `doon service records history <id> [--team <id>] [--limit <number>] [--offset <number>] --type <customer_profile|followup|project|sample>` | 读取客服记录原记录历史 | business-read-and-session-last-seen |
| `doon service records save --input <file> --version <number> --request-id <uuid> [--order-version <number>] [--team <id>] --type <customer_profile|followup|project|sample>` | 保存客服记录或物流跟进事实并回读 | business-write |
| `doon service records files <id> [--team <id>] --type <customer_profile|followup|project|sample>` | 查询客服记录附件原件目录 | business-read-and-session-last-seen |
| `doon service records file-upload --input <file> --file <file> --version <number> [--team <id>] --type <customer_profile|followup|project|sample>` | 保存不可变客服记录证据原件并回读 | business-write |
| `doon service records file-download <id> <fileId> --output <file> [--team <id>] --type <customer_profile|followup|project|sample>` | 核验摘要并下载客服记录原件到新文件 | local-file-and-session-last-seen |
| `doon admin management schema --type <type>` | 查询人员、授权、配置和离岗动作字段 | local-read |
| `doon admin management references --type <type> [--id <id>] [--member <id>] [--incoming] [--limit <number>] [--offset <number>]` | 查询有权维护的资料和真实人员候选 | business-read-and-session-last-seen |
| `doon admin management form --type <type> [--id <id>]` | 读取完整可编辑资料及版本或原配置哈希 | business-read-and-session-last-seen |
| `doon admin management save --type <type> --input <file> --request-id <uuid>` | 按完整表单维护业务资料、授权和固定配置 | business-write |
| `doon admin management action --type <type> --input <file> --request-id <uuid>` | 显式草拟、本人接收、取消或完成离岗交接 | business-write |
| `doon admin management history --type <type> [--id <id>] [--limit <number>] [--offset <number>]` | 读取有权限的管理资料和离岗原件历史 | business-read-and-session-last-seen |
| `doon management communications schema --type <type>` | 查询真实通讯字段、核对边界与知识22类只读范围 | local-read |
| `doon management communications list --resource <resource> [--channel <channel>]` | 按当前权限读取渠道、通知、知识或邮箱目录 | business-read-and-session-last-seen |
| `doon management communications references --resource <resource> [--channel <channel>]` | 读取当前可关联客户、项目、订单及成员 | business-read-and-session-last-seen |
| `doon management communications form <id> --resource <resource> [--channel <channel>]` | 读取原字段与当前版本或知识全文 | business-read-and-session-last-seen |
| `doon management communications history <id> --resource <resource> [--version <number>] [--target <target>]` | 读取当前权限内原历史与通知发送结果 | business-read-and-session-last-seen |
| `doon management communications context <id>` | 读取同客户与原会话的授权上下文 | business-read-and-session-last-seen |
| `doon management communications preview <id> --version <number> [--target <target>]` | 预览固定内部收件人及当前报价附件哈希，不发送 | business-read-and-session-last-seen |
| `doon management communications save --type <type> --input <file> --version <number> --request-id <uuid> [--channel <channel>]` | 按真实权限保存人工记录或成员通知邮箱并回读 | business-write |
| `doon management communications action --type <type> --input <file> --version <number> --request-id <uuid> [--channel <channel>]` | 执行原状态动作或已预览的固定内部通知并核对结果 | business-write |
| `doon system workspace schema --type <type>` | 查询任务、导入和固定工具精确字段 | local-read |
| `doon system workspace list --type <type>` | 查询本人授权任务、批次或归档 | business-read |
| `doon system workspace form <id> --type <type> [--limit <number>] [--offset <number>] [--output <file.json>]` | 读取当前任务或批次；导入行分页，完整记录可另存JSON | business-read |
| `doon system workspace references --type <type>` | 读取固定候选和人员，不授予额外权限 | business-read |
| `doon system workspace history <id> --type <type>` | 查询跟进或财务任务历史 | business-read |
| `doon system workspace save --type <type> --input <file> --request-id <uuid>` | 保存跟进、待办、精确负责人绑定或财务协作草稿 | business-write |
| `doon system workspace action --type <type> --input <file> [--request-id <uuid>]` | 按原权限执行财务任务阶段或显式费用决定 | business-write |
| `doon system workspace inspect --input <file> --file <file>` | 只读解析普通订单工作表 | business-read |
| `doon system workspace preview --type <type> --input <file> [--file <file>]` | 准备订单、原表、负责人或报价费用固定预览 | business-write-or-read-by-type |
| `doon system workspace commit --type orders|ledger --input <file>` | 按来源摘要和固定选择提交一批原数据 | business-write |
| `doon system workspace workbook --input <file> --file <file>` | 管理员固定工作簿解析，归档原件和结果 | business-write |
| `doon system workspace ownership --input <file>` | 管理员固定客户归属核对，未知项保留 | business-write |
| `doon system workspace report --input <file> --output <file.xlsx>` | 按原权限生成并归档新报表版本 | business-write |
| `doon system workspace template --type orders|mes --output <file.xlsx>` | 下载空白导入模板，不导入数据 | local-file-and-session-last-seen |
| `doon system workspace file-download <id> --type <type> --output <file>` | 核对摘要后下载本人有权访问的归档文件 | local-file-and-session-last-seen |
| `doon finance complaints schema` | 查询投诉、整改和客户确认原证据字段 | local-read |
| `doon finance complaints form <id> [--team <id>]` | 读取投诉原字段、版本及客户确认未知项 | business-read-and-session-last-seen |
| `doon finance complaints references [--team <id>] [--limit <number>] [--offset <number>]` | 查询原客户、订单和负责人及关联边界 | business-read-and-session-last-seen |
| `doon finance complaints revisions <id> [--team <id>] [--limit <number>] [--offset <number>]` | 读取投诉与整改历史及原客户证据 | business-read-and-session-last-seen |
| `doon finance complaints save --input <file> --version <number> --request-id <id> [--team <id>] [--replace-details]` | 增量保存投诉、整改或原状态动作并回读 | business-write |
| `doon finance project schema --type <type>` | 查询收费、售后费用、退款及独立登记字段 | local-read |
| `doon finance project form <id> --kind <kind>` | 读取授权完整表单及服务器实际版本 | business-read-and-session-last-seen |
| `doon finance project references [--kind <kind>] [--customer <id>] [--project <id>] [--limit <number>] [--offset <number>]` | 查询授权客户、项目、轮次与账务关联 | business-read-and-session-last-seen |
| `doon finance project save --type <type> --input <file> --version <number> --request-id <uuid>` | 新增或指定字段修改收费、独立记录、售后和费用 | business-write |
| `doon finance project action --type <type> --input <file> [--version <number>] --request-id <uuid>` | 按原权限核实、调整、抵扣、单据或退款凭据登记 | business-write |
| `doon finance project history <id> --kind <kind> [--limit <number>] [--offset <number>]` | 查询项目财务原版本与留痕 | business-read-and-session-last-seen |
| `doon finance project print <id> --version <number> --output <file.html>` | 导出授权版本生成的HTML，不实际打印或发送 | business-read-and-session-last-seen |
| `doon finance ar schema --type <type>` | 查询应收固定表单及整数分金额语义 | local-read |
| `doon finance ar list --resource <resource> [--customer <id>] [--team <id>] [--limit <number>] [--offset <number>]` | 查询授权应收、单据、历史发票及总表 | business-read-and-session-last-seen |
| `doon finance ar form <id> --resource <resource> [--customer <id>] [--invoice <id>]` | 读取应收当前表单、版本与来源哈希 | business-read-and-session-last-seen |
| `doon finance ar references --resource <resource> [--customer <id>] [--invoice <id>] [--id <id>]` | 查询应收归属、模板、原来源及待登记候选 | business-read-and-session-last-seen |
| `doon finance ar history <id> [--limit <number>] [--offset <number>]` | 读取应收记录的权限内历史 | business-read-and-session-last-seen |
| `doon finance ar save --type <type> --input <file> --request-id <uuid>` | 按原权限、版本和来源依据执行应收固定动作 | business-write |
| `doon finance ar preview --input <file>` | 只读计算所选历史来源的总表登记预览 | business-read-and-session-last-seen |
| `doon finance ar file-upload --type <type> --input <file> --file <file> --request-id <uuid>` | 归档历史发票原件或付款证据，不生成现金事件 | business-write |
| `doon finance ar file-download <id> --type <type> --output <file>` | 核验下载历史原件或冻结对账草稿 | business-read-and-session-last-seen |
| `doon finance ar export --resource <resource> --output <file> [--customer <id>] [--team <id>]` | 导出权限内应收或历史总表CSV | business-read-and-session-last-seen |
| `doon finance payment-terms schema` | 查询付款条件字段与授权动作 | local-read |
| `doon finance payment-terms list [--limit <number>] [--offset <number>]` | 查询可见付款条件及原版本 | business-read-and-session-last-seen |
| `doon finance payment-terms form <id>` | 读取付款条件当前真实版本 | business-read-and-session-last-seen |
| `doon finance payment-terms history <id> [--limit <number>] [--offset <number>]` | 读取可见付款条件历史 | business-read-and-session-last-seen |
| `doon finance payment-terms save --input <file> --version <number> --request-id <uuid>` | 保存草稿或建立独立付款条件新版本 | business-write |
| `doon finance payment-terms action --type <type> --input <file> --version <number> --request-id <uuid>` | 按现有授权执行authorize或disable | business-write |
| `doon finance receivables schema [--type <type>]` | 查询应收、实际到账及冲销字段 | local-read |
| `doon finance receivables form <id> [--team <id>]` | 读取客服应收原字段及整数分余额 | business-read-and-session-last-seen |
| `doon finance receivables references [--team <id>] [--customer <id>] [--limit <number>] [--offset <number>]` | 查询现有客户、订单版本和职责候选 | business-read-and-session-last-seen |
| `doon finance receivables revisions <id> [--team <id>] [--limit <number>] [--offset <number>]` | 读取客服应收详细原版本 | business-read-and-session-last-seen |
| `doon finance receivables save --input <file> --version <number> --request-id <uuid> [--order-version <number>] [--team <id>]` | 增量保存客服应收并核对来源版本 | business-write |
| `doon finance receivables action --type <type> --input <file> --version <number> --request-id <uuid> [--team <id>]` | 登记receipt或reverse并回读原凭据和余额 | business-write |
| `doon finance receivables files <id> [--team <id>]` | 查询客服应收不可变证据目录 | business-read-and-session-last-seen |
| `doon finance receivables file-upload --input <file> --file <file> --version <number> [--team <id>]` | 保存客服应收原始证据并回读 | business-write |
| `doon finance receivables file-download <id> <fileId> --output <file> [--team <id>]` | 核验大小与摘要后下载应收原件 | local-file-and-session-last-seen |
| `doon finance reconciliations schema` | 查询供应商对账流程证据字段 | local-read |
| `doon finance reconciliations form <id> [--team <id>]` | 读取供应商对账流程当前字段 | business-read-and-session-last-seen |
| `doon finance reconciliations references [--team <id>] [--limit <number>] [--offset <number>]` | 查询对账现有关联与负责人 | business-read-and-session-last-seen |
| `doon finance reconciliations revisions <id> [--team <id>] [--limit <number>] [--offset <number>]` | 读取供应商对账原流程历史 | business-read-and-session-last-seen |
| `doon finance reconciliations save --input <file> --version <number> --request-id <id> [--team <id>] [--replace-details]` | 保存对账依据，不执行支付或开票 | business-write |
| `doon service shipments schema` | 查询发运登记字段及来源版本规则 | local-read |
| `doon service shipments list [--team <id>] [--customer <id>] [--order <id>] [--limit <number>] [--offset <number>]` | 查询授权发运及物流跟进记录 | business-read-and-session-last-seen |
| `doon service shipments references [--team <id>] [--customer <id>] [--limit <number>] [--offset <number>]` | 查询发运关联订单、版本与责任候选 | business-read-and-session-last-seen |
| `doon service shipments form <id> [--team <id>]` | 读取当前发运字段和来源版本 | business-read-and-session-last-seen |
| `doon service shipments history <id> [--team <id>] [--limit <number>] [--offset <number>]` | 读取发运原记录历史 | business-read-and-session-last-seen |
| `doon service shipments save --input <file> --version <number> --request-id <uuid> [--order-version <number>] [--team <id>]` | 保存发运或物流跟进事实并回读 | business-write |
| `doon service shipments files <id> [--team <id>]` | 查询发运附件原件目录 | business-read-and-session-last-seen |
| `doon service shipments file-upload --input <file> --file <file> --version <number> [--team <id>]` | 保存不可变发运证据原件并回读 | business-write |
| `doon service shipments file-download <id> <fileId> --output <file> [--team <id>]` | 核验摘要并下载发运原件到新文件 | local-file-and-session-last-seen |
| `doon quality records schema --type <type>` | 查询流程凭据表单及未知数量规则 | local-read |
| `doon quality records list --type <type> [--team <id>] [--customer <id>] [--order <id>] [--limit <number>] [--offset <number>]` | 查询权限内流程记录 | business-read-and-session-last-seen |
| `doon quality records form <id> --type <type> [--team <id>]` | 读取流程当前字段、权限及版本 | business-read-and-session-last-seen |
| `doon quality records references --type <type> [--team <id>] [--limit <number>] [--offset <number>]` | 查询关联客户、订单和现有负责人 | business-read-and-session-last-seen |
| `doon quality records history <id> --type <type> [--team <id>] [--limit <number>] [--offset <number>]` | 查询原类型和关联下的流程历史 | business-read-and-session-last-seen |
| `doon quality records save --type <type> --input <file> --version <number> --request-id <id> [--team <id>] [--replace-details]` | 新增或增量保存流程凭据并回读 | business-write |
| `doon warehouse records schema --type <type>` | 查询流程凭据表单及未知数量规则 | local-read |
| `doon warehouse records list --type <type> [--team <id>] [--customer <id>] [--order <id>] [--limit <number>] [--offset <number>]` | 查询权限内流程记录 | business-read-and-session-last-seen |
| `doon warehouse records form <id> --type <type> [--team <id>]` | 读取流程当前字段、权限及版本 | business-read-and-session-last-seen |
| `doon warehouse records references --type <type> [--team <id>] [--limit <number>] [--offset <number>]` | 查询关联客户、订单和现有负责人 | business-read-and-session-last-seen |
| `doon warehouse records history <id> --type <type> [--team <id>] [--limit <number>] [--offset <number>]` | 查询原类型和关联下的流程历史 | business-read-and-session-last-seen |
| `doon warehouse records save --type <type> --input <file> --version <number> --request-id <id> [--team <id>] [--replace-details]` | 新增或增量保存流程凭据并回读 | business-write |
| `doon operations ledger schema [--type <type>]` | 查询原表工序或结单恢复字段，权限由服务器核验 | local-read |
| `doon operations ledger form <id>` | 读取授权订单的部门工序、版本和损耗候选 | business-read-and-session-last-seen |
| `doon operations ledger history <id> [--limit <number>] [--offset <number>]` | 读取当前权限内的原表工序历史 | business-read-and-session-last-seen |
| `doon operations ledger save --input <file> --version <number>` | 按当前版本保存指定部门工序字段 | business-write |
| `doon operations ledger lifecycle --input <file> --version <number>` | 按原权限和当前版本办理结单归档或恢复在制 | business-write |
| `doon operations losses schema` | 查询累计损耗、凭证及冲减字段 | local-read |
| `doon operations losses list [--order <id>] [--process <id>] [--month <month>] [--limit <number>] [--offset <number>]` | 查询授权独立损耗记录 | business-read-and-session-last-seen |
| `doon operations losses form <id>` | 读取单笔累计损耗与增减依据 | business-read-and-session-last-seen |
| `doon operations losses history <orderId> [--process <id>] [--limit <number>] [--offset <number>]` | 查询订单损耗追加链及历史冲减 | business-read-and-session-last-seen |
| `doon operations losses save --input <file> --version <number> --request-id <uuid>` | 登记部门累计损耗、MES凭证或冲减更正 | business-write |
| `doon operations losses export --month <month> --output <file> [--department <id>] [--customer <code>] [--search <text>]` | 下载授权部门损耗月报 | business-read-and-session-last-seen |
| `doon operations reports schema --type <type>` | 查询报工关联、更正及核验或导入字段 | local-read |
| `doon operations reports form <id>` | 读取授权MES包装报工表单 | business-read-and-session-last-seen |
| `doon operations reports history <id> [--limit <number>] [--offset <number>]` | 读取报工导入和关联的限定历史 | business-read-and-session-last-seen |
| `doon operations reports action --type <type> --input <file> --version <number> --request-id <uuid>` | 按来源版本关联报工、申请更正或审核核验 | business-write |
| `doon operations reports import-preview --input <file> --file <file>` | 保存MES原始工作表与隔离预览，不提交报工 | business-write |
| `doon operations reports import-show <id>` | 读取MES预览状态及差异 | business-read-and-session-last-seen |
| `doon operations reports import-commit --input <file>` | 复核来源摘要、选择范围和版本后提交MES报工 | business-write |
| `doon operations reports source-download <id> --output <file>` | 核验摘要并下载MES原始工作表 | business-read-and-session-last-seen |
| `doon operations corrections list [--order <id>] [--limit <number>] [--offset <number>]` | 查询权限内报工更正申请 | business-read-and-session-last-seen |
| `doon operations corrections form <id>` | 读取报工更正申请及真实处理状态 | business-read-and-session-last-seen |
| `doon operations corrections history <id> [--limit <number>] [--offset <number>]` | 读取更正申请、审核和导出核验历史 | business-read-and-session-last-seen |
| `doon operations receipts schema` | 查询工序外协收货双版本字段 | local-read |
| `doon operations receipts file-upload --file <file>` | 归档工序送货单原件，不更新数量 | business-write |
| `doon operations receipts save --input <file> --request-id <uuid>` | 按外发及订单版本登记工序合格和不良收货 | business-write |
| `doon operations receipts file-download <id> --output <file>` | 核验摘要并下载工序送货单原件 | business-read-and-session-last-seen |
| `doon purchasing suppliers schema` | 查询供应商主档字段 | local-read |
| `doon purchasing suppliers list [--search <text>] [--limit <number>] [--offset <number>]` | 查询授权供应商主档 | business-read-and-session-last-seen |
| `doon purchasing suppliers form <id>` | 读取授权供应商完整编辑字段 | business-read-and-session-last-seen |
| `doon purchasing suppliers save --input <file> --version <number>` | 新增或按版本增量维护、停用供应商 | business-write |
| `doon purchasing supplier-quotes schema` | 查询报价增改字段 | local-read |
| `doon purchasing supplier-quotes list [--search <text>] [--limit <number>] [--offset <number>]` | 按价格权限查询报价版本 | business-read-and-session-last-seen |
| `doon purchasing supplier-quotes form <id>` | 读取报价完整字段 | business-read-and-session-last-seen |
| `doon purchasing supplier-quotes history <id> [--limit <number>] [--offset <number>]` | 读取同报价组全部原版本 | business-read-and-session-last-seen |
| `doon purchasing supplier-quotes save --input <file> --version <number> --request-id <uuid>` | 核对当前版本追加供应商报价并保留旧版 | business-write |
| `doon purchasing supplier-quotes files` | 查询授权报价原件和摘要 | business-read-and-session-last-seen |
| `doon purchasing supplier-quotes file-upload --file <file>` | 归档供应商原始报价证据 | business-write |
| `doon purchasing supplier-quotes file-download <id> --output <file>` | 核验摘要并下载报价原件 | business-read-and-session-last-seen |
| `doon purchasing supplier-quotes template --output <file.xlsx>` | 下载空白报价表 | business-read-and-session-last-seen |
| `doon purchasing supplier-quotes export --output <file.xlsx>` | 导出授权供应商报价档案 | business-read-and-session-last-seen |
| `doon purchasing outsource schema --type <type>` | 查询外发新增、跟进、审批及取消字段 | local-read |
| `doon purchasing outsource form <id>` | 读取外协完整编辑字段 | business-read-and-session-last-seen |
| `doon purchasing outsource references` | 查询有效供应商、采购跟进人和授权订单 | business-read-and-session-last-seen |
| `doon purchasing outsource history <id> [--limit <number>] [--offset <number>]` | 查询复期和取消留痕 | business-read-and-session-last-seen |
| `doon purchasing outsource action --type <type> --input <file> --version <number> [--request-id <uuid>]` | 新增外发、指定字段跟进、主管审批或取消 | business-write |
| `doon operations finished schema --type <type>` | 查询成品外发准备、收发品质与结单字段 | local-read |
| `doon operations finished form <id>` | 读取成品外发任务及完整期初字段 | business-read-and-session-last-seen |
| `doon operations finished references` | 查询建账可用订单、供应商与固定工序 | business-read-and-session-last-seen |
| `doon operations finished action --type <type> --input <file> --version <number> --request-id <uuid>` | 公司核定任务、收货、验收、入仓、退货或足量结单 | business-write |
| `doon operations finished files <taskId> [--limit <number>] [--offset <number>]` | 查询成品协作原件与SHA-256摘要 | business-read-and-session-last-seen |
| `doon operations finished file-upload --input <file> --file <file> --request-id <uuid>` | 归档成品协作证据并按摘要回读 | business-write |
| `doon operations finished file-download <taskId> <fileId> --output <file>` | 核验大小和摘要后下载成品原件 | business-read-and-session-last-seen |
| `doon planning orders schema` | 查询订单排期回填字段 | local-read |
| `doon planning orders form <id>` | 读取授权订单当前排期及PMC原表字段 | business-read-and-session-last-seen |
| `doon planning orders save --input <file> --version <number>` | 增量回填订单排期、物料状态及交期 | business-write |
| `doon planning pmc schema` | 查询PMC总表可编辑单元格及限制 | local-read |
| `doon planning pmc save --input <file>` | 按来源版本批量保存PMC指定单元格 | business-write |
| `doon planning rounds schema [--type <type>]` | 查询PMC核对轮次或进度字段 | local-read |
| `doon planning rounds start --input <file> --request-id <uuid>` | 开始本人指定范围的PMC核对轮次 | business-write |
| `doon planning rounds review --input <file> --version <number> [--scope <scope>]` | 按订单当前版本登记本人轮次的核对进度 | business-write |
| `doon planning control schema [--type <type>] [--scenario <id>] [--module <id>] [--tool <type>]` | 查询人工计划、齐套、测算及有限产能字段 | local-read |
| `doon planning control references [--limit <number>] [--offset <number>]` | 查询授权负责人、来源订单、产能窗口及场景 | business-read-and-session-last-seen |
| `doon planning control list --type <type> [--scenario <id>] [--limit <number>] [--offset <number>]` | 查询授权计划、测算或有限产能方案 | business-read-and-session-last-seen |
| `doon planning control form <id> --type <type>` | 读取当前计划、测算或产能表单 | business-read-and-session-last-seen |
| `doon planning control history <id> --type <type> [--limit <number>] [--offset <number>]` | 读取计划资料的不可变历史及来源版本 | business-read-and-session-last-seen |
| `doon planning control save --type <type> --input <file> --version <number> --request-id <uuid>` | 新增或增量修改计划、测算、窗口及产能草案 | business-write |
| `doon planning control action --type <type> --input <file> --version <number> --request-id <uuid>` | 推进、退回、归档计划或确认取消产能方案 | business-write |
| `doon purchasing purchases schema [--type <type>]` | 查询采购跟进、核数及存档字段 | local-read |
| `doon purchasing purchases form <id>` | 读取采购明细及当前版本 | business-read-and-session-last-seen |
| `doon purchasing purchases save --input <file> --version <number>` | 修改指定采购跟进字段并回读 | business-write |
| `doon purchasing purchases action --type <type> --input <file> [--version <number>] [--request-id <uuid>]` | 登记采购核数、退补或齐货存档并回读 | business-write |
| `doon engineering drawings schema [--type <type>]` | 查询工程需求及动作字段 | local-read |
| `doon engineering drawings form <id>` | 读取工程需求完整编辑字段 | business-read-and-session-last-seen |
| `doon engineering drawings references [--limit <number>] [--offset <number>]` | 查询授权画图需求、客户、需求者账号和画图人员选项 | business-read-and-session-last-seen |
| `doon engineering drawings save --input <file> --version <number> [--request-id <id>]` | 新增工程需求或修改指定字段 | business-write |
| `doon engineering drawings action --type <type> --input <file> --version <number>` | 审批勾选、审图、核对变更或追加明细 | business-write |
| `doon engineering drawings events <id> [--limit <number>] [--offset <number>]` | 查看工程变更事件及需求明细 | business-read-and-session-last-seen |
| `doon engineering drawings import --input <file>` | 管理员追加工程历史原表证据 | business-write |
| `doon engineering sops schema --type <type>` | 查询SOP任务动作字段 | local-read |
| `doon engineering sops form <id>` | 读取SOP目标版本及状态 | business-read-and-session-last-seen |
| `doon engineering sops references [--limit <number>] [--offset <number>]` | 查询授权SOP义务 | business-read-and-session-last-seen |
| `doon engineering sops action --type <type> --input <file> [--version <number>] [--request-id <id>]` | SOP指令、准备、实际MES事实登记及独立确认 | business-write |
| `doon engineering sops files <id>` | 查询SOP文件与实际MES上传凭证 | business-read-and-session-last-seen |
| `doon engineering sops file-upload --type <type> --input <file> --file <file>` | 归档SOP或MES独立凭证，不执行MES上传 | business-write |
| `doon engineering sops file-download <id> <fileId> --output <file>` | 核验并下载SOP原件 | business-read-and-session-last-seen |
| `doon engineering projects schema --type <type>` | 查询项目图纸、确认、样办及交接字段 | local-read |
| `doon engineering projects references <projectId> [--limit <number>] [--offset <number>]` | 查询项目工程及样办可用关联 | business-read-and-session-last-seen |
| `doon engineering projects form <id> --type <type>` | 读取授权项目工程或样办记录 | business-read-and-session-last-seen |
| `doon engineering projects save --type <type> --input <file> [--version <number>] [--request-id <uuid>]` | 复用项目图纸、确认、样办及交接操作 | business-write |
| `doon engineering records schema --type <type>` | 查询样品签样或工程变更字段 | local-read |
| `doon engineering records list --type <type> [--team <id>] [--customer <id>] [--order <id>] [--limit <number>] [--offset <number>]` | 查询授权工程流程记录 | business-read-and-session-last-seen |
| `doon engineering records form <id> --type <type> [--team <id>]` | 读取样品签样或工程变更表单 | business-read-and-session-last-seen |
| `doon engineering records history <id> --type <type> [--team <id>] [--limit <number>] [--offset <number>]` | 查询工程流程不可变历史 | business-read-and-session-last-seen |
| `doon engineering records save --type <type> --input <file> --version <number> --request-id <id> [--team <id>]` | 增量维护签样或工程变更与冻结依据 | business-write |
| `doon sales orders drawing-correct --input <file> --version <number>` | 按原权限更正台账订单图号并保留旧身份 | business-write |
| `doon sales orders schema --type <type>` | 订单修改/交接字段 | local-read |
| `doon sales orders form <id>` | 读取订单修改字段 | business-read-and-session-last-seen |
| `doon sales orders update --input <file> --version <number>` | 更新指定订单字段 | business-write |
| `doon sales orders delivery-month --input <file> --version <number>` | 仅 candy / it_admin 修改 V 交期月 | business-write |
| `doon sales orders workflow --type <type> --input <file> --version <number>` | 业务客服PMC交接 | business-write |
| `doon sales sources schema` | 销售原单证据字段 | local-read |
| `doon sales sources import --input <file> --request-id <uuid>` | 管理员迁入原单证据 | business-write |
| `doon purchasing factory-orders schema --type <type>` | 内部订单或导入字段 | local-read |
| `doon purchasing factory-orders form <lineId>` | 读取最新内部订单与源订单版本 | business-read-and-session-last-seen |
| `doon purchasing factory-orders export --order <id> [--reference <text>] --output <file.xlsx>` | 导出指定订单行的中英内部订单表格 | business-read-and-session-last-seen |
| `doon purchasing factory-orders save --type <type> --input <file> --version <number> --order-version <number> --request-id <uuid>` | 维护内部订单并核对双版本 | business-write |
| `doon purchasing factory-orders table-preview --input <file> --file <file.xlsx>` | 保存中英内部订单导入预览 | business-write |
| `doon purchasing factory-orders table-commit --input <file>` | 提交本人预览并复核双版本 | business-write |
| `doon service documents schema --kind <kind> --type <type>` | 查询内部资料或单据字段 | local-read |
| `doon service documents references [--kind <kind>] [--type <type>] [--customer <id>] [--limit <number>] [--offset <number>]` | 查询授权关联资料及人员 | business-read-and-session-last-seen |
| `doon service documents form <id>` | 读取内部资料或单据可编辑字段 | business-read-and-session-last-seen |
| `doon service documents save --kind <kind> --type <type> --input <file> --version <number> --request-id <uuid>` | 统一新增或修改资料及单据 | business-write |
| `doon service documents action --type <type> --input <file> --version <number> --request-id <uuid>` | 提交退回或核对单据 | business-write |
| `doon service documents generate --type <type> --input <file> --version <number> --request-id <uuid>` | 从指定来源版本生成业务单据 | business-write |
| `doon service documents files <id>` | 查询内部资料原件目录 | business-read-and-session-last-seen |
| `doon service documents file-upload --input <file> --file <file> --version <number> --request-id <uuid>` | 归档资料原件 | business-write |
| `doon service documents file-download <id> <fileId> --output <file>` | 核验并下载资料原件 | business-read-and-session-last-seen |
| `doon sales kingdee schema` | 销售草稿表单及动作字段 | local-read |
| `doon sales kingdee status` | 查询金蝶模板、配置及协议就绪状态 | business-read-and-session-last-seen |
| `doon sales kingdee list [--customer <value>] [--limit <number>] [--offset <number>]` | 查询授权销售草稿 | business-read-and-session-last-seen |
| `doon sales kingdee form <id>` | 读取销售草稿输入及核查结果 | business-read-and-session-last-seen |
| `doon sales kingdee prepare --input <file>` | 从已有原单准备销售草稿 | business-write |
| `doon sales kingdee save --input <file> --version <number>` | 修改销售草稿指定字段 | business-write |
| `doon sales kingdee action --type <type> --input <file> --version <number>` | 校验确认或受控金蝶上传/核查，不自动重试 | business-write |
| `doon sales kingdee source-preview --file <file.xlsx>` | 保存中英原单及解析预览 | business-write |
| `doon sales kingdee source-commit --input <file>` | 提交本人原单预览及草稿 | business-write |
| `doon sales kingdee source-template --output <file.xlsx>` | 下载中英原单上传模板 | business-read-and-session-last-seen |
| `doon sales kingdee source-download <id> --output <file.xlsx>` | 核验并下载原单原件 | business-read-and-session-last-seen |
| `doon sales kingdee export <id> --version <number> --output <file.xlsx>` | 导出客服已确认的金蝶模板 | business-read-and-session-last-seen |
| `doon sales prices schema --type dataset|selection|source` | 查询价格档案表单字段 | local-read |
| `doon sales prices list [--customer <id>] [--view sku|history]` | 查询授权历史价格及发票依据 | business-read-and-session-last-seen |
| `doon sales prices archive <id>` | 管理员核对档案摘要与来源目录 | business-read-and-session-last-seen |
| `doon sales prices import --input <file>` | 迁入新价格档案并核对摘要 | business-write |
| `doon sales prices selection-save --input <file> --version <number>` | 保存发票价格规则并回读 | business-write |
| `doon sales prices source-upload --input <file> --file <file>` | 按来源摘要归档价格原件 | business-write |
| `doon sales prices source-download <archiveId> <fileId> --output <file>` | 管理员核验并下载价格原件 | local-file-and-session-last-seen |
| `doon sales prices export [--customer <id>] [--view sku|history] --output <file.xlsx>` | 导出授权价格摘录 | local-file-and-session-last-seen |
| `doon sales entry rules --team <id> [--output <file.json>]` | 查看工作组开单规则，含可选表头、明细、按基材判断的镜片要求和工艺列 | business-read-and-optional-local-file |
| `doon sales entry progress --team <id>` | 一次查询本人的开单填写进度和最近结果。预览不通知，网页未打开也会直接保存草稿 | business-read-and-session-last-seen |
| `doon sales entry page-state --team <id> [--output <file.json>]` | 查看本人销售开单各标签页、当前表单及本机草稿箱摘要 | business-read-and-optional-local-file |
| `doon sales entry page-show <pageId> --team <id> [--draft <local-id>] [--limit <number>] [--offset <number>] [--output <file.json>]` | 逐行查看当前表单或本机草稿的只读快照，图片只显示有无 | business-read-and-optional-local-file |
| `doon sales entry customers --team <id> [--search <text>] [--limit <number>] [--offset <number>]` | 按客户编号或名称查询工作组中有开单权限的客户 | business-read-and-session-last-seen |
| `doon sales entry draft-find --team <id> --input <file> [--po <production-no>]` | 按客户查找本人草稿，客户原 PO 可留空，两个单号都没有时列出同客户草稿 | business-read-and-session-last-seen |
| `doon sales entry draft-list --team <id> [--limit <number>] [--offset <number>]` | 查询本人工作组中可访问的开单草稿 | business-read-and-session-last-seen |
| `doon sales entry draft-show <id> --team <id> [--limit <number>] [--offset <number>] [--output <file.json>]` | 查看表头、备注、工艺列、逐行内容和计算结果，可另存完整草稿 | business-read-and-optional-local-file |
| `doon sales entry cell-get <id> --team <id> [--path <path>] [--row-id <id>] [--row <number>] [--field <field>] [--channel <channel>] [--output <file>]` | 读取单元格和修改来源，图片显示原图摘要并可核验下载 | business-read-and-optional-local-file |
| `doon sales entry empty-cells <id> --team <id> [--sheet <sheet>] [--field <field>] [--channel <channel>] [--limit <number>] [--offset <number>]` | 查找当前已启用的空格，按基材标记镜片类型是否必填 | business-read-and-session-last-seen |
| `doon sales entry changes <id> --team <id> --since-version <number> [--limit <number>] [--offset <number>]` | 查询指定版本后可选表头和单元格的最后变更，包括已清空的格子 | business-read-and-session-last-seen |
| `doon sales entry fill-preview --team <id> --input <file> --version <number> [--limit <number>] [--offset <number>] [--output <file.json>] [--po <production-no>]` | 预览新建、补填、启用可选表头及预填生产单号，保留已有内容和图片 | business-preview-and-optional-local-file |
| `doon sales entry fill-apply --team <id> --input <file> --version <number> --preview-hash <sha256> --request-id <uuid> [--po <production-no>]` | 按预览补填或新建草稿，回读核验版本、可选表头、预填生产单号和图片 | business-write |
| `doon sales entry edit-preview --team <id> --input <file> --version <number> [--limit <number>] [--offset <number>] [--output <file.json>]` | 预览调整可选表头、批量补填、替换或清空，图片改动按原图摘要核对 | business-preview-and-optional-local-file |
| `doon sales entry edit-apply --team <id> --input <file> --version <number> --preview-hash <sha256> --request-id <uuid>` | 按原预览和版本提交草稿修改，回读核验版本、可选表头和图片 | business-write |
| `doon sales quotes file-schema --type <type>` | 查询文件上传字段 | local-read |
| `doon sales quotes file-list <quoteId> --version <number>` | 查询指定报价版本的文件与模板状态 | business-read-and-session-last-seen |
| `doon sales quotes file-upload --type <type> --input <file> --file <file> [--version <number>]` | 上传指定类别报价文件并回读 | business-write |
| `doon sales quotes file-action --action <action> --input <file> --version <number>` | 维护文件引用或应用模板并回读 | business-write |
| `doon sales quotes file-download <quoteId> --type <type> [--id <id>] --version <number> --output <file>` | 核验并下载报价文件 | local-file-and-session-last-seen |
| `doon sales quotes file-export <quoteId> --type <type> --version <number> --output <file>` | 导出客户模板并按原权限归档成品 | business-write |
| `doon sales quotes record-sent --input <file> --version <number> --request-id <uuid>` | 登记已发送事实，不发送消息 | business-write |
| `doon sales quotes templates --customer <id>` | 查询客户报价模板 | business-read-and-session-last-seen |
| `doon engineering ie-quotes file-schema --type <type>` | 查询文件上传字段 | local-read |
| `doon engineering ie-quotes file-list <quoteId> --version <number>` | 查询指定报价版本的文件与模板状态 | business-read-and-session-last-seen |
| `doon engineering ie-quotes file-upload --type <type> --input <file> --file <file> [--version <number>]` | 上传指定类别报价文件并回读 | business-write |
| `doon engineering ie-quotes file-action --action <action> --input <file> --version <number>` | 维护文件引用或应用模板并回读 | business-write |
| `doon engineering ie-quotes file-download <quoteId> --type <type> [--id <id>] --version <number> --output <file>` | 核验并下载报价文件 | local-file-and-session-last-seen |
| `doon engineering ie-quotes file-export <quoteId> --type <type> --version <number> --output <file>` | 导出内部报价文件 | local-file-and-session-last-seen |
| `doon engineering ie-quotes desk-list [--team <id>] [--search <text>] [--limit <number>] [--offset <number>]` | 按授权工作组查询报价台账的款色、来源编号及草稿版本 | business-read-and-session-last-seen |
| `doon engineering ie-quotes desk-show <id> [--team <id>]` | 按来源编号查看报价工作台当前款色和核价明细 | business-read-and-session-last-seen |
| `doon engineering ie-quotes desk-review <id> [--team <id>]` | 只读查看当前款色的报价审批和待核事项 | business-read-and-session-last-seen |
| `doon engineering ie-quotes legacy-preview --file <file.xlsx> [--split-duplicates] [--team <id>]` | 管理员预览旧报价明细页、客户匹配和重复款色 | business-read-and-session-last-seen |
| `doon engineering ie-quotes legacy-apply --file <file.xlsx> --preview-key <key> --sheets <indexes> --confirm [--split-duplicates] [--team <id>]` | 管理员确认按页导入旧报价为核价草稿并回读 | business-write |
| `doon engineering ie-quotes legacy-download <id> --output <file.xlsx> [--team <id>]` | 管理员核验并下载整本旧报价原件 | local-file-and-session-last-seen |
| `doon engineering ie-quotes handoffs [id] [--quote <id>]` | 查询工程交接目录或详情 | business-read-and-session-last-seen |
| `doon engineering ie-quotes handoff --action push|accept --input <file> --version <number>` | 下推工程报价或本人接收并回读 | business-write |
| `doon engineering ie-quotes names-schema` | 查询材料名称资料导入字段 | local-read |
| `doon engineering ie-quotes names [--kind <kind>] [--search <text>] [--limit <number>] [--offset <number>]` | 查询授权材料名称和来源行 | business-read-and-session-last-seen |
| `doon engineering ie-quotes names-import --input <file> --version <number> --request-id <uuid>` | 迁入独立材料名称资料并回读 | business-write |
| `doon engineering ie-quotes reference-schema --type catalog|preset|tooling` | 查询基价、预设或模具表单字段 | local-read |
| `doon engineering ie-quotes reference-list --type catalog|preset|tooling [--include-inactive]` | 查询授权报价参考资料 | business-read-and-session-last-seen |
| `doon engineering ie-quotes reference-save --type catalog|preset|tooling --input <file> [--version <number>]` | 新增或修改报价参考资料并回读 | business-write |
| `doon sales quotes schema` | 查询报价表单与动作字段 | local-read |
| `doon sales quotes form <id> [--version <number>]` | 读取授权的可编辑报价字段 | business-read-and-session-last-seen |
| `doon sales quotes save --input <file> [--version <number>]` | 新增报价或更新指定字段并回读 | business-write |
| `doon sales quotes action --type <type> --input <file> --version <number>` | 执行既有报价业务动作并回读 | business-write |
| `doon engineering ie-quotes schema` | 查询报价表单与动作字段 | local-read |
| `doon engineering ie-quotes form <id> [--version <number>]` | 读取授权的可编辑报价字段 | business-read-and-session-last-seen |
| `doon engineering ie-quotes save --input <file> --version <number>` | 仅更新已有工程报价并回读，新建请到独立报价工作台 | business-write |
| `doon engineering ie-quotes action --type <type> --input <file> --version <number>` | 执行既有报价业务动作并回读 | business-write |
| `doon sales teams list` | 查询本人可见业务组 | business-read-and-session-last-seen |
| `doon sales customers list` | 查询客户清单 | business-read-and-session-last-seen |
| `doon sales customers show <id>` | 查看客户资料与跟进 | business-read-and-session-last-seen |
| `doon sales customers history <id>` | 查询客户历史摘要 | business-read-and-session-last-seen |
| `doon sales customers master <id>` | 查看可维护的客户主档 | business-read-and-session-last-seen |
| `doon sales customers sensitive <id>` | 按权限查看客户付款和快递账号资料 | business-read-and-session-last-seen |
| `doon sales projects list` | 查询开发项目 | business-read-and-session-last-seen |
| `doon sales projects show <id>` | 查看项目与款色、轮次、任务 | business-read-and-session-last-seen |
| `doon sales projects history <id>` | 查询项目历史摘要 | business-read-and-session-last-seen |
| `doon sales projects recycle` | 查询授权项目回收站 | business-read-and-session-last-seen |
| `doon sales followups list` | 查询客户跟进 | business-read-and-session-last-seen |
| `doon sales followups show <id>` | 查看客户跟进 | business-read-and-session-last-seen |
| `doon sales inquiries list` | 查询询价与需求评估 | business-read-and-session-last-seen |
| `doon sales inquiries show <id>` | 查看询价依据与未知项 | business-read-and-session-last-seen |
| `doon sales inquiries history <id>` | 查询询价历史版本 | business-read-and-session-last-seen |
| `doon sales quotes list` | 查询客户报价 | business-read-and-session-last-seen |
| `doon sales quotes show <id>` | 查看报价商业字段 | business-read-and-session-last-seen |
| `doon sales quotes history <id>` | 查询报价版本目录 | business-read-and-session-last-seen |
| `doon sales quotes version <id> <version>` | 读取指定报价历史版本 | business-read-and-session-last-seen |
| `doon sales quotes export-completed --output <file.xlsx>` | 导出当前业务组或全部有权查看的已完成报价总表 | local-file-and-session-last-seen |
| `doon sales followups action --type promote|classify --input <file> --version <number> --request-id <uuid>` | 跟进转项目或邮件归属登记并回读 | business-write |
| `doon sales followups mailbox [id]` | 查询授权邮件档案目录或指定正文 | business-read-and-session-last-seen |
| `doon sales followups history <id>` | 查询跟进或邮件归属历史 | business-read-and-session-last-seen |
| `doon sales projects file-upload --input <file> --file <file>` | 上传项目原件并回读，按内容去重 | business-write |
| `doon sales projects file-download <id> --project <id> --output <file>` | 按摘要校验并下载项目原件 | local-file-and-session-last-seen |
| `doon sales projects entry-schema --type <type>` | 查询普通项目表单的字段与规则 | local-read |
| `doon sales projects entry-save --type <type> --input <file> [--version <number>] --request-id <uuid>` | 按类型新增或修改普通项目表单并回读 | business-write |
| `doon sales customers sensitive-update --input <file> --version <number> --request-id <uuid>` | 按服务器权限更新客户付款或快递资料 | business-write |
| `doon sales projects document-save --input <file> --version <number> --request-id <uuid>` | 保存项目资料文档并回读 | business-write |
| `doon sales projects development-save --input <file> --version <number> --request-id <uuid>` | 维护项目开发阶段并回读 | business-write |
| `doon sales projects development-log --input <file> --version <number> --request-id <uuid>` | 登记项目开发进展并回读 | business-write |
| `doon sales projects item-update --input <file> --version <number> --request-id <uuid>` | 修改项目款色并回读 | business-write |
| `doon sales projects round-update --input <file> --version <number> --request-id <uuid>` | 修改项目轮次并回读 | business-write |
| `doon sales customers followup-add --input <file> --version <number> --request-id <uuid>` | 登记客户沟通与跟进并回读 | business-write |
| `doon sales projects trash --input <file> --version <number> --request-id <uuid>` | 将项目移入回收站并回读 | business-write |
| `doon sales projects restore --input <file> --version <number> --request-id <uuid>` | 恢复项目并回读 | business-write |
| `doon sales customers master-update --input <file> --version <number>` | 更新客户主档指定字段并回读 | business-write |
| `doon sales customers create --input <file>` | 创建客户主档并回读 | business-write |
| `doon sales projects task-update --input <file> --version <number> --request-id <uuid>` | 调整或取消项目待办并回读 | business-write |
| `doon sales inquiries update --input <file> --version <number> --request-id <uuid>` | 更新询价需求并回读 | business-write |
| `doon sales projects update --input <file> --version <number> --request-id <uuid>` | 更新客户项目并回读 | business-write |
| `doon sales followups update --input <file> --version <number> --request-id <uuid>` | 更新客户跟进并回读 | business-write |
| `doon sales projects task-create --input <file> --request-id <uuid>` | 新增项目待办并回读 | business-write |
| `doon sales projects task-submit --input <file> --version <number> --request-id <uuid>` | 提交项目待办结果并回读 | business-write |
| `doon sales projects task-review --input <file> --version <number> --request-id <uuid>` | 审核项目待办并回读 | business-write |
| `doon sales followups create --input <file> --request-id <uuid>` | 新增客户跟进并回读 | business-write |
| `doon sales projects round-add --input <file> --request-id <uuid>` | 新增项目轮次并回读 | business-write |
| `doon sales projects item-add --input <file> --request-id <uuid>` | 新增项目款色并回读 | business-write |
| `doon sales projects communication-add --input <file> --request-id <uuid>` | 新增项目沟通记录并回读 | business-write |
| `doon sales inquiries create --input <file> --request-id <uuid>` | 创建询价需求记录并回读 | business-write |
| `doon sales projects create --input <file> --request-id <uuid>` | 创建客户开发项目并回读 | business-write |
| `doon sales customers profile-update --input <file> --version <number> --request-id <uuid>` | 更新客户通用资料的指定字段并回读 | business-write |
| `doon sales customers schedule-set --input <file> --version <number> --request-id <uuid>` | 安排客户下次跟进并回读 | business-write |
| `doon sales projects development-show <id> --customer <id>` | 查询项目开发阶段与进展 | business-read-and-session-last-seen |
| `doon sales projects document-show <id> --customer <id>` | 查询项目资料文档与历史 | business-read-and-session-last-seen |
| `doon sales attachments list --customer <id> [--project <id>]` | 查询客户或项目附件 | business-read-and-session-last-seen |
| `doon sales attachments download <id> --customer <id> [--project <id>] --output <file>` | 校验并下载授权附件 | local-file-and-session-last-seen |
| `doon sales attachments upload --input <file> --file <file> --request-id <uuid>` | 上传客户或项目附件并回读 | business-write |
| `doon sales attachments update --input <file> --version <number> --request-id <uuid>` | 修改或归档附件资料并回读 | business-write |
| `doon sales customers transfers` | 查询客户流转与公海工作台 | business-read-and-session-last-seen |
| `doon sales customers transfer --action <action> --input <file> --version <number> --request-id <uuid>` | 执行客户流转的指定业务动作并回读 | business-write |
| `doon sales customer-tasks list [--customer <id>]` | 查询客户任务与负责人 | business-read-and-session-last-seen |
| `doon sales customer-tasks history <id>` | 查询客户任务历史 | business-read-and-session-last-seen |
| `doon sales customer-tasks save --input <file> --version <number> --request-id <uuid>` | 新增或修改客户任务并回读 | business-write |
| `doon sales orders list` | 查询获授权的订单明细 | business-read-and-session-last-seen |
| `doon sales orders show <id>` | 查看订单明细、跟进和附件目录 | business-read-and-session-last-seen |
| `doon sales sources list` | 查询销售原单证据 | business-read-and-session-last-seen |
| `doon sales sources show <id>` | 查看原单逐行字段与来源位置 | business-read-and-session-last-seen |
| `doon sales sources export <id> --output <file.xlsx>` | 导出单张获授权销售原单 XLSX | local-file-and-session-last-seen |
| `doon service pi list` | 查询 PI 草稿和已核对记录 | business-read-and-session-last-seen |
| `doon service pi show <id>` | 查看 PI 当前字段与来源变化标记 | business-read-and-session-last-seen |
| `doon service pi history <id>` | 查询 PI 历史版本目录 | business-read-and-session-last-seen |
| `doon service pi version <id> <version>` | 查看 PI 指定历史版本 | business-read-and-session-last-seen |
| `doon service documents list` | 查询现有业务单据 | business-read-and-session-last-seen |
| `doon service documents show <id>` | 查看业务单据内容 | business-read-and-session-last-seen |
| `doon service documents history <id>` | 查询业务单据版本目录 | business-read-and-session-last-seen |
| `doon service documents version <id> <version>` | 查看业务单据指定版本 | business-read-and-session-last-seen |
| `doon service production-orders list` | 查询生产交接资料（不代表已下达生产） | business-read-and-session-last-seen |
| `doon service production-orders show <id>` | 查看生产交接字段和原订单行引用 | business-read-and-session-last-seen |
| `doon service production-orders history <id>` | 查询生产交接资料历史摘要 | business-read-and-session-last-seen |
| `doon engineering drawings list` | 查询工程画图需求 | business-read-and-session-last-seen |
| `doon engineering drawings show <id>` | 查看画图需求 | business-read-and-session-last-seen |
| `doon engineering drawings history <id>` | 查询画图历史摘要 | business-read-and-session-last-seen |
| `doon engineering sops list` | 查询SOP与MES跟进 | business-read-and-session-last-seen |
| `doon engineering sops show <id>` | 查看SOP任务 | business-read-and-session-last-seen |
| `doon engineering sops history <id>` | 查询SOP历史摘要 | business-read-and-session-last-seen |
| `doon engineering samples list` | 查询授权样品 | business-read-and-session-last-seen |
| `doon engineering samples show <id>` | 查看样品详情 | business-read-and-session-last-seen |
| `doon engineering ie-quotes list` | 查询授权IE报价 | business-read-and-session-last-seen |
| `doon engineering ie-quotes show <id>` | 查看工程报价与成本 | business-read-and-session-last-seen |
| `doon engineering ie-quotes history <id>` | 查询工程报价历史目录 | business-read-and-session-last-seen |
| `doon engineering ie-quotes version <id> <version>` | 查看指定工程报价版本 | business-read-and-session-last-seen |
| `doon planning rounds list` | 查询PMC核对轮次 | business-read-and-session-last-seen |
| `doon planning rounds show <id>` | 查看核对轮次及明细状态 | business-read-and-session-last-seen |
| `doon purchasing purchases list` | 查询获授权采购明细 | business-read-and-session-last-seen |
| `doon purchasing purchases show <id>` | 查看采购跟单及收货状态 | business-read-and-session-last-seen |
| `doon purchasing purchases history <id>` | 查询采购事件及最近编辑摘要 | business-read-and-session-last-seen |
| `doon purchasing outsource list` | 查询获授权外协单 | business-read-and-session-last-seen |
| `doon purchasing outsource show <id>` | 查看外协单 | business-read-and-session-last-seen |
| `doon purchasing factory-orders list` | 查询工厂内部订单版本 | business-read-and-session-last-seen |
| `doon purchasing factory-orders show <id>` | 查看工厂内部订单版本 | business-read-and-session-last-seen |
| `doon operations reports list` | 查询生产报工 | business-read-and-session-last-seen |
| `doon operations reports show <id>` | 查看生产报工明细 | business-read-and-session-last-seen |
| `doon operations finished list` | 查询成品外发任务 | business-read-and-session-last-seen |
| `doon operations finished show <id>` | 查看成品任务、在途与入仓状态 | business-read-and-session-last-seen |
| `doon operations finished history <id>` | 查询成品任务事件摘要 | business-read-and-session-last-seen |
| `doon operations quality list --type <type>` | 查询指定质检类型 | business-read-and-session-last-seen |
| `doon operations quality show <id> --type <type>` | 查看指定质检记录 | business-read-and-session-last-seen |
| `doon operations quality history <id> --type <type>` | 查看指定质检历史 | business-read-and-session-last-seen |
| `doon operations packaging list` | 查询包装核对记录 | business-read-and-session-last-seen |
| `doon operations packaging show <id>` | 查看包装核对 | business-read-and-session-last-seen |
| `doon operations packaging history <id>` | 查看包装历史 | business-read-and-session-last-seen |
| `doon operations releases list` | 查询出货放行记录 | business-read-and-session-last-seen |
| `doon operations releases show <id>` | 查看出货放行 | business-read-and-session-last-seen |
| `doon operations releases history <id>` | 查看出货放行历史 | business-read-and-session-last-seen |
| `doon operations shipments list` | 查询客服发货记录 | business-read-and-session-last-seen |
| `doon operations shipments show <id>` | 查看客服发货记录 | business-read-and-session-last-seen |
| `doon operations shipments history <id>` | 查看客服发货历史 | business-read-and-session-last-seen |
| `doon finance records list --kind <kind>` | 查询指定项目财务记录 | business-read-and-session-last-seen |
| `doon finance records show <id> --kind <kind>` | 查看项目财务记录 | business-read-and-session-last-seen |
| `doon finance records history <id> --kind <kind>` | 查看项目财务历史摘要 | business-read-and-session-last-seen |
| `doon finance receivables list` | 查询客服应收记录 | business-read-and-session-last-seen |
| `doon finance receivables show <id>` | 查看应收及已收余额 | business-read-and-session-last-seen |
| `doon finance receivables history <id>` | 查看应收历史摘要 | business-read-and-session-last-seen |
| `doon finance reconciliations list` | 查询供应商对账记录 | business-read-and-session-last-seen |
| `doon finance reconciliations show <id>` | 查看供应商对账 | business-read-and-session-last-seen |
| `doon finance reconciliations history <id>` | 查看供应商对账历史 | business-read-and-session-last-seen |
| `doon finance complaints list` | 查询客户投诉记录 | business-read-and-session-last-seen |
| `doon finance complaints show <id>` | 查看客户投诉 | business-read-and-session-last-seen |
| `doon finance complaints history <id>` | 查看客户投诉历史 | business-read-and-session-last-seen |

## 业务栏目

| 栏目 | 标识 | 状态 |
| --- | --- | --- |
| 工作总览 | overview | partial |
| 业务部 | sales | partial |
| 客服与单证 | service | partial |
| 工程部 | engineering | partial |
| PMC 计划 | planning | partial |
| 采购与外协 | purchasing | partial |
| 仓储物流 | warehouse | partial |
| 生产车间 | production | partial |
| 品质部 | quality | partial |
| 财务部 | finance | partial |
| 系统管理 | management | partial |

查询阶段共接入 111 个业务查询/导出命令；W1已接入客户/项目表单、资料、任务、流转及原件；W2已接入工程与客户报价、目录/模具/名称资料、交接、模板/附件、历史价格和已发送事实登记。W1/W2本地成品验收完成；W3已接入订单字段、交接、内部订单、原单、PI等单据及金蝶草稿，本地验收结果见仓库执行记录，W4已接入工程需求、审图/变更、SOP及凭证、项目图纸/样办和交接、签样/工程变更、图号更正，W5已接PMC排期、计划/齐套及有限产能、采购跟进核数存档、供应商报价原件、外协及成品准备，W6已接部门工序/损耗、MES来源导入及更正核验、工序外协收货、质量/齐料/仓储凭据和成品员工收发附件，W7已接OQC/包装放行、发运物流登记、结单恢复及生产出货来源，W8财务、W9售后及W10基础批已完成本地成品和GitHub来源核验，结果见仓库执行记录。W10基础批0.39本期384条命令、217组合成检查通过；engineering及sales_approval通知正向只用本机合成transport，无真实SMTP。0.40继续补齐客服独立资料/跟进/项目/样办及项目协作及通用业务附件/沟通23条命令，源码已接入、成品验收待完成。0.41新增来源原件、可见导出及旧浏览器备份预览/显式选集恢复6条，沿原跟进保存逐条执行与回读，成品待验；初始迁入维护工具不开放为员工命令。W11升级回退已通过，完整覆盖、容量和员工实际分发继续验收；WorkBuddy按用户指示停止实机操作，不标通过。金蝶相关操作按用户指示暂缓、另行安排，既有命令保留，后续业务成品验收继续跳过12条金蝶命令。新增查询及编辑表单不改变查询阶段原111条命令的范围。图纸、SOP、样品及既有业务查询支持业务组，IE报价不支持业务组筛选；查询使用客户端分页，列表额外支持搜索。订单/原单使用 customer-code 精确原值，单据使用 customer/order 的明确ID，不能混用。已完成总表导出仅支持业务组和新输出路径。参数见各命令 --help，范围与字段说明见 [业务部说明](sales.md)、[订单/单据说明](orders.md) 、[工程说明](engineering.md) 、[PMC与采购说明](planning.md) 、[生产与交付说明](operations.md) 和 [财务说明](finance.md)。密码只在员工交互终端输入，`--json` 不会使登录变为无人值守。
