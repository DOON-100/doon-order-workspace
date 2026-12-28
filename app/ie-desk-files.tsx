'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import type {IeSourceDetail} from '@/lib/ie-quote-source';
import {OriginalFilePreviewDialog,type OriginalFilePreview} from './original-file-preview-dialog';
import {businessTeamFetch,getBusinessTeamScope} from './business-team-client';
import {request} from './ui';
import {useSourceRead} from './ie-quote-source-shared';

export const deskFileAreas={art:'客户设计图',cad:'度昂 CAD',color:'客户彩图',plate:'电镀报价凭证',labor:'工序凭证',out:'外发报价凭证',mat:'材料报价凭证',inquiry:'供应商询价凭证'};
export type DeskFileEntry={
 id:string;filename:string;contentType:string;note:string;author:string;size:number;
 area:keyof typeof deskFileAreas;version:number;digest:string;createdAt:string;
};
type Files={items:DeskFileEntry[]};
export const deskFilesAction=(sourceId:string)=>'ie-desk-files?id='+encodeURIComponent(sourceId);

export function useDeskFiles(detail:IeSourceDetail,extract?:(files:File[])=>void){
 const team=getBusinessTeamScope(),endpoint=deskFilesAction(detail.source.id);
 const [issue,setIssue]=useState(''),[busy,setBusy]=useState(false);
 const [preview,setPreview]=useState<(OriginalFilePreview&{item:DeskFileEntry})|null>(null);
 const current=useRef<AbortController|null>(null),back=useRef<HTMLElement|null>(null);
 const url=useRef('');
 const close=useCallback(()=>{
  current.current?.abort();current.current=null;
  if(url.current)URL.revokeObjectURL(url.current);
  url.current='';setPreview(null);
 },[]);
 const denied=useCallback((message:string)=>{close();setIssue(message);},[close,detail.basisKey]);
 const {value,error,setValue,retry}=useSourceRead<Files>(endpoint,team,denied);
 useEffect(()=>()=>{close();setValue(null);setIssue('');},[close,endpoint,detail.basisKey,team,setValue]);
 const download=(item:DeskFileEntry)=>{
  if(!url.current)return;
  const a=document.createElement('a');a.href=url.current;a.download=item.filename;a.click();
 };
 async function open(item:DeskFileEntry,button?:HTMLElement,readDrawing=false){
  close();if(button)back.current=button;
  const controller=new AbortController();current.current=controller;
  const active=()=>!controller.signal.aborted&&getBusinessTeamScope()===team;
  if(readDrawing){setBusy(true);setIssue('');}
  else setPreview({item,contentType:item.contentType,filename:item.filename,loading:true,mediaLoading:false,error:'',url:''});
  try{
   const response=await businessTeamFetch('/api/workspace/'+endpoint+'&file='+encodeURIComponent(item.id),{signal:controller.signal,cache:'no-store'});
   if(!active())return;
   if([401,403,404,409].includes(response.status)){
    setValue(null);denied('原件不可用或权限已变更，请重新读取。');return;
   }
   if(!response.ok)throw Error('原件不可用或权限已变更。');
   const blob=await response.blob();if(!active())return;
   if(readDrawing){extract?.([new File([blob],item.filename)]);return;}
   url.current=URL.createObjectURL(blob);
   if(item.contentType==='application/octet-stream'){download(item);setPreview(null);return;}
   setPreview(p=>p&&{...p,url:url.current,blob,loading:false,mediaLoading:true});
  }catch(e){
   if(readDrawing&&active())setIssue(e instanceof Error?e.message:'图纸读取失败');
   else if(active())setPreview(p=>p&&{...p,error:e instanceof Error?e.message:'读取失败',loading:false});}
  finally{if(readDrawing)setBusy(false);}
 }
 const dialog=preview&&<OriginalFilePreviewDialog title={deskFileAreas[preview.item.area]} preview={preview} onClose={close}
  details={[{label:'备注',value:preview.item.note},{label:'上传人',value:preview.item.author}]}
  returnFocus={()=>back.current?.focus()} onDownload={()=>download(preview.item)} onRetry={()=>open(preview.item)}
  onMediaLoaded={()=>setPreview(p=>p?.mediaLoading?{...p,mediaLoading:false}:p)}
  onMediaError={()=>setPreview(p=>p&&{...p,mediaLoading:false,error:'预览失败，请下载原件。'})}/>;
 return {items:value?.items??null,error:issue||error,retry:()=>{close();setIssue('');retry();},open,dialog,
  busy,setBusy,setIssue,setValue};
}

export function DeskFiles({detail,area,extract}:{detail:IeSourceDetail;area:keyof typeof deskFileAreas;extract?:(files:File[])=>void}){
 const team=getBusinessTeamScope(),title=deskFileAreas[area];
 const {items,error,retry,open,dialog,busy,setBusy,setIssue,setValue}=useDeskFiles(detail,extract);
 const [hint,setHint]=useState('');
 const [files,setFiles]=useState<File[]>([]),[note,setNote]=useState('');
 const entries=items?.filter(r=>r.area===area)??[];
 async function mutate(remove?:DeskFileEntry){
  if(busy||remove&&!window.confirm('移除当前款色的附件关联？历史记录仍保留。'))return;
  const body=new FormData();
  body.set('area',area);body.set('id',detail.source.id);body.set('basisKey',detail.basisKey);
  if(remove){body.set('remove',remove.id);body.set('version',String(remove.version));}
  else{body.set('note',note);files.forEach(file=>body.append('file',file));}
  setBusy(true);setIssue('');
  try{
   const result=await request('ie-desk-files',body);
   if(team!==getBusinessTeamScope())return;
   setValue(result);
   if(!remove){
    setFiles([]);setNote('');
    if(extract){
     const drawings=files.filter(file=>/\.dxf$/i.test(file.name));
     setHint(drawings.length===files.length?'':'已保存原件。DWG、图片和 PDF 请另存为带文字标注的 DXF，或在按款询价中手工录入。');
     if(drawings.length)extract(drawings);
    }
   }
  }catch(e){setIssue(e instanceof Error?e.message:'保存失败');}
  finally{setBusy(false);}
 }
 const add=(items:File[])=>{if(items.length)setFiles(list=>[...list,...items]);};
 return <div className="stack desk-files">
  {entries.map(item=><div className="wrap" key={item.id}>
   <button type="button" className="link small" title={item.note} onClick={e=>open(item,e.currentTarget)}>{item.filename}</button>
   {extract&&/\.dxf$/i.test(item.filename)&&<button type="button" className="small soft" disabled={busy}
    onClick={e=>open(item,e.currentTarget,true)}>提取询价清单</button>}
   <small>{item.author}　{item.note}</small>
   <button type="button" className="small flat" disabled={busy} onClick={()=>mutate(item)}>移除附件</button>
  </div>)}
  <details className="desk-fold">
   <summary>上传 / 粘贴{title}</summary>
   {extract&&<small>每批最多 10 MB，上传文本 DXF 后自动提取配件。</small>}
   <div className="stack sp" tabIndex={0} onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();add(Array.from(e.clipboardData.files));}}}>
    <input type="file" multiple aria-label={'上传'+title} accept={'.pdf,.jpg,.jpeg,.png,.webp'+(area==='cad'?',.dxf,.dwg':area==='art'?',.dxf':'')}
     onChange={e=>{add(Array.from(e.target.files??[]));e.target.value='';}}/>
    <input placeholder="可在此粘贴截图或填写备注" aria-label={title+'备注'} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/>
    {files.map((f,i)=><button type="button" key={i} className="small" onClick={()=>setFiles(files.filter((_,j)=>i!==j))}>{f.name} ×</button>)}
    <button type="button" disabled={busy||!files.length} onClick={()=>mutate()}>{busy?'上传中…':'确认上传'}</button>
   </div>
  </details>
  {hint&&<small role="status">{hint}</small>}
  {error&&<span role="alert">{error}<button type="button" onClick={retry}>重新读取</button></span>}
  {dialog}
 </div>;
}
