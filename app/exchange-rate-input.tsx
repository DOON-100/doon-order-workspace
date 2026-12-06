'use client';
import {useState,type ComponentProps} from 'react';
import {Input} from '@/components/ui/input';
import {arRateDisplay} from '@/lib/money-entry';
type Props=Omit<ComponentProps<typeof Input>,'value'|'onChange'> & {value:string;onChange:(event:{target:{value:string}})=>void};
/** Compact presentation is never sent back as a changed value. Focus reveals the exact stored decimal. */
export function ExchangeRateInput({value,onChange,...props}:Props){const [focus,setFocus]=useState(false);return <Input {...props} type="text" inputMode="decimal" title={value?'原始汇率：'+value:undefined} value={focus?value:arRateDisplay(value)} onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)} onChange={e=>onChange({target:{value:e.target.value}})}/>;}
