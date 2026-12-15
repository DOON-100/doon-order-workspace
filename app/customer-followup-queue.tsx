'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowLeft,ListChecks} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {customerPoolEligibility,customerReminder,workflowToday} from '@/lib/customer-workflow';
import type {WorkspaceNavigate,WorkspaceNavigationContext} from '@/lib/handoff-navigation';
import type {Data} from './workspace';
import {Field,request} from './ui';
import {useDirtyChange} from './use-dirty-change';
import {ExcelTable} from './excel-table';
import {CustomerFollowupPanel} from './customer-workflow-panel';
import {CustomerWorkflowTasks} from './customer-workflow-tasks';
import {
 bucket,grade,isPriorityCustomer,owner,sourceAllowed,CustomerFilters,CustomerCode,useCustomerFilters,useCustomerSources,
 type CustomerWorkflowSummary,type FollowupFeed,type ServiceFeed,
} from './customer-directory-shared';
import './styles/customer-followup-queue.css';

type Props={data:Data;onNavigate:WorkspaceNavigate;onDirtyChange:(dirty:boolean)=>void;initialContext?:WorkspaceNavigationContext};
type Reference={title:string;text:string;due:string;updated:string;source:'项目跟进'|'客服记录'};
const reminders=['今日跟进','已逾期','重点逾期','已安排','待安排','已暂停'];

function queueRows(data:Data,summaries:CustomerWorkflowSummary[],service:ServiceFeed|undefined,projects:FollowupFeed|undefined,today:string){
 const workflows=new Map(summaries.map(row=>[row.id,row]));
 const references=new Map<string,Reference>();
 const accounts=data.customerAccounts||[];
 const byId=new Map(accounts.map(row=>[row.id,row]));
 function consider(customerId:string,feed:FollowupFeed|ServiceFeed,item:Reference){
  const customer=byId.get(customerId),prior=references.get(customerId);
  if(!customer||prior&&(prior.due||'9999')<=(item.due||'9999'))return;
  if(sourceAllowed(customer,feed,data))references.set(customerId,item);
 }
 if(projects)for(const row of projects.followups){
  if(!['done','cancelled','completed'].includes(row.status))consider(row.customerId,projects,{source:'项目跟进',title:row.title,text:row.nextAction,due:row.followUpDate,updated:row.updatedAt});
 }
 if(service)for(const row of service.records){
  if(row.status==='open'&&row.type!=='customer_profile'&&row.type!=='receivable'){
   consider(row.customerId,service,{source:'客服记录',title:row.title,text:row.description,due:row.nextFollowUp||row.dueDate,updated:row.updatedAt});
  }
 }
 return accounts.flatMap(customer=>{
  const summary=workflows.get(customer.id),reference=references.get(customer.id);
  if(!summary&&!reference)return [];
  const status=summary?customerReminder(summary.workflow,today):'仅关联事项';
  return [{customer,summary,status,reference}];
 });
}

export function CustomerFollowupQueue({data,onNavigate,onDirtyChange,initialContext}:Props){
 const customerId=initialContext?.customerId||'',tasks=initialContext?.tab==='tasks';
 const canUseTasks=data.me.active&&['admin','sales','clerk','pmc'].includes(data.me.role);
 const [dirty,setDirty]=useState(false),[reminder,setReminder]=useState('');
 useDirtyChange(dirty,onDirtyChange);
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{
  heading.current?.focus({preventScroll:true});
  window.scrollTo({top:0,behavior:'instant'});
 },[customerId,tasks]);
 const open=(context?:WorkspaceNavigationContext)=>onNavigate('customer-followup-queue',context);
 const list=data.me.active&&!customerId&&!tasks;
 const {workflows,service}=useCustomerSources(data,list);
 const projects=useQuery<FollowupFeed>({
  queryKey:['directory-followup',data.me.id,data.revision],enabled:list,
  queryFn:({signal})=>request('customer-project-followup-data',undefined,{signal}),retry:false,
 });
 const today=workflowToday();
 const rows=useMemo(()=>list?queueRows(data,workflows.isError?[]:workflows.data?.customers||[],
  service.isError?undefined:service.data,projects.isError?undefined:projects.data,today):[],
  [list,data,workflows.data,workflows.isError,service.data,service.isError,projects.data,projects.isError,today]);
 const accounts=useMemo(()=>rows.map(row=>row.customer),[rows]);
 const model=useCustomerFilters(accounts);
 if(customerId||tasks){
  const customer=data.customerAccounts?.find(row=>row.id===customerId);
  const unavailable=!data.me.active||!!customerId&&!customer||tasks&&!canUseTasks;
  return <div className="customer-directory customer-followup-queue">
   <header className="directory-title">
    <div>
     <Button type="button" size="sm" variant="ghost" disabled={dirty} onClick={()=>open()}><ArrowLeft/>返回跟进清单</Button>
     <h2 ref={heading} tabIndex={-1}>{!unavailable&&customer?customer.customer:tasks?'客户任务':'客户跟进'}</h2>
     {!unavailable&&customer&&<p>{customer.customerCode||'编号待核查'} · 客户经理 {owner(customer)}</p>}
    </div>
    {!unavailable&&customer&&customer.active&&canUseTasks&&<Button type="button" variant="outline" disabled={dirty}
     onClick={()=>open(tasks?{customerId}:{customerId,tab:'tasks'})}>{tasks?'跟进详情':'该客户的任务'}</Button>}
   </header>
   {dirty&&<p className="directory-note" role="status">请先保存或放弃当前编辑，再切换页面。</p>}
   {unavailable?<p className="directory-warning" role="alert">当前账号或工作组无法查看指定客户或任务。</p>
    :tasks?<CustomerWorkflowTasks key={customerId} data={data} customerId={customerId} initialTaskId={initialContext?.recordId} onDirtyChange={setDirty}/>
    :customer&&<CustomerFollowupPanel key={customer.id} data={data} customer={customer} onDirtyChange={setDirty}/>}
  </div>;
 }
 const visible=rows.filter(({customer,status})=>model.matches(customer)&&
  (!reminder||(reminder==='重点逾期'?status==='已逾期'&&isPriorityCustomer(customer):status===reminder)));
 const pending=list&&(workflows.isPending||projects.isPending||service.isPending);
 const failed=[workflows,projects,service].filter(query=>query.isError);
 return <div className="customer-directory customer-followup-queue">
  <header className="directory-title">
   <h2 ref={heading} tabIndex={-1}>客户跟进</h2>
   {canUseTasks&&<Button type="button" variant="outline" onClick={()=>open({tab:'tasks'})}><ListChecks/>客户任务</Button>}
  </header>
  <CustomerFilters model={model} searchLabel="筛选跟进客户" onReset={()=>setReminder('')}>
   <Field label="跟进队列"><select aria-label="跟进队列" value={reminder} onChange={e=>setReminder(e.target.value)}>
    <option value="">全部</option>{reminders.map(label=><option key={label}>{label}</option>)}
   </select></Field>
  </CustomerFilters>
  {!!failed.length&&<div className="directory-warning" role="alert">
   {[workflows.isError&&'客户跟进',projects.isError&&'项目跟进',service.isError&&'客服记录'].filter(Boolean).join('、')}读取失败，仅显示其余可见记录。
   <Button type="button" variant="outline" size="sm" onClick={()=>failed.forEach(query=>void query.refetch())}>重试读取</Button>
  </div>}
  <p className="directory-note" role="status">{pending?'正在读取跟进安排和关联事项…':visible.length+' 位客户'}</p>
  <section className="directory-table" aria-label="客户跟进清单">
   <ExcelTable>
    <thead><tr>{['客户编号','客户名称','跟进提醒','下次日期','下一步','客户经理','客户等级','客户分组','开发阶段','最近关联事项','订单情况','公海审核依据'].map(label=><th key={label}>{label}</th>)}</tr></thead>
    <tbody>{visible.map(({customer,summary,status,reference})=>{
     const workflow=summary?.workflow,profile=summary?.profile.fields;
     const eligibility=profile&&customerPoolEligibility(profile,today);
     const detail=()=>open({customerId:customer.id});
     return <tr key={customer.id}>
      <td><CustomerCode customer={customer}/></td>
      <td>{summary?<div className="followup-customer">
       <Button type="button" variant="link" className="h-auto whitespace-normal break-all p-0 text-left" onClick={detail}>{customer.customer}</Button>
       <Button type="button" data-excel-ui="" variant="outline" size="xs" onClick={detail}>跟进详情</Button>
      </div>:customer.customer}</td>
      <td><strong data-reminder={status}>{status}</strong></td>
      <td>{workflow?.nextDate||'—'}</td>
      <td><div className="followup-text">{workflow?.next||'—'}</div>{workflow?.updatedAt&&<small>更新于 {workflow.updatedAt.slice(0,10)}</small>}</td>
      <td>{owner(customer)}</td>
      <td><span className="directory-grade">{grade(customer)}</span>{customer.directory?.focus===true&&<small>重点关注</small>}</td>
      <td>{bucket(customer)}</td>
      <td>{profile?.stage||'—'}</td>
      <td>{reference?<details className="followup-text">
       <summary>{reference.source} · {reference.title}</summary>
       <p>{reference.text||'暂无说明'}</p>
       <small>{reference.due||'日期待安排'}{reference.updated&&' · 更新于 '+reference.updated.slice(0,10)}</small>
      </details>:pending?'正在读取…':'—'}</td>
      <td>{profile?.orderHistory||'—'}{profile?.lastOrderOn&&<small>最后订单 {profile.lastOrderOn}</small>}</td>
      <td>{eligibility?<>{eligibility.status}{eligibility.start&&<small>{eligibility.basis} {eligibility.start}</small>}{eligibility.due&&<small>两年日期 {eligibility.due}</small>}</>:'—'}</td>
     </tr>;
    })}{!visible.length&&<tr><td colSpan={12} className="directory-empty">{pending?'正在读取…':failed.length?'当前已读取的来源没有匹配客户。':'没有符合条件的跟进客户'}</td></tr>}</tbody>
   </ExcelTable>
  </section>
 </div>;
}
