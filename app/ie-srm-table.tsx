'use client';

import {useEffect,useRef,type ReactNode} from 'react';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {pageSize,useSourcePage} from './ie-quote-source-shared';

type Row={cells:ReactNode[];values:unknown[];key:string};
type Props<T>={
 label:string;headings:string[];records:T[];row:(record:T,index:number)=>Row;actions?:number[];
 reveal?:{materialId?:string};
};

export function IeSrmTable<T>({label,headings,records,row,actions=[],reveal}:Props<T>){
 const model=useSortedExcelColumnFilters(records.map(row),record=>record.values);
 const {visible,pager,setPage}=useSourcePage(model);
 const revealed=useRef<typeof reveal>(undefined);
 useEffect(()=>{
  if(!reveal?.materialId||revealed.current===reveal)return;
  const index=model.rows.findIndex(record=>record.key===reveal.materialId);
  if(index<0){
   if(Object.keys(model.filters).length)model.clearFilters();
   return;
  }
  setPage(Math.floor(index/pageSize));
  revealed.current=reveal;
 },[reveal,model.rows,model.filters,model.clearFilters,setPage]);
 return <div className="ie-srm-table">
  <div className="ieq-source-scroll">
   <ExcelTable aria-label={label} filterModel={model}>
    <thead><tr>{headings.map((name,i)=><th key={name} data-excel-no-filter={actions.includes(i)?'':undefined}>{name}</th>)}</tr></thead>
    <tbody>
     {visible.map(({key,cells})=><tr key={key}>{cells.map((content,i)=><td key={headings[i]}>{content}</td>)}</tr>)}
     {!visible.length&&<tr><td colSpan={headings.length}>没有匹配记录</td></tr>}
    </tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&pager}
 </div>;
}
