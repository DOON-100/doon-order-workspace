'use client';

import {useState,type PointerEvent,type ReactNode} from 'react';
import {GripVertical} from 'lucide-react';

function dropIndex(event:PointerEvent<HTMLButtonElement>){
 const row=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-process-index]');
 if(!row||row.parentElement!==event.currentTarget.closest('[data-process-index]')?.parentElement)return -1;
 return Number(row.dataset.processIndex);
}

export function useProcessOrder<T>(items:T[],apply:(next:T[],position:number)=>void){
 const [drag,setDrag]=useState<{from:number;to:number;pointer:number}>();
 function move(from:number,to:number){
  if(from===to||from<0||to<0||from>=items.length||to>=items.length)return;
  const next=items.slice();
  next.splice(from,1);
  next.splice(to,0,items[from]);
  apply(next,to);
 }
 function position(index:number){
  return {
   'data-process-index':index,
   'data-process-drag':drag?.from===index?'source':drag?.to===index?(drag.from>index?'before':'after'):undefined
  };
 }
 function handle(index:number,children?:ReactNode){
  if(items.length<2)return children;
  return <button type="button" data-excel-ui="" className="ie-process-grip"
   aria-label={'调整工序顺序，第 '+(index+1)+' 行'} title="拖动调整工序顺序，也可用方向键移动"
   onPointerDown={e=>{
    if(!e.isPrimary||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({from:index,to:index,pointer:e.pointerId});
   }}
   onPointerMove={e=>{
    if(drag?.pointer!==e.pointerId)return;
    const to=dropIndex(e);
    if(to!==drag.to)setDrag({...drag,to});
   }}
   onPointerUp={e=>{
    if(drag?.pointer!==e.pointerId)return;
    setDrag(undefined);
    move(index,dropIndex(e));
   }}
   onLostPointerCapture={()=>setDrag(undefined)}
   onKeyDown={e=>{
    if(drag){
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setDrag(undefined);}
     return;
    }
    const back=e.key==='ArrowUp'||e.key==='ArrowLeft',forward=e.key==='ArrowDown'||e.key==='ArrowRight';
    if(!back&&!forward&&e.key!=='Home'&&e.key!=='End')return;
    e.preventDefault();e.stopPropagation();
    const to=back?index-1:forward?index+1:e.key==='Home'?0:items.length-1;
    const list=e.currentTarget.closest('[data-process-index]')?.parentElement;
    move(index,to);
    requestAnimationFrame(()=>list?.querySelector<HTMLButtonElement>('[data-process-index="'+to+'"] .ie-process-grip')?.focus());
   }}>
   <GripVertical size={16} aria-hidden="true"/>{children}
  </button>;
 }
 return {position,handle};
}
