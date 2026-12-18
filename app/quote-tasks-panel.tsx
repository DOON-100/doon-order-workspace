'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {ArrowRight,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {clientId} from '@/lib/client-id';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import type {QuoteRequestTask} from '@/lib/quote-requests';
import type {Data} from './workspace';
import type {Line,Quote} from './ie-quote-panel';
import {ExcelTable} from './excel-table';
import {ieQuoteDisplayStatus,isIeOfflineConfirmed} from './ie-quote-confirmation';
import {overdue,quoteLabels,request,Status,type RequestRow,type Result} from './quote-request-shared';
import {request as workspaceRequest} from './workspace-request';
import './styles/ie-quotes.css';
import './styles/quote-requests.css';

type IeTaskQuote=Pick<Quote,'id'|'version'|'revision'|'status'|'customerAccountId'|'customerCode'|'customerName'|'quoteNo'|'canReview'|'canEdit'|'offlineConfirmation'>&{lines:Pick<Line,'model'>[]};
export function IeQuoteTasksPanel({data,onNavigate}:{data:Data;onNavigate?:WorkspaceNavigate}){
 const skipForSystemAdmin=(data.me.username||'').trim().toLowerCase()==='it_admin';
 const [quotes,setQuotes]=useState<IeTaskQuote[]>([]),[available,setAvailable]=useState(false),[failed,setFailed]=useState(false),headingId=useId();
 useEffect(()=>{
  setQuotes([]);setAvailable(false);setFailed(false);
  if(skipForSystemAdmin)return;
  const controller=new AbortController();
  workspaceRequest('ie-quotes?scope=tasks',undefined,{signal:controller.signal}).then((result:{canUse:boolean;quotes:IeTaskQuote[]})=>{
   if(controller.signal.aborted||!result.canUse)return;
   setAvailable(true);
   // 旧服务会忽略 scope 并返回完整清单。
   setQuotes(result.quotes.filter(q=>!isIeOfflineConfirmed(q)&&(q.canReview||q.canEdit&&q.status!=='released')));
  }).catch(cause=>{
   if(!controller.signal.aborted)setFailed(!(cause instanceof Error&&'status' in cause&&(cause.status===401||cause.status===403)));
  });
  return ()=>controller.abort();
 },[data.me.id,data.revision,skipForSystemAdmin]);
 if(skipForSystemAdmin||(!failed&&(!available||!quotes.length)))return null;
 return <section className="ieq-tasks" aria-labelledby={headingId}><div className="ieq-section-title"><h2 id={headingId}>IE 工程报价待办</h2>{available&&onNavigate&&<Button size="sm" variant="outline" onClick={()=>onNavigate('ie-quotes')}>进入报价工作空间 <ArrowRight size={14}/></Button>}</div>{failed?<p>IE 报价待办暂未读取成功，请进入工作空间重新核对。</p>:<div className="ieq-task-grid">{quotes.map(q=><button key={q.id} disabled={!onNavigate} onClick={()=>onNavigate?.('ie-quotes',{recordId:q.id,customerId:q.customerAccountId})}><span className={'ieq-pill '+(q.canReview?'warning':'neutral')}>{q.canReview?'待我复核':ieQuoteDisplayStatus(q)}</span><strong>{q.quoteNo||'未设单号'}</strong><span>{q.customerCode||q.customerName||'客户待确认'} · {q.lines.map(l=>l.model||'款号待确认').join(' / ')}</span><small>修订 {q.revision||1} · v{q.version}</small></button>)}</div>}</section>;
}

export function QuoteRequestTasksPanel({data,onNavigate}:{data:Data;onNavigate?:WorkspaceNavigate}){
 const cache=useQueryClient(),[busy,setBusy]=useState(''),[error,setError]=useState(''),pending=useRef(false),tokens=useRef(new Map<string,string>());
 const query=useQuery<{requests:(QuoteRequestTask|RequestRow)[]}>({queryKey:['quote-request-tasks',data.me.id,data.revision],queryFn:({signal})=>request('quote-request-data?mine=1&summary=1',undefined,{unscoped:true,signal}),retry:false});
 const rows=query.isError?[]:query.data?.requests||[];
 async function start(row:Pick<RequestRow,'id'|'version'|'customerAccountId'>){if(pending.current)return;pending.current=true;setBusy(row.id);setError('');try{const key=row.id+':'+row.version;let token=tokens.current.get(key);if(!token){token=clientId();tokens.current.set(key,token);}const result=await request<Result>('quote-request-start',{id:row.id,version:row.version,token},{unscoped:true});void cache.invalidateQueries({queryKey:['quote-request-tasks']});void cache.invalidateQueries({queryKey:['quote-requests']});void cache.invalidateQueries({queryKey:['ie-quotes']});onNavigate?.('ie-quotes',{recordId:result.ieQuoteId||result.request.ieQuoteId,customerId:row.customerAccountId});}catch(problem){setError(problem instanceof Error?problem.message:'开始报价失败，请重新核对。');}finally{pending.current=false;setBusy('');}}
 if(!query.isError&&!rows.length)return null;
 return <section className="quote-request-workspace qr-tasks" aria-label="报价需求待办"><div className="qr-block-heading"><div><span className="qr-eyebrow">业务 → IE 工程</span><h2>报价需求待办 <span>{rows.length}</span></h2><p>查看客户原文、款式明细和附件，再开始工程报价。此处展示本人跨工作组的需求。</p></div><Button variant="outline" disabled={!!busy||query.isFetching} onClick={()=>void query.refetch()}><RefreshCw size={15}/>刷新</Button></div>{error&&<div className="qr-error" role="alert">{error}</div>}{query.isError&&<div className="qr-error" role="alert">报价需求待办读取失败，请重新读取。</div>}<div className="qr-table-scroll"><ExcelTable className="qr-request-list"><thead><tr><th>需求 / 客户</th><th>发起人</th><th>报价截止日</th><th>资料</th><th>状态</th><th data-excel-no-filter>处理</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.title}</strong><small>{row.requestNo} · {row.customerCode} {row.customerName}</small></td><td>{row.requestedBy}</td><td className={overdue(row)?'qr-overdue':''}>{row.dueDate||'未指定'}{overdue(row)&&<small>已逾期</small>}</td><td>{'lines' in row?row.lines.length:row.lineCount} 行 · {'attachments' in row?row.attachments.length:row.attachmentCount} 个附件</td><td><Status record={row}/>{row.quoteStatus&&<small>{quoteLabels[row.quoteStatus]}</small>}</td><td><div className="qr-actions"><Button variant="outline" size="sm" disabled={!!busy} onClick={()=>onNavigate?.('process-workspace',{tab:'rfq',recordId:row.id,customerId:row.customerAccountId})}>查看需求</Button>{row.canStart?<Button size="sm" disabled={!!busy} onClick={()=>void start(row)}>{busy===row.id?'创建中…':'开始报价'}</Button>:row.canOpenQuote&&<Button size="sm" disabled={!!busy} onClick={()=>onNavigate?.('ie-quotes',{recordId:row.ieQuoteId,customerId:row.customerAccountId})}>继续报价</Button>}</div></td></tr>)}</tbody></ExcelTable></div></section>;
}
