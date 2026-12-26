'use client';
import {deskNumber} from '@/lib/ie-desk-format';
import {useEffect,useRef,useState} from 'react';
import type {IeSourceDetail} from '@/lib/ie-quote-source';
import {customerRows,factoryRows,writeQuoteWorkbook,type QuotePart,type SheetRows} from '@/lib/ie-desk-quote-output';
import {stages,type FlowView} from '@/lib/ie-desk-flow';
import {getBusinessTeamScope} from './business-team-client';
import type {DeskEditorProps} from './ie-desk-types';
import {flowPath} from './ie-desk-handoff';
import {request} from './ui';

function printRows(rows:SheetRows){
 const frame=document.createElement('iframe');
 frame.title='打印客户报价单';
 frame.style.cssText='width:0;height:0;border:0;position:fixed';
 document.body.appendChild(frame);
 const doc=frame.contentDocument,win=frame.contentWindow;
 if(!doc||!win){frame.remove();throw Error('无法打开打印窗口。');}
 doc.title=String(rows[0][1]);
 const style=doc.createElement('style');
 style.textContent='@page {size:A4 landscape;margin:16mm}body{font:12px Arial,sans-serif}table{border-collapse:collapse;width:100%}td{padding:9px;white-space:pre-wrap;border-bottom:1px solid #ddd;overflow-wrap:anywhere}tr:first-child{font-size:20px}tr:first-child,tr:nth-child(3),tr:nth-last-child(2){font-weight:bold}tr{break-inside:avoid}';
 doc.head.appendChild(style);
 const table=doc.createElement('table');
 doc.body.appendChild(table);
 rows.forEach((row,i)=>{
  const tr=table.insertRow();
  row.forEach((v,j)=>{
   const cell=tr.insertCell();
   cell.textContent=display(v,i,j,false);
   if(i===rows.length-1&&j===1)cell.colSpan=7;
   if(i===0)cell.colSpan=j<2?3:2;
   if(i===1&&j%2)cell.colSpan=3;
  });
 });
 try{win.focus();win.print();}finally{setTimeout(()=>frame.remove(),1000);}
}
function display(v:string|number|null,i:number,j:number,internal:boolean){
 if(v==null)return '—';
 if(typeof v==='number'&&!internal&&i>=3&&j>=4)return deskNumber(v);
 return String(v);
}

export function DeskQuoteSheet({context,internal}:{context:DeskEditorProps;internal:boolean}){
 const {detail,input,trial,currency,siblings,dirty,editing,auxDirty}=context;
 const id=detail.source.id,team=getBusinessTeamScope();
 const [selected,setSelected]=useState([id]),[english,setEnglish]=useState(false);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [result,setResult]=useState<{parts:QuotePart[];views:FlowView[]}>();
 const controller=useRef<AbortController|null>(null);
 const changed=dirty||auxDirty||!!editing;
 useEffect(()=>{
  const ac=new AbortController(),options={signal:ac.signal};
  controller.current=ac;
  setResult(undefined);setError('');
  async function load(){
   const items=await Promise.all(selected.map(async key=>{
    const [d,v]:[IeSourceDetail,FlowView]=await Promise.all([
     key===id?detail:request('ie-quote-sources?id='+encodeURIComponent(key),undefined,options),
     request(flowPath(key),undefined,options)
    ]);
    if(d.source.customerAccountId!==detail.source.customerAccountId||d.source.model!==detail.source.model||
       d.source.id!==key||d.basisKey!==v.basisKey||(d.draft?.version??0)!==v.draftVersion)
     throw Error('报价资料已更新，请刷新后再试。');
    const part:QuotePart={processes:d.processes,bomRouting:d.bomRouting,source:d.source,input:key===id?input:d.input,trial:key===id&&trial?trial:d.trial,version:v.draftVersion};
    return {part,v};
   }));
   if(!ac.signal.aborted&&team===getBusinessTeamScope())setResult({parts:items.map(t=>t.part),views:items.map(t=>t.v)});
  }
  void load().catch(e=>{if(!ac.signal.aborted)setError((e as Error).message);});
  return ()=>ac.abort();
 },[selected,id,team,detail.basisKey,detail.draft?.version]);
 const parts=result?.parts??[],views=result?.views??[];
 const tables=parts.length?internal?parts.map(factoryRows):[customerRows(parts,currency,english)]:[];
 const approved=views.every(v=>v.stage==='approved'&&v.currency===currency&&!v.issues.length);
 const pending=changed||!internal&&views.some(v=>!v.draftVersion);
 const blocked=busy||!parts.length||pending||!internal&&!approved;
 async function output(print:boolean){
  const signal=controller.current?.signal;
  if(blocked||!signal||signal.aborted)return;
  setBusy(true);setError('');
  try{
   const targets=views.map(({id,draftVersion,version,basisKey})=>({id,draftVersion,version,basisKey}));
   const file=print?null:await writeQuoteWorkbook(parts,internal,currency,english);
   const check=await request('ie-desk-output',{targets,currency,internal},{signal});
   if(signal.aborted||getBusinessTeamScope()!==team||!check.verified)return;
   if(file){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([file],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    a.download=(internal?'内部出厂报价-':english?'Quotation-':'客户报价-')+detail.source.model+'.xlsx';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
   }else printRows(tables[0]);
  }catch(e){if(!signal.aborted)setError((e as Error).message);}
  finally{if(!signal.aborted)setBusy(false);}
 }
 return <>
  <div className="btnrow">
   <button type="button" disabled={busy} className={selected.length===1?'primary':''} onClick={()=>setSelected([id])}>当前配色</button>
   <button type="button" disabled={busy||siblings.length>50} onClick={()=>setSelected(siblings.map(r=>r.id))}>同款全部配色</button>
   {!internal&&<><button type="button" disabled={busy} onClick={()=>setEnglish(false)}>中文</button>
    <button type="button" disabled={busy} onClick={()=>setEnglish(true)}>English</button></>}
  </div>
  <div className="btnrow">{siblings.map(r=><label key={r.id}><input type="checkbox" aria-label={'导出 '+r.color} disabled={busy||r.id===id}
   checked={selected.includes(r.id)} onChange={e=>setSelected(e.target.checked?[...selected,r.id]:selected.filter(k=>k!==r.id))}/>{r.color}</label>)}</div>
  {internal?<p className="desk-note warning">内部成本明细，仅供工厂核价，禁止外发。</p>:
   <div className="hint">{parts.map((p,i)=>p.source.color+' · '+stages[views[i].stage]+' '+views[i].currency).join('　')}</div>}
  {pending?<div className="desk-note warning">试算预览，请先保存各配色的报价。</div>:!internal&&!approved&&<p className="desk-note warning">仅供预览。所选配色全部按 {currency} 批准后可打印和下载。</p>}
  {!result&&!error&&<div role="status">正在核对报价版本…</div>}
  {internal&&result&&<>
   <div className="scroll"><table><thead><tr>{['配色','状态','成本 ¥','出厂价 ¥','出厂价 · 报价币种'].map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{siblings.map(r=>{
     const current=parts.find(p=>p.source.id===r.id);
     const saved=context.library.find(b=>r.draftVersion?b.kind==='draft'&&b.sourceId===r.id&&b.sourceVersion===r.version&&b.version===r.draftVersion:b.kind==='source'&&b.id===r.id);
     const cny=current?current.trial.sale.targetCny:saved?.breakdown?.targetCny;
     const usd=current?current.trial.sale.targetUsd:saved?.breakdown?.currency==='USD'?saved.breakdown.targetPrice:undefined;
     const fmt=deskNumber;
     return <tr key={r.id}><td>{r.color}</td><td><span className="tag">{r.draftVersion?'已保存 V'+r.draftVersion:'来源原价'}</span></td>
      <td>{fmt(current?current.trial.amounts.cost:saved?.cost)}</td><td>{fmt(cny)}</td><td>{currency} {fmt(currency==='USD'?usd:cny)}</td></tr>;
    })}</tbody></table></div>
   <p className="hint">每色独立工作表，含材料、工序、费用及出厂价。请核对原始单价与未定项。</p>
   <details><summary>核对所选配色内部明细</summary>{tables.map((rows,k)=><div className="scroll" key={k}><table><tbody>
    {rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{display(v,i,j,true)}</td>)}</tr>)}
   </tbody></table></div>)}</details>
  </>}
  {!internal&&tables.map((rows,index)=><section key={index} className="desk-letter">
   <div className="between"><img alt="DOON" src="/brand/doon-eyewear-manufacturing.jpg"/><h2>{english?'QUOTATION':'产品报价单'}</h2></div>
   <div className="between"><b>{input.business?.title||detail.source.customerName}</b><small>{input.business?.sales}　{new Date().toLocaleDateString('sv-SE')}　·　{currency}</small></div>
   <div className="scroll"><table><thead><tr>{rows[2].map((v,j)=><th key={j}>{v}</th>)}</tr></thead><tbody>
    {rows.slice(3,-2).map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{display(v,i+3,j,false)}</td>)}</tr>)}
   </tbody></table></div>
   <h2>{rows.at(-2)?.[0]}　{currency} {display(rows.at(-2)?.[7]??null,3,7,false)}</h2>
   <div>{input.business?.terms}</div>
  </section>)}
  {error&&<p role="alert">{error}</p>}
  <div className="btnrow">
   <button type="button" className="primary" disabled={blocked} onClick={()=>output(false)}>{internal?'下载内部 IE 报价 Excel · '+selected.length+' 色':'下载客户报价 Excel'}</button>
   {!internal&&<button type="button" disabled={blocked} onClick={()=>output(true)}>打印 / 另存 PDF</button>}
  </div>
 </>;
}
