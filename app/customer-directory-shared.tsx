'use client';
import {useMemo,useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import type {CustomerAccount} from '@/lib/domain';
import {customerDirectoryGrades} from '@/lib/customer-directory-fields';
import {defaultFilters,groups,matchesCustomerFilters,owner,sourceCode} from '@/lib/customer-directory-page';
export {bucket,grade,sourceCode,owner,isPending,isPriorityCustomer} from '@/lib/customer-directory-page';
import {Field,Input,request} from './ui';
import './styles/customer-directory.css';
import type {CustomerWorkflowState} from '@/lib/customer-workflow';
import type {CustomerProjectFollowup} from '@/lib/customer-project-followup';
import type {ServiceRecord} from '@/lib/service-workspace';
import type {CustomerWorkflowFeed} from './customer-workflow-panel';
import type {Data} from './workspace';

type ScopeCustomer={id:string;salesName?:string;serviceName?:string};
export type ServiceFeed={customers:ScopeCustomer[];records:ServiceRecord[]};
export type FollowupFeed={customers:ScopeCustomer[];followups:CustomerProjectFollowup[]};
export type CustomerWorkflowSummary=Pick<CustomerWorkflowFeed,'profile'|'reminder'|'capabilities'>&{
 id:string;
 workflow:CustomerWorkflowState|null;
};

export function CustomerCode({customer}:{customer:CustomerAccount}){
 const original=sourceCode(customer);
 return <>{customer.customerCode||original||'待核查'}{!customer.customerCode&&original&&<small>来源编号 · 待核查</small>}</>;
}

export function sourceAllowed(account:CustomerAccount,source:{customers:ScopeCustomer[]}|undefined,context:Data){
 const scoped=source?.customers.find(c=>c.id===account.id);
 if(!context.me.active||!scoped)return false;
 if(context.me.role==='admin')return true;
 if(!account.active||!['sales','clerk','pmc','finance'].includes(context.me.role))return false;
 return (['sales','service'] as const).some(side=>{
  const key=side==='sales'?'salesMemberIds':'serviceMemberIds',name=side==='sales'?'salesName':'serviceName';
  if(Object.prototype.hasOwnProperty.call(account,key))return Array.isArray(account[key])&&account[key]!.includes(context.me.id);
  return !!account[name]?.trim()&&(scoped[name]===undefined||scoped[name]===account[name]);
 });
}

export function useCustomerSources(data:Data,enabled=true){
 const workflows=useQuery<{customers:CustomerWorkflowSummary[]}>({
  queryKey:['customer-workflow-directory',data.me.id,data.revision],enabled,retry:false,
  queryFn:({signal})=>request('customer-workflow-data',undefined,{signal}),
 });
 const service=useQuery<ServiceFeed>({
  queryKey:['directory-service',data.me.id,data.revision],enabled,retry:false,
  queryFn:({signal})=>request('service-data',undefined,{signal}),
 });
 return {workflows,service};
}

export function useCustomerFilters(accounts?:CustomerAccount[]){
 const [filters,setFilters]=useState(defaultFilters);
 const managers=useMemo(()=>accounts?[...new Set(accounts.map(owner))].sort():[],[accounts]);
 const matches=(a:CustomerAccount)=>matchesCustomerFilters(a,filters);
 const patch=(values:Partial<typeof filters>)=>setFilters(previous=>({...previous,...values}));
 return {filters,groups,managers,matches,patch};
}

type FilterProps={model:ReturnType<typeof useCustomerFilters>;searchLabel:string;children?:ReactNode;disabled?:boolean;onReset?:()=>void};
export function CustomerFilters({model,searchLabel,children,disabled,onReset}:FilterProps){
 const {filters,groups,managers,patch}=model;
 return <fieldset className="directory-filters" disabled={disabled}>
  <Field label="搜索客户"><Input aria-label={searchLabel} placeholder="客户名称、编号或负责人" value={filters.search} onChange={e=>patch({search:e.target.value})}/></Field>
  {children}
  <Field label="客户经理"><select aria-label="筛选客户经理" value={filters.manager} onChange={e=>patch({manager:e.target.value})}>
   <option value="">全部</option>{managers.map(name=><option key={name}>{name}</option>)}
  </select></Field>
  <Field label="客户分组"><select aria-label="客户分组" value={filters.group} onChange={e=>patch({group:e.target.value})}>
   {groups.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
  </select></Field>
  <Field label="客户等级"><select aria-label="筛选客户等级" value={filters.level} onChange={e=>patch({level:e.target.value})}>
   <option value="">全部</option>{customerDirectoryGrades.map(item=><option key={item}>{item}</option>)}
  </select></Field>
  <Button type="button" variant="ghost" onClick={()=>{patch(defaultFilters);onReset?.();}}>重置筛选</Button>
 </fieldset>;
}
