'use client'

import {useEffect,useEffectEvent,useMemo,useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {BookOpen,ClipboardCheck,Download,Eye,FileClock,ImagePlus,Languages,Plus,RotateCcw,Save,Trash2,X} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {DialogFooter} from '@/components/ui/dialog'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs'
import {clientId} from '@/lib/client-id'
import {analyze,formatUrgentNoteLine,isUrgentDelivery,newLine,newOrder,orderNoteImageLimit,orderNoteTextLimit,salesPoIssue,salesPoPrefix,transactionTypes,type Issue,type SalesDraft,type SalesLine,type SalesOrder} from '@/lib/sales-order-entry'
import type {SalesEntryApprove,SalesEntryCustomer,SalesEntryData,SalesEntryDetail,SalesEntryGlossary,SalesEntryNumber,SalesEntryRow,SalesEntryTranslations} from '@/lib/sales-order-entry-contract'
import {glossaryKey,hasChinese,hasTranslatableEnglish,pOptions,preservesCodes,validEnTranslation,validZhTranslation,zhKey} from '@/lib/sales-order-translate'
import {buildSalesOrderXlsx,type KingdeeAccount,type SheetKind} from '@/lib/sales-order-workbooks'
import {useBusinessTeamScope} from './business-team-context'
import {Empty,request} from './ui'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {OrderHeader,HeaderPicker,choices} from './sales-order-entry-header'
import {SalesOrderEntryGrid} from './sales-order-entry-grid'
import {SalesEntryImage,salesEntryImage} from './sales-order-entry-image'
import {downloads,OrderPreview,PreviewTabs,previewChecks,ReviewChecks,usd,type Dictionary,type TranslateDirection} from './sales-order-entry-preview'
import {EntryDialog,FrozenOrder,CompanyGlossaryDialog,SalesHistory,companyGlossary,saveCompanyGlossary,saveFile,type HistoryAction} from './sales-order-entry-history'
import {
  buildSavedSalesDraft,deleteSalesDraft,hasSalesDraftContent,listSalesDrafts,salesDraftLimit,salesDraftScopeKey,
  saveSalesDraft,saveSalesDraftSyncFallback,type SavedSalesDraft
} from './sales-order-entry-drafts'

const blank=():SalesDraft=>({order:newOrder(),lines:Array.from({length:8},newLine),pColumns:[],layoutReady:false,zhOverrides:{}})
type LocalOrder={draft:SalesDraft;customerId:string;dirty:boolean;draftId?:string;fixedPoYear?:string;previous?:SalesEntryRow;approved?:SalesEntryDetail;source?:SalesEntryRow}
const fresh=():LocalOrder=>({draft:blank(),customerId:'',dirty:false})
const detailsPath=(r:SalesEntryRow,v=r.version)=>'sales-entry-detail?'+new URLSearchParams({id:r.id,version:String(v)})
type Modal='review'|'detail'|'glossary'|'status'|'reset'|'replace'|'draft-preview'
type Props={userId?:string;userName:string;refreshId:number;onDirtyChange:(dirty:boolean)=>void}
function formatDraftTime(iso:string){
  const date=new Date(iso)
  if(!Number.isFinite(date.getTime()))return ''
  return date.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
}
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
  if(before===next||(!Object.keys(draft.zhOverrides).length&&!Object.keys(draft.enOverrides||{}).length))return draft
  const zhOverrides=Object.fromEntries(Object.entries(draft.zhOverrides).filter(([id,zh])=>{
    const [row,code]=id.split(':')
    const source=draft.lines[Number(row)]?.pFields[code]
    if(!source)return false
    const key=glossaryKey(source)
    return before[key]===next[key]||next[key]===zh
  }))
  const enOverrides=draft.enOverrides?Object.fromEntries(Object.entries(draft.enOverrides).filter(([id,en])=>{
    const [row,code]=id.split(':')
    const source=draft.lines[Number(row)]?.pFields[code]
    if(!source)return false
    const key=glossaryKey(en)
    return !next[key]||next[key]===source.trim().replace(/\s+/g,' ')
  })):undefined
  return {...draft,zhOverrides,...enOverrides&&Object.keys(enOverrides).length?{enOverrides}:{enOverrides:undefined}}
}

function newLines(draft:SalesDraft,lines:SalesLine[]){
  const zhOverrides:Dictionary={},enOverrides:Dictionary={}
  const hasZh=Object.keys(draft.zhOverrides).length>0,hasEn=Object.keys(draft.enOverrides||{}).length>0
  if(hasZh||hasEn){
    const indices=new Map(draft.lines.map((line,i)=>[line,i]))
    lines.forEach((line,i)=>{
      const previousIndex=indices.get(line)??(lines.length===draft.lines.length?i:-1)
      const before=draft.lines[previousIndex]
      if(!before)return
      for(const code of draft.pColumns){
        const prevKey=zhKey(previousIndex,code)
        if(line.pFields[code]!==before.pFields[code])continue
        const zhValue=draft.zhOverrides[prevKey]
        if(zhValue)zhOverrides[zhKey(i,code)]=zhValue
        const enValue=draft.enOverrides?.[prevKey]
        if(enValue)enOverrides[zhKey(i,code)]=enValue
      }
    })
  }
  const nextColumns=new Set(draft.pColumns)
  for(const line of lines){
    if(line.lensType==='optical') nextColumns.add('P38')
    else if(line.lensType==='sun') nextColumns.add('P39')
  }
  const pColumns=nextColumns.size===draft.pColumns.length
    ?draft.pColumns
    :pOptions.filter(p=>nextColumns.has(p.code)).map(p=>p.code)
  return {lines,pColumns,zhOverrides,...Object.keys(enOverrides).length?{enOverrides}:{enOverrides:undefined}}
}

export function SalesOrderEntryPanel({userId,userName,refreshId,onDirtyChange}:Props){
  const scope=useBusinessTeamScope()
  const [data,setData]=useState<SalesEntryData>()
  const [current,setCurrent]=useState(fresh),[serial,setSerial]=useState(0)
  const [history,setHistory]=useState(false),[kind,setKind]=useState<SheetKind>('pmc')
  const [modal,setModal]=useState<Modal>(),[detail,setDetail]=useState<SalesEntryDetail>()
  const [savedDrafts,setSavedDrafts]=useState<SavedSalesDraft[]>([]),[previewDraft,setPreviewDraft]=useState<SavedSalesDraft>()
  const [action,setAction]=useState<{row:SalesEntryRow;type:HistoryAction}>()
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('')
  const [issue,setIssue]=useState<Issue>(),[reviewer,setReviewer]=useState(userName)
  const [choosing,setChoosing]=useState<string[]>(),[retry,setRetry]=useState(0)
  const root=useRef<HTMLDivElement>(null),editor=useRef<HTMLElement>(null),token=useRef(''),pending=useRef<AbortController|null>(null)
  const read=useRef<AbortController|null>(null)
  const {draft:entered,approved,customerId,previous,source,dirty}=current
  const teamId=data?.teamId||data?.customers.find(c=>c.id===customerId)?.teamId||''
  const draftScopeKey=data&&userId?salesDraftScopeKey(userId,data.teamId||scope?.teamId||''):''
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
  const checks=useMemo(()=>glossary&&ready&&(kind==='pmc'||kind==='customer')?previewChecks(report,draft,glossary):undefined,[draft,report,glossary,ready,kind])
  const unknown=kind==='pmc'?(checks?.missingZh||[]):kind==='customer'?(checks?.missingEn||[]):[]
  const previewLayout=useMemo(()=>[serial,kind,report.pColumns.join(),report.resolved.some(l=>l.image),report.resolved.some(l=>l.remark.trim())].join('-'),[serial,kind,report])
  function close(){
    setDetail(undefined);setPreviewDraft(undefined);setModal(undefined);setError('');setAction(undefined)
  }
  function changeOrder(next:LocalOrder){
    close();setCurrent(next);setKind('pmc');setIssue(undefined);setChoosing(undefined);setHistory(false)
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
  const exitSnapshot=useRef<{
    scopeKey:string;teamId:string;customerName:string;current:LocalOrder;draft:SalesDraft;choosing?:string[];hasChanges:boolean;busy:boolean
  }|null>(null)
  exitSnapshot.current={
    scopeKey:draftScopeKey,teamId,customerName:data?.customers.find(c=>c.id===customerId)?.customer||'',
    current,draft,choosing,hasChanges,busy
  }
  useEffect(()=>{
    if(!draftScopeKey){setSavedDrafts([]);return}
    let cancelled=false
    void listSalesDrafts(draftScopeKey).then(items=>{if(!cancelled)setSavedDrafts(items)})
    return ()=>{cancelled=true}
  },[draftScopeKey])
  useEffect(()=>{
    function autoSaveOnExit(){
      const snap=exitSnapshot.current
      if(!snap||!snap.scopeKey||snap.busy||!snap.hasChanges||snap.current.approved)return
      if(!hasSalesDraftContent(snap.draft,snap.current.customerId,snap.choosing))return
      const item=buildSavedSalesDraft({
        id:snap.current.draftId||clientId(),scopeKey:snap.scopeKey,teamId:snap.teamId,
        customerId:snap.current.customerId,customerName:snap.customerName,fixedPoYear:snap.current.fixedPoYear,
        choosing:snap.choosing,previous:snap.current.previous,source:snap.current.source,draft:snap.draft,reason:'auto'
      })
      saveSalesDraftSyncFallback(item)
      void saveSalesDraft(item)
    }
    window.addEventListener('pagehide',autoSaveOnExit)
    return ()=>{
      window.removeEventListener('pagehide',autoSaveOnExit)
      autoSaveOnExit()
    }
  },[draftScopeKey])
  useEffect(()=>()=>{pending.current?.abort();onDirtyChange(false)},[onDirtyChange])
  useEffect(()=>{
    onDirtyChange(busy)
    if(!busy)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[busy,onDirtyChange])
  const refreshData=useEffectEvent((next:SalesEntryData)=>{
    updateGlossary(next)
    setData(d=>d&&d.glossaryVersion>next.glossaryVersion?{...next,glossary:d.glossary,glossaryVersion:d.glossaryVersion}:next)
    if(detail&&!next.orders.some(row=>row.id===detail.row.id)){
      close();setError('订单授权已变更。')
    }
    if(customerId&&!next.customers.some(c=>c.id===customerId&&c.teamId===teamId)){
      changeOrder(fresh());setError('客户授权已变更，请重新选择。')
    }
    if(previewDraft&&previewDraft.customerId&&!next.customers.some(c=>c.id===previewDraft.customerId)){
      close();setError('草稿对应客户的授权已变更。')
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
  const authorizedCustomerIds=new Set(db.customers.map(c=>c.id))
  const visibleDrafts=savedDrafts.filter(item=>
    (!item.customerId||authorizedCustomerIds.has(item.customerId))&&
    (!item.teamId||!db.teamId||item.teamId===db.teamId)
  )
  function updateRow(row:SalesEntryRow){
    setData(d=>d&&{...d,orders:[row,...d.orders.filter(o=>o.id!==row.id)]})
  }
  async function persistCurrentDraft(reason:'manual'|'auto',showNotice=true):Promise<boolean>{
    if(!draftScopeKey||!hasSalesDraftContent(draft,customerId,choosing))return false
    const id=current.draftId||clientId()
    const snapshotDraft=draft
    const item=buildSavedSalesDraft({
      id,scopeKey:draftScopeKey,teamId,customerId,
      customerName:db.customers.find(c=>c.id===customerId)?.customer||'',
      fixedPoYear:current.fixedPoYear,choosing,previous,source,draft:snapshotDraft,reason
    })
    const result=await saveSalesDraft(item)
    if(!result.ok){
      setError(result.error||'草稿保存失败，已保留当前表单内容。')
      return false
    }
    setSavedDrafts(result.items)
    if(reason==='manual'){
      if(exitSnapshot.current?.draft===snapshotDraft){
        changeOrder(fresh())
        if(showNotice){
          setNote(result.replaced?'草稿已暂存并清空当前表单（超过 '+salesDraftLimit+' 份上限，已替换最早一份草稿）。':'草稿已暂存并清空当前表单，可直接开下一张或从草稿箱继续编辑。')
        }
      }
    }else{
      setCurrent(c=>c.draftId===id?c:{...c,draftId:id})
      if(showNotice){
        setNote(result.replaced?'草稿已保存（超过 '+salesDraftLimit+' 份上限，已替换最早一份草稿）。':'草稿已保存，可在页面顶部随时预览或继续编辑。')
      }
    }
    return true
  }
  function saveManualDraft(){
    if(busy||!hasChanges||!hasSalesDraftContent(draft,customerId,choosing))return
    void run(async ()=>{await persistCurrentDraft('manual',true)})
  }
  function openDraftPreview(item:SavedSalesDraft){
    if(item.customerId&&!authorizedCustomerIds.has(item.customerId)){
      setError('该草稿对应的客户已不在当前授权范围内，无法预览。')
      return
    }
    setPreviewDraft(item);setModal('draft-preview')
  }
  function resumeDraft(item:SavedSalesDraft){
    if(busy)return
    if(item.customerId&&!authorizedCustomerIds.has(item.customerId)){
      setError('该草稿对应的客户已不在当前授权范围内，无法继续编辑。')
      return
    }
    if(item.previous){
      const latestRow=db.orders.find(o=>o.id===item.previous!.id)
      if(!latestRow||latestRow.status==='void'||latestRow.version!==item.previous.version||latestRow.revision!==item.previous.revision){
        setError('该修订草稿对应的原订单状态或版本已变化，请从历史订单重新核对。')
        return
      }
    }
    void run(async ()=>{
      if(hasChanges&&!approved&&current.draftId!==item.id&&hasSalesDraftContent(draft,customerId,choosing)){
        const saved=await persistCurrentDraft('auto',false)
        if(!saved)return
      }
      changeOrder({
        draft:item.draft,customerId:item.customerId,dirty:true,draftId:item.id,
        fixedPoYear:item.fixedPoYear,previous:item.previous,source:item.source
      })
      if(item.choosing)setChoosing(item.choosing)
      setNote('已恢复草稿，可继续编辑。')
    })
  }
  function removeDraft(id:string){
    if(!draftScopeKey||busy)return
    void run(async ()=>{
      const items=await deleteSalesDraft(draftScopeKey,id)
      setSavedDrafts(items)
      if(current.draftId===id)setCurrent(c=>({...c,draftId:undefined}))
      if(previewDraft?.id===id)close()
    })
  }
  function selectCustomer(c:SalesEntryCustomer){
    if(c.id===customerId)return
    edit({order:{...order,customer:c.customerCode,salesperson:c.salesName,po:''}},{customerId:c.id,fixedPoYear:undefined})
  }
  function syncUrgentNote(currentNote:SalesDraft['note'],urgent:boolean,deliveryDate:string):SalesDraft['note'] {
    const autoPattern=/^(?:加急订单，要求出货日期：\d{4}-\d{2}-\d{2}|加急订单（请补充要求出货日期）|加急订单（\d{4}-\d{2}-\d{2}）)$/
    const existing=currentNote?.text??'',images=currentNote?.images??[]
    const lines=existing.split(/\r?\n/).filter(line=>!autoPattern.test(line.trim()))
    if(urgent) lines.push(formatUrgentNoteLine(deliveryDate))
    const text=lines.join('\n').trim()
    return text||images.length?{text,images}:undefined
  }
  function changeHeader(values:Partial<SalesOrder>){
    const next={...order,...values},nextYear=next.billDate.slice(0,4)
    const wasUrgent=!!order.urgent||isUrgentDelivery(order.deliveryDate)
    const nowUrgent=!!next.urgent||isUrgentDelivery(next.deliveryDate)
    const shouldSyncNote=wasUrgent!==nowUrgent||(nowUrgent&&values.deliveryDate!==undefined)
    const notePatch=shouldSyncNote?{note:syncUrgentNote(draft.note,nowUrgent,next.deliveryDate)}:{}
    if(values.po!==undefined)return edit({order:next,...notePatch},{fixedPoYear:year})
    // 逐键重输日期时，等年份完整后再决定是否撤销手填号。
    if(!previous&&values.billDate!==undefined&&nextYear!==(current.fixedPoYear??year)&&salesPoPrefix(nextYear,next.customer))
      return edit({order:{...next,po:''},...notePatch},{fixedPoYear:undefined})
    edit({order:next,...notePatch})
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
  function manual(key:string,source:string,value:string,direction:TranslateDirection){
    if(direction==='zh-to-en'){
      if(!hasChinese(source)||!validEnTranslation(source,value)){
        setSerial(n=>n+1);setError('英文译文须为不含中文的英文，且必须保留原文的料号和编码。');return
      }
      edit({enOverrides:{...draft.enOverrides,[key]:value}})
      void run(async signal=>{
        await saveGlossary({...db.glossary,[glossaryKey(value)]:source.trim().replace(/\s+/g,' ')},signal)
        setNote('英文译文已记入全公司共享词库。')
      })
      return
    }
    if(!hasTranslatableEnglish(source)||!validZhTranslation(source,value)){
      setSerial(n=>n+1);setError('中文译文须为不含未译英文的中文，且必须保留原文的料号和编码。');return
    }
    edit({zhOverrides:{...draft.zhOverrides,[key]:value}})
    void run(async signal=>{
      await saveGlossary({...db.glossary,[glossaryKey(source)]:value},signal)
      setNote('中文译文已记入全公司共享词库。')
    })
  }
  function translateMissing(direction:TranslateDirection){
    void run(async signal=>{
      const texts=[...new Set(unknown.map(item=>item.text))],added:Dictionary={}
      for(let i=0;i<texts.length;){
        const batch:string[]=[]
        let length=0
        while(i<texts.length&&batch.length<50&&length+texts[i].length<=12000){
          length+=texts[i].length;batch.push(texts[i++])
        }
        if(!batch.length)throw new Error('单条工艺内容过长，请先缩短后再翻译。')
        const result:SalesEntryTranslations=await request('sales-entry-translate',{texts:batch,direction},{signal})
        for(const [source,translated] of Object.entries(result.translations)){
          if(direction==='zh-to-en') added[glossaryKey(translated)]=source.trim().replace(/\s+/g,' ')
          else added[glossaryKey(source)]=translated
        }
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
      if(current.draftId&&draftScopeKey){
        const items=await deleteSalesDraft(draftScopeKey,current.draftId)
        setSavedDrafts(items)
      }
      setCurrent({draft:snapshot.draft,approved:snapshot,customerId,previous:snapshot.row,dirty:false})
      close();token.current=''
    })
  }
  function download(r:SalesEntryRow,k:SheetKind,historical=false,account:KingdeeAccount='doon'){
    void run(async signal=>{
      const value:SalesEntryDetail=await request(detailsPath(r),undefined,{signal})
      if(signal.aborted)return
      if(!historical&&(value.row.status==='void'||value.row.revision!==r.revision))throw new Error('订单已变化，请从历史订单核对最新版本。')
      const result=buildSalesOrderXlsx(value.draft,k,value.glossary,value.row.reviewer,account)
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
      const order=copy?{...original,po:'',billDate:newOrder().billDate,customerPo:'',reviewedAt:undefined,deliveryDate:'',urgent:false,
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
        {!history&&!approved&&draftScopeKey&&<Button variant="outline" disabled={busy||!hasChanges||!hasSalesDraftContent(draft,customerId,choosing)}
          onClick={saveManualDraft}><Save/>暂存草稿</Button>}
        {!history&&<Button variant="outline" disabled={busy||(!hasChanges&&!approved)} onClick={()=>{
          if(hasChanges)setModal('reset')
          else changeOrder(fresh())
        }}>{approved?<><Plus/>继续开单</>:<><RotateCcw/>清空当前草稿</>}</Button>}
      </div>
    </div>
    {!modal&&error&&<div className="soe-warning" role="alert">{error} <button onClick={()=>setError('')}>关闭</button></div>}
    {!modal&&note&&!ready&&<div className="soe-draft-toast" role="status">{note} <button type="button" onClick={()=>setNote('')}>关闭</button></div>}
    {!history&&visibleDrafts.length>0&&<section className="soe-section soe-drafts" aria-label="草稿箱">
      <header>
        <h3><FileClock size={16}/> 草稿箱 <em>{visibleDrafts.length} / {salesDraftLimit}</em></h3>
        <span>离开页面会自动暂存未审核草稿，最多保留 {salesDraftLimit} 份；点击可预览或继续修改。</span>
      </header>
      <div className="soe-draft-list">
        {visibleDrafts.map(item=>{
          const editing=current.draftId===item.id&&!approved
          return <article key={item.id} className="soe-draft-card" data-active={editing||undefined}>
            <div className="soe-draft-head">
              <strong>{item.summary.customer}</strong>
              <span className="soe-draft-tags">
                {editing&&<em className="soe-draft-editing">编辑中</em>}
                {item.previous&&<em>修订</em>}
                {item.source&&<em>翻单</em>}
                {item.choosing&&<em>调整表头</em>}
                {!editing&&item.reason==='auto'&&<small>自动暂存</small>}
                <small>{formatDraftTime(item.savedAt)}</small>
              </span>
            </div>
            <div className="soe-draft-meta">
              <span>{item.summary.po||'未填生产单号'}</span>
              <span>{item.summary.orderType||'未选类别'}</span>
              <span>{item.summary.lineCount} 行 · {item.summary.totalQuantity} 件 · US$ {usd(item.summary.total)}</span>
            </div>
            <div className="soe-draft-actions">
              <Button type="button" size="xs" variant={editing?'secondary':'default'} disabled={busy||editing}
                onClick={()=>resumeDraft(item)}>{editing?'当前编辑中':'继续编辑'}</Button>
              <Button type="button" size="xs" variant="outline" disabled={busy}
                onClick={()=>openDraftPreview(item)}><Eye/>预览</Button>
              <Button type="button" size="xs" variant="ghost" disabled={busy} aria-label={'删除草稿 '+item.summary.customer}
                onClick={()=>removeDraft(item.id)}><Trash2/>删除</Button>
            </div>
          </article>
        })}
      </div>
    </section>}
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
          <header><h3>订单明细表 <em>已填 {report.resolved.length} 行 / 共 {draft.lines.length} 行</em></h3>{teamName&&<small>{teamName}</small>}</header>
          <SalesOrderEntryGrid key={serial} draft={draft}
            onChange={(lines,overrides)=>edit(overrides?{lines,zhOverrides:overrides.zhOverrides,...overrides.enOverrides?{enOverrides:overrides.enOverrides}:{enOverrides:undefined}}:newLines(draft,lines))}
            summary={report} issue={issue} disabled={busy}/>
        </section>
        <OrderNoteEditor key={serial} value={draft.note} edit={edit} busy={busy} run={run}/>
        <section className="soe-section">
          <header><h3>单据预览与导出 <em>{approved?'已审核':'一键审核后可下载'}</em></h3><span>一次录入（中文或英文均可），双向互译生成 PMC 中文生产单、客户英文确认单与金蝶模板。</span><div className="soe-actions"><PreviewTabs kind={kind} setKind={setKind}/></div></header>
          {(kind==='pmc'||kind==='customer')&&<div className="soe-tip">
            <span>点击工艺格可修改{kind==='pmc'?'中文':'英文'}译文，修改后将写入全公司共享词库。{unknown.length?'还有 '+unknown.length+' 处标黄'+(kind==='pmc'?'英文':'中文')+'待核对。':''}
              {!db.aiAvailable&&'当前环境未启用 AI 补翻。'}</span>
            <Button variant="outline" size="sm" disabled={busy||!unknown.length||!db.aiAvailable}
              onClick={()=>translateMissing(kind==='pmc'?'en-to-zh':'zh-to-en')}><Languages/>AI 重翻本单</Button>
          </div>}
          {kind==='kingdee'&&<div className="soe-tip"><span>金蝶双账套同步预览（当前仅做本地预览，不直连金蝶）· 上表度昂账套（人民币 / 生产数量），下表魔你账套（美金 / 实际订单数量）</span>
            <div className="soe-actions">业务类型<SalesEntryPicker aria-label="业务类型" options={choices(transactionTypes)}
              disabled={busy} value={order.transactionType||'赊销'} onChange={transactionType=>edit({order:{...order,transactionType}})}/></div>
          </div>}
          <OrderPreview key={previewLayout} kind={kind} report={report} draft={draft} glossary={glossary} onEdit={manual} row={approved?.row}/>
          <footer className="soe-bar">
            <span role="status">{note||(approved?'已审核并归档　'+approved.row.po+'　v'+approved.row.version:busy?'正在处理…':'审核通过后将归档订单，并开放单据下载。')}</span>
            {approved&&kind==='kingdee'?<div className="soe-actions">
              <Button disabled={busy} onClick={()=>download(approved.row,'kingdee',false,'doon')}><Download/>下载度昂账套金蝶模板（.xlsx）</Button>
              <Button variant="outline" disabled={busy} onClick={()=>download(approved.row,'kingdee',false,'moni')}><Download/>下载魔你账套金蝶模板（.xlsx）</Button>
            </div>:<Button disabled={busy} onClick={()=>approved?download(approved.row,kind):review()}>
              {approved?<><Download/>{downloads[kind]}</>:<><ClipboardCheck/>一键审核</>}
            </Button>}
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
    {modal==='draft-preview'&&previewDraft&&(()=>{
      const previewReport=analyze(previewDraft.draft)
      return <EntryDialog {...modalProps} wide title={'草稿预览 · '+previewDraft.summary.customer+(previewDraft.summary.po?' · '+previewDraft.summary.po:'')}
        description={'暂存于 '+formatDraftTime(previewDraft.savedAt)+'（只读预览，点击「继续编辑」可恢复修改）。'}>
        <div className="soe-facts">
          <span>客户 <strong>{previewDraft.summary.customer}</strong></span>
          <span>生产单号 <strong>{previewDraft.summary.po||'未填'}</strong></span>
          <span>订单类别 <strong>{previewDraft.summary.orderType||'未选'}</strong></span>
          <span>单据日期 <strong>{previewDraft.draft.order.billDate||'—'}</strong></span>
          <span>已填明细 <strong>{previewReport.resolved.length} 行</strong></span>
          <span>总数量 <strong>{previewReport.totalQuantity}</strong></span>
          <span>总金额 <strong>US$ {usd(previewReport.total)}</strong></span>
        </div>
        {previewDraft.draft.pColumns.length>0&&<div className="soe-draft-preview-cols">
          <span>已选工艺列：</span>
          {previewDraft.draft.pColumns.map(code=><em key={code}>{code}</em>)}
        </div>}
        {previewReport.resolved.length>0?<div className="soe-draft-preview-table">
          <table>
            <thead><tr><th>#</th><th>图纸号</th><th>客款号</th><th>基材</th><th>度昂色号</th><th>数量</th><th>单价(USD)</th><th>交期</th></tr></thead>
            <tbody>
              {previewReport.resolved.slice(0,20).map(item=><tr key={item.item}>
                <td>{item.item}</td><td>{item.drawing||'—'}</td><td>{item.model||'—'}</td><td>{item.material||'—'}</td>
                <td>{item.color||'—'}</td><td>{item.quantity??'—'}</td><td>{item.sourcePrice??'—'}</td><td>{item.requestedDelivery||'—'}</td>
              </tr>)}
            </tbody>
          </table>
          {previewReport.resolved.length>20&&<p className="soe-hint">仅展示前 20 行，共 {previewReport.resolved.length} 行明细。</p>}
        </div>:<p className="soe-hint">当前草稿尚未填写商品明细，仅保存了抬头或表头配置。</p>}
        {previewDraft.draft.note?.text&&<p className="soe-draft-preview-note"><strong>整单备注：</strong>{previewDraft.draft.note.text}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={close}>关闭</Button>
          <Button disabled={busy||current.draftId===previewDraft.id&&!approved} onClick={()=>{const item=previewDraft;close();resumeDraft(item)}}>
            {current.draftId===previewDraft.id&&!approved?'当前正在编辑':'继续编辑此草稿'}
          </Button>
        </DialogFooter>
      </EntryDialog>
    })()}
  </div>
}
