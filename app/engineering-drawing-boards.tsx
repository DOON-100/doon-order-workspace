'use client';
import {useCallback,useEffect,useMemo,useState,type ReactNode} from 'react';
import {ArrowUpRight,ChevronDown,ChevronUp} from 'lucide-react';
import {DashboardGrid, Kpi, HealthChart,dashboardWidgets,useDashboardLayout} from './dashboard-grid';
import {Button} from '@/components/ui/button';

export type BoardFocus=''|'overdue'|'due-soon'|'future'|'no-deadline'|'pending-approval'|'unassigned';
type TimeRange='1m'|'3m'|'1y'|'all';
type MetricMode='rows'|'models';
type CardTier='severe'|'warn'|'soon';
type WidgetId=keyof typeof widgets.labels;
type DrawingRank={key:string;label:string;total:number;late:number;rows:number};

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

const widgets=dashboardWidgets({
 kpis:['核心健康指标 KPI',12],
 assignee:['画图人员负荷与加急/逾期',7],
 health:['交期健康占比',5],
 drawingType:['画图类型分布',6],
 customer:['积压客户排行 Top 8',6],
 deadlineWall:['画图交期快速预警看板',12],
 requester:['需求者提单分布',12,true],
});

function addRank(group:Map<string,DrawingRank>,key:string,label:string,amount:number,atRisk:boolean){
 const item=group.get(key)??{key,label,total:0,late:0,rows:0};
 item.total+=amount;
 item.rows++;
 if(atRisk)item.late+=amount;
 group.set(key,item);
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
 sopSummary,
 onApplyFilter:jumpToTable,
 onOpenSop,
}:{
 userId:string;
 records:BoardDrawing[];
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
 const [collapsed,setCollapsed]=useState<boolean>(()=>{
  if(typeof window==='undefined')return false;
  try{return window.localStorage.getItem(collapseKey)==='1';}catch{return false;}
 });

 useEffect(()=>{
  try{setCollapsed(window.localStorage.getItem(collapseKey)==='1');}catch{setCollapsed(false);}
 },[collapseKey]);

 const toggleCollapsed=useCallback(()=>{
  setCollapsed(prev=>{
   const next=!prev;
   try{
    if(next)window.localStorage.setItem(collapseKey,'1');
    else window.localStorage.removeItem(collapseKey);
   }catch{
   }
   return next;
  });
 },[collapseKey]);

 const dashboard=useDashboardLayout(storageKey,widgets.defaults,widgets.labels,'standard',{
  hint:'拖动模块标题栏可换位；拖动右侧或右下角可自由调整大小，个人布局自动记忆。',
  hideLabel:'删除 / 隐藏此看板',
  beforeReset:<Button size="sm" variant="outline" onClick={toggleCollapsed}>
   {collapsed?<ChevronDown size={13}/>:<ChevronUp size={13}/>}{collapsed?'展开看板':'收起看板'}
  </Button>,
 });

 const today=useMemo(()=>boardToday(),[]);
 const dueSoonLimit=useMemo(()=>addDays(today,3),[today]);
 const unit=metric==='rows'?'单':'款';

 const stats=useMemo(()=>{
  const open=records.filter(r=>drawingUnfinished(r)&&matchesTimeRange(r,timeRange,today));
  let openVal=0,urgentRows=0,urgentVal=0,overdueRows=0,overdueVal=0,dueSoonRows=0,dueSoonVal=0;
  let futureRows=0,futureVal=0,noDeadlineRows=0,noDeadlineVal=0;
  let pendingApprovalRows=0,pendingApprovalVal=0,unassignedRows=0,unassignedVal=0;
  let newTotal=0,revTotal=0;

  const ownerMap=new Map<string,DrawingRank>();
  const typeMap=new Map<string,DrawingRank>();
  const customerMap=new Map<string,DrawingRank>();
  const requesterMap=new Map<string,DrawingRank>();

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
    addRank(ownerMap,UNASSIGNED,'待分配',v,isRisk);
   }else{
    for(const person of people){
     const name=person.name.trim();
     if(name)addRank(ownerMap,name,name,v,isRisk);
    }
   }

   const type=r.drawingType?.trim(),customer=r.customerCode?.trim(),requester=r.requester?.trim();
   addRank(typeMap,type||UNNAMED_TYPE,type||'未填类型',v,isRisk);
   addRank(customerMap,customer||UNNAMED_CUSTOMER,customer||'未填客户编号',v,isRisk);
   addRank(requesterMap,requester||UNNAMED_REQUESTER,requester||'未填需求者',v,isRisk);
  }

  const byTotal=(a:DrawingRank,b:DrawingRank)=>b.total-a.total||b.rows-a.rows||a.label.localeCompare(b.label,'zh-CN');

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


 const focusTable=(next:BoardFocus)=>{
  jumpToTable({queue:'未完成',boardFocus:next});
 };

 function renderRankList(
  rank:DrawingRank[],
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
    return <button
     key={item.key}
     type="button"
     disabled={disabled}
     className="pmc-dash-hbar"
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

 function renderWidgetBody(id:WidgetId):ReactNode{
  if(id==='kpis'){
   return <div className="pmc-dash-kpis">
    <Kpi label="⌛️ 未完成任务" tone="brand" value={fmt(stats.openVal)} unit={unit}
      summary={`${fmt(stats.openRows)} 单 · 新款 ${fmt(stats.newTotal)} / 改图 ${fmt(stats.revTotal)} 款`}
      onClick={()=>jumpToTable({queue:'未完成',boardFocus:''})} />
    <Kpi label="❗❗ 需处理" tone="warn" value={fmt(stats.urgentVal)} unit={unit}
      summary={`${fmt(stats.urgentRows)} 单 · 加急或异常标记`}
      onClick={()=>jumpToTable({queue:'❗❗',boardFocus:''})} />
    <Kpi label="已逾期" tone="danger" value={fmt(stats.overdueVal)} unit={unit}
      summary={`${fmt(stats.overdueRows)} 单 · 3天内到期 ${fmt(stats.dueSoonRows)} 单`}
      onClick={()=>focusTable('overdue')} />
    <Kpi label="待审批确认" tone="safe" value={fmt(stats.pendingApprovalVal)} unit={unit}
      summary={`${fmt(stats.pendingApprovalRows)} 单 · 已填完成日期待勾选`}
      onClick={()=>focusTable('pending-approval')} />
    <Kpi label="待分配" value={fmt(stats.unassignedVal)} unit={unit}
      summary={`${fmt(stats.unassignedRows)} 单 · 尚未指定画图人员`}
      onClick={()=>focusTable('unassigned')} />
    {onOpenSop&&<button type="button" className={'pmc-dash-kpi'+(sopSummary?.loaded&&sopSummary.pending>0?' is-warn':'')} onClick={onOpenSop}>
     <span className="pmc-dash-kpi-label">MES 待上传 SOP</span>
     <strong className="pmc-dash-kpi-val">{sopSummary?.failed?'!':sopSummary?.loaded?fmt(sopSummary.pending):'…'}<small>项</small></strong>
     <span className="pmc-dash-kpi-sub">{sopSummary?.failed?'读取失败，点击重试':'点击进入 SOP 闭环'} <ArrowUpRight size={12} style={{display:'inline',verticalAlign:'-2px'}}/></span>
    </button>}
   </div>;
  }

  if(id==='health'){
   return stats.healthBuckets.length?<HealthChart
    buckets={stats.healthBuckets} total={stats.openVal} unit={unit} totalLabel={'未完成'+unit}
    detailLabel="明细" segmentTitles={false} onSelect={h=>focusTable(h.key)}
   />:<p className="pmc-dash-empty">当前筛选范围暂无未完成画图数据</p>;
  }

  if(id==='assignee'){
   return renderRankList(
    stats.owners,
    key=>{
     if(key===UNASSIGNED)jumpToTable({queue:'未完成',boardFocus:'unassigned',owner:''});
     else jumpToTable({queue:'未完成',boardFocus:'',owner:key});
    },
   );
  }

  if(id==='drawingType'){
   return renderRankList(
    stats.types,
    key=>jumpToTable({queue:'未完成',type:key}),
    UNNAMED_TYPE,
   );
  }

  if(id==='customer'){
   return renderRankList(
    stats.customers,
    key=>jumpToTable({queue:'未完成',customerFilter:key}),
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
   key=>jumpToTable({queue:'未完成',requesterFilter:key}),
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

    {dashboard.controls}
   </div>

   <div className="pmc-dash-bar-right">
    <span className="pmc-dash-asof">拖标题栏或 ⋯ 换位 · 拖边缘改大小 · 数据基准日 {today}</span>
   </div>
  </section>

  {!collapsed&&dashboard.layout.some(w=>!w.hidden)&&<DashboardGrid dashboard={dashboard} renderWidgetBody={renderWidgetBody}/>}
 </div>;
}
