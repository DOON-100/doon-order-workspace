'use client';
import {useEffect,useRef,useState,type ComponentProps} from 'react';
import {Input} from '@/components/ui/input';
import {moneyEntry} from '@/lib/money-entry';
type Props=Omit<ComponentProps<typeof Input>,'value'|'onChange'|'type'> & {value:string;onChange:(event:{target:{value:string}})=>void;currency?:string;signed?:boolean;precision?:number};
const CCY_SYMBOLS:Record<string,string>={USD:'$',CNY:'¥',RMB:'¥',HKD:'$',EUR:'€',GBP:'£',JPY:'¥',AUD:'$',CAD:'$'};
/** Shared bank-style preview; storage value remains an exact, ungrouped decimal string. */
export function MoneyInput({value,onChange,currency='',signed=false,precision=2,onFocus,onBlur,...props}:Props){
 const [focused,setFocused]=useState(false),ref=useRef<HTMLInputElement>(null),entry=moneyEntry(value,precision,signed),sym=CCY_SYMBOLS[currency.toUpperCase()]||'';
 useEffect(()=>ref.current?.setCustomValidity(entry.error),[entry.error]);
 return <div className="ar-money-wrap"><output aria-label={(props['aria-label']||'金额')+'预览'} aria-live={focused?'polite':'off'} aria-hidden={!focused||value===''} className={'ar-money-preview'+(!focused||value===''?' is-hidden':'')}>{currency&&<span className="ar-money-preview-ccy">{currency}{sym?` ${sym}`:''}</span>}{entry.display}</output><Input {...props} ref={ref} type="text" inputMode="decimal" value={value} onFocus={e=>{setFocused(true);onFocus?.(e);}} onBlur={e=>{setFocused(false);onBlur?.(e);}} onChange={e=>{const next=moneyEntry(e.target.value,precision,signed);onChange({target:{value:next.value}});}}/>{entry.error&&<p role="alert" className="error">{entry.error}</p>}</div>;
}
