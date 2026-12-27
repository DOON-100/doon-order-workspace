'use client';

import {useMemo,useRef,useState,type MouseEvent} from 'react';
import {RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {CustomerSrmHistory,CustomerSrmRow as Row} from '@/lib/customer-srm-history';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {ReadFailure,show,useSourcePage,useSourceRead} from './ie-quote-source-shared';
import {Choice,dateTime,Empty} from './ui';
import {WorkspaceHistoryCard} from './workspace-history-card';

const channels={srm:'SRM 回执',manual:'手工回价',upload:'上传回价表'};
const columns=[
 ['submittedAt','报价时间'],['model','款号'],['color','色号'],['company','供应商'],['name','物料'],
 ['spec','规格'],['unit','单位'],['unitPrice','原单价（元）'],['tax','税别'],['netPrice','未税单价（元）'],
 ['channel','来源'],['receiptNo','回执编号'],['rfqNo','询价单号'],['customerCode','客户编号'],['customerName','客户'],
 ['qty','需求量'],['moldFee','模具费（元）'],['moq','起订量'],['leadDays','交期（天）'],['note','报价备注'],
 ['requirement','询价要求'],['title','询价标题 / 回价表'],['supplierCode','供应商编码'],['sourceVersion','来源版本'],['submittedBy','提交人']
] as const satisfies readonly (readonly [keyof Row,string])[];
type Field=typeof columns[number][0];
function value(row:Row,field:Field){
 if(field==='channel')return channels[row.channel];
 if(field==='tax')return row.tax===13?'含税 13%':'未税';
 if(field==='submittedAt'&&row.submittedAt.includes('T'))return dateTime(row.submittedAt);
 return row[field];
}
const values=(row:Row)=>columns.map(([field])=>value(row,field));
const number=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:10,useGrouping:false});
function display(row:Row,field:Field){
 const cell=value(row,field);
 return typeof cell==='number'?number.format(cell):show(cell);
}

export default function CustomerSrmHistoryPanel({team,openDocuments}:{team:string;openDocuments:()=>void}){
 const [blocked,setBlocked]=useState('');
 const {value:data,error,retry}=useSourceRead<CustomerSrmHistory>('customer-srm-history',team,setBlocked);
 const [query,setQuery]=useState(''),[channel,setChannel]=useState('');
 const [selected,setSelected]=useState<Row|null>(null);
 const trigger=useRef<HTMLButtonElement|null>(null);
 const matches=useMemo(()=>{
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return (data?.rows??[]).filter(row=>{
   if(channel&&channel!==row.channel)return false;
   if(!terms.length)return true;
   const text=values(row).join(' ').toLowerCase();
   return terms.every(term=>text.includes(term));
  });
 },[data,query,channel]);
 const model=useSortedExcelColumnFilters(matches,values);
 const {visible,pager}=useSourcePage(model,JSON.stringify([query,channel]));
 const documents=<Button size="sm" variant="outline" onClick={openDocuments}>对客报价单</Button>;
 const reload=()=>{setSelected(null);setBlocked('');retry();};
 const open=(event:MouseEvent<HTMLButtonElement>,row:Row)=>{
  trigger.current=event.currentTarget;
  setSelected(row);
 };
 if(blocked||error)return <section className="panel section-pad">
  <div className="row-actions">{documents}</div>
  <ReadFailure message={blocked||error} retry={reload}/>
 </section>;
 if(!data)return <p role="status">正在读取供应商报价…</p>;
 return <div className="sales-order-entry @container min-w-0">
  <WorkspaceHistoryCard title="供应商报价历史" countLabel={model.rows.length+' 条'}
   description="每行对应一家供应商的一项物料。点击款号或回执编号查看该次报价。"
   actions={<>
    <Button size="sm" variant="outline" onClick={reload}><RefreshCw/>刷新</Button>
    {documents}
   </>}
   query={query} onQuery={setQuery} searchLabel="搜索供应商报价" placeholder="款号、供应商、客户、物料或回执编号"
   regionLabel="供应商报价明细列表" filters={<>
    <div className="w-40 max-w-full"><Choice label="报价来源" value={channel} onChange={setChannel}
     options={[{value:'',label:'全部来源'},...Object.entries(channels).map(([value,label])=>({value,label}))]}/></div>
    <Button size="sm" variant="outline" onClick={()=>{setQuery('');setChannel('');model.clearFilters();}}>清空筛选</Button>
   </>}
   footer={<>
    {!model.rows.length&&<Empty title={data.rows.length?'没有匹配的报价':'暂无供应商报价'}
     detail={data.rows.length?'请调整关键词或筛选条件。':'供应商在 SRM 正式提交或工程在按款询价保存线下回价后，授权范围内的报价会显示在这里。'}/>}
    {pager}
   </>}>
   <ExcelTable className="soe-history w-full" aria-label="供应商报价历史" filterModel={model}>
    <thead><tr>{columns.map(([key,label])=><th key={key}>{label}</th>)}<th data-excel-no-filter="">操作</th></tr></thead>
    <tbody>{visible.map((row,index)=><tr key={index}>
     {columns.map(([key,label])=><td key={key} data-label={label} data-filter-value={value(row,key)??''}>
      {(['model','receiptNo','company','rfqNo','title'].includes(key)&&row[key])?
       <button type="button" className="text-link" onClick={e=>open(e,row)}>{display(row,key)}</button>:
       <span className="tabular-nums">{display(row,key)}</span>}
     </td>)}
     <td data-label="操作"><Button size="xs" variant="link" onClick={e=>open(e,row)}>查看详情</Button></td>
    </tr>)}</tbody>
   </ExcelTable>
  </WorkspaceHistoryCard>
  <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected(null);}}>
   <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl"
    onCloseAutoFocus={e=>{e.preventDefault();trigger.current?.focus();}}>
    <DialogHeader>
     <DialogTitle>报价明细</DialogTitle>
     <DialogDescription>{selected&&[selected.company,selected.model,selected.color,selected.name].filter(Boolean).join(' · ')}</DialogDescription>
    </DialogHeader>
    {selected&&<dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
     {columns.map(([key,label])=><div key={key} className={['note','requirement','title','spec'].includes(key)?'sm:col-span-2':''}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-sm">{display(selected,key)}</dd>
     </div>)}
    </dl>}
    <DialogFooter><Button variant="outline" onClick={()=>setSelected(null)}>关闭</Button></DialogFooter>
   </DialogContent>
  </Dialog>
 </div>;
}
