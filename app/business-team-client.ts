'use client';
import {isWorkspaceRead,workspaceFetch} from './workspace-read-queue';

let selectedBusinessTeam='';

export function setBusinessTeamScope(teamId:string){
 if(typeof window!=='undefined')selectedBusinessTeam=teamId.trim();
}

export function getBusinessTeamScope(){
 return typeof window==='undefined'?'':selectedBusinessTeam;
}

export function businessTeamFetch(input:RequestInfo|URL,init?:RequestInit,options?:{background?:boolean}):Promise<Response>{
 const teamId=getBusinessTeamScope();
 if(typeof window==='undefined')return workspaceFetch(input,init,options);
 const request=input instanceof Request?input:undefined;
 const method=(init?.method||request?.method||'GET').toUpperCase();
 let url:URL;
 try{url=new URL(request?.url||String(input),window.location.href);}catch{return fetch(input,init);}
 // 页面心跳独立发送，不合并不同标签的内容，也不清空工作台的业务读取缓存。
 if(method==='POST'&&url.origin===window.location.origin&&url.pathname==='/api/workspace/sales-entry-page-state'){
  const headers=new Headers(init?.headers??request?.headers);
  if(teamId)headers.set('X-Workspace-Team',teamId);
  return fetch(input,{...init,headers});
 }
 const quoteWrite=method==='POST'&&['ie-quote-source-save','ie-quote-source-import','ie-quote-price-import','ie-quote-catalog-save','ie-quote-save','ie-production-bom-save',
  'ie-desk-manage','ie-desk-files','ie-desk-flow','ie-desk-output','ie-desk-catalog','ie-process-settings-save','ie-quote-catalog-import-preview','ie-quote-catalog-import-commit','supplier-save',
  'ie-srm-publish','ie-srm-upload','ie-srm-draft']
  .some(action=>url.pathname==='/api/workspace/'+action);
 if(!teamId||url.origin!==window.location.origin||!url.pathname.startsWith('/api/workspace/')||
    (!quoteWrite&&!isWorkspaceRead(method,url)))return workspaceFetch(input,init,options);
 const headers=new Headers(init?.headers??request?.headers);
 headers.set('X-Workspace-Team',teamId);
 return workspaceFetch(input,{...init,headers},options);
}

export async function downloadBusinessTeamFile(url:string,fallbackName:string,signal?:AbortSignal){
 const team=getBusinessTeamScope();
 const response=await businessTeamFetch(url,{cache:'no-store',signal});
 if(!response.ok){
  const result=await response.json().catch(()=>null) as {error?:string}|null;
  throw Object.assign(new Error(result?.error||'导出失败，请刷新当前范围后重试。'),{status:response.status});
 }
 const blob=await response.blob();
 if(signal?.aborted||team!==getBusinessTeamScope())return;
 const objectUrl=URL.createObjectURL(blob),anchor=document.createElement('a');
 let filename=fallbackName;
 const encoded=response.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
 const plain=response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/i)?.[1];
 try{filename=encoded?decodeURIComponent(encoded):plain||fallbackName;}catch{ }
 anchor.href=objectUrl;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
}
