import {Badge} from '@/components/ui/badge'
import {Card} from '@/components/ui/card'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {useMemo,useRef,useState,type ReactNode} from 'react'
import {CheckCircle2, CircleAlert} from 'lucide-react'
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs'
import {analyze, inactiveLensColor, optionalColumnFields, salesDate, type SalesDraft} from '@/lib/sales-order-entry'
import {hasChinese,hasTranslatableEnglish,isTbc,orderTypeNames,translate,translateToEnglish,validEnTranslation,validZhTranslation,zhKey} from '@/lib/sales-order-translate'
import {buildSalesOrderPreview,salesOrderNoteText,type KingdeeAccount,type SheetKind} from '@/lib/sales-order-workbooks'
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
  disabled?:boolean;onCell?:(row:number,field:string,value:string)=>void
  onEdit?:(key:string,source:string,value:string,direction:TranslateDirection)=>string|undefined}

export const ledgerNames=[
  ['doon','度昂账套','人民币 · 汇率 1 · 税率 13% · 单价 = 美元原价 × 7 × 0.89 · 订单数量 = 生产数量（含损耗）'],
  ['moni','魔你账套','美金 · 汇率 7 · 税率 0% · 单价 = 美元原价 · 订单数量 = 实际订单数量']
] as const

function translationState(source:string,id:string,english:boolean,draft:SalesDraft,glossary:Dictionary) {
  if(isTbc(source)||!(english?hasChinese:hasTranslatableEnglish)(source))return null
  const override=(english?draft.enOverrides:draft.zhOverrides)?.[id]
  if(!english&&!override&&hasChinese(source)&&!hasTranslatableEnglish(source.replace(/\bPVD\b/gi,' ')))return null
  const missing=override?!(english?validEnTranslation:validZhTranslation)(source,override):
    (english?translateToEnglish:translate)(source,glossary).unknown
  return missing?'missing':'valid'
}

export function previewChecks(report:Analysis,draft:SalesDraft,glossary:Dictionary) {
  const missingZh:{cell:string;text:string}[]=[], missingEn:{cell:string;text:string}[]=[]
  for(const line of report.resolved) for(const [code,text] of Object.entries(line.pFields)){
    const cell='第 '+(line.sourceRow+1)+' 行 '+code,id=zhKey(line.sourceRow,code)
    if(translationState(text,id,false,draft,glossary)==='missing')missingZh.push({cell,text})
    if(translationState(text,id,true,draft,glossary)==='missing')missingEn.push({cell,text})
  }
  return {missingZh,missingEn,late:report.resolved.filter(l=>!l.requestedDelivery&&!l.urgent).length}
}

export function ReviewChecks({report,draft,glossary}:Pick<PreviewProps,'report'|'draft'|'glossary'>) {
  const {missingZh,missingEn,late}=previewChecks(report,draft,glossary)
  const kd=buildSalesOrderPreview(draft,'kingdee',glossary,report)
  const index=kd.columns.findIndex(col=>col.key==='materialCode')
  const empty=kd.rows.filter(row=>!row[index]).length
  const list=(items:string[])=>items.slice(0,4).join('、')+(items.length>4?' 等':'')
  return <div className="divide-y divide-border">
    {[
      ['PMC 中文转译',missingZh.length?missingZh.length+' 处中文译文待核对。'+list(missingZh.map(m=>m.cell)):'颜色与工艺已完成中文转译。'],
      ['客户英文转译',missingEn.length?missingEn.length+' 处英文译文待核对。'+list(missingEn.map(m=>m.cell)):'颜色与工艺已完成英文转译。'],
      ['金蝶商品编码',empty?empty+' 行编码未就绪。':kd.rows.length+' 行已按七段规则生成编码。'],
      ['交期完整性',late?late+' 行未填交期，金蝶模板将使用单据日期后 105 天。':'交期已填写，待复项保留 TBC。']
    ].map(([label,text],i)=>{
      const warning=[missingZh.length,missingEn.length,empty,late][i]>0
      return <div key={label} className="flex gap-2.5 py-2.5">
        {warning?<CircleAlert size={18} className="text-(--warning-fg)"/>:<CheckCircle2 size={18} className="text-(--success)"/>}
        <div><strong>{label}</strong><p className={warning?'text-xs text-(--warning-fg)':'text-xs text-muted-foreground'}>{text}</p></div>
      </div>
    })}
  </div>
}

export function PreviewTabs({kind,setKind}:{kind:SheetKind;setKind:(kind:SheetKind)=>void}) {
  return <Tabs value={kind} onValueChange={value=>setKind(value as SheetKind)}>
    <TabsList aria-label="预览单据">{kinds.map(k=><TabsTrigger key={k} value={k}>{sheets[k]}</TabsTrigger>)}</TabsList>
  </Tabs>
}

export function OrderPreview(props:PreviewProps) {
  if(props.kind!=='kingdee')return <PreviewSheet {...props}/>
  return <div className="soe-proof grid min-w-0 grid-cols-1 gap-4 p-4" data-kind={props.kind}>
    {ledgerNames.map(([account,name,summary])=>{
      const title=name+' · 金蝶销售订单'
      return <Card key={account} data-account={account} aria-label={title} className="min-w-0 gap-0 overflow-hidden rounded-md border-border py-0 shadow-none">
        <header className="row-actions min-w-0 justify-between border-b border-border bg-muted px-3.5 py-2.5">
          <strong>{title}</strong><span className="text-xs text-muted-foreground">{summary}</span>
        </header>
        <PreviewSheet {...props} account={account} title={title}/>
      </Card>
    })}
  </div>
}

function EditablePreviewCell({field,label,text,source,part,missing,switchLens,save,children}:{
  field:string;label:string;text:string;source?:string;part:boolean;missing:boolean;switchLens:boolean
  save:(value:string)=>string|void;children:ReactNode
}) {
  const [editing,setEditing]=useState(false)
  const [error,setError]=useState<{value:string;message:string}>()
  const finished=useRef(false),remark=field==='remark'
  const InputCell=remark||part?Textarea:Input
  function start(){
    finished.current=false
    setEditing(true)
  }
  function finish(value:string,action:'Enter'|'Escape'|'blur'){
    if(finished.current)return
    const next=remark?value:value.trim()
    const changed=next!==text||(action==='Enter'&&missing)
    const message=action!=='Escape'&&changed?save(next):undefined
    setError(message?{value,message}:undefined)
    if(message&&action==='Enter')return
    finished.current=true
    setEditing(false)
    return true
  }
  const hint=switchLens?'填写后需确认切换镜片类型':source?'点击修改译文，原文 '+source:part?'点击修改明细原文':'点击修改'
  return <td data-field={field} data-untranslated={missing} tabIndex={0} className="cursor-text" title={hint}
    onMouseDown={e=>{
      // 等点击落到目标格后再转移焦点，避免上一格收起原文时目标行移出鼠标。
      if(!editing&&e.button===0&&!e.ctrlKey&&!e.metaKey&&document.activeElement?.matches('.soe-output td textarea'))e.preventDefault()
    }}
    onClick={e=>{if(!editing&&!e.ctrlKey&&!e.metaKey)start()}}
    onKeyDown={e=>{
      if(e.target!==e.currentTarget||!(e.key==='Enter'||e.key==='F2'))return
      e.preventDefault()
      start()
    }}>
    {editing?<><InputCell aria-label={label} autoFocus defaultValue={error?.value??text}
        maxLength={part?1000:remark?4000:256} aria-invalid={!!error||undefined}
        onFocus={e=>e.currentTarget.select()} onChange={error?()=>setError(undefined):undefined}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||!(e.key==='Escape'||(e.key==='Enter'&&!e.shiftKey)))return
          e.preventDefault()
          if(finish(e.currentTarget.value,e.key))e.currentTarget.closest('td')?.focus({preventScroll:true})
        }}
        onBlur={e=>finish(e.currentTarget.value,'blur')}/>
      {source&&<small data-excel-ui="" className="mt-1 block text-muted-foreground">原文 {source}</small>}
      {switchLens&&<small data-excel-ui="" className="mt-1 block text-muted-foreground">{hint}</small>}
    </>:children}
    {error&&<small data-excel-ui="" role="alert" className="mt-1 block text-(--danger-fg)">未保存，{error.message}</small>}
  </td>
}

const detailFields=new Set(['drawing',...optionalColumnFields,'color','material','unit','quantity','sourcePrice','requestedDelivery','remark'])
function PreviewSheet({draft,glossary,report,kind,row,onEdit,onCell,disabled,account,title=sheets[kind]}:PreviewProps & {account?:KingdeeAccount;title?:string}) {
  const {order,note}=draft, english=kind==='customer',kd=kind==='kingdee'
  const {columns,rows}=useMemo(()=>buildSalesOrderPreview(draft,kind,glossary,report,account),[draft,kind,glossary,report,account])
  const records=useMemo(()=>rows.map((cells,i)=>({cells,line:report.resolved[i]})),[rows,report])
  const filters=useSortedExcelColumnFilters(records,({cells})=>cells.map((v,i)=>kd?String(v??''):columns[i].key==='image'?(v?'有图':'无图'):v))
  const table=<>
    <div className="soe-table-scroll soe-preview-scroll" tabIndex={0} role="region" aria-label={title+'预览'}>
      <ExcelTable aria-label={title} className="soe-output" filterModel={filters}>
        <colgroup>{columns.map(c=><col key={c.key} style={{width:Math.max(70,Math.ceil(c.width*(kd?10:6.4)))}}/>)}</colgroup>
        <thead><tr>{columns.map(c=><th key={c.key}>{c.label}</th>)}</tr>
          {!kd&&<tr>{columns.map(c=><th key={c.key} data-filter-value={[c.code,c.label].filter(Boolean).join(' ')}>{c.code}</th>)}</tr>}
        </thead>
        <tbody>{filters.rows.map(({cells,line})=><tr key={line.sourceRow}>{cells.map((value,i)=>{
          const {key,code,label}=columns[i],{sourceRow}=line,id=zhKey(sourceRow,key)
          const source=code&&line.pFields[code]
          const state=source?translationState(source,id,english,draft,glossary):null
          const field=account==='moni'&&key==='qty'?'quantity':account==='moni'&&key==='price'?'sourcePrice':key
          const display=['sourceAmount','sourcePrice'].includes(key)&&typeof value==='number'?'US$'+value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6}):value
          if(onCell&&!disabled&&(code||detailFields.has(field))){
            const translationSource=state&&onEdit?source:undefined
            return <EditablePreviewCell key={translationSource?key+':'+translationSource:key} field={key} part={!!code} missing={state==='missing'}
              switchLens={inactiveLensColor(key,line.lensType)}
              label={'第 '+(sourceRow+1)+' 行 '+(code||label)+(translationSource?english?' 英文译文':' 中文译文':'')}
              text={String(code&&!source?'':value??'')} source={translationSource}
              save={next=>translationSource&&onEdit?onEdit(id,translationSource,next,english?'zh-to-en':'en-to-zh'):onCell(sourceRow,field,next)}>
              {display}
            </EditablePreviewCell>
          }
          return <td key={key} data-field={key} data-untranslated={state==='missing'} title={key==='productionQty'?line.lossRule:undefined}>
            {key==='image'&&value?<SalesEntryImage src={String(value)} row={sourceRow}/>:display}
          </td>
        })}</tr>)}</tbody>
      </ExcelTable>
    </div>
    {!records.length&&<p className="soe-hint">填写明细后将在这里生成预览。</p>}
  </>
  if(kd)return table
  return <div className="soe-proof min-w-0" data-kind={kind}>
    <div className="soe-paper grid grid-cols-1 gap-y-2 gap-x-5 rounded-md border border-current px-4 pt-3.5 pb-2 font-semibold @[546px]:grid-cols-3">
      <div><span>{english?'Customer Code':'客户编号'}</span><b>{order.customer||'—'}</b></div>
      <div><span>{english?'Customer Grade':'客户等级'}</span><b><mark>{order.customerGrade}</mark></b></div>
      <div><span>{english?'Production No.':'生产单号'}</span><b>{order.po||(english?'Pending':'待审核')}</b></div>
      <div><span>{english?'Order Type':'订单类别'}</span><b>{english?orderTypeNames[order.orderType]:order.orderType}</b></div>
      <div><span>{english?'Quality Grade':'品质等级'}</span><b>{order.qualityGrade}</b></div>
      <div><span>{english?'Order Date':'下单日期'}</span><b>{order.billDate}</b></div>
      <div><span>{english?'Sales':'业务'}</span><b>{order.salesperson}</b></div>
      <div>{english&&<Badge variant="secondary">Total Amount　US$ {usd(report.total)}</Badge>}</div>
      <div>{order.customerPo.trim()&&<><span>{english?'Customer PO':'客户 PO'}</span><b>{order.customerPo}</b></>}</div>
      <h4 className="col-span-full text-center text-base font-bold">{english?'SALES ORDER CONFIRMATION':'生 产 单'}</h4>
    </div>
    {table}
    {!!records.length&&<div className="flex flex-wrap items-center gap-4 bg-secondary px-3.5 py-2.5 text-xs">
      <b className="mr-auto">{english?'Total Qty  '+report.totalQuantity+'　 US$ '+usd(report.total):'订单数量　'+report.totalQuantity+'　·　生产数量　'+report.totalProductionQty}</b>
      <span>{english?'Reviewed by':'审核人'}　{row?.reviewer||'—'}</span>
      <span>{english?'Date':'审核日期'}　{row?salesDate(new Date(row.reviewedAt)):'—'}</span>
    </div>}
    {note&&(note.text.trim()||note.images.length>0)&&<div className="soe-preview-note grid grid-cols-1 gap-2.5 px-4.5 pt-10 pb-3.5">
      <strong>{english?'Notes':'整单备注'}</strong>
      {note.text.trim()&&<p className="whitespace-pre-wrap wrap-anywhere">{salesOrderNoteText(note.text,kind,report)}</p>}
      {!!note.images.length&&<div className="row-actions min-w-0">
        {note.images.map((src,i)=><SalesEntryImage key={i} src={src} row={i} note/>)}
      </div>}
    </div>}
  </div>
}
