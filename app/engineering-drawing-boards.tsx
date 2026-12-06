'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent,type MouseEvent as ReactMouseEvent,type ReactNode} from 'react';
import {ArrowUpRight,ChevronDown,ChevronUp,EyeOff,LayoutGrid,MoreHorizontal,RotateCcw} from 'lucide-react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover,PopoverTrigger} from '@/components/ui/popover';
import {Button} from '@/components/ui/button';

export type BoardFocus=''|'overdue'|'due-soon'|'future'|'no-deadline'|'pending-approval'|'unassigned';
type TimeRange='1m'|'3m'|'1y'|'all';
type MetricMode='rows'|'models';
type CardTier='severe'|'warn'|'soon';
type WidgetId='kpis'|'assignee'|'health'|'drawingType'|'customer'|'requester'|'deadlineWall';

type WidgetLayout={
 id:WidgetId;
 span:number; // 12-column grid span (3..12)
 height?:number; // optional custom px height
 hidden?:boolean;
};

export type BoardDrawing={
 id:string;
 customerCode:string;
 drawingType:string;
 requestedDate:string;
 newCount:number|null;
 revisionCount:number|null;
 requester:string;
 modelNo:string;
 drawingNotes:string;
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

export type BoardFilterJump={
 queue?:string;
 boardFocus?:BoardFocus;
 owner?:string;
 type?:string;
 customerFilter?:string;
 requesterFilter?:string;
 search?:string;
};

const ISO_DATE=/^\d{4}-\d{2}-\d{2}$/;
const UNASSIGNED='__unassigned__';
const UNNAMED_TYPE='__unnamed_type__';
const UNNAMED_CUSTOMER='__unnamed_customer__';
const UNNAMED_REQUESTER='__unnamed_requester__';
const LAYOUT_STORAGE_PREFIX='doon:engineering-drawing-dashboard-layout:v1:';

const WIDGET_LABELS:Record<WidgetId,string>={
 kpis:'核心健康指标 KPI',
 assignee:'画图人员负荷与加急/逾期',
 health:'交期健康占比',
 drawingType:'画图类型分布',
 customer:'积压客户排行 Top 8',
 requester:'需求者提单分布',
 deadlineWall:'画图交期快速预警看板',
};

const DEFAULT_LAYOUT:WidgetLayout[]=[
 {id:'kpis',span:12},
 {id:'assignee',span:7},
 {id:'health',span:5},
 {id:'drawingType',span:6},
 {id:'customer',span:6},
 {id:'deadlineWall',span:12},
 {id:'requester',span:12,hidden:true},
];

function loadLayout(key:string):WidgetLayout[]{
 if(typeof window==='undefined')return DEFAULT_LAYOUT;
 try{
  const raw=window.localStorage.getItem(key);
  if(!raw)return DEFAULT_LAYOUT;
  const parsed=JSON.parse(raw) as WidgetLayout[];
  if(!Array.isArray(parsed))return DEFAULT_LAYOUT;
  const validIds=new Set<WidgetId>(DEFAULT_LAYOUT.map(w=>w.id));
  const seen=new Set<WidgetId>();
  const merged:WidgetLayout[]=[];
  for(const item of parsed){
   if(!item||!validIds.has(item.id)||seen.has(item.id))continue;
   seen.add(item.id);
   const def=DEFAULT_LAYOUT.find(d=>d.id===item.id)!;
   merged.push({
    id:item.id,
    span:typeof item.span==='number'?Math.max(3,Math.min(12,Math.round(item.span))):def.span,
    height:typeof item.height==='number'&&item.height>=140&&item.height<=960?Math.round(item.height):undefined,
    hidden:Boolean(item.hidden),
   });
  }
  for(const def of DEFAULT_LAYOUT){
   if(!seen.has(def.id))merged.push({...def});
  }
  return merged;
 }catch{
  return DEFAULT_LAYOUT;
 }
}

function isDefaultLayout(layout:WidgetLayout[]):boolean{
 return JSON.stringify(layout)===JSON.stringify(DEFAULT_LAYOUT);
}

export function boardToday(){
 return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
}

function addDays(isoDate:string,days:number){
 const [year,month,day]=isoDate.split('-').map(Number);
 const date=new Date(Date.UTC(year,month-1,day+days));
 return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}

function diffDays(fromIso:string,toIso:string):number{
 const a=Date.parse(`${fromIso}T12:00:00Z`);
 const b=Date.parse(`${toIso}T12:00:00Z`);
 return Math.round((b-a)/86400000);
}

function fmt(n:number):string{
 return n.toLocaleString('zh-CN');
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
 if(focus==='pending-approval')return r.status==='待审核'||Boolean(r.completedDate?.trim());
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

function matchesTimeRange(r:BoardDrawing,range:TimeRange,today:string):boolean{
 if(range==='all')return true;
 const refDate=ISO_DATE.test(r.requestedDate)?r.requestedDate:ISO_DATE.test(r.deadline)?r.deadline:'';
 if(!refDate)return true;
 const days=range==='1m'?31:range==='3m'?93:366;
 return refDate>=addDays(today,-days);
}

function metricValue(r:BoardDrawing,mode:MetricMode):number{
 if(mode==='rows')return 1;
 return (Number(r.newCount)||0)+(Number(r.revisionCount)||0);
}

export function EngineeringDrawingBoards({
 userId,
 records,
 queue,
 boardFocus,
 owner,
 type,
 customerFilter,
 requesterFilter,
 sopSummary,
 onApplyFilter,
 onOpenSop,
}:{
 userId:string;
 records:BoardDrawing[];
 queue:string;
 boardFocus:BoardFocus;
 owner:string;
 type:string;
 customerFilter:string;
 requesterFilter:string;
 sopSummary?:SopBoardSummary;
 onApplyFilter:(filter:BoardFilterJump)=>void;
 onOpenSop?:()=>void;
}){
 const storageKey=`${LAYOUT_STORAGE_PREFIX}${userId}`;
 const collapseKey=`${LAYOUT_STORAGE_PREFIX}collapsed:${userId}`;
 const [timeRange,setTimeRange]=useState<TimeRange>('all');
 const [metric,setMetric]=useState<MetricMode>('rows');
 const [cardTier,setCardTier]=useState<'all'|CardTier>('all');
 const [cardSort,setCardSort]=useState<'days'|'models'>('days');
 const [showAllCards,setShowAllCards]=useState(false);
 const [layout,setLayout]=useState<WidgetLayout[]>(()=>loadLayout(storageKey));
 const [collapsed,setCollapsed]=useState<boolean>(()=>{
  if(typeof window==='undefined')return false;
  try{return window.localStorage.getItem(collapseKey)==='1';}catch{return false;}
 });
 const [draggingId,setDraggingId]=useState<WidgetId|null>(null);
 const [dragOverId,setDragOverId]=useState<WidgetId|null>(null);
 const [resizingId,setResizingId]=useState<WidgetId|null>(null);
 const gridRef=useRef<HTMLDivElement>(null);
 const dragAllowedRef=useRef(false);

 useEffect(()=>{
  setLayout(loadLayout(storageKey));
  try{setCollapsed(window.localStorage.getItem(collapseKey)==='1');}catch{setCollapsed(false);}
 },[storageKey,collapseKey]);

 const toggleCollapsed=useCallback(()=>{
  setCollapsed(prev=>{
   const next=!prev;
   try{
    if(next)window.localStorage.setItem(collapseKey,'1');
    else window.localStorage.removeItem(collapseKey);
   }catch{
    // Ignore storage quota errors.
   }
   return next;
  });
 },[collapseKey]);

 const updateLayout=useCallback((updater:(prev:WidgetLayout[])=>WidgetLayout[])=>{
  setLayout(prev=>{
   const next=updater(prev);
   try{
    if(isDefaultLayout(next))window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey,JSON.stringify(next));
   }catch{
    // Ignore storage quota errors.
   }
   return next;
  });
 },[storageKey]);

 const today=useMemo(()=>boardToday(),[]);
 const dueSoonLimit=useMemo(()=>addDays(today,3),[today]);
 const unit=metric==='rows'?'单':'款';

 const stats=useMemo(()=>{
  const open=records.filter(r=>drawingUnfinished(r)&&matchesTimeRange(r,timeRange,today));
  let openVal=0,urgentRows=0,urgentVal=0,overdueRows=0,overdueVal=0,dueSoonRows=0,dueSoonVal=0;
  let futureRows=0,futureVal=0,noDeadlineRows=0,noDeadlineVal=0;
  let pendingApprovalRows=0,pendingApprovalVal=0,unassignedRows=0,unassignedVal=0;
  let newTotal=0,revTotal=0;

  const ownerMap=new Map<string,{key:string;label:string;total:number;late:number;rows:number}>();
  const typeMap=new Map<string,{key:string;label:string;total:number;late:number;rows:number}>();
  const customerMap=new Map<string,{key:string;label:string;total:number;late:number;rows:number}>();
  const requesterMap=new Map<string,{key:string;label:string;total:number;late:number;rows:number}>();

  for(const r of open){
   const v=metricValue(r,metric);
   const isUrgent=drawingSheetStatus(r)==='❗❗';
   const hasDeadline=ISO_DATE.test(r.deadline);
   const isOver=hasDeadline&&r.deadline<today;
   const isSoon=hasDeadline&&r.deadline>=today&&r.deadline<=dueSoonLimit;
   const isRisk=isUrgent||isOver;

   openVal+=v;
   newTotal+=Number(r.newCount)||0;
   revTotal+=Number(r.revisionCount)||0;

   if(isUrgent){urgentRows++;urgentVal+=v;}
   if(isOver){overdueRows++;overdueVal+=v;}
   else if(isSoon){dueSoonRows++;dueSoonVal+=v;}
   else if(hasDeadline){futureRows++;futureVal+=v;}
   else{noDeadlineRows++;noDeadlineVal+=v;}
   if(r.completedDate?.trim()){pendingApprovalRows++;pendingApprovalVal+=v;}

   const people=drawingPeopleList(r);
   if(!people.length){
    unassignedRows++;unassignedVal+=v;
    const prev=ownerMap.get(UNASSIGNED)||{key:UNASSIGNED,label:'待分配',total:0,late:0,rows:0};
    prev.total+=v;prev.rows++;if(isRisk)prev.late+=v;
    ownerMap.set(UNASSIGNED,prev);
   }else{
    for(const person of people){
     const name=person.name.trim();
     if(!name)continue;
     const prev=ownerMap.get(name)||{key:name,label:name,total:0,late:0,rows:0};
     prev.total+=v;prev.rows++;if(isRisk)prev.late+=v;
     ownerMap.set(name,prev);
    }
   }

   const typeKey=r.drawingType?.trim()||UNNAMED_TYPE;
   const typeLabel=r.drawingType?.trim()||'未填类型';
   const prevType=typeMap.get(typeKey)||{key:typeKey,label:typeLabel,total:0,late:0,rows:0};
   prevType.total+=v;prevType.rows++;if(isRisk)prevType.late+=v;
   typeMap.set(typeKey,prevType);

   const custKey=r.customerCode?.trim()||UNNAMED_CUSTOMER;
   const custLabel=r.customerCode?.trim()||'未填客户编号';
   const prevCust=customerMap.get(custKey)||{key:custKey,label:custLabel,total:0,late:0,rows:0};
   prevCust.total+=v;prevCust.rows++;if(isRisk)prevCust.late+=v;
   customerMap.set(custKey,prevCust);

   const reqKey=r.requester?.trim()||UNNAMED_REQUESTER;
   const reqLabel=r.requester?.trim()||'未填需求者';
   const prevReq=requesterMap.get(reqKey)||{key:reqKey,label:reqLabel,total:0,late:0,rows:0};
   prevReq.total+=v;prevReq.rows++;if(isRisk)prevReq.late+=v;
   requesterMap.set(reqKey,prevReq);
  }

  const byTotal=(a:{total:number;rows:number;label:string},b:{total:number;rows:number;label:string})=>b.total-a.total||b.rows-a.rows||a.label.localeCompare(b.label,'zh-CN');

  const healthBuckets=[
   {key:'future' as const,label:'排期正常',color:'var(--pmc-chart-main)',value:futureVal,rows:futureRows},
   {key:'no-deadline' as const,label:'待填截止日',color:'var(--pmc-chart-muted)',value:noDeadlineVal,rows:noDeadlineRows},
   {key:'overdue' as const,label:'已逾期',color:'var(--pmc-chart-late)',value:overdueVal,rows:overdueRows},
   {key:'due-soon' as const,label:'3天内到期',color:'var(--pmc-chart-safe)',value:dueSoonVal,rows:dueSoonRows},
  ].filter(b=>b.rows>0);

  const warningCards=open
   .filter(r=>ISO_DATE.test(r.deadline)&&diffDays(r.deadline,today)>=-7)
   .map(r=>{
    const urgencyDays=diffDays(r.deadline,today);
    const tier:CardTier=urgencyDays>=7?'severe':urgencyDays>0?'warn':'soon';
    const models=(Number(r.newCount)||0)+(Number(r.revisionCount)||0);
    return {
     id:r.id,
     customerCode:r.customerCode?.trim()||'未填客户编号',
     drawingType:r.drawingType?.trim()||'画图需求',
     modelNo:r.modelNo?.trim()||'—',
     assignee:drawingPeopleList(r).map(p=>p.name).join('、')||'待分配',
     deadline:r.deadline,
     newCount:Number(r.newCount)||0,
     revisionCount:Number(r.revisionCount)||0,
     models,
     urgent:drawingSheetStatus(r)==='❗❗',
     urgencyDays,
     tier,
    };
   });

  return {
   open,
   openRows:open.length,
   openVal,
   urgentRows,urgentVal,
   overdueRows,overdueVal,
   dueSoonRows,dueSoonVal,
   pendingApprovalRows,pendingApprovalVal,
   unassignedRows,unassignedVal,
   newTotal,revTotal,
   healthBuckets,
   warningCards,
   owners:[...ownerMap.values()].sort(byTotal).slice(0,10),
   types:[...typeMap.values()].sort(byTotal).slice(0,8),
   customers:[...customerMap.values()].sort(byTotal).slice(0,8),
   requesters:[...requesterMap.values()].sort(byTotal).slice(0,8),
  };
 },[records,timeRange,metric,today,dueSoonLimit]);

 const visibleCards=useMemo(()=>{
  const filtered=cardTier==='all'?stats.warningCards:stats.warningCards.filter(c=>c.tier===cardTier);
  const sorted=[...filtered].sort((a,b)=>(cardSort==='days'?b.urgencyDays-a.urgencyDays||b.models-a.models:b.models-a.models||b.urgencyDays-a.urgencyDays));
  return {total:sorted.length,items:showAllCards?sorted:sorted.slice(0,24)};
 },[stats.warningCards,cardTier,cardSort,showAllCards]);

 const jumpToTable=useCallback((filter:BoardFilterJump)=>{
  onApplyFilter(filter);
 },[onApplyFilter]);

 const toggleFocus=(next:BoardFocus)=>{
  jumpToTable({queue:'未完成',boardFocus:boardFocus===next?'':next});
 };

 // Drag-and-drop reorder handlers (same contract as PMC dashboard)
 function onDragStart(id:WidgetId,event:DragEvent){
  if(!dragAllowedRef.current){event.preventDefault();return;}
  setDraggingId(id);
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData('text/plain',id);
 }
 function onDragOver(id:WidgetId,event:DragEvent){
  if(!draggingId||draggingId===id)return;
  event.preventDefault();
  event.dataTransfer.dropEffect='move';
  if(dragOverId!==id)setDragOverId(id);
 }
 function onDrop(targetId:WidgetId,event:DragEvent){
  event.preventDefault();
  if(!draggingId||draggingId===targetId){setDraggingId(null);setDragOverId(null);return;}
  updateLayout(prev=>{
   const from=prev.findIndex(w=>w.id===draggingId);
   const to=prev.findIndex(w=>w.id===targetId);
   if(from<0||to<0)return prev;
   const next=[...prev];
   const [moved]=next.splice(from,1);
   next.splice(to,0,moved);
   return next;
  });
  setDraggingId(null);
  setDragOverId(null);
 }

 // Free drag-to-resize (width snaps to 12-col grid, height adjusts smoothly in px)
 function startResize(widget:WidgetLayout,mode:'x'|'y'|'xy',event:ReactMouseEvent){
  event.preventDefault();
  event.stopPropagation();
  const cardEl=(event.currentTarget as HTMLElement).closest('.pmc-dash-widget') as HTMLElement|null;
  const gridEl=gridRef.current;
  if(!cardEl||!gridEl)return;

  const startX=event.clientX;
  const startY=event.clientY;
  const startRect=cardEl.getBoundingClientRect();
  const gridW=Math.max(360,gridEl.getBoundingClientRect().width);
  const colW=gridW/12;
  let latestSpan=widget.span;
  let latestHeight=widget.height??Math.round(startRect.height);

  setResizingId(widget.id);

  const onMove=(e:MouseEvent)=>{
   if(mode==='x'||mode==='xy'){
    const nextW=Math.max(colW*3,startRect.width+(e.clientX-startX));
    latestSpan=Math.max(3,Math.min(12,Math.round(nextW/colW)));
   }
   if(mode==='y'||mode==='xy'){
    latestHeight=Math.max(150,Math.min(920,Math.round(startRect.height+(e.clientY-startY))));
   }
   updateLayout(prev=>prev.map(w=>w.id===widget.id?{...w,span:mode==='y'?w.span:latestSpan,height:mode==='x'?w.height:latestHeight}:w));
  };
  const onUp=()=>{
   setResizingId(null);
   window.removeEventListener('mousemove',onMove);
   window.removeEventListener('mouseup',onUp);
  };
  window.addEventListener('mousemove',onMove);
  window.addEventListener('mouseup',onUp);
 }

 function renderRankList(
  rank:Array<{key:string;label:string;total:number;late:number;rows:number}>,
  activeKey:string,
  onSelect:(key:string)=>void,
  disabledKey?:string,
 ){
  if(!rank.length)return <p className="pmc-dash-empty">当前筛选范围暂无未完成画图数据</p>;
  const max=Math.max(...rank.map(x=>x.total),1);
  return <div className="pmc-dash-hbars">
   {rank.map(item=>{
    const okW=((item.total-item.late)/max)*100;
    const lateW=(item.late/max)*100;
    const disabled=item.key===disabledKey;
    const active=activeKey===item.key;
    return <button
     key={item.key}
     type="button"
     disabled={disabled}
     className={'pmc-dash-hbar'+(active?' is-active':'')}
     title={`点击筛选「${item.label}」对应的 ${fmt(item.rows)} 单`}
     onClick={()=>onSelect(item.key)}
    >
     <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
     <span className="pmc-dash-hbar-track">
      <span className="seg-ok" style={{width:`${okW}%`}}/>
      <span className="seg-late" style={{width:`${lateW}%`}}/>
     </span>
     <span className="pmc-dash-hbar-val">{fmt(item.total)}{unit}{item.late>0&&<small>急/逾{fmt(item.late)}</small>}</span>
    </button>;
   })}
  </div>;
 }

 const healthTotal=stats.healthBuckets.reduce((s,h)=>s+h.value,0)||1;
 const donutRadius=58;
 const donutCirc=2*Math.PI*donutRadius;
 const hiddenCount=layout.filter(w=>w.hidden).length;
 const customized=!isDefaultLayout(layout);

 function renderWidgetBody(id:WidgetId):ReactNode{
  if(id==='kpis'){
   return <div className="pmc-dash-kpis">
    <button type="button" className={'pmc-dash-kpi'+(queue==='未完成'&&!boardFocus?' is-brand':'')} onClick={()=>jumpToTable({queue:'未完成',boardFocus:''})}>
     <span className="pmc-dash-kpi-label">⌛️ 未完成任务</span>
     <strong className="pmc-dash-kpi-val">{fmt(stats.openVal)}<small>{unit}</small></strong>
     <span className="pmc-dash-kpi-sub">{fmt(stats.openRows)} 单 · 新款 {fmt(stats.newTotal)} / 改图 {fmt(stats.revTotal)} 款</span>
    </button>
    <button type="button" className="pmc-dash-kpi is-warn" onClick={()=>jumpToTable({queue:queue==='❗❗'?'未完成':'❗❗',boardFocus:''})}>
     <span className="pmc-dash-kpi-label">❗❗ 需处理</span>
     <strong className="pmc-dash-kpi-val">{fmt(stats.urgentVal)}<small>{unit}</small></strong>
     <span className="pmc-dash-kpi-sub">{fmt(stats.urgentRows)} 单 · 加急或异常标记</span>
    </button>
    <button type="button" className="pmc-dash-kpi is-danger" onClick={()=>toggleFocus('overdue')}>
     <span className="pmc-dash-kpi-label">已逾期</span>
     <strong className="pmc-dash-kpi-val">{fmt(stats.overdueVal)}<small>{unit}</small></strong>
     <span className="pmc-dash-kpi-sub">{fmt(stats.overdueRows)} 单 · 3天内到期 {fmt(stats.dueSoonRows)} 单</span>
    </button>
    <button type="button" className="pmc-dash-kpi is-safe" onClick={()=>toggleFocus('pending-approval')}>
     <span className="pmc-dash-kpi-label">待审批确认</span>
     <strong className="pmc-dash-kpi-val">{fmt(stats.pendingApprovalVal)}<small>{unit}</small></strong>
     <span className="pmc-dash-kpi-sub">{fmt(stats.pendingApprovalRows)} 单 · 已填完成日期待勾选</span>
    </button>
    <button type="button" className="pmc-dash-kpi" onClick={()=>toggleFocus('unassigned')}>
     <span className="pmc-dash-kpi-label">待分配</span>
     <strong className="pmc-dash-kpi-val">{fmt(stats.unassignedVal)}<small>{unit}</small></strong>
     <span className="pmc-dash-kpi-sub">{fmt(stats.unassignedRows)} 单 · 尚未指定画图人员</span>
    </button>
    {onOpenSop&&<button type="button" className={'pmc-dash-kpi'+(sopSummary?.loaded&&sopSummary.pending>0?' is-warn':'')} onClick={onOpenSop}>
     <span className="pmc-dash-kpi-label">MES 待上传 SOP</span>
     <strong className="pmc-dash-kpi-val">{sopSummary?.failed?'!':sopSummary?.loaded?fmt(sopSummary.pending):'…'}<small>项</small></strong>
     <span className="pmc-dash-kpi-sub">{sopSummary?.failed?'读取失败，点击重试':'点击进入 SOP 闭环'} <ArrowUpRight size={12} style={{display:'inline',verticalAlign:'-2px'}}/></span>
    </button>}
   </div>;
  }

  if(id==='health'){
   return stats.healthBuckets.length?<div className="pmc-dash-donut-wrap">
    <div className="pmc-dash-donut-box">
     <svg viewBox="0 0 156 156" width="150" height="150" role="img" aria-label="交期健康占比">
      {(()=>{
       let offset=0;
       return stats.healthBuckets.map(h=>{
        const len=(h.value/healthTotal)*donutCirc;
        const el=<circle
         key={h.key}
         cx="78"
         cy="78"
         r={donutRadius}
         fill="none"
         stroke={h.color}
         strokeWidth="18"
         strokeDasharray={`${len} ${Math.max(0,donutCirc-len)}`}
         strokeDashoffset={-offset}
         transform="rotate(-90 78 78)"
         className="pmc-dash-donut-seg"
         onClick={()=>toggleFocus(h.key)}
        />;
        offset+=len;
        return el;
       });
      })()}
     </svg>
     <div className="pmc-dash-donut-center">
      <strong>{fmt(stats.openVal)}</strong>
      <small>未完成{unit}</small>
     </div>
    </div>
    <div className="pmc-dash-donut-list">
     {stats.healthBuckets.map(h=>{
      const pct=((h.value/healthTotal)*100).toFixed(1);
      return <button key={h.key} type="button" className="pmc-dash-donut-item" title={`点击查看「${h.label}」明细`} onClick={()=>toggleFocus(h.key)}>
       <span className="pmc-dash-donut-left"><i style={{background:h.color}}/>{h.label}</span>
       <span className="pmc-dash-donut-right">{fmt(h.value)} {unit}<em>{pct}%</em></span>
      </button>;
     })}
    </div>
   </div>:<p className="pmc-dash-empty">当前筛选范围暂无未完成画图数据</p>;
  }

  if(id==='assignee'){
   if(id==='deadlineWall'){
   return <>
    <div className="pmc-dash-wall-controls" style={{marginBottom:4}}>
     <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
      {([['all','全部'],['severe','严重逾期 (≥7天)'],['warn','一般逾期 (1~6天)'],['soon','7天内到期']] as Array<['all'|CardTier,string]>).map(([k,lbl])=>(
       <button key={k} type="button" className={cardTier===k?'is-active':''} onClick={()=>{setCardTier(k);setShowAllCards(false);}}>{lbl}</button>
      ))}
     </div>
     <div className="pmc-dash-seg" role="group" aria-label="卡片排序">
      <button type="button" className={cardSort==='days'?'is-active':''} onClick={()=>setCardSort('days')}>按超期/剩余天数</button>
      <button type="button" className={cardSort==='models'?'is-active':''} onClick={()=>setCardSort('models')}>按新款+改图数</button>
     </div>
     <span className="pmc-dash-asof">共 {fmt(visibleCards.total)} 条预警任务 · 点击卡片定位下方跟进表</span>
    </div>
    {visibleCards.items.length?<>
     <div className="pmc-dash-card-wall">
      {visibleCards.items.map(c=>(
       <button
        key={c.id}
        type="button"
        className={`pmc-ocard tier-${c.tier}`}
        title={`点击定位查看 ${c.customerCode} · ${c.modelNo} 的画图跟进记录`}
        onClick={()=>jumpToTable({queue:'未完成',search:c.modelNo!=='—'?c.modelNo:(c.customerCode!=='未填客户编号'?c.customerCode:c.id)})}
       >
        <div className="pmc-ocard-top">
         <span className="pmc-ocard-k">客户编号</span>
         <span className="pmc-ocard-badge">{c.drawingType}</span>
        </div>
        <div className="pmc-ocard-no">{c.customerCode}</div>
        <div className="pmc-ocard-kv"><span>款号</span><b title={c.modelNo}>{c.modelNo}</b></div>
        <div className="pmc-ocard-kv"><span>画图人员</span><b title={c.assignee}>{c.assignee}</b></div>
        <div className="pmc-ocard-kv"><span>截止日期</span><b>{c.deadline}</b></div>
        <div className="pmc-ocard-kv"><span>新款 / 改图</span><b className={c.tier!=='soon'?'is-qty-late':''}>{c.models>0?`${c.newCount} / ${c.revisionCount} 款`:'—'}</b></div>
        <div className="pmc-ocard-days">
         {c.urgencyDays>0?<>已逾期 {c.urgencyDays}<small>天</small></>:c.urgencyDays===0?<>今日到期 · 剩 0<small>天</small></>:<>安全期内 · 剩 {Math.abs(c.urgencyDays)}<small>天</small></>}
         {c.urgent&&<span className="pmc-ocard-sub">❗❗ 需处理</span>}
        </div>
       </button>
      ))}
     </div>
     {visibleCards.total>24&&(
      <div className="pmc-dash-wall-more">
       <Button size="sm" variant="outline" onClick={()=>setShowAllCards(v=>!v)}>
        {showAllCards?'收起至前 24 条任务':`展开全部 ${fmt(visibleCards.total)} 条预警任务`}
       </Button>
      </div>
     )}
    </>:<p className="pmc-dash-empty">当前筛选条件下暂无已逾期或 7 天内到期的画图任务</p>}
   </>;
  }

  return renderRankList(
    stats.owners,
    boardFocus==='unassigned'?UNASSIGNED:owner,
    key=>{
     if(key===UNASSIGNED)jumpToTable({queue:'未完成',boardFocus:boardFocus==='unassigned'?'':'unassigned',owner:''});
     else jumpToTable({queue:'未完成',boardFocus:'',owner:owner===key?'':key});
    },
   );
  }

  if(id==='drawingType'){
   if(id==='deadlineWall'){
   return <>
    <div className="pmc-dash-wall-controls" style={{marginBottom:4}}>
     <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
      {([['all','全部'],['severe','严重逾期 (≥7天)'],['warn','一般逾期 (1~6天)'],['soon','7天内到期']] as Array<['all'|CardTier,string]>).map(([k,lbl])=>(
       <button key={k} type="button" className={cardTier===k?'is-active':''} onClick={()=>{setCardTier(k);setShowAllCards(false);}}>{lbl}</button>
      ))}
     </div>
     <div className="pmc-dash-seg" role="group" aria-label="卡片排序">
      <button type="button" className={cardSort==='days'?'is-active':''} onClick={()=>setCardSort('days')}>按超期/剩余天数</button>
      <button type="button" className={cardSort==='models'?'is-active':''} onClick={()=>setCardSort('models')}>按新款+改图数</button>
     </div>
     <span className="pmc-dash-asof">共 {fmt(visibleCards.total)} 条预警任务 · 点击卡片定位下方跟进表</span>
    </div>
    {visibleCards.items.length?<>
     <div className="pmc-dash-card-wall">
      {visibleCards.items.map(c=>(
       <button
        key={c.id}
        type="button"
        className={`pmc-ocard tier-${c.tier}`}
        title={`点击定位查看 ${c.customerCode} · ${c.modelNo} 的画图跟进记录`}
        onClick={()=>jumpToTable({queue:'未完成',search:c.modelNo!=='—'?c.modelNo:(c.customerCode!=='未填客户编号'?c.customerCode:c.id)})}
       >
        <div className="pmc-ocard-top">
         <span className="pmc-ocard-k">客户编号</span>
         <span className="pmc-ocard-badge">{c.drawingType}</span>
        </div>
        <div className="pmc-ocard-no">{c.customerCode}</div>
        <div className="pmc-ocard-kv"><span>款号</span><b title={c.modelNo}>{c.modelNo}</b></div>
        <div className="pmc-ocard-kv"><span>画图人员</span><b title={c.assignee}>{c.assignee}</b></div>
        <div className="pmc-ocard-kv"><span>截止日期</span><b>{c.deadline}</b></div>
        <div className="pmc-ocard-kv"><span>新款 / 改图</span><b className={c.tier!=='soon'?'is-qty-late':''}>{c.models>0?`${c.newCount} / ${c.revisionCount} 款`:'—'}</b></div>
        <div className="pmc-ocard-days">
         {c.urgencyDays>0?<>已逾期 {c.urgencyDays}<small>天</small></>:c.urgencyDays===0?<>今日到期 · 剩 0<small>天</small></>:<>安全期内 · 剩 {Math.abs(c.urgencyDays)}<small>天</small></>}
         {c.urgent&&<span className="pmc-ocard-sub">❗❗ 需处理</span>}
        </div>
       </button>
      ))}
     </div>
     {visibleCards.total>24&&(
      <div className="pmc-dash-wall-more">
       <Button size="sm" variant="outline" onClick={()=>setShowAllCards(v=>!v)}>
        {showAllCards?'收起至前 24 条任务':`展开全部 ${fmt(visibleCards.total)} 条预警任务`}
       </Button>
      </div>
     )}
    </>:<p className="pmc-dash-empty">当前筛选条件下暂无已逾期或 7 天内到期的画图任务</p>}
   </>;
  }

  return renderRankList(
    stats.types,
    type,
    key=>jumpToTable({queue:'未完成',type:type===key?'':key}),
    UNNAMED_TYPE,
   );
  }

  if(id==='customer'){
   if(id==='deadlineWall'){
   return <>
    <div className="pmc-dash-wall-controls" style={{marginBottom:4}}>
     <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
      {([['all','全部'],['severe','严重逾期 (≥7天)'],['warn','一般逾期 (1~6天)'],['soon','7天内到期']] as Array<['all'|CardTier,string]>).map(([k,lbl])=>(
       <button key={k} type="button" className={cardTier===k?'is-active':''} onClick={()=>{setCardTier(k);setShowAllCards(false);}}>{lbl}</button>
      ))}
     </div>
     <div className="pmc-dash-seg" role="group" aria-label="卡片排序">
      <button type="button" className={cardSort==='days'?'is-active':''} onClick={()=>setCardSort('days')}>按超期/剩余天数</button>
      <button type="button" className={cardSort==='models'?'is-active':''} onClick={()=>setCardSort('models')}>按新款+改图数</button>
     </div>
     <span className="pmc-dash-asof">共 {fmt(visibleCards.total)} 条预警任务 · 点击卡片定位下方跟进表</span>
    </div>
    {visibleCards.items.length?<>
     <div className="pmc-dash-card-wall">
      {visibleCards.items.map(c=>(
       <button
        key={c.id}
        type="button"
        className={`pmc-ocard tier-${c.tier}`}
        title={`点击定位查看 ${c.customerCode} · ${c.modelNo} 的画图跟进记录`}
        onClick={()=>jumpToTable({queue:'未完成',search:c.modelNo!=='—'?c.modelNo:(c.customerCode!=='未填客户编号'?c.customerCode:c.id)})}
       >
        <div className="pmc-ocard-top">
         <span className="pmc-ocard-k">客户编号</span>
         <span className="pmc-ocard-badge">{c.drawingType}</span>
        </div>
        <div className="pmc-ocard-no">{c.customerCode}</div>
        <div className="pmc-ocard-kv"><span>款号</span><b title={c.modelNo}>{c.modelNo}</b></div>
        <div className="pmc-ocard-kv"><span>画图人员</span><b title={c.assignee}>{c.assignee}</b></div>
        <div className="pmc-ocard-kv"><span>截止日期</span><b>{c.deadline}</b></div>
        <div className="pmc-ocard-kv"><span>新款 / 改图</span><b className={c.tier!=='soon'?'is-qty-late':''}>{c.models>0?`${c.newCount} / ${c.revisionCount} 款`:'—'}</b></div>
        <div className="pmc-ocard-days">
         {c.urgencyDays>0?<>已逾期 {c.urgencyDays}<small>天</small></>:c.urgencyDays===0?<>今日到期 · 剩 0<small>天</small></>:<>安全期内 · 剩 {Math.abs(c.urgencyDays)}<small>天</small></>}
         {c.urgent&&<span className="pmc-ocard-sub">❗❗ 需处理</span>}
        </div>
       </button>
      ))}
     </div>
     {visibleCards.total>24&&(
      <div className="pmc-dash-wall-more">
       <Button size="sm" variant="outline" onClick={()=>setShowAllCards(v=>!v)}>
        {showAllCards?'收起至前 24 条任务':`展开全部 ${fmt(visibleCards.total)} 条预警任务`}
       </Button>
      </div>
     )}
    </>:<p className="pmc-dash-empty">当前筛选条件下暂无已逾期或 7 天内到期的画图任务</p>}
   </>;
  }

  return renderRankList(
    stats.customers,
    customerFilter,
    key=>jumpToTable({queue:'未完成',customerFilter:customerFilter===key?'':key}),
    UNNAMED_CUSTOMER,
   );
  }

  if(id==='deadlineWall'){
   return <>
    <div className="pmc-dash-wall-controls" style={{marginBottom:4}}>
     <div className="pmc-dash-seg" role="group" aria-label="预警分级筛选">
      {([['all','全部'],['severe','严重逾期 (≥7天)'],['warn','一般逾期 (1~6天)'],['soon','7天内到期']] as Array<['all'|CardTier,string]>).map(([k,lbl])=>(
       <button key={k} type="button" className={cardTier===k?'is-active':''} onClick={()=>{setCardTier(k);setShowAllCards(false);}}>{lbl}</button>
      ))}
     </div>
     <div className="pmc-dash-seg" role="group" aria-label="卡片排序">
      <button type="button" className={cardSort==='days'?'is-active':''} onClick={()=>setCardSort('days')}>按超期/剩余天数</button>
      <button type="button" className={cardSort==='models'?'is-active':''} onClick={()=>setCardSort('models')}>按新款+改图数</button>
     </div>
     <span className="pmc-dash-asof">共 {fmt(visibleCards.total)} 条预警任务 · 点击卡片定位下方跟进表</span>
    </div>
    {visibleCards.items.length?<>
     <div className="pmc-dash-card-wall">
      {visibleCards.items.map(c=>(
       <button
        key={c.id}
        type="button"
        className={`pmc-ocard tier-${c.tier}`}
        title={`点击定位查看 ${c.customerCode} · ${c.modelNo} 的画图跟进记录`}
        onClick={()=>jumpToTable({queue:'未完成',search:c.modelNo!=='—'?c.modelNo:(c.customerCode!=='未填客户编号'?c.customerCode:c.id)})}
       >
        <div className="pmc-ocard-top">
         <span className="pmc-ocard-k">客户编号</span>
         <span className="pmc-ocard-badge">{c.drawingType}</span>
        </div>
        <div className="pmc-ocard-no">{c.customerCode}</div>
        <div className="pmc-ocard-kv"><span>款号</span><b title={c.modelNo}>{c.modelNo}</b></div>
        <div className="pmc-ocard-kv"><span>画图人员</span><b title={c.assignee}>{c.assignee}</b></div>
        <div className="pmc-ocard-kv"><span>截止日期</span><b>{c.deadline}</b></div>
        <div className="pmc-ocard-kv"><span>新款 / 改图</span><b className={c.tier!=='soon'?'is-qty-late':''}>{c.models>0?`${c.newCount} / ${c.revisionCount} 款`:'—'}</b></div>
        <div className="pmc-ocard-days">
         {c.urgencyDays>0?<>已逾期 {c.urgencyDays}<small>天</small></>:c.urgencyDays===0?<>今日到期 · 剩 0<small>天</small></>:<>安全期内 · 剩 {Math.abs(c.urgencyDays)}<small>天</small></>}
         {c.urgent&&<span className="pmc-ocard-sub">❗❗ 需处理</span>}
        </div>
       </button>
      ))}
     </div>
     {visibleCards.total>24&&(
      <div className="pmc-dash-wall-more">
       <Button size="sm" variant="outline" onClick={()=>setShowAllCards(v=>!v)}>
        {showAllCards?'收起至前 24 条任务':`展开全部 ${fmt(visibleCards.total)} 条预警任务`}
       </Button>
      </div>
     )}
    </>:<p className="pmc-dash-empty">当前筛选条件下暂无已逾期或 7 天内到期的画图任务</p>}
   </>;
  }

  return renderRankList(
   stats.requesters,
   requesterFilter,
   key=>jumpToTable({queue:'未完成',requesterFilter:requesterFilter===key?'':key}),
   UNNAMED_REQUESTER,
  );
 }

 return <div className="pmc-dash">
  <section className="pmc-dash-bar" aria-label="画图看板设置栏">
   <div className="pmc-dash-bar-left">
    <div className="pmc-dash-seg" role="group" aria-label="需求时间范围">
     {([['1m','近1个月'],['3m','近3个月'],['1y','近一年'],['all','全部时间']] as Array<[TimeRange,string]>).map(([k,label])=>(
      <button key={k} type="button" className={timeRange===k?'is-active':''} onClick={()=>setTimeRange(k)}>{label}</button>
     ))}
    </div>
    <div className="pmc-dash-seg" role="group" aria-label="统计口径">
     {([['rows','按任务单数'],['models','按新款+改图款数']] as Array<[MetricMode,string]>).map(([k,label])=>(
      <button key={k} type="button" className={metric===k?'is-active':''} onClick={()=>setMetric(k)}>{label}</button>
     ))}
    </div>

    <Popover>
     <PopoverTrigger asChild>
      <Button size="sm" variant="outline">
       <LayoutGrid size={13}/>看板模块{hiddenCount>0?` (${layout.length-hiddenCount}/${layout.length})`:''}
      </Button>
     </PopoverTrigger>
     <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content className="excel-view-popover" align="start" sideOffset={6} collisionPadding={12}>
       <div className="excel-view-popover-head">
        <strong>显示看板模块</strong>
        {hiddenCount>0&&<button type="button" onClick={()=>updateLayout(prev=>prev.map(w=>({...w,hidden:false})))}>全部显示</button>}
       </div>
       <div className="excel-view-col-list">
        {layout.map(w=>(
         <label key={w.id}>
          <input
           type="checkbox"
           checked={!w.hidden}
           onChange={()=>updateLayout(prev=>prev.map(item=>item.id===w.id?{...item,hidden:!item.hidden}:item))}
          />
          <span>{WIDGET_LABELS[w.id]}</span>
         </label>
        ))}
       </div>
       <small className="excel-filter-hint">拖动模块标题栏可换位；拖动右侧或右下角可自由调整大小，个人布局自动记忆。</small>
      </PopoverPrimitive.Content>
     </PopoverPrimitive.Portal>
    </Popover>

    <Button size="sm" variant="outline" onClick={toggleCollapsed}>
     {collapsed?<ChevronDown size={13}/>:<ChevronUp size={13}/>}{collapsed?'展开看板':'收起看板'}
    </Button>

    {customized&&(
     <Button size="sm" variant="outline" onClick={()=>updateLayout(()=>DEFAULT_LAYOUT)}>
      <RotateCcw size={13}/>恢复默认布局
     </Button>
    )}
   </div>

   <div className="pmc-dash-bar-right">
    <span className="pmc-dash-asof">拖标题栏或 ⋯ 换位 · 拖边缘改大小 · 数据基准日 {today}</span>
   </div>
  </section>

  {!collapsed&&layout.some(w=>!w.hidden)&&<div ref={gridRef} className="pmc-dash-grid">
   {layout.filter(w=>!w.hidden).map(widget=>(
    <article
     key={widget.id}
     draggable
     onDragStart={e=>onDragStart(widget.id,e)}
     onDragOver={e=>onDragOver(widget.id,e)}
     onDragLeave={()=>{if(dragOverId===widget.id)setDragOverId(null);}}
     onDrop={e=>onDrop(widget.id,e)}
     onDragEnd={()=>{dragAllowedRef.current=false;setDraggingId(null);setDragOverId(null);}}
     className={[
      'pmc-dash-card',
      'pmc-dash-widget',
      draggingId===widget.id&&'is-dragging',
      dragOverId===widget.id&&'is-drag-over',
      resizingId===widget.id&&'is-resizing',
     ].filter(Boolean).join(' ')}
     style={{
      gridColumn:`span ${widget.span} / span ${widget.span}`,
      height:widget.height?`${widget.height}px`:undefined,
     }}
    >
     <header className="pmc-dash-widget-head" onMouseDown={()=>{dragAllowedRef.current=true;}}>
      <h3 className="pmc-dash-drag-handle" title="按住拖动调整模块位置">{WIDGET_LABELS[widget.id]}</h3>
      <Popover>
       <PopoverTrigger asChild>
        <button
         type="button"
         className="pmc-dash-more-btn"
         title="点击打开菜单 / 按住拖动换位"
         aria-label={WIDGET_LABELS[widget.id]+' 菜单'}
         onClick={e=>e.stopPropagation()}
        >
         <MoreHorizontal size={15}/>
        </button>
       </PopoverTrigger>
       <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content className="pmc-dash-widget-menu" align="end" sideOffset={4} collisionPadding={12} onClick={e=>e.stopPropagation()}>
         <div className="pmc-dash-menu-label">模块宽度</div>
         <div className="pmc-dash-span-pills" role="group" aria-label="快捷宽度">
          {([[4,'1/3'],[6,'1/2'],[8,'2/3'],[12,'全宽']] as Array<[number,string]>).map(([sp,lbl])=>(
           <button
            key={sp}
            type="button"
            className={widget.span===sp?'is-active':''}
            onClick={()=>updateLayout(prev=>prev.map(w=>w.id===widget.id?{...w,span:sp}:w))}
           >
            {lbl}
           </button>
          ))}
         </div>
         {widget.height&&(
          <button
           type="button"
           className="pmc-dash-menu-item"
           onClick={()=>updateLayout(prev=>prev.map(w=>w.id===widget.id?{...w,height:undefined}:w))}
          >
           <RotateCcw size={13}/><span>恢复自适应高度</span>
          </button>
         )}
         <div className="pmc-dash-menu-sep"/>
         <button
          type="button"
          className="pmc-dash-menu-item is-danger"
          onClick={()=>updateLayout(prev=>prev.map(w=>w.id===widget.id?{...w,hidden:true}:w))}
         >
          <EyeOff size={13}/><span>删除 / 隐藏此看板</span>
         </button>
        </PopoverPrimitive.Content>
       </PopoverPrimitive.Portal>
      </Popover>
     </header>

     <div className="pmc-dash-widget-body" onMouseDown={()=>{dragAllowedRef.current=false;}}>{renderWidgetBody(widget.id)}</div>

     <span className="pmc-dash-resize-e" title="拖动调整宽度" onMouseDown={e=>startResize(widget,'x',e)}/>
     <span className="pmc-dash-resize-s" title="拖动调整高度" onMouseDown={e=>startResize(widget,'y',e)}/>
     <span className="pmc-dash-resize-se" title="拖动自由调整宽高" onMouseDown={e=>startResize(widget,'xy',e)}/>
    </article>
   ))}
  </div>}
 </div>;
}
