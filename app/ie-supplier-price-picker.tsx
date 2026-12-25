'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import {Card} from '@/components/ui/card';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {SupplierOfferChoice} from '@/lib/ie-supplier-price-api';
import type {IeSourceInput,IeSourceMaterial} from '@/lib/ie-quote-source';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {money,ReadFailure,show,useSourcePage} from './ie-quote-source-shared';
import {Empty,Field,Input,request} from './ui';
import './styles/ie-quote-source.css';
import './styles/sales-order-entry.css';

type Choice=SupplierOfferChoice;
export type PriceRow={code:string;name:string;specification:string;unit:string;usage:number|null};
export type LookupSelection={index:number;targets?:never}|{index?:never;targets:number[]};
export function adoptSourceOffers(materials:IeSourceMaterial[],edits:IeSourceInput['materialEdits'],choices:SupplierOfferChoice[],targets?:number[]){
 const next=new Map(edits.map(row=>[row.id,row]));
 const selected=targets&&new Set(targets);
 for(const {index,id,version,code,priceSource,netPrice} of choices){
  const item=materials[index];
  if(!item||netPrice===null||selected&&!selected.has(index))continue;
  next.set(item.id,{id:item.id,...next.get(item.id),basePrice:netPrice,offer:{id,version,code,priceSource}});
 }
 return [...next.values()];
}
type Props={
 customerAccountId:string;quantity:number|null;lines:PriceRow[];selection:LookupSelection;
 onChoose:(items:Choice[])=>void;onClose:()=>void;source?:boolean;
};
type Result={date:string;items:Choice[]};
const headers=['材料','供应商','未税价（元）','适用范围','规格','报价单位','原单价','币种','税价','税率','汇率','单位系数','起订量','生效日期','到期日期','配件编码','供应商编号','价格依据'];
const values=(r:Choice)=>[r.name,r.supplier,r.netPrice,r.exclusive?'客户专价':'通用价',r.specification,r.unit,r.basePrice,r.currency,
 r.taxBasis==='inclusive'?'含税':'未税',r.taxRate===null?null:money.format(r.taxRate*100)+'%',r.exchangeRateCnyPerUnit,r.factor,
 r.minimumQuantity,r.effectiveDate,r.expiresAt,r.materialCode,r.supplierCode,r.priceSource];
const display=(v:string|number|null)=>typeof v==='number'?money.format(v):show(v);
const offerBadgeClass=(r:Choice)=>r.recommended||r.status==='可用'?'ieq-badge-good':
 /待核|未达|待确认/.test(r.status)?'ieq-badge-warning':'ieq-badge-neutral';
const numericCols=new Set([2,6,10,11,12]);

export function SupplierPricePicker({customerAccountId,quantity,lines,selection,onChoose,onClose,source}:Props){
 const {index,targets}=selection;
 const selected=index===undefined?undefined:lines[index];
 const [code,setCode]=useState(selected?.code||''),[search,setSearch]=useState(selected&&!selected.code?selected.name:'');
 const [tableMode,setTableMode]=useState(false);
 const [compact,setCompact]=useState(false);
 useEffect(()=>{
  const media=window.matchMedia('(max-width: 760px)');
  const sync=()=>setCompact(media.matches);
  sync();
  media.addEventListener('change',sync);
  return ()=>media.removeEventListener('change',sync);
 },[]);
 const [retry,setRetry]=useState(0),[result,setResult]=useState<{key:string;data?:Result;error?:string}>();
 const team=getBusinessTeamScope(),trigger=useRef(typeof document==='undefined'?null:document.activeElement);
 const normalized=code.trim();
 const key=JSON.stringify({customerAccountId,quantity,...selection,lines:lines.map((r,i)=>i===index?{...r,code:normalized,name:''}:r)});
 useEffect(()=>{
  const controller=new AbortController();
  const active=()=>!controller.signal.aborted&&team===getBusinessTeamScope();
  const timer=setTimeout(()=>{
   if(!active())return;
   request('ie-quote-price-lookup',JSON.parse(key),{signal:controller.signal}).then((data:Result)=>{
    if(active())setResult({key,data});
   }).catch(err=>{if(active())setResult({key,error:err instanceof Error?err.message:'供应商价格读取失败。'});});
  },normalized===selected?.code||!selected?0:200);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[key,retry,team,normalized,selected?.code]);
 const current=result?.key===key?result:undefined;
 const data=current?.data;
 const matches=useMemo(()=>{
  const term=search.trim().toLowerCase();
  return (data?.items??[]).filter(r=>!term||values(r).some(v=>String(v??'').toLowerCase().includes(term)));
 },[data,search]);
 const columns=[targets?'材料行':'操作','状态',...headers];
 const model=useSortedExcelColumnFilters(matches,r=>[null,r.recommended?'推荐':r.status,...values(r)]);
 const {visible,pager}=useSourcePage(model,key+search);
 const needUnit=source&&selected&&!selected.unit;
 function choose(rows:Choice[]){
  if(!data||team!==getBusinessTeamScope())return;
  onChoose(rows);
  onClose();
 }
 const action=(r:Choice)=>targets?<span className="whitespace-nowrap">第 {r.index+1} 行</span>:
  <Button type="button" size="xs" variant={r.recommended?'default':'outline'} disabled={r.netPrice===null||!!needUnit}
   onClick={()=>choose([r])}>采用</Button>;
 const status=(r:Choice)=><Badge variant="outline" className={offerBadgeClass(r)}>{r.recommended?'推荐':r.status}</Badge>;
 return <Dialog open onOpenChange={next=>{if(!next)onClose();}}>
  <DialogContent className="ieq-source-dialog" onCloseAutoFocus={event=>{
   if(trigger.current instanceof HTMLElement&&trigger.current.isConnected){event.preventDefault();trigger.current.focus();}
  }}>
   <DialogHeader>
    <DialogTitle>{selected?'供应商比价':'批量补齐空价'}</DialogTitle>
    <DialogDescription>{selected?
     [selected.name||'未命名材料',selected.specification,selected.unit?'按'+selected.unit+'计价':'待确认单位',quantity?'数量 '+quantity+' 副':'数量待填'].filter(Boolean).join(' · '):
     '按客户专价、完整编码优先，同规格取适用的最高未税价。保留手填价和已选价。'}</DialogDescription>
   </DialogHeader>
   {selected&&<div className="ieq-picker-toolbar sm:max-w-2xl">
    <Field wrapLabel label="配件编码"><Input aria-label="速查配件编码" maxLength={240} value={code}
     disabled={!!source&&!!selected.code} placeholder="配件或左右件编码" onChange={e=>{setCode(e.target.value);setSearch('');}}/></Field>
    <Field wrapLabel label="筛选结果"><Input type="search" aria-label="筛选供应商报价" placeholder="名称、供应商、规格" value={search} onChange={e=>setSearch(e.target.value)}/></Field>
   </div>}
   {needUnit&&<p role="status" className="ieq-alert warning mb-0">请先在材料行确认单位，再采用供应商单价。</p>}
   {current?.error?<ReadFailure message={current.error} retry={()=>{setResult(undefined);setRetry(n=>n+1);}}/>:
    !data?<p role="status" className="ieq-help mb-0">正在核对客户、单位和报价条件…</p>:<>
     <p className="ieq-picker-summary"><span>{data.date} · {targets?'可补齐 '+data.items.length+' / '+targets.length+' 行，其余保留待核。':
      '显示 '+model.rows.length+' 条。采用后按目标单位填入人民币未税单价，保留价格来源和版本。'}</span></p>
     {compact&&!!data.items.length&&<div>
      <Button type="button" size="xs" variant="outline" onClick={()=>setTableMode(v=>!v)}>
       {tableMode?'返回比价':'表格筛选'}
      </Button>
      {!tableMode&&<div aria-label="供应商价格卡片" className="mt-2 grid gap-2">
       {visible.map(r=><Card key={r.index+'-'+r.id} data-recommended={r.recommended?'true':undefined} className="ieq-picker-card gap-2 p-3 min-w-0 wrap-anywhere">
        <div className="flex items-center justify-between gap-2">
         <strong>{r.supplier||r.name}</strong>{status(r)}
        </div>
        <div className="text-xs text-muted-foreground">{[r.code,r.specification,r.exclusive?'客户专价':'通用价'].filter(Boolean).join(' · ')}</div>
        <div className="flex justify-between items-center gap-2">
         <strong>{r.netPrice===null?'未税价待核':'未税 ¥ '+display(r.netPrice)+' / '+(lines[r.index].unit||r.unit)}</strong>
         {action(r)}
        </div>
        <details className="text-xs"><summary className="cursor-pointer">
         原价 {display(r.basePrice)} {r.currency} / {r.unit} · {r.taxBasis==='inclusive'?'含税':'未税'} · 查看依据
        </summary>
         <dl>{values(r).map((v,i)=><div className="flex justify-between gap-2 py-1" key={headers[i]}>
          <dt className="shrink-0 text-muted-foreground">{headers[i]}</dt><dd className="text-right">{display(v)}</dd>
         </div>)}</dl>
        </details>
       </Card>)}
      </div>}
     </div>}
     {data.items.length&&(!compact||tableMode)?<div className="ieq-source-scroll sales-order-entry @container">
      <ExcelTable className="soe-history min-w-full" aria-label="供应商比价结果" filterModel={model}>
       <thead><tr>{columns.map((name,i)=><th key={name} className="whitespace-nowrap" data-excel-no-filter={i===0?'':undefined}>{name}</th>)}</tr></thead>
       <tbody>{visible.map(r=><tr key={r.index+'-'+r.id} data-recommended={r.recommended?'true':undefined}>
        <td data-label={columns[0]}>{action(r)}</td>
        <td data-label="状态">{status(r)}</td>
        {values(r).map((v,i)=><td key={headers[i]} className={numericCols.has(i)?'ieq-num':undefined} data-label={headers[i]} data-filter-value={v??''}>
         {i===0?<span className="inline-block min-w-24">{display(v)}{targets&&<small className="block">{r.code}</small>}</span>:
          i===2?<strong className="whitespace-nowrap">{display(v)} / {lines[r.index].unit||r.unit}</strong>:
          <span className={i===1?'inline-block min-w-24':i===17?'inline-block sm:min-w-48':'whitespace-nowrap'}>{display(v)}</span>}
        </td>)}
       </tr>)}</tbody>
      </ExcelTable>
     </div>:null}
     {!model.rows.length&&<Empty title={targets?'没有可自动补齐的价格':'没有匹配的供应商报价'}
      detail={targets?'请检查编码、规格、单位及起订量。':'请检查编码和筛选条件，或到价格速查维护报价。'}/>}
     {pager}
    </>}
   <DialogFooter>
    <Button size="sm" variant="outline" onClick={onClose}>关闭</Button>
    {targets&&<Button size="sm" disabled={!data||!model.rows.length} onClick={()=>choose(model.rows)}>采用 {data?model.rows.length:0} 行</Button>}
   </DialogFooter>
  </DialogContent>
 </Dialog>;
}
