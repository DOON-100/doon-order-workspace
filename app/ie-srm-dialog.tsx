'use client';

import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {SrmFile,SrmStaffData} from '@/lib/srm-contract';
import {getBusinessTeamScope} from './business-team-client';
import {ReadFailure,useSourceRead} from './ie-quote-source-shared';
import {SrmPreview} from './srm-preview';
import {IeSrmCompose} from './ie-srm-compose';
import {IeSrmInbox} from './ie-srm-inbox';
import type {SrmEditor,SrmStaffView} from './ie-srm-model';
import './styles/ie-srm.css';

export default function IeSrmDialog(props:SrmEditor&{mode:'publish'|'inbox';receiptNo?:string}){
 const {mode,editor:{detail:{source,draft},saving,auxDirty},close}=props;
 const team=getBusinessTeamScope();
 const [denied,setDenied]=useState(''),[error,fail]=useState('');
 const [file,preview]=useState<SrmFile>(),[busy,setBusy]=useState(false);
 const action='ie-srm-data?'+new URLSearchParams({sourceId:source.id});
 const read=useSourceRead<SrmStaffData>(action,team,setDenied);
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
 const active=()=>alive.current&&team===getBusinessTeamScope();
 const retry=()=>{setDenied('');fail('');preview(undefined);read.retry();};
 async function run(task:(current:()=>boolean)=>Promise<void>){
  if(!active()||lock.current||saving)return;
  lock.current=true;setBusy(true);fail('');
  try{await task(active);}
  catch(cause){
   if(!active())return;
   const message=cause instanceof Error?cause.message:'无法确认操作结果，请刷新核对。';
   if([401,403].includes((cause as {status?:number}).status??0)){
    setDenied(message);preview(undefined);read.setValue(null);props.editor.setAuxDirty(false);
   }else fail(message);
  }finally{
   lock.current=false;
   if(active())setBusy(false);
  }
 }
 const requestClose=()=>{
  if(!lock.current&&!saving&&(!auxDirty||window.confirm('关闭会放弃尚未保存的询价修改，确认关闭？')))close();
 };
 const view:SrmStaffView|null=read.value&&active()?{...props,data:read.value,preview,busy:busy||saving,run,fail}:null;
 return <Dialog open onOpenChange={open=>{if(!open)requestClose();}}>
  <DialogContent className="ie-desk desk-dialog ie-srm" showCloseButton={!busy&&!saving}>
   <DialogHeader className="pr-8">
    <DialogTitle>{mode==='publish'?'发布到 SRM':'SRM 收件'}</DialogTitle>
    <DialogDescription>内部核对　{source.model} · {source.color}　BOM 版本 {source.version} · 核价版本 {draft?.version??0}</DialogDescription>
   </DialogHeader>
   {denied||read.error?<ReadFailure message={denied||read.error} retry={retry}/>:!view?
    <p role="status">正在核对本款询价与授权企业…</p>:
    mode==='publish'?<IeSrmCompose {...view} error={error}/>:<IeSrmInbox {...view} refresh={read.refresh} receiptNo={props.receiptNo}/>}
   {mode==='inbox'&&error&&<p className="desk-note warning" role="alert">{error}</p>}
   {file&&view&&<SrmPreview url={'/api/workspace/ie-srm-file?'+new URLSearchParams({sourceId:source.id,fileId:file.id})}
    name={file.name} onClose={()=>preview(undefined)}/>}
  </DialogContent>
 </Dialog>;
}
