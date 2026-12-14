'use client'

import {memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent} from 'react'
import {ArrowDownToLine, Columns3, Copy, Eraser, Grid2x2, ImagePlus, List, ListOrdered, Plus, Trash2, Undo2, X} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Tabs, TabsList, TabsTrigger} from '@/components/ui/tabs'
import {
  analyze, inactiveLensColor, isBlankLine, isUrgentDelivery, lensTypeFor, lensTypes, lineAmount, materials, newLine, normalizeLens,
  normalizeMoney, normalizeUnit, parseMaterial, unitTypes, type Issue, type SalesDraft, type SalesLine
} from '@/lib/sales-order-entry'
import {isTbc, pOptions} from '@/lib/sales-order-translate'
import {ExcelTable, useExcelColumnFilters, type ExcelSortState} from './excel-table'
import {toTsvLine} from './excel-table-prefs'
import {parseExcelClipboard} from './excel-clipboard'
import {Pager} from './ledger-panels'
import {SalesEntryImage, salesEntryImage} from './sales-order-entry-image'
import {SalesEntryDate} from './sales-order-entry-header'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {changeSalesLines, gridSnapshot, type GridSnapshot} from './sales-order-entry-lines'
import {Field} from './ui'
import './styles/sales-order-entry-grid.css'

type Point = {row:number;col:number}
type Area = {start:Point;end:Point}
type HistoryEntry = {snapshot:GridSnapshot;area:Area|null}
type TypingState = {row:number;col:number;at:number}
type SeriesSpec = {prefix:string;start:number;width:number;suffix:string;step:number}
type FillDrag = {startRow:number;endRow:number;col:number;series:boolean}
type Column = {
  field: Exclude<keyof SalesLine,'urgent'|'pFields'> | 'item' | 'amount' | 'part'
  en: string
  zh: string
  width: number
  code?: string
  required?: boolean
  options?: {value:string;label:string;keywords?:string}[]
  placeholder?: string
  numeric?: boolean
}
type GridProps = {
  draft: SalesDraft
  onChange: (patch:GridSnapshot) => void
  summary?: Pick<ReturnType<typeof analyze>,'total'|'totalQuantity'|'resolved'>
  issue?: Issue|null
  disabled?: boolean
}
const maxRows = 1000, pageSize = 30, maxHistory = 60, typingMergeMs = 800
const collator = new Intl.Collator('zh-CN',{numeric:true})
const baseColumns:Column[] = [
  {field:'item',en:'Item',zh:'件号',width:74},
  {field:'image',en:'Image',zh:'图片',width:90},
  {field:'drawing',en:'Drawing No.',zh:'图纸号',width:117,required:true},
  {field:'model',en:'Model Code',zh:'客款号',width:108},
  {field:'material',en:'Base Material',zh:'基材',width:155,required:true,placeholder:'选择基材',
    options:materials.map(({value,label}) => ({value,label:value+' · '+label}))},
  {field:'lensType',en:'Lens Type',zh:'镜片类型',width:155,required:true,placeholder:'选择镜片',
    options:lensTypes.map(([value,label]) => ({value,label}))},
  {field:'color',en:'Doon Colour Code',zh:'度昂色号',width:137,required:true},
  {field:'unit',en:'Unit',zh:'单位',width:98,placeholder:'选单位',
    options:unitTypes.map(value => ({value,label:value}))}
]
const moneyColumns:Column[] = [
  {field:'quantity',en:'Total Order Qty',zh:'数量',width:122,required:true,numeric:true},
  {field:'sourcePrice',en:'Unit Price (USD)',zh:'单价（USD）',width:133,required:true,numeric:true},
  {field:'amount',en:'Total Amount (USD)',zh:'金额（USD）',width:150,numeric:true},
  {field:'remark',en:'Remark',zh:'备注',width:186,placeholder:'选填'}
]
const keyOf = (column:Column) => column.code || column.field
const maxLength = (column:Column) => column.code ? 1000 : column.field === 'remark' ? 4000 : 256
const cellArea = (point:Point):Area => ({start:point,end:point})

function parseSeriesToken(raw:string) {
  const match = /^(.*?)(\d+)([^\d]*)$/.exec(raw.trim())
  if (!match) return null
  const num = Number(match[2])
  if (!Number.isSafeInteger(num)) return null
  return {prefix:match[1],num,width:match[2].length,suffix:match[3]}
}

function detectSeries(first:string,second?:string):SeriesSpec|null {
  const a = parseSeriesToken(first)
  if (!a) return null
  if (second === undefined) return {prefix:a.prefix,start:a.num,width:a.width,suffix:a.suffix,step:1}
  const b = parseSeriesToken(second)
  if (!b || a.prefix !== b.prefix || a.suffix !== b.suffix || b.num === a.num) return null
  return {prefix:a.prefix,start:a.num,width:Math.min(a.width,b.width),suffix:a.suffix,step:b.num-a.num}
}

function formatSeries(spec:SeriesSpec,offset:number) {
  const value = spec.start + spec.step * offset
  if (value < 0 || !Number.isSafeInteger(value)) return null
  const digits = String(value)
  return spec.prefix + (spec.width > digits.length ? digits.padStart(spec.width,'0') : digits) + spec.suffix
}

function readValue(line:SalesLine,column:Column,pColumns:string[]) {
  switch (column.field) {
    case 'item': return ''
    case 'part': return inactiveLensColor(column.code!,lensTypeFor(line,pColumns)) ? '' : line.pFields[column.code!] || ''
    case 'lensType': return lensTypeFor(line,pColumns)
    case 'amount': return lineAmount(line)?.toFixed(2) || ''
    default: return line[column.field]
  }
}

function editValue(line:SalesLine,column:Column,value:string):SalesLine {
  return column.code ? {...line,pFields:{...line.pFields,[column.code]:value}} : {...line,[column.field]:value}
}

function pasteValue(line:SalesLine,column:Column,raw:string,row:number) {
  const {field,zh,options,numeric} = column
  if (field === 'amount' || field === 'item') return line
  if (field === 'image') return {...line,image:''}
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

const Editor = memo(function Editor({row,column,value,disabled,change}:{
  row:number;column:Column;value:string;disabled:boolean;change:(row:number,column:Column,value:string)=>void
}) {
  const label = column.zh + '，第 ' + (row+1) + ' 行'
  const props = {'aria-label':label,value,disabled,placeholder:column.placeholder}
  if (column.options) return <SalesEntryPicker {...props} options={column.options} onChange={next=>change(row,column,next)}/>
  if (column.field === 'remark') return <textarea {...props} rows={1} title={value} maxLength={maxLength(column)}
    onChange={event=>change(row,column,event.target.value)}/>
  return <Input {...props} title={value} autoComplete="off" spellCheck={false} maxLength={maxLength(column)}
    inputMode={column.numeric ? 'decimal' : 'text'} onChange={event=>change(row,column,event.target.value)}/>
})

const valuesOf = (record:{values:string[]}) => record.values

export function SalesOrderEntryGrid({draft,onChange,summary,issue,disabled = false}:GridProps) {
  const {lines,pColumns,autoLensColumns} = draft
  const columns = useMemo<Column[]>(() => {
    const parts = pOptions.filter(p => pColumns.includes(p.code)).map<Column>(({code,zh,en}) =>
      ({field:'part',code,en,zh,width:167}))
    const manual = parts.filter(column => !autoLensColumns?.includes(column.code!))
    const appended = (autoLensColumns ?? []).flatMap(code => parts.filter(column => column.code === code))
    return [...baseColumns,...manual,...moneyColumns,...appended]
  },[pColumns,autoLensColumns])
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
  const [message,setMessage] = useState('')
  const [notice,setNotice] = useState('')
  const [reading,setReading] = useState<number|null>(null)
  const [editingRows,setEditingRows] = useState<number[]|null>(null)
  const [historySize,setHistorySize] = useState({undo:0,redo:0})
  const table = useRef<HTMLTableElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const uploadRow = useRef(0)
  const dragging = useRef(false)
  const fillDrag = useRef<FillDrag|null>(null)
  const undoStack = useRef<HistoryEntry[]>([])
  const redoStack = useRef<HistoryEntry[]>([])
  const lastTyping = useRef<TypingState|null>(null)
  const rows = useMemo(() => {
    if (editingRows) return editingRows.map(index => records[index]).filter(Boolean)
    if (!sort) return filters.rows
    const {column,dir} = sort
    return filters.rows.slice().sort((a,b) => {
      const left = a.values[column], right = b.values[column]
      if (!left || !right) return Number(!left)-Number(!right)
      const diff = columns[column]?.numeric ? Number(left)-Number(right) : collator.compare(left,right)
      return dir === 'asc' ? diff : -diff
    })
  },[editingRows,records,filters.rows,sort,columns])
  const filtered = !!Object.keys(filters.filters).length
  const pageIndex = Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1))
  const start = pageIndex*pageSize
  const current = rows.slice(start,start+pageSize)
  const first = area ? rows.findIndex(r=>r.row === area.start.row) : -1
  const last = area ? rows.findIndex(r=>r.row === area.end.row) : -1
  const active = first >= 0 && last >= 0 ? area : null
  const top = Math.min(first,last), bottom = Math.max(first,last)
  const left = active ? Math.min(active.start.col,active.end.col) : -1
  const right = active ? Math.max(active.start.col,active.end.col) : -1
  const multi = active && (left !== right || top !== bottom)
  const index = active?.start.row ?? current[0]?.row ?? 0
  const line = lines[index]
  const {total,totalQuantity,resolved} = useMemo(()=>summary ?? analyze(draft),[summary,draft])
  const sheet = mode === 'sheet'
  const latest = useRef({draft,lines,onChange,disabled,area,sheet,columns,rows})
  useLayoutEffect(() => {
    const layoutChanged = latest.current.columns !== columns
    latest.current = {draft,lines,onChange,disabled,area,sheet,columns,rows}
    // ExcelTable 在列结构变化时重新挂载，先把焦点还给选区，确保紧接的撤回仍由表格接收。
    if (layoutChanged && sheet && area && columns[area.start.col]) {
      focus(area.start.row,keyOf(columns[area.start.col]),true)
    }
  })
  const runRef = useRef<typeof run>(() => {})
  const hidden = (col:number) => table.current?.tHead?.rows[0].cells[col]?.hasAttribute('data-excel-hidden')
  const visible = (from:number,to:number) => columns.map((_,i)=>i).filter(i=>i>=from && i<=to && !hidden(i))
  const reset = () => {setArea(null);setEditingRows(null);setPage(0);setNotice('')}
  const filterModel = {...filters,rows,
    setFilter:(...args:Parameters<typeof filters.setFilter>)=>{reset();filters.setFilter(...args)},
    clearFilters:()=>{reset();filters.clearFilters()},
    sort:{value:sort,set:(value:ExcelSortState)=>{reset();setSort(value)}}}

  useEffect(() => {
    const stop = (event:PointerEvent) => {
      dragging.current = false
      const drag = fillDrag.current
      fillDrag.current = null
      if (!drag || event.type === 'pointercancel') return
      const currentArea = latest.current.area
      if (!currentArea) return
      const curRows = latest.current.rows
      const s0 = curRows.findIndex(r => r.row === drag.startRow)
      const s1 = curRows.findIndex(r => r.row === drag.endRow)
      const target = curRows.findIndex(r => r.row === currentArea.end.row)
      if (s0 >= 0 && target > Math.max(s0,s1)) {
        runRef.current(drag.series ? 'series' : 'down',undefined,undefined,s0 === s1)
      }
    }
    window.addEventListener('pointerup',stop)
    window.addEventListener('pointercancel',stop)
    return () => {
      window.removeEventListener('pointerup',stop)
      window.removeEventListener('pointercancel',stop)
    }
  },[])

  function focus(row:number,field:string,clearSelection=false) {
    const apply = () => {
      const target = root.current?.querySelector<HTMLElement>('[data-soe-row="'+row+'"] [data-field="'+field+'"]')
      if (!target) return false
      target.scrollIntoView({block:'nearest',inline:'nearest'})
      const input = target.querySelector<HTMLElement>('input[aria-label],textarea')
      input?.focus({preventScroll:true})
      if (clearSelection) clearTextSelection()
      return true
    }
    if (!apply()) requestAnimationFrame(() => { apply() })
  }
  useEffect(() => {
    if (!issue || (issue.row === null && issue.field !== 'items')) return
    const row = issue.row ?? 0
    const col = Math.max(2,columns.findIndex(column => keyOf(column) === issue.field))
    filters.clearFilters()
    setSort(null)
    setEditingRows(null)
    setPage(Math.floor(row/pageSize))
    setArea(cellArea({row,col}))
    if (issue.field === 'requestedDelivery' || hidden(col)) setMode('form')
    focus(row,issue.field === 'requestedDelivery' ? issue.field : keyOf(columns[col]))
  },[issue])

  const syncHistory = useCallback(() => {
    setHistorySize({undo:undoStack.current.length,redo:redoStack.current.length})
  },[])

  const commitLines = useCallback((next:SalesLine[],typing?:{row:number;col:number}) => {
    const {draft:current,lines:before,onChange,area:currentArea} = latest.current
    if (next === before) return
    const now = Date.now()
    const merge = typing && lastTyping.current &&
      lastTyping.current.row === typing.row && lastTyping.current.col === typing.col &&
      now - lastTyping.current.at <= typingMergeMs && undoStack.current.length > 0
    if (!merge) {
      undoStack.current.push({snapshot:gridSnapshot(current),area:currentArea})
      if (undoStack.current.length > maxHistory) undoStack.current.shift()
    }
    redoStack.current = []
    lastTyping.current = typing ? {...typing,at:now} : null
    syncHistory()
    onChange(changeSalesLines(current,next))
  },[syncHistory])

  const restoreHistory = useCallback((direction:'undo'|'redo') => {
    const {draft:current,onChange,disabled:isDisabled,area:currentArea,sheet:isSheet,columns:cols,rows:visibleRows} = latest.current
    if (isDisabled) return
    const source = direction === 'undo' ? undoStack.current : redoStack.current
    const target = direction === 'undo' ? redoStack.current : undoStack.current
    const entry = source.pop()
    if (!entry) return
    target.push({snapshot:gridSnapshot(current),area:currentArea})
    if (target.length > maxHistory) target.shift()
    lastTyping.current = null
    syncHistory()
    setMessage('')
    latest.current.area = entry.area
    setArea(entry.area)
    setNotice(direction === 'undo' ? '已撤回上一步修改' : '已重做修改')
    onChange(changeSalesLines(current,entry.snapshot.lines,entry.snapshot))
    if (entry.area && isSheet) {
      const rowIndex = visibleRows.findIndex(r => r.row === entry.area!.start.row)
      if (rowIndex >= 0) setPage(Math.floor(rowIndex/pageSize))
      const col = cols[entry.area.start.col]
      if (col && entry.area.start.col >= 2 && col.field !== 'amount') focus(entry.area.start.row,keyOf(col))
      else root.current?.focus({preventScroll:true})
    } else {
      root.current?.focus({preventScroll:true})
    }
  },[syncHistory])

  const replaceLine = useCallback((row:number,update:(line:SalesLine)=>SalesLine,typingCol?:number) => {
    const {lines,disabled} = latest.current
    if (disabled || !lines[row]) return
    const next = lines.slice()
    next[row] = update(lines[row])
    setMessage('')
    setNotice('')
    commitLines(next,typingCol === undefined ? undefined : {row,col:typingCol})
  },[commitLines])
  const change = useCallback((row:number,column:Column,value:string) => {
    const col = columns.indexOf(column)
    replaceLine(row,line=>editValue(line,column,value),column.options ? undefined : col >= 0 ? col : undefined)
  },[columns,replaceLine])

  async function insertImage(row:number,file:File) {
    if (disabled || reading !== null) return
    setReading(row)
    setMessage('')
    try {
      const image = await salesEntryImage(file)
      if (!root.current || latest.current.disabled) return
      if (latest.current.lines[row] !== lines[row]) throw new Error('目标行已改变，请重新上传。')
      replaceLine(row,line=>({...line,image}))
    } catch (error) {
      setMessage(error instanceof DOMException ? '无法读取图片，请确认图片完整。' : (error as Error).message)
    } finally {
      setReading(null)
    }
  }

  function rowsAction(action:'add'|'copy'|'remove') {
    const next = lines.slice()
    let row = index
    if (action === 'add') {
      row = next.length
      next.push(...Array.from({length:Math.min(5,maxRows-next.length)},()=>newLine()))
    } else if (action === 'copy') {
      next.splice(++row,0,{...line,pFields:{...line.pFields}})
    } else {
      next.splice(row,1)
      if (!next.length) next.push(newLine())
      row = Math.min(row,next.length-1)
    }
    filterModel.clearFilters()
    setSort(null)
    setPage(Math.floor(row/pageSize))
    setArea(cellArea({row,col:2}))
    setMessage('')
    commitLines(next)
    focus(row,'drawing')
  }

  function batch(action:'down'|'series'|'column'|'clear'|'uniform'|'paste',matrix?:string[][],origin?:Point,singleDrag=false) {
    const targetArea = origin ? cellArea(origin) : active
    if (!targetArea || disabled) return
    const targetFirst = rows.findIndex(r=>r.row === targetArea.start.row)
    const targetLast = rows.findIndex(r=>r.row === targetArea.end.row)
    if (targetFirst < 0 || targetLast < 0) return
    const targetTop = Math.min(targetFirst,targetLast), targetBottom = Math.max(targetFirst,targetLast)
    const targetLeft = Math.min(targetArea.start.col,targetArea.end.col)
    const targetRight = Math.max(targetArea.start.col,targetArea.end.col)
    const targetMulti = targetLeft !== targetRight || targetTop !== targetBottom
    const targetLine = lines[targetArea.start.row]
    setNotice('')
    setMessage('')
    const from = targetArea.start
    const next = lines.slice()
    const cols = visible(targetLeft,targetRight)
    const clear = action === 'clear'
    const single = matrix?.length === 1 && matrix[0].length === 1
    const pasted = matrix && !(single && targetMulti)
    const selected = pasted ? visible(targetLeft,columns.length-1) : action === 'column' ? visible(from.col,from.col) : cols
    const source = readValue(targetLine,columns[from.col],pColumns)
    const seriesMode = action === 'series'
    const down = action === 'down' || seriesMode
    if (!clear && !matrix && !down && from.col === 1) return
    const auto = down && !targetMulti
    const above = auto && !source.trim()
    if (auto && (from.col < 2 || !selected.length || inactiveLensColor(keyOf(columns[from.col]),lensTypeFor(targetLine,pColumns)))) {
      setNotice('请选择可填写的文字、数字或选项')
      return
    }
    if (above && (!targetTop || !readValue(rows[targetTop-1].line,columns[from.col],pColumns).trim())) {
      setNotice('请先在当前格或上一格填写内容')
      return
    }
    if (down && !auto && targetTop === targetBottom) {
      setNotice('请选中单个来源格，或向下框选多行')
      return
    }
    const baseRow = above ? targetTop-1 : targetTop
    const colSeries = new Map<number,SeriesSpec>()
    const seeded = new Set<number>()
    if (down) {
      for (const colIndex of selected) {
        const column = columns[colIndex]
        if (!['drawing','model','color','part'].includes(column.field)) continue
        const firstVal = readValue(rows[baseRow].line,column,pColumns)
        if (!firstVal.trim()) continue
        const continuePair = selected.length === 1 && (column.field === 'color' || seriesMode)
        const hasTwo = !auto && !singleDrag && (continuePair || targetBottom > targetTop+1)
        const secondVal = hasTwo ? readValue(rows[targetTop+1].line,column,pColumns).trim() : ''
        const detected = secondVal ? detectSeries(firstVal,secondVal) : seriesMode ? detectSeries(firstVal) : null
        if (detected && secondVal) seeded.add(colIndex)
        if (detected) colSeries.set(colIndex,detected)
      }
      if (seriesMode && !colSeries.size) {
        setNotice('请选择含数字的图纸号、客款号、色号或工艺编码（如 C1、C01）')
        return
      }
    }
    const extendPair = selected.length === 1 && seeded.size === 1 && targetBottom === targetTop+1
    const extend = (auto && !above) || extendPair
    const begin = action === 'column' ? 0 : extendPair ? targetTop+2 : down && !above ? targetTop+1 : targetTop
    const end = pasted ? targetTop + matrix.length - 1 : action === 'column' || extend ? rows.length - 1 : targetBottom
    const reserved = extend && begin<=end && rows.slice(begin).every(record=>isBlankLine(record.line))
    let filled = 0
    let stopped = false
    if (pasted && matrix[0].length > selected.length) throw new Error('粘贴列数超过表头，请先调整表头。')
    if (end >= rows.length && (sort || filtered)) throw new Error('粘贴范围超过当前可见行，请先取消筛选和排序。')
    if (end >= maxRows) throw new Error('粘贴后将超过 1000 行，请拆分订单。')
    const stepBase = new Map<number,number>()
    for (let i = begin; i <= end; i++) {
      const row = rows[i]?.row ?? i
      let result = next[row] || newLine()
      if (extend && !reserved && isBlankLine(result)) continue
      const values = pasted ? matrix[i-targetTop] : null
      for (let j = 0; j < (values?.length ?? selected.length); j++) {
        const colIndex = selected[j]
        const column = columns[colIndex]
        if (column.field === 'item' || column.field === 'amount') continue
        if (column.field === 'image' && !clear) continue
        let raw:string
        if (clear) raw = ''
        else if (down) {
          const spec = colSeries.get(colIndex)
          if (spec) {
            const offset = (stepBase.get(colIndex) ?? (extendPair ? 1 : 0)) + 1
            stepBase.set(colIndex,offset)
            const value = formatSeries(spec,offset)
            if (value === null) {
              stopped = true
              continue
            }
            raw = value
          } else {
            if (seriesMode) continue
            raw = readValue(rows[baseRow].line,column,pColumns)
          }
        } else {
          raw = values?.[j] ?? matrix?.[0][0] ?? source
        }
        if (!raw && values && column.field === 'lensType' && j > 0 && columns[selected[j-1]].field === 'material'
          && parseMaterial(values[j-1]).lensType) continue
        if (!clear && column.code && inactiveLensColor(column.code,lensTypeFor(result,pColumns))) {
          if (values && raw.trim() && !/^[-—–/]+$/.test(raw.trim())) throw new Error('第 '+(row+1)+' 行的'+column.zh+'与镜片类型不符。')
          continue
        }
        if (down) {
          const existing = readValue(result,column,pColumns)
          if (!raw.trim() || raw === existing) continue
          filled++
        }
        result = pasteValue(result,column,raw,row)
      }
      next[row] = result
    }
    if (down) {
      const warning = stopped ? '序列已到数值边界，后续单元格保持不变。' : ''
      if (!filled) {
        setNotice(warning || '没有需要填充的单元格')
        return
      }
      commitLines(next)
      setNotice(warning+(colSeries.size ? '已按序列填充 ' : '已填充 ')+filled+' 个单元格，可按 Ctrl + Z 撤回')
      return
    }
    commitLines(next)
    if (pasted) {
      setArea({start:{row:rows[targetTop].row,col:targetLeft},end:{row:rows[end]?.row ?? end,col:selected[matrix[0].length-1]}})
      if (matrix.length > 1 || matrix[0].length > 1) setNotice('已粘贴 '+matrix.length+' 行 × '+matrix[0].length+' 列，可按 Ctrl + Z 撤回')
    } else if (matrix && targetMulti) {
      setNotice('已填入 '+(targetBottom-targetTop+1)+' 行 × '+cols.length+' 列，可按 Ctrl + Z 撤回')
    }
  }

  function run(action:Parameters<typeof batch>[0],text?:string,origin?:Point,singleDrag=false) {
    try {
      batch(action,text ? parseExcelClipboard(text,maxRows) : undefined,origin,singleDrag)
    } catch (error) {
      setMessage((error as Error).message + ' 本次未修改任何单元格。')
    }
  }
  runRef.current = run

  function paste(event:ClipboardEvent<HTMLDivElement>) {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-soe-row]')
    if (!target || disabled || !root.current?.contains(target)) return
    const text = event.clipboardData.getData('text/plain')
    const image = Array.from(event.clipboardData.files).find(file => file.type.startsWith('image/'))
    const matrix = /[\t\r\n]/.test(text)
    if (image && !matrix) {
      event.preventDefault()
      void insertImage(Number(target.dataset.soeRow),image)
      return
    }
    if (!sheet || !text || !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) return
    const cell = event.target.closest<HTMLElement>('[data-field]')
    const targetRow = Number(target.dataset.soeRow)
    const targetCol = cell ? columns.findIndex(c => keyOf(c) === cell.dataset.field) : -1
    const origin = targetCol >= 0 ? {row:targetRow,col:targetCol} : active?.start
    if (!origin) return
    const column = columns[origin.col]
    lastTyping.current = null
    const hasTextSelection = event.target.selectionStart !== null && event.target.selectionEnd !== null &&
      event.target.selectionStart !== event.target.selectionEnd
    const inMulti = !hasTextSelection && !!(multi && active && origin.row === active.start.row && origin.col === active.start.col)
    if (!matrix && hasTextSelection && multi) setArea(cellArea(origin))
    if (!matrix && !inMulti && !column.numeric && !column.options) return
    event.preventDefault()
    run('paste',text,!matrix && inMulti ? undefined : origin)
  }

  function handleUndoKey(event:KeyboardEvent<HTMLElement>) {
    if (disabled || event.nativeEvent.isComposing || event.defaultPrevented) return
    const ctrl = event.ctrlKey || event.metaKey
    if (!ctrl || event.altKey) return
    const key = event.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    const target = event.target as HTMLElement
    if (target instanceof HTMLInputElement && target.getAttribute('aria-expanded') === 'true') return
    if (target.closest('thead,[data-excel-ui]') && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return
    if (key === 'z' && !event.shiftKey) {
      if (!undoStack.current.length) return
      event.preventDefault()
      restoreHistory('undo')
    } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
      if (!redoStack.current.length) return
      event.preventDefault()
      restoreHistory('redo')
    }
  }

  function keydown(event:KeyboardEvent<HTMLTableSectionElement>) {
    if (disabled || !active || event.nativeEvent.isComposing || event.defaultPrevented) return
    const ctrl = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (ctrl && key === 'd') run('down')
    else if (ctrl && key === 'enter') run('uniform')
    else if (key === 'delete') run('clear')
    else if (key === 'escape') setArea(cellArea(active.start))
    else if (key === 'enter' && event.target instanceof HTMLInputElement && event.target.getAttribute('aria-expanded') !== 'true') {
      const next = first + (event.shiftKey ? -1 : 1)
      if (rows[next]) {
        setPage(Math.floor(next/pageSize))
        focus(rows[next].row,keyOf(columns[active.start.col]))
      }
    } else return
    event.preventDefault()
  }

  function selectAll() {
    const cols = visible(2,columns.length-1).filter(i=>columns[i].field !== 'amount')
    if (!cols.length || !current.length) return
    clearTextSelection()
    const nextArea = {start:{row:current[0].row,col:cols[0]},end:{row:current[current.length-1].row,col:cols[cols.length-1]}}
    latest.current.area = nextArea
    setArea(nextArea)
    focus(current[0].row,keyOf(columns[cols[0]]),true)
  }

  function clearTextSelection() {
    window.getSelection()?.removeAllRanges()
    const focused = document.activeElement
    if (focused instanceof HTMLTextAreaElement || (focused instanceof HTMLInputElement && typeof focused.selectionStart === 'number')) {
      const pos = focused.selectionEnd ?? focused.value.length
      try { focused.setSelectionRange(pos,pos) } catch {}
    }
  }

  function locate(row:number,col:number) {
    setArea(cellArea({row,col}))
    setMessage('')
    setNotice('')
  }

  function switchMode(next:string,row = index) {
    filterModel.clearFilters()
    setSort(null)
    setPage(Math.floor(row/pageSize))
    locate(row,2)
    setMode(next)
  }

  function editor(row:number,column:Column) {
    const item = lines[row]
    const value = readValue(item,column,pColumns)
    if (column.field === 'amount') return <output className="soe-amount">{value || '—'}</output>
    if (column.field === 'image') {
      const label = '第 ' + (row+1) + ' 行产品图'
      return <div className="soe-image-slot">{value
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
      <Editor row={row} column={column} change={change} value={value} disabled={disabled}/>
  }

  const atLimit = lines.length >= maxRows
  const rowTools = <>
    <Button type="button" variant="outline" size="sm" disabled={disabled || atLimit || !active}
      onClick={()=>rowsAction('copy')}><Copy/>复制本行</Button>
    <Button type="button" variant="ghost" size="sm" disabled={disabled || !active}
      onClick={()=>rowsAction('remove')}><Trash2/>删除本行</Button>
  </>
  const rawDue = line?.requestedDelivery || ''
  const due = isUrgentDelivery(rawDue) ? '' : rawDue
  const lineUrgent = !isTbc(due) && (!!line?.urgent || isUrgentDelivery(rawDue))
  const delivery = (value:string,urgent=isUrgentDelivery(value)) => replaceLine(index,item=>({
    ...item,urgent,requestedDelivery:isUrgentDelivery(value) ? '' : isTbc(value) ? 'TBC' : value
  }))

  return <div ref={root} tabIndex={-1} className="soe-editor" onPaste={paste} onKeyDown={handleUndoKey}>
    <div className="soe-grid-head">
      <span>颜色和工艺直接填写中文（未确定可填 <strong>待复</strong>，英文单自动转为 TBC）。自动添加的镜片色列位于表格最右侧。空行不计入订单。</span>
      <div className="soe-grid-actions">
        <Tabs value={mode} onValueChange={switchMode}>
          <TabsList aria-label="明细填写方式">
            <TabsTrigger value="sheet"><Grid2x2 size={14}/> 在线表格</TabsTrigger>
            <TabsTrigger value="form"><List size={14}/> 逐行填写</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button type="button" variant="outline" size="sm" disabled={disabled || atLimit} onClick={()=>rowsAction('add')}>
          <Plus/>新增 {Math.min(5,maxRows-lines.length) || 5} 行
        </Button>
      </div>
    </div>
    <input type="file" hidden ref={upload} aria-label="选择产品图" accept="image/png,image/jpeg,image/webp"
      onChange={event=>{
        const file = event.target.files?.[0]
        if (file) void insertImage(uploadRow.current,file)
        event.target.value = ''
      }}/>
    {message && <p className="soe-grid-error" role="alert">{message}</p>}
    {sheet ? <>
      <div className="soe-grid-toolbar">
        <output aria-label="当前单元格">{active
          ? multi ? (bottom-top+1)+' 行 × '+(right-left+1)+' 列' : '第 '+(index+1)+' 行 · '+columns[active.start.col].zh
          : '未选中'}</output>
        <div className="soe-grid-actions">
          <Button type="button" variant="ghost" size="sm" title="撤回上一步修改 (Ctrl+Z)"
            disabled={disabled || !historySize.undo} onMouseDown={event=>event.preventDefault()} onClick={()=>restoreHistory('undo')}><Undo2/>撤回</Button>
          <Button type="button" variant="ghost" size="sm" disabled={disabled || !current.length} onClick={selectAll}>全选本页</Button>
          <Button type="button" variant="outline" size="sm" title="向下填充明细，选 C1、C2 两行向下填充可自动按步长递增 (Ctrl+D)"
            disabled={disabled || !active || (!multi && active.start.col < 2)}
            onMouseDown={event=>event.preventDefault()} onClick={()=>run('down')}><ArrowDownToLine/>向下填充</Button>
          <Button type="button" variant="outline" size="sm" title="按数字序号向下递增填充（如 C1 → C2 → C3）"
            disabled={disabled || !active || (!multi && active.start.col < 2)}
            onMouseDown={event=>event.preventDefault()} onClick={()=>run('series')}><ListOrdered/>序列递增</Button>
          <Button type="button" variant="outline" size="sm" title="将当前格的值填入筛选后的所有行"
            disabled={disabled || !active || active.start.col < 2} onClick={()=>run('column')}><Columns3/>整列同填</Button>
          <Button type="button" variant="ghost" size="sm" title="Delete" disabled={disabled || !active} onClick={()=>run('clear')}><Eraser/>清空选区</Button>
          {rowTools}
        </div>
      </div>
      <div className="soe-grid-hints">
        <span role="status">{notice}</span>
        拖动或双击十字柄向下填充 · 色号选 C1、C2 两格按 Ctrl + D 续号 · 其他编码用「序列递增」· Shift + 单击框选 · Ctrl + Z 撤回 · 点击件号设置交期
      </div>
      <div className="soe-table-scroll">
        <ExcelTable key={pColumns.join(',')} ref={table} className="soe-grid" filterModel={filterModel} aria-label="客户英文订单表">
          <colgroup>{columns.map(column=><col key={keyOf(column)} style={{width:column.width}}/>)}</colgroup>
          <thead>
            <tr>{columns.map(column=><th key={keyOf(column)}>{column.en}</th>)}</tr>
            <tr>{columns.map(column=><th key={keyOf(column)}>{column.zh}{column.required && <b> *</b>}</th>)}</tr>
            <tr>{columns.map((column,i)=><th key={keyOf(column)} data-filter-value={[column.code,column.zh].filter(Boolean).join(' ')}>
              {i === 0 ? '编号' : column.code}
            </th>)}</tr>
          </thead>
          <tbody onKeyDown={keydown} onCopy={event=>{
            if (!multi) return
            const target = event.target
            if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
              target.selectionStart !== null && target.selectionEnd !== null && target.selectionStart !== target.selectionEnd) return
            const cols = visible(left,right)
            event.clipboardData.setData('text/plain',rows.slice(top,bottom+1).map(record=>toTsvLine(cols.map(col=>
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
                    if (event.shiftKey && active) {
                      event.preventDefault()
                      clearTextSelection()
                      setArea({start:active.start,end:{row,col}})
                    } else {
                      const input = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement ? event.target : null
                      const selectingText = !!input && (document.activeElement === input || input.value.length > 0)
                      dragging.current = event.pointerType === 'mouse' && !selectingText
                      locate(row,col)
                    }
                  }}
                  onPointerEnter={event=>{
                    if (fillDrag.current && event.buttons === 1 && editable) {
                      const start = {row:fillDrag.current.startRow,col:fillDrag.current.col}
                      const nextArea = {start,end:{row,col:fillDrag.current.col}}
                      latest.current.area = nextArea
                      setArea(nextArea)
                      return
                    }
                    if (!dragging.current || event.buttons !== 1 || !active || !editable) return
                    if (row !== active.start.row || col !== active.start.col) clearTextSelection()
                    setArea({start:active.start,end:{row,col}})
                  }}
                  onFocus={()=>{
                    if (!editable) return
                    const currentArea = latest.current.area
                    if (currentArea?.start.row !== row || currentArea.start.col !== col) locate(row,col)
                    if ((sort || filtered) && !editingRows) setEditingRows(rows.map(record=>record.row))
                  }}>
                  {col === 0 ? <button type="button" className="soe-row-number" title="逐行填写与交期" aria-label={'填写第 '+(row+1)+' 行'}
                    onClick={()=>switchMode('form',row)}>{row+1}</button> : editor(row,column)}
                  {!disabled && col>=2 && editable && values[col].trim() &&
                    <span className="soe-fill-handle" data-excel-ui="" aria-hidden="true" title="向下拖动或双击填充（按住 Alt 序列递增，如 C1→C5）"
                      onPointerDown={event=>{
                        event.stopPropagation()
                        event.preventDefault()
                        if (event.button !== 0) return
                        const keepRange = !!(active && active.start.col === col && active.end.col === col && active.end.row === row)
                        const startRow = keepRange ? active.start.row : row
                        fillDrag.current = {startRow,endRow:row,col,series:event.altKey}
                        if (!keepRange) locate(row,col)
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
      <div className="soe-grid-toolbar">
        <strong>第 {index+1} 行 / 共 {lines.length} 行</strong>
        <div className="soe-grid-actions">
          <Button type="button" variant="outline" size="sm" disabled={index <= 0} onClick={()=>locate(index-1,2)}>上一行</Button>
          <Button type="button" variant="outline" size="sm" disabled={index >= lines.length-1} onClick={()=>locate(index+1,2)}>下一行</Button>
          {rowTools}
        </div>
      </div>
      <div className="soe-row-form">
        {columns.slice(1).map(column => <div key={keyOf(column)} data-field={keyOf(column)}
          aria-invalid={issue?.row === index && issue.field === keyOf(column) || undefined}>
          <Field label={[column.code,column.zh,column.required?'*':''].filter(Boolean).join(' ')}>{editor(index,column)}</Field>
        </div>)}
        <div data-field="requestedDelivery" aria-invalid={issue?.row === index && issue.field === 'requestedDelivery' || undefined}>
          <Field label="本行交期">
            <SalesEntryDate label="本行交期" value={due} minDate={draft.order.billDate}
              disabled={disabled || lineUrgent} onChange={delivery}/>
          </Field>
        </div>
        <div className="soe-due-options">
          <label><input type="checkbox" disabled={disabled} checked={isTbc(due)} onChange={event=>delivery(event.target.checked?'TBC':'')}/> TBC 待复</label>
          <label><input type="checkbox" disabled={disabled} checked={lineUrgent}
            onChange={event=>delivery(isTbc(due)?'':due,event.target.checked)}/> 加急</label>
        </div>
      </div>
    </div>}
    <div className="soe-grid-footer">
      <span>已填写 {resolved.length} / {lines.length} 行 · 金额按单行四舍五入后汇总</span>
      <span>总数量 <strong>{totalQuantity.toLocaleString('zh-CN',{maximumFractionDigits:6})}</strong></span>
      <span>总金额 <strong>{total.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})} USD</strong></span>
    </div>
  </div>
}
