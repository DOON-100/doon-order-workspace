'use client';

import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {ChevronRight,History,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Textarea} from '@/components/ui/textarea';
import {personnelTypeOf,type CustomerAccount,type Member} from '@/lib/domain';
import {CPSearchSelect} from './customer-project-search-select';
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

type ControlProps={field:SettingField;value:string;members:Member[];accounts:CustomerAccount[];onChange:(value:string)=>void};
function MemberScopes({field,value,members,accounts,onChange}:ControlProps){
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
 const granted=scopes[memberId]??[];
 const text=draft?.memberId===memberId&&draft.encoded===value?draft.text:granted.join('\n');
 const clients=new Map<string,{label:string;value:string}|null>();
 for(const {customerCode,customer,active} of accounts){
  const code=customerCode?.trim();
  if(!active||!code)continue;
  const key=code.toUpperCase();
  clients.set(key,clients.has(key)?null:{value:code,label:code+' · '+customer});
 }
 for(const code of granted)clients.delete(code.toUpperCase());
 const options=[...clients.values()].filter(item=>item!==null);
 return <div className="hf-form-grid">
  <div className="integration-member">
   <Field label="授权成员">
    <select className="hf-select" aria-label="授权成员" value={memberId} onChange={e=>{setSelected(e.target.value);setDraft(null);}}>
     {people.map(person=><option key={person.id} value={person.id}>
      {person.name}{person.username?'（'+person.username+'）':''} · {scopes[person.id]?.length||0} 个客户
     </option>)}
    </select>
   </Field>
   {options.length>0&&<Field label="添加客户">
    <CPSearchSelect key={memberId+':'+granted.length} label="添加客户" value="" options={options}
     onChange={code=>{if(code)edit([...granted,code].join('\n'));}}/>
   </Field>}
  </div>
  <Field label="客户代码">
   <Textarea aria-label="客户代码" rows={3} value={text} onChange={e=>edit(e.target.value)} onBlur={()=>setDraft(null)}/>
   <small className="subtitle">可批量粘贴，每行一个。清空后保存会取消该成员的 MES 查看权限。</small>
  </Field>
 </div>;
}

function SettingControl(props:ControlProps){
 const {field,value,onChange}=props;
 const {label,type,hint}=field;
 const withSeconds=type==='time'&&field.key.startsWith('DOON_MES_');
 if(type==='toggle')return <div className="integration-toggle">
  <label className="flex items-center gap-2">
   <input type="checkbox" aria-label={label} checked={value==='1'} onChange={e=>onChange(e.target.checked?'1':'0')}/>
   {label}
  </label>
  {hint&&<small className="subtitle">{hint}</small>}
 </div>;
 if(field.key==='DOON_MES_MEMBER_SCOPES')return <div className="field wide">
  <MemberScopes {...props}/>
  {hint&&<small className="subtitle">{hint}</small>}
 </div>;
 return <Field label={label} wide={field.key==='DOON_IE_WORKSPACE_URL'||field.key==='DOON_DEEPSEEK_API_KEY'}>
  {type==='select'?<select className="hf-select" aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>
   {field.options?.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
  </select>:type==='secret'?<Input
   type="password" aria-label={label} autoComplete="new-password" spellCheck={false}
   placeholder={field.present?'已设置，留空不更改':'尚未设置'} value={value} onChange={e=>onChange(e.target.value)}
  />:<Input
   aria-label={label} autoComplete="off" spellCheck={false}
   type={type==='json'?'text':type} step={withSeconds?1:undefined} value={value}
   onChange={e=>{
    const input=e.target.value;
    if(type!=='time')onChange(input);
    else if(withSeconds)onChange(input.length===5?input+':00':input);
    else onChange(input.slice(0,5));
   }}
  />}
  {field.key==='DOON_MES_BASE_URL'&&!field.options?.some(option=>option.value)
   ?<small className="subtitle">暂无可选地址，请先在服务器上允许 MES 地址。</small>
   :hint&&<small className="subtitle">{hint}</small>}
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

function groupSummary(group:string,values:Record<string,string>){
 switch(group){
  case '自动同步':return values.DOON_MES_SYNC_ENABLED==='1'?'每 '+values.DOON_MES_SYNC_INTERVAL_SECONDS+' 秒同步一次':'已关闭';
  case '报工范围':{
   const {DOON_MES_DEPARTMENT_ID:line,DOON_MES_SHIFT_START:start,DOON_MES_SHIFT_END:end}=values;
   if(!line&&!start&&!end)return '全部产线和班次';
   return line&&start&&end?'产线 '+line+' · '+start+' 至 '+end:'请同时填写产线和班次';
  }
  case '历史回补':return '报工从 '+values.DOON_MES_HISTORY_START+' 开始';
  case '成员授权':{
   const scopes=parseScopes(values.DOON_MES_MEMBER_SCOPES);
   return scopes?Object.values(scopes).filter(codes=>codes.length).length+' 名成员已授权':'授权格式异常';
  }
  case '采购未上货':return values.DOON_KINGDEE_PENDING_SYNC_ENABLED==='1'?'每天 '+values.DOON_KINGDEE_PENDING_DAILY_COUNT+' 次':'已关闭';
  case '供应商':
   if(values.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED!=='1')return '已关闭';
   return values[supplierMode]==='daily'?'按日同步':'每 '+values.DOON_KINGDEE_SUPPLIER_SCHEDULE_INTERVAL_SECONDS+' 秒同步一次';
 }
}

export default function IntegrationSettingsPanel({members,accounts=[],onDirtyChange}:{members:Member[];accounts?:CustomerAccount[];onDirtyChange:(dirty:boolean)=>void}){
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
 const values=Object.fromEntries(section.fields.map(f=>[f.key,changes[f.key]??savedValue(f)]));
 const [connection,...groups]=groupFields(section.fields.filter(f=>!inactive(f,values[supplierMode])));
 const history=settings.history.filter(entry=>entry.section===section.label);
 function controls([label,fields]:[string,SettingField[]]){
  return <fieldset aria-label={label} disabled={busy} className="hf-form-grid">
   {fields.map(field=><SettingControl key={field.key} field={field} members={members} accounts={accounts}
    value={values[field.key]} onChange={value=>change(field,value)}/>)}
  </fieldset>;
 }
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
  <article className="panel integration-editor" key={selected}>
   <header className="integration-toolbar">
    <div className="hf-row">
     <div className="hf-actions">
      <h2>{section.label}</h2>
      <span className={'pill '+(section.enabled&&section.configured?'green':'')}>
       {section.enabled?'已启用':'已停用'}
      </span>
      {(!section.configured||!section.enabled)&&<span className="subtitle">{section.configured?'已配置':'配置不完整'}</span>}
      <span className="subtitle">{section.source==='web'?'网页配置':'服务器配置'}</span>
      {dirty&&<span className="integration-unsaved">有未保存的修改</span>}
     </div>
     <div className="hf-actions">
      {dirty&&<Button variant="ghost" disabled={busy} onClick={()=>setConfirmation('discard')}>{actionLabels.discard}</Button>}
      <Button variant="outline" disabled={busy||conflict} onClick={()=>void run('test')}>{pending==='test'?'测试中…':actionLabels.test}</Button>
      <Button disabled={busy||!dirty||conflict} onClick={()=>setConfirmation('save')}>{pending==='save'?'保存中…':actionLabels.save}</Button>
     </div>
    </div>
    {error&&<p role="alert" className="hf-error">{error}{conflict&&(dirty?' 请放弃修改后重新读取配置。':' 请刷新配置。')}</p>}
    {notice&&<p role="status" className="integration-notice">{notice}</p>}
   </header>
   {!['已停用','已启用'].includes(section.status)&&<p className="integration-status">
    {section.status.split(' · ').map(item=><span key={item}>{item}</span>)}
   </p>}
   {controls(connection)}
   {groups.map(group=>{
    const [label,fields]=group;
    return <details className="integration-group" key={label}>
     <summary>
      <ChevronRight size={16} aria-hidden/>
      <strong>{label}</strong>
      {fields.some(f=>f.key in changes)&&<span className="integration-unsaved">未保存</span>}
      <span className="subtitle">{groupSummary(label,values)}</span>
     </summary>
     {controls(group)}
    </details>;
   })}
  </article>
  <details key={selected+'-history'} className="panel integration-group integration-history">
   <summary>
    <History size={16} aria-hidden/>
    <strong>操作记录与恢复</strong>
    <span className="subtitle">{history.length?section.label+' · '+history.length+' 条记录':'暂无操作记录'}</span>
    <ChevronRight size={16} aria-hidden/>
   </summary>
   <div className="hf-actions">
    <Button variant="outline" disabled={busy||dirty||conflict||!section.canRollback} onClick={()=>setConfirmation('rollback')}>{actionLabels.rollback}</Button>
    <Button variant="outline" disabled={busy||dirty||conflict||section.source!=='web'} onClick={()=>setConfirmation('reset')}>{actionLabels.reset}</Button>
   </div>
   {history.map((entry,i)=><p key={i} className="subtitle">
    {dateTime(entry.at)} · {entry.actor} · {entry.action}
   </p>)}
  </details>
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
