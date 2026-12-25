'use client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import type {IeAdjustmentCell,IeManualAdjustment} from '@/lib/ie-quote-calculation';
import type {NumberValue} from './ie-quote-panel';
export type IeDraftAdjustment=Omit<IeManualAdjustment,'value'>&{value:NumberValue};
export type IeAdjustmentChange=(target:string,value:NumberValue,reason:string,sourceSignature:string)=>void;

export function formatIeAmount(value:number|null|undefined,places=6){
 return value==null||!Number.isFinite(value)?'待确认':value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:places});
}

export function IeCellNumber({value,label,onChange,disabled=false,readOnly=false,min=0,step='any',placeholder}:{
 value:NumberValue;label:string;onChange:(value:string)=>void;disabled?:boolean;readOnly?:boolean;min?:number;step?:string;placeholder?:string;
}){
 return <Input aria-label={label} type="number" step={step} min={min} value={value??''} disabled={disabled} readOnly={readOnly} placeholder={placeholder} onChange={event=>onChange(event.target.value)}/>;
}

export function IeManualCostCell({cell,adjustment,editable,onChange,label}:{cell?:IeAdjustmentCell;adjustment?:IeDraftAdjustment;editable:boolean;onChange:IeAdjustmentChange;label?:string}){
 const source=cell??adjustment;
 if(!source)return <span className="ieq-manual-unavailable">待确认</span>;
 const title=label||cell?.label||'人工调整',reason=adjustment?.reason||'';
 const update=(value:NumberValue,reason:string)=>onChange(source.target,value,reason,source.sourceSignature);
 return <div className={'ieq-manual-cell'+(adjustment?' adjusted':'')+(cell?.stale?' stale':'')}>
  <div className="ieq-manual-number">
   <IeCellNumber label={title+'金额'} disabled={!editable} value={adjustment?adjustment.value:cell?.effectiveValue??null} placeholder="待确认" onChange={value=>update(value,reason)}/>
   {adjustment&&editable&&<Button type="button" variant="ghost" size="icon-xs" aria-label={title+'恢复自动计算'} title="清除人工金额，恢复自动计算" onClick={()=>update(null,'')}>↺</Button>}
  </div>
  <small>{adjustment?'人工调整 · 自动参考 '+formatIeAmount(cell?.automaticValue):editable?'自动 · 可手工改价':'自动 · 只读'}</small>
  {adjustment&&<>
   <Textarea rows={1} maxLength={1000} aria-label={title+'人工调整原因'} disabled={!editable} value={reason} placeholder="必填：人工调整原因" onChange={event=>onChange(adjustment.target,adjustment.value,event.target.value,adjustment.sourceSignature)}/>
   {!reason.trim()&&<small className="pending">请填写调整原因</small>}
   {cell?.stale&&<div className="ieq-manual-stale">
    <span>相关输入已变动，当前按自动值核算</span>
    {editable&&<Button type="button" size="xs" variant="outline" disabled={!reason.trim()} onClick={()=>update(adjustment.value,reason)}>核对后重新确认此金额</Button>}
   </div>}
  </>}
 </div>;
}
