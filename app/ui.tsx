'use client';
import type {ExcelFilterModel} from './excel-table';
import {BusinessFollowupSlot} from './business-followup-panel';
export {request} from './workspace-request';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {ClipboardList} from 'lucide-react';
export {Input,Label};
export type Act=(action:string,body:any)=>Promise<any>;
export function Choice({label,value,onChange,options,disabled=false}:{label:string;value:string;onChange:(v:string)=>void;options:{value:string;label:string}[];disabled?:boolean}){return <Select value={value||'__empty'} onValueChange={v=>onChange(v==='__empty'?'':v)} disabled={disabled}><SelectTrigger aria-label={label} className="w-full min-w-32"><SelectValue placeholder={label}/></SelectTrigger><SelectContent>{options.map(o=><SelectItem key={o.value||'__empty'} value={o.value||'__empty'}>{o.label}</SelectItem>)}</SelectContent></Select>;}
export function Field({label,children,wide=false,wrapLabel=false}:{label:string;children:React.ReactNode;wide?:boolean;wrapLabel?:boolean}){
 const className=wide?'field wide':'field';
 if(wrapLabel)return <Label className={className}><span>{label}</span>{children}</Label>;
 return <div className={className}><Label>{label}</Label>{children}</div>;
}
export function Empty({title='暂无数据',detail='导入工作表后，数据将在这里汇总。',children}:{title?:string;detail?:string;children?:React.ReactNode}){return <div className="empty"><span className="empty-icon"><ClipboardList size={29}/></span><h3>{title}</h3><p>{detail}</p>{children}</div>;}
export function Grid({headers,rows,filterModel,nonFilterableColumns=[]}:{headers:string[];rows:React.ReactNode[][];filterModel?:ExcelFilterModel;nonFilterableColumns?:number[]}){return <><Table filterModel={filterModel}><TableHeader><TableRow>{headers.map((h,i)=><TableHead key={i} data-excel-no-filter={nonFilterableColumns.includes(i)?'':undefined}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.length?rows.map((r,i)=><TableRow key={i}>{r.map((v,j)=><TableCell key={j}>{v??'—'}</TableCell>)}</TableRow>):<TableRow><TableCell colSpan={headers.length}><Empty/></TableCell></TableRow>}</TableBody></Table><BusinessFollowupSlot title="表格记录的附件与沟通"/></>;}
export function dateTime(value:string){return value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';}
