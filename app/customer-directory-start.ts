import type {CustomerDirectoryPage} from '@/lib/customer-directory-page';
import {request} from './workspace-request';

// 只在当前这次进入客户管理时，和工作区上下文并行读取第一页。
export function customerDirectoryStart(){
 type Read={controller:AbortController;page:Promise<CustomerDirectoryPage>;ready?:CustomerDirectoryPage};
 let current:Read|undefined;
 function clear(){
  current?.controller.abort();
  current=undefined;
 }
 return {
  clear,
  load(signal:AbortSignal){
   clear();
   if(signal.aborted)return;
   const controller=new AbortController();
   const page:Promise<CustomerDirectoryPage>=request('customer-directory-page',{page:0},{signal:controller.signal});
   const read:Read={controller,page};
   current=read;
   signal.addEventListener('abort',()=>controller.abort(),{once:true});
   // 早于组件挂载的错误由下方 take 交给分页查询，保留列表内的重试入口。
   page.then(result=>{if(!controller.signal.aborted)read.ready=result;},()=>{});
  },
  pending:()=>current?.page,
  peek:()=>current?.controller.signal.aborted?undefined:current?.ready,
  take(signal:AbortSignal){
   const read=current;
   current=undefined;
   if(!read||read.controller.signal.aborted)return;
   signal.addEventListener('abort',()=>read.controller.abort(),{once:true});
   return read.page;
  },
 };
}
export type CustomerDirectoryStart=ReturnType<typeof customerDirectoryStart>;
