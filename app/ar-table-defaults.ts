'use client';
import {useLayoutEffect,useState} from 'react';
import {DEFAULT_EXCEL_PREFS,makeExcelPrefsKey,saveExcelPrefs} from './excel-table-prefs';

/** Use the shared table's personal column settings, without changing its styles. */
export function useArTableColumns(headers:readonly string[],visible:readonly number[],commandColumns:readonly number[]=[]){
 const schema=JSON.stringify(headers.map((label,column)=>[column,label]).filter(([column])=>!commandColumns.includes(column as number))),[ready,setReady]=useState(false);
 useLayoutEffect(()=>{
  try{const key=makeExcelPrefsKey(window.location.pathname,schema);if(window.localStorage.getItem(key)===null)saveExcelPrefs(key,{...DEFAULT_EXCEL_PREFS,hidden:headers.map((_,i)=>i).filter(i=>!visible.includes(i)&&!commandColumns.includes(i))});}catch{}
  setReady(true);
 },[schema]);
 return ready;
}
