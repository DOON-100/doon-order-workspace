'use client';

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {RefreshCw,Factory,ClipboardList,CheckCircle2,TriangleAlert,Clock3,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogClose} from '@/components/ui/dialog';
import {mesOrderColumns,mesProcedureColumns,mesScheduleColumns,mesReportColumns,mesOrderView,mesMetrics,mesText,mesValue,type MesColumn,type MesRow,type MesDashboardData} from '@/lib/mes-dashboard';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {getBusinessTeamScope} from './business-team-client';
import {request,dateTime} from './ui';
import './mes-dashboard.css';

function MesTable({rows,columns,label,onOpen}:{rows:MesRow[];columns:MesColumn[];label:string;onOpen?:(row:MesRow,trigger:HTMLElement)=>void}){
 const values=useCallback((row:MesRow)=>columns.map(col=>row[col.key]),[columns]);
 const filters=useExcelColumnFilters(rows,values),[page,setPage]=useState(0),pageCount=Math.max(1,Math.ceil(filters.rows.length/25));
 useEffect(()=>setPage(0),[filters.filters,rows]);
 const visiblePage=Math.min(page,pageCount-1);
 return <section className="mes-table-section" aria-label={label}>
  <div className="mes-table-meta"><span>{filters.rows.length} / {rows.length} 条 · 每页 25 条</span><Button size="sm" variant="ghost" onClick={filters.clearFilters}>清除列筛选</Button></div>
  <div className="mes-table-scroll"><ExcelTable aria-label={label} filterModel={filters} className="mes-table"><thead><tr>{columns.map(col=><th key={col.key}>{col.label}</th>)}</tr></thead><tbody>
   {filters.rows.slice(visiblePage*25,(visiblePage+1)*25).map((row,i)=><tr key={[row.woid,row.wopid,row.wtid,row.wtaid,row.procedureNo,i].join(':')}>{columns.map(col=><td key={col.key} data-filter-value={row[col.key]??''} className={col.type==='number'?'mes-number':''}>{col.key==='workorderNo'&&onOpen?<button type="button" className="mes-order-link" aria-label={'查看工单 '+mesText(row.workorderNo)+' 详情'} onClick={e=>onOpen(row,e.currentTarget)}>{mesValue(row[col.key])}</button>:<span>{mesValue(row[col.key])}</span>}</td>)}</tr>)}
  </tbody></ExcelTable></div>
  {!filters.rows.length&&<p className="mes-empty">当前范围暂无记录。工序、排产和报工仅覆盖标明的查询窗口。</p>}
  <div className="mes-pagination"><Button size="sm" variant="outline" disabled={visiblePage===0} onClick={()=>setPage(visiblePage-1)}>上一页</Button><span>{visiblePage+1} / {pageCount}</span><Button size="sm" variant="outline" disabled={visiblePage+1>=pageCount} onClick={()=>setPage(visiblePage+1)}>下一页</Button></div>
 </section>;
}
const empty:MesRow[]=[];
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
 const cards=[{label:'工单总数',value:metrics.total,icon:ClipboardList,filter:'all'},{label:'生产中',value:metrics.inProgress,icon:Factory,filter:'生产中'},{label:'已完成',value:metrics.completed,icon:CheckCircle2,filter:'已完成'},{label:'异常工单',value:metrics.exception,icon:TriangleAlert,filter:'exception'},{label:'逾期工单',value:metrics.overdue,icon:Clock3,filter:'late'}];
 return <div className="mes-dashboard" data-mes-dashboard>
  <section className="mes-source-panel"><div><span className="mes-eyebrow">LIGHTMES / PRODUCTION</span><h2>生产现场，一处掌握</h2><p>工单、工序与报工按 MES 来源展示</p></div><div className="mes-source-actions"><label>工序 / 报工查询日期<input aria-label="工序和报工查询日期" type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><Button variant="outline" disabled={loading||syncing} onClick={()=>{setLoading(true);void load();}}><RefreshCw size={15}/>刷新看板</Button><Button disabled={!visible?.canRefresh||syncing||!!getBusinessTeamScope()} aria-busy={syncing} onClick={()=>void sync()}>{syncing?'正在同步…':'同步 MES 数据'}</Button></div></section>
  {error&&<p role="alert" className="mes-error">{error}</p>}
  {loading&&!visible&&<p role="status" className="mes-empty">正在读取 MES 看板…</p>}
  {visible&&<>
   <div className="mes-source-status" role="status"><span className={'mes-dot '+(visible.lastSuccessAt?'mes-dot-ready':'')}/><strong>{!visible.configured?'尚未连接':visible.lastSuccessAt?'已有成功快照':'已配置 · 尚未同步'}</strong><span>最后成功同步：{visible.lastSuccessAt?dateTime(visible.lastSuccessAt):'暂无'}</span>{visible.lastAttemptAt&&<span>最近尝试：{dateTime(visible.lastAttemptAt)}</span>}</div>
   {!visible.configured&&<div className="mes-setup"><h3>尚未配置 MES 只读凭证</h3><p>{visible.configurationMessage}</p><p>配置完成后，可同步实际工单。当前页面未载入演示数据。</p></div>}
   {visible.lastError&&<p role="alert" className="mes-error">最近同步未完成：{visible.lastError} 当前保留上次成功快照。</p>}
   <div className="mes-metrics">{cards.map(card=><button type="button" key={card.label} className={'mes-metric '+(state===card.filter?'mes-metric-active':'')} onClick={()=>{setState(card.filter);setTab('orders');}} aria-label={card.label+'筛选'}><span>{card.label}<card.icon size={17}/></span><b>{visible.lastSuccessAt?card.value:'—'}</b><small>{card.filter==='late'?'按 MES 工单交期':card.filter==='已完成'?'结产状态 / 实际完工时间':'当前授权来源范围'}</small></button>)}</div>
   <section className="mes-data-panel"><div className="mes-filters"><label><span>搜索工单或产品</span><input aria-label="搜索 MES 工单" placeholder="工单、产品、项目号、备注…" value={search} onChange={e=>setSearch(e.target.value)}/></label><label><span>客户代码</span><select aria-label="MES 客户筛选" value={customer} onChange={e=>setCustomer(e.target.value)}><option value="">全部客户</option>{customers.map(code=><option key={code} value={code}>{code||'未提供客户代码'}</option>)}</select></label><label><span>生产情况</span><select aria-label="MES 生产情况筛选" value={state} onChange={e=>setState(e.target.value)}><option value="all">全部情况</option><option value="生产中">生产中</option><option value="已完成">已完成</option><option value="待生产">待生产</option><option value="exception">异常</option><option value="late">逾期</option></select></label><Button variant="ghost" onClick={()=>{setSearch('');setCustomer('');setState('all');}}>重置条件</Button></div>
   <div role="tablist" aria-label="MES 数据分类" className="mes-tabs">{[['orders','工单总览'],['procedures','工序进度'],['schedules','排产情况'],['reports','报工明细']].map(([id,label])=><button type="button" role="tab" id={'mes-tab-'+id} aria-controls="mes-tab-content" aria-selected={tab===id} key={id} onClick={()=>setTab(id)}>{label}</button>)}</div>
   <p className="mes-window">{tab==='orders'?'工单为已配置状态范围的完整分页快照。':visible.windowStart?'查询窗口：'+visible.windowStart+' 至 '+visible.windowEnd+'（工序为窗口内有变化的任务，排产为窗口内的排产记录）':'尚无成功同步的查询窗口。'}{tab==='reports'&&' '+visible.reportMessage}</p>
   <div role="tabpanel" id="mes-tab-content" aria-labelledby={'mes-tab-'+tab}>
   {tab==='orders'&&<MesTable key={scope+':orders'} rows={filtered} columns={mesOrderColumns} label="MES 工单总览" onOpen={open}/>}
   {tab==='procedures'&&<MesTable key={scope+':procedures'} rows={rowsFor(visible.procedures)} columns={mesProcedureColumns} label="MES 工序进度" onOpen={open}/>}
   {tab==='schedules'&&<MesTable key={scope+':schedules'} rows={rowsFor(visible.schedules)} columns={mesScheduleColumns} label="MES 排产情况" onOpen={open}/>}
   {tab==='reports'&&<MesTable key={scope+':reports'} rows={rowsFor(visible.reports)} columns={mesReportColumns} label="MES 报工明细" onOpen={open}/>}
   </div></section>
   <p className="mes-footnote">MES 完工、各工序良品、包装报工与仓库入仓分别核对。看板查询不改变中台原订单、入仓数量或审批状态。</p>
  </>}
  <Dialog open={!!selectedOrder} onOpenChange={open=>{if(!open)setSelected('');}}><DialogContent className="mes-detail" showCloseButton={false} onCloseAutoFocus={e=>{e.preventDefault();if(detailTrigger.current?.isConnected)detailTrigger.current.focus();}}><DialogHeader><DialogTitle>工单详情 · {mesText(selectedOrder?.workorderNo)}</DialogTitle><DialogDescription>{visible?.sourceLabel} · 最后成功同步 {visible?.lastSuccessAt?dateTime(visible.lastSuccessAt):'暂无'}</DialogDescription><DialogClose asChild><Button variant="ghost" className="mes-detail-close" aria-label="关闭工单详情"><X size={18}/></Button></DialogClose></DialogHeader>
   {checkingDetail?<p role="status" className="mes-empty">正在核对工单读取权限…</p>:selectedOrder&&<div className="mes-detail-body"><dl className="mes-detail-fields">{mesOrderColumns.map(col=><div key={col.key}><dt>{col.label}</dt><dd>{mesValue(selectedOrder[col.key])}</dd></div>)}</dl><h3>工艺路线（来源原文）</h3><p className="mes-long-text">{mesValue(selectedOrder.allProcedure)}</p><h3>查询窗口内的工序变化</h3><MesTable rows={visible?.procedures.filter(r=>r.workorderNo===selectedOrder.workorderNo)||empty} columns={mesProcedureColumns} label="工单工序详情"/><h3>查询窗口内的排产情况</h3><MesTable rows={visible?.schedules.filter(r=>r.workorderNo===selectedOrder.workorderNo)||empty} columns={mesScheduleColumns} label="工单排产详情"/><h3>查询窗口内的报工明细</h3><p>{visible?.reportMessage}</p><MesTable rows={visible?.reports.filter(r=>r.workorderNo===selectedOrder.workorderNo)||empty} columns={mesReportColumns} label="工单报工详情"/></div>}
  </DialogContent></Dialog>
 </div>;
}
