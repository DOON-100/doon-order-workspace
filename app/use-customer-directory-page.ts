import {useCallback,useEffect,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {customerDirectoryPageSize,type CustomerDirectoryPage,type CustomerDirectoryQuery} from '@/lib/customer-directory-page';
import type {CustomerAccount} from '@/lib/domain';
import type {ExcelFilters} from '@/lib/excel-filters';
import type {ExcelSortState,PagedExcelFilterModel} from './excel-table';
import {getBusinessTeamScope} from './business-team-client';
import {useCustomerFilters} from './customer-directory-shared';
import {request} from './ui';

const directory='customer-directory-page';
export async function readCustomerPage(params:CustomerDirectoryQuery,memberId:string,signal?:AbortSignal){
 const result:CustomerDirectoryPage=await request(directory,params,{signal});
 if(result.memberId!==memberId||!Array.isArray(result.customerAccounts)||result.customerAccounts.length>customerDirectoryPageSize){
  throw new Error('客户清单响应与当前账号或分页不一致，请刷新后重试。');
 }
 return result;
}

export function useCustomerDirectoryPage(memberId:string,revision:number,selectedId?:string){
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
 const list=useQuery({
  queryKey:[...scope,params],enabled:!typing,gcTime:0,
  queryFn:({signal})=>readCustomerPage(params,memberId,signal),
 });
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
  error:typing?null:list.error,retry:list.refetch,account:current??(!detail.isError?detail.data?.customerAccounts[0]:undefined),
  loadingDetail:!current&&!!selectedId&&(list.isPending||detail.isFetching),detailError:detail.error,retryDetail:detail.refetch};
}
