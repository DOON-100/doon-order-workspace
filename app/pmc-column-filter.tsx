'use client';
import {useMemo,useRef,useState,type ReactNode} from 'react';
import {Check,ChevronDown} from 'lucide-react';
import {IconAlignCenter,IconAlignLeft,IconAlignRight,IconEyeOff,IconPin,IconPinOff,IconSortAsc,IconSortDesc} from './excel-table-icons';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import type {ExcelAlign} from './excel-table-prefs';

export function PmcColumnFilter({label,value,options,getOptions,onChange,sortDir,onSortChange,allowFreeze=false,children}:{label:string;value:string|undefined;options?:string[];getOptions?:()=>string[];onChange:(value:string|undefined)=>void;sortDir?:'asc'|'desc';onSortChange?:(dir:'asc'|'desc'|undefined)=>void;allowFreeze?:boolean;children:ReactNode}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState(''),[align,setAlign]=useState<ExcelAlign|undefined>(undefined),[isFrozenEdge,setIsFrozenEdge]=useState(false);
 const triggerRef=useRef<HTMLButtonElement>(null);
 const resolvedOptions=useMemo(()=>open?(options??(getOptions?getOptions():[])):[],[open,options,getOptions]);
 const shown=useMemo(()=>open?resolvedOptions.filter(option=>(option||'（空白）').toLocaleLowerCase().includes(search.toLocaleLowerCase())):[],[open,resolvedOptions,search]);
 function choose(next:string|undefined){onChange(next);setOpen(false);}
 function dispatchColAction(action:'align'|'hide'|'freeze',nextAlign?:ExcelAlign){
  const th=triggerRef.current?.closest('th');
  const tbl=th?.closest('table');
  if(!th||!tbl)return;
  tbl.dispatchEvent(new CustomEvent('doon-excel-col-action',{detail:{th,action,align:nextAlign}}));
 }
 function toggleAlign(next:ExcelAlign){
  const resolved=align===next?undefined:next;
  setAlign(resolved);
  dispatchColAction('align',resolved);
 }
 return <Popover open={open} onOpenChange={next=>{
  setOpen(next);
  if(next){
   setSearch('');
   const th=triggerRef.current?.closest('th');
   const current=th?.getAttribute('data-excel-align');
   setAlign(current==='left'||current==='center'||current==='right'?current:undefined);
   setIsFrozenEdge(th?.getAttribute('data-excel-sticky-edge')==='1');
  }
 }}>
  <PopoverTrigger asChild><button ref={triggerRef} type="button" className={'pmc-filter-trigger'+(value!==undefined?' is-filtered':'')+(sortDir?' is-sorted':'')} aria-label={'筛选'+label} title={value===undefined?'列设置、排序与筛选：'+label:label+'：'+(value||'（空白）')}><span>{children}</span>{sortDir==='asc'?<IconSortAsc size={12}/>:sortDir==='desc'?<IconSortDesc size={12}/>:<ChevronDown size={12} aria-hidden="true"/>}</button></PopoverTrigger>
  <PopoverContent data-excel-ui="" align="start" className="pmc-filter-popover" aria-label={'筛选'+label}>
   <strong>{label}</strong>
   {onSortChange&&<div className="excel-sort-row" role="group" aria-label="列排序" style={{marginBottom:8}}>
    <button type="button" className={sortDir==='asc'?'is-active':''} onClick={()=>{onSortChange(sortDir==='asc'?undefined:'asc');setOpen(false);}}><IconSortAsc size={13}/><span>升序 (A→Z)</span></button>
    <button type="button" className={sortDir==='desc'?'is-active':''} onClick={()=>{onSortChange(sortDir==='desc'?undefined:'desc');setOpen(false);}}><IconSortDesc size={13}/><span>降序 (Z→A)</span></button>
   </div>}
   <div className="excel-col-quickbar" aria-label="列显示设置" style={{marginBottom:8}}>
    <div className="excel-align-group" role="group" aria-label="列对齐方式">
     <button type="button" className={align==='left'?'is-active':''} title="左对齐（表头与内容同步）" aria-label="左对齐" onClick={()=>toggleAlign('left')}><IconAlignLeft size={13}/></button>
     <button type="button" className={align==='center'?'is-active':''} title="居中对齐（表头与内容同步）" aria-label="居中对齐" onClick={()=>toggleAlign('center')}><IconAlignCenter size={13}/></button>
     <button type="button" className={align==='right'?'is-active':''} title="右对齐（表头与内容同步）" aria-label="右对齐" onClick={()=>toggleAlign('right')}><IconAlignRight size={13}/></button>
    </div>
    {allowFreeze&&<button type="button" className={'excel-col-action'+(isFrozenEdge?' is-active':'')} title={isFrozenEdge?'取消额外冻结列':'冻结至此列（横向滚动固定左侧）'} onClick={()=>{dispatchColAction('freeze');setOpen(false);}}>
     {isFrozenEdge?<IconPinOff size={12}/>:<IconPin size={12}/>}<span>{isFrozenEdge?'取消冻结':'冻结至此列'}</span>
    </button>}
    <button type="button" className="excel-col-action" title="隐藏此列（可在上方列管理恢复）" onClick={()=>{dispatchColAction('hide');setOpen(false);}}>
     <IconEyeOff size={12}/><span>隐藏</span>
    </button>
   </div>
   <input type="search" aria-label={'搜索'+label+'筛选值'} placeholder="搜索筛选值" value={search} onChange={e=>setSearch(e.target.value)}/>
   <button type="button" className="pmc-filter-option" aria-pressed={value===undefined} onClick={()=>choose(undefined)}><span>全部</span>{value===undefined&&<Check size={14} aria-hidden="true"/>}</button>
   <div className="pmc-filter-options">{shown.map(option=><button type="button" key={option} className="pmc-filter-option" aria-pressed={value===option} title={option||'（空白）'} onClick={()=>choose(option)}><span>{option||'（空白）'}</span>{value===option&&<Check size={14} aria-hidden="true"/>}</button>)}{!shown.length&&<p>没有匹配的值</p>}</div>
  </PopoverContent>
 </Popover>;
}
