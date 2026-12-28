'use client';

import {useMemo,useRef,useState,type MouseEvent} from 'react';
import {RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {CustomerEngineeringItem as Item,CustomerEngineeringLine as Line,CustomerEngineeringResult} from '@/lib/customer-quote-engineering';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {ReadFailure,show,useSourcePage,useSourceRead} from './ie-quote-source-shared';
import {dateTime,Empty} from './ui';
import {WorkspaceHistoryCard} from './workspace-history-card';

const labels=['报价单号','客户编号','客户','款号','明细数','状态','报价日期','来源','版本','经办人','更新时间','备注'];
const sources={engineering:'工程原单',desk:'独立工作台'};
const values=(item:Item)=>[
 item.quoteNo,item.customerCode,item.customerName,[...new Set(item.lines.map(line=>line.model))].join(' / '),
 item.lines.length,item.status,item.quoteDate,sources[item.source],item.version,item.updatedBy,
 item.updatedAt?dateTime(item.updatedAt):'',item.notes
];
const fields=[
 ['model','厂款号'],['customerModel','客款号'],['color','色号'],['drawingNo','图号'],
 ['quantityMin','起订量'],['quantityMax','数量上限'],['costCny','成本（元）'],['factoryCny','工厂价（元）'],
 ['factoryUsd','工厂价（美元）'],['saleCny','业务价（元）'],['saleUsd','业务价（美元）'],['notes','明细备注']
] as const satisfies ReadonlyArray<readonly [keyof Line,string]>;
const lineValues=(line:Line)=>fields.map(([field])=>line[field]);

function Details({item}:{item:Item}){
 const model=useSortedExcelColumnFilters(item.lines,lineValues);
 const {visible,pager}=useSourcePage(model);
 return <>
  <dl className="grid gap-3 sm:grid-cols-3">
   {values(item).map((value,i)=><div key={labels[i]} className={i===11?'sm:col-span-3':''}>
    <dt className="text-xs text-muted-foreground">{labels[i]}</dt>
    <dd className="whitespace-pre-wrap break-words text-sm">{show(value)}</dd>
   </div>)}
  </dl>
  <div className="overflow-x-auto">
   <ExcelTable aria-label="报价款色明细" filterModel={model}>
    <thead><tr>{fields.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead>
    <tbody>{visible.map(line=><tr key={line.id}>
     {fields.map(([key,label])=><td key={key} data-label={label} data-filter-value={line[key]??''}>
      <span className={key==='notes'?'block min-w-60 whitespace-pre-wrap break-words':'tabular-nums'}>{show(line[key])}</span>
     </td>)}
    </tr>)}</tbody>
   </ExcelTable>
  </div>
  {pager}
 </>;
}

export default function CustomerQuoteEngineeringPanel({team,openDesk}:{team:string;openDesk?:WorkspaceNavigate}){
 const [blocked,setBlocked]=useState('');
 const {value:data,error,retry}=useSourceRead<CustomerEngineeringResult>('customer-quote-engineering',team,setBlocked);
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState<Item|null>(null);
 const trigger=useRef<HTMLButtonElement|null>(null);
 const matches=useMemo(()=>{
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return (data?.items??[]).filter(item=>{
   if(!terms.length)return true;
   const text=[...values(item),...item.lines.flatMap(lineValues)].join(' ').toLowerCase();
   return terms.every(term=>text.includes(term));
  });
 },[data,query]);
 const model=useSortedExcelColumnFilters(matches,values);
 const {visible,pager}=useSourcePage(model,query);
 const reload=()=>{setSelected(null);setBlocked('');retry();};
 const open=(event:MouseEvent<HTMLButtonElement>,item:Item)=>{trigger.current=event.currentTarget;setSelected(item);};
 if(blocked||error)return <ReadFailure message={blocked||error} retry={reload}/>;
 if(!data)return <p role="status">正在读取报价汇总…</p>;
 if(!data.canView)return null;
 return <div className="sales-order-entry @container mb-4 min-w-0 no-print">
  <WorkspaceHistoryCard title="销售报价汇总" countLabel={model.rows.length+' 份'}
   description="按原单查看工程复核进度、款色和内部价格。对客价格以已确认的对客报价单为准。"
   actions={<Button variant="outline" size="sm" onClick={reload}><RefreshCw/>刷新</Button>}
   query={query} onQuery={setQuery} searchLabel="搜索销售报价" placeholder="单号、客户、款号、色号或备注"
   regionLabel="销售报价汇总列表"
   filters={<Button variant="outline" size="sm" onClick={()=>{setQuery('');model.clearFilters();}}>清空筛选</Button>}
   footer={<>{!model.rows.length&&<Empty title={data.items.length?'没有匹配的销售报价':'暂无工程报价'}
    detail={data.items.length?'请调整关键词或筛选条件。':'当前授权范围内还没有已保存的核价记录。'}/>}{pager}</>}>
   <ExcelTable className="soe-history w-full" aria-label="销售报价汇总" filterModel={model}>
    <thead><tr>{labels.map(label=><th key={label}>{label}</th>)}<th data-excel-no-filter="">操作</th></tr></thead>
    <tbody>{visible.map(item=><tr key={item.source+':'+item.id}>
     {values(item).map((value,i)=><td key={labels[i]} data-label={labels[i]} data-filter-value={value}>
      {i===0||i===3?<button type="button" className="text-link" onClick={event=>open(event,item)}>
       {value||'查看详情'}
      </button>:i===11?<span className="block max-w-56 truncate">{show(value)}</span>:show(value)}
     </td>)}
     <td data-label="操作"><Button size="xs" variant="link" onClick={event=>open(event,item)}>查看详情</Button></td>
    </tr>)}</tbody>
   </ExcelTable>
  </WorkspaceHistoryCard>
  <Dialog open={!!selected} onOpenChange={isOpen=>{if(!isOpen)setSelected(null);}}>
   <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-6xl"
    onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus();}}>
    <DialogHeader>
     <DialogTitle>销售报价明细</DialogTitle>
     <DialogDescription>当前保存版本，仅供内部核对。空缺的价格和数量显示为横线。</DialogDescription>
    </DialogHeader>
    {selected&&<Details item={selected}/>}
    <DialogFooter>
     {selected&&openDesk&&<Button variant="outline" onClick={()=>{
      setSelected(null);
      openDesk('ie-quotes',{customerId:selected.customerAccountId,
       ...(selected.source==='engineering'?{recordId:selected.sourceId}:{sourceId:selected.sourceId})});
     }}>打开原单</Button>}
     <Button onClick={()=>setSelected(null)}>关闭</Button>
    </DialogFooter>
   </DialogContent>
  </Dialog>
 </div>;
}
