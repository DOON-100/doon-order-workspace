import type {SalesEntryDraftLiveRun,SalesEntryCustomer,SalesEntryDraftSummary,SalesEntryDraftProgress,SalesEntryDraftOperation,SalesEntryDraftSignal} from './sales-order-entry-contract'

type RecentRun={
  ownerId:string
  customerId:string
  run:SalesEntryDraftLiveRun
  expires:number
}
type Observer={expires:number;customers:Set<string>}

const observerLifetime=3000
const finishedLifetime=30000
const observers=new Map<string,Observer>()
const recent=new Map<string,RecentRun>()
let cleanupTimer:ReturnType<typeof setTimeout>|undefined

function prune() {
  const now=Date.now()
  for (const [key,observer] of observers) if (observer.expires<=now) observers.delete(key)
  for (const [key,entry] of recent) if (entry.expires<=now) recent.delete(key)
}

function scheduleCleanup() {
  if (cleanupTimer!==undefined) return
  cleanupTimer=setTimeout(()=>{
    cleanupTimer=undefined
    prune()
    if (observers.size||recent.size) scheduleCleanup()
  },observerLifetime)
  if (typeof cleanupTimer!=='number') cleanupTimer.unref()
}

const observerKey=(ownerId:string,teamId:string)=>JSON.stringify([ownerId,teamId])
const customerKey=(teamId:string,id:string,code:string)=>JSON.stringify([teamId,id,code])
type Activity={ownerId:string;customerKey:string;progress:SalesEntryDraftProgress}
type Subscriber={ownerId:string;customers:Set<string>;send:(event:SalesEntryDraftProgress|SalesEntryDraftLiveRun)=>void;close:()=>void}
const active=new Map<string,Activity>()
const subscribers=new Set<Subscriber>()
const targets=(customers:SalesEntryCustomer[])=>new Set(customers.map(c=>customerKey(c.teamId,c.id,c.customerCode)))

export function currentDraftProgress(ownerId:string,customers:SalesEntryCustomer[]){
  if(!active.size)return []
  const allowed=targets(customers)
  return [...active.values()].reverse().filter(a=>a.ownerId===ownerId&&allowed.has(a.customerKey)).map(a=>a.progress)
}

// 仅向已鉴权的同账号、同客户范围推送计数。表格内容仍由带版本校验的普通接口读取。
export function draftProgressStream(ownerId:string,customers:SalesEntryCustomer[],valid:()=>boolean){
  const encoder=new TextEncoder()
  let stop:()=>void
  const stream=new ReadableStream<Uint8Array>({
    start(controller){
      const allowed=targets(customers)
      function close(){
        if(!subscribers.delete(subscription))return
        clearTimeout(timer)
        try{controller.close()}catch{/* 浏览器已断开 */}
      }
      function send(event:SalesEntryDraftProgress|SalesEntryDraftLiveRun){
        try{
          if(!valid()||!controller.desiredSize||controller.desiredSize<0)return close()
          // 订阅期间客户授权可能变化，长连接不携带草稿标识、单号或任何业务内容。
          const {runId,phase,skipped}=event
          const signal:SalesEntryDraftSignal=phase==='done'?{runId,phase,skipped,totalChanges:event.totalChanges}:
            {runId,phase,skipped,processed:event.processed,total:event.total,processedRows:event.processedRows,
              totalRows:event.totalRows,changed:event.changed}
          controller.enqueue(encoder.encode(JSON.stringify(signal)+'\n'))
        }catch{close()}
      }
      const subscription={ownerId,customers:allowed,send,close}
      const timer=setTimeout(close,25000)
      if(typeof timer!=='number')timer.unref()
      stop=close
      if(subscribers.size>=128)subscribers.values().next().value?.close()
      subscribers.add(subscription)
      controller.enqueue(encoder.encode('\n'))
      for(const a of active.values())if(a.ownerId===ownerId&&allowed.has(a.customerKey))send(a.progress)
    },
    cancel(){stop()}
  },{highWaterMark:32})
  return new Response(stream,{headers:{
    'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'
  }})
}

function push(activity:Activity,event:SalesEntryDraftProgress|SalesEntryDraftLiveRun){
  for(const watcher of subscribers){
    if(watcher.ownerId===activity.ownerId&&watcher.customers.has(activity.customerKey))watcher.send(event)
  }
}

export function beginDraftFill(ownerId:string,form:Pick<SalesEntryDraftSummary,'id'|'teamId'|'customerId'|'customer'|'customerPo'|'version'>,
  operations:SalesEntryDraftOperation[]){
  const {id,teamId,customerId,customer,customerPo='',version}=form
  const runId=crypto.randomUUID()
  const last=new Map<string,number>()
  operations.forEach((op,index)=>{if(op.sheet==='lines'&&op.rowId)last.set(op.rowId,index)})
  const progress:SalesEntryDraftProgress={runId,id,teamId,customer,customerPo,version,phase:'filling',
    processed:0,total:operations.length,processedRows:0,totalRows:last.size,changed:0,skipped:0}
  const activity={ownerId,customerKey:customerKey(teamId,customerId,customer),progress}
  active.set(runId,activity)
  push(activity,progress)
  let sent=Date.now()
  function processed(count:number,changed:number,skipped:number){
    const rowId=operations[count-1].rowId
    if(rowId&&last.get(rowId)===count-1)progress.processedRows++
    progress.processed=count
    progress.changed=changed
    progress.skipped=skipped
    if(!subscribers.size)return
    const now=Date.now()
    if(now-sent<80&&count!==Math.ceil(operations.length/2)&&count!==operations.length)return
    sent=now
    push(activity,progress)
  }
  function phase(value:'saving'|'unchanged'|'failed'){
    if(!active.has(runId))return
    progress.phase=value
    if(value!=='saving')active.delete(runId)
    push(activity,progress)
  }
  return {processed,phase,runId}
}

export function observeDraftRuns(ownerId:string,teamId:string,customers:SalesEntryCustomer[],
  drafts:SalesEntryDraftSummary[]) {
  prune()
  const permitted=targets(customers)
  const key=observerKey(ownerId,teamId)
  observers.delete(key)
  if (observers.size>=128) observers.delete(observers.keys().next().value!)
  observers.set(key,{customers:permitted,expires:Date.now()+observerLifetime})
  scheduleCleanup()
  const runs:SalesEntryDraftLiveRun[]=[]
  // 只返回当前授权草稿最近连续提交的 CLI 批次，遇到网页保存或版本缺口即停止。
  const latest=new Map(drafts.filter(draft=>draft.origin==='cli').map(draft=>[draft.id,draft]))
  for (const entry of [...recent.values()].reverse()) {
    const {run}=entry
    const draft=latest.get(run.id)
    if (entry.ownerId!==ownerId || !draft || draft.teamId!==run.teamId || draft.customerId!==entry.customerId ||
      draft.customer!==run.customer || draft.version!==run.version+1) continue
    runs.push(run)
    latest.set(run.id,{...draft,version:run.version})
  }
  return runs
}

export function notifyDraftSaved(ownerId:string,draft:SalesEntryDraftSummary,totalChanges:number,skipped:number,runId:string) {
  prune()
  const {id,teamId,customerId,customer,customerPo=''}=draft
  const target=customerKey(teamId,customerId,customer)
  const watching=(team:string)=>observers.get(observerKey(ownerId,team))?.customers.has(target)
  const activity=active.get(runId)
  active.delete(runId)
  const run:SalesEntryDraftLiveRun={runId,id,teamId,customer,customerPo,
    version:draft.version-1,phase:'done',totalChanges,skipped}
  if(activity)push(activity,run)
  if (!watching(teamId)&&!watching('')&&![...subscribers].some(w=>w.ownerId===ownerId&&w.customers.has(target)))return
  if (recent.size>=32) recent.delete(recent.keys().next().value!)
  recent.set(run.runId,{ownerId,customerId,run,expires:Date.now()+finishedLifetime})
  scheduleCleanup()
}
