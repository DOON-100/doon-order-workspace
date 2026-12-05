'use client';
import {ExcelTable} from './excel-table';
import {clientId} from '@/lib/client-id';
import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Plus,ShieldCheck,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input,request} from './ui';
import type {Data} from './workspace';
import {paymentTermTriggers,paymentTermTriggerLabels,type PaymentTerm,type PaymentTermContent,type PaymentTermStage,type PaymentTermsFeed} from '@/lib/payment-terms';

const categories=[['bulk','大货'],['sample','样办费'],['mold','模具费']] as const;
const stage=(n:number):PaymentTermStage=>({id:'stage-'+n,label:'第'+n+'期',percent:n===1?100:0,trigger:'issue',days:0});
const blank=():PaymentTermContent=>({name:'',bulk:[stage(1)],sample:[stage(1)],mold:[stage(1)],note:''});
const statusMeta={
 draft:{label:'待授权草稿',cls:'is-warn'},
 active:{label:'已授权启用',cls:'is-safe'},
 disabled:{label:'已停用',cls:'is-gray'},
} as const;
type Editor={id?:string;version:number;sourceId?:string;sourceVersion?:number;content:PaymentTermContent};

export function PaymentTermsPanel({data,onDirtyChange}:{data:Data;onDirtyChange?:(dirty:boolean)=>void}){
 const cache=useQueryClient(),feed=useQuery<PaymentTermsFeed>({queryKey:['payment-terms',data.me.id,data.revision],queryFn:({signal})=>request('payment-terms-data',undefined,{signal}),retry:false});
 const [edit,setEdit]=useState<Editor|null>(null),[decision,setDecision]=useState<{action:'authorize'|'disable';term:PaymentTerm}|null>(null),[reason,setReason]=useState(''),[authority,setAuthority]=useState<string[]|null>(null),[authorityVersion,setAuthorityVersion]=useState(0),[working,setWorking]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const inflight=useRef(false),retry=useRef<{key:string;token:string}|null>(null),can=feed.data?.capabilities;
 useEffect(()=>{onDirtyChange?.(!!edit||!!decision||authority!==null||working);},[edit,decision,authority,working,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);

 async function perform(action:string,body:Record<string,unknown>){
  if(inflight.current)return;inflight.current=true;setWorking(true);setError('');setNotice('');
  const key=JSON.stringify({action,body});if(retry.current?.key!==key)retry.current={key,token:clientId()};
  try{
   await request('payment-terms-'+action,{...body,token:retry.current.token});
   retry.current=null;setEdit(null);setDecision(null);setAuthority(null);setReason('');
   await cache.invalidateQueries({queryKey:['payment-terms']});
   await cache.invalidateQueries({queryKey:['workspace']});
   setNotice('已保存到公司共享工作空间，历史单据的条件快照保持原样。');
  }catch(e){setError((e as Error).message);await feed.refetch();}finally{inflight.current=false;setWorking(false);}
 }

 function begin(t?:PaymentTerm,revision=false){
  setError('');setNotice('');
  setEdit(t?{...(revision?{sourceId:t.id,sourceVersion:t.version,version:0}:{id:t.id,version:t.version}),content:structuredClone({name:t.name,bulk:t.bulk,sample:t.sample,mold:t.mold,note:t.note})}:{version:0,content:blank()});
 }
 function update(category:typeof categories[number][0],index:number,patch:Partial<PaymentTermStage>){
  if(edit)setEdit({...edit,content:{...edit.content,[category]:edit.content[category].map((s,i)=>i===index?{...s,...patch}:s)}});
 }

 if(feed.isPending)return <div className="workspace-loading-state" role="status" aria-label="正在加载"><span className="workspace-spinner"/></div>;
 if(feed.isError||!feed.data)return <section className="ar-preview-card"><p className="error" role="alert">{(feed.error as Error)?.message||'付款条件读取失败。'}</p><Button size="sm" variant="outline" onClick={()=>void feed.refetch()}>重试</Button></section>;

 return <div className="ar-preview-shell">
  <div className="ar-preview-nav">
   <div>
    <strong style={{fontSize:14.5}}>公司标准付款条件库</strong>
    <span className="ar-preview-muted" style={{marginLeft:10}}>客户与 PI 选用已授权版本，签发后固化条件快照，改版不影响历史单据</span>
   </div>
   <div className="ar-preview-nav-right">
    {can?.configure&&<Button size="sm" variant="outline" disabled={working||!!edit||!!decision||authority!==null} onClick={()=>{setAuthority([...feed.data!.authorizerMemberIds]);setAuthorityVersion(feed.data!.authorityVersion);setReason('');}}><ShieldCheck size={14}/>指定授权负责人</Button>}
    {can?.create&&<Button size="sm" disabled={working||!!edit||!!decision||authority!==null} onClick={()=>begin()}><Plus size={14}/>新增付款条件草稿</Button>}
   </div>
  </div>

  {error&&<div className="error notice" role="alert"><span>{error}</span><button type="button" aria-label="关闭错误" onClick={()=>setError('')}><X size={15}/></button></div>}
  {notice&&<div className="success notice" role="status"><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={()=>setNotice('')}><X size={15}/></button></div>}
  {!feed.data.authorizerMemberIds.length&&<div className="ar-auto-strip" style={{background:'#FFF7EB',borderColor:'#FDE68A',color:'#92400E'}}>尚未指定付款条件授权负责人。管理员须按成员账号明确指定；草稿在授权前不能用于客户或 PI。</div>}
  {can?.readOnly&&<div className="ar-auto-strip">当前账号为只读查看权限，不参与付款条件授权或条款修改。</div>}

  {authority!==null&&<section className="ar-preview-card">
   <div className="ar-preview-card-head">
    <h3>指定付款条件授权负责人</h3>
    <span className="ar-preview-muted">只授予付款条件授权、停用和草稿维护权限，不自动扩大其他工作组数据范围</span>
   </div>
   <fieldset disabled={working} style={{border:0,padding:0,margin:0,display:'grid',gap:12}}>
    <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
     {feed.data.members.map(m=><label key={m.id} className="pmc-wall-pill" style={{cursor:'pointer'}}>
      <input type="checkbox" checked={authority.includes(m.id)} onChange={e=>setAuthority(e.target.checked?[...authority,m.id]:authority.filter(id=>id!==m.id))}/>
      <span>{m.name}</span><em>{m.role}</em>
     </label>)}
     {authority.filter(id=>!feed.data!.members.some(m=>m.id===id)).map(id=><label key={id} className="pmc-wall-pill" style={{borderColor:'#FCA5A5',color:'#991B1B'}}>
      <input type="checkbox" checked onChange={()=>setAuthority(authority.filter(value=>value!==id))}/>
      <span>已停用成员（{id}），请取消勾选移除</span>
     </label>)}
    </div>
    <label style={{display:'grid',gap:4,fontSize:12,fontWeight:600,color:'var(--text-2)'}}>
     <span>指定依据</span>
     <textarea aria-label="授权负责人指定依据" value={reason} onChange={e=>setReason(e.target.value)} maxLength={3000} rows={2} placeholder="填写公司授权指定说明" style={{padding:'8px 10px',borderRadius:8,border:'1px solid var(--border-strong)',background:'var(--surface)',fontSize:12.5}}/>
    </label>
   </fieldset>
   <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
    <Button size="sm" variant="outline" disabled={working} onClick={()=>setAuthority(null)}>取消</Button>
    <Button size="sm" disabled={working||!reason.trim()} onClick={()=>void perform('authorizers-save',{version:authorityVersion,authorizerMemberIds:authority,reason})}>保存授权名单</Button>
   </div>
  </section>}

  {decision&&<section className="ar-preview-card">
   <div className="ar-preview-card-head">
    <h3>{decision.action==='authorize'?'授权启用':'停用'}：{decision.term.name} V{decision.term.termVersion}</h3>
    <span className="ar-preview-muted">{decision.action==='authorize'?'请核对所有分期、样办及模具付款要求并记录授权依据':'停用后不能用于新客户或新 PI，历史快照保留'}</span>
   </div>
   <textarea aria-label="付款条件授权或停用依据" value={reason} onChange={e=>setReason(e.target.value)} disabled={working} maxLength={3000} rows={2} placeholder="填写授权或停用依据" style={{width:'100%',padding:'8px 10px',borderRadius:8,border:'1px solid var(--border-strong)',background:'var(--surface)',fontSize:12.5}}/>
   <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
    <Button size="sm" variant="outline" disabled={working} onClick={()=>setDecision(null)}>取消</Button>
    <Button size="sm" disabled={working||!reason.trim()} onClick={()=>void perform(decision.action,{id:decision.term.id,version:decision.term.version,reason})}>确认{decision.action==='authorize'?'授权':'停用'}</Button>
   </div>
  </section>}

  {edit&&<section className="ar-preview-card">
   <div className="ar-preview-card-head">
    <h3>{edit.sourceId?'建立新版本':edit.id?'修改草稿':'新增付款条件'}</h3>
    <Button size="sm" variant="outline" disabled={working} onClick={()=>setEdit(null)}>放弃编辑</Button>
   </div>
   <fieldset disabled={working} style={{border:0,padding:0,margin:0,display:'grid',gap:14}}>
    <label style={{display:'grid',gap:4,fontSize:12,fontWeight:600,color:'var(--text-2)',maxWidth:420}}>
     <span>条件名称</span>
     <Input aria-label="付款条件名称" value={edit.content.name} onChange={e=>setEdit({...edit,content:{...edit.content,name:e.target.value}})} maxLength={160} placeholder="例如：30% 订金 + 70% 出货后 30 天"/>
    </label>
    {categories.map(([key,label])=>{
     const sum=edit.content[key].reduce((n,s)=>n+s.percent,0);
     return <div key={key} className="ar-step-card">
      <div className="ar-preview-card-head" style={{marginBottom:8}}>
       <strong style={{fontSize:13}}>{label}分期 · 合计 <span style={{color:Math.abs(sum-100)<0.01?'var(--pmc-chart-safe)':'var(--pmc-chart-late)'}}>{sum.toFixed(2)}%</span></strong>
       <Button size="sm" variant="outline" disabled={edit.content[key].length>=3} onClick={()=>setEdit({...edit,content:{...edit.content,[key]:[...edit.content[key],{...stage(edit.content[key].length+1),id:clientId()}]}})}><Plus size={13}/>增加一期</Button>
      </div>
      <div className="ar-preview-table-wrap">
       <ExcelTable enhance={false}>
        <thead><tr><th>阶段名称</th><th>比例 %</th><th>日期基准</th><th>天数</th><th>操作</th></tr></thead>
        <tbody>{edit.content[key].map((s,i)=><tr key={s.id}>
         <td><Input aria-label={`${label}第${i+1}期名称`} value={s.label} onChange={e=>update(key,i,{label:e.target.value})} maxLength={80}/></td>
         <td><Input type="number" aria-label={`${label}第${i+1}期比例`} min="0.01" max="100" step="0.01" value={s.percent} onChange={e=>update(key,i,{percent:Number(e.target.value)})}/></td>
         <td><select aria-label={`${label}第${i+1}期基准`} value={s.trigger} onChange={e=>update(key,i,{trigger:e.target.value as PaymentTermStage['trigger']})} style={{height:34,padding:'0 8px',borderRadius:8,border:'1px solid var(--border-strong)',background:'var(--surface)'}}>{paymentTermTriggers.map(t=><option key={t} value={t}>{paymentTermTriggerLabels[t]}</option>)}</select></td>
         <td><Input type="number" aria-label={`${label}第${i+1}期天数`} min="0" max="365" step="1" value={s.days} onChange={e=>update(key,i,{days:Number(e.target.value)})}/></td>
         <td><Button size="sm" variant="outline" disabled={edit.content[key].length===1} onClick={()=>setEdit({...edit,content:{...edit.content,[key]:edit.content[key].filter((_,j)=>j!==i)}})}>移除</Button></td>
        </tr>)}</tbody>
       </ExcelTable>
      </div>
     </div>;
    })}
    <p className="ar-preview-muted">各收费类型均须合计 100%，最多三期。出货前按计划出货日减天数；其余节点按基准日期加天数。</p>
    <label style={{display:'grid',gap:4,fontSize:12,fontWeight:600,color:'var(--text-2)'}}>
     <span>适用范围、条款及授权依据</span>
     <textarea aria-label="付款条件适用范围及依据" value={edit.content.note} maxLength={6000} rows={3} onChange={e=>setEdit({...edit,content:{...edit.content,note:e.target.value}})} style={{padding:'8px 10px',borderRadius:8,border:'1px solid var(--border-strong)',background:'var(--surface)',fontSize:12.5}}/>
    </label>
   </fieldset>
   <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
    <Button size="sm" variant="outline" disabled={working} onClick={()=>setEdit(null)}>放弃编辑</Button>
    <Button size="sm" disabled={working||!edit.content.name.trim()||!edit.content.note.trim()} onClick={()=>{const {content,...ids}=edit;void perform('save',{...ids,...content});}}>保存待授权草稿</Button>
   </div>
  </section>}

  {!feed.data.terms.length?(
   <section className="ar-preview-card">
    <h3 style={{fontSize:14.5,marginBottom:6}}>尚未建立付款条件</h3>
    <p className="ar-preview-muted">从公司确认的条款建立草稿，指定负责人授权后，客户档案和 PI 开单即可直接选择。</p>
   </section>
  ):(
   <section className="ar-preview-card">
    <div className="ar-preview-card-head">
     <h3>已登记付款条件（共 {feed.data.terms.length} 条）</h3>
    </div>
    <div className="ar-preview-table-wrap">
     <ExcelTable>
      <thead>
       <tr>
        <th>条件名称 / 版本</th>
        <th>状态</th>
        <th>大货分期</th>
        <th>样办 / 模具分期</th>
        <th>适用说明与依据</th>
        <th>授权时间</th>
        <th data-excel-no-filter="">操作</th>
       </tr>
      </thead>
      <tbody>
       {feed.data.terms.map(t=>{
        const st=statusMeta[t.status];
        return <tr key={t.id}>
         <td><b>{t.name}</b><br/><small className="ar-preview-muted">V{t.termVersion}</small></td>
         <td><span className={`ar-badge ${st.cls}`}>{st.label}</span></td>
         <td>{t.bulk.map(s=>`${s.label} ${s.percent}%（${paymentTermTriggerLabels[s.trigger]}${s.days}天）`).join('；')}</td>
         <td>
          <div><small className="ar-preview-muted">样办：</small>{t.sample.map(s=>`${s.percent}%·${paymentTermTriggerLabels[s.trigger]}${s.days}天`).join('；')}</div>
          <div><small className="ar-preview-muted">模具：</small>{t.mold.map(s=>`${s.percent}%·${paymentTermTriggerLabels[s.trigger]}${s.days}天`).join('；')}</div>
         </td>
         <td style={{maxWidth:280}}>{t.note||'—'}</td>
         <td>{t.authorizedAt?new Date(t.authorizedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'—'}</td>
         <td>
          <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
           {can?.create&&(t.status!=='draft'||t.createdById===data.me.id||can.authorize)&&<Button size="sm" variant="outline" disabled={working||!!edit||!!decision||authority!==null} onClick={()=>begin(t,t.status!=='draft')}>{t.status==='draft'?'维护草稿':'建立新版本'}</Button>}
           {can?.authorize&&t.status!=='disabled'&&<Button size="sm" variant="outline" disabled={working||!!edit||!!decision||authority!==null} onClick={()=>{setDecision({action:t.status==='draft'?'authorize':'disable',term:t});setReason('');}}>{t.status==='draft'?'审核授权':'停用'}</Button>}
          </div>
         </td>
        </tr>;
       })}
      </tbody>
     </ExcelTable>
    </div>
   </section>
  )}
 </div>;
}
