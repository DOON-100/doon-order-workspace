'use client';
import {useQuery} from '@tanstack/react-query';
import {ArrowRight} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {dateTime} from './ui';
import {engineeringDataQuery} from './engineering-data-query';
import type {DrawingData} from './engineering-drawing-panel';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {Data} from './workspace';

type DrawingItem=DrawingData['records'][number];

function isAssignedToMe(r:DrawingItem,me:Data['me']){
 if(r.approval==='通过'||['已完成','已交接','已取消','待审核'].includes(r.status))return false;
 if(r.assigneeId&&r.assigneeId===me.id)return true;
 const myName=(me.name||'').trim();
 if(r.assignees?.length){
  return r.assignees.some(p=>p.id===me.id||(!!myName&&p.name.trim()===myName));
 }
 if(!myName||!r.assignee)return false;
 return r.assignee.split('、').some(part=>part.trim()===myName);
}

export function EngineeringDrawingTasksPanel({data,onNavigate}:{data:Data;onNavigate:WorkspaceNavigate}){
 const eligible=data.me.active&&(data.me.role==='admin'||!!data.me.departments?.includes('engineering')||!!data.me.departments?.includes('engineering_review'));
 const query=useQuery({...engineeringDataQuery<DrawingData>(data.me.id,'drawing-data'),enabled:eligible});
 if(!eligible||!query.data)return null;

 const pendingReview=query.data.canToggleApproval
  ?query.data.records.filter(r=>r.status==='待审核'&&r.approval!=='通过')
  :[];
 const myAssigned=query.data.records.filter(r=>isAssignedToMe(r,data.me));
 if(!pendingReview.length&&!myAssigned.length)return null;

 return <>
  {pendingReview.length>0&&<section className="project-collaboration panel" aria-label="工程画图待审批" style={{marginBottom:18}}>
   <header className="pc-heading">
    <div>
     <h2>工程画图待审批 <span className="pill amber" style={{marginLeft:6}}>{pendingReview.length} 条</span></h2>
     <p>画图组已提交审核的需求，点击可直接跳转到工程画图跟进表执行通过或退回。</p>
    </div>
    <Button variant="outline" size="sm" onClick={()=>onNavigate('engineering-drawings',{tab:'drawing'})}>进入画图跟进表 <ArrowRight size={14}/></Button>
   </header>
   <div className="pc-task-list">
    {pendingReview.map(r=>(
     <article key={r.id} className="pc-task">
      <div className="pc-task-head">
       <strong>{r.customerCode||'未填客户编号'} · {r.drawingType||'画图需求'}</strong>
       <span className="pill blue">待审批</span>
      </div>
      <p>款号：{r.modelNo||'—'} · 画图人员：{r.assignee||'—'}</p>
      <p>完成日期：{r.completedDate||'—'}{r.deadline?` · 截止日期：${r.deadline}`:''}</p>
      {(r.submittedBy||r.submittedAt)&&<p>提交审核：{r.submittedBy||'画图组'}{r.submittedAt?` · ${dateTime(r.submittedAt)}`:''}</p>}
      {r.drawingNotes&&<p>{r.drawingNotes}</p>}
      <Button variant="outline" size="sm" onClick={()=>onNavigate('engineering-drawings',{tab:'drawing',recordId:r.id})}>前往审批 <ArrowRight size={14}/></Button>
     </article>
    ))}
   </div>
  </section>}

  {myAssigned.length>0&&<section className="project-collaboration panel" aria-label="指派给我的画图任务" style={{marginBottom:18}}>
   <header className="pc-heading">
    <div>
     <h2>指派给我的画图任务 <span className="pill blue" style={{marginLeft:6}}>{myAssigned.length} 条</span></h2>
     <p>已分配给你的未完成画图需求，点击可跳转到画图跟进表查看与处理。</p>
    </div>
    <Button variant="outline" size="sm" onClick={()=>onNavigate('engineering-drawings',{tab:'drawing'})}>进入画图跟进表 <ArrowRight size={14}/></Button>
   </header>
   <div className="pc-task-list">
    {myAssigned.map(r=>(
     <article key={r.id} className="pc-task">
      <div className="pc-task-head">
       <strong>{r.customerCode||'未填客户编号'} · {r.drawingType||'画图需求'}</strong>
       <span className="pill">已指派</span>
      </div>
      <p>款号：{r.modelNo||'—'}{r.deadline?` · 截止日期：${r.deadline}`:''}</p>
      <Button variant="outline" size="sm" onClick={()=>onNavigate('engineering-drawings',{tab:'drawing',recordId:r.id})}>前往画图跟进表 <ArrowRight size={14}/></Button>
     </article>
    ))}
   </div>
  </section>}
 </>;
}
