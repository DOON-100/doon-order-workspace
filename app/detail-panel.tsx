'use client';
import {BusinessFollowupProvider,BusinessFollowupSlot} from './business-followup-panel';
import {LedgerEditor} from './ledger-panels';
import {DrawingCorrectionPanel} from './drawing-correction-panel';
import {lossBalance} from '@/lib/losses';
import {departmentColumns} from '@/lib/departments';
import {warehouse,outstanding,currentStage,colLabels} from '@/lib/ledger';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {Textarea} from '@/components/ui/textarea';
import {Checkbox} from '@/components/ui/checkbox';
import {Paperclip,Save,Plus} from 'lucide-react';
import {Choice,Field,Input,Grid,dateTime,request,type Act} from './ui';
import type {Data} from './workspace';
import {allowedFields,fields,fieldLabels,packed,productTypeOf,progress,stages,type Entity,type Order} from '@/lib/domain';
export type OrderDetailTab='follow'|'history'|'production'|'extra'|'ledger';
export function DetailPanel({order,data,onClose,onSelect,act,busy,initialTab}:{order:Order;data:Data;onClose:()=>void;onSelect:(o:Order)=>void;act:Act;busy:boolean;initialTab?:OrderDetailTab}){const [drawingEditing,setDrawingEditing]=useState(false),[evidenceDirty,setEvidenceDirty]=useState(false);const close=()=>{if(!drawingEditing&&!evidenceDirty&&!busy)onClose();};return <Dialog open onOpenChange={v=>{if(!v)close();}}><DialogContent className="dialog-scroll sm:max-w-[1000px]"><BusinessFollowupProvider module="orders" collection="orders" recordId={order.id} sectionKey="record" identityKey={data.me.id} onDirtyChange={setEvidenceDirty}><Detail key={order.id+':'+order.version} order={order} data={data} onClose={close} onSelect={onSelect} act={act} busy={busy} initialTab={initialTab} drawingEditing={drawingEditing||evidenceDirty} onDrawingEditingChange={setDrawingEditing}/><BusinessFollowupSlot title="本条订单的附件与沟通"/></BusinessFollowupProvider></DialogContent></Dialog>;}
function Detail({order:o,data,onClose,onSelect,act,busy,initialTab,drawingEditing,onDrawingEditingChange}:any){
 const [draft,setDraft]=useState<Order>({...o}),[error,setError]=useState(''),[text,setText]=useState(''),[due,setDue]=useState('');const permitted=allowedFields(data.me,o),canFollow=permitted.length>0||departmentColumns(data.me,o).length>0,reports=data.reports.filter((r:any)=>r.lineId===o.id),comments=data.comments.filter((c:any)=>c.lineId===o.id),siblings=data.orders.filter((s:Order)=>s.orderNo===o.orderNo);
 async function save(){try{await act('edit-order',{id:o.id,version:o.version,patch:Object.fromEntries(permitted.filter(k=>JSON.stringify((draft as any)[k])!==JSON.stringify(o[k])).map(k=>[k,(draft as any)[k]]))});onClose();}catch(e){setError((e as Error).message);}}
 async function comment(){try{await act('comment',{lineId:o.id,text,dueDate:due});setText('');setDue('');setError('');}catch(e){setError((e as Error).message);}}
 return <><DialogHeader><DialogTitle>{o.orderNo} <span className="font-normal text-slate-500">/ {o.customer}</span></DialogTitle><DialogDescription>{productTypeOf(o)||'产品类型未填写'} · {o.drawing} · {o.color} · {o.lens} · {o.batch||'未分批'}　明细版本 {o.version}</DialogDescription></DialogHeader>
 {error&&<div className="error" role="alert">{error}</div>}
 {siblings.length>1&&<Choice label="同单其他明细" value={o.id} disabled={drawingEditing||busy} onChange={id=>onSelect(siblings.find((s:Order)=>s.id===id))} options={siblings.map((s:Order)=>({value:s.id,label:`${s.drawing} / ${s.color} / ${s.lens} / ${s.batch||'未分批'}`}))}/>}
 <DrawingCorrectionPanel order={o} data={data} act={act} busy={busy} onSelect={onSelect} onEditingChange={onDrawingEditingChange}/>
 <div className="detail-summary"><div><span>订单数量</span><b>{o.quantity.toLocaleString()} 副</b></div><div><span>包装入仓</span><b>{(warehouse(o)??0).toLocaleString()} 副</b></div><div><span>确认损耗（工序合计）</span><b>{data.losses?.some((r:any)=>r.lineId===o.id)?lossBalance(data.losses,o.id):'未确认'}</b></div><div><span>当前进度</span><b>{o.ledger?currentStage(o):progress(o,reports)}</b></div></div>
 <Tabs defaultValue={['follow','history','production','extra'].includes(initialTab)||initialTab==='ledger'&&o.ledger?initialTab:o.ledger?'ledger':'follow'}><TabsList className="w-full justify-start">{o.ledger&&<TabsTrigger value="ledger">部门工序 / 归档</TabsTrigger>}<TabsTrigger value="follow">订单跟进</TabsTrigger><TabsTrigger value="production">包装报工</TabsTrigger><TabsTrigger value="history">修改历史</TabsTrigger><TabsTrigger value="extra">补充字段</TabsTrigger></TabsList>
 {o.ledger&&<TabsContent value="ledger"><LedgerEditor order={o} data={data} act={act} busy={busy} onClose={onClose}/></TabsContent>}<TabsContent value="follow"><div className="note mt-3">正式订单字段来源于金蝶 / PMC 导入：客户要求交期 {o.requestedDate||'待确认'}，客户 PO {o.customerPO||'—'}，来源状态 {o.sourceStatus}。{o.ledger?'图纸编号如有错误，由 PMC / 管理员在上方单独更正；其他源字段请更正源单后重新导入。':'如源单错误，请更正源单后重新导入。'}</div><div className="form-grid mt-5">{['ownerUsername','stage','plannedDate','shipDate','promisedDate','promiseConfirmed','customerNote','arrangement','notes'].map(k=><Field key={k} label={fieldLabels[k]} wide={['notes','arrangement','customerNote'].includes(k)}>{k==='ownerUsername'?<Choice label={fieldLabels[k]} value={draft.ownerUsername} onChange={v=>setDraft({...draft,ownerUsername:v})} disabled={!permitted.includes(k)} options={[{value:'',label:'待分配'},...data.members.filter((m:any)=>m.active&&m.username).map((m:any)=>({value:m.username,label:m.name+' · '+m.username}))]}/>:k==='stage'?<Choice label={fieldLabels[k]} value={draft.stage} onChange={v=>setDraft({...draft,stage:v})} disabled={!permitted.includes(k)} options={stages.map(v=>({value:v,label:v}))}/>:k==='promiseConfirmed'?<label className="flex items-center gap-3 h-10"><Checkbox aria-label="确认回复交期" checked={draft.promiseConfirmed} onCheckedChange={v=>setDraft({...draft,promiseConfirmed:!!v})} disabled={!permitted.includes(k)}/><span>已确认可对客回复</span></label>:['notes','arrangement','customerNote'].includes(k)?<Textarea aria-label={fieldLabels[k]} value={(draft as any)[k]} disabled={!permitted.includes(k)} onChange={e=>setDraft({...draft,[k]:e.target.value})}/>:<Input aria-label={fieldLabels[k]} type="date" value={(draft as any)[k]} onInput={e=>setDraft({...draft,[k]:e.currentTarget.value,...(k==="promisedDate"?{promiseConfirmed:false}:{})})} disabled={!permitted.includes(k)} onChange={e=>setDraft({...draft,[k]:e.target.value,...(k==='promisedDate'?{promiseConfirmed:false}:{})})}/>}</Field>)}</div>
 {permitted.length>0&&<div className="action-row"><Button disabled={busy} onClick={save}><Save/>保存跟进字段</Button></div>}
 <h3 className="section-title mt-7">跟进记录与待办</h3>{comments.map((c:any)=><div className="history-item" key={c.id}><div className="flex justify-between gap-3"><b className="wrap">{c.text}</b>{c.dueDate&&<label className="flex items-center gap-2 whitespace-nowrap"><Checkbox aria-label={'完成待办'+c.text} checked={c.done} disabled={!canFollow||busy} onCheckedChange={v=>act('task',{id:c.id,done:!!v}).catch((e:Error)=>setError(e.message))}/>{c.done?'已完成':c.dueDate+' 前跟进'}</label>}</div><p className="muted">{c.actor} · {dateTime(c.createdAt)}</p></div>)}
 {canFollow&&<div className="mt-4"><Textarea aria-label="新增跟进记录" placeholder="记录进度核对、问题和下一步安排…" value={text} onChange={e=>setText(e.target.value)}/><div className="toolbar"><Field label="下次跟进日期（选填）"><Input type="date" aria-label="下次跟进日期" value={due} onInput={e=>setDue(e.currentTarget.value)} onChange={e=>setDue(e.target.value)}/></Field><Button disabled={busy||!text.trim()} onClick={comment}><Plus/>添加跟进</Button></div></div>}
 <h3 className="section-title mt-7">附件</h3>{data.attachments.filter((f:any)=>f.lineId===o.id).map((f:any)=><div className="source-line" key={f.id}><a className="text-link flex gap-2 items-center" href={'/api/workspace/file?id='+f.id}><Paperclip size={15}/>{f.filename}</a><span className="muted">{f.actor} · {dateTime(f.createdAt)}</span></div>)}{permitted.length>0&&<Input className="mt-3" type="file" aria-label="添加订单附件" accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.docx" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;const form=new FormData();form.set('file',file);form.set('lineId',o.id);try{await act('attachment',form);e.target.value='';}catch(err){setError((err as Error).message);}}}/>}</TabsContent>
 <TabsContent value="production"><p className="note mt-4">包装良品数只读。错误请在“MES 核对”提交更正申请。包装足量仍须验收，不自动代表入仓或出货。</p><Grid headers={['报工时间','工单号','良品数','审批状态','来源']} rows={reports.map((r:any)=>[r.reportedAt,r.workOrder,r.quantity,<span className="pill">{r.approval}</span>,r.source])}/></TabsContent>
 <TabsContent value="history"><OrderHistory orderId={o.id} memberId={data.me.id}/></TabsContent>
 <TabsContent value="extra"><Grid headers={['原表字段','内容']} rows={Object.entries(o.extra||{}).map(([k,v])=>[k,<span className="wrap">{String(v)}</span>])}/><p className="note mt-4">原表内容与导入时的计算缓存保留供追溯；当前工序和重算欠数以“部门工序”页为准。</p></TabsContent></Tabs></>;
}

function OrderHistory({orderId,memberId}:{orderId:string;memberId:string}){
 const history=useQuery<{audits:Entity[]}>({
  queryKey:['workspace-order-history',memberId,orderId],
  queryFn:({signal})=>request('order-history?id='+encodeURIComponent(orderId),undefined,{signal}),
  gcTime:0,refetchOnMount:'always',
 });
 if(history.isFetching)return <p role="status">正在读取修改历史…</p>;
 if(history.isError)return <div role="alert"><p>{history.error.message}</p><Button variant="outline" onClick={()=>void history.refetch()}>重试读取历史</Button></div>;
 const audits=history.data?.audits||[];
 return <>
  <p className="note mt-4">此明细最近 250 条获授权查看的变更。</p>
  {!audits.length&&<p>此明细暂无修改历史。</p>}
  {audits.map(entry=>{
   const {before,after}=entry;
   const beforeColumns=before?.ledger?.columns,afterColumns=after?.ledger?.columns;
   const bothOrders=before?.kind==='order'&&after?.kind==='order';
   const drawingChangeShownInFields=bothOrders&&before.drawing!==after.drawing&&
    beforeColumns?.J===before.drawing&&afterColumns?.J===after.drawing;
   return <div className="history-item" key={entry.id}>
    <div><b>{entry.action}</b> · {entry.actor} <span className="muted">{dateTime(entry.createdAt)}</span></div>
    <p className="muted wrap">{entry.source}</p>
    {beforeColumns&&afterColumns&&Object.keys(colLabels)
     .filter(key=>beforeColumns[key]!==afterColumns[key]&&!(key==='J'&&drawingChangeShownInFields))
     .map(key=><div className="wrap" key={key}>{colLabels[key]}：{beforeColumns[key]||'空'} → {afterColumns[key]||'空'}</div>)}
    {bothOrders&&fields.filter(([key])=>before[key]!==after[key])
     .map(([key,label])=><div className="wrap" key={key}>{label}：<del>{String(before[key]||'空')}</del> → {String(after[key]||'空')}</div>)}
   </div>;
  })}
 </>;
}
