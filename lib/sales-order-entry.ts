import {isTbc, orderTypeNames, pOptions, unitNames} from './sales-order-translate'
import type {SalesDraft,SalesEntryCustomer,SalesEntryData} from './sales-order-entry-contract'
export type {SalesDraft}
export type SalesOrder = SalesDraft['order']
export type SalesLine = SalesDraft['lines'][number]

export const orderNoteTextLimit=2000
export const orderNoteImageLimit=4
export const currentSalesFormatVersion=4

export const optionalColumnFields=['modelName','model','customerColor','sku'] as const
export type OptionalColumn=typeof optionalColumnFields[number]
export const optionalColumnDefinitions=[
  {field:'modelName',zh:'客款名',en:'Model Name',width:145},
  {field:'model',zh:'客款号',en:'Model Code',width:108},
  {field:'customerColor',zh:'客色号',en:'Customer Colour Code',width:147},
  {field:'sku',zh:'SKU',en:'SKU',width:145}
] as const satisfies readonly {field:OptionalColumn;zh:string;en:string;width:number}[]

// 旧版录入表固定显示客款号。显式空数组表示本单没有选择基础列。
export function selectedOptionalColumns(draft:Pick<SalesDraft,'optionalColumns'>):OptionalColumn[] {
  const selected=draft.optionalColumns
  return selected ? optionalColumnFields.filter(field=>selected.includes(field)) : ['model']
}

export function hasHiddenOptionalValues(draft:SalesDraft) {
  const visible=selectedOptionalColumns(draft)
  return optionalColumnFields.some(field=>!visible.includes(field)&&draft.lines.some(line=>line[field]?.trim()))
}

export type Issue = {text:string;field:string;row:number|null}

export const orderTypes = Object.keys(orderTypeNames)
export const transactionTypes = ['赊销','现销']
export const customerGrades = ['AAA','AA','A','B','']
export const qualityGrades = ['3Q+','3Q','2Q','1Q','Q','']
export const styleCodes: [string,string][] = [['CP','成品'],['BCP','半成品'],['PJ','配件'],['BC','包装材料'],['SB','色办']]
export const lensTypes: [string,string][] = [['optical','白片'],['sun','太阳片']]
export const optionalLensMaterials:readonly string[]=['GJ','GJ-AC','GJ-TI','GJ-AC+TI']
export function isLensRequired(material:string) {
  return !optionalLensMaterials.includes(material)
}
export const unitTypes = Object.keys(unitNames)
export const materials = Object.entries({
  AC:'胶架（板料）', TI:'钛架', SS:'不锈钢架', 'AC+TI':'胶配钛', 'TI+AC':'钛配胶',
  'GJ-AC+TI':'挂架胶配钛', 'GJ-AC':'挂架胶', 'GJ-TI':'挂架钛', GJ:'挂架',
  'NJ+CP':'牛角银架', NJ:'牛角架', 'MU+SS':'木配不锈钢架', CP:'银架', PJ:'眼镜架配件'
}).map(([value,label]) => ({value,label}))

export const salesDate = (date=new Date()) => date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})
export function addSalesDays(value:string,days:number,fallback=salesDate()) {
  const date = validSalesDate(value) ? value : fallback
  return date && new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10)
}

export const isUrgentDelivery = (value:string) => /^(?:加急|URGENT)$/i.test(value.trim())

export function formatUrgentNoteLine(deliveryDate:string) {
  const clean = deliveryDate.trim()
  return validSalesDate(clean) ? '加急订单，要求出货日期：'+clean : '加急订单（请补充要求出货日期）'
}

const urgentNote = /^(?:加急订单，要求出货日期：(\d{4}-\d{2}-\d{2})|加急订单（请补充要求出货日期）|加急订单（(\d{4}-\d{2}-\d{2})）)$/
export function syncUrgentNote(note:SalesDraft['note'],urgent:boolean,deliveryDate:string):SalesDraft['note'] {
  const lines = note?.text ? note.text.split(/\r?\n/) : []
  const kept = lines.filter(line=>!urgentNote.test(line.trim()))
  if (!urgent && kept.length===lines.length) return note
  if (urgent) kept.push(formatUrgentNoteLine(deliveryDate))
  const text = kept.join('\n'), images = note?.images ?? []
  return text || images.length ? {text,images} : undefined
}

export function translateOrderNoteForEnglish(text:string) {
  return text.split(/\r?\n/).map(line => {
    const match = urgentNote.exec(line.trim())
    if (!match) return line
    if (match[1]) return 'URGENT ORDER, Requested Delivery Date: '+match[1]
    return 'URGENT ORDER ('+(match[2] || 'Requested Delivery Date TBC')+')'
  }).join('\n')
}

export const isSampleOrder = (orderType:string) => orderType.startsWith('样板')

export const validSalesCustomerCode=(code:string)=>/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code)
const manualPrefix='manual:'
export const manualCustomerId=(teamId:string,code:string)=>manualPrefix+teamId+':'+code

export function isSalesEntryAccount({id,customerCode}:Pick<SalesEntryCustomer,'id'|'customerCode'>){
  return !!(id&&!id.startsWith(manualPrefix)&&customerCode?.trim())
}

export function salesEntryCustomer(data:Pick<SalesEntryData,'customers'>,id:string):SalesEntryCustomer|undefined {
  return data.customers.find(c=>c.id===id&&isSalesEntryAccount(c))
}

export const salesPoPrefix = (year:string,customer:string,orderType='') =>
  customer && /^\d{4}$/.test(year) && year>='1900' ? year+'-'+customer+'-'+(isSampleOrder(orderType)?'YB-':'') : ''

export function salesPoIssue(po:string,base:string) {
  po=po.trim()
  if (!po || po===base || po.toUpperCase()===base+'YB-') return '请在年份和客户编号后补填生产单号。'
  if (!po.startsWith(base)) return '请核对单据年份和客户编号，生产单号须以“'+base+'”开头。'
  return ''
}

export function newOrder(): SalesOrder {
  return {
    po:'', customerPo:'', customer:'', salesperson:'', billDate:salesDate(), deliveryDate:'',
    collection:'', orderType:'', transactionType:transactionTypes[0], styleCode:'CP', customerGrade:'AAA', qualityGrade:'3Q'
  }
}

export function newLine(): SalesLine {
  return {image:'', drawing:'', modelName:'', model:'', customerColor:'', sku:'', color:'', material:'', lensType:'', quantity:'',
    sourcePrice:'', unit:'副', requestedDelivery:'', urgent:false, remark:'', pFields:{}}
}

export function isBlankLine(line:SalesLine) {
  const {urgent,unit,pFields,...values} = line
  return !urgent && !Object.values(values).some(value=>value?.trim()) && !Object.values(pFields).some(value=>value.trim())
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

const micros = (value:number) => BigInt(value.toFixed(6).replace('.',''))
const roundTenThousand = (value:bigint) => (value+BigInt(5000))/BigInt(10000)

function amounts(line:SalesLine) {
  const qty = Number(line.quantity), usd = Number(line.sourcePrice)
  const quantity = /^\d+(?:\.0+)?$/.test(line.quantity.trim()) && qty>0 && qty<=1e9 ? qty : null
  const sourcePrice = /^(?:\d+|\d*\.\d{1,6}0*)$/.test(line.sourcePrice.trim()) && usd<=1e9 ? usd : null
  const amount = quantity===null || sourcePrice===null ? null : roundTenThousand(BigInt(quantity)*micros(sourcePrice))
  return {quantity,sourcePrice,amount}
}

export const doonUnitPrice = (usd:number|null) =>
  usd===null ? null : Number(roundTenThousand(micros(usd)*BigInt(7)*BigInt(89)))/10000

export function lineAmount(line:SalesLine) {
  const {amount} = amounts(line)
  return amount!==null && amount<=BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount)/100 : null
}

const bands = [[50,5,0],[100,8,0],[200,10,0],[300,0,50],[500,0,40],[1000,0,30],[2000,0,20],[3000,0,10],[4499,0,8],[Infinity,0,6]]

export function calcProductionQty(orderType:string, quantity:number|null) {
  if (quantity===null || !Number.isInteger(quantity) || quantity<=0) return {productionQty:null,lossQty:null,lossRule:''}
  const [,fixed,perThousand] = bands.find(([max])=>quantity<=max)!
  const sample = isSampleOrder(orderType) && quantity<5
  const lossQty = sample ? 5-quantity : fixed || Math.ceil(quantity*perThousand/1000)
  const productionQty = quantity+lossQty
  const rule = sample ? '样板单补至5副' : fixed ? '固定+'+fixed+'副' : '加'+(perThousand/10)+'%'
  return {productionQty,lossQty,lossRule:rule+'（'+quantity+' + '+lossQty+' = '+productionQty+'）'}
}

function specifiedLens(line:SalesLine,columns:string[],key:string) {
  return columns.includes(key) && !/^(?:[-—–/]+)?$/.test((line.pFields[key] || '').trim())
}

export function lensTypeFor(line:SalesLine,columns:string[]) {
  if (line.lensType) return line.lensType
  const optical = specifiedLens(line,columns,'P38'), sun = specifiedLens(line,columns,'P39')
  return optical === sun ? '' : optical ? 'optical':'sun'
}

export const inactiveLensColor = (field:string,lensType:string) =>
  field==='P38' && lensType==='sun' || field==='P39' && lensType==='optical'

// 预览、导出和人工译文都以本行实际使用的镜片名称为准。
export function lensPartFor(lensType:string,fields:SalesLine['pFields']) {
  if (lensType!=='optical'&&lensType!=='sun') return
  const code=lensType==='optical'?'P38':'P39',value=fields[code]?.trim()
  return {code,value:value&&!/^[-—–/]+$/.test(value)?value:lensType==='optical'?'Demo Lens':'Sun Lens'}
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
  const selectedColumns = () => pOptions.filter(p=>selected.has(p.code)).map(p=>p.code)
  const columns = selectedColumns()
  const invalidDue = (value:string) => value && !isTbc(value) && !isUrgentDelivery(value) && (!validSalesDate(value) || value<order.billDate)
  if (!outputOrder.customer) issue('请选择客户','customer')
  if (!orderTypes.includes(order.orderType)) issue('请选择订单类别','orderType')
  if (!transactionTypes.includes(outputOrder.transactionType)) issue('业务类型仅支持赊销或现销','transactionType')
  if (!styleCodes.some(([code])=>code===order.styleCode)) issue('请选择类别代码','styleCode')
  if (!outputOrder.salesperson) issue('请选择业务员','salesperson')
  if (!validSalesDate(order.billDate)) issue('请选择有效的单据日期','billDate')
  if (invalidDue(order.deliveryDate)) issue('默认要求交期须为有效日期、TBC 或加急，且不早于单据日期','deliveryDate')
  if (format.version>=3 && order.urgent && isTbc(order.deliveryDate)) issue('默认要求交期不能同时选择待复和加急','deliveryDate')
  if (!customerGrades.includes(order.customerGrade)) issue('请选择有效的客户等级','customerGrade')
  if (!qualityGrades.includes(order.qualityGrade)) issue('请选择有效的品质等级','qualityGrade')
  if (!layoutReady || columns.length!==pColumns.length) issue('请确认本单表头','layout')
  if (hasHiddenOptionalValues(draft)) issue('未选的基础列仍有内容，请调整表头后核对。','layout')
  if (lines.length>1000) issue('单张订单最多 1000 行','items')
  const items = lines.map((line,index)=>({line,index})).filter(({line})=>!isBlankLine(line))
  if (!items.length) issue('请至少填写一行商品明细','items')

  let cents = BigInt(0), totalQuantity = 0, losses = 0
  const resolved = items.map(({line,index},seq)=>{
    const lensType = lensTypeFor(line,columns)
    const pFields: Record<string,string> = {}
    for (const code of columns) {
      const raw = line.pFields[code]?.trim()
      if (!lensType && !isLensRequired(line.material) && (code==='P38'||code==='P39') && !specifiedLens(line,columns,code)) continue
      if (raw && !inactiveLensColor(code,lensType)) pFields[code] = isTbc(raw)?'TBC':raw
    }
    if (!line.drawing.trim()) issue('请填写图纸号以生成金蝶编码','drawing',index)
    if (!materials.some(m=>m.value===line.material)) issue('请选择有效的基材','material',index)
    const lens = lensPartFor(lensType,pFields)
    if (lens) {
      selected.add(lens.code)
      pFields[lens.code] = lens.value
    } else if (lensType || isLensRequired(line.material) || format.version<4 ||
      (specifiedLens(line,columns,'P38') && specifiedLens(line,columns,'P39'))) {
      issue('请选择镜片类型','lensType',index)
    }
    if (!line.color.trim()) issue('请填写度昂色号以生成金蝶编码','color',index)
    if (!unitTypes.includes(line.unit)) issue('请选择有效的订单单位','unit',index)
    const {quantity,sourcePrice,amount} = amounts(line)
    if (quantity===null) issue('数量须为不超过 10 亿的正整数','quantity',index)
    if (sourcePrice===null) issue('请填写 0 至 10 亿的美元单价，最多六位小数','sourcePrice',index)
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
  return {issues,outputOrder,resolved,format,optionalColumns:selectedOptionalColumns(draft),pColumns:selectedColumns(),
    total:Number(cents)/100,totalQuantity,totalProductionQty:totalQuantity+losses}
}
