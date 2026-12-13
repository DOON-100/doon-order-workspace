'use client';
import {today} from '@/lib/business-date';
import {notify} from './ui-feedback';
import {MoneyInput} from './money-input';
import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Textarea} from '@/components/ui/textarea';
import {CustomerProjectRecordDialog} from './customer-project-record-dialog';
import {ServiceSearchSelect} from './service-search-select';
import {useArTableColumns} from './ar-table-defaults';
import {ExcelTable,useExcelColumnFilters,type ExcelFilterModel} from './excel-table';
import {useBusinessTeamScope} from './business-team-context';
import {Field,Input,request,dateTime} from './ui';
import {clientId} from '@/lib/client-id';
import {uploadPiAttachment,uploadBankProof} from './ar-file-preview';
import {ArOrderPiConfirmationList} from './ar-order-pi-confirmation-list';
import {ArOrderPiProofPreview} from './ar-order-pi-proof-preview';
type Row=Record<string,any>;
const amounts=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=(v:number)=>Number.isFinite(v)?amounts.format(v/100):'待核对';
const decimal=(v:number)=>(v/100).toFixed(2);
const stateLabels:Record<string,string>={submitted:'待银行确认',exception:'查账异常',matched:'银行已确认',withdrawn:'报汇已撤回'};
const claimValues=(r:Row)=>[r.customer,r.piNumbers.join('、'),r.payer,r.date,r.currency,r.amountCents/100,r.reference,stateLabels[r.status],r.createdBy,r.createdAt,r.note,r.reason,r.version,r.missingProofReason];
const receiptValues=(r:Row)=>[r.customer,r.receivingEntity,r.date,r.currency,...['amountCents','allocatedCents','legacyUsedCents','availableCents'].map(k=>typeof r[k]==='number'?r[k]/100:null),r.reference,r.account,r.payer,r.active?'已到账':r.sourceKind==='legacy_workbook'&&r.sourceApproval==='approved'?'已到账 · 资料待核':'已冲回／撤销引用',r.sourceKind,r.confirmedBy,r.confirmedAt,r.note,r.version,r.differenceReason,r.sourceId,r.sourceVersion,r.sourceLineIndex];
const allocationValues=(r:Row)=>[r.piNo,r.currency,r.amountCents/100,r.remainingCents/100,r.date,r.confirmedBy,r.reason,r.createdAt,r.id];
const receiptHeaders=['客户／待认领','收款主体','到账日','币种','实际净到账','本模块已分配','原账已用','可用余额','银行流水号','收款账户','付款人','状态','原账来源','确认人','确认时间','说明','版本','差额核对说明','原账记录编号','原账版本','原账行索引'];

const allocationHeaders=['PI 编号','币种','原分配金额','当前有效金额','到账日期','确认人','分配依据','记录时间','分配编号'];
const paymentColumns={
 claim:{
  headers:['客户','对应 PI','付款人','汇出日','币种','客户报汇金额','参考号','查账状态','提交人','提交时间','备注','处理原因','版本','水单待补原因'],
  details:['客户','PI','付款人','汇出日','币种','报汇金额','参考号','状态','提交人','提交时间','说明','处理原因','版本','水单待补原因'],
  values:claimValues,link:1,filter:'报汇',amounts:{5:'amountCents'},
 },
 receipt:{
  headers:receiptHeaders,
  details:['客户','收款主体','到账日','币种','净到账金额','本模块已分配','原账已用','可用余额','银行流水','账户','付款人','状态','原账来源','确认人','确认时间','说明','版本','差额核对说明','原账记录编号','原账版本','原账行索引'],
  values:receiptValues,link:8,filter:'收款',amounts:{4:'amountCents',5:'allocatedCents',6:'legacyUsedCents',7:'availableCents'},
 },
 allocation:{
  headers:allocationHeaders,details:allocationHeaders,values:allocationValues,link:0,filter:'分配',
  amounts:{2:'amountCents',3:'remainingCents'},
 },
};
type PaymentKind=keyof typeof paymentColumns;
export function ArOrderPiPaymentsPanel({data,initialReceiptId='',onDirtyChange,onDialogClose}:{
 data:any;
 initialReceiptId?:string;
 onDialogClose?:()=>void;
 onDirtyChange?:(dirty:boolean)=>void;
}){
 const dialogOnly=!!initialReceiptId;
 const receiptColumnsReady=useArTableColumns(receiptHeaders,[0,1,2,3,4,5,7,8,9,11,13]);
 const team=useBusinessTeamScope()?.teamId||'',scope=[data.me.id,data.arModuleAccess?.scopeKey,team].join('|'),cache=useQueryClient(),q=useQuery({queryKey:['ar-order-pi-payments',scope,data.revision],queryFn:({signal})=>request('ar-order-pi-payments-data?'+new URLSearchParams({teamId:team}),undefined,{signal}),retry:false});
 const [tab,setTab]=useState('receipts'),[mode,setMode]=useState(''),[form,setForm]=useState<Row>({}),[detail,setDetail]=useState<Row|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[proof,setProof]=useState<any>(null),[windowScope,setWindowScope]=useState(''),[file,setFile]=useState<File|null>(null);
 const pending=useRef<{key:string;token:string}|null>(null),uploadToken=useRef(''),inflight=useRef(false),sequence=useRef(0),controller=useRef<AbortController|null>(null),scopeRef=useRef(scope),initial=useRef('');scopeRef.current=scope;
 const [inlineDirty,setInlineDirty]=useState(false);
 const dialogDirty=!!mode&&!mode.endsWith('-detail'),dirty=inlineDirty||dialogDirty;
 useEffect(()=>{onDirtyChange?.(dirty||busy);return()=>onDirtyChange?.(false);},[dirty,busy,onDirtyChange]);
 useEffect(()=>{const guard=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[dirty]);
 useEffect(()=>{controller.current?.abort();sequence.current++;setMode('');setDetail(null);setForm({});setProof(null);setFile(null);setError('');setInlineDirty(false);pending.current=null;return()=>{controller.current?.abort();sequence.current++;};},[scope]);
 useEffect(()=>{if(q.isError){controller.current?.abort();sequence.current++;setMode('');setDetail(null);setProof(null);setFile(null);}},[q.isError]);
 const feed=q.data,pis:Row[]=feed?.pis||[],claims:Row[]=feed?.claims||[],receipts:Row[]=feed?.receipts||[],allocations:Row[]=feed?.allocations||[],proofs:Row[]=feed?.proofs||[];
 const claimModel=useExcelColumnFilters(claims,claimValues),receiptModel=useExcelColumnFilters(receipts,receiptValues),allocationModel=useExcelColumnFilters(allocations,allocationValues);
 const entity=(id:string)=>feed?.entities.find((e:Row)=>e.id===id)?.name||id;

 function display(kind:PaymentKind,r:Row,value:unknown,index:number){
  const amounts:Record<number,string|undefined>=paymentColumns[kind].amounts;
  const field=amounts[index];
  if(field)return money(r[field]);
  if(kind==='receipt'&&index===1)return entity(String(value));
  return String(value??'');
 }
 function renderDetail(kind:PaymentKind,record:Row) {
  const {values,details}=paymentColumns[kind];
  return <dl className="form-grid">{values(record).map((v,i)=>
   <div key={i}><dt>{details[i]}</dt><dd>{display(kind,record,v,i)}</dd></div>
  )}</dl>;
 }
 function renderPayments(kind:PaymentKind,model:ExcelFilterModel<Row>){
  const {headers,values,link,filter}=paymentColumns[kind];
  return <>
   <p>{kind==='receipt'?'公司全量收款 · ':''}匹配 {model.rows.length} / {model.total} 条 <Button className="text-link" variant="link" onClick={model.clearFilters}>清除{filter}筛选</Button></p>
   <div className="relative w-full min-w-0 overflow-x-auto">
    <ExcelTable className="w-full min-w-full" filterModel={model}>
     <thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody>{model.rows.map(r=><tr key={r.id}>{values(r).map((v,i)=>{
      const label=kind==='receipt'?'查看到账 '+(r.reference||r.id):kind==='claim'?'查看报汇 '+r.id:'查看分配 '+r.piNo;
      return <td key={i} data-filter-value={kind==='allocation'?undefined:String(v??'')}>
       {i===link?<Button className="text-link" variant="link" aria-label={label} onClick={()=>void show(kind,r.id)}>
        {kind==='receipt'?r.reference||'查看到账详情':String(v)}
       </Button>:display(kind,r,v,i)}
      </td>;
     })}</tr>)}</tbody>
    </ExcelTable>
   </div>
  </>;
 }
 const patch=(p:Row)=>setForm(v=>({...v,...p}));
 function open(kind:string,values:Row){controller.current?.abort();sequence.current++;setMode(kind);setForm(values);setWindowScope(scope);setError('');setFile(null);uploadToken.current='';pending.current=null;}
 const close=()=>{if(busy||dialogDirty&&!window.confirm('放弃未提交的修改？'))return;controller.current?.abort();sequence.current++;setMode('');setDetail(null);setProof(null);setFile(null);setError('');if(dialogOnly)onDialogClose?.();};
 function payerDefaults(p?:Row){const options=p?feed?.payerAccounts?.[p.customerId+'|'+p.currency]||[]:[];return options.length===1?{payer:options[0].payer,payerAccount:options[0].account,payerAccountOwner:'customer',payerAccountManual:false}:{payer:'',payerAccount:'',payerAccountOwner:'unknown',payerAccountManual:false};}
 function report(){
  open('report',{piIds:[],piVersions:{},amount:'',currency:'',date:today(),reference:'',proofIds:[],missingProofReason:'',note:'',...payerDefaults()});
 }
 useEffect(()=>{if(initialReceiptId&&feed&&!q.isError&&!q.isFetching&&initial.current!==scope+'|receipt|'+initialReceiptId){initial.current=scope+'|receipt|'+initialReceiptId;if(feed.canConfirm){setTab('receipts');const r=feed.receipts.find((r:Row)=>r.id===initialReceiptId);if(r?.active&&r.sourceValid&&r.customerId&&r.availableCents>0)allocate(r);else void show('receipt',initialReceiptId);}else setTab('allocations');}},[initialReceiptId,feed,scope,q.isError,q.isFetching]);
 function bank(c?:Row,values:Row={}){setNotice('');open('bank',{customerId:c?.customerId||'',receivingEntity:c?.receivingEntity||'',account:'',reference:'',payer:c?.payer||'',payerAccount:c?.payerAccount||'',payerAccountOwner:c?.payerAccountOwner||'unknown',date:'',currency:c?.currency||'',amount:c?(c.amountCents/100).toFixed(2):'',proofKey:'',sourceKey:'manual',sourceKind:'manual',sourceId:'',sourceVersion:0,sourceLineIndex:0,claimVersions:c?{[c.id]:c.version}:{},differenceReason:'',note:'',...values});if(values.file)setFile(values.file);}
 function chooseSource(key:string){const r=feed.existing.find((r:Row)=>r.kind+'|'+r.id+'|'+r.lineIndex===key);if(!r){patch({sourceKey:'manual',sourceKind:'manual',sourceId:'',sourceVersion:0,sourceLineIndex:0});return;}patch({sourceKey:key,sourceKind:r.kind,sourceId:r.id,sourceVersion:r.version,sourceLineIndex:r.lineIndex,customerId:r.customerId||form.customerId,receivingEntity:r.receivingEntity||form.receivingEntity,account:r.account||'',reference:r.reference||'',payer:r.payer||'',date:r.date,currency:r.currency,amount:decimal(r.amountCents)});}
 async function refresh(){await cache.invalidateQueries({predicate:q=>String(q.queryKey[0]).startsWith('ar-')||String(q.queryKey[0]).startsWith('project-')||String(q.queryKey[0]).startsWith('collection')});}
 async function send(action:string,body:Row){const key=JSON.stringify({action,body});if(pending.current?.key!==key)pending.current={key,token:clientId()};const result=await request(action,{...body,token:pending.current.token});pending.current=null;return result;}
 async function show(kind:PaymentKind,id:string){controller.current?.abort();const seq=++sequence.current,abort=new AbortController();controller.current=abort;setMode(kind+'-detail');setWindowScope(scope);setDetail(null);setError('');const at=scope;try{const result=await request('ar-order-pi-'+kind+'-detail?'+new URLSearchParams({id,teamId:team}),undefined,{signal:abort.signal});if(seq===sequence.current&&scopeRef.current===at&&!abort.signal.aborted)setDetail(result);}catch(e){if(seq===sequence.current&&(e as Error).name!=='AbortError')setError((e as Error).message);}}
 async function submit(){if(inflight.current)return;inflight.current=true;setBusy(true);setError('');const at=scope;try{
  if(mode==='report'){
   const {piIds,piVersions,amount,currency,payer,date,reference,proofIds,missingProofReason,note,payerAccount,payerAccountOwner}=form;
   let ids = proofIds;
   if (file) {
     const pi = pis.find(p => p.id === piIds[0]);
     if (!pi) throw new Error('请选择当前可访问的 PI。');
     const token = uploadToken.current ||= clientId();
     const result = await uploadPiAttachment({id: pi.id, version: String(piVersions[pi.id])}, file, 'customer_proof', '客服报汇附件，资料由人工填写', {token});
     ids = [...new Set([...ids, result.item.id])];
   }
   await send('ar-order-pi-claim-submit',{piIds,piVersions,amount,currency,payer,date,reference,proofIds:ids,missingProofReason,note,payerAccount,payerAccountOwner});
   if(at!==scopeRef.current)return;
   setNotice('报汇已提交，待 Ivy 银行确认。实收与待收金额保持不变。');
  }else if(mode==='bank'){
   let p=proofs.find(p=>p.kind+'|'+p.id===form.proofKey);
   if (file) {
     const token = uploadToken.current ||= clientId();
     p = (await uploadBankProof(file, {note:'Ivy／应收管理员保存的银行收款原件'}, token)).item;
   }
   if(!p)throw new Error('请选择或上传公司银行收款原件。');const {customerId,receivingEntity,account,reference,payer,date,currency,amount,sourceKind,sourceId,sourceVersion,sourceLineIndex,claimVersions,differenceReason,note,payerAccount,payerAccountOwner}=form;
   await send('ar-order-pi-receipt-confirm',{customerId,receivingEntity,account,reference,payer,date,currency,amount,proofKind:p.kind,proofId:p.id,proofHash:p.hash,sourceKind,sourceId,sourceVersion,sourceLineIndex,claimVersions,differenceReason,note,bankChecked:true,payerAccount,payerAccountOwner});setNotice('');notify.success('确认成功');
  }else if(mode==='allocate'){await send('ar-order-pi-allocate',{receiptId:form.receiptId,receiptVersion:form.receiptVersion,expectedAvailableCents:form.expectedAvailableCents,lines:form.lines,reason:form.reason});setNotice('分配已确认，PI 实收及待收余额已更新。');}
  else if(mode==='release'){await send('ar-order-pi-allocation-release',form);setNotice('分配已撤回，PI 待收及银行可用余额已恢复，原记录仍保留。');}
  else if(mode==='cancel'){await send('ar-order-pi-receipt-cancel',form);setNotice('已冲回误录／撤销本模块引用，原记录及依据保留。');}
  else if(mode==='customer'){await send('ar-order-pi-receipt-customer',form);setNotice('已认领客户，可继续分配至对应 PI。');}
  else if(mode==='match'){await send('ar-order-pi-claim-match',form);setNotice('报汇已关联已有到账，不重复登记银行流水。');}
  else if(mode==='claim-event'){await send('ar-order-pi-claim-event',form);setNotice('报汇处理已留痕，金额不变。');}
  if(at!==scopeRef.current)return;setMode('');setDetail(null);setFile(null);await refresh();if(dialogOnly)onDialogClose?.();
 }catch(e){if(at===scopeRef.current){setError((e as Error).message);}}finally{inflight.current=false;setBusy(false);}}
 function allocate(r:Row){open('allocate',{receiptId:r.id,receiptVersion:r.version,expectedAvailableCents:r.availableCents,customerId:r.customerId,currency:r.currency,receivingEntity:r.receivingEntity,lines:[],reason:''});}
 function togglePi(p:Row,checked:boolean){const amount=decimal(Math.max(0,Math.min(p.balanceCents,form.expectedAvailableCents-form.lines.reduce((n:number,l:Row)=>n+Math.round(Number(l.amount)*100),0))));patch({lines:checked?[...form.lines,{piId:p.id,piVersion:p.version,expectedBalanceCents:p.balanceCents,amount}]:form.lines.filter((l:Row)=>l.piId!==p.id)});}
 const first=pis.find(p=>p.id===form.piIds?.[0]),reportChoices=first?pis.filter(p=>p.customerId===first.customerId&&p.currency===first.currency&&p.receivingEntity===first.receivingEntity&&p.teamId===first.teamId):[],reportProofs=(feed?.customerProofs||[]).filter((p:Row)=>form.piIds?.includes(p.piId));
 const accounts:Row[]=first?feed.payerAccounts?.[first.customerId+'|'+first.currency]||[]:[];
 function changePayer(value:string,selected:boolean){
  if(selected&&value==='__new__'){
   patch({payerAccount:'',payerAccountOwner:'unknown',payerAccountManual:true});
   return;
  }
  const account=accounts.find(a=>a.account===value);
  patch({payerAccount:value,payerAccountOwner:selected||account?'customer':'unknown',...(account?.payer?{payer:account.payer}:{})});
 }
 function payerOwner(label:string){
  return form.payerAccount&&<Field label={label}>
   <select aria-label={label} value={form.payerAccountOwner||'unknown'} onChange={e=>patch({payerAccountOwner:e.target.value})}>
    <option value="unknown">待核对</option><option value="customer">客户本人</option><option value="third_party">第三方付款</option>
   </select>
  </Field>;
 }
 function uploadInput(label:string,aria:string){
  return <Field label={label}>
   <Input aria-label={aria} type="file" accept="image/png,image/jpeg,application/pdf" onChange={e=>{
    setFile(e.target.files?.[0]||null);
    uploadToken.current='';
   }}/>
  </Field>;
 }
 function paymentInput(key:'account'|'reference'|'payer'|'amount'|'date'|'missingProofReason',label:string,aria=label){
  const required=key!=='missingProofReason'&&(key!=='reference'||mode==='bank');
  const limited=key==='payer'||key==='reference'||key==='account';
  return <Field label={label}>
   <Input aria-label={aria} required={required} value={form[key]} maxLength={limited?240:undefined}
    type={key==='date'?'date':undefined} inputMode={key==='amount'?'decimal':undefined}
    onChange={e=>patch({[key]:e.target.value})}/>
  </Field>;
 }
 const titles:Record<string,string>={report:'客户已汇款／提交查账',bank:'Ivy 确认银行实际到账',allocate:'确认分配至 PI',release:'撤回 PI 分配',cancel:'冲回误录／撤销收款引用',customer:'认领到账客户',match:'报汇关联已有到账','claim-event':'处理报汇','claim-detail':'客户报汇详情','receipt-detail':'银行收款详情','allocation-detail':'PI 分配详情'};
 if(q.isPending||dialogOnly&&!mode&&q.isFetching)return dialogOnly?<CustomerProjectRecordDialog title="分配至 PI" description="" busy={false} onClose={()=>onDialogClose?.()}><p role="status">正在读取收款资料…</p></CustomerProjectRecordDialog>:<p role="status">正在读取收款…</p>;if(q.isError||!feed){const content=<div role="alert">{(q.error as Error)?.message||'读取失败'}<Button variant="outline" onClick={()=>void q.refetch()}>重试</Button></div>;return dialogOnly?<CustomerProjectRecordDialog title="读取收款失败" description="" busy={false} onClose={()=>onDialogClose?.()}>{content}</CustomerProjectRecordDialog>:content;}
 return <section>{!dialogOnly&&<><header className="panel-title"><div><h3>收款记录</h3></div><div className="row-actions"><Button variant="outline" disabled={busy||dirty} onClick={()=>void q.refetch()}>刷新收款资料</Button>{feed.canWrite&&<Button variant="outline" disabled={!!mode||busy||inlineDirty} onClick={report}>客户已汇款</Button>}{feed.canConfirm&&<Button variant="outline" disabled={!!mode||busy||inlineDirty} onClick={()=>bank()}>特殊收款登记</Button>}</div></header>
 {feed.canConfirm&&<div className="metrics">{Object.entries(feed.totals).flatMap(([c,t]:[string,any])=>[['已知银行到账',t.confirmedCents],['本模块已分配',t.allocatedCents],['可用待分配',t.unallocatedCents]].map(([label,value])=><div className="metric" key={c+label}><span>{label} · {c}</span><strong>{money(value as number)}</strong></div>))}</div>}
 {receipts.some(r=>r.sourceKind==='legacy_workbook'&&r.sourceApproval==='approved'&&!r.active)&&<p className="muted">历史已到账中有金额或币种待核对的记录，以上仅汇总已知金额。</p>}
 {notice&&<p role="status" className="success">{notice}</p>}{error&&!mode&&<p role="alert" className="error">{error}</p>}
 {<Field label="收款状态"><select aria-label="收款状态" value={tab} disabled={busy||dirty} onChange={e=>setTab(e.target.value)}>{feed.canConfirm&&<><option value="pending">待银行确认（{claims.filter(c=>['submitted','exception'].includes(c.status)).length}）</option><option value="receipts">银行到账／待分配</option></>}<option value="allocations">PI 分配记录</option><option value="claims">全部客户报汇</option></select></Field>}

 {tab==='pending'&&feed.canConfirm&&<ArOrderPiConfirmationList key={scope} feed={feed} scopeKey={scope} disabled={busy||!!mode} onDirtyChange={setInlineDirty} onBusyChange={setBusy} onConfirmed={async()=>{setNotice('');notify.success('确认成功');await refresh();}} onProof={p=>{setWindowScope(scope);setProof(p);}} onDetail={id=>void show('claim',id)} onException={(c,values)=>bank(c,values)}/>}
 {tab==='claims'&&renderPayments('claim',claimModel)}
 {tab==='receipts'&&feed.canConfirm&&receiptColumnsReady&&renderPayments('receipt',receiptModel)}
 {tab==='allocations'&&renderPayments('allocation',allocationModel)}
 </>}
 {mode&&windowScope===scope&&!q.isError&&<CustomerProjectRecordDialog title={titles[mode]} description="" busy={busy} onClose={close}>
 {error&&<p role="alert" className="error">{error}</p>}
 {mode==='allocation-detail'&&(!detail?<p role="status">正在读取分配…</p>:<>{renderDetail('allocation',detail.item)}{feed.canConfirm&&<Button variant="outline" onClick={()=>void show('receipt',detail.item.receiptId)}>查看对应银行收款</Button>}<h4>撤回记录</h4>{detail.releases.map((r:Row)=><p key={r.id}>{money(r.amountCents)} {r.currency} · {r.createdBy} · {dateTime(r.createdAt)} · {r.reason}</p>)}</>)}
 {mode==='claim-detail'&&(!detail?<p role="status">正在读取报汇…</p>:<>{renderDetail('claim',detail.item)}{detail.item.proofIds.map((id:string)=>{const p=feed.customerProofs.find((p:Row)=>p.id===id);return p&&<Button className="text-link" key={id} variant="link" onClick={()=>setProof(p)}>{p.filename}</Button>;})}<p>{detail.item.missingProofReason}</p><div className="row-actions">{feed.canConfirm&&detail.item.status!=='matched'&&detail.item.status!=='withdrawn'&&<><Button variant="outline" onClick={()=>{setMode('');setTab('pending');}}>返回待确认列表</Button><Button variant="outline" onClick={()=>open('match',{receiptId:'',receiptVersion:1,claimVersions:{[detail.item.id]:detail.item.version},differenceReason:'',reason:''})}>关联已有到账</Button><Button variant="outline" onClick={()=>open('claim-event',{id:detail.item.id,version:detail.item.version,status:'exception',reason:''})}>标记查账异常</Button></>}{feed.canWrite&&detail.item.status!=='matched'&&<Button variant="outline" onClick={()=>open('claim-event',{id:detail.item.id,version:detail.item.version,status:'submitted',reason:'重新提交查账'})}>重新提交查账</Button>}{feed.canWrite&&detail.item.status!=='matched'&&detail.item.status!=='withdrawn'&&<Button variant="outline" onClick={()=>open('claim-event',{id:detail.item.id,version:detail.item.version,status:'withdrawn',reason:''})}>撤回报汇</Button>}{feed.canConfirm&&detail.item.receiptId&&<Button variant="outline" onClick={()=>void show('receipt',detail.item.receiptId)}>查看匹配到账</Button>}</div><h4>处理记录</h4>{detail.events.map((e:Row)=><p key={e.id}>{stateLabels[e.status]} · {e.createdBy} · {dateTime(e.createdAt)} · {e.reason}</p>)}</>)}
 {mode==='receipt-detail'&&(!detail?<p role="status">正在读取银行收款…</p>:<>{renderDetail('receipt',detail.item)}{proofs.find(p=>p.id===detail.item.proofId)&&<Button className="text-link" variant="link" onClick={()=>setProof(proofs.find(p=>p.id===detail.item.proofId))}>查看公司银行原件</Button>}{!detail.item.sourceValid&&<p role="alert">原收款依据已变化，已阻止继续分配，请核对原账。</p>}<div className="row-actions">{detail.item.active&&detail.item.customerId&&<Button variant="outline" disabled={detail.item.availableCents<=0||!detail.item.sourceValid} onClick={()=>allocate(detail.item)}>分配至 PI</Button>}{detail.item.active&&!detail.item.customerId&&<Button variant="outline" onClick={()=>open('customer',{id:detail.item.id,version:detail.item.version,customerId:'',reason:''})}>认领客户</Button>}{detail.item.active&&!(detail.item.sourceKind==='legacy_workbook'&&detail.item.sourceApproval==='approved')&&<Button variant="outline" disabled={detail.item.allocatedCents>0} onClick={()=>open('cancel',{id:detail.item.id,version:detail.item.version,reason:''})}>{detail.item.sourceKind==='manual'?'误录冲回':'撤销本模块引用'}</Button>}</div><h4>对应 PI 分配</h4>{detail.allocations.map((a:Row)=><div className="row-actions" key={a.id}><span>{a.piNo} · 有效分配 {money(a.remainingCents)} {a.currency} · {a.reason}</span><Button variant="outline" disabled={!a.remainingCents} onClick={()=>open('release',{allocationId:a.id,expectedRemainingCents:a.remainingCents,amount:decimal(a.remainingCents),reason:''})}>撤回分配</Button></div>)}<h4>确认与更正历史</h4>{detail.history.map((h:Row)=><details key={h.id}><summary>{h.actor} · {dateTime(h.createdAt)} · {h.action}</summary><p>{h.reason||h.snapshot.note||h.snapshot.reason||h.snapshot.customerBasis||''}</p></details>)}{detail.cancellations.map((e:Row)=><p key={e.id}>已冲回／撤销引用 · {e.createdBy} · {e.reason}</p>)}</>)}
 {dialogDirty&&<form onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={busy}><div className="form-grid">
 {mode==='report'&&<><Field label="首张对应 PI"><ServiceSearchSelect aria-label="报汇首张 PI" required value={form.piIds[0]||''} onChange={e=>{const p=pis.find(p=>p.id===e.target.value);patch({piIds:[p!.id],piVersions:{[p!.id]:p!.version},currency:p!.currency,proofIds:[],...payerDefaults(p)});}}>{pis.map(p=><option key={p.id} value={p.id}>{p.piNo} · {p.customer} · {p.currency}</option>)}</ServiceSearchSelect></Field>{first&&<Field label="客户／收款主体"><p>{first.customer} · {entity(first.receivingEntity)} · {first.currency}</p></Field>}<Field label="同笔汇款还对应其他 PI" wide>{reportChoices.filter(p=>p.id!==form.piIds[0]).map(p=><label key={p.id}><Checkbox aria-label={'合并报汇 '+p.piNo} checked={form.piIds.includes(p.id)} onCheckedChange={checked=>patch({piIds:checked?[...form.piIds,p.id]:form.piIds.filter((id:string)=>id!==p.id),piVersions:{...form.piVersions,[p.id]:p.version}})}/>{p.piNo} · 待收 {money(p.balanceCents)}</label>)}</Field>
  {paymentInput('payer','付款人','客户报汇付款人')}
  <Field label="客户付款账号">
   {accounts.length&&!form.payerAccountManual
    ? <ServiceSearchSelect aria-label="选择客户付款账号" value={form.payerAccount||''} onChange={e=>changePayer(e.target.value,true)}>
       {accounts.map(a=><option key={a.account} value={a.account}>{a.account}</option>)}
       <option value="__new__">新增付款账号</option>
      </ServiceSearchSelect>
    : <>
       <Input aria-label="客户付款账号" list="known-customer-payer-accounts" value={form.payerAccount||''} maxLength={240} onChange={e=>changePayer(e.target.value,false)}/>
       <datalist id="known-customer-payer-accounts">{accounts.map(a=><option key={a.account} value={a.account}/>)}</datalist>
      </>}
  </Field>
  {payerOwner('付款账号归属')}
  {paymentInput('amount','客户报汇金额')}
  {paymentInput('date','客户汇出日期')}
  {paymentInput('reference','汇款参考号','客户汇款参考号')}
  <Field label="已有客户水单" wide>{reportProofs.map((p:Row)=><label key={p.id}><Checkbox checked={form.proofIds.includes(p.id)} onCheckedChange={checked=>patch({proofIds:checked?[...form.proofIds,p.id]:form.proofIds.filter((id:string)=>id!==p.id)})}/>{p.filename}</label>)}</Field>
  {uploadInput('上传客户水单','报汇客户水单')}
  {paymentInput('missingProofReason','水单待补原因')}
  <Field label="报汇说明" wide><Textarea value={form.note} onChange={e=>patch({note:e.target.value})}/></Field></>}
 {mode==='bank'&&<><Field label="收款来源"><select aria-label="收款来源" value={form.sourceKey} onChange={e=>chooseSource(e.target.value)}><option value="manual">新银行流水</option>{feed.existing.map((r:Row)=><option key={r.kind+'|'+r.id+'|'+r.lineIndex} value={r.kind+'|'+r.id+'|'+r.lineIndex}>{r.kind==='project_receipt'?'项目已确认到账':'实收总表已确认'} · {r.date} · {r.currency} {money(r.amountCents)} · {r.reference}</option>)}</select></Field><Field label="收款客户"><ServiceSearchSelect aria-label="到账客户" value={form.customerId} onChange={e=>patch({customerId:e.target.value})}><option value="">待认领</option>{feed.customers.map((c:Row)=><option key={c.id} value={c.id}>{c.customerCode} · {c.customer}</option>)}</ServiceSearchSelect></Field><Field label="收款主体"><select aria-label="到账收款主体" required value={form.receivingEntity} onChange={e=>patch({receivingEntity:e.target.value})}><option value="">请选择</option>{feed.entities.map((e:Row)=><option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
  {paymentInput('account','实际收款账户')}
  {paymentInput('reference','银行唯一流水号')}
  {paymentInput('payer','银行实际付款人')}
  <Field label="银行核对的客户付款账号"><Input aria-label="银行核对的客户付款账号" value={form.payerAccount||''} maxLength={240} onChange={e=>patch({payerAccount:e.target.value,payerAccountOwner:'unknown'})}/></Field>
  {payerOwner('已核对的付款账号归属')}
  {paymentInput('date','实际到账日')}
  <Field label="到账币种"><select aria-label="到账币种" required value={form.currency} onChange={e=>patch({currency:e.target.value})}><option value="">请选择</option>{feed.currencies.map((c:string)=><option key={c}>{c}</option>)}</select></Field>
  {paymentInput('amount','实际净到账金额')}
  <Field label="已有公司银行原件"><select aria-label="公司银行原件" value={form.proofKey} onChange={e=>patch({proofKey:e.target.value})}><option value="">请选择或上传新原件</option>{proofs.map(p=><option key={p.kind+'|'+p.id} value={p.kind+'|'+p.id}>{p.filename}</option>)}</select></Field>
  {uploadInput('上传公司银行原件','银行收款水单')}
  <Field label="匹配客服报汇" wide>{claims.filter(c=>c.status!=='matched'&&c.status!=='withdrawn'&&c.customerId===form.customerId&&c.currency===form.currency&&c.receivingEntity===form.receivingEntity).map(c=><label key={c.id}><Checkbox aria-label={'匹配报汇 '+c.reference} checked={!!form.claimVersions[c.id]} onCheckedChange={checked=>{const versions={...form.claimVersions};if(checked)versions[c.id]=c.version;else delete versions[c.id];patch({claimVersions:versions});}}/>{c.piNumbers.join('、')} · {money(c.amountCents)} {c.currency} · {c.reference}</label>)}</Field><Field label="差额核对说明" wide><Textarea aria-label="到账差额说明" value={form.differenceReason} onChange={e=>patch({differenceReason:e.target.value})}/></Field><Field label="银行核对备注" wide><Textarea aria-label="银行核对备注" value={form.note} onChange={e=>patch({note:e.target.value})}/></Field></>}
 {mode==='allocate'&&<><p>可分配 {money(form.expectedAvailableCents)} {form.currency} · {entity(form.receivingEntity)}</p><Field label="选择对应 PI 并核对分配金额" wide>{pis.filter(p=>p.customerId===form.customerId&&p.currency===form.currency&&p.receivingEntity===form.receivingEntity&&p.balanceCents>0).map(p=>{const selected=form.lines.find((l:Row)=>l.piId===p.id);return <div className="row-actions" key={p.id}><label><Checkbox aria-label={'分配至 '+p.piNo} checked={!!selected} onCheckedChange={checked=>togglePi(p,checked===true)}/>{p.piNo} · 待收 {money(p.balanceCents)}</label>{selected&&<MoneyInput currency={form.currency} aria-label={'分配金额 '+p.piNo} required value={selected.amount} onChange={e=>patch({lines:form.lines.map((l:Row)=>l.piId===p.id?{...l,amount:e.target.value}:l)})}/>}</div>;})}</Field><p>本次合计 {form.lines.reduce((n:number,l:Row)=>n+(Number(l.amount)||0),0).toFixed(2)} {form.currency}</p></>}
 {mode==='release'&&paymentInput('amount','撤回金额','撤回分配金额')}
 {mode==='customer'&&<Field label="认领客户"><ServiceSearchSelect aria-label="认领到账客户" required value={form.customerId} onChange={e=>patch({customerId:e.target.value})}>{feed.customers.map((c:Row)=><option key={c.id} value={c.id}>{c.customerCode} · {c.customer}</option>)}</ServiceSearchSelect></Field>}
 {mode==='match'&&<><Field label="选择已有到账"><ServiceSearchSelect aria-label="关联已有到账" required value={form.receiptId} onChange={e=>{const r=receipts.find(r=>r.id===e.target.value)!;patch({receiptId:r.id,receiptVersion:r.version});}}>{receipts.filter(r=>r.active).map(r=><option key={r.id} value={r.id}>{r.reference} · {r.customer} · {money(r.amountCents)} {r.currency}</option>)}</ServiceSearchSelect></Field><Field label="合付／差额说明"><Textarea value={form.differenceReason} onChange={e=>patch({differenceReason:e.target.value})}/></Field></>}
 {!['report','bank'].includes(mode)&&<Field label={mode==='allocate'?'分配依据':'处理原因'} wide><Textarea aria-label={mode==='allocate'?'PI 分配依据':'收款处理原因'} required value={form.reason} onChange={e=>patch({reason:e.target.value})}/></Field>}
 </div><div className="row-actions"><Button type="submit" variant="outline" disabled={busy||mode==='allocate'&&!form.lines.length}>{busy?'正在提交…':mode==='report'?'提交待查账':mode==='bank'?'确认':mode==='allocate'?'确认本次分配':'确认并留痕'}</Button></div></fieldset></form>}
 </CustomerProjectRecordDialog>}
 {proof&&windowScope===scope&&!q.isError&&<ArOrderPiProofPreview attachment={proof} scopeKey={scope} onClose={()=>setProof(null)} onDenied={()=>{setProof(null);setDetail(null);setMode('');void q.refetch();}}/>}
 </section>;
}
