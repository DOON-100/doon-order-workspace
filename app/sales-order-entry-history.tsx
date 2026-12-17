import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Download,Plus,Search} from 'lucide-react'
import {Card} from '@/components/ui/card'
import {Badge} from '@/components/ui/badge'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogHeader,DialogDescription,DialogTitle,DialogFooter} from '@/components/ui/dialog'
import {analyze,isUrgentDelivery,orderTypes} from '@/lib/sales-order-entry'
import type {SalesEntryDetail,SalesEntryGlossary,SalesEntryRow} from '@/lib/sales-order-entry-contract'
import {clientId} from '@/lib/client-id'
import type {KingdeeAccount,SheetKind} from '@/lib/sales-order-workbooks'
import {glossaryCsv,glossaryKey,glossaryLabel,parseGlossaryCsv} from '@/lib/sales-order-translate'
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table'
import {Pager} from './ledger-panels'
import {dateTime,Empty,Input,request} from './ui'
import {choices} from './sales-order-entry-header'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {saveFile} from './sales-order-entry-image'
import {kinds,ledgerNames,OrderPreview,PreviewTabs,sheets,usd,type Dictionary} from './sales-order-entry-preview'
import './styles/sales-order-entry.css'


export function SalesFacts({items}:{items:[string,ReactNode][]}){
  return <div className="soe-facts">{items.map(([title,value])=>
    <div key={title}><span className="mr-2 text-muted-foreground">{title}</span><b>{value===''?'—':value??'—'}</b></div>)}</div>
}

export function EntryDialog({title,description,children,close,wide=false,busy=false,error}:{
  title:string;description:string;children:ReactNode;close:()=>void;wide?:boolean;busy?:boolean;error?:string
}){
  const [trigger]=useState(()=>document.activeElement as HTMLElement|null)
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)close()}}>
    <DialogContent className={'sales-order-entry @container grid-cols-1 overflow-auto max-h-[92dvh] '+(wide?'sm:max-w-[min(1500px,96vw)]':'sm:max-w-2xl')} showCloseButton={!busy}
      onCloseAutoFocus={e=>{e.preventDefault();trigger?.focus()}}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {error&&<p role="alert" className="error sticky top-1 z-10">{error}</p>}
      {children}
    </DialogContent>
  </Dialog>
}

const historyFields=[
  ['billDate','下单日期'],['po','生产单号'],['customer','客户'],['customerGrade','等级'],
  ['orderType','订单类别'],['styleCode','类别代码'],['customerPo','客户 PO'],['totalQuantity','订单数量'],
  ['total','总金额 (US$)'],['reviewer','审核人 / 时间'],['status','状态']
] as const
type HistoryField=typeof historyFields[number][0]
function historyValue(row:SalesEntryRow,field:HistoryField){
  if(field==='reviewer')return row.reviewer+' '+dateTime(row.reviewedAt)
  if(field==='status')return row.status==='void'?'已作废':'已审核'
  return row[field]
}
const values=(row:SalesEntryRow)=>historyFields.map(([field])=>historyValue(row,field))
export type HistoryAction='view'|'copy'|'revise'|'void'|'restore'
const actionLabels={view:'查看详情',copy:'复制翻单',revise:'修订',void:'作废',restore:'恢复'}

export function SalesHistory({orders,trash,act,busy,onNew,canReopen}:{
  onNew:()=>void;orders:SalesEntryRow[];trash:boolean;act:(row:SalesEntryRow,action:HistoryAction)=>void;busy:boolean
  canReopen:(row:SalesEntryRow)=>boolean
}){
  const [query,setQuery]=useState(''),[type,setType]=useState('')
  const title=trash?'回收站':'历史订单'
  const actions:HistoryAction[]=trash?['view','restore']:['view','copy','revise','void']
  const [page,setPage]=useState(0)
  const matches=useMemo(()=>orders.filter(r=>(!type||type===r.orderType)&&
    [r.po,r.customer,r.customerPo,r.salesperson,r.drawings,r.models,r.reviewer,r.reviewedBy].join(' ').toLowerCase().includes(query.trim().toLowerCase())),[orders,type,query])
  const model=useSortedExcelColumnFilters(matches,values),{rows}=model
  useEffect(()=>setPage(0),[matches,model.sort.value,model.filters])
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1))
  function renderCell(row:SalesEntryRow,field:HistoryField){
    switch(field){
      case 'po':return <><button className="text-link" disabled={busy} title="查看详情" onClick={()=>act(row,'view')}>{row.po}</button> <small>v{row.version}</small></>
      case 'total':return <strong>US${usd(row.total)}</strong>
      case 'reviewer':return <>{row.reviewer}<br/><small>{dateTime(row.reviewedAt)}</small></>
      case 'status':return <span className={row.status==='approved'?'pill green':'pill amber'}>{historyValue(row,field)}</span>
      default:return row[field]===''?'—':row[field]
    }
  }
  return <Card className="soe-section gap-0 border-border py-0">
    <header><h3>{trash?'销售订单回收站':'历史销售订单'} <Badge variant="secondary">{orders.length} 单</Badge></h3>
      <span>{trash?'点「恢复」可修改单号，审核通过后回到历史订单。':'审核通过后自动归档，可查看版本、重新下载或复制翻单。'}</span>
      <div className="row-actions min-w-0"><Button size="sm" disabled={busy} onClick={onNew}><Plus/>新建销售订单</Button></div>
    </header><div className="row-actions min-w-0 bg-muted px-4.5 py-3">
      <div className="search w-105 max-w-full"><Search size={15}/><Input className="flex-1" aria-label={'搜索'+title} value={query} placeholder="单号、客户、业务员、图纸号、客款号或审核人" onChange={e=>setQuery(e.target.value)}/></div>
      <SalesEntryPicker aria-label="筛选订单类别" options={[{value:'',label:'全部订单类别'},...choices(orderTypes)]} value={type} onChange={setType}/>
    </div><div className="soe-table-scroll soe-preview-scroll" tabIndex={0} role="region" aria-label={title+'列表'}>
    <ExcelTable aria-label={title} className="soe-history w-full" filterModel={model}>
      <thead><tr>{historyFields.map(([field,label])=><th key={field}>{label}</th>)}<th data-excel-no-filter="">操作</th></tr></thead>
      <tbody>{rows.slice(current*20,current*20+20).map(row=>{
        const editable=canReopen(row)
        return <tr key={row.id}>
          {historyFields.map(([field,label])=><td key={field} data-field={field} data-label={label}>{renderCell(row,field)}</td>)}
          <td data-label="操作"><div className="soe-history-actions flex justify-center gap-1">
            {actions.filter(action=>editable||action==='view'||action==='void').map(action=>
              <Button key={action} size="xs" variant="link" disabled={busy} onClick={()=>act(row,action)}>
                {actionLabels[action]}</Button>)}
          </div></td>
        </tr>
      })}</tbody>
    </ExcelTable></div>
    {!rows.length&&<Empty title={trash&&!orders.length?'回收站为空':'暂无符合条件的订单'}
      detail={orders.length?'请调整关键词或筛选条件。':trash?'已作废的订单会显示在这里。':'审核完成的订单会自动归档到这里。'}/>}
    <Pager count={rows.length} page={current} setPage={setPage}/>
  </Card>
}

export function FrozenOrder({data,changeVersion,download,busy}:{
  data:SalesEntryDetail;changeVersion:(version:number)=>void;download:(kind:SheetKind,account?:KingdeeAccount)=>void;busy:boolean
}){
  const [kind,setKind]=useState<SheetKind>('customer')
  const {draft,row,versions,glossary}=data,{order}=draft
  const report=useMemo(()=>analyze(draft),[draft])
  const defaultDue=order.urgent&&!isUrgentDelivery(order.deliveryDate)?('加急 '+order.deliveryDate).trim():order.deliveryDate
  return <>
    <div className="row-actions min-w-0">{versions.map(v=><Button key={v} size="sm" variant={v===row.version?'default':'outline'} disabled={busy||v===row.version} onClick={()=>changeVersion(v)}>v{v}</Button>)}</div>
    <SalesFacts items={[['客户',row.customer],['订单类别',row.orderType],['类别代码',row.styleCode],['业务员',row.salesperson],
        ['客户 PO',row.customerPo],['系列',order.collection],['默认交期',defaultDue],['品质等级',order.qualityGrade],
        ['单据日期',row.billDate],['订单数量',String(row.totalQuantity)],['总金额 (US$)',usd(row.total)],['签核人',row.reviewer],
        ['审核账号',row.reviewedBy],['审核时间',dateTime(row.reviewedAt)],['工艺列',draft.pColumns.join('、')]]}/>
    {report.format.version<3&&!report.format.useProductionNo&&<p className="error sticky top-1 z-10" role="status">
      该旧版订单未完整记录导出格式。请对照原件核对双语表头、金蝶客户订单号和加急交期，再使用下载文件。
    </p>}
    <PreviewTabs kind={kind} setKind={setKind}/>
    <details className="max-h-[38vh] divide-y divide-border overflow-auto wrap-anywhere"><summary className="cursor-pointer text-secondary-foreground">查看原始明细和损耗计算依据</summary>
      {report.resolved.map(line=><div className="whitespace-pre-wrap py-2.5" key={line.sourceRow}>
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
      {ledgerNames.map(([account,name])=><Button key={account} variant="outline" disabled={busy} onClick={()=>download('kingdee',account)}><Download/>{name}金蝶模板</Button>)}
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
  const [base,setBase]=useState<SalesEntryGlossary>(),[edits,setEdits]=useState<Record<string,string|undefined>>({})
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[conflicts,setConflicts]=useState<string[]>([])
  const active=useRef<AbortController|null>(null)
  const terms=useMemo(()=>Object.fromEntries(Object.entries({...base?.glossary,...edits})
    .filter((pair):pair is [string,string]=>pair[1]!==undefined)),[base,edits])
  async function sync(){
    const controller=new AbortController()
    active.current=controller
    const {signal}=controller
    setBusy(!!base);setError('')
    try{
      if(base){
        const saved=await saveCompanyGlossary(terms,base.glossaryVersion,signal).catch(err=>{if(err.status!==409)throw err})
        if(signal.aborted)return
        if(saved){onUpdate?.(saved);close();return}
      }
      const next=await companyGlossary(signal)
      if(signal.aborted)return
      if(base){
        const changed=Object.keys(edits).filter(key=>base.glossary[key]!==terms[key])
        setEdits(Object.fromEntries(changed.map(key=>[key,edits[key]])))
        setConflicts(changed.filter(key=>base.glossary[key]!==next.glossary[key]&&terms[key]!==next.glossary[key]))
        setError('已载入公司词库的最新修改，并保留你的编辑。请核对后重新保存。')
      }
      setBase(next);onUpdate?.(next)
    }catch(err){
      if(!signal.aborted)setError((err as Error).message)
    }finally{if(!signal.aborted)setBusy(false)}
  }
  useEffect(()=>{void sync();return ()=>active.current?.abort()},[])
  const [query,setQuery]=useState(''),[en,setEn]=useState(''),[zh,setZh]=useState(''),[message,setMessage]=useState('')
  const [reading,setReading]=useState(false)
  const entries=Object.entries(terms).filter(pair=>pair.join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  async function read(file:File){
    setReading(true)
    try{
      const next=parseGlossaryCsv(await file.text())
      if(!Object.keys(next).length)throw new Error('未识别到有效词条，请检查 CSV 的英文、中文两列。')
      setEdits(prev=>({...prev,...next}))
      setMessage('已合并 '+Object.keys(next).length+' 条，保存后生效。')
    }catch(e){setMessage((e as Error).message)}finally{setReading(false)}
  }
  const termLayout='grid grid-cols-[1fr_1fr_auto] items-center gap-2 wrap-anywhere py-1'
  return <EntryDialog title="词库维护" description="全公司共用英文颜色、工艺及中文译文。修改将用于未审核订单，已归档的单据保留审核时的译文。"
    close={close} busy={busy} error={error}>
    {!base?error?<Button variant="outline" onClick={sync}>重试</Button>:<p role="status">正在读取公司词库…</p>:<>
      {conflicts.length>0&&<p className="error sticky top-1 z-10" role="alert">以下词条也被其他人修改，重新保存将采用你的编辑。{conflicts.map(key=>glossaryLabel(key)+'（公司当前译文 '+(base.glossary[key]||'已删除')+'）').join('、')}</p>}
      <div className="row-actions min-w-0">
        <Input className="min-w-32 flex-1" type="search" aria-label="搜索词库" placeholder="搜索英文或中文" value={query} onChange={e=>setQuery(e.target.value)}/>
        <Button asChild variant="outline"><label>导入 CSV<input className="sr-only" type="file" accept=".csv" disabled={busy||reading} onChange={e=>{const file=e.target.files?.[0];if(file)void read(file);e.target.value=''}}/></label></Button>
        <Button variant="outline" onClick={()=>saveFile(new Blob([glossaryCsv(terms)],{type:'text/csv;charset=utf-8'}),'销售开单词库.csv')}>导出 CSV</Button>
      </div>
      <form className={termLayout} onSubmit={e=>{
        e.preventDefault()
        setEdits({...edits,[glossaryKey(en)]:zh.trim()});setEn('');setZh('');setQuery('');setMessage('')
      }}>
        <Input placeholder="英文原文" aria-label="英文原文" value={en} onChange={e=>setEn(e.target.value)}/>
        <Input placeholder="中文译文" aria-label="中文译文" value={zh} onChange={e=>setZh(e.target.value)}/>
        <Button variant="outline" disabled={busy||!en.trim()||!zh.trim()}>添加</Button>
      </form>
      {message&&<p role="status">{message}</p>}
      <div className="max-h-[45dvh] overflow-auto border-y border-border">{entries.map(([key,target])=>{
        const label=glossaryLabel(key)
        return <div className={termLayout} key={key}>
          <span>{label}</span><Input aria-label={label+' 的译文'} disabled={busy} value={target} onChange={e=>setEdits({...edits,[key]:e.target.value})}/>
          <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setEdits({...edits,[key]:undefined})}>删除</Button>
        </div>
      })}</div>
      <DialogFooter><span className="mr-auto text-muted-foreground">显示 {entries.length} / {Object.keys(terms).length} 条</span>
        <Button disabled={busy||reading||!Object.keys(edits).length} onClick={sync}>保存词库</Button>
      </DialogFooter>
    </>}
  </EntryDialog>
}
