'use client';

import {useMemo,useState} from 'react';
import {X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {today} from '@/lib/business-date';
import type {IeProcessKey,IeProcessRow} from '@/lib/ie-source-process';
import {rateValues,type ProcessEntry,type ProcessHistory} from '@/lib/ie-process-settings';
import {getBusinessTeamScope} from './business-team-client';
import {useSourceRead} from './ie-quote-source-shared';
import type {DeskEditorProps} from './ie-desk-types';
import {formatIeAmount} from './ie-manual-cost-cell';
import {Input} from './ui';

export type ProcessOption={label:string;values:Partial<IeProcessRow>;hint?:string;defaultPart?:string};
export type PickerMode='name'|'part'|'grade'|'vendor'|'history';
function rateLabel(row:Partial<IeProcessRow>){
 return [row.vendor||'未指定供应商',row.finish,row.name,row.unit].filter(Boolean).join(' · ');
}

export function processOptions({detail,catalog,input}:DeskEditorProps,kind:IeProcessKey,mode:PickerMode,entries:ProcessEntry[]):ProcessOption[]{
 const list=entries.filter(r=>!r.disabled);
 if(mode==='grade')return list.filter(r=>r.kind==='difficulty').map(({code,name,factor})=>({
  label:[code,name+' ×'+factor].filter(Boolean).join(' · '),values:{grade:code,factor}
 }));
 if(mode==='part')return list.filter(r=>r.kind==='plate').map(({code,name,remark})=>({
  label:[code,name].filter(Boolean).join(' · '),hint:remark,values:{colorCode:code,name}
 }));
 if(kind==='fixed')return list.filter(r=>r.kind==='fixed').map(({name,price})=>({label:name,values:{name,price}}));
 const category=kind==='labor'?'process':kind==='outsourcing'?'general':'plating';
 const date=today();
 const active:ProcessOption[]=(catalog??[]).filter(c=>c.category===category&&c.active&&!c.hold&&
  (!c.customerAccountId||c.customerAccountId===detail.source.customerAccountId)&&
  (!c.minimumQuantity||input.quantity!==null&&c.minimumQuantity<=input.quantity)&&
  (!c.expiresAt||c.expiresAt>=date)&&c.effectiveDate<=date&&
  (!c.currency||c.currency==='CNY')&&(c.taxBasis!=='inclusive'||kind==='plating'&&c.taxRate===0.13)&&c.basePrice!=null&&c.basePrice!==''
 ).map(c=>{
  const price=Number(c.basePrice),name=c.name;
  const common={price,vendor:c.supplier||'',unit:c.unit};
  const values=kind==='labor'?{name,price,remark:c.specification,factor:1,grade:''}:
   kind==='outsourcing'?{...common,name,part:c.specification}:
   rateValues({kind:'rate',...common,name:[name,c.color,c.processType].filter(Boolean).join(' · '),tax:c.taxBasis==='inclusive'?13:0});
  return kind==='plating'?{label:rateLabel(values),values,defaultPart:c.name,hint:[c.specification,c.priceSource].filter(Boolean).join(' · ')}:
   {label:[name,c.supplier,c.specification].filter(Boolean).join(' · '),values,hint:c.priceSource};
 });
 if(kind==='labor')return [...list.filter(r=>r.kind==='labor').map(({name,remark,price,factor})=>({
  label:name,values:{name,remark,price,factor,grade:''},hint:remark
 })),...active];
 if(kind==='outsourcing')return [...list.filter(r=>r.kind==='out').map(({name,part,unit,vendor,price})=>({
  label:[name,part,unit,vendor].filter(Boolean).join(' · '),values:{name,part,unit,vendor:vendor??'',price}
 })),...active];
 return [...list.filter(r=>r.kind==='rate').map(item=>({
  label:[item.vendor,item.name,item.part,item.unit].filter(Boolean).join(' · '),values:rateValues(item),
  hint:[item.bespoke?'按款询价':item.tax===13?'含税 13% · '+item.price:'未税',item.remark].filter(Boolean).join(' · ')
 })),...active];
}

type PickerProps={
 title:string;options:ProcessOption[];multiple:boolean;plating?:boolean;remaining:number;close:()=>void;
 rates?:boolean;currentRate?:IeProcessRow;
 choose:(rows:ProcessOption[])=>void;manage:()=>void;history?:()=>void;
};
export function HistoryPicker({sourceId,kind,...props}:Omit<PickerProps,'options'|'title'>&{sourceId:string;kind:IeProcessKey}){
 const [failure,setFailure]=useState('');
 const {value,error}=useSourceRead<ProcessHistory>('ie-process-settings?id='+encodeURIComponent(sourceId)+'&history=1',getBusinessTeamScope(),setFailure);
 const options=(value??[]).filter(x=>x.kind===kind).map(({row:{id,...values},date,model,color})=>({
  label:[values.colorCode,values.name,values.vendor,values.finish,values.part,values.unit].filter(Boolean).join(' · '),
  hint:[model,color,date,values.remark].filter(Boolean).join(' · '),values
 }));
 return <ProcessPicker {...props} plating={kind==='plating'} rates={kind==='plating'} options={options} title={error||failure||(!value?'正在读取历史参考…':'历史参考 · 此客户已保存的工序')}/>;
}
const normal=(s:string)=>s.normalize('NFKC').trim().toLocaleLowerCase();
function matchesRate(row:IeProcessRow,rate:Partial<IeProcessRow>){
 return !!row.vendor&&row.vendor===rate.vendor&&(!rate.name||row.name===rate.name)&&
  (row.finish??'')===(rate.finish??'')&&(row.unit??'')===(rate.unit??'')&&row.price===rate.price&&
  (row.gross??null)===(rate.gross??null)&&(row.tax??0)===(rate.tax??0)&&!!row.bespoke===!!rate.bespoke;
}
export function ProcessPicker({title,options,multiple,plating,rates,currentRate,remaining,close,choose,manage,history}:PickerProps){
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState<string[]>([]);
 const checks=multiple&&plating;
 // 价格库刷新后，序号相同但内容已变的行须重新选择。
 const entries=useMemo(()=>options.map((option,i)=>({option,key:JSON.stringify([i,option]),
  text:normal([option.label,option.hint].join(' '))})),[options]);
 const same=currentRate?entries.filter(({option})=>matchesRate(currentRate,option.values)):[];
 const current=(same.find(item=>item.option.values.name)||same[0])?.key;
 const terms=normal(query).split(/\s+/);
 const matches=entries.filter(({text})=>terms.every(term=>text.includes(term)));
 if(current)matches.sort((a,b)=>Number(b.key===current)-Number(a.key===current));
 const choices=new Map(entries.map(({key,option})=>[key,option]));
 const picked=selected.filter(key=>choices.has(key));
 const order=new Map(picked.map((key,i)=>[key,i+1]));
 const visible=new Set(matches.map(item=>item.key));
 const count=matches.filter(item=>order.has(item.key)).length;
 const all=count>0&&count===matches.length;
 const toggle=(key:string)=>setSelected(order.has(key)?picked.filter(id=>id!==key):[...picked,key]);
 const overLimit=multiple&&picked.length>remaining;
 return <Dialog open onOpenChange={open=>{if(!open)close();}}>
  <DialogContent className={rates?'ie-desk-process-picker sm:max-w-2xl':'ie-desk-process-picker'}>
   <DialogHeader><DialogTitle>{title}</DialogTitle>
    <DialogDescription>{checks?'筛选后保留已选项，按勾选顺序加入报价。':multiple?'可多选，按选择顺序加入当前报价。':'选择后带入本行，价格与数量仍可修改。'}</DialogDescription>
   </DialogHeader>
   {currentRate&&<div className="ie-desk-current-rate">
    本行供应商　<output aria-label="本行供应商">{currentRate.vendor||'未选择'}</output>
    <div>{[currentRate.name,currentRate.finish,currentRate.unit,currentRate.price!=null?'未税 ¥'+formatIeAmount(currentRate.price):'待报价'].filter(Boolean).join(' · ')}</div>
   </div>}
   <Input aria-label="搜索清单" placeholder={rates?'搜索供应商、工艺、部位或单位':'搜索名称、编号或说明'} value={query} onChange={event=>setQuery(event.target.value)}/>
   <div className="ie-desk-process-options">
    {checks&&<label className="ie-desk-process-all">
     <input type="checkbox" aria-label="全选筛选结果" disabled={!matches.length} checked={all}
      ref={node=>{if(node)node.indeterminate=count>0&&!all;}}
      onChange={()=>setSelected(all?picked.filter(id=>!visible.has(id)):[...new Set([...picked,...visible])])}/>
     <span>全选筛选结果（{count} / {matches.length}）</span>
    </label>}
    {matches.map(({option,key})=>{
     const {values,label,hint}=option;
     const active=key===current;
     const content=<><span>{active&&<b>当前报价 · </b>}{label}{hint&&<small>{hint}</small>}</span>
      {values.price!=null&&<strong>¥{formatIeAmount(values.price,rates?6:2)}</strong>}</>;
     return checks?<label key={key}>
      <input type="checkbox" checked={order.has(key)} onChange={()=>toggle(key)}/>
      {content}{order.has(key)&&<b aria-hidden="true">{order.get(key)}</b>}
     </label>:<button type="button" key={key} aria-pressed={active||order.has(key)}
      onClick={()=>multiple?toggle(key):active&&history?close():choose([option])}>{content}</button>;
    })}
    {!matches.length&&<p role="status">{options.length?'没有匹配的项目。':'暂无可选记录，可新增一行手动填写。'}</p>}
   </div>
   {rates&&checks&&picked.length>0&&<div className="ie-desk-picked-rates" role="group" aria-label="已选电镀报价">
    <div className="flex items-center justify-between">
     <b aria-live="polite">已选 {picked.length} 项</b>
     <Button type="button" variant="link" onClick={()=>setSelected([])}>清空已选</Button>
    </div>
    <div className="grid gap-1">
     {picked.map((key,index)=>{
      const {values}=choices.get(key)!;
      const label=rateLabel(values);
      return <button key={key} type="button" aria-label={'移除第 '+(index+1)+' 项 '+label} onClick={()=>toggle(key)}>
       <span>{index+1}. {label}{values.price!=null&&' · ¥'+formatIeAmount(values.price)}</span><X size={15}/>
      </button>;
     })}
    </div>
   </div>}
   {overLimit&&<p role="alert">单类工序最多 500 行，当前还可加入 {remaining} 项，请减少勾选。</p>}
   <DialogFooter className="flex-wrap">
    {history&&<Button type="button" variant="outline" onClick={history}>历史参考</Button>}
    <Button type="button" variant="outline" onClick={()=>{close();manage();}}>导入或维护清单</Button>
    <Button type="button" variant="outline" onClick={close}>取消</Button>
    {multiple&&<Button type="button" disabled={!picked.length||overLimit} onClick={()=>choose(picked.map(key=>choices.get(key)!))}>加入报价 · {picked.length}</Button>}
   </DialogFooter>
  </DialogContent>
 </Dialog>;
}
