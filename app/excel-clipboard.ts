const maxText = 250000

function tooLarge() {
  return new Error('粘贴内容过大，请分批填写。')
}

function invalidRange(maxRows:number) {
  return new Error('请复制完整的矩形区域，每行列数必须一致，最多 ' + maxRows + ' 行。')
}

export function formatExcelRow(cells:string[]) {
  return cells.map(value=>/["\t\r\n]/.test(value) ? '"'+value.replaceAll('"','""')+'"' : value).join('\t')
}

export function parseExcelClipboard(text:string,maxRows:number):string[][] {
  if (text.length > maxText) throw tooLarge()
  text = text.replace(/^\uFEFF/,'')
  const rows:string[][] = [], row:string[] = []
  let value = '', quoted = false, closed = false
  function cell() {
    row.push(value.replace(/\r\n?/g,'\n'))
    value = ''
    closed = false
  }
  function record() {
    cell()
    if (rows.length >= maxRows || (rows.length && row.length !== rows[0].length)) {
      throw invalidRange(maxRows)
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

// 有些表格软件在纯文本中省略了格内换行两侧的引号。只读离线模板中的行和单元格，不将剪贴板节点挂入页面。
export function parseExcelTable(html:string,maxRows:number):string[][]|null {
  if (!/<table[\s>]/i.test(html)) return null
  if (html.length > 4000000) throw tooLarge()
  const template = document.createElement('template')
  template.innerHTML = html
  const tables = template.content.querySelectorAll('table')
  if (!tables.length) return null
  if (tables.length!==1) throw new Error('请一次复制一块表格，不要包含嵌套表格。')
  const table = tables[0]
  if (!table.rows.length || table.rows.length>maxRows) throw invalidRange(maxRows)
  for (const ignored of table.querySelectorAll('style,script,template,iframe,object')) ignored.remove()
  const width = table.rows[0].cells.length
  let size = 0
  return Array.from(table.rows,row=>{
    if (!width || row.cells.length!==width) throw invalidRange(maxRows)
    return Array.from(row.cells,cell=>{
      if (cell.colSpan!==1 || cell.rowSpan!==1) throw new Error('粘贴区域有合并单元格，请先取消合并。')
      for (const block of cell.querySelectorAll('div,p')) {
        if (block.previousSibling && block.previousSibling.nodeName!=='BR') block.before('\n')
      }
      for (const br of cell.querySelectorAll('br')) br.replaceWith('\n')
      const value = (cell.textContent ?? '').replace(/\u00a0/g,' ')
      size += value.length+1
      if (size>maxText) throw tooLarge()
      return value.trim() ? value : ''
    })
  })
}
