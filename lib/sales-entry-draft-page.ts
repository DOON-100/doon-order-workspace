import {z} from 'zod'
import type {Member} from './domain'
import {analyze,isBlankLine,newLine,newOrder} from './sales-order-entry'
import {salesEntryNumberMatch} from './sales-order-entry-contract'
import type {SalesEntryScope} from './sales-order-entry-api'
import type {
  PageForm,SalesEntryDraftSummary,SalesEntryPageAck,SalesEntryPageDetail,SalesEntryPageFormSummary,
  SalesEntryPageInput,SalesEntryPageList,SalesEntryPageState
} from './sales-order-entry-contract'
import {AppError} from './store'

type PageContent=Omit<SalesEntryPageState,'current'> & {current?:PageForm}
type Page={
  ownerId:string
  userId:string
  teamId:string
  seq:number
  updatedAt:string
  expires:number
  bytes:number
  content?:PageContent
}

// 网页快照只供本人短时查看。关页后保留序号，避免迟到的上报重新打开旧页面。
const pages=new Map<string,Page>()
const lifetime=30_000
const maxBytes=64*1024*1024
const maxPages=128
let timer:ReturnType<typeof setTimeout>|undefined

function prune() {
  const now=Date.now()
  for (const [key,page] of pages) if (page.expires<=now) pages.delete(key)
}

function scheduleCleanup() {
  if (timer!==undefined || !pages.size) return
  const due=Math.min(...Array.from(pages.values(),p=>p.expires))
  timer=setTimeout(()=>{
    timer=undefined
    prune()
    scheduleCleanup()
  },Math.max(1,due-Date.now()))
  if (typeof timer!=='number') timer.unref()
}

const denied=()=>new AppError('开单页面或本机草稿已失效，或不在当前授权范围内。',403)
const owned=(page:Page,m:Member)=>page.ownerId===m.id && page.userId===m.userId

function allowed(form:PageForm,pageTeam:string,scope:SalesEntryScope) {
  const {teamId,customerId,draft,sourceId,previousId}=form
  if (teamId && (pageTeam && pageTeam!==teamId || scope.teamId && scope.teamId!==teamId ||
    !scope.teams.some(t=>t.id===teamId))) return false
  if (!customerId) return !draft.order.customer && !form.remoteId && !sourceId && !previousId &&
    (!!teamId || !pageTeam && form.status==='empty')
  if (!teamId || !scope.customers.some(c=>c.teamId===teamId && c.id===customerId &&
    c.customerCode===draft.order.customer)) return false
  return [sourceId,previousId].every(id=>!id || scope.orders.some(o=>
    o.id===id && o.row.teamId===teamId && o.row.customerId===customerId))
}

function permitted(content:PageContent,pageTeam:string,scope:SalesEntryScope) {
  const current=content.current && allowed(content.current,pageTeam,scope)?content.current:undefined
  const drafts=content.drafts.filter(form=>form.teamId && allowed(form,pageTeam,scope))
  return current||drafts.length?{...content,current,drafts}:undefined
}

function normalizeCurrent(form:PageForm,pageTeam:string):PageForm {
  if (form.teamId || form.customerId) return form
  if (pageTeam) return {...form,teamId:pageTeam}
  // 未选组时不能向任意工作组投影内容。只允许展示未选客户的空白新单。
  const {draft}=form
  if (form.status!=='empty' || draft.order.customer || draft.order.po || draft.order.customerPo ||
    draft.note?.text || draft.note?.images.length || !draft.lines.every(isBlankLine) ||
    form.remoteId || form.previousId || form.sourceId) throw denied()
  return {id:'',teamId:'',customerId:'',status:'empty',
    draft:{order:newOrder(),lines:[newLine()],optionalColumns:[],pColumns:[],zhOverrides:{},layoutReady:false}}
}

export function reportEntryPage(input:SalesEntryPageInput,bytes:number,m:Member,scope:SalesEntryScope):SalesEntryPageAck {
  prune()
  const {ownerId,pageId,state,seq,closed}=input
  const {teamId}=scope
  const previous=pages.get(pageId)
  if (ownerId!==m.id || previous && !owned(previous,m)) throw denied()
  if (previous && seq<=previous.seq) return {accepted:false}
  if (!previous && pages.size>=maxPages) throw new AppError('当前打开的销售开单页面过多，请稍后重试。',429)
  const now=Date.now()
  const page={ownerId,userId:m.userId,teamId,seq,updatedAt:new Date(now).toISOString(),expires:now+lifetime}
  // 关页、失效心跳或新内容不再有权展示时同样推进序号，避免旧包覆盖。
  pages.set(pageId,{...page,bytes:0})
  scheduleCleanup()
  if (closed) return {accepted:true}
  let content:PageContent|undefined
  if (state) {
    content=permitted({...state,current:normalizeCurrent(state.current,teamId)},teamId,scope)
  } else {
    if (!previous?.content || previous.teamId!==teamId) return {accepted:false}
    content=permitted(previous.content,teamId,scope)
    bytes=previous.bytes
  }
  if (!content) throw denied()
  const used=Array.from(pages.values()).reduce((sum,p)=>sum+p.bytes,0)
  if (used+bytes>maxBytes) {
    if (previous) pages.set(pageId,previous)
    throw new AppError('开单页面暂存空间不足，请稍后重试。',429)
  }
  pages.set(pageId,{...page,bytes,content})
  return {accepted:true}
}

const summaries=new WeakMap<PageForm,SalesEntryPageFormSummary>()
function summarize(form:PageForm,teamId:string):SalesEntryPageFormSummary {
  const cached=summaries.get(form)
  if (cached) return cached
  const {draft,id,customerId,remoteId,version,savedAt,status,choosing,previousId,sourceId}=form
  const {po,customerPo,customer,orderType}=draft.order
  const {resolved,totalQuantity,total}=analyze(draft)
  const summary={id,teamId,customerId,remoteId,version,savedAt,status,choosing,previousId,sourceId,
    po,customerPo,customer,orderType,lineCount:resolved.length,totalQuantity,total}
  if (form.teamId) summaries.set(form,summary)
  return summary
}

// 旧标签页可能在另一端删除或归档之后仍上报“已同步”。保留表单，禁止据此重新建单。
function activeForm(form:PageForm|undefined,scope:SalesEntryScope):PageForm|undefined {
  return form?.status==='synced' && form.remoteId && scope.draftClosed(form.remoteId,form.teamId,form.customerId)
    ?{...form,status:'conflict'}:form
}

export function readEntryPages(params:URLSearchParams,m:Member,scope:SalesEntryScope):SalesEntryPageList|SalesEntryPageDetail {
  prune()
  const requested=params.get('pageId'),draftId=params.get('draftId')
  if (requested!==null && !z.string().uuid().safeParse(requested).success ||
    draftId!==null && (!requested || !draftId.trim() || draftId.length>160))
    throw new AppError('请指定有效的开单页面和本机草稿编号。')
  const {teamId}=scope
  const result:SalesEntryPageList={teamId,pages:[]}
  for (const [pageId,page] of pages) {
    if (requested && requested!==pageId || !page.content || !owned(page,m) || page.teamId && page.teamId!==teamId) continue
    const content=permitted(page.content,page.teamId,scope)
    if (!content) continue
    const revision={pageId,seq:page.seq,updatedAt:page.updatedAt}
    const {drafts,view,mode,modal,preview,visible,focus}=content
    const current=activeForm(content.current,scope)
    if (requested) {
      const form=draftId===null?current:drafts.find(item=>item.id===draftId)
      if (!form) throw denied()
      return {teamId,...revision,form:{...form,teamId}}
    }
    result.pages.push({...revision,view,visible,mode:current?mode:'',modal:current?modal:'',preview:current?preview:'',
      focus:current?focus:undefined,current:current?summarize(current,teamId):null,drafts:drafts.map(d=>summarize(d,teamId))})
  }
  if (requested) throw denied()
  result.pages.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.pageId.localeCompare(b.pageId))
  return result
}

type Numbers=Pick<SalesEntryDraftSummary,'po'|'customerPo'>
export function pendingPageEdit(m:Member,scope:SalesEntryScope,target:SalesEntryDraftSummary,
  previous?:Numbers,lookup?:Partial<Numbers>) {
  prune()
  for (const page of pages.values()) {
    if (!page.content || !owned(page,m)) continue
    for (const form of [activeForm(page.content.current,scope),...page.content.drafts]) {
      if (!form || form.teamId!==target.teamId || form.customerId!==target.customerId ||
        !allowed(form,page.teamId,scope)) continue
      // 已同步的旧版本只是备份。冲突副本即使基于旧版本，也仍有未提交的本机修改。
      if (form.status==='empty' || form.status==='approved') continue
      if (form.status==='synced' && form.remoteId && form.version &&
        (form.remoteId!==target.id || form.version<target.version)) continue
      // 无单号新建时，尚未同步的同客户表单可能就是本单。预填的生产单号不能排除这种情况。
      if (!previous && lookup && !lookup.customerPo && !lookup.po && !form.draft.order.customerPo.trim()) return true
      if ((form.remoteId??form.id)===target.id ||
        [target,previous,lookup].some(numbers=>numbers && salesEntryNumberMatch(form.draft.order,numbers))) return true
    }
  }
  return false
}
