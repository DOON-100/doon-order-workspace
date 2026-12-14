import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Download,Plus,Search} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogHeader,DialogDescription,DialogTitle,DialogFooter} from '@/components/ui/dialog'
import {Input} from '@/components/ui/input'
import {analyze,isUrgentDelivery,orderTypes} from '@/lib/sales-order-entry'
import type {SalesEntryDetail,SalesEntryGlossary,SalesEntryRow} from '@/lib/sales-order-entry-contract'
import {clientId} from '@/lib/client-id'
import type {KingdeeAccount,SheetKind} from '@/lib/sales-order-workbooks'
import {glossaryCsv,glossaryKey,parseGlossaryCsv} from '@/lib/sales-order-translate'
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table'
import {Pager} from './ledger-panels'
import {dateTime,Empty,request} from './ui'
import {choices} from './sales-order-entry-header'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {kinds,OrderPreview,PreviewTabs,sheets,usd,type Dictionary} from './sales-order-entry-preview'
import './styles/sales-order-entry.css'

export function saveFile(content:Blob,filename:string){
  const url=URL.createObjectURL(content),link=document.createElement('a')
  link.href=url
  link.download=filename
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}

export function EntryDialog({title,description,children,close,wide=false,busy=false,error}:{
  title:string;description:string;children:ReactNode;close:()=>void;wide?:boolean;busy?:boolean;error?:string
}){
  const [trigger]=useState(()=>document.activeElement as HTMLElement|null)
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)close()}}>
    <DialogContent className={'sales-order-entry soe-dialog'+(wide?' soe-wide':'')} showCloseButton={!busy}
      onCloseAutoFocus={e=>{e.preventDefault();trigger?.focus()}}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {error&&<p role="alert" className="soe-warning">{error}</p>}
      {children}
    </DialogContent>
  </Dialog>
}

const titles=['下单日期','生产单号','客户','订单类别','类别代码','客户 PO','订单数量','总金额 (US$)','审核人 / 时间','状态','操作']
const values=(r:SalesEntryRow)=>[r.billDate,r.po,[r.customer,r.customerGrade].filter(Boolean).join(' · '),r.orderType,r.styleCode,r.customerPo,
  r.totalQuantity,r.total,r.reviewer+' '+dateTime(r.reviewedAt),r.status==='void'?'已作废':'已审核']
export type HistoryAction='view'|'copy'|'revise'|'status'

export function SalesHistory({orders,act,busy,onNew}:{onNew:()=>void;orders:SalesEntryRow[];act:(row:SalesEntryRow,action:HistoryAction)=>void;busy:boolean}){
  const [query,setQuery]=useState(''),[type,setType]=useState(''),[status,setStatus]=useState('')
  const [page,setPage]=useState(0)
  const matches=useMemo(()=>orders.filter(r=>(!status||status===r.status)&&(!type||type===r.orderType)&&
    [r.po,r.customer,r.customerPo,r.salesperson,r.drawings,r.models,r.reviewer,r.reviewedBy].join(' ').toLowerCase().includes(query.trim().toLowerCase())),[orders,status,type,query])
  const model=useSortedExcelColumnFilters(matches,values),{rows}=model
  useEffect(()=>setPage(0),[matches,model.sort.value,model.filters])
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1))
  return <section className="soe-section">
    <header><h3>历史销售订单 <em>{orders.length} 单</em></h3><span>审核通过后自动归档，可查看版本、重新下载或复制翻单。</span>
      <div className="soe-actions"><Button size="sm" disabled={busy} onClick={onNew}><Plus/>新建销售订单</Button></div>
    </header><div className="soe-actions soe-filters">
      <div className="soe-search"><Search size={15}/><Input aria-label="搜索历史订单" value={query} placeholder="单号、客户、业务员、图纸号、客款号或审核人" onChange={e=>setQuery(e.target.value)}/></div>
      <SalesEntryPicker aria-label="筛选订单类别" options={[{value:'',label:'全部订单类别'},...choices(orderTypes)]} value={type} onChange={setType}/>
      <SalesEntryPicker aria-label="筛选订单状态" options={[{value:'',label:'全部状态'},{value:'approved',label:'已审核'},{value:'void',label:'已作废'}]} value={status} onChange={setStatus}/>
    </div><div className="soe-table-scroll soe-preview-scroll" tabIndex={0} role="region" aria-label="历史订单列表">
    <ExcelTable aria-label="历史订单" className="soe-history" filterModel={model}>
      <thead><tr>{titles.map(title=><th key={title} data-excel-no-filter={title==='操作'?'':undefined}>{title}</th>)}</tr></thead>
      <tbody>{rows.slice(current*20,current*20+20).map(row=>{
        const cells=values(row),active=row.status==='approved'
        return <tr key={row.id}>
          <td>{row.billDate}</td>
          <td><button className="text-link" disabled={busy} title="查看详情" onClick={()=>act(row,'view')}>{row.po}</button> <small>v{row.version}</small></td>
          {cells.slice(2,7).map((value,i)=><td key={i}>{value||'—'}</td>)}
          <td><strong>US${usd(row.total)}</strong></td><td>{row.reviewer}<br/><small>{dateTime(row.reviewedAt)}</small></td>
          <td><span className="soe-badge" data-void={!active}>{cells[9]}</span></td>
          <td><div className="soe-actions">
            <button disabled={busy} onClick={()=>act(row,'view')}>查看详情</button>
            {active&&<><button disabled={busy} onClick={()=>act(row,'copy')}>复制翻单</button><button disabled={busy} onClick={()=>act(row,'revise')}>修订</button></>}
            <button disabled={busy} onClick={()=>act(row,'status')}>{active?'作废':'恢复'}</button>
          </div></td>
        </tr>
      })}</tbody>
    </ExcelTable></div>
    {!rows.length&&<Empty title="暂无符合条件的订单" detail={orders.length?'请调整关键词或筛选条件。':'审核完成的订单会自动归档到这里。'}/>}
    <Pager count={rows.length} page={current} setPage={setPage}/>
  </section>
}

export function FrozenOrder({data,changeVersion,download,busy}:{
  data:SalesEntryDetail;changeVersion:(version:number)=>void;download:(kind:SheetKind,account?:KingdeeAccount)=>void;busy:boolean
}){
  const [kind,setKind]=useState<SheetKind>('customer')
  const {draft,row,versions,glossary}=data,{order}=draft
  const report=useMemo(()=>analyze(draft),[draft])
  const defaultDue=order.urgent&&!isUrgentDelivery(order.deliveryDate)?('加急 '+order.deliveryDate).trim():order.deliveryDate
  return <>
    <div className="soe-actions">{versions.map(v=><Button key={v} size="sm" variant={v===row.version?'default':'outline'} disabled={busy||v===row.version} onClick={()=>changeVersion(v)}>v{v}</Button>)}</div>
    <div className="soe-facts">
      {[['客户',row.customer],['订单类别',row.orderType],['类别代码',row.styleCode],['业务员',row.salesperson],
        ['客户 PO',row.customerPo],['系列',order.collection],['默认交期',defaultDue],['品质等级',order.qualityGrade],
        ['单据日期',row.billDate],['订单数量',String(row.totalQuantity)],['总金额 (US$)',usd(row.total)],['签核人',row.reviewer],
        ['审核账号',row.reviewedBy],['审核时间',dateTime(row.reviewedAt)],['工艺列',draft.pColumns.join('、')]].map(([title,text])=>
        <div key={title}><span>{title}</span><b>{text||'—'}</b></div>)}
    </div>
    {report.format.version<3&&!report.format.useProductionNo&&<p className="soe-warning" role="status">
      该旧版订单未完整记录导出格式。请对照原件核对双语表头、金蝶客户订单号和加急交期，再使用下载文件。
    </p>}
    <PreviewTabs kind={kind} setKind={setKind}/>
    <details className="soe-line-facts"><summary>查看原始明细和损耗计算依据</summary>
      {report.resolved.map(line=><div key={line.sourceRow}>
        <b>第 {line.sourceRow+1} 行　{line.drawing}　{line.model}</b>
        <p>{line.material} · {line.color} · {line.lensType==='sun'?'太阳片':'白片'} · {line.quantity} {line.unit} × US$ {line.sourcePrice} · {line.lossRule}</p>
        <p>要求交期　{line.requestedDelivery||'未填写'}</p>
        {Object.entries(draft.lines[line.sourceRow].pFields).filter(([,v])=>v).map(([key,v])=><span key={key}>{key}　{v}　</span>)}
        {line.remark&&<p>备注　{line.remark}</p>}
      </div>)}
    </details>
    <OrderPreview key={row.version+kind} draft={draft} glossary={glossary} row={row} report={report} kind={kind}/>
    <DialogFooter>
      {kinds.filter(k=>k!=='kingdee').map(k=><Button key={k} variant="outline" disabled={busy} onClick={()=>download(k)}><Download/>{sheets[k]}</Button>)}
      <Button variant="outline" disabled={busy} onClick={()=>download('kingdee','doon')}><Download/>度昂账套金蝶模板</Button>
      <Button variant="outline" disabled={busy} onClick={()=>download('kingdee','moni')}><Download/>魔你账套金蝶模板</Button>
    </DialogFooter>
  </>
}

export function companyGlossary(signal:AbortSignal):Promise<SalesEntryGlossary>{
  return request('sales-entry-glossary',undefined,{signal})
}

export function saveCompanyGlossary(glossary:Dictionary,glossaryVersion:number,signal:AbortSignal):Promise<SalesEntryGlossary>{
  return request('sales-entry-glossary',{token:clientId(),glossaryVersion,glossary},{signal})
}

export function CompanyGlossaryDialog({close,onUpdate}:{
  close:()=>void;onUpdate?:(next:SalesEntryGlossary)=>void
}){
  const [base,setBase]=useState<SalesEntryGlossary>(),[terms,setTerms]=useState<Dictionary>({})
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0)
  const [conflicts,setConflicts]=useState<string[]>([])
  const active=useRef<AbortController|null>(null)
  useEffect(()=>{
    const controller=new AbortController()
    active.current=controller
    companyGlossary(controller.signal).then(next=>{
      if(controller.signal.aborted)return
      setBase(next);setTerms(next.glossary);onUpdate?.(next)
    },err=>{if(!controller.signal.aborted)setError(err.message)})
    return ()=>active.current?.abort()
  },[retry])
  async function save(){
    if(!base||busy)return
    const controller=new AbortController(),{signal}=controller
    active.current=controller
    setBusy(true);setError('')
    try{
      try{
        const next=await saveCompanyGlossary(terms,base.glossaryVersion,signal)
        if(!signal.aborted){onUpdate?.(next);close()}
      }catch(err){
        if((err as {status?:number}).status!==409)throw err
        const next=await companyGlossary(signal)
        if(signal.aborted)return
        const merged={...next.glossary},overlap:string[]=[]
        for(const key of new Set([...Object.keys(base.glossary),...Object.keys(terms)])){
          if(terms[key]===base.glossary[key])continue
          if(next.glossary[key]!==base.glossary[key]&&next.glossary[key]!==terms[key])overlap.push(key)
          if(Object.hasOwn(terms,key))merged[key]=terms[key]
          else delete merged[key]
        }
        onUpdate?.(next);setBase(next);setTerms(merged);setConflicts(overlap)
        setError('已载入公司词库的最新修改，并保留你的编辑。请核对后重新保存。')
      }
    }catch(err){
      if(!signal.aborted)setError((err as Error).message)
    }finally{if(!signal.aborted)setBusy(false)}
  }
  return <EntryDialog title="词库维护" description="全公司共用英文颜色、工艺及中文译文。修改将用于未审核订单，已归档的单据保留审核时的译文。"
    close={close} busy={busy} error={error}>
    {!base?error?<Button variant="outline" onClick={()=>{setError('');setRetry(r=>r+1)}}>重试</Button>:
      <p role="status">正在读取公司词库…</p>:<>
      {conflicts.length>0&&<p className="soe-warning" role="alert">以下词条也被其他人修改，重新保存将采用你的编辑。{conflicts.map(key=>key+'（公司当前译文 '+(base.glossary[key]||'已删除')+'）').join('、')}</p>}
      <GlossaryEditor terms={terms} setTerms={setTerms} busy={busy} changed={terms!==base.glossary} save={save}/>
    </>}
  </EntryDialog>
}

function GlossaryEditor({terms,setTerms,save,busy,changed}:{
  terms:Dictionary;setTerms:React.Dispatch<React.SetStateAction<Dictionary>>;save:()=>void;busy:boolean;changed:boolean
}){
  const [query,setQuery]=useState(''),[en,setEn]=useState(''),[zh,setZh]=useState(''),[message,setMessage]=useState('')
  const [reading,setReading]=useState(false)
  const entries=Object.entries(terms).filter(pair=>pair.join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  async function read(file:File){
    setReading(true)
    try{
      const next=parseGlossaryCsv(await file.text())
      if(!Object.keys(next).length)throw new Error('未识别到有效词条，请检查 CSV 的英文、中文两列。')
      setTerms(prev=>({...prev,...next}))
      setMessage('已合并 '+Object.keys(next).length+' 条，保存后生效。')
    }catch(e){setMessage((e as Error).message)}finally{setReading(false)}
  }
  return <>
    <div className="soe-actions">
      <Input type="search" aria-label="搜索词库" placeholder="搜索英文或中文" value={query} onChange={e=>setQuery(e.target.value)}/>
      <Button asChild variant="outline"><label>导入 CSV<input className="sr-only" type="file" accept=".csv" disabled={busy||reading} onChange={e=>{const file=e.target.files?.[0];if(file)void read(file);e.target.value=''}}/></label></Button>
      <Button variant="outline" onClick={()=>saveFile(new Blob([glossaryCsv(terms)],{type:'text/csv;charset=utf-8'}),'销售开单词库.csv')}>导出 CSV</Button>
    </div>
    <form className="soe-term" onSubmit={e=>{
      e.preventDefault()
      setTerms({...terms,[glossaryKey(en)]:zh.trim()});setEn('');setZh('');setQuery('');setMessage('')
    }}>
      <Input placeholder="英文原文" aria-label="英文原文" value={en} onChange={e=>setEn(e.target.value)}/>
      <Input placeholder="中文译文" aria-label="中文译文" value={zh} onChange={e=>setZh(e.target.value)}/>
      <Button variant="outline" disabled={busy||!en.trim()||!zh.trim()}>添加</Button>
    </form>
    {message&&<p role="status">{message}</p>}
    <div className="soe-terms">{entries.map(([source,target])=><div className="soe-term" key={source}>
      <span>{source}</span><Input aria-label={source+' 的译文'} disabled={busy} value={target} onChange={e=>setTerms({...terms,[source]:e.target.value})}/>
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>{const next={...terms};delete next[source];setTerms(next)}}>删除</Button>
    </div>)}</div>
    <DialogFooter><span>显示 {entries.length} / {Object.keys(terms).length} 条</span>
      <Button disabled={busy||reading||!changed} onClick={save}>保存词库</Button>
    </DialogFooter>
  </>
}
