'use client';
import {useState} from 'react';
import {ReadFailure,useSourceRead} from './ie-quote-source-shared';
import {useSrmReceiptSync} from './ie-srm-receipt-sync';
import {Button} from '@/components/ui/button';
import type {SrmStaffData} from '@/lib/srm-contract';
import {getBusinessTeamScope} from './business-team-client';
import {dateTime} from './ui';
import {IeSrmTable} from './ie-srm-table';
import './styles/ie-srm.css';

export function useSrmReplies(sourceId:string,paused:boolean){
 const [denied,setDenied]=useState('');
 const action='ie-srm-data?'+new URLSearchParams({sourceId});
 const read=useSourceRead<SrmStaffData>(action,getBusinessTeamScope(),setDenied);
 useSrmReceiptSync(read.value?.publications,paused,read.refresh);
 return {data:read.value,error:denied||read.error,refresh:read.refresh,retry:()=>{setDenied('');read.retry();}};
}

type Props={sync:ReturnType<typeof useSrmReplies>;disabled:boolean;open:(receiptNo:string)=>void};

export function IeSrmReplies({sync,disabled,open}:Props){
 const {data,error,retry}=sync;
 if(error)return <ReadFailure message={error} retry={retry}/>;
 if(!data)return <p className="desk-tip" role="status">正在同步 SRM 正式报价…</p>;
 const invited=data.publications.flatMap(pub=>pub.invitations.map(inv=>({pub,inv})));
 if(!invited.length)return null;
 const replies=invited.filter(row=>row.inv.receipt);
 const rows=replies.flatMap(({pub,inv})=>{
  const prices=new Map(inv.prices.map(price=>[price.id,price]));
  return inv.items.map(item=>({pub,inv,item,price:prices.get(item.id)}));
 });
 return <section className="ie-srm-replies">
  <div className="wrap">
   <h3 aria-live="polite">SRM 已收 {replies.length} / {invited.length} 份</h3>
   <small>正式回价自动进入下方横向比价。点回执编号可查看原单。</small>
  </div>
  {!!rows.length&&<IeSrmTable label="SRM 正式报价" records={rows}
   headings={['回执编号','供应商','询价编号','物料','规格','需求量','单位','单价','税别','模具费','起订量','交期（天）','备注','提交时间']}
   row={({pub,inv,item,price})=>{
    const receipt=inv.receipt!;
    const values=[inv.company,pub.rfqNo,item.name,item.spec,item.qty,item.unit,price?.unitPrice,pub.tax===13?'含税 13%':'未税',
     price?.moldFee,price?.moq,price?.leadDays,price?.note,dateTime(receipt.submittedAt)];
    return {key:receipt.receiptNo+':'+item.id,values:[receipt.receiptNo,...values],cells:[
     <Button type="button" className="link small" disabled={disabled} onClick={()=>open(receipt.receiptNo)}>{receipt.receiptNo}</Button>,...values
    ]};
   }}/>}
 </section>;
}
