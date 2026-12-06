'use client';
import {useQuery} from '@tanstack/react-query';
import {ArrowRight} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {dateTime} from './ui';
import {engineeringDataQuery} from './engineering-data-query';
import type {DrawingData} from './engineering-drawing-panel';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {Data} from './workspace';

export function EngineeringDrawingTasksPanel({data,onNavigate}:{data:Data;onNavigate:WorkspaceNavigate}){
 const eligible=data.me.active&&(data.me.role==='admin'||!!data.me.departments?.includes('engineering')||!!data.me.departments?.includes('engineering_review'));
 const query=useQuery({...engineeringDataQuery<DrawingData>(data.me.id,'drawing-data'),enabled:eligible});
 if(!eligible||!query.data?.canToggleApproval)return null;
 const pending=query.data.records.filter(r=>r.status==='待审核'&&r.approval!=='通过');
 if(!pending.length)return null;

 return <section className="project-collaboration panel" aria-label="工程画图待审批" style={{marginBottom:18}}>
  <header className="pc-heading">
   <div>
    <h2>工程画图待审批 <span className="pill amber" style={{marginLeft:6}}>{pending.length} 条</span></h2>
    <p>画图组已提交审核的需求，点击可直接跳转到工程画图跟进表执行通过或退回。</p>
   </div>
   <Button variant="outline" size="sm" onClick={()=>onNavigate('engineering-drawings',{tab:'drawing'})}>进入画图跟进表 <ArrowRight size={14}/></Button>
  </header>
  <div className="pc-task-list">
   {pending.map(r=>(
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
 </section>;
}
