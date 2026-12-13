'use client';
import type {ExcelFilterModel} from './excel-table';
import {BusinessFollowupSlot} from './business-followup-panel';
import {businessTeamFetch} from './business-team-client';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {ClipboardList} from 'lucide-react';
export {Input,Label};
export type Act=(action:string,body:any)=>Promise<any>;
export function Choice({label,value,onChange,options,disabled=false}:{label:string;value:string;onChange:(v:string)=>void;options:{value:string;label:string}[];disabled?:boolean}){return <Select value={value||'__empty'} onValueChange={v=>onChange(v==='__empty'?'':v)} disabled={disabled}><SelectTrigger aria-label={label} className="w-full min-w-32"><SelectValue placeholder={label}/></SelectTrigger><SelectContent>{options.map(o=><SelectItem key={o.value||'__empty'} value={o.value||'__empty'}>{o.label}</SelectItem>)}</SelectContent></Select>;}
export function Field({label,children,wide=false}:{label:string;children:React.ReactNode;wide?:boolean}){return <div className={'field'+(wide?' wide':'')}><Label>{label}</Label>{children}</div>;}
export function Empty({title='暂无数据',detail='导入工作表后，数据将在这里汇总。',children}:{title?:string;detail?:string;children?:React.ReactNode}){return <div className="empty"><span className="empty-icon"><ClipboardList size={29}/></span><h3>{title}</h3><p>{detail}</p>{children}</div>;}
export function Grid({headers,rows,filterModel,nonFilterableColumns=[]}:{headers:string[];rows:React.ReactNode[][];filterModel?:ExcelFilterModel;nonFilterableColumns?:number[]}){return <><Table filterModel={filterModel}><TableHeader><TableRow>{headers.map((h,i)=><TableHead key={i} data-excel-no-filter={nonFilterableColumns.includes(i)?'':undefined}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.length?rows.map((r,i)=><TableRow key={i}>{r.map((v,j)=><TableCell key={j}>{v??'—'}</TableCell>)}</TableRow>):<TableRow><TableCell colSpan={headers.length}><Empty/></TableCell></TableRow>}</TableBody></Table><BusinessFollowupSlot title="表格记录的附件与沟通"/></>;}
export async function request(action:string,body?:unknown,options?:{signal?:AbortSignal;background?:boolean}):Promise<any>{
 let response:Response;
 try{response=await businessTeamFetch('/api/workspace/'+action,{method:body===undefined?'GET':'POST',headers:body instanceof FormData?undefined:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),signal:options?.signal},options);}catch(error){if(options?.signal?.aborted||(error as Error).name==='AbortError')throw new DOMException('请求已取消。','AbortError');throw new Error('连接公司主机失败，请检查内网连接后重试。');}
 let result:any;try{result=await response.json();}catch{if(options?.signal?.aborted)throw new DOMException('请求已取消。','AbortError');throw new Error(response.status===413?'文件不能超过 10 MB。':'服务器没有返回完整结果，请刷新页面后重试。');}
 if(!response.ok)throw Object.assign(new Error(result.error||(response.status===401?'登录已失效，请重新登录。':response.status===403?'权限受限，请联系管理员分配对应权限。':'操作未完成，请重试。')),{status:response.status});return result;
}
export function dateTime(value:string){return value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';}
