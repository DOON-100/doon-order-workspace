'use client'

import {useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {clientId} from '@/lib/client-id'
import type {SalesDraft,SalesLine} from '@/lib/sales-order-entry'
import type {SalesEntryDraftDetail,SalesEntryDraftLive,SalesEntryDraftLiveRun,SalesEntryDraftCounts,SalesEntryDraftSignal,SalesEntryDraftSummary} from '@/lib/sales-order-entry-contract'
import {request} from './ui'
import {businessTeamFetch} from './business-team-client'
import type {DraftOrder,SalesDraftLink,SavedSalesDraft} from './sales-order-entry-drafts'

type Content=DraftOrder & {teamId:string;choosing?:string[];ownerId?:string}
type Options={
  scope:string;serial:number;content:Content;initial?:SalesDraftLink
  enabled:boolean;changed:boolean;pause:boolean;reuseImages?:boolean;fail:(error:unknown)=>void
}
type DraftList={
  teamId:string;drafts:SalesEntryDraftSummary[];listVersion?:string
  missing?:{id:string;version:number}
}
const missingMessage='草稿已删除或不可用，当前修改未保存。'
type Pending=NonNullable<SalesDraftLink['pending']>
type Images={rows:Map<string,string>;notes:string[]}

function savedImages({lines,note}:SalesDraft,rowIds:string[]):Images{
  const rows=new Map<string,string>()
  lines.forEach((line,i)=>{if(line.image&&rowIds[i])rows.set(rowIds[i],line.image)})
  return {rows,notes:note?.images??[]}
}

// 本机保存完整草稿，只有传输副本用标记。同一请求重试时，复用同一批位置。
export function draftForSave(draft:SalesDraft,rowIds?:string[],reuse?:Pending['reuse']){
  if(!reuse||!rowIds)return {draft}
  const {lines,note}=draft,rows=new Set(reuse.rows)
  return {reuseImages:true,draft:{...draft,
    lines:lines.map((line,i)=>rows.has(rowIds[i])?{...line,image:'[image]'}:line),
    note:note&&{...note,images:note.images.map((src,i)=>reuse.notes.includes(i)?'[image]':src)}
  }}
}

// 给页面关闭通知预留空间。超限时保留原文，切换路由仍能继续上传，关闭浏览器则由本机副本兜底。
const fitsKeepalive=(body:string)=>body.length<=62*1024&&new Blob([body]).size<=62*1024
async function saveLeavingDraft(input:Content&{id:string;token:string;version:number;rowIds:string[]},
  pending:Pending,images?:Images):Promise<SalesEntryDraftDetail>{
  let body=JSON.stringify(input)
  let keepalive=fitsKeepalive(body)
  if(!keepalive&&images){
    const {draft,rowIds}=input
    const rows=rowIds.filter((id,i)=>draft.lines[i]?.image&&draft.lines[i].image===images.rows.get(id))
    const notes=draft.note?.images.flatMap((src,i)=>src&&src===images.notes[i]?[i]:[])??[]
    if(rows.length||notes.length){
      const reuse={rows,notes}
      const compact=JSON.stringify({...input,...draftForSave(draft,rowIds,reuse)})
      if(fitsKeepalive(compact)){
        pending.reuse=reuse
        body=compact
        keepalive=true
      }
    }
  }
  const response=await businessTeamFetch('/api/workspace/sales-entry-draft-save',{
    method:'POST',body,keepalive,headers:{'Content-Type':'application/json','X-Workspace-Team':input.teamId}
  })
  if(!response.ok)throw Object.assign(new Error('暂未确认退出保存结果。'),{status:response.status})
  return response.json()
}

// 保留行的身份跟随插入、删除、撤回和重做。原位编辑生成新对象时沿用该格所在行的 ID。
class EditingDraft {
  id?:string
  confirmed?:SalesEntryDraftDetail
  version:number
  rowIds:string[]
  private identities=new WeakMap<SalesLine,string>()
  private last?:Content
  saving?:Promise<void>
  private pending?:Pending&{value:Content}
  private images?:Images
  private controller?:AbortController
  constructor(readonly key:string,private initial?:SalesDraftLink){
    this.id=initial?.id
    this.version=initial?.version??0
    this.rowIds=initial?.rowIds??[]
  }
  track(lines:SalesLine[]){
    const known=lines.map(line=>this.identities.get(line))
    const used=new Set(known)
    this.rowIds=lines.map((line,i)=>{
      const old=this.rowIds[i]
      const id=known[i]??(old&&!used.has(old)?old:clientId())
      this.identities.set(line,id)
      return id
    })
  }
  rememberInitial(draft:SalesDraft,changed:boolean){
    if(!this.images&&!changed&&this.initial?.synced&&this.initial.rowIds.length===draft.lines.length)
      this.images=savedImages(draft,this.initial.rowIds)
  }
  cancel(){this.controller?.abort()}
  synced(value:Content,changed:boolean){
    return this.last?same(this.last,value):!!this.initial?.synced&&!changed
  }
  link(value:Content,changed:boolean):SalesDraftLink|undefined{
    if(!this.id)return
    const {id,version,rowIds,pending}=this
    return {id,version,rowIds,synced:this.synced(value,changed),
      pending:pending&&same(pending.value,value)?{token:pending.token,afterToken:pending.afterToken,reuse:pending.reuse}:undefined}
  }
  async flush(value:Content,changed:boolean){
    // 手动暂存和审核先等候在途写入，再用上次确认的版本提交此刻的完整内容。
    const rowIds=this.rowIds
    while(this.saving)await this.saving
    if(this.synced(value,changed))return
    await this.start(value,rowIds,false)
  }
  leave(value:Content,reuseImages=false){
    // 不能等待前一次网络回执。原请求已到达服务器时，由 afterToken 限定可衔接的版本。
    this.cancel()
    const images=reuseImages&&this.version>0&&!this.pending&&!this.saving?this.images:undefined
    return this.start(value,this.rowIds,true,images)
  }
  private start(value:Content,rowIds:string[],leaving:boolean,images?:Images){
    const work=this.push(value,rowIds,leaving,images).finally(()=>{
      if(this.saving===work)this.saving=undefined
    })
    this.saving=work
    return work
  }
  private async push(value:Content,rowIds:string[],leaving:boolean,images?:Images){
    this.controller=leaving?undefined:new AbortController()
    const signal=this.controller?.signal
    const id=this.id??=clientId()
    const version=this.version
    const pending:Pending&{value:Content}=this.pending&&same(this.pending.value,value)?this.pending:{
      value,token:clientId(),afterToken:value.ownerId?this.pending?.token:undefined
    }
    this.pending=pending
    const {token,afterToken}=pending
    const input={...value,id,version,token,afterToken,rowIds,...draftForSave(value.draft,rowIds,pending.reuse)}
    const result:SalesEntryDraftDetail=leaving?await saveLeavingDraft(input,pending,images):
      await request('sales-entry-draft-save',input,{signal})
    signal?.throwIfAborted()
    if(this.pending!==pending)return
    if(result.id!==id||result.teamId!==value.teamId||result.customerId!==value.customerId||
      result.version!==version+1&&!(afterToken&&result.version===version+2))throw new Error('保存结果未核实，请在草稿箱核对。')
    this.version=result.version
    this.confirmed=result
    this.last=value
    this.images=savedImages(value.draft,rowIds)
    this.pending=undefined
  }
}

function same(a:Content|undefined,b:Content){
  return a?.draft===b.draft&&a.choosing===b.choosing&&a.fixedPoYear===b.fixedPoYear
}

export function useSalesDraftSync({scope,serial,content,initial,enabled,changed,pause,reuseImages,fail}:Options){
  const {teamId,customerId,draft,choosing,fixedPoYear}=content
  const key=JSON.stringify([scope,serial,teamId,customerId,enabled])
  const session=useMemo(()=>new EditingDraft(key,initial),[key,initial])
  const active=useRef<EditingDraft|null>(null)
  const [progress,setProgress]=useState<{key:string;error?:string;conflict?:boolean}>()
  const status=progress?.key===session.key?progress:undefined
  const list=useQuery<DraftList>({
    queryKey:['sales-entry-drafts',scope],enabled:!!scope,gcTime:0,
    queryFn:async({signal})=>{
      // 只核对发起读取前已经确认的版本，首次保存之前的旧列表不能证明草稿被删除。
      const {id,version}=active.current??{}
      const result:DraftList=await request('sales-entry-drafts',undefined,{signal})
      if(id&&version&&!result.drafts.some(row=>row.id===id))return {...result,missing:{id,version}}
      return result
    }
  })
  const absent=list.data?.missing
  const missing=enabled&&!!absent&&absent.id===session.id&&absent.version===session.version
  const conflict=missing||status?.conflict
  const refresh=()=>void list.refetch()
  const permissionError=useEffectEvent((e:unknown)=>{
    const status=(e as {status?:number})?.status
    if(status===401||status===403)fail(e)
  })
  useEffect(()=>{if(list.error&&scope)permissionError(list.error)},[list.error,scope])
  useLayoutEffect(()=>{
    if(enabled)session.track(draft.lines)
  },[session,draft.lines,enabled])
  useLayoutEffect(()=>{
    if(enabled&&reuseImages)session.rememberInitial(draft,changed)
  },[session,draft,changed,enabled,reuseImages])
  useLayoutEffect(()=>{
    active.current=session
    return ()=>{active.current=null;session.cancel()}
  },[session])

  const synced=()=>!missing&&session.synced(content,changed)
  function link(){
    const value=session.link(content,changed)
    return missing&&value?{...value,synced:false}:value
  }
  function exited(error?:unknown){
    if(active.current!==session)return
    const code=(error as Error&{status?:number}|undefined)?.status
    setProgress({key,conflict:code===404||code===409,
      error:error?'退出时未确认同步结果，已保留本机修改，请核对草稿版本。':undefined})
  }
  function leave(){
    if(!enabled||!content.ownerId||!changed||synced()||conflict)return
    void session.leave(content,reuseImages).then(()=>exited(),exited)
  }
  async function flush(){
    if(!enabled)return
    if(missing)throw Object.assign(new Error(missingMessage),{status:409})
    if(synced()&&!session.saving)return link()
    setProgress({key})
    try{
      await session.flush(content,changed)
      setProgress({key})
      if(!document.hidden)refresh()
      return link()
    }catch(e){
      if((e as Error).name==='AbortError')throw e
      const {status,message}=e as Error&{status?:number}
      const conflict=status===409||status===404
      const error=conflict?'草稿已在其他页面更新或删除。当前修改未保存，请重新打开草稿核对。':message
      setProgress({key,error,conflict})
      if(conflict)refresh()
      if(conflict)throw Object.assign(new Error(error),{status})
      throw e
    }
  }
  const auto=useEffectEvent(()=>{
    if(document.hidden||pause||conflict||!changed||!enabled||synced()||session.saving)return
    void flush().catch(permissionError)
  })
  const waiting=enabled&&changed&&!pause&&!conflict&&!session.saving&&!synced()
  useEffect(()=>{
    if(!waiting||status?.error)return
    const timer=window.setTimeout(auto,450)
    return ()=>window.clearTimeout(timer)
  },[waiting,session,draft,choosing,fixedPoYear,status])
  // 只在有未提交修改时安排一次最迟提交，持续键入不延长这次等待。
  useEffect(()=>{
    if(!waiting)return
    const retry=()=>auto()
    const timer=window.setTimeout(retry,3000)
    window.addEventListener('online',retry)
    document.addEventListener('visibilitychange',retry)
    return ()=>{
      window.clearTimeout(timer)
      window.removeEventListener('online',retry)
      document.removeEventListener('visibilitychange',retry)
    }
  },[waiting,session,status])
  return {
    list,refresh,flush,leave,link,enabled,confirmed:session.confirmed,synced:synced(),saving:!!session.saving,
    error:missing?missingMessage:status?.error,conflict
  }
}

type LiveRun=SalesEntryDraftLiveRun & {serial:number}
type LiveOptions={
  scope:string;serial:number;sync:ReturnType<typeof useSalesDraftSync>
  canLoad:(row:SalesEntryDraftSummary)=>boolean;load:(item:SalesEntryDraftDetail,row:SalesEntryDraftSummary)=>void;fail:Options['fail']
}
export const draftPath=(row:SalesEntryDraftSummary)=>
  'sales-entry-draft?'+new URLSearchParams({id:row.id,teamId:row.teamId})

type Progress={scope:string;run?:LiveRun;loading?:boolean;offline?:boolean}

// 流只传进度。代理不支持流式传输或连接中断时，原有的列表轮询仍能核对实际保存结果。
async function receiveProgress(signal:AbortSignal,receive:(update:SalesEntryDraftSignal)=>void){
  const response=await businessTeamFetch('/api/workspace/sales-entry-draft-live?stream=1',{cache:'no-store',signal})
  if(!response.ok||!response.body||!response.headers.get('Content-Type')?.startsWith('application/x-ndjson')){
    await response.body?.cancel()
    if(!response.ok)throw Object.assign(new Error('进度连接中断'),{status:response.status})
    return false
  }
  if(signal.aborted){await response.body.cancel();return false}
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  const cancel=()=>void reader.cancel().catch(()=>{})
  signal.addEventListener('abort',cancel,{once:true})
  let buffer=''
  try{
    while(!signal.aborted){
      const {done,value}=await reader.read()
      if(done||signal.aborted)break
      const lines=(buffer+value).split('\n')
      buffer=lines.pop()!
      for(const line of lines)if(line)receive(JSON.parse(line))
    }
    return true
  }finally{
    signal.removeEventListener('abort',cancel)
    cancel()
  }
}

export function useSalesDraftLive({scope,serial,sync,canLoad,load,fail}:LiveOptions){
  const [progress,setProgress]=useState<Progress>({scope:''})
  const [activity,setActivity]=useState<{scope:string;update:SalesEntryDraftCounts}>()
  const readSerial=useEffectEvent(()=>serial)
  const denied=useEffectEvent(fail)
  const readList=useEffectEvent(async(listVersion:string)=>{
    if(sync.list.data?.listVersion===listVersion)return sync.list.data
    const result=await sync.list.refetch({cancelRefetch:false})
    if(result.error)throw result.error
    return result.data
  })
  const select=useEffectEvent((runs:LiveRun[],list:DraftList)=>{
    const active=sync.link()
    const row=list.drafts.find(item=>item.origin==='cli'&&(active
      ?item.id===active.id&&item.version>active.version
      :runs.some(run=>run.serial===serial&&run.id===item.id&&run.version+1===item.version)))
    if(row&&canLoad(row))return {row,serial}
  })
  const accept=useEffectEvent((item:SalesEntryDraftDetail,target:{row:SalesEntryDraftSummary;serial:number})=>{
    if(serial!==target.serial||!canLoad(target.row)||document.hidden)return
    const {row}=target
    const link=sync.link()
    if(link&&(link.id!==row.id||link.version>=row.version))return
    if(item.version!==row.version){sync.refresh();return}
    load(item,row)
  })
  useEffect(()=>{
    if(!scope)return
    let known=new Map<string,LiveRun>(),first=true,failures=0
    let timer:number,reading:AbortController|undefined,stream:AbortController|undefined
    let retry:number,expiry:number,refreshAfterRead=false
    const received=new Map<string,number>()
    function show(update:SalesEntryDraftCounts){
      window.clearTimeout(expiry)
      setActivity(current=>{
        const prior=current?.update
        if(current?.scope===scope&&prior?.runId===update.runId&&update.phase==='filling'&&
          (prior.phase!=='filling'||prior.processed>=update.processed))return current
        return {scope,update}
      })
      // 失败或无改动不会产生新的草稿版本。断连后也不能让旧的“填写中”一直挂在页面上。
      expiry=window.setTimeout(()=>setActivity(undefined),update.phase==='failed'||update.phase==='unchanged'?5000:10000)
    }
    async function connect(){
      if(document.hidden||stream)return
      const controller=stream=new AbortController()
      const {signal}=controller
      const started=Date.now()
      try{
        const supported=await receiveProgress(signal,update=>{
          if(signal.aborted||document.hidden)return
          if(update.phase==='filling'||update.phase==='saving'){show(update);return}
          received.set(update.runId,readSerial())
          if(received.size>32)received.delete(received.keys().next().value!)
          if(update.phase!=='done'){show(update);return}
          setActivity(current=>current?.update.runId===update.runId?undefined:current)
          window.clearTimeout(timer)
          if(reading)refreshAfterRead=true
          else void poll()
        })
        if(!supported)return
      }catch(error){
        if(signal.aborted)return
        const status=(error as {status?:number}).status
        if(status===401||status===403){stop();denied(error);return}
      }
      if(stream===controller){
        stream=undefined
        retry=window.setTimeout(connect,Date.now()-started<1000?3000:0)
      }
    }
    async function poll(){
      if(document.hidden||reading)return
      const controller=reading=new AbortController()
      const {signal}=controller
      const serial=readSerial()
      try{
        const feed:SalesEntryDraftLive=await request('sales-entry-draft-live',undefined,{signal})
        if(signal.aborted)return
        const current=feed.inFlight?.[0]
        if(current&&!received.has(current.runId))show(current)
        else setActivity(state=>state&&feed.runs.some(r=>r.runId===state.update.runId)?undefined:state)
        const list=await readList(feed.listVersion)
        if(signal.aborted||!list||list.listVersion!==feed.listVersion)return
        // 避免载入打开页面前已完成的批次，或把上次空表的通知应用到新的表单。
        const next=new Map<string,LiveRun>()
        for(const run of feed.runs){
          if(run.phase!=='done')continue
          next.set(run.runId,known.get(run.runId)??{...run,serial:received.get(run.runId)??(first?-1:serial)})
        }
        const saved=[...next.values()].filter(run=>run.serial!==-1)
        const target=select(saved,list)
        const run=saved.find(r=>r.id===target?.row.id)??saved[0]
        if(target){
          if(run)setProgress({scope,run,loading:true})
          const item:SalesEntryDraftDetail=await request(draftPath(target.row),undefined,{signal})
          if(signal.aborted)return
          accept(item,target)
        }
        known=next
        first=false
        failures=0
        setProgress(previous=>previous.scope===scope&&previous.run===run&&!previous.loading&&!previous.offline
          ?previous:{scope,run})
      }catch(e){
        if(signal.aborted||(e as Error).name==='AbortError')return
        const {status}=e as Error&{status?:number}
        if(status===401||status===403){stop();setProgress({scope});denied(e);return}
        failures++
        setProgress({scope,offline:true})
      }finally{
        if(reading===controller){
          reading=undefined
          if(!document.hidden)timer=window.setTimeout(poll,refreshAfterRead?0:Math.min(8000,500*2**failures))
          refreshAfterRead=false
        }
      }
    }
    function stop(){
      window.clearTimeout(timer)
      window.clearTimeout(retry)
      window.clearTimeout(expiry)
      setActivity(undefined)
      stream?.abort()
      stream=undefined
      reading?.abort()
      reading=undefined
    }
    function watch(){
      stop()
      if(!document.hidden){void poll();void connect()}
    }
    void poll()
    void connect()
    document.addEventListener('visibilitychange',watch)
    return ()=>{stop();document.removeEventListener('visibilitychange',watch)}
  },[scope])
  if(!scope)return
  return {...(progress.scope===scope?progress:{}),activity:activity?.scope===scope?activity.update:undefined}
}

type InboxItem={savedAt:string;remote?:SalesEntryDraftSummary;local?:SavedSalesDraft}

export function salesDraftInbox(rows:SalesEntryDraftSummary[],items:SavedSalesDraft[],canConfirmMissing?:(item:SavedSalesDraft)=>boolean){
  const linked=new Map<string,InboxItem>()
  for(const remote of rows)linked.set(remote.id,{remote,savedAt:remote.savedAt})
  const separate:InboxItem[]=[]
  for(const local of items){
    // 只按同一份草稿的标识关联，同号的不同草稿不能合并。
    const entry=linked.get(local.remote?.id??local.id)
    if(!entry&&local.remote?.synced&&canConfirmMissing?.(local))continue
    if(!entry?.remote||entry.remote.teamId!==local.teamId||entry.remote.customerId!==local.customerId){
      separate.push({local,savedAt:local.savedAt})
      continue
    }
    if(local.conflictCopy)continue
    if(entry.local&&!entry.local.remote?.synced&&(local.remote?.synced||entry.local.savedAt>=local.savedAt))continue
    entry.local=local
    if(local.savedAt>entry.savedAt)entry.savedAt=local.savedAt
  }
  return [...linked.values(),...separate].sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
}
