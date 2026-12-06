'use client';
import {useQuery} from '@tanstack/react-query';
import {ServiceSearchSelect} from './service-search-select';
import {request} from './ui';
import {useBusinessTeamScope} from './business-team-context';
import type {ArOptionField} from '@/lib/ar-field-options';
export function ArSuggestInput({field,value,onChange,label,scopeKey,customerId='',required=false,disabled=false}:{field:ArOptionField;value:string;onChange:(event:{target:{value:string}})=>void;label:string;scopeKey:string;customerId?:string;required?:boolean;disabled?:boolean}){
 const team=useBusinessTeamScope()?.teamId||'';
 const query=useQuery<{options:{value:string;label:string}[]}>({queryKey:['ar-field-options',scopeKey,field,customerId,team],queryFn:({signal})=>request('ar-field-options?'+new URLSearchParams({field,customerId,teamId:team}),undefined,{signal}),enabled:!!scopeKey&&!disabled,staleTime:30000,retry:false});
 return <><ServiceSearchSelect value={value} onChange={onChange} aria-label={label} required={required} disabled={disabled} allowCustom placeholder="输入关键词匹配，点击选用；也可手填">{(query.data?.options||[]).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</ServiceSearchSelect>{query.isError&&<small role="status">候选暂不可用，仍可手动填写。</small>}</>;
}
