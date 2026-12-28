'use client';

import {Autocomplete} from '@base-ui/react';
import {useRef,useState} from 'react';
import {Input} from '@/components/ui/input';
import {bomKey} from '@/lib/ie-production-bom';
import type {DeskStandard} from '@/lib/ie-desk-catalog';
import './styles/customer-project-search-select.css';
import './styles/ie-desk-inquiry.css';

export function DeskMaterialName({label,value,options,onChange,onPick,onFinish,autoFocus}:{
 label:string;value:string;options:DeskStandard[];autoFocus?:boolean;
 onChange:(value:string)=>void;onPick:(item:DeskStandard)=>void;onFinish?:()=>void;
}){
 const input=useRef<HTMLInputElement>(null);
 const [open,setOpen]=useState(false),[typing,setTyping]=useState(false);
 const terms=typing?bomKey(value).split(/\s+/).filter(Boolean):[];
 const matches=!open?[]:!terms.length?options:options.filter(item=>{
  const text=bomKey([item.name,item.code,item.abbr].join(' '));
  return terms.every(term=>text.includes(term));
 });
 return <Autocomplete.Root<DeskStandard> value={value} items={matches} filter={null}
  open={open&&matches.length>0} autoHighlight={terms.length>0} itemToStringValue={item=>item.name}
  onOpenChange={next=>{setOpen(next);if(!next)setTyping(false);}}
  onValueChange={(text,{reason})=>{
   if(reason==='input-change'||reason==='input-clear'){
    setTyping(true);setOpen(true);onChange(text);
   }
  }}>
  <Autocomplete.Input ref={input} render={<Input/>} aria-label={label} autoFocus={autoFocus} maxLength={500}
   title={value} autoComplete="off" spellCheck={false} placeholder="名称、编码或简称"
   onFocus={e=>e.currentTarget.select()} onBlur={onFinish}/>
  <Autocomplete.Portal container={input.current?.closest<HTMLElement>('[role="dialog"]')??undefined}>
   <Autocomplete.Positioner sideOffset={4} style={{zIndex:120}}>
    <Autocomplete.Popup className="cp-search-popup ie-material-options">
     <Autocomplete.List>{(item:DeskStandard)=><Autocomplete.Item key={item.name} value={item}
      className="cp-search-option" onMouseDown={e=>e.preventDefault()} onClick={()=>onPick(item)}>
      <span>{item.name}</span><small>{[item.code,item.abbr,item.unit].filter(Boolean).join(' · ')}</small>
     </Autocomplete.Item>}</Autocomplete.List>
    </Autocomplete.Popup>
   </Autocomplete.Positioner>
  </Autocomplete.Portal>
 </Autocomplete.Root>;
}
