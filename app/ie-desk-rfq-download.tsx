'use client';

import {useMemo,useState} from 'react';
import {Download,X} from 'lucide-react';
import {DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {rfqKey} from '@/lib/ie-source-rfq';
import type {SupplierChoice,useSupplierDirectory} from './ie-desk-rfq-suppliers';
import {Input} from './ui';
import './styles/ie-desk-process.css';

type Props={
 model:string;count:number;initial?:string;options:SupplierChoice[];directory:ReturnType<typeof useSupplierDirectory>;
 disabled:boolean;busy:boolean;download:(names:string[])=>void;close:()=>void;
};

export function RfqDownload({model,count,initial,options,directory,disabled,busy,download,close}:Props){
 const [query,setQuery]=useState(''),[picked,setPicked]=useState(()=>new Set(initial?[initial]:[]));
 const available=useMemo(()=>options.filter(row=>row.active).map(row=>row.vendor),[options]);
 const matches=useMemo(()=>{
  const words=query.trim().split(/\s+/).map(rfqKey);
  return available.filter(name=>{
   const key=rfqKey(name);
   return words.every(word=>key.includes(word));
  });
 },[available,query]);
 const visibleCount=matches.filter(name=>picked.has(name)).length;
 const all=matches.length>0&&matches.length===visibleCount;
 const {error,value,retry}=directory;
 const stale=picked.size>0&&(!value||available.filter(name=>picked.has(name)).length!==picked.size);
 function choose(names:string[],checked:boolean){
  setPicked(previous=>{
   const next=new Set(previous);
   for(const name of names)if(checked)next.add(name);else next.delete(name);
   return next;
  });
 }
 return <>
  <DialogTitle>下载配件询价单</DialogTitle>
  <DialogDescription>{model} · {count} 项配件。可从中台供应商清单选择，按企业预填名称并下载 Excel。也可直接下载通用询价单，在表头自行填写供应商名称。无需 SRM 账号。</DialogDescription>
  <Input type="search" autoFocus aria-label="搜索供应商名称" placeholder="搜索供应商名称，可用空格分隔关键词"
   value={query} onChange={event=>setQuery(event.target.value)} disabled={disabled}/>
  {error?<div className="desk-note warning wrap" role="alert">{error}
   <button className="small" type="button" onClick={retry} disabled={disabled}>重新读取</button>
  </div>:!value?<p className="hint" role="status">正在读取供应商清单…</p>:
   <div className="ie-desk-process-options desk-rfq-vendors" role="group" aria-label="供应商备选名单">
    {!!matches.length&&<label className="ie-desk-process-all">
     <input type="checkbox" aria-label="全选筛选结果" checked={all} disabled={disabled}
      ref={node=>{if(node)node.indeterminate=!all&&visibleCount>0;}} onChange={event=>choose(matches,event.target.checked)}/>
     <span>全选筛选结果</span><small>{visibleCount} / {matches.length} 家</small>
    </label>}
    {matches.map(name=><label key={name}>
     <input type="checkbox" checked={picked.has(name)} disabled={disabled} onChange={event=>choose([name],event.target.checked)}/>
     <span>{name}</span>
    </label>)}
    {!matches.length&&<p role="status">{available.length?'没有匹配的供应商，请更换关键词。':'暂无可选供应商，可下载通用询价单。'}</p>}
   </div>}
  <div className="wrap">
   <strong aria-live="polite">已选 {picked.size} 家</strong>
   {!!picked.size&&<button className="link small" type="button" disabled={disabled} onClick={()=>setPicked(new Set())}>清空已选</button>}
  </div>
  {!!picked.size&&<div className="btnrow desk-rfq-picked" role="group" aria-label="已选供应商">
   {[...picked].map(name=><button key={name} type="button" className="small soft" aria-label={'移除'+name}
    disabled={disabled} onClick={()=>choose([name],false)}>{name}<X size={14}/></button>)}
  </div>}
  {value&&stale&&<p role="alert" className="hint">供应商清单已更新，请移除不再可用的供应商。</p>}
  <div className="btnrow justify-end">
   <button type="button" disabled={disabled} onClick={close}>取消</button>
   <button type="button" className="primary" disabled={disabled||stale} onClick={()=>download([...picked])}>
    <Download size={16}/>{busy?'正在生成…':picked.size>1?'下载 ZIP':picked.size?'下载 Excel':'下载通用询价单'}
   </button>
  </div>
 </>;
}
