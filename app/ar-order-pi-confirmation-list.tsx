'use client';
import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import {Field,Input,request} from './ui';
import {useArTableColumns} from './ar-table-defaults';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {clientId} from '@/lib/client-id';

type Row=Record<string,any>;
type Draft={reference:string;file:File|null;account?:string};
const money=(v:number)=>(v/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const headers=['客户／对应 PI','报汇金额','客户水单','收款账户／银行流水','公司银行水单','操作','币种','付款人','汇出日','收款主体','报汇参考号','提交人','提交时间','说明','水单待补原因','处理原因','版本','查账状态','收款账户','账户来源','客户付款账号','付款账号归属'];
// Column geometry only; appearance and personal resizing remain owned by ExcelTable.
const columnWidths=[240,120,180,240,210,230,90,160,130,150,180,160,210,280,260,260,90,150,230,190,230,170];

/** The daily confirmation queue reuses the existing checked, idempotent receipt API. */
export function ArOrderPiConfirmationList({feed,scopeKey,initialClaimId='',disabled,onConfirmed,onProof,onDetail,onException,onDirtyChange,onBusyChange}:{feed:Row;scopeKey:string;initialClaimId?:string;disabled:boolean;onConfirmed:()=>Promise<void>;onProof:(proof:Row)=>void;onDetail:(id:string)=>void;onException:(claim:Row,bank:Row)=>void;onDirtyChange:(dirty:boolean)=>void;onBusyChange:(busy:boolean)=>void}){
 const columnsReady=useArTableColumns(headers,[0,1,2,3,4,5],[5]);
 const [tableToolbar,setTableToolbar]=useState<HTMLDivElement|null>(null);
 const claims:Row[]=feed.claims.filter((c:Row)=>['submitted','exception'].includes(c.status));
 const pendingIds=claims.map(c=>c.id).sort().join('|');
 const [date,setDate]=useState(''),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[busyId,setBusyId]=useState(''),[errors,setErrors]=useState<Record<string,string>>({});
 const active=useRef(true),inflight=useRef(false),tokens=useRef<Record<string,{key:string;token:string}>>({}),uploads=useRef<Record<string,string>>({}),dirtyCallback=useRef(onDirtyChange),busyCallback=useRef(onBusyChange);dirtyCallback.current=onDirtyChange;busyCallback.current=onBusyChange;
 useEffect(()=>{active.current=true;return()=>{active.current=false;dirtyCallback.current(false);busyCallback.current(false);};},[scopeKey]);
 useEffect(()=>{onDirtyChange(Object.keys(drafts).length>0);},[drafts,onDirtyChange]);
 useEffect(()=>{const valid=new Set(pendingIds.split('|'));setDrafts(prev=>{if(Object.keys(prev).every(id=>valid.has(id)))return prev;return Object.fromEntries(Object.entries(prev).filter(([id])=>valid.has(id)));});},[pendingIds]);
 const entityName=(id:string)=>feed.entities.find((e:Row)=>e.id===id)?.name||id;
 const getDraft=(c:Row):Draft=>drafts[c.id]||{reference:c.reference||'',file:null},accountFor=(c:Row)=>drafts[c.id]?.account??c.bankPrefill?.account??'';
 const eligible=claims;
 const values=(c:Row)=>[c.customer+' · '+c.piNumbers.join('、'),c.amountCents/100,c.proofIds.map((id:string)=>feed.customerProofs.find((p:Row)=>p.id===id)?.filename||id).join('、'),getDraft(c).reference,getDraft(c).file?.name||'待上传','',c.currency,c.payer,c.date,entityName(c.receivingEntity),c.reference,c.createdBy,c.createdAt,c.note,c.missingProofReason,c.reason,c.version,c.status==='exception'?'查账异常':'待银行确认',accountFor(c),c.bankPrefill?.basis||'资料未维护',c.payerAccount||'',c.payerAccountOwner==='customer'?'客户本人':c.payerAccountOwner==='third_party'?'第三方付款':'待核对'];
 const model=useExcelColumnFilters(eligible,values),busy=disabled||!!busyId;
 const targetApplied=useRef('');
 useEffect(()=>{if(!columnsReady||!initialClaimId||targetApplied.current===scopeKey+'|'+initialClaimId)return;const row=document.getElementById('ar-claim-'+initialClaimId);if(!row)return;targetApplied.current=scopeKey+'|'+initialClaimId;row.scrollIntoView({block:'center'});row.focus();},[columnsReady,initialClaimId,scopeKey,pendingIds]);
 function patch(c:Row,value:Partial<Draft>){setDrafts(prev=>({...prev,[c.id]:{...(prev[c.id]||{reference:c.reference||'',file:null}),...value}}));setErrors(prev=>({...prev,[c.id]:''}));if(Object.hasOwn(value,'file')){delete uploads.current[c.id];delete tokens.current[c.id];}}
 function discard(id:string){setDrafts(prev=>{const next={...prev};delete next[id];return next;});setErrors(prev=>{const next={...prev};delete next[id];return next;});delete uploads.current[id];delete tokens.current[id];}
 function context(c:Row){return {account:accountFor(c),date,payer:c.payer,reference:getDraft(c).reference,amount:(c.amountCents/100).toFixed(2),file:getDraft(c).file};}
 async function confirm(c:Row){
  if(inflight.current)return;const draft=getDraft(c),account=accountFor(c);
  if(!account.trim()||!date||!draft.reference.trim()||!draft.file){setErrors(prev=>({...prev,[c.id]:'请核对本行账户及实际到账日，并补齐银行流水号和公司水单。'}));return;}
  inflight.current=true;setBusyId(c.id);onBusyChange(true);setErrors(prev=>({...prev,[c.id]:''}));
  try{
   const upload=new FormData();if(!uploads.current[c.id])uploads.current[c.id]=clientId();upload.set('token',uploads.current[c.id]);upload.set('note','待确认列表：人工核对银行后保存的公司收款原件');upload.set('file',draft.file);
   const proof=(await request('ar-order-pi-bank-proof',upload)).item;if(!active.current)return;
   const body={customerId:c.customerId,receivingEntity:c.receivingEntity,account:account.trim(),reference:draft.reference.trim(),payer:c.payer,payerAccount:c.payerAccount||'',payerAccountOwner:c.payerAccountOwner||'unknown',date,currency:c.currency,amount:(c.amountCents/100).toFixed(2),proofKind:proof.kind,proofId:proof.id,proofHash:proof.hash,sourceKind:'manual',sourceId:'',sourceVersion:0,sourceLineIndex:0,claimVersions:{[c.id]:c.version},differenceReason:'',note:'待确认列表直接确认：已对照银行核对本行客户、PI、付款人、币种、净到账金额、账户、日期及交易号。',bankChecked:true,...(c.bankPrefill?.accounts.includes(account)?{accountPrefill:{claimId:c.id,fingerprint:c.bankPrefill.fingerprint}}:{})};
   const key=JSON.stringify(body);if(tokens.current[c.id]?.key!==key)tokens.current[c.id]={key,token:clientId()};await request('ar-order-pi-receipt-confirm',{...body,token:tokens.current[c.id].token});
   if(!active.current)return;discard(c.id);await onConfirmed();
  }catch(e){if(active.current)setErrors(prev=>({...prev,[c.id]:(e as Error).message}));}
  finally{inflight.current=false;if(active.current){setBusyId('');onBusyChange(false);}}
 }
 return <section aria-label="待确认收款列表">
 {initialClaimId&&!claims.some(c=>c.id===initialClaimId)&&<p role="status">该笔报汇已处理或不在当前范围。</p>}
 {claims.length>0&&<fieldset disabled={busy}><div className="form-grid"><Field label="银行实际到账日"><Input aria-label="待确认到账日" type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field></div></fieldset>}
 <p className="muted">匹配 {model.rows.length} / {model.total} 笔 <Button className="text-link" variant="link" disabled={busy} onClick={model.clearFilters}>清除待确认筛选</Button></p>
 <div ref={setTableToolbar}/>
 {columnsReady&&<div className="relative w-full min-w-0 overflow-x-auto" role="region" aria-label="待确认收款表格横向滚动"><ExcelTable className="min-w-full table-fixed" style={{width:'100%'}} toolbarContainer={tableToolbar} filterModel={model}><colgroup>{columnWidths.map((width,i)=><col key={i} style={{width}}/>)}</colgroup><thead><tr>{headers.map((h,i)=><th className="whitespace-nowrap" key={h} data-excel-no-filter={i===5?'true':undefined}>{h}</th>)}</tr></thead><tbody>{model.rows.map(c=>{const draft=getDraft(c),proofs:Row[]=feed.customerProofs.filter((p:Row)=>c.proofIds.includes(p.id)),rowValues=values(c);return <tr key={c.id} id={'ar-claim-'+c.id} tabIndex={-1} aria-label={'待确认 '+c.reference}>
 <td data-filter-value={String(rowValues[0])}><strong>{c.customer}</strong><div><Button className="text-link" variant="link" disabled={busy} onClick={()=>onDetail(c.id)} aria-label={'查看待确认报汇 '+c.id}>{c.piNumbers.join('、')}</Button></div><small>{c.payer} · {c.createdBy}</small>{c.payerAccount&&<div><small>客户付款账号：{c.payerAccount}</small></div>}{c.payerAccountOwner==='third_party'&&<Badge variant="outline">第三方付款待复核</Badge>}{c.status==='exception'&&<Badge variant="outline">查账异常</Badge>}</td>
 <td data-filter-value={String(c.amountCents/100)}><strong>{money(c.amountCents)}</strong><div>{c.currency}</div><small>{c.date} 汇出</small></td>
 <td data-filter-value={String(rowValues[2])}>{proofs.map(p=><Button className="text-link" key={p.id} variant="link" onClick={()=>onProof(p)}>{p.filename}</Button>)}{!proofs.length&&<span>待补：{c.missingProofReason||'未提供'}</span>}</td>
 <td data-filter-value={accountFor(c)+' · '+draft.reference}>{c.bankPrefill?.status==='ready'&&c.bankPrefill.accounts.length===1?<><strong>{accountFor(c)}</strong><div><small>{c.bankPrefill.basis} · 已带入</small></div></>:c.bankPrefill?.accounts.length?<select aria-label={'选择收款账户 '+c.reference} value={accountFor(c)} disabled={busy} onChange={e=>patch(c,{account:e.target.value})}><option value="">请选择已有账户</option>{c.bankPrefill.accounts.map((a:string)=><option key={a} value={a}>{a}</option>)}</select>:<Input aria-label={'补充收款账户 '+c.reference} value={accountFor(c)} maxLength={240} disabled={busy} placeholder="资料缺失，补充一次" onChange={e=>patch(c,{account:e.target.value})}/>}<Input aria-label={'银行流水号 '+c.reference} value={draft.reference} maxLength={240} disabled={busy} onChange={e=>patch(c,{reference:e.target.value})}/></td>
 <td data-filter-value={draft.file?.name||'待上传'}><Input id={'bank-slip-'+c.id} aria-label={'公司水单 '+c.reference} hidden type="file" accept="image/png,image/jpeg,application/pdf" disabled={busy} onChange={e=>patch(c,{file:e.target.files?.[0]||null})}/><Button variant="outline" disabled={busy} onClick={()=>document.getElementById('bank-slip-'+c.id)?.click()}>{draft.file?'重新选择':'上传公司水单'}</Button>{draft.file&&<p>{draft.file.name}</p>}</td>
 <td><div className="row-actions"><Button variant="outline" aria-label={'确认到账 '+c.reference} disabled={busy||c.payerAccountOwner==='third_party'||!accountFor(c).trim()||!date||!draft.reference.trim()||!draft.file} onClick={()=>void confirm(c)}>{busyId===c.id?'确认中…':'确认到账'}</Button><Button className="text-link" variant="link" disabled={busy} onClick={()=>onException(c,context(c))}>差异／特殊处理</Button>{drafts[c.id]&&<Button className="text-link" variant="link" disabled={busy} onClick={()=>discard(c.id)}>清除填写</Button>}</div>{errors[c.id]&&<p role="alert">{errors[c.id]}</p>}</td>
 {rowValues.slice(6).map((v,i)=><td key={i} data-filter-value={String(v??'')}>{String(v??'')}</td>)}
 </tr>})}{!model.rows.length&&<tr><td colSpan={headers.length}>当前范围没有待确认收款。</td></tr>}</tbody></ExcelTable></div>}
 </section>;
}
