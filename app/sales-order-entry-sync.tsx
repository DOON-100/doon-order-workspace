'use client'

import {useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {Cloud,RefreshCw,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {clientId} from '@/lib/client-id'
import type {SalesDraft,SalesLine} from '@/lib/sales-order-entry'
import type {SalesEntryDraftDetail,SalesEntryDraftLive,SalesEntryDraftLiveRun,SalesEntryDraftSummary} from '@/lib/sales-order-entry-contract'
import {dateTime,request} from './ui'
import {businessTeamFetch} from './business-team-client'
import type {DraftOrder,SalesDraftLink} from './sales-order-entry-drafts'

type Content=DraftOrder & {teamId:string;choosing?:string[];ownerId?:string}
type Options={
  scope:string;serial:number;content:Content;initial?:SalesDraftLink
  enabled:boolean;changed:boolean;pause:boolean;reuseImages?:boolean;fail:(error:unknown)=>void
}
type DraftList={
  teamId:string;drafts:SalesEntryDraftSummary[];listVersion?:string
  missing?:{id:string;version:number}
}
const missingMessage='同步草稿已删除或不可用，已保留当前表单，请另存同步副本。'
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
      result.version!==version+1&&!(afterToken&&result.version===version+2))throw new Error('同步结果未核实，请刷新同步草稿。')
    this.version=result.version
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
      const error=conflict?'其他页面或 CLI 已更新或删除草稿，或来源版本已变更。已保留当前表单，请另存副本或核对最新版本。':message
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
    list,refresh,flush,leave,link,enabled,synced:synced(),saving:!!session.saving,
    error:missing?missingMessage:status?.error,conflict
  }
}

type LiveRun=SalesEntryDraftLiveRun & {serial:number}
type LiveOptions={
  scope:string;serial:number;sync:ReturnType<typeof useSalesDraftSync>
  canLoad:()=>boolean;load:(item:SalesEntryDraftDetail,row:SalesEntryDraftSummary)=>void;fail:Options['fail']
}
export const draftPath=(row:SalesEntryDraftSummary)=>
  'sales-entry-draft?'+new URLSearchParams({id:row.id,teamId:row.teamId})

type Progress={scope:string;run?:LiveRun;loading?:boolean;offline?:boolean}

export function useSalesDraftLive({scope,serial,sync,canLoad,load,fail}:LiveOptions){
  const [progress,setProgress]=useState<Progress>({scope:''})
  const readSerial=useEffectEvent(()=>serial)
  const denied=useEffectEvent(fail)
  const readList=useEffectEvent(async(listVersion:string)=>{
    if(sync.list.data?.listVersion===listVersion)return sync.list.data
    const result=await sync.list.refetch({cancelRefetch:false})
    if(result.error)throw result.error
    return result.data
  })
  const select=useEffectEvent((runs:LiveRun[],list:DraftList)=>{
    if(!canLoad())return
    const active=sync.link()
    const row=list.drafts.find(item=>item.origin==='cli'&&(active
      ?item.id===active.id&&item.version>active.version
      :runs.some(run=>run.serial===serial&&run.id===item.id&&run.version+1===item.version)))
    if(row)return {row,serial}
  })
  const accept=useEffectEvent((item:SalesEntryDraftDetail,target:{row:SalesEntryDraftSummary;serial:number})=>{
    if(serial!==target.serial||!canLoad()||document.hidden)return
    const {row}=target
    const link=sync.link()
    if(link&&(link.id!==row.id||link.version>=row.version))return
    if(item.version!==row.version){sync.refresh();return}
    load(item,row)
  })
  useEffect(()=>{
    if(!scope)return
    let known=new Map<string,LiveRun>(),first=true,failures=0
    let timer:number,reading:AbortController|undefined
    async function poll(){
      if(document.hidden||reading)return
      const controller=reading=new AbortController()
      const {signal}=controller
      const serial=readSerial()
      try{
        const feed:SalesEntryDraftLive=await request('sales-entry-draft-live',undefined,{signal})
        if(signal.aborted)return
        const list=await readList(feed.listVersion)
        if(signal.aborted||!list||list.listVersion!==feed.listVersion)return
        // 避免载入打开页面前已完成的批次，或把上次空表的通知应用到新的表单。
        const next=new Map<string,LiveRun>()
        for(const run of feed.runs){
          if(run.phase!=='done')continue
          next.set(run.runId,known.get(run.runId)??{...run,serial:first?-1:serial})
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
        if(status===401||status===403){setProgress({scope});denied(e);return}
        failures++
        setProgress({scope,offline:true})
      }finally{
        if(reading===controller){
          reading=undefined
          if(!document.hidden)timer=window.setTimeout(poll,Math.min(8000,500*2**failures))
        }
      }
    }
    function stop(){
      window.clearTimeout(timer)
      reading?.abort()
      reading=undefined
    }
    function watch(){stop();void poll()}
    watch()
    document.addEventListener('visibilitychange',watch)
    return ()=>{stop();document.removeEventListener('visibilitychange',watch)}
  },[scope])
  return progress.scope===scope?progress:undefined
}

type SyncedDraftsProps={
  sync:ReturnType<typeof useSalesDraftSync>;rows:SalesEntryDraftSummary[]
  busy:boolean;save:()=>void;copy:()=>void
  load:(row:SalesEntryDraftSummary)=>void;remove:(row:SalesEntryDraftSummary)=>void
}
export function SyncedSalesDrafts({sync,rows,busy,save,copy,load,remove}:SyncedDraftsProps){
  const {list,refresh,enabled,saving,synced,error,conflict}=sync
  const link=sync.link()
  const newer=rows.find(row=>row.id===link?.id&&row.version>link.version)
  const hint=!enabled?'选择已建档客户后，网页会自动同步未审核草稿。':
    conflict?'当前表单未同步，已暂停自动保存。':
    saving?'正在同步草稿…':newer?'有更新的同步版本，请核对后载入。':
    synced?'当前草稿已同步至 v'+link?.version+'。':'已选客户，修改后将自动同步。'
  return <section className="soe-section rounded-md border border-border" aria-label="同步草稿">
    <header>
      <h3><Cloud size={16}/>同步草稿 ({rows.length})</h3>
      <span role="status">{hint} 刷新列表不会修改当前表单。</span>
      <div className="row-actions">
        {enabled&&conflict&&<Button size="sm" variant="outline" disabled={busy||saving} onClick={copy}>另存同步副本</Button>}
        {enabled&&!conflict&&<Button size="sm" variant="outline" disabled={busy||saving||synced} onClick={save}>立即同步</Button>}
        <Button size="sm" variant="outline" disabled={busy||list.isFetching} onClick={refresh}><RefreshCw/>{list.isFetching?'读取中…':'刷新同步草稿'}</Button>
      </div>
    </header>
    {list.error&&<p className="error" role="alert">读取同步草稿失败。{list.error.message}</p>}
    {enabled&&error&&<p className="error" role="status">{error}</p>}
    {rows.length>0&&<div className="max-h-44 divide-y divide-border overflow-y-auto px-4.5">
      {rows.map(row=>{
        const current=link?.id===row.id&&link.version===row.version
        const name=row.po||row.customerPo||row.customer
        return <div key={row.id} className="row-actions justify-between py-2">
          <div className="min-w-0 wrap-anywhere">
            <strong>{row.customer} · {row.po||'未填生产单号'}</strong>　{row.orderType||'未选类别'} · {row.lineCount} 行
            {row.customerPo&&<div>客户单号　{row.customerPo}</div>}
            <div className="text-xs text-muted-foreground">{row.origin==='cli'?'CLI':'网页'} · v{row.version} · {dateTime(row.savedAt)}</div>
          </div>
          <div className="row-actions">
            <Button size="xs" variant="outline" disabled={busy||saving||current} onClick={()=>load(row)}>
              {current?'当前版本':link?.id===row.id?'载入新版':'载入草稿'}
            </Button>
            <Button size="icon-xs" variant="ghost" aria-label={'删除同步草稿 '+name} disabled={busy||saving}
              onClick={()=>remove(row)}><Trash2/></Button>
          </div>
        </div>
      })}
    </div>}
  </section>
}
