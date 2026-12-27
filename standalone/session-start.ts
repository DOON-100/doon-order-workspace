import type {PersonnelType,Role} from '../lib/domain';
import {startWorkspace,workspaceEntryRoute} from '../app/workspace-start';
import {auth} from './auth-client';

export type ReviewMode={readOnly:boolean;asOf:string|null;syntheticOnly?:boolean};
export type SessionUser={username:string;mustChange:boolean;role:Role;personnelType:PersonnelType;identity:{id:string;name:string;email:string}};
export async function readSession(){
 const [signed,mode]=await Promise.all([auth('session'),fetch('/api/review-mode').then(async response=>{
  if(!response.ok)throw new Error('无法核对当前运行模式，请刷新后再试。');
  return response.json() as Promise<ReviewMode>;
 })]);
 return {user:signed.user as SessionUser|null,mode};
}

export function openNativeWorkspace(user:SessionUser|null){
 if(!user||user.mustChange||user.personnelType!=='internal')return;
 if(['/srm','/supplier-portal'].includes(location.pathname))history.replaceState({},'','/personal-tasks');
 const route=workspaceEntryRoute(),{view}=route;
 const start=startWorkspace(user.identity.id,user.role,route);
 const workspace=import('../app/workspace');
 // 首屏清单和工作区同时下载，避免先显示工作区再挂载同一页的加载占位。
 const list=view==='customers'?import('../app/customer-directory-panel')
  :view==='personal-tasks'?import('../app/project-collaboration-panel'):undefined;
 const panels=import('../app/workspace-routes').then(({prepareWorkspaceView})=>prepareWorkspaceView(view));
 const load=list?Promise.all([workspace,panels,list]).then(async ([module])=>{
  await start?.prepareDirectory();
  return module;
 }):workspace;
 void panels.catch(()=>{});
 void load.catch(()=>start?.clear());
 return {start,load};
}
export type Opening=ReturnType<typeof openNativeWorkspace>;
export type InitialSession=Promise<{user:SessionUser|null;mode:ReviewMode;opening:Opening}>;
