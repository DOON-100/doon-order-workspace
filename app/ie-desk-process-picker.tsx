'use client';

import {useState} from 'react';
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

export type ProcessOption={label:string;values:Partial<IeProcessRow>;hint?:string};
export type PickerMode='name'|'part'|'grade'|'vendor'|'history';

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
  return {label:[name,c.supplier,c.specification].filter(Boolean).join(' · '),values,hint:c.priceSource};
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
 title:string;options:ProcessOption[];multiple:boolean;close:()=>void;
 choose:(rows:ProcessOption[])=>void;manage:()=>void;history?:()=>void;
};
export function HistoryPicker({sourceId,kind,...props}:Omit<PickerProps,'options'|'title'>&{sourceId:string;kind:IeProcessKey}){
 const [failure,setFailure]=useState('');
 const {value,error}=useSourceRead<ProcessHistory>('ie-process-settings?id='+encodeURIComponent(sourceId)+'&history=1',getBusinessTeamScope(),setFailure);
 const options=(value??[]).filter(x=>x.kind===kind).map(({row:{id,...values},date,model,color})=>({
  label:[values.name,values.vendor,values.finish,values.part,values.unit].filter(Boolean).join(' · '),
  hint:[model,color,date,values.remark].filter(Boolean).join(' · '),values
 }));
 return <ProcessPicker {...props} options={options} title={error||failure||(!value?'正在读取历史参考…':'历史参考 · 此客户已保存的工序')}/>;
}
export function ProcessPicker({title,options,multiple,close,choose,manage,history}:PickerProps){
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState<number[]>([]);
 const matches=options.map((option,index)=>({option,index})).filter(({option})=>
  [option.label,option.hint].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 return <Dialog open onOpenChange={open=>{if(!open)close();}}>
  <DialogContent>
   <DialogHeader><DialogTitle>{title}</DialogTitle>
    <DialogDescription>{multiple?'可多选，按选择顺序加入当前报价。':'选择后带入本行，价格与数量仍可修改。'}</DialogDescription>
   </DialogHeader>
   <Input aria-label="搜索清单" placeholder="搜索名称、编号或说明" value={query} onChange={event=>setQuery(event.target.value)}/>
   <div className="ie-desk-process-options">
    {matches.map(({option:{values,label,hint},index})=><button type="button" key={index} aria-pressed={selected.includes(index)}
     onClick={()=>multiple?setSelected(items=>items.includes(index)?items.filter(item=>item!==index):[...items,index]):choose([options[index]])}>
     <span>{label}{hint&&<small>{hint}</small>}</span>
     {values.price!=null&&<strong>¥{formatIeAmount(values.price,2)}</strong>}
    </button>)}
    {!matches.length&&<p role="status">{options.length?'没有匹配的项目。':'暂无可选记录，可新增一行手动填写。'}</p>}
   </div>
   <DialogFooter>
    {history&&<Button type="button" variant="outline" onClick={history}>历史参考</Button>}
    <Button type="button" variant="outline" onClick={()=>{close();manage();}}>导入或维护清单</Button>
    <Button type="button" variant="outline" onClick={close}>取消</Button>
    {multiple&&<Button type="button" disabled={!selected.length} onClick={()=>choose(selected.map(index=>options[index]))}>加入报价 · {selected.length}</Button>}
   </DialogFooter>
  </DialogContent>
 </Dialog>;
}
