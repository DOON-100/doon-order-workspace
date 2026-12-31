'use client';

import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Check,Plus,Undo2,X} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {deskModelKey,deskRef,type DeskList} from '@/lib/ie-desk-management';
import {colorText as label} from '@/lib/ie-desk-colors';
import type {IeSourceSummary as Color} from '@/lib/ie-quote-source';
import {useDeskChange} from './ie-desk-change';

type Context={
 active?:Color;siblings:Color[];list:DeskList|null;saving:boolean;setSaving:(value:boolean)=>void;
 select:(id:string)=>void;add:()=>void;refresh:(id:string)=>void;
};
type Message={text:string;removed?:Color;reopen?:boolean};
const title=(row:Color)=>label(row)||row.drawingNo||'未填色号';
const hint=(row:Color)=>row.color!==label(row)?' · 业务色号 '+row.color:'';
const pending='请先保存或取消当前修改，再操作配色。';

// 切色会重建核价表。将删除回执保存在工作台，最后一个配色删除后仍可撤销。
export function useDeskColors({active,siblings,list,saving,setSaving,select,add,refresh}:Context){
 const {apply,failure,setFailure}=useDeskChange(setSaving);
 const [message,setMessage]=useState<Message>();
 const [remove,setRemove]=useState<Color>();
 const focus=useRef('');
 const takeFocus=useCallback(()=>{
  const id=focus.current;focus.current='';
  return id;
 },[]);
 const deleted=list?.canManage&&message?.removed&&list.deleted?.find(v=>v.id===message.removed?.id);
 const replacement=deleted&&message?.removed&&siblings.find(row=>
  row.colorLabel===(message.removed?.colorLabel??deleted.color)&&row.customerAccountId===message.removed?.customerAccountId&&
  deskModelKey(row.model)===deskModelKey(deleted.model));
 function done(id:string,text:string,focusId:string,removed?:Color){
  setMessage({text,removed,reopen:removed?.id===active?.id});
  focus.current=focusId;refresh(id);
 }
 async function archive(){
  if(!remove||!active||!list?.canManage||saving)return;
  const result=await apply({action:'archive',target:deskRef(remove)});
  if(!result)return;
  const i=siblings.findIndex(row=>row.id===remove.id);
  const next=remove.id===active.id?siblings[i+1]??siblings[i-1]:active;
  setRemove(undefined);
  done(next?.id??'','已删除配色 '+remove.model+' / '+title(remove)+'。',next?.id??'',remove);
 }
 async function restore(){
  if(!deleted||!message?.removed||saving)return;
  const prior=deskRef(message.removed);
  if(deleted.profileVersion!==prior.profileVersion+1||deleted.version!==prior.version||deleted.draftVersion!==prior.draftVersion){
   setFailure('已删除的配色发生变化，请在数据管理中重新核对。');return;
  }
  const result=await apply({action:'undelete',target:deskRef(deleted)});
  if(result)done(message.reopen||!active?deleted.id:active.id,'已恢复配色 '+title(message.removed)+'。',deleted.id);
 }
 const tabs=(changed:boolean)=>active&&<ColorTabs active={active} siblings={siblings} canManage={!!list?.canManage}
  select={select} add={add} saving={saving} changed={changed} takeFocus={takeFocus} fail={setFailure}
  remove={row=>{setFailure('');setRemove(row);}}
  rename={async(row,color)=>{
   const result=await apply({action:'renameColor',target:deskRef(row),color});
   if(result)done(active.id,'配色 '+title(row)+' 已改名为 '+color+'。',row.id);
  }}
  order={async(rows,to)=>{
   const result=await apply({action:'orderColors',targets:rows.map(deskRef),orderVersion:active.orderVersion??0});
   if(result)done(active.id,'配色 '+title(rows[to])+' 已移至第 '+(to+1)+' 位。',rows[to].id);
  }}/>;
 const feedback=(changed:boolean)=>remove&&list?.canManage?
  <Dialog open onOpenChange={open=>{if(!open&&!saving){setRemove(undefined);setFailure('');}}}>
   <DialogContent className="ie-desk desk-dialog desk-color-confirm" showCloseButton={!saving}>
    <DialogHeader>
     <DialogTitle>删除配色</DialogTitle>
     <DialogDescription>确认删除「{remove.customerCode} · {remove.model} · {title(remove)}{hint(remove)}」？</DialogDescription>
    </DialogHeader>
    <p>仅移除此配色，其他配色不受影响。报价、附件和历史版本会保留，可在「数据管理 → 已删除配色」中恢复。</p>
    {(failure||changed)&&<span role="alert" className="desk-error">{failure||pending}</span>}
    <DialogFooter>
     <button type="button" disabled={saving} onClick={()=>{setRemove(undefined);setFailure('');}}>取消</button>
     <button type="button" disabled={saving||changed} className="desk-color-danger" onClick={archive}>确认删除</button>
    </DialogFooter>
   </DialogContent>
  </Dialog>:
  list&&(failure||message)&&<div className={'wrap desk-feedback'+(failure?'':' desk-imported')}>
   <span role={failure?'alert':'status'}>{failure||message?.text}
    {!failure&&replacement&&<>业务色号 {replacement.color} 已补位为 {label(replacement)}。</>}
   </span>
   <div className="btnrow">
    {deleted&&<button type="button" className="small" disabled={saving||changed} onClick={restore}><Undo2 size={15}/>撤销删除</button>}
    <button type="button" className="small flat" onClick={()=>{setFailure('');setMessage(undefined);}}>知道了</button>
   </div>
  </div>;
 return {tabs,feedback};
}

type TabProps=Pick<Context,'siblings'|'saving'|'select'|'add'>&{
 active:Color;canManage:boolean;changed:boolean;takeFocus:()=>string;fail:(text:string)=>void;
 remove:(row:Color)=>void;rename:(row:Color,name:string)=>void;order:(rows:Color[],to:number)=>void;
};
function ColorTabs({active,siblings,saving,select,add,canManage,changed,takeFocus,fail,remove,rename,order}:TabProps){
 const [edit,setEdit]=useState<{row:Color;value:string}>();
 const [drag,setDrag]=useState<{from:number;to:number}>();
 const strip=useRef<HTMLDivElement>(null);
 const returnTo=useRef('');
 const latestSelect=useRef(select);
 useLayoutEffect(()=>{latestSelect.current=select;},[select]);
 const timer=useRef<number|undefined>(undefined);
 const cancelClick=()=>{window.clearTimeout(timer.current);timer.current=undefined;};
 useEffect(()=>cancelClick,[active.id,changed,saving]);
 useLayoutEffect(()=>{
  if(!strip.current||edit?.row.id)return;
  const buttons=strip.current.querySelectorAll<HTMLButtonElement>('button[aria-pressed]');
  const id=returnTo.current||takeFocus();
  returnTo.current='';
  const target=Array.from(buttons).find(button=>button.dataset.colorId===id);
  target?.focus({preventScroll:true});
  (target??strip.current.querySelector('[aria-pressed=true]'))?.scrollIntoView({block:'nearest',inline:'nearest'});
 },[active.id,edit?.row.id,takeFocus]);
 function start(row:Color){
  cancelClick();
  if(saving)return;
  if(changed)return fail(pending);
  fail('');setEdit({row,value:label(row)});
 }
 function cancel(refocus=true){
  if(!edit||saving)return;
  if(refocus)returnTo.current=edit.row.id;
  setEdit(undefined);fail('');
 }
 function save(){
  if(!edit||saving)return;
  if(changed)return fail(pending);
  const color=edit.value.trim();
  if(!color)return fail('请输入配色名称。');
  if(color===label(edit.row))return cancel();
  if(siblings.some(v=>v.id!==edit.row.id&&deskModelKey(label(v))===deskModelKey(color)))return fail('配色名称已存在，请换一个名称。');
  rename(edit.row,color);
 }
 function move(from:number,to:number){
  if(saving||from===to||!siblings[from]||!siblings[to])return;
  if(changed)return fail(pending);
  const rows=siblings.slice();
  rows.splice(to,0,...rows.splice(from,1));
  order(rows,to);
 }
 return <div className="desk-colors" aria-label="同款配色" role="group" ref={strip}>
  {siblings.map((row,i)=>edit?.row.id===row.id?
   <div key={row.id} className="desk-color-edit" onBlur={event=>{
    if(!event.currentTarget.contains(event.relatedTarget))cancel(false);
   }}>
    <Input autoFocus aria-label="修改配色名称" maxLength={120} readOnly={saving} value={edit.value}
     onFocus={event=>event.currentTarget.select()} onChange={event=>{fail('');setEdit({...edit,value:event.target.value});}}
     onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();event.stopPropagation();if(event.key==='Enter')save();else cancel();}
     }}/>
    <button type="button" aria-label="保存配色名称" disabled={saving} onClick={save}><Check size={16}/></button>
    <button type="button" aria-label="取消改名" disabled={saving} onClick={()=>cancel()}><X size={16}/></button>
   </div>:
   <div key={row.id} className="desk-color" data-move={drag?.from===i?'source':drag?.to===i?(drag.from<i?'after':'before'):undefined}
    onDragOver={event=>{
     if(!drag)return;
     event.preventDefault();event.dataTransfer.dropEffect='move';
     if(drag.to!==i)setDrag({...drag,to:i});
    }}
    onDrop={event=>{if(drag){event.preventDefault();setDrag(undefined);move(drag.from,i);}}}>
    <button type="button" data-color-id={row.id} aria-pressed={row.id===active.id} aria-keyshortcuts="F2 Alt+ArrowLeft Alt+ArrowRight"
     title={title(row)+hint(row)+' · 双击或按 F2 改名，拖动或按 Alt + 左右方向键排序'}
     draggable={!saving&&!edit&&siblings.length>1}
     onDragStart={event=>{
      cancelClick();
      if(changed){event.preventDefault();fail(pending);return;}
      event.dataTransfer.effectAllowed='move';setDrag({from:i,to:i});
     }}
     onDragEnd={()=>setDrag(undefined)}
     onClick={event=>{
      cancelClick();
      if(event.detail===0)select(row.id);
      else if(event.detail===1&&row.id!==active.id)timer.current=window.setTimeout(()=>{timer.current=undefined;latestSelect.current(row.id);},280);
     }}
     onBlur={event=>{
      // 紧接着点子表时，等它收到点击后再切色，以免重建内容时丢失这次点击。
      if(event.relatedTarget?.closest('.desk-tabs'))return;
      if(timer.current!==undefined&&!strip.current?.contains(event.relatedTarget)){
       cancelClick();select(row.id);
      }
     }} onDoubleClick={()=>start(row)} onKeyDown={event=>{
      if(event.key==='F2'){event.preventDefault();start(row);}
      if(event.altKey&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){
       event.preventDefault();move(i,i+(event.key==='ArrowLeft'?-1:1));
      }
     }}>{title(row)}</button>
    {canManage&&!edit&&<button type="button" className="desk-color-delete" title={'删除配色 '+title(row)}
     aria-label={'删除配色 '+title(row)} disabled={saving} onClick={()=>{cancelClick();if(changed)fail(pending);else remove(row);}}>
     <X size={12} strokeWidth={2.5}/>
    </button>}
   </div>)}
  <button type="button" onClick={add} disabled={saving}><Plus size={15}/>新增配色</button>
 </div>;
}
