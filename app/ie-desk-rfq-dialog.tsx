'use client';

import {useEffect,useId,useMemo,useState} from 'react';
import {Check} from 'lucide-react';
import {DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {
 applyRfqSheet,mapRfqSibling,rfqKey,rfqNet,rfqVendorKey,rfqVendorLabel,
 type RfqItem,type RfqMaterial,type RfqSheet
} from '@/lib/ie-source-rfq';
import type {RfqPreview} from '@/lib/ie-source-rfq-workbook';
import type {IeRfqTarget,IeSourceDetail} from '@/lib/ie-quote-source';
import {hasIeCostPrecision} from '@/lib/ie-quote-calculation';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {deskNumber} from '@/lib/ie-desk-format';
import {pageSize,useSourcePage} from './ie-quote-source-shared';
import type {DeskEditorProps} from './ie-desk-types';
import {Field,Input,request} from './ui';

export type RfqDraft=RfqPreview&{file?:File;previous?:RfqSheet};
type Tax=RfqItem['tax'];
import type {SupplierChoice} from './ie-desk-rfq-suppliers';
type ReviewProps=Pick<DeskEditorProps,'detail'|'input'|'saveRfq'|'catalog'|'dirty'|'saving'|'siblings'>&{
 draft:RfqDraft;materials:RfqMaterial[];suppliers:SupplierChoice[];close:(saved?:boolean,also?:number)=>void;
};
export const rfqDate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
export const taxLabel=(tax:Tax)=>tax===null?'随整表':tax===13?'含税 13%':'未税';
const validAmount=(n:number|null)=>n===null||n>=0&&n<=1e8&&hasIeCostPrecision(n);

function useSiblingDetails({detail:{source},input,siblings}:ReviewProps){
 const team=getBusinessTeamScope(),current=siblings.find(row=>row.id===source.id);
 const candidates=current&&input.quantity?siblings.filter(row=>row.id!==source.id&&row.customerAccountId===source.customerAccountId&&
  row.model===source.model&&row.color&&rfqKey(row.color)!==rfqKey(source.color)&&row.drawingVersion===source.drawingVersion&&
  (row.rfq??'')===(current.rfq??'')&&(row.draftVersion||row.quantity===input.quantity)):[];
 // 父组件每次渲染都会重新枚举配色，只在授权范围或实际候选版本变化时重读。
 const key=JSON.stringify(candidates.map(({id,version,draftVersion})=>({id,version,draftVersion})));
 const [result,setResult]=useState<{key:string;team:string;rows:IeSourceDetail[];error:boolean}>();
 useEffect(()=>{
  const pending=JSON.parse(key) as Pick<IeRfqTarget,'id'|'version'>[];
  if(!pending.length||pending.length>50)return;
  const controller=new AbortController(),rows:IeSourceDetail[]=[];
  const active=()=>!controller.signal.aborted&&getBusinessTeamScope()===team;
  async function read(){
   while(active()){
    const next=pending.shift();
    if(!next)return;
    const row:IeSourceDetail=await request('ie-quote-sources?id='+encodeURIComponent(next.id),undefined,
     {signal:controller.signal,background:true});
    if(!active())return;
    if(row.source.id!==next.id||row.source.version!==next.version||!row.basisKey)throw Error('同款资料已变化。');
    rows.push(row);
   }
  }
  void Promise.all([read(),read()]).then(()=>{
   if(active())setResult({key,team,rows:rows.sort((a,b)=>a.source.color.localeCompare(b.source.color)),error:false});
  }).catch(()=>{
   if(active())setResult({key,team,rows:[],error:true});
   controller.abort();
  });
  return ()=>controller.abort();
 },[key,team]);
 const loaded=result?.key===key&&result.team===team?result:undefined;
 const message=!candidates.length?'':candidates.length>50?'同款候选超过 50 个，请分配色处理。':
  !loaded?'正在核对同款待核价配色…':loaded.error?'未能核对同款配色，本次仅可更新当前配色。':'';
 return {others:loaded?.rows??[],message};
}

function TaxChoice({label,value,empty,change}:{label:string;value:Tax;empty:string;change:(value:Tax)=>void}){
 return <select aria-label={label} value={value??''} onChange={e=>change(e.target.value===''?null:e.target.value==='13'?13:0)}>
  <option value="">{empty}</option>
  <option value="0">未税</option>
  <option value="13">含税 13%</option>
 </select>;
}

function ReplyLines({materials,items,manual,tax,update,precise}:{
 precise:boolean;
 materials:RfqMaterial[];items:RfqItem[];manual:boolean;tax:Tax;update:(id:string,patch:Partial<RfqItem>)=>void;
}){
 const rows=useMemo(()=>{
  const byId=new Map(materials.map(row=>[row.id,row]));
  return items.map(item=>{
   const material=byId.get(item.id),net=rfqNet({...item,tax:item.tax??tax},precise);
   return {item,material,net};
  });
 },[materials,items,tax,precise]);
 const model=useSortedExcelColumnFilters(rows,({item,material,net})=>[
  [material?.name,material?.code,material?.spec].join(' '),item.unit,item.price,taxLabel(item.tax??tax),net,item.tool,item.note
 ]);
 const {visible,pager}=useSourcePage(model);
 const number=(row:RfqItem,key:'price'|'tool',label:string)=>manual?
  <Input type="number" value={row[key]??''} min={0} max={1e8} step="any" placeholder="留空"
   aria-label={label+' '+row.row} onChange={e=>update(row.id,{[key]:e.target.value===''?null:Number(e.target.value)})}/>:
  row[key]===null?'':deskNumber(row[key],key==='price'?4:2);
 return <div>
  <div className="ieq-source-scroll">
   <ExcelTable filterModel={model} aria-label="供应商回价明细">
    <thead><tr>{['配件 / 编码','单位','原始单价','税别','未税单价','模具费','备注'].map(label=><th key={label}>{label}</th>)}</tr></thead>
    <tbody>{visible.map(({item,material,net})=><tr key={item.id}>
     <td>{material?.name}<small>{[material?.code,material?.spec,!manual?'第 '+item.row+' 行':''].filter(Boolean).join(' · ')}</small></td>
     <td>{item.unit}</td>
     <td>{number(item,'price','单价')}</td>
     <td>{manual?<TaxChoice label={'税别 '+item.row} value={item.tax} empty="随整表" change={value=>update(item.id,{tax:value})}/>:taxLabel(item.tax)}</td>
     <td><b className={net===null?'orange':'green'}>{item.price===null?'':net===null?'待选税别':deskNumber(net,4)}</b></td>
     <td>{number(item,'tool','模具费')}</td>
     <td>{manual?<Input aria-label={'供应商备注 '+item.row} maxLength={1000} value={item.note} onChange={e=>update(item.id,{note:e.target.value})}/>:item.note}</td>
    </tr>)}</tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&pager}
 </div>;
}

export function RfqReview(props:ReviewProps){
 const {detail:{source,inquiryExcluded},input,saveRfq,catalog,materials,draft,close,dirty,saving}=props;
 const {sheet,file,missing,previous}=draft,manual=!file;
 const {others,message}=useSiblingDetails(props);
 const sheets=input.rfq?.sheets??[];
 const options=props.suppliers.filter(s=>s.active);
 const original=options.filter(v=>sheet.vendorCode?rfqKey(v.vendorCode)===rfqKey(sheet.vendorCode):
  !!sheet.vendor&&[v.vendor,v.alias].some(s=>rfqKey(s)===rfqKey(sheet.vendor)));
 const initial=original.length===1?original[0]:undefined;
 const [vendor,setVendor]=useState(initial?.vendor??sheet.vendor);
 const [vendorCode,setVendorCode]=useState(initial?.vendorCode??sheet.vendorCode);
 const [items,setItems]=useState(sheet.items),[tax,setTax]=useState<Tax>(initial?.tax??null);
 const [verified,setVerified]=useState(false),[confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState('');
 const [also,setAlso]=useState('');
 const listId=useId(),identity={vendor:vendor.trim(),vendorCode:vendorCode.trim()};
 const matches=options.filter(v=>rfqKey(v.vendor)===rfqKey(vendor)||vendorCode&&rfqKey(v.vendorCode)===rfqKey(vendorCode));
 const exact=matches.find(v=>rfqKey(v.vendor)===rfqKey(vendor)&&rfqKey(v.vendorCode)===rfqKey(vendorCode));
 const changed=rfqKey(sheet.vendor)!==rfqKey(vendor)||rfqKey(sheet.vendorCode)!==rfqKey(vendorCode);
 const checkVendor=!!file&&(changed||!exact);
 const replacing=sheets.some(s=>rfqVendorKey(s)===rfqVendorKey(identity));
 const priced=items.filter(item=>item.price!==null);
 const invalid=priced.filter(item=>item.tax===null&&tax===null).length;
 const matching=useMemo(()=>{
  const pending={...sheet,vendor:vendor.trim(),vendorCode:vendorCode.trim(),items};
  return others.filter(target=>mapRfqSibling(source,input,pending,target,inquiryExcluded));
 },[others,sheet,vendor,vendorCode,items,source,input,inquiryExcluded]);
 const targets:IeRfqTarget[]=matching.map(({source:s,draft:d,basisKey})=>({id:s.id,version:s.version,draftVersion:d?.version??0,basisKey}));
 const selection=JSON.stringify(targets);
 const selected=targets.length>0&&also===selection;

 function choose(text:string){
  const candidates=options.filter(v=>[v.vendor,v.vendorCode,v.alias,rfqVendorLabel(v)].some(s=>s&&rfqKey(s)===rfqKey(text)));
  const match=candidates.length===1?candidates[0]:null;
  setVendor(match?.vendor??text);setVendorCode(match?.vendorCode??'');setTax(match?.tax??null);
  setVerified(false);setAlso('');setError('');
 }
 async function save(){
  if(saving)return;
  if(!identity.vendor)return setError('请填写供应商名称。');
  if(props.suppliers.some(s=>!s.active&&(rfqVendorKey(s)===rfqVendorKey(identity)||rfqKey(s.vendor)===rfqKey(identity.vendor))))
   return setError('该供应商已停用，请核对供应商档案。');
  if(matches.length&&!exact)return setError('供应商名称和编号不一致，请按档案选择。');
  if(checkVendor&&!verified)return setError('请核实供应商信息。');
  if(missing&&!confirmed)return setError('请确认缺失的款号或 BOM 单位。');
  if(!priced.length)return setError('至少需要一个有效单价，空白不作为零价。');
  if(invalid)return setError('请指定整表税别，或逐行标记含税情况。');
  if(items.some(row=>!validAmount(row.price)||!validAmount(row.tool)))return setError('单价和模具费须为非负数字，最多 6 位小数。');
  if(previous&&rfqVendorKey(previous)!==rfqVendorKey(identity)&&!window.confirm('改选了另一家供应商。原供应商的回价仍会参与比价，确认保存吗？'))return;
  const nextSheet={...sheet,...identity,date:rfqDate(),acknowledged:verified||confirmed,items:items.map(item=>({...item,tax:item.tax??tax}))};
  try{
   const next=applyRfqSheet(source,input,nextSheet);
   setError('');
   if(await saveRfq(next,file,selected?targets:undefined))close(true,selected?targets.length:0);
   else setError('回价未保存，请检查当前核价信息和版本后重试。');
  }catch(cause){
   setError(cause instanceof Error&&cause.name!=='ZodError'?cause.message:'请核对供应商、金额和备注长度。');
  }
 }
 return <>
  <DialogTitle>{manual?'录入供应商回价':'核对供应商回价'}</DialogTitle>
  <DialogDescription className="desk-note">
   {source.customerCode} · {source.model} · {source.color}　{sheet.filename||'手工录入'} {sheet.sheet}　匹配 {items.length} 行。单价按 BOM 单位，模具费单列原额。
  </DialogDescription>
  <fieldset className="desk-edit stack" disabled={saving}>
   <div className="grid2">
    <div>
     <Field label="供应商编号及名称">
      <Input aria-label="供应商编号及名称" list={listId} autoComplete="off" placeholder="输入编号、全称或简称检索" value={vendor}
       maxLength={240} onChange={e=>choose(e.target.value)}/>
      <datalist id={listId}>{options.map(row=><option key={rfqVendorKey(row)} value={rfqVendorLabel(row)} label={row.alias||row.vendor}/>)}</datalist>
     </Field>
     {exact?<small className="green">✓ {rfqVendorLabel(exact)}</small>:
      <Field label="供应商编号（可选）"><Input aria-label="供应商编号（可选）" maxLength={120} value={vendorCode}
       onChange={e=>{setVendorCode(e.target.value);setVerified(false);setAlso('');}}/></Field>}
     {file&&rfqVendorLabel(sheet)&&<small className="hint">原表　{rfqVendorLabel(sheet)}</small>}
    </div>
    <div>
     <Field label="整表税别 · 仅补空白">
      <TaxChoice label="整表税别" value={tax} empty="请选择税别" change={v=>{setTax(v);setAlso('');}}/>
     </Field>
     <small className="hint">{exact?.tax!=null?'档案默认'+taxLabel(exact.tax)+'，':''}回价表已标明的税别优先。</small>
    </div>
   </div>
   {checkVendor&&<label className="desk-note warning">
    <input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> 我已核实本次回价对应的供应商
   </label>}
   {missing&&<label className="desk-note warning">
    <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 文件缺少部分款号或单位，我确认对应本款且单价按所列 BOM 单位。
   </label>}
   <ReplyLines precise={!sheets.length||input.rfq?.netPrecision===10||input.bom?.mode==='pair'} materials={materials} items={items} tax={tax} manual={manual}
    update={(id,patch)=>{setAlso('');setItems(old=>old.map(item=>item.id===id?{...item,...patch}:item));}}/>
   {message&&<div className="hint" role="status">{message}</div>}
   {!!matching.length&&<label>
    <input type="checkbox" checked={selected} onChange={e=>setAlso(e.target.checked?selection:'')}/>
    {' 同时更新同款待核价配色 '+matching.map(row=>row.source.color).join('、')+' 的匹配项'}
   </label>}
   {input.bom?.mode==='pair'&&<div className="desk-note warning">
    确认后，匹配的配件优先按各家最高有效未税回价 × 用量核价，不重复扣税或乘系数。原 A/B 报价保留，撤回最后一份有效回价后恢复原选择。手填、价格库选价和不计入行保持不变。
   </div>}
   <div className="hint">
    同一供应商回价按整张表替换，仅更新{selected?'所选配色':'本配色'}的匹配项。{input.bom?.mode!=='pair'&&'没有有效回价时保留原 IE 单价，手调价和已选价格库单价优先。'}
    {previous?.sha256&&'修订后将标记为手工录入，原文件保留在上版。'}
    {dirty&&'本轮未保存的核价修改将一起保存。'}
   </div>
   <div role="status" className={'desk-note'+(invalid||replacing?' warning':'')}>
    {replacing?'本供应商已有回价，确认后将替换原表。 ':''}{priced.length-invalid} 项已核算未税价{invalid?'，另有 '+invalid+' 项需要指定税别。':'。'}
   </div>
   {error&&<div role="alert" className="desk-note warning">{error}</div>}
   <div className="btnrow">
    <button type="button" className="primary" onClick={save}><Check size={16}/>{saving?'正在保存…':'确认回填 IE 材料'}</button>
    <button type="button" onClick={()=>close()}>取消</button>
   </div>
  </fieldset>
 </>;
}
