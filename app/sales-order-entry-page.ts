'use client'

import {useEffectEvent,useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {clientId} from '@/lib/client-id'
import {newLine,newOrder,salesEntryCustomer} from '@/lib/sales-order-entry'
import type {PageForm,SalesEntryCustomer,SalesEntryPageAck,SalesEntryPageInput,SalesEntryPageState} from '@/lib/sales-order-entry-contract'
import type {SavedSalesDraft} from './sales-order-entry-drafts'
import {request} from './ui'

type PageOptions={
  scope:string;ownerId?:string;root:RefObject<HTMLDivElement|null>;teamId?:string
  view:string;mode:string;modal?:string;preview:string
  current:PageForm;drafts:SavedSalesDraft[];customers?:SalesEntryCustomer[]
}
const action='sales-entry-page-state'

function authorized({teamId,customerId,draft}:Pick<PageForm,'teamId'|'customerId'|'draft'>,customers?:SalesEntryCustomer[]){
  if(!customerId)return !draft.order.customer
  const account=customers&&salesEntryCustomer({customers},customerId)
  return !!account&&account.teamId===teamId&&account.customerCode===draft.order.customer
}

// 只投影表单字段。草稿箱的存储键、历史订单、原图和同步凭据不属于页面快照。
function pageForm(form:PageForm):PageForm{
  const {id,teamId,customerId,draft,status,savedAt,choosing,remoteId,version,previousId,sourceId,rowIds}=form
  const {order,lines,note,optionalColumns,pColumns,autoLensColumns,zhOverrides,enOverrides,layoutReady}=draft
  if(!customerId&&!teamId)return {
    id:'',teamId,customerId:'',status:'empty',
    draft:{order:newOrder(),lines:[newLine()],optionalColumns:[],pColumns:[],zhOverrides:{},layoutReady:false}
  }
  return {
    id,teamId,status,savedAt,choosing,customerId,
    ...customerId?{remoteId,version,previousId,sourceId,rowIds:rowIds?.length===lines.length?rowIds:undefined}:{},
    draft:{
      order:customerId?order:{...order,customer:'',salesperson:''},
      optionalColumns,pColumns,autoLensColumns,zhOverrides,enOverrides,layoutReady,
      lines:lines.map(line=>line.image?{...line,image:'[image]'}:line),
      note:note&&{text:note.text,images:note.images.map(()=>'[image]')}
    }
  }
}

function localForm(item:SavedSalesDraft):PageForm{
  const {id,teamId,customerId,draft,savedAt,choosing,remote,conflictCopy}=item
  return pageForm({
    id,teamId,customerId,draft,savedAt,choosing,
    status:conflictCopy?'conflict':remote?.synced?'synced':'local',
    remoteId:remote?.id,version:remote?.version,rowIds:remote?.rowIds,
    previousId:item.previous?.id,sourceId:item.source?.id
  })
}

function focusedCell(root:HTMLDivElement|null):SalesEntryPageState['focus']{
  const node=document.activeElement
  if(!node||!root?.contains(node))return
  if(node.matches('.soe-note-body textarea'))return {field:'text'}
  if(node.matches('[aria-label="业务类型"]'))return {field:'transactionType'}
  const field=node.closest<HTMLElement>('[data-field]')?.dataset.field
  if(!field)return
  const index=node.closest<HTMLElement>('[data-soe-row]')?.dataset.soeRow
  if(index!==undefined)return {field,row:Number(index)+1}
  if(node.closest('.soe-fields'))return {field}
  // 预览允许筛选和排序，编辑框上的原始行号不随当前显示顺序变化。
  const source=node.getAttribute('aria-label')?.match(/^第 (\d+) 行 /)
  if(source)return {field,row:Number(source[1])}
}

function snapshot({root,view,mode,modal,preview,current,drafts,teamId,scope,customers}:PageOptions):SalesEntryPageState{
  return {
    view:view==='history'||view==='trash'?view:'new',mode,modal:modal??'',preview,
    visible:!document.hidden,focus:focusedCell(root.current),current:pageForm(current),
    drafts:drafts.filter(item=>item.scopeKey===scope&&item.teamId&&(!teamId||item.teamId===teamId)&&
      authorized(item,customers)).map(localForm)
  }
}

export function useSalesEntryPage(options:PageOptions){
  const {ownerId,teamId='',root,current,customers}=options
  const scope=authorized(current,customers)&&(!teamId||current.teamId===teamId)?options.scope:''
  const [failed,setFailed]=useState('')
  const events=useRef<{change:()=>void;retry:()=>void;renew:()=>void}>(null)
  const read=useEffectEvent(()=>snapshot(options))

  useLayoutEffect(()=>{
    if(!scope||!ownerId)return
    const identity={ownerId,teamId}
    let pageId='',seq=0,last='',firstChange=0,failures=0
    let timer:number,heartbeat:number,inFlight:AbortController|undefined,queued=false,suspended=false

    function change(){
      if(!pageId||failures)return
      if(inFlight){queued=true;return}
      const now=Date.now()
      if(!firstChange)firstChange=now
      window.clearTimeout(timer)
      timer=window.setTimeout(send,Math.min(160,firstChange+550-now))
    }
    function retry(){
      if(!pageId)return
      if(inFlight){queued=true;return}
      window.clearTimeout(timer)
      void send()
    }
    async function send(ping=false){
      if(!pageId||inFlight)return
      firstChange=0
      const state=ping?undefined:read()
      const value=state?JSON.stringify(state):''
      if(state&&value===last&&!failures)return
      window.clearTimeout(heartbeat)
      const controller=inFlight=new AbortController()
      const timeout=window.setTimeout(()=>controller.abort(),8000)
      try{
        const body:SalesEntryPageInput={...identity,pageId,seq:++seq,state}
        const ack:SalesEntryPageAck=await request(action,body,{signal:controller.signal})
        if(inFlight!==controller)return
        if(!ack.accepted){
          if(!ping)throw new Error('页面状态未确认')
          // 服务重启或页面休眠后，心跳不能恢复已过期的内容。
          last=''
          queued=true
          return
        }
        if(state)last=value
        failures=0
        setFailed('')
        // 仅在可见页面收到回执后安排下一次续期。修改上报本身已续期。
        if(!document.hidden)heartbeat=window.setTimeout(()=>void send(true),8000)
      }catch(error){
        if(inFlight!==controller)return
        const status=(error as {status?:number}).status
        if(status===401||status===403){
          // 被拒绝的页面停止上报，等待重新验权。观察请求不能清空正在编辑的表单。
          suspended=true
          close()
          setFailed(scope)
          return
        }
        failures++
        setFailed(scope)
        window.clearTimeout(timer)
        if(!document.hidden)timer=window.setTimeout(send,Math.min(8000,500*2**failures))
      }finally{
        window.clearTimeout(timeout)
        if(inFlight===controller){
          inFlight=undefined
          if(queued&&!failures){queued=false;change()}
        }
      }
    }
    function open(){
      if(pageId||suspended)return
      pageId=clientId()
      seq=failures=firstChange=0
      last=''
      queued=false
      void send()
    }
    function close(){
      if(!pageId)return
      window.clearTimeout(timer)
      window.clearTimeout(heartbeat)
      inFlight?.abort()
      inFlight=undefined
      // 退出时只发撤销标记，使用原工作组并允许浏览器在页面销毁后完成请求。
      const body:SalesEntryPageInput={...identity,pageId,seq:++seq,closed:true}
      pageId=''
      const headers=new Headers({'Content-Type':'application/json'})
      if(teamId)headers.set('X-Workspace-Team',teamId)
      void fetch('/api/workspace/'+action,{method:'POST',headers,body:JSON.stringify(body),keepalive:true}).catch(()=>{})
    }

    const element=root.current
    const listeners=new AbortController()
    const {signal}=listeners
    element?.addEventListener('focusin',change,{signal})
    element?.addEventListener('focusout',change,{signal})
    document.addEventListener('visibilitychange',retry,{signal})
    window.addEventListener('online',retry,{signal})
    window.addEventListener('pagehide',close,{signal})
    window.addEventListener('pageshow',open,{signal})
    function renew(){
      if(!suspended)return
      suspended=false
      open()
    }
    events.current={change,retry:()=>suspended?renew():retry(),renew}
    open()
    return ()=>{
      events.current=null
      listeners.abort()
      close()
    }
  },[scope,ownerId,teamId,root])

  useLayoutEffect(()=>{events.current?.renew()},[customers])
  // current 和 drafts 的包装对象每次渲染都可能不同，去重推迟到实际发送前。
  useLayoutEffect(()=>{events.current?.change()})
  return {offline:!!scope&&failed===scope,retry:()=>events.current?.retry()}
}
