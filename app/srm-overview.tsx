'use client';

import {useState} from 'react';
import {Button} from '@/components/ui/button';
import type {SrmInvitation} from '@/lib/srm-contract';
import {DashboardGrid,dashboardWidgets,useDashboardLayout} from './dashboard-grid';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {Input} from './ui';

type Status=SrmInvitation['status'];
const actions={pending:'开始报价',draft:'继续填写',submitted:'查看回执',expired:'查看明细'};
const meta={
  incomplete:{label:'未完成',hint:'以正式提交为准，保存草稿不算完成'},
  submitted:{label:'已完成',hint:'可查询报价明细和提交回执'}
};
type Completion=keyof typeof meta;
export type SrmFilter=Completion|'all';
type ListProps={items:SrmInvitation[];onOpen:(item:SrmInvitation)=>void};
const completion=(status:Status):Completion=>status==='submitted'?'submitted':'incomplete';
const statuses=Object.keys(meta) as Completion[];
const widgets=dashboardWidgets({todo:['未完成报价',8],events:['最新动态',4],results:['已完成报价',12]});
const dateFormat=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
});
export const srmDate=(value:string)=>dateFormat.format(new Date(value));
export const taxLabel=(item:SrmInvitation)=>item.tax===13?'含税 13%':'不含税';
const done=(item:SrmInvitation)=>item.prices.filter(p=>p.unitPrice!==null&&p.moldFee!==null&&p.moq!==null&&p.leadDays!==null).length;
const progress=(item:SrmInvitation)=>done(item)+' / '+item.items.length;
const isTodo=(item:SrmInvitation)=>item.status==='pending'||item.status==='draft';
const due=(item:SrmInvitation)=>Date.parse(item.deadline);
const updated=(item:SrmInvitation)=>item.receipt?.submittedAt||(item.status==='expired'?item.deadline:item.savedAt||item.publishedAt);
const recent=(a:SrmInvitation,b:SrmInvitation)=>Date.parse(updated(b))-Date.parse(updated(a));

export function SrmStatus({status}:{status:Status}){
  return <span className="srm-tag" data-state={completion(status)}>{meta[completion(status)].label}</span>;
}

function Progress({item}:{item:SrmInvitation}){
  return <span className="srm-progress">
    <progress value={done(item)} max={item.items.length} aria-label="填写进度"/>{progress(item)} 项
  </span>;
}

function Tabs<T extends string>({options,value,onSelect,label}:{
  options:{key:T;label:string;count:number}[];value:T;onSelect:(key:T)=>void;label:string;
}){
  return <div className="srm-tabs" role="group" aria-label={label}>{options.map(option=>
    <button type="button" key={option.key} aria-pressed={value===option.key} onClick={()=>onSelect(option.key)}>
      {option.label} {option.count}
    </button>)}</div>;
}

function NoItems({title,detail}:{title:string;detail?:string}){
  return <div className="srm-no-items"><strong>{title}</strong>{detail}</div>;
}

export function SrmDashboard({name,userId,company,items,now,onOpen,onList}:ListProps&{
  name:string;userId:string;company:string;now:number;onList:(filter:SrmFilter)=>void;
}){
  const dashboard=useDashboardLayout('doon-srm-overview-'+userId,widgets.defaults,widgets.labels);
  const all=items.filter(isTodo).sort((a,b)=>due(a)-due(b));
  const expired=items.filter(i=>i.status==='expired').sort(recent);
  const todo=[...all,...expired];
  const records=items.filter(i=>i.status==='submitted').sort(recent);
  const urgent=all.filter(i=>due(i)-now<=72*3600_000).length;
  const hour=new Date(now).getHours();
  const greeting=hour<12?'上午好':hour<18?'下午好':'晚上好';
  const entries=[...items].sort(recent).slice(0,6);
  return <>
    <div className="srm-heading">
      <div>
        <p className="srm-eyebrow">SUPPLIER HOME</p>
        <h1>{greeting}，{name}</h1>
        <p>{company} · 未完成 <b>{todo.length}</b> 单{urgent>0&&<>，其中 <strong className="srm-warning">{urgent} 单将在 3 天内截止</strong></>}，已完成 <b>{records.length}</b> 单。</p>
      </div>
      <div className="srm-actions">
        {all[0]&&<Button size="sm" onClick={()=>onOpen(all[0])}>处理最紧急询价</Button>}
        <Button size="sm" variant="outline" onClick={()=>onList('all')}>全部询价单</Button>
        {dashboard.controls}
      </div>
    </div>
    <section className="srm-pipeline" aria-label="报价完成情况">
      {statuses.map(status=><button type="button" key={status} onClick={()=>onList(status)}>
        <span><i className="srm-dot" data-state={status}/>{meta[status].label}</span>
        <strong>{status==='submitted'?records.length:todo.length}</strong><small>{meta[status].hint}</small>
      </button>)}
    </section>
    <DashboardGrid dashboard={dashboard} renderWidgetBody={id=>{
      if(id==='events')return entries.length?<ul className="srm-events">
        {entries.map(i=><li key={i.id}><button type="button" onClick={()=>onOpen(i)}>
          <i className="srm-dot" data-state={completion(i.status)}/>
          <span><b>{i.rfqNo}</b> · {i.receipt?'报价已完成':i.status==='expired'?'已截止，报价未完成':i.savedAt?'已保存草稿':'收到新询价'}
            <small>{i.receipt?.receiptNo||i.title}</small></span>
          <time dateTime={updated(i)}>{srmDate(updated(i)).slice(5)}</time>
        </button></li>)}
      </ul>:<NoItems title="暂无动态" detail="新询价和提交记录将显示在这里"/>;
      const pending=id==='todo';
      const rows=pending?todo:records;
      return <>
        {rows.length>5&&<div className="srm-widget-tools">
          <Button size="xs" variant="link" onClick={()=>onList(pending?'incomplete':'submitted')}>查看全部</Button>
        </div>}
        {rows.length?<div className="srm-scroll">
          <table className="srm-summary">
            <thead><tr><th>询价单</th><th>{pending?'截止时间':'回执编号'}</th>
              <th>{pending?'填写进度':'物料数量'}</th><th>{pending?'状态':'提交时间'}</th><th>操作</th></tr></thead>
            <tbody>{rows.slice(0,5).map(i=><tr key={i.id}>
              <td><button type="button" className="srm-id" onClick={()=>onOpen(i)}>{i.rfqNo}</button><small>{i.title}</small></td>
              <td className={pending&&due(i)-now<=86400000?'srm-warning':''}>{i.receipt?.receiptNo||srmDate(i.deadline)}{i.status==='expired'&&<small>已过截止时间</small>}</td>
              <td>{pending?<Progress item={i}/>:i.items.length+' 项'}</td>
              <td>{i.receipt?<>{srmDate(i.receipt.submittedAt)}<small>{i.receipt.submittedBy}</small></>:<SrmStatus status={i.status}/>}</td>
              <td><Button size="sm" variant={isTodo(i)?'default':'outline'} onClick={()=>onOpen(i)}>{actions[i.status]}</Button></td>
            </tr>)}</tbody>
          </table>
        </div>:pending?<NoItems title="暂无未完成的报价" detail="新的询价邀请到达后会出现在这里"/>:
          <NoItems title="暂无已完成的报价"/>}
      </>;
    }}/>
  </>;
}

const tableValues=(i:SrmInvitation)=>[i.rfqNo,i.title,i.version,srmDate(i.publishedAt),srmDate(i.deadline),
  taxLabel(i),progress(i),meta[completion(i.status)].label,i.savedAt?srmDate(i.savedAt):''];
const receiptValues=(i:SrmInvitation)=>[i.receipt?.receiptNo,i.rfqNo,i.title,i.version,
  i.receipt?srmDate(i.receipt.submittedAt):'',i.receipt?.submittedBy,i.items.length,taxLabel(i)];

export function SrmList({items,receipts,initialFilter,onOpen}:ListProps&{receipts:boolean;initialFilter:SrmFilter}){
  const [filter,setFilter]=useState<SrmFilter>(initialFilter);
  const [query,setQuery]=useState('');
  const values=receipts?receiptValues:tableValues;
  const rows=items.filter(i=>(receipts?!!i.receipt:filter==='all'||completion(i.status)===filter)&&
    values(i).some(v=>String(v).toLowerCase().includes(query.trim().toLowerCase()))).sort(recent);
  const model=useSortedExcelColumnFilters(rows,values);
  const columns=receipts?['回执编号','询价单号','标题','版本','提交时间','提交人','物料数量','计价口径']:
    ['询价单号','标题','版本','发布时间','截止时间','计价口径','填写进度','状态','草稿保存时间'];
  return <>
    <div className="srm-heading">
      <div>
        <p className="srm-eyebrow">{receipts?'QUOTATION RECEIPTS':'SUPPLIER RFQ LIST'}</p>
        <h1>{receipts?'已交报价回执':'全部询价单'}</h1>
        <p>{receipts?'正式提交后可在这里核对本企业的报价明细、提交人和提交时间。':'仅显示本企业获邀的询价单。查看详情不会改变报价状态。'}</p>
      </div>
    </div>
    <section className="srm-panel">
      <div className="srm-list-tools">
        {!receipts&&<Tabs label="询价状态" value={filter} onSelect={setFilter} options={[{key:'all',label:'全部',count:items.length},
          ...statuses.map(key=>({key,label:meta[key].label,count:items.filter(i=>completion(i.status)===key).length}))]}/>}
        <Input value={query} onChange={e=>setQuery(e.target.value)} type="search" aria-label="搜索询价" placeholder={receipts?'搜索回执编号、询价单号或标题':'搜索询价单号、标题或截止时间'}/>
      </div>
      <div className="srm-scroll">
        <ExcelTable filterModel={model} persistView={false} aria-label={receipts?'报价回执列表':'询价单列表'} className="srm-summary">
          <thead><tr>{columns.map(col=><th key={col}>{col}</th>)}<th data-excel-no-filter="">操作</th></tr></thead>
          <tbody>{model.rows.map(i=><tr key={i.id}>
            {values(i).map((value,j)=><td key={columns[j]}>{!j?<button type="button" className="srm-id" onClick={()=>onOpen(i)}>{value}</button>:
              !receipts&&j===7?<SrmStatus status={i.status}/>:value||'—'}</td>)}
            <td><Button size="sm" variant={isTodo(i)?'default':'outline'} onClick={()=>onOpen(i)}>{actions[i.status]}</Button></td>
          </tr>)}</tbody>
        </ExcelTable>
      </div>
      {!model.rows.length&&<NoItems title={receipts?'暂无匹配的报价回执':'暂无匹配的询价单'}/>}
    </section>
  </>;
}
