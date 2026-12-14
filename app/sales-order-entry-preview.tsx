import {useMemo, useState} from 'react'
import {CheckCircle2, CircleAlert} from 'lucide-react'
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs'
import {analyze, salesDate, type SalesDraft} from '@/lib/sales-order-entry'
import {isTbc,orderTypeNames,translate,zhKey} from '@/lib/sales-order-translate'
import {buildSalesOrderPreview,type SheetKind} from '@/lib/sales-order-workbooks'
import type {SalesEntryRow} from '@/lib/sales-order-entry-contract'
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table'
import {SalesEntryImage} from './sales-order-entry-image'

export const sheets:Record<SheetKind,string>={customer:'客户确认单（英文）',pmc:'PMC 生产单（中文）',kingdee:'金蝶模板'}
export const kinds=Object.keys(sheets) as SheetKind[]
export const downloads:Record<SheetKind,string>={customer:'下载客户确认单（英文 .xlsx）',pmc:'下载 PMC 生产单（中文 .xlsx）',kingdee:'下载金蝶模板（.xlsx）'}
export const usd=(value:number)=>value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
export type Dictionary=Record<string,string>
type Analysis=ReturnType<typeof analyze>
type PreviewProps={draft:SalesDraft; glossary:Dictionary; report:Analysis; kind:SheetKind; row?:SalesEntryRow
  onEdit?:(key:string,en:string,zh:string)=>void}

export function previewChecks(report:Analysis,draft:SalesDraft,glossary:Dictionary) {
  const chinese:string[]=[], missing:{cell:string;en:string}[]=[]
  for(const line of report.resolved) for(const [code,en] of Object.entries(line.pFields)){
    if(!en||isTbc(en))continue
    const cell='第 '+(line.sourceRow+1)+' 行 '+code
    if(/[\u3400-\u9fff]/.test(en))chinese.push(cell)
    else if(!draft.zhOverrides[zhKey(line.sourceRow,code)]&&translate(en,glossary).unknown) missing.push({cell,en})
  }
  return {chinese,missing,late:report.resolved.filter(l=>!l.requestedDelivery&&!l.urgent).length}
}

export function ReviewChecks({report,draft,glossary}:Pick<PreviewProps,'report'|'draft'|'glossary'>) {
  const {chinese,missing,late}=previewChecks(report,draft,glossary)
  const kd=buildSalesOrderPreview(draft,'kingdee',glossary,report)
  const index=kd.columns.findIndex(col=>col.key==='materialCode')
  const empty=kd.rows.filter(row=>!row[index]).length
  const list=(items:string[])=>items.slice(0,4).join('、')+(items.length>4?' 等':'')
  return <div className="soe-checks">
    {[
      ['英文单规范',chinese.length?chinese.length+' 处含中文，请核对 '+list(chinese):'颜色与工艺未发现误填中文。'],
      ['PMC 中文转译',missing.length?missing.length+' 处未命中词库，仍保留英文。'+list(missing.map(m=>m.cell)):'颜色与工艺已完成转译。'],
      ['金蝶商品编码',empty?empty+' 行编码未就绪。':kd.rows.length+' 行已按七段规则生成编码。'],
      ['交期完整性',late?late+' 行未填交期，金蝶模板将使用单据日期后 105 天。':'交期已填写，待复项保留 TBC。']
    ].map(([label,text],i)=>{
      const warning=[chinese.length,missing.length,empty,late][i]>0
      return <div key={label} data-warning={warning}>{warning?<CircleAlert/>:<CheckCircle2/>}<div><strong>{label}</strong><p>{text}</p></div></div>
    })}
  </div>
}

export function PreviewTabs({kind,setKind}:{kind:SheetKind;setKind:(kind:SheetKind)=>void}) {
  return <Tabs value={kind} onValueChange={value=>setKind(value as SheetKind)}>
    <TabsList aria-label="预览单据">{kinds.map(k=><TabsTrigger key={k} value={k}>{sheets[k]}</TabsTrigger>)}</TabsList>
  </Tabs>
}

export function OrderPreview({draft,glossary,report,kind,row,onEdit}:PreviewProps) {
  const {order,note}=draft, english=kind==='customer',kd=kind==='kingdee'
  const {columns,rows}=useMemo(()=>buildSalesOrderPreview(draft,kind,glossary,report),[draft,kind,glossary,report])
  const records=useMemo(()=>rows.map((cells,i)=>({cells,line:report.resolved[i]})),[rows,report])
  const filters=useSortedExcelColumnFilters(records,({cells})=>cells.map((v,i)=>columns[i].key==='image'?(v?'有图':'无图'):v))
  const code=order.customer||'—'
  return <div className="soe-proof" data-kind={kind}>
    {!kd && <div className="soe-paper">
      <div><span>{english?'Customer Code':'客户编号'}</span><b>{code}</b></div>
      <div><span>{english?'Customer Grade':'客户等级'}</span><b><mark>{order.customerGrade}</mark></b></div>
      <div><span>{english?'Production No.':'生产单号'}</span><b>{order.po||(english?'Pending':'待审核')}</b></div>
      <div><span>{english?'Order Type':'订单类别'}</span><b>{english?orderTypeNames[order.orderType]:order.orderType}</b></div>
      <div><span>{english?'Quality Grade':'品质等级'}</span><b>{order.qualityGrade}</b></div>
      <div><span>{english?'Order Date':'下单日期'}</span><b>{order.billDate}</b></div>
      <div><span>{english?'Sales':'业务'}</span><b>{order.salesperson}</b></div>
      <div>{english?<em>Total Amount　US$ {usd(report.total)}</em>:<><span>订单总数量</span><b>{report.totalQuantity}</b></>}</div>
      <div><span>{english?'Customer PO':'客户 PO'}</span><b>{order.customerPo}</b></div>
      <h4>{english?'SALES ORDER CONFIRMATION':'生 产 单'}</h4>
    </div>}
    <div className="soe-table-scroll soe-preview-scroll" tabIndex={0} role="region" aria-label={sheets[kind]+'预览'}>
      <ExcelTable aria-label={sheets[kind]} className="soe-output" filterModel={filters}>
        <colgroup>{columns.map(c=><col key={c.key} style={{width:Math.max(70,Math.ceil(c.width*(kd?10:6.4)))}}/>)}</colgroup>
        <thead><tr>{columns.map(c=><th key={c.key}>{c.label}</th>)}</tr>
          {!kd&&<tr>{columns.map(c=><th key={c.key} data-filter-value={[c.code,c.label].filter(Boolean).join(' ')}>{c.code}</th>)}</tr>}
        </thead>
        <tbody>{filters.rows.map(({cells,line})=><tr key={line.sourceRow}>{cells.map((value,i)=>{
          const {key,code}=columns[i], raw=code&&line.pFields[code]
          const id=code&&zhKey(line.sourceRow,code)
          const edit=kind==='pmc'&&id&&raw&&!isTbc(raw)&&!/^[-—–/]+$/.test(raw)
          const unknown=edit&&!draft.zhOverrides[id!]&&translate(raw!,glossary).unknown
          return <td key={key} data-untranslated={!!unknown} title={key==='productionQty'?line.lossRule:undefined}>
            {key==='image'&&value?<SalesEntryImage src={String(value)} row={line.sourceRow}/>:
              edit&&onEdit?<input aria-label={'第 '+(line.sourceRow+1)+' 行 '+code+' 中文译文'} key={String(value)} maxLength={1000}
                title={raw} defaultValue={String(value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur()}}
                onBlur={e=>{const v=e.target.value.trim();if(v&&v!==value)onEdit(id!,raw!,v);e.target.value=v||String(value)}}/>:
              ['sourceAmount','sourcePrice'].includes(key)&&typeof value==='number'?'US$'+value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6}):value}
          </td>
        })}</tr>)}</tbody>
      </ExcelTable>
    </div>
    {!records.length&&<p className="soe-hint">填写明细后将在这里生成预览。</p>}
    {!!records.length&&!kd&&<div className="soe-signature">
      <b>{english?'Total Qty  '+report.totalQuantity+'　 US$ '+usd(report.total):'生产总数　'+report.totalProductionQty}</b>
      <span>{english?'Reviewed by':'审核人'}　{row?.reviewer||'—'}</span>
      <span>{english?'Date':'审核日期'}　{row?salesDate(new Date(row.reviewedAt)):'—'}</span>
    </div>}
    {!kd&&note&&(note.text.trim()||note.images.length>0)&&<div className="soe-preview-note">
      <strong>{english?'Notes':'整单备注'}</strong>
      {note.text.trim()&&<p>{note.text}</p>}
      {!!note.images.length&&<div className="soe-actions">
        {note.images.map((src,i)=><SalesEntryImage key={i} src={src} row={i} note/>)}
      </div>}
    </div>}
  </div>
}
