# 中台工作区接口逐项清单

由 `node scripts/audit-api-inventory.mjs` 静态生成，请勿手改。原生认证、更新和调度接口见[部门分组清单](department-tools.md)。

按 HTTP 方法 + action 去重，共 **651 项**，其中 GET 238、POST 413。所有 action 的路径前缀为 `/api/workspace/`。

“动作索引”仅帮助检索，不是 CRUD 授权声明；保存可能仅更新或兼有新增，取消/退回/退货不是物理删除。GET 不自动证明零副作用。权限说明为模块入口摘要，完整判定仍需沿处理器及其调用的规则函数核对。页面引用仅证明存在字符串引用，不证明请求方法、页面可见性或执行成功。

## 模块索引

| 模块 | GET | POST | 总计 |
| --- | ---: | ---: | ---: |
| [订单总表、导入、附件与成员](#module-1) | 17 | 26 | 43 |
| [订单工序、外发收货与原表](#module-2) | 3 | 8 | 11 |
| [客户主档、工厂订单与金蝶模板](#module-3) | 8 | 9 | 17 |
| [销售颜色字段库](#module-4) | 1 | 1 | 2 |
| [销售原单明细与导出](#module-5) | 2 | 1 | 3 |
| [供应商与外协](#module-6) | 6 | 6 | 12 |
| [损耗](#module-7) | 1 | 1 | 2 |
| [采购跟单](#module-8) | 4 | 5 | 9 |
| [PMC 核单](#module-9) | 1 | 3 | 4 |
| [成品供应商协作](#module-10) | 2 | 16 | 18 |
| [金蝶待核对](#module-11) | 2 | 2 | 4 |
| [金蝶采购仅新增同步](#module-12) | 2 | 1 | 3 |
| [金蝶采购只读查询](#module-13) | 2 | 0 | 2 |
| [部门流程记录](#module-14) | 2 | 1 | 3 |
| [采购变更人工确认](#module-15) | 2 | 3 | 5 |
| [流程变更人工确认](#module-16) | 2 | 3 | 5 |
| [计划与产能](#module-17) | 2 | 6 | 8 |
| [工程画图](#module-18) | 2 | 9 | 11 |
| [图号更正](#module-19) | 0 | 1 | 1 |
| [工程 SOP](#module-20) | 3 | 8 | 11 |
| [客服业务](#module-21) | 3 | 4 | 7 |
| [销售开单](#module-22) | 11 | 12 | 23 |
| [客户报价](#module-23) | 8 | 7 | 15 |
| [客户报价授权配置](#module-24) | 0 | 1 | 1 |
| [报价模板](#module-25) | 4 | 3 | 7 |
| [历史价格原件](#module-26) | 4 | 3 | 7 |
| [客户档案与跟进](#module-27) | 3 | 3 | 6 |
| [客户文件与轻量项目](#module-28) | 4 | 5 | 9 |
| [客户待办](#module-29) | 2 | 1 | 3 |
| [客户公海与交接](#module-30) | 1 | 10 | 11 |
| [客户项目、样办与回收站](#module-31) | 3 | 25 | 28 |
| [项目跨部门协作](#module-32) | 1 | 5 | 6 |
| [项目跟进与历史邮件](#module-33) | 3 | 4 | 7 |
| [项目财务](#module-34) | 3 | 21 | 24 |
| [应收工作台与授权](#module-35) | 4 | 2 | 6 |
| [发票原件与对账](#module-36) | 3 | 5 | 8 |
| [应收客户模板](#module-37) | 1 | 3 | 4 |
| [应收总表](#module-38) | 2 | 3 | 5 |
| [正式财务单据](#module-39) | 0 | 3 | 3 |
| [付款条件](#module-40) | 2 | 4 | 6 |
| [业务交接与单据](#module-41) | 5 | 6 | 11 |
| [交接定金与例外](#module-42) | 0 | 2 | 2 |
| [交接服务配置](#module-43) | 0 | 1 | 1 |
| [生产审核规则与采纳](#module-44) | 0 | 2 | 2 |
| [沟通渠道、规则文档与通知](#module-45) | 7 | 7 | 14 |
| [财务协作任务](#module-46) | 3 | 6 | 9 |
| [离职交接](#module-47) | 2 | 4 | 6 |
| [人工沟通草稿](#module-48) | 2 | 4 | 6 |
| [固定数据工具](#module-49) | 3 | 2 | 5 |
| [固定报价费用工具](#module-50) | 1 | 2 | 3 |
| [板料 BOM 与目录](#module-51) | 1 | 2 | 3 |
| [板料资料与原件](#module-52) | 3 | 2 | 5 |
| [后台成员与配置管理](#module-53) | 1 | 1 | 2 |
| [应收 CLI 查询与登记预览](#module-54) | 2 | 1 | 3 |
| [应收字段选项与原表目录](#module-55) | 2 | 2 | 4 |
| [应收历史工作簿](#module-56) | 2 | 1 | 3 |
| [应收台账与核对](#module-57) | 2 | 3 | 5 |
| [订单 PI 与审批](#module-58) | 3 | 7 | 10 |
| [订单 PI 收款认领与分配](#module-59) | 4 | 8 | 12 |
| [订单 PI 附件与银行凭证](#module-60) | 1 | 2 | 3 |
| [历史订单 PI 维护](#module-61) | 0 | 1 | 1 |
| [订单 PI 待办](#module-62) | 0 | 1 | 1 |
| [PI 对账单](#module-63) | 3 | 5 | 8 |
| [业务跟进与文件](#module-64) | 3 | 1 | 4 |
| [收款分配与代收](#module-65) | 2 | 7 | 9 |
| [收款匹配与复核](#module-66) | 1 | 2 | 3 |
| [通讯账号与邮箱历史](#module-67) | 4 | 0 | 4 |
| [IE 材料名称库](#module-68) | 1 | 1 | 2 |
| [IE 报价与核价规则](#module-69) | 3 | 9 | 12 |
| [IE 报价附件](#module-70) | 1 | 3 | 4 |
| [IE 供应商价格导入](#module-71) | 2 | 2 | 4 |
| [IE 报价工作簿](#module-72) | 4 | 1 | 5 |
| [IE 报价交接](#module-73) | 2 | 2 | 4 |
| [IE 报价通知](#module-74) | 2 | 1 | 3 |
| [成员通知邮箱](#module-75) | 1 | 2 | 3 |
| [IE 供应商依据](#module-76) | 2 | 1 | 3 |
| [金蝶销售订单](#module-77) | 4 | 8 | 12 |
| [金蝶供应商来源目录](#module-78) | 2 | 1 | 3 |
| [金蝶供应商连接检查](#module-79) | 1 | 0 | 1 |
| [MES 报工看板](#module-80) | 1 | 0 | 1 |
| [金属外发与结算](#module-81) | 1 | 32 | 33 |
| [外发资料目录](#module-82) | 2 | 5 | 7 |
| [外发原工作簿](#module-83) | 3 | 2 | 5 |
| [收款凭证收件箱](#module-84) | 2 | 1 | 3 |
| [生产报工与更正](#module-85) | 2 | 1 | 3 |
| [询报价需求](#module-86) | 3 | 5 | 8 |
| [收款台账](#module-87) | 1 | 3 | 4 |
| [供应商档案导入](#module-88) | 2 | 2 | 4 |
| [工作台任务与责任分配](#module-89) | 3 | 4 | 7 |
| [IE 工序设置](#module-90) | 1 | 1 | 2 |
| [IE 供应商目录](#module-91) | 1 | 0 | 1 |
| [IE 报价资料管理与交接](#module-92) | 1 | 1 | 2 |
| [IE 报价工作台文件](#module-93) | 1 | 1 | 2 |
| [IE 报价审批与输出核对](#module-94) | 1 | 2 | 3 |
| [IE 通用用料表](#module-95) | 1 | 1 | 2 |
| [SRM 询价与报价](#module-96) | 4 | 5 | 9 |

<a id="module-1"></a>

## 订单总表、导入、附件与成员

权限入口：actor、canRead、allowedFields、requireAdmin/requirePMC；原生 member 新增另有限制。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `attachment` | 新增/登记/上传 | [POST:598](../../app/api/workspace/%5Baction%5D/route.ts#L598) | [app/ar-file-preview.tsx:313](../../app/ar-file-preview.tsx#L313) |
| GET | `backup` | 查询/历史/能力 | [workspaceGet:369](../../app/api/workspace/%5Baction%5D/route.ts#L369) | [app/support-panels.tsx:105](../../app/support-panels.tsx#L105) |
| GET | `business-team-data` | 查询/历史/能力 | [workspaceRead:475](../../app/api/workspace/%5Baction%5D/route.ts#L475) | [app/workspace-read-queue.ts:19](../../app/workspace-read-queue.ts#L19) |
| POST | `comment` | 新增/登记/上传 | [POST:631](../../app/api/workspace/%5Baction%5D/route.ts#L631) | [app/customer-project-panel.tsx:214](../../app/customer-project-panel.tsx#L214) |
| POST | `commit-import` | 解析/预览/导入（不能假定无副作用） | [POST:619](../../app/api/workspace/%5Baction%5D/route.ts#L619) | [app/import-panel.tsx:28](../../app/import-panel.tsx#L28) |
| POST | `correction` | 修改/关联/指派 | [POST:662](../../app/api/workspace/%5Baction%5D/route.ts#L662) | [app/purchase-panel.tsx:47](../../app/purchase-panel.tsx#L47) |
| POST | `customer-directory-page` | 专用业务动作 | [POST:532](../../app/api/workspace/%5Baction%5D/route.ts#L532) | [app/customer-directory-start.ts:18](../../app/customer-directory-start.ts#L18) |
| GET | `customer-srm-history` | 查询/历史/能力 | [GET:378](../../app/api/workspace/%5Baction%5D/route.ts#L378) | [app/customer-srm-history-panel.tsx:37](../../app/customer-srm-history-panel.tsx#L37) |
| GET | `data` | 查询/历史/能力 | [workspaceGet:321](../../app/api/workspace/%5Baction%5D/route.ts#L321) | [app/customer-dossier-panel.tsx:110](../../app/customer-dossier-panel.tsx#L110) |
| GET | `delivery-dashboard-export` | 读取/文件/导出 | [GET:390](../../app/api/workspace/%5Baction%5D/route.ts#L390) | [app/delivery-dashboard-panel.tsx:92](../../app/delivery-dashboard-panel.tsx#L92) |
| GET | `drawing-todos` | 查询/历史/能力 | [GET:408](../../app/api/workspace/%5Baction%5D/route.ts#L408) | [app/engineering-data-query.ts:12](../../app/engineering-data-query.ts#L12) |
| POST | `edit-order` | 修改/关联/指派 | [POST:620](../../app/api/workspace/%5Baction%5D/route.ts#L620) | [app/detail-panel.tsx:23](../../app/detail-panel.tsx#L23) |
| POST | `enroll` | 专用业务动作 | [POST:547](../../app/api/workspace/%5Baction%5D/route.ts#L547) | [app/assignment-panel.tsx:16](../../app/assignment-panel.tsx#L16) |
| POST | `export` | 专用业务动作 | [POST:597](../../app/api/workspace/%5Baction%5D/route.ts#L597) | [app/kingdee-sales-panel.tsx:73](../../app/kingdee-sales-panel.tsx#L73) |
| GET | `file` | 读取/文件/导出 | [workspaceGet:359](../../app/api/workspace/%5Baction%5D/route.ts#L359) | [app/ar-field-catalog-panel.tsx:16](../../app/ar-field-catalog-panel.tsx#L16) |
| GET | `ie-production-bom` | 查询/历史/能力 | [GET:398](../../app/api/workspace/%5Baction%5D/route.ts#L398) | [app/ie-desk-production.tsx:100](../../app/ie-desk-production.tsx#L100) |
| POST | `ie-production-bom-save` | 保存（具体新增/修改见实现） | [POST:508](../../app/api/workspace/%5Baction%5D/route.ts#L508) | [app/business-team-client.ts:27](../../app/business-team-client.ts#L27) |
| GET | `ie-quote-legacy-download` | 查询/历史/能力 | [GET:402](../../app/api/workspace/%5Baction%5D/route.ts#L402) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ie-quote-library` | 查询/历史/能力 | [GET:394](../../app/api/workspace/%5Baction%5D/route.ts#L394) | [app/ie-desk-dialog.tsx:169](../../app/ie-desk-dialog.tsx#L169) |
| POST | `ie-quote-preview` | 解析/预览/导入（不能假定无副作用） | [POST:523](../../app/api/workspace/%5Baction%5D/route.ts#L523) | [app/use-ie-quote-preview.ts:24](../../app/use-ie-quote-preview.ts#L24) |
| POST | `ie-quote-price-import` | 解析/预览/导入（不能假定无副作用） | [POST:492](../../app/api/workspace/%5Baction%5D/route.ts#L492) | [app/business-team-client.ts:27](../../app/business-team-client.ts#L27) |
| POST | `ie-quote-price-lookup` | 专用业务动作 | [POST:492](../../app/api/workspace/%5Baction%5D/route.ts#L492) | [app/ie-supplier-price-picker.tsx:66](../../app/ie-supplier-price-picker.tsx#L66) |
| POST | `ie-quote-source-import` | 解析/预览/导入（不能假定无副作用） | [POST:503](../../app/api/workspace/%5Baction%5D/route.ts#L503) | [app/business-team-client.ts:27](../../app/business-team-client.ts#L27) |
| POST | `ie-quote-source-import-preview` | 解析/预览/导入（不能假定无副作用） | [POST:503](../../app/api/workspace/%5Baction%5D/route.ts#L503) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ie-quote-source-preview` | 解析/预览/导入（不能假定无副作用） | [POST:518](../../app/api/workspace/%5Baction%5D/route.ts#L518) | [app/ie-quote-source-panel.tsx:181](../../app/ie-quote-source-panel.tsx#L181) |
| POST | `ie-quote-source-save` | 保存（具体新增/修改见实现） | [POST:513](../../app/api/workspace/%5Baction%5D/route.ts#L513) | [app/business-team-client.ts:27](../../app/business-team-client.ts#L27) |
| GET | `ie-quote-sources` | 查询/历史/能力 | [GET:402](../../app/api/workspace/%5Baction%5D/route.ts#L402) | [app/ie-desk-dialog.tsx:67](../../app/ie-desk-dialog.tsx#L67) |
| POST | `inspect` | 解析/预览/导入（不能假定无副作用） | [POST:598](../../app/api/workspace/%5Baction%5D/route.ts#L598) | [app/fixed-data-tools-panel.tsx:22](../../app/fixed-data-tools-panel.tsx#L22) |
| GET | `job` | 查询/历史/能力 | [workspaceGet:358](../../app/api/workspace/%5Baction%5D/route.ts#L358) | [app/import-panel.tsx:29](../../app/import-panel.tsx#L29) |
| POST | `match` | 修改/关联/指派 | [POST:657](../../app/api/workspace/%5Baction%5D/route.ts#L657) | [app/ar-order-pi-payments-panel.tsx:140](../../app/ar-order-pi-payments-panel.tsx#L140) |
| POST | `member` | 保存（具体新增/修改见实现） | [POST:638](../../app/api/workspace/%5Baction%5D/route.ts#L638) | [app/support-panels.tsx:104](../../app/support-panels.tsx#L104) |
| POST | `mes-admin-query` | 专用业务动作 | [POST:544](../../app/api/workspace/%5Baction%5D/route.ts#L544) | [app/mes-admin-panel.tsx:315](../../app/mes-admin-panel.tsx#L315) |
| POST | `mes-dashboard-refresh` | 专用业务动作 | [POST:543](../../app/api/workspace/%5Baction%5D/route.ts#L543) | [app/mes-dashboard-panel.tsx:822](../../app/mes-dashboard-panel.tsx#L822) |
| GET | `order-detail` | 查询/历史/能力 | [GET:411](../../app/api/workspace/%5Baction%5D/route.ts#L411) | [app/drawing-correction-panel.tsx:25](../../app/drawing-correction-panel.tsx#L25) |
| GET | `order-history` | 查询/历史/能力 | [GET:415](../../app/api/workspace/%5Baction%5D/route.ts#L415) | [app/detail-panel.tsx:44](../../app/detail-panel.tsx#L44) |
| POST | `pack` | 专用业务动作 | [POST:596](../../app/api/workspace/%5Baction%5D/route.ts#L596) | [app/ie-desk-pages.tsx:200](../../app/ie-desk-pages.tsx#L200) |
| GET | `pmc-accessories-data` | 查询/历史/能力 | [workspaceRead:452](../../app/api/workspace/%5Baction%5D/route.ts#L452) | [app/pmc-accessories-panel.tsx:115](../../app/pmc-accessories-panel.tsx#L115) |
| POST | `pmc-accessory-followup` | 新增/登记/上传 | [POST:542](../../app/api/workspace/%5Baction%5D/route.ts#L542) | [app/pmc-accessories-panel.tsx:45](../../app/pmc-accessories-panel.tsx#L45) |
| POST | `preview` | 解析/预览/导入（不能假定无副作用） | [POST:598](../../app/api/workspace/%5Baction%5D/route.ts#L598) | [app/ie-desk-dialog.tsx:296](../../app/ie-desk-dialog.tsx#L296) |
| GET | `read-version` | 查询/历史/能力 | [GET:387](../../app/api/workspace/%5Baction%5D/route.ts#L387) | [app/workspace-read-queue.ts:107](../../app/workspace-read-queue.ts#L107) |
| POST | `review` | 专用业务动作 | [POST:666](../../app/api/workspace/%5Baction%5D/route.ts#L666) | [app/customer-quote-panel.tsx:234](../../app/customer-quote-panel.tsx#L234) |
| POST | `task` | 专用业务动作 | [POST:635](../../app/api/workspace/%5Baction%5D/route.ts#L635) | [app/customer-project-entry-forms.ts:30](../../app/customer-project-entry-forms.ts#L30) |
| GET | `template` | 读取/文件/导出 | [workspaceGet:365](../../app/api/workspace/%5Baction%5D/route.ts#L365) | [app/excel-clipboard.ts:58](../../app/excel-clipboard.ts#L58) |

<a id="module-2"></a>

## 订单工序、外发收货与原表

权限入口：canRead、departmentColumns、mayReceive、canCreateOutsource、PMC 范围及生产闸门。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ledger-assign` | 修改/关联/指派 | [operationPost:95](../../lib/operations.ts#L95) | [app/assignment-panel.tsx:15](../../app/assignment-panel.tsx#L15) |
| POST | `ledger-commit` | 解析/预览/导入（不能假定无副作用） | [operationPost:71](../../lib/operations.ts#L71) | [app/ledger-panels.tsx:29](../../app/ledger-panels.tsx#L29) |
| POST | `ledger-edit` | 修改/关联/指派 | [operationPost:80](../../lib/operations.ts#L80) | [app/ledger-panels.tsx:111](../../app/ledger-panels.tsx#L111) |
| GET | `ledger-export` | 读取/文件/导出 | [operationGet:42](../../lib/operations.ts#L42) | [app/ledger-panels.tsx:24](../../app/ledger-panels.tsx#L24) |
| GET | `ledger-file` | 读取/文件/导出 | [operationGet:37](../../lib/operations.ts#L37) | [app/ledger-panels.tsx:32](../../app/ledger-panels.tsx#L32) |
| POST | `ledger-lifecycle` | 取消/回收/归档/恢复等状态动作 | [operationPost:84](../../lib/operations.ts#L84) | [app/ledger-panels.tsx:112](../../app/ledger-panels.tsx#L112) |
| POST | `ledger-preview` | 解析/预览/导入（不能假定无副作用） | [operationPost:60](../../lib/operations.ts#L60) | [app/ledger-panels.tsx:28](../../app/ledger-panels.tsx#L28) |
| GET | `metric-export` | 读取/文件/导出 | [operationGet:31](../../lib/operations.ts#L31) | [app/metric-details.tsx:41](../../app/metric-details.tsx#L41) |
| POST | `outsource-create` | 新增/登记/上传 | [operationPost:101](../../lib/operations.ts#L101) | [app/receiving-panel.tsx:29](../../app/receiving-panel.tsx#L29) |
| POST | `receipt-confirm` | 专用业务动作 | [operationPost:120](../../lib/operations.ts#L120) | [app/receiving-panel.tsx:31](../../app/receiving-panel.tsx#L31) |
| POST | `receipt-photo` | 新增/登记/上传 | [operationPost:113](../../lib/operations.ts#L113) | [app/receiving-panel.tsx:30](../../app/receiving-panel.tsx#L30) |

<a id="module-3"></a>

## 客户主档、工厂订单与金蝶模板

权限入口：客户主档能力、客户责任、roles、订单/工厂范围和模板权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `customer-import` | 解析/预览/导入（不能假定无副作用） | [collaborationPost:156](../../lib/collaboration-api.ts#L156) | [app/customer-directory-panel.tsx:143](../../app/customer-directory-panel.tsx#L143) |
| GET | `customer-master-capabilities` | 查询/历史/能力 | [collaborationGet:74](../../lib/collaboration-api.ts#L74) | [app/customer-directory-panel.tsx:69](../../app/customer-directory-panel.tsx#L69) |
| GET | `customer-master-data` | 查询/历史/能力 | [collaborationGet:68](../../lib/collaboration-api.ts#L68) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-master-patch` | 专用业务动作 | [collaborationPost:101](../../lib/collaboration-api.ts#L101) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-save` | 保存（具体新增/修改见实现） | [collaborationPost:180](../../lib/collaboration-api.ts#L180) | [app/customer-directory-editor.tsx:65](../../app/customer-directory-editor.tsx#L65) |
| GET | `customer-template` | 读取/文件/导出 | [collaborationGet:87](../../lib/collaboration-api.ts#L87) | [app/customer-directory-panel.tsx:275](../../app/customer-directory-panel.tsx#L275) |
| GET | `factory-order-export` | 读取/文件/导出 | [collaborationGet:94](../../lib/collaboration-api.ts#L94) | [app/factory-order-panel.tsx:51](../../app/factory-order-panel.tsx#L51) |
| POST | `factory-order-save` | 保存（具体新增/修改见实现） | [collaborationPost:203](../../lib/collaboration-api.ts#L203) | [app/factory-order-panel.tsx:41](../../app/factory-order-panel.tsx#L41) |
| POST | `factory-order-table-commit` | 解析/预览/导入（不能假定无副作用） | [collaborationPost:147](../../lib/collaboration-api.ts#L147) | [app/factory-order-panel.tsx:47](../../app/factory-order-panel.tsx#L47) |
| GET | `factory-order-table-export` | 读取/文件/导出 | [collaborationGet:75](../../lib/collaboration-api.ts#L75) | [app/factory-order-panel.tsx:48](../../app/factory-order-panel.tsx#L48) |
| POST | `factory-order-table-preview` | 解析/预览/导入（不能假定无副作用） | [collaborationPost:127](../../lib/collaboration-api.ts#L127) | [app/factory-order-panel.tsx:28](../../app/factory-order-panel.tsx#L28) |
| POST | `factory-order-template` | 专用业务动作 | [collaborationPost:121](../../lib/collaboration-api.ts#L121) | [app/factory-order-panel.tsx:28](../../app/factory-order-panel.tsx#L28) |
| GET | `factory-order-templates` | 读取/文件/导出 | [collaborationGet:85](../../lib/collaboration-api.ts#L85) | [app/factory-order-panel.tsx:27](../../app/factory-order-panel.tsx#L27) |
| GET | `factory-orders` | 查询/历史/能力 | [collaborationGet:86](../../lib/collaboration-api.ts#L86) | [app/business-process-panel.tsx:16](../../app/business-process-panel.tsx#L16) |
| GET | `kingdee-export` | 读取/文件/导出 | [collaborationGet:88](../../lib/collaboration-api.ts#L88) | [app/customer-directory-panel.tsx:285](../../app/customer-directory-panel.tsx#L285) |
| POST | `kingdee-template` | 专用业务动作 | [collaborationPost:177](../../lib/collaboration-api.ts#L177) | [app/customer-directory-panel.tsx:143](../../app/customer-directory-panel.tsx#L143) |
| POST | `workflow` | 专用业务动作 | [collaborationPost:236](../../lib/collaboration-api.ts#L236) | [app/collaboration-panel.tsx:42](../../app/collaboration-panel.tsx#L42) |

<a id="module-4"></a>

## 销售颜色字段库

权限入口：在职内部成员读取标准标题；客户规则按既有客户/订单及业务组范围；配置仅管理员、版本与幂等校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `sales-color-fields-data` | 查询/历史/能力 | [salesColorFieldsGet:33](../../lib/sales-color-fields-api.ts#L33) | [app/sales-color-fields-panel.tsx:42](../../app/sales-color-fields-panel.tsx#L42) |
| POST | `sales-color-fields-save` | 保存（具体新增/修改见实现） | [salesColorFieldsPost:42](../../lib/sales-color-fields-api.ts#L42) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-5"></a>

## 销售原单明细与导出

权限入口：在职内部管理员或唯一客户业务/客服责任；当前业务组范围；导出重新校验；导入仅管理员。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `sales-order-sources-data` | 查询/历史/能力 | [salesOrderSourcesGet:25](../../lib/sales-order-sources-api.ts#L25) | [app/sales-order-sources-panel.tsx:121](../../app/sales-order-sources-panel.tsx#L121) |
| GET | `sales-order-sources-export` | 读取/文件/导出 | [salesOrderSourcesGet:25](../../lib/sales-order-sources-api.ts#L25) | [app/sales-order-sources-panel.tsx:169](../../app/sales-order-sources-panel.tsx#L169) |
| POST | `sales-order-sources-import` | 解析/预览/导入（不能假定无副作用） | [salesOrderSourcesPost:45](../../lib/sales-order-sources-api.ts#L45) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-6"></a>

## 供应商与外协

权限入口：managesSuppliers、canSeeSupplierPrice、订单/工序权限及审批责任。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `outsource-approve` | 专用业务动作 | [supplierPost:40](../../lib/supplier-api.ts#L40) | [app/supplier-panel.tsx:78](../../app/supplier-panel.tsx#L78) |
| POST | `outsource-cancel` | 取消/回收/归档/恢复等状态动作 | [supplierPost:40](../../lib/supplier-api.ts#L40) | [app/supplier-panel.tsx:60](../../app/supplier-panel.tsx#L60) |
| POST | `outsource-update` | 修改/关联/指派 | [supplierPost:40](../../lib/supplier-api.ts#L40) | [app/supplier-panel.tsx:58](../../app/supplier-panel.tsx#L58) |
| GET | `supplier-export` | 读取/文件/导出 | [supplierGet:30](../../lib/supplier-api.ts#L30) | [app/supplier-panel.tsx:77](../../app/supplier-panel.tsx#L77) |
| GET | `supplier-quote-export` | 读取/文件/导出 | [supplierGet:27](../../lib/supplier-api.ts#L27) | [app/supplier-quote-panel.tsx:22](../../app/supplier-quote-panel.tsx#L22) |
| GET | `supplier-quote-file` | 读取/文件/导出 | [supplierGet:24](../../lib/supplier-api.ts#L24) | [app/supplier-quote-panel.tsx:19](../../app/supplier-quote-panel.tsx#L19) |
| POST | `supplier-quote-file` | 专用业务动作 | [supplierPost:40](../../lib/supplier-api.ts#L40) | [app/supplier-quote-panel.tsx:19](../../app/supplier-quote-panel.tsx#L19) |
| GET | `supplier-quote-files` | 读取/文件/导出 | [supplierGet:18](../../lib/supplier-api.ts#L18) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `supplier-quote-save` | 保存（具体新增/修改见实现） | [supplierPost:40](../../lib/supplier-api.ts#L40) | [app/supplier-quote-panel.tsx:20](../../app/supplier-quote-panel.tsx#L20) |
| GET | `supplier-quote-template` | 读取/文件/导出 | [supplierGet:19](../../lib/supplier-api.ts#L19) | [app/supplier-quote-panel.tsx:22](../../app/supplier-quote-panel.tsx#L22) |
| POST | `supplier-save` | 保存（具体新增/修改见实现） | [supplierPost:40](../../lib/supplier-api.ts#L40) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| GET | `supplier-write-contract` | 查询/历史/能力 | [supplierGet:17](../../lib/supplier-api.ts#L17) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-7"></a>

## 损耗

权限入口：订单可见性、部门损耗确认权限及来源版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `loss-export` | 读取/文件/导出 | [lossGet:39](../../lib/loss-api.ts#L39) | [app/loss-panel.tsx:68](../../app/loss-panel.tsx#L68) |
| POST | `loss-record` | 专用业务动作 | [lossPost:14](../../lib/loss-api.ts#L14) | [app/loss-panel.tsx:31](../../app/loss-panel.tsx#L31) |

<a id="module-8"></a>

## 采购跟单

权限入口：visiblePurchases；维护 manage/broad；来源、数量、归档条件校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `purchase-archive` | 取消/回收/归档/恢复等状态动作 | [post:25](../../lib/purchase-api.ts#L25) | [app/purchase-panel.tsx:68](../../app/purchase-panel.tsx#L68) |
| POST | `purchase-commit` | 解析/预览/导入（不能假定无副作用） | [post:42](../../lib/purchase-api.ts#L42) | [app/purchase-panel.tsx:66](../../app/purchase-panel.tsx#L66) |
| GET | `purchase-data` | 查询/历史/能力 | [purchaseGet:17](../../lib/purchase-api.ts#L17) | [app/purchase-panel.tsx:20](../../app/purchase-panel.tsx#L20) |
| GET | `purchase-export` | 读取/文件/导出 | [purchaseGet:19](../../lib/purchase-api.ts#L19) | [app/purchase-panel.tsx:50](../../app/purchase-panel.tsx#L50) |
| GET | `purchase-held` | 查询/历史/能力 | [purchaseGet:20](../../lib/purchase-api.ts#L20) | [app/purchase-panel.tsx:66](../../app/purchase-panel.tsx#L66) |
| GET | `purchase-history` | 查询/历史/能力 | [purchaseGet:18](../../lib/purchase-api.ts#L18) | [app/purchase-panel.tsx:46](../../app/purchase-panel.tsx#L46) |
| POST | `purchase-preview` | 解析/预览/导入（不能假定无副作用） | [post:27](../../lib/purchase-api.ts#L27) | [app/purchase-panel.tsx:66](../../app/purchase-panel.tsx#L66) |
| POST | `purchase-receipt` | 专用业务动作 | [post:25](../../lib/purchase-api.ts#L25) | [app/purchase-panel.tsx:48](../../app/purchase-panel.tsx#L48) |
| POST | `purchase-save` | 保存（具体新增/修改见实现） | [post:25](../../lib/purchase-api.ts#L25) | [app/purchase-panel.tsx:43](../../app/purchase-panel.tsx#L43) |

<a id="module-9"></a>

## PMC 核单

权限入口：access、订单/生产范围；核对轮次与版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `pmc-data` | 查询/历史/能力 | [pmcGet:14](../../lib/pmc-api.ts#L14) | [app/pmc-panel.tsx:46](../../app/pmc-panel.tsx#L46) |
| POST | `pmc-review` | 专用业务动作 | [pmcPost:21](../../lib/pmc-api.ts#L21) | [app/pmc-panel.tsx:138](../../app/pmc-panel.tsx#L138) |
| POST | `pmc-round` | 专用业务动作 | [pmcPost:21](../../lib/pmc-api.ts#L21) | [app/pmc-panel.tsx:189](../../app/pmc-panel.tsx#L189) |
| POST | `pmc-save` | 保存（具体新增/修改见实现） | [pmcPost:21](../../lib/pmc-api.ts#L21) | [app/pmc-panel.tsx:115](../../app/pmc-panel.tsx#L115) |

<a id="module-10"></a>

## 成品供应商协作

权限入口：authenticated、employee、供应商身份及任务分配；阶段分别校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `finished-supplier-accept` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-attachment` | 新增/登记/上传 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-baseline-confirm` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-baseline-stage` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-close` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `finished-supplier-data` | 查询/历史/能力 | [finishedSupplierGet:63](../../lib/finished-supplier-api.ts#L63) | [app/finished-supplier-panel.tsx:57](../../app/finished-supplier-panel.tsx#L57) |
| POST | `finished-supplier-exception` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `finished-supplier-file` | 读取/文件/导出 | [finishedSupplierGet:63](../../lib/finished-supplier-api.ts#L63) | [app/finished-supplier-panel.tsx:140](../../app/finished-supplier-panel.tsx#L140) |
| POST | `finished-supplier-order-confirm` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-progress` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-promise` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-qc` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-receive` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-return` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-rework-confirm` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-shipment` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-stock` | 专用业务动作 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `finished-supplier-task-create` | 新增/登记/上传 | [finishedSupplierPost:72](../../lib/finished-supplier-api.ts#L72) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-11"></a>

## 金蝶待核对

权限入口：读取范围与维护角色；原表下载和导入权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `kingdee-pending-commit` | 解析/预览/导入（不能假定无副作用） | [kingdeePendingPost:39](../../lib/kingdee-pending-api.ts#L39) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `kingdee-pending-data` | 查询/历史/能力 | [kingdeePendingGet:14](../../lib/kingdee-pending-api.ts#L14) | [app/kingdee-pending-dashboard-panel.tsx:111](../../app/kingdee-pending-dashboard-panel.tsx#L111) |
| GET | `kingdee-pending-file` | 读取/文件/导出 | [kingdeePendingGet:14](../../lib/kingdee-pending-api.ts#L14) | [app/kingdee-pending-panel.tsx:106](../../app/kingdee-pending-panel.tsx#L106) |
| POST | `kingdee-pending-preview` | 解析/预览/导入（不能假定无副作用） | [kingdeePendingPost:39](../../lib/kingdee-pending-api.ts#L39) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-12"></a>

## 金蝶采购仅新增同步

权限入口：有效PMC/管理员、全表范围；金蝶只读，每批最多30条中台新增、去重及回执。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `kingdee-sync-ready` | 查询/历史/能力 | [kingdeeSyncGet:27](../../lib/kingdee-sync-api.ts#L27) | [app/kingdee-sync-button.tsx:15](../../app/kingdee-sync-button.tsx#L15) |
| GET | `kingdee-sync-result` | 查询/历史/能力 | [kingdeeSyncGet:31](../../lib/kingdee-sync-api.ts#L31) | [app/kingdee-sync-button.tsx:22](../../app/kingdee-sync-button.tsx#L22) |
| POST | `kingdee-sync-run` | 专用业务动作 | [kingdeeSyncPost:40](../../lib/kingdee-sync-api.ts#L40) | [app/kingdee-sync-button.tsx:25](../../app/kingdee-sync-button.tsx#L25) |

<a id="module-13"></a>

## 金蝶采购只读查询

权限入口：有效PMC/管理员、全表范围；只读外部API查询，零业务写入。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `kingdee-readonly-query` | 查询/历史/能力 | [kingdeeReadonlyGet:68](../../lib/kingdee-readonly-api.ts#L68) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `kingdee-readonly-status` | 查询/历史/能力 | [kingdeeReadonlyGet:68](../../lib/kingdee-readonly-api.ts#L68) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-14"></a>

## 部门流程记录

权限入口：requestTeam、canWriteProcessKind、canEditProcessRecord；客户/订单关联。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `process-data` | 查询/历史/能力 | [processWorkspaceGet:44](../../lib/process-workspace-api.ts#L44) | [app/process-workspace-panel.tsx:65](../../app/process-workspace-panel.tsx#L65) |
| GET | `process-history` | 查询/历史/能力 | [processWorkspaceGet:44](../../lib/process-workspace-api.ts#L44) | [app/process-workspace-panel.tsx:69](../../app/process-workspace-panel.tsx#L69) |
| POST | `process-save` | 保存（具体新增/修改见实现） | [processWorkspacePost:96](../../lib/process-workspace-api.ts#L96) | [app/process-workspace-panel.tsx:105](../../app/process-workspace-panel.tsx#L105) |

<a id="module-15"></a>

## 采购变更人工确认

权限入口：本人权限、完整载荷、版本、来源与数量效果绑定；五种动作复用原采购执行规则。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `purchase-change` | 查询/历史/能力 | [purchaseChangeGet:46](../../lib/purchase-change-api.ts#L46) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `purchase-change-cancel` | 取消/回收/归档/恢复等状态动作 | [purchaseChangePost:47](../../lib/purchase-change-api.ts#L47) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `purchase-change-confirm` | 专用业务动作 | [purchaseChangePost:47](../../lib/purchase-change-api.ts#L47) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `purchase-change-contract` | 查询/历史/能力 | [purchaseChangeGet:46](../../lib/purchase-change-api.ts#L46) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `purchase-change-preview` | 解析/预览/导入（不能假定无副作用） | [purchaseChangePost:47](../../lib/purchase-change-api.ts#L47) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-16"></a>

## 流程变更人工确认

权限入口：本人身份、同源、完整预览摘要、来源/规则版本及有效期；复用原流程保存校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `process-change` | 查询/历史/能力 | [processChangeGet:15](../../lib/process-change-api.ts#L15) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `process-change-cancel` | 取消/回收/归档/恢复等状态动作 | [processChangePost:16](../../lib/process-change-api.ts#L16) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `process-change-confirm` | 专用业务动作 | [processChangePost:16](../../lib/process-change-api.ts#L16) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `process-change-contract` | 查询/历史/能力 | [processChangeGet:15](../../lib/process-change-api.ts#L15) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `process-change-preview` | 解析/预览/导入（不能假定无副作用） | [processChangePost:16](../../lib/process-change-api.ts#L16) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-17"></a>

## 计划与产能

权限入口：currentMember、visible、planningManager、ownerProgress；业务组范围。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `planning-capacity-allocation-save` | 保存（具体新增/修改见实现） | [planningControlPost:77](../../lib/planning-control-api.ts#L77) | [app/planning-control-panel.tsx:137](../../app/planning-control-panel.tsx#L137) |
| POST | `planning-capacity-allocation-transition` | 专用业务动作 | [planningControlPost:77](../../lib/planning-control-api.ts#L77) | [app/planning-control-panel.tsx:138](../../app/planning-control-panel.tsx#L138) |
| POST | `planning-capacity-window-save` | 保存（具体新增/修改见实现） | [planningControlPost:77](../../lib/planning-control-api.ts#L77) | [app/planning-control-panel.tsx:136](../../app/planning-control-panel.tsx#L136) |
| POST | `planning-control-calculation-save` | 保存（具体新增/修改见实现） | [planningControlPost:77](../../lib/planning-control-api.ts#L77) | [app/planning-control-panel.tsx:134](../../app/planning-control-panel.tsx#L134) |
| GET | `planning-control-data` | 查询/历史/能力 | [planningControlGet:69](../../lib/planning-control-api.ts#L69) | [app/planning-control-panel.tsx:78](../../app/planning-control-panel.tsx#L78) |
| GET | `planning-control-history` | 查询/历史/能力 | [planningControlGet:69](../../lib/planning-control-api.ts#L69) | [app/planning-control-panel.tsx:82](../../app/planning-control-panel.tsx#L82) |
| POST | `planning-control-save` | 保存（具体新增/修改见实现） | [planningControlPost:77](../../lib/planning-control-api.ts#L77) | [app/planning-control-panel.tsx:133](../../app/planning-control-panel.tsx#L133) |
| POST | `planning-control-transition` | 专用业务动作 | [planningControlPost:77](../../lib/planning-control-api.ts#L77) | [app/planning-control-panel.tsx:135](../../app/planning-control-panel.tsx#L135) |

<a id="module-18"></a>

## 工程画图

权限入口：画图读取/维护、客户范围、事件审核及字段权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `drawing-approval-toggle` | 专用业务动作 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [app/engineering-drawing-panel.tsx:194](../../app/engineering-drawing-panel.tsx#L194) |
| GET | `drawing-data` | 查询/历史/能力 | [engineeringDrawingGet:133](../../lib/engineering-drawing-api.ts#L133) | [app/engineering-data-query.ts:6](../../app/engineering-data-query.ts#L6) |
| POST | `drawing-delete` | 专用业务动作 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [app/engineering-drawing-panel.tsx:167](../../app/engineering-drawing-panel.tsx#L167) |
| POST | `drawing-detail-add` | 新增/登记/上传 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `drawing-email-intake` | 专用业务动作 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `drawing-event-review` | 专用业务动作 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [app/engineering-drawing-panel.tsx:434](../../app/engineering-drawing-panel.tsx#L434) |
| GET | `drawing-history` | 查询/历史/能力 | [engineeringDrawingGet:133](../../lib/engineering-drawing-api.ts#L133) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `drawing-import` | 解析/预览/导入（不能假定无副作用） | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [standalone/verify-engineering-drawing-release.mjs:30](../../standalone/verify-engineering-drawing-release.mjs#L30) |
| POST | `drawing-person-delete` | 专用业务动作 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [app/engineering-drawing-panel.tsx:303](../../app/engineering-drawing-panel.tsx#L303) |
| POST | `drawing-review` | 专用业务动作 | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [app/engineering-drawing-panel.tsx:223](../../app/engineering-drawing-panel.tsx#L223) |
| POST | `drawing-save` | 保存（具体新增/修改见实现） | [engineeringDrawingPost:151](../../lib/engineering-drawing-api.ts#L151) | [app/engineering-drawing-panel.tsx:175](../../app/engineering-drawing-panel.tsx#L175) |

<a id="module-19"></a>

## 图号更正

权限入口：canCorrectDrawing；订单范围、版本与历史关联保护。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `drawing-correction` | 修改/关联/指派 | [drawingCorrectionPost:8](../../lib/drawing-correction-api.ts#L8) | [app/drawing-correction-panel.tsx:19](../../app/drawing-correction-panel.tsx#L19) |

<a id="module-20"></a>

## 工程 SOP

权限入口：canReadSop、manage、canInstructDrawing；图纸/客户关联。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `sop-attachment` | 新增/登记/上传 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:44](../../app/engineering-sop-panel.tsx#L44) |
| POST | `sop-cancel` | 取消/回收/归档/恢复等状态动作 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `sop-change` | 专用业务动作 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:53](../../app/engineering-sop-panel.tsx#L53) |
| POST | `sop-confirm` | 专用业务动作 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:63](../../app/engineering-sop-panel.tsx#L63) |
| POST | `sop-create` | 新增/登记/上传 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:53](../../app/engineering-sop-panel.tsx#L53) |
| GET | `sop-data` | 查询/历史/能力 | [engineeringSopGet:22](../../lib/engineering-sop-api.ts#L22) | [app/engineering-data-query.ts:6](../../app/engineering-data-query.ts#L6) |
| GET | `sop-file` | 读取/文件/导出 | [engineeringSopGet:22](../../lib/engineering-sop-api.ts#L22) | [app/engineering-sop-panel.tsx:65](../../app/engineering-sop-panel.tsx#L65) |
| GET | `sop-history` | 查询/历史/能力 | [engineeringSopGet:22](../../lib/engineering-sop-api.ts#L22) | [app/engineering-sop-panel.tsx:66](../../app/engineering-sop-panel.tsx#L66) |
| POST | `sop-mes-upload` | 新增/登记/上传 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:46](../../app/engineering-sop-panel.tsx#L46) |
| POST | `sop-prepare` | 专用业务动作 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:45](../../app/engineering-sop-panel.tsx#L45) |
| POST | `sop-target` | 专用业务动作 | [engineeringSopPost:34](../../lib/engineering-sop-api.ts#L34) | [app/engineering-sop-panel.tsx:59](../../app/engineering-sop-panel.tsx#L59) |

<a id="module-21"></a>

## 客服业务

权限入口：canReadServiceRecord、客户责任、维护/收款及附件权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `service-attachment` | 新增/登记/上传 | [serviceWorkspacePost:119](../../lib/service-workspace-api.ts#L119) | [app/service-workspace-panel.tsx:189](../../app/service-workspace-panel.tsx#L189) |
| GET | `service-data` | 查询/历史/能力 | [serviceWorkspaceGet:84](../../lib/service-workspace-api.ts#L84) | [app/customer-directory-shared.tsx:49](../../app/customer-directory-shared.tsx#L49) |
| GET | `service-file` | 读取/文件/导出 | [serviceWorkspaceGet:84](../../lib/service-workspace-api.ts#L84) | [app/service-followup-board.tsx:75](../../app/service-followup-board.tsx#L75) |
| GET | `service-history` | 查询/历史/能力 | [serviceWorkspaceGet:84](../../lib/service-workspace-api.ts#L84) | [app/service-followup-board.tsx:39](../../app/service-followup-board.tsx#L39) |
| POST | `service-receipt` | 专用业务动作 | [serviceWorkspacePost:119](../../lib/service-workspace-api.ts#L119) | [app/service-workspace-panel.tsx:190](../../app/service-workspace-panel.tsx#L190) |
| POST | `service-receipt-reverse` | 取消/回收/归档/恢复等状态动作 | [serviceWorkspacePost:119](../../lib/service-workspace-api.ts#L119) | [app/service-workspace-panel.tsx:191](../../app/service-workspace-panel.tsx#L191) |
| POST | `service-save` | 保存（具体新增/修改见实现） | [serviceWorkspacePost:119](../../lib/service-workspace-api.ts#L119) | [app/service-workspace-panel.tsx:181](../../app/service-workspace-panel.tsx#L181) |

<a id="module-22"></a>

## 销售开单

权限入口：业务组、客户授权、服务端签核与版本控制、词库变更和翻译范围。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `sales-entry` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-panel.tsx:391](../../app/sales-order-entry-panel.tsx#L391) |
| POST | `sales-entry-approve` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/sales-order-entry-panel.tsx:659](../../app/sales-order-entry-panel.tsx#L659) |
| GET | `sales-entry-customers` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `sales-entry-detail` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-panel.tsx:54](../../app/sales-order-entry-panel.tsx#L54) |
| GET | `sales-entry-draft` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-sync.tsx:266](../../app/sales-order-entry-sync.tsx#L266) |
| POST | `sales-entry-draft-delete` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/sales-order-entry-panel.tsx:525](../../app/sales-order-entry-panel.tsx#L525) |
| POST | `sales-entry-draft-edit-apply` | 修改/关联/指派 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `sales-entry-draft-edit-preview` | 修改/关联/指派 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `sales-entry-draft-fill-apply` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `sales-entry-draft-fill-preview` | 解析/预览/导入（不能假定无副作用） | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `sales-entry-draft-find` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `sales-entry-draft-image` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `sales-entry-draft-live` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-sync.tsx:272](../../app/sales-order-entry-sync.tsx#L272) |
| POST | `sales-entry-draft-save` | 保存（具体新增/修改见实现） | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/sales-order-entry-personal-sync.ts:46](../../app/sales-order-entry-personal-sync.ts#L46) |
| GET | `sales-entry-drafts` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-sync.tsx:166](../../app/sales-order-entry-sync.tsx#L166) |
| GET | `sales-entry-glossary` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-history.tsx:143](../../app/sales-order-entry-history.tsx#L143) |
| POST | `sales-entry-glossary` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/sales-order-entry-history.tsx:143](../../app/sales-order-entry-history.tsx#L143) |
| GET | `sales-entry-number` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/sales-order-entry-panel.tsx:156](../../app/sales-order-entry-panel.tsx#L156) |
| GET | `sales-entry-page-state` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | [app/business-team-client.ts:22](../../app/business-team-client.ts#L22) |
| POST | `sales-entry-page-state` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/business-team-client.ts:22](../../app/business-team-client.ts#L22) |
| GET | `sales-entry-rules` | 查询/历史/能力 | [salesEntryGet:145](../../lib/sales-order-entry-api.ts#L145) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `sales-entry-status` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/sales-order-entry-panel.tsx:694](../../app/sales-order-entry-panel.tsx#L694) |
| POST | `sales-entry-translate` | 专用业务动作 | [salesEntryPost:347](../../lib/sales-order-entry-api.ts#L347) | [app/sales-order-entry-panel.tsx:620](../../app/sales-order-entry-panel.tsx#L620) |

<a id="module-23"></a>

## 客户报价

权限入口：报价授权、客户范围、内部核价字段隔离、版本确认。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-quote-access` | 查询/历史/能力 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-quote-adopt-ie` | 专用业务动作 | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-ie-panel.tsx:35](../../app/customer-quote-ie-panel.tsx#L35) |
| GET | `customer-quote-completed` | 查询/历史/能力 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/customer-quote-panel.tsx:90](../../app/customer-quote-panel.tsx#L90) |
| POST | `customer-quote-confirm` | 专用业务动作 | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-panel.tsx:128](../../app/customer-quote-panel.tsx#L128) |
| GET | `customer-quote-engineering` | 查询/历史/能力 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/customer-quote-engineering-panel.tsx:54](../../app/customer-quote-engineering-panel.tsx#L54) |
| GET | `customer-quote-file` | 读取/文件/导出 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/customer-quote-panel.tsx:199](../../app/customer-quote-panel.tsx#L199) |
| GET | `customer-quote-ie-candidates` | 查询/历史/能力 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/customer-quote-ie-panel.tsx:15](../../app/customer-quote-ie-panel.tsx#L15) |
| GET | `customer-quote-media-file` | 读取/文件/导出 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/customer-quote-archive.tsx:22](../../app/customer-quote-archive.tsx#L22) |
| POST | `customer-quote-media-upload` | 新增/登记/上传 | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-archive.tsx:64](../../app/customer-quote-archive.tsx#L64) |
| POST | `customer-quote-record-sent` | 专用业务动作 | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-archive.tsx:65](../../app/customer-quote-archive.tsx#L65) |
| POST | `customer-quote-revise` | 专用业务动作 | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-panel.tsx:129](../../app/customer-quote-panel.tsx#L129) |
| POST | `customer-quote-save` | 保存（具体新增/修改见实现） | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-panel.tsx:125](../../app/customer-quote-panel.tsx#L125) |
| POST | `customer-quote-upload` | 新增/登记/上传 | [customerQuotePost:71](../../lib/customer-quote-api.ts#L71) | [app/customer-quote-panel.tsx:126](../../app/customer-quote-panel.tsx#L126) |
| GET | `customer-quote-version` | 查询/历史/能力 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/customer-quote-archive.tsx:61](../../app/customer-quote-archive.tsx#L61) |
| GET | `customer-quotes` | 查询/历史/能力 | [customerQuoteGet:32](../../lib/customer-quote-api.ts#L32) | [app/business-process-panel.tsx:15](../../app/business-process-panel.tsx#L15) |

<a id="module-24"></a>

## 客户报价授权配置

权限入口：管理员配置授权；不能由普通报价查询权限推导。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `customer-quote-access-update` | 修改/关联/指派 | [customerQuotePolicyPost:10](../../lib/customer-quote-policy-api.ts#L10) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-25"></a>

## 报价模板

权限入口：报价客户授权、模板归属、确认状态及原件访问。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-quote-completed-export` | 读取/文件/导出 | [customerQuoteTemplateGet:60](../../lib/customer-quote-template-api.ts#L60) | [app/customer-quote-archive.tsx:67](../../app/customer-quote-archive.tsx#L67) |
| POST | `customer-quote-template-apply` | 专用业务动作 | [customerQuoteTemplatePost:92](../../lib/customer-quote-template-api.ts#L92) | [app/customer-quote-panel.tsx:98](../../app/customer-quote-panel.tsx#L98) |
| POST | `customer-quote-template-archive` | 取消/回收/归档/恢复等状态动作 | [customerQuoteTemplatePost:92](../../lib/customer-quote-template-api.ts#L92) | [app/customer-quote-panel.tsx:98](../../app/customer-quote-panel.tsx#L98) |
| GET | `customer-quote-template-export` | 读取/文件/导出 | [customerQuoteTemplateGet:60](../../lib/customer-quote-template-api.ts#L60) | [app/customer-quote-archive.tsx:68](../../app/customer-quote-archive.tsx#L68) |
| GET | `customer-quote-template-output-file` | 读取/文件/导出 | [customerQuoteTemplateGet:60](../../lib/customer-quote-template-api.ts#L60) | [app/customer-quote-template-panel.tsx:51](../../app/customer-quote-template-panel.tsx#L51) |
| POST | `customer-quote-template-register` | 新增/登记/上传 | [customerQuoteTemplatePost:92](../../lib/customer-quote-template-api.ts#L92) | [app/customer-quote-template-panel.tsx:37](../../app/customer-quote-template-panel.tsx#L37) |
| GET | `customer-quote-templates` | 读取/文件/导出 | [customerQuoteTemplateGet:60](../../lib/customer-quote-template-api.ts#L60) | [app/customer-quote-template-panel.tsx:21](../../app/customer-quote-template-panel.tsx#L21) |

<a id="module-26"></a>

## 历史价格原件

权限入口：allowed/customer 范围；导入及来源选择需 admin。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-price-archive` | 查询/历史/能力 | [customerPriceArchiveGet:24](../../lib/customer-price-archive-api.ts#L24) | [app/business-process-panel.tsx:15](../../app/business-process-panel.tsx#L15) |
| GET | `customer-price-archive-export` | 读取/文件/导出 | [customerPriceArchiveGet:24](../../lib/customer-price-archive-api.ts#L24) | [app/customer-price-archive-panel.tsx:70](../../app/customer-price-archive-panel.tsx#L70) |
| GET | `customer-price-archive-file` | 读取/文件/导出 | [customerPriceArchiveGet:24](../../lib/customer-price-archive-api.ts#L24) | [app/customer-price-archive-panel.tsx:20](../../app/customer-price-archive-panel.tsx#L20) |
| POST | `customer-price-archive-file-upload` | 新增/登记/上传 | [customerPriceArchivePost:48](../../lib/customer-price-archive-api.ts#L48) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-price-archive-import` | 解析/预览/导入（不能假定无副作用） | [customerPriceArchivePost:48](../../lib/customer-price-archive-api.ts#L48) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `customer-price-archive-info` | 查询/历史/能力 | [customerPriceArchiveGet:24](../../lib/customer-price-archive-api.ts#L24) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-price-selection-save` | 保存（具体新增/修改见实现） | [customerPriceArchivePost:48](../../lib/customer-price-archive-api.ts#L48) | [app/customer-price-archive-panel.tsx:69](../../app/customer-price-archive-panel.tsx#L69) |

<a id="module-27"></a>

## 客户档案与跟进

权限入口：workflowCustomer、workflowCapabilities、policyConfirmed；银行字段独立写权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-workflow-data` | 查询/历史/能力 | [customerWorkflowGet:83](../../lib/customer-workflow-api.ts#L83) | [app/customer-directory-editor.tsx:88](../../app/customer-directory-editor.tsx#L88) |
| GET | `customer-workflow-export` | 读取/文件/导出 | [customerWorkflowGet:73](../../lib/customer-workflow-api.ts#L73) | [app/customer-directory-panel.tsx:277](../../app/customer-directory-panel.tsx#L277) |
| POST | `customer-workflow-followup` | 新增/登记/上传 | [customerWorkflowPost:99](../../lib/customer-workflow-api.ts#L99) | [app/customer-workflow-panel.tsx:93](../../app/customer-workflow-panel.tsx#L93) |
| GET | `customer-workflow-history` | 查询/历史/能力 | [customerWorkflowGet:83](../../lib/customer-workflow-api.ts#L83) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-profile-save` | 保存（具体新增/修改见实现） | [customerWorkflowPost:99](../../lib/customer-workflow-api.ts#L99) | [app/customer-workflow-panel.tsx:104](../../app/customer-workflow-panel.tsx#L104) |
| POST | `customer-workflow-schedule` | 专用业务动作 | [customerWorkflowPost:99](../../lib/customer-workflow-api.ts#L99) | [app/customer-workflow-panel.tsx:93](../../app/customer-workflow-panel.tsx#L93) |

<a id="module-28"></a>

## 客户文件与轻量项目

权限入口：客户/项目授权、原件访问与维护能力。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-workflow-file` | 读取/文件/导出 | [customerWorkflowFileGet:35](../../lib/customer-workflow-files.ts#L35) | [app/customer-workflow-files.tsx:35](../../app/customer-workflow-files.tsx#L35) |
| POST | `customer-workflow-file-save` | 保存（具体新增/修改见实现） | [customerWorkflowFilePost:57](../../lib/customer-workflow-files.ts#L57) | [app/customer-workflow-files.tsx:28](../../app/customer-workflow-files.tsx#L28) |
| POST | `customer-workflow-file-upload` | 新增/登记/上传 | [customerWorkflowFilePost:57](../../lib/customer-workflow-files.ts#L57) | [app/customer-workflow-files.tsx:27](../../app/customer-workflow-files.tsx#L27) |
| GET | `customer-workflow-files` | 读取/文件/导出 | [customerWorkflowFileGet:35](../../lib/customer-workflow-files.ts#L35) | [app/customer-workflow-files.tsx:18](../../app/customer-workflow-files.tsx#L18) |
| GET | `customer-workflow-project` | 查询/历史/能力 | [customerWorkflowFileGet:35](../../lib/customer-workflow-files.ts#L35) | [app/customer-early-development.tsx:13](../../app/customer-early-development.tsx#L13) |
| GET | `customer-workflow-project-document` | 查询/历史/能力 | [customerWorkflowFileGet:35](../../lib/customer-workflow-files.ts#L35) | [app/customer-workflow-files.tsx:19](../../app/customer-workflow-files.tsx#L19) |
| POST | `customer-workflow-project-document-save` | 保存（具体新增/修改见实现） | [customerWorkflowFilePost:57](../../lib/customer-workflow-files.ts#L57) | [app/customer-workflow-files.tsx:35](../../app/customer-workflow-files.tsx#L35) |
| POST | `customer-workflow-project-log` | 专用业务动作 | [customerWorkflowFilePost:57](../../lib/customer-workflow-files.ts#L57) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-project-save` | 保存（具体新增/修改见实现） | [customerWorkflowFilePost:57](../../lib/customer-workflow-files.ts#L57) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-29"></a>

## 客户待办

权限入口：customerTaskOwnerEligible、customerTaskCanEdit；本人/负责人范围。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-workflow-task-history` | 查询/历史/能力 | [customerWorkflowTaskGet:31](../../lib/customer-workflow-tasks.ts#L31) | [app/customer-workflow-tasks.tsx:20](../../app/customer-workflow-tasks.tsx#L20) |
| POST | `customer-workflow-task-save` | 保存（具体新增/修改见实现） | [customerWorkflowTaskPost:45](../../lib/customer-workflow-tasks.ts#L45) | [app/customer-workflow-tasks.tsx:34](../../app/customer-workflow-tasks.tsx#L34) |
| GET | `customer-workflow-tasks` | 查询/历史/能力 | [customerWorkflowTaskGet:31](../../lib/customer-workflow-tasks.ts#L31) | [app/customer-workflow-tasks.tsx:18](../../app/customer-workflow-tasks.tsx#L18) |

<a id="module-30"></a>

## 客户公海与交接

权限入口：客户责任、主负责人、管理员审批；指定销售本人接收。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `customer-workflow-accept` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-cancel-handoff` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-claim` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-claim-approve` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-handoff` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-pool-approve` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-pool-reject` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-pool-request` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-pool-withdraw` | 取消/回收/归档/恢复等状态动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-workflow-primary` | 专用业务动作 | [customerWorkflowTransferPost:43](../../lib/customer-workflow-transfers.ts#L43) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `customer-workflow-transfers` | 查询/历史/能力 | [customerWorkflowTransferGet:31](../../lib/customer-workflow-transfers.ts#L31) | [app/customer-workflow-panel.tsx:60](../../app/customer-workflow-panel.tsx#L60) |

<a id="module-31"></a>

## 客户项目、样办与回收站

权限入口：projectAccess、任务/审核名单、canManageProjectAssignments；客户范围和回收站保护。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `customer-project-assignment-roster-save` | 保存（具体新增/修改见实现） | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-attachment` | 新增/登记/上传 | [customerProjectPost:141](../../lib/customer-project-api.ts#L141) | [app/customer-project-attachment-upload.tsx:65](../../app/customer-project-attachment-upload.tsx#L65) |
| POST | `customer-project-bulk-link` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:224](../../app/customer-project-panel.tsx#L224) |
| POST | `customer-project-communication` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-confirmation` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `customer-project-data` | 查询/历史/能力 | [customerProjectGet:95](../../lib/customer-project-api.ts#L95) | [app/customer-dossier-panel.tsx:111](../../app/customer-dossier-panel.tsx#L111) |
| POST | `customer-project-dispatch-receive` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-drawing` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-drawing-withdraw` | 取消/回收/归档/恢复等状态动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-entry-save` | 保存（具体新增/修改见实现） | [customerProjectPost:140](../../lib/customer-project-api.ts#L140) | [app/customer-project-entry-forms.ts:24](../../app/customer-project-entry-forms.ts#L24) |
| GET | `customer-project-file` | 读取/文件/导出 | [customerProjectGet:95](../../lib/customer-project-api.ts#L95) | [app/customer-project-attachment-preview.tsx:16](../../app/customer-project-attachment-preview.tsx#L16) |
| GET | `customer-project-history` | 查询/历史/能力 | [customerProjectGet:95](../../lib/customer-project-api.ts#L95) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-item-save` | 保存（具体新增/修改见实现） | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-prospect-create` | 新增/登记/上传 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:226](../../app/customer-project-panel.tsx#L226) |
| POST | `customer-project-quote-link` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:222](../../app/customer-project-panel.tsx#L222) |
| POST | `customer-project-restore` | 取消/回收/归档/恢复等状态动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:137](../../app/customer-project-panel.tsx#L137) |
| POST | `customer-project-round-save` | 保存（具体新增/修改见实现） | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-sample-dispatch` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-sample-feedback` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-sample-promise` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-sample-release` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:223](../../app/customer-project-panel.tsx#L223) |
| POST | `customer-project-sample-update` | 修改/关联/指派 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:220](../../app/customer-project-panel.tsx#L220) |
| POST | `customer-project-save` | 保存（具体新增/修改见实现） | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:137](../../app/customer-project-panel.tsx#L137) |
| POST | `customer-project-task-review` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:214](../../app/customer-project-panel.tsx#L214) |
| POST | `customer-project-task-save` | 保存（具体新增/修改见实现） | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:204](../../app/customer-project-panel.tsx#L204) |
| POST | `customer-project-task-submit` | 专用业务动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:211](../../app/customer-project-panel.tsx#L211) |
| POST | `customer-project-team-save` | 保存（具体新增/修改见实现） | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:190](../../app/customer-project-panel.tsx#L190) |
| POST | `customer-project-trash` | 取消/回收/归档/恢复等状态动作 | [customerProjectPost:142](../../lib/customer-project-api.ts#L142) | [app/customer-project-panel.tsx:137](../../app/customer-project-panel.tsx#L137) |

<a id="module-32"></a>

## 项目跨部门协作

权限入口：canReadProjectCollaboration、项目写权限、任务责任与版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `project-collaboration-acknowledge` | 专用业务动作 | [projectCollaborationPost:58](../../lib/project-collaboration-api.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `project-collaboration-cancel` | 取消/回收/归档/恢复等状态动作 | [projectCollaborationPost:58](../../lib/project-collaboration-api.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `project-collaboration-complete` | 专用业务动作 | [projectCollaborationPost:58](../../lib/project-collaboration-api.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `project-collaboration-data` | 查询/历史/能力 | [projectCollaborationGet:42](../../lib/project-collaboration-api.ts#L42) | [app/customer-project-personal-panel.tsx:15](../../app/customer-project-personal-panel.tsx#L15) |
| POST | `project-collaboration-followup` | 新增/登记/上传 | [projectCollaborationPost:58](../../lib/project-collaboration-api.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `project-collaboration-save` | 保存（具体新增/修改见实现） | [projectCollaborationPost:58](../../lib/project-collaboration-api.ts#L58) | [app/project-collaboration-panel.tsx:169](../../app/project-collaboration-panel.tsx#L169) |

<a id="module-33"></a>

## 项目跟进与历史邮件

权限入口：assertAccess、客户/负责人范围；历史迁入仅管理员。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `customer-project-followup-data` | 查询/历史/能力 | [customerProjectFollowupGet:53](../../lib/customer-project-followup-api.ts#L53) | [app/customer-followup-queue.tsx:65](../../app/customer-followup-queue.tsx#L65) |
| GET | `customer-project-followup-history` | 查询/历史/能力 | [customerProjectFollowupGet:53](../../lib/customer-project-followup-api.ts#L53) | [app/customer-project-followup-panel.tsx:103](../../app/customer-project-followup-panel.tsx#L103) |
| POST | `customer-project-followup-import` | 解析/预览/导入（不能假定无副作用） | [customerProjectFollowupPost:85](../../lib/customer-project-followup-api.ts#L85) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `customer-project-followup-mail-classify` | 专用业务动作 | [customerProjectFollowupPost:85](../../lib/customer-project-followup-api.ts#L85) | [app/customer-project-followup-panel.tsx:97](../../app/customer-project-followup-panel.tsx#L97) |
| POST | `customer-project-followup-promote` | 专用业务动作 | [customerProjectFollowupPost:85](../../lib/customer-project-followup-api.ts#L85) | [app/customer-project-followup-panel.tsx:95](../../app/customer-project-followup-panel.tsx#L95) |
| POST | `customer-project-followup-save` | 保存（具体新增/修改见实现） | [customerProjectFollowupPost:85](../../lib/customer-project-followup-api.ts#L85) | [app/customer-project-followup-panel.tsx:90](../../app/customer-project-followup-panel.tsx#L90) |
| GET | `customer-project-followup-source-file` | 读取/文件/导出 | [customerProjectFollowupGet:53](../../lib/customer-project-followup-api.ts#L53) | [app/customer-project-followup-panel.tsx:161](../../app/customer-project-followup-panel.tsx#L161) |

<a id="module-34"></a>

## 项目财务

权限入口：access(read/write/verify)、financialDto；授权、资金状态、来源版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `project-adjustment` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:39](../../app/customer-project-finance-panel.tsx#L39) |
| POST | `project-after-sale-cost` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:45](../../app/customer-project-finance-panel.tsx#L45) |
| POST | `project-after-sale-save` | 保存（具体新增/修改见实现） | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:44](../../app/customer-project-finance-panel.tsx#L44) |
| POST | `project-allocation` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:36](../../app/customer-project-finance-panel.tsx#L36) |
| POST | `project-allocation-release` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:37](../../app/customer-project-finance-panel.tsx#L37) |
| POST | `project-charge-confirm` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:78](../../app/customer-project-finance-panel.tsx#L78) |
| POST | `project-charge-save` | 保存（具体新增/修改见实现） | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:32](../../app/customer-project-finance-panel.tsx#L32) |
| POST | `project-credit-apply` | 修改/关联/指派 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:40](../../app/customer-project-finance-panel.tsx#L40) |
| POST | `project-document-confirm` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:99](../../app/customer-project-finance-panel.tsx#L99) |
| GET | `project-document-print` | 读取/文件/导出 | [customerProjectFinanceGet:105](../../lib/customer-project-finance-api.ts#L105) | [app/customer-project-finance-panel.tsx:99](../../app/customer-project-finance-panel.tsx#L99) |
| POST | `project-document-revise` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:43](../../app/customer-project-finance-panel.tsx#L43) |
| POST | `project-document-save` | 保存（具体新增/修改见实现） | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:41](../../app/customer-project-finance-panel.tsx#L41) |
| POST | `project-document-sent` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:42](../../app/customer-project-finance-panel.tsx#L42) |
| GET | `project-finance-data` | 查询/历史/能力 | [customerProjectFinanceGet:105](../../lib/customer-project-finance-api.ts#L105) | [app/customer-project-finance-panel.tsx:18](../../app/customer-project-finance-panel.tsx#L18) |
| POST | `project-finance-entry-save` | 保存（具体新增/修改见实现） | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:67](../../app/customer-project-finance-panel.tsx#L67) |
| POST | `project-finance-grant-save` | 保存（具体新增/修改见实现） | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:49](../../app/customer-project-finance-panel.tsx#L49) |
| GET | `project-finance-history` | 查询/历史/能力 | [customerProjectFinanceGet:105](../../lib/customer-project-finance-api.ts#L105) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `project-payment-notice` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:34](../../app/customer-project-finance-panel.tsx#L34) |
| POST | `project-payment-requirement` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:33](../../app/customer-project-finance-panel.tsx#L33) |
| POST | `project-receipt-reverse` | 取消/回收/归档/恢复等状态动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:38](../../app/customer-project-finance-panel.tsx#L38) |
| POST | `project-receipt-verify` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:35](../../app/customer-project-finance-panel.tsx#L35) |
| POST | `project-refund-cancel` | 取消/回收/归档/恢复等状态动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:48](../../app/customer-project-finance-panel.tsx#L48) |
| POST | `project-refund-execute` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:47](../../app/customer-project-finance-panel.tsx#L47) |
| POST | `project-refund-request` | 专用业务动作 | [customerProjectFinancePost:141](../../lib/customer-project-finance-api.ts#L141) | [app/customer-project-finance-panel.tsx:46](../../app/customer-project-finance-panel.tsx#L46) |

<a id="module-35"></a>

## 应收工作台与授权

权限入口：arAccess、canConfigure；公司/业务组/客户范围。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ar-access-data` | 查询/历史/能力 | [arWorkspaceGet:20](../../lib/ar-workspace-api.ts#L20) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-access-grant-save` | 保存（具体新增/修改见实现） | [arWorkspacePost:41](../../lib/ar-workspace-api.ts#L41) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ar-dashboard-data` | 查询/历史/能力 | [arWorkspaceGet:20](../../lib/ar-workspace-api.ts#L20) | [standalone/schedule-engine/workflow-sources.mjs:7](../../standalone/schedule-engine/workflow-sources.mjs#L7) |
| GET | `ar-export` | 读取/文件/导出 | [arWorkspaceGet:20](../../lib/ar-workspace-api.ts#L20) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-source-binding-save` | 保存（具体新增/修改见实现） | [arWorkspacePost:41](../../lib/ar-workspace-api.ts#L41) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ar-workspace-data` | 查询/历史/能力 | [arWorkspaceGet:20](../../lib/ar-workspace-api.ts#L20) | [app/ar-ledger-panel.tsx:34](../../app/ar-ledger-panel.tsx#L34) |

<a id="module-36"></a>

## 发票原件与对账

权限入口：应收读取/维护范围、原件归属、对账及请求幂等。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ar-invoice-data` | 查询/历史/能力 | [arInvoiceLedgerGet:115](../../lib/ar-invoice-ledger-api.ts#L115) | [app/ar-invoice-ledger-panel.tsx:157](../../app/ar-invoice-ledger-panel.tsx#L157) |
| GET | `ar-invoice-file` | 读取/文件/导出 | [arInvoiceLedgerGet:115](../../lib/ar-invoice-ledger-api.ts#L115) | [app/ar-invoice-ledger-panel.tsx:326](../../app/ar-invoice-ledger-panel.tsx#L326) |
| POST | `ar-invoice-import` | 解析/预览/导入（不能假定无副作用） | [arInvoiceLedgerPost:126](../../lib/ar-invoice-ledger-api.ts#L126) | [app/ar-invoice-ledger-panel.tsx:274](../../app/ar-invoice-ledger-panel.tsx#L274) |
| POST | `ar-invoice-note` | 专用业务动作 | [arInvoiceLedgerPost:126](../../lib/ar-invoice-ledger-api.ts#L126) | [app/ar-invoice-ledger-panel.tsx:288](../../app/ar-invoice-ledger-panel.tsx#L288) |
| POST | `ar-invoice-proof` | 专用业务动作 | [arInvoiceLedgerPost:126](../../lib/ar-invoice-ledger-api.ts#L126) | [app/ar-invoice-ledger-panel.tsx:298](../../app/ar-invoice-ledger-panel.tsx#L298) |
| POST | `ar-invoice-reconcile` | 专用业务动作 | [arInvoiceLedgerPost:126](../../lib/ar-invoice-ledger-api.ts#L126) | [app/ar-invoice-ledger-panel.tsx:316](../../app/ar-invoice-ledger-panel.tsx#L316) |
| POST | `ar-invoice-statement` | 专用业务动作 | [arInvoiceLedgerPost:126](../../lib/ar-invoice-ledger-api.ts#L126) | [app/ar-invoice-ledger-panel.tsx:324](../../app/ar-invoice-ledger-panel.tsx#L324) |
| GET | `ar-invoice-statement-file` | 读取/文件/导出 | [arInvoiceLedgerGet:115](../../lib/ar-invoice-ledger-api.ts#L115) | [app/ar-invoice-ledger-panel.tsx:359](../../app/ar-invoice-ledger-panel.tsx#L359) |

<a id="module-37"></a>

## 应收客户模板

权限入口：writer、customer 授权；核心账务字段禁止重定义。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-customer-profile-save` | 保存（具体新增/修改见实现） | [arCustomerProfilesPost:51](../../lib/ar-customer-profiles-api.ts#L51) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ar-customer-profiles-data` | 读取/文件/导出 | [arCustomerProfilesGet:41](../../lib/ar-customer-profiles-api.ts#L41) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-invoice-extra-save` | 保存（具体新增/修改见实现） | [arCustomerProfilesPost:51](../../lib/ar-customer-profiles-api.ts#L51) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-invoice-source-link` | 专用业务动作 | [arCustomerProfilesPost:51](../../lib/ar-customer-profiles-api.ts#L51) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-38"></a>

## 应收总表

权限入口：现有 AR 读取范围；登记与核对仅有权管理员；原来源只读及版本校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ar-master-data` | 查询/历史/能力 | [arMasterLedgerGet:34](../../lib/ar-master-ledger-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-master-entry-save` | 保存（具体新增/修改见实现） | [arMasterLedgerPost:49](../../lib/ar-master-ledger-api.ts#L49) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ar-master-export` | 读取/文件/导出 | [arMasterLedgerGet:34](../../lib/ar-master-ledger-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-master-register-legacy` | 专用业务动作 | [arMasterLedgerPost:49](../../lib/ar-master-ledger-api.ts#L49) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-master-source-link` | 专用业务动作 | [arMasterLedgerPost:49](../../lib/ar-master-ledger-api.ts#L49) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-39"></a>

## 正式财务单据

权限入口：审核、签发及里程碑分别按财务/业务组/来源权限校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-document-issue` | 专用业务动作 | [arDocumentPost:64](../../lib/ar-document-issue.ts#L64) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-document-milestone` | 专用业务动作 | [arDocumentPost:64](../../lib/ar-document-issue.ts#L64) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-document-review` | 专用业务动作 | [arDocumentPost:64](../../lib/ar-document-issue.ts#L64) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-40"></a>

## 付款条件

权限入口：requireRead/requireWrite；只读取数账号禁止写、管理员指定授权负责人。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `payment-terms-authorize` | 专用业务动作 | [paymentTermsPost:34](../../lib/payment-terms-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `payment-terms-authorizers-save` | 保存（具体新增/修改见实现） | [paymentTermsPost:34](../../lib/payment-terms-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `payment-terms-data` | 查询/历史/能力 | [paymentTermsGet:26](../../lib/payment-terms-api.ts#L26) | [app/customer-directory-panel.tsx:58](../../app/customer-directory-panel.tsx#L58) |
| POST | `payment-terms-disable` | 取消/回收/归档/恢复等状态动作 | [paymentTermsPost:34](../../lib/payment-terms-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `payment-terms-history` | 查询/历史/能力 | [paymentTermsGet:26](../../lib/payment-terms-api.ts#L26) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `payment-terms-save` | 保存（具体新增/修改见实现） | [paymentTermsPost:34](../../lib/payment-terms-api.ts#L34) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-41"></a>

## 业务交接与单据

权限入口：业务角色、来源/单据/客户范围；提交、审核、附件和打印。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `handoff-business-attachment` | 新增/登记/上传 | [handoffBusinessPost:126](../../lib/handoff-business-api.ts#L126) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `handoff-business-confirm` | 专用业务动作 | [handoffBusinessPost:126](../../lib/handoff-business-api.ts#L126) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `handoff-business-data` | 查询/历史/能力 | [handoffBusinessGet:89](../../lib/handoff-business-api.ts#L89) | [app/handoff-order-hub.tsx:21](../../app/handoff-order-hub.tsx#L21) |
| GET | `handoff-business-file` | 读取/文件/导出 | [handoffBusinessGet:89](../../lib/handoff-business-api.ts#L89) | [app/framework-business-query-panel.tsx:43](../../app/framework-business-query-panel.tsx#L43) |
| POST | `handoff-business-generate` | 专用业务动作 | [handoffBusinessPost:126](../../lib/handoff-business-api.ts#L126) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `handoff-business-history` | 查询/历史/能力 | [handoffBusinessGet:89](../../lib/handoff-business-api.ts#L89) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `handoff-business-print` | 读取/文件/导出 | [handoffBusinessGet:89](../../lib/handoff-business-api.ts#L89) | [app/handoff-business-panel.tsx:123](../../app/handoff-business-panel.tsx#L123) |
| POST | `handoff-business-return` | 专用业务动作 | [handoffBusinessPost:126](../../lib/handoff-business-api.ts#L126) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `handoff-business-review-data` | 查询/历史/能力 | [handoffBusinessGet:89](../../lib/handoff-business-api.ts#L89) | [app/handoff-workbench-panel.tsx:24](../../app/handoff-workbench-panel.tsx#L24) |
| POST | `handoff-business-save` | 保存（具体新增/修改见实现） | [handoffBusinessPost:126](../../lib/handoff-business-api.ts#L126) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `handoff-business-submit` | 专用业务动作 | [handoffBusinessPost:126](../../lib/handoff-business-api.ts#L126) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-42"></a>

## 交接定金与例外

权限入口：来源业务权限、定金声明与财务例外授权。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `handoff-business-deposit-declaration` | 专用业务动作 | [businessPaymentPost:11](../../lib/handoff-payment-actions.ts#L11) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `handoff-business-payment-exception` | 专用业务动作 | [businessPaymentPost:11](../../lib/handoff-payment-actions.ts#L11) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-43"></a>

## 交接服务配置

权限入口：配置管理权限；不等同于业务单据读写。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `handoff-business-service-config` | 专用业务动作 | [businessSettingsPost:10](../../lib/handoff-business-settings.ts#L10) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-44"></a>

## 生产审核规则与采纳

权限入口：审核规则配置与采纳签署权限；原生产闸门保留。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `handoff-business-adoption-sign` | 专用业务动作 | [productionReviewPost:28](../../lib/handoff-production-review.ts#L28) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `handoff-business-review-policy` | 专用业务动作 | [productionReviewPost:28](../../lib/handoff-production-review.ts#L28) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-45"></a>

## 沟通渠道、规则文档与通知

权限入口：actorAllowed、渠道/消息上下文和客户范围；配置与通知签收分别限制。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `framework-account-save` | 保存（具体新增/修改见实现） | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-framework-panel.tsx:70](../../app/handoff-framework-panel.tsx#L70) |
| GET | `framework-channel-context` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-framework-panel.tsx:116](../../app/handoff-framework-panel.tsx#L116) |
| GET | `framework-channel-history` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-framework-panel.tsx:116](../../app/handoff-framework-panel.tsx#L116) |
| GET | `framework-channels` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-framework-panel.tsx:45](../../app/handoff-framework-panel.tsx#L45) |
| POST | `framework-config-save` | 保存（具体新增/修改见实现） | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-framework-panel.tsx:69](../../app/handoff-framework-panel.tsx#L69) |
| GET | `framework-knowledge` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-framework-panel.tsx:80](../../app/handoff-framework-panel.tsx#L80) |
| GET | `framework-knowledge-document` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-framework-panel.tsx:82](../../app/handoff-framework-panel.tsx#L82) |
| POST | `framework-message-bind` | 专用业务动作 | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-framework-panel.tsx:109](../../app/handoff-framework-panel.tsx#L109) |
| POST | `framework-message-link` | 专用业务动作 | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-framework-panel.tsx:118](../../app/handoff-framework-panel.tsx#L118) |
| POST | `framework-message-process` | 专用业务动作 | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-framework-panel.tsx:109](../../app/handoff-framework-panel.tsx#L109) |
| POST | `framework-message-save` | 保存（具体新增/修改见实现） | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-framework-panel.tsx:110](../../app/handoff-framework-panel.tsx#L110) |
| POST | `framework-notice-receive` | 专用业务动作 | [frameworkPost:93](../../lib/handoff-framework-api.ts#L93) | [app/handoff-workbench-panel.tsx:34](../../app/handoff-workbench-panel.tsx#L34) |
| GET | `framework-notices` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-workbench-panel.tsx:25](../../app/handoff-workbench-panel.tsx#L25) |
| GET | `framework-settings` | 查询/历史/能力 | [frameworkGet:52](../../lib/handoff-framework-api.ts#L52) | [app/handoff-framework-panel.tsx:32](../../app/handoff-framework-panel.tsx#L32) |

<a id="module-46"></a>

## 财务协作任务

权限入口：内部身份、business/work、指定财务与当前阶段。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `framework-finance-task-accept` | 专用业务动作 | [frameworkFinanceTaskPost:66](../../lib/framework-finance-task.ts#L66) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `framework-finance-task-cancel` | 取消/回收/归档/恢复等状态动作 | [frameworkFinanceTaskPost:66](../../lib/framework-finance-task.ts#L66) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `framework-finance-task-history` | 查询/历史/能力 | [frameworkFinanceTaskGet:47](../../lib/framework-finance-task.ts#L47) | [app/framework-finance-task-panel.tsx:48](../../app/framework-finance-task-panel.tsx#L48) |
| POST | `framework-finance-task-return` | 专用业务动作 | [frameworkFinanceTaskPost:66](../../lib/framework-finance-task.ts#L66) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `framework-finance-task-review` | 专用业务动作 | [frameworkFinanceTaskPost:66](../../lib/framework-finance-task.ts#L66) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `framework-finance-task-save` | 保存（具体新增/修改见实现） | [frameworkFinanceTaskPost:66](../../lib/framework-finance-task.ts#L66) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `framework-finance-task-submit` | 专用业务动作 | [frameworkFinanceTaskPost:66](../../lib/framework-finance-task.ts#L66) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `framework-finance-task-summary` | 查询/历史/能力 | [frameworkFinanceTaskGet:47](../../lib/framework-finance-task.ts#L47) | [app/framework-finance-task-panel.tsx:47](../../app/framework-finance-task-panel.tsx#L47) |
| GET | `framework-finance-tasks` | 查询/历史/能力 | [frameworkFinanceTaskGet:47](../../lib/framework-finance-task.ts#L47) | [app/framework-finance-task-panel.tsx:22](../../app/framework-finance-task-panel.tsx#L22) |

<a id="module-47"></a>

## 离职交接

权限入口：内部人员、requireManager、指定接收人；完成前逐项检查责任转移。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `framework-offboarding` | 查询/历史/能力 | [frameworkOffboardingGet:117](../../lib/framework-offboarding.ts#L117) | [app/framework-offboarding-panel.tsx:14](../../app/framework-offboarding-panel.tsx#L14) |
| POST | `framework-offboarding-accept` | 专用业务动作 | [frameworkOffboardingPost:173](../../lib/framework-offboarding.ts#L173) | [app/framework-offboarding-panel.tsx:37](../../app/framework-offboarding-panel.tsx#L37) |
| POST | `framework-offboarding-cancel` | 取消/回收/归档/恢复等状态动作 | [frameworkOffboardingPost:173](../../lib/framework-offboarding.ts#L173) | [app/framework-offboarding-panel.tsx:19](../../app/framework-offboarding-panel.tsx#L19) |
| POST | `framework-offboarding-draft` | 专用业务动作 | [frameworkOffboardingPost:173](../../lib/framework-offboarding.ts#L173) | [app/framework-offboarding-panel.tsx:19](../../app/framework-offboarding-panel.tsx#L19) |
| POST | `framework-offboarding-finalize` | 专用业务动作 | [frameworkOffboardingPost:173](../../lib/framework-offboarding.ts#L173) | [app/framework-offboarding-panel.tsx:20](../../app/framework-offboarding-panel.tsx#L20) |
| GET | `framework-offboarding-incoming` | 查询/历史/能力 | [frameworkOffboardingGet:113](../../lib/framework-offboarding.ts#L113) | [app/framework-offboarding-panel.tsx:35](../../app/framework-offboarding-panel.tsx#L35) |

<a id="module-48"></a>

## 人工沟通草稿

权限入口：活跃业务角色、客户/来源范围；仅人工沟通草稿，不是发送接口。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `unified-communication-complete-review` | 专用业务动作 | [unifiedCommunicationPost:56](../../lib/unified-communication-api.ts#L56) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `unified-communication-data` | 查询/历史/能力 | [unifiedCommunicationGet:36](../../lib/unified-communication-api.ts#L36) | [app/customer-dossier-panel.tsx:113](../../app/customer-dossier-panel.tsx#L113) |
| GET | `unified-communication-history` | 查询/历史/能力 | [unifiedCommunicationGet:36](../../lib/unified-communication-api.ts#L36) | [app/unified-communication-panel.tsx:41](../../app/unified-communication-panel.tsx#L41) |
| POST | `unified-communication-return` | 专用业务动作 | [unifiedCommunicationPost:56](../../lib/unified-communication-api.ts#L56) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `unified-communication-save` | 保存（具体新增/修改见实现） | [unifiedCommunicationPost:56](../../lib/unified-communication-api.ts#L56) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `unified-communication-submit` | 专用业务动作 | [unifiedCommunicationPost:56](../../lib/unified-communication-api.ts#L56) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-49"></a>

## 固定数据工具

权限入口：assertFixedToolOwner、assertFixedToolJobAccess；客户/任务归属。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `fixed-data-tools` | 查询/历史/能力 | [fixedDataToolsGet:47](../../lib/fixed-data-tools-api.ts#L47) | [app/fixed-data-tools-panel.tsx:91](../../app/fixed-data-tools-panel.tsx#L91) |
| GET | `fixed-tool-file` | 读取/文件/导出 | [fixedDataToolsGet:47](../../lib/fixed-data-tools-api.ts#L47) | [app/fixed-data-tools-panel.tsx:142](../../app/fixed-data-tools-panel.tsx#L142) |
| GET | `fixed-tool-job` | 查询/历史/能力 | [fixedDataToolsGet:47](../../lib/fixed-data-tools-api.ts#L47) | [app/fixed-data-tools-panel.tsx:99](../../app/fixed-data-tools-panel.tsx#L99) |
| POST | `fixed-tool-ownership` | 专用业务动作 | [fixedDataToolsPost:65](../../lib/fixed-data-tools-api.ts#L65) | [app/fixed-data-tools-panel.tsx:119](../../app/fixed-data-tools-panel.tsx#L119) |
| POST | `fixed-tool-workbook` | 专用业务动作 | [fixedDataToolsPost:65](../../lib/fixed-data-tools-api.ts#L65) | [app/fixed-data-tools-panel.tsx:117](../../app/fixed-data-tools-panel.tsx#L117) |

<a id="module-50"></a>

## 固定报价费用工具

权限入口：任务归属、报价授权、预览/决定及来源版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `fixed-tool-fees-decision` | 专用业务动作 | [fixedToolFeesPost:103](../../lib/fixed-tool-fees.ts#L103) | [app/fixed-data-tools-panel.tsx:139](../../app/fixed-data-tools-panel.tsx#L139) |
| POST | `fixed-tool-fees-preview` | 解析/预览/导入（不能假定无副作用） | [fixedToolFeesPost:103](../../lib/fixed-tool-fees.ts#L103) | [app/fixed-data-tools-panel.tsx:131](../../app/fixed-data-tools-panel.tsx#L131) |
| GET | `fixed-tool-quote` | 查询/历史/能力 | [fixedToolFeesGet:96](../../lib/fixed-tool-fees.ts#L96) | [app/fixed-data-tools-panel.tsx:123](../../app/fixed-data-tools-panel.tsx#L123) |

<a id="module-51"></a>

## 板料 BOM 与目录

权限入口：IE 报价可见性、填报权限与目录导入权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `acetate-bom-catalog-import` | 解析/预览/导入（不能假定无副作用） | [acetateBomPost:21](../../lib/acetate-bom-api.ts#L21) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `acetate-bom-save` | 保存（具体新增/修改见实现） | [acetateBomPost:21](../../lib/acetate-bom-api.ts#L21) | [app/acetate-bom-panel.tsx:36](../../app/acetate-bom-panel.tsx#L36) |
| GET | `acetate-boms` | 查询/历史/能力 | [acetateBomGet:14](../../lib/acetate-bom-api.ts#L14) | [app/acetate-bom-panel.tsx:26](../../app/acetate-bom-panel.tsx#L26) |

<a id="module-52"></a>

## 板料资料与原件

权限入口：canReadAcetateMaterials、原件价格权限、管理员导入。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `acetate-material-image` | 查询/历史/能力 | [acetateMaterialsGet:25](../../lib/acetate-materials-api.ts#L25) | [app/acetate-materials-panel.tsx:9](../../app/acetate-materials-panel.tsx#L9) |
| POST | `acetate-material-import` | 解析/预览/导入（不能假定无副作用） | [acetateMaterialsPost:38](../../lib/acetate-materials-api.ts#L38) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `acetate-material-original` | 查询/历史/能力 | [acetateMaterialsGet:25](../../lib/acetate-materials-api.ts#L25) | [app/acetate-materials-panel.tsx:29](../../app/acetate-materials-panel.tsx#L29) |
| POST | `acetate-material-original-upload` | 新增/登记/上传 | [acetateMaterialsPost:38](../../lib/acetate-materials-api.ts#L38) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `acetate-materials` | 查询/历史/能力 | [acetateMaterialsGet:25](../../lib/acetate-materials-api.ts#L25) | [app/acetate-materials-panel.tsx:22](../../app/acetate-materials-panel.tsx#L22) |

<a id="module-53"></a>

## 后台成员与配置管理

权限入口：按管理类型检查在职身份、管理员及配置角色，限制成员身份变更。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `admin-management-data` | 查询/历史/能力 | [adminManagementGet:28](../../lib/admin-management-api.ts#L28) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `admin-member-save` | 保存（具体新增/修改见实现） | [adminManagementPost:35](../../lib/admin-management-api.ts#L35) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-54"></a>

## 应收 CLI 查询与登记预览

权限入口：arAccess、返回字段白名单与登记预览配置权。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ar-cli-contract` | 查询/历史/能力 | [arCliGet:5](../../lib/ar-cli-api.ts#L5) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ar-cli-history` | 查询/历史/能力 | [arCliGet:5](../../lib/ar-cli-api.ts#L5) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-master-registration-preview` | 解析/预览/导入（不能假定无副作用） | [arCliPost:6](../../lib/ar-cli-api.ts#L6) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-55"></a>

## 应收字段选项与原表目录

权限入口：应收模块授权、管理员查阅目录与非只读导入权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ar-field-catalog-data` | 查询/历史/能力 | [arFieldCatalogGet:12](../../lib/ar-field-catalog-api.ts#L12) | [app/ar-field-catalog-panel.tsx:12](../../app/ar-field-catalog-panel.tsx#L12) |
| POST | `ar-field-catalog-import` | 解析/预览/导入（不能假定无副作用） | [arFieldCatalogPost:18](../../lib/ar-field-catalog-api.ts#L18) | [app/ar-field-catalog-panel.tsx:15](../../app/ar-field-catalog-panel.tsx#L15) |
| POST | `ar-field-catalog-preview` | 解析/预览/导入（不能假定无副作用） | [arFieldCatalogPost:18](../../lib/ar-field-catalog-api.ts#L18) | [app/ar-field-catalog-panel.tsx:14](../../app/ar-field-catalog-panel.tsx#L14) |
| GET | `ar-field-options` | 查询/历史/能力 | [arFieldCatalogGet:12](../../lib/ar-field-catalog-api.ts#L12) | [app/ar-field-catalog-panel.tsx:15](../../app/ar-field-catalog-panel.tsx#L15) |

<a id="module-56"></a>

## 应收历史工作簿

权限入口：scopedAccess、公司范围应收权限、全部业务组与上传写权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ar-history-maintenance-data` | 查询/历史/能力 | [arHistoryMaintenanceGet:158](../../lib/ar-history-maintenance-api.ts#L158) | [app/ar-history-maintenance-panel.tsx:18](../../app/ar-history-maintenance-panel.tsx#L18) |
| GET | `ar-history-maintenance-file` | 读取/文件/导出 | [arHistoryMaintenanceGet:158](../../lib/ar-history-maintenance-api.ts#L158) | [app/ar-history-maintenance-panel.tsx:128](../../app/ar-history-maintenance-panel.tsx#L128) |
| POST | `ar-history-maintenance-upload` | 新增/登记/上传 | [arHistoryMaintenancePost:172](../../lib/ar-history-maintenance-api.ts#L172) | [app/ar-history-maintenance-panel.tsx:251](../../app/ar-history-maintenance-panel.tsx#L251) |

<a id="module-57"></a>

## 应收台账与核对

权限入口：应收范围、台账读写及配置权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-ledger-cancel` | 取消/回收/归档/恢复等状态动作 | [arLedgerPost:46](../../lib/ar-ledger-api.ts#L46) | [app/ar-ledger-panel.tsx:59](../../app/ar-ledger-panel.tsx#L59) |
| POST | `ar-ledger-confirm` | 专用业务动作 | [arLedgerPost:46](../../lib/ar-ledger-api.ts#L46) | [app/ar-ledger-panel.tsx:45](../../app/ar-ledger-panel.tsx#L45) |
| GET | `ar-ledger-data` | 查询/历史/能力 | [arLedgerGet:38](../../lib/ar-ledger-api.ts#L38) | [app/ar-ledger-panel.tsx:33](../../app/ar-ledger-panel.tsx#L33) |
| GET | `ar-ledger-detail` | 查询/历史/能力 | [arLedgerGet:38](../../lib/ar-ledger-api.ts#L38) | [app/ar-ledger-panel.tsx:44](../../app/ar-ledger-panel.tsx#L44) |
| POST | `ar-ledger-save` | 保存（具体新增/修改见实现） | [arLedgerPost:46](../../lib/ar-ledger-api.ts#L46) | [app/ar-ledger-panel.tsx:45](../../app/ar-ledger-panel.tsx#L45) |

<a id="module-58"></a>

## 订单 PI 与审批

权限入口：应收范围、单据可见性、维护、审批与导出权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-order-pi-approve` | 专用业务动作 | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:667](../../app/ar-redesign-preview-panel.tsx#L667) |
| GET | `ar-order-pi-data` | 查询/历史/能力 | [arOrderPiGet:35](../../lib/ar-order-pi-api.ts#L35) | [app/ar-redesign-preview-panel.tsx:104](../../app/ar-redesign-preview-panel.tsx#L104) |
| GET | `ar-order-pi-detail` | 查询/历史/能力 | [arOrderPiGet:35](../../lib/ar-order-pi-api.ts#L35) | [app/ar-redesign-preview-panel.tsx:559](../../app/ar-redesign-preview-panel.tsx#L559) |
| POST | `ar-order-pi-events` | 专用业务动作 | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:625](../../app/ar-redesign-preview-panel.tsx#L625) |
| GET | `ar-order-pi-export` | 读取/文件/导出 | [arOrderPiGet:35](../../lib/ar-order-pi-api.ts#L35) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-order-pi-register` | 新增/登记/上传 | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:2223](../../app/ar-redesign-preview-panel.tsx#L2223) |
| POST | `ar-order-pi-reject` | 专用业务动作 | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:668](../../app/ar-redesign-preview-panel.tsx#L668) |
| POST | `ar-order-pi-save` | 保存（具体新增/修改见实现） | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:705](../../app/ar-redesign-preview-panel.tsx#L705) |
| POST | `ar-order-pi-submit` | 专用业务动作 | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:665](../../app/ar-redesign-preview-panel.tsx#L665) |
| POST | `ar-order-pi-withdraw` | 取消/回收/归档/恢复等状态动作 | [arOrderPiPost:47](../../lib/ar-order-pi-api.ts#L47) | [app/ar-redesign-preview-panel.tsx:666](../../app/ar-redesign-preview-panel.tsx#L666) |

<a id="module-59"></a>

## 订单 PI 收款认领与分配

权限入口：应收范围、收款与分配记录可见性、维护和确认权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-order-pi-allocate` | 专用业务动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:136](../../app/ar-order-pi-payments-panel.tsx#L136) |
| GET | `ar-order-pi-allocation-detail` | 查询/历史/能力 | [arOrderPiPaymentsGet:55](../../lib/ar-order-pi-payments.ts#L55) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-order-pi-allocation-release` | 专用业务动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:137](../../app/ar-order-pi-payments-panel.tsx#L137) |
| GET | `ar-order-pi-claim-detail` | 查询/历史/能力 | [arOrderPiPaymentsGet:55](../../lib/ar-order-pi-payments.ts#L55) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ar-order-pi-claim-event` | 专用业务动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:141](../../app/ar-order-pi-payments-panel.tsx#L141) |
| POST | `ar-order-pi-claim-match` | 修改/关联/指派 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:140](../../app/ar-order-pi-payments-panel.tsx#L140) |
| POST | `ar-order-pi-claim-submit` | 专用业务动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:125](../../app/ar-order-pi-payments-panel.tsx#L125) |
| GET | `ar-order-pi-payments-data` | 查询/历史/能力 | [arOrderPiPaymentsGet:55](../../lib/ar-order-pi-payments.ts#L55) | [app/ar-order-pi-payments-panel.tsx:56](../../app/ar-order-pi-payments-panel.tsx#L56) |
| POST | `ar-order-pi-receipt-cancel` | 取消/回收/归档/恢复等状态动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:138](../../app/ar-order-pi-payments-panel.tsx#L138) |
| POST | `ar-order-pi-receipt-confirm` | 专用业务动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-confirmation-list.tsx:44](../../app/ar-order-pi-confirmation-list.tsx#L44) |
| POST | `ar-order-pi-receipt-customer` | 专用业务动作 | [arOrderPiPaymentsPost:70](../../lib/ar-order-pi-payments.ts#L70) | [app/ar-order-pi-payments-panel.tsx:139](../../app/ar-order-pi-payments-panel.tsx#L139) |
| GET | `ar-order-pi-receipt-detail` | 查询/历史/能力 | [arOrderPiPaymentsGet:55](../../lib/ar-order-pi-payments.ts#L55) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-60"></a>

## 订单 PI 附件与银行凭证

权限入口：所属 PI 可见性与附件类别权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-order-pi-attachment` | 新增/登记/上传 | [arOrderPiFilePost:23](../../lib/ar-order-pi-files.ts#L23) | [app/ar-file-preview.tsx:66](../../app/ar-file-preview.tsx#L66) |
| POST | `ar-order-pi-bank-proof` | 专用业务动作 | [arOrderPiFilePost:20](../../lib/ar-order-pi-files.ts#L20) | [app/ar-file-preview.tsx:62](../../app/ar-file-preview.tsx#L62) |
| GET | `ar-order-pi-file` | 读取/文件/导出 | [arOrderPiFileGet:14](../../lib/ar-order-pi-files.ts#L14) | [app/ar-file-preview.tsx:254](../../app/ar-file-preview.tsx#L254) |

<a id="module-61"></a>

## 历史订单 PI 维护

权限入口：原记录与当前业务组范围、客户和归属调整权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-order-pi-legacy-save` | 保存（具体新增/修改见实现） | [orderPiLegacyPost:10](../../lib/ar-order-pi-legacy.ts#L10) | [app/ar-legacy-pi-fields.tsx:18](../../app/ar-legacy-pi-fields.tsx#L18) |

<a id="module-62"></a>

## 订单 PI 待办

权限入口：本人待办资格及关联 PI 可见性。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-order-pi-todo-open` | 专用业务动作 | [orderPiTodoPost:32](../../lib/ar-order-pi-tasks.ts#L32) | [app/project-collaboration-panel.tsx:223](../../app/project-collaboration-panel.tsx#L223) |

<a id="module-63"></a>

## PI 对账单

权限入口：记录可见性、维护、审核与导出权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ar-pi-statement-approve` | 专用业务动作 | [arPiStatementPost:50](../../lib/ar-pi-statements.ts#L50) | [app/ar-pi-statements-panel.tsx:295](../../app/ar-pi-statements-panel.tsx#L295) |
| POST | `ar-pi-statement-cancel` | 取消/回收/归档/恢复等状态动作 | [arPiStatementPost:50](../../lib/ar-pi-statements.ts#L50) | [app/ar-pi-statements-panel.tsx:295](../../app/ar-pi-statements-panel.tsx#L295) |
| GET | `ar-pi-statement-detail` | 查询/历史/能力 | [arPiStatementGet:37](../../lib/ar-pi-statements.ts#L37) | [app/ar-pi-statements-panel.tsx:272](../../app/ar-pi-statements-panel.tsx#L272) |
| GET | `ar-pi-statement-file` | 读取/文件/导出 | [arPiStatementGet:37](../../lib/ar-pi-statements.ts#L37) | [app/ar-statement-pdf-export.ts:340](../../app/ar-statement-pdf-export.ts#L340) |
| POST | `ar-pi-statement-reject` | 专用业务动作 | [arPiStatementPost:50](../../lib/ar-pi-statements.ts#L50) | [app/ar-pi-statements-panel.tsx:295](../../app/ar-pi-statements-panel.tsx#L295) |
| POST | `ar-pi-statement-save` | 保存（具体新增/修改见实现） | [arPiStatementPost:50](../../lib/ar-pi-statements.ts#L50) | [app/ar-pi-statements-panel.tsx:295](../../app/ar-pi-statements-panel.tsx#L295) |
| POST | `ar-pi-statement-submit` | 专用业务动作 | [arPiStatementPost:50](../../lib/ar-pi-statements.ts#L50) | [app/ar-pi-statements-panel.tsx:295](../../app/ar-pi-statements-panel.tsx#L295) |
| GET | `ar-pi-statements` | 查询/历史/能力 | [arPiStatementGet:37](../../lib/ar-pi-statements.ts#L37) | [app/ar-pi-statements-panel.tsx:160](../../app/ar-pi-statements-panel.tsx#L160) |

<a id="module-64"></a>

## 业务跟进与文件

权限入口：resolveBusinessFollowupTarget、目标归属及附件关联校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `business-followup-data` | 查询/历史/能力 | [businessFollowupGet:20](../../lib/business-followup-api.ts#L20) | [app/business-followup-panel.tsx:77](../../app/business-followup-panel.tsx#L77) |
| GET | `business-followup-download` | 查询/历史/能力 | [businessFollowupGet:20](../../lib/business-followup-api.ts#L20) | [app/business-followup-panel.tsx:97](../../app/business-followup-panel.tsx#L97) |
| POST | `business-followup-save` | 保存（具体新增/修改见实现） | [businessFollowupPost:41](../../lib/business-followup-api.ts#L41) | [app/business-followup-panel.tsx:93](../../app/business-followup-panel.tsx#L93) |
| GET | `business-followup-targets` | 查询/历史/能力 | [businessFollowupGet:20](../../lib/business-followup-api.ts#L20) | [app/business-followup-panel.tsx:76](../../app/business-followup-panel.tsx#L76) |

<a id="module-65"></a>

## 收款分配与代收

权限入口：收款台账读取、维护和确认权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `collection-agency-confirm` | 专用业务动作 | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-allocate` | 专用业务动作 | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-allocation-confirm` | 专用业务动作 | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `collection-data` | 查询/历史/能力 | [collectionGet:53](../../lib/collection-workspace.ts#L53) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `collection-file` | 读取/文件/导出 | [collectionGet:53](../../lib/collection-workspace.ts#L53) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-import` | 解析/预览/导入（不能假定无副作用） | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-intercompany` | 专用业务动作 | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-invoice` | 专用业务动作 | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-receipt-route` | 专用业务动作 | [collectionPost:58](../../lib/collection-workspace.ts#L58) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-66"></a>

## 收款匹配与复核

权限入口：收款台账读取、匹配登记及复核权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `collection-matching-data` | 查询/历史/能力 | [matchingGet:19](../../lib/collection-matching.ts#L19) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-matching-register` | 新增/登记/上传 | [matchingPost:24](../../lib/collection-matching.ts#L24) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `collection-matching-review` | 修改/关联/指派 | [matchingPost:24](../../lib/collection-matching.ts#L24) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-67"></a>

## 通讯账号与邮箱历史

权限入口：有效内部身份、账号查询与邮箱历史分别校验角色。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `communication-cli-account-history` | 查询/历史/能力 | [communicationCliGet:8](../../lib/communication-cli-api.ts#L8) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `communication-cli-accounts` | 查询/历史/能力 | [communicationCliGet:8](../../lib/communication-cli-api.ts#L8) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `communication-cli-contract` | 查询/历史/能力 | [communicationCliGet:8](../../lib/communication-cli-api.ts#L8) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `communication-cli-mailbox-history` | 查询/历史/能力 | [communicationCliGet:8](../../lib/communication-cli-api.ts#L8) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-68"></a>

## IE 材料名称库

权限入口：canUseIeQuotes 与 canConfigureIeQuotes。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-material-names` | 查询/历史/能力 | [ieMaterialNamesGet:9](../../lib/ie-material-names-api.ts#L9) | [app/ie-material-picker.tsx:18](../../app/ie-material-picker.tsx#L18) |
| POST | `ie-material-names-import` | 解析/预览/导入（不能假定无副作用） | [ieMaterialNamesPost:20](../../lib/ie-material-names-api.ts#L20) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-69"></a>

## IE 报价与核价规则

权限入口：报价可见性、填报、审核、线下确认和规则配置分别校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-quote` | 查询/历史/能力 | [ieQuoteGet:191](../../lib/ie-quote-api.ts#L191) | [app/ie-quote-change-log.tsx:12](../../app/ie-quote-change-log.tsx#L12) |
| POST | `ie-quote-catalog-save` | 保存（具体新增/修改见实现） | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/business-team-client.ts:27](../../app/business-team-client.ts#L27) |
| POST | `ie-quote-offline-confirm` | 专用业务动作 | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:287](../../app/ie-quote-panel.tsx#L287) |
| GET | `ie-quote-policy` | 查询/历史/能力 | [ieQuoteGet:191](../../lib/ie-quote-api.ts#L191) | [app/ie-quote-panel.tsx:194](../../app/ie-quote-panel.tsx#L194) |
| POST | `ie-quote-policy` | 专用业务动作 | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:194](../../app/ie-quote-panel.tsx#L194) |
| POST | `ie-quote-process-preset-save` | 保存（具体新增/修改见实现） | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:197](../../app/ie-quote-panel.tsx#L197) |
| POST | `ie-quote-review` | 专用业务动作 | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:181](../../app/ie-quote-panel.tsx#L181) |
| POST | `ie-quote-revise` | 专用业务动作 | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:284](../../app/ie-quote-panel.tsx#L284) |
| POST | `ie-quote-save` | 保存（具体新增/修改见实现） | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/business-team-client.ts:27](../../app/business-team-client.ts#L27) |
| POST | `ie-quote-submit` | 专用业务动作 | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:284](../../app/ie-quote-panel.tsx#L284) |
| POST | `ie-quote-tooling-register` | 新增/登记/上传 | [ieQuotePost:222](../../lib/ie-quote-api.ts#L222) | [app/ie-quote-panel.tsx:195](../../app/ie-quote-panel.tsx#L195) |
| GET | `ie-quotes` | 查询/历史/能力 | [ieQuoteGet:191](../../lib/ie-quote-api.ts#L191) | [app/customer-quote-engineering-panel.tsx:105](../../app/customer-quote-engineering-panel.tsx#L105) |

<a id="module-70"></a>

## IE 报价附件

权限入口：报价可见性、填报权限和可编辑状态。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-quote-attachment` | 查询/历史/能力 | [ieAttachmentGet:20](../../lib/ie-quote-attachment-api.ts#L20) | [app/ie-quote-documents-panel.tsx:42](../../app/ie-quote-documents-panel.tsx#L42) |
| POST | `ie-quote-attachment-bind` | 专用业务动作 | [ieAttachmentPost:31](../../lib/ie-quote-attachment-api.ts#L31) | [app/ie-quote-documents-panel.tsx:55](../../app/ie-quote-documents-panel.tsx#L55) |
| POST | `ie-quote-attachment-remove` | 专用业务动作 | [ieAttachmentPost:31](../../lib/ie-quote-attachment-api.ts#L31) | [app/ie-quote-documents-panel.tsx:55](../../app/ie-quote-documents-panel.tsx#L55) |
| POST | `ie-quote-attachment-upload` | 新增/登记/上传 | [ieAttachmentPost:31](../../lib/ie-quote-attachment-api.ts#L31) | [app/ie-quote-panel.tsx:169](../../app/ie-quote-panel.tsx#L169) |

<a id="module-71"></a>

## IE 供应商价格导入

权限入口：canFillIeQuote、原件与预览归属校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-quote-catalog-import` | 查询/历史/能力 | [iePriceImportGet:31](../../lib/ie-price-import-api.ts#L31) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `ie-quote-catalog-import-commit` | 解析/预览/导入（不能假定无副作用） | [iePriceImportPost:40](../../lib/ie-price-import-api.ts#L40) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| POST | `ie-quote-catalog-import-preview` | 解析/预览/导入（不能假定无副作用） | [iePriceImportPost:40](../../lib/ie-price-import-api.ts#L40) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| GET | `ie-quote-catalog-source` | 查询/历史/能力 | [iePriceImportGet:31](../../lib/ie-price-import-api.ts#L31) | [app/ie-price-library-panel.tsx:238](../../app/ie-price-library-panel.tsx#L238) |

<a id="module-72"></a>

## IE 报价工作簿

权限入口：报价读取、导出及模板配置权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-quote-draft-export` | 读取/文件/导出 | [ieWorkbookGet:39](../../lib/ie-quote-workbook-api.ts#L39) | [app/ie-quote-panel.tsx:182](../../app/ie-quote-panel.tsx#L182) |
| GET | `ie-quote-export` | 读取/文件/导出 | [ieWorkbookGet:39](../../lib/ie-quote-workbook-api.ts#L39) | [app/ie-quote-handoff-panel.tsx:30](../../app/ie-quote-handoff-panel.tsx#L30) |
| GET | `ie-quote-template-file` | 读取/文件/导出 | [ieWorkbookGet:39](../../lib/ie-quote-workbook-api.ts#L39) | [app/ie-quote-originals-panel.tsx:59](../../app/ie-quote-originals-panel.tsx#L59) |
| POST | `ie-quote-template-register` | 新增/登记/上传 | [ieWorkbookPost:70](../../lib/ie-quote-workbook-api.ts#L70) | [app/ie-quote-panel.tsx:77](../../app/ie-quote-panel.tsx#L77) |
| GET | `ie-quote-template-status` | 读取/文件/导出 | [ieWorkbookGet:39](../../lib/ie-quote-workbook-api.ts#L39) | [app/ie-quote-originals-panel.tsx:36](../../app/ie-quote-originals-panel.tsx#L36) |

<a id="module-73"></a>

## IE 报价交接

权限入口：交接可见性、业务推送和接收范围。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-quote-handoff` | 查询/历史/能力 | [ieHandoffGet:10](../../lib/ie-quote-handoff-api.ts#L10) | [app/ie-quote-handoff-panel.tsx:19](../../app/ie-quote-handoff-panel.tsx#L19) |
| POST | `ie-quote-handoff` | 专用业务动作 | [ieHandoffPost:16](../../lib/ie-quote-handoff-api.ts#L16) | [app/ie-quote-handoff-panel.tsx:19](../../app/ie-quote-handoff-panel.tsx#L19) |
| POST | `ie-quote-handoff-accept` | 专用业务动作 | [ieHandoffPost:16](../../lib/ie-quote-handoff-api.ts#L16) | [app/ie-quote-handoff-panel.tsx:29](../../app/ie-quote-handoff-panel.tsx#L29) |
| GET | `ie-quote-handoffs` | 查询/历史/能力 | [ieHandoffGet:10](../../lib/ie-quote-handoff-api.ts#L10) | [app/ie-quote-handoff-panel.tsx:28](../../app/ie-quote-handoff-panel.tsx#L28) |

<a id="module-74"></a>

## IE 报价通知

权限入口：报价可见性、通知目标与推送资格。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-quote-notification-history` | 查询/历史/能力 | [ieQuoteNotificationGet:32](../../lib/ie-quote-notification-api.ts#L32) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ie-quote-notification-preview` | 查询/历史/能力 | [ieQuoteNotificationGet:32](../../lib/ie-quote-notification-api.ts#L32) | [app/ie-quote-notification-panel.tsx:29](../../app/ie-quote-notification-panel.tsx#L29) |
| POST | `ie-quote-notification-push` | 专用业务动作 | [ieQuoteNotificationPost:41](../../lib/ie-quote-notification-api.ts#L41) | [app/ie-quote-notification-panel.tsx:33](../../app/ie-quote-notification-panel.tsx#L33) |

<a id="module-75"></a>

## 成员通知邮箱

权限入口：成员邮箱配置权限与管理员角色。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ie-quote-notification-mailbox` | 专用业务动作 | [memberNotificationMailboxPost:18](../../lib/member-notification-mailboxes.ts#L18) | [app/ie-quote-notification-panel.tsx:32](../../app/ie-quote-notification-panel.tsx#L32) |
| POST | `member-notification-mailbox` | 专用业务动作 | [memberNotificationMailboxPost:18](../../lib/member-notification-mailboxes.ts#L18) | [app/member-notification-mailbox.tsx:66](../../app/member-notification-mailbox.tsx#L66) |
| GET | `member-notification-mailboxes` | 查询/历史/能力 | [memberNotificationMailboxGet:13](../../lib/member-notification-mailboxes.ts#L13) | [app/member-notification-mailbox.tsx:38](../../app/member-notification-mailbox.tsx#L38) |

<a id="module-76"></a>

## IE 供应商依据

权限入口：canReadIeSupplierEvidence 与报价填报权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-supplier-evidence` | 查询/历史/能力 | [ieSupplierEvidenceGet:45](../../lib/ie-supplier-evidence.ts#L45) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `ie-supplier-evidence-list` | 查询/历史/能力 | [ieSupplierEvidenceGet:45](../../lib/ie-supplier-evidence.ts#L45) | [app/ie-supplier-evidence-panel.tsx:23](../../app/ie-supplier-evidence-panel.tsx#L23) |
| POST | `ie-supplier-evidence-upload` | 新增/登记/上传 | [ieSupplierEvidencePost:56](../../lib/ie-supplier-evidence.ts#L56) | [app/ie-supplier-evidence-panel.tsx:26](../../app/ie-supplier-evidence-panel.tsx#L26) |

<a id="module-77"></a>

## 金蝶销售订单

权限入口：内部角色、客户和业务组范围、备单与上传确认权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `kingdee-sales-confirm` | 专用业务动作 | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:109](../../app/kingdee-sales-panel.tsx#L109) |
| GET | `kingdee-sales-data` | 查询/历史/能力 | [kingdeeSalesGet:67](../../lib/kingdee-sales-api.ts#L67) | [app/kingdee-sales-panel.tsx:48](../../app/kingdee-sales-panel.tsx#L48) |
| GET | `kingdee-sales-export` | 读取/文件/导出 | [kingdeeSalesGet:67](../../lib/kingdee-sales-api.ts#L67) | [app/kingdee-sales-panel.tsx:73](../../app/kingdee-sales-panel.tsx#L73) |
| POST | `kingdee-sales-prepare` | 专用业务动作 | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:91](../../app/kingdee-sales-panel.tsx#L91) |
| POST | `kingdee-sales-reconcile` | 专用业务动作 | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:67](../../app/kingdee-sales-panel.tsx#L67) |
| POST | `kingdee-sales-save` | 保存（具体新增/修改见实现） | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:101](../../app/kingdee-sales-panel.tsx#L101) |
| POST | `kingdee-sales-source-commit` | 解析/预览/导入（不能假定无副作用） | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:90](../../app/kingdee-sales-panel.tsx#L90) |
| GET | `kingdee-sales-source-file` | 读取/文件/导出 | [kingdeeSalesGet:67](../../lib/kingdee-sales-api.ts#L67) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `kingdee-sales-source-preview` | 解析/预览/导入（不能假定无副作用） | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:80](../../app/kingdee-sales-panel.tsx#L80) |
| GET | `kingdee-sales-source-template` | 读取/文件/导出 | [kingdeeSalesGet:67](../../lib/kingdee-sales-api.ts#L67) | [app/kingdee-sales-panel.tsx:89](../../app/kingdee-sales-panel.tsx#L89) |
| POST | `kingdee-sales-upload` | 新增/登记/上传 | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:67](../../app/kingdee-sales-panel.tsx#L67) |
| POST | `kingdee-sales-validate` | 专用业务动作 | [kingdeeSalesPost:96](../../lib/kingdee-sales-api.ts#L96) | [app/kingdee-sales-panel.tsx:101](../../app/kingdee-sales-panel.tsx#L101) |

<a id="module-78"></a>

## 金蝶供应商来源目录

权限入口：有效 PMC 或管理员、全部业务范围与账套绑定。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `kingdee-supplier-catalog` | 查询/历史/能力 | [kingdeeSupplierCatalogGet:99](../../lib/kingdee-supplier-catalog.ts#L99) | [app/kingdee-supplier-catalog-panel.tsx:28](../../app/kingdee-supplier-catalog-panel.tsx#L28) |
| GET | `kingdee-supplier-catalog-result` | 查询/历史/能力 | [kingdeeSupplierCatalogGet:99](../../lib/kingdee-supplier-catalog.ts#L99) | [app/kingdee-supplier-catalog-panel.tsx:39](../../app/kingdee-supplier-catalog-panel.tsx#L39) |
| POST | `kingdee-supplier-catalog-sync` | 专用业务动作 | [kingdeeSupplierCatalogPost:169](../../lib/kingdee-supplier-catalog.ts#L169) | [app/kingdee-supplier-catalog-panel.tsx:41](../../app/kingdee-supplier-catalog-panel.tsx#L41) |

<a id="module-79"></a>

## 金蝶供应商连接检查

权限入口：有效 PMC 或管理员、全部业务范围。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `kingdee-supplier-diagnostic` | 查询/历史/能力 | [kingdeeSupplierDiagnosticGet:18](../../lib/kingdee-supplier-diagnostic.ts#L18) | [app/supplier-import-panel.tsx:42](../../app/supplier-import-panel.tsx#L42) |

<a id="module-80"></a>

## MES 报工看板

权限入口：订单与报工可见范围、刷新权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `mes-dashboard-data` | 查询/历史/能力 | [mesDashboardGet:105](../../lib/mes-dashboard-api.ts#L105) | [app/mes-dashboard-panel.tsx:593](../../app/mes-dashboard-panel.tsx#L593) |

<a id="module-81"></a>

## 金属外发与结算

权限入口：metalPermissions、订单范围及操作、价格、结算权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `metal-adjustment-approve` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:101](../../app/metal-outsourcing-panel.tsx#L101) |
| POST | `metal-adjustment-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:98](../../app/metal-outsourcing-panel.tsx#L98) |
| POST | `metal-bom-approve` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:101](../../app/metal-outsourcing-panel.tsx#L101) |
| POST | `metal-bom-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:77](../../app/metal-outsourcing-panel.tsx#L77) |
| POST | `metal-bom-retire` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:130](../../app/metal-outsourcing-panel.tsx#L130) |
| POST | `metal-correction` | 修改/关联/指派 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:100](../../app/metal-outsourcing-panel.tsx#L100) |
| POST | `metal-delivery-cancel` | 取消/回收/归档/恢复等状态动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:136](../../app/metal-outsourcing-panel.tsx#L136) |
| POST | `metal-delivery-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:76](../../app/metal-outsourcing-panel.tsx#L76) |
| POST | `metal-delivery-dispatch` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:101](../../app/metal-outsourcing-panel.tsx#L101) |
| POST | `metal-delivery-sign` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:91](../../app/metal-outsourcing-panel.tsx#L91) |
| POST | `metal-demand-cancel` | 取消/回收/归档/恢复等状态动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:132](../../app/metal-outsourcing-panel.tsx#L132) |
| POST | `metal-demand-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:85](../../app/metal-outsourcing-panel.tsx#L85) |
| POST | `metal-disposition-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:99](../../app/metal-outsourcing-panel.tsx#L99) |
| POST | `metal-issue-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:95](../../app/metal-outsourcing-panel.tsx#L95) |
| POST | `metal-job-cancel` | 取消/回收/归档/恢复等状态动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:136](../../app/metal-outsourcing-panel.tsx#L136) |
| POST | `metal-job-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:75](../../app/metal-outsourcing-panel.tsx#L75) |
| POST | `metal-job-release` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:88](../../app/metal-outsourcing-panel.tsx#L88) |
| GET | `metal-outsourcing` | 查询/历史/能力 | [metalOutsourcingGet:59](../../lib/metal-outsourcing-api.ts#L59) | [app/metal-outsourcing-panel.tsx:55](../../app/metal-outsourcing-panel.tsx#L55) |
| POST | `metal-part-save` | 保存（具体新增/修改见实现） | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:82](../../app/metal-outsourcing-panel.tsx#L82) |
| POST | `metal-payment-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:97](../../app/metal-outsourcing-panel.tsx#L97) |
| POST | `metal-plan-cancel` | 取消/回收/归档/恢复等状态动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:130](../../app/metal-outsourcing-panel.tsx#L130) |
| POST | `metal-plan-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:84](../../app/metal-outsourcing-panel.tsx#L84) |
| POST | `metal-quality-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:93](../../app/metal-outsourcing-panel.tsx#L93) |
| POST | `metal-quote-approve` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:101](../../app/metal-outsourcing-panel.tsx#L101) |
| POST | `metal-quote-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:74](../../app/metal-outsourcing-panel.tsx#L74) |
| POST | `metal-quote-retire` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:134](../../app/metal-outsourcing-panel.tsx#L134) |
| POST | `metal-receipt-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:92](../../app/metal-outsourcing-panel.tsx#L92) |
| POST | `metal-rework-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:94](../../app/metal-outsourcing-panel.tsx#L94) |
| POST | `metal-settlement-cancel` | 取消/回收/归档/恢复等状态动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:150](../../app/metal-outsourcing-panel.tsx#L150) |
| POST | `metal-settlement-confirm` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:101](../../app/metal-outsourcing-panel.tsx#L101) |
| POST | `metal-settlement-create` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:96](../../app/metal-outsourcing-panel.tsx#L96) |
| POST | `metal-stock-add` | 新增/登记/上传 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:89](../../app/metal-outsourcing-panel.tsx#L89) |
| POST | `metal-stock-confirm` | 专用业务动作 | [metalOutsourcingPost:62](../../lib/metal-outsourcing-api.ts#L62) | [app/metal-outsourcing-panel.tsx:101](../../app/metal-outsourcing-panel.tsx#L101) |

<a id="module-82"></a>

## 外发资料目录

权限入口：目录读取、维护、部门配置与管理员授权。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `outsourcing-catalog` | 查询/历史/能力 | [outsourcingCatalogGet:21](../../lib/outsourcing-catalog-api.ts#L21) | [app/outsourcing-catalog-panel.tsx:34](../../app/outsourcing-catalog-panel.tsx#L34) |
| POST | `outsourcing-catalog-department-setting` | 专用业务动作 | [outsourcingCatalogPost:34](../../lib/outsourcing-catalog-api.ts#L34) | [app/outsourcing-catalog-panel.tsx:60](../../app/outsourcing-catalog-panel.tsx#L60) |
| POST | `outsourcing-catalog-grant` | 专用业务动作 | [outsourcingCatalogPost:34](../../lib/outsourcing-catalog-api.ts#L34) | [app/outsourcing-catalog-panel.tsx:61](../../app/outsourcing-catalog-panel.tsx#L61) |
| GET | `outsourcing-catalog-history` | 查询/历史/能力 | [outsourcingCatalogGet:21](../../lib/outsourcing-catalog-api.ts#L21) | [app/outsourcing-catalog-panel.tsx:37](../../app/outsourcing-catalog-panel.tsx#L37) |
| POST | `outsourcing-catalog-import-commit` | 解析/预览/导入（不能假定无副作用） | [outsourcingCatalogPost:34](../../lib/outsourcing-catalog-api.ts#L34) | [app/outsourcing-catalog-import-panel.tsx:11](../../app/outsourcing-catalog-import-panel.tsx#L11) |
| POST | `outsourcing-catalog-import-preview` | 解析/预览/导入（不能假定无副作用） | [outsourcingCatalogPost:34](../../lib/outsourcing-catalog-api.ts#L34) | [app/outsourcing-catalog-import-panel.tsx:9](../../app/outsourcing-catalog-import-panel.tsx#L9) |
| POST | `outsourcing-catalog-save` | 保存（具体新增/修改见实现） | [outsourcingCatalogPost:34](../../lib/outsourcing-catalog-api.ts#L34) | [app/outsourcing-catalog-panel.tsx:59](../../app/outsourcing-catalog-panel.tsx#L59) |

<a id="module-83"></a>

## 外发原工作簿

权限入口：在职内部身份、原件可见性与管理员归档授权。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `outsourcing-workbook-access` | 专用业务动作 | [outsourcingWorkbookPost:59](../../lib/outsourcing-workbook-api.ts#L59) | [app/outsourcing-workbook-panel.tsx:47](../../app/outsourcing-workbook-panel.tsx#L47) |
| GET | `outsourcing-workbook-file` | 读取/文件/导出 | [outsourcingWorkbookGet:49](../../lib/outsourcing-workbook-api.ts#L49) | [app/outsourcing-workbook-panel.tsx:57](../../app/outsourcing-workbook-panel.tsx#L57) |
| GET | `outsourcing-workbook-sheet` | 查询/历史/能力 | [outsourcingWorkbookGet:49](../../lib/outsourcing-workbook-api.ts#L49) | [app/metal-history-panel.tsx:12](../../app/metal-history-panel.tsx#L12) |
| POST | `outsourcing-workbook-upload` | 新增/登记/上传 | [outsourcingWorkbookPost:59](../../lib/outsourcing-workbook-api.ts#L59) | [app/metal-statement-panel.tsx:20](../../app/metal-statement-panel.tsx#L20) |
| GET | `outsourcing-workbooks` | 查询/历史/能力 | [outsourcingWorkbookGet:49](../../lib/outsourcing-workbook-api.ts#L49) | [app/metal-history-panel.tsx:10](../../app/metal-history-panel.tsx#L10) |

<a id="module-84"></a>

## 收款凭证收件箱

权限入口：收款台账读取、凭证访问与上传权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `payment-proof-file` | 读取/文件/导出 | [proofInboxGet:18](../../lib/payment-proof-inbox.ts#L18) | [app/payment-proof-inbox-panel.tsx:10](../../app/payment-proof-inbox-panel.tsx#L10) |
| GET | `payment-proof-inbox` | 查询/历史/能力 | [proofInboxGet:18](../../lib/payment-proof-inbox.ts#L18) | [app/payment-proof-inbox-panel.tsx:8](../../app/payment-proof-inbox-panel.tsx#L8) |
| POST | `payment-proof-upload` | 新增/登记/上传 | [proofInboxPost:31](../../lib/payment-proof-inbox.ts#L31) | [app/payment-proof-inbox-panel.tsx:10](../../app/payment-proof-inbox-panel.tsx#L10) |

<a id="module-85"></a>

## 生产报工与更正

权限入口：在职员工、订单可见性、可编辑字段及审核关联权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `production-report-action` | 专用业务动作 | [productionWorkspacePost:53](../../lib/production-workspace-api.ts#L53) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `production-workspace-data` | 查询/历史/能力 | [productionWorkspaceGet:38](../../lib/production-workspace-api.ts#L38) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `production-workspace-history` | 查询/历史/能力 | [productionWorkspaceGet:38](../../lib/production-workspace-api.ts#L38) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-86"></a>

## 询报价需求

权限入口：客户、询价可见性、发起、编辑和转报价权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `quote-request-data` | 查询/历史/能力 | [quoteRequestGet:73](../../lib/quote-request-api.ts#L73) | [app/quote-request-panel.tsx:37](../../app/quote-request-panel.tsx#L37) |
| GET | `quote-request-detail` | 查询/历史/能力 | [quoteRequestGet:73](../../lib/quote-request-api.ts#L73) | [app/quote-request-panel.tsx:38](../../app/quote-request-panel.tsx#L38) |
| GET | `quote-request-file` | 读取/文件/导出 | [quoteRequestGet:73](../../lib/quote-request-api.ts#L73) | [app/quote-request-panel.tsx:94](../../app/quote-request-panel.tsx#L94) |
| POST | `quote-request-remove-attachment` | 新增/登记/上传 | [quoteRequestPost:107](../../lib/quote-request-api.ts#L107) | [app/quote-request-panel.tsx:59](../../app/quote-request-panel.tsx#L59) |
| POST | `quote-request-save` | 保存（具体新增/修改见实现） | [quoteRequestPost:107](../../lib/quote-request-api.ts#L107) | [app/quote-request-panel.tsx:56](../../app/quote-request-panel.tsx#L56) |
| POST | `quote-request-start` | 专用业务动作 | [quoteRequestPost:107](../../lib/quote-request-api.ts#L107) | [app/quote-tasks-panel.tsx:44](../../app/quote-tasks-panel.tsx#L44) |
| POST | `quote-request-submit` | 专用业务动作 | [quoteRequestPost:107](../../lib/quote-request-api.ts#L107) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `quote-request-upload` | 新增/登记/上传 | [quoteRequestPost:107](../../lib/quote-request-api.ts#L107) | [app/quote-request-panel.tsx:58](../../app/quote-request-panel.tsx#L58) |

<a id="module-87"></a>

## 收款台账

权限入口：canReadReceiptLedger、登记维护与确认权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `receipt-ledger-confirm` | 专用业务动作 | [receiptLedgerPost:26](../../lib/receipt-ledger.ts#L26) | [app/receipt-ledger-panel.tsx:90](../../app/receipt-ledger-panel.tsx#L90) |
| GET | `receipt-ledger-data` | 查询/历史/能力 | [receiptLedgerGet:20](../../lib/receipt-ledger.ts#L20) | [app/receipt-ledger-panel.tsx:63](../../app/receipt-ledger-panel.tsx#L63) |
| POST | `receipt-ledger-register` | 新增/登记/上传 | [receiptLedgerPost:26](../../lib/receipt-ledger.ts#L26) | [app/receipt-ledger-panel.tsx:89](../../app/receipt-ledger-panel.tsx#L89) |
| POST | `receipt-ledger-save` | 保存（具体新增/修改见实现） | [receiptLedgerPost:26](../../lib/receipt-ledger.ts#L26) | [app/receipt-ledger-panel.tsx:94](../../app/receipt-ledger-panel.tsx#L94) |

<a id="module-88"></a>

## 供应商档案导入

权限入口：有效供应商管理角色、全部业务范围与导入来源校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `supplier-import-commit` | 解析/预览/导入（不能假定无副作用） | [supplierImportPost:46](../../lib/supplier-import-api.ts#L46) | [app/supplier-import-panel.tsx:37](../../app/supplier-import-panel.tsx#L37) |
| POST | `supplier-import-preview` | 解析/预览/导入（不能假定无副作用） | [supplierImportPost:46](../../lib/supplier-import-api.ts#L46) | [app/supplier-import-panel.tsx:32](../../app/supplier-import-panel.tsx#L32) |
| GET | `supplier-import-source` | 查询/历史/能力 | [supplierImportGet:33](../../lib/supplier-import-api.ts#L33) | [app/supplier-import-panel.tsx:23](../../app/supplier-import-panel.tsx#L23) |
| GET | `supplier-import-sources` | 查询/历史/能力 | [supplierImportGet:33](../../lib/supplier-import-api.ts#L33) | [app/supplier-import-panel.tsx:22](../../app/supplier-import-panel.tsx#L22) |

<a id="module-89"></a>

## 工作台任务与责任分配

权限入口：内部身份、订单可见性、可跟进字段与指派权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `workspace-comment-save` | 保存（具体新增/修改见实现） | [workspaceToolsPost:39](../../lib/workspace-tools-api.ts#L39) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `workspace-owner-assign` | 修改/关联/指派 | [workspaceToolsPost:39](../../lib/workspace-tools-api.ts#L39) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `workspace-owner-preview` | 解析/预览/导入（不能假定无副作用） | [workspaceToolsPost:39](../../lib/workspace-tools-api.ts#L39) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `workspace-report-file-info` | 读取/文件/导出 | [workspaceToolsGet:32](../../lib/workspace-tools-api.ts#L32) | 未找到精确静态引用；不能据此认定未使用 |
| POST | `workspace-task-action` | 专用业务动作 | [workspaceToolsPost:39](../../lib/workspace-tools-api.ts#L39) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `workspace-tools-data` | 查询/历史/能力 | [workspaceToolsGet:32](../../lib/workspace-tools-api.ts#L32) | 未找到精确静态引用；不能据此认定未使用 |
| GET | `workspace-tools-history` | 查询/历史/能力 | [workspaceToolsGet:32](../../lib/workspace-tools-api.ts#L32) | 未找到精确静态引用；不能据此认定未使用 |

<a id="module-90"></a>

## IE 工序设置

权限入口：报价来源、编辑权限、签审身份与版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-process-settings` | 查询/历史/能力 | [ieProcessSettings:147](../../lib/ie-source-process-api.ts#L147) | [app/ie-desk-labor-templates.tsx:50](../../app/ie-desk-labor-templates.tsx#L50) |
| POST | `ie-process-settings-save` | 保存（具体新增/修改见实现） | [saveIeProcessSettings:157](../../lib/ie-source-process-api.ts#L157) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |

<a id="module-91"></a>

## IE 供应商目录

权限入口：核价填报权限、业务组范围和供应商管理字段权限。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-supplier-directory` | 查询/历史/能力 | [ieSupplierDirectory:45](../../lib/ie-supplier-directory.ts#L45) | [app/ie-desk-rfq-suppliers.tsx:54](../../app/ie-desk-rfq-suppliers.tsx#L54) |

<a id="module-92"></a>

## IE 报价资料管理与交接

权限入口：报价范围、来源版本、管理权限与交接包复核。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| POST | `ie-desk-manage` | 专用业务动作 | [manageIeDesk:311](../../lib/ie-desk-management-api.ts#L311) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| GET | `ie-desk-package` | 查询/历史/能力 | [exportIeDesk:232](../../lib/ie-desk-management-api.ts#L232) | [app/ie-desk-dialog.tsx:235](../../app/ie-desk-dialog.tsx#L235) |

<a id="module-93"></a>

## IE 报价工作台文件

权限入口：来源款色、附件归属、版本及原件完整性。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-desk-files` | 读取/文件/导出 | [readDeskFiles:24](../../lib/ie-desk-files-api.ts#L24) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| POST | `ie-desk-files` | 专用业务动作 | [saveDeskFiles:39](../../lib/ie-desk-files-api.ts#L39) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |

<a id="module-94"></a>

## IE 报价审批与输出核对

权限入口：来源范围、审批身份、状态和报价版本。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-desk-flow` | 查询/历史/能力 | [readFlow:72](../../lib/ie-desk-flow-api.ts#L72) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| POST | `ie-desk-flow` | 专用业务动作 | [saveFlow:77](../../lib/ie-desk-flow-api.ts#L77) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| POST | `ie-desk-output` | 专用业务动作 | [checkDeskOutput:120](../../lib/ie-desk-flow-api.ts#L120) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |

<a id="module-95"></a>

## IE 通用用料表

权限入口：报价访问范围，管理员维护及版本校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-desk-catalog` | 查询/历史/能力 | [readPlans:14](../../lib/ie-desk-catalog-api.ts#L14) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |
| POST | `ie-desk-catalog` | 专用业务动作 | [savePlans:18](../../lib/ie-desk-catalog-api.ts#L18) | [app/business-team-client.ts:28](../../app/business-team-client.ts#L28) |

<a id="module-96"></a>

## SRM 询价与报价

权限入口：内部核价来源和工作组范围，外部报价授权、企业邀请、附件与提交版本分别校验。

| 方法 | action | 动作索引 | 处理器证据 | 页面引用示例 |
| --- | --- | --- | --- | --- |
| GET | `ie-srm-data` | 查询/历史/能力 | [srmGet:26](../../lib/srm-api.ts#L26) | [app/ie-srm-dialog.tsx:19](../../app/ie-srm-dialog.tsx#L19) |
| POST | `ie-srm-draft` | 专用业务动作 | [srmPost:36](../../lib/srm-api.ts#L36) | [app/business-team-client.ts:29](../../app/business-team-client.ts#L29) |
| GET | `ie-srm-file` | 读取/文件/导出 | [srmGet:26](../../lib/srm-api.ts#L26) | [app/ie-srm-dialog.tsx:54](../../app/ie-srm-dialog.tsx#L54) |
| POST | `ie-srm-publish` | 专用业务动作 | [srmPost:36](../../lib/srm-api.ts#L36) | [app/business-team-client.ts:29](../../app/business-team-client.ts#L29) |
| POST | `ie-srm-upload` | 新增/登记/上传 | [srmPost:36](../../lib/srm-api.ts#L36) | [app/business-team-client.ts:29](../../app/business-team-client.ts#L29) |
| GET | `srm-data` | 查询/历史/能力 | [srmGet:26](../../lib/srm-api.ts#L26) | [app/srm-workspace.tsx:45](../../app/srm-workspace.tsx#L45) |
| GET | `srm-file` | 读取/文件/导出 | [srmGet:26](../../lib/srm-api.ts#L26) | [app/srm-quote.tsx:203](../../app/srm-quote.tsx#L203) |
| POST | `srm-save` | 保存（具体新增/修改见实现） | [srmPost:36](../../lib/srm-api.ts#L36) | [app/srm-quote.tsx:21](../../app/srm-quote.tsx#L21) |
| POST | `srm-submit` | 专用业务动作 | [srmPost:36](../../lib/srm-api.ts#L36) | [app/srm-quote.tsx:21](../../app/srm-quote.tsx#L21) |

## 静态核对

- 追踪 170 个方法/处理器组合；支持字面量、允许列表、前缀拼接、后缀分发、schema 键和动作映射。
- 无法解析的允许列表：0；页面直接工作区 URL 未匹配项：0。
- 另有 4 组页面动态拼接前缀，已单列到 JSON 的 dynamicClientPrefixes；它们不计为未匹配完整路径，也不构成逐参数运行验收。
- 完整分发链、全部证据和引用位置、参与扫描文件的 SHA-256 见同目录 JSON。源码按 UTF-8、CRLF 统一为 LF 后计算哈希，不含业务记录。
- 不是通用 TypeScript 控制流证明器；新增分发写法、动态调用及运行环境差异仍需人工核对。本次未调用业务接口或运行旧维护脚本。
