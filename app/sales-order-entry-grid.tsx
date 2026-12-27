'use client'

import {memo, useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type Ref} from 'react'
import {ArrowDownToLine, Columns3, Copy, Eraser, Grid2x2, ImagePlus, List, ListOrdered, Trash2, Undo2, X} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {normalizedPickerDate} from '@/components/ui/date-picker-input'
import {Tabs, TabsList, TabsTrigger} from '@/components/ui/tabs'
import {
  type analyze, inactiveLensColor, isBlankLine, isLensRequired, lensTypeFor, lensTypes, lineAmount, materials, newLine, normalizeLens,
  normalizeMoney, normalizeUnit, optionalColumnDefinitions, parseMaterial, selectedOptionalColumns, unitTypes,
  type Issue, type SalesDraft, type SalesLine
} from '@/lib/sales-order-entry'
import {isTbc,pOptions} from '@/lib/sales-order-translate'
import {ExcelTable, useExcelColumnFilters, type ExcelSortState} from './excel-table'
import {EntryGridAddButton,EntryGridHeader,EntryGridInput,EntryGridRowNumber,EntryGridTools,entryGridShortcut} from './entry-grid'
import {compareExcelValues} from './excel-table-prefs'
import {formatExcelRow, parseExcelClipboard, parseExcelTable} from './excel-clipboard'
import {Pager} from './ledger-panels'
import {SalesEntryImage, salesEntryImage} from './sales-order-entry-image'
import {choices, SalesDelivery} from './sales-order-entry-header'
import {usd} from './sales-order-entry-preview'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {changeSalesLines, type GridSnapshot} from './sales-order-entry-lines'
import {Field} from './ui'
import {confirmAction} from './ui-feedback'
import './styles/sales-order-entry-grid.css'

type Point = {row:number;col:number}
type Area = {start:Point;end:Point}
type HistoryEntry = {snapshot:GridSnapshot;area:Area|null}
type Action = 'down'|'series'|'column'|'clear'|'uniform'|'paste'
type Drag = {start:Point;fill?:{action:'down'|'series';bottom:number;single:boolean}}
type Column = {
  field: Exclude<keyof SalesLine,'urgent'|'pFields'> | 'item' | 'amount' | 'part'
  en: string
  zh: string
  width: number
  code?: string
  required?: boolean
  options?: ReturnType<typeof choices>
  placeholder?: string
  numeric?: boolean
}
type GridProps = {
  ref?: Ref<(row:number,field:string,value:string)=>void>
  draft: SalesDraft
  onChange: (patch:GridSnapshot) => void
  summary: ReturnType<typeof analyze>
  issue?: Issue|null
  disabled?: boolean
}
const maxRows = 1000, pageSize = 30, maxHistory = 60, typingMergeMs = 800
const itemColumns:Column[] = [
  {field:'item',en:'Item',zh:'件号',width:74},
  {field:'image',en:'Image',zh:'图片',width:90},
  {field:'drawing',en:'Drawing No.',zh:'图纸号',width:117,required:true}
]
const baseColumns:Column[] = [
  {field:'material',en:'Base Material',zh:'基材',width:155,required:true,placeholder:'选择基材',
    options:materials.map(({value,label}) => ({value,label:value+' · '+label}))},
  {field:'lensType',en:'Lens Type',zh:'镜片类型',width:155,placeholder:'选择镜片',
    options:lensTypes.map(([value,label]) => ({value,label}))},
  {field:'color',en:'Doon Colour Code',zh:'度昂色号',width:137,required:true},
  {field:'unit',en:'Unit',zh:'单位',width:98,placeholder:'选单位',
    options:choices(unitTypes)}
]
const moneyColumns:Column[] = [
  {field:'quantity',en:'Total Order Qty',zh:'数量',width:122,required:true,numeric:true},
  {field:'sourcePrice',en:'Unit Price (USD)',zh:'单价（USD）',width:133,required:true,numeric:true},
  {field:'amount',en:'Total Amount (USD)',zh:'金额（USD）',width:150,numeric:true},
  {field:'remark',en:'Remark',zh:'备注',width:186,placeholder:'选填'}
]
const keyOf = (column:Column) => column.code || column.field
const maxLength = (column:Column) => column.code ? 1000 : column.field === 'remark' ? 4000 : 256
const isInput = (node:EventTarget|null):node is HTMLInputElement|HTMLTextAreaElement =>
  node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
const sameCell = (a:Point|undefined,b:Point) => a?.row === b.row && a.col === b.col

function clearTextSelection() {
  window.getSelection()?.removeAllRanges()
  const input = document.activeElement
  if (isInput(input) && input.selectionEnd !== null) input.selectionStart = input.selectionEnd
}

// 仅最末段数字参与续号，前后文字和最小位数保持不变。
function series(first:string,second:string) {
  const pattern = /^(.*?)(\d+)(\D*)$/
  const a = pattern.exec(first.trim()), b = pattern.exec(second.trim())
  if (!a || (second && (!b || a[1]!==b[1] || a[3]!==b[3]))) return
  const start = Number(a[2]), step = b ? Number(b[2])-start : 1
  if (!Number.isSafeInteger(start) || !step || (b && !Number.isSafeInteger(Number(b[2])))) return
  const width = b ? Math.min(a[2].length,b[2].length) : a[2].length
  return (offset:number) => {
    const n = start + offset*step
    return n >= 0 && Number.isSafeInteger(n) ? a[1]+String(n).padStart(width,'0')+a[3] : null
  }
}

function readValue(line:SalesLine,column:Column,pColumns:string[]) {
  switch (column.field) {
    case 'item': return ''
    case 'part': return inactiveLensColor(column.code!,lensTypeFor(line,pColumns)) ? '' : line.pFields[column.code!] || ''
    case 'lensType': return lensTypeFor(line,pColumns)
    case 'amount': return lineAmount(line)?.toFixed(2) || ''
    default: return line[column.field] ?? ''
  }
}

function editValue(line:SalesLine,column:Column,value:string):SalesLine {
  return column.code ? {...line,pFields:{...line.pFields,[column.code]:value}} : {...line,[column.field]:value}
}

function pasteValue(line:SalesLine,column:Column,raw:string,row:number) {
  const {field,zh,options,numeric} = column
  let value = field === 'remark' ? raw : raw.trim()
  value = options?.find(item=>item.label === value)?.value ?? value
  const where = '第 ' + (row+1) + ' 行的' + zh
  if (value && field === 'material') {
    const parsed = parseMaterial(value)
    value = parsed.material
    if (parsed.lensType) line = {...line,lensType:parsed.lensType}
  }
  if (field === 'unit') value = normalizeUnit(value)
  if (field === 'lensType') value = normalizeLens(value)
  if (value && options && !options.some(option => option.value === value)) throw new Error(where + '不在可选范围内。')
  if (value && numeric) {
    value = normalizeMoney(value)
    if (!/^(?:\d+|\d*\.\d+)$/.test(value)) throw new Error(where + '需要填写数字。')
  }
  if (value.length > maxLength(column)) throw new Error(where + '超过 ' + maxLength(column) + ' 字。')
  return editValue(line,column,value)
}

const Editor = memo(function Editor({row,column,value,disabled,change,optionalLens}:{
  row:number;column:Column;value:string;disabled:boolean;change:(row:number,column:Column,value:string)=>void;optionalLens:boolean
}) {
  const props = {'aria-label':column.zh+'，第 '+(row+1)+' 行',value,disabled,placeholder:optionalLens?'选填':column.placeholder}
  if (column.options) return <SalesEntryPicker {...props} options={column.options} onChange={next=>change(row,column,next)}/>
  return <EntryGridInput {...props} title={value} maxLength={maxLength(column)} numeric={column.numeric}
    multiline={!column.numeric} onChange={next=>change(row,column,next)}/>
})

const textOrder = new Intl.Collator('zh-CN',{numeric:true})
const valuesOf = (record:{values:string[]}) => record.values

export function SalesOrderEntryGrid({ref,draft,onChange,summary:{total,totalQuantity,resolved},issue,disabled = false}:GridProps) {
  const {lines,pColumns,optionalColumns,autoLensColumns,zhOverrides,enOverrides} = draft
  const columns = useMemo<Column[]>(() => {
    const selected = selectedOptionalColumns({optionalColumns})
    const optional = optionalColumnDefinitions.filter(column=>selected.includes(column.field))
    const parts = pOptions.filter(p => pColumns.includes(p.code)).map<Column>(({code,zh,en}) =>
      ({field:'part',code,en,zh,width:167}))
    const manual = parts.filter(column => !autoLensColumns?.includes(column.code!))
    const appended = (autoLensColumns ?? []).flatMap(code => parts.filter(column => column.code === code))
    return [...itemColumns,...optional,...baseColumns,...manual,...moneyColumns,...appended]
  },[optionalColumns,pColumns,autoLensColumns])
  const records = useMemo(() => lines.map((line,row) => ({
    row,line,values:columns.map(column => {
      if (column.field === 'item') return String(row+1)
      if (column.field === 'image') return line.image ? '有图' : ''
      const value = readValue(line,column,pColumns)
      return column.options?.find(o => o.value === value)?.label || value
    })
  })),[columns,lines,pColumns])
  const filters = useExcelColumnFilters(records,valuesOf)
  const [sort,setSort] = useState<ExcelSortState>(null)
  const [page,setPage] = useState(0)
  const [mode,setMode] = useState('sheet')
  const [area,setArea] = useState<Area|null>(null)
  const [status,setStatus] = useState<{error?:string;notice?:string}>({})
  const setNotice = (notice:string) => setStatus({notice})
  const [reading,setReading] = useState<number|null>(null)
  const [editingRows,setEditingRows] = useState<number[]|null>(null)
  const [history,setHistory] = useState<{undo:HistoryEntry[];redo:HistoryEntry[]}>({undo:[],redo:[]})
  const typing = useRef({key:'',at:0})
  const pasteAsText = useRef<EventTarget|null>(null)
  const drag = useRef<Drag|null>(null)
  const focusField = useRef('')
  const table = useRef<HTMLTableElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const uploadRow = useRef(0)
  const rows = useMemo(() => {
    if (editingRows) return editingRows.map(index => records[index]).filter(Boolean)
    if (!sort) return filters.rows
    const {column,dir} = sort
    return filters.rows.slice().sort((a,b)=>{
      const left=a.values[column],right=b.values[column]
      if (columns[column]?.numeric || !left || !right) return compareExcelValues(left,right,dir)
      return dir==='asc' ? textOrder.compare(left,right) : textOrder.compare(right,left)
    })
  },[editingRows,records,filters.rows,sort,columns])
  const filtered = !!Object.keys(filters.filters).length
  const pageIndex = Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1))
  const start = pageIndex*pageSize
  const current = rows.slice(start,start+pageSize)
  const position = (point?:Point) => point ? rows.findIndex(r=>r.row===point.row) : -1
  const first = position(area?.start), last = position(area?.end)
  const top = Math.min(first,last), bottom = Math.max(first,last)
  const active = top >= 0 ? area : null
  const left = active ? Math.min(active.start.col,active.end.col) : -1
  const right = active ? Math.max(active.start.col,active.end.col) : -1
  const multi = active && !sameCell(active.start,active.end)
  const index = active?.start.row ?? current[0]?.row ?? 0
  const line = lines[index]
  const sheet = mode === 'sheet'
  const hidden = (col:number) => table.current?.tHead?.rows[0].cells[col]?.hasAttribute('data-excel-hidden')
  const visible = (from:number,to:number) => columns.map((_,i)=>i).filter(i=>i>=from && i<=to && !hidden(i))
  const reset = () => {setArea(null);setEditingRows(null);setPage(0);setNotice('')}
  const filterModel = {...filters,rows,
    setFilter:(...args:Parameters<typeof filters.setFilter>)=>{reset();filters.setFilter(...args)},
    clearFilters:()=>{reset();filters.clearFilters()},
    sort:{value:sort,set:(value:ExcelSortState)=>{reset();setSort(value)}}}

  const stop = useEffectEvent((event:PointerEvent) => {
    const fill = drag.current?.fill
    drag.current = null
    if (fill && event.type==='pointerup' && last>fill.bottom) run(fill.action,undefined,undefined,fill.single)
  })
  useEffect(() => {
    const controller = new AbortController()
    for (const type of ['pointerup','pointercancel'] as const) window.addEventListener(type,stop,{signal:controller.signal})
    return () => controller.abort()
  },[])

  function select(start:Point,end=start) {
    setArea({start,end})
    setStatus({})
  }
  function showRow(row:number,nextMode=mode,col=2) {
    filterModel.clearFilters()
    setSort(null)
    setPage(Math.floor(row/pageSize))
    select({row,col})
    setMode(nextMode)
  }
  const focusIssue=useEffectEvent(() => {
    if (!issue || (issue.row===null && issue.field!=='items')) return
    const col = Math.max(2,columns.findIndex(column=>keyOf(column)===issue.field))
    const due = issue.field==='requestedDelivery'
    focusField.current = due ? issue.field : keyOf(columns[col])
    showRow(issue.row ?? 0,due || hidden(col) ? 'form' : mode,col)
  })
  useEffect(()=>{
    if(!issue)return
    const frame=requestAnimationFrame(()=>focusIssue())
    return ()=>cancelAnimationFrame(frame)
  },[issue])

  function remember(stack:HistoryEntry[]) {
    const snapshot = {lines,pColumns,autoLensColumns,zhOverrides,enOverrides}
    return [...stack.slice(1-maxHistory),{snapshot,area}]
  }
  function commitLines(next:SalesLine[],key='',notice='') {
    const now = Date.now()
    const merge = key && key===typing.current.key && now-typing.current.at<=typingMergeMs
    typing.current = {key,at:now}
    setHistory({undo:merge ? history.undo : remember(history.undo),redo:[]})
    onChange(changeSalesLines(draft,next))
    setNotice(notice)
  }
  function restoreHistory(action:'undo'|'redo') {
    const stack = history[action], entry = stack.at(-1)
    if (disabled || !entry) return
    const other = action==='undo' ? 'redo' : 'undo'
    setHistory({...history,[action]:stack.slice(0,-1),[other]:remember(history[other])})
    typing.current.key = ''
    onChange(changeSalesLines(draft,entry.snapshot.lines,entry.snapshot))
    setArea(entry.area)
    setNotice(action==='undo' ? '已撤回上一步修改' : '已重做修改')
    const point = entry.area?.start
    if (sheet && point) setPage(Math.max(0,Math.floor(position(point)/pageSize)))
    focusField.current = sheet && point ? 'cell' : 'root'
  }
  function lensNotice(row:number,next:SalesLine) {
    const before=lines[row]
    if (!before || before.material===next.material || isLensRequired(next.material)) return ''
    const lens=lensTypeFor(before,pColumns)
    return lens && lens===lensTypeFor(next,pColumns) ? '改为挂架后已保留原镜片类型，请核对。' : ''
  }
  function replaceLine(row:number,patch:Partial<SalesLine>,key='') {
    if (disabled || !lines[row]) return
    const next = lines.slice()
    next[row]={...lines[row],...patch}
    commitLines(next,key,lensNotice(row,next[row]))
  }
  useImperativeHandle(ref,()=> (row,field,value)=>{
    if (field==='P38'||field==='P39') {
      const item=lines[row]
      const pFields={...item.pFields,[field]:value}
      if (!inactiveLensColor(field,lensTypeFor(item,pColumns))) return replaceLine(row,{pFields})
      if (!value||/^[-—–/]+$/.test(value)) return
      const optical=field==='P38',name=optical?'白片':'太阳片'
      void confirmAction({
        title:'第 '+(row+1)+' 行切换为'+name+'？',
        description:'填写 '+field+' 将同步更改本行的镜片类型。原镜片颜色会保留在明细中，预览和导出只显示新类型的颜色。',
        confirmLabel:'切换并填写'
      }).then(confirmed=>{
        if (confirmed&&root.current&&latest.current.lines===lines)
          latest.current.replaceLine(row,{pFields,lensType:optical?'optical':'sun'})
      })
      return
    }
    if (field==='requestedDelivery') {
      const date = value.replace(/^(?:加急|URGENT)\s*/i,'')
      const requestedDelivery = isTbc(date) ? 'TBC' : normalizedPickerDate(date) ?? date
      const urgent = requestedDelivery!=='TBC' && (date!==value ||
        !!requestedDelivery && resolved.some(line=>line.sourceRow===row && line.urgent))
      return replaceLine(row,{requestedDelivery,urgent})
    }
    const column=columns.find(c=>keyOf(c)===field)
    if (column) replaceLine(row,pasteValue(lines[row],column,value,row))
  })
  // 输入框保持稳定回调，待 React 切页或重建表头后再恢复焦点。
  const latest = useRef({lines,columns,replaceLine})
  useLayoutEffect(() => {
    const changed = latest.current.columns!==columns
    latest.current = {lines,columns,replaceLine}
    const request = focusField.current || (changed && sheet && area ? 'cell' : '')
    const field = request==='cell' && area ? keyOf(columns[area.start.col]) : request
    if (!field) return
    focusField.current = ''
    const target = root.current?.querySelector<HTMLElement>(`[data-soe-row="${index}"] [data-field="${field}"]`)
    target?.scrollIntoView({block:'nearest',inline:'nearest'})
    const input = target?.querySelector<HTMLElement>('input[aria-label],textarea') ?? root.current
    input?.focus({preventScroll:true})
    if (multi) clearTextSelection()
  })
  const change = useCallback((row:number,column:Column,value:string) => {
    const {lines,replaceLine} = latest.current
    replaceLine(row,editValue(lines[row],column,value),column.options ? '' : row+':'+keyOf(column))
  },[])

  async function insertImage(row:number,file:File) {
    if (disabled || reading !== null) return
    setReading(row)
    setStatus({})
    try {
      const image = await salesEntryImage(file)
      if (!root.current) return
      if (latest.current.lines[row] !== lines[row]) throw new Error('目标行已改变，请重新上传。')
      latest.current.replaceLine(row,{image})
    } catch (error) {
      setStatus({error:(error as Error).message})
    } finally {
      setReading(null)
    }
  }

  const addCount = Math.min(5,maxRows-lines.length)
  function rowsAction(action:'add'|'copy'|'remove') {
    const next = lines.slice()
    const row = action==='add' ? next.length : action==='copy' ? index+1 : index
    if (action==='add') next.push(...Array.from({length:addCount},newLine))
    if (action==='copy') next.splice(row,0,{...line,pFields:{...line.pFields}})
    if (action==='remove') next.splice(row,1)
    if (!next.length) next.push(newLine())
    showRow(Math.min(row,next.length-1))
    commitLines(next)
    focusField.current = 'drawing'
  }

  function run(action:Action,parsed?:string[][],origin?:Point,singleDrag=false) {
    const from = origin ?? active?.start
    const firstRow = origin ? position(origin) : top
    if (!from || disabled || firstRow<0) return
    setStatus({})
    try {
      // 只有原位粘贴单值才复用框选，整块粘贴以实际聚焦格为准。
      const matrix = origin && parsed
      const width = matrix?.[0].length
      const wholeColumn = action==='column'
      const selected = matrix ? visible(from.col,columns.length-1) : wholeColumn ? visible(from.col,from.col) : visible(left,right)
      if (width && width>selected.length) throw new Error('粘贴列数超过表头，请先调整表头。')
      const valueAt = (i:number,col:number) => readValue(rows[i].line,columns[col],pColumns)
      const fixed = parsed?.[0][0] ?? valueAt(first,from.col)
      const fill = action==='down' || action==='series'
      const auto = fill && !multi
      const above = auto && !fixed.trim()
      if (auto && (from.col<2 || !selected.length || inactiveLensColor(keyOf(columns[from.col]),lensTypeFor(line,pColumns))))
        return setNotice('请选择可填写的文字、数字或选项')
      if (above && (!firstRow || !valueAt(firstRow-1,from.col).trim())) return setNotice('请先在当前格或上一格填写内容')
      if (fill && multi && top===bottom) return setNotice('请选中单个来源格，或向下框选多行')
      if ((wholeColumn || action==='uniform') && from.col===1) return

      const source = above ? firstRow-1 : firstRow
      const targets = selected.slice(0,width).map(col => {
        const column = columns[col]
        const raw = fill ? valueAt(source,col) : action==='clear' ? '' : fixed
        const seed = selected.length===1 && (column.field==='color' || action==='series')
        const second = fill && multi && !singleDrag && (seed || bottom>top+1) ? valueAt(top+1,col).trim() : ''
        const next = fill && (second || action==='series') && ['drawing','model','customerColor','sku','color','part'].includes(column.field)
          ? series(raw,second) : undefined
        return {column,raw,second,next}
      })
      const numbered = targets.some(t=>t.next)
      if (action==='series' && !numbered) return setNotice('请选择含数字的图纸号、客款号、客色号、SKU、度昂色号或工艺编码（如 C1、C01）')
      const pair = numbered && targets.length===1 && bottom===top+1 && !!targets[0].second
      const extend = (auto && !above) || pair
      const begin = wholeColumn ? 0 : pair ? top+2 : fill ? source+1 : firstRow
      const end = matrix ? firstRow+matrix.length-1 : wholeColumn || extend ? rows.length-1 : bottom
      if (end>=rows.length && (sort || filtered)) throw new Error('粘贴范围超过当前可见行，请先取消筛选和排序。')
      if (end>=maxRows) throw new Error('粘贴后将超过 1000 行，请拆分订单。')

      const skipBlank = extend && rows.slice(begin).some(record=>!isBlankLine(record.line))
      const result = lines.slice()
      let offset = pair ? 1 : 0, filled = 0, warning = '', lensWarning = ''
      for (let i=begin;i<=end;i++) {
        const row = rows[i]?.row ?? i
        let item = result[row] ?? newLine()
        if (skipBlank && isBlankLine(item)) continue
        offset++
        const values = matrix?.[i-firstRow]
        for (const [j,target] of targets.entries()) {
          const {column,next} = target, {field,code,zh} = column
          if (field==='item' || field==='amount' || (field==='image' && action!=='clear')) continue
          if (action==='series' && !next) continue
          const raw = next ? next(offset) : values?.[j] ?? target.raw
          if (raw===null) {
            warning = '序列已到数值边界，后续单元格保持不变。'
            continue
          }
          if (!raw && values && field==='lensType' && targets[j-1]?.column.field==='material' && parseMaterial(values[j-1]).lensType) continue
          if (code && action!=='clear' && inactiveLensColor(code,lensTypeFor(item,pColumns))) {
            if (values && raw.trim() && !/^[-—–/]+$/.test(raw.trim())) throw new Error('第 '+(row+1)+' 行的'+zh+'与镜片类型不符。')
            continue
          }
          if (fill && (!raw.trim() || raw===readValue(item,column,pColumns))) continue
          item = pasteValue(item,column,raw,row)
          filled++
        }
        lensWarning ||= lensNotice(row,item)
        result[row] = item
      }
      if (fill && !filled) return setNotice(warning || '没有需要填充的单元格')
      let notice=warning+lensWarning
      if (fill) notice+=(numbered?'已按序列填充 ':'已填充 ')+filled+' 个单元格，可按 Ctrl + Z 撤回'
      if (matrix) setArea({start:from,end:{row:rows[end]?.row ?? end,col:selected[matrix[0].length-1]}})
      if (parsed && (!matrix || end>begin || targets.length>1))
        notice+=(matrix?'已粘贴 ':'已填入 ')+(end-begin+1)+' 行 × '+targets.length+' 列，可按 Ctrl + Z 撤回'
      commitLines(result,'',notice)
    } catch (error) {
      setStatus({error:(error as Error).message+' 本次未修改任何单元格。'})
    }
  }

  function paste(event:ClipboardEvent<HTMLDivElement>) {
    const input = event.target as HTMLElement
    const target = input.closest<HTMLElement>('[data-soe-row]')
    if (!target || disabled || !root.current?.contains(target)) return
    const row = Number(target.dataset.soeRow)
    const text = event.clipboardData.getData('text/plain')
    const html = event.clipboardData.getData('text/html')
    const single = pasteAsText.current===input && input instanceof HTMLTextAreaElement
    pasteAsText.current = null
    const matrix = /[\t\r\n]/.test(text) || /<table[\s>]/i.test(html)
    const image = Array.from(event.clipboardData.files).find(file=>file.type.startsWith('image/'))
    if (image && !matrix) {
      event.preventDefault()
      return void insertImage(row,image)
    }
    if (!sheet || (!text && !matrix) || !isInput(input)) return
    const field = input.closest<HTMLElement>('[data-field]')?.dataset.field
    const col = columns.findIndex(column=>keyOf(column)===field)
    if (col<0) return
    typing.current.key = ''
    const selected = input.selectionStart!==input.selectionEnd
    const uniform = !single && !matrix && !selected && multi && sameCell(active?.start,{row,col})
    if (!matrix && selected && multi) select({row,col})
    if (!single && !matrix && !uniform && !columns[col].numeric && !columns[col].options) return
    event.preventDefault()
    try {
      const cells = single ? [[text.replace(/\r\n?/g,'\n')]] : parseExcelTable(html,maxRows) ?? parseExcelClipboard(text,maxRows)
      run('paste',cells,uniform ? undefined : {row,col})
    } catch (error) {
      setStatus({error:(error as Error).message+' 本次未修改任何单元格。'})
    }
  }

  function keydown(event:KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement
    if (disabled || event.nativeEvent.isComposing || event.defaultPrevented) return
    const key = event.key.toLowerCase(), ctrl = event.ctrlKey || event.metaKey
    pasteAsText.current = ctrl && event.shiftKey && key==='v' ? target : null
    const action = entryGridShortcut(event)
    if (action==='undo' || action==='redo') {
      if (!history[action].length) return
      restoreHistory(action)
    } else if (!sheet || !active || !target.closest('[data-soe-row]')) return
    else if (action==='down' || action==='uniform' || action==='clear') run(action)
    else if (action==='escape') select(active.start)
    else if (action==='enter') {
      const next = first + (event.shiftKey ? -1 : 1)
      if (rows[next]) {
        setPage(Math.floor(next/pageSize))
        select({row:rows[next].row,col:active.start.col})
        focusField.current = keyOf(columns[active.start.col])
      }
    } else return
    event.preventDefault()
  }

  function selectAll() {
    const cols = visible(2,columns.length-1).filter(i=>columns[i].field!=='amount')
    if (!cols.length || !current.length) return
    clearTextSelection()
    select({row:current[0].row,col:cols[0]},{row:current.at(-1)!.row,col:cols.at(-1)!})
    focusField.current = keyOf(columns[cols[0]])
  }

  function editor(row:number,column:Column) {
    const item = lines[row]
    const value = readValue(item,column,pColumns)
    if (column.field === 'amount') return <output className="soe-amount block p-2 font-semibold tabular-nums">{value || '—'}</output>
    if (column.field === 'image') {
      const label = '第 ' + (row+1) + ' 行产品图'
      return <div className="soe-image-slot row-actions min-w-0">{value
        ? <><SalesEntryImage src={value} row={row}/>
          <Button variant="ghost" size="icon-xs" type="button" title="移除图片" aria-label={'移除'+label}
            disabled={disabled} onClick={()=>change(row,column,'')}><X/></Button></>
        : <Button type="button" size="xs" variant="ghost" title="点击上传图片，或在本行粘贴截图"
          disabled={disabled || reading !== null} aria-label={'上传'+label}
          onClick={()=>{uploadRow.current=row;upload.current?.click()}}><ImagePlus/>{reading === row ? '处理' : '传图'}</Button>}
      </div>
    }
    const inactive = inactiveLensColor(keyOf(column),lensTypeFor(item,pColumns))
    return inactive ? <span className="soe-inactive" title="此行使用另一种镜片">—</span> :
      <Editor row={row} column={column} change={change} value={value} disabled={disabled}
        optionalLens={column.field==='lensType'&&!isLensRequired(item.material)}/>
  }

  const fillProps = {type:'button',variant:'outline',size:'sm',disabled:disabled || !active || (!multi && active.start.col<2),
    onMouseDown:(event:React.MouseEvent)=>event.preventDefault()} as const
  const rowTools = <>
    <Button type="button" variant="outline" size="sm" disabled={disabled || !addCount || !active}
      onClick={()=>rowsAction('copy')}><Copy/>复制本行</Button>
    <Button type="button" variant="ghost" size="sm" disabled={disabled || !active}
      onClick={()=>rowsAction('remove')}><Trash2/>删除本行</Button>
  </>
  return <div ref={root} tabIndex={-1} className="soe-editor entry-grid grid min-w-0 grid-cols-1 gap-2.5 px-4 py-3" data-image-busy={reading!==null||undefined}
    onPaste={paste} onKeyDown={keydown} onKeyUp={()=>{pasteAsText.current=null}}>
    <div className="soe-grid-head row-actions min-w-0">
      <span>颜色和工艺可填中文（<strong>待复</strong> 转为 TBC）。挂架的镜片类型选填，其他基材必填。自动添加的镜片色列位于最右侧。空行不计入订单。</span>
      <div className="row-actions min-w-0">
        <Tabs value={mode} onValueChange={next=>showRow(index,next)}>
          <TabsList aria-label="明细填写方式">
            <TabsTrigger value="sheet"><Grid2x2 size={14}/> 在线表格</TabsTrigger>
            <TabsTrigger value="form"><List size={14}/> 逐行填写</TabsTrigger>
          </TabsList>
        </Tabs>
        <EntryGridAddButton disabled={disabled || !addCount} onClick={()=>rowsAction('add')}>新增 {addCount || 5} 行</EntryGridAddButton>
      </div>
    </div>
    <input type="file" hidden ref={upload} aria-label="选择产品图" accept="image/png,image/jpeg,image/webp"
      onChange={event=>{
        const file = event.target.files?.[0]
        if (file) void insertImage(uploadRow.current,file)
        event.target.value = ''
      }}/>
    {status.error && <p className="error" role="alert">{status.error}</p>}
    {!sheet && status.notice && <p role="status" className="soe-hint">{status.notice}</p>}
    {sheet ? <>
      <EntryGridTools selection={active
          ? multi ? (bottom-top+1)+' 行 × '+(right-left+1)+' 列' : '第 '+(index+1)+' 行 · '+columns[active.start.col].zh
          : '未选中'}>
          <Button type="button" variant="ghost" size="sm" title="撤回上一步修改 (Ctrl+Z)"
            disabled={disabled || !history.undo.length} onMouseDown={event=>event.preventDefault()} onClick={()=>restoreHistory('undo')}><Undo2/>撤回</Button>
          <Button type="button" variant="ghost" size="sm" disabled={disabled || !current.length} onClick={selectAll}>全选本页</Button>
          <Button {...fillProps} title="向下填充明细，选 C1、C2 两行向下填充可自动按步长递增 (Ctrl+D)"
            onClick={()=>run('down')}><ArrowDownToLine/>向下填充</Button>
          <Button {...fillProps} title="按数字序号向下递增填充（如 C1 → C2 → C3）"
            onClick={()=>run('series')}><ListOrdered/>序列递增</Button>
          <Button type="button" variant="outline" size="sm" title="将当前格的值填入筛选后的所有行"
            disabled={disabled || !active || active.start.col < 2} onClick={()=>run('column')}><Columns3/>整列同填</Button>
          <Button type="button" variant="ghost" size="sm" title="Delete" disabled={disabled || !active} onClick={()=>run('clear')}><Eraser/>清空选区</Button>
          {rowTools}
      </EntryGridTools>
      <div className="soe-grid-hints text-xs text-muted-foreground">
        <span role="status">{status.notice}</span>
        拖动或双击十字柄向下填充 · 色号选 C1、C2 两格按 Ctrl + D 续号 · 其他编码用「序列递增」· Shift + 单击框选 · Ctrl + Shift + V 粘到一格 · Ctrl + Z 撤回 · 点击件号设置交期
      </div>
      <div className="soe-table-scroll">
        <ExcelTable key={columns.map(keyOf).join(',')} ref={table} className="soe-grid" filterModel={filterModel} aria-label="客户英文订单表">
          <EntryGridHeader columns={columns}/>
          <tbody onCopy={event=>{
            if (!multi) return
            if (isInput(event.target) && event.target.selectionStart!==event.target.selectionEnd) return
            const cols = visible(left,right)
            event.clipboardData.setData('text/plain',rows.slice(top,bottom+1).map(record=>formatExcelRow(cols.map(col=>
              columns[col].field === 'image' ? '' : readValue(record.line,columns[col],pColumns)
            ))).join('\r\n'))
            event.preventDefault()
          }} onBlur={event=>{
            if (!event.currentTarget.contains(event.relatedTarget)) setEditingRows(null)
          }}>
            {current.map(({row,values},ri) => <tr key={row} data-soe-row={row}>
              {columns.map((column,col) => {
                const field = keyOf(column)
                const selected = ri+start >= top && ri+start <= bottom && col >= left && col <= right
                const invalid = issue?.row === row && issue.field === field
                const editable = column.field !== 'amount' && column.field !== 'item'
                return <td key={field} data-field={field} data-filter-value={values[col]} data-numeric={column.numeric}
                  data-picked={selected || undefined} aria-invalid={invalid || undefined} title={invalid ? issue.text : undefined}
                  onPointerDown={event=>{
                    if (!editable || event.button !== 0 || disabled) return
                    const start = {row,col}, input = event.target
                    if (event.shiftKey && active) {
                      event.preventDefault()
                      clearTextSelection()
                      select(active.start,start)
                    } else {
                      const text = isInput(input) && (document.activeElement===input || input.value)
                      drag.current = event.pointerType==='mouse' && !text ? {start} : null
                      select(start)
                    }
                  }}
                  onPointerEnter={event=>{
                    const source = drag.current
                    if (!source || event.buttons!==1 || !editable) return
                    clearTextSelection()
                    select(source.start,{row,col:source.fill ? source.start.col : col})
                  }}
                  onFocus={()=>{
                    if (!editable) return
                    if (!sameCell(active?.start,{row,col})) select({row,col})
                    if ((sort || filtered) && !editingRows) setEditingRows(rows.map(record=>record.row))
                  }}>
                  {col === 0 ? <EntryGridRowNumber row={row} title="逐行填写与交期"
                    onClick={()=>showRow(row,'form')}/> : editor(row,column)}
                  {!disabled && col>=2 && editable && values[col].trim() &&
                    <span className="soe-fill-handle absolute right-0 bottom-0 z-1 size-4 cursor-crosshair select-none invisible" data-excel-ui="" aria-hidden="true" title="向下拖动或双击填充（按住 Alt 序列递增，如 C1→C5）"
                      onPointerDown={event=>{
                        event.stopPropagation()
                        event.preventDefault()
                        if (event.button !== 0) return
                        const keep = active && active.start.col===col && sameCell(active.end,{row,col})
                        const start = keep ? active.start : {row,col}
                        drag.current = {start,fill:{action:event.altKey?'series':'down',single:!keep||!multi,bottom:keep ? bottom : ri+pageIndex*pageSize}}
                        if (!keep) select(start)
                        event.currentTarget.parentElement?.querySelector<HTMLElement>('input,textarea')?.focus({preventScroll:true})
                      }}
                      onDoubleClick={event=>{event.preventDefault();run(event.altKey?'series':'down')}}/>}
                </td>
              })}
            </tr>)}
          </tbody>
        </ExcelTable>
      </div>
      {rows.length > pageSize && <Pager count={rows.length} size={pageSize} page={pageIndex} setPage={p=>{setArea(null);setPage(p)}}/>}
    </> : line && <div data-soe-row={index}>
      <div className="soe-grid-toolbar row-actions min-w-0 border-y border-border py-2">
        <strong>第 {index+1} 行 / 共 {lines.length} 行</strong>
        <div className="row-actions min-w-0">
          <Button type="button" variant="outline" size="sm" disabled={index <= 0} onClick={()=>select({row:index-1,col:2})}>上一行</Button>
          <Button type="button" variant="outline" size="sm" disabled={index >= lines.length-1} onClick={()=>select({row:index+1,col:2})}>下一行</Button>
          {rowTools}
        </div>
      </div>
      <div className="soe-row-form grid gap-3.5 py-4">
        {columns.slice(1).map(column => <div key={keyOf(column)} data-field={keyOf(column)}
          aria-invalid={issue?.row === index && issue.field === keyOf(column) || undefined}>
          <Field label={[column.code,column.zh,column.required||column.field==='lensType'&&isLensRequired(line.material)?'*':''].filter(Boolean).join(' ')}>{editor(index,column)}</Field>
          {column.field==='lensType'&&!isLensRequired(line.material)&&lensTypeFor(line,pColumns)&&(
            lensTypeFor({...line,lensType:''},pColumns)
              ?<small className="text-muted-foreground">请先清空对应的主架镜片颜色，再清空镜片类型。</small>
              :<Button type="button" variant="link" size="xs" disabled={disabled} onClick={()=>replaceLine(index,{lensType:''})}>清空镜片类型</Button>
          )}
        </div>)}
        <SalesDelivery billDate={draft.order.billDate} value={line.requestedDelivery} urgent={line.urgent}
          onChange={(requestedDelivery,urgent)=>replaceLine(index,{requestedDelivery,urgent})}
          disabled={disabled} invalid={issue?.row===index&&issue.field==='requestedDelivery'}/>
      </div>
    </div>}
    <div className="soe-grid-footer row-actions min-w-0 tabular-nums">
      <span>已填写 {resolved.length} / {lines.length} 行 · 金额按单行四舍五入后汇总</span>
      <span>总数量 <strong>{totalQuantity.toLocaleString('zh-CN',{maximumFractionDigits:6})}</strong></span>
      <span>总金额 <strong>{usd(total)} USD</strong></span>
    </div>
  </div>
}
