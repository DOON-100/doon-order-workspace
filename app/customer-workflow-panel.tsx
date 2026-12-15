'use client';
import {clientId} from '@/lib/client-id';
import {request} from './ui';
import {useDirtyChange} from './use-dirty-change';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import type {CustomerAccount,Entity} from '@/lib/domain';
import {customerBusinessFields,customerContactFields,customerFollowupChannels,customerGeneralGroups,workflowToday,type CustomerProfileData,type ProfileField} from '@/lib/customer-workflow';
import type {Data} from './workspace';
import './styles/customer-workflow.css';

export type CustomerWorkflowFeed={customer:{id:string;customer:string;customerCode:string;country:string};profile:{version:number;fields:CustomerProfileData};workflow:Entity|null;primarySalesMemberId:string;salesMemberIds:string[];followups:Entity[];events:Entity[];reminder:string;poolEligibility:{status:string;basis:string;start:string;due:string;eligible:boolean};capabilities:{writeProfile:boolean;readBank:boolean;writeBank:boolean;writeWorkflow:boolean;canAssign:boolean}};
export function workflowRequest(action:string,body?:unknown,signal?:AbortSignal){
 return request(action,body,{signal});
}
export function unconfirmedWrite(error:unknown){
 const status=error instanceof Error&&'status' in error?error.status:undefined;
 return typeof status!=='number'||status<400||status>=500;
}
export function CustomerProfileFields({fields,values,onChange,disabled=false,bank=false}:{fields:ProfileField[];values:CustomerProfileData;onChange:(value:CustomerProfileData)=>void;disabled?:boolean;bank?:boolean}){
 return <div className="cw-fields">{fields.filter(field=>!field.sensitive||bank).map(field=><label key={field.key} className={field.type==='textarea'?'cw-wide':''}>{field.label}{field.options?<select disabled={disabled} value={values[field.key]||''} onChange={e=>onChange({...values,[field.key]:e.target.value||undefined})}><option value="">待核查 / 未登记</option>{field.options.map(value=><option key={value}>{value}</option>)}</select>:field.type==='textarea'?<textarea disabled={disabled} rows={3} maxLength={12000} value={values[field.key]||''} onChange={e=>onChange({...values,[field.key]:e.target.value})}/>:<input disabled={disabled} type={field.type||'text'} max={field.type==='date'?workflowToday():undefined} maxLength={300} value={values[field.key]||''} onInput={e=>{if(field.type==='date')onChange({...values,[field.key]:e.currentTarget.value});}} onChange={e=>onChange({...values,[field.key]:e.target.value})}/>}</label>)}</div>;
}
const initialGroups=[
 {title:'联系方式',fields:customerContactFields,action:'维护联系方式'},
 {title:'开发分类与历史依据',fields:customerBusinessFields,action:'维护开发资料'},
];
const initialKeys=new Set(initialGroups.flatMap(group=>group.fields.map(field=>field.key)));
const profileGroups=[...initialGroups,...customerGeneralGroups.map(({title,fields})=>({
 title,fields:fields.filter(field=>!initialKeys.has(field.key)),action:'维护',
}))];
export function CustomerWorkflowCreateFields({values,onChange,disabled}:{values:CustomerProfileData;onChange:(value:CustomerProfileData)=>void;disabled:boolean}){
 return <>{initialGroups.map(({title,fields})=><div key={title}>
  <h3>{title}</h3><CustomerProfileFields fields={fields} values={values} onChange={onChange} disabled={disabled}/>
 </div>)}</>;
}
const fieldValue=(value:unknown)=>typeof value==='string'&&value.trim()?value:'待补充';
const time=(value:string)=>value?value.replace('T',' ').slice(0,19):'—';
export function useWorkflowMutation(onDone:()=>Promise<void>){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState<{action:string;body:unknown}|null>(null);
 async function run(action:string,body:Record<string,unknown>,retry=false){
  if(busy||pending&&!retry)return;const submission=retry&&pending?pending:{action,body:{...body,token:clientId()}};setBusy(true);setError('');setNotice('');
  try{await workflowRequest(submission.action,submission.body);setPending(null);setNotice('已保存。');await onDone();}
  catch(e){setError(e instanceof Error?e.message:'保存失败');if(unconfirmedWrite(e))setPending(submission);else setPending(null);}
  finally{setBusy(false);}
 }
 function clearFeedback(){setError('');setNotice('');}
 return {busy,error,notice,pending,run,clearFeedback,feedback:<>{error&&<p role="alert" className="cw-error">{error}</p>}{notice&&<p role="status" className="cw-notice">{notice}</p>}{pending&&<p className="cw-warning">上次结果尚未确认，已保留唯一请求编号。<Button type="button" disabled={busy} variant="outline" onClick={()=>void run(pending.action,pending.body as Record<string,unknown>,true)}>核实并重试同一请求</Button></p>}</>};
}
export function focusCustomerEditor(container:HTMLElement|null){
 const field=container?.querySelector<HTMLElement>('input:enabled, select:enabled, textarea:enabled');
 field?.focus({preventScroll:true});
 field?.scrollIntoView({block:'center',behavior:'instant'});
}

type WorkflowPanelProps={data:Data;customer:CustomerAccount;onDirtyChange?:(dirty:boolean)=>void};

function useCustomerWorkflow({data,customer,onDirtyChange}:WorkflowPanelProps,title:string,editing:boolean,close:()=>void){
 const cache=useQueryClient(),feedbackRef=useRef<HTMLDivElement>(null);
 const query=useQuery<CustomerWorkflowFeed>({
  queryKey:['customer-workflow',data.me.id,customer.id,data.revision],
  queryFn:({signal})=>workflowRequest('customer-workflow-data?customerId='+encodeURIComponent(customer.id),undefined,signal),retry:false,
 });
 const mutation=useWorkflowMutation(async()=>{
  close();
  await Promise.all([query.refetch(),cache.invalidateQueries({queryKey:['customer-workflow-directory']}),cache.invalidateQueries({queryKey:['customer-workflow-transfers']}),cache.invalidateQueries({queryKey:['workspace']})]);
 });
 const locked=mutation.busy||!!mutation.pending,dirty=editing||locked;
 useDirtyChange(dirty,onDirtyChange);
 useEffect(()=>{
  if(!dirty)return;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  addEventListener('beforeunload',warn);
  return()=>removeEventListener('beforeunload',warn);
 },[dirty]);
 useEffect(()=>{
  if(mutation.error||mutation.notice)feedbackRef.current?.scrollIntoView({block:'nearest'});
 },[mutation.error,mutation.notice]);
 const state=query.isError?undefined:query.data;
 const loading=query.isPending?<section className="panel cw-panel" role="status">正在读取{title}…</section>
  :<section className="panel cw-panel"><p role="alert" className="cw-error">{query.error?.message||title+'读取失败'}</p><Button variant="outline" onClick={()=>void query.refetch()}>重新读取</Button></section>;
 const feedback=(mutation.error||mutation.notice||mutation.pending)&&<div ref={feedbackRef}>{mutation.feedback}</div>;
 const actions=(canSave:boolean)=><div className="cw-actions">
  <Button type="submit" disabled={locked||!canSave}>保存</Button>
  <Button type="button" variant="outline" disabled={locked} onClick={()=>{mutation.clearFeedback();close();}}>放弃本次编辑</Button>
 </div>;
 return {state,loading,mutation,feedback,actions,locked,dirty};
}

type ProfileEditor={version:number;fields:ProfileField[];values:CustomerProfileData};
export function CustomerWorkflowPanel(props:WorkflowPanelProps){
 const {data,customer}=props;
 const [transferDirty,setTransferDirty]=useState(false),[editor,setEditor]=useState<ProfileEditor|null>(null);
 const {state,loading,mutation,feedback,actions,locked,dirty}=useCustomerWorkflow(props,'客户资料',!!editor||transferDirty,()=>setEditor(null));
 if(!state)return loading;
 const {profile,capabilities,poolEligibility:pool}=state;
 const allowed=(field:ProfileField)=>field.sensitive?capabilities.writeBank:capabilities.writeProfile;
 const canSave=!!editor&&editor.fields.every(allowed);
 const events=state.events.filter(row=>row.action!=='customer-workflow-followup'&&row.action!=='customer-workflow-schedule');
 function editProfile(group:ProfileField[]){
  const fields=group.filter(allowed);
  if(dirty||!fields.length)return;
  mutation.clearFeedback();
  const values=Object.fromEntries(fields.filter(f=>profile.fields[f.key]!==undefined).map(f=>[f.key,profile.fields[f.key]]));
  setEditor({fields,values,version:profile.version});
 }
 async function submit(e:FormEvent){
  e.preventDefault();
  if(!editor||!canSave)return;
  await mutation.run('customer-workflow-profile-save',{customerId:customer.id,version:editor.version,patch:editor.values});
 }
 return <div className="customer-workflow">
  <section className="panel cw-panel">
   <h3>客户归属与公海审核</h3>
   <dl className="cw-summary">
    <div><dt>主负责人</dt><dd>{data.members.find(m=>m.id===state.primarySalesMemberId)?.name||'待明确'}</dd></div>
    <div><dt>公海时间依据</dt><dd>{pool.status}{pool.start&&' · '+pool.basis+' '+pool.start}{pool.due&&' · 两年日期 '+pool.due}</dd></div>
   </dl>
  </section>
  {feedback}
  {editor&&<section className="panel cw-panel"><form ref={focusCustomerEditor} onSubmit={submit}>
   <h3>维护客户资料</h3>
   {canSave?<fieldset disabled={locked}>
    <CustomerProfileFields fields={editor.fields} values={editor.values} onChange={values=>setEditor({...editor,values})} bank={capabilities.writeBank}/>
   </fieldset>:<p role="alert" className="cw-error">资料权限已变化，请放弃本次编辑后重新核对。</p>}
   {actions(canSave)}
  </form></section>}
  {profileGroups.map(({title,fields,action})=><section className="panel cw-panel" key={title}>
   <div className="cw-heading"><h3>{title}</h3><Button variant="outline" disabled={dirty||!fields.some(allowed)} onClick={()=>editProfile(fields)}>{action}</Button></div>
   <dl className="cw-summary">{fields.map(f=><div key={f.key}><dt>{f.label}</dt>
    <dd>{f.sensitive&&!capabilities.readBank?'当前未开放此字段的读取':fieldValue(profile.fields[f.key])}</dd>
   </div>)}</dl>
  </section>)}
  <CustomerTransfersPanel data={data} customer={customer} onDirtyChange={setTransferDirty}/>
  <section className="panel cw-panel"><h3>资料与分配操作历史</h3>
   {events.length?<ol className="cw-timeline">{events.map(row=><li key={row.id}><b>{row.reason}</b><small>{row.actor} · {time(row.createdAt)}</small></li>)}</ol>:<p className="cw-muted">暂无操作记录。</p>}
  </section>
 </div>;
}

type FollowupEditor={mode:'followup'|'schedule';version:number;values:Record<string,string>};
export function CustomerFollowupPanel(props:WorkflowPanelProps){
 const {data,customer}=props;
 const [editor,setEditor]=useState<FollowupEditor|null>(null);
 const {state,loading,mutation,feedback,actions,locked,dirty}=useCustomerWorkflow(props,'客户跟进',!!editor,()=>setEditor(null));
 if(!state)return loading;
 const {workflow,capabilities,followups}=state;
 const schedules=state.events.filter(row=>row.action==='customer-workflow-schedule');
 const form=editor?.values||{},recording=editor?.mode==='followup',paused=form.disposition==='暂停跟进';
 function begin(mode:FollowupEditor['mode']){
  if(!capabilities.writeWorkflow||dirty)return;
  mutation.clearFeedback();
  const plan={next:workflow?.next||'',nextDate:workflow?.nextDate||''};
  const values=mode==='followup'?{...plan,at:workflowToday(),channel:'邮件',content:'',result:'',disposition:'继续跟进',evidence:''}:plan;
  setEditor({mode,version:workflow?.version||0,values});
 }
 function change(key:string,value:string){
  setEditor(current=>current?{...current,values:{...current.values,[key]:value}}:current);
 }
 async function submit(e:FormEvent){
  e.preventDefault();
  if(!editor||!capabilities.writeWorkflow)return;
  await mutation.run('customer-workflow-'+editor.mode,{customerId:customer.id,version:editor.version,...editor.values});
 }
 const input=(key:string,label:string,type='text',required=false)=><label>{label}{required?' *':''}
  {type==='textarea'?<textarea required={required} rows={4} maxLength={12000} value={form[key]||''} onChange={e=>change(key,e.target.value)}/>
   :<input required={required} type={type} max={key==='at'?workflowToday():undefined} maxLength={300} value={form[key]||''} onInput={e=>{if(type==='date')change(key,e.currentTarget.value);}} onChange={e=>change(key,e.target.value)}/>}
 </label>;
 return <div className="customer-workflow">
  <section className="panel cw-panel">
   <div className="cw-heading">
    <div><h3>客户跟进</h3><p>当前阶段：{state.profile.fields.stage||'待核实'} · {state.reminder}</p></div>
    <div className="cw-actions">
     <Button disabled={!capabilities.writeWorkflow||dirty} onClick={()=>begin('followup')}>记录跟进</Button>
     <Button variant="outline" disabled={!capabilities.writeWorkflow||dirty} onClick={()=>begin('schedule')}>安排下次跟进</Button>
    </div>
   </div>
   <dl className="cw-summary">
    <div><dt>主负责人</dt><dd>{data.members.find(m=>m.id===state.primarySalesMemberId)?.name||'待明确'}</dd></div>
    <div><dt>下一步</dt><dd>{workflow?.next||'待安排'}</dd></div>
    <div><dt>下次日期</dt><dd>{workflow?.nextDate||'未安排'}</dd></div>
   </dl>
  </section>
  {feedback}
  {editor&&<section className="panel cw-panel"><form ref={focusCustomerEditor} onSubmit={submit}>
   <h3>{recording?'记录跟进':'安排下次跟进'}</h3>
   {!capabilities.writeWorkflow&&<p role="alert" className="cw-error">跟进权限已变化，请放弃本次编辑后重新核对。</p>}
   {recording&&form.at&&workflow?.latestFollowupOn&&form.at<workflow.latestFollowupOn&&<p className="cw-warning" role="status">本次日期早于最近跟进，仅补录历史，现有安排保持不变。</p>}
   <fieldset disabled={locked||!capabilities.writeWorkflow} className="cw-fields">
    {recording&&<>
     {input('at','跟进日期','date',true)}
     <label>记录人<input disabled value={data.me.name}/></label>
     <label>沟通渠道<select value={form.channel} onChange={e=>change('channel',e.target.value)}>{customerFollowupChannels.map(channel=><option key={channel}>{channel}</option>)}</select></label>
     {input('content','沟通内容','textarea',true)}
     {input('result','跟进结果 / 暂停原因','textarea',true)}
     <label>跟进处理<select value={form.disposition} onChange={e=>change('disposition',e.target.value)}><option>继续跟进</option><option>暂停跟进</option></select></label>
    </>}
    {input('next','下一步','text',!paused)}
    {!paused&&input('nextDate','下次跟进日期','date',!recording)}
    {recording&&input('evidence','依据 / 原始记录位置','textarea')}
   </fieldset>
   {actions(capabilities.writeWorkflow)}
  </form></section>}
  <section className="panel cw-panel"><h3>客户跟进历史 · {followups.length}</h3>
   {followups.length?<ol className="cw-timeline">{followups.map(row=><li key={row.id}>
    <header><b>{row.at} · {row.channel}</b><span>{row.author} · {row.disposition}</span></header>
    <p>{row.content}</p><p><b>结果：</b>{row.result}</p>
    {row.next&&<p><b>下一步：</b>{row.next} · {row.nextDate||'未定日期'}</p>}
    {row.evidence&&<details><summary>依据</summary><p>{row.evidence}</p></details>}
   </li>)}</ol>:<p className="cw-muted">尚未登记客户跟进。</p>}
   {schedules.length>0&&<details><summary>跟进安排历史 · {schedules.length}</summary>
    <ol className="cw-timeline">{schedules.map(row=><li key={row.id}><b>{row.reason}</b><small>{row.actor} · {time(row.createdAt)}</small></li>)}</ol>
   </details>}
  </section>
 </div>;
}
type TransferFeed={pool:Entity[];customers:Entity[];handoffs:Entity[];poolRequests:Entity[];claims:Entity[];sales:{id:string;name:string}[];canApprove:boolean};
export function CustomerTransfersPanel({data,customer,onDirtyChange}:{data:Data;customer?:CustomerAccount;onDirtyChange?:(dirty:boolean)=>void}){
 const cache=useQueryClient(),[draft,setDraft]=useState<{action:string;customerId:string;id?:string;requestVersion?:number;version:number;customerVersion:number}|null>(null),[values,setValues]=useState<Record<string,string>>({});
 const query=useQuery<TransferFeed>({queryKey:['customer-workflow-transfers',data.me.id,data.revision,customer?.id||'all'],queryFn:({signal})=>workflowRequest('customer-workflow-transfers',undefined,signal),retry:false});
 const mutation=useWorkflowMutation(async()=>{setDraft(null);await Promise.all([query.refetch(),cache.invalidateQueries({queryKey:['workspace']}),cache.invalidateQueries({queryKey:['customer-workflow']}),cache.invalidateQueries({queryKey:['customer-workflow-directory']})]);});
 useEffect(()=>{onDirtyChange?.(!!draft||!!mutation.pending||mutation.busy);},[draft,mutation.pending,mutation.busy,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
 if(query.isPending)return <section className="panel cw-panel">正在读取客户分配与交接…</section>;
 if(query.isError||!query.data)return <section className="panel cw-panel"><p className="cw-error">{query.error?.message||'分配与交接未读取完成'}</p><Button variant="outline" onClick={()=>void query.refetch()}>重新读取</Button></section>;
 const feed=query.data,scope=(row:Entity)=>!customer||row.customerId===customer.id,current=customer?feed.customers.find(row=>row.id===customer.id):undefined,primary=current?.primarySalesMemberId===data.me.id,pending=feed.handoffs.filter(row=>row.status==='pending'&&scope(row)),poolRequests=feed.poolRequests.filter(row=>row.status==='pending'&&scope(row)),claims=feed.claims.filter(row=>row.status==='pending'&&scope(row));
 function begin(action:string,customerId:string,row?:Entity){const summary=feed.customers.find(c=>c.id===customerId)||feed.pool.find(c=>c.id===customerId);if(!summary)return;setDraft({action,customerId,version:summary.version,customerVersion:summary.customerVersion,...(row?{id:row.id,requestVersion:row.version}:{})});setValues(action==='pool-request'?{reason:'多轮跟进未成功',basis:''}:action==='claim'?{next:'',nextDate:'',reason:''}:{});}
 function customerName(id:string){return feed.customers.find(row=>row.id===id)?.customer||feed.pool.find(row=>row.id===id)?.customer||'客户摘要';}
 async function submit(event:FormEvent){event.preventDefault();if(!draft)return;const current=feed.customers.find(row=>row.id===draft.customerId)||feed.pool.find(row=>row.id===draft.customerId);if(!current)return;const {action,...identity}=draft;await mutation.run('customer-workflow-'+action,{...identity,...values});}
 const needTo=draft&&['primary','handoff'].includes(draft.action),needReason=draft&&['primary','handoff','claim'].includes(draft.action),note=draft&&!['primary','handoff','claim','pool-request'].includes(draft.action);
 return <section className="panel cw-panel"><div className="cw-heading"><h3>{customer?'分配、交接与公海':'公海摘要与接收工作台'}</h3>{customer&&<div className="cw-actions">{feed.canApprove&&<Button variant="outline" disabled={!!draft} onClick={()=>begin('primary',customer.id)}>明确主负责人</Button>}{(feed.canApprove||primary)&&<><Button variant="outline" disabled={!!draft||!current?.primarySalesMemberId} onClick={()=>begin('handoff',customer.id)}>发起交接</Button><Button variant="outline" disabled={!!draft} onClick={()=>begin('pool-request',customer.id)}>申请移入公海</Button></>}</div>}</div>{mutation.feedback}
 {draft&&<form ref={focusCustomerEditor} className="cw-operation" onSubmit={submit}><h4>{{primary:'明确主负责人',handoff:'发起交接',accept:'本人接收确认','cancel-handoff':'取消交接','pool-request':'申请移入公海','pool-approve':'确认移入公海','pool-reject':'驳回移入公海','pool-withdraw':'撤回申请',claim:'申请领取公海客户','claim-approve':'确认领取'}[draft.action]} · {customerName(draft.customerId)}</h4>
  {draft.action==='handoff'&&<p className="cw-muted">交接须由指定销售本人接收。</p>}
  {draft.action==='claim'&&<p className="cw-muted">领取须经管理员批准，提交申请不会新增查看权限。</p>}
  <fieldset disabled={mutation.busy||!!mutation.pending} className="cw-fields">{needTo&&<label>指定销售<select required value={values.to||''} onChange={e=>setValues({...values,to:e.target.value})}><option value="">请选择</option>{feed.sales.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}{needReason&&<label>原因 *<textarea required maxLength={3000} value={values.reason||''} onChange={e=>setValues({...values,reason:e.target.value})}/></label>}{note&&<label>确认说明 *<textarea required maxLength={3000} value={values.note||''} onChange={e=>setValues({...values,note:e.target.value})}/></label>}{draft.action==='pool-request'&&<><label>申请原因<select value={values.reason} onChange={e=>setValues({...values,reason:e.target.value})}><option>多轮跟进未成功</option><option>两年未下单</option></select></label><label>具体依据 *<textarea required maxLength={3000} value={values.basis||''} onChange={e=>setValues({...values,basis:e.target.value})}/></label></>}{draft.action==='claim'&&<><label>领取后下一步 *<input required maxLength={300} value={values.next||''} onChange={e=>setValues({...values,next:e.target.value})}/></label><label>下次跟进日期 *<input type="date" required value={values.nextDate||''} onInput={e=>setValues({...values,nextDate:e.currentTarget.value})} onChange={e=>setValues({...values,nextDate:e.target.value})}/></label></>}</fieldset><div className="cw-actions"><Button type="submit" disabled={mutation.busy||!!mutation.pending}>提交</Button><Button type="button" variant="outline" disabled={mutation.busy||!!mutation.pending} onClick={()=>setDraft(null)}>放弃本次填写</Button></div></form>}
 {pending.map(row=><article className="cw-transfer" key={row.id}><b>{customerName(row.customerId)} · 待 {feed.sales.find(m=>m.id===row.to)?.name||'指定销售'} 接收</b><p>{row.reason}</p><div className="cw-actions">{row.to===data.me.id&&<Button disabled={!!draft} onClick={()=>begin('accept',row.customerId,row)}>我已核对并接收</Button>}{(feed.canApprove||row.from===data.me.id)&&<Button variant="outline" disabled={!!draft} onClick={()=>begin('cancel-handoff',row.customerId,row)}>取消交接</Button>}</div></article>)}
 {poolRequests.map(row=><article className="cw-transfer" key={row.id}><b>{customerName(row.customerId)} · 待确认移入公海</b><p>{row.reason} · {row.basis}</p><div className="cw-actions">{feed.canApprove&&<><Button disabled={!!draft} onClick={()=>begin('pool-approve',row.customerId,row)}>确认移入公海</Button><Button variant="outline" disabled={!!draft} onClick={()=>begin('pool-reject',row.customerId,row)}>驳回申请</Button></>}{(feed.canApprove||row.actorId===data.me.id)&&<Button variant="outline" disabled={!!draft} onClick={()=>begin('pool-withdraw',row.customerId,row)}>撤回申请</Button>}</div></article>)}
 {!customer&&feed.pool.map(row=><article className="cw-transfer" key={row.id}><b>{row.customerCode||'待核查'} · {row.customer}</b><p>{row.country||'国家待核查'} · {row.grade} · 入公海 {time(row.poolAt)}</p>{data.me.role==='sales'&&<Button variant="outline" disabled={!!draft} onClick={()=>begin('claim',row.id)}>申请领取</Button>}</article>)}
 {claims.map(row=><article className="cw-transfer" key={row.id}><b>{customerName(row.customerId)} · {row.actor} 申请领取</b><p>{row.reason} · 下一步 {row.next} · {row.nextDate}</p>{feed.canApprove?<Button disabled={!!draft} onClick={()=>begin('claim-approve',row.customerId,row)}>批准领取并授权</Button>:<span>等待管理员确认</span>}</article>)}
 {!pending.length&&!poolRequests.length&&!claims.length&&(customer||!feed.pool.length)&&<p className="cw-muted">暂无待处理的交接或申请。</p>}</section>;
}
