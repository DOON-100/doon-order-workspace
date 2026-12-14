import {strToU8,zipSync} from 'fflate'
import {escapeXml} from './markup-escape'
import {orderTypeNames} from './sales-order-translate'
import {salesDate,type analyze,type SalesDraft} from './sales-order-entry'
import {imageRatio} from './sales-order-image'
import type {OrderSheet,SheetKind} from './sales-order-workbooks'

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
type Cell = string|number|null
type Style = {font?:number;fill?:number;numberFormat?:number;align?:'left'|'center'|'right';wrap?:boolean}
type Edge = 'thin'|'medium'|'double'|undefined

function makeStyles(withNote:boolean) {
  const fonts = [
    [10,'000000','Arial',false], [10,'000000','Arial',true], [11,'000000','Arial',true],
    [10,'14283D','Microsoft YaHei',false], [10,'14283D','Arial',true], [11,'000000','Arial',false],
    [16,'14283D','Microsoft YaHei',true]
  ].map(([size,color,name,bold])=>`<font>${bold?'<b/>':''}<sz val="${size}"/><color rgb="FF${color}"/><name val="${name}"/></font>`)
  const fills = ['none','gray125'].map(value=>`<fill><patternFill patternType="${value}"/></fill>`)
  for (const color of ['FFFFFF','5B9BD5','FFFF00','EBF3FA']) {
    fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/></patternFill></fill>`)
  }
  const borders:string[] = []
  const styles:string[] = []
  function border(left?:Edge,right?:Edge,top?:Edge,bottom?:Edge) {
    const sides = Object.entries({left,right,top,bottom}).map(([side,width])=>
      width?`<${side} style="${width}"><color rgb="FF000000"/></${side}>`:`<${side}/>`)
    return borders.push(`<border>${sides.join('')}<diagonal/></border>`)-1
  }
  function style(id:number,{font=0,fill=2,numberFormat=0,align='center',wrap=false}:Style={}) {
    const alignment = `<alignment horizontal="${align}" vertical="center" ${wrap?'wrapText':'shrinkToFit'}="1"/>`
    return styles.push(`<xf numFmtId="${numberFormat}" fontId="${font}" fillId="${fill}" borderId="${id}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyFill="1" applyAlignment="1">${alignment}</xf>`)-1
  }
  function edges(top:Edge,bottom:Edge,options:Style) {
    return [0,1,2].map(i=>style(border(i===0?'medium':'thin',i===2?'medium':'thin',top,bottom),options))
  }
  const empty = border()
  style(empty,{fill:0})
  const thin = border('thin','thin','thin','thin')
  const underline = border(undefined,undefined,'medium','double')
  const total = border('thin','thin','thin','medium')
  const format = {
    first:[style(border('medium',undefined,'medium'),{font:1,align:'left'}),style(border(undefined,undefined,'medium'),{font:1}),style(border(undefined,'medium','medium'),{font:2})],
    top:[style(border('medium'),{font:1,align:'left'}),style(empty,{font:1}),style(border(undefined,'medium'),{font:2})],
    customer:style(underline,{font:1}), grade:style(underline,{font:2,fill:4}),
    value:style(border(undefined,undefined,'double','double'),{font:1}),
    title:style(border('medium'),{font:6}),
    header:edges('medium','thin',{font:3,fill:3,wrap:true}),
    code:edges('thin','thin',{font:4}), body:edges('thin','thin',{wrap:true}),
    number:style(thin,{font:5}), money:style(thin,{numberFormat:164}), cny:style(thin,{numberFormat:165}),
    sum:edges('thin','medium',{font:4,fill:5}),
    sumLabel:style(border('medium','thin','thin','medium'),{font:4,fill:5,align:'right'}),
    sumMoney:style(total,{font:4,fill:5,numberFormat:164}),
    label:style(empty,{font:5,align:'right'}), signer:style(empty,{font:5,align:'left'}),
    outside:style(thin,{font:3,fill:5}), outsidePrice:style(thin,{numberFormat:164,fill:0}),
    noteTitle:withNote?style(empty,{font:4,fill:5,align:'left'}):0,
    noteBody:withNote?style(empty,{font:3,align:'left',wrap:true}):0
  }
  const section = (name:string,items:string[])=>`<${name} count="${items.length}">${items.join('')}</${name}>`
  const content = `${xml}<styleSheet xmlns="${main}">
    <numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;US$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="0.00##"/></numFmts>
    ${section('fonts',fonts)}${section('fills',fills)}${section('borders',borders)}
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    ${section('cellXfs',styles)}
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`
  return {format,content}
}

const regularStyles = makeStyles(false), noteStyles = makeStyles(true)
function letter(column:number):string {
  return (column<26?'':letter(Math.floor(column/26)-1))+String.fromCharCode(65+column%26)
}

function cell(address:string,value:Cell,style:number) {
  const tag = `<c r="${address}" s="${style}"`
  if (value===null || value==='') return tag+'/>'
  if (typeof value==='number') return tag+`><v>${value}</v></c>`
  if (value.length>32767 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(value)) {
    throw new Error('单元格 '+address+' 含有 Excel 无法保存的文字，请检查录入内容')
  }
  const text = escapeXml(value.replace(/_x[0-9a-f]{4}_/gi,s=>'_x005F_'+s.slice(1))).replaceAll('\r','&#13;')
  return tag+` t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
}

function relationships(items:string[][]) {
  const links = items.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${relationship}/${type}" Target="${target}"/>`)
  return xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+links.join('')+'</Relationships>'
}

function noteLines(text:string,limit:number) {
  const lines:string[] = []
  function width(c:string):number {
    if (c==='\t') return 4
    if (/[\p{Mark}\u200d]/u.test(c)) return 0
    if (/[MWmw@%]|[^\x20-\xff]/.test(c)) return 2
    return /[A-Z]/.test(c)?1.5:1
  }
  for (const paragraph of text.split(/\r\n?|\n/)) {
    let line = '', used = 0
    function flush() {lines.push(line);line='';used=0}
    for (const word of paragraph.match(/[!-~]+|[^]/gu) || []) {
      const units = Array.from(word,width).reduce((a,b)=>a+b,0)
      if (used && units<=limit && used+units>limit) flush()
      for (const char of word) {
        const size = width(char)
        if (used+size>limit) flush()
        line+=char
        used+=size
      }
    }
    flush()
  }
  return lines
}

const pictureHeight = 160
type ImageCell = {row:number;url:string;box?:{column:number;width:number}}
function drawings(images:ImageCell[],files:Record<string,Uint8Array>) {
  const links:string[][] = []
  const anchors = images.map(({row,url,box},i)=>{
    const [header,data] = url.split(',',2)
    if (!/^data:image\/(jpeg|png);base64$/.test(header) || !data) throw new Error('请使用 JPEG 或 PNG 图片')
    const name = 'image'+(i+1)+(header.includes('png')?'.png':'.jpeg')
    const bytes = Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    files['xl/media/'+name] = bytes
    links.push(['image','../media/'+name])
    const picture = `<xdr:pic>
        <xdr:nvPicPr><xdr:cNvPr id="${i+2}" name="${name}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
        <xdr:blipFill><a:blip r:embed="rId${i+1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
        <xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
      </xdr:pic><xdr:clientData/>`
    if (box) {
      const ratio = imageRatio(bytes), height = Math.min(pictureHeight-12,(box.width-12)/ratio)
      const emu = (pixels:number)=>Math.max(1,Math.round(pixels*9525))
      return `<xdr:oneCellAnchor>
        <xdr:from><xdr:col>${box.column}</xdr:col><xdr:colOff>${emu(6)}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${emu((pictureHeight-height)/2)}</xdr:rowOff></xdr:from>
        <xdr:ext cx="${emu(height*ratio)}" cy="${emu(height)}"/>${picture}
      </xdr:oneCellAnchor>`
    }
    return `<xdr:twoCellAnchor editAs="oneCell">
      <xdr:from><xdr:col>1</xdr:col><xdr:colOff>45720</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>2</xdr:col><xdr:colOff>-45720</xdr:colOff><xdr:row>${row+1}</xdr:row><xdr:rowOff>-38100</xdr:rowOff></xdr:to>
      ${picture}
    </xdr:twoCellAnchor>`
  })
  files['xl/drawings/drawing1.xml'] = strToU8(`${xml}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${relationship}">${anchors.join('')}</xdr:wsDr>`)
  files['xl/drawings/_rels/drawing1.xml.rels'] = strToU8(relationships(links))
  files['xl/worksheets/_rels/sheet1.xml.rels'] = strToU8(relationships([['drawing','../drawings/drawing1.xml']]))
}

export function writeOrderSheet(sheet:OrderSheet,report:ReturnType<typeof analyze>,kind:SheetKind,reviewer:string,note?:SalesDraft['note'],legacy=false) {
  const {columns,rows} = sheet
  const {format,content} = note ? noteStyles : regularStyles
  const {outputOrder:order,total,totalQuantity,totalProductionQty} = report
  const english = kind==='customer', kingdee = kind==='kingdee', pmc = kind==='pmc'
  const last = columns.length-(pmc?2:1), right = last-2
  const freeze = kingdee?3:6
  const name = kingdee?'sheet1（名称勿改）':english?'Sales Order':'生产单-PMC'
  const lines:string[] = [], merges:string[] = [], images:ImageCell[] = []
  const keys = columns.map(col=>col.key)
  function merge(start:number,end:number,row:number) {
    if (start<end) merges.push(`<mergeCell ref="${letter(start)}${row}:${letter(end)}${row}"/>`)
  }
  function row(number:number,height:number,values:Cell[],style:(column:number)=>number) {
    const data = values.map((value,c)=>cell(letter(c)+number,value,style(c))).join('')
    lines.push(`<row r="${number}" ht="${height}" customHeight="1">${data}</row>`)
  }
  const edge = (c:number,styles:number[])=>styles[c===0?0:c===last?2:1]
  const top = (n:number,values:Record<number,Cell>,styled:Record<number,number>={})=>
    row(n,n===4?32:kingdee?(n===1?24:20):29,Array.from({length:last+1},(_,c)=>values[c]??''),c=>styled[c]??edge(c,n===1?format.first:format.top))
  if (kingdee) {
    merge(0,6,1)
    merge(7,14,1)
    merge(0,14,2)
    top(1,{0:'销售订单 # sal_bill_order',7:'商品分录 # material_entity'})
    top(2,{0:'请将鼠标移到灰色标题行查看字段录入要求'})
  } else {
    const span = right-2>=8?2:1
    const middle = Math.max(2,Math.floor((2+right-span-1)/2))
    const value = middle+span
    const labels = english ? ['Customer Code:','Customer Grade:','Production No.:','Order Type:','Quality Grade:','Order Date:','Sales:','Customer PO:']
      : ['客户编号：','客户等级：','生产单号：','订单类别：','品质等级：','下单日期：','业务：','客户PO：']
    for (const n of [1,2,3]) {
      if (n<3 || (pmc && legacy)) merge(middle,value-1,n)
      if (n<3 || order.customerPo) merge(right+1,last,n)
    }
    top(1,{0:labels[0],1:order.customer,[middle]:labels[1],[value]:order.customerGrade,[right]:labels[2],[right+1]:order.po},
      {1:format.customer,[value]:format.grade})
    top(2,{0:labels[3],1:english?orderTypeNames[order.orderType]:order.orderType,[middle]:labels[4],[value]:order.qualityGrade,[right]:labels[5],[right+1]:order.billDate},
      {1:format.value,[value]:format.value})
    top(3,{0:labels[6],1:order.salesperson,[middle]:pmc&&legacy?'订单总数量：':'',[value]:pmc&&legacy?totalQuantity:'',[right]:order.customerPo?labels[7]:'',[right+1]:order.customerPo},
      {1:format.value,[value]:pmc&&legacy?format.value:format.top[1]})
    merge(0,last,4)
    top(4,{0:english?'SALES ORDER CONFIRMATION':'生 产 单'},{0:format.title})
  }
  row(kingdee?3:5,kingdee?32:42,columns.map(col=>col.label),c=>c>last?format.outside:edge(c,format.header))
  if (!kingdee) row(6,30,columns.map(col=>col.code||''),c=>edge(c,format.code))
  const imageColumn = keys.indexOf('image')
  rows.forEach((values,i)=>{
    const n = freeze+1+i
    const cells = values.slice()
    if (imageColumn>=0 && cells[imageColumn]) {
      images.push({row:n-1,url:String(cells[imageColumn])})
      cells[imageColumn] = ''
    }
    row(n,kingdee?24:imageColumn>=0?42:28,cells,c=>{
      if (c>last) return format.outsidePrice
      if (keys[c]==='price') return format.cny
      if (keys[c]==='sourceAmount' || keys[c]==='sourcePrice') return format.money
      return typeof cells[c]==='number' && c>0 && c<last ? format.number : edge(c,format.body)
    })
  })
  const bottom = freeze+rows.length+1
  let endRow = kingdee?bottom-1:bottom+3
  if (!kingdee) {
    const qtyCol = keys.indexOf('quantity'), prodCol = keys.indexOf('productionQty'), amount = keys.indexOf('sourceAmount')
    const firstSum = qtyCol >= 0 ? qtyCol : prodCol
    const sums = Array<Cell>(last+1).fill('')
    sums[0] = english?'TOTAL':'合计'
    if (qtyCol >= 0) sums[qtyCol] = totalQuantity
    if (!english && prodCol >= 0) sums[prodCol] = totalProductionQty
    if (english) sums[amount] = total
    merge(0,firstSum-1,bottom)
    row(bottom,26,sums,c=>c===0?format.sumLabel:c===amount?format.sumMoney:edge(c,format.sum))
    for (const n of [bottom+2,bottom+3]) {
      const footer = Array<Cell>(last+1).fill('')
      footer[right] = n===bottom+2?(english?'Approved by:':'审核：'):(english?'Date:':'日期：')
      footer[right+1] = n===bottom+2?reviewer:order.reviewedAt?salesDate(new Date(order.reviewedAt)):order.billDate
      merge(right+1,last,n)
      row(n,22,footer,c=>c===right?format.label:format.signer)
    }
    if (note) {
      const offsets = [0]
      for (let c=0;c<last && offsets[c]<76;c++) offsets.push(offsets[c]+columns[c].width)
      const count = offsets.length-1, width = offsets[count]
      function noteRow(value:string,style:number,height:number) {
        merge(0,count-1,++endRow)
        row(endRow,height,[value],()=>style)
      }
      endRow+=2
      noteRow(english?'Notes':'整单备注',format.noteTitle,24)
      if (note.text.trim()) {
        for (const line of noteLines(note.text,(width-3)*0.9)) noteRow(line,format.noteBody,22)
      }
      const middle = offsets.findIndex(x=>x>=width/2)
      for (let i=0;i<note.images.length;i+=2) {
        const pair = note.images.slice(i,i+2)
        row(++endRow,pictureHeight*0.75,[''],()=>format.noteBody)
        pair.forEach((url,index)=>{
          const column = index?middle:0, end = !index && pair.length>1?middle:count
          merge(column,end-1,endRow)
          images.push({url,row:endRow-1,box:{column,width:Math.floor((offsets[end]-offsets[column])*7)}})
        })
      }
    }
  }
  const widths = columns.map(({width},i)=>`<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`)
  const dimension = letter(columns.length-1)+endRow
  const printArea = note?`<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${name}'!$A$1:$${letter(last)}$${endRow}</definedName></definedNames>`:''
  const data = `${xml}<worksheet xmlns="${main}" xmlns:r="${relationship}">${note?'<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>':''}
    <dimension ref="A1:${dimension}"/>
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="${freeze}" topLeftCell="A${freeze+1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <sheetFormatPr defaultRowHeight="20"/><cols>${widths.join('')}</cols><sheetData>${lines.join('')}</sheetData>
    <mergeCells count="${merges.length}">${merges.join('')}</mergeCells>${note?'<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>':''}
    ${images.length?'<drawing r:id="rId1"/>':''}
  </worksheet>`
  const files:Record<string,Uint8Array> = {
    '_rels/.rels':strToU8(relationships([['officeDocument','xl/workbook.xml']])),
    'xl/_rels/workbook.xml.rels':strToU8(relationships([['worksheet','worksheets/sheet1.xml'],['styles','styles.xml']])),
    'xl/workbook.xml':strToU8(`${xml}<workbook xmlns="${main}" xmlns:r="${relationship}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>${printArea}</workbook>`),
    'xl/worksheets/sheet1.xml':strToU8(data),
    'xl/styles.xml':strToU8(content),
    '[Content_Types].xml':strToU8(`${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      ${images.length?'<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>':''}
    </Types>`)
  }
  if (images.length) drawings(images,files)
  return zipSync(files,{level:4})
}
