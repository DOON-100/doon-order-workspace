'use client';

import {useState} from 'react';
import {deskFields,detailRef,type DeskFields} from '@/lib/ie-desk-management';
import {Field,Input} from './ui';
import {DeskQuantity} from './ie-desk-fees';
import {useDeskChange} from './ie-desk-change';
import type {DeskEditorProps} from './ie-desk-types';

export function DeskProfile(props:DeskEditorProps){
 const {detail,newColor,refreshSource,setAuxDirty,dirty,saving,editing}=props;
 const [form,setForm]=useState<DeskFields>();
 const {apply,failure,setFailure}=useDeskChange(props.setBomSaving);
 const original=deskFields(detail);
 const displayed=form??original;
 function edit(next?:DeskFields){
  setForm(next);setAuxDirty(!!next&&JSON.stringify(next)!==JSON.stringify(original));
 }
 const control=(key:keyof DeskFields,label:string,long=false)=>{
  const common={value:displayed[key],readOnly:!form,'aria-label':label,placeholder:'待录入',maxLength:long?4000:500,
   onChange:(e:{target:{value:string}})=>edit({...displayed,[key]:e.target.value})};
  return <Field label={label}>{long?<textarea {...common} rows={2}/>:<Input {...common}/>}</Field>;
 };
 async function save(){
  if(!form||dirty||saving)return;
  if(!form.model.trim()){setFailure('请填写款号。');return;}
  const result=await apply({action:'profile',target:detailRef(detail),fields:form});
  if(result)refreshSource(detail.source.id);
 }
 return <section className="card sp">
  <div className="wrap">
   <h2>图纸与报价资料</h2>
   <div className="btnrow">
    {form?<><button type="button" onClick={()=>{edit();setFailure('');}}>取消</button>
     <button type="button" className="primary" onClick={save} disabled={saving||dirty}>保存资料</button></>:
    <><button type="button" disabled={dirty||saving||!!editing||props.auxDirty} onClick={()=>edit(original)}>编辑资料</button>
     <button type="button" onClick={props.copyModel}>复制为其他款号</button>
     <button type="button" onClick={newColor}>新增配色</button></>}
   </div>
  </div>
  <div className="desk-cols top">
   <Field label="客户编码"><Input value={detail.source.customerCode} aria-label="客户编码" readOnly/></Field>
   {control('rfq','询价单号 / RFQ')}{control('model','度昂款号')}{control('title','客户款名')}
   {control('color','色号')}{form?<Field label="数量 / 副"><Input value={props.input.quantity??''} readOnly/></Field>:<DeskQuantity {...props}/>}
   {control('drawingNo','CAD 图号')}{control('drawingVersion','图纸版本')}
   {control('maker','工程负责人')}
   <Field label="客户名称"><Input value={detail.source.customerName} readOnly/></Field>
   <div className="desk-wide">{control('description','客户颜色及工艺要求',true)}</div>
   <div className="desk-wide">{control('design','设计与制图说明（内部）',true)}</div>
   <div className="desk-wide"><Field label="报价来源"><Input readOnly value={detail.source.filename+' · '+detail.source.sheet}/></Field></div>
  </div>
  {dirty&&<p className="hint">请先保存数量和核价修改，再编辑报价资料。</p>}
  {failure&&<p role="alert" className="desk-error">{failure}</p>}
 </section>;
}
