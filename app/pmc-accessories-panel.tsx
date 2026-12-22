'use client';

import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowUpRight,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {MesTable,quantity as qty} from './mes-table';
import type {MesColumn,MesRow} from '@/lib/mes-dashboard';
import {accessoryFilters,accessoryMatches,accessoryTotals,canonical,type AccessoryData,type AccessoryFilter,type AccessoryRow} from '@/lib/pmc-accessories';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import {getBusinessTeamScope} from './business-team-client';
import {Kpi,fmt} from './dashboard-grid';
import {request,Input,Choice,dateTime} from './ui';

const options=Object.entries(accessoryFilters).map(([value,label])=>({value,label}));
const columns:MesColumn[]=[
  {key:'orderNo',label:'金蝶销售单'},{key:'customer',label:'客户'},{key:'name',label:'配件'},
  {key:'quantity',label:'订单数'},{key:'shipped',label:'已出库'},{key:'remaining',label:'待交付'},
  {key:'due',label:'客户交期'},{key:'workorderNo',label:'MES 工单'},{key:'process',label:'当前工序'},
  {key:'mesDue',label:'生产交期'},{key:'planned',label:'计划数'},{key:'completed',label:'已完工'},
  {key:'productionDue',label:'生产欠数'},{key:'stock',label:'入仓 / 入仓欠数'},{key:'material',label:'物料编码'},
  {key:'owner',label:'责任人'},{key:'expected',label:'预计完成'},{key:'note',label:'跟进备注'},{key:'checkedAt',label:'金蝶核对时间'},
];
const editableColumns=[{key:'action',label:'操作'},...columns];
function detail(r:AccessoryRow,today:string):MesRow{
  const over=r.shipped!==null&&r.shipped>r.quantity?' · 超出库 '+qty(r.shipped-r.quantity,r.unit):'';
  return {...r.tracking,action:'跟进',id:r.id,orderNo:r.orderNo,customer:r.customer,name:r.name,material:r.material,
    quantity:qty(r.quantity,r.unit),shipped:qty(r.shipped,r.unit)+over,
    remaining:r.closed?'已关闭':r.remaining===0?'已交付':qty(r.remaining,r.unit),
    due:(r.due||'缺交期')+(accessoryMatches(r,'late',today)?' · 逾期':''),
    workorderNo:r.jobs.map(j=>j.no).join('、')||'未关联',
    process:r.jobs.map(j=>j.process||(j.finished?'已完工':'未回传')).join('、'),
    mesDue:r.jobs.map(j=>j.due||'缺交期').join('、')+(accessoryMatches(r,'productionLate',today)?' · 逾期':''),
    planned:qty(r.planned,r.unit),completed:r.completed===null?'未回传':qty(r.completed,r.unit),
    productionDue:qty(r.productionDue,r.unit),stock:'待核实',checkedAt:dateTime(r.checkedAt)};
}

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
    {data.message&&<p className="subtitle" role="status">{data.message}</p>}
    {data.checkedAt&&<>
      <div className="pmc-dash-kpis">{counts.map(([type,label,n,unit])=>
        <Kpi key={type} label={label} value={fmt(n)} unit={unit} tone={n&&type==='late'?'danger':n&&['verify','soon'].includes(type)?'warn':undefined}
          onClick={()=>choose(type)} hint={'查看'+label}/>)}</div>
      <div className="panel-tools"><strong>待交付</strong>
        {totals.units.length?totals.units.map(([unit,n])=><b key={unit}>{qty(n,unit)}</b>):'暂无可汇总数量'}
        <span>按销售明细和单位汇总，独立于成品副数及其筛选。</span>
        {onNavigate&&<Button variant="outline" size="sm" onClick={()=>choose('all')}>配件订单跟进表<ArrowUpRight/></Button>}
      </div>
      {onNavigate&&data.rows.length>0&&<div className="grid gap-1">
        {rows.slice(0,4).map(row=><Button variant="ghost" className="h-auto flex-wrap justify-between" key={row.id} type="button" onClick={()=>onNavigate('pmc-accessories',{tab:'all',recordId:row.orderNo})}>
          <strong>{row.orderNo}</strong><span>{row.name}</span>
          <span className={accessoryMatches(row,'late',data.today)?'text-destructive':''}>{row.due||'缺交期'}</span>
          <b>{qty(row.remaining,row.unit)}</b></Button>)}
      </div>}
    </>}
    <small>金蝶批次 {dateTime(data.checkedAt)}　·　MES {dateTime(data.mesAt)}　·　按客户交期预警</small>
    {!onNavigate&&<>
      <div className="panel-tools">
        <Input className="min-w-0 flex-1 basis-60" aria-label="搜索配件" type="search" placeholder="搜索客户、销售单、工单、物料或责任人" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div><Choice label="配件状态" value={filter} onChange={v=>setFilter(v as AccessoryFilter)} options={options}/></div>
      </div>
      <small>交付欠数按金蝶订单数减已出库量核对。生产欠数逐张工单计算。尚未接入配件入仓凭证，入仓相关数值待核实。</small>
      <MesTable label="配件订单明细" columns={data.editable?editableColumns:columns} wrapValues
        rows={rows.map(row=>detail(row,data.today))}
        rowDetail={data.editable?{key:'action',label:'配件跟进',onOpen:record=>edit(rows.find(row=>row.id===record.id)??null)}:undefined}/>
      {editing&&<Tracking key={editing.id} row={editing} close={()=>edit(null)} reload={reload}/>}
    </>}
  </>;
}

export function PmcAccessoriesPanel({actorId,onNavigate,initialFilter,orderNo}:{actorId:string;onNavigate?:WorkspaceNavigate;initialFilter?:string;orderNo?:string}){
  const scope=actorId+'\0'+getBusinessTeamScope();
  const [filter,setFilter]=useState<AccessoryFilter>(initialFilter&&Object.hasOwn(accessoryFilters,initialFilter)?initialFilter as AccessoryFilter:'open');
  const result=useQuery<AccessoryData>({queryKey:['pmc-accessories-data',scope],
    queryFn:({signal})=>request('pmc-accessories-data',undefined,{signal}),gcTime:0});
  const reload=()=>void result.refetch();
  return <section className="min-w-0 space-y-3" aria-label="配件订单跟进">
    <div className="panel-tools"><strong>{onNavigate?'配件交付与生产进度':'金蝶销售明细 · MES 生产工单'}</strong>
      <Button size="sm" variant="outline" onClick={reload} disabled={result.isFetching}><RefreshCw/>刷新</Button></div>
    {result.isError?<p role="alert">{result.error.message}</p>:result.data?
      <Accessories key={scope} data={result.data} onNavigate={onNavigate} filter={filter} setFilter={setFilter} reload={reload} orderNo={orderNo}/>:
      <p role="status">正在读取配件明细…</p>}
  </section>;
}
