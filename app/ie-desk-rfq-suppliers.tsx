'use client';

import {useState} from 'react';
import {DialogDescription,DialogTitle} from '@/components/ui/dialog';
import type {IeDirectory,IeDirectorySupplier} from '@/lib/ie-supplier-directory';
import {rfqKey,type RfqSheet} from '@/lib/ie-source-rfq';
import type {Catalog} from './ie-quote-panel';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {useSourcePage,useSourceRead} from './ie-quote-source-shared';
import {Field,Input,request} from './ui';
import {ServiceSearchSelect} from './service-search-select';

export type SupplierChoice=Pick<IeDirectorySupplier,'vendor'|'vendorCode'|'tax'|'active'|'alias'>&{nameOnly?:boolean;masterId?:string};
export function supplierChoices(catalog:Catalog[],sheets:RfqSheet[],directory?:IeDirectory){
 const found=new Map<string,SupplierChoice>();
 const ambiguous=new Set<string>();
 const masterNames=new Map((directory?.items??[]).filter(m=>m.vendorCode).map(m=>[rfqKey(m.vendorCode),rfqKey(m.vendor)]));
 function add(vendor:string,vendorCode:string,tax:SupplierChoice['tax'],quote=false){
  const key=masterNames.get(rfqKey(vendorCode))||rfqKey(vendor),prior=found.get(key);
  if(!key)return;
  if(prior?.vendorCode&&vendorCode&&rfqKey(prior.vendorCode)!==rfqKey(vendorCode))ambiguous.add(key);
  if(ambiguous.has(key)){vendorCode='';tax=null;}
  else if(prior){
   vendorCode=vendorCode||prior.vendorCode;
   if(quote)tax=prior.tax;
   else if(prior.tax!==tax)tax=null;
  }
  found.set(key,{vendor,vendorCode,tax,active:true,alias:''});
 }
 for(const item of catalog){
  if(!item.active||!item.supplier||item.category!=='material')continue;
  const tax=item.taxBasis==='exclusive'?0:item.taxBasis==='inclusive'&&item.taxRate===.13?13:null;
  add(item.supplier.trim(),item.supplierCode?.trim()??'',tax);
 }
 for(const {vendor,vendorCode} of sheets)add(vendor,vendorCode,null,true);
 // 同名只显示一次。主档保留原绑定，仅名称的候选不补编号或税别。
 for(const master of directory?.items??[]){
  const key=rfqKey(master.vendor),prior=found.get(key);
  if(!key||prior?.active===false)continue;
  const same=prior&&(!master.vendorCode||!prior.vendorCode||rfqKey(master.vendorCode)===rfqKey(prior.vendorCode));
  found.set(key,{masterId:master.id,vendor:master.vendor,alias:master.alias,active:master.active,
   vendorCode:master.vendorCode||prior?.vendorCode||'',tax:master.tax??(same?prior.tax:null)});
 }
 for(const vendor of directory?.names??[]){
  const key=rfqKey(vendor);
  if(key&&!found.has(key))found.set(key,{vendor,vendorCode:'',alias:'',active:true,tax:null,nameOnly:true});
 }
 return [...found.values()].sort((a,b)=>a.vendor.localeCompare(b.vendor,'zh-CN'));
}

export function useSupplierDirectory(){
 const [error,fail]=useState('');
 const lookup=useSourceRead<IeDirectory>('ie-supplier-directory',getBusinessTeamScope(),fail);
 return {...lookup,error:error||lookup.error,retry:()=>{fail('');lookup.retry();}};
}

export function DeskPriceVendor({catalog,item,patch}:{catalog:Catalog[];item:Catalog;patch:(change:Partial<Catalog>)=>void}){
 const directory=useSupplierDirectory();
 const list=supplierChoices(catalog,[],directory.value??undefined).filter(row=>row.active);
 const selected=list.find(row=>rfqKey(row.vendor)===rfqKey(item.supplier||''));
 return <Field label="按供应商档案带出">
  <ServiceSearchSelect aria-label="按供应商档案带出" placeholder="搜索供应商名称" value={selected?.vendor??''} onChange={event=>{
   const row=list.find(r=>r.vendor===event.target.value);
   if(!row)return;
   patch({supplier:row.vendor,supplierCode:row.vendorCode,
    ...(row.tax===null?{}:{taxBasis:row.tax===13?'inclusive':'exclusive',taxRate:row.tax/100})});
  }}>
   {list.map(row=><option key={row.vendor} value={row.vendor}>{row.vendor}</option>)}
  </ServiceSearchSelect>
  {directory.error&&<small role="alert">{directory.error}</small>}
 </Field>;
}

type Props={
 directory:ReturnType<typeof useSupplierDirectory>;options:SupplierChoice[];
 pick:(supplier:SupplierChoice)=>void;label:string;
};
export function DeskSupplierDirectory({directory,options,pick,label}:Props){
 const {value,error,retry}=directory;
 const [query,setQuery]=useState(''),[draft,setDraft]=useState<IeDirectorySupplier>(),[busy,setBusy]=useState(false);
 const [issue,setIssue]=useState('');
 const term=rfqKey(query);
 const matches=options.filter(s=>rfqKey(s.vendor).includes(term));
 const model=useSortedExcelColumnFilters(matches,s=>[s.vendor,null]);
 const {visible,pager}=useSourcePage(model,query);
 function edit(item?:SupplierChoice){
  setIssue('');
  const prior=item?.masterId?value?.items.find(row=>row.id===item.masterId):undefined;
  if(item?.masterId&&!prior)return;
  setDraft(prior??{id:'',version:0,vendor:item?.vendor??'',vendorCode:item?.vendorCode??'',tax:item?.tax??null,
   alias:'',category:'',active:true,linked:false,contact:'',phone:'',notes:''});
 }
 async function save(){
  if(!draft||busy||!value?.canManage)return;
  const team=getBusinessTeamScope();
  setIssue('');setBusy(true);
  try{
   await request('supplier-save',{id:draft.id||undefined,version:draft.version||undefined,name:draft.vendor,
    quoteCode:draft.linked?undefined:draft.vendorCode,quoteAlias:draft.alias,quoteTax:draft.tax,quoteCategory:draft.category,
    contact:draft.contact,phone:draft.phone,notes:draft.notes,active:draft.active});
   if(team===getBusinessTeamScope()){setDraft(undefined);retry();}
  }catch(cause){if(team===getBusinessTeamScope())setIssue(cause instanceof Error?cause.message:'保存失败，请重试。');}
  finally{setBusy(false);}
 }
 return <>
  <DialogTitle>供应商清单</DialogTitle>
  <DialogDescription>搜索并选择供应商名称。{value?.canManage&&'档案修改同步到中台供应商资料。'}</DialogDescription>
  {error&&<div role="alert">{error}<button onClick={retry}>重新读取</button></div>}
  {draft?<fieldset disabled={busy} className="desk-edit stack">
   <div className="grid2">
    {([['vendorCode','供应商编号'],['vendor','供应商名称'],['alias','简称或别名'],['category','供应商类别'],
     ['contact','联系人'],['phone','联系电话'],['notes','备注']] as const).map(([key,text])=><Field key={key} wrapLabel label={text}>
      <Input maxLength={key==='notes'?2000:100} readOnly={key==='vendorCode'&&draft.linked} value={draft[key]??''}
       onChange={e=>setDraft({...draft,[key]:e.target.value})}/>
     </Field>)}
    <Field wrapLabel label="默认税别"><select value={draft.tax??''} onChange={e=>setDraft({...draft,tax:e.target.value===''?null:e.target.value==='13'?13:0})}>
     <option value="">待核</option><option value="13">含税 13%</option><option value="0">未税</option>
    </select></Field>
   </div>
   <label><input type="checkbox" checked={draft.active} onChange={e=>setDraft({...draft,active:e.target.checked})}/> 启用供应商</label>
   {issue&&<div role="alert">{issue}</div>}
   <div className="btnrow"><button className="primary" disabled={!draft.vendor.trim()} type="button" onClick={save}>保存供应商资料</button>
    <button type="button" onClick={()=>setDraft(undefined)}>取消</button></div>
  </fieldset>:<>
   <div className="wrap"><Input type="search" placeholder="搜索供应商名称" aria-label="搜索供应商清单" value={query} onChange={e=>setQuery(e.target.value)}/>
    {value?.canManage&&<button type="button" className="primary" onClick={()=>edit()}>新增供应商</button>}</div>
   <div className="ieq-source-scroll">
    <ExcelTable filterModel={model} aria-label="供应商清单">
     <thead><tr><th>供应商名称</th><th data-excel-no-filter>操作</th></tr></thead>
     <tbody>{visible.map(row=><tr key={row.vendor}>
      <td>{row.vendor}</td>
      <td><button type="button" className="small link" disabled={!row.active} onClick={()=>pick(row)}>{row.active?label:'已停用'}</button>
       {value?.canManage&&!row.nameOnly&&<button type="button" className="small" aria-label={'编辑'+row.vendor} onClick={()=>edit(row)}>编辑</button>}</td>
     </tr>)}</tbody>
    </ExcelTable>
    {!visible.length&&<p role="status">{!value&&!error?'正在读取…':'没有对应供应商。'}</p>}
   </div>{pager}
  </>}
 </>;
}
