'use client';

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {RefreshCw,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogClose} from '@/components/ui/dialog';
import {mesOrderColumns,mesProcedureColumns,mesScheduleColumns,mesReportColumns,mesOrderView,mesMetrics,mesText,mesValue,type MesColumn,type MesRow,type MesDashboardData} from '@/lib/mes-dashboard';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {getBusinessTeamScope} from './business-team-client';
import {request,dateTime,Field} from './ui';
import './metric-details.css';

function MesTable({rows,columns,label,onOpen}:{rows:MesRow[];columns:MesColumn[];label:string;onOpen?:(row:MesRow,trigger:HTMLElement)=>void}){
 const values=useCallback((row:MesRow)=>columns.map(col=>row[col.key]),[columns]);
 const filters=useExcelColumnFilters(rows,values),[page,setPage]=useState(0),pageCount=Math.max(1,Math.ceil(filters.rows.length/25));
 useEffect(()=>setPage(0),[filters.filters,rows]);
 const visiblePage=Math.min(page,pageCount-1);
 return <section className="min-w-0" aria-label={label}>
  <div className="panel-tools justify-between"><span className="subtitle">{filters.rows.length} / {rows.length} 条 · 每页 25 条</span><Button size="sm" variant="ghost" onClick={filters.clearFilters}>清除列筛选</Button></div>
  <div className="metric-sheet-scroll max-h-96"><ExcelTable aria-label={label} filterModel={filters} className="metric-sheet"><TableHeader><TableRow>{columns.map(col=><TableHead key={col.key} className="!px-3">{col.label}</TableHead>)}</TableRow></TableHeader><TableBody>
   {filters.rows.slice(visiblePage*25,(visiblePage+1)*25).map((row,i)=><TableRow key={[row.woid,row.wopid,row.wtid,row.wtaid,row.procedureNo,i].join(':')}>{columns.map(col=><TableCell key={col.key} data-filter-value={row[col.key]??''} className={col.type==='number'?'text-right tabular-nums':''}>{col.key==='workorderNo'&&onOpen?<button type="button" className="text-link mes-order-link" aria-label={'查看工单 '+mesText(row.workorderNo)+' 详情'} onClick={e=>onOpen(row,e.currentTarget)}>{mesValue(row[col.key])}</button>:<span className="block max-w-xs truncate">{mesValue(row[col.key])}</span>}</TableCell>)}</TableRow>)}
  </TableBody></ExcelTable></div>
  {!filters.rows.length&&<p className="empty subtitle">当前范围暂无记录。工序、排产和报工仅覆盖标明的查询窗口。</p>}
  <div className="table-footer justify-end gap-3"><Button size="sm" variant="outline" disabled={visiblePage===0} onClick={()=>setPage(visiblePage-1)}>上一页</Button><span>{visiblePage+1} / {pageCount}</span><Button size="sm" variant="outline" disabled={visiblePage+1>=pageCount} onClick={()=>setPage(visiblePage+1)}>下一页</Button></div>
 </section>;
}
const empty:MesRow[]=[];
function MesRank({items,onSelect,active}:{items:{label:string;total:number}[];onSelect:(label:string)=>void;active?:string}){
 const max=Math.max(1,...items.map(item=>item.total));
 return <div className="pmc-dash-hbars is-stacked">{items.map(item=><button type="button" key={item.label} className={'pmc-dash-hbar '+(active===item.label?'is-active':'')} title={'点击查看「'+item.label+'」对应的 '+item.total+' 条工单'} onClick={()=>onSelect(item.label)}><span className="pmc-dash-hbar-name">{item.label}</span><span className="pmc-dash-hbar-track"><span className="seg-ok" style={{width:(item.total/max*100)+'%'}}/></span><span className="pmc-dash-hbar-val">{item.total.toLocaleString('zh-CN')} 条</span></button>)}</div>;
}
export function MesDashboardPanel({actorId}:{actorId:string}){
 const scope=actorId+'\0'+getBusinessTeamScope(),scopeRef=useRef(scope);scopeRef.current=scope;
 const [data,setData]=useState<MesDashboardData|null>(null),[loadedScope,setLoadedScope]=useState(''),[loading,setLoading]=useState(true),[syncing,setSyncing]=useState(false),[error,setError]=useState('');
 const [search,setSearch]=useState(''),[state,setState]=useState('all'),[customer,setCustomer]=useState(''),[date,setDate]=useState(()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})),[tab,setTab]=useState('orders'),[selected,setSelected]=useState(''),[checkingDetail,setCheckingDetail]=useState(false);
 const generation=useRef(0),detailTrigger=useRef<HTMLElement|null>(null),syncLock=useRef(false);
 const load=useCallback(async(signal?:AbortSignal)=>{
  const sequence=++generation.current,frozen=scopeRef.current;
  try{const result=await request('mes-dashboard-data',undefined,{signal}) as MesDashboardData;if(sequence===generation.current&&scopeRef.current===frozen){setData(result);setLoadedScope(frozen);setError('');}}
  catch(e){if(signal?.aborted)return;if(sequence===generation.current&&scopeRef.current===frozen){setData(null);setSelected('');setError((e as Error).message);}}
  finally{if(sequence===generation.current&&scopeRef.current===frozen)setLoading(false);}
 },[]);
 useEffect(()=>{const controller=new AbortController();setData(null);setLoadedScope('');setSelected('');setLoading(true);setError('');void load(controller.signal);return()=>{controller.abort();generation.current++;};},[scope,load]);
 const visible=data&&loadedScope===scope?data:null;
 const orders=useMemo(()=>visible?.workorders.map(row=>mesOrderView(row))||empty,[visible]);
 const metrics=useMemo(()=>mesMetrics(orders),[orders]);
 const detailSection=useRef<HTMLElement|null>(null);
 const showOrders=()=>{setTab('orders');detailSection.current?.scrollIntoView({block:'start'});};
 const productionRank=useMemo(()=>['生产中','待生产','已完成'].map(label=>({label,total:orders.filter(row=>row.productionState===label).length})),[orders]);
 const customerRank=useMemo(()=>{const counts=new Map<string,number>();for(const row of orders){const code=mesText(row.customerNo);if(code)counts.set(code,(counts.get(code)||0)+1);}return [...counts].map(([label,total])=>({label,total})).sort((a,b)=>b.total-a.total||a.label.localeCompare(b.label,'zh-CN')).slice(0,8);},[orders]);
 const customers=useMemo(()=>[...new Set(orders.map(row=>mesText(row.customerNo)))].sort(),[orders]);
 const filtered=useMemo(()=>orders.filter(row=>(!customer||mesText(row.customerNo)===customer)&&(state==='all'||state==='exception'?(state==='all'||row.status===2||!!row.errorInfo):state==='late'?row.overdueLabel==='已逾期':row.productionState===state)&&(!search||mesOrderColumns.some(col=>mesText(row[col.key]).toLowerCase().includes(search.trim().toLowerCase())))),[orders,customer,state,search]);
 const numbers=useMemo(()=>new Set(filtered.map(row=>row.workorderNo)),[filtered]);
 const selectedOrder=visible?orders.find(row=>row.woid===selected):undefined;
 useEffect(()=>{if(selected&&!selectedOrder)setSelected('');},[selected,selectedOrder]);
 const rowsFor=(rows:MesRow[]|undefined)=>rows?.filter(row=>numbers.has(row.workorderNo))||empty;
 async function open(row:MesRow,trigger:HTMLElement){const order=orders.find(o=>o.workorderNo===row.workorderNo);if(order){const frozen=scopeRef.current;detailTrigger.current=trigger;setCheckingDetail(true);setSelected(mesText(order.woid));await load();if(scopeRef.current===frozen)setCheckingDetail(false);}}
 async function sync(){
  if(syncLock.current||!visible?.canRefresh)return;syncLock.current=true;setSyncing(true);setError('');const frozen=scopeRef.current;
  try{await request('mes-dashboard-refresh',{date});if(frozen===scopeRef.current)await load();}
  catch(e){if(frozen===scopeRef.current){await load();setError((e as Error).message);}}
  finally{syncLock.current=false;if(frozen===scopeRef.current)setSyncing(false);}
 }
 const cards=[{label:'工单总数',value:metrics.total,filter:'all',tone:''},{label:'生产中',value:metrics.inProgress,filter:'生产中',tone:'is-brand'},{label:'待生产',value:metrics.total-metrics.inProgress-metrics.completed,filter:'待生产',tone:''},{label:'已完成',value:metrics.completed,filter:'已完成',tone:'is-safe'},{label:'异常工单',value:metrics.exception,filter:'exception',tone:'is-warn'},{label:'逾期工单',value:metrics.overdue,filter:'late',tone:'is-danger'}];
 return <div className="pmc-dash" data-mes-dashboard>
  <section className="pmc-dash-bar" aria-label="MES 数据同步"><div className="pmc-dash-bar-left"><Field label="工序 / 报工查询日期"><Input aria-label="工序和报工查询日期" type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field></div><div className="pmc-dash-bar-right"><Button size="sm" variant="outline" disabled={loading||syncing} onClick={()=>{setLoading(true);void load();}}><RefreshCw size={15}/>刷新看板</Button><Button size="sm" disabled={!visible?.canRefresh||syncing||!!getBusinessTeamScope()} aria-busy={syncing} onClick={()=>void sync()}>{syncing?'正在同步…':'同步 MES 数据'}</Button></div></section>
  {error&&<p role="alert" className="error notice">{error}</p>}
  {loading&&!visible&&<div role="status" className="workspace-loading-state"><span className="workspace-spinner"/>正在读取 MES 看板…</div>}
  {visible&&<>
   <div className="pmc-dash-asof flex flex-wrap items-center gap-3" role="status"><strong>{!visible.configured?'尚未连接':visible.lastSuccessAt?'已有成功快照':'已配置 · 尚未同步'}</strong><span>最后成功同步：{visible.lastSuccessAt?dateTime(visible.lastSuccessAt):'暂无'}</span>{visible.lastAttemptAt&&<span>最近尝试：{dateTime(visible.lastAttemptAt)}</span>}</div>
   {!visible.configured&&<div className="note"><h3 className="font-semibold">尚未配置 MES 只读凭证</h3><p>{visible.configurationMessage}</p><p>配置完成后，可同步实际工单。当前页面未载入演示数据。</p></div>}
   {visible.lastError&&<p role="alert" className="error notice">最近同步未完成：{visible.lastError} 当前保留上次成功快照。</p>}
   <div className="pmc-dash-grid">
   <article className="pmc-dash-card" style={{gridColumn:'span 12 / span 12'}} aria-label="MES 核心指标"><header className="pmc-dash-card-head"><h3>核心生产指标 KPI</h3><span>按工单条数 · 点击查看明细</span></header><div className="pmc-dash-kpis">{cards.map(card=><button type="button" key={card.label} className={'pmc-dash-kpi '+card.tone+' '+(state===card.filter?'is-active':'')} onClick={()=>{setState(card.filter);showOrders();}} aria-label={card.label+'筛选'}><span className="pmc-dash-kpi-label">{card.label}</span><strong className="pmc-dash-kpi-val">{visible.lastSuccessAt?card.value.toLocaleString('zh-CN'):'—'}<small>条</small></strong><span className="pmc-dash-kpi-sub">{card.filter==='late'?'按 MES 工单交期':card.filter==='已完成'?'结产状态 / 实际完工时间':'当前授权来源范围'}</span></button>)}</div></article>
   <div className="pmc-dash-row" style={{gridColumn:'span 12 / span 12'}}>
    <article className="pmc-dash-card" aria-label="MES 生产情况分布"><header className="pmc-dash-card-head"><h3>生产情况分布</h3><span>点击查看对应工单</span></header>{visible.lastSuccessAt&&orders.length?<MesRank items={productionRank} active={state} onSelect={label=>{setSearch('');setCustomer('');setState(label);showOrders();}}/>:<p className="pmc-dash-empty">{visible.lastSuccessAt?'当前范围暂无工单':'尚无成功同步快照'}</p>}</article>
    <article className="pmc-dash-card" aria-label="MES 客户工单分布"><header className="pmc-dash-card-head"><h3>客户工单分布 Top 8</h3><span>仅统计已提供客户代码的工单</span></header>{visible.lastSuccessAt&&customerRank.length?<MesRank items={customerRank} active={customer} onSelect={label=>{setSearch('');setState('all');setCustomer(label);showOrders();}}/>:<p className="pmc-dash-empty">{visible.lastSuccessAt?'当前范围暂无已提供客户代码的工单':'尚无成功同步快照'}</p>}</article>
   </div>
   <section ref={detailSection} className="pmc-dash-card" style={{gridColumn:'span 12 / span 12'}} aria-label="MES 数据明细"><header className="pmc-dash-card-head"><h3>工单与生产明细</h3><span>查看详情只读核对</span></header><div className="filterbar metric-detail-filters"><Field label="搜索工单或产品"><Input aria-label="搜索 MES 工单" placeholder="工单、产品、项目号、备注…" value={search} onChange={e=>setSearch(e.target.value)}/></Field><Field label="客户代码"><select aria-label="MES 客户筛选" value={customer} onChange={e=>setCustomer(e.target.value)}><option value="">全部客户</option>{customers.map(code=><option key={code} value={code}>{code||'未提供客户代码'}</option>)}</select></Field><Field label="生产情况"><select aria-label="MES 生产情况筛选" value={state} onChange={e=>setState(e.target.value)}><option value="all">全部情况</option><option value="生产中">生产中</option><option value="已完成">已完成</option><option value="待生产">待生产</option><option value="exception">异常</option><option value="late">逾期</option></select></Field><Button variant="ghost" onClick={()=>{setSearch('');setCustomer('');setState('all');}}>重置条件</Button></div>
   <Tabs value={tab} onValueChange={setTab} className="min-w-0"><div className="panel-tools overflow-x-auto"><TabsList variant="line" aria-label="MES 数据分类">{[['orders','工单总览'],['procedures','工序进度'],['schedules','排产情况'],['reports','报工明细']].map(([id,label])=><TabsTrigger value={id} key={id}>{label}</TabsTrigger>)}</TabsList></div>
   <p className="subtitle px-4 pt-2">{tab==='orders'?'工单为已配置状态范围的完整分页快照。':visible.windowStart?'查询窗口：'+visible.windowStart+' 至 '+visible.windowEnd+'（工序为窗口内有变化的任务，排产为窗口内的排产记录）':'尚无成功同步的查询窗口。'}{tab==='reports'&&' '+visible.reportMessage}</p>
   <TabsContent value="orders"><MesTable key={scope+':orders'} rows={filtered} columns={mesOrderColumns} label="MES 工单总览" onOpen={open}/></TabsContent>
   <TabsContent value="procedures"><MesTable key={scope+':procedures'} rows={rowsFor(visible.procedures)} columns={mesProcedureColumns} label="MES 工序进度" onOpen={open}/></TabsContent>
   <TabsContent value="schedules"><MesTable key={scope+':schedules'} rows={rowsFor(visible.schedules)} columns={mesScheduleColumns} label="MES 排产情况" onOpen={open}/></TabsContent>
   <TabsContent value="reports"><MesTable key={scope+':reports'} rows={rowsFor(visible.reports)} columns={mesReportColumns} label="MES 报工明细" onOpen={open}/></TabsContent>
   </Tabs></section></div>
   <p className="subtitle">MES 完工、各工序良品、包装报工与仓库入仓分别核对。看板查询不改变中台原订单、入仓数量或审批状态。</p>
  </>}
  <Dialog open={!!selectedOrder} onOpenChange={open=>{if(!open)setSelected('');}}><DialogContent className="metric-dialog" showCloseButton={false} onCloseAutoFocus={e=>{e.preventDefault();if(detailTrigger.current?.isConnected)detailTrigger.current.focus();}}><div className="metric-detail-heading"><DialogHeader><DialogTitle>工单详情 · {mesText(selectedOrder?.workorderNo)}</DialogTitle><DialogDescription>{visible?.sourceLabel} · 最后成功同步 {visible?.lastSuccessAt?dateTime(visible.lastSuccessAt):'暂无'}</DialogDescription></DialogHeader><DialogClose asChild><Button variant="ghost" size="icon" aria-label="关闭工单详情"><X size={18}/></Button></DialogClose></div>
   {checkingDetail?<p role="status" className="empty subtitle">正在核对工单读取权限…</p>:selectedOrder&&<div className="min-h-0 overflow-auto space-y-5"><dl className="customer-form">{mesOrderColumns.map(col=><div key={col.key} className="field"><dt className="muted">{col.label}</dt><dd className="whitespace-pre-wrap break-words">{mesValue(selectedOrder[col.key])}</dd></div>)}</dl><h3 className="section-title">工艺路线（来源原文）</h3><p className="subtitle whitespace-pre-wrap break-words">{mesValue(selectedOrder.allProcedure)}</p><h3 className="section-title">查询窗口内的工序变化</h3><MesTable rows={visible?.procedures.filter(r=>r.workorderNo===selectedOrder.workorderNo)||empty} columns={mesProcedureColumns} label="工单工序详情"/><h3 className="section-title">查询窗口内的排产情况</h3><MesTable rows={visible?.schedules.filter(r=>r.workorderNo===selectedOrder.workorderNo)||empty} columns={mesScheduleColumns} label="工单排产详情"/><h3 className="section-title">查询窗口内的报工明细</h3><p className="subtitle">{visible?.reportMessage}</p><MesTable rows={visible?.reports.filter(r=>r.workorderNo===selectedOrder.workorderNo)||empty} columns={mesReportColumns} label="工单报工详情"/></div>}
  </DialogContent></Dialog>
 </div>;
}
