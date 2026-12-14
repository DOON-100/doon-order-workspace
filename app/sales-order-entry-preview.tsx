import {useMemo, useState} from 'react'
import {CheckCircle2, CircleAlert} from 'lucide-react'
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs'
import {analyze, salesDate, translateOrderNoteForEnglish, type SalesDraft} from '@/lib/sales-order-entry'
import {hasChinese,hasTranslatableEnglish,isTbc,orderTypeNames,translate,translateToEnglish,validEnTranslation,validZhTranslation,zhKey} from '@/lib/sales-order-translate'
import {buildSalesOrderPreview,type KingdeeAccount,type SheetKind} from '@/lib/sales-order-workbooks'
import type {SalesEntryRow} from '@/lib/sales-order-entry-contract'
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table'
import {SalesEntryImage} from './sales-order-entry-image'

export const sheets:Record<SheetKind,string>={pmc:'PMC 生产单（中文）',customer:'客户确认单（英文）',kingdee:'金蝶模板'}
export const kinds=Object.keys(sheets) as SheetKind[]
export const downloads:Record<SheetKind,string>={pmc:'下载 PMC 生产单（中文 .xlsx）',customer:'下载客户确认单（英文 .xlsx）',kingdee:'下载金蝶模板（.xlsx）'}
export const usd=(value:number)=>value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
export type Dictionary=Record<string,string>
export type TranslateDirection='en-to-zh'|'zh-to-en'
type Analysis=ReturnType<typeof analyze>
type PreviewProps={draft:SalesDraft; glossary:Dictionary; report:Analysis; kind:SheetKind; row?:SalesEntryRow
  onEdit?:(key:string,source:string,value:string,direction:TranslateDirection)=>void}

export function previewChecks(report:Analysis,draft:SalesDraft,glossary:Dictionary) {
  const missingZh:{cell:string;text:string}[]=[], missingEn:{cell:string;text:string}[]=[]
  for(const line of report.resolved) for(const [code,raw] of Object.entries(line.pFields)){
    if(!raw||isTbc(raw)||/^[-—–/]+$/.test(raw))continue
    const cell='第 '+(line.sourceRow+1)+' 行 '+code
    const id=zhKey(line.sourceRow,code)
    if(hasTranslatableEnglish(raw)){
      const zh=draft.zhOverrides[id]
      if(!(zh?validZhTranslation(raw,zh):!translate(raw,glossary).unknown)) missingZh.push({cell,text:raw})
    }
    if(hasChinese(raw)){
      const en=draft.enOverrides?.[id]
      if(!(en?validEnTranslation(raw,en):!translateToEnglish(raw,glossary).unknown)) missingEn.push({cell,text:raw})
    }
  }
  return {missingZh,missingEn,late:report.resolved.filter(l=>!l.requestedDelivery&&!l.urgent).length}
}

export function ReviewChecks({report,draft,glossary}:Pick<PreviewProps,'report'|'draft'|'glossary'>) {
  const {missingZh,missingEn,late}=previewChecks(report,draft,glossary)
  const kd=buildSalesOrderPreview(draft,'kingdee',glossary,report)
  const index=kd.columns.findIndex(col=>col.key==='materialCode')
  const empty=kd.rows.filter(row=>!row[index]).length
  const list=(items:string[])=>items.slice(0,4).join('、')+(items.length>4?' 等':'')
  return <div className="soe-checks">
    {[
      ['PMC 中文转译',missingZh.length?missingZh.length+' 处未命中词库，仍保留英文。'+list(missingZh.map(m=>m.cell)):'颜色与工艺已完成中文转译。'],
      ['客户英文转译',missingEn.length?missingEn.length+' 处未命中词库，仍保留中文。'+list(missingEn.map(m=>m.cell)):'颜色与工艺已完成英文转译。'],
      ['金蝶商品编码',empty?empty+' 行编码未就绪。':kd.rows.length+' 行已按七段规则生成编码。'],
      ['交期完整性',late?late+' 行未填交期，金蝶模板将使用单据日期后 105 天。':'交期已填写，待复项保留 TBC。']
    ].map(([label,text],i)=>{
      const warning=[missingZh.length,missingEn.length,empty,late][i]>0
      return <div key={label} data-warning={warning}>{warning?<CircleAlert/>:<CheckCircle2/>}<div><strong>{label}</strong><p>{text}</p></div></div>
    })}
  </div>
}

export function PreviewTabs({kind,setKind}:{kind:SheetKind;setKind:(kind:SheetKind)=>void}) {
  return <Tabs value={kind} onValueChange={value=>setKind(value as SheetKind)}>
    <TabsList aria-label="预览单据">{kinds.map(k=><TabsTrigger key={k} value={k}>{sheets[k]}</TabsTrigger>)}</TabsList>
  </Tabs>
}

function KingdeeLedgerPreview({draft,glossary,report,account,title,summary}:{
  draft:SalesDraft; glossary:Dictionary; report:Analysis; account:KingdeeAccount; title:string; summary:string
}) {
  const {columns,rows}=useMemo(()=>buildSalesOrderPreview(draft,'kingdee',glossary,report,account),[draft,glossary,report,account])
  const records=useMemo(()=>rows.map((cells,i)=>({cells,line:report.resolved[i]})),[rows,report])
  const filters=useSortedExcelColumnFilters(records,({cells})=>cells.map(v=>v==null?'':String(v)))
  return <section className="soe-kingdee-ledger" data-account={account} aria-label={title}>
    <div className="soe-kingdee-head">
      <strong>{title}</strong>
      <span>{summary}</span>
    </div>
    <div className="soe-table-scroll soe-preview-scroll" tabIndex={0} role="region" aria-label={title+'预览'}>
      <ExcelTable aria-label={title} className="soe-output" filterModel={filters}>
        <colgroup>{columns.map(c=><col key={c.key} style={{width:Math.max(70,Math.ceil(c.width*10))}}/>)}</colgroup>
        <thead><tr>{columns.map(c=><th key={c.key}>{c.label}</th>)}</tr></thead>
        <tbody>{filters.rows.map(({cells,line})=><tr key={line.sourceRow}>{cells.map((value,i)=><td key={columns[i].key}>{value}</td>)}</tr>)}</tbody>
      </ExcelTable>
    </div>
    {!records.length&&<p className="soe-hint">填写明细后将在这里生成预览。</p>}
  </section>
}

export function OrderPreview({draft,glossary,report,kind,row,onEdit}:PreviewProps) {
  const {order,note}=draft, english=kind==='customer',kd=kind==='kingdee'
  const {columns,rows}=useMemo(()=>buildSalesOrderPreview(draft,kind,glossary,report),[draft,kind,glossary,report])
  const records=useMemo(()=>rows.map((cells,i)=>({cells,line:report.resolved[i]})),[rows,report])
  const filters=useSortedExcelColumnFilters(records,({cells})=>cells.map((v,i)=>columns[i].key==='image'?(v?'有图':'无图'):v))
  const code=order.customer||'—'
  if(kd) return <div className="soe-proof soe-kingdee-stack" data-kind={kind}>
    <KingdeeLedgerPreview draft={draft} glossary={glossary} report={report} account="doon"
      title="度昂账套 · 金蝶销售订单"
      summary="人民币 · 汇率 1 · 税率 13% · 单价 = 美元原价 × 7 × 0.89 · 订单数量 = 生产数量（含损耗）"/>
    <KingdeeLedgerPreview draft={draft} glossary={glossary} report={report} account="moni"
      title="魔你账套 · 金蝶销售订单"
      summary="美金 · 汇率 7 · 税率 0% · 单价 = 美元原价 · 订单数量 = 实际订单数量"/>
  </div>
  return <div className="soe-proof" data-kind={kind}>
    {!kd && <div className="soe-paper">
      <div><span>{english?'Customer Code':'客户编号'}</span><b>{code}</b></div>
      <div><span>{english?'Customer Grade':'客户等级'}</span><b><mark>{order.customerGrade}</mark></b></div>
      <div><span>{english?'Production No.':'生产单号'}</span><b>{order.po||(english?'Pending':'待审核')}</b></div>
      <div><span>{english?'Order Type':'订单类别'}</span><b>{english?orderTypeNames[order.orderType]:order.orderType}</b></div>
      <div><span>{english?'Quality Grade':'品质等级'}</span><b>{order.qualityGrade}</b></div>
      <div><span>{english?'Order Date':'下单日期'}</span><b>{order.billDate}</b></div>
      <div><span>{english?'Sales':'业务'}</span><b>{order.salesperson}</b></div>
      <div>{english&&<em>Total Amount　US$ {usd(report.total)}</em>}</div>
      <div>{order.customerPo.trim()&&<><span>{english?'Customer PO':'客户 PO'}</span><b>{order.customerPo}</b></>}</div>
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
          const direction:TranslateDirection=english?'zh-to-en':'en-to-zh'
          const canTranslate=!!(id&&raw&&!isTbc(raw)&&!/^[-—–/]+$/.test(raw))
          const edit=canTranslate&&(kind==='pmc'?hasTranslatableEnglish(raw!):kind==='customer'&&hasChinese(raw!))
          const unknown=edit&&(english
            ?!(draft.enOverrides?.[id!]?validEnTranslation(raw!,draft.enOverrides[id!]):!translateToEnglish(raw!,glossary).unknown)
            :!(draft.zhOverrides[id!]?validZhTranslation(raw!,draft.zhOverrides[id!]):!translate(raw!,glossary).unknown))
          return <td key={key} data-untranslated={!!unknown} title={key==='productionQty'?line.lossRule:undefined}>
            {key==='image'&&value?<SalesEntryImage src={String(value)} row={line.sourceRow}/>:
              edit&&onEdit?<input aria-label={'第 '+(line.sourceRow+1)+' 行 '+code+(english?' 英文译文':' 中文译文')} key={String(value)} maxLength={1000}
                title={raw} defaultValue={String(value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur()}}
                onBlur={e=>{const v=e.target.value.trim();if(v&&v!==value)onEdit(id!,raw!,v,direction);e.target.value=v||String(value)}}/>:
              ['sourceAmount','sourcePrice'].includes(key)&&typeof value==='number'?'US$'+value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6}):value}
          </td>
        })}</tr>)}</tbody>
      </ExcelTable>
    </div>
    {!records.length&&<p className="soe-hint">填写明细后将在这里生成预览。</p>}
    {!!records.length&&!kd&&<div className="soe-signature">
      <b>{english?'Total Qty  '+report.totalQuantity+'　 US$ '+usd(report.total):'订单数量　'+report.totalQuantity+'　·　生产数量　'+report.totalProductionQty}</b>
      <span>{english?'Reviewed by':'审核人'}　{row?.reviewer||'—'}</span>
      <span>{english?'Date':'审核日期'}　{row?salesDate(new Date(row.reviewedAt)):'—'}</span>
    </div>}
    {!kd&&note&&(note.text.trim()||note.images.length>0)&&<div className="soe-preview-note">
      <strong>{english?'Notes':'整单备注'}</strong>
      {note.text.trim()&&<p>{english?translateOrderNoteForEnglish(note.text):note.text}</p>}
      {!!note.images.length&&<div className="soe-actions">
        {note.images.map((src,i)=><SalesEntryImage key={i} src={src} row={i} note/>)}
      </div>}
    </div>}
  </div>
}
