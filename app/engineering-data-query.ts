import type {WorkspaceStart} from './workspace-start';
import type {DrawingTodoFeed} from '@/lib/engineering-drawing-todos';
import {request} from './ui';

export const engineeringDataKey=(memberId:string)=>['engineering-department-index',memberId] as const;
export function engineeringDataQuery<T>(memberId:string,action:'drawing-data'|'sop-data'){
 return {queryKey:[...engineeringDataKey(memberId),action],queryFn:({signal}:{signal:AbortSignal})=>request(action,undefined,{signal}) as Promise<T>,staleTime:Infinity,retry:false as const};
}

export function drawingTodoQuery(memberId:string,revision:number,start?:WorkspaceStart){
 return {
  queryKey:[...engineeringDataKey(memberId),'drawing-todos',revision],
  initialData:()=>start?.readyDrawing(memberId,revision),
  gcTime:0,retry:false as const,refetchOnMount:start?false:'always' as const,
  queryFn:async({signal}:{signal:AbortSignal})=>{
   const feed:DrawingTodoFeed=await (start?.takeDrawing(signal)??request('drawing-todos',undefined,{signal}));
   if(feed?.memberId!==memberId||!Number.isSafeInteger(feed.revision)||feed.revision<revision||!Array.isArray(feed.todos)){
    throw new Error('画图待办与当前工作区不一致。');
   }
   return feed.todos;
  },
 };
}
