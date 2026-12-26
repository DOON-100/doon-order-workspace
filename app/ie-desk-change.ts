'use client';

import {useEffect,useRef,useState} from 'react';
import {clientId} from '@/lib/client-id';
import {deskRef,type DeskChange,type DeskChangeResult} from '@/lib/ie-desk-management';
import type {IeSourceSummary} from '@/lib/ie-quote-source';
import {getBusinessTeamScope} from './business-team-client';
import {request} from './ui';

export function useDeskChange(setSaving:(value:boolean)=>void){
 const mounted=useRef(true),running=useRef(false);
 const [failure,setFailure]=useState('');
 const pending=useRef<{key:string;requestId:string}|null>(null);
 const team=getBusinessTeamScope();
 useEffect(()=>{
  mounted.current=true;
  return ()=>{mounted.current=false;};
 },[]);
 async function apply(change:DeskChange){
  if(!mounted.current||running.current||team!==getBusinessTeamScope())return;
  const key=JSON.stringify(change);
  if(pending.current?.key!==key)pending.current={key,requestId:clientId()};
  running.current=true;setSaving(true);setFailure('');
  try{
   const result:DeskChangeResult=await request('ie-desk-manage',{requestId:pending.current.requestId,change});
   if(!mounted.current||team!==getBusinessTeamScope())return;
   if(!Array.isArray(result.ids)||!result.ids.length)throw new Error('操作结果未确认，请重新读取。');
   pending.current=null;
   return result;
  }catch(error){
   if(mounted.current&&team===getBusinessTeamScope())setFailure(error instanceof Error?error.message:'操作失败，请重新读取。');
  }finally{
   running.current=false;
   if(mounted.current&&team===getBusinessTeamScope())setSaving(false);
  }
 }
 async function archiveColor(source:IeSourceSummary){
  const name=[source.customerCode,source.model,source.color||'未填色号'].join(' · ');
  if(!window.confirm('删除报价「'+name+'」？仅删除这个配色，报价和历史版本保留，可在「数据管理 → 已删除配色」中恢复。'))return false;
  const result=await apply({action:'archive',target:deskRef(source)});
  if(!result)return false;
  if(result.ids.length===1&&result.ids[0]===source.id)return true;
  setFailure('删除结果未确认，请重新读取。');
  return false;
 }
 return {apply,archiveColor,failure,setFailure};
}
