import {useCallback,useEffect,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {customerDirectoryPageSize,type CustomerDirectoryPage,type CustomerDirectoryQuery} from '@/lib/customer-directory-page';
import type {CustomerAccount} from '@/lib/domain';
import type {ExcelFilters} from '@/lib/excel-filters';
import type {ExcelSortState,PagedExcelFilterModel} from './excel-table';
import {getBusinessTeamScope} from './business-team-client';
import {useCustomerFilters} from './customer-directory-shared';
import type {CustomerDirectoryStart} from './customer-directory-start';
import {request} from './ui';

const directory='customer-directory-page';
export async function readCustomerPage(params:CustomerDirectoryQuery,memberId:string,signal?:AbortSignal){
 const result:CustomerDirectoryPage=await request(directory,params,{signal});
 return validatePage(result,memberId);
}

function validPage(result:CustomerDirectoryPage,memberId:string){
 return result?.memberId===memberId&&Number.isSafeInteger(result.revision)&&Array.isArray(result.customerAccounts)&&result.customerAccounts.length<=customerDirectoryPageSize;
}
function validatePage(result:CustomerDirectoryPage,memberId:string){
 if(!validPage(result,memberId)){
  throw new Error('客户清单响应与当前账号或分页不一致，请刷新后重试。');
 }
 return result;
}

export function useCustomerDirectoryPage(memberId:string,revision:number,selectedId?:string,start?:CustomerDirectoryStart){
 const top=useCustomerFilters();
 const [page,setPage]=useState(0);
 const [filters,setFilters]=useState<ExcelFilters>({});
 const [sort,setSort]=useState<ExcelSortState>(null);
 const [search,setSearch]=useState(top.filters.search);
 useEffect(()=>{
  if(search===top.filters.search)return;
  const timer=setTimeout(()=>setSearch(top.filters.search),180);
  return ()=>clearTimeout(timer);
 },[top.filters.search,search]);
 const typing=search!==top.filters.search;
 const team=getBusinessTeamScope();
 const scope=['workspace','customer-directory-page',memberId,team,revision];
 const {manager,level,group}=top.filters;
 const params:CustomerDirectoryQuery={manager,level,group,search,filters,sort:sort??undefined,page};
 const firstPage=page===0&&!sort&&!Object.keys(filters).length&&!search&&!manager&&!level&&group==='all'?start:undefined;
 const list=useQuery({
  queryKey:[...scope,params],enabled:!typing,gcTime:0,
  initialData:()=>{
   const ready=firstPage?.peek();
   return ready&&ready.page===0&&ready.revision===revision&&validPage(ready,memberId)?ready:undefined;
  },
  queryFn:async({signal})=>{
   const first=firstPage?.take(signal);
   if(first){
    const initial=validatePage(await first,memberId);
    if(initial.page!==0)throw new Error('客户清单首页不一致，请重新读取。');
    if(initial.revision===revision)return initial;
   }
   const response=await readCustomerPage(params,memberId,signal);
   if(response.revision<revision)throw new Error('客户资料版本已过期，请重新读取。');
   return response;
  },
 });
 useEffect(()=>{start?.clear();},[start]);
 const result=!typing&&!list.isError?list.data:undefined;
 const rows=result?.customerAccounts??[];
 const current=selectedId?rows.find(a=>a.id===selectedId):undefined;
 const detail=useQuery({
  queryKey:[...scope,'detail',selectedId],enabled:!!selectedId&&!current&&!!result,gcTime:0,
  queryFn:({signal})=>readCustomerPage({id:selectedId},memberId,signal),
 });
 const loadValues=useCallback(async(column:number,signal:AbortSignal)=>{
  const response=await request(directory,{manager,level,group,search,options:column},{signal});
  if(response.memberId!==memberId||!Array.isArray(response.values))throw new Error('未能读取客户筛选值。');
  return response.values as string[];
 },[manager,level,group,search,team,memberId,revision]);
 const model={...top,managers:result?.managers??(top.filters.manager?[top.filters.manager]:[]),
  patch:(values:Partial<typeof top.filters>)=>{setPage(0);top.patch(values);}};
 const columnModel:PagedExcelFilterModel<CustomerAccount>={
  rows,total:result?.total??0,filteredCount:result?.filtered??0,filters,loadValues,
  sort:{value:sort,set:value=>{setPage(0);setSort(value);}},
  setFilter:(column,selection)=>{
   setPage(0);
   setFilters(old=>{
    const next={...old};
    if(selection===null)delete next[column];else next[column]=selection;
    return next;
   });
  },
  clearFilters:()=>{setPage(0);setFilters({});},
 };
 async function exportPages(){
  if(!result)throw new Error('请等待客户清单加载完成。');
  const all=[];
  for(let i=0;i*customerDirectoryPageSize<result.filtered;i++){
   const batch=await readCustomerPage({...params,revision:result.revision,page:i},memberId);
   if(team!==getBusinessTeamScope()||batch.page!==i||batch.filtered!==result.filtered||batch.revision!==result.revision){
    throw new Error('客户清单已变化，请刷新后重新导出。');
   }
   for(const customer of batch.customerAccounts){
    const contact=batch.contacts[customer.id]?.exportLabel;
    if(contact===undefined)throw new Error('导出联系方式核验失败，请刷新后重试。');
    all.push({customer,contact});
   }
  }
  if(all.length!==result.filtered)throw new Error('未能取得全部客户，请刷新后重新导出。');
  return all;
 }
 return {model,columnModel,result,rows,changePage:setPage,exportPages,loading:typing||list.isPending,
  error:typing?null:list.error,retry:list.refetch,
  account:current??(result&&!detail.isError?detail.data?.customerAccounts[0]:undefined),
  detailPage:result&&!current&&!detail.isError?detail.data:undefined,
  loadingDetail:!current&&!!selectedId&&(list.isPending||detail.isFetching),detailError:detail.error,retryDetail:detail.refetch};
}
