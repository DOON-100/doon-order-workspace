import {useCallback,useEffect,useRef,useState} from 'react';
import {Grid,Choice,Field,Input} from '../app/ui';
import {useBusinessTeamScope} from '../app/business-team-context';
import {Button} from '../components/ui/button';
import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from '../components/ui/dialog';

type Account={username:string};
type Event={id:string;createdAt:string;username:string;actor:string;source:string};
type LoginEvent=Event&{action:string;ip:string;reason:string};
type CliEvent=Event&{
 invocationId:string;accountId:string;actorId:string;command:string;method:string;path:string;
 operation:string;result:string;status:number;durationMs:number;version:string;phase:string;
};
type HistoryProps={accounts:Account[];onDenied:(message:string)=>void};
const reasons:Record<string,string>={invalid_credentials:'凭据无效、账号不可用或入口不匹配',invalid_input:'输入格式无效',rate_limited:'登录尝试次数过多'};
const operations:Record<string,string>={view:'查看',change:'修改',auth:'认证',download:'下载',preview:'预览'};
const results:Record<string,string>={success:'成功',failure:'失败',pending:'未完成'};
const sources:Record<string,string>={cli:'CLI 会话',legacy:'旧版会话',unauthenticated:'未认证'};
const phases:Record<string,string>={apply:'执行',preview:'预览'};
const beijing=(iso:string)=>new Date(iso).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const accountOptions=(accounts:Account[],label:string)=>[{value:'',label},...accounts.map(({username})=>({value:username,label:username}))];
const labels=(items:Record<string,string>,all:string)=>[{value:'',label:all},...Object.entries(items).map(([value,label])=>({value,label}))];

function useHistory<T extends Event>(kind:'history'|'cli-history',params:Record<string,string>,onDenied:HistoryProps['onDenied']){
 const query=new URLSearchParams({limit:'50'});
 for(const [key,value] of Object.entries(params))if(value)query.set(key,value);
 const path='/api/auth/'+kind+'?'+query,login=kind==='history';
 const [loaded,setLoaded]=useState('');
 const [events,setEvents]=useState<T[]>([]),[next,setNext]=useState<string|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState('');
 const active=useRef<AbortController|null>(null);
 const load=useCallback(async(before?:string)=>{
  active.current?.abort();
  const controller=new AbortController();
  active.current=controller;
  setLoading(true);setError('');
  if(!before){setEvents([]);setNext(null);}
  try{
   const response=await fetch(path+(before?'&before='+encodeURIComponent(before):''),{signal:controller.signal,cache:'no-store'});
   if(controller.signal.aborted)return;
   if(response.status===401||response.status===403){
    onDenied(response.status===401?'登录已失效，请重新登录。':'仅管理员可查看历史记录。');
    return;
   }
   if(!response.ok){
    setError(response.status===400?'筛选条件无效，请核对后重试。':response.status===404?'当前服务器未提供此历史记录接口。':'历史记录读取失败，请稍后重试。');
    return;
   }
   const data=await response.json() as {events:T[];nextBefore:string|null};
   if(controller.signal.aborted)return;
   if(!Array.isArray(data.events))throw new Error();
   setEvents(prior=>before?[...prior,...data.events]:data.events);
   setNext(data.nextBefore);setLoaded(path);
  }catch{
   if(!controller.signal.aborted)setError('历史记录读取失败，请稍后重试。');
  }finally{
   if(!controller.signal.aborted)setLoading(false);
  }
 },[path,onDenied]);
 useEffect(()=>{void load();return()=>active.current?.abort();},[load]);
 const visible=loaded===path?events:[];
 return {events:visible,loading,load,
  status:error?<p role="alert" className="error">{error}</p>:<p role="status" className="note">{loading?'正在读取历史记录…':visible.length?`已显示 ${visible.length} 条记录`:login?'当前范围暂无登录记录。':'当前范围暂无 CLI 操作记录。'}</p>,
  more:loaded===path&&next&&<Button variant="outline" disabled={loading} onClick={()=>load(next)}>{login?'加载更早登录记录':'加载更早 CLI 记录'}</Button>};
}

function LoginHistory({accounts,onDenied}:HistoryProps){
 const [username,setUsername]=useState('');
 const {events,loading,load,status,more}=useHistory<LoginEvent>('history',{username},onDenied);
 return <section className="panel section-pad" aria-label="账号登录历史">
  <h2 className="section-title">账号登录历史</h2>
  <p className="subtitle">记录功能上线后的登录成功、登录失败及主动退出。登录成功仍可能需要首次改密，未认证的尝试不代表账号本人操作。</p>
  <div className="toolbar">
   <Field label="筛选登录账号"><Choice label="筛选登录账号" value={username} onChange={setUsername} options={accountOptions(accounts,'全部账号（含未知账号尝试）')}/></Field>
   <Button variant="outline" disabled={loading} onClick={()=>load()}>刷新登录历史</Button>
  </div>
  {status}
  <Grid headers={['北京时间','登录账号','事件','身份','来源 IP','入口','失败说明']} rows={events.map(e=>[beijing(e.createdAt),e.username||'未提供有效账号',e.action,e.actor||'—',e.ip||'—',e.source,reasons[e.reason]||'—'])}/>
  {more}
  <p className="note mt-4">仅管理员可查看。不保存密码、Cookie 或会话令牌。浏览器关闭、会话到期和强制失效不等同于主动退出。</p>
 </section>;
}

function CliRecord({event:e,onTrace}:{event:CliEvent;onTrace:(id:string)=>void}){
 const command=e.command?'doon '+e.command:'未识别指令';
 const actor=e.username||'未确认账号';
 const outcome=(results[e.result]||'未知')+(e.status?' · HTTP '+e.status:'');
 const endpoint=e.method+' '+e.path.split(/[?#]/,1)[0];
 const details=[
  ['北京时间',beijing(e.createdAt)],['登录账号',actor],['账号 ID',e.accountId],['操作人',e.actor],['成员 ID',e.actorId],
  ['会话来源',sources[e.source]],['CLI 版本',e.version],['指令',command],['操作类别',operations[e.operation]],['阶段',phases[e.phase]],
  ['接口',endpoint],['请求结果',outcome],['耗时',e.status?e.durationMs+' 毫秒':''],['请求 ID',e.id],['调用 ID',e.invocationId]
 ];
 return <li className="grid gap-1 border-b py-3 text-sm sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-4">
  <div><time dateTime={e.createdAt} className="text-xs text-muted-foreground">{beijing(e.createdAt)}</time><div className="break-all">{actor}</div></div>
  <Dialog>
   <DialogTrigger asChild>
    <Button variant="link" className="h-auto min-w-0 justify-start whitespace-normal p-0 text-left">
     <span className="break-all">{command}</span><span className="shrink-0 text-xs">查看详情</span>
    </Button>
   </DialogTrigger>
   <DialogContent className="max-h-[85vh] overflow-y-auto" showCloseButton={false}>
    <DialogHeader><DialogTitle>CLI 操作详情</DialogTitle>
     <DialogDescription>指令名由客户端声明。请结合服务器记录的身份、接口与请求结果核对。请求成功不保证业务数据发生变更。</DialogDescription>
    </DialogHeader>
    <dl className="space-y-2 text-sm">{details.map(([key,value])=><div key={key} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
     <dt className="text-muted-foreground">{key}</dt><dd className="break-all">{value||'—'}</dd>
    </div>)}</dl>
    <DialogFooter>
     <DialogClose asChild><Button variant="outline">关闭</Button></DialogClose>
     {e.invocationId&&<DialogClose asChild><Button onClick={()=>onTrace(e.invocationId)}>查看同次调用</Button></DialogClose>}
    </DialogFooter>
   </DialogContent>
  </Dialog>
  <span className={e.result==='failure'?'text-destructive':'text-muted-foreground'}>{operations[e.operation]||'未知'} · {outcome}</span>
 </li>;
}

const emptyFilters={username:'',operation:'',result:'',command:'',trace:''};
function CliHistory({accounts,onDenied}:HistoryProps){
 const [filters,setFilters]=useState(emptyFilters),[applied,setApplied]=useState(emptyFilters),[invalid,setInvalid]=useState('');
 const {events,loading,load,status,more}=useHistory<CliEvent>('cli-history',applied,onDenied);
 const update=(key:keyof typeof filters)=>(value:string)=>{setInvalid('');setFilters({...filters,[key]:value});};
 const search=(values:typeof filters)=>{
  const command=values.command.trim().replace(/^doon\s+/,'').replace(/\s+/g,' '),trace=values.trace.trim();
  if(command&&(command.length>80||!/^[a-z0-9][a-z0-9-]*(?: [a-z0-9][a-z0-9-]*)*$/.test(command)))return setInvalid('只填写指令名称或前缀，最多 80 个字符，不含参数。');
  if(trace&&!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(trace))return setInvalid('请填写完整的请求 ID 或调用 ID。');
  const selected={...values,command,trace:trace.toLowerCase()};
  setInvalid('');setFilters(selected);setApplied(selected);
  if((Object.keys(selected) as (keyof typeof filters)[]).every(key=>selected[key]===applied[key]))void load();
 };
 return <div className="space-y-3">
  <p className="subtitle">每条记录对应一次服务器请求。用调用 ID 串联同一指令的多次请求。指令名由客户端声明，修改结果请结合业务记录核对。</p>
  <form className="grid gap-3 sm:grid-cols-3" onSubmit={e=>{e.preventDefault();search(filters);}}>
   <Field label="登录账号"><Choice label="筛选 CLI 账号" options={accountOptions(accounts,'全部账号')} value={filters.username} onChange={update('username')}/></Field>
   <Field label="操作类别"><Choice label="操作类别" options={labels(operations,'全部类别')} value={filters.operation} onChange={update('operation')}/></Field>
   <Field label="请求结果"><Choice label="请求结果" options={labels(results,'全部结果')} value={filters.result} onChange={update('result')}/></Field>
   <Field label="指令前缀"><Input aria-label="指令前缀" autoComplete="off" value={filters.command} onChange={e=>update('command')(e.target.value)} placeholder="仅指令名，不含参数"/></Field>
   <div className="sm:col-span-2"><Field label="追踪号"><Input aria-label="追踪号" autoComplete="off" value={filters.trace} onChange={e=>update('trace')(e.target.value)} placeholder="完整请求 ID 或调用 ID"/></Field></div>
   <div className="flex gap-2 sm:col-span-3">
    <Button type="submit" disabled={loading&&filters===applied}>{filters===applied?'刷新记录':'查询记录'}</Button>
    <Button type="button" variant="outline" onClick={()=>search(emptyFilters)}>重置筛选</Button>
   </div>
  </form>
  {invalid&&<p role="alert" className="error">{invalid}</p>}
  {filters===applied?<>{status}
   {events.length>0&&<ul className="max-h-[60vh] overflow-y-auto" aria-label="CLI 请求列表">{events.map(event=><CliRecord key={event.id} event={event} onTrace={trace=>search({...emptyFilters,trace})}/>)}</ul>}
   {more}
  </>:<p className="note">点击查询记录应用筛选。</p>}
 </div>;
}

function History({accounts}:{accounts:Account[]}){
 const [open,setOpen]=useState(false),[denied,setDenied]=useState('');
 if(denied)return <p role="alert" className="error">{denied}</p>;
 return <>
  <section className="panel section-pad" aria-label="CLI 操作记录">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="section-title">CLI 操作记录</h2>
    <Button variant="outline" aria-expanded={open} aria-controls="cli-history" onClick={()=>setOpen(!open)}>{open?'收起记录':'查看 CLI 操作记录'}</Button>
   </div>
   <div id="cli-history">{open&&<CliHistory accounts={accounts} onDenied={setDenied}/>}</div>
  </section>
  <LoginHistory accounts={accounts} onDenied={setDenied}/>
 </>;
}

export function AuthHistoryPanel({accounts}:{accounts:Account[]}){
 const scope=useBusinessTeamScope();
 return <History key={scope?.teamId} accounts={accounts}/>;
}
