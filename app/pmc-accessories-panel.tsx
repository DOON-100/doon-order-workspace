'use client';

import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowUpRight,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Table,TableHeader,TableHead,TableBody,TableRow,TableCell} from '@/components/ui/table';
import {accessoryFilters,accessoryMatches,accessoryTotals,canonical,type AccessoryData,type AccessoryFilter,type AccessoryRow} from '@/lib/pmc-accessories';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import {getBusinessTeamScope} from './business-team-client';
import {Kpi,fmt} from './dashboard-grid';
import {request} from './ui';
import './styles/pmc-accessories.css';

const qty=(n:number|null,unit:string)=>n===null?'待核实':fmt(n)+' '+unit;
const stamp=(v:string)=>v?new Date(v).toLocaleString('zh-CN',{hour12:false}):'暂无';
const columns=['销售单 / 客户','物料 / 编码','订单数','已出库','待交付','客户交期','生产工单 / 当前工序',
  'MES 交期','计划数','已完工','生产欠数','入仓 / 入仓欠数','责任人 / 预计完成','跟进备注','金蝶核对时间'];

function Tracking({row,close,reload}:{row:AccessoryRow;close:()=>void;reload:()=>void}){
  const [draft,setDraft]=useState(row.tracking),[saving,setSaving]=useState(false),[error,setError]=useState('');
  async function save(){
    if(saving)return;
    setSaving(true);setError('');
    try{
      await request('pmc-accessory-followup',{id:row.id,customer:row.customer,material:row.material,orderNo:row.orderNo,...draft});
      close();reload();
    }catch(e){setError(e instanceof Error?e.message:'未保存，请重试。');}
    finally{setSaving(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!saving)close();}}>
    <DialogContent>
      <DialogHeader><DialogTitle>更新配件跟进</DialogTitle>
        <DialogDescription>{row.orderNo} · {row.name} · {row.material}</DialogDescription></DialogHeader>
      <label>责任人<Input maxLength={80} value={draft.owner} onChange={e=>setDraft({...draft,owner:e.target.value})}/></label>
      <label>预计完成日期<Input type="date" value={draft.expected} onChange={e=>setDraft({...draft,expected:e.target.value})}/></label>
      <label>跟进备注<Input maxLength={500} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
      {error&&<p role="alert">{error}</p>}
      <Button disabled={saving} onClick={()=>void save()}>{saving?'保存中…':'保存跟进'}</Button>
    </DialogContent>
  </Dialog>;
}

function Accessories({data,onNavigate,filter,setFilter,reload,orderNo}:{orderNo?:string;data:AccessoryData;onNavigate?:WorkspaceNavigate;
  filter:AccessoryFilter;setFilter:(f:AccessoryFilter)=>void;reload:()=>void}){
  const [search,setSearch]=useState(orderNo||''),[editing,edit]=useState<AccessoryRow|null>(null);
  const totals=accessoryTotals(data.rows,data.today),query=canonical(search);
  const choose=(f:AccessoryFilter)=>{
    if(onNavigate)onNavigate('pmc-accessories',{tab:f});
    else{setFilter(f);setSearch('');}
  };
  const rows=data.rows.filter(row=>accessoryMatches(row,filter,data.today)&&(!query||
    [row.orderNo,row.customer,row.material,row.name,row.tracking.owner,...row.jobs.map(j=>j.no)].some(v=>canonical(v).includes(query))))
    .sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||a.orderNo.localeCompare(b.orderNo));
  const counts:[AccessoryFilter,string,number,string][]=[
    ['open','待交付订单',totals.orders,'单'],['linked','已关联工单',totals.jobs,'张'],
    ['late','交付逾期',totals.late,'单'],['soon','7 天内到期',totals.soon,'单'],
    ['ready','完工待出库',totals.ready,'行'],['verify','交付待核实',totals.verify,'行'],
  ];
  return <>
    {data.message&&<p className="parts-notice" role="status">{data.message}</p>}
    {data.checkedAt&&<>
      <div className="pmc-dash-kpis">{counts.map(([type,label,n,unit])=>
        <Kpi key={type} label={label} value={fmt(n)} unit={unit} tone={n&&type==='late'?'danger':n&&['verify','soon'].includes(type)?'warn':undefined}
          onClick={()=>choose(type)} hint={'查看'+label}/>)}</div>
      <div className="parts-line"><strong>待交付</strong>
        {totals.units.length?totals.units.map(([unit,n])=><b key={unit}>{qty(n,unit)}</b>):'暂无可汇总数量'}
        <span>按销售明细和单位汇总，独立于成品副数及其筛选。</span>
        {onNavigate&&<Button variant="outline" size="sm" onClick={()=>choose('all')}>配件订单跟进表<ArrowUpRight/></Button>}
      </div>
      {onNavigate&&data.rows.length>0&&<div className="parts-priority">
        {rows.slice(0,4).map(row=><button key={row.id} type="button" onClick={()=>onNavigate('pmc-accessories',{tab:'all',recordId:row.orderNo})}>
          <strong>{row.orderNo}</strong><span>{row.name}</span>
          <span className={accessoryMatches(row,'late',data.today)?'parts-late':''}>{row.due||'缺交期'}</span>
          <b>{qty(row.remaining,row.unit)}</b></button>)}
      </div>}
    </>}
    <small>金蝶批次 {stamp(data.checkedAt)}　·　MES {stamp(data.mesAt)}　·　按客户交期预警</small>
    {!onNavigate&&<>
      <div className="parts-line">
        <Input aria-label="搜索配件" type="search" placeholder="搜索客户、销售单、工单、物料或责任人" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select aria-label="配件状态" value={filter} onChange={e=>setFilter(e.target.value as AccessoryFilter)}>
          {Object.entries(accessoryFilters).map(([k,label])=><option key={k} value={k}>{label}</option>)}
        </select>
        <span>显示 {rows.length} 行</span>
      </div>
      <small>交付欠数按金蝶订单数减已出库量核对。生产欠数逐张工单计算。尚未接入配件入仓凭证，入仓相关数值待核实。</small>
      <div className="parts-table" tabIndex={0} aria-label="配件明细，支持横向滚动">
        <Table><TableHeader><TableRow>{columns.map(c=><TableHead key={c}>{c}</TableHead>)}{data.editable&&<TableHead>操作</TableHead>}</TableRow></TableHeader>
          <TableBody>{rows.map(r=><TableRow key={r.id}>
            <TableCell><strong>{r.orderNo}</strong><small>{r.customer}</small></TableCell>
            <TableCell>{r.name}<small>{r.material}</small></TableCell>
            <TableCell>{qty(r.quantity,r.unit)}</TableCell><TableCell>{qty(r.shipped,r.unit)}</TableCell>
            <TableCell><b>{r.closed?'已关闭':r.remaining===0?'已交付':qty(r.remaining,r.unit)}</b>
              {r.shipped!==null&&r.shipped>r.quantity&&<small>超出库 {qty(r.shipped-r.quantity,r.unit)}</small>}</TableCell>
            <TableCell className={accessoryMatches(r,'late',data.today)?'parts-late':''}>{r.due||'缺交期'}</TableCell>
            <TableCell>{r.jobs.length?r.jobs.map(j=><div key={j.no}>{j.no} · {j.process||(j.finished?'已完工':'工序未回传')}</div>):'未关联'}</TableCell>
            <TableCell className={accessoryMatches(r,'productionLate',data.today)?'parts-late':''}>{r.jobs.map(j=><div key={j.no}>{j.due||'缺交期'}</div>)}</TableCell>
            <TableCell>{qty(r.planned,r.unit)}</TableCell><TableCell>{r.completed===null?'未回传':qty(r.completed,r.unit)}</TableCell>
            <TableCell>{qty(r.productionDue,r.unit)}</TableCell><TableCell>待核实</TableCell>
            <TableCell>{r.tracking.owner||'—'}<small>{r.tracking.expected}</small></TableCell>
            <TableCell className="parts-note">{r.tracking.note||'—'}</TableCell><TableCell>{stamp(r.checkedAt)}</TableCell>
            {data.editable&&<TableCell><Button variant="outline" size="sm" onClick={()=>edit(r)}>跟进</Button></TableCell>}
          </TableRow>)}</TableBody></Table>
        {data.checkedAt&&!rows.length&&<p>当前条件下暂无配件明细。</p>}
      </div>
      {editing&&<Tracking key={editing.id} row={editing} close={()=>edit(null)} reload={reload}/>}
    </>}
  </>;
}

export function PmcAccessoriesPanel({actorId,onNavigate,initialFilter,orderNo}:{actorId:string;onNavigate?:WorkspaceNavigate;initialFilter?:string;orderNo?:string}){
  const scope=actorId+'\0'+getBusinessTeamScope();
  const [filter,setFilter]=useState<AccessoryFilter>(initialFilter&&Object.hasOwn(accessoryFilters,initialFilter)?initialFilter as AccessoryFilter:'open');
  const result=useQuery<AccessoryData>({queryKey:['pmc-accessories-data',scope],
    queryFn:({signal})=>request('pmc-accessories-data',undefined,{signal}),gcTime:0,refetchInterval:120000});
  const reload=()=>void result.refetch();
  return <section className="pmc-parts" aria-label="配件订单跟进">
    <div className="parts-line"><strong>{onNavigate?'配件交付与生产进度':'金蝶销售明细 · MES 生产工单'}</strong>
      <Button size="sm" variant="outline" onClick={reload} disabled={result.isFetching}><RefreshCw/>刷新</Button></div>
    {result.isError?<p role="alert">{result.error.message}</p>:result.data?
      <Accessories key={scope} data={result.data} onNavigate={onNavigate} filter={filter} setFilter={setFilter} reload={reload} orderNo={orderNo}/>:
      <p role="status">正在读取配件明细…</p>}
  </section>;
}
