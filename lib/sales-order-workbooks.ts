import {addSalesDays,analyze,optionalColumnDefinitions,salesDate,translateOrderNoteForEnglish,validSalesDate,type SalesDraft} from './sales-order-entry'
import {isTbc,pOptions,translate,translateToEnglish,unitNames,validEnTranslation,validZhTranslation,zhKey} from './sales-order-translate'
import {baseGlossary} from './sales-order-glossary'
import {KINGDEE_SALES_TEMPLATE_HEADERS} from './sales-order-kingdee-fields'
import {writeOrderSheet} from './sales-order-xlsx'

export type SheetKind = 'customer'|'pmc'|'kingdee'
export type KingdeeAccount = 'doon'|'moni'
type Field = {key:string;label:string;width:number;code?:string}
type Cell = string|number|null
type Analysis = ReturnType<typeof analyze>
type Item = Analysis['resolved'][number]
type ItemKey = Exclude<keyof Item,'pFields'|'urgent'>
export type OrderSheet = {columns:Field[];rows:Cell[][]}
const parts = new Map(pOptions.map(part=>[part.code,part]))
const kingdeeKeys = ['billno','billdate','customer','salesperson','currency','exchangerate','transtype','materialCode',
  'unit','qty','price','cess','isFree','deliverydate','custbillno']
const kingdeeWidths = [20,15,18,16,14,10,14,38,10,12,13,14,11,16,20]
const kingdeeFields:Field[] = KINGDEE_SALES_TEMPLATE_HEADERS.map((label,i)=>({key:kingdeeKeys[i],label,width:kingdeeWidths[i]}))

export function salesOrderNoteText(text:string,kind:SheetKind,report:Analysis) {
  return kind==='customer' && report.format.datedUrgency ? translateOrderNoteForEnglish(text) : text
}

function orderColumns({resolved,pColumns,optionalColumns,format}:Analysis,english:boolean,legacy=false) {
  const fields:Field[] = []
  const hasPart = (code:string) => legacy || resolved.some(row=>!!row.pFields[code]?.trim())
  function column(key:ItemKey,zh:string,en:string,width:number) {
    fields.push({key,label:english?en:zh,width})
  }
  function part(code:string) {
    if (!hasPart(code)) return
    const item = parts.get(code)!
    fields.push({code,key:code,label:english?item.en:item.zh,width:code==='P67'?12:14})
  }
  column('item','件号','Item',8)
  if (resolved.some(row=>row.image)) column('image','图片','Image',16.5)
  column('drawing','图纸号','Drawing No.',14)
  if (format.version<4) {
    if (legacy || !resolved.length || resolved.some(row=>!!row.model.trim())) column('model','客款号','Model Code',12)
  } else {
    for (const {field,zh,en,width} of optionalColumnDefinitions) {
      if (optionalColumns.includes(field) && resolved.some(row=>row[field]?.trim())) column(field,zh,en,Math.ceil(width/7))
    }
  }
  if (pColumns.includes('P67')) part('P67')
  column('color','度昂色号','Doon Colour Code',11)
  column('material','材料代码','Base Material',11)
  for (const code of pColumns) if (code!=='P67') part(code)
  if (english) {
    column('sourcePrice','','Unit Price (USD)',13)
    column('quantity','','Total Order Qty',12)
    column('sourceAmount','','Total Amount (USD)',15)
  } else {
    if (!legacy) column('quantity','订单数量','',11)
    column('productionQty','生产数量','',11)
  }
  column('unit','单位','Unit',8)
  if (legacy || !resolved.length || resolved.some(row=>!!row.requestedDelivery.trim())) {
    column('requestedDelivery','要求交货期','Requested Delivery',english?15:13)
  }
  if (resolved.some(row=>row.remark.trim())) column('remark','备注','Remark',18)
  if (!english) column('sourcePrice','单价','',12)
  return fields
}

export function kingdeeDeliveryDate(billDate:string,delivery:string,urgent:boolean,today=salesDate()) {
  const clean = delivery.replace(/^加急\s*/,'').trim()
  const cap = addSalesDays(billDate,105,'')
  if (validSalesDate(clean)) return clean<cap ? clean:cap
  return urgent ? addSalesDays(today,10,'') : cap
}

export function buildSalesOrderPreview(draft:SalesDraft,kind:SheetKind,glossary=baseGlossary,report=analyze(draft),account:KingdeeAccount='doon'):OrderSheet {
  const {outputOrder:order,resolved,format} = report
  const today = salesDate(order.reviewedAt ? new Date(order.reviewedAt) : new Date())
  const english = kind==='customer', moni = account==='moni', legacy = format.legacyLayout
  const columns = kind==='kingdee'?kingdeeFields:orderColumns(report,english,legacy)
  function partValue(line:Item,code:string) {
    const raw = line.pFields[code]
    if (!raw) return '/'
    if (isTbc(raw)) return english?'TBC':'待复'
    if (english && legacy) return raw==='白片'?'Demo Lens':raw==='太阳片'?'Sun Lens':raw
    const overrides = english ? draft.enOverrides : draft.zhOverrides
    const override = overrides?.[zhKey(line.sourceRow,code)]?.trim()
    const valid = english ? validEnTranslation : validZhTranslation
    if (override && (format.version===1 || valid(raw,override))) return override
    return english ? translateToEnglish(raw,glossary,format.version===1?'v1':'current').value : translate(raw,glossary).value
  }

  function materialCode(line:Item) {
    if (!order.styleCode || !line.material || !order.customer || !line.drawing.trim() || !line.color.trim()) return ''
    const metal = /^(?:TI(?:\+AC)?|SS|CP|GJ-TI|MU\+SS)$/.test(line.material)
    const priority = metal?['P1','P10','P56']:['P10','P1','P56']
    const color = priority.find(code=>line.pFields[code] && !/^[-—–/]+$/.test(line.pFields[code]))
    const segments = [order.styleCode,line.material,order.customer,line.drawing,line.model,color?partValue(line,color):'',line.color]
    return segments.map(text=>text.normalize('NFKC').replace(/\s+/g,'')).filter(Boolean).join('-')
  }

  const currency = moni ? ['美金',7] : ['人民币',1]
  const custBillNo = format.useProductionNo ? order.po : order.customerPo
  const rows = resolved.map(line=>{
    if (kind==='kingdee') {
      const date = kingdeeDeliveryDate(order.billDate,line.requestedDelivery,line.urgent,today)
      return [order.po,order.billDate,order.customer,order.salesperson,...currency,order.transactionType,materialCode(line),
        line.unit,moni?line.quantity:line.productionQty,moni?line.sourcePrice:line.kingdeePrice,moni?0:13,
        line.sourcePrice===0?'是':'否',date,custBillNo]
    }
    return columns.map(({key,code})=>{
      if (code) return partValue(line,code)
      if (key==='unit' && english) return unitNames[line.unit] || line.unit
      if (key==='requestedDelivery' && english && line.urgent) return line.requestedDelivery.replace(/^加急/,'URGENT')
      if (key==='requestedDelivery' && isTbc(line.requestedDelivery)) return english ? 'TBC' : '待复'
      return line[key as ItemKey]??''
    })
  })
  return {columns,rows}
}

export function buildSalesOrderXlsx(draft:SalesDraft,kind:SheetKind,glossary:Record<string,string>,reviewer:string,account:KingdeeAccount='doon') {
  const report = analyze(draft)
  if (report.issues.length) throw new Error(report.issues[0].text)
  const po = report.outputOrder.po.trim().replace(/[\\/:*?"<>|]/g,'_')
  if (!po || !reviewer.trim()) throw new Error('请先完成开单审核')
  const filename = kind==='kingdee'?(account==='moni'?'销售订单-'+po+'-魔你账套-金蝶导入.xlsx':'销售订单-'+po+'-金蝶导入.xlsx'):'PO#'+po+(kind==='customer'?'-EN':'-PMC')+'.xlsx'
  const rawNote = kind!=='kingdee' && (draft.note?.text.trim() || draft.note?.images.length) ? draft.note : undefined
  const note = rawNote && {...rawNote,text:salesOrderNoteText(rawNote.text,kind,report)}
  const bytes = writeOrderSheet(buildSalesOrderPreview(draft,kind,glossary,report,account),report,kind,reviewer,note)
  return {filename,bytes}
}
