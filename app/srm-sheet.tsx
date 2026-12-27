'use client';
import {srmFileLabel} from '@/lib/srm-contract';

import {useRef,useState,type ClipboardEvent,type KeyboardEvent} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {SrmFile,SrmLine} from '@/lib/srm-contract';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {parseExcelClipboard} from './excel-clipboard';
import {Choice,Field,Input} from './ui';
import {
  blankPrice,priceFields,srmPriceHeaders,validatePrice,
  type PriceField,type SheetPrices,type inspectPrices
} from './srm-price-editor';

type Props={
  items:SrmLine[];prices:SheetPrices;errors:ReturnType<typeof inspectPrices>['errors'];readOnly:boolean;
  disabled:boolean;onChange:(prices:SheetPrices,batch?:boolean)=>void;onPreview:(file:SrmFile)=>void;
};
const headings=['序号','物料名称','图纸与附件','规格与要求','需求数量','单位'];
const caption=(line:SrmLine)=>'第 '+line.lineNo+' 行';
const inputKeys=(tr:HTMLTableRowElement)=>Array.from(tr.querySelectorAll<HTMLInputElement>('input[data-price]'))
  .filter(el=>!el.closest('[data-excel-hidden="1"]'));
const labelFor=(row:SrmLine,k:PriceField)=>caption(row)+' '+srmPriceHeaders[k];

export function SrmSheet({items,prices,errors,readOnly,disabled,onChange,onPreview}:Props){
  const [selected,setSelected]=useState(new Set<string>());
  const [batch,setBatch]=useState(false);
  const [field,setField]=useState<PriceField>('moldFee');
  const [value,setValue]=useState('');
  const [problem,setProblem]=useState('');
  const table=useRef<HTMLTableElement>(null);
  const model=useSortedExcelColumnFilters(items,row=>[
    ...(!readOnly?[null]:[]),row.lineNo,row.name,row.files.map(f=>f.name).join('、'),[row.spec,row.requirement].filter(Boolean).join(' '),row.qty,row.unit,
    ...priceFields.map(key=>prices.get(row.id)![key])
  ]);
  const rows=model.rows;
  const chosen=rows.filter(i=>selected.has(i.id));
  const allSelected=rows.length>0&&chosen.length===rows.length;
  const issues=new Map(errors.map(e=>[e.item.id+'/'+e.field,e.error]));
  const batchIssue=validatePrice(field,value,true);

  function changeSelection(targets:SrmLine[],add:boolean){
    setSelected(prev=>{
      const next=new Set(prev);
      for(const row of targets)if(add)next.add(row.id);else next.delete(row.id);
      return next;
    });
  }
  function update(id:string,key:PriceField,text:string){
    const next=new Map(prices);
    next.set(id,{...prices.get(id)!,[key]:text});
    setProblem('');
    onChange(next);
  }
  function apply(clear=false){
    if(!chosen.length||disabled||(!clear&&batchIssue))return;
    if(clear&&!window.confirm('确认清空选中 '+chosen.length+' 行的全部报价字段吗？'))return;
    const next=new Map(prices);
    for(const row of chosen)next.set(row.id,clear?blankPrice():{...prices.get(row.id)!,[field]:value});
    setSelected(new Set());
    setBatch(false);
    setProblem('');
    onChange(next,true);
  }
  function paste(e:ClipboardEvent<HTMLInputElement>,start:number){
    const text=e.clipboardData.getData('text/plain');
    if(disabled||!/[\t\n\r]/.test(text))return;
    e.preventDefault();
    const target=e.currentTarget;
    const keys=inputKeys(target.closest('tr')!).slice();
    const first=keys.indexOf(target);
    try{
      const cells=parseExcelClipboard(text,items.length);
      if(first<0||first+cells[0].length>keys.length||start+cells.length>rows.length)
        throw new Error('粘贴区域超出当前可见行或可编辑列，请核对筛选和列顺序。');
      const next=new Map(prices);
      // 按屏幕上的列顺序和筛选后的行定位，整块校验通过后才写入。
      cells.forEach((values,r)=>{
        const item=rows[start+r];
        const price={...prices.get(item.id)!};
        values.forEach((raw,c)=>{
          const key=keys[first+c].dataset.price as PriceField;
          const value=key==='note'?raw:raw.trim();
          const issue=validatePrice(key,value,false);
          if(issue)throw new Error(caption(item)+' '+issue+'，本次未粘贴。');
          price[key]=value;
        });
        next.set(item.id,price);
      });
      setProblem('');
      onChange(next,true);
    }catch(e){setProblem((e as Error).message);}
  }
  function keydown(e:KeyboardEvent<HTMLInputElement>){
    if(e.nativeEvent.isComposing||e.key!=='Enter')return;
    e.preventDefault();
    const row=e.currentTarget.closest('tr')!;
    const adjacent=e.shiftKey?row.previousElementSibling:row.nextElementSibling;
    if(adjacent instanceof HTMLTableRowElement){
      const target=inputKeys(adjacent).find(i=>i.dataset.price===e.currentTarget.dataset.price);
      target?.focus();target?.select();
    }
  }
  function locate(){
    const issue=errors[0];
    model.clearFilters();
    requestAnimationFrame(()=>{
      const input=Array.from(table.current?.querySelectorAll<HTMLInputElement>('input[data-price]')??[])
        .find(i=>i.getAttribute('aria-label')===labelFor(issue.item,issue.field));
      if(input&&!input.closest('[data-excel-hidden="1"]')){
        input.focus();
        input.select();
      }else setProblem('请先在表格的「列」菜单显示 '+srmPriceHeaders[issue.field]+' 列。');
    });
  }

  return <div className="srm-no-print">
    {!readOnly&&<div className="srm-edit-tools">
      <span>已选 {chosen.length} 行</span>
      <Button size="sm" variant="outline" onClick={()=>{setValue('');setBatch(true);}} disabled={!chosen.length||disabled}>批量修改</Button>
      {!!chosen.length&&<>
        <Button size="sm" variant="outline" disabled={disabled} onClick={()=>apply(true)}>清空所选报价</Button>
        <Button size="sm" variant="ghost" onClick={()=>setSelected(new Set())}>取消选择</Button>
      </>}
      {!!errors.length&&<Button size="sm" variant="link" onClick={locate}>定位首个问题</Button>}
    </div>}
    {problem&&<div className="srm-alert" role="alert">{problem}</div>}
    <div className="srm-scroll">
      <ExcelTable filterModel={model} persistView={false} ref={table} className="srm-price-table" aria-label="物料报价明细">
        <thead><tr>
          {!readOnly&&<th data-excel-no-filter=""><input type="checkbox" checked={allSelected} aria-label="全选当前筛选行"
            ref={el=>{if(el)el.indeterminate=chosen.length>0&&!allSelected;}} disabled={!rows.length||disabled}
            onChange={e=>changeSelection(rows,e.target.checked)}/></th>}
          {headings.map(label=><th key={label}>{label}</th>)}
          {priceFields.map(k=><th key={k} className="srm-price-header">{srmPriceHeaders[k]}</th>)}
        </tr></thead>
        <tbody>{rows.map((row,r)=><tr key={row.id}>
          {!readOnly&&<td><input type="checkbox" checked={selected.has(row.id)} aria-label={'选择'+caption(row)}
            disabled={disabled} onChange={e=>changeSelection([row],e.target.checked)}/></td>}
          <td>{row.lineNo}</td><td>{row.name}</td>
          <td>{row.files.length?row.files.map(f=><button className="srm-id" key={f.id} type="button" onClick={()=>onPreview(f)}>{srmFileLabel(f.name)}</button>):'—'}</td>
          <td className="srm-spec">{row.spec}{row.requirement&&<small>{row.requirement}</small>}</td>
          <td>{row.qty}</td><td>{row.unit}</td>
          {priceFields.map(k=>{
            const price=prices.get(row.id)![k];
            const error=issues.get(row.id+'/'+k);
            return <td key={k} className="srm-price" data-field={k} data-filter-value={price}>
              {readOnly?(price||'—'):<>
                <Input type="text" value={price} disabled={disabled} autoComplete="off" data-price={k}
                  inputMode={k==='note'?'text':k==='leadDays'?'numeric':'decimal'}
                  aria-label={labelFor(row,k)} aria-invalid={!!error} title={error||price}
                  onPaste={event=>paste(event,r)} onKeyDown={keydown} onChange={event=>update(row.id,k,event.target.value)}/>
                {error&&<small className="srm-warning">{error}</small>}
              </>}
            </td>;
          })}
        </tr>)}</tbody>
      </ExcelTable>
    </div>
    <Dialog open={batch&&!disabled} onOpenChange={setBatch}>
      <DialogContent>
        <DialogHeader><DialogTitle>批量修改报价</DialogTitle>
          <DialogDescription>仅修改当前可见且选中的 {chosen.length} 行，将替换该字段的原有内容。</DialogDescription>
        </DialogHeader>
        <Field label="报价字段">
          <Choice label="报价字段" value={field} onChange={k=>{setField(k as PriceField);setValue('');}}
            options={priceFields.map(key=>({value:key,label:srmPriceHeaders[key]}))}/>
        </Field>
        <Field label="统一填写"><Input aria-label="统一填写" value={value} onChange={e=>setValue(e.target.value)}/></Field>
        {!!value&&batchIssue&&<p role="alert">{batchIssue}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={()=>setBatch(false)}>取消</Button>
          <Button onClick={()=>apply()} disabled={!!batchIssue||!chosen.length}>应用到所选行</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
