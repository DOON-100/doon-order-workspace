'use client';
import {srmFileLabel} from '@/lib/srm-contract';
import {useState} from 'react';
import {Trash2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import type {SrmRecipient} from '@/lib/srm-contract';
import {Input} from './ui';
import {IeSrmTable} from './ie-srm-table';
import {RfqFilePicker} from './ie-rfq-file-picker';
import type {useDeskFiles} from './ie-desk-files';
import {distribute,type SrmSheet,type SrmStaffView} from './ie-srm-model';

type Shared={sheet:SrmSheet;view:SrmStaffView;files:ReturnType<typeof useDeskFiles>};
type Edit=Shared&{change:(patch:Partial<SrmSheet>)=>void};

function Recipient({sheet,view,change,target}:{target:SrmRecipient}&Edit){
 const {lines,supplierId}=target;
 const {items,recipients}=sheet;
 const legacy=items.some(item=>item.files.length);
 const [onlySelected,setOnlySelected]=useState(false);
 const assigned=new Map(lines.map(line=>[line.materialId,line]));
 const shown=onlySelected?items.filter(item=>assigned.has(item.materialId)):items;
 const company=view.data.suppliers.find(s=>s.id===supplierId)?.name;
 const patch=(lines:SrmRecipient['lines'])=>change({recipients:recipients.map(r=>r===target?{...target,lines}:r)});
 return <section className="ie-srm-company">
  <div className="wrap">
   <h3>{company??'已不可用的企业，请移除'} <span className="tag">{lines.length} / {items.length} 项</span></h3>
   <div className="btnrow">
    <Button className="small" type="button" onClick={()=>setOnlySelected(!onlySelected)}>{onlySelected?'显示全部物料':'只看已选'}</Button>
    <Button className="small" type="button" onClick={()=>patch(items.map(({materialId})=>assigned.get(materialId)??{materialId,fileIds:[]}))}>全选物料</Button>
    <Button className="small" type="button" onClick={()=>{patch([]);setOnlySelected(false);}}>清空物料</Button>
    <Button className="small flat" type="button" onClick={()=>change({recipients:recipients.filter(r=>r!==target)})}>移除企业</Button>
   </div>
  </div>
  {!shown.length?<p className="hint">这家企业尚未分配物料，请点击「显示全部物料」重新勾选，或移除企业。</p>:
  <IeSrmTable label={(company??'已停用')+'分发范围'} headings={['分发物料','规格','数量',...(legacy?['原有附件授权']:[]),'操作']} records={shown} actions={[legacy?4:3]}
   row={item=>{
    const selected=assigned.get(item.materialId);
    const toggle=(checked:boolean,fileId?:string)=>change({recipients:distribute(item,recipients,supplierId,checked,fileId)});
    return {key:item.materialId,values:[item.name,item.spec,item.qty,...(legacy?[item.files.map(f=>f.name).join(' ')]:[])],cells:[
     <label><input type="checkbox" aria-label={company+' 分发 '+item.name} checked={!!selected} onChange={e=>toggle(e.target.checked)}/> {item.name}</label>,
     item.spec,item.qty+' '+item.unit,
     ...(legacy?[item.files.length?item.files.map(file=><div className="btnrow" key={file.id}>
      <input type="checkbox" aria-label={company+' 授权 '+file.name} disabled={!selected}
       checked={selected?.fileIds.includes(file.id)??false} onChange={e=>toggle(e.target.checked,file.id)}/>
      <Button type="button" className="small link" onClick={()=>view.preview(file)}>{srmFileLabel(file.name)}</Button>
     </div>):'无附件']:[]),
     selected?<Button type="button" className="small flat ie-srm-delete" aria-label={'从'+company+'删除 '+item.name}
      title="仅从这家企业的分发清单删除" onClick={()=>{toggle(false);setOnlySelected(true);}}><Trash2 size={14}/>删除</Button>:'未选'
    ]};
   }}/>}
 </section>;
}

export function Distribution(props:Edit){
 const [query,search]=useState('');
 const {sheet:{recipients},view:{data:{suppliers}},change}=props;
 const targets=recipients.map(r=>({id:r.supplierId,name:suppliers.find(s=>s.id===r.supplierId)?.name??'已停用'}));
 const checked=new Map<string,Set<string>>();
 for(const target of recipients)for(const ref of target.deskFiles??[]){
  if(!checked.has(ref.id))checked.set(ref.id,new Set());
  checked.get(ref.id)!.add(target.supplierId);
 }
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
  {!!targets.length&&<RfqFilePicker files={props.files} targets={targets} checked={checked} disabled={props.view.busy} mode="srm"
   toggle={({id,version,digest},ids,include)=>change({recipients:recipients.map(target=>{
    if(!ids.includes(target.supplierId))return target;
    const deskFiles=(target.deskFiles??[]).filter(ref=>ref.id!==id);
    if(include)deskFiles.push({id,version,digest});
    return {...target,deskFiles};
   })})}/>}
  <p className="hint">每家只勾选需要报价的物料。未分配的物料不外发，原报价表不变。本单附件按企业授权，调整物料不会改变附件选择。</p>
  {recipients.map(target=><Recipient {...props} key={target.supplierId} target={target}/>)}
 </>;
}

export function PublicationPreview({sheet,view,files:desk,confirmed,setConfirmed}:Shared&{
 confirmed:string[];setConfirmed:(ids:string[])=>void;
}){
 return <>
  <div className="desk-note">
   <h3>{sheet.title}</h3>
   <p>人民币 · {sheet.tax===13?'含税 13%':'未税'}　运费承担 {sheet.freight}　交期起算点 {sheet.leadStart}</p>
   <p>北京时间 {sheet.deadline.replace('T',' ')} 截止　{sheet.note}</p>
  </div>
  {sheet.recipients.map(({supplierId,lines,deskFiles})=>{
   const authorized=new Map(lines.map(line=>[line.materialId,new Set(line.fileIds)]));
   const company=view.data.suppliers.find(s=>s.id===supplierId)?.name;
   const shown=sheet.items.filter(row=>authorized.has(row.materialId));
   const legacy=shown.some(row=>authorized.get(row.materialId)?.size);
   const attachments=desk.items?.filter(file=>deskFiles?.some(ref=>ref.id===file.id))??[];
   return <section className="ie-srm-company" key={supplierId}>
    <h3>{company}　<span className="tag">{shown.length} 项</span></h3>
    <div className="btnrow"><strong>本单附件</strong>
     {attachments.length?attachments.map(file=><Button key={file.id} type="button" className="link small"
      onClick={event=>desk.open(file,event.currentTarget)}>{file.filename}</Button>):'未分配'}</div>
    <IeSrmTable label={company+'可见内容'} headings={['名称','规格','数量','单位','加工要求',...(legacy?['原有附件']:[])]} records={shown}
     row={item=>{
      const files=item.files.filter(f=>authorized.get(item.materialId)?.has(f.id));
      return {key:item.materialId,values:[item.name,item.spec,Number(item.qty),item.unit,item.requirement,...(legacy?[files.map(f=>f.name).join(' ')]:[])],cells:[
       item.name,item.spec,item.qty,item.unit,item.requirement,...(legacy?[files.length?files.map(file=>
        <Button type="button" key={file.id} className="small link" onClick={()=>view.preview(file)}>{srmFileLabel(file.name)}</Button>):'无']:[])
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
