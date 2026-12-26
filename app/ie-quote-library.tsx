'use client';

import {useMemo,useRef,useState,type MouseEvent} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Badge} from '@/components/ui/badge';
import type {IeQuoteLibraryDetail,IeQuoteLibraryRow} from '@/lib/ie-quote-library';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {dateTime,Choice,Empty} from './ui';
import {money,ReadFailure,show,useSourcePage,useSourceRead,type RejectSource} from './ie-quote-source-shared';
import {WorkspaceHistoryCard} from './workspace-history-card';
import './styles/ie-quote-source.css';

type Row=IeQuoteLibraryRow;
type Props={onArchive?:()=>void};
type Index={items:Row[];canReadArchive:boolean};
const types={source:'来源原价',draft:'核价草稿',engineering:'工程报价'};
const price=(value:number|null)=>value===null?'—':money.format(value);
const statusBadgeClass=(status:string)=>/已释放|已确认|已审核|启用/.test(status)?'ieq-badge-good':
 /待|退回|核实|草稿/.test(status)?'ieq-badge-warning':'ieq-badge-neutral';
const date=(value:string)=>value.includes('T')?dateTime(value):show(value);
const day=(value:string)=>dateTime(value).split(' ')[0];
const hasHistory=(group:Row[]|undefined)=>!!group?.length&&group[0].version!==group[group.length-1].version;
const key=(row:Row)=>JSON.stringify([row.kind,row.id,row.version,row.lineId]);
const orderKey=(row:Row)=>JSON.stringify([row.kind,row.id]);
const columns=['日期','单号 / 来源','版本','类别','客户编号','客户','款号','色号','图号','数量','成本（元）','报价（元）','报价（美元）','经办人','状态'];
const values=(row:Row)=>[
 row.date,row.number,row.version,types[row.kind],row.customerCode,row.customerName,row.model,row.color,row.drawingNo,
 row.quantity,row.cost,row.cny,row.usd,row.updatedBy,row.status
];
const queryOf=({kind,id,version,lineId}:Row)=>new URLSearchParams({kind,id,version:String(version),lineId}).toString();

export default function IeQuoteLibrary({onArchive}:Props){
 const [blocked,setBlocked]=useState('');
 return blocked?<ReadFailure message={blocked} retry={()=>setBlocked('')}/>:
  <LibraryTable team={getBusinessTeamScope()} reject={setBlocked} onArchive={onArchive}/>;
}

function LibraryTable({team,reject,onArchive}:Props&{team:string;reject:RejectSource}){
 const {value,error,retry}=useSourceRead<Index>('ie-quote-library',team,reject);
 const [query,setQuery]=useState(''),[kind,setKind]=useState('all'),[versions,setVersions]=useState('latest');
 const [selected,setSelected]=useState<Row|null>(null);
 const trigger=useRef<HTMLButtonElement|null>(null);
 const groups=useMemo(()=>{
  const map=new Map<string,Row[]>();
  for(const row of value?.items??[]){
   const id=orderKey(row),group=map.get(id);
   if(group)group.push(row);else map.set(id,[row]);
  }
  for(const group of map.values())group.sort((a,b)=>b.version-a.version);
  return map;
 },[value]);
 const matches=useMemo(()=>{
  const term=query.trim().toLowerCase();
  return (value?.items??[]).filter(row=>(kind==='all'||kind===row.kind)&&
   (versions==='all'||groups.get(orderKey(row))?.[0].version===row.version)&&
   (!term||values(row).some(v=>String(v??'').toLowerCase().includes(term))));
 },[groups,kind,query,value,versions]);
 const model=useSortedExcelColumnFilters(matches,values);
 const {visible,pager}=useSourcePage(model,JSON.stringify([kind,query,versions]));
 const open=(e:MouseEvent<HTMLButtonElement>,row:Row)=>{trigger.current=e.currentTarget;setSelected(row);};
 if(error)return <ReadFailure message={error} retry={retry}/>;
 if(!value)return <p role="status">正在读取历史报价…</p>;
 return <div className="sales-order-entry @container min-w-0">
  <WorkspaceHistoryCard title="历史报价" countLabel={model.rows.length+' 条'}
   description="按款色查看保存时的报价。默认显示每单最新版本，点「历史」可切换版本。"
   actions={value.canReadArchive&&onArchive?<Button size="sm" variant="outline" onClick={onArchive}>历史报价档案</Button>:null}
   query={query} onQuery={setQuery} searchLabel="搜索历史报价" placeholder="单号、客户、款号、色号、图号或经办人"
   regionLabel="历史报价列表" filters={<>
    <div className="w-36 max-w-full"><Choice label="筛选报价类别" value={kind} onChange={setKind}
     options={[{label:'全部类别',value:'all'},...Object.entries(types).map(([value,label])=>({value,label}))]}/></div>
    <div className="w-36 max-w-full"><Choice label="筛选报价版本" value={versions} onChange={setVersions}
     options={[{label:'最新版本',value:'latest'},{label:'全部版本',value:'all'}]}/></div>
    <Button variant="outline" size="sm" onClick={()=>{setQuery('');setKind('all');setVersions('latest');model.clearFilters();}}>清空筛选</Button>
   </>}
   footer={<>
    {!model.rows.length&&<Empty title={value.items.length?'没有匹配的报价':'暂无历史报价'}
     detail={value.items.length?'请调整关键词、类别或版本筛选。':'授权范围内的工程报价、来源原价和核价草稿会显示在这里。'}/>}
    {pager}
   </>}>
   <ExcelTable className="soe-history w-full" aria-label="历史报价" filterModel={model}>
    <thead><tr>{columns.map(label=><th key={label}>{label}</th>)}<th data-excel-no-filter="">操作</th></tr></thead>
    <tbody>{visible.map(row=><tr key={key(row)}>
     {values(row).map((cell,i)=><td key={columns[i]} data-label={columns[i]} data-filter-value={cell??''}>
      {i===0?<span className="whitespace-nowrap">{day(row.date)}</span>:i===1?
       <button className="text-link" title={row.number} onClick={e=>open(e,row)}>
        <span className="line-clamp-2">{row.number}</span>
       </button>
      :i===2?<div className="flex flex-col items-center"><span>v{row.version}</span>
        {hasHistory(groups.get(orderKey(row)))&&
         <Button size="xs" variant="link" onClick={e=>open(e,row)}>历史</Button>}
       </div>:i===3||i===9?<span className="whitespace-nowrap">{show(cell)}</span>:i>=10&&i<=12?<strong className="tabular-nums">{price(cell as number|null)}</strong>
      :i===14?<Badge variant="outline" className={statusBadgeClass(row.status)}>{row.status}</Badge>:show(cell)}
     </td>)}
     <td data-label="操作">
      <Button size="xs" variant="link" onClick={e=>open(e,row)}>查看详情</Button>
     </td>
    </tr>)}</tbody>
   </ExcelTable>
  </WorkspaceHistoryCard>
  <Dialog open={!!selected} onOpenChange={next=>{if(!next)setSelected(null);}}>
   <DialogContent className="ieq-source-dialog" onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus();}}>
    <DialogHeader>
     <DialogTitle>报价历史详情</DialogTitle>
     <DialogDescription>{selected&&[types[selected.kind],selected.number,selected.customerName].filter(Boolean).join(' · ')} · 只读</DialogDescription>
    </DialogHeader>
    {selected&&<>
     <HistoryChoices group={groups.get(orderKey(selected))??[]} selected={selected} select={setSelected}/>
     <HistoryDetail key={key(selected)} selected={selected} team={team} reject={reject}/>
    </>}
    <DialogFooter><Button size="sm" variant="outline" onClick={()=>setSelected(null)}>关闭</Button></DialogFooter>
   </DialogContent>
  </Dialog>
 </div>;
}

function HistoryChoices({group,selected,select}:{group:Row[];selected:Row;select:(row:Row)=>void}){
 const lines=group.filter(r=>r.version===selected.version);
 return <div className="ieq-history-switcher">
  <span>历史版本</span>
  {Array.from(new Set(group.map(r=>r.version))).map(version=>{
   const active=selected.version===version;
   return <Button key={version} size="sm" disabled={active} variant={active?'default':'outline'}
    onClick={()=>select(group.find(r=>r.version===version&&r.lineId===selected.lineId)??group.find(r=>r.version===version)!)}>v{version}</Button>;
  })}
  {lines.length>1&&<Choice label="历史款色" value={selected.lineId}
   options={lines.map((r,i)=>({value:r.lineId,label:[i+1,r.model,r.color,r.quantity].filter(Boolean).join(' · ')}))}
   onChange={id=>{const row=lines.find(r=>r.lineId===id);if(row)select(row);}}/>}
 </div>;
}

function HistoryDetail({selected,team,reject}:{selected:Row;team:string;reject:RejectSource}){
 const {value,error,retry}=useSourceRead<IeQuoteLibraryDetail>('ie-quote-library?'+queryOf(selected),team,reject);
 if(error)return <ReadFailure message={error} retry={retry}/>;
 if(!value)return <p role="status">正在读取报价版本…</p>;
 const {row,fields,materials}=value;
 const showLoss=materials.some(item=>item.lossPercent!==undefined);
 if(key(row)!==key(selected))return <ReadFailure message="报价版本不一致，请重新读取。" retry={retry}/>;
 const info=[
  ['款号',row.model],['色号',row.color],['图号',row.drawingNo],['数量',row.quantity],
  ['工程成本（元）',row.cost],['报价（元）',row.cny],['报价（美元）',row.usd],['状态',row.status],
  ['客户编号',row.customerCode],['日期',date(row.date)],['经办人',row.updatedBy],['版本','v'+row.version],
 ];
 return <>
  <div className="ieq-record-context">{info.map(([label,v])=><div key={label}>
   <span>{label}</span><strong>{typeof v==='number'?price(v):show(v)}</strong>
  </div>)}</div>
  <details open className="ieq-history-details"><summary>计价依据与费用</summary>
   <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 mt-2">
    {fields.map(({label,value})=><div key={label} className="flex items-start justify-between gap-3 border-b border-border py-2 min-w-0">
     <dt className="shrink-0 text-muted-foreground">{label}</dt>
     <dd className="text-right whitespace-pre-wrap wrap-anywhere tabular-nums">{typeof value==='number'?price(value):show(value)}</dd>
    </div>)}
   </dl>
  </details>
  {materials.length>0&&<div className="ieq-source-scroll">
   <ExcelTable aria-label="历史材料明细">
    <thead><tr>{['材料','规格','单位','用量','单价','系数','行金额',...(showLoss?['损耗比 %','带损耗金额']:[]),'配件编码','价格依据'].map(c=><th key={c}>{c}</th>)}</tr></thead>
    <tbody>{materials.map((item,index)=><tr key={index}>
     {[item.name,item.specification,item.unit,item.usage,item.basePrice,item.coefficient,item.amount,
      ...(showLoss?[item.lossPercent,item.withLoss]:[]),item.materialCode,item.priceSource].map((v,i)=>
      <td key={i}>{typeof v==='number'?price(v):show(v)}</td>)}
    </tr>)}</tbody>
   </ExcelTable>
  </div>}
 </>;
}
