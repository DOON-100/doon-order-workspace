'use client';
import {deskNumber} from '@/lib/ie-desk-format';

import {useEffect,useMemo,useRef,useState} from 'react';
import {Download,FileText,Layers,NotebookText} from 'lucide-react';
import {ieCostMultiply,ieCostSum} from '@/lib/ie-quote-calculation';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {DeskNext,DeskPlating,DeskProcess,DeskQuantity,fixedWithRack,yuan} from './ie-desk-fees';
import {DeskArtwork,DeskPricing} from './ie-desk-overview';
import type {DeskEditorProps} from './ie-desk-types';
import {formatIeAmount} from './ie-manual-cost-cell';
import {pageSize,show,SourceNumber,useSourcePage} from './ie-quote-source-shared';
import DeskProduction from './ie-desk-production';
import DeskRfq from './ie-desk-rfq';
import {appliedRfqQuotes,rfqCanAsk,rfqVendorLabel} from '@/lib/ie-source-rfq';
import {MaterialUnits,suggestedUnits} from './ie-source-materials';
import {PriceField} from './ie-source-trial-fields';
import {Field,Input} from './ui';
import {DeskProfile} from './ie-desk-profile';
import {DeskFiles} from './ie-desk-files';
import {DeskMaterialEditor,useDeskCatalog} from './ie-desk-material-editor';
import {InquiryLists} from './ie-desk-process-settings';
import DeskPurchase from './ie-desk-purchase';
import {deskLinePrice,editableBom,excludedFor} from '@/lib/ie-desk-materials';
import {bomKey,destination} from '@/lib/ie-production-bom';
import {certainUnit} from '@/lib/ie-desk-catalog';
import {DeskSalesBatch} from './ie-desk-handoff';
import './styles/ie-desk-pages.css';

const percent=(value:number|null|undefined)=>value==null?'—':formatIeAmount(value,2)+'%';
const rounded=(value:number|null|undefined)=>value==null?null:Number(value.toFixed(6));

function Drawings(props:DeskEditorProps){
 const catalogState=useDeskCatalog();
 const {detail:{source:s,candidates},artwork}=props;
 return <div className="stack desk-page">
  <DeskMaterialEditor {...props} scope="art" catalogState={catalogState}/>
  <DeskProfile {...props}/>
  <div className="desk-cols three">
   {['客户设计图','度昂 CAD','客户彩图'].map((name,i)=><section key={name} className="card sp desk-doc">
    <h3>{name}</h3>
    <div className="hint">{i===1&&s.drawingNo?s.drawingNo:i===2&&artwork?'IE 表内参考图':'暂未关联'}</div>
    {i===2&&artwork&&<DeskArtwork key={s.id} {...props}/>}
    <DeskFiles detail={props.detail} area={i===0?'art':i===1?'cad':'color'}/>
   </section>)}
  </div>

  <details className="card desk-fold">
   <summary><NotebookText size={18}/><b>原表与同款记录</b><span className="hint">{candidates.length} 条同款候选</span></summary>
   <div className="sp stack">
    <p>{s.filename} · {s.sheet} · 第 {s.sheetIndex} 页签</p>
    {s.sourceFilename&&s.sourceFilename!==s.filename&&<p>内嵌文件名　{s.sourceFilename}</p>}
    <small className="muted">SHA-256　{s.sha256}</small>
    {candidates.map(c=><p key={c.id+'-'+c.lineId}>{c.quoteNo} · {c.model} · {show(c.color)} · 图号 {show(c.drawingNo)} · 版本 {show(c.drawingVersion)}</p>)}
   </div>
  </details>
 </div>;
}

function useMaterials({input,detail,trial}:DeskEditorProps){
 const {materials}=detail.source;
 const units=useMemo(()=>new Map(input.units.map(item=>[item.id,item])),[input.units]);
 const rows=useMemo(()=>{
  const quotes=appliedRfqQuotes(input);
  const bom=editableBom(detail.source,input,detail.bomRouting);
  const changes=new Map(input.materialEdits.map(item=>[item.id,item]));
  return materials.map((m,index)=>{
   const edit=changes.get(m.id),unit=units.get(m.id)?.unit??(m.unitStatus==='confirmed'?m.unit:'');
   const {usage,coefficient,basePrice:manual}={...m,...edit};
   const {price,vendor}=deskLinePrice(input,m,manual);
   const quote=vendor?undefined:quotes.get(m.id),basePrice=quote?.net??price;
   const {abbr,note,tool}=bom.rows[index];
   return {index,id:m.id,name:m.name,code:edit?.offer?.code||m.materialCode||'',spec:m.specification,unit,usage,basePrice,
    coefficient,amount:trial?.materialAmounts[index]??null,abbr,note,route:bom.routes[index],tool:quote?quote.item.tool:tool,
    source:quote?rfqVendorLabel(quote.sheet):vendor||(edit?.offer?.priceSource??(edit?.basePrice!==undefined?'人工调整':m.basePrice!=null?'IE 原价':'')),
    required:usage!=null&&usage>0&&input.quantity!=null&&input.quantity>0?ieCostMultiply([usage,input.quantity]):null};
  });
 },[materials,units,input,trial,detail]);
 return {units,rows};
}

type MaterialRow=ReturnType<typeof useMaterials>['rows'][number];
const available=(r:MaterialRow)=>!!r.name.trim()&&!!r.unit&&r.usage!=null&&r.usage>0;

function ExportMaterials({rows,source:s,disabled=false}:{rows:MaterialRow[];source:DeskEditorProps['detail']['source'];disabled?:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
 async function download(){
  const team=getBusinessTeamScope();
  setBusy(true);setError(false);
  try{
   const xlsx=await import('xlsx');
   if(!mounted.current||getBusinessTeamScope()!==team)return;
   const name='报价 BOM';
   const common=['物料名称','物料编码','规格','单位','用量 / 副'];
   const table=[
    ['客户','款号','色号',...common,'未税单价','系数','金额 / 副','价格依据','简称','模具费','领料去向','供应方式','投产计划','部位','备注'],
    ...rows.map(r=>[s.customerCode,s.model,s.color,r.name,r.code,r.spec,r.unit,r.usage,r.basePrice,r.coefficient,r.amount,r.source,r.abbr,r.tool,destination(r.route.slot),r.route.supply,r.route.launch,r.route.pos,r.note])
   ];
   const sheet=xlsx.utils.aoa_to_sheet(table),book=xlsx.utils.book_new();
   sheet['!cols']=table[0].map((_,i)=>({wch:i===0||i===2||i===8?26:16}));
   xlsx.utils.book_append_sheet(book,sheet,name);xlsx.writeFile(book,name+'.xlsx');
  }catch{if(mounted.current)setError(true);}
  finally{if(mounted.current)setBusy(false);}
 }
 return <>
  <button type="button" className="small" disabled={busy||disabled||!rows.length} onClick={download}>
   <Download size={16}/>{busy?'正在导出…':'下载报价 BOM'}
  </button>
  {error&&<span role="alert">导出失败，请重试。</span>}
 </>;
}

type ListMode='buy'|'inquiry';
const firstColumns=['物料名称','物料编码','规格','单位','用量 / 副'];
function PartsList({rows,mode,selected,toggle}:{rows:MaterialRow[];mode:ListMode;selected?:Set<string>;toggle?:(id:string)=>void}){
 const inquiry=mode==='inquiry';
 const headers=[...firstColumns,...(inquiry?['未税单价','来源']:['净需求量','未税单价','来源'])];
 const values=(r:MaterialRow)=>[r.name,r.code,r.spec,r.unit||'待确认',r.usage,...(inquiry?[]:[r.required]),r.basePrice,r.source];
 const model=useSortedExcelColumnFilters(rows,row=>[...(inquiry?[null]:[]),...values(row)]);
 const {visible,pager}=useSourcePage(model,mode);
 return <>
  <div className="ieq-source-scroll">
   <ExcelTable filterModel={model} aria-label={inquiry?'配件询价清单':'采购 BOM 用量'}>
    <thead><tr>{inquiry&&<th data-excel-no-filter>询价</th>}{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{visible.map(r=><tr key={r.id}>
     {inquiry&&<td><input aria-label={'询价第 '+(r.index+1)+' 行'} type="checkbox" checked={!!selected?.has(r.id)} onChange={()=>toggle?.(r.id)}/></td>}
     {values(r).map((value,i)=><td key={headers[i]}>{i===(inquiry?5:6)&&typeof value==='number'?deskNumber(value,4):show(value)}</td>)}
    </tr>)}
    {!visible.length&&<tr data-excel-ui><td colSpan={headers.length+(inquiry?1:0)}>暂无符合条件的材料</td></tr>}</tbody>
   </ExcelTable>
  </div>
  {model.rows.length>pageSize&&pager}
 </>;
}

function Inquiry(props:DeskEditorProps){
 const catalogState=useDeskCatalog();
 const [lists,setLists]=useState(false);
 const materials=useMaterials(props);
 const {detail:{inquiryExcluded},go}=props;
 const excluded=new Set(excludedFor(props.input,inquiryExcluded));
 const eligible=(row:{name:string;id:string})=>!excluded.has(row.id)&&rfqCanAsk(row);
 const rows=materials.rows.filter(eligible);
 const suggested=suggestedUnits(props.detail.source.materials.filter(eligible),materials.units);
 const fromBook=useMemo(()=>{
  const standards=catalogState.value?.catalog.standards??[];
  const byName=new Map(standards.map(item=>[bomKey(item.name),item]));
  return props.detail.source.materials.flatMap(m=>{
   if(!eligible(m)||m.unitStatus==='confirmed'||m.unitStatus==='conflict'||materials.units.has(m.id))return [];
   const rule=byName.get(bomKey(m.name)),unit=certainUnit(rule?.unit??'');
   if(!unit||rule?.code&&m.materialCode&&bomKey(rule.code)!==bomKey(m.materialCode))return [];
   if(m.candidateUnit&&m.candidateUnit!==unit||m.alternateUnit&&m.alternateUnit!==unit)return [];
   return [{id:m.id,unit,reason:'按配件清单确认单位'}];
  });
 },[catalogState.value,props.detail.source.materials,materials.units,props.input,props.detail.inquiryExcluded]);
 const confirmUnits=(items:typeof suggested)=>{
  props.patch({units:[...props.input.units,...items]});
  const suggestedIds=new Set(items.map(row=>row.id));
  setSelected(current=>new Set([...current,...rows.filter(r=>suggestedIds.has(r.id)&&r.usage!=null&&r.usage>0).map(r=>r.id)]));
 };
 const [selected,setSelected]=useState(()=>new Set(rows.filter(available).map(row=>row.id)));
 const picked=rows.filter(r=>selected.has(r.id)),missing=picked.filter(r=>!available(r));
 const toggle=(id:string)=>setSelected(current=>{
  const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next;
 });
 const all=rows.length>0&&picked.length===rows.length;
 return <div className="stack desk-page">
  <DeskMaterialEditor {...props} scope="inquiry" catalogState={catalogState}/>
  {lists&&<InquiryLists editor={props} catalogState={catalogState} close={()=>setLists(false)}/>}
  <DeskRfq {...props} openLists={()=>setLists(true)} selected={picked.map(row=>row.id)}>
  <section className="card">
   <div className="sp wrap">
    <div className="row tight"><h2>配件询价清单</h2><span className="tag">{rows.length} 项</span></div>
    <div className="btnrow">
     {!!fromBook.length&&<button type="button" className="small soft" onClick={()=>confirmUnits(fromBook)} disabled={!!props.editing}>
      从配件清单补单位（{fromBook.length}）</button>}
     {!!suggested.length&&<button type="button" className="small soft" onClick={()=>confirmUnits(suggested)} disabled={!!props.editing}>
      确认建议单位（{suggested.length}）</button>}
     <button type="button" className="small soft" onClick={()=>go('mat')}>核对单位与用量</button>
    </div>
   </div>
   <div className="desk-tip wrap">
    <span>勾选本次询价的外购配件。导出不含内部单价和备注，单位有冲突或缺失的行需先核对。</span>
    <button type="button" className="link small" disabled={!rows.length}
     onClick={()=>setSelected(new Set(all?[]:rows.map(r=>r.id)))}>{all?'取消全选':'全部选择'}</button>
   </div>
   {!!missing.length&&<p className="desk-note warning" role="status">有 {missing.length} 项缺少单位或用量，请核对或取消勾选。</p>}
   <PartsList mode="inquiry" rows={rows} selected={selected} toggle={toggle}/>
   <div className="desk-foot"><button type="button" className="link small" onClick={()=>go('mat')}>查看 IE 材料明细</button></div>
  </section>
  </DeskRfq>
  <DeskFiles detail={props.detail} area="inquiry"/>
  <DeskNext {...props} next="mat"/>
 </div>;
}

const bomViews={quote:'报价 BOM',buy:'采购 BOM',make:'生产 BOM'} as const;
function Materials(props:DeskEditorProps){
 const catalogState=useDeskCatalog();
 const {rows,units}=useMaterials(props);
 const {detail:{source:s,initial},trial,input,patch,go,edit,editing,openCatalog}=props;
 const [view,setView]=useState<keyof typeof bomViews>('quote');
 const switchBom=(next:keyof typeof bomViews)=>{
  if(next===view||props.saving||editing)return;
  if(props.auxDirty&&!window.confirm('离开将放弃生产 BOM 未保存的修改，继续吗？'))return;
  props.setAuxDirty(false);setView(next);
 };
 const {fees}=input,amounts=trial?.amounts;
 const mat=amounts?.material!=null&&amounts.loss!=null?ieCostSum([amounts.material,amounts.loss]):null;
 const pending=rows.filter(r=>!r.unit);
 const raw=rows.filter(r=>r.route.slot&&!['pack','semi'].includes(r.route.slot));
 const stages=[
  ['一级原料',raw.length],['二级半成品',new Set(raw.map(r=>r.route.slot)).size+rows.filter(r=>r.route.slot==='semi').length],
  ['二级直发',rows.filter(r=>r.route.slot==='pack').length],['三级成品',1]
 ];
 const toolMode=input.toolMode??s.tooling?.mode??'off';
 return <div className="stack desk-page">
  <div className="card wrap desk-bom-nav">
   <div className="btnrow">{(Object.keys(bomViews) as (keyof typeof bomViews)[]).map(id=>
    <button type="button" key={id} aria-pressed={view===id} disabled={!!editing&&view!==id}
     onClick={()=>switchBom(id)}>{bomViews[id]}</button>)}</div>
   {view==='quote'&&<ExportMaterials rows={rows} source={s} disabled={!trial||!!editing}/>}
  </div>
  {view==='make'?<DeskProduction {...props} onBack={()=>switchBom('quote')}/>:view==='buy'?<DeskPurchase {...props}/>:<>
   <DeskMaterialEditor {...props} scope="mat" catalogState={catalogState}/>
   <div className="desk-hierarchy">{stages.map(([label,value])=><div key={label} className="between"><span>{label}</span><b>{value}</b></div>)}</div>
   <section className="card sp stack">
    <div className="wrap"><h2>材料计价来源</h2>
     <div className="btnrow">
      <button type="button" className="soft" onClick={()=>document.getElementById('desk-material-lines')?.scrollIntoView({block:'start'})}>IE 核价明细</button>
      <button type="button" onClick={openCatalog}>多供应商取价</button>
     </div>
    </div>
    <div className="desk-cols">
     <div><small>未税材料小计</small><h2>{yuan(amounts?.material)}</h2></div>
     <SourceNumber showLabel label="材料损耗率 %" original={initial.input.fees.lossPercent} value={fees.lossPercent}
      onChange={lossPercent=>patch({fees:{...fees,lossPercent}})}/>
     <div><small>材料损耗</small><h2>{yuan(amounts?.loss)}</h2></div>
     <div><small>材料成本 / 副</small><h2 className="green">{yuan(mat)}</h2></div>
    </div>
    <div className="wrap">
     <p className="muted">{input.bom?.mode==='pair'?'按双供应商表的选择和各自税率计价。':input.bom?.mode==='library'?'从价格库取价，可批量补齐空价。':'按款回价取同规格最高未税价。采用回价后按用量计费，不再乘原材料系数。'}</p>
     <button type="button" className="small soft" onClick={()=>go('inquiry')}><Layers size={16}/>按款询价</button>
    </div>
   </section>
   {!!s.unpricedCount&&<p className="desk-note warning">原表另有 {s.unpricedCount} 行未定价参考材料，未计入本轮金额。</p>}
   <section className="card desk-materials" id="desk-material-lines">
    <div className="sp wrap"><div className="row tight"><h2>IE 材料明细</h2><span className="tag">{rows.length} 项</span></div>
     <span className="hint">待确认单位 {pending.length} 行</span></div>
    <MaterialUnits customerAccountId={s.customerAccountId} quantity={input.quantity} materials={s.materials} changes={units} rfq={input.rfq}
     amounts={trial?.materialAmounts} editing={editing} edit={edit} onChange={units=>patch({units})}
     edits={input.materialEdits} onEdits={materialEdits=>patch({materialEdits})}/>
    <div className="desk-foot wrap"><button type="button" className="link small" onClick={openCatalog}>配件报价库</button>
     <div>明细合计　<b>{yuan(amounts?.material)}</b></div></div>
   </section>
   <DeskFiles detail={props.detail} area="mat"/>
   <section className="card sp wrap">
    <div><h2>模具费处理方式</h2><p className="hint sm">明细取自配件及回价，手填整单金额优先。{toolMode==='share'?'每副分摊 '+yuan(trial?.sale.toolingShareCny):toolMode==='separate'?'对客单列一次，按原金额换汇。':'不计入本次报价。'}</p></div>
    <select aria-label="模具费处理方式" value={toolMode} onChange={e=>patch({toolMode:e.target.value as typeof toolMode})}>
     <option value="off">不计入</option><option value="share">分摊至每副</option><option value="separate">对客单列</option>
    </select>
    {toolMode!=='off'&&<><SourceNumber showLabel label={toolMode==='separate'?'单列模具费（元）':'分摊模具费（元）'}
     value={input.toolingCny} original={initial.input.toolingCny} onChange={toolingCny=>patch({toolingCny})}/>
     <button type="button" onClick={()=>patch({toolingCny:null})}>按明细汇总</button><b>本单 {yuan(trial?.sale.toolTotalCny??input.toolingCny)}</b></>}
   </section>
  </>}
  <DeskNext {...props} next="plate"/>
 </div>;
}

function Sales(props:DeskEditorProps){
 const {detail:{source:s,initial},trial,input,patch,go,factory,preview,currency}=props;
 const {sale,amounts}=trial??{},cost=amounts?.cost,history=s.historyPrice;
 const usd=currency==='USD',price=input.priceOverride,markup=input.pricingBasis==='markup';
 const delta=cost==null||s.original.cost==null?null:cost-s.original.cost;
 const change=(priceOverride:typeof price)=>patch({priceOverride});
 const money=(value:number|null|undefined)=>value==null?'—':(usd?'$':'¥')+formatIeAmount(value,2);
 const below=sale?.grossMarginPercent!=null&&sale.targetMarginPercent!=null&&sale.grossMarginPercent<sale.targetMarginPercent-1e-8;
 return <div className="desk-page stack">
  <DeskSalesBatch {...props} key={currency}/>
  <div className="desk-overview">
  <div className="stack">
   <section className="card sp stack">
    <div className="wrap"><h2>工程核价</h2><span className="tag">{s.basisOnly?'仅供参考':props.dirty?'待保存':props.detail.draft?'草稿 V'+props.detail.draft.version:'试算'}</span></div>
    {trial?.issues.length?<p className="desk-note warning">{trial.issues.join(' · ')}</p>:null}
    {trial?.amounts.plating===null&&<div><button type="button" className="soft" onClick={()=>go('plate')}>前往电镀核价</button></div>}
    <div className="desk-cols three">
     <div><small>当前成本 / 副</small><h2>{yuan(cost)}</h2></div>
     <div><small>IE 原成本 / 副</small><h2>{yuan(s.original.cost)}</h2></div>
     <div><small>成本变化 / 副</small><h2>{yuan(delta)}</h2></div>
    </div>
    <div className="hint">材料 {yuan(amounts?.material)}　损耗 {yuan(amounts?.loss)}　电镀 {yuan(amounts?.plating)}　人工 {yuan(input.fees.labor)}　外发 {yuan(input.fees.outsourcing)}　固定 {yuan(fixedWithRack(input))}{input.includeRack?'（含挂具 '+yuan(input.fees.rack)+'）':input.includeRack===null?'（挂具待确认）':''}</div>
    <div className="desk-note">IE 原价 {yuan(s.original.cny)} / 副　{formatIeAmount(s.original.usd,2)} USD / 副。当前按{markup?'成本加价率':'目标毛利率'}核算未税出厂价。</div>
    <div className="btnrow">
     <button type="button" className="soft" onClick={factory}><Download size={16}/>工厂出厂报价单</button>
     <button type="button" onClick={()=>go('mat')}>查看 IE 材料明细</button>
    </div>
   </section>
   <section className="card sp stack">
    <div className="wrap"><h2>业务定价</h2>
     <button type="button" className="small" disabled={!price} onClick={()=>change(null)}>恢复建议价</button>
    </div>
    {history&&<div className="desk-note wrap">
     <span>历史人工单价　{history.unitPrice} {history.currency} / 副</span>
     <button type="button" className="small soft" onClick={()=>{props.setCurrency(history.currency);change({...history,stage:'final'});}}>采用历史单价</button>
    </div>}
    <div className="desk-cols two">
     <SourceNumber showLabel label="成本加价率（%）" original={rounded(initial.trial.sale.targetMarkupPercent)}
      value={markup?input.markupPercent:rounded(sale?.targetMarkupPercent)}
      onRestore={()=>patch({pricingBasis:initial.input.pricingBasis,marginPercent:initial.input.marginPercent,markupPercent:initial.input.markupPercent,priceOverride:null})}
      onChange={markupPercent=>patch({pricingBasis:'markup',markupPercent,priceOverride:null})}/>
     <SourceNumber showLabel label="折扣优惠（%）" value={input.discountPercent} original={initial.input.discountPercent} onChange={discountPercent=>patch({discountPercent})}/>
     <PriceField desk label="折前单价（元）" currency="CNY" price={price} calculated={sale?.unitCny} onChange={change}/>
     <PriceField desk label="折前单价（美元）" currency="USD" price={price} calculated={sale?.unitUsd} onChange={change}/>
     <PriceField desk label="最终对客单价 · CNY" currency="CNY" stage="final" price={price} calculated={amounts?.cny} onChange={change}/>
     <PriceField desk label="最终对客单价 · USD" currency="USD" stage="final" price={price} calculated={amounts?.usd} onChange={change}/>
     {(['title','customerModel','sales','reference','terms'] as const).map((field,i)=>{
      const v=input.business??{title:s.customerName,customerModel:s.model,sales:'',reference:'',terms:'',currency};
      const label=['客户抬头','对客款号 / 色号','业务员','询价单号','报价条款'][i];
      return <Field label={label} key={field}><Input aria-label={label} value={v[field]} onChange={e=>patch({business:{...v,[field]:e.target.value,currency}})}/></Field>;
     })}
    </div>
    <div className="desk-cols three" aria-live="polite">
     <div><small>实际产品毛利率</small><h2 className={below?'desk-below':'green'}>{percent(sale?.grossMarginPercent)}</h2></div>
     <div><small>单列模具费</small><h2>{money(usd?sale?.toolingUsd:sale?.toolingCny)}</h2></div>
     <div><small>{s.basisOnly?'基准量金额':'对客总额'} · {currency}</small><h2>{money(usd?sale?.totalUsd:sale?.totalCny)}</h2></div>
    </div>
    <p className="hint">{price?.stage==='final'?'已锁定最终对客单价。调整折扣只反推折前单价。':'留空使用建议价。'}单列模具费不参与产品毛利率计算。</p>
    <div className="btnrow"><button type="button" className="primary" onClick={preview}><FileText size={16}/>预览客户报价单</button></div>
   </section>
  </div>
  <DeskPricing {...props}/>
  </div>
 </div>;
}

export default function DeskPages(props:DeskEditorProps){
 switch(props.tab){
  case 'art':return <Drawings {...props}/>;
  case 'inquiry':return <Inquiry key={props.input.id} {...props}/>;
  case 'mat':return <Materials key={props.input.id} {...props}/>;
  case 'plate':return <DeskPlating key={props.input.id} {...props}/>;
  case 'labor':case 'out':case 'fix':return <DeskProcess {...props}/>;
  case 'sales':return <Sales key={props.input.id} {...props}/>;
  default:return null;
 }
}
