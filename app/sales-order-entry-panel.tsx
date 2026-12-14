'use client'

import {useEffect,useEffectEvent,useMemo,useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {BookOpen,ClipboardCheck,Download,ImagePlus,Languages,Plus,RotateCcw,X} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {DialogFooter} from '@/components/ui/dialog'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs'
import {clientId} from '@/lib/client-id'
import {analyze,newLine,newOrder,orderNoteImageLimit,orderNoteTextLimit,salesPoIssue,salesPoPrefix,transactionTypes,type Issue,type SalesDraft,type SalesLine,type SalesOrder} from '@/lib/sales-order-entry'
import type {SalesEntryApprove,SalesEntryCustomer,SalesEntryData,SalesEntryDetail,SalesEntryGlossary,SalesEntryNumber,SalesEntryRow,SalesEntryTranslations} from '@/lib/sales-order-entry-contract'
import {glossaryKey,preservesCodes,zhKey} from '@/lib/sales-order-translate'
import {buildSalesOrderXlsx,type SheetKind} from '@/lib/sales-order-workbooks'
import {useBusinessTeamScope} from './business-team-context'
import {Empty,request} from './ui'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {OrderHeader,HeaderPicker,choices} from './sales-order-entry-header'
import {SalesOrderEntryGrid} from './sales-order-entry-grid'
import {SalesEntryImage,salesEntryImage} from './sales-order-entry-image'
import {downloads,OrderPreview,PreviewTabs,previewChecks,ReviewChecks,usd,type Dictionary} from './sales-order-entry-preview'
import {EntryDialog,FrozenOrder,CompanyGlossaryDialog,SalesHistory,companyGlossary,saveCompanyGlossary,saveFile,type HistoryAction} from './sales-order-entry-history'

const blank=():SalesDraft=>({order:newOrder(),lines:Array.from({length:8},newLine),pColumns:[],layoutReady:false,zhOverrides:{}})
type LocalOrder={draft:SalesDraft;customerId:string;dirty:boolean;fixedPoYear?:string;previous?:SalesEntryRow;approved?:SalesEntryDetail;source?:SalesEntryRow}
const fresh=():LocalOrder=>({draft:blank(),customerId:'',dirty:false})
const detailsPath=(r:SalesEntryRow,v=r.version)=>'sales-entry-detail?'+new URLSearchParams({id:r.id,version:String(v)})
type Modal='review'|'detail'|'glossary'|'status'|'reset'|'replace'
type Props={userName:string;refreshId:number;onDirtyChange:(dirty:boolean)=>void}
type DraftPatch=Partial<SalesDraft>|((draft:SalesDraft)=>Partial<SalesDraft>)
type EntryWork=(signal:AbortSignal)=>Promise<void>

function OrderNoteEditor({value,edit,busy,run}:{
  value:SalesDraft['note'];edit:(patch:DraftPatch)=>void;busy:boolean;run:(work:EntryWork)=>Promise<void>
}){
  const upload=useRef<HTMLInputElement>(null)
  const [reading,setReading]=useState(false),[problem,setProblem]=useState('')
  const {text='',images=[]}=value??{}
  function change(text:string,images:string[]){
    edit({note:text||images.length?{text,images}:undefined})
  }
  function insert(files:File[]){
    if(!files.length||busy)return
    if(images.length+files.length>orderNoteImageLimit){
      setProblem('整单备注最多可放 '+orderNoteImageLimit+' 张图片，本次未添加。')
      return
    }
    setProblem('')
    void run(async signal=>{
      setReading(true)
      try{
        const added:string[]=[]
        for(const file of files){
          added.push(await salesEntryImage(file))
          if(signal.aborted||!upload.current)return
        }
        edit(({note})=>({note:{text:note?.text??'',images:[...note?.images??[],...added]}}))
      }catch(error){
        setProblem(error instanceof DOMException?'无法读取图片，请确认图片完整。':(error as Error).message)
      }finally{setReading(false)}
    })
  }
  return <section className="soe-section" onPaste={e=>{
    const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'))
    if(files.length){e.preventDefault();insert(files)}
  }}>
    <header><h3>整单备注 <em>选填</em></h3><span>文字和图片会原样显示在客户确认单和 PMC 生产单末尾，客户可见。</span>
      <div className="soe-actions"><small>{text.length} / {orderNoteTextLimit} 字</small>
        <input hidden multiple type="file" ref={upload} aria-label="选择整单备注图片" accept="image/png,image/jpeg,image/webp"
          onChange={e=>{insert(Array.from(e.target.files??[]));e.target.value=''}}/>
        <Button type="button" size="sm" variant="outline" disabled={busy||images.length>=orderNoteImageLimit}
          onClick={()=>upload.current?.click()}><ImagePlus/>{reading?'处理图片中…':'上传图片'} {images.length} / {orderNoteImageLimit}</Button>
      </div>
    </header>
    <div className="soe-note-body">
      <Textarea aria-label="整单备注" rows={2} maxLength={orderNoteTextLimit} disabled={busy&&!reading} value={text}
        placeholder="填写整单说明，或在此粘贴图片（Ctrl + V）" onChange={e=>change(e.target.value,images)}/>
      {problem&&<p className="soe-warning" role="alert">{problem}</p>}
      {!!images.length&&<div className="soe-actions">{images.map((src,i)=><div className="soe-image-slot" key={i}>
        <SalesEntryImage src={src} row={i} note/>
        <Button type="button" size="icon-xs" variant="ghost" title="移除图片" aria-label={'移除整单备注图 '+(i+1)}
          disabled={busy} onClick={()=>{setProblem('');change(text,images.filter((_,j)=>i!==j))}}><X/></Button>
      </div>)}</div>}
    </div>
  </section>
}

function syncOverrides(draft:SalesDraft,before:Dictionary,next:Dictionary){
  if(before===next||!Object.keys(draft.zhOverrides).length)return draft
  const zhOverrides=Object.fromEntries(Object.entries(draft.zhOverrides).filter(([id,zh])=>{
    const [row,code]=id.split(':')
    const source=draft.lines[Number(row)]?.pFields[code]
    if(!source)return false
    const key=glossaryKey(source)
    return before[key]===next[key]||next[key]===zh
  }))
  return {...draft,zhOverrides}
}

function newLines(draft:SalesDraft,lines:SalesLine[]){
  const zhOverrides:Dictionary={}
  if(Object.keys(draft.zhOverrides).length){
    const indices=new Map(draft.lines.map((line,i)=>[line,i]))
    lines.forEach((line,i)=>{
      const previousIndex=indices.get(line)??(lines.length===draft.lines.length?i:-1)
      const before=draft.lines[previousIndex]
      if(!before)return
      for(const code of draft.pColumns){
        const value=draft.zhOverrides[zhKey(previousIndex,code)]
        if(value&&line.pFields[code]===before.pFields[code])zhOverrides[zhKey(i,code)]=value
      }
    })
  }
  return {lines,zhOverrides}
}

export function SalesOrderEntryPanel({userName,refreshId,onDirtyChange}:Props){
  const scope=useBusinessTeamScope()
  const [data,setData]=useState<SalesEntryData>()
  const [current,setCurrent]=useState(fresh),[serial,setSerial]=useState(0)
  const [history,setHistory]=useState(false),[kind,setKind]=useState<SheetKind>('customer')
  const [modal,setModal]=useState<Modal>(),[detail,setDetail]=useState<SalesEntryDetail>()
  const [action,setAction]=useState<{row:SalesEntryRow;type:HistoryAction}>()
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('')
  const [issue,setIssue]=useState<Issue>(),[reviewer,setReviewer]=useState(userName)
  const [choosing,setChoosing]=useState<string[]>(),[retry,setRetry]=useState(0)
  const root=useRef<HTMLDivElement>(null),editor=useRef<HTMLElement>(null),token=useRef(''),pending=useRef<AbortController|null>(null)
  const read=useRef<AbortController|null>(null)
  const {draft:entered,approved,customerId,previous,source,dirty}=current
  const teamId=data?.teamId||data?.customers.find(c=>c.id===customerId)?.teamId||''
  const year=entered.order.billDate.slice(0,4),prefix=salesPoPrefix(year,entered.order.customer)
  const suggest=!!(teamId&&customerId&&prefix&&!previous&&current.fixedPoYear===undefined)
  const number=useQuery<SalesEntryNumber>({
    queryKey:['sales-entry-number',teamId,customerId,year,serial,refreshId],
    enabled:suggest,gcTime:0,staleTime:Infinity,retry:false,
    queryFn:({signal})=>request('sales-entry-number?'+new URLSearchParams({teamId,customerId,year}),undefined,{signal})
  })
  const po=suggest?number.data?.po??prefix:entered.order.po
  const draft=useMemo(()=>entered.order.po===po?entered:{...entered,order:{...entered.order,po}},[entered,po])
  const {order}=draft
  const report=useMemo(()=>analyze(draft),[draft])
  const glossary=approved?.glossary??data?.glossary
  const teamName=data?.teams.find(t=>t.id===teamId)?.name
  const ready=draft.layoutReady&&!choosing
  const hasChanges=dirty||!!choosing
  const checks=useMemo(()=>glossary&&ready&&kind==='pmc'?previewChecks(report,draft,glossary):undefined,[draft,report,glossary,ready,kind])
  const unknown=checks?.missing||[]
  const previewLayout=useMemo(()=>[serial,kind,report.pColumns.join(),report.resolved.some(l=>l.image),report.resolved.some(l=>l.remark.trim())].join('-'),[serial,kind,report])
  function close(){
    setDetail(undefined);setModal(undefined);setError('');setAction(undefined)
  }
  function changeOrder(next:LocalOrder){
    close();setCurrent(next);setKind('customer');setIssue(undefined);setChoosing(undefined);setHistory(false)
    setNote('');setSerial(n=>n+1);token.current=''
    requestAnimationFrame(()=>root.current?.scrollIntoView({block:'start'}))
  }
  function edit(patch:DraftPatch,changes:Partial<Pick<LocalOrder,'customerId'|'fixedPoYear'>>={}){
    setIssue(undefined);setNote('');setError('');token.current=''
    setCurrent(c=>{
      const updates=typeof patch==='function'?patch(c.draft):patch
      const edited={...c.draft,...updates,order:{...(updates.order||c.draft.order),reviewedAt:undefined}}
      return {...c,...changes,dirty:true,approved:undefined,
        draft:c.approved&&data?syncOverrides(edited,c.approved.glossary,data.glossary):edited}
    })
  }
  function updateGlossary({glossary,glossaryVersion}:SalesEntryGlossary){
    if(!data||glossaryVersion<=data.glossaryVersion)return
    setData(d=>d&&glossaryVersion>d.glossaryVersion?{...d,glossary,glossaryVersion}:d)
    setCurrent(c=>c.approved?c:{...c,draft:syncOverrides(c.draft,data.glossary,glossary)})
    token.current=''
    if(modal==='review'){
      close()
      setError('公司词库已更新，请核对最新译文后重新审核。')
    }
  }
  function fail(err:unknown){
    const {message,status,name}=err as Error&{status?:number}
    if(name==='AbortError')return
    if(status===401||status===403){
      close();setData(undefined);setCurrent(fresh());setChoosing(undefined)
    }
    setError(message)
  }
  useEffect(()=>{
    const error=number.error as (Error&{status?:number})|null
    if(suggest&&(error?.status===401||error?.status===403))fail(error)
  },[suggest,number.error])
  async function run(work:EntryWork){
    if(pending.current)return
    read.current?.abort()
    const controller=new AbortController()
    pending.current=controller
    setBusy(true);setError('');setNote('')
    try{await work(controller.signal)}catch(e){
      if(controller.signal.aborted)return
      fail(e)
      if((e as {status?:number}).status===409){
        try{
          const latest=await companyGlossary(controller.signal)
          if(!controller.signal.aborted)updateGlossary(latest)
        }catch(err){if(!controller.signal.aborted)fail(err)}
      }
    }
    finally{pending.current=null;setBusy(false)}
  }
  useEffect(()=>()=>{pending.current?.abort();onDirtyChange(false)},[onDirtyChange])
  useEffect(()=>{
    onDirtyChange(hasChanges||busy)
    if(!hasChanges&&!busy)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[hasChanges,busy,onDirtyChange])
  const refreshData=useEffectEvent((next:SalesEntryData)=>{
    updateGlossary(next)
    setData(d=>d&&d.glossaryVersion>next.glossaryVersion?{...next,glossary:d.glossary,glossaryVersion:d.glossaryVersion}:next)
    if(detail&&!next.orders.some(row=>row.id===detail.row.id)){
      close();setError('订单授权已变更。')
    }
    if(customerId&&!next.customers.some(c=>c.id===customerId&&c.teamId===teamId)){
      changeOrder(fresh());setError('客户授权已变更，请重新选择。')
    }
  })
  useEffect(()=>{
    const controller=new AbortController()
    read.current=controller
    const {signal}=controller
    async function refresh(){
      if(pending.current)return
      try{
        const next:SalesEntryData=await request('sales-entry',undefined,{signal})
        if(signal.aborted||pending.current)return
        refreshData(next)
      }catch(e){if(!signal.aborted)fail(e)}
    }
    void refresh()
    return ()=>controller.abort()
  },[scope?.teamId,refreshId,retry])

  if(!data||!glossary)return error?<Empty title="销售开单暂时无法打开" detail={error}>
    <Button variant="outline" onClick={()=>{setError('');setRetry(n=>n+1)}}>重试</Button></Empty>:
    <div className="workspace-loading-state" role="status">正在读取客户和开单权限…</div>
  const db=data
  function updateRow(row:SalesEntryRow){
    setData(d=>d&&{...d,orders:[row,...d.orders.filter(o=>o.id!==row.id)]})
  }
  function selectCustomer(c:SalesEntryCustomer){
    if(c.id===customerId)return
    edit({order:{...order,customer:c.customerCode,salesperson:c.salesName,po:''}},{customerId:c.id,fixedPoYear:undefined})
  }
  function changeHeader(values:Partial<SalesOrder>){
    const next={...order,...values},nextYear=next.billDate.slice(0,4)
    if(values.po!==undefined)return edit({order:next},{fixedPoYear:year})
    // 逐键重输日期时，等年份完整后再决定是否撤销手填号。
    if(!previous&&values.billDate!==undefined&&nextYear!==(current.fixedPoYear??year)&&salesPoPrefix(nextYear,next.customer))
      return edit({order:{...next,po:''}},{fixedPoYear:undefined})
    edit({order:next})
  }
  function confirmHeader(){
    if(choosing){
      const dropped=draft.pColumns.filter(code=>!choosing.includes(code))
      if(dropped.some(code=>draft.lines.some(line=>line.pFields[code]))&&!window.confirm('移除的工艺列已有内容，确认清除这些列的数据？'))return
      if(choosing.join()!==draft.pColumns.join()){
        const lines=draft.lines.map(line=>({...line,pFields:Object.fromEntries(Object.entries(line.pFields).filter(([key])=>choosing.includes(key)))}))
        edit({...newLines(draft,lines),pColumns:choosing})
      }
      setChoosing(undefined)
    }else edit({layoutReady:true})
    requestAnimationFrame(()=>editor.current?.scrollIntoView({block:'start'}))
  }
  async function saveGlossary(value:Dictionary,signal:AbortSignal){
    const next=await saveCompanyGlossary(value,db.glossaryVersion,signal)
    if(!signal.aborted)updateGlossary(next)
  }
  function manual(key:string,en:string,zh:string){
    if(!preservesCodes(en,zh)){setSerial(n=>n+1);setError('中文译文必须保留原文的料号和编码。');return}
    edit({zhOverrides:{...draft.zhOverrides,[key]:zh}})
    void run(async signal=>{
      await saveGlossary({...db.glossary,[glossaryKey(en)]:zh},signal)
      setNote('译文已记入全公司共享词库。')
    })
  }
  function translateMissing(){
    void run(async signal=>{
      const texts=[...new Set(unknown.map(item=>item.en))],added:Dictionary={}
      for(let i=0;i<texts.length;){
        const batch:string[]=[]
        let length=0
        while(i<texts.length&&batch.length<50&&length+texts[i].length<=12000){
          length+=texts[i].length;batch.push(texts[i++])
        }
        if(!batch.length)throw new Error('单条工艺内容过长，请先缩短后再翻译。')
        const result:SalesEntryTranslations=await request('sales-entry-translate',{texts:batch},{signal})
        for(const [en,zh] of Object.entries(result.translations))added[glossaryKey(en)]=zh
      }
      if(!Object.keys(added).length)throw new Error('未获得可用译文，请核对标黄内容。')
      await saveGlossary({...db.glossary,...added},signal)
      edit({});setNote('已补译 '+Object.keys(added).length+' 个词条，并写入全公司共享词库。')
    })
  }
  function review(){
    const problem=!previous&&prefix&&salesPoIssue(order.po,prefix)
    const first=problem?{text:problem,field:'po',row:null}:report.issues[0]
    if(first){
      setIssue({...first,row:first.field==='items'?0:first.row,field:first.field==='items'?'drawing':first.field})
      if(first.row===null&&first.field!=='items'){
        const input=root.current?.querySelector<HTMLInputElement>('.soe-fields [data-field="'+first.field+'"] input')
        input?.focus();input?.scrollIntoView({block:'center'})
      }
      return
    }
    if(suggest)setCurrent(c=>({...c,draft,fixedPoYear:year}))
    setReviewer(userName||order.salesperson);setModal('review');setError('')
  }
  function approve(){
    const body:SalesEntryApprove={
      token:token.current||=clientId(),teamId,draft,customerId,reviewer,glossaryVersion:db.glossaryVersion,
      ...previous?{id:previous.id,version:previous.version,revision:previous.revision}:
        source?{sourceId:source.id,sourceVersion:source.version}:{}
    }
    void run(async signal=>{
      const snapshot:SalesEntryDetail=await request('sales-entry-approve',body,{signal})
      updateRow(snapshot.row)
      setCurrent({draft:snapshot.draft,approved:snapshot,customerId,previous:snapshot.row,dirty:false})
      close();token.current=''
    })
  }
  function download(r:SalesEntryRow,k:SheetKind,historical=false){
    void run(async signal=>{
      const value:SalesEntryDetail=await request(detailsPath(r),undefined,{signal})
      if(signal.aborted)return
      if(!historical&&(value.row.status==='void'||value.row.revision!==r.revision))throw new Error('订单已变化，请从历史订单核对最新版本。')
      const result=buildSalesOrderXlsx(value.draft,k,value.glossary,value.row.reviewer)
      saveFile(new Blob([new Uint8Array(result.bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),result.filename)
    })
  }

  function openDetail(row:SalesEntryRow,version=row.version){
    setDetail(undefined);setModal('detail')
    void run(async signal=>setDetail(await request(detailsPath(row,version),undefined,{signal})))
  }
  function loadOrder(row:SalesEntryRow,copy:boolean){
    void run(async signal=>{
      const value:SalesEntryDetail=await request(detailsPath(row),undefined,{signal})
      if(value.row.status==='void'||value.versions[0]!==row.version||value.row.revision!==row.revision)
        throw new Error('订单状态或版本已变化，请刷新历史订单。')
      const next=await companyGlossary(signal)
      if(signal.aborted)return
      updateGlossary(next)
      const before=syncOverrides(value.draft,value.glossary,next.glossary),original=before.order
      const order=copy?{...original,po:'',billDate:newOrder().billDate,customerPo:'',reviewedAt:undefined,deliveryDate:'',
        orderType:original.orderType.slice(0,3)+'-翻单'}:{...original,reviewedAt:undefined}
      const lines=copy?before.lines.map(l=>({...l,requestedDelivery:'',urgent:false})):before.lines
      changeOrder({dirty:true,customerId:row.customerId,draft:{...before,order,lines},...copy?{source:row}:{previous:row}})
    })
  }
  function act(row:SalesEntryRow,type:HistoryAction){
    if(type==='view')return openDetail(row)
    setAction({row,type})
    if(type==='status')return setModal('status')
    if(hasChanges)return setModal('replace')
    loadOrder(row,type==='copy')
  }
  function status(row:SalesEntryRow){
    void run(async signal=>{
      const {id,version,revision,teamId}=row
      const next:SalesEntryRow=await request('sales-entry-status',{id,version,revision,teamId,token:clientId(),status:row.status==='void'?'approved':'void'},{signal})
      updateRow(next)
      if(previous?.id===row.id&&!dirty){setCurrent(fresh());setSerial(n=>n+1)}
      close()
    })
  }
  const verb=action?.row.status==='void'?'恢复':'作废'
  const modalProps={close,error,busy}
  return <div ref={root} className="sales-order-entry soe-page" aria-busy={busy}>
    <div className="soe-top">
      <div><div className="eyebrow">ORDER WORKSPACE</div><h2>销售开单</h2>
        <p>{history?'查看已归档的订单、版本与原始单据。':previous?
          previous.po+' · v'+previous.version+(approved?' · 已审核':' · 修订中'):source?'翻单来源　'+source.po:'选客户和订单类别，确认表头后填写销售订单。'}</p>
      </div>
      <div className="soe-actions">
        <Tabs value={history?'history':'new'} onValueChange={v=>{setHistory(v==='history');setError('');setNote('')}}>
          <TabsList aria-label="开单视图"><TabsTrigger disabled={busy} value="new">新建开单</TabsTrigger>
            <TabsTrigger disabled={busy} value="history">历史订单 ({db.orders.length})</TabsTrigger></TabsList>
        </Tabs>
        <Button variant="outline" disabled={busy} onClick={()=>{setError('');setModal('glossary')}}><BookOpen/>词库维护 ({Object.keys(db.glossary).length})</Button>
        {!history&&<Button variant="outline" disabled={busy||(!hasChanges&&!approved)} onClick={()=>{
          if(hasChanges)setModal('reset')
          else changeOrder(fresh())
        }}>{approved?<><Plus/>继续开单</>:<><RotateCcw/>清空当前草稿</>}</Button>}
      </div>
    </div>
    {!modal&&error&&<div className="soe-warning" role="alert">{error} <button onClick={()=>setError('')}>关闭</button></div>}
    {history?<SalesHistory orders={db.orders} act={act} busy={busy} onNew={()=>{if(hasChanges)setModal('reset');else changeOrder(fresh())}}/>:<>
      <fieldset className="soe-stack" disabled={busy}>
        <OrderHeader order={order} customerId={customerId} data={db} locked={!!previous||!!source} onCustomer={selectCustomer}
          poLocked={!!previous} poHint={suggest&&number.isPending?'正在查询序号…':suggest&&number.isError?'查询失败，请手填序号':undefined}
          onChange={changeHeader} issue={issue?.field}/>
        <HeaderPicker selected={choosing??draft.pColumns} enabled={!!customerId&&!!order.orderType} ready={ready}
          onSelect={codes=>choosing?setChoosing(codes):edit({pColumns:codes})}
          onConfirm={confirmHeader} onEdit={()=>setChoosing(draft.pColumns)}/>
      </fieldset>
      {issue&&<p role="alert" className="soe-warning">{issue.row===null?'':'第 '+(issue.row+1)+' 行，'}{issue.text}</p>}
      {ready&&<>
        <section className="soe-section" ref={editor}>
          <header><h3>客户英文订单表 <em>已填 {report.resolved.length} 行 / 共 {draft.lines.length} 行</em></h3>{teamName&&<small>{teamName}</small>}</header>
          <SalesOrderEntryGrid key={serial+'-'+draft.pColumns.join()} draft={draft}
            onChange={(lines,zhOverrides)=>edit(zhOverrides?{lines,zhOverrides}:newLines(draft,lines))}
            summary={report} issue={issue} disabled={busy}/>
        </section>
        <OrderNoteEditor key={serial} value={draft.note} edit={edit} busy={busy} run={run}/>
        <section className="soe-section">
          <header><h3>单据预览与导出 <em>{approved?'已审核':'一键审核后可下载'}</em></h3><span>一次录入，生成客户英文确认单、PMC 中文生产单与金蝶模板。</span><div className="soe-actions"><PreviewTabs kind={kind} setKind={setKind}/></div></header>
          {kind==='pmc'&&<div className="soe-tip">
            <span>点击工艺格可修改译文，修改后将写入全公司共享词库。{unknown.length?'还有 '+unknown.length+' 处标黄英文待核对。':''}
              {!db.aiAvailable&&'当前环境未启用 AI 补翻。'}</span>
            <Button variant="outline" size="sm" disabled={busy||!unknown.length||!db.aiAvailable} onClick={translateMissing}><Languages/>AI 重翻本单</Button>
          </div>}
          {kind==='kingdee'&&<div className="soe-tip"><span>度昂账套 · 人民币单价按美元原价 × 7 × 0.89 折算 · 汇率栏填 1 · 税率 13% · 数量含损耗</span>
            <div className="soe-actions">业务类型<SalesEntryPicker aria-label="业务类型" options={choices(transactionTypes)}
              disabled={busy} value={order.transactionType||'赊销'} onChange={transactionType=>edit({order:{...order,transactionType}})}/></div>
          </div>}
          <OrderPreview key={previewLayout} kind={kind} report={report} draft={draft} glossary={glossary} onEdit={manual} row={approved?.row}/>
          <footer className="soe-bar">
            <span role="status">{note||(approved?'已审核并归档　'+approved.row.po+'　v'+approved.row.version:busy?'正在处理…':'审核通过后将归档订单，并开放三张单据下载。')}</span>
            <Button disabled={busy} onClick={()=>approved?download(approved.row,kind):review()}>
              {approved?<><Download/>{downloads[kind]}</>:<><ClipboardCheck/>一键审核</>}
            </Button>
          </footer>
        </section>
      </>}
    </>}
    {modal==='review'&&<EntryDialog {...modalProps} title="开单自动审核" description={'请核对生产单号和三张单据。确认后'+(previous?'保留原单号并生成新版本。':'按填写的生产单号归档。')}>
      <div className="soe-facts">{[order.po,order.customer,order.orderType,report.resolved.length+' 条明细','订单数量 '+report.totalQuantity,'US$ '+usd(report.total)].map(v=><strong key={v}>{v}</strong>)}</div>
      <ReviewChecks draft={draft} report={report} glossary={glossary}/>
      <label className="soe-field">审核人<Input value={reviewer} maxLength={256} onChange={e=>{token.current='';setReviewer(e.target.value)}}/></label>
      <DialogFooter><Button disabled={busy} variant="outline" onClick={close}>返回核对</Button>
        <Button disabled={!reviewer.trim()||busy} onClick={approve}>审核通过并完成开单</Button></DialogFooter>
    </EntryDialog>}
    {modal==='glossary'&&<CompanyGlossaryDialog close={close} onUpdate={updateGlossary}/>}
    {modal==='detail'&&<EntryDialog {...modalProps} wide title={detail?detail.row.po+' · v'+detail.row.version:'订单详情'}
      description={detail?.row.status==='void'?'此单已作废，保留历史版本供核对。':'已归档的只读版本，查看和下载不会修改订单。'}>
      {detail?<FrozenOrder data={detail} busy={busy} changeVersion={v=>openDetail(detail.row,v)} download={k=>download(detail.row,k,true)}/>:!error&&<p role="status">正在核对订单快照…</p>}
    </EntryDialog>}
    {modal==='status'&&action&&<EntryDialog {...modalProps} title={verb+'订单'} description={'确认'+verb+' '+action.row.po+'？原单号和历史版本将保留。'}>
      <DialogFooter><Button variant="outline" onClick={close} disabled={busy}>取消</Button>
        <Button disabled={busy} onClick={()=>status(action.row)}>确认{verb}</Button></DialogFooter>
    </EntryDialog>}
    {(modal==='reset'||modal==='replace')&&<EntryDialog {...modalProps} title={modal==='reset'?'清空当前草稿':'替换当前草稿'} description="未审核的本次编辑将丢失。已归档的历史版本不受影响。">
      <DialogFooter><Button variant="outline" onClick={close} disabled={busy}>取消</Button>
        <Button disabled={busy} onClick={()=>{if(action)loadOrder(action.row,action.type==='copy');else changeOrder(fresh())}}>
          {action?'确认替换':'确认清空'}</Button></DialogFooter>
    </EntryDialog>}
  </div>
}
