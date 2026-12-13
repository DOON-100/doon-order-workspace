export function parseExcelClipboard(text:string,maxRows:number):string[][] {
  if (text.length > 250000) throw new Error('粘贴内容过大，请分批填写。')
  const rows:string[][] = [], row:string[] = []
  let value = '', quoted = false, closed = false
  function cell() {
    row.push(value)
    value = ''
    closed = false
  }
  function record() {
    cell()
    if (rows.length >= maxRows || (rows.length && row.length !== rows[0].length)) {
      throw new Error('请复制完整的矩形区域，每行列数必须一致，最多 ' + maxRows + ' 行。')
    }
    rows.push(row.splice(0))
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') value += ch
      else if (text[i+1] === '"') { value += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (ch === '"' && !value && !closed) {
      quoted = true
    } else if (ch === '\t') {
      cell()
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i+1] === '\n') i++
      record()
    } else if (closed) {
      throw new Error('粘贴格式不完整，请重新从 Excel 复制连续的单元格。')
    } else value += ch
  }
  if (quoted) throw new Error('粘贴内容的引号未闭合，请重新从 Excel 复制。')
  if (value || closed || row.length || !rows.length) record()
  return rows
}
