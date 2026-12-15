'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {ChevronRight,History,RefreshCw,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Textarea} from '@/components/ui/textarea';
import {personnelTypeOf,type CustomerAccount,type Member} from '@/lib/domain';
import {mesWorkOrderStatuses} from '@/lib/mes-dashboard';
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
type HistoryEntry={at:string;actor:string;section:string;action:string;fields?:string[]};
type Settings={
 version:string;
 sections:Section[];
 history:HistoryEntry[];
};
type Action='save'|'rollback'|'reset'|'test'|'load';
type Confirmation='save'|'rollback'|'reset'|'discard';
const actionLabels={
 save:'保存配置',rollback:'恢复上一版',reset:'恢复服务器配置',discard:'放弃修改',test:'测试连接',
};

// filterWorkorder 的查询条件与返回工单的状态含义不同。
const workOrderStatusLabels=new Map<number,string>([
 [1,'待确认'],[2,'异常'],[3,'已确认'],[4,'无产品'],[5,'部分排产'],[6,'未打印'],[9,'已结产'],
]);

const numberRanges:Record<string,[number,number]>={
 DOON_MES_SYNC_INTERVAL_SECONDS:[60,86400],
 DOON_MES_RECENT_RECHECK_DAYS:[1,31],
 DOON_MES_ERROR_RECHECK_DAYS:[1,90],
 DOON_MES_HISTORY_BATCH_DAYS:[1,31],
 DOON_KINGDEE_PENDING_DAILY_COUNT:[1,24],
 DOON_KINGDEE_PENDING_SPACING_MINUTES:[1,1440],
 DOON_KINGDEE_PENDING_RETRY_MINUTES:[1,1440],
 DOON_KINGDEE_SUPPLIER_SYNC_DAILY_COUNT:[1,24],
 DOON_KINGDEE_SUPPLIER_SYNC_SPACING_MINUTES:[1,1440],
 DOON_KINGDEE_SUPPLIER_SYNC_EVERY_DAYS:[1,365],
 DOON_KINGDEE_SUPPLIER_SCHEDULE_INTERVAL_SECONDS:[60,86400],
 DOON_KINGDEE_SUPPLIER_SCHEDULE_MAX_RUNS:[0,9999],
};

const probeTriggerKeys:Record<Section['id'],Set<string>>={
 mes:new Set(['DOON_MES_READONLY_ENABLED','DOON_MES_BASE_URL','DOON_MES_WORKORDER_STATUSES','DOON_MES_ACCESS_KEY_ID','DOON_MES_ACCESS_KEY_SECRET','DOON_MES_DEPARTMENT_ID','DOON_MES_SHIFT_START','DOON_MES_SHIFT_END']),
 kingdee:new Set(['DOON_KINGDEE_READONLY_ENABLED','DOON_KINGDEE_SALES_WRITE_ENABLED','DOON_KINGDEE_CLIENT_ID','DOON_KINGDEE_CLIENT_SECRET','DOON_KINGDEE_INSTANCE_ID','DOON_KINGDEE_ACCOUNT_ID','DOON_KINGDEE_PENDING_SYNC_ENABLED','DOON_KINGDEE_SUPPLIER_SYNC_ENABLED']),
 mail:new Set(['DOON_IE_MAIL_ENABLED','DOON_IE_MAIL_FROM','DOON_IE_MAIL_AUTH_CODE','DOON_IE_WORKSPACE_URL']),
 deepseek:new Set(['DOON_DEEPSEEK_ENABLED','DOON_DEEPSEEK_API_KEY']),
};

function accessProblem(){
 if(typeof location==='undefined')return '';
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

function isEnabledValues(id:Section['id'],values:Record<string,string>){
 switch(id){
  case 'mes':return values.DOON_MES_READONLY_ENABLED==='1';
  case 'kingdee':return values.DOON_KINGDEE_READONLY_ENABLED==='1'||values.DOON_KINGDEE_SALES_WRITE_ENABLED==='1';
  case 'mail':return values.DOON_IE_MAIL_ENABLED==='1';
  case 'deepseek':return values.DOON_DEEPSEEK_ENABLED==='1';
 }
}

function validateDraft(section:Section,values:Record<string,string>,changes:Record<string,string>):Record<string,string>{
 const issues:Record<string,string>={};
 for(const field of section.fields){
  const raw=(values[field.key]??'').trim();
  if(field.type==='number'&&field.key in numberRanges){
   const [min,max]=numberRanges[field.key];
   if(!/^\d+$/.test(raw)||Number(raw)<min||Number(raw)>max){
    issues[field.key]=field.label+'须为 '+min+' 至 '+max+' 的整数。';
   }
  }
 }
 if(section.id==='mes'){
  if(values.DOON_MES_SYNC_ENABLED==='1'&&values.DOON_MES_READONLY_ENABLED!=='1'){
   issues.DOON_MES_SYNC_ENABLED='须先启用 MES 只读连接，再开启自动同步。';
  }
  const line=(values.DOON_MES_DEPARTMENT_ID||'').trim();
  const start=(values.DOON_MES_SHIFT_START||'').trim();
  const end=(values.DOON_MES_SHIFT_END||'').trim();
  if((line||start||end)&&!(line&&start&&end)){
   issues.DOON_MES_DEPARTMENT_ID='限定范围时，产线 ID、班次开始和结束时间须同时填写；不限时三项留空。';
  }
  if((values.DOON_MES_READONLY_ENABLED==='1'||'DOON_MES_WORKORDER_STATUSES' in changes)&&!mesWorkOrderStatuses(values.DOON_MES_WORKORDER_STATUSES)){
   issues.DOON_MES_WORKORDER_STATUSES='请至少勾选一项工单状态。';
  }
  const urlChanged='DOON_MES_BASE_URL' in changes;
  const keyIdFilled=!!(changes.DOON_MES_ACCESS_KEY_ID||'').trim();
  const secretFilled=!!(changes.DOON_MES_ACCESS_KEY_SECRET||'').trim();
  if(urlChanged&&(!keyIdFilled||!secretFilled)){
   if(!keyIdFilled)issues.DOON_MES_ACCESS_KEY_ID='更换服务地址时，请同时填写 MES 密钥编号和访问密钥。';
   if(!secretFilled)issues.DOON_MES_ACCESS_KEY_SECRET='更换服务地址时，请同时填写 MES 密钥编号和访问密钥。';
  }else if(keyIdFilled&&!secretFilled){
   issues.DOON_MES_ACCESS_KEY_SECRET='更换密钥编号时，请同时填写访问密钥。';
  }
 }
 if(section.id==='kingdee'){
  if(values.DOON_KINGDEE_PENDING_SYNC_ENABLED==='1'&&values.DOON_KINGDEE_READONLY_ENABLED!=='1'){
   issues.DOON_KINGDEE_PENDING_SYNC_ENABLED='启用未上货同步须先启用金蝶只读查询。';
  }
  if(values.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED==='1'&&values.DOON_KINGDEE_READONLY_ENABLED!=='1'){
   issues.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED='启用供应商同步须先启用金蝶只读查询。';
  }
  if('DOON_KINGDEE_CLIENT_ID' in changes&&!(changes.DOON_KINGDEE_CLIENT_SECRET||'').trim()){
   issues.DOON_KINGDEE_CLIENT_SECRET='更换金蝶应用 ID 时，请重新填写金蝶应用密钥。';
  }
 }
 if(section.id==='mail'){
  if('DOON_IE_MAIL_FROM' in changes&&!(changes.DOON_IE_MAIL_AUTH_CODE||'').trim()){
   issues.DOON_IE_MAIL_AUTH_CODE='更换发件邮箱时，请重新填写邮箱授权码。';
  }
 }
 return issues;
}

type ControlProps={
 field:SettingField;
 value:string;
 issue?:string;
 members:Member[];
 accounts:CustomerAccount[];
 onChange:(value:string)=>void;
};

function MemberScopes({field,value,members,accounts,onChange}:ControlProps){
 const people=useMemo(()=>members.filter(m=>m.active&&m.role!=='admin'&&personnelTypeOf(m)==='internal'),[members]);
 const peopleIds=useMemo(()=>new Set(people.map(m=>m.id)),[people]);
 const scopes=parseScopes(value);
 const [selected,setSelected]=useState('');
 const [draft,setDraft]=useState<{memberId:string;encoded:string;text:string}|null>(null);
 const customerNames=useMemo(()=>{
  const map=new Map<string,string|null>();
  for(const {customerCode,customer,active} of accounts){
   const code=customerCode?.trim();
   if(!active||!code)continue;
   const key=code.toUpperCase();
   map.set(key,map.has(key)?null:customer);
  }
  return map;
 },[accounts]);

 if(!scopes)return <div className="hf-actions">
  <p className="hf-error" role="alert">客户授权格式异常。</p>
  <Button variant="outline" onClick={()=>onChange('{}')}>清空草稿中的授权</Button>
 </div>;
 const staleIds=Object.entries(scopes).filter(([id,codes])=>codes.length>0&&!peopleIds.has(id)).map(([id])=>id);
 function removeStale(){
  const next={...scopes};
  for(const id of staleIds)delete next[id];
  setDraft(null);
  onChange(Object.keys(next).length||field.value?JSON.stringify(next):'');
 }
 if(!people.length)return <div className="integration-member-stack">
  <p className="subtitle">暂无可授权的内部员工，已保留原设置。</p>
  {staleIds.length>0&&<div className="integration-stale">
   <span>含 {staleIds.length} 名已停用或非普通内部成员的遗留授权。</span>
   <Button type="button" size="sm" variant="outline" onClick={removeStale}>清理无效授权</Button>
  </div>}
 </div>;

 const memberId=people.find(m=>m.id===selected)?.id||people[0].id;
 const grantedMembers=people.filter(p=>(scopes[p.id]?.length||0)>0);
 function commitCodes(codes:string[],rawText?:string){
  const unique=[...new Set(codes.map(c=>c.trim()).filter(Boolean))];
  const next={...scopes};
  if(unique.length)next[memberId]=unique;
  else delete next[memberId];
  const encoded=Object.keys(next).length||field.value?JSON.stringify(next):'';
  setDraft(rawText===undefined?null:{memberId,encoded,text:rawText});
  onChange(encoded);
 }
 function edit(text:string){
  commitCodes(text.split(/[\n,，]/),text);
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

 return <div className="integration-member-stack">
  {(grantedMembers.length>0||staleIds.length>0)&&<div className="integration-member-overview">
   {grantedMembers.length>0&&<div className="integration-chip-list" aria-label="已授权成员">
    <span className="subtitle">已授权成员：</span>
    {grantedMembers.map(person=><button key={person.id} type="button"
     className={'integration-chip'+(person.id===memberId?' is-current':'')}
     onClick={()=>{setSelected(person.id);setDraft(null);}}>
     {person.name} · {scopes[person.id].length}
    </button>)}
   </div>}
   {staleIds.length>0&&<div className="integration-stale">
    <span>含 {staleIds.length} 名已停用或非普通内部成员的遗留授权。</span>
    <Button type="button" size="sm" variant="outline" onClick={removeStale}>清理无效授权</Button>
   </div>}
  </div>}
  <div className="hf-form-grid">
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
      onChange={code=>{if(code)commitCodes([...granted,code]);}}/>
    </Field>}
    {granted.length>0&&<div className="integration-granted-box">
     <div className="integration-granted-head">
      <span className="subtitle">已选客户（{granted.length}）</span>
      <button type="button" className="integration-clear-link" onClick={()=>commitCodes([])}>清空该成员</button>
     </div>
     <div className="integration-chip-list">
      {granted.map(code=>{
       const name=customerNames.get(code.toUpperCase());
       return <span key={code} className="integration-chip is-tag">
        <span>{name?code+' · '+name:code}</span>
        <button type="button" aria-label={'移除客户 '+code} onClick={()=>commitCodes(granted.filter(item=>item!==code))}>
         <X size={12} aria-hidden/>
        </button>
       </span>;
      })}
     </div>
    </div>}
   </div>
   <Field label="客户代码">
    <Textarea aria-label="客户代码" rows={4} value={text} onChange={e=>edit(e.target.value)} onBlur={()=>setDraft(null)}/>
    <small className="subtitle">可批量粘贴，每行一个。清空后保存会取消该成员的 MES 查看权限。</small>
   </Field>
  </div>
 </div>;
}

function WorkOrderStatuses({field,value,issue,onChange}:ControlProps){
 const saved=mesWorkOrderStatuses(field.value)??[];
 const selected=new Set(mesWorkOrderStatuses(value));
 const legacy=saved.filter(code=>!workOrderStatusLabels.has(code));
 const full=selected.size>=20;
 function toggle(code:number,checked:boolean){
  const next=new Set(selected);
  if(checked)next.add(code);
  else next.delete(code);
  const unchanged=saved.length===next.size&&saved.every(item=>next.has(item));
  onChange(unchanged?field.value:JSON.stringify([...next].sort((a,b)=>a-b)));
 }
 function option(code:number,label:string){
  return <label key={code} className="flex items-center gap-2">
   <input type="checkbox" checked={selected.has(code)} disabled={full&&!selected.has(code)}
    onChange={e=>toggle(code,e.target.checked)}/>
   {label}
  </label>;
 }
 return <Field label={field.label}>
  <div role="group" aria-label={field.label} className="field integration-workorder-statuses">
   <div className="integration-toggle">{Array.from(workOrderStatusLabels,([code,label])=>option(code,label))}</div>
   {legacy.length>0&&<div className="integration-stale">
    {legacy.map(code=>option(code,'旧状态码 '+code))}
    <span>当前查询选项未列出，取消勾选并保存后移除。</span>
   </div>}
   {issue?<small className="integration-field-error" role="alert">{issue}</small>
    :<small className="subtitle">{full?'最多选择 20 项，请先取消其他选项。':field.hint}</small>}
  </div>
 </Field>;
}

function SettingControl(props:ControlProps){
 const {field,value,issue,onChange}=props;
 const {label,type,hint}=field;
 const withSeconds=type==='time'&&field.key.startsWith('DOON_MES_');
 const range=numberRanges[field.key];
 if(type==='toggle')return <div className="integration-toggle">
  <label className="flex items-center gap-2">
   <input type="checkbox" aria-label={label} checked={value==='1'} onChange={e=>onChange(e.target.checked?'1':'0')}/>
   {label}
  </label>
  {issue?<small className="integration-field-error" role="alert">{issue}</small>:hint&&<small className="subtitle">{hint}</small>}
 </div>;
 if(field.key==='DOON_MES_WORKORDER_STATUSES')return <WorkOrderStatuses {...props}/>;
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
   type={type==='json'?'text':type} min={range?.[0]} max={range?.[1]} step={withSeconds?1:undefined} value={value}
   onChange={e=>{
    const input=e.target.value;
    if(type!=='time')onChange(input);
    else if(withSeconds)onChange(input.length===5?input+':00':input);
    else onChange(input.slice(0,5));
   }}
  />}
  {issue?<small className="integration-field-error" role="alert">{issue}</small>
   :field.key==='DOON_MES_BASE_URL'&&!field.options?.some(option=>option.value)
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

function groupSummary(group:string,values:Record<string,string>,members:Member[]){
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
   if(!scopes)return '授权格式异常';
   const activeIds=new Set(members.filter(m=>m.active&&m.role!=='admin'&&personnelTypeOf(m)==='internal').map(m=>m.id));
   const entries=Object.entries(scopes).filter(([,codes])=>codes.length>0);
   const activeCount=entries.filter(([id])=>activeIds.has(id)).length;
   const staleCount=entries.length-activeCount;
   return staleCount>0?activeCount+' 名成员已授权（含 '+staleCount+' 名失效）':activeCount+' 名成员已授权';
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
 const groupRefs=useRef<Record<string,HTMLDetailsElement|null>>({});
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
    }else{
     const draftEnabled=section?isEnabledValues(section.id,Object.fromEntries(section.fields.map(f=>[f.key,changes[f.key]??savedValue(f)]))):true;
     const suffix=draftEnabled?'':'（当前为停用状态，需启用并保存后生效）';
     setNotice('测试结果'+suffix+' · '+(result.message||'测试已完成'));
    }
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
   function apply(target:SettingField,val:string){
    if(val===savedValue(target))delete next[target.key];
    else next[target.key]=val;
   }
   apply(field,value);
   if(section){
    if(field.key==='DOON_MES_READONLY_ENABLED'&&value==='0'){
     const sync=section.fields.find(f=>f.key==='DOON_MES_SYNC_ENABLED');
     if(sync)apply(sync,'0');
    }
    if(field.key==='DOON_KINGDEE_READONLY_ENABLED'&&value==='0'){
     for(const depKey of ['DOON_KINGDEE_PENDING_SYNC_ENABLED','DOON_KINGDEE_SUPPLIER_SYNC_ENABLED']){
      const dep=section.fields.find(f=>f.key===depKey);
      if(dep)apply(dep,'0');
     }
    }
    if(field.key===supplierMode){
     for(const item of section.fields){
      if(!inactive(item,value))continue;
      delete next[item.key];
      if(item.key===supplierMaxRuns&&Number(item.value)>0)next[item.key]='0';
     }
     if(value==='interval')delete next[supplierMaxRuns];
    }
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
 const fieldIssues=validateDraft(section,values,changes);
 const missingStatuses=section.id==='mes'&&!mesWorkOrderStatuses(values.DOON_MES_WORKORDER_STATUSES);
 const issueKeys=Object.keys(fieldIssues);
 const [connection,...groups]=groupFields(section.fields.filter(f=>!inactive(f,values[supplierMode])));
 const history=settings.history.filter(entry=>entry.section===section.label);
 const draftEnabled=isEnabledValues(section.id,values);
 const willProbeOnSave=draftEnabled&&(!section.enabled||Object.keys(changes).some(key=>probeTriggerKeys[section.id].has(key)));

 function requestSave(){
  if(issueKeys.length){
   const firstKey=issueKeys[0];
   const firstGroup=groups.find(([,fields])=>fields.some(f=>f.key===firstKey))?.[0];
   if(firstGroup&&groupRefs.current[firstGroup])groupRefs.current[firstGroup]!.open=true;
   setError(fieldIssues[firstKey]);
   return;
  }
  setConfirmation('save');
 }

 function controls([label,fields]:[string,SettingField[]]){
  return <fieldset aria-label={label} disabled={busy} className="hf-form-grid">
   {fields.map(field=><SettingControl key={field.key} field={field} members={members} accounts={accounts}
    value={values[field.key]} issue={fieldIssues[field.key]} onChange={value=>change(field,value)}/>)}
  </fieldset>;
 }

 const saveHint=!draftEnabled
  ?'停用后保留已填参数，不删除已同步的历史数据。'
  :willProbeOnSave
   ?'保存前将自动验证连接，失败时保留原配置。'
   :'仅调整本地参数，保存后直接生效。';
 const confirmDescription={
  save:'将更新 '+section.label+' 的'+changeLabels.join('、')+'。'+saveHint,
  reset:'将移除 '+section.label+' 的网页配置，改用服务器配置。',
  rollback:'将用上一版设置替换 '+section.label+' 的当前配置。',
  discard:'将清除 '+section.label+' 未保存的修改。',
 };
 return <section data-integration-settings aria-label="集成设置" aria-busy={busy}>
  <div className="hf-row">
   <div className="hf-actions" role="group" aria-label="选择集成">
    {settings.sections.map(item=>{
     const dot=item.enabled?(item.configured?'is-active':'is-warn'):'is-off';
     return <Button key={item.id} type="button" disabled={busy}
      variant={item.id===selected?'default':'outline'} aria-pressed={item.id===selected}
      onClick={()=>switchSection(item.id)}>
      <span className={'integration-dot '+dot} aria-hidden/>
      {item.label}
     </Button>;
    })}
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
      <Button variant="outline" disabled={busy||conflict||missingStatuses} onClick={()=>void run('test')}>{pending==='test'?'测试中…':actionLabels.test}</Button>
      <Button disabled={busy||!dirty||conflict||!!fieldIssues.DOON_MES_WORKORDER_STATUSES} onClick={requestSave}>{pending==='save'?'保存中…':actionLabels.save}</Button>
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
    const hasIssue=fields.some(f=>f.key in fieldIssues);
    return <details className="integration-group" key={label} ref={el=>{groupRefs.current[label]=el;}}>
     <summary>
      <ChevronRight size={16} aria-hidden/>
      <strong>{label}</strong>
      {hasIssue?<span className="integration-field-error">有待修正项</span>
       :fields.some(f=>f.key in changes)&&<span className="integration-unsaved">未保存</span>}
      <span className="subtitle">{groupSummary(label,values,members)}</span>
     </summary>
     {controls(group)}
    </details>;
   })}
  </article>
  <details key={selected+'-history'} className="panel integration-group integration-history">
   <summary>
    <ChevronRight size={16} aria-hidden/>
    <History size={16} aria-hidden/>
    <strong>操作记录与恢复</strong>
    <span className="subtitle">{history.length?section.label+' · '+history.length+' 条记录':'暂无操作记录'}</span>
   </summary>
   <div className="hf-actions">
    <Button variant="outline" disabled={busy||dirty||conflict||!section.canRollback} onClick={()=>setConfirmation('rollback')}>{actionLabels.rollback}</Button>
    <Button variant="outline" disabled={busy||dirty||conflict||section.source!=='web'} onClick={()=>setConfirmation('reset')}>{actionLabels.reset}</Button>
   </div>
   {history.map((entry,i)=><p key={i} className="subtitle">
    {dateTime(entry.at)} · {entry.actor} · {entry.action}{entry.fields?.length?'（'+entry.fields.join('、')+'）':''}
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
