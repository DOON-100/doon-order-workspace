import {today} from '@/lib/business-date';
import type {publicQuoteRequest} from '@/lib/quote-requests';
import {businessTeamFetch} from './business-team-client';

export type RequestRow=ReturnType<typeof publicQuoteRequest>;
export type Result={ok:true;request:RequestRow;ieQuoteId?:string};

export const labels:Record<string,string>={draft:'草稿',submitted:'待 IE 报价',quoting:'报价中',quoted:'已报价'};
export const quoteLabels:Record<string,string>={draft:'工程报价草稿',submitted:'工程报价待复核',returned:'工程报价待补充',released:'工程报价已发布'};
export const overdue=(r:Pick<RequestRow,'status'|'dueDate'>)=>r.status!=='quoted'&&r.status!=='draft'&&!!r.dueDate&&r.dueDate<today();
export function Status({record}:{record:Pick<RequestRow,'status'>}){return <span className={'qr-status qr-'+record.status}>{labels[record.status]||record.status}</span>;}

export class RequestError extends Error{constructor(message:string,public status=0){super(message);}}
export async function request<T>(action:string,body?:unknown,options?:{teamId?:string;unscoped?:boolean;signal?:AbortSignal}):Promise<T>{
 const headers=new Headers();if(options?.teamId)headers.set('X-Workspace-Team',options.teamId);
 const multipart=body instanceof FormData;if(body!==undefined&&!multipart)headers.set('Content-Type','application/json');
 const response=await (options?.unscoped?fetch:businessTeamFetch)('/api/workspace/'+action,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:multipart?body:JSON.stringify(body),cache:'no-store',signal:options?.signal});
 const result=await response.json().catch(()=>null) as {error?:string;ok?:boolean;request?:{id?:string}}|null;
 if(!response.ok)throw new RequestError(result?.error||'操作未完成，请重新读取后核对。',response.status);
 if(!result||body!==undefined&&(result.ok!==true||!result.request?.id))throw new RequestError('尚未收到完整保存确认，请保留输入并重试原操作。');
 return result as T;
}
