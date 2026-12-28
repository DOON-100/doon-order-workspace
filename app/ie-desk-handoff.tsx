'use client';
import {deskNumber} from '@/lib/ie-desk-format';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogTitle,DialogHeader,DialogDescription} from '@/components/ui/dialog';
import {stages,actions,type FlowAction,type FlowView} from '@/lib/ie-desk-flow';
import {request} from './ui';
import type {DeskEditorProps} from './ie-desk-types';
import {getBusinessTeamScope} from './business-team-client';
import {useSourceRead} from './ie-quote-source-shared';
import {formatIeAmount} from './ie-manual-cost-cell';

export const flowPath=(id:string)=>'ie-desk-flow?id='+encodeURIComponent(id);
function reference({id,draftVersion,version,basisKey}:FlowView){return {id,draftVersion,version,basisKey};}
function useDeskFlow({detail,dirty,auxDirty,editing}:DeskEditorProps){
 const [denied,setDenied]=useState('');
 const team=getBusinessTeamScope(),id=detail.source.id;
 const version=detail.draft?.version??0;
 const {value,error,retry}=useSourceRead<FlowView>(flowPath(id)+'&draft='+version,team,setDenied);
 const mismatch=value&&value.id!==id;
 const v=mismatch?null:value;
 const stale=dirty||auxDirty||!!editing||!v||v.basisKey!==detail.basisKey||v.draftVersion!==version;
 return {v,stale,team,id,readError:mismatch?'读取到的报价与当前款色不一致，请重新读取。':denied||error,
  retry:()=>{setDenied('');retry();}};
}

export function DeskHandoff(props:DeskEditorProps){
 const {tab,go,openReview}=props;
 const {v,stale}=useDeskFlow(props);
 const status=v&&!stale?stages[v.stage]:'待核价';
 return <>
  <div className="between"><small>报价进度</small><b>{status}</b></div>
  <Button type="button" className="full primary top" onClick={openReview}>
   {status==='待核价'||status==='已退回'?'核价并转业务评估':'查看交接与审批'}</Button>
  <button type="button" className="link small" onClick={()=>go(tab==='sales'?'home':'sales')}>{tab==='sales'?'查看核价总览':'查看业务定价'}</button>
 </>;
}

export function DeskHandoffDialog({editor,close}:{editor:DeskEditorProps;close:()=>void}){
 const {detail,saving,currency,refreshSource}=editor;
 const {v,stale,team,id,readError,retry}=useDeskFlow(editor);
 const [confirm,setConfirm]=useState<FlowAction|null>(null),[note,setNote]=useState('');
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function apply(action:FlowAction){
  if(!v||busy||saving||stale)return;
  setError('');setBusy(true);
  try{
   await request('ie-desk-flow',{action,note,currency:action==='approve'?v.currency:currency,targets:[reference(v)]});
   if(team!==getBusinessTeamScope())return;
   close();refreshSource(id);
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)close();}}>
   <DialogContent className="ie-desk desk-dialog">
    <DialogHeader><DialogTitle>交接与审批 · {detail.source.model} / {detail.source.color}</DialogTitle>
     <DialogDescription>工程核价 → 生产复核 → 业务定价 → 总经理批准。修改报价后须重新核对。</DialogDescription></DialogHeader>
    {v?<div className="stack">
     <div className="between"><b>{stages[v.stage]}</b><span>草稿 V{v.draftVersion}</span></div>
     <div>人民币 {detail.trial.amounts.cny==null?'—':formatIeAmount(detail.trial.amounts.cny,2)} 元 / 副　美元 {detail.trial.amounts.usd==null?'—':formatIeAmount(detail.trial.amounts.usd,2)} / 副</div>
     {stale&&<p className="desk-note warning">请先保存报价或重新读取当前版本。</p>}
     {v.issues.map((issue,i)=><p key={i} className="desk-note warning">{issue}</p>)}
     {detail.trial.issues.map((issue,i)=><small key={i}>{issue}</small>)}
     {!stale&&!!v.allowed.length&&<>
      <input maxLength={500} aria-label="交接备注" placeholder="交接备注，退回时必填" value={note} onChange={e=>setNote(e.target.value)}/>
      {confirm?<div className="stack">
       <p>请确认当前版本、币种 {confirm==='approve'?v.currency:currency} 和对客价格。提交后保留操作记录。</p>
       <div className="btnrow"><button type="button" className="primary" disabled={busy} onClick={()=>apply(confirm)}>确认执行 · {actions[confirm]}</button>
        <button type="button" disabled={busy} onClick={()=>setConfirm(null)}>取消</button></div>
      </div>:<div className="btnrow">{v.allowed.map(a=><button type="button" key={a} className={a==='return'?'':'primary'}
       disabled={a!=='return'&&!!v.issues.length} onClick={()=>setConfirm(a)}>{actions[a]}</button>)}</div>}
     </>}
     {v.history.slice().reverse().map((event,i)=><div key={i}><b>{stages[event.stage]}</b>　{event.author}　{event.time}<div>{event.note}</div></div>)}
    </div>:!readError&&!error&&<p>正在复核报价版本…</p>}
    {readError&&<div role="alert">{readError} <Button type="button" onClick={retry}>重新读取</Button></div>}
    {error&&<p role="alert">{error}</p>}
   </DialogContent>
  </Dialog>;
}

export function DeskSalesBatch(props:DeskEditorProps){
 const {detail,siblings,library,currency,select,dirty,saving,refreshSource}=props;
 const [selected,setSelected]=useState<string[]>([]),[price,setPrice]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [preview,setPreview]=useState<FlowView[]>([]);
 const team=getBusinessTeamScope();
 const current=detail.source.id;
 const money=(amount:number|null|undefined)=>amount==null?'—':formatIeAmount(amount,2);
 const rows=siblings.map(item=>{
  const saved=item.draftVersion?library.find(r=>r.sourceId===item.id&&r.sourceVersion===item.version&&r.kind==='draft'&&r.version===item.draftVersion):
   library.find(r=>r.kind==='source'&&r.id===item.id);
  return {item,saved};
 });
 async function update(){
  setBusy(true);setError('');
  try{
   if(!preview.length){
    const results:FlowView[]=await Promise.all(selected.map(id=>request(flowPath(id))));
    if(results.some(view=>!view.draftVersion||view.draftVersion!==siblings.find(item=>item.id===view.id)?.draftVersion))
     throw Error('配色尚未保存或已更新，请刷新。');
    if(team===getBusinessTeamScope())setPreview(results);
   }else{
    await request('ie-desk-flow',{action:'batch',targets:preview.map(reference),currency,unitPrice:Number(price)});
    if(team===getBusinessTeamScope())refreshSource(current);
   }
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 return <section className="card sp stack">
  <div className="wrap"><h2>同款业务报价 · {siblings.length} 色</h2>
   <div className="btnrow"><button type="button" onClick={props.newColor}>新增配色</button>
    <button type="button" className="soft" onClick={props.preview}>合并客户报价</button></div>
  </div>
  <div className="scroll"><table><thead><tr>{['统一定价','色号','数量','成本 / 副','出厂价 ¥','对客价','币种','版本','操作'].map(h=><th key={h}>{h}</th>)}</tr></thead>
   <tbody>{rows.map(({item,saved})=><tr key={item.id}>
    <td><input type="checkbox" aria-label={'统一定价 '+item.color} checked={selected.includes(item.id)} disabled={busy||!!preview.length||!saved||!item.draftVersion}
     onChange={e=>setSelected(e.target.checked?[...selected,item.id]:selected.filter(id=>id!==item.id))}/></td>
    <td>{item.color}</td><td>{(item.id===current?props.input.quantity:saved?.quantity??item.quantity)??'—'}</td>
    <td>{deskNumber(item.id===current?props.trial?.amounts.cost:saved?.cost,item.basisOnly?3:2)}</td>
    <td>{money(item.id===current?props.trial?.sale.targetCny:saved?.breakdown?.targetCny)}</td>
    <td>{money(currency==='CNY'?item.id===current?props.trial?.amounts.cny:saved?.cny:item.id===current?props.trial?.amounts.usd:saved?.usd)}</td><td>{currency}</td><td>{item.draftVersion?'V'+item.draftVersion:'未保存'}</td>
    <td><button type="button" className="link small" disabled={item.id===current} onClick={()=>select(item.id)}>打开配色</button></td>
   </tr>)}</tbody></table></div>
  <div className="btnrow"><label>统一最终价 · {currency}<input type="number" disabled={!!preview.length||busy} min="0" step="any" value={price} onChange={e=>setPrice(e.target.value)}/></label>
   <button type="button" disabled={dirty||props.auxDirty||!!props.editing||saving||busy||!selected.length||!(Number(price)>0)} onClick={update}>{preview.length?'确认创建新版本':'预览统一定价'}</button>
   {!!preview.length&&<button type="button" onClick={()=>setPreview([])}>取消</button>}
   {!!preview.length&&<span>将为 {preview.length} 色另存核价草稿，原审批不沿用。</span>}
  </div>
  <p className="hint">保存各色核价草稿后可统一定价。调整单价后须重新复核。</p>
  {error&&<p role="alert">{error}</p>}
 </section>;
}
