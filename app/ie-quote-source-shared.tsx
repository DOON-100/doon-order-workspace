'use client';

import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import type {ExcelFilterModel} from './excel-table';
import {IeCellNumber} from './ie-manual-cost-cell';
import {Pager} from './pager';
import {Field,request} from './ui';
import {getBusinessTeamScope} from './business-team-client';

export const pageSize=20;
export const show=(value:string|number|null|undefined)=>value==null||value===''?'—':value;
export const money=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:6,useGrouping:false});

export function useSourcePage<T>(model:ExcelFilterModel<T>,search=''){
 const [page,setPage]=useState(0);
 useEffect(()=>setPage(0),[model.filters,model.sort?.value,search]);
 const current=Math.min(page,Math.max(0,Math.ceil(model.rows.length/pageSize)-1));
 return {
  visible:model.rows.slice(current*pageSize,(current+1)*pageSize),
  setPage,
  pager:<Pager count={model.rows.length} page={current} setPage={setPage} size={pageSize}/>,
 };
}

export function SourceNumber({label,value,original,onChange,showLabel=false,onRestore}:{
 label:string;value:number|null;original:number|null;onChange:(value:number|null)=>void;showLabel?:boolean;onRestore?:()=>void;
}){
 const changed=value!==original;
 const editor=<div className="ieq-manual-number">
  <IeCellNumber label={label} value={value} placeholder="待核" onChange={v=>onChange(v===''?null:Number(v))}/>
  {changed&&<Button type="button" variant="ghost" size="icon-xs" aria-label={label+'恢复原值'}
   title={'恢复原值 '+show(original)} onClick={onRestore??(()=>onChange(original))}>↺</Button>}
 </div>;
 return <div className="ieq-source-number">
  {showLabel?<Field label={label}>{editor}</Field>:editor}
  {changed&&<small className="ieq-source-delta">已调整 · 原值 {show(original)}</small>}
 </div>;
}

export type RejectSource=(message:string)=>void;
export function reportFailure(cause:unknown,reject:RejectSource,report:(message:string)=>void) {
 const message=cause instanceof Error?cause.message:'读取失败，请重试。';
 if([401,403,409].includes((cause as {status?:number}).status??0))reject(message);
 else report(message);
}

export function useSourceRead<T>(action:string,team:string,reject:RejectSource){
 const [value,setValue]=useState<T|null>(null);
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0);
 const pending=useRef<AbortController|null>(null);
 const refresh=()=>{
  pending.current?.abort();
  setError('');setAttempt(n=>n+1);
 };
 useEffect(()=>{
  const controller=new AbortController();
  pending.current=controller;
  const active=()=>!controller.signal.aborted&&getBusinessTeamScope()===team;
  if(active())void request(action,undefined,{signal:controller.signal}).then((result:T)=>{
   if(active())setValue(result);
  }).catch(cause=>{
   if(active()){setValue(null);reportFailure(cause,reject,setError);}
  });
  return ()=>controller.abort();
 },[action,team,reject,attempt]);
 return {value,setValue,error,refresh,retry:()=>{setValue(null);refresh();}};
}

export function ReadFailure({message,retry}:{message:string;retry:()=>void}){
 return <div className="row-actions error" role="alert">{message}<Button size="sm" variant="outline" onClick={retry}>重新读取</Button></div>;
}
