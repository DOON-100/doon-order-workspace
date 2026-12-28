'use client';
import {srmFileLabel} from '@/lib/srm-contract';
import {useState} from 'react';
import {useSrmReceiptSync} from './ie-srm-receipt-sync';
import {Button} from '@/components/ui/button';
import type {SrmPublication,SrmStaffInvitation} from '@/lib/srm-contract';
import {dateTime} from './ui';
import type {SrmStaffView} from './ie-srm-model';
import {IeSrmTable} from './ie-srm-table';

type ReceiptView=SrmStaffView&{refresh:()=>void;receiptNo?:string};
function status(p:SrmPublication,inv:SrmStaffInvitation){
 return inv.receipt?'已提交':Date.parse(p.deadline)<=Date.now()?'已截止':'待提交';
}

function Receipt({view,p,inv}:{view:ReceiptView;p:SrmPublication;inv:SrmStaffInvitation}){
 const prices=new Map(inv.prices.map(row=>[row.id,row]));
 const {receipt}=inv;
 const rowFiles=inv.items.some(item=>item.files.length>0);
 return <section className="ie-srm-company">
  <div className="wrap">
   <h3>{inv.company}　<span className="tag">{status(p,inv)}</span></h3>
  </div>
  <p>{p.rfqNo} · {p.title} · V{p.version}　来源 BOM {p.sourceVersion} · 核价 {p.draftVersion}</p>
  <p className="hint">人民币 · {p.tax===13?'含税 13%':'未税'}　运费承担 {p.freight}　交期起算点 {p.leadStart}　{dateTime(p.deadline)} 截止</p>
  {p.note&&<p>{p.note}</p>}
  {!!inv.files?.length&&<div className="btnrow" role="group" aria-label={inv.company+' 本次询价附件'}>
   <strong>本次询价附件 · {inv.files.length} 份</strong>
   {inv.files.map(file=><Button type="button" key={file.id} className="small link max-w-full whitespace-normal wrap-anywhere"
    onClick={()=>view.preview(file)}>{srmFileLabel(file.name)}</Button>)}
  </div>}
  {receipt?<p className="desk-note">{receipt.receiptNo}　{receipt.submittedBy}　{dateTime(receipt.submittedAt)} 正式提交</p>:
   <p className="hint">尚未收到正式回执，仅列出已发布内容。</p>}
  <IeSrmTable key={p.id+':'+inv.supplierId} label="受邀物料与正式回价" records={inv.items}
   headings={['物料','规格','需求量','单位','加工要求',...(rowFiles?['图纸']:[]),'单价','模具费','起订量','交期（天）','报价备注']}
   row={item=>{
    const price=prices.get(item.id),values=[item.name,item.spec,item.qty,item.unit,item.requirement];
    const quoted=[price?.unitPrice,price?.moldFee,price?.moq,price?.leadDays,price?.note];
    return {key:item.id,values:[...values,...(rowFiles?[item.files.map(f=>f.name).join(' ')]:[]),...quoted],
     cells:[...values,...(rowFiles?[item.files.map(file=><Button type="button" key={file.id} className="small link" onClick={()=>view.preview(file)}>{srmFileLabel(file.name)}</Button>)]:[]),
      ...quoted.map(value=>value??'—')]};
   }}/>
 </section>;
}

export function IeSrmInbox(view:ReceiptView){
 const {publications,notifications}=view.data;
 const records=publications.flatMap(p=>p.invitations.map(inv=>({p,inv})));
 const [selection,select]=useState(()=>records.find(row=>view.receiptNo&&row.inv.receipt?.receiptNo===view.receiptNo)??records[0]);
 const selected=records.find(row=>row.p.id===selection?.p.id&&row.inv.supplierId===selection?.inv.supplierId)??records[0];
 useSrmReceiptSync(publications,view.busy,view.refresh);
 const received=records.filter(row=>row.inv.receipt).length;
 return <>
  <div className="wrap">
   <h3>已收 {received} / {records.length} 份　共 {publications.length} 次发布</h3>
   <Button type="button" disabled={view.busy} onClick={view.refresh}>刷新收件</Button>
  </div>
  {!!notifications.length&&<details>
   <summary>负责人收件通知（{notifications.length}）</summary>
   {notifications.map(n=><p key={n.receiptNo}>{dateTime(n.submittedAt)}　{n.company} 已提交 {n.rfqNo}　{n.receiptNo}</p>)}
  </details>}
  {records.length?<IeSrmTable label="SRM 询价进度" records={records}
   headings={['询价编号','标题','版本','受邀企业','物料数','发布时间','截止时间','状态','回执编号']}
   row={row=>{
    const {p,inv}=row;
    const content=[p.title,p.version,inv.company,inv.items.length,dateTime(p.publishedAt),dateTime(p.deadline),status(p,inv),inv.receipt?.receiptNo??''];
    return {key:p.id+':'+inv.supplierId,values:[p.rfqNo,...content],
     cells:[<Button type="button" className="link small" onClick={()=>select(row)}>{p.rfqNo}</Button>,...content]};
   }}/>:<p>此款尚未发布 SRM 询价。</p>}
  {selected&&<Receipt p={selected.p} inv={selected.inv} view={view}/>}
 </>;
}
