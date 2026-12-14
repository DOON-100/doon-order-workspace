import {isTbc, pOptions, unitNames} from './sales-order-translate'

export type SalesOrder = {
  po: string
  customerPo: string
  customer: string
  salesperson: string
  billDate: string
  deliveryDate: string
  urgent?: boolean
  collection: string
  orderType: string
  transactionType?: string
  styleCode: string
  customerGrade: string
  qualityGrade: string
  reviewedAt?: string
  formatVersion?: number
}

export type SalesLine = {
  image: string
  drawing: string
  model: string
  color: string
  material: string
  lensType: string
  quantity: string
  sourcePrice: string
  unit: string
  requestedDelivery: string
  urgent: boolean
  remark: string
  pFields: Record<string,string>
}

export const orderNoteTextLimit=2000
export const orderNoteImageLimit=4
export const currentSalesFormatVersion=3

export type SalesDraft = {
  note?: {text:string;images:string[]}
  order: SalesOrder
  lines: SalesLine[]
  pColumns: string[]
  /** 录入表末尾自动追加的镜片列，翻单和修订保留位置，导出仍按工艺排序。 */
  autoLensColumns?: string[]
  zhOverrides: Record<string,string>
  enOverrides?: Record<string,string>
  layoutReady: boolean
}

export type Issue = {text:string;field:string;row:number|null}

export const orderTypes = ['样板单', '样板单-翻单', '大货单', '大货单-翻单']
export const transactionTypes = ['赊销','现销']
export const styleCodes: [string,string][] = [['CP','成品'],['BCP','半成品'],['PJ','配件'],['BC','包装材料'],['SB','色办']]
export const lensTypes: [string,string][] = [['optical','白片'],['sun','太阳片']]
export const unitTypes = Object.keys(unitNames)
export const materials = Object.entries({
  AC:'胶架（板料）', TI:'钛架', SS:'不锈钢架', 'AC+TI':'胶配钛', 'TI+AC':'钛配胶',
  'GJ-AC+TI':'挂架胶配钛', 'GJ-AC':'挂架胶', 'GJ-TI':'挂架钛', GJ:'挂架',
  'NJ+CP':'牛角银架', NJ:'牛角架', 'MU+SS':'木配不锈钢架', CP:'银架', PJ:'眼镜架配件'
}).map(([value,label]) => ({value,label}))

export function salesDate(date = new Date()) {
  return date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})
}

export function addSalesDays(baseDate:string,days:number) {
  const base = validSalesDate(baseDate) ? baseDate : salesDate()
  const date = new Date(base+'T00:00:00Z')
  date.setUTCDate(date.getUTCDate()+days)
  return date.toISOString().slice(0,10)
}

export const isUrgentDelivery = (value:string) => /^(?:加急|URGENT)$/i.test(value.trim())

export function formatUrgentNoteLine(deliveryDate:string) {
  const clean = deliveryDate.trim()
  return validSalesDate(clean) ? '加急订单，要求出货日期：'+clean : '加急订单（请补充要求出货日期）'
}

export function syncUrgentNote(note:SalesDraft['note'],urgent:boolean,deliveryDate:string):SalesDraft['note'] {
  const autoPattern = /^(?:加急订单，要求出货日期：\d{4}-\d{2}-\d{2}|加急订单（请补充要求出货日期）|加急订单（\d{4}-\d{2}-\d{2}）)$/
  const lines = note?.text ? note.text.split(/\r?\n/) : []
  const kept = lines.filter(line=>!autoPattern.test(line.trim()))
  if (!urgent && kept.length===lines.length) return note
  if (urgent) kept.push(formatUrgentNoteLine(deliveryDate))
  const text = kept.join('\n'), images = note?.images ?? []
  return text || images.length ? {text,images} : undefined
}

export function translateOrderNoteForEnglish(text:string) {
  return text.split(/\r?\n/).map(line => {
    const trimmed = line.trim()
    const dated = /^加急订单，要求出货日期：(\d{4}-\d{2}-\d{2})$/.exec(trimmed)
    if (dated) return 'URGENT ORDER, Requested Delivery Date: ' + dated[1]
    if (trimmed === '加急订单（请补充要求出货日期）') return 'URGENT ORDER (Requested Delivery Date TBC)'
    const legacy = /^加急订单（(\d{4}-\d{2}-\d{2})）$/.exec(trimmed)
    if (legacy) return 'URGENT ORDER (' + legacy[1] + ')'
    return line
  }).join('\n')
}

export function salesPoPrefix(year:string,customer:string) {
  return customer && /^\d{4}$/.test(year) && year>='1900' ? year+'-'+customer+'-' : ''
}

export function salesPoIssue(po:string,prefix:string) {
  if (!po || po===prefix) return '请补填生产单号末尾的单据序号。'
  if (!po.startsWith(prefix)) return '生产单号须以单据年份和客户编号“'+prefix+'”开头。'
  const digits=po.slice(prefix.length)
  if (!/^\d+$/.test(digits) || !Number.isSafeInteger(Number(digits)) || Number(digits)<1)
    return '生产单号的单据序号须为有效的正整数。'
  return ''
}

export function newOrder(): SalesOrder {
  return {
    po:'', customerPo:'', customer:'', salesperson:'', billDate:salesDate(), deliveryDate:'',
    collection:'', orderType:'', transactionType:transactionTypes[0], styleCode:'CP', customerGrade:'AAA', qualityGrade:'3Q'
  }
}

export function newLine(): SalesLine {
  return {image:'', drawing:'', model:'', color:'', material:'', lensType:'', quantity:'',
    sourcePrice:'', unit:'副', requestedDelivery:'', urgent:false, remark:'', pFields:{}}
}

export function isBlankLine(line:SalesLine) {
  const {urgent,unit,pFields,...values} = line
  return !urgent && !Object.values(values).some(value=>value.trim()) && !Object.values(pFields).some(value=>value.trim())
}

export function parseMaterial(raw:string) {
  const input = raw.trim().normalize('NFKC').toUpperCase().replace(/\s+/g,'')
  const material = input.replace(/(?:[/-]SUN|太阳款?)$/,'')
  const selected = materials.find(m=>m.value===material || m.label.normalize('NFKC')===material)
  return {material:selected?.value || (/^(胶架|板料|ACETATE)$/.test(material) ? 'AC':material),lensType:material===input?'':'sun'}
}

export function normalizeLens(raw:string) {
  const value = raw.trim()
  if (/^(optical|demo|demo\s*lens|白片|光学|光学片)$/i.test(value)) return 'optical'
  if (/^(sun|sun\s*lens|太阳|太阳片)$/i.test(value)) return 'sun'
  return value
}

const unitAliases = new Map<string,string>([
  ...Object.entries(unitNames).map(([zh,en]):[string,string]=>[en,zh]),
  ['PCS','副'],['PC','副'],['付','副'],['PR','对'],['SET','套'],['KITS','套']
])
export function normalizeUnit(raw:string) {
  const value = raw.trim()
  return unitAliases.get(value.toUpperCase()) || value
}

export function normalizeMoney(raw:string) {
  const clean = raw.trim().normalize('NFKC').replace(/^(?:US\$|USD\s*\$?|\$)\s*/i,'')
  return /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(clean) ? clean.replaceAll(',','') : clean
}

function orderQuantity(raw:string) {
  const value = raw.trim()
  const number = Number(value)
  return /^\d+(?:\.0+)?$/.test(value) && number>0 && number<=1e9 ? number:null
}

function usdPrice(raw:string) {
  const value = raw.trim()
  if (!/^(?:\d+|\d*\.\d{1,6}0*)$/.test(value)) return null
  const number = Number(value)
  return number <= 1e9 ? number : null
}

function micros(value:number) {
  return BigInt(value.toFixed(6).replace('.',''))
}

function amountCents(quantity:number,price:number) {
  return (BigInt(quantity)*micros(price)+BigInt(5000))/BigInt(10000)
}

export function doonUnitPrice(usd:number|null) {
  if (usd===null) return null
  const conversion = micros(usd)*BigInt(7)*BigInt(89)
  return Number((conversion+BigInt(5000))/BigInt(10000))/10000
}

export function lineAmount(line:SalesLine) {
  const qty = orderQuantity(line.quantity), price = usdPrice(line.sourcePrice)
  if (qty===null || price===null) return null
  const cents = amountCents(qty,price)
  return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents)/100 : null
}

const bands = [[50,5,0],[100,8,0],[200,10,0],[300,0,50],[500,0,40],[1000,0,30],[2000,0,20],[3000,0,10],[4499,0,8],[Infinity,0,6]]

export function calcProductionQty(orderType:string, quantity:number|null) {
  if (quantity===null || !Number.isInteger(quantity) || quantity<=0) return {productionQty:null,lossQty:null,lossRule:''}
  const [,fixed,perThousand] = bands.find(([max])=>quantity<=max)!
  const sample = orderType.startsWith('样板') && quantity<5
  const lossQty = sample ? 5-quantity : fixed || Math.ceil(quantity*perThousand/1000)
  const productionQty = Number((quantity+lossQty).toFixed(6))
  const rule = sample ? '样板单补至5副' : fixed ? '固定+'+fixed+'副' : '加'+(perThousand/10)+'%'
  return {productionQty,lossQty,lossRule:rule+'（'+quantity+' + '+lossQty+' = '+productionQty+'）'}
}

export function lensTypeFor(line:SalesLine,columns:string[]) {
  if (line.lensType) return line.lensType
  const specified = (key:string)=>columns.includes(key) && !/^(?:[-—–/]+)?$/.test((line.pFields[key] || '').trim())
  const optical = specified('P38'), sun = specified('P39')
  return optical === sun ? '' : optical ? 'optical':'sun'
}

export function inactiveLensColor(field:string,lensType:string) {
  return field==='P38' && lensType==='sun' || field==='P39' && lensType==='optical'
}

export function validSalesDate(value:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value<'1900-01-01') return false
  const date = new Date(value+'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value
}

// 过渡版本共用同一个格式号，只按快照中当时新增的字段识别，不能用审核日期猜测部署时间。
function salesFormat({order,enOverrides}:SalesDraft) {
  const version = order.reviewedAt ? order.formatVersion ?? 1 : currentSalesFormatVersion
  const datedUrgency = version>=3 || (version===2 && order.urgent!==undefined)
  return {
    version,
    legacyLayout:version===1 && enOverrides===undefined,
    datedUrgency,
    useProductionNo:datedUrgency || (version===2 && isUrgentDelivery(order.deliveryDate))
  }
}

function resolveLineDelivery(line:SalesLine,order:SalesOrder,format:ReturnType<typeof salesFormat>) {
  const value = line.requestedDelivery.trim()
  const headerUrgent = !!order.urgent || isUrgentDelivery(order.deliveryDate)
  const typedUrgent = format.version>=3 && isUrgentDelivery(value)
  const urgent = line.urgent || typedUrgent || (!value && headerUrgent)
  if (urgent && !format.datedUrgency) return {urgent,requestedDelivery:'加急'}
  const rawDue = (typedUrgent ? '' : value) || (isUrgentDelivery(order.deliveryDate) ? '' : order.deliveryDate)
  const requestedDelivery = urgent ? (rawDue && !isTbc(rawDue) ? '加急 '+rawDue : '加急') : rawDue
  return {urgent,requestedDelivery}
}

export function analyze(draft:SalesDraft) {
  const {order,lines,pColumns,layoutReady} = draft
  const format = salesFormat(draft)
  const issues:Issue[] = []
  const issue = (text:string,field:string,row:number|null=null) => issues.push({text,field,row})
  const outputOrder = {...order, transactionType:order.transactionType??transactionTypes[0],
    customer:order.customer.trim().toUpperCase(), salesperson:order.salesperson.trim()}
  const selected = new Set(pColumns)
  const columns = pOptions.filter(({code})=>selected.has(code)).map(({code})=>code)
  const invalidDue = (value:string) => value && !isTbc(value) && !isUrgentDelivery(value) && (!validSalesDate(value) || value<order.billDate)
  if (!outputOrder.customer) issue('请选择客户','customer')
  if (!orderTypes.includes(order.orderType)) issue('请选择订单类别','orderType')
  if (!transactionTypes.includes(outputOrder.transactionType)) issue('业务类型仅支持赊销或现销','transactionType')
  if (!styleCodes.some(([code])=>code===order.styleCode)) issue('请选择类别代码','styleCode')
  if (!outputOrder.salesperson) issue('请选择业务员','salesperson')
  if (!validSalesDate(order.billDate)) issue('请选择有效的单据日期','billDate')
  if (invalidDue(order.deliveryDate)) issue('默认要求交期须为有效日期、TBC 或加急，且不早于单据日期','deliveryDate')
  if (format.version>=3 && order.urgent && isTbc(order.deliveryDate)) issue('默认要求交期不能同时选择待复和加急','deliveryDate')
  if (!['','AAA','AA','A','B'].includes(order.customerGrade)) issue('请选择有效的客户等级','customerGrade')
  if (!['','3Q+','3Q','2Q','1Q','Q'].includes(order.qualityGrade)) issue('请选择有效的品质等级','qualityGrade')
  if (!layoutReady || columns.length!==pColumns.length) issue('请确认本单表头','layout')
  if (lines.length>1000) issue('单张订单最多 1000 行','items')
  const items = lines.map((line,index)=>({line,index})).filter(({line})=>!isBlankLine(line))
  if (!items.length) issue('请至少填写一行商品明细','items')

  let cents = BigInt(0), totalQuantity = 0, losses = 0
  const resolved = items.map(({line,index},seq)=>{
    const lensType = lensTypeFor(line,columns)
    const pFields: Record<string,string> = {}
    for (const code of columns) {
      const raw = line.pFields[code]?.trim()
      if (raw && !inactiveLensColor(code,lensType)) pFields[code] = isTbc(raw)?'TBC':raw
    }
    if (!line.drawing.trim()) issue('请填写图纸号以生成金蝶编码','drawing',index)
    if (!materials.some(m=>m.value===line.material)) issue('请选择有效的基材','material',index)
    if (!lensTypes.some(([type])=>type===lensType)) issue('请选择镜片类型','lensType',index)
    else {
      const code = lensType==='optical'?'P38':'P39'
      selected.add(code)
      if (!pFields[code] || /^[-—–/]+$/.test(pFields[code])) pFields[code] = lensType==='optical'?'Demo Lens':'Sun Lens'
    }
    if (!line.color.trim()) issue('请填写度昂色号以生成金蝶编码','color',index)
    if (!unitTypes.includes(line.unit)) issue('请选择有效的订单单位','unit',index)
    const quantity = orderQuantity(line.quantity), sourcePrice = usdPrice(line.sourcePrice)
    if (quantity===null) issue('数量须为不超过 10 亿的正整数','quantity',index)
    if (sourcePrice===null) issue('请填写 0 至 10 亿的美元单价，最多六位小数','sourcePrice',index)
    const amount = quantity===null || sourcePrice===null ? null : amountCents(quantity,sourcePrice)
    if (amount!==null) cents += amount
    if (quantity!==null) totalQuantity += quantity
    if (cents>BigInt(Number.MAX_SAFE_INTEGER)) issue('金额超过安全精度，请拆分订单','sourcePrice',index)
    const {urgent,requestedDelivery} = resolveLineDelivery(line,order,format)
    if (format.version>=3 || !urgent) {
      if (line.urgent && isTbc(line.requestedDelivery)) issue('本行交期不能同时选择待复和加急','requestedDelivery',index)
      if (invalidDue(line.requestedDelivery.trim())) issue('要求交期须为有效日期、TBC 或加急，且不早于单据日期','requestedDelivery',index)
    }
    const production = calcProductionQty(order.orderType,quantity)
    if (production.productionQty!==null && production.productionQty>1e9) issue('含损耗生产数量不能超过 10 亿','quantity',index)
    const kingdeePrice = doonUnitPrice(sourcePrice)
    if (kingdeePrice!==null && kingdeePrice>1e9) issue('折算后人民币单价不能超过 10 亿','sourcePrice',index)
    if (production.lossQty!==null) losses += production.lossQty
    return {...line,...production,urgent,item:seq+1,sourceRow:index,lensType,pFields,quantity,sourcePrice,kingdeePrice,
      sourceAmount:amount===null?null:Number(amount)/100,requestedDelivery}
  })
  return {issues,outputOrder,resolved,format,pColumns:pOptions.filter(p=>selected.has(p.code)).map(p=>p.code),
    total:Number(cents)/100,totalQuantity,totalProductionQty:totalQuantity+losses}
}
