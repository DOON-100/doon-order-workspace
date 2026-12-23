'use client'

import {useEffect,useEffectEvent,useState} from 'react'
import {clientId} from '@/lib/client-id'
import {salesEntryCustomer} from '@/lib/sales-order-entry'
import {draftSchema,salesEntryNumberMatch,type SalesEntryData,type SalesEntryDraftDetail,type SalesEntryDraftSummary} from '@/lib/sales-order-entry-contract'
import {draftVersion,salesDrafts,type SavedSalesDraft,type SalesDraftLink} from './sales-order-entry-drafts'
import {draftForSave,draftPath,type useSalesDraftSync} from './sales-order-entry-sync'
import {request} from './ui'

type Options={
  scope:string;ownerId?:string;data?:SalesEntryData;items:SavedSalesDraft[];active?:SavedSalesDraft
  sync:ReturnType<typeof useSalesDraftSync>;update:(items:SavedSalesDraft[])=>void;fail:(e:unknown)=>void
}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

// 同一份本机草稿从两个标签页恢复时，也只尝试建立一个同步目标。
export function localSyncTarget(item:SavedSalesDraft):SalesDraftLink|undefined{
  if(item.remote)return item.remote
  if(uuid.test(item.id))return {id:item.id,version:0,rowIds:[],synced:false}
}

async function synchronize(item:SavedSalesDraft,ownerId:string,rows:SalesEntryDraftSummary[],signal:AbortSignal){
  const {teamId,customerId,draft,previous,source,choosing,fixedPoYear}=item
  const target=localSyncTarget(item)
  const id=target?.id??clientId(),version=target?.version??0
  const existing=rows.find(row=>row.id===id)
  if(!existing&&version)return
  const matches=existing?[]:rows.filter(row=>row.teamId===teamId&&row.customerId===customerId&&
    salesEntryNumberMatch(draft.order,row))
  if(matches.length>1||matches.length&&salesEntryNumberMatch(draft.order,matches[0])==='conflict')return
  const candidate=existing??matches[0]
  const {token=clientId(),afterToken,reuse}=target?.pending??{}
  let saved:SalesEntryDraftDetail|undefined
  if(candidate&&candidate.version!==version){
    // 退出时可能丢失最后一笔成功回执。只在内容一致时认领，绝不用旧缓存覆盖新版。
    const detail:SalesEntryDraftDetail=await request(draftPath(candidate),undefined,{signal})
    if(detail.id!==candidate.id||detail.teamId!==teamId||detail.customerId!==customerId)return
    if(detail.previous?.id===previous?.id&&detail.source?.id===source?.id&&
      detail.fixedPoYear===fixedPoYear&&JSON.stringify(detail.choosing)===JSON.stringify(choosing)&&
      JSON.stringify(draftSchema.parse(detail.draft))===JSON.stringify(draftSchema.parse(draft)))saved=detail
    else if(!existing||!afterToken||detail.version!==version+1)return
  }
  if(!saved){
    const rowIds=target?.rowIds.length===draft.lines.length?target.rowIds:undefined
    const result:SalesEntryDraftDetail=await request('sales-entry-draft-save',{ownerId,id,version,token,afterToken,teamId,customerId,
      ...draftForSave(draft,rowIds,reuse),previous,source,choosing,fixedPoYear,rowIds},{signal})
    if(result.id!==id||result.teamId!==teamId||result.customerId!==customerId||
      result.version!==version+1&&!(afterToken&&result.version===version+2))return
    saved=result
  }
  signal.throwIfAborted()
  const remote={id:saved.id,version:saved.version,rowIds:saved.rowIds,synced:true}
  return salesDrafts(item.scopeKey,{save:{...item,baseVersion:draftVersion(item),remote}})
}

export function usePersonalDraftSync({scope,ownerId,items,data,active,sync,update,fail}:Options){
  const [labels,setLabels]=useState<Record<string,string>>({})
  const list=sync.list.data
  const synced=useEffectEvent((items:SavedSalesDraft[])=>{update(items);sync.refresh()})
  const denied=useEffectEvent(fail)
  useEffect(()=>{
    if(!scope||!ownerId||!list||!data)return
    const candidates=items.filter(item=>{
      if(item.id===active?.id||item.remote?.synced||item.conflictCopy||item.scopeKey!==scope)return false
      const customer=salesEntryCustomer(data,item.customerId)
      return customer?.teamId===item.teamId&&customer.customerCode===item.draft.order.customer
    })
    if(!candidates.length)return
    const controller=new AbortController(),{signal}=controller
    let timer:number,running=false
    const status=(id:string,value:string)=>setLabels(old=>({...old,[id]:value}))
    async function retry(){
      if(running||signal.aborted)return
      running=true
      window.clearTimeout(timer)
      let reconnect=false
      for(const item of candidates){
        status(item.id,'自动同步中')
        try{
          const result=await synchronize(item,ownerId!,list!.drafts,signal)
          if(signal.aborted)return
          if(result){synced(result.items);return}
          status(item.id,'版本或单号待核对')
        }catch(e){
          if(signal.aborted)return
          const code=(e as {status?:number}).status
          if(code===401){denied(e);return}
          const transient=!code||code>=500
          status(item.id,transient?'等待重试':'仅本机，待核对')
          reconnect||=transient
        }
      }
      running=false
      if(reconnect)timer=window.setTimeout(retry,8000)
    }
    void retry()
    window.addEventListener('online',retry)
    return ()=>{controller.abort();window.clearTimeout(timer);window.removeEventListener('online',retry)}
  },[scope,ownerId,active,items,list,data])
  return labels
}
