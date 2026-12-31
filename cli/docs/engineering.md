# 工程查询与维护

以下查询命令最初在 0.4.0 接入；当时只提供查询。当前工程写入命令见后文“W4 工程需求、SOP、项目工程与签样”，画图跟进表新增与修改见“画图跟进表录入”。全部沿用员工登录身份及服务器权限。

| 命令组 | 动作 | 数据来源 |
| --- | --- | --- |
| engineering drawings | list / show / history | 画图需求、状态、审批信息及历史操作摘要 |
| engineering sops | list / show / history | SOP 与 MES 跟进任务及历史操作摘要 |
| engineering samples | list / show | 客户项目样品、样品范围和当前执行状态 |
| engineering ie-quotes | list / show / history / version | IE 报价、成本、审核状态及服务器授权的历史版本 |

```powershell
doon engineering drawings list --team TEAM_ID --customer CUSTOMER_ID --json
doon engineering drawings history DRAWING_ID --json
doon engineering sops show SOP_ID --json
doon engineering samples show SAMPLE_ID --project PROJECT_ID --json
doon engineering ie-quotes show IE_QUOTE_ID --customer CUSTOMER_ID --json
doon engineering ie-quotes version IE_QUOTE_ID 1 --json
```

以实际编号替换示例 ID。查询支持精确 `--customer`、客户端 `--limit` 和 `--offset`，列表支持 `--search`；样品支持精确 `--project`。图纸、SOP 和样品支持 `--team`，请求业务组时要求服务端回显已应用范围，历史先核对当前列表范围再由服务端重新授权。

IE 报价接口没有可靠的业务组筛选协议，本批不提供 `--team`；以服务器员工权限和可选精确客户 ID 为范围。IE 结果包含服务器授权查看的工程成本和计算依据，请按员工现有权限使用和保存。价格空值、零、未适用、需要核对事项、报价版本和审核状态保持原意，不由 CLI 推断审批结果。

图纸、SOP 历史只展示操作摘要，省略原始来源与历史快照；样品展示明确的款式 ID 和数量，省略付款与原始快照。IE 详细成本、材料、工序、外发与模具按服务器原结果展示；不将已发布工程报价等同于已确认客户报价。所有分页为客户端分页，详情子列表分别分页；服务端仍读取现有数据集合。

报价工作台的访问权限与网页一致。未授权账号不能通过来源编号、工作组参数或文件下载扩大访问范围。

## 报价工作台与旧表导入

从 0.57.0 开始，管理员可将一本旧版「产品物料清单及报价明细」工作簿导入报价台账。文件为 .xlsx，最大 12 MB。单本只支持一个客户，客户编码须唯一匹配授权范围内的有效客户。预览不写业务记录。

```powershell
doon engineering ie-quotes legacy-preview --file ".\旧报价.xlsx" --json
doon engineering ie-quotes legacy-apply --file ".\旧报价.xlsx" --preview-key <previewKey> --sheets 3,5 --confirm --json
doon engineering ie-quotes desk-list --search <款号> --limit 20 --offset 0 --json
doon engineering ie-quotes desk-show <来源编号> --json
doon engineering ie-quotes desk-review <来源编号> --json
doon engineering ie-quotes legacy-download <来源编号> --output ".\报价原件.xlsx" --json
```

六条命令均支持 `--team <工作组编号>`。示例中的页签序号取自预览的 `sheetIndex`，按原工作簿从 1 开始。核对预览中的 `warnings`，仅选择 `ready` 的明细。预览凭据、原件、客户或授权变化后须重新预览。导入后回读台账，已有报价不会被覆盖。结果未确认时先查台账和重新预览，不自动重试。

同一款色的页签可能只差一个空格。默认预览将同名页标为冲突。只有 `distinguishable` 为 `true` 且确认这些页代表不同报价时，才用 `--split-duplicates` 重新预览。工作台会给配色加上原页码，例如 `01（第2页）`，原件不变。相同明细和已有报价不会重复导入。

```powershell
doon engineering ie-quotes legacy-preview --file ".\旧报价.xlsx" --split-duplicates --json
doon engineering ie-quotes legacy-apply --file ".\旧报价.xlsx" --preview-key <重新预览的previewKey> --sheets 2,3 --split-duplicates --confirm --json
```

先核对新的配色、页码和价格，再确认导入。两步的 `--split-duplicates` 必须一致。取消区分时去掉该选项重新预览。若命令帮助中没有此选项，请使用网页的「按页码区分同名页」。

使用 `desk-list` 中的来源编号查询明细及当前版本审批情况。修改、继续询价和提交审批在网页工作台完成。仅有报价配置和填报权限的管理员可导入和下载整本原件。原件包含未勾选页签，下载会核对摘要并拒绝覆盖已有文件。工作台保留原表已保存的数值，按现有规则独立核价，缺少的单价和单位须复核。


## 维护已有工程报价

手工新建报价请从「工程部 → 报价工作台」进入独立网页 `/ie-quotes?tab=desk`。以下工程单命令维护已有工程报价和已从业务需求开始的草稿。`save` 不接受无单据 ID 的整单导入，也不接受 `--version 0` 新建。附件必须关联已授权的报价及版本。

材料行的 `materialCode` 是可选的配件编码，按文本填写，最长 240 个字符。只改备注时提交 `id` 和 `notes`，省略 `lines` 即可保留原编码、价格来源和目录版本。若要替换 `lines`，先用 `form` 读取整单，保留未修改的材料行及其取价依据。旧报价中没有编码的材料行可继续留空。

`doon engineering ie-quotes schema` 提供字段和动作说明，`form <id>` 读取已有单据。用 `save --input <JSON> --version <当前版本>` 修改时，JSON 中提供 `id` 和改变的顶层字段。未提供的字段沿用当前表单，数组按完整内容替换。材料、工艺、外协、一次性费用及人工价格调整使用网站原有字段。服务器负责核算、原因和来源签名校验。

`action --type submit|review|revise --input <JSON> --version <当前版本>`复用既有动作；review需id、decision（approve/return）、reason，其他需id。填报人与审核人分离、补充资料及修订规则保持有效。无客户端重复确认、无虚假请求幂等或自动重试。目录、物料名称、附件、模板及交接命令见下文；W2整阶段验收记录以进度计划为准。


## 工程报价参考资料与业务交接（0.31.0）

`reference-schema/list/save --type catalog|preset|tooling`分别管理基价目录、工艺预设、稳定模具登记。保存新增用版本0，修改在JSON提供id并用当前版本，未提供顶层字段保留、数组完整替换。工程人员可用list的`--include-inactive`回读停用目录和预设；普通读取不会因此扩大范围。模具实际收费仍限服务器绑定的复核人员并须凭证，已收费记录不能直接撤销。

`names-schema`给出名称资料结构，`names-import --input <JSON> --version <当前版本> --request-id <UUID>`由管理员迁入独立名称资料。JSON的catalog包括sourceFilename、sourceSha256、entries；每行保留id、code、name、可选nameEn、sourceSheet、sourceRow。`names --search <文字> --limit <1-100> --offset <0-2000>`使用服务器分页。引用已保存报价的名称时保留catalogId、catalogVersion、entryId；改名须按网站规则清除旧引用。

`form <报价ID> --version <已发布版本>`返回有权查看的完整字段和handoffCandidates。`handoff --action push --input <JSON> --version <已发布报价版本>`的JSON是id（报价ID）、recipientMemberIds。服务器只允许下推最新已复核版本，收件人须已有该客户报价责任，并排除工程填报、复核和最终审批人员。`handoffs [交接ID] [--quote <报价ID>]`读取目录或详情；`handoff --action accept`的JSON只有id（交接ID），版本指交接记录版本，且必须由指定收件人本人操作。该交接不发送邮件。

## 工程文件与模板

`file-schema --type drawing|template`给出上传字段；`file-list <报价ID> --version <版本>`读取该版本的附件摘要、图纸匹配状态和模板状态。`file-upload --type drawing --input <JSON> --file <原件> --version <当前版本>`的JSON是quoteId、lineId、可选replaceAttachmentId；不超过12MiB，格式和内容由服务器核验。上传或替换都生成新版本，原件保留。

`file-action --action remove|bind --input <JSON> --version <当前版本>`使用id（报价ID）、lineId、attachmentId；bind还需网站原有的acknowledgeDrawingRevision=true业务字段。remove只移除当前引用，bind恢复或重绑同款式原件，均保留历史。`file-download <报价ID> --type drawing --id <附件ID> --version <版本> --output <新文件>`按大小和SHA-256校验并拒绝覆盖。

`file-upload --type template`仅管理员使用，JSON包括quoteId、sheetBindings（sheetName与lineId逐款对应）以及网站既有的acknowledgeRemoveUnmapped=true字段。原Excel私有保留，打印副本移除未映射表；CLI不新增确认提示，也不自动补业务字段。`file-export <报价ID> --type draft|released --version <版本> --output <新.xlsx>`由服务器按模板、当前权限和数据完整性导出，未发布草稿保持其原有标记，不会冒充已复核版本。

远端2026-10-27物料清单更新已兼容：`ie-quotes names --kind raw|part`分别查询原始名称与物料名称，保留`sourceName/nameUsage`及目录版本供表单引用；CLI显式分页，网站未指定分页时继续返回完整清单。表单已同步`materialPricingMode=checklist`及`nameUsage=part-v1`字段，空材料价格、独立复核及管理人员填报规则以最新服务器为准，不由CLI自行计算。


## W4 工程需求、SOP、项目工程与签样

0.33.0新增24条命令。使用schema查询字段，form取得当前授权版本，再以UTF-8 JSON提交指定字段。权限、人员责任、版本、技术和财务门禁仍由原服务器校验；CLI没有额外确认提示，也不自动重试结果不明的写入。当前金蝶相关操作暂缓、后续单独安排。

### 工程画图需求

```powershell
doon engineering drawings schema --type save --json
doon engineering drawings references --json
doon engineering drawings save --input request.json --version 0 --request-id <uuid> --json
doon engineering drawings form <id> --json
doon engineering drawings save --input patch.json --version 2 --json
doon engineering drawings action --type review --input review.json --version 3 --json
doon engineering drawings events <id> --json
```

新增需求使用操作标识；修改提供id及当前版本，只提交变化字段，不接收虚假的去重参数。未知数量null与0分别保留。画图成员及审图成员从references查询，不凭姓名猜测身份。业务成员能修改的需求字段和工程执行字段由服务器分别约束；修改已批准的关键依据会撤回原批准及交接状态，重新送审。

`action --type review|event-review|detail-add`分别复用审图、核对现有变更事件、追加需求明细。审图文件含id/approval(通过或退回)/note；事件核对含eventId/recordId/decision(accepted或rejected)/note；明细含recordId/modelNo/requirement/note。版本均指工程需求版本。采纳事件只登记取舍，不擅自替换业务字段；events查询变更候选和当前明细，不接入或发送真实邮箱。

管理员`import --input history.json`按drawing-import契约追加历史原表证据（8MiB上限）；保留文件名、工作表、SHA-256、来源行号、原始列及待核对状态。重复来源跳过，同来源冲突拒绝，不以新文件覆盖旧记录。

### 画图跟进表录入

CLI 的新增记录与网页“画图跟进表”使用同一套接口和记录，无需再导入 Excel。需要同时使用支持本次表格接口的服务器；客户端源码更新或本地检查通过不代表正式服务器已经发布。

网页每行客户编号旁提供删除按钮，确认框展示日期、类型、需求者、款号和备注，并记录删除原因。仅真实登录账号 `dengkai`（邓铠）和 `zhengzw`（郑伟忠）可以删除表内所有记录，包括已审批、已完成、已交接及已关联 SOP、邮件事件或需求明细的记录。其他账号（包括管理员、工程人员和记录创建者）没有删除权限；账号停用或身份绑定不一致时也不允许删除。删除后从当前表和看板移除，原内容、来源、历史及关联 SOP、附件继续保留，关联 SOP 仍按原权限可访问；旧版本不能覆盖新修改，同一次删除重试不重复留痕。此入口需要更新网页及服务端，当前 CLI 尚无独立删除命令。

**新增一行是 `save --version 0`。** JSON 加 `tableEntry: true` 后，可以只填写一项，其余字段以后再补；仅工程维护人员可新增未绑定客户的行，其他员工仍受客户范围限制。完全空白的行被拒绝，明确填写的数量 `0` 会保存。

例如把以下合成示例替换为实际内容，存为 UTF-8 的 `new-drawing.json`：

```json
{
  "tableEntry": true,
  "customerCode": "SYN-001",
  "drawingType": "新款画图",
  "requestedDate": "2026-11-01",
  "requester": "dengkai",
  "newCount": 2,
  "drawingNotes": "画图需求说明"
}
```

```powershell
doon engineering drawings references --json
$requestId = [guid]::NewGuid().ToString()
doon engineering drawings save --input .\new-drawing.json --version 0 --request-id $requestId --json
doon engineering drawings list --search SYN-001 --json
```

保存成功会回读新记录并返回 `record.id` 和 `record.version`，网页刷新后即可看到。同一次新增保持相同请求标识和相同内容，重复提交返回同一条记录；下一次独立新增使用新标识。出现结果不明时先查询，不自动重新生成标识重试。

`references.requesters` 是系统内有效、正确绑定的内部登录账号名，排除停用和外部账号。CLI 填写 `requester` 必须使用该账号名，不能填写姓名、邮箱、成员 ID 或自定义文字。服务端对新增或变更后的非空需求者进行实时校验，无效值返回 HTTP 400（CLI 为 `REQUEST_REJECTED`），不保存本次修改；账号目录不可用时返回 HTTP 503。表格草稿可以暂不填需求者；仅修改其他字段时保留历史需求者原值，历史导入也保留原件中的人员文字。

`requestersAvailable=false` 表示旧服务器尚未提供该目录，不能用成员姓名冒充账号名。`drawingTypes` 包含六种原表选项及现有数据类型，`assignees` 是当前三名画图人员；历史人员原值保持不变。以上校验需要连接已更新的服务器，更新 CLI 本身不会发布服务端。

`schema --type save` 的 `tableColumns` 给出全部13列的字段对应关系。字段为 `customerCode`、`drawingType`、`requestedDate`、`newCount`、`revisionCount`、`requester`、`modelNo`、`drawingNotes`、`assignee`、`deadline`、`completedDate`，状态符号使用 `sheetStatus`，审批使用下述独立动作。日期填 `YYYY-MM-DD`；数量空白为 `null`，零为 `0`；文字和日期可用空字符串表示清空。

截止日期按需求发出时间的次日起计算：新款画图7个工作日，其他类型3个工作日，周一至周六计入。新建记录默认自动计算，需求日期为空时留空；自动模式仅在需求日期或画图类型改变时重算。手动修改或清空截止日期后保留人工值。未标注计算模式的既有记录保留原日期。审批、邮件收取或拒绝、追加明细和无关字段保存均不重算截止日期。

修改时先 `form <id>` 取得当前版本，然后提交只包含 `id` 和待改字段的 JSON，例如：

```json
{"id":"<记录ID>","modelNo":"SYN-MODEL","assignee":"邓铠","deadline":"2026-11-05","sheetStatus":"❗❗"}
```

```powershell
doon engineering drawings form <记录ID> --json
doon engineering drawings save --input .\patch.json --version <当前版本> --json
```

修改时省略 `tableEntry` 和 `--request-id`；未提供的字段保留原值，旧版本不能覆盖新版本。`sheetStatus` 只能是 `⌛️` 或 `❗❗`；`displayStatus` 是只读显示值，包含 `✅已完成`。内部流程 `status` 与表格状态符号不同，不要互相替代。

“老郑审批确认”使用 `action --type approval-toggle`，JSON 为 `{"id":"<记录ID>","checked":true}`；取消勾选用 `false`，可同时指定 `sheetStatus`。只允许真实登录账号 `dengkai` 或 `zhengzw` 执行，其他管理员也不能通过姓名或输入字段冒充。完成日期、款号、画图人员、当前版本及记录范围仍须通过服务器校验。

```powershell
doon engineering drawings schema --type approval-toggle --json
doon engineering drawings action --type approval-toggle --input .\approval.json --version <当前版本> --json
```

维护验证：先在仓库 `test-output/` 下构建隔离的当前原生服务，将 `DOON_BUILD_DIR` 设为该目录的绝对路径，再在 `cli/` 执行 `npm run test:drawings`。测试使用临时数据目录、随机端口和合成账号，不读取正式库；Windows 上包含实际 CLI 进程、加密会话及网页接口回读。

### SOP与实际MES凭证

```powershell
doon engineering sops schema --type create --json
doon engineering sops action --type create --input task.json --request-id <uuid> --json
doon engineering sops action --type target --input target.json --version 1 --json
doon engineering sops file-upload --type sop --input owner.json --file sop.pdf --json
doon engineering sops files <id> --json
doon engineering sops action --type prepare --input prepared.json --version 2 --json
doon engineering sops file-download <id> <fileId> --output sop-copy.pdf --json
```

SOP共用`action --type create|change|target|prepare|mes-upload|confirm|cancel`。create/change文件含drawingRecordId、modelNo、targetVersion、requirement，使用操作标识且不提供旧版本；后续动作使用id和当前version，不冒充请求UUID去重。schema给出各动作完整字段。

附件文件资料为`{"id":"<sopId>"}`；类型sop或mes_evidence，非空且不超过10MiB的PDF/PNG/JPEG。上传只保存独立不可变原件，不递增任务版本，不表示已经准备SOP或上传MES；files同时列出实际上传事实和凭证，下载核对大小与SHA-256，不覆盖已有本地文件。

prepare绑定fileId/preparedVersion与当前目标版本。mes-upload仅登记已经发生的上传事实：uploadedVersion/uploadedAt/mesReference或mesUrl/actualUploader/proofFileId及note，不向MES发出请求；MES凭证不能是SOP原文件，位置链接不得包含访问密钥。confirm由另一名有审图权限的成员确认或退回，上传登记人不能自行确认。已确认版本保留，新改图产生后续义务，不改旧原件与旧确认。

### 项目图纸版本、客户确认、样办和正式交接

统一使用`engineering projects schema/form/references/save --type`，不另造同类表单命令：

| type | 操作及关键绑定 |
| --- | --- |
| drawing | 在projectId/roundId下登记客户/2d/3d/artwork/packing图纸版本，明确itemIds、图号、revision和已上传attachmentIds；新版本用previousId，3d配套pairedDrawingId，不覆盖旧版 |
| confirmation | 登记对应drawingId和款色范围的客户approved/conditional/rejected决定、日期、联系人、证据及条件 |
| quote-link | 关联本客户已确认报价的精确quoteId/quoteVersion/lineIds，记录客户接受证据 |
| sample-release | 从当前轮次下达样办，明确scope、drawingIds、quoteLinkId(需要时)、ownerId、requiredDate；--version为轮次版本 |
| sample-update | 按当前样办版本修改指定status/plannedDate/note；未指定字段保留，不能跳过接单、制作和品质核对 |
| sample-promise | 登记核对后的对客回复日期及依据，与内部计划分别保存 |
| sample-dispatch | 登记本次真实寄样数量、承运、单号、收件信息及日期；不得超出未寄数量，不代为发货或发送消息 |
| dispatch-receive | 按寄样记录当前版本补签收日期 |
| sample-feedback | 逐款记录客户approved/conditional/revise/rejected结果和证据；返工取舍不会自动套用为下一版 |
| drawing-withdraw | 按图纸当前版本撤回并说明原因，保留原件、原版及已下达快照 |
| bulk-link | 按当前轮次及每条正式订单版本关联大货，不创建或覆盖原订单数量、身份及历史 |

先用`references <projectId>`查询授权项目的款色、轮次、剩余范围、图纸、确认、样办、订单和人员；分页参数分别应用于各子目录。`form <id> --type <type>`读取相应记录，内部样办执行人只能取得服务器已授予其的样办范围；不返回付款快照、存储键或未指定的资料。原件复用已有`sales projects file-upload/file-download`。

schema明确versionField和requestIdRequired。需要UUID的新增/交接才提供`--request-id`；状态修改使用当前版本。sample-release/bulk-link的--version是轮次版本，其余需版本的动作是目标记录版本。图纸确认、报价接受、付款条件及原订单正式状态仍须满足原接口门禁，不能用CLI跳过。

### 独立签样及工程变更/冻结依据表单

`engineering records schema/list/form/history/save --type sample|engineering-change`复用流程工作台，支持明确的team/customer/order范围。新增version 0、修改当前版本，均提供操作标识；顶层字段增量保存，details按键合并，未指定字段及未知数量保留，历史版本不可变。

sample包含样品版本、数量、结果及签样凭证；engineering-change包含原版本、新版本、原因、影响范围及审批引用。完成必须有实际日期、执行/最终负责人、结果证据和关口依据。“已完成”只完成本条流程登记，不自动锁定数据库、改写正式图纸、批准生产或替代其他版本的审核；正式版本仍由图纸/SOP/项目交接接口管理。

订单台账图号更正复用`sales orders drawing-correct --input correction.json --version <number>`，文件含id/drawing/reason；仅原有管理员/PMC权限可用，保留旧图号身份、原单主键、原件与历史，不合并订单。
