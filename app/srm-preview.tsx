'use client';
import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {srmFileLabel} from '@/lib/srm-contract';
import {readSrmCad,type SrmCad} from '@/lib/srm-cad';
import {businessTeamFetch} from './business-team-client';
import {OriginalFilePreviewDialog,type OriginalFilePreview} from './original-file-preview-dialog';

const CadViewer=lazy(()=>import('./srm-cad-viewer'));
type PreviewProps={url:string|File;name:string;onClose:()=>void};

export function SrmPreview({url,name,onClose}:PreviewProps){
 const focus=useRef(document.activeElement);
 const originalCad=/\.(dxf|dwg)$/i.test(name);
 const [attempt,retry]=useState(0);
 const [cad,setCad]=useState<SrmCad|null>(null);
 const [preview,set]=useState<OriginalFilePreview>({filename:srmFileLabel(name),loading:true,mediaLoading:false,url:'',contentType:'',error:''});
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;
  let objectUrl='';
  setCad(null);
  set({filename:srmFileLabel(name),loading:true,mediaLoading:false,url:'',contentType:'',error:''});
  void (async()=>{
   let blob:Blob;
   if(typeof url==='string'){
    const fetchFile=/^\/api\/workspace\/(ie-srm-file|ie-desk-files)\?/.test(url)?businessTeamFetch:fetch;
    const response=await fetchFile(url,{signal,cache:'no-store'});
    if(!response.ok)throw Error('预览不可用，请刷新并核对授权。');
    blob=await response.blob();
   }else blob=url;
   if(signal.aborted)return;
   const contentType=blob.type.split(';')[0];
   let data:SrmCad|null=null;
   if(originalCad){
    if(contentType!=='application/octet-stream'||!blob.size)throw Error('CAD 文件格式不匹配。');
    if(/\.dxf$/i.test(name)){
     try{
      const {prepareSrmFile}=await import('./srm-cad-prepare');
      if(signal.aborted)return;
      const converted=await prepareSrmFile(new File([blob],name,{type:contentType}));
      data=readSrmCad(new Uint8Array(await converted.arrayBuffer()));
     }catch{
      // 无法提取轮廓时仍可下载已获授权的原件。
      data=null;
     }
    }
   }else if(/\.srmcad$/i.test(name)){
    data=readSrmCad(new Uint8Array(await blob.arrayBuffer()));
    if(!data)throw Error('预览文件不完整，无法显示 CAD。');
   }
   if(signal.aborted)return;
   if(originalCad||!data)objectUrl=URL.createObjectURL(blob);
   setCad(data);
   set({filename:srmFileLabel(name),loading:false,mediaLoading:!data&&!originalCad,contentType,url:objectUrl,blob,error:''});
  })().catch(()=>{
   if(!signal.aborted)set(prev=>({...prev,loading:false,error:'附件加载失败，请检查文件或访问权限。'}));
  });
  return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[url,attempt,name,originalCad]);
 function download(){
  if(!originalCad||!preview.url)return;
  const link=document.createElement('a');
  link.href=preview.url;link.download=preview.filename;link.click();
 }
 const cadLabel=/\.dwg$/i.test(name)?'DWG':'DXF';
 const format=cad?(cad.kind==='dxf'?'DXF 平面图':'STEP 三维网格'):originalCad?cadLabel+' 原件':preview.contentType||'加载中';
 return <OriginalFilePreviewDialog title="询价附件" preview={preview} previewOnly={!originalCad||!preview.url}
  viewer={cad?<Suspense fallback={<p role="status">正在加载图纸…</p>}><CadViewer key={name} data={cad}/></Suspense>:
   originalCad&&preview.url?<p role="status">此 {cadLabel} 无法在线预览，请下载原件后使用 CAD 软件查看。</p>:undefined}
  details={[{label:'文件格式',value:format}]}
  note="此文件供本次询价核对使用。请按标注尺寸报价，测量结果仅供参考。"
  onClose={onClose} onRetry={()=>retry(n=>n+1)} onDownload={download}
  onMediaLoaded={()=>set(prev=>({...prev,mediaLoading:false}))}
  onMediaError={()=>set(prev=>({...prev,url:'',mediaLoading:false,error:'文件无法显示，请联系询价人。'}))}
  returnFocus={()=>{if(focus.current instanceof HTMLElement)focus.current.focus();}}/>;
}
