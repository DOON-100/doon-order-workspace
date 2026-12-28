'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {Download,FileArchive,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import type {IeSourceDetail} from '@/lib/ie-quote-source';
import {useDeskFiles} from './ie-desk-files';
import type {RfqFileSelection} from './ie-rfq-package';
import {RfqFilePicker} from './ie-rfq-file-picker';
import {DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {rfqKey} from '@/lib/ie-source-rfq';
import type {SupplierChoice,useSupplierDirectory} from './ie-desk-rfq-suppliers';
import {Input} from './ui';
import './styles/ie-desk-process.css';

type Props={
 detail:IeSourceDetail;count:number;initial?:string;options:SupplierChoice[];directory:ReturnType<typeof useSupplierDirectory>;
 disabled:boolean;busy:boolean;download:(names:string[],attachments:RfqFileSelection[],signal:AbortSignal)=>Promise<void>;close:()=>void;
};

export function RfqDownload({detail,count,initial,options,directory,disabled,busy,download,close}:Props){
 const [query,setQuery]=useState(''),[picked,setPicked]=useState(()=>new Set(initial?[initial]:[]));
 const [manual,setManual]=useState<string[]>([]),[problem,fail]=useState('');
 const [checked,setChecked]=useState(new Map<string,Set<string>>());
 const files=useDeskFiles(detail);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const targets=picked.size?[...picked]:[''];
 const packs=targets.map(vendor=>({vendor,files:(files.items??[]).filter(f=>checked.get(f.id)?.has(vendor))}));
 const packing=packs.some(p=>p.files.length);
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
 const stale=[...picked].some(name=>!manual.includes(name)&&(!value||!available.includes(name)));
 const typed=query.trim(),key=rfqKey(typed);
 const addable=key&&typed.length<=240&&![...options.map(o=>o.vendor),...picked].some(name=>rfqKey(name)===key);
 function choose(names:string[],include:boolean){
  fail('');
  if(!picked.size&&include)setChecked(prev=>new Map([...prev].map(([id,list])=>[id,new Set(list.has('')?names:[])])));
  else if(!include)setChecked(prev=>new Map([...prev].map(([id,list])=>[id,new Set([...list].filter(v=>!names.includes(v)))])));
  setPicked(previous=>{
   const next=new Set(previous);
   for(const name of names)if(include)next.add(name);else next.delete(name);
   return next;
  });
 }
 function toggleFile(id:string,names:string[],include:boolean){
  const next=new Set(checked.get(id));
  for(const name of names)if(include)next.add(name);else next.delete(name);
  setChecked(new Map(checked).set(id,next));fail('');
 }
 async function generate(){
  if(disabled||pending.current)return;
  const controller=new AbortController();
  pending.current=controller;fail('');
  try{await download([...picked],packing?packs:[],controller.signal);}
  catch(error){if(!controller.signal.aborted)fail(error instanceof Error?error.message:'未能生成询价单，请重试。');}
  finally{pending.current=null;}
 }
 return <>
  <DialogTitle>下载配件询价单</DialogTitle>
  <DialogDescription>{detail.source.model} · {detail.source.color} · {count} 项配件。{picked.size>1?
   '各家询价单的配件相同，附件可按供应商分别勾选。下载后请解压，逐家发送对应的文件。':
   '可添加临时供应商，留空则下载通用询价单。勾选「本单附件」后即可一键打包下载。'}</DialogDescription>
  <Input type="search" autoFocus aria-label="搜索供应商名称" placeholder="搜索供应商，或输入清单外企业名称"
   value={query} onChange={event=>setQuery(event.target.value)} disabled={disabled}/>
  {addable&&<Button type="button" className="small soft" disabled={disabled} onClick={()=>{
   setManual(names=>[...names,typed]);choose([typed],true);setQuery('');
  }}>添加临时供应商「{typed}」</Button>}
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
    {!matches.length&&<p role="status">{addable?'没有匹配的供应商，可点击上方「添加临时供应商」，仅用于本次下载。':
     available.length?'没有匹配的供应商，请更换关键词。':'暂无可选供应商，可输入企业名称或下载通用询价单。'}</p>}
   </div>}
  <div className="wrap">
   <strong aria-live="polite">已选 {picked.size} 家</strong>
   {!!picked.size&&<button className="link small" type="button" disabled={disabled} onClick={()=>choose([...picked],false)}>清空已选</button>}
  </div>
  {!!picked.size&&<div className="btnrow desk-rfq-picked" role="group" aria-label="已选供应商">
   {[...picked].map(name=><button key={name} type="button" className="small soft" aria-label={'移除'+name}
    disabled={disabled} onClick={()=>choose([name],false)}>{name}<X size={14}/></button>)}
  </div>}
  {value&&stale&&<p role="alert" className="hint">供应商清单已更新，请移除不再可用的供应商。</p>}
  <RfqFilePicker files={files} disabled={disabled} checked={checked} mode="zip"
   targets={targets.map(id=>({id,name:id||'通用询价单'}))} reset={()=>setChecked(new Map())}
   toggle={(file,ids,include)=>toggleFile(file.id,ids,include)}/>
  {files.dialog}
  {problem&&<p className="desk-note warning" role="alert">{problem}</p>}
  <div className="btnrow justify-end">
   <button type="button" disabled={disabled} onClick={close}>取消</button>
   <button type="button" className="primary" disabled={disabled||stale||packing&&picked.size>64} onClick={generate}>
    {packing?<FileArchive size={16}/>:<Download size={16}/>}{busy?'正在生成…':packing?'一键打包下载':picked.size>1?'下载 ZIP':picked.size?'下载 Excel':'下载通用询价单'}
   </button>
  </div>
 </>;
}
