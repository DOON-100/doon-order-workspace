'use client';
import {useMemo} from 'react';
import {AlertTriangle,ArrowUpRight,CheckCircle2,Clock,FileCheck2,Layers,UserCheck,Users} from 'lucide-react';

export type BoardFocus=''|'overdue'|'due-soon'|'future'|'no-deadline'|'pending-approval'|'unassigned';

export type BoardDrawing={
 id:string;
 customerCode:string;
 drawingType:string;
 newCount:number|null;
 revisionCount:number|null;
 assigneeId:string;
 assignee:string;
 assignees?:{id:string;name:string}[];
 deadline:string;
 completedDate:string;
 approval:string;
 status:string;
 sheetStatus?:'⌛️'|'❗❗';
 source?:{rawColumns?:Record<string,string|number>};
};

export type SopBoardSummary={pending:number;loaded:boolean;failed:boolean};

const ISO_DATE=/^\d{4}-\d{2}-\d{2}$/;
const UNASSIGNED='__unassigned__';
const UNNAMED_TYPE='__unnamed_type__';
const UNNAMED_CUSTOMER='__unnamed_customer__';

export function boardToday(){
 return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
}

function addDays(isoDate:string,days:number){
 const [year,month,day]=isoDate.split('-').map(Number);
 const date=new Date(Date.UTC(year,month-1,day+days));
 return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}

export function drawingSheetStatus(r:BoardDrawing){
 return r.approval==='通过'?'✅已完成':r.sheetStatus||((r.source?.rawColumns?.['状态']==='❗❗')?'❗❗':'⌛️');
}

export function drawingUnfinished(r:BoardDrawing){
 return r.approval!=='通过'&&!['已完成','已交接','已取消'].includes(r.status);
}

export function drawingPeopleList(r:BoardDrawing){
 return r.assignees?.length?r.assignees:r.assignee?[{id:r.assigneeId,name:r.assignee}]:[];
}

export function matchesBoardFocus(r:BoardDrawing,focus:BoardFocus,today:string){
 if(!focus)return true;
 if(!drawingUnfinished(r))return false;
 const dueSoonLimit=addDays(today,3);
 if(focus==='overdue')return ISO_DATE.test(r.deadline)&&r.deadline<today;
 if(focus==='due-soon')return ISO_DATE.test(r.deadline)&&r.deadline>=today&&r.deadline<=dueSoonLimit;
 if(focus==='future')return ISO_DATE.test(r.deadline)&&r.deadline>dueSoonLimit;
 if(focus==='no-deadline')return !ISO_DATE.test(r.deadline);
 if(focus==='pending-approval')return Boolean(r.completedDate?.trim());
 if(focus==='unassigned')return drawingPeopleList(r).length===0;
 return true;
}

export function boardFocusLabel(focus:BoardFocus){
 if(focus==='overdue')return '已逾期';
 if(focus==='due-soon')return '3天内到期';
 if(focus==='future')return '正常排期';
 if(focus==='no-deadline')return '待排期（无截止日）';
 if(focus==='pending-approval')return '待审批确认';
 if(focus==='unassigned')return '待分配';
 return '';
}

export function EngineeringDrawingBoards({
 records,
 queue,
 boardFocus,
 owner,
 type,
 customerFilter,
 showBoards,
 sopSummary,
 onSelectQueue,
 onSelectFocus,
 onSelectOwner,
 onSelectType,
 onSelectCustomer,
 onOpenSop,
}:{
 records:BoardDrawing[];
 queue:string;
 boardFocus:BoardFocus;
 owner:string;
 type:string;
 customerFilter:string;
 showBoards:boolean;
 sopSummary?:SopBoardSummary;
 onSelectQueue:(q:string)=>void;
 onSelectFocus:(focus:BoardFocus)=>void;
 onSelectOwner:(name:string)=>void;
 onSelectType:(name:string)=>void;
 onSelectCustomer:(code:string)=>void;
 onOpenSop?:()=>void;
}){
 const today=boardToday();
 const dueSoonLimit=useMemo(()=>addDays(today,3),[today]);

 const stats=useMemo(()=>{
  const open=records.filter(drawingUnfinished);
  let urgent=0,overdue=0,dueSoon=0,future=0,noDeadline=0,pendingApproval=0,unassigned=0,newTotal=0,revTotal=0;
  const ownerMap=new Map<string,{key:string;label:string;count:number;risk:number;models:number}>();
  const typeMap=new Map<string,{key:string;label:string;count:number;models:number}>();
  const customerMap=new Map<string,{key:string;label:string;count:number;risk:number;models:number}>();

  for(const r of open){
   const isUrgent=drawingSheetStatus(r)==='❗❗';
   const hasDeadline=ISO_DATE.test(r.deadline);
   const isOver=hasDeadline&&r.deadline<today;
   const isSoon=hasDeadline&&r.deadline>=today&&r.deadline<=dueSoonLimit;
   const isRisk=isUrgent||isOver;
   const nCount=Number(r.newCount)||0;
   const rCount=Number(r.revisionCount)||0;
   const models=nCount+rCount;

   if(isUrgent)urgent++;
   if(isOver)overdue++;
   else if(isSoon)dueSoon++;
   else if(hasDeadline)future++;
   else noDeadline++;
   if(r.completedDate?.trim())pendingApproval++;
   newTotal+=nCount;
   revTotal+=rCount;

   const people=drawingPeopleList(r);
   if(!people.length){
    unassigned++;
    const prev=ownerMap.get(UNASSIGNED)||{key:UNASSIGNED,label:'待分配',count:0,risk:0,models:0};
    prev.count++;if(isRisk)prev.risk++;prev.models+=models;
    ownerMap.set(UNASSIGNED,prev);
   }else{
    for(const person of people){
     const name=person.name.trim();
     if(!name)continue;
     const prev=ownerMap.get(name)||{key:name,label:name,count:0,risk:0,models:0};
     prev.count++;if(isRisk)prev.risk++;prev.models+=models;
     ownerMap.set(name,prev);
    }
   }

   const typeKey=r.drawingType?.trim()||UNNAMED_TYPE;
   const typeLabel=r.drawingType?.trim()||'未填类型';
   const prevType=typeMap.get(typeKey)||{key:typeKey,label:typeLabel,count:0,models:0};
   prevType.count++;prevType.models+=models;
   typeMap.set(typeKey,prevType);

   const custKey=r.customerCode?.trim()||UNNAMED_CUSTOMER;
   const custLabel=r.customerCode?.trim()||'未填客户编号';
   const prevCust=customerMap.get(custKey)||{key:custKey,label:custLabel,count:0,risk:0,models:0};
   prevCust.count++;if(isRisk)prevCust.risk++;prevCust.models+=models;
   customerMap.set(custKey,prevCust);
  }

  const owners=[...ownerMap.values()].sort((a,b)=>b.count-a.count||b.risk-a.risk||a.label.localeCompare(b.label,'zh-CN'));
  const types=[...typeMap.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'zh-CN'));
  const customers=[...customerMap.values()].sort((a,b)=>b.count-a.count||b.risk-a.risk||a.label.localeCompare(b.label,'zh-CN')).slice(0,6);

  return {
   openCount:open.length,
   urgent,
   overdue,
   dueSoon,
   future,
   noDeadline,
   pendingApproval,
   unassigned,
   newTotal,
   revTotal,
   owners,
   types,
   customers,
   maxOwner:Math.max(1,...owners.map(x=>x.count)),
   maxType:Math.max(1,...types.map(x=>x.count)),
   maxCustomer:Math.max(1,...customers.map(x=>x.count)),
  };
 },[records,today,dueSoonLimit]);

 const toggleFocus=(next:BoardFocus)=>{
  if(boardFocus===next){onSelectFocus('');}
  else{onSelectQueue('未完成');onSelectFocus(next);}
 };

 return <div className="ed-board-stack">
  <div className="ed-kpi-strip" role="region" aria-label="画图核心指标">
   <button type="button" className={'ed-kpi-card'+(queue==='未完成'&&!boardFocus?' selected':'')} aria-pressed={queue==='未完成'&&!boardFocus} onClick={()=>{onSelectQueue('未完成');onSelectFocus('');}}>
    <span className="ed-kpi-label"><Layers size={14} aria-hidden="true"/>未完成任务</span>
    <strong>{stats.openCount}</strong>
    <small>{stats.newTotal||stats.revTotal?`新款 ${stats.newTotal} · 改图 ${stats.revTotal}`:'默认跟进未结束需求'}</small>
   </button>
   <button type="button" className={'ed-kpi-card tone-warn'+(queue==='❗❗'&&!boardFocus?' selected':'')} aria-pressed={queue==='❗❗'&&!boardFocus} onClick={()=>{onSelectQueue(queue==='❗❗'?'未完成':'❗❗');onSelectFocus('');}}>
    <span className="ed-kpi-label"><AlertTriangle size={14} aria-hidden="true"/>❗❗ 需处理</span>
    <strong>{stats.urgent}</strong>
    <small>加急或重点异常任务</small>
   </button>
   <button type="button" className={'ed-kpi-card'+(stats.overdue>0?' tone-danger':'')+(boardFocus==='overdue'?' selected':'')} aria-pressed={boardFocus==='overdue'} onClick={()=>toggleFocus('overdue')}>
    <span className="ed-kpi-label"><Clock size={14} aria-hidden="true"/>已逾期</span>
    <strong>{stats.overdue}</strong>
    <small>{stats.dueSoon>0?`3天内到期 ${stats.dueSoon} 项`:'按截止日期实时统计'}</small>
   </button>
   <button type="button" className={'ed-kpi-card tone-info'+(boardFocus==='pending-approval'?' selected':'')} aria-pressed={boardFocus==='pending-approval'} onClick={()=>toggleFocus('pending-approval')}>
    <span className="ed-kpi-label"><CheckCircle2 size={14} aria-hidden="true"/>待审批确认</span>
    <strong>{stats.pendingApproval}</strong>
    <small>已填完成日期待勾选</small>
   </button>
   <button type="button" className={'ed-kpi-card'+(boardFocus==='unassigned'?' selected':'')} aria-pressed={boardFocus==='unassigned'} onClick={()=>toggleFocus('unassigned')}>
    <span className="ed-kpi-label"><UserCheck size={14} aria-hidden="true"/>待分配</span>
    <strong>{stats.unassigned}</strong>
    <small>尚未指定画图人员</small>
   </button>
   {onOpenSop&&<button type="button" className={'ed-kpi-card ed-kpi-sop'+(sopSummary?.loaded&&sopSummary.pending>0?' tone-warn':'')} onClick={onOpenSop}>
    <span className="ed-kpi-label"><FileCheck2 size={14} aria-hidden="true"/>MES 待上传 SOP</span>
    <strong>{sopSummary?.failed?'!':sopSummary?.loaded?sopSummary.pending:'…'}</strong>
    <small className="ed-kpi-link">{sopSummary?.failed?'读取失败，点击查看':'点击切换 SOP 闭环'}<ArrowUpRight size={13} aria-hidden="true"/></small>
   </button>}
  </div>

  {showBoards&&<div className="ed-boards-grid" role="region" aria-label="画图数据分析看板">
   <section className="panel ed-board-card" aria-label="画图人员负荷看板">
    <header className="ed-board-head">
     <div><h3><Users size={15} aria-hidden="true"/>画图人员负荷</h3><p>按未完成单数排行，点击人员筛选下表</p></div>
     <span className="ed-board-badge">{stats.owners.length} 组</span>
    </header>
    {!stats.owners.length?<p className="ed-board-empty">当前没有未完成的画图任务。</p>:<div className="ed-bar-list">
     {stats.owners.map(item=>{
      const active=item.key===UNASSIGNED?boardFocus==='unassigned':owner===item.key;
      const pct=Math.max(6,Math.round((item.count/stats.maxOwner)*100));
      return <button type="button" key={item.key} className={'ed-bar-row'+(active?' selected':'')} aria-pressed={active} onClick={()=>{
       if(item.key===UNASSIGNED){onSelectOwner('');toggleFocus('unassigned');}
       else{if(boardFocus==='unassigned')onSelectFocus('');onSelectQueue('未完成');onSelectOwner(owner===item.key?'':item.key);}
      }}>
       <div className="ed-bar-top">
        <span className="ed-bar-name">{item.label}{item.risk>0&&<em className="ed-risk-pill">{item.risk} 急/逾</em>}</span>
        <span className="ed-bar-val"><strong>{item.count}</strong> 单{item.models>0?<small> · {item.models} 款</small>:null}</span>
       </div>
       <div className="ed-bar-track"><div className={'ed-bar-fill'+(item.risk>0?' risk':'')} style={{width:`${pct}%`}}/></div>
      </button>;
     })}
    </div>}
   </section>

   <section className="panel ed-board-card" aria-label="画图类型分布看板">
    <header className="ed-board-head">
     <div><h3><Layers size={15} aria-hidden="true"/>画图类型分布</h3><p>未完成任务按类型统计，点击筛选下表</p></div>
     <span className="ed-board-badge">{stats.openCount} 单</span>
    </header>
    {!stats.types.length?<p className="ed-board-empty">当前没有未完成的画图任务。</p>:<div className="ed-bar-list">
     {stats.types.map(item=>{
      const selectable=item.key!==UNNAMED_TYPE;
      const active=selectable&&type===item.key;
      const share=stats.openCount?Math.round((item.count/stats.openCount)*100):0;
      const pct=Math.max(6,Math.round((item.count/stats.maxType)*100));
      return <button type="button" key={item.key} disabled={!selectable} className={'ed-bar-row'+(active?' selected':'')} aria-pressed={active} onClick={()=>{
       if(!selectable)return;
       onSelectQueue('未完成');
       onSelectType(type===item.key?'':item.key);
      }}>
       <div className="ed-bar-top">
        <span className="ed-bar-name">{item.label}<small className="ed-bar-share">{share}%</small></span>
        <span className="ed-bar-val"><strong>{item.count}</strong> 单{item.models>0?<small> · {item.models} 款</small>:null}</span>
       </div>
       <div className="ed-bar-track"><div className="ed-bar-fill type" style={{width:`${pct}%`}}/></div>
      </button>;
     })}
    </div>}
   </section>

   <section className="panel ed-board-card" aria-label="交期风险与重点客户看板">
    <header className="ed-board-head">
     <div><h3><Clock size={15} aria-hidden="true"/>交期风险与重点客户</h3><p>点击交期分桶或客户编号联动筛选</p></div>
    </header>
    <div className="ed-deadline-buckets">
     {([
      ['overdue','已逾期',stats.overdue,'danger'],
      ['due-soon','3天内到期',stats.dueSoon,'warn'],
      ['future','正常排期',stats.future,'normal'],
      ['no-deadline','待排期',stats.noDeadline,'muted'],
     ] as const).map(([key,label,count,tone])=>
      <button type="button" key={key} className={`ed-bucket tone-${tone}${boardFocus===key?' selected':''}`} aria-pressed={boardFocus===key} onClick={()=>toggleFocus(key)}>
       <span>{label}</span>
       <strong>{count}</strong>
      </button>
     )}
    </div>
    <div className="ed-customer-rank">
     <div className="ed-subhead"><span>积压客户 Top {stats.customers.length||0}</span><span>未完成单数</span></div>
     {!stats.customers.length?<p className="ed-board-empty">暂无未完成客户任务。</p>:<div className="ed-customer-list">
      {stats.customers.map(item=>{
       const selectable=item.key!==UNNAMED_CUSTOMER;
       const active=selectable&&customerFilter===item.key;
       const pct=Math.max(8,Math.round((item.count/stats.maxCustomer)*100));
       return <button type="button" key={item.key} disabled={!selectable} className={'ed-bar-row compact'+(active?' selected':'')} aria-pressed={active} onClick={()=>{
        if(!selectable)return;
        onSelectQueue('未完成');
        onSelectCustomer(customerFilter===item.key?'':item.key);
       }}>
        <div className="ed-bar-top">
         <span className="ed-bar-name">{item.label}{item.risk>0&&<em className="ed-risk-pill">{item.risk} 急/逾</em>}</span>
         <span className="ed-bar-val"><strong>{item.count}</strong> 单</span>
        </div>
        <div className="ed-bar-track"><div className={'ed-bar-fill'+(item.risk>0?' risk':'')} style={{width:`${pct}%`}}/></div>
       </button>;
      })}
     </div>}
    </div>
   </section>
  </div>}
 </div>;
}
