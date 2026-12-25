'use client';
import {ExcelTable} from './excel-table';
import {lazy,Suspense,Fragment,useEffect,useMemo,useState,type ClipboardEvent,type ReactNode} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {Field} from './ui';
import {ieAdjustmentTargets,ieCalculationVersion,ieIndirectCosts,type IeCalculationInput,type IeLineAdjustmentKey} from '@/lib/ie-quote-calculation';
import {IeMaterialPicker} from './ie-material-picker';
import {IeCatalogComparison} from './ie-catalog-comparison';
import {IeManualCostCell,IeCellNumber,formatIeAmount,type IeDraftAdjustment,type IeAdjustmentChange} from './ie-manual-cost-cell';
import {clientId} from '@/lib/client-id';
import {IE_MATERIAL_ROW_LIMIT} from './ie-quote-defaults';
import {applyIeGridPaste,handleIeGridKeyDown,ieGridInputTarget,updateMaterial,type IeGridKind} from './ie-quote-grid';
import type {Catalog,Costs,Line,Material,NumberValue,Outsource,Process} from './ie-quote-panel';

import {isSupplierOffer} from '@/lib/ie-supplier-lookup';
import type {SupplierOfferChoice} from '@/lib/ie-supplier-price-api';
import type {LookupSelection} from './ie-supplier-price-picker';

const PricePicker=lazy(()=>import('./ie-supplier-price-picker').then(module=>({default:module.SupplierPricePicker})));
const numeric=(value:NumberValue)=>value===null||String(value).trim()===''?null:Number(value);
const extraLoss=(value:number)=>Math.round((value-0.1)*1e6)/1e4;
function Applicable({value,onChange}:{value:boolean;onChange:(value:boolean)=>void}){
 return <Field wrapLabel label="适用状态"><select value={value?'na':'yes'} onChange={event=>onChange(event.target.value==='na')}><option value="yes">适用，按填写价格计价</option><option value="na">不适用，须说明原因</option></select></Field>;
}
function rowStatus(row:{name:string;notApplicable:boolean;notes:string;priceSource:string},ready:boolean){return !row.name?'待填名称':row.notApplicable?(row.notes?'不适用':'待填不适用原因'):!ready?'待定价':!row.priceSource?'待补来源':'已定价';}

export function IeQuoteSheet({customerAccountId,active=true,line,calculation,costs,savedCosts,dirty,editable,offlineConfirmed=false,catalog,adjustments,onAdjustmentChange,onPatchLine,onAddMaterial,onAddProcess,onAddOutsource,onRemoveLine,processTools,documents,bomDocuments}:{customerAccountId?:string;active?:boolean;line:Line;calculation:IeCalculationInput;costs:Costs|null;savedCosts?:Costs;dirty:boolean;editable:boolean;offlineConfirmed?:boolean;catalog:Catalog[];adjustments:IeDraftAdjustment[];onAdjustmentChange:IeAdjustmentChange;onPatchLine:(values:Partial<Line>)=>void;onAddMaterial:()=>void;onAddProcess:()=>void;onAddOutsource:(category:Outsource['category'])=>void;onRemoveLine?:()=>void;processTools?:ReactNode;documents?:ReactNode;bomDocuments?:ReactNode}){
 const [expanded,setExpanded]=useState<Record<string,boolean>>({}),[subtable,setSubtable]=useState<'main'|'plating'|'general'|'process'>('main'),[gridFeedback,setGridFeedback]=useState<{text:string;error:boolean}|null>(null);
 const pasteGrid=(event:ClipboardEvent<HTMLElement>)=>{if(!editable||event.defaultPrevented)return;const current=ieGridInputTarget(event.target),text=event.clipboardData.getData('text/plain');if(!current||!/[\t\n]/.test(text))return;event.preventDefault();try{const result=applyIeGridPaste({line,kind:current.table.dataset.ieqGridKind as IeGridKind,rowId:current.row.dataset.ieqGridRow!,column:current.cell.cellIndex,text,idFactory:clientId});onPatchLine(result.patch);setGridFeedback({text:`已粘贴 ${result.rowCount} 行 × ${result.columnCount} 列${result.added?`，新增 ${result.added} 行`:''}。请核对后保存；人工金额仍需逐格填写调整原因。`,error:false});}catch(cause){setGridFeedback({text:cause instanceof Error?cause.message:'粘贴未完成，请重新复制。',error:true});}};
 const toggle=(id:string)=>setExpanded(current=>({...current,[id]:!current[id]}));
 const material=(id:string,values:Partial<Material>)=>onPatchLine({
  materials:line.materials.map(row=>row.id===id?updateMaterial(row,values):row)
 });
 const process=(id:string,values:Partial<Process>)=>{if(!('catalogId' in values)&&['name','basePrice','standardSeconds','priceSource'].some(key=>key in values))values={...values,catalogId:'',catalogVersion:null};onPatchLine({processes:line.processes.map(row=>row.id===id?{...row,...values}:row)});};
 const outsource=(id:string,values:Partial<Outsource>)=>{if(!('catalogId' in values)&&['name','category','unitPrice','priceSource'].some(key=>key in values))values={...values,catalogId:'',catalogVersion:null};onPatchLine({outsourcing:line.outsourcing.map(row=>row.id===id?{...row,...values}:row)});};
 const sourceExcel=calculation.calculationMode==='source-excel-v1';
 const checklist=ieCalculationVersion(calculation)==='ie-cost-v5-material-checklist';
 const cost=costs?.lines.find(row=>row.lineId===line.id),saved=savedCosts?.lines.find(row=>row.lineId===line.id);
 const cells=useMemo(()=>new Map(costs?.adjustmentCells?.map(cell=>[cell.target,cell])),[costs]);
 const overrides=useMemo(()=>new Map(adjustments.map(item=>[item.target,item])),[adjustments]);
 const manualCell=(target:string,label?:string,canAdjust=editable)=><IeManualCostCell cell={cells.get(target)} adjustment={overrides.get(target)} editable={canAdjust} onChange={onAdjustmentChange} label={label}/>;
 const totalCell=(key:IeLineAdjustmentKey,label?:string)=>manualCell(ieAdjustmentTargets.line(line.id,key),label);
 const [lookup,setLookup]=useState<LookupSelection|null>(null);
 useEffect(()=>{setLookup(null);},[active,customerAccountId,editable]);
 const standardCatalog=useMemo(()=>catalog.filter(item=>!isSupplierOffer(item)),[catalog]);
 const targets=line.materials.flatMap((r,i)=>r.materialCode?.trim()&&r.unit.trim()&&!r.notApplicable&&
  numeric(r.basePrice)===null&&!r.priceSource&&!r.catalogId&&!overrides.has(ieAdjustmentTargets.material(line.id,r.id))?[i]:[]);
 function adopt(items:SupplierOfferChoice[]){
  const selected=new Map(items.map(item=>[item.index,item]));
  onPatchLine({materials:line.materials.map((r,i)=>{
   const item=selected.get(i);
   if(!item||item.netPrice===null||lookup?.targets&&!targets.includes(i))return r;
   return {...r,materialCode:item.code,name:item.name,nameReference:r.name===item.name?r.nameReference:null,
    specification:item.specification,unit:r.unit.trim()||item.unit,basePrice:item.netPrice,priceSource:item.priceSource,
    catalogId:item.id,catalogVersion:item.version};
  })});
 }
 const materialLimitReached=line.materials.length>=IE_MATERIAL_ROW_LIMIT;
 const addMaterial=(label:string)=>editable&&<Button type="button" variant="outline" size="xs" disabled={materialLimitReached} title={materialLimitReached?'每款最多 '+IE_MATERIAL_ROW_LIMIT+' 项，请删除未用行后新增':undefined} onClick={onAddMaterial}>{label}</Button>;
 const expander=(id:string,label:string,status:string)=><Button size="xs" variant="ghost" className="ieq-sheet-detail-toggle" type="button" aria-expanded={!!expanded[id]} aria-controls={'ieq-details-'+id} onClick={()=>toggle(id)} title={label+' · '+status+' · 展开详情及基础价格比选'}>{expanded[id]?'−':'+'}<span className={status==='已定价'||status==='不适用'||status==='未包含 · 0'||status==='人工核价'?'':'pending'}>{status} · 详情 / 选价</span><span className="sr-only">{label}详情</span></Button>;
 const remove=(label:string,run:()=>void)=>editable&&<Button type="button" size="xs" variant="ghost" className="ieq-sheet-remove" aria-label={'移除'+label} onClick={run}>移除</Button>;
 return <section className="panel ieq-sheet" aria-label="Excel式工程报价表" onKeyDown={editable?handleIeGridKeyDown:undefined} onPaste={pasteGrid}>
  <header className="ieq-sheet-title"><div><span>IE ENGINEERING COST SHEET</span><h3>{line.model||'待填写厂款'} <small>{line.color||'色号待确认'}</small></h3></div><div className="ieq-sheet-price"><span>{sourceExcel?(dirty?'最终工厂报价 · 未保存':'最终工厂报价'):(dirty?'即时预估出厂价':'IE 出厂价')} / 副</span><strong>¥ {formatIeAmount(cost?.factoryPriceCny,2)} <i>｜</i> $ {formatIeAmount(cost?.factoryPriceUsd,2)}</strong><small>{sourceExcel?offlineConfirmed?'工程主管已确认（线下） · 源表 C73 / D73 结果':'源表 C73 / D73 结果；待 IE 审核和修改':'默认成本 × 1.3；人工价以调整记录为准'}</small></div></header>
  <fieldset disabled={!editable} className="ieq-sheet-meta">
    <Field wrapLabel label="厂款 *"><Input aria-label="厂款" value={line.model} onChange={event=>onPatchLine({model:event.target.value})}/></Field>
    <Field wrapLabel label="客款"><Input value={line.customerModel} onChange={event=>onPatchLine({customerModel:event.target.value})}/></Field>
    <Field wrapLabel label="色号 / 表面要求 *"><Input value={line.color} onChange={event=>onPatchLine({color:event.target.value})}/></Field>
    <Field wrapLabel label="图纸编号 *"><Input value={line.drawingNo} onChange={event=>onPatchLine({drawingNo:event.target.value})}/></Field>
    <Field wrapLabel label="图纸版本 *"><Input value={line.drawingRevision} onChange={event=>onPatchLine({drawingRevision:event.target.value})}/></Field>
    <Field wrapLabel label="数量档（副）*"><div className="ieq-sheet-quantity"><IeCellNumber value={line.quantityMin} label="数量下限" min={1} step="1" onChange={value=>onPatchLine({quantityMin:value})}/><span>至</span><IeCellNumber value={line.quantityMax} label="数量上限" min={1} step="1" onChange={value=>onPatchLine({quantityMax:value})}/></div></Field>
  </fieldset>
  <div className="ieq-sheet-drawing-slot">{documents}</div>
  <fieldset disabled={!editable} className="ieq-sheet-analysis">
    <Field wrapLabel label="结构分析 *"><Textarea aria-label="结构分析" rows={2} value={line.structureNotes} placeholder="材料结构、装配关系与加工难点" onChange={event=>onPatchLine({structureNotes:event.target.value})}/></Field>
    <Field wrapLabel label="报价包含 / 排除范围 *"><Textarea aria-label="报价范围" rows={2} value={line.scopeNotes} placeholder="材料、镜片、包装、工艺及未含项目" onChange={event=>onPatchLine({scopeNotes:event.target.value})}/></Field>
  </fieldset>
  <p className="ieq-sheet-instructions">点击单元格直接填写，Enter / Shift+Enter 上下移动，Tab / Shift+Tab 前后移动。可从 Excel 复制连续基础填写列，粘贴时自动增加需要的行；人工金额请单格修改并填写原因。名称可查询选用或手填；清空人工金额或点击 ↺ 恢复自动。{sourceExcel?'空白单价、用量和系数按原 Excel 公式作为 0 参与生成报价；原始空值继续保留，IE 可补填或修改。':checklist?'材料基价空白表示未包含，按 0 汇总；单耗及系数默认 1，填价即可计入材料。':'0 为明确零费用。'}</p>
  {gridFeedback&&<p className={'ieq-grid-feedback'+(gridFeedback.error?' error':'')} role={gridFeedback.error?'alert':'status'}>{gridFeedback.text}</p>}
  <nav className="ieq-subtable-tabs" aria-label="报价总表及明细子表">{([['main','报价总表'],['plating','电镀明细子表'],['general','其他外发子表'],['process','直接人工子表']] as const).map(([key,label])=><Button type="button" size="sm" variant={subtable===key?'secondary':'ghost'} key={key} aria-pressed={subtable===key} onClick={()=>setSubtable(key)}>{label}</Button>)}</nav>
  <div className="ieq-sheet-scroll"><div className="ieq-sheet-columns">
   <section className="ieq-sheet-block" hidden={subtable!=='main'}><div className="ieq-sheet-block-heading"><h4>一、材料 / 配件</h4><div className="row-actions">
    {editable&&<Button variant="outline" size="xs" disabled={!targets.length||!customerAccountId}
     title="只补有编码、单位且未手填或引用价格的空行" onClick={()=>setLookup({targets})}>批量补齐空价（{targets.length}）</Button>}
    {addMaterial('＋ 添加材料')}</div></div>
    <ExcelTable className="ieq-sheet-table material" data-ieq-grid-kind="material" aria-label="材料报价网格"><colgroup><col className="rowno"/><col className="itemname"/><col/><col/><col/><col/><col/><col className="detailscol"/></colgroup><thead><tr><th>#</th><th>材料名称</th><th>单耗 / 副</th><th>基价（未税）</th><th>系数</th><th>额外损耗<br/>百分点</th><th>金额 / 副</th><th>依据</th></tr></thead><tbody>
    {line.materials.map((row,i)=>{const adjusted=cells.get(ieAdjustmentTargets.material(line.id,row.id)),active=numeric(row.basePrice)!==null||!!adjusted?.applied,ready=[row.basePrice,row.usage,row.coefficient].every(value=>numeric(value)!==null),status=checklist?row.notApplicable||!active?'未包含 · 0':!row.name?'待填名称':adjusted?.applied?'人工核价':'已定价':rowStatus(row,ready),loss=extraLoss(row.lossRate??0.1),needsReason=loss!==0&&!row.lossAdjustmentReason&&(!checklist||active&&!row.notApplicable);
     return <Fragment key={row.id}><tr data-ieq-grid-row={row.id} className={row.notApplicable?'ieq-sheet-na':''}><td>{i+1}</td>
     <td><IeMaterialPicker label={`材料${i+1}名称`} disabled={!editable} value={row.name} reference={row.nameReference} onChange={name=>material(row.id,{name})} onSelect={item=>material(row.id,{name:item.name,nameReference:{catalogId:item.catalogId,catalogVersion:item.version,entryId:item.id,...(item.nameUsage?{nameUsage:item.nameUsage}:{})}})}/><small>{row.materialCode&&row.materialCode+' · '}{row.unit||'单位选填'}{row.specification?' · '+row.specification:''}</small></td>
     <td><IeCellNumber disabled={!editable} value={checklist&&numeric(row.usage)===null?1:row.usage} label={`材料${i+1}单耗`} onChange={value=>material(row.id,{usage:value})}/></td>
     <td><IeCellNumber disabled={!editable} value={row.basePrice} label={`材料${i+1}基价`} onChange={value=>material(row.id,{basePrice:value})}/></td>
     <td><IeCellNumber disabled={!editable} value={checklist&&numeric(row.coefficient)===null?1:row.coefficient} label={`材料${i+1}系数`} onChange={value=>material(row.id,{coefficient:value})}/></td>
     <td className={needsReason?'ieq-sheet-pending':''}><IeCellNumber disabled={!editable} value={loss} label={`材料${i+1}本项额外损耗百分点`} onChange={value=>material(row.id,{lossRate:Math.round((0.1+Number(value)/100)*1e6)/1e6})}/><small>总 {Math.round((row.lossRate??0.1)*1e6)/1e4}%</small></td>
     <td className="calculated">{manualCell(ieAdjustmentTargets.material(line.id,row.id),`材料${i+1}`)}</td>
     <td className="ieq-grid-source"><Input aria-label={`材料${i+1}价格来源`} disabled={!editable} value={row.priceSource} placeholder={checklist?'来源选填':'填写价格来源'} onChange={event=>material(row.id,{priceSource:event.target.value})}/><div className="ieq-grid-source-actions">{editable&&<Button size="xs" type="button" variant="link" className="px-0" aria-label={'材料'+(i+1)+'查价'}
      disabled={!customerAccountId||row.notApplicable} onClick={()=>setLookup({index:i})}>查价</Button>}{expander(row.id,`材料${i+1}`,needsReason?'待补损耗原因':status)}</div></td></tr>
     {expanded[row.id]&&<tr id={'ieq-details-'+row.id} className="ieq-sheet-detail"><td colSpan={8}><fieldset disabled={!editable}><div className="ieq-sheet-detail-grid">
    <Field wrapLabel label="配件编码"><Input aria-label={'材料'+(i+1)+'配件编码'} maxLength={240} value={row.materialCode||''} onChange={event=>material(row.id,{materialCode:event.target.value})}/></Field>
    <IeCatalogComparison disabled={!editable} row={row} category="material" catalog={standardCatalog} referenceCatalog={catalog} onChange={item=>material(row.id,item?{catalogId:item.id,catalogVersion:item.version,materialCode:undefined,name:item.name,specification:item.specification,unit:item.unit,basePrice:item.basePrice,priceSource:item.priceSource}:{catalogId:'',catalogVersion:null})}/>
    <Field wrapLabel label="规格"><Input value={row.specification} onChange={event=>material(row.id,{specification:event.target.value})}/></Field>
    <Field wrapLabel label="采购计价单位（选填）"><Input value={row.unit} placeholder="件 / kg / 米" onChange={event=>material(row.id,{unit:event.target.value})}/></Field>
    <Field wrapLabel label={checklist?'价格来源（选填）':'价格来源 *'}><Input value={row.priceSource} placeholder="供应商、日期、来源单号" onChange={event=>material(row.id,{priceSource:event.target.value})}/></Field>
    <Field wrapLabel label="本项额外损耗原因（增加时必填）"><Input value={row.lossAdjustmentReason||''} onChange={event=>material(row.id,{lossAdjustmentReason:event.target.value})}/></Field>
    <Applicable value={row.notApplicable} onChange={value=>material(row.id,{notApplicable:value})}/>
    <Field wrapLabel label="依据 / 不适用原因 / 备注"><Textarea rows={2} value={row.notes} onChange={event=>material(row.id,{notes:event.target.value})}/></Field>
   </div></fieldset>{remove(`材料${i+1}`,()=>onPatchLine({materials:line.materials.filter(item=>item.id!==row.id)}))}</td></tr>}</Fragment>;
    })}{!line.materials.length&&<tr><td colSpan={8} className="ieq-sheet-empty">{checklist?'没有材料项目，合计为 0；可在下方增加配件。':'添加材料行，或明确登记不适用。'}</td></tr>}</tbody><tfoot>{editable&&<tr><td colSpan={8}>{addMaterial('＋ 在末尾增加材料')}</td></tr>}<tr><th colSpan={6}>材料合计</th><td colSpan={2}>{totalCell('material','材料合计')}</td></tr><tr><th colSpan={6}>材料损耗合计 · 按各项比例</th><td colSpan={2}>{totalCell('materialLoss','材料损耗合计')}</td></tr><tr><th colSpan={6}>材料含损耗合计</th><td colSpan={2}>{totalCell('materialWithLoss','材料含损耗合计')}</td></tr></tfoot></ExcelTable>
    <p className="ieq-sheet-footnote">{checklist&&'材料基价留空按 0；单耗与系数空白按 1。'}{calculation.costs?.formulaVersion==='ie-cost-v2-line-loss'?'此历史版本保留原核价精度；':'材料金额按单耗 × 基价 × 系数逐行保留两位小数；'}正常损耗均为 10%，“额外损耗”仅增加当前材料。A 额外 +15 个百分点，总损耗 25%；未调整的 B 仍为 10%。</p>
   </section>
   {bomDocuments&&<section className="ieq-bom-documents" hidden={subtable!=='main'} aria-label="BOM设计图及附件"><h4>设计图 / PDF / 产品图片</h4>{bomDocuments}</section>}
    {(['plating','general'] as const).map(category=><section className="ieq-sheet-block" key={category} hidden={subtable!==category}><div className="ieq-sheet-block-heading"><h4>{category==='plating'?'电镀 / 表面处理明细子表':'其他外发明细子表'}</h4>{editable&&<Button type="button" variant="outline" size="xs" onClick={()=>onAddOutsource(category)}>＋ 添加费用</Button>}</div>
    <ExcelTable className="ieq-sheet-table outsourcing" data-ieq-grid-kind={category} aria-label={category==='plating'?'电镀报价网格':'其他外发报价网格'}><thead><tr><th>#</th><th>工艺 / 费用名称</th><th>部位</th><th>单价</th><th>每副用量 / 次数</th><th>金额 / 副</th><th>依据</th></tr></thead><tbody>
    {line.outsourcing.filter(row=>row.category===category).map(row=>{const i=line.outsourcing.indexOf(row),status=rowStatus(row,numeric(row.unitPrice)!==null);return <Fragment key={row.id}><tr data-ieq-grid-row={row.id} className={row.notApplicable?'ieq-sheet-na':''}><td>{i+1}</td>
     <td><Input disabled={!editable} aria-label={`外发费用${i+1}名称`} value={row.name} onChange={event=>outsource(row.id,{name:event.target.value})}/></td>
     <td><Input aria-label={`外发费用${i+1}部位`} disabled={!editable} value={row.part||''} onChange={event=>outsource(row.id,{part:event.target.value})}/></td>
     <td><IeCellNumber disabled={!editable} value={row.unitPrice} label={`外发费用${i+1}`} onChange={value=>outsource(row.id,{unitPrice:value})}/></td>
     <td><IeCellNumber disabled={!editable} value={row.usage===undefined?1:row.usage} label={`外发费用${i+1}每副用量`} onChange={value=>outsource(row.id,{usage:value})}/></td>
     <td>{manualCell(ieAdjustmentTargets.outsourcing(line.id,row.id),`外发费用${i+1}`)}</td>
     <td className="ieq-grid-source"><Input aria-label={`外发费用${i+1}价格来源`} disabled={!editable} value={row.priceSource} placeholder="填写价格来源" onChange={event=>outsource(row.id,{priceSource:event.target.value})}/>{expander(row.id,`外发费用${i+1}`,status)}</td></tr>
     {expanded[row.id]&&<tr id={'ieq-details-'+row.id} className="ieq-sheet-detail"><td colSpan={7}><fieldset disabled={!editable}><div className="ieq-sheet-detail-grid">
    <IeCatalogComparison disabled={!editable} row={row} category={category} catalog={catalog} onChange={item=>outsource(row.id,item?{catalogId:item.id,catalogVersion:item.version,name:item.name,unitPrice:item.basePrice,priceSource:item.priceSource}:{catalogId:'',catalogVersion:null})}/>
    <Field wrapLabel label="费用类别"><select value={row.category} onChange={event=>outsource(row.id,{category:event.target.value as Outsource['category']})}><option value="plating">电镀 / 表面处理</option><option value="general">其他外发</option></select></Field>
    <Field wrapLabel label="价格来源 *"><Input value={row.priceSource} onChange={event=>outsource(row.id,{priceSource:event.target.value})}/></Field>
    <Applicable value={row.notApplicable} onChange={value=>outsource(row.id,{notApplicable:value})}/>
    <Field wrapLabel label="供应商 / 不适用原因 / 备注"><Textarea rows={2} value={row.notes} onChange={event=>outsource(row.id,{notes:event.target.value})}/></Field>
   </div></fieldset>{remove(`外发费用${i+1}`,()=>onPatchLine({outsourcing:line.outsourcing.filter(item=>item.id!==row.id)}))}</td></tr>}</Fragment>;
    })}{!line.outsourcing.some(row=>row.category===category)&&<tr><td colSpan={7} className="ieq-sheet-empty">添加费用行；无此费用也须登记不适用。</td></tr>}</tbody><tfoot><tr><th colSpan={5}>{category==='plating'?'电镀':'其他外发'}合计 · 计入报价总表</th><td colSpan={2}>{totalCell(category==='plating'?'plating':'outsourcing')}</td></tr></tfoot></ExcelTable></section>)}
   <div className="ieq-sheet-outside-total" hidden={subtable!=='main'}><span>电镀 + 其他外发总计 · 明细来自独立子表</span>{totalCell('outsourcingTotal','电镀及其他外发合计')}</div>
   <section className="ieq-sheet-block" hidden={subtable!=='process'}><div className="ieq-sheet-block-heading"><h4>直接人工 / 加工工艺明细子表</h4>{editable&&<Button type="button" variant="outline" size="xs" onClick={onAddProcess}>＋ 添加工序</Button>}</div>
    {processTools&&<details className="ieq-sheet-presets"><summary>工艺预设 · 应用 / 保存</summary>{processTools}</details>}
    <ExcelTable className="ieq-sheet-table process" data-ieq-grid-kind="process" aria-label="工艺报价网格"><colgroup><col className="rowno"/><col className="itemname"/><col/><col/><col/><col/><col/><col className="detailscol"/></colgroup><thead><tr><th>顺序</th><th>主 / 子工序</th><th>标准秒<br/><small>选填</small></th><th>基价</th><th>难度</th><th>每副用量 / 次数</th><th>金额 / 副</th><th>依据</th></tr></thead><tbody>
    {line.processes.map((row,i)=>{const parent=line.processes.find(item=>item.id===row.parentId),status=rowStatus(row,numeric(row.basePrice)!==null&&numeric(row.difficulty)!==null);return <Fragment key={row.id}><tr data-ieq-grid-row={row.id} className={row.notApplicable?'ieq-sheet-na':''}><td><IeCellNumber disabled={!editable} value={row.sequence} label={`工序${i+1}顺序`} min={1} step="1" onChange={value=>process(row.id,{sequence:Number(value)})}/></td>
     <td><Input disabled={!editable} aria-label={`工序${i+1}名称`} value={row.name} onChange={event=>process(row.id,{name:event.target.value})}/>{parent&&<small>↳ {parent.name||'上级未命名'}</small>}</td>
     <td><IeCellNumber disabled={!editable} value={row.standardSeconds} label={`工序${i+1}标准秒数`} onChange={value=>process(row.id,{standardSeconds:value})}/></td>
     <td><IeCellNumber disabled={!editable} value={row.basePrice} label={`工序${i+1}基价`} onChange={value=>process(row.id,{basePrice:value})}/></td>
     <td><IeCellNumber disabled={!editable} value={row.difficulty} label={`工序${i+1}难度系数`} onChange={value=>process(row.id,{difficulty:value})}/></td>
     <td><IeCellNumber disabled={!editable} value={row.usage===undefined?1:row.usage} label={`工序${i+1}每副用量`} onChange={value=>process(row.id,{usage:value})}/></td>
     <td className="calculated">{manualCell(ieAdjustmentTargets.process(line.id,row.id),`工序${i+1}`)}</td>
     <td className="ieq-grid-source"><Input aria-label={`工序${i+1}价格来源`} disabled={!editable} value={row.priceSource} placeholder="填写价格来源" onChange={event=>process(row.id,{priceSource:event.target.value})}/>{expander(row.id,`工序${i+1}`,status)}</td></tr>
     {expanded[row.id]&&<tr id={'ieq-details-'+row.id} className="ieq-sheet-detail"><td colSpan={8}><fieldset disabled={!editable}><div className="ieq-sheet-detail-grid">
    <IeCatalogComparison disabled={!editable} row={row} category="process" catalog={catalog} onChange={item=>process(row.id,item?{catalogId:item.id,catalogVersion:item.version,name:item.name,basePrice:item.basePrice,standardSeconds:item.standardSeconds,priceSource:item.priceSource}:{catalogId:'',catalogVersion:null})}/>
    <Field wrapLabel label="所属主工序"><select value={row.parentId} onChange={event=>process(row.id,{parentId:event.target.value})}><option value="">主工序 / 独立工序</option>{line.processes.filter(item=>item.id!==row.id&&!item.parentId).map(item=><option key={item.id} value={item.id}>{item.sequence}. {item.name||'未命名'}</option>)}</select></Field>
    <Field wrapLabel label="价格来源 *"><Input value={row.priceSource} onChange={event=>process(row.id,{priceSource:event.target.value})}/></Field>
    <Applicable value={row.notApplicable} onChange={value=>process(row.id,{notApplicable:value})}/>
    <Field wrapLabel label="工艺 / 不适用原因 / 计价备注"><Textarea rows={2} value={row.notes} onChange={event=>process(row.id,{notes:event.target.value})}/></Field>
   </div></fieldset>{remove(`工序${i+1}`,()=>onPatchLine({processes:line.processes.filter(item=>item.id!==row.id).map(item=>item.parentId===row.id?{...item,parentId:''}:item)}))}</td></tr>}</Fragment>;
    })}{!line.processes.length&&<tr><td colSpan={8} className="ieq-sheet-empty">添加工序或应用已核对预设。</td></tr>}</tbody><tfoot><tr><th colSpan={6}>直接人工合计 · 基价 × 难度 × 每副用量</th><td colSpan={2}>{totalCell('process','直接人工合计')}</td></tr></tfoot></ExcelTable><p className="ieq-sheet-footnote">标准工时为秒数，选填用于工艺分析，不乘入工序价格；每副用量默认 1，子表合计自动进入报价总表。</p></section>
   <section className="ieq-sheet-block" hidden={subtable!=='main'}><div className="ieq-sheet-block-heading"><h4>间接费用 · 每项可调整</h4></div>
    <ExcelTable className="ieq-sheet-table indirect" aria-label="间接费用明细"><tbody>
    {ieIndirectCosts.map(([key,label,value])=><tr key={key}><th>{label}</th><td>默认 {formatIeAmount(value,2)} · CNY / 副</td>
     <td className="calculated">{totalCell(key,label)}</td></tr>)}</tbody><tfoot><tr><th colSpan={2}>间接费用合计</th><td>{totalCell('indirect','间接费用合计')}</td></tr><tr><th colSpan={2}>直接人工 + 间接费</th><td>{totalCell('laborTotal','直接人工及间接费合计')}</td></tr></tfoot></ExcelTable></section>

  </div></div>
  <section className="ieq-sheet-totals" aria-label="当前款核价汇总" hidden={subtable!=='main'}><div className="ieq-sheet-block-heading"><h4>{sourceExcel?offlineConfirmed?'四、生产成本与最终工厂报价（主管已确认）':'四、生产成本与最终工厂报价（待 IE 审核）':'四、生产成本与 IE 出厂价'}</h4><span>{dirty?'即时预估 · 尚未保存':'已保存版本'}</span></div><div className="ieq-sheet-total-grid">{([['材料','material'],['材料损耗','materialLoss'],['加工','process'],['电镀','plating'],['其他外发','outsourcing'],['间接费','indirect']] as const).map(([label,key])=><div key={key}><span>{label}</span>{totalCell(key,label)}</div>)}<div className="production"><span>生产成本 · CNY / 副</span>{totalCell('productionCost','生产成本 CNY')}</div><div className="production"><span>生产成本 · USD / 副</span>{totalCell('productionCostUsd','生产成本 USD')}</div>{sourceExcel&&<div><span>成本加价后人民币 · I66 中间值</span><strong>{formatIeAmount(cost?.sourceMarkupPriceCny,6)}</strong></div>}<div className="factory"><span>{sourceExcel?'最终工厂报价 · CNY / 副（D73）':'IE 出厂价 · CNY / 副'}</span>{totalCell('factoryPriceCny','IE 出厂价 CNY')}</div><div className="factory"><span>{sourceExcel?'最终工厂报价 · USD / 副（C73）':'IE 出厂价 · USD / 副'}</span>{totalCell('factoryPriceUsd','IE 出厂价 USD')}</div></div><p className="ieq-sheet-footnote">{sourceExcel?'间接费用、材料、工序及外发金额均可由 IE 修改。源表 I66 为成本加价后的人民币中间值，C73 按报价汇率换美元，D73 再按回算汇率换人民币；统一汇率同时应用于成本美元、美元报价和人民币回算，历史版本仍保留原路径参数；币种人工调整按各自金额和原因保留。':'间接费默认 13.70，可逐项或合计调整。改小计不回写各明细；材料损耗按逐项金额及比例计算。人民币与美元人工价分别保留；若手调美元生产成本，美元出厂价默认按该成本 × 1.3。业务最终客价另行制定。'}</p>{dirty&&<p className="ieq-sheet-estimate-note">即时预估与服务器共用计算规则；保存后以服务器核价及校验结果为准。上次保存出厂价：¥ {formatIeAmount(saved?.factoryPriceCny,2)} / $ {formatIeAmount(saved?.factoryPriceUsd,2)}。</p>}<div className="ieq-sheet-separate-charge"><span>整单模具等一次性费用 · 单独列收，不摊入以上单价{!calculation.tooling.some(item=>item.chargeMode==='charge')&&<small className="ieq-tooling-register-hint">如需调整总额，请先在“模具单独收费”登记本单收费项目。</small>}</span>{manualCell(ieAdjustmentTargets.tooling,'整单单独收费合计',editable&&calculation.tooling.some(item=>item.chargeMode==='charge'))}</div></section>
  <footer className="ieq-sheet-footer"><span>不同款色、图纸版本与数量档分别核价；共用模具按稳定登记 ID 只列费一次。</span>{editable&&onRemoveLine&&<Button type="button" size="sm" variant="ghost" onClick={onRemoveLine}>移除此款色 / 数量档</Button>}</footer>
  {lookup&&active&&editable&&customerAccountId&&<Suspense fallback={<p role="status">正在读取供应商价格…</p>}>
   <PricePicker customerAccountId={customerAccountId} quantity={numeric(line.quantityMin)} selection={lookup}
    lines={line.materials.map(r=>({code:r.materialCode||'',name:r.name,specification:r.specification,unit:r.unit,
     usage:r.notApplicable?0:numeric(r.usage)??(checklist?1:null)}))}
    onChoose={adopt} onClose={()=>setLookup(null)}/>
  </Suspense>}
 </section>;
}
