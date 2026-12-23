'use client'

import {useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {BookOpen,ClipboardCheck,Download,Eye,FileClock,ImagePlus,Languages,Plus,RotateCcw,Save,Trash2,X} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {DialogFooter} from '@/components/ui/dialog'
import {Badge} from '@/components/ui/badge'
import {Card} from '@/components/ui/card'
import {Table,TableBody,TableRow,TableHeader,TableHead,TableCell} from '@/components/ui/table'
import {useDirtyChange} from './use-dirty-change'
import {Textarea} from '@/components/ui/textarea'
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs'
import {clientId} from '@/lib/client-id'
import {analyze,isUrgentDelivery,manualCustomerId,newLine,newOrder,orderNoteImageLimit,orderNoteTextLimit,salesEntryCustomer,salesPoIssue,salesPoPrefix,syncUrgentNote,transactionTypes,type Issue,type SalesDraft,type SalesOrder} from '@/lib/sales-order-entry'
import type {SalesEntryApprove,SalesEntryCustomer,SalesEntryData,SalesEntryDetail,SalesEntryDraftDetail,SalesEntryDraftSummary,SalesEntryGlossary,SalesEntryNumber,SalesEntryRow,SalesEntryTranslations} from '@/lib/sales-order-entry-contract'
import {glossaryKey,hasChinese,preservesCodes,validEnTranslation,validZhTranslation} from '@/lib/sales-order-translate'
import {buildSalesOrderXlsx,type KingdeeAccount,type SheetKind} from '@/lib/sales-order-workbooks'
import {useBusinessTeamScope} from './business-team-context'
import {dateTime,Empty,Input,request} from './ui'
import {confirmAction} from './ui-feedback'
import {SalesEntryPicker} from './sales-order-entry-picker'
import {OrderHeader,HeaderPicker,choices} from './sales-order-entry-header'
import {SalesOrderEntryGrid} from './sales-order-entry-grid'
import {changeSalesLines,translationSources} from './sales-order-entry-lines'
import {SalesEntryImage,salesEntryImage,saveFile} from './sales-order-entry-image'
import {downloads,ledgerNames,OrderPreview,PreviewTabs,previewChecks,ReviewChecks,usd,type Dictionary,type TranslateDirection} from './sales-order-entry-preview'
import {EntryDialog,SalesFacts,FrozenOrder,CompanyGlossaryDialog,SalesHistory,companyGlossary,saveCompanyGlossary,type HistoryAction} from './sales-order-entry-history'
import {draftVersion,hasSalesDraftContent,salesDrafts,salesDraftLimit,saveOnExit,type DraftOrder,type SavedSalesDraft,type SalesDraftLink} from './sales-order-entry-drafts'
import {draftPath,SyncedSalesDrafts,useSalesDraftLive,useSalesDraftSync} from './sales-order-entry-sync'
import {SalesEntryLive} from './sales-order-entry-live'
import {useSalesEntryPage} from './sales-order-entry-page'
import {localSyncTarget,usePersonalDraftSync} from './sales-order-entry-personal-sync'

type LocalOrder=DraftOrder & {
  dirty:boolean;saved?:SavedSalesDraft;approved?:SalesEntryDetail
  initial?:SalesDraftLink;initialChoosing?:string[]
}
function canOpenDraft(data:SalesEntryData,item:DraftOrder,teamId:string) {
  if(teamId&&data.teamId&&teamId!==data.teamId)return false
  if(item.customerId&&salesEntryCustomer(data,item.customerId)?.teamId!==teamId){
    if(item.customerId!==manualCustomerId(teamId,item.draft.order.customer)||!data.teams.some(t=>t.id===teamId))return false
  }
  const linked=item.previous||item.source
  return !linked||data.orders.some(row=>row.id===linked.id&&row.teamId===teamId&&row.customerId===item.customerId)
}
const fresh=():LocalOrder=>({
  customerId:'',dirty:false,draft:{order:newOrder(),lines:Array.from({length:8},newLine),pColumns:[],layoutReady:false,zhOverrides:{}}
})
const detailsPath=(r:SalesEntryRow,v=r.version)=>'sales-entry-detail?'+new URLSearchParams({id:r.id,version:String(v)})
type Modal='review'|'detail'|'glossary'|'draft-preview'
type Props={userId?:string;userName:string;refreshId:number;onDirtyChange:(dirty:boolean)=>void}
type DraftPatch=Partial<SalesDraft>|((draft:SalesDraft)=>Partial<SalesDraft>)
type EntryWork=(signal:AbortSignal)=>Promise<void>

function OrderNoteEditor({value,edit,busy,run}:{
  value:SalesDraft['note'];edit:(patch:DraftPatch)=>void;busy:boolean;run:(work:EntryWork)=>Promise<void>
}){
  const upload=useRef<HTMLInputElement>(null)
  const [reading,setReading]=useState(false)
  const {text='',images=[]}=value??{}
  function change(text:string,images:string[]){
    edit({note:text||images.length?{text,images}:undefined})
  }
  function insert(files:File[]){
    if(!files.length)return
    void run(async signal=>{
      if(images.length+files.length>orderNoteImageLimit)throw new Error('整单备注最多可放 '+orderNoteImageLimit+' 张图片，本次未添加。')
      setReading(true)
      try{
        const added:string[]=[]
        for(const file of files){
          added.push(await salesEntryImage(file))
          if(signal.aborted||!upload.current)return
        }
        edit(({note})=>({note:{text:note?.text??'',images:[...note?.images??[],...added]}}))
      }finally{setReading(false)}
    })
  }
  return <Card className="soe-section gap-0 border-border py-0" onPaste={e=>{
    const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'))
    if(files.length){e.preventDefault();insert(files)}
  }}>
    <header><h3>整单备注 <Badge variant="secondary">选填</Badge></h3><span>文字和图片会原样显示在客户确认单和 PMC 生产单末尾，客户可见。</span>
      <div className="row-actions min-w-0"><small>{text.length} / {orderNoteTextLimit} 字</small>
        <input hidden multiple type="file" ref={upload} aria-label="选择整单备注图片" accept="image/png,image/jpeg,image/webp"
          onChange={e=>{insert(Array.from(e.target.files??[]));e.target.value=''}}/>
        <Button type="button" size="sm" variant="outline" disabled={busy||images.length>=orderNoteImageLimit}
          onClick={()=>upload.current?.click()}><ImagePlus/>{reading?'处理图片中…':'上传图片'} {images.length} / {orderNoteImageLimit}</Button>
      </div>
    </header>
    <div className="soe-note-body grid min-w-0 grid-cols-1 gap-2.5 px-4.5 py-3.5">
      <Textarea aria-label="整单备注" rows={2} maxLength={orderNoteTextLimit} disabled={busy&&!reading} value={text}
        placeholder="填写整单说明，或在此粘贴图片（Ctrl + V）" onChange={e=>change(e.target.value,images)}/>
      {!!images.length&&<div className="row-actions min-w-0">{images.map((src,i)=><div className="soe-image-slot row-actions min-w-0 rounded-md border border-border p-1" key={i}>
        <SalesEntryImage src={src} row={i} note/>
        <Button type="button" size="icon-xs" variant="ghost" title="移除图片" aria-label={'移除整单备注图 '+(i+1)}
          disabled={busy} onClick={()=>change(text,images.filter((_,j)=>i!==j))}><X/></Button>
      </div>)}</div>}
    </div>
  </Card>
}

function syncOverrides(draft:SalesDraft,before:Dictionary,next:Dictionary){
  if(before===next)return draft
  function retain(values:Dictionary={},english=false){
    return Object.fromEntries(Object.entries(values).filter(([id,value])=>{
      const [row,code]=id.split(':'),line=draft.lines[Number(row)]
      const source=line&&translationSources(line,draft.pColumns)[code]
      if(!source)return false
      const key=glossaryKey(english?value:source)
      return before[key]===next[key]||(english?!next[key]||next[key]===source.trim().replace(/\s+/g,' '):next[key]===value)
    }))
  }
  const en=retain(draft.enOverrides,true)
  return {...draft,zhOverrides:retain(draft.zhOverrides),enOverrides:Object.keys(en).length?en:undefined}
}

function translatedPair(source:string,value:string,direction:TranslateDirection):[string,string]{
  return direction==='zh-to-en'?[glossaryKey(value),source.trim().replace(/\s+/g,' ')]:[glossaryKey(source),value]
}

export function SalesOrderEntryPanel({userId,userName,refreshId,onDirtyChange}:Props){
  const scope=useBusinessTeamScope()
  const [data,setData]=useState<SalesEntryData>()
  const [current,setCurrent]=useState(fresh),[serial,setSerial]=useState(0)
  const [view,setView]=useState('new'),[kind,setKind]=useState<SheetKind>('pmc')
  const listing=view!=='new',trash=view==='trash'
  const [activeOrders,voidOrders]=useMemo(()=>[
    data?.orders.filter(row=>row.status==='approved')??[],data?.orders.filter(row=>row.status==='void')??[]
  ],[data?.orders])
  const [modal,setModal]=useState<Modal>(),[detail,setDetail]=useState<SalesEntryDetail>()
  const [savedDrafts,setSavedDrafts]=useState<SavedSalesDraft[]>([]),[previewDraft,setPreviewDraft]=useState<SavedSalesDraft>()
  const [shareTerm,setShareTerm]=useState(false)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('')
  const [issue,setIssue]=useState<Issue>(),[reviewer,setReviewer]=useState(userName)
  const [choosing,setChoosing]=useState<string[]>(),[retry,setRetry]=useState(0)
  const root=useRef<HTMLDivElement>(null),editor=useRef<HTMLDivElement>(null),token=useRef(''),pending=useRef<AbortController|null>(null)
  const read=useRef<AbortController|null>(null)
  const editCell=useRef<(row:number,field:string,value:string)=>void>(null)
  const {draft:entered,approved,customerId,previous,source,dirty,saved,fixedPoYear}=current
  const restoring=previous?.status==='void'
  const mode=restoring?'restore':previous?'revise':source?'copy':'new'
  const customer=data&&salesEntryCustomer(data,customerId)
  const needsCustomer=!!customerId&&(!customer||customer.customerCode!==entered.order.customer)
  const teamId=data?.teamId||customer?.teamId||saved?.teamId||''
  const draftScopeKey=data&&userId?.trim()?userId.trim()+'::'+((data.teamId||scope?.teamId)?.trim()||'default'):''
  const year=entered.order.billDate.slice(0,4),orderType=entered.order.orderType
  const prefix=salesPoPrefix(year,entered.order.customer,orderType)
  const suggest=!!(teamId&&customer&&!needsCustomer&&prefix&&mode!=='revise'&&fixedPoYear===undefined)
  const number=useQuery<SalesEntryNumber>({
    queryKey:['sales-entry-number',teamId,customerId,year,orderType,activeOrders.length,serial,refreshId],
    enabled:suggest,gcTime:0,
    queryFn:async({signal})=>{
      try{return await request('sales-entry-number?'+new URLSearchParams({teamId,customerId,year,orderType}),undefined,{signal})}
      catch(e){
        const status=(e as {status?:number}).status
        if(!signal.aborted&&(status===401||status===403))fail(e)
        throw e
      }
    }
  })
  const numberError=number.error as (Error&{status?:number})|null
  const customerConflict=needsCustomer
    ?mode==='new'?'原客户编号已变更或未建档，请重新选择客户。':'原客户编号已变更，请重新开单。'
    :numberError?.status===409?numberError.message:''
  const po=suggest?String(number.data?.po??prefix):entered.order.po
  const draft=useMemo(()=>entered.order.po===po?entered:{...entered,order:{...entered.order,po}},[entered,po])
  const {order}=draft
  const report=useMemo(()=>analyze(draft),[draft])
  const glossary=approved?.glossary??data?.glossary
  const teamName=data?.teams.find(t=>t.id===teamId)?.name
  const ready=draft.layoutReady&&!choosing
  const hasChanges=dirty||choosing!==current.initialChoosing
  const canSaveDraft=hasSalesDraftContent(draft,customerId,choosing)
  const checks=useMemo(()=>glossary&&ready&&(kind==='pmc'||kind==='customer')?previewChecks(report,draft,glossary):undefined,[draft,report,glossary,ready,kind])
  const unknown=kind==='pmc'?(checks?.missingZh||[]):kind==='customer'?(checks?.missingEn||[]):[]
  const previewLayout=useMemo(()=>[serial,kind,report.pColumns.join(),report.resolved.some(l=>l.image),report.resolved.some(l=>l.remark.trim())].join('-'),[serial,kind,report])
  function close(){
    setDetail(undefined);setPreviewDraft(undefined);setModal(undefined);setError('')
  }
  function changeOrder(next:LocalOrder,live=false){
    close();setCurrent(next);setIssue(undefined);setChoosing(undefined);setView('new');setShareTerm(false)
    setNote('');setSerial(n=>n+1);token.current=''
    if(!live){
      setKind('pmc')
      requestAnimationFrame(()=>root.current?.scrollIntoView({block:'start'}))
    }
  }
  function edit(patch:DraftPatch,changes:Partial<Pick<LocalOrder,'customerId'|'fixedPoYear'>>={}){
    setIssue(undefined);setNote('');setError('');token.current=''
    setCurrent(c=>{
      const updates=typeof patch==='function'?patch(c.draft):patch
      const edited={...c.draft,...updates,order:{...(updates.order||c.draft.order),reviewedAt:undefined}}
      return {...c,...changes,initial:changes.customerId?undefined:c.initial,dirty:true,approved:undefined,draft:edited}
    })
  }
  function updateGlossary({glossary,glossaryVersion}:SalesEntryGlossary){
    if(!data||glossaryVersion<=data.glossaryVersion)return
    setData(d=>d&&glossaryVersion>d.glossaryVersion?{...d,glossary,glossaryVersion}:d)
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
  const failRead=useEffectEvent(fail)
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
  const ownerId=data?.draftPageOwnerId
  const sameScope=(!ownerId||ownerId===userId)&&(!scope?.teamId||scope.teamId===data?.teamId)
  const syncScope=data?.draftSync&&sameScope?draftScopeKey:''
  const pageScope=data?.draftPage&&ownerId?syncScope:''
  const visibleDrafts=useMemo(()=>data?savedDrafts.filter(item=>item.scopeKey===draftScopeKey&&canOpenDraft(data,item,item.teamId)):[],
    [data,draftScopeKey,savedDrafts])
  const pendingLocal=!!(saved&&!current.initial?.synced&&!saved.conflictCopy)
  const sync=useSalesDraftSync({
    scope:syncScope,serial,content:{teamId,customerId,draft,previous,source,fixedPoYear,choosing,ownerId},initial:current.initial,
    reuseImages:data?.draftImageReuse,
    enabled:!!(syncScope&&customer&&!needsCustomer&&teamId&&!approved),changed:hasChanges||pendingLocal,
    pause:busy||!!modal||suggest&&number.isPending,fail
  })
  const link=sync.link()
  const unsynced=sync.conflict||(hasChanges||pendingLocal||current.initial?.synced===false)&&!sync.synced
  const blank=!link&&!hasChanges&&!saved&&!customerId&&!previous&&!source&&!canSaveDraft
  const inbox=usePersonalDraftSync({scope:pageScope,ownerId,active:saved,items:visibleDrafts,data,sync,
    update:setSavedDrafts,fail})
  const pageState=useSalesEntryPage({
    scope:needsCustomer?'':pageScope,ownerId,root,teamId:data?.teamId,view,mode,modal,preview:kind,
    drafts:visibleDrafts,customers:data?.customers,
    current:{
      id:saved?.id??'',teamId,customerId,remoteId:link?.id,version:link?.version,draft,choosing,
      rowIds:link?.synced?link.rowIds:undefined,previousId:previous?.id,sourceId:source?.id,
      status:approved?'approved':blank?'empty':sync.conflict?'conflict':sync.error?'error':
        !sync.enabled?'local':sync.saving?'saving':sync.synced?'synced':'editing'
    }
  })
  const live=useSalesDraftLive({
    scope:data?.draftLive&&!listing&&!approved?syncScope:'',serial,sync,fail,
    canLoad:()=>{
      if(!root.current||busy||pending.current||modal||approved||listing||unsynced||sync.saving||sync.conflict)return false
      if(!blank&&!(sync.enabled&&link?.synced))return false
      // 下拉框查询、输入法组合文字和读图中的修改可能尚未传给 edit。
      return !root.current.querySelector('input:focus,textarea:focus,[contenteditable]:focus,[aria-expanded="true"][role="combobox"],[data-image-busy]')&&
        !document.querySelector('[role="dialog"][aria-modal="true"]')
    },
    load:(item,row)=>openRemote(item,row,true)
  })
  function snapshot(reason:SavedSalesDraft['reason']):SavedSalesDraft{
    const customerName=customer?.customer||''
    return {
      id:saved?.id||clientId(),version:clientId(),baseVersion:saved&&draftVersion(saved),
      scopeKey:draftScopeKey,teamId,customerId,customerName,fixedPoYear,choosing,previous,source,draft,reason,remote:sync.link(),
      savedAt:new Date().toISOString(),
      summary:{customer:order.customer.trim()||customerName||'未选客户',po:order.po.trim(),orderType:order.orderType.trim(),
        lineCount:report.resolved.length,totalQuantity:report.totalQuantity,total:report.total}
    }
  }
  const shouldSave=hasChanges&&!approved&&canSaveDraft&&!!draftScopeKey
  const latest=useRef(draft)
  useLayoutEffect(()=>{latest.current=draft},[draft])
  const lastExit=useRef<{serial:number;item:SavedSalesDraft}>(undefined)
  const exit=useEffectEvent((key:string)=>{
    if(!shouldSave||key!==draftScopeKey||busy&&!sync.saving)return
    const last=lastExit.current
    if(last?.serial===serial&&last.item.scopeKey===key&&last.item.draft===draft&&last.item.choosing===choosing)return
    // 两条路径都要在离开事件内启动。先分配远端 ID 和请求编号，使本机恢复能核对迟到的写入。
    sync.leave()
    const item=snapshot('auto')
    lastExit.current={serial,item}
    void saveOnExit(item).catch(fail)
  })
  const restoreExit=useEffectEvent(()=>{
    const last=lastExit.current
    if(last?.serial!==serial||last.item.scopeKey!==draftScopeKey||last.item.draft!==draft)return
    // 浏览器后退恢复后继续沿用这份本机记录，下一次离开仍按其版本检查。
    setCurrent(c=>({...c,saved:last.item}))
  })
  useEffect(()=>{
    if(!draftScopeKey)return
    let active=true
    void salesDrafts(draftScopeKey).then(({items})=>{if(active)setSavedDrafts(items)})
    const leave=()=>exit(draftScopeKey)
    const resume=(event:PageTransitionEvent)=>{if(event.persisted)restoreExit()}
    window.addEventListener('pagehide',leave)
    window.addEventListener('pageshow',resume)
    return ()=>{
      active=false
      window.removeEventListener('pagehide',leave)
      window.removeEventListener('pageshow',resume)
      leave()
    }
  },[draftScopeKey])
  useDirtyChange(busy,onDirtyChange)
  useEffect(()=>()=>pending.current?.abort(),[])
  useEffect(()=>{
    if(!busy)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[busy])
  const refreshData=useEffectEvent((next:SalesEntryData)=>{
    updateGlossary(next)
    setData(d=>d&&d.glossaryVersion>next.glossaryVersion?{...next,glossary:d.glossary,glossaryVersion:d.glossaryVersion}:next)
    if(detail&&!next.orders.some(row=>row.id===detail.row.id)){
      close();setError('订单授权已变更。')
    }
    if(customerId&&!canOpenDraft(next,current,teamId)){
      changeOrder(fresh());setError('客户授权已变更，请重新选择。')
    }
    if(previewDraft&&!canOpenDraft(next,previewDraft,previewDraft.teamId)){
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
      }catch(e){if(!signal.aborted)failRead(e)}
    }
    void refresh()
    return ()=>controller.abort()
  },[scope?.teamId,refreshId,retry])

  if(!data||!glossary)return error?<Empty title="销售开单暂时无法打开" detail={error}>
    <Button variant="outline" onClick={()=>{setError('');setRetry(n=>n+1)}}>重试</Button></Empty>:
    <div className="workspace-loading-state" role="status">正在读取客户和开单权限…</div>
  const db=data
  const remoteDrafts=(sync.list.data?.drafts??[]).filter(row=>{
    const account=salesEntryCustomer(db,row.customerId)
    return account?.teamId===row.teamId&&account.customerCode===row.customer
  })
  const liveRun=live?.run
  const liveRow=liveRun&&remoteDrafts.find(row=>row.id===liveRun.id&&row.version===liveRun.version+1&&row.origin==='cli')
  const applied=!!liveRow&&link?.id===liveRow.id&&link.version===liveRow.version
  const progress=liveRun&&liveRow&&(applied||liveRun.serial===serial)&&
    <SalesEntryLive run={liveRun} row={liveRow} applied={applied} loading={live.loading}/>
  function canReopen(row:SalesEntryRow){
    const account=salesEntryCustomer(db,row.customerId)
    return account?.teamId===row.teamId&&account.customerCode===row.customer
  }
  function canResume(item:DraftOrder){
    const linked=item.previous||item.source
    return !linked||canReopen(linked)
  }
  function updateRow(row:SalesEntryRow){
    setData(d=>d&&{...d,orders:[row,...d.orders.filter(o=>o.id!==row.id)]})
  }
  async function persistDraft(reason:SavedSalesDraft['reason'],keepOpen=false){
    let localOnly=''
    if(reason==='manual'&&sync.enabled){
      if(saved){
        const {items}=await salesDrafts(draftScopeKey)
        if(!items.some(row=>row.id===saved.id&&draftVersion(row)===draftVersion(saved))){
          setSavedDrafts(items)
          setCurrent(c=>({...c,saved:undefined,dirty:true}))
          throw new Error('该草稿已在其他页面更新或删除。已保留当前表单，再次暂存可另存本地副本。')
        }
      }
      try{await sync.flush()}catch(e){
        const {name,status,message}=e as Error&{status?:number}
        if(keepOpen||name==='AbortError'||status===401||status===403||status===404||status===409)throw e
        localOnly='仅保存到此浏览器，未确认同步结果。'+message
      }
    }
    const item=snapshot(reason)
    const {items,conflict,replaced}=await salesDrafts(draftScopeKey,{save:item})
    setSavedDrafts(items)
    if(conflict){
      setCurrent(c=>({...c,saved:undefined,dirty:true}))
      throw new Error(conflict)
    }
    if(keepOpen&&latest.current===draft){
      setCurrent(c=>({...c,saved:item,dirty:false,initialChoosing:choosing}))
    }else if(reason==='manual'&&latest.current===draft){
      changeOrder(fresh())
      setNote(localOnly||'草稿已暂存并清空当前表单。'+(replaced?'已替换最早一份本地草稿。':'可直接开下一张或从草稿箱继续编辑。'))
    }else setCurrent(c=>({...c,saved:item}))
  }
  function resumeDraft(item:SavedSalesDraft){
    void run(async ()=>{
      if(!visibleDrafts.includes(item)||!canResume(item))throw new Error('该草稿已不在当前可编辑范围内。')
      const {draft,customerId,fixedPoYear,previous,source}=item
      if(previous&&!db.orders.some(row=>row.id===previous.id&&row.status===previous.status&&
        row.version===previous.version&&row.revision===previous.revision))
        throw new Error('原订单状态或版本已变化，请从历史订单或回收站重新核对。')
      if(shouldSave&&saved?.id!==item.id)await persistDraft('auto')
      changeOrder({draft,customerId,fixedPoYear,previous,source,dirty:false,saved:item,
        initial:localSyncTarget(item),initialChoosing:item.choosing})
      setChoosing(item.choosing)
      setNote('已恢复草稿，可继续编辑。')
    })
  }
  function openRemote(item:SalesEntryDraftDetail,row:SalesEntryDraftSummary,live=false){
    if(item.id!==row.id||item.version!==row.version||item.customerId!==row.customerId||item.teamId!==row.teamId||
      !canOpenDraft(db,item,item.teamId)||!canResume(item)){
      sync.refresh()
      throw new Error('同步草稿或授权已变化，请核对最新列表后再载入。')
    }
    const {id,version,rowIds,draft,customerId,previous,source,fixedPoYear,choosing}=item
    const saved=visibleDrafts.find(local=>local.remote?.id===id&&local.remote.synced)
    changeOrder({draft,customerId,previous,source,fixedPoYear,dirty:false,saved,
      initial:{id,version,rowIds,synced:true},initialChoosing:choosing},live)
    setChoosing(choosing)
    setNote((live?'已自动同步 CLI 草稿 v':'已载入同步草稿 v')+version+'，请核对表单后继续。')
  }
  function loadRemote(row:SalesEntryDraftSummary){
    void run(async signal=>{
      if(unsynced)throw new Error('当前表单还有未同步的修改，请先暂存草稿或另存同步副本。')
      const item:SalesEntryDraftDetail=await request(draftPath(row),undefined,{signal})
      signal.throwIfAborted()
      openRemote(item,row)
    })
  }
  async function copyRemote(){
    if(!await confirmAction({title:'另存为新的同步草稿？',description:'当前表单将单独同步，原草稿及其他人的修改会保留。',confirmLabel:'另存副本'}))return
    changeOrder({draft,customerId,previous,source,fixedPoYear,dirty:true})
    setChoosing(choosing)
  }
  async function removeRemote(row:SalesEntryDraftSummary){
    const active=sync.link()?.id===row.id
    if(active&&unsynced){setError('当前表单还有未同步的修改，请先暂存草稿或另存同步副本。');return}
    if(!await confirmAction({title:'删除同步草稿？',danger:true,confirmLabel:'删除同步草稿',
      description:'将删除 '+(row.po||row.customer)+' 的同步版本 v'+row.version+'。'+(active?'当前表单将关闭。':'')+'本机草稿与已归档订单不受影响。'}))return
    void run(async signal=>{
      const {id,teamId,version}=row
      await request('sales-entry-draft-delete',{id,teamId,version,token:clientId()},{signal})
      signal.throwIfAborted()
      if(active)changeOrder(fresh())
      sync.refresh()
      setNote('已删除同步草稿。')
    })
  }
  async function removeDraft(item:SavedSalesDraft){
    if(item.scopeKey!==draftScopeKey)return
    const {items,conflict}=await salesDrafts(draftScopeKey,{remove:item})
    setSavedDrafts(items)
    if(conflict)throw new Error(conflict)
    if(saved?.id===item.id)setCurrent(c=>c.saved?{...c,saved:undefined}:c)
    if(previewDraft?.id===item.id)close()
  }
  function selectCustomer(c:SalesEntryCustomer){
    if(c.id===customerId&&!needsCustomer)return
    edit({order:{...order,customer:c.customerCode,salesperson:c.salesName,po:''}},{customerId:c.id,fixedPoYear:undefined})
  }
  function changeHeader(values:Partial<SalesOrder>){
    const next={...order,...values},nextYear=next.billDate.slice(0,4)
    const wasUrgent=!!order.urgent||isUrgentDelivery(order.deliveryDate)
    const nowUrgent=!!next.urgent||isUrgentDelivery(next.deliveryDate)
    const shouldSyncNote=wasUrgent!==nowUrgent||(nowUrgent&&values.deliveryDate!==undefined)
    const notePatch=shouldSyncNote?{note:syncUrgentNote(draft.note,nowUrgent,next.deliveryDate)}:{}
    if(values.po!==undefined)return edit({order:next,...notePatch},{fixedPoYear:year})
    // 逐键重输日期时，等年份完整后再决定是否撤销手填号。
    if(mode!=='revise'&&values.billDate!==undefined&&nextYear!==(fixedPoYear??year)&&salesPoPrefix(nextYear,next.customer))
      return edit({order:{...next,po:''},...notePatch},{fixedPoYear:undefined})
    edit({order:next,...notePatch})
  }
  async function confirmHeader(){
    if(choosing){
      const dropped=draft.pColumns.filter(code=>!choosing.includes(code))
      if(dropped.some(code=>draft.lines.some(line=>line.pFields[code]))&&
        !await confirmAction({title:'移除的工艺列已有内容，确认清除这些列的数据？',danger:true}))return
      if(choosing.join()!==draft.pColumns.join()){
        const lines=draft.lines.map(line=>({...line,pFields:Object.fromEntries(Object.entries(line.pFields).filter(([key])=>choosing.includes(key)))}))
        edit({...changeSalesLines(draft,lines),pColumns:choosing,autoLensColumns:draft.autoLensColumns?.filter(code=>choosing.includes(code))})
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
    const english=direction==='zh-to-en',language=english?'英文':'中文'
    if(!(english?validEnTranslation:validZhTranslation)(source,value)){
      if(!value)return '请填写'+language+'译文。'
      if(!preservesCodes(source,value))return '请保留原文中的料号和编码。'
      return english?'请填写英文，不要夹带中文。':'请填写中文，英文词须来自原文。'
    }
    const field=english?'enOverrides':'zhOverrides'
    edit(current=>({[field]:{...current[field],[key]:value}}))
    if(!shareTerm)return
    if(!english&&hasChinese(source)){
      setNote('译文已用于本单。原文含中文，无法作为英文词条同步到公司词库。')
      return
    }
    void run(async signal=>{
      const [en,zh]=translatedPair(source,value,direction)
      await saveGlossary({...db.glossary,[en]:zh},signal)
      setNote(language+'译文已记入全公司共享词库。')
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
          const [en,zh]=translatedPair(source,translated,direction)
          added[en]=zh
        }
      }
      if(!Object.keys(added).length)throw new Error('未获得可用译文，请核对标黄内容。')
      await saveGlossary({...db.glossary,...added},signal)
      edit({});setNote('已补译 '+Object.keys(added).length+' 个词条，并写入全公司共享词库。')
    })
  }
  function review(){
    const problem=mode!=='revise'&&prefix&&salesPoIssue(order.po,salesPoPrefix(year,order.customer))
    const first=customerConflict?{text:customerConflict,field:'customer',row:null}:problem?{text:problem,field:'po',row:null}:report.issues[0]
    if(first){
      setIssue({...first,row:first.field==='items'?0:first.row,field:first.field==='items'?'drawing':first.field})
      if(first.row===null&&first.field!=='items'){
        const input=root.current?.querySelector<HTMLInputElement>('.soe-fields [data-field="'+first.field+'"] input')
        input?.focus();input?.scrollIntoView({block:'center'})
      }
      return
    }
    if(suggest)setCurrent(c=>({...c,draft,fixedPoYear:year,dirty:c.dirty||draft!==c.draft}))
    setReviewer(userName||order.salesperson);setModal('review');setError('')
  }
  function approve(){
    if(!customer||needsCustomer){close();setError(customerConflict||'请重新选择客户。');return}
    const {autoLensColumns,...legacyDraft}=draft
    const body:SalesEntryApprove={
      token:token.current||=clientId(),teamId,customerId,reviewer,glossaryVersion:db.glossaryVersion,
      draft:(db.salesFormatVersion??0)>=3?draft:legacyDraft,
      ...previous?{id:previous.id,version:previous.version,revision:previous.revision,restore:restoring||undefined}:
        source?{sourceId:source.id,sourceVersion:source.version}:{}
    }
    void run(async signal=>{
      if(current.initial&&!sync.enabled)throw new Error('当前服务无法校验同步草稿，请刷新后再审核。')
      const link=await sync.flush()
      signal.throwIfAborted()
      if(link){body.draftId=link.id;body.draftVersion=link.version}
      const snapshot:SalesEntryDetail=await request('sales-entry-approve',body,{signal})
      signal.throwIfAborted()
      if(link)sync.refresh()
      updateRow(snapshot.row)
      setCurrent({draft:{...snapshot.draft,autoLensColumns},approved:snapshot,customerId,previous:snapshot.row,dirty:false})
      close();token.current=''
      if(saved)await removeDraft(saved)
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
  const discard=(verb:string)=>!hasChanges||confirmAction({title:verb+'当前草稿',confirmLabel:'确认'+verb,
    description:'未审核的本次编辑将丢失。已归档的历史版本不受影响。',danger:true})
  async function newOrderForm(){
    if(await discard('清空'))changeOrder(fresh())
  }
  async function act(row:SalesEntryRow,type:HistoryAction){
    if(type==='view')return openDetail(row)
    if(type==='void'){
      const {id,version,revision,teamId}=row
      const recovery=canReopen(row)?'恢复时需重新审核。':'原客户编号不可用，作废后不能恢复。'
      if(!await confirmAction({title:'作废订单',description:'确认作废 '+row.po+'？订单将移入回收站，释放生产单号和序号。'+recovery,confirmLabel:'确认作废',danger:true}))return
      return run(async signal=>{
        updateRow(await request('sales-entry-status',{id,version,revision,teamId,token:clientId(),status:'void'},{signal}))
        if(previous?.id===id&&!dirty){setCurrent(fresh());setSerial(n=>n+1)}
        setNote('订单已移入回收站，生产单号和序号已释放。')
      })
    }
    if(!canReopen(row)){setError('原客户编号不在当前可选客户中，请重新开单。');return}
    if(!await discard('替换'))return
    const copy=type==='copy',restore=type==='restore'
    void run(async signal=>{
      const value:SalesEntryDetail=await request(detailsPath(row),undefined,{signal})
      if((value.row.status==='void')!==restore||value.versions[0]!==row.version||value.row.revision!==row.revision)
        throw new Error('订单状态或版本已变化，请刷新后重新核对。')
      const next=await companyGlossary(signal)
      if(signal.aborted)return
      updateGlossary(next)
      const before=syncOverrides(value.draft,value.glossary,next.glossary),original=before.order
      const order=copy?{...original,po:'',billDate:newOrder().billDate,customerPo:'',reviewedAt:undefined,deliveryDate:'',urgent:false,
        orderType:original.orderType.slice(0,3)+'-翻单'}:{...original,reviewedAt:undefined}
      const lines=copy?before.lines.map(l=>({...l,requestedDelivery:'',urgent:false})):before.lines
      const note=copy?syncUrgentNote(before.note,false,''):before.note
      changeOrder({dirty:true,customerId:row.customerId,draft:{...before,order,lines,note},
        fixedPoYear:restore?order.billDate.slice(0,4):undefined,...copy?{source:row}:{previous:row}})
    })
  }
  const editing=(item:SavedSalesDraft)=>saved?.id===item.id&&!approved
  const previewLines=previewDraft&&analyze(previewDraft.draft).resolved
  const {customer:label,po:draftPo,orderType:draftType,totalQuantity}=previewDraft?.summary??{}
  const modalProps={close,error,busy}
  return <div ref={root} className="sales-order-entry soe-page @container grid min-w-0 grid-cols-1 gap-4.5" aria-busy={busy}>
    <div className="soe-top row-actions min-w-0 items-end justify-between">
      <div><div className="eyebrow">ORDER WORKSPACE</div><h2 className="text-xl font-bold tracking-tight @[546px]:text-2xl">销售开单</h2>
        <p>{trash?'作废订单不占用生产单号和序号。':listing?'查看已归档的订单、版本与原始单据。':restoring?
          '正在恢复 '+previous.po+'，可修改生产单号，审核通过后回到历史订单。':previous?
          previous.po+' · v'+previous.version+(approved?' · 已审核':' · 修订中'):source?'翻单来源　'+source.po:'选客户和订单类别，确认表头后填写销售订单。'}</p>
      </div>
      <div className="row-actions min-w-0">
        <Tabs value={view} onValueChange={v=>{setView(v);setError('');setNote('')}}>
          <TabsList aria-label="开单视图"><TabsTrigger disabled={busy} value="new">新建开单</TabsTrigger>
            <TabsTrigger disabled={busy} value="history">历史订单 ({activeOrders.length})</TabsTrigger>
            <TabsTrigger disabled={busy} value="trash">回收站 ({voidOrders.length})</TabsTrigger></TabsList>
        </Tabs>
        <Button variant="outline" disabled={busy} onClick={()=>{setError('');setModal('glossary')}}><BookOpen/>词库维护 ({Object.keys(db.glossary).length})</Button>
        {!listing&&!approved&&draftScopeKey&&<Button variant="outline" disabled={busy||!canSaveDraft}
          onClick={()=>run(()=>persistDraft('manual'))}><Save/>暂存草稿</Button>}
        {!listing&&<Button variant="outline" disabled={busy||(!hasChanges&&!canSaveDraft&&!approved)} onClick={newOrderForm}>{approved?<><Plus/>继续开单</>:<><RotateCcw/>清空当前草稿</>}</Button>}
      </div>
    </div>
    {!modal&&error&&<div className="error sticky top-1 z-10" role="alert">{error} <Button size="xs" variant="ghost" className="float-right" onClick={()=>setError('')}>关闭</Button></div>}
    {!modal&&note&&(listing||!ready)&&<div className="soe-draft-toast notice rounded-md bg-secondary px-3.5 py-2.5 text-secondary-foreground" role="status">{note} <Button size="xs" variant="ghost" onClick={()=>setNote('')}>关闭</Button></div>}
    {(!applied||!ready)&&progress}
    {live?.offline&&<p className="error" role="status">实时同步暂时中断，正在重连。当前表单已保留。</p>}
    {pageState.offline&&<p className="error" role="status">CLI 暂时看不到最新页面，正在自动重连。当前表单已保留。</p>}
    {!listing&&syncScope&&<SyncedSalesDrafts sync={sync} rows={remoteDrafts} busy={busy}
      save={()=>run(()=>persistDraft('manual',true))} copy={copyRemote} load={loadRemote} remove={removeRemote}/>}
    {!listing&&visibleDrafts.length>0&&<section className="panel soe-section soe-drafts" aria-label="草稿箱">
      <header>
        <h3><FileClock size={16}/> 草稿箱 <Badge variant="secondary">{visibleDrafts.length} / {salesDraftLimit}</Badge></h3>
        <span>本机最多保留 {salesDraftLimit} 份。{pageScope?'已建档客户的草稿自动同步。':'离开页面自动暂存。'}删除本机副本不影响同步草稿。</span>
      </header>
      <div className="grid grid-cols-1 @[821px]:grid-cols-3 gap-3 px-4.5 py-3.5">
        {visibleDrafts.map(item=>{
          const active=editing(item),{customer,po,orderType,lineCount,totalQuantity,total}=item.summary
          return <Card key={item.id} className="soe-draft-card min-w-0 gap-2 rounded-md border-border bg-muted px-3.5 py-3 shadow-none" data-active={active||undefined}>
            <div className="flex min-w-0 items-center justify-between gap-2">
              <strong className="truncate text-sm">{customer}</strong>
              <span className="row-actions justify-end">
                {active&&<Badge>编辑中</Badge>}
                {[item.conflictCopy&&'冲突副本',item.remote?.synced?'同步 v'+item.remote.version:inbox[item.id],item.previous&&(item.previous.status==='void'?'恢复':'修订'),item.source&&'翻单',item.choosing&&'调整表头']
                  .map(tag=>tag&&<Badge key={tag} variant="secondary">{tag}</Badge>)}
                <small className="muted tabular-nums">{!active&&item.reason==='auto'&&'自动暂存 '}{dateTime(item.savedAt)}</small>
              </span>
            </div>
            <div className="grid gap-1 wrap-anywhere text-xs text-muted-foreground">
              <span>{po||'未填生产单号'}</span>
              <span>{orderType||'未选类别'}</span>
              <span>{lineCount} 行 · {totalQuantity} 件 · US$ {usd(total)}</span>
            </div>
            <div className="row-actions">
              {canResume(item)?<Button size="xs" variant={active?'secondary':'default'} disabled={busy||active}
                onClick={()=>resumeDraft(item)}>{active?'当前编辑中':'继续编辑'}</Button>:<span>原客户编号不可用，仅可预览</span>}
              <Button size="xs" variant="outline" disabled={busy}
                onClick={()=>{setPreviewDraft(item);setModal('draft-preview')}}><Eye/>预览</Button>
              <Button size="xs" variant="ghost" className="ml-auto text-muted-foreground" disabled={busy}
                aria-label={'删除草稿 '+customer} onClick={()=>run(()=>removeDraft(item))}><Trash2/></Button>
            </div>
          </Card>
        })}
      </div>
    </section>}
    {listing?<SalesHistory key={view} trash={trash} orders={trash?voidOrders:activeOrders} act={act} busy={busy} onNew={newOrderForm} canReopen={canReopen}/>:<>
      <fieldset className="soe-stack @container grid min-w-0 grid-cols-1 gap-4.5" disabled={busy}>
        <OrderHeader order={order} customerId={needsCustomer?'':customerId} data={db} mode={mode} onCustomer={selectCustomer}
          poHint={suggest&&number.isPending?'正在查询序号…':customerConflict?'请核对客户编号':suggest&&number.isError?'查询失败，请手填单号':undefined}
          onChange={changeHeader} issue={issue?.field}/>
        {customerConflict&&<p role="alert" className="error">{customerConflict}</p>}
        <HeaderPicker selected={choosing??draft.pColumns} enabled={!!customer&&!needsCustomer&&!!order.orderType} ready={ready}
          onSelect={codes=>choosing?setChoosing(codes):edit({pColumns:codes})}
          onConfirm={confirmHeader} onEdit={()=>setChoosing(draft.pColumns)}/>
      </fieldset>
      {issue&&<p role="alert" className="error sticky top-1 z-10">{issue.row===null?'':'第 '+(issue.row+1)+' 行，'}{issue.text}</p>}
      {ready&&<>
        <Card className="soe-section gap-0 border-border py-0" ref={editor}>
          <header><h3>订单明细表 <Badge variant="secondary">已填 {report.resolved.length} 行 / 共 {draft.lines.length} 行</Badge></h3>{teamName&&<small>{teamName}</small>}</header>
          {applied&&progress}
          <SalesOrderEntryGrid key={serial} ref={editCell} draft={draft}
            onChange={edit}
            summary={report} issue={issue} disabled={busy}/>
        </Card>
        <OrderNoteEditor key={serial} value={draft.note} edit={edit} busy={busy} run={run}/>
        <Card className="soe-section gap-0 border-border py-0">
          <header><h3>单据预览与导出 <Badge variant="secondary">{approved?'已审核':'一键审核后可下载'}</Badge></h3><span>一次录入（中文或英文均可），双向互译生成 PMC 中文生产单、客户英文确认单与金蝶模板。</span><div className="row-actions min-w-0"><PreviewTabs kind={kind} setKind={setKind}/></div></header>
          {(kind==='pmc'||kind==='customer')&&<div className="soe-tip row-actions min-w-0">
            <span>所有颜色和工艺格都可点击修改，黄色仅提醒核对。回车或移开焦点保存，Esc 取消。{unknown.length?'还有 '+unknown.length+' 处待核对。':''}
              {!db.aiAvailable&&'当前环境未启用 AI 补翻。'}</span>
            <label className="row-actions"><input type="checkbox" checked={shareTerm} disabled={busy} onChange={e=>setShareTerm(e.target.checked)}/>手动改译时同步公司词库</label>
            <Button variant="outline" size="sm" disabled={busy||!unknown.length||!db.aiAvailable}
              onClick={()=>translateMissing(kind==='pmc'?'en-to-zh':'zh-to-en')}><Languages/>AI 重翻本单</Button>
          </div>}
          {kind==='kingdee'&&<div className="soe-tip row-actions min-w-0"><span>金蝶双账套同步预览（当前仅做本地预览，不直连金蝶）· 上表度昂账套（人民币 / 生产数量），下表魔你账套（美金 / 实际订单数量）</span>
            <div className="row-actions min-w-0">业务类型<SalesEntryPicker aria-label="业务类型" options={choices(transactionTypes)}
              disabled={busy} value={order.transactionType||'赊销'} onChange={transactionType=>edit({order:{...order,transactionType}})}/></div>
          </div>}
          <OrderPreview key={previewLayout} kind={kind} report={report} draft={draft} glossary={glossary} onEdit={manual} row={approved?.row}
            disabled={busy} onCell={(row,field,value)=>{try{editCell.current?.(row,field,value)}catch(e){fail(e)}}}/>
          <footer className="soe-bar row-actions min-w-0">
            <span role="status">{note||(approved?'已审核并归档　'+approved.row.po+'　v'+approved.row.version:busy?'正在处理…':'审核通过后将归档订单，并开放单据下载。')}</span>
            {approved&&kind==='kingdee'?<div className="row-actions min-w-0">
              {ledgerNames.map(([account,name])=><Button key={account} disabled={busy} variant={account==='doon'?'default':'outline'}
                onClick={()=>download(approved.row,'kingdee',false,account)}><Download/>下载{name}金蝶模板（.xlsx）</Button>)}
            </div>:<Button disabled={busy} onClick={()=>approved?download(approved.row,kind):review()}>
              {approved?<><Download/>{downloads[kind]}</>:<><ClipboardCheck/>一键审核</>}
            </Button>}
          </footer>
        </Card>
      </>}
    </>}
    {modal==='review'&&<EntryDialog {...modalProps} title="开单自动审核" description={'请核对生产单号和三张单据。确认后'+(restoring?'按填写的生产单号恢复订单并生成新版本。':previous?'保留原单号并生成新版本。':'按填写的生产单号归档。')}>
      <div className="soe-facts">{[order.po,order.customer,order.orderType,report.resolved.length+' 条明细','订单数量 '+report.totalQuantity,'US$ '+usd(report.total)].map(v=><strong key={v}>{v}</strong>)}</div>
      <ReviewChecks draft={draft} report={report} glossary={glossary}/>
      <label className="field">审核人<Input value={reviewer} maxLength={256} onChange={e=>{token.current='';setReviewer(e.target.value)}}/></label>
      <DialogFooter><Button disabled={busy} variant="outline" onClick={close}>返回核对</Button>
        <Button disabled={!reviewer.trim()||busy} onClick={approve}>审核通过并完成开单</Button></DialogFooter>
    </EntryDialog>}
    {modal==='glossary'&&<CompanyGlossaryDialog close={close} onUpdate={updateGlossary}/>}
    {modal==='detail'&&<EntryDialog {...modalProps} wide title={detail?detail.row.po+' · v'+detail.row.version:'订单详情'}
      description={detail?.row.status==='void'?'此单已作废，保留历史版本供核对。':'已归档的只读版本，查看和下载不会修改订单。'}>
      {detail?<FrozenOrder data={detail} busy={busy} changeVersion={v=>openDetail(detail.row,v)} download={(k,account)=>download(detail.row,k,true,account)}/>:!error&&<p role="status">正在核对订单快照…</p>}
    </EntryDialog>}
    {previewDraft&&previewLines&&<EntryDialog {...modalProps} wide title={['草稿预览',label,draftPo].filter(Boolean).join(' · ')}
      description={'暂存于 '+dateTime(previewDraft.savedAt)+(canResume(previewDraft)?'（只读预览，点击「继续编辑」可恢复修改）。':'（原客户编号不可用，仅可预览）。')}>
      <SalesFacts items={[
        ['客户',label],['生产单号',draftPo||'未填'],['订单类别',draftType||'未选'],['单据日期',previewDraft.draft.order.billDate],
        ['已填明细',previewLines.length+' 行'],['总数量',totalQuantity],['总金额','US$ '+usd(previewDraft.summary.total)]
      ]}/>
      {!!previewDraft.draft.pColumns.length&&<div className="row-actions text-xs text-muted-foreground">已选工艺列
        {previewDraft.draft.pColumns.map(code=><Badge variant="secondary" key={code}>{code}</Badge>)}</div>}
      {previewLines.length?<div className="max-h-[42vh] overflow-auto">
        <Table enhance={false}>
          <TableHeader><TableRow>{['#','图纸号','客款号','基材','度昂色号','数量','单价(USD)','交期'].map(h=><TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{previewLines.slice(0,20).map(row=><TableRow key={row.item}>
            {[row.item,row.drawing,row.model,row.material,row.color,row.quantity,row.sourcePrice,row.requestedDelivery]
              .map((value,i)=><TableCell key={i}>{value===''?'—':value??'—'}</TableCell>)}
          </TableRow>)}</TableBody>
        </Table>
        {previewLines.length>20&&<p className="soe-hint">仅展示前 20 行，共 {previewLines.length} 行明细。</p>}
      </div>:<p className="soe-hint">当前草稿尚未填写商品明细，仅保存了抬头或表头配置。</p>}
      {previewDraft.draft.note?.text&&<p className="note whitespace-pre-wrap wrap-anywhere"><strong>整单备注：</strong>{previewDraft.draft.note.text}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={close}>关闭</Button>
        {canResume(previewDraft)&&<Button disabled={busy||editing(previewDraft)} onClick={()=>{close();resumeDraft(previewDraft)}}>
          {editing(previewDraft)?'当前正在编辑':'继续编辑此草稿'}
        </Button>}
      </DialogFooter>
    </EntryDialog>}
  </div>
}
