'use client';

import {useState} from 'react';
import {DialogDescription,DialogTitle} from '@/components/ui/dialog';
import type {IeDirectory,IeDirectorySupplier} from '@/lib/ie-supplier-directory';
import {rfqKey,rfqVendorKey,rfqVendorLabel,type RfqSheet} from '@/lib/ie-source-rfq';
import type {Catalog} from './ie-quote-panel';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {useSourcePage,useSourceRead} from './ie-quote-source-shared';
import {Field,Input,request} from './ui';
import {ServiceSearchSelect} from './service-search-select';

export type SupplierChoice=Pick<IeDirectorySupplier,'vendor'|'vendorCode'|'tax'|'active'|'alias'>;
export function supplierChoices(catalog:Catalog[],sheets:RfqSheet[],directory?:IeDirectory){
 const found=new Map<string,SupplierChoice>();
 for(const item of catalog){
  if(!item.active||!item.supplier||item.category!=='material')continue;
  const vendor=item.supplier.trim(),vendorCode=item.supplierCode?.trim()??'';
  const key=rfqVendorKey({vendor,vendorCode}),prior=found.get(key);
  const tax=item.taxBasis==='exclusive'?0:item.taxBasis==='inclusive'&&item.taxRate===.13?13:null;
  found.set(key,{vendor,vendorCode,tax:prior&&prior.tax!==tax?null:tax,active:true,alias:''});
 }
 for(const {vendor,vendorCode} of sheets){
  const key=rfqVendorKey({vendor,vendorCode});
  if(!found.has(key))found.set(key,{vendor,vendorCode,tax:null,active:true,alias:''});
 }
 const byName=new Map([...found.values()].map(s=>[rfqKey(s.vendor),s]));
 for(const master of directory?.items??[]){
  const same=found.get(rfqVendorKey(master))??byName.get(rfqKey(master.vendor));
  const vendorCode=master.vendorCode||same?.vendorCode||'';
  const row={...master,vendorCode,tax:master.tax??same?.tax??null};
  if(same)found.delete(rfqVendorKey(same));
  found.set(rfqVendorKey(row),row);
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
 const selected=list.find(row=>row.vendor===item.supplier&&(item.supplierCode||'')===row.vendorCode);
 return <Field label="按供应商档案带出">
  <ServiceSearchSelect aria-label="按供应商档案带出" placeholder="选择编号、全称或简称" value={selected?rfqVendorKey(selected):''} onChange={event=>{
   const row=list.find(r=>rfqVendorKey(r)===event.target.value);
   if(!row)return;
   patch({supplier:row.vendor,supplierCode:row.vendorCode,
    ...(row.tax===null?{}:{taxBasis:row.tax===13?'inclusive':'exclusive',taxRate:row.tax/100})});
  }}>
   {list.map(row=><option key={rfqVendorKey(row)} value={rfqVendorKey(row)}>{rfqVendorLabel(row)} {row.alias}</option>)}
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
 const matches=options.filter(s=>rfqKey([s.vendorCode,s.vendor,s.alias].join(' ')).includes(rfqKey(query)));
 const model=useSortedExcelColumnFilters(matches,s=>[s.vendorCode,s.vendor,s.alias,s.tax,s.active?'启用':'停用',null]);
 const {visible,pager}=useSourcePage(model,query);
 const byName=new Map(value?.items.map(row=>[rfqKey(row.vendor),row]));
 function edit(item?:SupplierChoice){
  setIssue('');
  const prior=item&&byName.get(rfqKey(item.vendor));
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
  <DialogDescription>按编号、名称或简称检索。{value?.canManage?'档案修改同步到中台供应商资料，金蝶编码只读。':'报价时可直接选择启用的供应商。'}</DialogDescription>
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
   <div className="wrap"><Input type="search" placeholder="编号、名称或简称" aria-label="搜索供应商清单" value={query} onChange={e=>setQuery(e.target.value)}/>
    {value?.canManage&&<button type="button" className="primary" onClick={()=>edit()}>新增供应商</button>}</div>
   <div className="ieq-source-scroll">
    <ExcelTable filterModel={model} aria-label="供应商清单">
     <thead><tr><th>供应商编号</th><th>名称</th><th>简称</th><th>默认税别</th><th>状态</th><th data-excel-no-filter>操作</th></tr></thead>
     <tbody>{visible.map(row=><tr key={rfqVendorKey(row)}>
      <td>{row.vendorCode}</td><td>{row.vendor}</td><td>{row.alias}</td>
      <td>{row.tax===13?'含税 13%':row.tax===0?'未税':'待核'}</td><td>{row.active?'启用':'停用'}</td>
      <td><button type="button" className="small link" disabled={!row.active} onClick={()=>pick(row)}>{label}</button>
       {value?.canManage&&<button type="button" className="small" aria-label={'编辑'+rfqVendorLabel(row)} onClick={()=>edit(row)}>编辑</button>}</td>
     </tr>)}</tbody>
    </ExcelTable>
    {!visible.length&&<p role="status">{!value&&!error?'正在读取…':'没有对应供应商。'}</p>}
   </div>{pager}
  </>}
 </>;
}
