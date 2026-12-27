'use client';

import {lazy,Suspense,useCallback,useEffect,useRef,useState} from 'react';
import {ClipboardList,FileCheck2,KeyRound,LayoutDashboard,LockKeyhole,LogOut,RefreshCw,UserRound} from 'lucide-react';
import {CompanyLogo} from '@/components/company-logo';
import {Button} from '@/components/ui/button';
import type {SrmData,SrmInvitation} from '@/lib/srm-contract';
import type {SessionUser} from '../standalone/session-start';
import {Empty,request} from './ui';
import {setBusinessTeamScope} from './business-team-client';
import {workspaceReadQueue} from './workspace-read-queue';
import {SrmDashboard,SrmList,type SrmFilter} from './srm-overview';
import './styles/srm-workspace.css';

const SrmQuote=lazy(()=>import('./srm-quote'));
const links=[
  {key:'dashboard',label:'报价看板',icon:LayoutDashboard},
  {key:'list',label:'全部询价单',icon:ClipboardList},
  {key:'receipts',label:'已交报价回执',icon:FileCheck2},
  {key:'account',label:'账号与授权范围',icon:UserRound},
] as const;
type Page=typeof links[number]['key'];
type Props={user:SessionUser;onLogout:()=>void;onChangePassword:()=>void};

export default function SrmWorkspace({user,onLogout,onChangePassword}:Props){
  const [data,setData]=useState<SrmData|null>(null);
  const [page,setPage]=useState<Page>('dashboard');
  const [filter,setFilter]=useState<SrmFilter>('all');
  const [activeId,setActiveId]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  const [now,setNow]=useState(()=>Date.now());
  const read=useRef<AbortController|null>(null);
  const savingRef=useRef(false);

  const reload=useCallback(async()=>{
    if(savingRef.current)return;
    read.current?.abort();
    const current=new AbortController();
    read.current=current;
    setLoading(true);
    try{
      const value:SrmData=await request('srm-data',undefined,{signal:current.signal});
      if(current.signal.aborted)return;
      if(value.userId!==user.identity.id){
        setData(null);
        setError('登录账号已变化，请重新加载页面。');
        return;
      }
      setError('');
      setNow(Date.now());
      setData(value);
    }catch(e){
      if(current.signal.aborted)return;
      const cause=e as Error&{status?:number};
      if(cause.status===401||cause.status===403)setData(null);
      setError(cause.message);
    }finally{
      if(!current.signal.aborted)setLoading(false);
    }
  },[user.identity.id]);

  useEffect(()=>{
    setBusinessTeamScope('');
    workspaceReadQueue.setScope('srm:'+user.identity.id);
    workspaceReadQueue.setPage('srm');
    void reload();
    const visible=()=>{if(!document.hidden)void reload();};
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      read.current?.abort();
      workspaceReadQueue.clear();
      document.removeEventListener('visibilitychange',visible);
    };
  },[reload,user.identity.id]);
  useEffect(()=>{
    if(!data||saving||error)return;
    const next=data.invitations.reduce((time,item)=>item.status==='pending'||item.status==='draft'?
      Math.min(time,Date.parse(item.deadline)):time,Infinity);
    if(!Number.isFinite(next))return;
    const delay=next-Date.now();
    if(delay<0||delay>2_147_483_000)return;
    const timer=window.setTimeout(()=>{if(!document.hidden)void reload();},delay+250);
    return ()=>window.clearTimeout(timer);
  },[data,saving,error,reload]);
  useEffect(()=>{
    if(!dirty&&!saving)return;
    const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',prevent);
    return ()=>window.removeEventListener('beforeunload',prevent);
  },[dirty,saving]);

  const active=data?.canQuote?data.invitations.find(item=>item.id===activeId):undefined;
  const verified=error?null:data;
  const items=verified?.canQuote?verified.invitations:[];
  const access=!!verified?.canQuote;
  const company=verified?.company||(verified?'企业资料待授权':'');
  const name=user.identity.name||user.username;
  const counts={
    dashboard:items.filter(item=>item.status==='pending'||item.status==='draft').length,
    list:items.length,receipts:items.filter(item=>item.receipt).length,account:undefined
  };
  useEffect(()=>{
    if(activeId&&!active){setActiveId('');setDirty(false);}
  },[activeId,active]);
  function leave(){
    if(savingRef.current)return false;
    if(dirty&&!window.confirm('报价尚未保存，确定放弃本次修改并离开吗？'))return false;
    setDirty(false);
    setActiveId('');
    window.scrollTo(0,0);
    return true;
  }
  function navigate(next:Page,status:SrmFilter='all'){
    if(!leave())return;
    setPage(next);
    setFilter(status);
  }
  function open(item:SrmInvitation){
    setActiveId(item.id);
    window.scrollTo(0,0);
  }
  function writing(value:boolean){
    savingRef.current=value;
    setSaving(value);
    if(value){read.current?.abort();setLoading(false);}
  }
  function saved(value:SrmInvitation){
    setData(old=>old&&({...old,invitations:old.invitations.map(item=>item.id===value.id?value:item)}));
    setDirty(false);
    setError('');
  }
  const topTitle=active&&verified?(active.receipt?'报价回执':'配件询价单'):links.find(l=>l.key===page)?.label;
  const changePassword=()=>{if(leave())onChangePassword();};
  return <div className="srm-shell">
    <aside className="srm-rail" aria-label="供应商协作导航">
      <div className="srm-brand">
        <div className="brand-logo"><CompanyLogo/></div>
        <span>SRM 供应商协作端</span>
      </div>
      <p className="srm-nav-label">询价与报价</p>
      <nav>{links.map(({key,label,icon:Icon})=><button key={key} type="button" onClick={()=>navigate(key)}
        aria-current={(active?(active.receipt?'receipts':'list'):page)===key?'page':undefined}
        disabled={saving||(!access&&(key==='list'||key==='receipts'))}>
        <Icon size={16}/><span>{label}</span>
        {access&&counts[key]!==undefined&&<b>{counts[key]}</b>}
      </button>)}</nav>
      <div className="srm-boundary">
        <strong><LockKeyhole size={14}/>企业数据隔离</strong>
        仅展示本企业获邀的物料和授权图纸，其他企业报价和度昂内部成本均不可见。
      </div>
      <div className="srm-identity">
        <span>{Array.from(name)[0]}</span><div><b>{name}</b><small>{company}</small></div>
      </div>
    </aside>
    <div className="srm-main">
      <header className="srm-topbar">
        <div><span>度昂协作中台</span><b>{topTitle}</b></div>
        <div className="srm-actions">
          {verified&&<span className="srm-access" data-active={access}>{access?'报价权限有效 · 仅本企业可见':'待授权'}</span>}
          <Button size="icon-sm" variant="ghost" aria-label="刷新询价" title="刷新询价" disabled={loading||saving} onClick={()=>void reload()}>
            <RefreshCw className={loading?'animate-spin':''}/>
          </Button>
          <Button size="sm" variant="outline" disabled={saving} onClick={()=>{if(leave())onLogout();}}><LogOut/>退出登录</Button>
        </div>
      </header>
      <main className="srm-content">
        {error&&<div role="alert" className="srm-alert">
          {error}<Button size="sm" variant="outline" disabled={loading} onClick={()=>void reload()}>重新加载</Button>
        </div>}
        {!data&&loading&&<p role="status">正在加载 SRM 工作台…</p>}
        {active?<Suspense fallback={<p role="status">正在打开询价单…</p>}>
          <SrmQuote key={active.id} invitation={active} company={company} userId={user.identity.id} onDirty={setDirty} onBack={leave} onSaved={saved}
            onBusy={writing} onRefresh={reload} blocked={!verified}/>
        </Suspense>:verified&&(page==='account'?<Account company={company} name={name} username={user.username} access={access} onChange={changePassword}/>:
          !access?<section className="srm-panel">
            <Empty title="待授权" detail="请联系度昂管理员核对所属企业和报价权限。授权后，刷新即可查看本企业的询价单。">
              <Button size="sm" variant="outline" onClick={()=>navigate('account')}>查看账号与授权范围</Button>
            </Empty>
          </section>:
          page==='dashboard'?<SrmDashboard name={name} userId={user.identity.id} company={company} items={items} now={now}
            onOpen={open} onList={status=>navigate('list',status)}/>:
          <SrmList key={page+filter} items={items} receipts={page==='receipts'} initialFilter={filter} onOpen={open}/>)}
      </main>
    </div>
  </div>;
}

function Account({name,username,company,access,onChange}:{
  name:string;username:string;company:string;access:boolean;onChange:()=>void;
}){
  return <>
    <div className="srm-heading">
      <div><p className="srm-eyebrow">ACCOUNT &amp; ACCESS</p><h1>账号与授权范围</h1>
        <p>当前登录身份由度昂中台统一管理。</p></div>
      <Button variant="outline" onClick={onChange}><KeyRound/>修改密码</Button>
    </div>
    <div className="srm-account-grid">
      <section className="srm-panel"><h2>当前登录身份</h2>
        <dl>{[['姓名',name],['登录账号',username],['人员类型','外部人员'],['所属企业',company]].map(([label,value])=>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </section>
      <section className="srm-panel"><h2>本账号的可见范围</h2>
        <dl><div><dt>报价权限</dt><dd>{access?'可查看获邀询价、预览授权图纸、保存草稿、提交报价和查询本企业回执。':'待授权，请联系度昂管理员。'}</dd></div>
          <div><dt>访问限制</dt><dd>不开放内部工作台、完整 BOM、客户资料、内部成本以及其他企业的询价或报价。</dd></div></dl>
      </section>
    </div>
  </>;
}
