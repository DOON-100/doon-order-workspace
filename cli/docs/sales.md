# 业务部

## 销售开单草稿

`sales entry` 需要配套的中台服务。每次传入实际工作组 ID，服务器按本人会话及当前工作组和客户授权重新校验。页面快照可查看网页已上报的编辑和个人草稿箱，持久保存的同步草稿支持读取和修改。请勿直接访问浏览器存储。

网页关闭时，CLI 也能直接保存草稿。`fill-apply` 和 `edit-apply` 各提交一次整批操作，有修改时只增加一个版本。CLI 完成回读核验后直接返回，无需等待网页。服务端会主动通知同账号、同工作组打开的销售开单页，预览不发通知。正在输入、表单有未保存修改或打开另一张单时，网页会保留当前输入。遇到版本冲突请重新读取并核对。

以下示例中的工作组、草稿编号、版本和路径请换成实际值。机器调用先检查退出码和 `ok`，再读取 `data`。

### 查看填写进度

在另一个终端查询本人当前工作组的进度。每次命令只读取一次，不等待完成。

```powershell
doon sales entry progress --team TEAM_ID --json
```

- `inFlight` 返回近期批次状态。`filling` 表示填写中，`saving` 表示保存中，`failed` 表示该批失败，`unchanged` 表示没有修改。`processed` 和 `total` 按操作数统计，已处理数包含跳过项。`changed` 记录实际改变输入的操作数，`skipped` 记录受保护而保留的项数。
- `runs` 返回近期已保存的 `done` 批次，`totalChanges` 为本批变更数，可能包含联动修改。用 `runId` 区分批次，`id` 定位草稿。`version` 是提交前的版本。进度不含客户信息、改单内容和图片。
- 较早的服务只返回已保存批次，此时 `inFlightSupported` 为 `false`，`inFlight` 为空。没有进度接口的中台返回 `NOT_FOUND`。
- 完成时若没有本人授权范围内的网页订阅或近期进度查询，服务端不会缓存这条完成通知。即使保存成功，事后查询也可能为空。持久结果请核对提交回读的 `verified`，并用 `draft-list` 和 `draft-show` 查看已保存的草稿。

### 查询开单规则

CLI 0.51.0 起可在填表前读取当前工作组适用的开单规则。该命令只读，要求已登录且具有相应工作组的开单权限。

```powershell
doon sales entry rules --team TEAM_ID --json
doon sales entry rules --team TEAM_ID --output rules.json --json
```

直接读取时，`data` 保留服务器返回的完整规则。先核对 `teamId` 和 `schemaVersion`，再查 `header` 表头、`line` 明细、`note` 备注、`parts` 工艺列及 `partCells` 原文和改译通道。字段的 `writable` 表示能否录入，`requiredForApproval` 表示审核前是否必填。查重要求、批次上限和允许操作见 `lookup`、`limits` 和 `operations`。用 `--output` 会将完整规则写入新 JSON 文件，并在 `data.file` 返回路径、字节数和 SHA-256 摘要。已有文件不会被覆盖。实际提交时服务器仍会校验权限、版本和业务规则。

### 可选基础列与挂架镜片

`rules` 的 `optionalColumns.fields` 列出可选基础列。每列独立勾选，值为最多 256 个字符的文本。请保留原文、大小写和前导零，不作翻译。新单默认不勾选，旧版草稿未记录选项时沿用客款号。

| 列名 | 字段 | 填写说明 |
| --- | --- | --- |
| 客款名 | `modelName` | 客户提供的款式名称 |
| 客款号 | `model` | 复用原字段，仍按原有规则参与物料编码 |
| 客色号 | `customerColor` | 独立于必填的度昂色号 `color` |
| SKU | `sku` | 客户商品编码，不参与金蝶物料编码生成 |

`fill` 和 `edit` 的输入文件顶层可传 `optionalColumns`，同一字段最多出现一次。写入任一可选字段会自动启用该列，已有草稿不传配置时保留原选项。`fill` 合并所选列，保留原有表头。`edit` 可明确指定最终选择，取消列前须清空该列的值。需要同时清空并取消时，逐格提供准确的 `expected`，并核对完整预览。网页有未确认的表头冲突时，先完成网页调整再重新读取。

以下 `edit-preview` 输入仅选择客色号与 SKU，允许先开空列。若要取消全部选项，将 `optionalColumns` 改为 `[]`。新建草稿至少要选择一列或提供一项填写操作。

```json
{"id":"DRAFT_UUID","optionalColumns":["customerColor","sku"],"operations":[]}
```

以下 `fill-preview` 输入中，挂架行只启用 SKU，不带入镜片类型。镜片规则按行判断，混合订单也适用。

```json
{
  "id":"DRAFT_UUID",
  "customerId":"CUSTOMER_ID",
  "operations":[
    {"op":"set","sheet":"lines","rowId":"new:1","field":"material","value":"GJ-TI"},
    {"op":"set","sheet":"lines","rowId":"new:1","field":"sku","value":"000A-01"}
  ]
}
```

查看 `rules.line` 中 `lensType` 的 `optionalMaterials`。仅 `GJ`、`GJ-AC`、`GJ-TI`、`GJ-AC+TI` 四种基材允许不填镜片。无镜片时不发送 `lensType`、P38 或 P39 的赋值。P40、P58 单独填写。其他基材审核时仍须有镜片类型。仅 P38 或仅 P39 有有效内容时沿用原推断规则，`draft-show` 的 `computed.lensType` 为推断后的结果，`cell-get` 返回原值。修改基材后核对镜片与工艺原文，不自动清空已有数据。

### 查看网页和个人草稿箱

同一账号打开销售开单网页后，网页自动上报最新页面状态。CLI 0.50.0 起可按工作组读取本人各个标签页的只读快照。以下命令可查看当前表单、指定本机草稿或将完整快照写入本机新文件。

```text
doon sales entry page-state --team TEAM_ID --json
doon sales entry page-show PAGE_ID --team TEAM_ID --json
doon sales entry page-show PAGE_ID --team TEAM_ID --draft LOCAL_ID --limit 20 --offset 0 --json
doon sales entry page-show PAGE_ID --team TEAM_ID --draft LOCAL_ID --output form.json --json
```

- `page-state` 的 `data.pages` 每项对应一个标签页。按 `pageId`、`updatedAt`、`visible`、视图、弹窗及可选的 `focus` 核对目标。`current` 是当前表单摘要，可为空。`drafts` 是该页个人草稿箱摘要。取其中的 `id` 作为 `--draft`。多个标签页可能展示同一草稿。可用 `--output tabs.json` 另存所有摘要。
- `page-show` 默认读取该页当前表单。`data.record` 含表头 `order`、整单备注 `note`、工艺列和状态。`data.page.rows` 按原始行号列出每格内容，`pFields` 为工艺原文，`zhOverrides` 和 `enOverrides` 为人工改译。图片仅标记为 `[image]`。行号从 1 开始，空白预留行也会列出。按 `page.nextOffset` 翻页，`seq` 变化时重新读取，避免混用不同状态。
- 用 `--output` 一次读完整表时，不再传分页参数。文件内 `record.draft` 保留完整表头、明细、工艺译文和备注，译文键按从 0 开始的行下标与工艺代码组成。未建立行标识的表单不含 `record.rowIds`。
- `status` 可为 `empty` 空白、`local` 本机草稿、`editing` 编辑中、`saving` 同步中、`synced` 已同步、`conflict` 冲突、`error` 同步失败或 `approved` 已审核。页面序号 `seq` 仅标记快照先后。快照的本机编号、版本及行标识不可直接用于提交。
- 如果 `pages` 为空、标签页已关闭或读取失败，用 `draft-list` 查询已持久保存的同步草稿。未上报的网页内容无法读取。没有快照也不能据此认定浏览器内没有同单。

写入前请等同单的网页编辑完成同步，通过 `draft-find` 重新定位。已有草稿再用 `draft-show` 取得服务器版本和稳定行 ID。网页中有同一草稿或同一客户单号的未同步编辑时，服务端可拒绝提交并返回 `CONFLICT`。重新核对网页与同步草稿后再预览，保留人工已经填好的内容。

### 按客户和客户 PO 补填或新建

0.55.0 配套中台只要求提供客户档案 ID。用 `customers` 在授权工作组内按编号或名称搜索，结果先筛选后分页。请用查询结果中的 `id`，勿用客户名称代替。查找文件 `lookup.json` 可只写 `{"customerId":"CUSTOMER_ID"}`。有客户原 PO 时再加 `"customerPo":"SAMPLE-001"`，去首尾空白后最长 256 个字符，省略或空白均可。匹配时按服务器规则统一全半角与常见横线，忽略空白和大小写。销售开单各命令的 `--json` 都带 [下一步指引](agent-usage.md#销售开单)。

```powershell
doon sales entry customers --team TEAM_ID --search SAMPLE --json
doon sales entry draft-find --team TEAM_ID --input lookup.json --json
doon sales entry draft-find --team TEAM_ID --input lookup.json --po 2026-SAMPLE-001 --json
```

后两条查找命令选用一条。已知完整生产单号时，推荐把它放在输入文件顶层，例如 `{"customerId":"CUSTOMER_ID","po":"2026-SAMPLE-001"}`，避免单号进入终端历史。也可使用 `--po`，两种方式不能同时传。生产单号去首尾空白后须为 1 至 256 个字符，勿用自动预填号或前缀查重。只按生产单号匹配时，唯一匹配的明确手填完整号可定位草稿，预填建议号仅供核对。已有草稿会保留原先的客户 PO，即使它为空。

| 匹配结果 | 如何处理 |
| --- | --- |
| 未找到 | `target.id` 是服务器建议的新草稿 ID，`target.version` 为 0。查找和预览都不会保存草稿。先核实网页没有未同步的同一单。 |
| 唯一匹配且 `target` 有值 | 按 `target.id` 和 `target.version` 读取该草稿，逐行核对，已存在的行用稳定 `rowId` 补填。 |
| 两种单号都没提供，有同客户草稿 | `target` 为 null。`matches` 列出同一工作组、本人、同客户的候选。即使只有一份也需确认。继续填写用所选候选的 `id` 和 `version`，明确新建用 `newDraft.id` 和 `newDraft.version`（0）。 |
| 多份匹配或单号冲突 | `target` 为 null 时请经办人核对 `matches`。即使只有一条候选也不能自动选择、另建或提交。 |

填表文件 `fill.json` 使用同一客户、查找条件和选定的草稿 ID。下例是客户原 PO 留空的新建场景，`new:1` 表示第一条新增行。已有草稿也能追加明细，须先核实没有重复。CLI 不会从图纸号、色号或行号推断是否同一条明细。

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "customerId": "CUSTOMER_ID",
  "operations": [
    {"op":"set","sheet":"header","field":"orderType","value":"样板单"},
    {"op":"set","sheet":"lines","rowId":"new:1","field":"drawing","value":"SYN-001"},
    {"op":"set","sheet":"lines","rowId":"new:1","field":"quantity","value":"20"}
  ]
}
```

```powershell
doon sales entry fill-preview --team TEAM_ID --input fill.json --version 0 --json
doon sales entry fill-apply --team TEAM_ID --input fill.json --version 0 --preview-hash PREVIEW_HASH --request-id REQUEST_UUID --json
```

中台按网页相同的客户、年份、订单类型规则预填生产单号。预览和提交有预填时会返回 `suggestedPo`，不计入 `changed`。提交后 CLI 回读核对该值。已有人工固定号会保留。若仅返回前缀，审核前需补全，不要自行编造流水号。

若查找时提供了生产单号，请在 `fill.json` 的顶层传相同的 `po`，或在预览和提交两条命令中均使用相同的 `--po`。这个参数只参与查重。确需手填指定生产单号时，才在 `operations` 中明确设置表头 `po`。若没有单独提供查重条件，服务器仍会用操作中给出的完整生产单号复查。两处单号不一致时须重新核对并预览。

已有草稿把两处版本 0 换成实际正整数版本。新建返回 `mode=create`，补填返回 `mode=fill`。两者都只接受 `set`，不允许 `expected`、`clear` 或在操作中改写 `header.customerPo`。输入大小、分页和预览核对规则与下方批量编辑相同。检查跳过项、实际变更及问题，确认后使用原文件、版本、预览摘要和唯一操作 UUID。提交后检查 `verified`。发生冲突时重新查找并核对，禁止切换到另一份草稿自动重试。

### 读取已同步草稿

```powershell
doon sales teams list --json
doon sales entry draft-list --team TEAM_ID --json
doon sales entry draft-show DRAFT_ID --team TEAM_ID --limit 20 --offset 0 --json
doon sales entry draft-show DRAFT_ID --team TEAM_ID --output draft.json --json
doon sales entry cell-get DRAFT_ID --team TEAM_ID --path header.customerPo --json
doon sales entry cell-get DRAFT_ID --team TEAM_ID --row 1 --field P10 --channel zh --json
doon sales entry cell-get DRAFT_ID --team TEAM_ID --path note.images.1 --output note.png --json
doon sales entry empty-cells DRAFT_ID --team TEAM_ID --sheet lines --field quantity --json
doon sales entry changes DRAFT_ID --team TEAM_ID --since-version 2 --json
```

- `draft-show` 的 `record` 含表头、备注、列定义和版本，`page.rows` 按实际录入行列出 `rowId`、工艺原文、人工改译与计算结果。空白预留行也有稳定行 ID。不要把汇总的有效行数当作总行数。明细行号从 1 开始。按 `page.nextOffset` 继续读取，直到它为 null。版本变化后重新读取。
- `cell-get` 的路径可用 `header.customerPo`、`note.text`、`lines.行ID.drawing`、`lines.行ID.P10.zh`，或用 `--row-id` / `--row` 加 `--field`。工艺通道默认 `source`，`zh` 和 `en` 读取人工改译。计算字段 `sourceAmount`、`productionQty`、`lossQty` 只读，未知为 null。图片格显示 `[image]`，`lines.行ID.image` 或 `note.images.1` 可用 `--output` 下载，先校验版本和摘要。文件须为新路径。
- `draft-show` 和 `page-show` 的 `record.optionalColumns` 返回已选基础列，`record.choosing` 保存网页尚未确认的列选择。用 `cell-get --path optionalColumns.sku` 核对 SKU 是否勾选，用 `cell-get --row 1 --field sku` 核对第一行的 SKU 原文。
- `empty-cells` 只检查当前启用的列，可按 `--sheet header|lines|note`、`--field` 或工艺 `--channel` 缩小范围。镜片类型和可选基础列的空格标注 `requiredForApproval`。挂架未配镜片时跳过 P38 和 P39。指定改译通道时仅查有原文且尚无该人工改译的格子。`changes` 显示每格和每个可选表头在指定版本之后的最后变更及来源，版本下界不含自身。
- 查询或预览每页默认 20 条，最多 100 条。长行可能减少实际返回条数。校验问题默认显示前 20 项。完整草稿或完整预览使用 `--output 新文件.json`，不要同时指定分页参数。完整草稿位于文件的 `record`，`draft.lines` 与 `rowIds` 下标对应，改译键为从 0 开始的行下标加冒号和工艺代码。图片仍为占位符。

### 上传、替换和清空图片

CLI 0.52.0 起可用现有 `fill-preview`、`fill-apply`、`edit-preview`、`edit-apply` 操作图片。先用 `rules` 核对服务端的 `images` 规则。每张产品图归属一个明细行，整单备注最多 4 张图，按 `images.1` 到 `images.4` 连续追加。图片操作和文字操作可以混合在一批中。

以下示例给已有行和整单备注补图。新建草稿时，产品图与同一行文字共用 `new:1` 等行标识。使用补填命令时，输入文件顶层还须带 `customerId` 和查找时使用的单号条件。客户原 PO 可省略。

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "operations": [
    {"op":"set","sheet":"lines","rowId":"00000000-0000-4000-8000-000000000002","field":"image","file":"images/frame.png"},
    {"op":"set","sheet":"note","field":"images.1","file":"note.jpg"}
  ]
}
```

- `file` 相对于输入 JSON 所在目录，可用子目录。请选择扩展名与内容一致的 PNG 或 JPEG 普通文件，单张不超过 2 MiB。不能使用 URL、绝对路径、上级目录、符号链接、目录联接或硬链接。上传使用原图字节，不自动缩图或转码。图片格不能提供 `value` 或 `channel`。
- 默认补填会跳过已填图片。通过 `draft-show` 的 `record.imageHashes` 或 `cell-get` 的 `data.cell.sha256` 核对原图。下载可用 `cell-get --output`，请使用新文件名。页面快照只能查看有无图片。
- 替换时使用编辑命令，在对应的 `set` 操作中加 `expected`，值为原图的 64 位小写 SHA-256。清空时用 `clear` 和同一格的 `expected`，不传 `file`。删除备注图从最后一张开始倒序操作，避免其余图片换号。补填命令不能替换或清空。
- 预览中 `[image]` 代表有图。核对 `beforeSha256`、新图 `sha256` 和原图字节数 `bytes`，图片正文不写入预览文件。输入文件或照片有变化时须重新预览。提交后 `verified` 表示版本、草稿摘要和本批图片改动通过回读核验。

### 批量补填和修改

输入为 UTF-8 JSON，`id` 是草稿 UUID。每批 1 到 10000 项，输入文件及请求中的文字部分均不超过 8 MiB。含图片请求在图片编码后合计不超过 32 MiB。以下示例先补空白，再对已核对原值的两格执行修改和清空。

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "operations": [
    {"op":"set","sheet":"header","field":"customerPo","value":"SAMPLE-001"},
    {"op":"set","sheet":"lines","rowId":"00000000-0000-4000-8000-000000000002","field":"quantity","value":"120"},
    {"op":"set","sheet":"lines","rowId":"00000000-0000-4000-8000-000000000002","field":"color","expected":"C01","value":"C02"},
    {"op":"clear","sheet":"note","field":"text","expected":"样例备注"}
  ]
}
```

- `header` 可写 `po customerPo salesperson billDate deliveryDate urgent collection orderType styleCode transactionType customerGrade qualityGrade`，`note` 可写 `text`。明细 `lines` 必须使用稳定行 ID，可写 `drawing modelName model customerColor sku color material lensType quantity sourcePrice unit requestedDelivery urgent remark` 与 `P1` 至 `P67`。同批新增行用 `new:1`、`new:2` 等标识，属于同一新增行的格子复用同一标识，保存后重新读取稳定 ID。
- `urgent` 为布尔值，其他输入均为字符串，包括数量和单价。只有工艺字段接受 `channel`。已有人工改译的原文修改需同时核对相应改译。禁止一批多次操作同一格。默认 `set` 跳过已有内容，明确修改须使用精确的 `expected`。清空使用 `clear` 并提供原值，不传 `value`。原值不符或版本过期时整批拒绝。

```powershell
doon sales entry edit-preview --team TEAM_ID --input edits.json --version 2 --json
doon sales entry edit-preview --team TEAM_ID --input edits.json --version 2 --output preview.json --json
doon sales entry edit-apply --team TEAM_ID --input edits.json --version 2 --preview-hash PREVIEW_HASH --request-id REQUEST_UUID --json
```

预览不会改动草稿。`changed` 和 `skipped` 分别统计实际改动和保护跳过的格子，`page.rows` 合并展示，`index` 从 0 开始。完整预览文件分列 `changes` 和 `protected`。另请核对 `previousOptionalColumns` 与 `optionalColumns`。仅调整表头时 `changed` 为 0，`columnsChanged` 为 true，提交后仍会增加版本。

检查所有页和问题后，再用同一份输入、版本、`previewHash` 和唯一请求 UUID 提交。没有改动时无需提交。成功后 `verified` 表示 CLI 已回读并核对版本、摘要、列选择及变更的客户标识。冲突时重新查看并预览，结果不明时先核对原草稿和变更，切勿自动重试。CLI 不执行审核、归档、历史修订或单据导出。

## 批次 1 业务部查询

客户端 0.2.0，复用现有鉴权和业务 API，无新增服务器部署要求。实际可用性取决于服务器接口版本和员工权限。15 个命令均不写业务记录；导出只在本机创建文件。

```powershell
doon sales teams list --json
doon sales customers list --team TEAM_ID --search 客户名 --limit 20 --json
doon sales customers show CUSTOMER_ID --team TEAM_ID --json
doon sales projects list --customer CUSTOMER_ID --json
doon sales inquiries show INQUIRY_ID --json
doon sales quotes version QUOTE_ID 1 --json
doon sales quotes export-completed --team TEAM_ID --output C:\Private\completed-new.xlsx --json
```

示例 ID 须替换为实际编号。参数以 `doon sales <资源> <动作> --help` 为准。

| 资源 | 动作 | 现有接口 |
| --- | --- | --- |
| teams | list | business-team-data |
| customers | list / show / history | customer-workflow-data、customer-workflow-history；名称取自 business-team-data |
| projects | list / show / history | customer-project-data、customer-project-history |
| inquiries | list / show / history | process-data（固定 type=rfq）、process-history |
| quotes | list / show / history / version | customer-quotes、customer-quote-version |
| quotes | export-completed | customer-quote-completed-export |

上述查询命令支持 `--team <精确ID>`；不填时查询全部获授权范围。查询支持 `--customer <精确ID>`、`--limit 1..100`（默认20）、`--offset 0..1000000`（默认0）；list 额外支持 `--search`，按当前资源摘要字段搜索。客户 show/history 的编号是客户 ID；其余为对应记录 ID。没有 `--mine`，未把姓名或角色推测为归属。

分页为客户端筛选、分页，服务器仍按现有接口读取。返回 page.total、rows 和 nextOffset；详情每个子列表独立分页。scope 描述请求范围和权限来源。业务组筛选要求列表接口回显已应用的组范围；详情和历史先核对记录处于该列表，避免直接详情接口忽略组筛选。权限不足、协议不符或范围无法确认时报错。

客户资料省略银行与快递账号。项目历史只给操作摘要，不展开原始快照。报价只展示对客商业字段，省略内部成本、来源公式和原始历史快照；保留 null、0、范围及复核标记。历史报价改绑过客户时暂不展示，请到网页核查。任何省略均不代表网页中没有相应内容。服务端 canEdit 等是员工权限信息，不表示 CLI 已提供修改命令。

已完成报价总表导出使用已有纯读取接口，只支持 team 和必填 output；不支持客户、搜索或分页，导出所选组内全部获授权的已完成行。文件上限32 MiB，校验类型和 XLSX ZIP 签名后独占创建新文件；返回路径、字节数和 SHA-256。已有文件拒绝覆盖。未接入会生成服务器归档的模板导出接口。

除下述 W1 客户资料更新、排程、项目和询价创建、项目款色、轮次与沟通登记外，其他新增、修改、删除、提交、审批、发送等仍暂缓；附件下载、模板归档导出、完整客户资料导出及服务端分页也尚未开放。沿用 Cookie 的权限由服务器决定，固定接口白名单不能替代服务器权限隔离。

## 客户资料与跟进排程写入（W1）

使用本人账号登录，先用 `doon sales customers show <客户ID> --json` 查看该客户和当前 `profile.version` 或 `workflow.version`。工作流尚不存在时版本为 0；仅支持本人在服务器上的客户权限，不支持业务组参数，也不能用这些命令修改银行资料或快递账号。

`profile-update` 输入 UTF-8 JSON，例如 `{ "customerId": "客户ID", "patch": { "website": "https://example.test" } }`；只更新 patch 中指定的字段；本批输入的客户编号及字段值不接受首尾空格。`schedule-set` 输入例如 `{ "customerId": "客户ID", "next": "跟进样品", "nextDate": "2026-12-01" }`。

```text
doon sales customers profile-update --input <文件> --version <当前版本> --request-id <UUID> --json
doon sales customers schedule-set --input <文件> --version <当前版本> --request-id <UUID> --json
```

每次新操作使用新的 UUID，并保留原输入和 UUID；相同操作重试必须使用原 UUID 和完全相同内容。客户端不会自动重试，网络中断或回读失败先查询原结果；服务端仍会复核权限、版本和内容。修改后查询可能因权限收回或并发修改而无法验证，客户端不会宣称回读成功。除本页明确列出的操作外，其他客户、项目、询价写入仍在 W1 待办。

## 创建客户开发项目

`doon sales projects create --input <文件> --request-id <UUID> --json`；输入 UTF-8 JSON，例如 `{ "customerId": "客户ID", "title": "项目名称" }`。可选字段为 `code`、`description`、`teamId`、`salesMemberId`、`serviceMemberIds` 和 `dueDate`。只创建当前员工对该客户有写权限的项目，服务器会校验业务组与责任人。新建需要独立 UUID，重放使用完全相同的输入和 UUID；本批不支持项目修改或删除。

## 创建询价需求记录

`doon sales inquiries create --input <文件> --request-id <UUID> --json`；输入示例：`{ "customerId": "客户ID", "title": "询价事项", "details": { "requirement": "客户要求", "quantity": 0 } }`。可选顶层字段有 `orderId`、`teamId`、`notes`；`details` 支持 `gateReason`、`documentRef`、`requirement`、`targetDelivery`、`quantity`、`currency`、`quoteRef`。只新建询价流程跟踪记录，不能用于改写订单或报价；服务器校验客户、订单和业务组权限。未填写的内容不推断，数量 0 不代表未知。

## 项目款色与沟通

`doon sales projects item-add --input <文件> --request-id <UUID> --json` 新增款色。输入示例：`{ "projectId": "项目ID", "model": "款号", "quantity": 5 }`；可选 `customerModel`、`drawing`、`color`、`lens`、`material`、`requirements`。

`doon sales projects round-add --input <文件> --request-id <UUID> --json` 新增项目轮次。输入示例：`{ "projectId": "项目ID", "title": "开发轮次", "type": "development", "scope": [{ "itemId": "项目款色ID", "quantity": 5 }] }`。`type` 可为 `development`、`revision`、`sales_sample`、`preproduction`、`bulk`；修改轮次须提供 `parentRoundId` 和 `reason`。可选 `stage`、`requiredDrawingTypes`、`requireQuote`、`requiredSampleIds`、`sampleGateStage`、`sampleGateNote`、`dueDate`；服务器校验款色归属和业务条件。此命令只新增，不覆盖已有轮次。

`doon sales projects communication-add --input <文件> --request-id <UUID> --json` 追加沟通记录。输入示例：`{ "projectId": "项目ID", "occurredAt": "2026-10-20", "content": "沟通内容" }`；可选 `roundId`、`channel`、`contact`、`nextAction`、`ownerId`、`dueDate`、`visibility`、`attachmentIds`。如果填写 `nextAction`，服务器还会生成关联的项目任务；不填写时不会创建该任务。此命令只登记沟通，不对外发送。

上述三项均以新 UUID 和现有项目权限提交并回读；当前仅新增，不通过默认字段覆盖旧记录。

## 客户跟进

`doon sales followups list --json` 和 `doon sales followups show <ID> --json` 查询本人有权访问的跟进记录，不支持业务组筛选；列表的 `members` 提供服务器返回的人员 ID、姓名和角色，供选择负责人，权限仍由服务器校验。`doon sales followups create --input <文件> --request-id <UUID> --json` 新建跟进；输入示例：`{ "ownerId": "负责人ID", "customerId": "客户ID", "projectId": "项目ID", "title": "跟进事项" }`。客户和项目可省略；关联项目须属于所选客户。可选 `category`、`stars`、`status`、`followUpDate`、`notes`、`nextAction`、`checklist`，`category` 可取 `shipping`、`order`、`exhibition`、`engineering`、`other`，`stars` 为 0–3；`status` 可取 `pending`、`in_progress`、`waiting_customer`、`waiting_internal`、`completed`。每项检查包括 `id`、`text`、`checked`。服务器校验客户及负责人权限，此命令仅新增，不覆盖旧跟进。

## 项目待办

`doon sales projects task-create --input <文件> --request-id <UUID> --json` 创建待办，输入示例：`{ "projectId": "项目ID", "title": "待办事项", "ownerId": "跟进人ID", "serviceReviewerId": "客服审核人ID", "salesReviewerId": "业务审核人ID" }`。可选 `roundId`、`description`、`waitingFor`、`dueDate`。负责人和审核人须符合服务器的客户、小组及职责配置。

`doon sales projects task-submit --input <文件> --version <当前版本> --request-id <UUID> --json` 由指定跟进人提交，输入为 `projectId`、`id` 和 `result`。`doon sales projects task-review` 使用相同版本及请求标识参数，输入为 `projectId`、`id`、`stage`（`service` 或 `sales`）、`decision`（`approve` 或 `return`）及可选 `comment`；退回须填写意见。服务器执行原有两级审核，CLI 不增加确认。项目详情可查询待办版本、人员和权限标记。

`doon sales followups update --input <文件> --version <当前版本> --request-id <UUID> --json` 更新跟进。为避免旧接口默认值覆盖原资料，输入必须包含 `id`、`ownerId`、`customerId`、`projectId`、`title`、`category`、`stars`、`status`、`followUpDate`、`notes`、`nextAction` 和 `checklist`；先用 `show` 获取当前记录及版本，保留未修改字段，允许明确空字符串和空清单。服务器重新校验权限和版本。

`doon sales projects update --input <文件> --version <当前版本> --request-id <UUID> --json` 修改项目主表。先用 `sales projects show` 取得当前版本和字段；输入须完整提供 `id`、`customerId`、`title`、`code`、`description`、`teamId`、`salesMemberId`、`serviceMemberIds`、`serviceReviewerId`、`salesReviewerId`、`dueDate` 和 `status`，以防旧接口默认值覆盖。旧项目中缺少的审核人字段使用空字符串。服务器校验成员、客户、小组、项目状态与版本。

`doon sales inquiries update --input <文件> --version <当前版本> --request-id <UUID> --json` 更新询价。先查询当前记录；输入必须完整包含 `id`、`customerId`、`orderId`、`teamId`、`title`、`batch`、`ownerId`、`responsibleId`、`plannedDate`、`actualDate`、`status`、`inputBasis`、`inputVersion`、`outputEvidence`、`gateStatus`、`blocker`、`nextAction`、`nextOwnerId`、`nextDueDate`、`notes`，以及 `details` 的 `gateReason`、`documentRef`、`requirement`、`targetDelivery`、`quantity`、`currency`、`quoteRef`。未确认数量使用 `null`，明确零用 `0`；缺省的文字字段使用空字符串。服务器校验关联、权限、状态和版本。

`doon sales projects task-update --input <文件> --version <当前版本> --request-id <UUID> --json` 调整待办或将 `status` 设为 `cancelled` 取消。先查询项目详情，完整提供 `id`、`projectId`、`title`、`ownerId`、`roundId`、`description`、`serviceReviewerId`、`salesReviewerId`、`waitingFor`、`dueDate` 和 `status`；审核中调整或取消须提供 `changeReason`。取消时保留当前配置字段，服务器保留原记录和审核历史。

`doon sales customers create --input <文件> --json` 新建客户主档。输入示例：`{ "customer": "客户名称", "customerCode": "客户编号", "salesName": "本人姓名" }`，还可指定 `serviceName` 和 `notes`；服务器决定哪些角色可创建及可指派的责任人。该接口仅创建，客户名称已存在时拒绝覆盖。服务器没有请求标识幂等能力，因此结果不明时先查询客户，不要盲目重复提交。

`doon sales customers master <ID> --json` 查询可维护客户主档和版本；`doon sales customers master-update --input <文件> --version <版本> --json` 只更新指定主档字段。输入示例：`{ "id": "客户ID", "patch": { "notes": "客户备注" } }`；允许的字段为 `customer`、`customerCode`、`notes`。后台保留未指定字段、原责任和账号权限，并按原规则记录身份变化及审计。该功能需要服务器同步更新；当前仅覆盖管理员及本人负责的业务/客服，其他角色按服务器权限暂不开放。结果不明先查询当前记录，不自动重试。

`doon sales projects recycle --json` 查询有权管理的回收站项目；`doon sales projects trash --input <文件> --version <当前版本> --request-id <UUID> --json` 移入回收站，输入 `id` 和 `reason`；`doon sales projects restore` 使用同样参数，输入仅 `id`。服务器校验项目管理权限和未完成事项，回收不物理删除记录，恢复沿用原业务状态。

`doon sales customers followup-add --input <文件> --version <跟进状态版本> --request-id <UUID> --json` 登记客户沟通并更新跟进状态，与项目跟进记录不同。输入须包含 `customerId`、`at`、`channel`、`content`、`result`、`disposition`、`next`、`nextDate`、`evidence`；`channel` 支持邮件、孚盟（历史）、WhatsApp Business、个人微信、会议、电话、其他；`disposition` 为继续跟进或暂停跟进。暂停时下次日期填空字符串；状态版本从客户详情获取。仅登记事实，不发送消息；重复匹配的历史记录可能导致回读结果不明，须查询原记录。

`doon sales projects item-update` 与 `round-update` 使用 `--input <文件> --version <当前版本> --request-id <UUID>` 修改款色和轮次。为防止旧接口默认值覆盖，输入须包含当前全部可编辑字段：款色为 `id`、`projectId`、`model`、`quantity`、`customerModel`、`drawing`、`color`、`lens`、`material`、`requirements`；轮次为 `id`、`projectId`、`title`、`type`、`scope`、`parentRoundId`、`stage`、`requiredDrawingTypes`、`requireQuote`、`requiredSampleIds`、`sampleGateStage`、`sampleGateNote`、`dueDate`、`reason`、`status`。服务器保留已转单记录并拒绝不允许的修改。

`doon sales projects development-show <项目ID> --customer <客户ID> --json` 查询独立的项目开发资料与进展，尚无资料时版本为 0。`development-save --input <文件> --version <版本> --request-id <UUID>` 维护阶段，输入 `customerId`、`projectId`、`stage`、`next`、`notes`、`reason`；`development-log` 使用同样参数，输入 `customerId`、`projectId`、`stage`、`next`、`result`，追加进展并保留原备注。阶段为待核实、需求了解、可行性、报价、打样、样品反馈、商务确认、暂缓或关闭。

`doon sales projects document-show <项目ID> --customer <客户ID> --json` 查询项目资料文档及历史版本；没有文档时版本为 0。`doon sales projects document-save --input <文件> --version <版本> --request-id <UUID>` 保存新版本，JSON 包含 `customerId`、`projectId`、`content`、`reason`；服务器保留原文和历史版本。

## 客户和项目附件

`sales attachments list --customer <客户ID> [--project <项目ID>]` 查看附件；`download <附件ID>` 增加相同范围参数及 `--output <新文件>`，校验大小与 SHA-256 后新建文件，不覆盖现有文件。`upload --input <JSON> --file <原件> --request-id <UUID>` 上传，JSON 需提供 `customerId`、`title`、`fileVersion`，客户附件指定 `category`，项目附件指定 `projectId` 和 `folder`，可提供 `documentType`、`status`、`note`；原件限 20 MiB。`update --input <JSON> --version <版本> --request-id <UUID>` 可维护或归档，须提供 `id`、`customerId`、`projectId`、分类或目录、`documentType`、`title`、`fileVersion`、`status`、`note`、`reason`。实际目录、类型与权限以服务器校验为准。

## 客户交接与公海

`sales customers transfers --json` 查询授权范围的客户状态、客户版本、交接、公海申请、领取申请及销售人员。`sales customers transfer --action <动作> --input <JSON> --version <状态版本> --request-id <UUID>` 执行固定业务动作。动作支持 `primary`、`handoff`、`accept`、`cancel-handoff`、`pool-request`、`pool-approve`、`pool-reject`、`pool-withdraw`、`claim`、`claim-approve`；服务器执行现有本人接收与管理员审批规则。JSON 必含 `customerId`、`customerVersion`；主负责人和交接提供 `to`、`reason`；公海申请提供 `reason`（两年未下单或多轮跟进未成功）、`basis`；领取提供 `next`、`nextDate`、`reason`；处理现有申请提供 `id`、`requestVersion`、`note`。

`sales customer-tasks list [--customer <ID>]` 查询独立客户任务及可选负责人；`history <ID>` 查询历史；`save --input <JSON> --version <版本> --request-id <UUID>` 用于新增和修改，新增版本为0且不提供 `id`，修改提供 `id` 和当前版本。JSON 完整提供 `customerId`（无客户可为空）、`title`、`ownerId`、`due`、`status`、`result`、`notes`；状态可为待接手、进行中、受阻、完成、取消。服务器校验负责人及客户权限，完成须有结果。

`sales customers sensitive <客户ID> --json` 按服务器权限明确读取付款和快递账号资料及资料版本；`sensitive-update --input <JSON> --version <版本> --request-id <UUID>` 更新指定字段，JSON 为 `customerId` 和 `patch`，仅允许 `bankPaymentInfo`、`courierAccount`。银行资料维护继续限服务器允许的管理员/财务，其他人员不能借 CLI 扩权；输出只包含本次指定字段。

客户主档 `master` 和 `master-update` 还支持目录字段、责任成员及启停：`patch.directory` 可指定国家、等级、分类、重点标记、历史日期及默认付款条件；责任字段为 `salesName`、`serviceName`、`pmcName`、`salesMemberIds`、`serviceMemberIds`、`quoteMemberIds`，启停为 `active`。未指定字段保留。服务器仍限制管理员专属操作、PMC 名称/编号限制及业务/客服的本人客户范围；公海分类须用流转流程。责任数组的添加、替换及回退姓名匹配语义与服务器既有规则一致。


## 普通项目表单与项目原件

`doon sales projects entry-schema --type item|round|communication|task|attachment --json` 返回该类型允许字段。`entry-save --type <类型> --input <JSON> --request-id <UUID>` 新增普通记录；JSON至少提供projectId，其他字段与网站普通表单一致，可留空。修改时在JSON提供id并加`--version <当前版本>`，仅提交变化字段，服务器保留未提供资料。attachment只允许修改已上传原件的资料。普通保存不执行正式下单、寄样或对外发送；现有正式保存、任务提交/审核命令仍复用各自业务规则。

项目原件使用`projects file-upload --input <JSON> --file <原件>`，JSON字段为projectId、可选roundId、category、note。category为general或original-communication，后者仅项目级、roundId须为空，允许任意原件扩展名；上传上限50MiB，服务器按项目/轮次/分类/文件名/内容摘要/说明去重，未提供请求UUID语义。结果不明先查询`projects show <项目ID>`的attachments。`file-download <附件ID> --project <项目ID> --output <新文件>`校验大小和SHA-256后写入新文件，拒绝覆盖。原件与`sales attachments`客户工作流正式附件是网站原有的两种记录，关联沟通原件须使用项目原件ID。

## 跟进转项目和归档邮件

`doon sales followups action --type promote|classify --input <JSON> --version <当前版本> --request-id <UUID>`。promote输入id（跟进ID）、customerId、可选teamId、title、description、code；classify输入id（邮件档案ID）、followupIds数组，空数组表示移出归属。服务器继续检查跟进负责人、客户/组权限和邮件来源。`mailbox [邮件ID]`读取目录或指定正文；`history <跟进或邮件ID>`读取授权历史。以上不发送邮件。历史工作台批量导入属于W10。


## 客户报价写入（W2进行中）

`sales quotes schema`查询允许字段，`form <id>`读取有权编辑的字段，`save --input <JSON> [--version <当前版本>]`统一新增与修改。新增不提供id和已有版本；修改JSON提供id，只填写改变的顶层字段，CLI先读取授权当前记录并核对版本后合并保存。数组须提供完整替换内容和稳定行ID，不能把一行当成整个明细数组。服务器校验字段、金额、来源、角色、状态并保留隐藏内容；不提供没有服务端支持的请求UUID或自动重试。

`action --type confirm|revise|adopt-ie --input <JSON> --version <当前版本>`执行现有业务动作，字段见schema。confirm中的acknowledgeEnglish是网站原有最终英文核对字段；审批身份继续由服务器决定。采用IE必须显式传工程版本、款式对应和适用范围。结果不明先查询，不能假设未保存。附件、模板、已发送登记等命令见下文，整阶段验收状态以进度计划为准。


## 报价原件、图片、客户模板与成品（0.31.0）

`file-schema --type source|media|template|archive`给出JSON字段，`file-list <报价ID> --version <版本>`读取该版本的文件与成品摘要。上传统一使用`file-upload --type <类型> --input <JSON> --file <原件> [--version <版本>]`，本组文件上限10MiB，具体格式由服务器核验。

| 类型 | 输入字段 | 版本与权限 |
| --- | --- | --- |
| source | quoteId | 当前草稿版本；原件下载仍仅报价管理员，普通上传不等于获准读取内部原件 |
| media | quoteId、category、可选lineId/title/drawingNo | 明确报价版本；image/drawing关联产品行，sent_quote/evidence属于已确认整份版本，不填行ID |
| template | customerAccountId、brand、businessType、title | 仅报价管理员登记客户XLSX模板，此操作不提供报价版本 |
| archive | quoteId | 指定已确认且绑定模板的版本，实际对客XLSX须通过物料、价格、计价口径与版式核验 |

`templates --customer <客户ID>`读取授权模板。`file-action --action apply-template --input <JSON> --version <当前版本>`的JSON为quoteId、templateId，服务器生成待核对草稿，保留来源模板和原件；价格、单位及范围仍需按业务要求核对后保存。

`file-download <报价ID> --type source|media|output [--id <文件ID>] --version <版本> --output <新文件>`校验原件摘要并拒绝覆盖；source不填文件ID，沿用网站的当前原报价附件接口，不用当前文件冒充已变化的历史原件。`file-export <报价ID> --type template --version <已确认版本> --output <新.xlsx>`对有维护权限人员可能同时归档成品，命令按可能写入处理；中断或结果不明先查询该版本的file-list，不盲目重试。若本地输出失败，服务器可能已归档，错误附带报价ID/版本供核查。

`record-sent --input <JSON> --version <已确认版本> --request-id <UUID>`只登记已发生的发送事实，JSON包括quoteId、sentDate、recipient、channel（email/whatsapp/wechat/other）及可选mediaIds；不实际发送邮件或消息。来源版本、权限、日期和请求内容去重由服务器校验。

## 历史价格档案和发票价格规则

统一使用`sales prices`。`schema --type dataset|selection|source`返回输入结构和数据集字段；`list [--customer <ID>] --view sku|history`读取授权摘录，支持search/state/currency及客户端limit/offset分页；`export`使用同样筛选、可选team及新输出路径。历史摘录保留数量档、币种、单位、来源、待核查和价格冲突，不拿旧价猜补未知价格。

管理员使用`import --input <JSON>`，JSON为customerAccountId和dataset（schemaVersion、customer、files、products、prices等），CLI计算规范化摘要，服务器校验后以独立档案保存；相同内容复用，不覆盖原档案。只有此接口允许最大64MiB的JSON，其他普通JSON仍限1MiB。服务器去除私有本机路径，CLI不按数据集中的路径扫描或读取本地文件。

`archive <档案ID>`仅管理员核对摘要和来源目录，支持limit/offset。`source-upload --input <JSON> --file <原件>`的JSON为archiveId、fileId；文件不超过64MiB，必须与已登记来源摘要相同，不覆盖既有原件。`source-download <档案ID> <来源ID> --output <新文件>`继续限制报价管理员并校验摘要。

`selection-save --input <JSON> --version <当前版本>`由管理员维护发票价格规则；JSON包括customerAccountId、invoicePreference（rx/solar/highest/both/null）及可选configurationNotes（rx和solar文字）。CLI先读取当前版本和规则摘要，服务器再次核对；未提供说明则保留原说明，不伪造请求幂等或自动重试。
# 历史跟进和旧浏览器备份

`sales followups backup-schema`说明两种格式：`backup-export`导出当前可见字段快照；`backup-preview/backup-apply`只接受原 `eyewear-france-workbench-v1` 浏览器备份。两者不能混用。完整历史原件用 `source-files/source-download` 按已有权限单独获取；旧原件缺摘要时不猜补、不覆盖文件。

先用 `backup-preview --input --owner --source-key --output` 生成新计划，按明确负责人、来源和sourceId匹配当前记录。查看计划中的当前/恢复后状态、日期、备注和勾选结果，准备形如 `{"sourceIds":["明确的来源编号"]}` 的选集文件；不默认全选。执行使用 `backup-apply --input --plan --preview-hash --selection --report`，其中input必须仍是该原备份，preview-hash取预览返回值，report必须是新的私有执行日志路径。

程序只修改四类恢复字段，保留其他原字段、来源、邮件关系和未选记录；备份/计划/选集或来源版本变化会停止。逐条保存和回读，不是整批原子事务。失败或结果不明先查日志与当前记录，已完成部分保留，不自动重试或用旧库回滚。JSON失败中的operationReport给出日志路径及已完成/待核查计数，不含业务备注。计划、备份、导出和日志应放在个人私有目录，禁止加入公开仓库。
