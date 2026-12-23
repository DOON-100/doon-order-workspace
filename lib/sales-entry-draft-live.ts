import type {SalesEntryDraftLiveRun,SalesEntryCustomer,SalesEntryDraftSummary} from './sales-order-entry-contract'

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

export function observeDraftRuns(ownerId:string,teamId:string,customers:SalesEntryCustomer[],
  drafts:SalesEntryDraftSummary[]) {
  prune()
  const permitted=new Set(customers.map(c=>customerKey(c.teamId,c.id,c.customerCode)))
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

export function notifyDraftSaved(ownerId:string,draft:SalesEntryDraftSummary,totalChanges:number,skipped:number) {
  prune()
  const {id,teamId,customerId,customer,customerPo=''}=draft
  const target=customerKey(teamId,customerId,customer)
  const watching=(team:string)=>observers.get(observerKey(ownerId,team))?.customers.has(target)
  if (!watching(teamId)&&!watching('')) return

  const run:SalesEntryDraftLiveRun={runId:crypto.randomUUID(),id,teamId,customer,customerPo,
    version:draft.version-1,phase:'done',totalChanges,skipped}
  if (recent.size>=32) recent.delete(recent.keys().next().value!)
  recent.set(run.runId,{ownerId,customerId,run,expires:Date.now()+finishedLifetime})
  scheduleCleanup()
}
