import {lazy,Suspense,useState,useEffect,useLayoutEffect,type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ArrowRight,Eye,EyeOff,Loader2,Lock,ShieldCheck,User} from 'lucide-react';
import {Input,Field} from '../app/ui';
import {openNativeWorkspace,readSession,type InitialSession,type Opening,type ReviewMode,type SessionUser} from './session-start';
import {workspacePanel} from '../app/workspace-routes';
const Accounts=workspacePanel(()=>import('./account-panels').then(m=>m.Accounts),'settings');
const Maintenance=workspacePanel(()=>import('./account-panels').then(m=>m.Maintenance),'maintenance');
const SrmWorkspace=lazy(()=>import('../app/srm-workspace'));
import {Button} from '@/components/ui/button';
import {CompanyLogo} from '@/components/company-logo';
import {AppFeedbackRoot} from '../app/ui-feedback';
import {LoginParticles} from './login-particles';
import '../app/globals.css';
import './style.css';
import '../app/styles/core-modules-obsidian.css';
import '../app/styles/excel-table.css';
import {auth} from './auth-client';
function ReviewFrame({mode,children}:{mode:ReviewMode|null;children:ReactNode}){
 if(mode?.syntheticOnly&&!mode.readOnly)return <div className="lan-synthetic-shell"><aside role="status" aria-label="模拟测试提示" style={{position:'fixed',top:0,left:0,right:0,zIndex:10001,padding:'12px 20px',background:'#7c2d12',color:'#fff7ed',fontSize:14}}>云端模拟测试 · 使用独立快照副本，修改不会同步到正式系统。</aside><style>{`.lan-synthetic-shell{--workspace-banner-height:48px;padding-top:var(--workspace-banner-height)}.rail{top:var(--workspace-banner-height)!important;height:calc(100vh - var(--workspace-banner-height))!important}@media(max-width:480px){.lan-synthetic-shell{--workspace-banner-height:70px}}`}</style>{children}</div>;
 if(!mode?.readOnly)return <>{children}</>;
 const at=mode.asOf&&!Number.isNaN(Date.parse(mode.asOf))?new Date(mode.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未提供';
 return <div className="lan-review-shell"><style>{`.lan-review-shell{--review-height:72px;padding-top:var(--review-height)}.lan-review-banner{position:fixed;inset:0 0 auto;z-index:10000;min-height:var(--review-height);display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 24px;background:#7c2d12;color:#fff7ed;border-bottom:3px solid #fb923c;box-shadow:0 2px 9px #43140740;font-size:14px;line-height:1.5}.lan-review-banner strong{font-size:17px;display:block}.lan-review-banner small{display:block;color:#ffedd5}.lan-review-shell .rail{top:var(--review-height);height:calc(100vh - var(--review-height))}@media(max-width:640px){.lan-review-shell{--review-height:116px}.lan-review-banner{padding:12px 16px;display:block}.lan-review-banner>span{display:block;margin-top:4px;font-size:12px}}`}</style><aside className="lan-review-banner" role="status" aria-label="验收副本只读提示"><div><strong>验收副本 · 只读</strong><small>不与正式系统同步；修改、保存、导入和审批不会生效。</small></div><span>数据截至：{at}（北京时间）</span></aside>{children}</div>;
}
function Loading({failed}:{failed:boolean}){
 const [particles,setParticles]=useState(false);
 useEffect(()=>{const timer=window.setTimeout(()=>setParticles(true),180);return()=>window.clearTimeout(timer);},[]);
 if(!particles&&!failed)return <div role="status" aria-label="正在载入" className="workspace-loading-state"><div className="workspace-spinner"/></div>;
 return <main className="lan-login"><div className="lan-login-bg" aria-hidden="true"/>{particles&&<LoginParticles/>}<div className="lan-login-card lan-login-loading"><div className="lan-login-logo"><CompanyLogo/></div>{failed?<div role="alert">工作台加载失败，请检查网络后重试。<Button onClick={()=>location.reload()}>重新加载</Button></div>:<div className="lan-login-spinner"><Loader2 className="size-4 animate-spin" aria-hidden="true"/><span>正在载入度昂业务中台…</span></div>}</div></main>;
}
type Startup={user:SessionUser|null;mode:ReviewMode|null;opening:Opening;workspace?:typeof import('../app/workspace').default;error?:string};
function App({initial}:{initial:Startup}){
 const [user,setUser]=useState<SessionUser|null>(initial.user),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[nextPassword,setNextPassword]=useState(''),[confirm,setConfirm]=useState(''),[showPassword,setShowPassword]=useState(false),[editing,setEditing]=useState(false),[error,setError]=useState(initial.error||'');
 const [pending,setPending]=useState<'submit'|'logout'|null>(null);
 const busy=pending!==null;
 const [review,setReview]=useState<ReviewMode|null>(initial.mode);
 const [start,setStart]=useState<NonNullable<Opening>['start']>(initial.opening?.start);
 useEffect(()=>()=>start?.clear(),[start]);
 const [Workspace,setWorkspace]=useState(()=>initial.workspace);
 const [loadFailed,setLoadFailed]=useState(!!initial.opening&&!initial.workspace);
 const initialView=location.pathname.slice(1)||'workbench';
 const enter=(current:SessionUser|null)=>{
  if(!current||current.identity.id!==user?.identity.id||current.personnelType!==user?.personnelType){
   setEditing(false);setError('');setPassword('');setNextPassword('');setConfirm('');setShowPassword(false);
   setWorkspace(undefined);
  }
  const opening=openNativeWorkspace(current);
  setUser(current);setStart(opening?.start);
  if(!opening)return;
  setLoadFailed(false);
  void opening.load.then(module=>setWorkspace(()=>module.default)).catch(()=>setLoadFailed(true));
 };
 const refresh=async()=>{const {user,mode}=await readSession();setReview(mode);enter(user);};
 useLayoutEffect(()=>{
  if(!user)return;
  let active=true;
  const check=()=>readSession().then(({user:latest,mode})=>{
   if(!active)return;
   setReview(mode);
   if(!latest)enter(null);
   else if(latest.identity.id!==user.identity.id||latest.personnelType!==user.personnelType||
     latest.mustChange!==user.mustChange||latest.role!==user.role)location.replace('/');
  }).catch(()=>{});
  const timer=setInterval(check,60000);
  window.addEventListener('focus',check);
  return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',check);};
 },[user]);
 useLayoutEffect(()=>{
  if(user?.personnelType==='external'&&!user.mustChange){
   if(location.pathname!=='/srm'||location.search||location.hash)history.replaceState({},'','/srm');
  }else if(location.pathname==='/srm'||location.pathname==='/supplier-portal'){
   history.replaceState({},'',user&&!user.mustChange?'/personal-tasks':'/login');
  }
 },[user]);
 const logout=async()=>{
  if(busy)return;
  setPending('logout');setError('');
  try{await auth('logout',{});history.replaceState({},'','/login');enter(null);setUsername('');}
  catch{
   if(user?.mustChange&&!review?.readOnly)setError('退出失败，请检查网络后重试。');
   else location.reload();
  }finally{setPending(null);}
 };
 const frame=(children:ReactNode)=><ReviewFrame mode={review}>{children}</ReviewFrame>;
 const loadingView=<Loading failed={loadFailed}/>;
 if(review?.readOnly&&user?.mustChange)return frame(<main className="lan-login"><div className="lan-login-bg" aria-hidden="true"/><LoginParticles/><div className="lan-login-shell"><div className="lan-login-card"><div className="lan-login-logo"><CompanyLogo/></div><div className="lan-login-head"><h1>验收副本只读</h1><p>此账号仍需修改初始密码。副本保留原账号状态，不能在这里修改或重置密码，请切换已完成密码设置的现有账号。</p></div><Button className="lan-login-submit w-full" onClick={logout}>退出登录</Button></div></div></main>);
 if(!user||user.mustChange||editing){
  const changing=user!==null;
  return frame(<main className="lan-login"><div className="lan-login-bg" aria-hidden="true"/><LoginParticles/><header className="lan-login-topbar"><span className="lan-login-pill"><i/>公司内网协作工作台</span><span className="lan-login-env-tag">DOON Order Workspace</span></header><div className="lan-login-shell"><section className="lan-login-card"><div className="lan-login-logo"><CompanyLogo/></div>
   <div className="lan-login-head">
    <h1>{changing?'设置个人密码':'度昂业务中台'}</h1>
    {user?.mustChange?<><p>当前账号 <strong className="break-all">{user.username}</strong></p><p>首次登录请修改初始密码，设置完成后自动进入工作台。</p></>
     :changing&&<p>正在为账号 {user.username} 更新登录密码。</p>}
   </div>
   <form className="lan-login-form" onSubmit={async e=>{
    e.preventDefault();
    if(busy)return;
    setPending('submit');setError('');
    try{
     if(changing){
      if(nextPassword!==confirm)throw new Error('两次新密码不一致。');
      await auth('password',{currentPassword:password,password:nextPassword});
      setEditing(false);await refresh();
     }else{
      const signed=(await auth('login',{username,password})).user;
      if(signed.personnelType==='internal'&&!['/personal-tasks','/ie-quotes'].includes(location.pathname))history.replaceState({},'','/personal-tasks');
      enter(signed);
     }
     setPassword('');setNextPassword('');setConfirm('');setShowPassword(false);
    }catch(e){setError((e as Error).message);}
    finally{setPending(null);}
   }}>
    {error&&<div className="error lan-login-error" role="alert">{error}</div>}
    {!changing&&<Field label="登录账号"><div className="lan-input-wrap"><User className="lan-input-icon" aria-hidden="true"/><Input aria-label="登录账号" required autoComplete="username" placeholder="请输入员工账号" value={username} onChange={e=>setUsername(e.target.value)}/></div></Field>}
    <Field label={changing?'当前 / 初始密码':'密码'}><div className="lan-input-wrap"><Lock className="lan-input-icon" aria-hidden="true"/><Input type={showPassword?'text':'password'} aria-label={changing?'当前密码':'登录密码'} required maxLength={128} autoComplete="current-password" placeholder="请输入密码" value={password} onChange={e=>setPassword(e.target.value)}/><button type="button" className="lan-input-toggle" aria-label={showPassword?'隐藏密码':'显示密码'} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button></div></Field>
    {changing&&<><Field label="新密码（至少12位）"><div className="lan-input-wrap"><Lock className="lan-input-icon" aria-hidden="true"/><Input type={showPassword?'text':'password'} aria-label="新密码" required minLength={12} maxLength={128} autoComplete="new-password" placeholder="至少 12 位字符" value={nextPassword} onChange={e=>setNextPassword(e.target.value)}/></div></Field><Field label="确认新密码"><div className="lan-input-wrap"><ShieldCheck className="lan-input-icon" aria-hidden="true"/><Input type={showPassword?'text':'password'} aria-label="确认新密码" required minLength={12} maxLength={128} autoComplete="new-password" placeholder="再次输入新密码" value={confirm} onChange={e=>setConfirm(e.target.value)}/></div></Field></>}
    <Button type="submit" className="lan-login-submit w-full" disabled={busy}>{pending==='submit'?<><Loader2 className="size-4 animate-spin"/>正在处理…</>:<>{changing?'保存密码并进入':'登录'}<ArrowRight className="size-4"/></>}</Button>
    {user?.mustChange&&<Button type="button" variant="outline" className="w-full" disabled={busy} onClick={logout}>{pending==='logout'?'正在退出…':'退出并切换账号'}</Button>}
    {editing&&user&&!user.mustChange&&<Button type="button" variant="outline" className="w-full" onClick={()=>{setEditing(false);setPassword('');setError('');setShowPassword(false);}}>取消</Button>}
   </form>
   <div className="lan-login-footer"><span>忘记密码或需开通权限，请联系公司管理员</span></div></section><div className="lan-login-features"><span>订单总表</span><i>·</i><span>部门协同</span><i>·</i><span>异常看板</span><i>·</i><span>原件留痕</span></div></div></main>);
 }
 if(user.personnelType==='external')return frame(<Suspense fallback={loadingView}>
  <SrmWorkspace key={user.identity.id} user={user} onLogout={logout} onChangePassword={()=>{setEditing(true);setError('');}}/>
 </Suspense>);
 if(!Workspace)return frame(loadingView);
 return frame(<Suspense fallback={loadingView}><Workspace start={start} identity={{...user.identity,role:user.role,personnelType:user.personnelType}} signInUrl="/login" initialView={initialView==='login'?'workbench':initialView} AccountPanel={Accounts} MaintenancePanel={Maintenance} accountControls={<div className="lan-account-actions"><span>{user.username}</span>{!review?.readOnly&&<Button variant="ghost" size="sm" onClick={()=>{setEditing(true);setError('');}}>修改密码</Button>}<Button variant="ghost" size="sm" onClick={logout}>退出登录</Button></div>}/></Suspense>);
}
export async function mount(session:InitialSession){
 let initial:Startup;
 try{
  initial=await session;
  if(initial.opening)initial.workspace=await initial.opening.load.then(module=>module.default,()=>undefined);
 }catch(error){
  initial={user:null,mode:null,opening:undefined,error:(error as Error).message};
 }
 const root=createRoot(document.getElementById('root')!);
 flushSync(()=>root.render(<><App initial={initial}/><AppFeedbackRoot/></>));
}
