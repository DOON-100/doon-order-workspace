'use client';

import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Textarea} from '@/components/ui/textarea';
import {personnelTypeOf,type Member} from '@/lib/domain';
import {Field,Input,dateTime} from './ui';
import {useDirtyChange} from './use-dirty-change';
import './styles/integration-settings.css';

type SettingField={
 key:string;
 label:string;
 type:'text'|'secret'|'number'|'date'|'time'|'toggle'|'select'|'json';
 value:string;
 present?:boolean;
 hint?:string;
 group?:string;
 options?:{label:string;value:string}[];
};
type Section={
 id:'mes'|'kingdee'|'mail'|'deepseek';
 label:string;
 enabled:boolean;
 configured:boolean;
 source:'server'|'web';
 canRollback:boolean;
 status:string;
 fields:SettingField[];
};
type Settings={
 version:string;
 sections:Section[];
 history:{at:string;actor:string;section:string;action:string}[];
};
type Action='save'|'rollback'|'reset'|'test'|'load';
type Confirmation='save'|'rollback'|'reset'|'discard';
const actionLabels={
 save:'保存配置',rollback:'恢复上一版',reset:'恢复服务器配置',discard:'放弃修改',test:'测试连接',
};

function accessProblem(){
 if(typeof location==='undefined')return '';
 if(location.port==='8797')return '本地测试环境不开放集成设置。';
 if(location.protocol==='https:')return '';
 if(location.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(location.hostname))return '';
 return '请通过 HTTPS 或本机回环地址打开集成设置。';
}

function parseScopes(value:string):Record<string,string[]>|null{
 if(!value)return {};
 try{
  const scopes=JSON.parse(value);
  if(!scopes||typeof scopes!=='object'||Array.isArray(scopes))return null;
  if(Object.values(scopes).some(codes=>!Array.isArray(codes)||codes.some(code=>typeof code!=='string')))return null;
  return scopes;
 }catch{return null;}
}

type ControlProps={field:SettingField;value:string;members:Member[];disabled:boolean;onChange:(value:string)=>void};
function MemberScopes({field,value,members,onChange}:ControlProps){
 const people=members.filter(m=>m.active&&m.role!=='admin'&&personnelTypeOf(m)==='internal');
 const scopes=parseScopes(value);
 const [selected,setSelected]=useState('');
 const [draft,setDraft]=useState<{memberId:string;encoded:string;text:string}|null>(null);
 if(!scopes)return <div className="hf-actions">
  <p className="hf-error" role="alert">客户授权格式异常。</p>
  <Button variant="outline" onClick={()=>onChange('{}')}>清空草稿中的授权</Button>
 </div>;
 if(!people.length)return <p className="subtitle">暂无可授权的内部员工，已保留原设置。</p>;
 const memberId=people.find(m=>m.id===selected)?.id||people[0].id;
 function edit(text:string){
  const codes=[...new Set(text.split(/[\n,，]/).map(c=>c.trim()).filter(Boolean))];
  const next={...scopes};
  if(codes.length)next[memberId]=codes;
  else delete next[memberId];
  const encoded=Object.keys(next).length||field.value?JSON.stringify(next):'';
  setDraft({memberId,encoded,text});
  onChange(encoded);
 }
 const text=draft?.memberId===memberId&&draft.encoded===value?draft.text:scopes[memberId]?.join('\n')??'';
 return <div className="hf-form-grid">
  <Field label="授权成员">
   <select className="hf-select" aria-label="授权成员" value={memberId} onChange={e=>{setSelected(e.target.value);setDraft(null);}}>
    {people.map(person=><option key={person.id} value={person.id}>
     {person.name}{person.username?'（'+person.username+'）':''} · {scopes[person.id]?.length||0} 个客户
    </option>)}
   </select>
  </Field>
  <Field label="客户代码">
   <Textarea aria-label="客户代码" rows={3} value={text} onChange={e=>edit(e.target.value)} onBlur={()=>setDraft(null)}/>
   <small className="subtitle">每行一个，清空后取消该成员的 MES 查看权限。</small>
  </Field>
 </div>;
}

function SettingControl(props:ControlProps){
 const {field,value,onChange,disabled}=props;
 const {label,type,hint}=field;
 const withSeconds=type==='time'&&field.key.startsWith('DOON_MES_');
 if(type==='toggle')return <div className="field">
  <label className="flex items-center gap-2">
   <input type="checkbox" aria-label={label} checked={value==='1'} onChange={e=>onChange(e.target.checked?'1':'0')}/>
   {label}
  </label>
  {hint&&<small className="subtitle">{hint}</small>}
 </div>;
 if(field.key==='DOON_MES_MEMBER_SCOPES')return <div className="field wide">
  <strong>{label}</strong>
  {hint&&<small className="subtitle">{hint}</small>}
  <MemberScopes {...props}/>
 </div>;
 return <Field label={label}>
  {type==='select'?<select className="hf-select" aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>
   {field.options?.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
  </select>:type==='secret'?<Input
   type="password" aria-label={label} autoComplete="new-password" spellCheck={false}
   placeholder={field.present?'已设置，留空保留':'未设置'} value={value} onChange={e=>onChange(e.target.value)}
  />:<Input
   aria-label={label} autoComplete="off" spellCheck={false}
   disabled={disabled} type={type==='json'?'text':type} step={withSeconds?1:undefined} value={value}
   onChange={e=>{
    const input=e.target.value;
    if(type!=='time')onChange(input);
    else if(withSeconds)onChange(input.length===5?input+':00':input);
    else onChange(input.slice(0,5));
   }}
  />}
  {hint&&<small className="subtitle">{hint}</small>}
 </Field>;
}

function groupFields(fields:SettingField[]){
 const groups=new Map<string,SettingField[]>();
 for(const field of fields){
  const label=field.group||'基本设置';
  const group=groups.get(label);
  if(group)group.push(field);
  else groups.set(label,[field]);
 }
 return [...groups];
}

function savedValue(field:SettingField){
 if(field.type==='secret')return '';
 if(field.key==='DOON_MES_WORKORDER_STATUSES')return field.value.replace(/^\[|\]$/g,'');
 if(field.key==='DOON_MES_MEMBER_SCOPES'&&field.value){
  const scopes=parseScopes(field.value);
  if(scopes)return JSON.stringify(scopes);
 }
 return field.value;
}

const supplierMode='DOON_KINGDEE_SUPPLIER_SCHEDULE_MODE';
const supplierMaxRuns='DOON_KINGDEE_SUPPLIER_SCHEDULE_MAX_RUNS';
const supplierModes:Record<string,string>={
 DOON_KINGDEE_SUPPLIER_SYNC_START_TIME:'daily',
 DOON_KINGDEE_SUPPLIER_SYNC_DAILY_COUNT:'daily',
 DOON_KINGDEE_SUPPLIER_SYNC_SPACING_MINUTES:'daily',
 DOON_KINGDEE_SUPPLIER_SYNC_EVERY_DAYS:'daily',
 DOON_KINGDEE_SUPPLIER_SCHEDULE_INTERVAL_SECONDS:'interval',
 [supplierMaxRuns]:'interval',
};

function inactive(field:SettingField,mode?:string){
 return !!mode&&!!supplierModes[field.key]&&supplierModes[field.key]!==mode;
}

export default function IntegrationSettingsPanel({members,onDirtyChange}:{members:Member[];onDirtyChange:(dirty:boolean)=>void}){
 const cache=useQueryClient();
 const [settings,setSettings]=useState<Settings|null>(null);
 const [selected,setSelected]=useState<Section['id']>('mes');
 const [changes,setChanges]=useState<Record<string,string>>({});
 const [pending,setPending]=useState<Action|null>(null);
 const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
 const [nextSection,setNextSection]=useState<Section['id']|null>(null);
 const [conflict,setConflict]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const current=useRef<AbortController|null>(null);
 const section=settings?.sections.find(s=>s.id===selected);
 const dirty=Object.keys(changes).length>0;
 const busy=pending!==null;
 const guard=dirty||pending==='save'||pending==='reset'||pending==='rollback';
 useDirtyChange(guard,onDirtyChange);
 useEffect(()=>{
  if(!guard)return;
  const preventLoss=(event:BeforeUnloadEvent)=>event.preventDefault();
  window.addEventListener('beforeunload',preventLoss);
  return ()=>window.removeEventListener('beforeunload',preventLoss);
 },[guard]);

 async function run(action:Action){
  if(current.current)return;
  const controller=new AbortController();
  current.current=controller;
  setPending(action);
  setNotice('');
  setError('');
  const reading=action==='load';
  const writing=!reading&&action!=='test';
  try{
   const response=await fetch('/api/auth/integrations',{
    signal:controller.signal,cache:'no-store',redirect:'error',credentials:'same-origin',
    method:reading?'GET':'POST',
    headers:reading?undefined:{'Content-Type':'application/json'},
    body:reading?undefined:JSON.stringify({
     action,section:selected,version:settings?.version,
     changes:action==='save'||action==='test'?changes:{},
    }),
   });
   if(controller.signal.aborted)return;
   if(response.status===401||response.status===403){
    setChanges({});
    setSettings(null);
   }
   const result=await response.json() as Settings&{message?:string;error?:string};
   if(controller.signal.aborted)return;
   if(!response.ok){
    if(response.status===409)setConflict(true);
    setError(result.error||'操作未完成。');
    return;
   }
   if(action==='test'){
    if(result.version!==settings?.version){
     setConflict(true);
     setError('设置已更新，请重新读取后再测试。');
    }else setNotice('测试结果 · '+(result.message||'测试已完成'));
    return;
   }
   if(!result.version||!Array.isArray(result.sections)||!result.sections.some(s=>s.id===selected))throw Error();
   if(writing&&selected==='kingdee')cache.removeQueries({queryKey:['kingdee-pending']});
   setSettings(result);
   setChanges({});
   setConflict(false);
   setNotice(result.message||'');
  }catch{
   if(controller.signal.aborted)return;
   if(writing)setConflict(true);
   setError(writing?'未收到保存结果，请重新读取配置确认当前状态。':'无法连接服务器，请稍后重试。');
  }finally{
   if(!controller.signal.aborted){
    current.current=null;
    setPending(null);
   }
  }
 }

 const problem=accessProblem();
 useEffect(()=>{
  if(!problem)void run('load');
  return ()=>{current.current?.abort();current.current=null;};
 },[problem]);

 function change(field:SettingField,value:string){
  setChanges(previous=>{
   const next={...previous};
   if(value===savedValue(field))delete next[field.key];
   else next[field.key]=value;
   if(field.key===supplierMode&&section){
    for(const item of section.fields){
     if(!inactive(item,value))continue;
     delete next[item.key];
     if(item.key===supplierMaxRuns&&Number(item.value)>0)next[item.key]='0';
    }
    if(value==='interval')delete next[supplierMaxRuns];
   }
   return next;
  });
  setNotice('');
  if(!conflict)setError('');
 }
 function switchSection(id:Section['id']){
  if(selected===id||busy)return;
  if(dirty){
   setNextSection(id);
   setConfirmation('discard');
   return;
  }
  setSelected(id);
  setNotice('');
  if(!conflict)setError('');
 }
 function closeDialog(){
  setConfirmation(null);
  setNextSection(null);
 }
 function confirmAction(){
  closeDialog();
  if(confirmation==='discard'){
   setChanges({});
   setNotice('');
   setError('');
   if(nextSection)setSelected(nextSection);
   if(conflict)void run('load');
  }else if(confirmation)void run(confirmation);
 }

 if(problem)return <p data-integration-settings role="alert" className="hf-error">{problem}</p>;
 if(!section||!settings)return <section data-integration-settings className="panel section-pad">
  {busy||!error?<p role="status">正在读取集成设置…</p>:<>
   <p role="alert" className="hf-error">{error}</p>
   <Button variant="outline" onClick={()=>void run('load')}>重试</Button>
  </>}
 </section>;

 const changeLabels=section.fields.filter(field=>field.key in changes).map(field=>field.label);
 const mode=changes[supplierMode]??section.fields.find(field=>field.key===supplierMode)?.value;
 const confirmDescription={
  save:'将更新 '+section.label+' 的'+changeLabels.join('、')+'。',
  reset:'将移除 '+section.label+' 的网页配置，改用服务器配置。',
  rollback:'将用上一版设置替换 '+section.label+' 的当前配置。',
  discard:'将清除 '+section.label+' 未保存的修改。',
 };
 return <section data-integration-settings aria-label="集成设置" aria-busy={busy}>
  <div className="hf-row">
   <div className="hf-actions" role="group" aria-label="选择集成">
    {settings.sections.map(item=><Button key={item.id} type="button" disabled={busy}
     variant={item.id===selected?'default':'outline'} aria-pressed={item.id===selected}
     onClick={()=>switchSection(item.id)}>{item.label}</Button>)}
   </div>
   <Button variant="outline" disabled={busy||dirty} onClick={()=>void run('load')}><RefreshCw size={16}/>刷新配置</Button>
  </div>
  <article className="panel section-pad">
   <header className="hf-row">
    <div>
     <h2>{section.label}</h2>
     <div className="hf-actions">
      <span className={'pill '+(section.enabled?'green':'')}>{section.enabled?'已启用':'未启用'}</span>
      <span className="pill">{section.configured?'已配置':'配置不完整'}</span>
      <span className="subtitle">{section.source==='web'?'网页配置':'服务器配置'}</span>
     </div>
    </div>
    <p className="subtitle">{section.status}</p>
   </header>
   {groupFields(section.fields).map(([label,fields])=><fieldset key={label} disabled={busy} className="hf-block">
    <legend>{label}</legend>
    <div className={fields.length===3||fields.length>5?'hf-form-grid integration-columns':'hf-form-grid'}>
     {fields.map(field=><SettingControl key={field.key} field={field} members={members} disabled={inactive(field,mode)}
      value={changes[field.key]??savedValue(field)} onChange={value=>change(field,value)}/>)}
    </div>
   </fieldset>)}
   <div className="integration-actions">
    {error&&<p role="alert" className="hf-error">{error}{conflict&&(dirty?' 请放弃修改后重新读取配置。':' 请刷新配置。')}</p>}
    {notice&&<p role="status" className="integration-notice">{notice}</p>}
    <div className="hf-actions">
     <Button variant="outline" disabled={busy||conflict} onClick={()=>void run('test')}>{pending==='test'?'测试中…':actionLabels.test}</Button>
     <Button disabled={busy||!dirty||conflict} onClick={()=>setConfirmation('save')}>{pending==='save'?'保存中…':actionLabels.save}</Button>
     {dirty&&<Button variant="ghost" disabled={busy} onClick={()=>setConfirmation('discard')}>{actionLabels.discard}</Button>}
    </div>
   </div>
  </article>
  <section className="panel section-pad">
   <div className="hf-row">
    <strong>配置版本</strong>
    <div className="hf-actions">
     <Button variant="outline" disabled={busy||dirty||conflict||!section.canRollback} onClick={()=>setConfirmation('rollback')}>{actionLabels.rollback}</Button>
     <Button variant="outline" disabled={busy||dirty||conflict||section.source!=='web'} onClick={()=>setConfirmation('reset')}>{actionLabels.reset}</Button>
    </div>
   </div>
   <details className="hf-block">
    <summary>操作记录</summary>
    {settings.history.length?settings.history.map((entry,i)=><p key={i} className="subtitle">
     {dateTime(entry.at)} · {entry.actor} · {entry.section} · {entry.action}
    </p>):<p className="subtitle">暂无操作记录</p>}
   </details>
  </section>
  <Dialog open={!!confirmation} onOpenChange={open=>{if(!open)closeDialog();}}>
   {confirmation&&<DialogContent>
    <DialogHeader>
     <DialogTitle>{actionLabels[confirmation]}</DialogTitle>
     <DialogDescription>{confirmDescription[confirmation]}</DialogDescription>
    </DialogHeader>
    <DialogFooter>
     <Button variant="outline" onClick={closeDialog}>取消</Button>
     <Button onClick={confirmAction}>{confirmation==='save'?'确认保存':confirmation==='discard'?'确认放弃':'确认恢复'}</Button>
    </DialogFooter>
   </DialogContent>}
  </Dialog>
 </section>;
}
