'use client';
import {useLayoutEffect,useRef,useState} from 'react';
import {Save} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import type {CustomerAccount} from '@/lib/domain';
import type {CustomerDirectory} from '@/lib/customer-directory';
import {customerDirectoryGrades} from '@/lib/customer-directory-fields';
import {sourceCode,type MasterRights} from '@/lib/customer-directory-page';
import {workflowToday,type CustomerProfileData} from '@/lib/customer-workflow';
import type {PaymentTermsFeed} from '@/lib/payment-terms';
import type {Data} from './workspace';
import {Input} from './ui';
import {CustomerTeamFields,customerTeamPayload,type CustomerTeamDraft} from './customer-team-fields';
import {CustomerWorkflowCreateFields,focusCustomerEditor,type CustomerWorkflowFeed,workflowRequest,unconfirmedWrite} from './customer-workflow-panel';
import {readCustomerPage} from './use-customer-directory-page';

const directoryKeys=['country','grade','gradeStatus','qualityGrade','productDifficulty','bucket','focus','registeredOn','handoffOn','defaultPaymentTermId'] as const;
function payloadFor(edit:CustomerTeamDraft,baseline:CustomerTeamDraft,admin:boolean,workflow?:{profile:CustomerProfileData}){
 const teams=admin?Object.fromEntries(Object.entries(customerTeamPayload(edit)).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(baseline[key as keyof CustomerTeamDraft])||(key!=='serviceMemberIds'&&edit.salesName!==baseline.salesName)||(key!=='salesMemberIds'&&edit.serviceName!==baseline.serviceName))):{};
 return {id:edit.id,expectedVersion:edit.version,createOnly:!edit.id,customer:edit.customer||'',customerCode:edit.customerCode||'',salesName:edit.salesName||'',serviceName:edit.serviceName||'',pmcName:edit.pmcName||'',notes:edit.notes||'',active:edit.active!==false,directory:Object.fromEntries(directoryKeys.filter(key=>Object.prototype.hasOwnProperty.call(edit.directory||{},key)).map(key=>[key,edit.directory![key]])),...teams,...(workflow?{workflow}:{})};
}

type CustomerEditorProps={
 data:Data;
 liveEdit?:CustomerAccount;
 baseline:CustomerTeamDraft;
 busy:boolean;
 working:boolean;
 setWorking:(working:boolean)=>void;
 setError:(message:string)=>void;
 onDirtyChange:(dirty:boolean)=>void;
 editRights?:MasterRights;
 canSave:boolean;
 permissionLoading:boolean;
 paymentTerms?:PaymentTermsFeed;
 specificTeam:boolean;
 refresh:()=>Promise<void>;
 onSaved:(customer:CustomerAccount,message:string)=>void;
 onDiscard:(pending:boolean)=>void;
};

export default function CustomerEditor({data,liveEdit,baseline,busy,working,setWorking,setError,onDirtyChange,editRights,canSave,permissionLoading,paymentTerms,specificTeam,refresh,onSaved,onDiscard}:CustomerEditorProps){
 const workingRef=useRef(false);
 const [edit,setEdit]=useState(baseline),[newProfile,setNewProfile]=useState<CustomerProfileData>({});
 const [pendingSave,setPendingSave]=useState<ReturnType<typeof payloadFor>|null>(null);
 const stale=!!edit.id&&(!liveEdit||liveEdit.version!==edit.version);
 const disabled=busy||working||!!pendingSave||!canSave;
 const dirty=!!pendingSave||JSON.stringify(edit)!==JSON.stringify(baseline)||(!edit.id&&Object.keys(newProfile).length>0);
 const today=workflowToday();
 // 连续输入并按 Esc 时，关闭回调必须先看到最新的草稿状态。
 useLayoutEffect(()=>{
  onDirtyChange(dirty);
  return ()=>onDirtyChange(false);
 },[dirty,onDirtyChange]);
 function meta<K extends keyof CustomerDirectory>(key:K,value:CustomerDirectory[K]){
  setEdit(current=>({...current,directory:{...current.directory,[key]:value}}));
 }
 async function save(){
  if(workingRef.current||pendingSave||!canSave||stale||!dirty||!edit.customer?.trim())return;
  const workflow=!edit.id&&Object.keys(newProfile).length?{profile:newProfile}:undefined;
  const payload=payloadFor(edit,baseline,!!editRights?.responsibility||!edit.id,workflow);
  workingRef.current=true;setWorking(true);setError('');
  try{
   const result=await workflowRequest('customer-save',payload);
   if(!result.item?.id||!Number.isInteger(result.item.version))throw new Error('服务器未返回完整的保存结果。');
   onSaved(result.item,'客户已保存');
   await refresh();
  }catch(e){
   const failure=e as Error&{status?:number};
   setError(failure.message);
   if(unconfirmedWrite(failure))setPendingSave(payload);
   else if(failure.status===409||failure.status===403)await refresh();
  }
  finally{workingRef.current=false;setWorking(false);}
 }
 async function verifySave(){
  if(!pendingSave||workingRef.current)return;workingRef.current=true;setWorking(true);setError('');
  try{
   const fresh=await readCustomerPage(pendingSave.id?{id:pendingSave.id}:{exactName:pendingSave.customer},data.me.id);
   const item=fresh.filtered===1?fresh.customerAccounts[0]:undefined;
   const matches=!!item&&Object.entries(pendingSave).every(([key,value])=>{
    if(['id','expectedVersion','createOnly','workflow'].includes(key))return true;
    if(key==='directory')return Object.entries(value||{}).every(([k,v])=>JSON.stringify(item.directory?.[k as keyof CustomerDirectory])===JSON.stringify(typeof v==='string'?v.trim():v));
    if(value===null)return item[key as keyof CustomerAccount]===undefined;
    return JSON.stringify(item[key as keyof CustomerAccount])===JSON.stringify(typeof value==='string'&&key!=='notes'?value.trim():value);
   });
   if(matches&&item&&pendingSave.workflow){const check:CustomerWorkflowFeed=await workflowRequest('customer-workflow-data?customerId='+encodeURIComponent(item.id));const wf=pendingSave.workflow;if(Object.entries(wf.profile).some(([key,value])=>check.profile.fields[key as keyof CustomerProfileData]!==value))throw new Error('主档已找到，但补充资料尚未完成核实，请保留此页并联系管理员核对。');}
   if(!matches)throw new Error('当前客户记录与本次提交尚不一致，结果不能确定。请核对最新清单；本页不会自动重复写入或覆盖。');
   onSaved(item!,'已核实客户资料');await refresh();
  }catch(e){setError((e as Error).message);}finally{workingRef.current=false;setWorking(false);}
 }

 return <>
  <div className="directory-sheet-body">
  {!permissionLoading&&!canSave&&<p className="directory-warning" role="alert">当前账号已无编辑权限。</p>}
  {pendingSave&&<div className="directory-warning" role="status">上次保存结果未确认，请先核实。<Button variant="outline" disabled={working} onClick={verifySave}>核实上次保存结果</Button></div>}{stale&&<p className="directory-warning" role="alert">资料已更新，请保留本次修改后重新打开客户。</p>}
  {edit.id&&!editRights?.master&&<p className="directory-note">客户名称和编号只读</p>}
  {!edit.id&&specificTeam&&<p className="directory-note">新客户保存后可在“全部授权组”查看。</p>}
  <fieldset ref={focusCustomerEditor} disabled={disabled} className="directory-form">
   {(['customer','customerCode'] as const).map(key=><label key={key}>{key==='customer'?'客户名称 *':'客户编号'}<Input aria-label={key==='customer'?'客户名称':'客户编号'} disabled={!!edit.id&&!editRights?.master} maxLength={key==='customer'?120:80} value={edit[key]||''} onChange={e=>setEdit({...edit,[key]:e.target.value})}/>
    {key==='customerCode'&&liveEdit&&!liveEdit.customerCode&&sourceCode(liveEdit)&&<small>来源编号 {sourceCode(liveEdit)} 待核查，填写后清单将显示正式编号。</small>}
   </label>)}
   <label>默认付款条件<select aria-label="默认付款条件" disabled={!paymentTerms||paymentTerms.capabilities.readOnly} value={edit.directory?.defaultPaymentTermId||''} onChange={e=>meta('defaultPaymentTermId',e.target.value)}><option value="">待完善（尚未选择）</option>{paymentTerms?.terms.filter(t=>t.status==='active'||t.id===edit.directory?.defaultPaymentTermId).map(t=><option key={t.id} value={t.id} disabled={t.status!=='active'}>{t.name} · V{t.termVersion}{t.status!=='active'?' · 已停用':''}</option>)}</select></label>
   <label>国家 / 市场<Input aria-label="国家或市场" maxLength={160} value={edit.directory?.country||''} onChange={e=>meta('country',e.target.value)}/></label>
   <label>客户等级<select aria-label="客户等级" disabled={!editRights?.directory} value={edit.directory?.grade||'待核查'} onChange={e=>setEdit({...edit,directory:{...edit.directory,grade:e.target.value as CustomerDirectory['grade'],gradeStatus:e.target.value==='待核查'?'待确认':'人工设置'}})}>{customerDirectoryGrades.map(v=><option key={v}>{v}</option>)}</select></label>
   {(['qualityGrade','productDifficulty'] as const).map(key=><label key={key}>{key==='qualityGrade'?'品质等级':'产品难度'}<Input aria-label={key==='qualityGrade'?'品质等级':'产品难度'} disabled={!editRights?.directory} maxLength={80} placeholder="待核查" value={edit.directory?.[key]||''} onChange={e=>meta(key,e.target.value)}/></label>)}
   <label>所在清单<select aria-label="所在清单" value={edit.directory?.bucket||'待核查'} onChange={e=>meta('bucket',e.target.value as CustomerDirectory['bucket'])}>{['待核查','潜力／在谈','现有合作',...(edit.directory?.bucket==='搁置与公海'?['搁置与公海']:[])].map(v=><option key={v}>{v}</option>)}</select></label>
   <label>重点标记<select aria-label="重点标记" disabled={!editRights?.directory} value={edit.directory?.focus===true?'yes':edit.directory?.focus===false?'no':'unknown'} onChange={e=>meta('focus',e.target.value==='unknown'?null:e.target.value==='yes')}><option value="unknown">待核查</option><option value="yes">重点关注</option><option value="no">常规</option></select></label>
   {(['registeredOn','handoffOn'] as const).map(key=><label key={key}>{key==='registeredOn'?'原始建档日期（可选）':'移交日期（可选）'}<Input aria-label={key==='registeredOn'?'原始建档日期':'移交日期'} type="date" max={today} value={edit.directory?.[key]||''} onInput={e=>meta(key,e.currentTarget.value)} onChange={e=>meta(key,e.target.value)}/></label>)}
   {(['salesName','serviceName','pmcName'] as const).map(key=><label key={key}>{{salesName:'客户经理',serviceName:'客服',pmcName:'PMC'}[key]}<Input aria-label={{salesName:'客户经理',serviceName:'客服负责人',pmcName:'PMC负责人'}[key]} disabled={!editRights?.responsibility||!edit.id&&data.me.role!=='admin'} maxLength={80} value={edit[key]||''} onChange={e=>setEdit({...edit,[key]:e.target.value})}/></label>)}
   <label>客户状态<select aria-label="客户状态" disabled={!editRights?.activation} value={edit.active===false?'inactive':'active'} onChange={e=>setEdit({...edit,active:e.target.value==='active'})}><option value="active">启用</option><option value="inactive">停用（保留历史）</option></select></label>
   <label className="directory-wide">备注与待核查事项<Textarea aria-label="客户备注" maxLength={1000} rows={4} value={edit.notes||''} onChange={e=>setEdit({...edit,notes:e.target.value})}/></label>
   <div className="directory-wide">
    {data.me.role==='admin'?<CustomerTeamFields edit={edit} members={data.members} onChange={setEdit} disabled={disabled}/>:edit.id&&editRights?.responsibility?<fieldset disabled={disabled}><legend>客户协作成员</legend>{(['salesMemberIds','serviceMemberIds'] as const).map(key=><div key={key}><b>{key==='salesMemberIds'?'业务协作':'客服协作'}</b>{data.members.filter(m=>m.active&&(key==='salesMemberIds'?m.role==='sales':['sales','clerk','pmc'].includes(m.role))).map(member=><label key={member.id}><input type="checkbox" checked={!!edit[key]?.includes(member.id)} disabled={!!baseline[key]?.includes(member.id)} onChange={e=>setEdit({...edit,[key]:e.target.checked?[...(edit[key]||[]),member.id]:(edit[key]||[]).filter(id=>id!==member.id)})}/>{member.name}</label>)}</div>)}</fieldset>:null}
   </div>
  </fieldset>
  {!edit.id&&<CustomerWorkflowCreateFields values={newProfile} onChange={setNewProfile} disabled={disabled}/>}
  </div>
  <footer className="directory-sheet-footer">
   <Button type="button" disabled={disabled||stale||!edit.customer?.trim()||!dirty} onClick={save}><Save/>{working?'保存中…':'保存客户'}</Button>
   <Button type="button" variant="outline" disabled={working} onClick={()=>onDiscard(!!pendingSave)}>放弃本次编辑</Button>
  </footer>
 </>;
}
