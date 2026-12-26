'use client';
import {deskNumber} from '@/lib/ie-desk-format';

import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {BookOpen,Download,FolderOpen,Pencil,Settings} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {ieCostSum} from '@/lib/ie-quote-calculation';
import {
 applyRfqSheet,rfqComparison,rfqLineAmount,rfqMaterials,rfqSelection,rfqVendorKey,rfqVendorLabel,
 type RfqSheet
} from '@/lib/ie-source-rfq';
import {readRfqWorkbook,rfqFileLimit,rfqTemplate} from '@/lib/ie-source-rfq-workbook';
import {downloadBusinessTeamFile,getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {RfqReview,rfqDate,taxLabel,type RfqDraft} from './ie-desk-rfq-dialog';
import type {DeskEditorProps} from './ie-desk-types';
import {formatIeAmount} from './ie-manual-cost-cell';
import {pageSize,useSourcePage} from './ie-quote-source-shared';
import {DeskSupplierDirectory,supplierChoices,useSupplierDirectory,type SupplierChoice} from './ie-desk-rfq-suppliers';
import {Field} from './ui';
import {ServiceSearchSelect} from './service-search-select';
import './styles/ie-desk-rfq.css';

type Props=DeskEditorProps&{selected:string[];children?:ReactNode;openLists:()=>void};
type Comparison=ReturnType<typeof rfqComparison>;
type Popup={draft:RfqDraft}|{names:string[];pick:(name:string)=>void}|{error:string}|{remove:RfqSheet}|{suppliers:true}|{download:true};
const count=(sheet:RfqSheet)=>sheet.items.filter(row=>row.price!==null).length;
const taxes=(sheet:RfqSheet)=>[...new Set(sheet.items.filter(row=>row.price!==null).map(row=>taxLabel(row.tax)))].join(' / ');
const message=(error:unknown)=>error instanceof Error?error.message:'无法核对询价信息，请重试。';

function Replies({sheets,open,remove,download,disabled}:{
 sheets:RfqSheet[];open:(sheet:RfqSheet)=>void;remove:(sheet:RfqSheet)=>void;download:(sheet:RfqSheet)=>void;disabled:boolean;
}){
 const model=useSortedExcelColumnFilters(sheets,row=>[row.vendorCode,row.vendor,row.filename||'手工录入',row.date,count(row),taxes(row),null]);
 const {visible,pager}=useSourcePage(model);
 if(!sheets.length)return <div className="desk-rfq-empty">尚未收到回价。供应商可在询价单中直接填写单价和模具费。</div>;
 return <>
  <div className="ieq-source-scroll">
   <ExcelTable filterModel={model} aria-label="供应商回价">
    <thead><tr>{['供应商编号','供应商名称','回价文件','更新日期','有价项','税别'].map(h=><th key={h}>{h}</th>)}<th data-excel-no-filter>操作</th></tr></thead>
    <tbody>{visible.map(sheet=><tr key={rfqVendorKey(sheet)}>
     <td>{sheet.vendorCode}</td>
     <td><button type="button" disabled={disabled} className="link small" onClick={()=>open(sheet)}>{sheet.vendor}</button></td>
     <td>{sheet.filename?<button type="button" disabled={disabled} className="link small" onClick={()=>download(sheet)}>
      <Download size={14}/>{sheet.filename}
     </button>:'手工录入'}</td>
     <td>{sheet.date}</td><td>{count(sheet)}</td><td>{taxes(sheet)}</td>
     <td><div className="btnrow">
      <button type="button" disabled={disabled} className="small link" onClick={()=>open(sheet)}>查看及修订</button>
      <button type="button" disabled={disabled} className="small flat desk-rfq-remove" onClick={()=>remove(sheet)}>移除</button>
     </div></td>
    </tr>)}</tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&pager}
 </>;
}

function Matrix({rows,sheets}:{rows:Comparison;sheets:RfqSheet[]}){
 const model=useSortedExcelColumnFilters(rows,({row,quotes,best,low,gap})=>[
  [row.name,row.code,row.spec].join(' '),row.unit,...sheets.map(s=>quotes.find(q=>q.sheet===s)?.net??null),
  best?.net??null,low?.net??null,gap
 ]);
 const {visible,pager}=useSourcePage(model);
 const choice=(quote:Comparison[number]['best'])=>quote&&<>
  <b>{deskNumber(quote.net,4)}</b><small>{rfqVendorLabel(quote.sheet)}</small>
 </>;
 return <>
  <div className="ieq-source-scroll">
   <ExcelTable filterModel={model} aria-label="供应商横向比价">
    <thead><tr>
     <th>配件 / 编码</th><th>单位</th>
     {sheets.map(sheet=><th key={rfqVendorKey(sheet)}>{rfqVendorLabel(sheet)}</th>)}
     <th>报价取高 · 未税</th><th>采购推荐 · 未税</th><th>价差 / 副</th>
    </tr></thead>
    <tbody>{visible.map(({row,quotes,best,low,gap})=><tr key={row.id}>
     <td>{row.name}<small>{[row.code,row.spec].filter(Boolean).join(' · ')}</small></td>
     <td>{row.unit}</td>
     {sheets.map(s=>{
      const quote=quotes.find(v=>v.sheet===s);
      return <td key={rfqVendorKey(s)} className={quote&&quote===best?'desk-rfq-high':''}>
       {quote&&<><b>{deskNumber(quote.net,4)}</b>
        <small>{taxLabel(quote.item.tax)} {deskNumber(quote.item.price,4)}
         {quote.item.tool!==null?' · 模 '+deskNumber(quote.item.tool):''}</small></>}
      </td>;
     })}
     <td>{best?choice(best):<span className="tag w">待回价</span>}</td><td>{choice(low)}</td><td>{gap!==null&&formatIeAmount(gap,2)}</td>
    </tr>)}
    {!visible.length&&<tr><td colSpan={sheets.length+5}>尚无可比价的外购配件</td></tr>}</tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&pager}
 </>;
}

function matrixValues({detail:{source},input}:Props,rows:Comparison){
 const sheets=input.rfq?.sheets??[];
 const headers=['客户编码','款号','色号','物料编码','物料名称','规格','单位','用量 / 副',
  ...sheets.flatMap(s=>['原价','税别','未税价','模具费'].map(label=>rfqVendorLabel(s)+' '+label)),
  '报价供应商','最高未税价','报价模具费','建议采购供应商','最低未税价','采购模具费','最高与最低差额 / 副'];
 const choice=(quote:Comparison[number]['best'])=>quote?[rfqVendorLabel(quote.sheet),quote.net,quote.item.tool]:['','',''];
 return [headers,...rows.map(({row,quotes,best,low,gap})=>[
  source.customerCode,source.model,source.color,row.code,row.name,row.spec,row.unit,row.usage,
  ...sheets.flatMap(sheet=>{
   const quote=quotes.find(q=>q.sheet===sheet);
   return quote?[quote.item.price,taxLabel(quote.item.tax),quote.net,quote.item.tool]:['','','',''];
  }),...choice(best),...choice(low),gap
 ])];
}

export default function DeskRfq(props:Props){
 const {detail:{source},input,saving,setAuxDirty,openCatalog,selected,saveRfq}=props;
 const materials=useMemo(()=>rfqMaterials(source,input,props.detail.inquiryExcluded),[source,input,props.detail.inquiryExcluded]);
 const sheets=useMemo(()=>input.rfq?.sheets??[],[input.rfq]);
 const matrix=useMemo(()=>rfqComparison(materials,sheets,input.rfq?.netPrecision===10),[materials,sheets,input.rfq?.netPrecision]);
 const priced=matrix.filter(r=>r.best);
 const subtotal=priced.length&&priced.every(({row})=>row.usage!=null&&row.usage>0)?
  ieCostSum(priced.map(({row,best})=>rfqLineAmount(best!.net,row.usage!))):null;
 const [popup,setPopup]=useState<Popup>(),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const fileInput=useRef<HTMLInputElement>(null),trigger=useRef<HTMLElement|null>(null),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
 const disabled=busy||saving;
 const directory=useSupplierDirectory();
 const [prefill,setPrefill]=useState('');
 const vendors=useMemo(()=>supplierChoices(props.catalog,sheets,directory.value??undefined),[props.catalog,sheets,directory.value]);
 const available=vendors.filter(s=>s.active);
 const selectedVendor=available.find(v=>rfqVendorKey(v)===prefill);
 function chooseVendor(v:SupplierChoice){
  setPrefill(rfqVendorKey(v));pop({download:true});
 }
 function pop(next:Popup){
  if(!popup&&!trigger.current)trigger.current=document.activeElement as HTMLElement|null;
  setNotice('');setPopup(next);setAuxDirty('draft' in next||'names' in next);
 }
 function close(saved=false,also=0){
  setPopup(undefined);setAuxDirty(false);
  setNotice(saved?'已保存'+(also?' '+(also+1)+' 个配色':'本配色')+'回价，匹配项按最高未税价更新，保留人工调整。':'');
 }
 function manual(previous?:RfqSheet){
  try{
   const items=previous?.items??rfqSelection(materials,selected).map(({id,unit},index)=>({
    id,unit,row:index+1,price:null,tax:null,tool:null,note:''
   }));
   pop({draft:{previous,missing:false,sheet:{
    vendor:previous?.vendor??'',vendorCode:previous?.vendorCode??'',filename:'',sha256:'',sheet:'',date:'',acknowledged:false,items
   }}});
  }catch(error){pop({error:message(error)});}
 }
 async function run(action:(active:()=>boolean)=>Promise<void>){
  const team=getBusinessTeamScope();
  const active=()=>mounted.current&&getBusinessTeamScope()===team;
  setBusy(true);setNotice('');
  try{await action(active);}
  catch(error){if(active())pop({error:message(error)});}
  finally{if(active())setBusy(false);}
 }
 function upload(){
  trigger.current=document.activeElement as HTMLElement|null;
  if(!selected.length)return pop({error:'请先选择需要询价的配件。'});
  fileInput.current?.click();
 }
 function legacy(side:'A'|'B'){
  const bom=input.bom;
  if(!bom)return;
  try{
   const tax=bom[side==='A'?'taxA':'taxB'];
   if(tax!==0&&tax!==13)throw Error('旧表税率需为 0% 或 13%，请核对后再匹配。');
   const rows=rfqSelection(materials,selected);
   const items=rows.flatMap<RfqSheet['items'][number]>(row=>{
    const original=bom.rows[row.index],price=side==='A'?original.bidA:original.bidB;
    if(!row.code||price==null||original.pick==='skip'||original.materialCode!==row.code||
      original.unit&&original.unit!==row.unit||materials.filter(m=>m.code===row.code&&m.unit===row.unit).length!==1)return [];
    return [{id:row.id,unit:row.unit,row:row.index+1,price,tax,tool:null,note:'旧表同编码、同单位匹配，请核对模具费'}];
   });
   if(!items.length)throw Error('没有可唯一匹配的回价。请核对勾选、编码、单位和用量。');
   pop({draft:{missing:false,sheet:{items,vendor:bom[side==='A'?'supplierA':'supplierB']??'',vendorCode:'',
    sheet:'',filename:'',sha256:'',date:'',acknowledged:false}}});
  }catch(error){pop({error:message(error)});}
 }
 function read(file:File){
  void run(async active=>{
   if(file.size>rfqFileLimit)throw Error('回价文件不能超过 10 MiB。');
   const book=await readRfqWorkbook(new Uint8Array(await file.arrayBuffer()),file.name);
   if(!active())return;
   function pick(name:string){
    try{pop({draft:{...book.preview(name,source,input,selected,props.detail.inquiryExcluded),file}});}
    catch(error){pop({error:message(error)});}
   }
   if(book.names.length===1)pick(book.names[0]);
   else pop({names:book.names,pick});
  });
 }
 function prepareDownload(){
  try{rfqSelection(materials,selected);}
  catch(error){pop({error:message(error)});return;}
  setPrefill('');
  if(available.length)pop({download:true});
  else download();
 }
 function download(vendor?:SupplierChoice){
  void run(async active=>{
   const date=rfqDate(),bytes=await rfqTemplate(source,input,selected,date,props.detail.inquiryExcluded,vendor);
   if(!active())return;
   const blob=new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
   const url=URL.createObjectURL(blob),anchor=document.createElement('a');
   anchor.href=url;anchor.download=[source.model,'配件询价单',vendor?.vendorCode,date].filter(Boolean).join('_')+'.xlsx';anchor.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
   if(popup)close();
   setNotice('已生成 '+selected.length+' 项空白询价单，不含内部价格。');
  });
 }
 function exportMatrix(){
  void run(async active=>{
   const xlsx=await import('xlsx');
   if(!active())return;
   const book=xlsx.utils.book_new(),table=matrixValues(props,matrix),sheet=xlsx.utils.aoa_to_sheet(table);
   sheet['!cols']=table[0].map(()=>({wch:22}));
   xlsx.utils.book_append_sheet(book,sheet,'配件横向比价');
   xlsx.writeFile(book,source.model+'_'+source.color+'_按款供应商比价.xlsx');
  });
 }
 function remove(sheet:RfqSheet){
  void run(async active=>{
   if(await saveRfq(applyRfqSheet(source,input,sheet,true))&&active())close(true);
   else if(active())pop({error:'移除未保存，请核对版本和核价信息后重试。'});
  });
 }
 return <>
  <section className="card sp stack">
   <div className="wrap">
    <div><small className="green">{source.customerCode}　/　{source.model} · {source.color}</small><h2>按款询价</h2>
     <p className="muted">仅询外购配件。板料由 IE 单独核算，客供、委外、自制及半成品不参与比价。</p></div>
    <div className="btnrow">
     <button type="button" onClick={()=>pop({suppliers:true})}><BookOpen size={16}/>供应商清单</button>
     <button type="button" disabled={disabled} onClick={props.openLists}><Settings size={16}/>IE 清单管理</button>
     <button type="button" onClick={openCatalog}>配件报价库</button>
     <button type="button" disabled={disabled} onClick={prepareDownload}><Download size={16}/>下载询价单</button>
     <button type="button" disabled={disabled} className="primary" onClick={upload}><FolderOpen size={16}/>上传供应商回价</button>
     <input hidden type="file" ref={fileInput} accept=".xlsx,.csv,.tsv" aria-label="供应商回价文件"
      onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)read(file);}}/>
    </div>
   </div>
   <div className="desk-stats">
    <div><small>询价配件</small><strong>{selected.length} 项</strong></div>
    <div><small>已回价供应商</small><strong>{sheets.length} 家</strong></div>
    <div><small>已取得单价</small><strong>{priced.length} / {materials.length} 项</strong></div>
    <div><small>回价取高小计 / 副</small><strong>{subtotal===null?'—':'¥ '+formatIeAmount(subtotal,2)}</strong></div>
   </div>
   {(busy||notice)&&<div className="desk-note" role="status">{busy?'正在处理…':notice}</div>}
  </section>
  {props.children}
  <section className="card desk-rfq">
   <div className="sp wrap">
    <div className="row tight"><h2>供应商回价</h2><span className="tag">{sheets.length} 家</span></div>
    <div className="btnrow">
     {(['A','B'] as const).map(side=>input.bom?.rows.some(r=>(side==='A'?r.bidA:r.bidB)!=null)&&
      <button key={side} type="button" className="small" disabled={disabled} onClick={()=>legacy(side)}>
       匹配旧表 · {input.bom[side==='A'?'supplierA':'supplierB']||side}
      </button>)}
     <button type="button" disabled={disabled} className="small" onClick={()=>manual()}><Pencil size={15}/>手工录入回价</button>
     <button type="button" disabled={disabled} className="small soft" onClick={upload}><FolderOpen size={15}/>上传回价表</button>
    </div>
   </div>
   <div className="desk-tip">一个供应商一张表。含税单价 ÷ 1.13，未税价直接比较。模具费跟随所选供应商，按原金额单列。</div>
   <Replies sheets={sheets} open={manual} disabled={disabled} remove={sheet=>pop({remove:sheet})}
    download={sheet=>void run(()=>downloadBusinessTeamFile('/api/workspace/ie-quote-sources?'+new URLSearchParams({id:source.id,reply:sheet.sha256}),sheet.filename))}/>
  </section>
  <section className="card desk-rfq">
   <div className="sp wrap"><h2>供应商横向比价</h2>
    <button type="button" className="small" disabled={disabled||!materials.length} onClick={exportMatrix}><Download size={15}/>导出比价表</button>
   </div>
   <p className="desk-tip">按同一配件的未税单价比较。最高价用于工厂报价，最低价用于采购建议。模具费跟随各自供应商。</p>
   <Matrix rows={matrix} sheets={sheets}/>
  </section>
  <Dialog open={!!popup} onOpenChange={open=>{if(!open&&!disabled)close();}}>
   <DialogContent className={'ie-desk desk-dialog desk-rfq desk-page'+(popup&&('draft' in popup||'suppliers' in popup)?' desk-rfq-wide':'')}
    showCloseButton={!disabled} onCloseAutoFocus={e=>{e.preventDefault();trigger.current?.focus();trigger.current=null;}}>
    {popup&&'draft' in popup&&<RfqReview {...props} suppliers={vendors} draft={popup.draft} materials={materials} close={close}/>}
    {popup&&'names' in popup&&<>
     <DialogTitle>选择供应商报价工作表</DialogTitle>
     <DialogDescription>请核对本次回价所在工作表。</DialogDescription>
     {popup.names.map(name=><button type="button" key={name} onClick={()=>popup.pick(name)}>{name}</button>)}
    </>}
    {popup&&'error' in popup&&<>
     <DialogTitle>请检查询价信息</DialogTitle>
     <DialogDescription className="desk-note warning" role="alert">{popup.error}</DialogDescription>
     <div className="btnrow"><button type="button" className="primary" onClick={()=>close()}>返回检查</button>
      <button type="button" onClick={()=>{close();props.go('mat');}}>核对 IE 材料</button></div>
    </>}
    {popup&&'remove' in popup&&<>
     <DialogTitle>移除供应商回价</DialogTitle>
     <DialogDescription>移除 {rfqVendorLabel(popup.remove)} 的整张回价表后，按其余供应商最高未税价回填。无有效回价的行恢复原 IE 单价，人工调整保留。
      {props.dirty&&'本轮未保存的修改将一起保存。'}</DialogDescription>
     <div className="btnrow">
      <button type="button" disabled={disabled} className="primary" onClick={()=>remove(popup.remove)}>确认移除</button>
      <button type="button" disabled={disabled} onClick={()=>close()}>取消</button>
     </div>
    </>}
    {popup&&'suppliers' in popup&&<DeskSupplierDirectory directory={directory} options={vendors} pick={chooseVendor} label="预填询价单"/>}
    {popup&&'download' in popup&&<>
     <DialogTitle>下载配件询价单</DialogTitle>
     <DialogDescription>{source.model}　{selected.length} 项。选择供应商后，Excel 会预填编号及全称，回价时可直接识别。</DialogDescription>
     <Field label="供应商 · 留空下载通用询价单">
      <ServiceSearchSelect aria-label="预填供应商" value={prefill} onChange={e=>setPrefill(e.target.value)}>
       <option value="">通用询价单</option>
       {available.map(v=><option key={rfqVendorKey(v)} value={rfqVendorKey(v)}>{rfqVendorLabel(v)} {v.alias}</option>)}
      </ServiceSearchSelect>
     </Field>
     <div className="btnrow"><button className="primary" disabled={disabled||!!prefill&&!selectedVendor} onClick={()=>download(selectedVendor)}>
      <Download size={16}/>下载 Excel</button><button type="button" onClick={()=>close()}>取消</button></div>
    </>}
   </DialogContent>
  </Dialog>
 </>;
}
