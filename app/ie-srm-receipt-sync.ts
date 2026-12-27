'use client';

import {useEffect,useEffectEvent} from 'react';
import type {SrmPublication} from '@/lib/srm-contract';

// Only a visible RFQ with outstanding replies needs a new snapshot. Schedule
// the next check after a successful read, so a slow response cannot overlap.
export function useSrmReceiptSync(publications:SrmPublication[]|undefined,paused:boolean,refresh:()=>void){
 const sync=useEffectEvent(refresh);
 useEffect(()=>{
  if(paused||!publications?.some(p=>Date.parse(p.deadline)>Date.now()&&p.invitations.some(i=>!i.receipt)))return;
  let timer:number|undefined;
  const check=()=>{
   if(document.hidden)return;
   document.removeEventListener('visibilitychange',check);
   window.clearTimeout(timer);
   sync();
  };
  timer=window.setTimeout(check,15_000);
  document.addEventListener('visibilitychange',check);
  return ()=>{
   window.clearTimeout(timer);
   document.removeEventListener('visibilitychange',check);
  };
 },[publications,paused]);
}
