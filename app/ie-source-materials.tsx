'use client';

import {useMemo,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {materialPriceChoices} from '@/lib/ie-source-rfq';
import type {IeSourceInput,IeSourceMaterial,IeSourceMaterialEdit} from '@/lib/ie-quote-source';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {handleIeGridKeyDown} from './ie-quote-grid';
import {pageSize,show,SourceNumber,useSourcePage} from './ie-quote-source-shared';
import {adoptSourceOffers,SupplierPricePicker,type LookupSelection} from './ie-supplier-price-picker';
import type {SupplierOfferChoice} from '@/lib/ie-supplier-price-api';
import {Empty,Field,Input} from './ui';

type UnitChange=IeSourceInput['units'][number];
const unitLabels={confirmed:'已确认',candidate:'有候选',conflict:'冲突',unknown:'缺失'};
const fields=[['usage','用量'],['basePrice','单价'],['coefficient','系数']] as const;
type Factor=typeof fields[number][0];
const headers=['序号','材料','规格','单位状态','原单位','本轮单位',...fields.map(([,name])=>name),'试算行金额','建议单位','其他候选','核对依据','配件编码','价格依据'];

export function suggestion(m:IeSourceMaterial){
 return m.unitStatus==='confirmed'?m.unit:m.unitStatus==='candidate'?m.candidateUnit:'';
}

export function suggestedUnits(materials:IeSourceMaterial[],changes:Map<string,UnitChange>){
 return materials.filter(m=>m.unitStatus==='candidate'&&!changes.has(m.id)&&suggestion(m))
  .map(m=>({id:m.id,unit:suggestion(m),reason:'沿用来源单位建议'}));
}

export function MaterialUnits({customerAccountId,quantity,materials,changes,amounts,editing,edit,onChange,edits,onEdits,rfq,input,onPriceCommit}:{
 onPriceCommit?:(id:string)=>void;
 rfq?:IeSourceInput['rfq'];input?:IeSourceInput;
 customerAccountId:string;quantity:number|null;materials:IeSourceMaterial[];changes:Map<string,UnitChange>;amounts?:(number|null)[];
 editing:UnitChange|null;edit:(unit:UnitChange|null)=>void;onChange:(units:UnitChange[])=>void;
 edits:IeSourceMaterialEdit[];onEdits:(edits:IeSourceMaterialEdit[])=>void;
}){
 const startPrice=useRef<string>('');
 const [lookup,setLookup]=useState<LookupSelection|null>(null);
 const [repeat,setRepeat]=useState(false);
 const pending=materials.filter(m=>m.unitStatus!=='confirmed'&&!changes.has(m.id));
 const suggested=suggestedUnits(materials,changes);
 const selected=editing?materials.find(m=>m.id===editing.id):undefined;
 const related=selected?pending.filter(m=>m.unitStatus==='unknown'&&m.id!==selected.id&&m.name===selected.name&&m.specification===selected.specification):[];
 const options=selected?Array.from(new Set([
  selected.unit,selected.candidateUnit,selected.alternateUnit,
  ...materials.filter(m=>m.name===selected.name&&m.specification===selected.specification)
   .map(m=>changes.get(m.id)?.unit??suggestion(m)),
 ].filter(Boolean))):[];
 const byId=useMemo(()=>new Map(edits.map(row=>[row.id,row])),[edits]);
 const bom=input?.bom,replies=input?.rfq??rfq;
 const prices=useMemo(()=>materialPriceChoices(materials,{materialEdits:edits,bom,rfq:replies}),[materials,edits,bom,replies]);
 const rows=useMemo(()=>materials.map((item,index)=>{
  const unit=changes.get(item.id),override=byId.get(item.id),pricing=prices[index];
  const values={...item,...override,basePrice:pricing.price};
  const identity=[index+1,item.name,item.specification,unit?'本轮已确认':unitLabels[item.unitStatus],item.unit,unit?.unit];
  const detail=[amounts?.[index],item.candidateUnit,item.alternateUnit,unit?.reason,override?.offer?.code??item.materialCode,pricing.source];
  return {index,item,unit,identity,detail,values,pricing};
 }),[materials,changes,byId,amounts,prices]);
 // 在筛选或排序的数值列中连续输入时，离开编辑区后再移动行。
 const [editingRows,setEditingRows]=useState<typeof rows|null>(null);
 const model=useSortedExcelColumnFilters(editingRows??rows,row=>[
  null,...row.identity,...fields.map(([key])=>row.values[key]),...row.detail,
 ]);
 const {visible,pager}=useSourcePage(model);
 const priceLines=rows.map(({item,unit,values})=>({
  code:item.materialCode||'',name:item.name,specification:item.specification,
  unit:unit?.unit??(item.unitStatus==='confirmed'?item.unit:''),usage:values.usage
 }));
 const targets=rows.flatMap(({item,index,pricing})=>item.materialCode&&priceLines[index].unit&&pricing.fillable?[index]:[]);
 function adopt(choices:SupplierOfferChoice[]){
  onEdits(adoptSourceOffers(materials,edits,choices,lookup?.targets?targets:undefined));
 }
 function changeFactor({item,pricing}:typeof rows[number],key:Factor,value:number|null){
  const next={id:item.id,...byId.get(item.id)};
  if(key==='basePrice')delete next.offer;
  if(key==='basePrice'&&value===pricing.original&&pricing.draft!==undefined)next.basePrice=pricing.draft;
  else if(value===(key==='basePrice'?pricing.original:item[key]))delete next[key];
  else next[key]=value;
  const updated=new Map(byId);
  if(fields.some(([name])=>next[name]!==undefined))updated.set(item.id,next);
  else updated.delete(item.id);
  onEdits([...updated.values()]);
 }
 function confirm(){
  if(!editing?.unit.trim()||!selected)return;
  const unit=editing.unit.trim();
  const chosen=(repeat?[selected,...related]:[selected]).filter(m=>m.unitStatus!=='confirmed'||m.unit!==unit);
  if(chosen.length)onChange([...changes.values(),...chosen.map(m=>({
   id:m.id,unit,reason:editing.reason.trim()||(m!==selected?'沿用同名同规格材料单位':unit===suggestion(m)?'沿用来源单位建议':''),
  }))]);
  edit(null);
 }
 if(!materials.length)return <Empty title="暂无材料" detail="这条来源未列出材料明细。"/>;
 return <>
  <div className="row-actions">
   {!!targets.length&&<Button variant="outline" size="sm" disabled={!!editing} onClick={()=>setLookup({targets})}>
    批量补齐空价（{targets.length}）
   </Button>}
   <Button variant="outline" size="sm" disabled={!!editing||!suggested.length} onClick={()=>onChange([
    ...changes.values(),...suggested,
   ])}>确认建议单位</Button>
   <span className="muted">全部材料中有 {suggested.length} 行唯一建议，冲突或缺失项需核对。保存核价草稿后可保留单位确认。</span>
  </div>
  <p className="ieq-help">可直接修改用量、单价和系数，行金额自动试算。修改单位不会换算用量和单价，请一并核对。</p>
  {editing&&selected&&<div className="ieq-row-card ieq-source-unit-editor">
   <strong>{[selected.name,selected.specification].filter(Boolean).join(' · ')}{selected.unit&&' · 原单位 '+selected.unit}</strong>
   {!!options.length&&<div className="row-actions">
    <span>可选单位</span>
    {options.map(value=><Button key={value} size="sm" variant={editing.unit===value?'default':'outline'}
     aria-label={'选用单位 '+value} aria-pressed={editing.unit===value}
     onClick={()=>edit({...editing,unit:value})}>{value}</Button>)}
   </div>}
   <div className="row-actions">
    <Field wrapLabel label="本轮单位"><Input autoFocus aria-label="本轮单位" placeholder="可选择或手填" maxLength={40} value={editing.unit} onChange={e=>edit({...editing,unit:e.target.value})}/></Field>
    <Field wrapLabel label="核对依据"><Input aria-label="核对依据" maxLength={500} placeholder="选填" value={editing.reason} onChange={e=>edit({...editing,reason:e.target.value})}/></Field>
    <Button size="sm" disabled={!editing.unit.trim()} onClick={confirm}>确认单位</Button>
    <Button size="sm" variant="outline" onClick={()=>edit(null)}>取消核对</Button>
   </div>
   {!!related.length&&<label><input type="checkbox" checked={repeat} onChange={event=>setRepeat(event.target.checked)}/> 同时确认另外 {related.length} 行同名同规格且缺少单位的材料</label>}
  </div>}
  <div className="ieq-source-scroll">
   <ExcelTable aria-label="来源材料单位" filterModel={model} data-ieq-grid-kind="source-materials" onKeyDown={handleIeGridKeyDown}>
    <thead><tr><th data-excel-no-filter>操作</th>{headers.map(label=><th key={label}>{label}</th>)}</tr></thead>
    <tbody onFocus={event=>{
     if(event.target instanceof HTMLInputElement&&(model.sort?.value||Object.keys(model.filters).length))setEditingRows(current=>current??rows);
    }} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setEditingRows(null);}}>
     {visible.map(({index})=>{
      const {item,unit,identity,detail,values,pricing}=rows[index];
      return <tr key={item.id} data-ieq-grid-row={item.id}>
       <td>{unit?<Button size="sm" variant="ghost" disabled={!!editing} onClick={()=>onChange([...changes.values()].filter(change=>change.id!==item.id))}>撤回确认</Button>
        :<Button size="sm" variant="link" disabled={!!editing} onClick={()=>{setRepeat(false);edit({id:item.id,unit:suggestion(item),reason:''});}}>{item.unitStatus==='confirmed'?'修改单位':'核对单位'}</Button>}
        <Button type="button" size="sm" variant="link" disabled={!!editing||pricing.skip} aria-label={'第'+(index+1)+'行材料查价'}
         onClick={()=>setLookup({index})}>查价</Button></td>
       {identity.map((value,i)=><td key={i}>{show(value)}</td>)}
       {fields.map(([key,label])=><td key={key} data-filter-value={values[key]??''}>
        <div className="min-w-28" onFocus={event=>{
         if(key==='basePrice'&&event.target instanceof HTMLInputElement)startPrice.current=event.target.value;
        }} onBlur={event=>{
         if(key==='basePrice'&&event.target instanceof HTMLInputElement&&event.target.value!==startPrice.current)
          onPriceCommit?.(item.id);
        }}>
         {key==='basePrice'&&pricing.skip?0:<SourceNumber label={'第'+(index+1)+'行材料'+label} value={values[key]}
          original={key==='basePrice'?pricing.original:item[key]} onChange={value=>changeFactor(rows[index],key,value)}/>}
         {key==='basePrice'&&pricing.source&&<small>{pricing.source}</small>}
        </div>
       </td>)}
       {detail.map((value,i)=><td key={i}>{show(value)}</td>)}
      </tr>;
     })}
    </tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&pager}
  {lookup&&<SupplierPricePicker source customerAccountId={customerAccountId} quantity={quantity} lines={priceLines}
   selection={lookup} onClose={()=>setLookup(null)} onChoose={adopt}/>}
 </>;
}
