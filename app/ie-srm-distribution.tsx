'use client';
import {srmFileLabel} from '@/lib/srm-contract';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import type {SrmRecipient} from '@/lib/srm-contract';
import {Input} from './ui';
import {IeSrmTable} from './ie-srm-table';
import {distribute,type SrmSheet,type SrmStaffView} from './ie-srm-model';

type Shared={sheet:SrmSheet;view:SrmStaffView};
type Edit=Shared&{change:(patch:Partial<SrmSheet>)=>void};

function Recipient({sheet,view,change,target}:{target:SrmRecipient}&Edit){
 const {lines,supplierId}=target;
 const {items,recipients}=sheet;
 const assigned=new Map(lines.map(line=>[line.materialId,line]));
 const company=view.data.suppliers.find(s=>s.id===supplierId)?.name;
 const patch=(lines:SrmRecipient['lines'])=>change({recipients:recipients.map(r=>r===target?{...target,lines}:r)});
 return <section className="ie-srm-company">
  <div className="wrap">
   <h3>{company??'已不可用的企业，请移除'} <span className="tag">{lines.length} / {items.length} 项</span></h3>
   <div className="btnrow">
    <Button className="small" type="button" onClick={()=>patch(items.map(({materialId})=>assigned.get(materialId)??{materialId,fileIds:[]}))}>全选物料</Button>
    <Button className="small" type="button" onClick={()=>patch([])}>清空物料</Button>
    <Button className="small flat" type="button" onClick={()=>change({recipients:recipients.filter(r=>r!==target)})}>移除企业</Button>
   </div>
  </div>
  <IeSrmTable label={(company??'已停用')+'分发范围'} headings={['分发物料','规格','数量','图纸与图片授权']} records={items}
   row={item=>{
    const selected=assigned.get(item.materialId);
    const toggle=(checked:boolean,fileId?:string)=>change({recipients:distribute(item,recipients,supplierId,checked,fileId)});
    return {key:item.materialId,values:[item.name,item.spec,item.qty,item.files.map(f=>f.name).join(' ')],cells:[
     <label><input type="checkbox" aria-label={company+' 分发 '+item.name} checked={!!selected} onChange={e=>toggle(e.target.checked)}/> {item.name}</label>,
     item.spec,item.qty+' '+item.unit,
     item.files.length?item.files.map(file=><div className="btnrow" key={file.id}>
      <input type="checkbox" aria-label={company+' 授权 '+file.name} disabled={!selected}
       checked={selected?.fileIds.includes(file.id)??false} onChange={e=>toggle(e.target.checked,file.id)}/>
      <Button type="button" className="small link" onClick={()=>view.preview(file)}>{srmFileLabel(file.name)}</Button>
     </div>):'无附件'
    ]};
   }}/>
 </section>;
}

export function Distribution(props:Edit){
 const [query,search]=useState('');
 const {sheet:{recipients},view:{data:{suppliers}},change}=props;
 const available=suppliers.filter(s=>s.name.toLowerCase().includes(query.trim().toLowerCase()));
 return <>
  <div>
   <Input type="search" aria-label="搜索 SRM 供应商" placeholder="搜索已开通 SRM 报价的中台供应商" value={query} onChange={e=>search(e.target.value)}/>
   <div className="ie-srm-options">
    {available.map(({id,name})=><label key={id}>
     <input type="checkbox" checked={recipients.some(r=>r.supplierId===id)} onChange={e=>change({recipients:e.target.checked?
      [...recipients,{supplierId:id,lines:[]}]:recipients.filter(r=>r.supplierId!==id)})}/>{name}
    </label>)}
    {!available.length&&<p className="hint">没有匹配的报价企业。没有 SRM 账号时可返回「下载询价单」，自行填写供应商名称。</p>}
   </div>
  </div>
  <p className="hint">勾选企业后分别分配物料，图纸需单独勾选。取消物料后会同时取消该行图纸授权。</p>
  {recipients.map(target=><Recipient {...props} key={target.supplierId} target={target}/>)}
 </>;
}

export function PublicationPreview({sheet,view,confirmed,setConfirmed}:Shared&{
 confirmed:string[];setConfirmed:(ids:string[])=>void;
}){
 return <>
  <div className="desk-note">
   <h3>{sheet.title}</h3>
   <p>人民币 · {sheet.tax===13?'含税 13%':'未税'}　运费承担 {sheet.freight}　交期起算点 {sheet.leadStart}</p>
   <p>北京时间 {sheet.deadline.replace('T',' ')} 截止　{sheet.note}</p>
  </div>
  {sheet.recipients.map(({supplierId,lines})=>{
   const authorized=new Map(lines.map(line=>[line.materialId,new Set(line.fileIds)]));
   const company=view.data.suppliers.find(s=>s.id===supplierId)?.name;
   const shown=sheet.items.filter(row=>authorized.has(row.materialId));
   return <section className="ie-srm-company" key={supplierId}>
    <h3>{company}　<span className="tag">{shown.length} 项</span></h3>
    <IeSrmTable label={company+'可见内容'} headings={['名称','规格','数量','单位','加工要求','可见附件']} records={shown}
     row={item=>{
      const files=item.files.filter(f=>authorized.get(item.materialId)?.has(f.id));
      return {key:item.materialId,values:[item.name,item.spec,Number(item.qty),item.unit,item.requirement,files.map(f=>f.name).join(' ')],cells:[
       item.name,item.spec,item.qty,item.unit,item.requirement,files.length?files.map(file=>
        <Button type="button" key={file.id} className="small link" onClick={()=>view.preview(file)}>{srmFileLabel(file.name)}</Button>):'无'
      ]};
     }}/>
    <label className="ie-srm-confirm">
     <input type="checkbox" checked={confirmed.includes(supplierId)} onChange={e=>setConfirmed(
      e.target.checked?[...confirmed,supplierId]:confirmed.filter(id=>id!==supplierId))}/> 已核对 {company} 可见的物料、商务条件和对外附件
    </label>
   </section>;
  })}
 </>;
}
