'use client';
import {useEffect,useRef,useState} from 'react';
import type {IeCalculationInput} from '@/lib/ie-quote-calculation';
import type {Costs} from './ie-quote-panel';
import {getBusinessTeamScope} from './business-team-client';

type Preview={previewId:string;costs:Costs;issues:string[];expiresAt:number};
type Result={key:string;preview?:Preview;error?:string};
type RequestPreview=(action:string,body:unknown,signal:AbortSignal)=>Promise<Preview>;

export function useIeQuotePreview(key:string,fields:IeCalculationInput|null,request:RequestPreview,onForbidden:(message:string)=>void){
 const [result,setResult]=useState<Result|null>(null);
 const [attempt,setAttempt]=useState(0);
 const latest=useRef(fields);
 useEffect(()=>{latest.current=fields;},[fields]);
 useEffect(()=>{
  setResult(null);
  if(!key)return;
  const controller=new AbortController(),team=getBusinessTeamScope();
  const active=()=>!controller.signal.aborted&&getBusinessTeamScope()===team;
  const timer=setTimeout(async()=>{
   if(!active())return;
   try{
    const preview=await request('ie-quote-preview',latest.current,controller.signal);
    if(!active())return;
    if(!preview.previewId||!preview.costs?.lines||!preview.costs.adjustmentCells)throw new Error('试算结果不完整，请重新试算。');
    setResult({key,preview});
   }catch(cause){
    if(!active())return;
    const message=cause instanceof Error?cause.message:'试算失败，请重试。';
    if([401,403].includes((cause as {status?:number}).status||0))onForbidden(message);
    else setResult({key,error:message});
   }
  },250);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[key,attempt,request,onForbidden]);
 const current=key&&result?.key===key?result:null;
 return {preview:current?.preview,pending:!!key&&!current,error:current?.error,retry:()=>setAttempt(value=>value+1)};
}
