'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {Download} from 'lucide-react';
import {deskRoutes,deskSource} from '@/lib/ie-desk-materials';
import {rfqPurchase,rfqVendorKey,rfqVendorLabel} from '@/lib/ie-source-rfq';
import {ieCostMultiply,ieCostSum} from '@/lib/ie-quote-calculation';
import {slotTitle,type ProductionView} from '@/lib/ie-production-bom';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import type {DeskEditorProps} from './ie-desk-types';
import {taxLabel} from './ie-desk-rfq-dialog';
import {deskNumber} from '@/lib/ie-desk-format';
import {ReadFailure,useSourcePage} from './ie-quote-source-shared';
import {request} from './ui';
import {ServiceSearchSelect} from './service-search-select';
import './styles/ie-desk-rfq.css';

const display=(v:number|null|undefined,places:2|4=2)=>v==null?'':deskNumber(v,places);
const columns=['物料 / 编码','层级及去向','单位','用量 / 副','净需求量','采购供应商','原价 / 税别','未税价','金额 / 副','模具费'];
const boardColumns=['物料名称','物料编码','层级及去向','单位','用量 / 副','净需求量','IE 参考未税价'];

function purchaseData({input,detail}:DeskEditorProps,actual:number|null){
 const source=deskSource(detail.source,input),count=actual??input.quantity;
 const routes=new Map(deskRoutes(input,detail.bomRouting).map(row=>[row.id,row]));
 const units=new Map(input.units.map(m=>[m.id,m.unit])),edits=new Map(input.materialEdits.map(m=>[m.id,m]));
 const prefix=[source.customerCode,source.model,source.color];
 const rows=rfqPurchase(source,input,count,detail.inquiryExcluded).map(item=>{
  const {row,chosen,required,amount,total,status}=item;
  const route=routes.get(row.id),slot=slotTitle(route?.slot??'');
  const tax=chosen?taxLabel(chosen.item.tax):'';
  const fields=[[row.name,row.code,route?.pos].filter(Boolean).join(' · '),slot,row.unit,row.usage,required,
   chosen?rfqVendorLabel(chosen.sheet):status,chosen?.item.price,chosen?.net,amount,chosen?.item.tool];
  const values=[...prefix,row.code,row.name,row.spec,route?.pos,slot,row.unit,row.usage,count,required,
   chosen?.sheet.vendorCode,chosen?.sheet.vendor,chosen?.item.price,tax,chosen?.net,amount,total,chosen?.item.tool,status];
  return {...item,slot,tax,fields,values,pos:route?.pos};
 });
 const boards=source.materials.flatMap(m=>{
  const route=routes.get(m.id);
  if(route?.slot==='semi'||(route?route.supply!=='板料':!m.name.includes('板料')))return [];
  const unit=units.get(m.id)??(m.unitStatus==='confirmed'?m.unit:'');
  const {usage,basePrice}={...m,...edits.get(m.id)};
  const required=usage&&count?ieCostMultiply([usage,count],8):null;
  const slot=slotTitle(route?.slot??'');
  return [{id:m.id,fields:[m.name,m.materialCode,slot,unit,usage,required,basePrice],
   values:[...prefix,m.materialCode,m.name,m.specification,route?.pos,slot,unit,usage,count,required,basePrice,'请按排料和实际采购单位另核，未计入配件采购']}];
 });
 return {count,rows,boards,other:source.materials.length-rows.length-boards.length};
}

export default function DeskPurchase(props:DeskEditorProps){
 const {input,detail:{source},patch,go,saving}=props;
 const team=getBusinessTeamScope(),id=source.id;
 const [state,setState]=useState<{id:string;quantity:number|null;error?:string}>();
 const [attempt,setAttempt]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const life=useRef<AbortController|null>(null);
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal;
  life.current=controller;
  const active=()=>!signal.aborted&&team===getBusinessTeamScope();
  const action='ie-production-bom?id='+encodeURIComponent(id);
  setState(undefined);
  async function load(){
   const value:ProductionView=await request(action,undefined,{signal});
   if(!active())return;
   const latest=value.history.at(-1);
   if(!latest){setState({id,quantity:null});return;}
   const locked:ProductionView=await request(action+'&version='+latest.version,undefined,{signal});
   if(!active())return;
   if(locked.locked!==latest.version||locked.data.model!==source.model||locked.data.color!==source.color||!locked.data.orderQty)
    throw Error('锁定的生产 BOM 与当前款色或投产量不一致，请重新核对。');
   setState({id,quantity:locked.data.orderQty});
  }
  void load().catch(cause=>{if(active())setState({id,quantity:null,error:cause instanceof Error?cause.message:'投产量读取失败。'});});
  return ()=>controller.abort();
 },[id,source.model,source.color,team,attempt]);
 const actual=state?.quantity??null;
 const {rows,boards,other,count}=useMemo(()=>purchaseData(props,actual),[props.input,props.detail,actual]);
 const model=useSortedExcelColumnFilters(rows,r=>r.fields);
 const boardModel=useSortedExcelColumnFilters(boards,r=>r.fields);
 const {visible,pager}=useSourcePage(model,id),boardPage=useSourcePage(boardModel,id);
 const pending=rows.filter(r=>!r.chosen).length,unready=rows.filter(r=>!r.chosen||!r.row.unit||!r.required).length;
 const amounts=rows.flatMap(r=>r.amount===null?[]:[r.amount]);
 function choose(id:string,vendorKey:string){
  if(!input.rfq)return;
  const purchase=(input.rfq.purchase??[]).filter(x=>x.id!==id);
  if(vendorKey)purchase.push({id,vendorKey});
  patch({rfq:{...input.rfq,purchase}});
 }
 async function download(){
  setError('');setBusy(true);
  const signal=life.current?.signal,active=()=>!signal?.aborted&&getBusinessTeamScope()===team;
  try{
   const xlsx=await import('xlsx');
   if(!active())return;
   const headers=['客户编码','款号','色号','物料编码','物料名称','规格','使用部位','层级及去向','单位','用量 / 副',
    actual?'投产副数':'报价基数（仅试算）','净需求量','供应商编号','供应商名称','原始单价','税别','采购未税单价',
    '未税金额 / 副',actual?'订单未税金额':'试算未税金额','模具费（单列）','选价依据'];
   const book=xlsx.utils.book_new();
   const append=(name:string,head:string[],items:{values:(string|number|undefined|null)[]}[])=>{
    const sheet=xlsx.utils.aoa_to_sheet([head,...items.map(row=>row.values)]);
    sheet['!cols']=head.map(()=>({wch:19}));
    xlsx.utils.book_append_sheet(book,sheet,name);
   };
   append('外购配件',headers,rows);
   if(boards.length)append('板料需求',[...headers.slice(0,12),'IE 参考未税价','说明'],boards);
   xlsx.writeFile(book,[source.customerCode,source.model,source.color,'采购BOM.xlsx'].join('_'));
  }catch{if(active())setError('采购 BOM 导出失败，请重试。');}
  finally{if(active())setBusy(false);}
 }
 if(state?.error)return <ReadFailure message={state.error} retry={()=>setAttempt(n=>n+1)}/>;
 if(state?.id!==id)return <p role="status">正在核对最新锁定投产量…</p>;
 return <div className="stack desk-page desk-rfq">
  <section className="card sp stack">
   <div className="wrap">
    <div><small className="green">{source.customerCode} · {source.model} · {source.color}</small><h2>采购 BOM</h2></div>
    <div className="btnrow">
     <button type="button" className="small" onClick={()=>go('inquiry')}>查看按款询价</button>
     <button type="button" className="primary" onClick={download} disabled={busy||(!rows.length&&!boards.length)}>
      <Download size={16}/>{busy?'正在导出…':'下载采购 BOM'}</button>
    </div>
   </div>
   <div className="desk-stats">
    <div><small>外购配件</small><strong>{rows.length} 项</strong></div>
    <div><small>待回价或重选</small><strong>{pending} 项</strong></div>
    <div><small>已计配件 / 副 · 未税</small><strong>{amounts.length?'¥ '+display(ieCostSum(amounts)):'—'}</strong></div>
    <div><small>另核板料</small><strong>{boards.length} 项</strong></div>
   </div>
   {error&&<p role="alert">{error}</p>}
  </section>
  <section className="card">
   <div className="sp wrap"><h2>外购配件明细</h2>
    <span className="tag">{actual?'已锁定投产量 ':'报价基数试算 '}{count??'待核'} 副</span></div>
   <p className="desk-tip">默认取最低未税价。换供应商只影响本色采购，报价成本保持原值。净需求量为用量 × 订单副数，未加损耗。模具费单列。
    {other>0&&'另有 '+other+' 项客供、自制、委外或半成品未计入采购。'}</p>
   {!!unready&&<p className="desk-note warning">{unready} 项价格、单位或用量待核，导出时缺失值留空。请在下单前复核。</p>}
   <div className="ieq-source-scroll">
    <ExcelTable aria-label="外购配件明细" filterModel={model}>
     <thead><tr>{columns.map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody>{visible.map(({row,slot,pos,chosen,low,vendorKey,stale,quotes,required,status,tax,amount})=><tr key={row.id}>
      <td><b>{row.name}</b><small>{[row.code,pos].filter(Boolean).join(' · ')}</small></td>
      <td>{slot}</td><td>{row.unit}</td><td>{row.usage}</td><td>{required}</td>
      <td>{(low||stale)&&<ServiceSearchSelect aria-label={row.name+' 采购供应商'} value={vendorKey??''} disabled={saving}
       onChange={e=>choose(row.id,e.target.value)}>
       {stale&&<option value={vendorKey} disabled>原供应商无价，请重选</option>}
       <option value="">自动取低{low?' · '+rfqVendorLabel(low.sheet):''}</option>
       {quotes.map(q=><option key={rfqVendorKey(q.sheet)} value={rfqVendorKey(q.sheet)}>{rfqVendorLabel(q.sheet)}　{display(q.net,4)}</option>)}
      </ServiceSearchSelect>}<small className={chosen?'':'orange'}>{status}</small></td>
      <td>{display(chosen?.item.price,4)}<small>{tax}</small></td><td><b>{display(chosen?.net,4)}</b></td>
      <td>{display(amount)}</td><td>{display(chosen?.item.tool)}</td>
     </tr>)}
     {!visible.length&&<tr><td colSpan={10}>暂无外购配件，请先核对 IE 材料明细。</td></tr>}</tbody>
    </ExcelTable>
   </div>{pager}
  </section>
  {!!boards.length&&<section className="card">
   <div className="sp wrap"><h2>板料需求</h2><span className="tag">独立核算</span></div>
   <p className="desk-tip">板料用量来自 IE。采购前需按排料、损耗和实际采购单位核对，参考价不计入上方配件小计。</p>
   <div className="ieq-source-scroll"><ExcelTable aria-label="板料需求" filterModel={boardModel}>
    <thead><tr>{boardColumns.map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{boardPage.visible.map(row=><tr key={row.id}>{row.fields.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody>
   </ExcelTable></div>{boardPage.pager}
  </section>}
 </div>;
}
