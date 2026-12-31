'use client';

import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {List,Plus,Trash2} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {clientId} from '@/lib/client-id';
import {deskNumber} from '@/lib/ie-desk-format';
import {parseFixedPrice,type DeskStandard} from '@/lib/ie-desk-catalog';
import {deskLinePrice,editableBom,excludedFor,type DeskMaterial} from '@/lib/ie-desk-materials';
import {supply} from '@/lib/ie-desk-inquiry-import';
import {addInquiryStandards,editInquiryLine,inquiryDefaults,inquiryStandardAllowed,keepLegacyPrice,newInquiryLine,standardPrice,
 removeInquiryLine,type InquiryFields,type InquiryMode} from '@/lib/ie-desk-inquiry-edit';
import {bomKey,destination,productionSlots,type BomRouting} from '@/lib/ie-production-bom';
import {hasIeCostPrecision,ieCostMultiply} from '@/lib/ie-quote-calculation';
import {appliedRfqQuotes,normalizeRfq,rfqCanAsk,rfqVendorLabel} from '@/lib/ie-source-rfq';
import type {IeSourceInput} from '@/lib/ie-quote-source';
import type {DeskEditorProps} from './ie-desk-types';
import {useSyncRows} from './ie-desk-table-sync';
import {inquiryFields,parseInquiryLoss,pasteInquiryCells} from './ie-desk-inquiry-paste';
import {DeskMaterialName} from './ie-desk-material-name';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {EntryGridAddButton,EntryGridHeader,EntryGridInput,EntryGridRowNumber,EntryGridTools,entryGridShortcut,type EntryGridColumn} from './entry-grid';
import {pageSize,show,SourceNumber,useSourcePage} from './ie-quote-source-shared';
import {formatIeAmount} from './ie-manual-cost-cell';
import {Pager} from './pager';
import {Input} from './ui';
import './styles/ie-desk-inquiry.css';

const eligible=(standards:DeskStandard[],mode:InquiryMode)=>mode==='inquiry'?standards.filter(inquiryStandardAllowed):standards;
const pickerValues=(r:DeskStandard)=>[null,r.name,r.code,r.abbr,r.unit,r.fixedPrice,destination(r.slot),r.launch];
export function InquiryPicker({standards,mode='inquiry',close,choose}:{
 standards:DeskStandard[];mode?:InquiryMode;close:()=>void;choose:(items:DeskStandard[])=>void;
}){
 const [query,setQuery]=useState(''),[error,setError]=useState('');
 const [selected,setSelected]=useState(new Set<string>());
 const rows=useMemo(()=>eligible(standards,mode),[standards,mode]);
 const matches=useMemo(()=>{
  const words=bomKey(query).split(/\s+/);
  return rows.filter(item=>{
   const text=bomKey(pickerValues(item).join(' '));
   return words.every(word=>text.includes(word));
  });
 },[rows,query]);
 const model=useSortedExcelColumnFilters(matches,pickerValues);
 const {visible,pager}=useSourcePage(model,query);
 const all=model.rows.length>0&&model.rows.every(item=>selected.has(item.name));
 function update(items:DeskStandard[],checked:boolean){
  const next=new Set(selected);
  for(const item of items)if(checked)next.add(item.name);else next.delete(item.name);
  setSelected(next);setError('');
 }
 function submit(){
  try{
   const items=rows.filter(item=>selected.has(item.name));
   if(!items.length||items.length!==selected.size)throw Error('配件清单已变化，请重新选择。');
   choose(items);
   close();
  }catch(cause){setError((cause as Error).message);}
 }
 return <Dialog open onOpenChange={open=>{if(!open)close();}}>
  <DialogContent className="ie-desk desk-dialog desk-page desk-inquiry-picker">
   <DialogTitle>从清单选配件</DialogTitle>
   <DialogDescription>勾选配件后批量加入，默认用量 1，有固定价格时自动带入未税单价。已有名称或编码会跳过，保留原用量和单价。</DialogDescription>
   <Input type="search" aria-label="搜索配件清单" placeholder="搜索物料名称、编码、简称、单位、固定价格或去向" value={query} onChange={e=>setQuery(e.target.value)}/>
   <div className="ieq-source-scroll">
    <ExcelTable aria-label="选择配件清单" filterModel={model}>
     <thead><tr><th data-excel-no-filter><input aria-label="全选筛选结果" type="checkbox" disabled={!model.rows.length}
      checked={all} onChange={e=>update(model.rows,e.target.checked)}/></th>
      {['物料名称','物料编码','字母简称','单位','固定价格','领料去向','投产计划'].map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody>{visible.map(item=><tr key={item.name}>
      <td><input type="checkbox" aria-label={'选择配件 '+item.name} checked={selected.has(item.name)}
       onChange={e=>update([item],e.target.checked)}/></td>
      {pickerValues(item).slice(1).map((v,i)=><td key={i}>{show(v)}</td>)}
     </tr>)}
     {!visible.length&&<tr data-excel-ui><td colSpan={8}>{rows.length?'没有匹配的配件。':'暂无可用配件，可直接新增一行。'}</td></tr>}</tbody>
    </ExcelTable>
   </div>
   {model.rows.length>pageSize&&pager}
   {error&&<p role="alert" className="desk-note warning">{error}</p>}
   <div className="wrap"><span className="hint">筛选结果 {model.rows.length} 项 · 共选中 {selected.size} 项</span>
    <div className="btnrow">
     <button type="button" onClick={close}>取消</button>
     <button type="button" className="primary" disabled={!selected.size} aria-label="导入所选配件" onClick={submit}>导入所选配件（{selected.size}）</button>
    </div>
   </div>
  </DialogContent>
 </Dialog>;
}

type NumericField='usage'|'basePrice'|'lossPercent';
type Draft={id:string;fresh:boolean;fields:Omit<InquiryFields,NumericField>&Partial<Record<NumericField,string>>};
const editable:EntryGridColumn[]=[
 {field:'name',zh:'物料名称',en:'Material',width:156,required:true},
 {field:'materialCode',zh:'物料编码',en:'Material Code',width:126},
 {field:'abbr',zh:'字母简称',en:'Short Name',width:94},
 {field:'unit',zh:'单位',en:'Unit',width:74,required:true},
 {field:'usage',zh:'用量 / 副',en:'Qty per Unit',width:102,required:true},
 {field:'specification',zh:'规格',en:'Specification',width:120},
 {field:'basePrice',zh:'未税单价',en:'Net Price',width:106}
];
const quoteColumns:EntryGridColumn[]=[
 {field:'amount',zh:'未税金额',en:'Net Amount',width:114},
 {field:'lossPercent',zh:'损耗比 %',en:'Loss %',width:98},
 {field:'withLoss',zh:'带损耗金额',en:'With Loss',width:124}
];
const rowLoss=(row:DeskMaterial)=>row.lossPercent===undefined?0:row.lossPercent;
const amountText=(value:number|null|undefined)=>value==null?'待核':formatIeAmount(value);
function columnsFor(inquiry:boolean,quote:boolean):EntryGridColumn[]{
 return [{field:'index',zh:'序号',en:'Item',width:64},
  ...(inquiry?[{field:'ask',zh:'询价',en:'RFQ',width:64}]:[]),...editable,
  ...(quote?quoteColumns:[]),
  ...(inquiry?[]:[{field:'required',zh:'净需求量',en:'Net Qty',width:102},{field:'supply',zh:'供应方式',en:'Supply',width:113}]),
  {field:'slot',zh:'领料去向',en:'Destination',width:118},
  {field:'tool',zh:'模具费',en:'Tooling',width:90},{field:'source',zh:'来源',en:'Source',width:111},
  {field:'action',zh:'操作',en:'Actions',width:118,noFilter:true}];
}
function fieldsFor(fields:Draft['fields']):InquiryFields{
 const {usage,basePrice,lossPercent,...data}=fields;
 const result:InquiryFields=data;
 if(usage!==undefined)result.usage=usage.trim()===''?null:Number(usage);
 if(basePrice!==undefined)result.basePrice=parseFixedPrice(basePrice);
 if(lossPercent!==undefined)result.lossPercent=parseInquiryLoss(lossPercent);
 return result;
}

const editablePrice=new Intl.NumberFormat('en-US',{useGrouping:false,maximumFractionDigits:10});
function PriceCell({label,price,draft,skip,picked,onChange}:{
 label:string;price:number|null;draft?:string;skip:boolean;picked:boolean;onChange:(text:string)=>void;
}){
 const [focused,setFocused]=useState(false);
 const cell=useRef<HTMLTableCellElement>(null);
 useLayoutEffect(()=>{if(focused)cell.current?.querySelector('input')?.select();},[focused]);
 const raw=price==null?'':editablePrice.format(price);
 const value=draft??(focused||price==null?raw:deskNumber(price,4));
 return <td ref={cell} data-field="basePrice" data-filter-value={price??''} data-numeric data-picked={picked||undefined}
  onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}>
  <EntryGridInput aria-label={label} numeric maxLength={24} readOnly={skip} placeholder="待填"
   title={skip?'本行不计入报价':(raw?raw+' · ':'')+'清空恢复原取价'}
   value={value} onChange={onChange}/>
 </td>;
}

function QuoteTotals({editor}:{editor:DeskEditorProps}){
 const {input,detail,trial,patch}=editor;
 const [error,setError]=useState('');
 function update(lossPercent:number|null){
  if(lossPercent!==null&&(lossPercent<0||lossPercent>1e9||!hasIeCostPrecision(lossPercent))){
   setError('整单损耗比应为非负数，最多保留 6 位小数。');return;
  }
  setError('');patch({fees:{...input.fees,lossPercent}});
 }
 function total(label:string,value:number|null|undefined){
  return <div><small>{label}</small><output aria-label={label}><b>{amountText(value)}</b></output></div>;
 }
 return <div className="desk-foot desk-inquiry-summary">
  <p className="hint">金额单位为元/副。整单损耗按带损耗总价计算，汇总包含全部用料。</p>
  <div className="desk-cols">
   {total('全表未税总价',trial?.amounts.material)}
   {total('带损耗总价',trial?.materialWithLossTotal)}
   <SourceNumber showLabel label="整单损耗比 %" original={detail.initial.input.fees.lossPercent}
    value={input.fees.lossPercent} onChange={update}/>
   {total('含全部损耗总价',trial?.materialTotal)}
  </div>
  {error&&<p role="alert" className="desk-note warning">{error}</p>}
 </div>;
}

export function InquiryTable({editor,standards,newPart,selected,toggle,tools,mode='inquiry',title:caption,applyPrice,quote=false}:{
 editor:DeskEditorProps;standards:DeskStandard[];selected?:Set<string>;toggle?:(id:string)=>void;tools?:ReactNode;mode?:InquiryMode;
 title?:string;newPart?:()=>void;applyPrice?:(fields:Partial<IeSourceInput>)=>void;quote?:boolean;
}){
 const {input,detail,patch,setAuxDirty,trial}=editor;
 const inquiry=mode==='inquiry',title=caption??(inquiry?'配件询价清单':'采购 BOM 用量');
 const legacyMaterials=detail.legacyWorkbook?editor.originalSource.materials:undefined;
 const table=useRef<HTMLTableElement>(null);
 const [selection,select]=useState<{id:string;field:string;caption:string}>();
 const [picker,setPicker]=useState(false),[draft,setDraft]=useState<Draft>(),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const options=useMemo(()=>eligible(standards,mode),[standards,mode]);
 const bom=useMemo(()=>editableBom(detail.source,input,detail.bomRouting),[detail.source,input,detail.bomRouting]);
 const rows=useMemo(()=>{
  const excluded=new Set(excludedFor(input,detail.inquiryExcluded));
  const replies=new Set(input.rfq?.sheets.flatMap(sheet=>sheet.items.map(item=>item.id)));
  const units=new Map(input.units.map(item=>[item.id,item.unit]));
  const changes=new Map(input.materialEdits.map(edit=>[edit.id,edit]));
  const quotes=appliedRfqQuotes(input);
  return bom.rows.flatMap((row,index)=>{
   if(inquiry&&(excluded.has(row.id)||!rfqCanAsk(row)))return [];
   const edit=changes.get(row.id),route=bom.routes[index];
   const usage=edit?.usage===undefined?row.usage:edit.usage;
   const unit=units.get(row.id)??(row.unitStatus==='confirmed'?row.unit:'');
   const {vendor,price,picked}=deskLinePrice(input,row,edit?.basePrice===undefined?row.basePrice:edit.basePrice,quotes.get(row.id),edit);
   const reply=vendor?undefined:quotes.get(row.id);
   const source=reply?rfqVendorLabel(reply.sheet):vendor||edit?.offer?.priceSource||
    (edit?.basePrice!==undefined?'人工调整':row.basePrice!=null?'IE 原价':'待回价');
   const replied=replies.has(row.id);
   const lock=replied?'已有供应商回价，请先撤回对应回价。':edit?.offer?'已采用价格库单价，请先在 IE 材料明细移除取价。':'';
   return [{row:{...row,materialCode:edit?.offer?.code||row.materialCode,usage,unit},index,route,source,lock,replied,picked,
    price,tool:reply?reply.item.tool:row.tool}];
  });
 },[input,detail.inquiryExcluded,bom,inquiry]);
 type Line=typeof rows[number];
 const required=(n:number|null)=>n!=null&&n>0&&input.quantity!=null&&input.quantity>0?ieCostMultiply([n,input.quantity]):null;
 const model=useSortedExcelColumnFilters(rows,({row,index,route,price,tool,source})=>[
  ...(quote?[null]:[]),index+1,...(inquiry?[selected?.has(row.id)?'是':'否']:[]),...inquiryFields.map(k=>k==='basePrice'?price:row[k]),
  ...(quote?[trial?.materialAmounts[index],rowLoss(row),trial?.materialWithLoss?.[index]]:[]),
  ...(inquiry?[]:[required(row.usage),route.supply]),destination(route.slot),tool,source
 ]);
 const sync=useSyncRows(editor,'materials',rows.map(r=>r.row.id),model.rows.map(r=>r.row.id));
 const headers=columnsFor(inquiry,quote);
 if(quote)headers.unshift({field:'sync',zh:'同步',en:'Sync',width:52,noFilter:true,headerControl:sync.all});
 const [page,setPage]=useState(0);
 useEffect(()=>{setPage(0);select(undefined);},[model.filters,model.sort?.value,mode,quote]);
 const current=Math.min(page,Math.max(0,Math.ceil(model.rows.length/pageSize)-1));
 const visible=model.rows.slice(current*pageSize,(current+1)*pageSize);
 const filtered=!!model.sort?.value||Object.keys(model.filters).length>0;
 function focus(index:number,field:string){
  const target=table.current?.querySelector<HTMLInputElement>('tr[data-soe-row="'+index+'"] td[data-field="'+field+'"] input');
  target?.focus();target?.select();
 }
 function finish(){
  setDraft(undefined);setError('');setAuxDirty(false);
 }
 function apply(fields:Partial<IeSourceInput>){
  const next={...input,...fields};
  if(input.rfq?.sheets.length)normalizeRfq(editor.originalSource,next,excludedFor(next,detail.inquiryExcluded));
  (applyPrice??patch)(fields);
 }
 function commitRow(id:string,fields:Draft['fields'],part?:DeskStandard){
  try{
   const values=fieldsFor(fields);
   if(part)Object.assign(values,inquiryDefaults(part));
   apply(editInquiryLine(input,bom,id,values,standards,mode,legacyMaterials));
   finish();return true;
  }catch(cause){setError((cause as Error).message);return false;}
 }
 function commit(){return !draft||commitRow(draft.id,draft.fields);}
 function add(){
  if(draft)return;
  if(bom.rows.length>=1000){setError('每份报价最多 1000 行。');return;}
  setNotice('');setError('');setAuxDirty(true);
  setDraft({id:'part-'+clientId(),fresh:true,fields:{}});
 }
 function choose(items:DeskStandard[]){
  const next=addInquiryStandards(bom,items,mode);
  apply({bom:next});
  const n=next.rows.length-bom.rows.length;
  setError('');setNotice('已添加 '+n+' 项'+(n===items.length?'。':'，跳过已有配件 '+(items.length-n)+' 项。'));
 }
 function remove(row:DeskMaterial){
  if(!window.confirm('从当前报价 BOM 删除「'+row.name+'」？相关用量和本行调整也会移除。'))return;
  try{
   apply(removeInquiryLine(input,bom,row.id));setNotice('');setError('');
   if(draft?.id===row.id)finish();
  }catch(cause){setError((cause as Error).message);}
 }
 function line({row,index,route,price,tool,source,replied,lock,picked}:Line){
  const {id}=row,n=index+1;
  const active=draft?.id===id,fresh=active&&draft.fresh;
  const fields=active?draft.fields:{};
  const part=fields.name!==undefined&&fields.name!==row.name?standards.find(item=>bomKey(item.name)===bomKey(fields.name!)):undefined;
  const values={...row,...(part?inquiryDefaults(part):{}),...fields};
  const replaced=fields.name!==undefined&&bomKey(fields.name)!==bomKey(row.name);
  const skip=picked==='skip'&&!replaced;
  const preview=replaced&&!keepLegacyPrice(row,legacyMaterials)||picked==='standard'&&(values.unit!==row.unit||values.materialCode!==row.materialCode);
  const net=preview?standardPrice(part??standards.find(item=>bomKey(item.name)===bomKey(values.name)),values.unit,values.materialCode??''):price;
  const origin=preview?(net==null?'待回价':'配件清单固定价'):source;
  const label=(field:string)=>field+'，第 '+n+' 行';
  function update(change:Draft['fields']){
   if(draft&&!active)return;
   setDraft({id,fresh,fields:{...fields,...change}});
   setAuxDirty(true);setError('');setNotice('');
  }
  return <tr key={id} data-soe-row={index} onBlur={e=>{
   select(undefined);
   if(active&&!e.currentTarget.contains(e.relatedTarget))commit();
  }} onFocus={e=>{
   const field=(e.target as HTMLElement).closest('td')?.dataset.field;
   const column=headers.find(h=>h.field===field);
   if(column)select({id,field:column.field,caption:'第 '+n+' 行 · '+column.zh});
  }} onPaste={e=>{
   if(!(e.target instanceof HTMLInputElement)||e.target.readOnly||e.target.type==='checkbox'||draft&&!active)return;
   const field=e.target.closest('td')?.dataset.field;
   if(!field)return;
   try{
    const order=model.rows.map(item=>item.row.id);
    const change=pasteInquiryCells(e,{id,field,order,fresh,fields:fieldsFor(fields),filtered},editor,bom,standards,mode);
    if(change){apply(change);finish();setNotice('已粘贴表格内容。');}
   }catch(cause){setError((cause as Error).message);}
  }} onKeyDown={e=>{
   const action=entryGridShortcut(e);
   if(active&&action==='escape'){e.preventDefault();finish();return;}
   if(!(e.target instanceof HTMLInputElement)||e.target.type==='checkbox'||draft&&!active)return;
   const field=e.target.closest('td')?.dataset.field;
   const key=quote&&field==='lossPercent'?field:inquiryFields.find(key=>key===field);
   if(!key)return;
   const position=fresh?model.rows.length:model.rows.findIndex(item=>item.row.id===id);
   if(action==='down'){
    e.preventDefault();
    const previous=model.rows[position-1];
    if(previous&&!e.target.readOnly){
     const value=key==='basePrice'?(previous.price==null?'':editablePrice.format(previous.price)):
      String((key==='lossPercent'?rowLoss(previous.row):previous.row[key])??'');
     update({[key]:value});
    }
   }else if(action==='enter'){
    e.preventDefault();
    if(!commit())return;
    const target=position+(e.shiftKey?-1:1),next=model.rows[target];
    if(next){setPage(Math.floor(target/pageSize));requestAnimationFrame(()=>focus(next.index,key));}
   }
  }}>
   {quote&&<td>{sync.checkbox(id,index,fresh)}</td>}
   <td><EntryGridRowNumber row={index} title="定位到本行物料" onClick={()=>focus(index,lock?'usage':'name')}/></td>
   {inquiry&&<td className="desk-ask"><input type="checkbox" aria-label={'询价第 '+n+' 行'} checked={fresh||!!selected?.has(id)}
    disabled={fresh} onChange={()=>toggle?.(id)}/></td>}
   {inquiryFields.map((key,i)=>{
    if(key==='basePrice')return <PriceCell key={key} label={label(editable[i].zh)} price={net} draft={fields.basePrice}
     skip={skip} picked={selection?.id===id&&selection.field===key} onChange={basePrice=>update({basePrice})}/>;
    const reason=key==='usage'||key==='abbr'?'':lock;
    return <td key={key} data-field={key} data-filter-value={row[key]??''} data-numeric={key==='usage'||undefined}
     data-picked={selection?.id===id&&selection.field===key||undefined}>
     {key==='name'&&!reason&&options.length?<DeskMaterialName label={label(editable[i].zh)}
      value={values.name} options={options} autoFocus={fresh} onChange={name=>update({name})}
      onPick={item=>{if(!draft||active)commitRow(id,fields,item);}}/>:
     <EntryGridInput aria-label={label(editable[i].zh)}
     placeholder={key==='name'?'选择或填写名称':key==='unit'?'待补':''}
     autoFocus={fresh&&key==='name'} readOnly={!!reason} title={reason||String(values[key]??'')} value={String(values[key]??'')}
     maxLength={key==='materialCode'?240:key==='unit'||key==='abbr'?40:500} numeric={key==='usage'}
     onChange={value=>update({[key]:value})}/>}</td>;
   })}
   {quote&&<>
    <td data-field="amount" data-numeric data-filter-value={trial?.materialAmounts[index]??''}>
     <output aria-label={label('未税金额')}>{amountText(trial?.materialAmounts[index])}</output></td>
    <td data-field="lossPercent" data-numeric data-filter-value={rowLoss(row)??''}
     data-picked={selection?.id===id&&selection.field==='lossPercent'||undefined}>
     <EntryGridInput aria-label={label('损耗比')} numeric maxLength={24} placeholder="待核"
      value={fields.lossPercent??String(rowLoss(row)??'')} onChange={lossPercent=>update({lossPercent})}/></td>
    <td data-field="withLoss" data-numeric data-filter-value={trial?.materialWithLoss?.[index]??''}>
     <output aria-label={label('带损耗金额')}>{amountText(trial?.materialWithLoss?.[index])}</output></td>
   </>}
   {!inquiry&&<><td data-numeric><output>{show(required(row.usage))}</output></td>
    <td data-field="supply"><select aria-label={label('供应方式')} value={fields.supply??route.supply} disabled={!!lock} title={lock}
     onChange={e=>update({supply:e.target.value as BomRouting['supply']})}>
     {supply.map(s=><option key={s}>{s}</option>)}</select></td></>}
   <td data-field="slot"><select aria-label={label('领料去向')} value={fields.slot??(part?.slot||route.slot)}
    onChange={e=>update({slot:e.target.value as BomRouting['slot']})}>
    {productionSlots.filter(s=>!inquiry||s!=='semi').map(s=><option key={s} value={s}>{destination(s)}</option>)}</select></td>
   <td data-numeric><output>{deskNumber(tool)}</output></td>
   <td><span className="desk-inquiry-source">{fields.basePrice?.trim()?'人工调整':origin}</span></td>
   <td><div className="row tight">
    {active?<><button type="button" className="small soft" onClick={commit}>应用</button>
     <button type="button" className="small" onClick={finish}>取消</button></>:
     <button type="button" className="small" aria-label={label('删除')} disabled={replied}
      title={replied?lock:'从本次报价删除'} onClick={()=>remove(row)}><Trash2 size={15}/>删除</button>}
   </div></td>
  </tr>;
 }
 const fresh=draft?.fresh?newInquiryLine(draft.id):null;
 const pending=draft&&!fresh&&!visible.some(item=>item.row.id===draft.id)?rows.find(item=>item.row.id===draft.id):undefined;
 return <section className="card desk-inquiry-table">
  <div className="sp wrap">
   <div className="row tight"><h2>{title}</h2><span className="tag">{rows.length} 项</span></div>
   <div className="btnrow">{tools}{quote&&sync.tools}</div>
  </div>
  {inquiry&&<div className="desk-tip">只导出勾选的外购配件，不外发内部单价和备注。取消勾选只跳过本次询价，BOM 用量、单价和模具费均保留。</div>}
  <div className="soe-editor entry-grid grid min-w-0 grid-cols-1 gap-2.5 px-4 py-3">
  <EntryGridTools selection={selection?.caption}>
   {newPart&&<button type="button" className="small" title="向配件清单添加标准件" onClick={newPart}><Plus size={15}/>新增配件</button>}
   <button type="button" className="small soft" onClick={()=>{if(!draft)setPicker(true);}}><List size={15}/>从清单选配件</button>
   <EntryGridAddButton onClick={add}>新增一行</EntryGridAddButton>
  </EntryGridTools>
  <div className="soe-grid-hints text-xs text-muted-foreground">
   <span role="status">{notice}</span>
   单价清空恢复原取价 · 支持粘贴 Excel · Enter 应用并下移 · Shift + Enter 上移 · Ctrl + D 填入上一行同列值 · Esc 取消编辑
  </div>
  {error&&<p role="alert" className="desk-note warning">{error}</p>}
  <div className="soe-table-scroll">
   <ExcelTable ref={table} className="soe-grid" aria-label={title} filterModel={model}>
    <EntryGridHeader columns={headers}/>
    <tbody>
     {fresh&&line({...fresh,row:{...fresh.row,materialCode:''},index:bom.rows.length,source:'待回价',price:null,tool:null,replied:false,lock:'',picked:'manual'})}
     {pending&&line(pending)}
     {visible.map(line)}
     {!visible.length&&!fresh&&!pending&&<tr data-excel-ui><td colSpan={headers.length}>{rows.length?'暂无符合条件的材料':'从清单选配件，或新增一行直接填写。'}</td></tr>}
    </tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&<Pager count={model.rows.length} size={pageSize} page={current} setPage={setPage}/>}
  </div>
  {quote&&<QuoteTotals editor={editor}/>}
  {inquiry&&<div className="desk-foot"><button type="button" className="link small" onClick={()=>editor.go('mat')}>查看 IE 材料明细</button></div>}
  {picker&&<InquiryPicker standards={standards} mode={mode} choose={choose} close={()=>setPicker(false)}/>}
 </section>;
}
