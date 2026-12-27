import {
  currentSalesFormatVersion, customerGrades, lensTypes, materials, newLine, newOrder, optionalColumnDefinitions,
  optionalLensMaterials, orderNoteImageLimit, orderNoteTextLimit, orderTypes, qualityGrades, selectedOptionalColumns,
  styleCodes, transactionTypes, unitTypes, type SalesLine, type SalesOrder
} from './sales-order-entry'
import {draftSchema, salesEntryMaxOperations, salesEntryMaxRows} from './sales-order-entry-contract'
import {pOptions} from './sales-order-translate'

const fields=draftSchema.shape
const maxLength=fields.order.shape.po.maxLength
const order=newOrder(),row=newLine()
const choices=(values:string[])=>values.filter(Boolean).map(value=>({value,label:value}))
const labeled=(values:[string,string][])=>values.map(([value,label])=>({value,label}))
const delivery={format:'YYYY-MM-DD',minField:'header.billDate',alternatives:['TBC','加急'],
  rule:'日期不能早于单据日期。待复与同级加急不能同时填写。'}
const text={type:'string',maxLength,writable:true,requiredForApproval:false}
const required={...text,requiredForApproval:true}
const flag={type:'boolean',writable:true,requiredForApproval:false}

// The editor and the rules endpoint use the same writable columns.
const header=[
  {...required,field:'customer',label:'客户编号',writable:false,from:'customers.customerCode'},
  {...required,field:'orderType',label:'订单类别',choices:choices(orderTypes)},
  {...required,field:'styleCode',label:'类别代码',choices:labeled(styleCodes),default:order.styleCode},
  {...required,field:'po',label:'生产单号',format:'YYYY-客户编号-后缀',
    rule:'新建按单据年份和客户自动预填，样板单带 YB-，与大货单共用年度序号。无可续序号时只给前缀，审核前需补全。预填不占号，审核时校验唯一性。保留手填号及修订原号。'},
  {...required,field:'salesperson',label:'业务员',choicesFrom:'customers.salespeople',defaultFrom:'customers.salesName'},
  {...required,field:'billDate',label:'单据日期',format:'YYYY-MM-DD',min:'1900-01-01',defaultFrom:'today(Asia/Shanghai)'},
  {...required,field:'transactionType',label:'业务类型',choices:choices(transactionTypes),default:order.transactionType},
  {...text,field:'customerGrade',label:'客户等级',choices:choices(customerGrades),default:order.customerGrade},
  {...text,field:'qualityGrade',label:'品质等级',choices:choices(qualityGrades),default:order.qualityGrade},
  {...text,field:'customerPo',label:'客户原 PO',rule:'选填。有原单号时从输入文件顶层传入，无原单号时留空。新建时带入，补填不会改写。'},
  {...text,field:'collection',label:'系列'},
  {...text,field:'deliveryDate',label:'默认要求交期',...delivery},
  {...flag,field:'urgent',label:'整单加急',rule:'会联动整单备注，已有备注受原值保护。'}
] satisfies {field:keyof SalesOrder;[key:string]:unknown}[]
const optionalFields=optionalColumnDefinitions.map(({field,zh,en})=>({...text,field,label:zh,en}))
const line=[
  {field:'image',label:'产品图',type:'image',writable:true,requiredForApproval:false},
  {...required,field:'drawing',label:'图纸号'},
  ...optionalFields,
  {...required,field:'material',label:'基材',choices:materials},
  {...text,field:'lensType',label:'镜片类型',choices:labeled(lensTypes),optionalMaterials:optionalLensMaterials,
    rule:'挂架基材（'+optionalLensMaterials.join('、')+'）可不填镜片，其他基材必填。白片对应 P38，太阳片对应 P39。只填其中一列有效原文时可推断类型，不能填写另一类型的镜片色。'},
  {...required,field:'color',label:'度昂色号'},
  {...required,field:'unit',label:'单位',choices:choices(unitTypes),default:row.unit},
  {...required,field:'quantity',label:'数量',format:'integer',min:1,max:1e9,rule:'含损耗生产数量也不能超过 10 亿。'},
  {...required,field:'sourcePrice',label:'美元单价',format:'decimal',currency:'USD',min:0,max:1e9,scale:6,
    rule:'传不带币种符号和千分位的数字字符串，折算人民币单价不能超过 10 亿。'},
  {...text,field:'requestedDelivery',label:'本行交期',...delivery,defaultFrom:'header.deliveryDate'},
  {...flag,field:'urgent',label:'本行加急',default:row.urgent},
  {...text,field:'remark',label:'行备注',maxLength:fields.lines.element.shape.remark.maxLength}
] satisfies {field:keyof SalesLine;[key:string]:unknown}[]

export const writableHeaderFields=new Set<string>(header.filter(c=>c.writable).map(c=>c.field))
export const writableLineFields=new Set<string>(line.filter(c=>c.writable).map(c=>c.field))

export function salesEntryRules(teamId:string) {
  return {
    teamId,schemaVersion:1,salesFormatVersion:currentSalesFormatVersion,
    header,line,note:[
      {...text,field:'text',label:'整单备注',maxLength:orderNoteTextLimit},
      {field:'images',label:'备注图片',type:'image[]',maxItems:orderNoteImageLimit,writable:true,requiredForApproval:false}
    ],
    optionalColumns:{fields:optionalFields,default:[],legacyDefault:selectedOptionalColumns({}),
      rule:'在输入顶层传字段名数组。新建默认全关，补填只增加列，编辑可调整整组。写入时自动启用对应列，有值的列须清空后再取消。仅调整列时传 operations 空数组。均为原文，不翻译。'},
    parts:pOptions,
    partCells:{sheet:'lines',fieldFrom:'parts.code',type:'string',maxLength:fields.lines.element.shape.pFields.valueSchema.maxLength,
      writable:true,channels:['source','zh','en'],defaultChannel:'source',lensCodes:{optical:'P38',sun:'P39'},
      rule:'仅工艺格支持 channel。译文须有对应原文，保留料号和编码。原文已有人工译文时需一并核对。'},
    computed:['sourceAmount','productionQty','lossQty'],
    images:{writable:true,placeholder:'[image]',download:'cell-get',paths:['lines.<rowId>.image','note.images.<index>'],
      firstIndex:1,maxNoteImages:orderNoteImageLimit,mimeTypes:['image/png','image/jpeg'],maxBytes:2*1024*1024,
      file:'相对于输入 JSON 所在目录的图片文件，使用 file 代替 value。',
      fill:'产品图用 lines 的 image 和行 ID。备注图用 note 的 images.1 至 images.4，依次追加。已填图片自动跳过。',
      edit:'替换用 set 和 file，移除用 clear，均需在 expected 指定原图 SHA-256。备注图从最后一张开始移除。'},
    limits:{maxRows:salesEntryMaxRows,maxOperations:salesEntryMaxOperations,minOperations:0,maxRequestBytes:32*1024*1024},
    approval:{minNonEmptyLines:1,layoutReady:true,
      rule:'草稿可暂缺审核必填项。审核前确认表头，逐行检查非空明细及预览返回的 issues。无依据的内容留空，不能用 0 代替未知价格。'},
    lookup:{required:['customerId'],optional:['customerPo','po'],
      rule:'用 customers 确认客户，再用 draft-find 查本人草稿。po 仅传已知完整生产单号查重，不传自动预填号。无单号时列同客户草稿，target 为空须核对候选。明确新建用 newDraft，继续填写用选定草稿的 id 和版本。'},
    operations:{sheets:['header','lines','note'],rowId:'明细用 draft-show 返回的稳定行 UUID，新增行用 new:1 等别名。',
      fill:{ops:['set'],excluded:['header.customerPo'],expectedAllowed:false,
        rule:'已存在的行和表头只补空值，保留已填内容，包括 0 和 false。同一格每批只能操作一次。'},
      edit:{ops:['set','clear'],rule:'改值或清空需传匹配的 expected，清空不传 value。仅在核实原值后使用。'},
      apply:'先预览，核对 previousOptionalColumns、optionalColumns、changes、protected 和 issues。提交使用同一输入、目标版本、预览哈希和唯一请求号。遇到未同步的人工编辑或版本冲突，重新读取并核对。'}
  }
}
