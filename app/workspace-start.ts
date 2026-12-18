import {isHandoffDocumentView,readWorkspaceContext,resolveWorkspaceRoute} from '@/lib/handoff-navigation';
import {isMesAdminPage} from '@/lib/mes-admin-pages';
import {canReadDrawingTodos,type DrawingTodoFeed} from '@/lib/engineering-drawing-todos';
import type {Data} from './workspace';
import {setBusinessTeamScope} from './business-team-client';
import {customerDirectoryStart} from './customer-directory-start';
import {workspaceFetch,workspaceReadQueue} from './workspace-read-queue';
import {request} from './workspace-request';

export function savedWorkspaceTeam(userId:string){
 try{return sessionStorage.getItem('doon-business-team:'+userId)||'';}catch{return '';}
}

export function usesNavigationData(view:string){
 return isMesAdminPage(view)||view==='mes-dashboard'||isHandoffDocumentView(view)||['planning-control','personal-tasks','ar-workspace','payment-terms','business-tools','customer-followup-queue','ie-quotes','customer-quotes','sales-order-entry','customer-price-archive','kingdee-sales','communications','documents','mail','whatsapp','business-rules','engineering-drawings','acetate-materials','customer-projects'].includes(view);
}

// 提前返回的结果只交给当前入口一次，错误由对应查询处理。
function firstRead<T>(load:(signal:AbortSignal)=>Promise<T>){
 const controller=new AbortController();
 let ready:T|undefined,pending:Promise<T>|undefined=load(controller.signal);
 pending.then(value=>{if(pending&&!controller.signal.aborted)ready=value;},()=>{});
 return {
  clear(){if(pending)controller.abort();pending=undefined;ready=undefined;},
  pending:()=>pending,
  takeReady(accept:(value:T)=>boolean=()=>true){
   if(!ready||!accept(ready))return;
   const value=ready;ready=undefined;pending=undefined;return value;
  },
  take(signal:AbortSignal){
   if(!pending||signal.aborted)return;
   const promise=pending;pending=undefined;ready=undefined;
   signal.addEventListener('abort',()=>controller.abort(),{once:true});
   return promise;
  },
 };
}

type PersonalFeed={memberId:string;revision:number;tasks:unknown[]};
async function personalFeed(signal:AbortSignal):Promise<PersonalFeed>{
 const response=await workspaceFetch('/api/workspace/project-collaboration-data',{credentials:'same-origin',cache:'no-store',signal},{unscoped:true});
 const feed=await response.json() as PersonalFeed&{error?:string};
 if(!response.ok)throw new Error(feed.error||'读取项目待办失败，请重新读取。');
 return feed;
}

export function workspaceEntryRoute(){
 const path=location.pathname.slice(1);
 return resolveWorkspaceRoute(['','workbench','login'].includes(path)?'personal-tasks':path,readWorkspaceContext(location.search));
}

export function verifyWorkspaceIdentity(data:Data,userId:string,role:string){
 if(!data.me?.active||data.me.userId!==userId||data.me.role!==role||!Number.isSafeInteger(data.revision)){
  throw new Error('当前登录身份已变化，请刷新页面后重试。');
 }
}

// 会话核验后仅加载当前入口，画图仍要等待导航返回的部门权限。
export function startWorkspace(userId:string,role:string,{view,context}=workspaceEntryRoute()){
 if(!usesNavigationData(view)&&view!=='customers')return;
 const teamId=savedWorkspaceTeam(userId),page=view+':'+JSON.stringify(context);
 setBusinessTeamScope(teamId);
 workspaceReadQueue.setScope(userId+':'+teamId);
 workspaceReadQueue.setPage(page);
 const directory=view==='customers'?customerDirectoryStart():undefined;
 let drawing:ReturnType<typeof firstRead<DrawingTodoFeed>>|undefined;
 let cleared=false;
 const navigation=firstRead<Data>(async signal=>{
  directory?.load(signal);
  const data:Data=await request(directory?'data?scope=customer-directory':'data?scope=navigation',undefined,{signal});
  if(signal.aborted)throw new DOMException('请求已取消。','AbortError');
  verifyWorkspaceIdentity(data,userId,role);
  if(!cleared&&view==='personal-tasks'&&!context.projectId&&!context.customerId&&canReadDrawingTodos(data.me)){
   drawing=firstRead(signal=>request('drawing-todos',undefined,{signal}));
  }
  return data;
 });
 const personal=view==='personal-tasks'?firstRead(personalFeed):undefined;
 function clear(){
  cleared=true;
  navigation.clear();personal?.clear();drawing?.clear();directory?.clear();
 }
 return {
  directory,clear,
  async prepareDirectory(){
   if(!directory||cleared)return;
   // 已返回的首屏请求可能仍在等待浏览器解码，最多合并一帧，慢请求交由页面显示加载及重试。
   let timer:ReturnType<typeof setTimeout>|undefined;
   try{
    await Promise.race([
     Promise.allSettled([navigation.pending(),directory.pending()]),
     new Promise<void>(resolve=>{timer=setTimeout(resolve,16);}),
    ]);
   }finally{clearTimeout(timer);}
  },
  matches:(id:string,team:string,route:string)=>!cleared&&id===userId&&team===teamId&&route===page,
  ready:()=>navigation.takeReady(),
  take:(signal:AbortSignal)=>navigation.take(signal),
  readyPersonal<T>(memberId:string,revision:number){
   return personal?.takeReady(result=>result.memberId===memberId&&result.revision===revision&&Array.isArray(result.tasks)) as T|undefined;
  },
  readyDrawing(memberId:string,revision:number){
   return drawing?.takeReady(result=>result.memberId===memberId&&result.revision===revision&&Array.isArray(result.todos))?.todos;
  },
  takeDrawing:(signal:AbortSignal)=>drawing?.take(signal),
  takePersonal<T>(memberId:string,revision:number,signal:AbortSignal){
   return personal?.take(signal)?.then(async result=>{
    const mismatch=()=>new Error('个人待办与当前登录身份或工作区版本不一致，请重新读取。');
    if(result?.memberId!==undefined&&result.memberId!==memberId)throw mismatch();
    if(result?.revision!==revision||!result?.memberId){
     if(signal.aborted||cleared)throw new DOMException('请求已取消。','AbortError');
     result=await personalFeed(signal);
    }
    // 旧服务未提供成员和版本，仅使用导航确认身份后发出的那次读取。
    const legacy=result?.memberId===undefined&&result?.revision===undefined;
    if(!Array.isArray(result?.tasks)||!legacy&&(result.memberId!==memberId||!Number.isSafeInteger(result.revision)||result.revision<revision))throw mismatch();
    return result as T;
   });
  },
 };
}
export type WorkspaceStart=NonNullable<ReturnType<typeof startWorkspace>>;
