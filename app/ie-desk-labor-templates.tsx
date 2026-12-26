'use client';

import {useEffect,useRef,useState} from 'react';
import {BookOpen,Save} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {clientId} from '@/lib/client-id';
import {laborTemplateKey,type LaborTemplate,type LaborTemplates} from '@/lib/ie-labor-template';
import {ieProcessAmount,ieProcessTotal,type IeProcessGroup,type IeProcessRow} from '@/lib/ie-source-process';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import type {DeskEditorProps} from './ie-desk-types';
import {formatIeAmount} from './ie-manual-cost-cell';
import {ReadFailure,useSourcePage,useSourceRead} from './ie-quote-source-shared';
import {Field,Input,request} from './ui';

type Props={
 editor:DeskEditorProps;rows:IeProcessRow[];description:string;canEdit:boolean;complete:boolean;
 apply:(group:IeProcessGroup)=>void;
};
type Mode='save'|'load';

function previewCells(row:IeProcessRow){
 return [row.name,row.remark??'',row.price,row.factor,row.quantity,ieProcessAmount('labor',row)];
}
function Preview({rows,description}:{rows:IeProcessRow[];description:string}){
 const model=useSortedExcelColumnFilters(rows,previewCells);
 const {visible,pager}=useSourcePage(model);
 return <>
  <div className="wrap"><b>工序明细 · {rows.length} 项</b>
   <strong>合计 ¥{formatIeAmount(ieProcessTotal('labor',rows),2)} / 副</strong></div>
  {description&&<p className="hint whitespace-pre-wrap break-words">{description}</p>}
  <div className="scroll max-h-64">
   <ExcelTable filterModel={model} aria-label="模板工序预览">
    <thead><tr>{['工序 / 工艺路线','工艺分析 / 难度说明','基准人工','难度系数','次数','金额 / 副'].map(label=><th key={label}>{label}</th>)}</tr></thead>
    <tbody>{visible.map(row=><tr key={row.id}><td>{row.name}</td><td>{row.remark}</td>
     <td>{formatIeAmount(row.price)}</td><td>{row.factor}</td><td>{row.quantity}</td>
     <td>{formatIeAmount(ieProcessAmount('labor',row),2)}</td></tr>)}</tbody>
   </ExcelTable>
  </div>
  {pager}
 </>;
}

function TemplateDialog({mode,editor,rows,description,apply,close}:Props&{mode:Mode;close:(notice?:string)=>void}){
 const team=getBusinessTeamScope(),{detail,setAuxDirty}=editor;
 const saving=mode==='save',id=detail.source.id;
 const [failure,reject]=useState(''),[error,fail]=useState('');
 const {value,setValue,error:readError,retry}=useSourceRead<LaborTemplates>(
  'ie-process-settings?id='+encodeURIComponent(id)+'&laborTemplates=1',team,reject);
 const [name,setName]=useState(''),[query,search]=useState(''),[chosen,select]=useState('');
 const [busy,setBusy]=useState(false);
 const current=useRef(true),locked=useRef(false);
 useEffect(()=>{
  current.current=true;setAuxDirty(true);
  return ()=>{current.current=false;setAuxDirty(false);};
 },[setAuxDirty]);
 const items=value?.items??[];
 const words=query.trim().split(/\s+/).map(laborTemplateKey);
 const matches=items.filter(item=>words.every(word=>laborTemplateKey(item.name).includes(word)||laborTemplateKey(item.customerCode).includes(word)));
 const selected=matches.find(item=>item.id===chosen);
 const prior=items.find(item=>item.canManage&&laborTemplateKey(name)===laborTemplateKey(item.name));
 const active=()=>current.current&&team===getBusinessTeamScope();
 async function save(remove?:LaborTemplate){
  if(!active()||!value?.canEdit||locked.current||editor.saving)return;
  const target=remove??prior;
  if(target&&(!target.canManage||!window.confirm(remove?
   '删除模板「'+remove.name+'」？已载入的报价保持不变。':'用当前全部工序覆盖模板「'+target.name+'」？已载入的报价保持不变。')))return;
  locked.current=true;setBusy(true);fail('');
  try{
   const data:LaborTemplates=await request('ie-process-settings-save',{
    id,basisKey:detail.basisKey,action:'laborTemplate',templateId:target?.id,version:target?.version??0,
    ...(remove?{remove:true}:{name:name.trim(),description,
     rows:rows.map(({id,name,remark,price,factor,grade,quantity})=>({id,name,remark,price,factor,grade,quantity}))})
   });
   if(!active())return;
   if(remove){setValue(data);select('');}
   else close('已保存模板「'+name.trim()+'」。');
  }catch(cause){
   if(!active())return;
   fail(cause instanceof Error?cause.message:'模板保存失败，请重试。');
   if([401,403,409].includes((cause as {status?:number}).status??0)){select('');retry();}
  }finally{
   locked.current=false;if(active())setBusy(false);
  }
 }
 function load(){
  if(!active()||!selected||locked.current||editor.saving)return;
  apply({description:selected.description,rows:selected.rows.map(row=>({...row,id:clientId()})),manual:false});
  close('已载入「'+selected.name+'」，按工序明细重新核算。');
 }
 const disabled=busy||editor.saving;
 return <Dialog open onOpenChange={open=>{if(!open&&!locked.current)close();}}>
  <DialogContent className="ie-desk desk-dialog desk-sheet-dialog ie-desk-process-picker" showCloseButton={!busy}>
   <DialogHeader>
    <DialogTitle>{saving?'存为直接人工模板':'直接人工模板库'}</DialogTitle>
    <DialogDescription>{saving?'保存全部工序和工艺说明，供后续报价使用。手动核定的合计和附件不存入模板。':
     '按模板名称搜索，选择后可预览工序。载入后仍可逐行调整。'}</DialogDescription>
   </DialogHeader>
   {failure||readError?<ReadFailure message={failure||readError} retry={()=>{reject('');retry();}}/>:
    !value?<p role="status">正在读取模板库…</p>:saving?<div className="stack">
     <Field label="模板名称"><Input aria-label="模板名称" maxLength={120} placeholder="例如，板材全框常规工序"
      value={name} disabled={busy} onChange={e=>{setName(e.target.value);fail('');}}/></Field>
     {!value.canEdit&&<p role="alert">当前账号没有维护模板的权限。</p>}
     {prior&&<p className="hint">当前客户已有同名模板。可换个名称另存，或确认覆盖原模板。</p>}
     <Preview rows={rows} description={description}/>
    </div>:<div className="desk-labor-library">
     <div className="stack">
      <Input aria-label="搜索模板" placeholder="模板名称、客户编码" type="search" value={query} disabled={busy}
       onChange={e=>{search(e.target.value);select('');fail('');}}/>
      <div className="ie-desk-process-options">
       {matches.map(item=><button type="button" key={item.id} aria-label={item.name} aria-pressed={chosen===item.id}
        disabled={busy} onClick={()=>{select(item.id);fail('');}}>
        <span>{item.name}<small>{item.rows.length} 道工序 · {item.customerCode}</small></span>
        <strong>¥{formatIeAmount(ieProcessTotal('labor',item.rows),2)}</strong>
       </button>)}
       {!matches.length&&<p role="status">{items.length?'没有匹配的模板。':'暂无模板。填好工序后，点「存为模板」。'}</p>}
      </div>
     </div>
     {selected?<div className="stack">
      <Preview key={selected.id} rows={selected.rows} description={selected.description}/>
      <p className="desk-note">确认后将替换本单直接人工的 {rows.length} 道工序及工艺说明，改为按明细合计。</p>
     </div>:<p className="hint">选择模板查看工序和单副人工费。</p>}
    </div>}
   {error&&<p role="alert">{error}</p>}
   <DialogFooter className="flex-wrap">
    {!saving&&selected?.canManage&&<Button type="button" variant="outline" className="mr-auto" disabled={disabled}
     onClick={()=>void save(selected)}>删除模板</Button>}
    <Button type="button" variant="outline" disabled={busy} onClick={()=>close()}>取消</Button>
    {saving?<Button type="button" disabled={disabled||!value?.canEdit||!name.trim()} onClick={()=>void save()}>
     {busy?'保存中…':prior?'覆盖同名模板':'保存模板'}</Button>:
     <Button type="button" disabled={disabled||!selected} onClick={load}>确认载入</Button>}
   </DialogFooter>
  </DialogContent>
 </Dialog>;
}

export function LaborTemplateTools(props:Props){
 const [mode,open]=useState<Mode>(),[notice,report]=useState('');
 const {complete}=props;
 return <>
  <button type="button" className="small soft" onClick={()=>{report('');open('load');}}>
   <BookOpen size={15}/>模板库</button>
  {props.canEdit&&<button type="button" className="small" disabled={!complete}
   title={complete?'保存全部工序和工艺说明':'请先补齐工序名称、基准人工、难度系数和次数'}
   onClick={()=>{report('');open('save');}}><Save size={15}/>存为模板</button>}
  {notice&&<span className="hint" role="status">{notice}</span>}
  {mode&&<TemplateDialog {...props} mode={mode} close={message=>{open(undefined);report(message??'');}}/>}
 </>;
}
