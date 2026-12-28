'use client';
import {srmFileLabel} from '@/lib/srm-contract';
import {clientId} from '@/lib/client-id';

import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Save,Send,Trash2,Undo2,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import type {SrmFile,SrmPublication,SrmPublishInput,SrmStaffDraftInput} from '@/lib/srm-contract';
import {Field,Input,request} from './ui';
import {checkedItems,loadSheet,omitBlankSrmItems,publishPayload,removeSrmItem,SrmInputError,type SrmRow,type SrmSheet,type SrmStaffView} from './ie-srm-model';
import {useDeskFiles} from './ie-desk-files';
import {IeSrmTable} from './ie-srm-table';
import {Distribution,PublicationPreview} from './ie-srm-distribution';

type BasicsProps={
 sheet:SrmSheet;change:(patch:Partial<SrmSheet>)=>void;view:SrmStaffView;
 remove:(item:SrmRow)=>void;issue?:SrmInputError;errorId:string;
};
function Basics({sheet,change,view,remove,issue,errorId}:BasicsProps){
 const {preview}=view;
 const legacy=sheet.items.some(item=>item.files.length);
 const focusIssue=useCallback((input:HTMLInputElement|null)=>{
  if(!input||!issue)return;
  input.focus({preventScroll:true});
  input.scrollIntoView({block:'center',inline:'nearest'});
 },[issue]);
 const validation=(field:SrmInputError['field'],item?:SrmRow)=>
  issue?.field===field&&issue.materialId===item?.materialId?
   {'aria-invalid':true,'aria-describedby':errorId,ref:focusIssue}:undefined;
 const update=(item:SrmRow,fields:Partial<SrmRow>)=>{
  change({items:sheet.items.map(row=>row===item?{...item,...fields}:row)});
 };
 function removeFile(row:SrmRow,file:SrmFile){
  change({
   items:sheet.items.map(item=>item===row?{...item,files:item.files.filter(f=>f.id!==file.id)}:item),
   recipients:sheet.recipients.map(target=>({...target,lines:target.lines.map(line=>
    line.materialId===row.materialId?{...line,fileIds:line.fileIds.filter(id=>id!==file.id)}:line)}))
  });
 }
 return <>
  <div className="ie-srm-fields">
   <Field label="询价标题" wrapLabel><Input {...validation('title')} aria-label="询价标题" placeholder="填写可对外显示的标题" value={sheet.title} maxLength={120}
    onChange={event=>change({title:event.target.value})}/></Field>
   <Field label="报价截止时间 · 北京时间" wrapLabel><Input {...validation('deadline')} aria-label="报价截止时间" type="datetime-local" value={sheet.deadline}
    onChange={event=>change({deadline:event.target.value})}/></Field>
   <Field label="整单报价口径" wrapLabel><select aria-label="整单报价口径" value={sheet.tax} onChange={event=>change({tax:event.target.value==='13'?13:0})}>
    <option value={13}>人民币 · 含税 13%</option><option value={0}>人民币 · 未税</option>
   </select></Field>
   <Field label="运费承担" wrapLabel><Input {...validation('freight')} aria-label="运费承担" placeholder="明确是否包含运费" maxLength={150} value={sheet.freight}
    onChange={event=>change({freight:event.target.value})}/></Field>
   <Field label="交期起算点" wrapLabel><Input {...validation('leadStart')} aria-label="交期起算点" placeholder="如收到订单之日" maxLength={150} value={sheet.leadStart}
    onChange={event=>change({leadStart:event.target.value})}/></Field>
   <Field label="对外说明" wrapLabel><Input aria-label="对外说明" placeholder="选填" value={sheet.note} maxLength={1000}
    onChange={event=>change({note:event.target.value})}/></Field>
  </div>
  <p className="hint">全空行会自动跳过。不询价的物料可删除或在下一步不勾选，原报价表不变。下一步可按供应商勾选本单已上传的附件。</p>
  {!sheet.items.length?<p className="desk-note warning" role="alert">本次询价至少保留一项物料，请撤销删除或返回配件列表重新勾选。</p>:
  <IeSrmTable label="对外询价物料" records={sheet.items} reveal={issue} actions={[legacy?6:5]}
   headings={['对外名称','规格与材质','需求量','单位','加工要求',...(legacy?['原有附件']:[]),'操作']}
   row={(item,index)=>({
    key:item.materialId,values:[item.name,item.spec,item.qty===''?null:Number(item.qty),item.unit,item.requirement,...(legacy?[item.files.map(f=>f.name).join(' ')]:[])],
    cells:[
     <Input {...validation('name',item)} aria-label={'对外名称 '+item.name} maxLength={240} value={item.name} onChange={e=>update(item,{name:e.target.value})}/>,
     <Input aria-label={'规格 '+item.name} maxLength={1000} value={item.spec} onChange={e=>update(item,{spec:e.target.value})}/>,
     <Input {...validation('qty',item)} aria-label={'需求量 '+item.name} inputMode="decimal" value={item.qty} onChange={e=>update(item,{qty:e.target.value})}/>,
     item.unit,
     <Input aria-label={'加工要求 '+item.name} maxLength={1000} value={item.requirement} onChange={e=>update(item,{requirement:e.target.value})}/>,
     ...(legacy?[<div className="ie-srm-files">
      {item.files.map(f=><div key={f.id} className="btnrow">
       <Button type="button" className="small link" onClick={()=>preview(f)}>{srmFileLabel(f.name)}</Button>
       <Button type="button" className="small flat" aria-label={'移除 '+f.name} onClick={()=>removeFile(item,f)}><X size={14}/></Button>
      </div>)}
     </div>]:[]),
     <Button type="button" className="small flat ie-srm-delete" aria-label={'删除第 '+(index+1)+' 行 '+(item.name.trim()||'空白物料')}
      title="仅从本次询价删除" onClick={()=>remove(item)}><Trash2 size={14}/>删除</Button>
    ]
   })}/>}
 </>;
}

function start(view:SrmStaffView,reset:boolean){
 try{return {sheet:loadSheet(view,reset)};}
 catch(cause){return {error:cause instanceof Error?cause.message:'无法读取已保存的询价草稿。'};}
}

export function IeSrmCompose(view:SrmStaffView&{error:string}){
 const {data:{suppliers,staffDraft},editor:{detail:{source},setAuxDirty,auxDirty},busy,close,fail,run}=view;
 const files=useDeskFiles(view.editor.detail);
 const [model,setModel]=useState(()=>start(view,false));
 const [step,setStep]=useState<0|1|2>(0),[version,setVersion]=useState(staffDraft.version);
 const [confirmed,setConfirmed]=useState<string[]>([]),[payload,setPayload]=useState<SrmPublishInput>();
 const [notice,setNotice]=useState(staffDraft.draft!==null?'已载入本款上次保存的 SRM 询价草稿。':'');
 const [beforeRemoval,setBeforeRemoval]=useState<SrmSheet>();
 const [issue,setIssue]=useState<SrmInputError>();
 const errorId=useId();
 const activeStep=useRef<HTMLSpanElement>(null);
 useEffect(()=>{
  if(step===0)return;
  activeStep.current?.focus({preventScroll:true});
  activeStep.current?.scrollIntoView({block:'nearest'});
 },[step]);
 const sheet=model.sheet;
 const attachments=sheet?.recipients.flatMap(r=>r.deskFiles??[])??[];
 const invalid=attachments.filter(ref=>!files.items?.some(item=>
  item.id===ref.id&&item.digest===ref.digest&&item.version===ref.version));
 useEffect(()=>{
  if(step!==2||!invalid.length)return;
  setStep(1);setConfirmed([]);setPayload(undefined);
  fail('本单附件不可用，请重新读取并核对分发范围。');
 },[step,invalid.length,fail]);
 function change(patch:Partial<SrmSheet>){
  if(!sheet)return;
  setBeforeRemoval(undefined);setIssue(undefined);
  setModel({sheet:{...sheet,...patch}});setAuxDirty(true);setPayload(undefined);setConfirmed([]);setNotice('');fail('');
 }
 function remove(item:SrmRow){
  if(!sheet)return;
  change(removeSrmItem(sheet,item.materialId));
  setBeforeRemoval(sheet);
 }
 function reset(){
  if(!window.confirm('重新按本次勾选制单？原草稿会在再次保存或发布后替换。'))return;
  setBeforeRemoval(undefined);setIssue(undefined);
  setModel(start(view,true));setAuxDirty(true);setPayload(undefined);setConfirmed([]);setStep(0);fail('');setNotice('');
 }
 function save(){
  if(!sheet?.items.length)return;
  setIssue(undefined);
  const draft=omitBlankSrmItems(sheet);
  if(!draft.items.length){fail('没有可保存的物料，请至少填写一项。');return;}
  run(async active=>{
   const input:SrmStaffDraftInput={sourceId:source.id,draft,version};
   const saved:SrmStaffDraftInput=await request('ie-srm-draft',input);
   if(!active())return;
   if(saved.sourceId!==source.id||!(saved.version>version))throw Error('请重新读取询价草稿核对保存结果。');
   setModel({sheet:draft});
   setVersion(saved.version);setAuxDirty(false);setBeforeRemoval(undefined);
   setNotice('已保存为草稿，供应商暂不可见。');
  });
 }
 function advance(){
  if(!sheet)return;
  try{
   fail('');setIssue(undefined);
   if(step===0){
    const checked=checkedItems(sheet);
    if(checked.sheet!==sheet)change(checked.sheet);
    setStep(1);
    return;
   }
   if(invalid.length)throw Error(files.items?'已选附件已移除或变更，请移除失效选择后重新核对。':'请等本单附件读取完成后再核对。');
   setPayload(publishPayload(sheet,suppliers,source.id,version,clientId()));
   setStep(2);
  }catch(cause){
   if(cause instanceof SrmInputError){setIssue(cause);setStep(0);}
   fail(cause instanceof Error?cause.message:'请检查发布信息。');
  }
 }
 function publish(){
  if(!payload||confirmed.length!==payload.recipients.length)return;
  run(async active=>{
   const saved:SrmPublication=await request('ie-srm-publish',payload);
   if(!active())return;
   if(!saved.rfqNo||saved.invitations?.length!==payload.recipients.length)
    throw Error('未收到完整发布结果，请到 SRM 收件核对。');
   close('已发布 '+saved.rfqNo+'，邀请 '+saved.invitations.length+' 家企业。可在「SRM 收件」跟踪。');
  });
 }
 if(!sheet)return <>
  <p role="alert" className="desk-note warning">{model.error}</p>
  <div className="btnrow">
   {staffDraft.draft!==null&&<Button type="button" onClick={reset}>按本次勾选重新制单</Button>}
   <Button type="button" onClick={()=>close()}>返回核对配件</Button>
  </div>
 </>;
 const outgoingCount=step===1?new Set(sheet.recipients.flatMap(r=>r.lines.map(line=>line.materialId))).size:payload?.items.length;
 const itemSummary=(step===0?'':'本次外发 '+outgoingCount+' / ')+sheet.items.length+' 项物料';
 return <fieldset className="desk-edit stack" disabled={busy} aria-busy={busy}>
  <div className="wrap">
   <div className="btnrow" aria-label="发布步骤">
    {['核对需求','逐家分发','发布预览'].map((name,index)=>
     <span className={index===step?'tag':'tag g'} key={name} ref={index===step?activeStep:null}
      tabIndex={-1} aria-current={index===step?'step':undefined}>{index+1}　{name}</span>)}
   </div>
   {step===0&&staffDraft.draft!==null&&<Button type="button" className="link small" onClick={reset}>按本次勾选重新制单</Button>}
  </div>
  {step===0&&notice&&!view.error&&<p role="status" className="desk-note">{notice}</p>}
  {step===0&&<Basics sheet={sheet} change={change} view={view} remove={remove} issue={issue} errorId={errorId}/>}
  {step===1&&files.items&&!!invalid.length&&<div role="alert" className="desk-note warning wrap">
   已选附件已移除或变更，请重新核对。
   <Button type="button" className="small" onClick={()=>change({recipients:sheet.recipients.map(r=>({
    ...r,deskFiles:r.deskFiles?.filter(f=>!invalid.includes(f))
   }))})}>移除失效选择</Button>
  </div>}
  {step===1&&<Distribution files={files} sheet={sheet} change={change} view={view}/>}
  {step===2&&payload&&<PublicationPreview files={files} sheet={sheet} view={view} confirmed={confirmed} setConfirmed={setConfirmed}/>}
  {files.dialog}
  <div className="wrap ie-srm-footer">
   {view.error?<p className="ie-srm-error" role="alert" id={errorId}>{view.error}</p>:
    <small role="status">{busy?'正在处理，请稍候…':itemSummary+' · 已选 '+sheet.recipients.length+' 家企业'}</small>}
   <div className="btnrow">
    {step===0&&beforeRemoval&&<Button type="button" className="small flat" onClick={()=>change(beforeRemoval)}><Undo2 size={14}/>撤销删除</Button>}
    {step>0&&<Button type="button" onClick={()=>{setStep(step===2?1:0);setConfirmed([]);fail('');}}><ArrowLeft size={15}/>上一步</Button>}
    {step<2?<><Button type="button" disabled={!sheet.items.length||(!auxDirty&&staffDraft.draft!==null)} onClick={save}><Save size={15}/>保存询价草稿</Button>
     <Button type="button" className="primary" disabled={!sheet.items.length} onClick={advance}>{step===0?'分配给企业':'预览分发内容'}<ArrowRight size={15}/></Button></>:
     <Button type="button" className="primary" disabled={!payload||!!invalid.length||confirmed.length!==sheet.recipients.length} onClick={publish}>
      <Send size={15}/>确认发布给 {sheet.recipients.length} 家企业
     </Button>}
   </div>
  </div>
 </fieldset>;
}
