import {isLensRequired,lensPartFor,lensTypeFor,lensTypes,type SalesDraft,type SalesLine} from '@/lib/sales-order-entry'
import {zhKey} from '@/lib/sales-order-translate'

export type GridSnapshot = Pick<SalesDraft,'lines'|'pColumns'|'autoLensColumns'|'zhOverrides'|'enOverrides'>

export function translationSources(line:SalesLine,columns:string[]) {
  // 两种镜片的译文各自保留，切换后再选回原类型仍可恢复默认镜片的手工改译。
  const fields={...line.pFields}
  if (!isLensRequired(line.material) && !lensTypeFor(line,columns)) return fields
  for (const [type] of lensTypes) {
    const lens=lensPartFor(type,line.pFields)
    if (lens&&(line.lensType===type||columns.includes(lens.code))) fields[lens.code]=lens.value
  }
  return fields
}

export function changeSalesLines(before:GridSnapshot,lines:SalesLine[],restore?:GridSnapshot):GridSnapshot {
  let {pColumns,autoLensColumns} = restore ?? before
  const added = restore ? [] : ['P38','P39'].filter(code=>!pColumns.includes(code) &&
    lines.some(line=>line.lensType===(code==='P38' ? 'optical' : 'sun')))
  if (added.length) {
    pColumns = [...pColumns,...added]
    autoLensColumns = [...autoLensColumns ?? [],...added]
  }

  // 增删行时按保留行的对象身份迁移译文。粘贴扩行时，原位更新的行按下标对应。
  const zhOverrides:Record<string,string> = {}, enOverrides:Record<string,string> = {}
  if (Object.keys(before.zhOverrides).length || before.enOverrides || restore) {
    const indices = new Map(before.lines.map((line,i) => [line,i]))
    const retained = new Set(lines)
    lines.forEach((line,row) => {
      const oldRow = indices.get(line) ?? (retained.has(before.lines[row]) ? -1 : row)
      const oldLine=before.lines[oldRow]
      const fields=translationSources(line,pColumns)
      const oldFields=oldLine===line&&pColumns===before.pColumns?fields:oldLine&&translationSources(oldLine,before.pColumns)
      for (const [code,value] of Object.entries(fields)) {
        if (!value) continue
        const unchanged = oldFields?.[code] === value
        const source = unchanged ? before : restore
        if (!source) continue
        const from = zhKey(unchanged ? oldRow : row,code), to = zhKey(row,code)
        if (source.zhOverrides[from]) zhOverrides[to] = source.zhOverrides[from]
        if (source.enOverrides?.[from]) enOverrides[to] = source.enOverrides[from]
      }
    })
  }
  return {lines,pColumns,autoLensColumns,zhOverrides,enOverrides:Object.keys(enOverrides).length ? enOverrides : undefined}
}
