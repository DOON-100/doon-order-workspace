import {analyze,salesDate,translateOrderNoteForEnglish,validSalesDate,type SalesDraft} from './sales-order-entry'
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
export type OrderSheet = {columns:Field[];rows:Cell[][]}
const parts = new Map(pOptions.map(part=>[part.code,part]))
const kingdeeKeys = ['billno','billdate','customer','salesperson','currency','exchangerate','transtype','materialCode',
  'unit','qty','price','cess','isFree','deliverydate','custbillno']
const kingdeeWidths = [20,15,18,16,14,10,14,38,10,12,13,14,11,16,20]
const kingdeeFields:Field[] = KINGDEE_SALES_TEMPLATE_HEADERS.map((label,i)=>({key:kingdeeKeys[i],label,width:kingdeeWidths[i]}))

export function salesOrderNoteText(text:string,kind:SheetKind,report:Analysis) {
  return kind==='customer' && report.format.datedUrgency ? translateOrderNoteForEnglish(text) : text
}

function orderColumns({resolved,pColumns}:Analysis,english:boolean,legacy=false) {
  const fields:Field[] = []
  const hasPart = (code:string) => legacy || resolved.some(row=>!!row.pFields[code]?.trim())
  function column(key:string,zh:string,en:string,width:number) {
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
  if (legacy || !resolved.length || resolved.some(row=>!!row.model.trim())) column('model','客款号','Model Code',12)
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

function plusDays(value:string,days:number) {
  if (!validSalesDate(value)) return ''
  const date = new Date(value+'T00:00:00Z')
  date.setUTCDate(date.getUTCDate()+days)
  return date.toISOString().slice(0,10)
}

export function kingdeeDeliveryDate(billDate:string,delivery:string,urgent:boolean,today=salesDate()) {
  const clean = delivery.replace(/^加急\s*/,'').trim()
  const cap = plusDays(billDate,105)
  if (validSalesDate(clean)) return clean<cap ? clean:cap
  if (urgent) return plusDays(today,10)
  return cap
}

function buildSheet(report:Analysis,draft:SalesDraft,kind:SheetKind,glossary:Record<string,string>,account:KingdeeAccount='doon'):OrderSheet {
  const {outputOrder:order,resolved,format} = report
  const today = salesDate(order.reviewedAt ? new Date(order.reviewedAt) : new Date())
  const english = kind==='customer', moni = account==='moni', legacy = format.legacyLayout
  const columns = kind==='kingdee'?kingdeeFields:orderColumns(report,english,legacy)
  function partValue(line:Item,code:string) {
    const raw = line.pFields[code]
    if (!raw) return '/'
    if (isTbc(raw)) return english?'TBC':'待复'
    const id = zhKey(line.sourceRow,code)
    if (english) {
      if (legacy) return raw==='白片'?'Demo Lens':raw==='太阳片'?'Sun Lens':raw
      const override = draft.enOverrides?.[id]?.trim()
      if (override && (format.version===1 || validEnTranslation(raw,override))) return override
      return translateToEnglish(raw,glossary,format.version===1?'v1':'current').value
    }
    const override = draft.zhOverrides[id]?.trim()
    if (override && (format.version===1 || validZhTranslation(raw,override))) return override
    return translate(raw,glossary).value
  }

  function materialCode(line:Item) {
    if (!order.styleCode || !line.material || !order.customer || !line.drawing.trim() || !line.color.trim()) return ''
    const metal = /^(?:TI(?:\+AC)?|SS|CP|GJ-TI|MU\+SS)$/.test(line.material)
    const priority = metal?['P1','P10','P56']:['P10','P1','P56']
    const color = priority.find(code=>line.pFields[code] && !/^[-—–/]+$/.test(line.pFields[code]))
    const segments = [order.styleCode,line.material,order.customer,line.drawing,line.model,color?partValue(line,color):'',line.color]
    return segments.map(text=>text.normalize('NFKC').replace(/\s+/g,'')).filter(Boolean).join('-')
  }

  const rows = resolved.map(line=>{
    if (kind==='kingdee') {
      const date = kingdeeDeliveryDate(order.billDate,line.requestedDelivery,line.urgent,today)
      const currency = moni ? '美金' : '人民币'
      const rate = moni ? 7 : 1
      const qty = moni ? line.quantity : line.productionQty
      const price = moni ? line.sourcePrice : line.kingdeePrice
      const tax = moni ? 0 : 13
      const custBillNo = format.useProductionNo ? order.po : order.customerPo
      return [order.po,order.billDate,order.customer,order.salesperson,currency,rate,order.transactionType,materialCode(line),
        line.unit,qty,price,tax,line.sourcePrice===0?'是':'否',date,custBillNo]
    }
    const due = line.requestedDelivery
    const values:Record<string,Cell> = {
      item:line.item,image:line.image,drawing:line.drawing,model:line.model,color:line.color,material:line.material,
      sourcePrice:line.sourcePrice,quantity:line.quantity,sourceAmount:line.sourceAmount,productionQty:line.productionQty,
      unit:english?unitNames[line.unit]||line.unit:line.unit,remark:line.remark,
      requestedDelivery:isTbc(due)?(english?'TBC':'待复'):line.urgent&&english?due.replace(/^加急/,'URGENT'):due,
    }
    return columns.map(({key,code})=>code?partValue(line,code):values[key])
  })
  return {columns,rows}
}

export function buildSalesOrderPreview(draft:SalesDraft,kind:SheetKind,glossary=baseGlossary,report=analyze(draft),account:KingdeeAccount='doon') {
  return buildSheet(report,draft,kind,glossary,account)
}

export function buildSalesOrderXlsx(draft:SalesDraft,kind:SheetKind,glossary:Record<string,string>,reviewer:string,account:KingdeeAccount='doon') {
  const report = analyze(draft)
  if (report.issues.length) throw new Error(report.issues[0].text)
  const po = report.outputOrder.po.trim().replace(/[\\/:*?"<>|]/g,'_')
  if (!po || !reviewer.trim()) throw new Error('请先完成开单审核')
  const filename = kind==='kingdee'?(account==='moni'?'销售订单-'+po+'-魔你账套-金蝶导入.xlsx':'销售订单-'+po+'-金蝶导入.xlsx'):'PO#'+po+(kind==='customer'?'-EN':'-PMC')+'.xlsx'
  const rawNote = kind!=='kingdee' && (draft.note?.text.trim() || draft.note?.images.length) ? draft.note : undefined
  const note = rawNote && {...rawNote,text:salesOrderNoteText(rawNote.text,kind,report)}
  const bytes = writeOrderSheet(buildSheet(report,draft,kind,glossary,account),report,kind,reviewer,note,report.format.legacyLayout)
  return {filename,bytes}
}
