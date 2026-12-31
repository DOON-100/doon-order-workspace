'use client';

import type {KeyboardEvent,ReactNode} from 'react';
import {Plus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import './styles/entry-grid.css';

export type EntryGridColumn={field:string;en:string;zh:string;width:number;code?:string;required?:boolean;noFilter?:boolean;headerControl?:ReactNode};
const keyOf=(column:EntryGridColumn)=>column.code||column.field;

export function EntryGridHeader({columns}:{columns:EntryGridColumn[]}){
 const hasCodes=columns.some(column=>column.code);
 const filter=(column:EntryGridColumn)=>({
  'data-excel-no-filter':column.noFilter||undefined,
  'data-filter-value':[column.code,column.zh].filter(Boolean).join(' ')
 });
 return <>
  <colgroup>{columns.map(column=><col key={keyOf(column)} style={{width:column.width}}/>)}</colgroup>
  <thead>
   <tr>{columns.map(column=><th key={keyOf(column)}>{column.en}</th>)}</tr>
   <tr>{columns.map(column=><th key={keyOf(column)} {...(!hasCodes&&filter(column))}>{column.headerControl??column.zh}{column.required&&<b> *</b>}</th>)}</tr>
   {hasCodes&&<tr>{columns.map((column,i)=><th key={keyOf(column)} {...filter(column)}>{i===0?'编号':column.code}</th>)}</tr>}
  </thead>
 </>;
}

export function EntryGridRowNumber({row,title,onClick}:{row:number;title:string;onClick:()=>void}){
 return <button type="button" className="soe-row-number" title={title} aria-label={'填写第 '+(row+1)+' 行'} onClick={onClick}>{row+1}</button>;
}

export function EntryGridInput({multiline,numeric,onChange,list,...props}:{
 'aria-label':string;value:string;title?:string;disabled?:boolean;readOnly?:boolean;autoFocus?:boolean;
 maxLength:number;placeholder?:string;multiline?:boolean;numeric?:boolean;list?:string;onChange:(value:string)=>void;
}){
 const attrs={...props,autoComplete:'off',spellCheck:false};
 return multiline?<Textarea {...attrs} className="min-h-0" rows={1} onChange={e=>onChange(e.target.value)}
  data-multiline={/[\r\n]/.test(props.value)||undefined}/>:
  <Input {...attrs} list={list} inputMode={numeric?'decimal':undefined} onChange={e=>onChange(e.target.value)}/>;
}

export function EntryGridTools({selection,children}:{selection:ReactNode;children:ReactNode}){
 return <div className="soe-grid-toolbar row-actions min-w-0 border-y border-border py-2">
  {selection!=null&&<output aria-label="当前单元格" className="min-w-28 rounded-sm px-2.5 py-1.5 text-center text-xs font-semibold bg-secondary">{selection}</output>}
  <div className="row-actions min-w-0 only:ml-auto">{children}</div>
 </div>;
}

export function EntryGridAddButton({disabled,onClick,children}:{disabled?:boolean;onClick:()=>void;children:ReactNode}){
 return <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onClick}><Plus/>{children}</Button>;
}

export function entryGridShortcut(event:KeyboardEvent<HTMLElement>){
 if(event.nativeEvent.isComposing||event.defaultPrevented)return;
 const target=event.target as HTMLElement,key=event.key.toLowerCase(),ctrl=event.ctrlKey||event.metaKey;
 const input=target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement;
 const expanded=target.getAttribute('aria-expanded')==='true';
 if(ctrl&&!event.altKey&&(key==='z'||key==='y')){
  if(input&&(expanded||target.closest('thead,[data-excel-ui]')))return;
  return key==='y'||event.shiftKey?'redo':'undo';
 }
 if(ctrl&&key==='d')return 'down';
 if(ctrl&&key==='enter')return 'uniform';
 if(key==='delete')return 'clear';
 if(key==='escape')return 'escape';
 if(key==='enter'&&input&&!expanded&&!event.altKey&&!target.closest('[data-field="remark"]'))return 'enter';
}
