'use client';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {ArrowUpRight,Download,RefreshCw,Package,Truck,ClipboardList,Clock3} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {getBusinessTeamScope} from './business-team-client';
import './kingdee-pending-details.css';
import {BusinessTeamDownloadButton} from './business-team-download';
import {request} from './ui';
import {dateValue,today} from '@/lib/ledger';
import {consumePendingDashboardHandoff,matchesPendingDashboardPreset,setPendingDashboardHandoff,type PendingCloseScope,type PendingDashboardPreset,type PendingTimeRange} from '@/lib/kingdee-pending-handoff';
import {supplierWorkspaceSpaces} from '@/lib/supplier-workspace';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import './supplier-workspace.css';
import {KingdeeSyncButton} from './kingdee-sync-button';

type SourceRow={sourceRow:number;values:(string|number|boolean|null)[];displayValues:string[];rowType:'data'|'summary'|'blank'};
type Metadata={filename:string;sourceAsOf:string;sourceFilter:string;sourceSheet:string;sourceAccount?:string;importedAt:string;rowCount:number;orderCount:number;supplierCount:number;quantityMeaning:string;apiAddedCount?:number;syncMode?:string;fullSyncedAt?:string;scope?:'all'|'authorized';fullSyncPending?:boolean;windowFrom?:string;windowTo?:string};
type Snapshot={id:string;headers:string[];rows:SourceRow[];metadata:Metadata};
type SourceData={snapshot:Snapshot|null;canImport:boolean;canDownloadOriginal:boolean;history:Array<{id:string;metadata:Metadata}>};
const sourceUrl='https://tf.jdy.com/ierp/index.html?formId=home_page';
const dateText=(value:string)=>value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';

export function KingdeePendingPanel({overview=false,onNavigate,onDirtyChange}:{overview?:boolean;onNavigate:WorkspaceNavigate;onDirtyChange:(dirty:boolean)=>void}){
 const cache=useQueryClient(),[snapshotId,setSnapshotId]=useState(''),teamScope=getBusinessTeamScope();
 const [selection,setSelection]=useState<{snapshot:string;team:string;sourceRow:number;values:string}|null>(null),detailTrigger=useRef<HTMLElement|null>(null),tablePanelRef=useRef<HTMLElement|null>(null);
 const query=useQuery<SourceData>({queryKey:['kingdee-pending',snapshotId,teamScope],queryFn:()=>request('kingdee-pending-data'+(snapshotId?'?id='+encodeURIComponent(snapshotId):''))});
 const snapshot=query.data?.snapshot,headers=snapshot?.headers||[],metadata=snapshot?.metadata;
 const [initialHandoff]=useState(()=>consumePendingDashboardHandoff());
 const [q,setQ]=useState(()=>initialHandoff?.q||''),[supplier,setSupplier]=useState(()=>initialHandoff?.supplier||''),[buyer,setBuyer]=useState(()=>initialHandoff?.buyer||''),[period,setPeriod]=useState<string>(()=>initialHandoff?.period||'all'),[quickInStatus,setQuickInStatus]=useState(''),[page,setPage]=useState(0),[showSummary,setShowSummary]=useState(false);
 const [dashboardFilter,setDashboardFilter]=useState<{label:string;closeScope?:PendingCloseScope;timeRange?:PendingTimeRange;itemName?:string;preset?:PendingDashboardPreset}|null>(()=>initialHandoff?{label:initialHandoff.label,closeScope:initialHandoff.closeScope,timeRange:initialHandoff.timeRange,itemName:initialHandoff.itemName,preset:initialHandoff.preset}:null);
 const sourceRows=useMemo(()=>(snapshot?.rows||[]).filter(row=>row.rowType==='data'),[snapshot]);
 const index=(name:string)=>headers.indexOf(name),cell=(row:SourceRow,name:string)=>String(row.displayValues[index(name)]??'').trim();
 const receivedIndex=index('已入库数量'),receivedAuxIndex=index('已入库辅助数量');
 const hasUnverifiedReceipt=sourceRows.some(row=>receivedIndex>=0&&row.values[receivedIndex]==null||receivedAuxIndex>=0&&/^BL/i.test(cell(row,'商品编码'))&&row.values[receivedAuxIndex]==null);
 const suppliers=useMemo(()=>[...new Set(sourceRows.map(row=>cell(row,'供应商')).filter(Boolean))].sort(),[sourceRows,headers]);
 const buyers=useMemo(()=>[...new Set(sourceRows.map(row=>cell(row,'业务员')).filter(Boolean))].sort(),[sourceRows,headers]);
 const currentDate=useMemo(()=>today(),[]),weekEnd=useMemo(()=>new Date(new Date(currentDate+'T00:00:00Z').getTime()+7*86400000).toISOString().slice(0,10),[currentDate]);
 const dueDate=(row:SourceRow)=>dateValue(cell(row,'预计交货日期'))||dateValue(row.values[index('预计交货日期')]);
 const late=(row:SourceRow)=>{const due=dueDate(row);return !!due&&due<currentDate;};
 const baseRows=useMemo(()=>sourceRows.filter(row=>(!q||row.displayValues.join(' ').toLowerCase().includes(q.toLowerCase()))&&(!supplier||cell(row,'供应商')===supplier)&&(!buyer||cell(row,'业务员')===buyer)&&(!quickInStatus||cell(row,'行入库状态')===quickInStatus)&&(period==='all'||period==='late'&&late(row)||period==='week'&&dueDate(row)>=currentDate&&dueDate(row)<=weekEnd)&&(!dashboardFilter||matchesPendingDashboardPreset({po:cell(row,'单据编号'),dueIso:dueDate(row),inStatus:cell(row,'行入库状态'),unit:cell(row,'单位'),itemName:cell(row,'商品名称')||cell(row,'商品编码'),itemCode:cell(row,'商品编码'),orderedQuantity:row.values[index('数量')],receivedQuantity:row.values[receivedIndex],auxiliaryUnit:cell(row,'辅助单位'),orderedAuxQuantity:row.values[index('辅助数量')],receivedAuxQuantity:row.values[receivedAuxIndex],receivedAuxUnit:index('已入库辅助单位')>=0?cell(row,'已入库辅助单位'):undefined,closeStatus:cell(row,'关闭状态'),rowCloseStatus:cell(row,'行关闭状态')},dashboardFilter.preset,dashboardFilter.closeScope,currentDate,dashboardFilter.itemName,dashboardFilter.timeRange))),[sourceRows,headers,q,supplier,buyer,quickInStatus,period,dashboardFilter,currentDate,weekEnd]);
 const metricCounts=useMemo(()=>{
  const pos=new Set<string>();
  let lateN=0,weekN=0,unreceivedN=0;
  for(const row of sourceRows){
   const po=cell(row,'单据编号');if(po)pos.add(po);
   const due=dueDate(row);
   if(due){if(due<currentDate)lateN++;else if(due<=weekEnd)weekN++;}
   if(cell(row,'行入库状态')==='未入库')unreceivedN++;
  }
  return {poCount:pos.size,lateN,weekN,unreceivedN};
 },[sourceRows,headers,currentDate,weekEnd]);
 const columnModel=useExcelColumnFilters(baseRows,row=>[row.sourceRow,...headers.map((_,i)=>row.displayValues[i]??'')]);
 const filtered=columnModel.rows;
 const selectedRow=!query.isError&&selection?.snapshot===snapshot?.id&&selection?.team===teamScope?sourceRows.find(row=>row.sourceRow===selection.sourceRow&&JSON.stringify(row.values)===selection.values):undefined;
 const openDetails=(row:SourceRow,trigger:HTMLElement)=>{if(!snapshot||query.isError)return;detailTrigger.current=trigger;setSelection({snapshot:snapshot.id,team:teamScope,sourceRow:row.sourceRow,values:JSON.stringify(row.values)});};
 const closeDetails=()=>setSelection(null);
 useEffect(()=>{if(selection&&!selectedRow)setSelection(null);},[selection,selectedRow]);
 useEffect(()=>setPage(0),[columnModel.filters]);
 const headerSchema=JSON.stringify(headers);
 useEffect(()=>columnModel.clearFilters(),[snapshotId,headerSchema]);
 const pageCount=Math.max(1,Math.ceil(filtered.length/50)),safePage=Math.min(page,pageCount-1),visible=filtered.slice(safePage*50,(safePage+1)*50);
 useEffect(()=>{setPage(0);},[q,supplier,buyer,quickInStatus,period,snapshotId]);
 useEffect(()=>{onDirtyChange(false);return()=>onDirtyChange(false);},[onDirtyChange]);
 useEffect(()=>{if(!initialHandoff)return;const raf=requestAnimationFrame(()=>{tablePanelRef.current?.scrollIntoView({behavior:'instant',block:'start'});});return()=>cancelAnimationFrame(raf);},[initialHandoff]);
 const reset=()=>{setQ('');setSupplier('');setBuyer('');setQuickInStatus('');setPeriod('all');setDashboardFilter(null);setPage(0);};
 return <div className="supplier-workspace">
  <section className="supplier-source-hero"><div><span className="supplier-eyebrow">DOON · 供应商管理</span><h2>{overview?'从未上货到齐料交付':'采购未上货订单总表'}</h2><p>以金蝶采购记录为依据，集中查看供应商、采购物料与交期。</p><div className="supplier-source-badges"><span>{metadata?'金蝶数据已同步':'等待首次同步'}</span><span>本次读取截至 {metadata?.sourceAsOf?dateText(metadata.sourceAsOf):'—'}</span><span>{metadata?.scope==='authorized'?'当前授权范围明细':'金蝶当前明细'}</span></div></div><div className="supplier-source-actions"><Button variant="outline" size="sm" onClick={()=>onNavigate('supplier-pending-dashboard')}>查看采购看板 <ArrowUpRight size={15}/></Button><a className="supplier-source-link" href={sourceUrl} target="_blank" rel="noreferrer">打开金蝶 <ArrowUpRight size={16}/></a>{query.data?.canImport&&<KingdeeSyncButton onSynchronized={()=>{setSnapshotId('');reset();void cache.invalidateQueries({queryKey:['kingdee-pending']});}}/>}</div></section>
  {query.isError&&<div className="error notice" role="alert">金蝶来源数据读取失败：{(query.error as Error).message}<Button variant="outline" onClick={()=>void query.refetch()}>重试</Button></div>}
  {metadata?.fullSyncPending&&<p className="notice" role="status">等待按报表口径完成首次近一年全量同步，期间仍可查看已有明细。</p>}
  {metadata?.windowFrom&&metadata.windowTo&&<p>最近同步的单据日期范围 {metadata.windowFrom} 至 {metadata.windowTo}</p>}
  {hasUnverifiedReceipt&&<p className="notice" role="status">已入库数量或 BL 商品的已入库辅助数量为空时，等待金蝶入库明细核对。</p>}
  <div className="supplier-source-metrics supplier-source-metrics-interactive">
   <button type="button" className={'supplier-metric-card'+(!overview&&!dashboardFilter&&period==='all'&&!quickInStatus?' is-active':'')} onClick={()=>{if(overview){setPendingDashboardHandoff({label:'全部未上货明细'});onNavigate('supplier-pending');}else reset();}}>
    <span className="supplier-metric-top"><span>全部未上货</span><ClipboardList size={18}/></span>
    <strong>{sourceRows.length.toLocaleString('zh-CN')}<small>条</small></strong>
    <span className="supplier-metric-sub">{metricCounts.poCount.toLocaleString('zh-CN')} 张采购单 · {suppliers.length} 家供应商</span>
   </button>
   <button type="button" className={'supplier-metric-card is-danger'+(!overview&&period==='late'?' is-active':'')} onClick={()=>{if(overview){setPendingDashboardHandoff({label:'原交期已过',period:'late'});onNavigate('supplier-pending');}else{setDashboardFilter(null);setPeriod(period==='late'?'all':'late');}}}>
    <span className="supplier-metric-top"><span>原交期已过</span><Clock3 size={18}/></span>
    <strong>{metricCounts.lateN.toLocaleString('zh-CN')}<small>条</small></strong>
    <span className="supplier-metric-sub">点击筛选预计交货日期早于今日</span>
   </button>
   <button type="button" className={'supplier-metric-card is-safe'+(!overview&&period==='week'?' is-active':'')} onClick={()=>{if(overview){setPendingDashboardHandoff({label:`未来 7 天到期（${currentDate} ~ ${weekEnd}）`,period:'week'});onNavigate('supplier-pending');}else{setDashboardFilter(null);setPeriod(period==='week'?'all':'week');}}}>
    <span className="supplier-metric-top"><span>未来 7 天到期</span><Truck size={18}/></span>
    <strong>{metricCounts.weekN.toLocaleString('zh-CN')}<small>条</small></strong>
    <span className="supplier-metric-sub">安全期内（{currentDate} ~ {weekEnd}）</span>
   </button>
   <button type="button" className={'supplier-metric-card is-brand'+(!overview&&quickInStatus==='未入库'?' is-active':'')} onClick={()=>{if(overview){setPendingDashboardHandoff({label:'行入库状态：未入库',preset:{kind:'inStatus',status:'未入库'}});onNavigate('supplier-pending');}else{setDashboardFilter(null);setQuickInStatus(quickInStatus==='未入库'?'':'未入库');}}}>
    <span className="supplier-metric-top"><span>完全未入库</span><Package size={18}/></span>
    <strong>{metricCounts.unreceivedN.toLocaleString('zh-CN')}<small>条</small></strong>
    <span className="supplier-metric-sub">点击筛选尚未有任何到货的明细</span>
   </button>
  </div>
  {overview&&<section className="supplier-space-grid" aria-label="供应商二级空间">{supplierWorkspaceSpaces.map((space,i)=><button key={space.id} onClick={()=>onNavigate(space.id)}><span>{String(i+1).padStart(2,'0')}</span><h3>{space.label}</h3><p>{space.detail}</p><ArrowUpRight size={18}/></button>)}</section>}
  {!overview&&<section ref={tablePanelRef} className="supplier-source-panel"><div className="supplier-source-heading"><div><h3 className="supplier-source-title-row"><span>金蝶采购总表 · {filtered.length.toLocaleString()} 条明细</span>{dashboardFilter&&<span className="dashboard-handoff-chip" role="status"><span>来自看板筛选 · {dashboardFilter.label}</span><button type="button" aria-label="清除看板筛选" title="清除看板筛选" onClick={reset}>×</button></span>}</h3><p>{metadata?`${metadata.sourceAccount||'金蝶采购报表'} · ${metadata.sourceSheet} · 最近成功同步 ${dateText(metadata.importedAt)}`:'同步后显示金蝶采购明细。'}</p></div><div className="supplier-source-actions"><Button variant="outline" size="sm" onClick={()=>void query.refetch()} disabled={query.isFetching}><RefreshCw size={15}/>刷新中台</Button>{snapshot&&query.data?.canDownloadOriginal&&<BusinessTeamDownloadButton variant="outline" size="sm" href={'/api/workspace/kingdee-pending-file?id='+encodeURIComponent(snapshot.id)}><Download size={15}/>来源原表</BusinessTeamDownloadButton>}</div></div>
   <div className="supplier-source-filter"><label className="supplier-source-search">搜索<input aria-label="搜索金蝶未上货记录" placeholder="采购单号、物料、客户订单或备注" value={q} onChange={e=>setQ(e.target.value)}/></label><label>供应商<select aria-label="未上货供应商" value={supplier} onChange={e=>setSupplier(e.target.value)}><option value="">全部供应商</option>{suppliers.map(name=><option key={name}>{name}</option>)}</select></label><label>采购员<select aria-label="未上货采购员" value={buyer} onChange={e=>setBuyer(e.target.value)}><option value="">全部采购员</option>{buyers.map(name=><option key={name}>{name}</option>)}</select></label><label>金蝶交期<select aria-label="未上货交期" value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">全部交期</option><option value="late">原交期已过</option><option value="week">未来 7 天到期</option></select></label><Button variant="ghost" size="sm" onClick={reset}>清除筛选</Button></div>
   <div className="supplier-source-table-wrap"><ExcelTable className="supplier-source-table" filterModel={columnModel}><thead><tr><th>源行</th>{headers.map((header,i)=><th key={i}>{header||`第 ${i+1} 列`}</th>)}<th data-excel-no-filter data-excel-no-freeze className="supplier-source-detail-action">详情</th></tr></thead><tbody>{visible.map(row=><tr key={row.sourceRow}><td><button type="button" className="supplier-source-row-link" aria-label={`查看采购源行 ${row.sourceRow} 详情`} onClick={event=>openDetails(row,event.currentTarget)}>{row.sourceRow}</button></td>{headers.map((header,i)=><td key={i} title={row.displayValues[i]} className={header==='预计交货日期'&&late(row)?'supplier-source-overdue':undefined}>{['供应商','商品名称','物料名称','商品编码','物料编码','单据编号'].includes(header)&&row.displayValues[i]?<button type="button" className="supplier-source-row-link" aria-label={`查看采购源行 ${row.sourceRow} 详情：${row.displayValues[i]}`} onClick={event=>openDetails(row,event.currentTarget)}>{row.displayValues[i]}</button>:row.displayValues[i]||'—'}</td>)}<td className="supplier-source-detail-action"><Button type="button" variant="outline" size="sm" onClick={event=>openDetails(row,event.currentTarget)}>查看详情</Button></td></tr>)}</tbody>{showSummary&&snapshot&&<tfoot>{snapshot.rows.filter(row=>row.rowType==='summary').map(row=><tr key={row.sourceRow}><td>{row.sourceRow}</td>{headers.map((_,i)=><td key={i}>{row.displayValues[i]}</td>)}<td className="supplier-source-detail-action"/></tr>)}</tfoot>}</ExcelTable>{!filtered.length&&(query.isPending?<div className="workspace-loading-state" style={{minHeight:180}} role="status" aria-label="正在加载"><span className="workspace-spinner"/></div>:<div className="supplier-source-empty">{snapshot?'当前筛选没有记录。':'尚未同步金蝶记录。可点击“同步金蝶总表”读取金蝶数据。'}</div>)}</div>
   <div className="supplier-source-footer"><span>原始顺序 · 共 {filtered.length} 条 · 第 {safePage+1} / {pageCount} 页</span><label><input type="checkbox" checked={showSummary} onChange={e=>setShowSummary(e.target.checked)}/>显示金蝶原始合计（不随筛选变化）</label><div><Button variant="outline" size="sm" disabled={safePage===0} onClick={()=>setPage(safePage-1)}>上一页</Button><Button variant="outline" size="sm" disabled={safePage+1>=pageCount} onClick={()=>setPage(safePage+1)}>下一页</Button></div></div>
  </section>}
  <Dialog open={!!selectedRow} onOpenChange={open=>{if(!open)closeDetails();}}><DialogContent className="supplier-pending-detail-dialog" showCloseButton={false} onCloseAutoFocus={event=>{event.preventDefault();if(detailTrigger.current?.isConnected)detailTrigger.current.focus();}}><DialogHeader><div className="supplier-pending-detail-heading"><div><DialogTitle>采购原始明细详情</DialogTitle><DialogDescription>{selectedRow?`${cell(selectedRow,'供应商')||'供应商待核对'} · ${cell(selectedRow,'单据编号')||'单号待核对'} · 源行 ${selectedRow.sourceRow}`:''}</DialogDescription></div><Button type="button" variant="outline" aria-label="关闭采购原始明细详情" onClick={closeDetails}>关闭</Button></div></DialogHeader>{selectedRow&&metadata&&<><p className="supplier-pending-detail-source">来源：{metadata.filename} · {metadata.sourceSheet} · 来源截至 {metadata.sourceAsOf||'未提供'}。{metadata.quantityMeaning||'数量沿用原表口径，不推定为剩余未上货数量。'}这里只读展示当前授权源行，不修改金蝶或采购跟进记录。</p><div className="supplier-pending-detail-scroll"><ExcelTable aria-label="采购原始明细全部字段"><thead><tr><th>字段</th><th>原表显示值</th><th>保存的原始值</th><th>数据类型</th></tr></thead><tbody>{headers.map((header,i)=>{const raw=selectedRow.values[i],shown=selectedRow.displayValues[i],calculated=snapshot?.id==='kingdee_api_current'&&header==='剩余备货天数';return <tr key={i}><th scope="row">{header||`第 ${i+1} 列`}</th><td>{shown===''||shown===undefined?'（空白）':shown}</td><td>{calculated?'（中台计算）':raw===null||raw===undefined?'（空值）':raw===''?'（空字符串）':typeof raw==='boolean'?(raw?'TRUE':'FALSE'):String(raw)}</td><td>{calculated&&typeof raw==='number'?'计算值（自然日）':raw===null||raw===undefined?'空值':typeof raw==='number'?'数字':typeof raw==='boolean'?'布尔值':'文本'}</td></tr>;})}</tbody></ExcelTable></div></>}</DialogContent></Dialog>
 </div>;
}
