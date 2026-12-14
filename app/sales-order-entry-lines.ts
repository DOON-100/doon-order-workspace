import type {SalesDraft, SalesLine} from '@/lib/sales-order-entry'
import {zhKey} from '@/lib/sales-order-translate'

export type GridSnapshot = Pick<SalesDraft,'lines'|'pColumns'|'autoLensColumns'|'zhOverrides'|'enOverrides'>

export function gridSnapshot({lines,pColumns,autoLensColumns,zhOverrides,enOverrides}:SalesDraft):GridSnapshot {
  return {lines,pColumns,autoLensColumns,zhOverrides,enOverrides}
}

export function changeSalesLines(before:GridSnapshot,lines:SalesLine[],restore?:GridSnapshot):GridSnapshot {
  let {pColumns,autoLensColumns} = restore ?? before
  if (!restore) {
    const added = ['P38','P39'].filter(code => !pColumns.includes(code) &&
      lines.some(line => line.lensType === (code === 'P38' ? 'optical' : 'sun')))
    if (added.length) {
      pColumns = [...pColumns,...added]
      autoLensColumns = [...autoLensColumns ?? [],...added]
    }
  }

  // 增删行时按保留行的对象身份迁移译文。粘贴扩行时，原位更新的行按下标对应。
  const zhOverrides:Record<string,string> = {}, enOverrides:Record<string,string> = {}
  if (Object.keys(before.zhOverrides).length || before.enOverrides || restore) {
    const indices = new Map(before.lines.map((line,i) => [line,i]))
    const retained = new Set(lines)
    lines.forEach((line,row) => {
      const oldRow = indices.get(line) ?? (retained.has(before.lines[row]) ? -1 : row)
      const old = before.lines[oldRow]
      for (const code of Object.keys(line.pFields)) {
        if (!line.pFields[code]) continue
        const unchanged = old?.pFields[code] === line.pFields[code]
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
