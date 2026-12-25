'use client';

import {useRef,useState} from 'react';
import {Copy,Expand,Folder,Info,Layers,Pencil,Plus,SlidersHorizontal,Table2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle,DialogTrigger} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {ieCostSum} from '@/lib/ie-quote-calculation';
import {deskRef,detailRef,syncLabels,type SyncField} from '@/lib/ie-desk-management';
import {ieSourceTargetCny} from '@/lib/ie-quote-source-costs';
import type {IeQuoteLibraryRow} from '@/lib/ie-quote-library';
import {useDeskChange} from './ie-desk-change';
import {quickPlating} from './ie-desk-fees';
import type {DeskEditorProps} from './ie-desk-types';
import {DeskHandoff} from './ie-desk-handoff';
import {OriginalFilePreviewDialog} from './original-file-preview-dialog';
import './styles/ie-desk-overview.css';

type Amount=number|null|undefined;
const format=(value:Amount,places=2)=>value==null||!Number.isFinite(value)?'—':
 value.toLocaleString('en-US',{minimumFractionDigits:places,maximumFractionDigits:places});
const currencyAmount=(n:Amount,currency='CNY')=>n==null?'—':(currency==='USD'?'$':'¥')+format(n);
const percent=(n:Amount)=>n==null?'—':format(n)+'%';
const sum=(a:Amount,b:Amount)=>a==null||b==null?null:ieCostSum([a,b]);
const numeric=(input:HTMLInputElement)=>Number.isFinite(input.valueAsNumber)?input.valueAsNumber:null;

export function DeskArtwork({detail,tab,artwork,artworkBox,go}:DeskEditorProps){
 const {source}=detail;
 const [preview,setPreview]=useState<'closed'|'loading'|'ready'|'failed'>('closed');
 const [failed,setFailed]=useState(false);
 const opener=useRef<HTMLButtonElement>(null);
 const [x,y,width,height,pageWidth,pageHeight]=artworkBox??[];
 const crop=tab!=='art'&&width>0&&height>0&&x>=0&&y>=0&&pageWidth>=x+width&&pageHeight>=y+height;
 const filename=source.model+'-'+source.color+'.png';

 return <>
  <Button type="button" ref={opener} variant="ghost" className="desk-art" disabled={tab==='art'&&!artwork} aria-label="查看客户彩图"
   onClick={()=>artwork?setPreview('loading'):go('art')}>
   {artwork&&!failed?crop?
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="客户彩图">
     <svg width={width} height={height} overflow="hidden">
      <image href={artwork} x={-x} y={-y} width={pageWidth} height={pageHeight} onError={()=>setFailed(true)}/>
     </svg>
    </svg>:<img alt="客户彩图" src={artwork} onError={()=>setFailed(true)}/>:
    <span>{failed?'彩图读取失败':tab==='art'?'暂无客户彩图':'查看图纸与资料'}</span>}
   <span className="desk-expand"><Expand size={17}/></span>
  </Button>
  {preview!=='closed'&&artwork&&<OriginalFilePreviewDialog title="查看客户彩图"
   preview={{url:artwork,filename,contentType:'image/png',loading:false,mediaLoading:preview==='loading',error:preview==='failed'?'客户彩图读取失败':''}}
   details={[{label:'款号',value:source.model},{label:'配色',value:source.color},{label:'图号',value:source.drawingNo||'—'}]}
   onClose={()=>setPreview('closed')} returnFocus={()=>opener.current?.focus()}
   onRetry={()=>setPreview('loading')} onMediaLoaded={()=>{setPreview('ready');setFailed(false);}} onMediaError={()=>setPreview('failed')}
   onDownload={()=>{const a=document.createElement('a');a.href=artwork;a.download=filename;a.click();}}/>}
 </>;
}

function Product(props:DeskEditorProps){
 const {detail:{source},input,go,description}=props;
 return <section className="card desk-product">
  <DeskArtwork key={source.id} {...props}/>

  <div>
   <div className="desk-product-id">{source.model}　/　{source.color}</div>
   <h2>{description||'待录入配色要求'}</h2>
   <div className="desk-facts">
    <div><small>客户</small><b>{source.customerCode}</b></div>
    <div><small>{source.basisOnly?'每款基数 / 副':'数量 / 副'}</small><b>{format(input.quantity,0)}</b></div>
    <div><small>核价依据</small><b>IE 明细</b></div>
   </div>
   <div className="row sm desk-product-links">
    <Button type="button" variant="ghost" className="link small" onClick={()=>go('art')}><Folder/>查看图纸</Button>
    <Button type="button" variant="ghost" className="link small" onClick={()=>go('inquiry')}><Layers/>按款询价</Button>
    <Button type="button" variant="ghost" className="link small" onClick={()=>go('mat')}><Table2/>查看 BOM</Button>
   </div>
  </div>
 </section>;
}

function QuickPlate({detail,input,trial,patch,go}:DeskEditorProps){
 const {plating,fees}=input;
 if(plating.mode==='net'||fees.plating===null||input.processes?.plating?.excluded)return null;
 const cost=trial?.amounts.plating??null;
 const invalid=plating.yieldPercent!==null&&(plating.yieldPercent<0||plating.yieldPercent>100||plating.mode==='repeat'&&plating.yieldPercent===0);
 return <section className="card desk-quick">
  <div className="wrap">
   <div className="row tight"><h2>电镀快算</h2><span className="tag g">{detail.source.color}</span></div>
   <Button type="button" className="link small" variant="ghost" onClick={()=>go('plate')}><SlidersHorizontal/>电镀明细</Button>
  </div>
  <div className="desk-plate-fields">
   <div><small>首镀原价 / 副</small><b>{currencyAmount(fees.plating)}</b></div>
   <label>一次合格率<span className="desk-suffix">
    <Input aria-label="一次合格率" type="number" min={0} max={100} step="any" inputMode="decimal" placeholder="例如 85"
     aria-invalid={invalid} value={plating.yieldPercent??''} onFocus={e=>e.target.select()}
     onChange={e=>patch(quickPlating(input,numeric(e.target)))}/>
    <i>%</i>
   </span></label>
  </div>
  <div className="desk-plate-results" aria-live="polite">
   <div><small>电镀成本 / 副</small><b>{currencyAmount(cost)}</b></div>
   <div><small>电镀单报建议 / 副</small><b className="green">{currencyAmount(ieSourceTargetCny(cost,plating.plan?.margin??20))}</b></div>
  </div>
  <p className="hint sm">
   {invalid?plating.mode==='repeat'&&plating.yieldPercent===0?'重复返电模型的合格率必须大于 0':'合格率请填 0 至 100 之间的数字'
    :plating.yieldPercent===null?'输入一次合格率即可试算':!trial?'正在试算…':cost===null?'请核对电镀参数'
    :<><b>{plating.mode==='repeat'?'重复返电':'一次返电'}</b> · 返工合计 {currencyAmount(plating.rework)} / 次 · 整单附加 {currencyAmount(sum(plating.extra,plating.scrap))} · SOP 单报毛利率 {plating.plan?.margin??20}%</>}
  </p>
 </section>;
}

const costs=[
 ['材料成本','mat','#008576'],['电镀费用','plate','#416fb4'],['直接人工','labor','#edad49'],
 ['外发费用','out','#917bc8'],['固定成本','fix','#75adb8']
] as const;
function costParts({input,trial}:DeskEditorProps){
 const {fees,includeRack}=input,amounts=trial?.amounts;
 return [sum(amounts?.material,amounts?.loss),amounts?.plating,fees.labor,fees.outsourcing,
  sum(fees.fixed,includeRack===false?0:includeRack===true?fees.rack:null)];
}

function Costs(props:DeskEditorProps){
 const {trial,go,detail}=props;
 const total=trial?.amounts.cost,parts=costParts(props);
 const segments=[...costs,...(props.input.toolMode==='share'?[['模具分摊','mat','#d68b78'] as const]:[])];
 if(props.input.toolMode==='share')parts.push(trial?.sale.toolingShareCny);
 const incomplete=parts.findIndex(n=>n==null);
 const needsAttention=!!trial?.issues.length||!!trial?.pendingUnits||!!detail.source.unpricedCount;
 let offset=0;
 const chart=total&&incomplete===-1?segments.map(([, ,color],index)=>{
  const start=offset;
  offset+=100*parts[index]!/total;
  return color+' '+start+'% '+offset+'%';
 }).join(','):null;
 const action=incomplete>=0?segments[incomplete][1]:'sales';
 const hint=!trial?'正在试算…':trial.issues[0]||(detail.source.unpricedCount?
  '原表另有 '+detail.source.unpricedCount+' 行未定价参考材料':trial.pendingUnits?
  '还有 '+trial.pendingUnits+' 行材料单位待核对':'请核实物料、工艺及各项费用');
 return <section className="card sp desk-cost-card">
  <div className="between"><h2>单副成本构成</h2><span className="muted">人民币 · 未税</span></div>
  <div className="desk-cost">
   <div className="desk-donut" style={chart?{backgroundImage:'conic-gradient('+chart+')'}:undefined}>
    <div><span className="muted">{needsAttention?'已计成本':'度昂总成本'}</span>
     <strong>{currencyAmount(total)}</strong><small>元 / 副</small></div>
   </div>
   <div>{segments.map(([label,tab,color],i)=>
    <Button type="button" variant="ghost" className="desk-cost-line" key={label} onClick={()=>go(tab)}>
     <span style={{backgroundColor:color}}/><span>{label}</span>
     <b>{format(parts[i])}</b><small>{total&&parts[i]!=null?format(parts[i]*100/total,1)+'%':'—'}</small><Pencil/>
    </Button>)}</div>
  </div>
  <div className="wrap line">
   <div className={'hint desk-cost-hint '+(needsAttention?'orange':'green')}><Info size={17}/>{hint}</div>
   <Button type="button" variant="ghost" className="link small" onClick={()=>go(action)}>
    {action==='mat'?'补全材料':action==='plate'?'核实电镀':action==='labor'?'核实人工':'核价检查'}
   </Button>
  </div>
 </section>;
}

export function DeskPricing(props:DeskEditorProps){
 const {detail,input,trial,patch,currency,setCurrency}=props;
 const {source}=detail;
 const sale=trial?.sale;
 const margin=input.pricingBasis==='margin'?input.marginPercent:sale?.targetMarginPercent;
 const setMargin=(marginPercent:number|null)=>patch({pricingBasis:'margin',marginPercent,markupPercent:null,priceOverride:null});
 const final=currency==='USD'?trial?.amounts.usd:trial?.amounts.cny;
 const manual=!!input.priceOverride;
 const estimate=!trial||trial.issues.length>0||margin==null;
 return <aside className="card desk-rate">
  <div className="desk-rate-banner" aria-live="polite">
   <div className="between">
    <h2>度昂出厂价</h2><span className="tag">{estimate?'试算':'毛利率 '+percent(margin)}</span>
   </div>
   <div className="desk-rate-number"><span>¥</span>{format(sale?.targetCny)}</div>
   <div className="between"><span className="muted">人民币 / 副</span>
    {currency==='USD'&&<b>USD {format(sale?.targetUsd)}</b>}</div>
  </div>
  <div className="sp">
   <div className="between"><h3>目标毛利率</h3><small>可自定义</small></div>
   <div className="desk-presets sm">
    {[15,30].map(v=><Button type="button" variant="outline" key={v} className={margin===v?'soft':''}
     aria-pressed={margin===v} onClick={()=>setMargin(v)}>{v}%</Button>)}
    <label className="desk-suffix">
     <Input aria-label="目标毛利率（%）" type="number" min={0} max={99.999999} step="any" inputMode="decimal"
      placeholder="自定义" value={margin==null?'':input.pricingBasis==='markup'?Number(margin.toFixed(6)):margin}
      aria-invalid={margin!=null&&(margin<0||margin>=100)} onFocus={e=>e.target.select()} onChange={e=>setMargin(numeric(e.target))}/>
     <i>%</i>
    </label>
   </div>
   <div className="hint sm">出厂价 = 总成本 ÷（1 − 毛利率）</div>
   <div className="grid2 top">
    <label className="desk-rate-field">报价币种
     <select value={currency} onChange={e=>setCurrency(e.target.value==='CNY'?'CNY':'USD')}>
      <option value="USD">美元 USD</option><option value="CNY">人民币 CNY</option>
     </select>
    </label>
    {currency==='USD'?
     <label className="desk-rate-field">汇率 · 人民币 / USD
      <Input type="number" min={0} max={1e6} step="any" value={input.fx??''} placeholder="待核" inputMode="decimal"
       onFocus={e=>e.target.select()} onChange={e=>patch({fx:numeric(e.target)})}/>
     </label>:<label className="desk-rate-field">换算系数<Input readOnly value="1"/></label>}
   </div>
   <div className="line">
    <div className="desk-value">单副毛利<b>{currencyAmount(sale?.grossProfit)}</b></div>
    <div className="desk-value">{source.basisOnly?'每款计价基数':'订单数量'}<b>{format(input.quantity,0)} 副</b></div>
    {source.original.cny!=null&&<div className="desk-value">IE 原报价<b>{currencyAmount(source.original.cny)}</b></div>}
   </div>
   <div className="line between">
    <h3>业务对客单价</h3><span className="tag g">{manual?'待确认':'建议价'}</span>
   </div>
   <div className="between sm">
    <span className="green desk-customer-price">{currencyAmount(final,currency)}</span>
    <span className="muted">{currency} / 副</span>
   </div>
   <DeskHandoff {...props}/>
  </div>
 </aside>;
}

function SyncCosts({editor}:{editor:DeskEditorProps}){
 const [open,setOpen]=useState(false);
 const [fields,setFields]=useState<SyncField[]>([]),[selected,setSelected]=useState<string[]>([]);
 const {apply,failure,setFailure}=useDeskChange(editor.setBomSaving);
 const others=editor.siblings.filter(s=>s.id!==editor.detail.source.id);
 const blocked=editor.dirty||editor.auxDirty||!!editor.editing;
 const targets=others.filter(row=>selected.includes(row.id));
 async function submit(){
  if(blocked||!fields.length||!targets.length||editor.saving)return;
  const result=await apply({action:'sync',from:detailRef(editor.detail),targets:targets.map(deskRef),fields});
  if(result){setOpen(false);editor.refreshSource(editor.detail.source.id);}
 }
 return <Dialog open={open} onOpenChange={next=>{
  if(editor.saving)return;
  if(next){setFields([]);setSelected([]);setFailure('');}
  setOpen(next);
 }}>
  <DialogTrigger asChild>
   <Button type="button" variant="outline" disabled={!others.length} className="small"><Copy/>同步同款成本</Button>
  </DialogTrigger>
  {open&&<DialogContent className="ie-desk desk-dialog">
   <DialogTitle>同步至同款配色</DialogTitle>
   <DialogDescription>将 {editor.detail.source.color} 已保存的项目同步到所选配色。各色电镀、模具费、业务单价和彩图独立保留。</DialogDescription>
   <fieldset className="stack" disabled={editor.saving||blocked}>
    <div className="grid2">
     {(Object.keys(syncLabels) as SyncField[]).map(k=><label className="row" key={k}>
      <input type="checkbox" checked={fields.includes(k)} onChange={e=>
       setFields(e.target.checked?[...fields,k]:fields.filter(field=>field!==k))}/>{syncLabels[k]}
     </label>)}
    </div>
    <div className="wrap"><h3>选择目标配色</h3>
     <button type="button" className="link small" onClick={()=>setSelected(targets.length===others.length?[]:others.map(t=>t.id))}>
      {targets.length===others.length?'取消全选':'全部选择'}
     </button>
    </div>
    <div className="grid2">
     {others.map(row=><label key={row.id} className="row"><input type="checkbox" checked={selected.includes(row.id)}
      onChange={e=>setSelected(e.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/>
      {row.color||'未填色号'} · {row.draftVersion?'草稿 v'+row.draftVersion:'来源原价'}</label>)}
    </div>
    {fields.includes('materials')&&<p className="hint">将替换所选配色的整份材料清单、用量和回价，请先核对款色。</p>}
    <Button type="button" disabled={!fields.length||!targets.length} onClick={submit}>确认同步到 {targets.length} 个配色</Button>
   </fieldset>
   {blocked&&<p className="hint">请先保存当前配色的修改。</p>}
   {failure&&<p role="alert" className="desk-error">{failure}</p>}
  </DialogContent>}
 </Dialog>;
}
function ColorComparison(props:DeskEditorProps){
 const {library,detail,siblings,select,trial,newColor,currency}=props;
 const latest=new Map<string,IeQuoteLibraryRow>();
 const currentVersions=new Map(siblings.map(row=>[row.id,row.version]));
 for(const row of library){
  const id=row.sourceId??(row.kind==='source'?row.id:'');
  if(!id||currentVersions.get(id)!==row.sourceVersion)continue;
  const prior=latest.get(id);
  if(!prior||row.kind==='draft'&&(prior.kind==='source'||prior.version<row.version))latest.set(id,row);
 }
 return <section className="card top desk-color-comparison">
  <div className="head wrap">
   <h2>同款配色对比</h2><div className="btnrow">
    <SyncCosts key={detail.source.id} editor={props}/>
    <Button type="button" variant="outline" className="small" onClick={newColor}><Plus/>新增配色</Button>
   </div>
  </div>
  <div className="scroll max">
   <table aria-label="同款配色对比">
    <thead><tr><th>配色</th>
     {['材料','电镀','人工','外发','固定','模具分摊','总成本','毛利率','出厂价 ¥','对客单价'].map(name=>
      <th key={name} className="num">{name}</th>)}
     <th>状态</th><th aria-label="操作"/>
    </tr></thead>
    <tbody>{siblings.map(s=>{
     const current=s.id===detail.source.id,row=latest.get(s.id),b=row?.breakdown;
     const amounts=current?costParts(props):[sum(b?.material,b?.loss),b?.plating,b?.labor,b?.outsourcing,b?.fixed];
     const customerPrice=current?currencyAmount(currency==='USD'?trial?.amounts.usd:trial?.amounts.cny,currency):
      currencyAmount(b?.unitPrice,b?.currency);
     const status=current?(trial?trial.issues.length?'待补全':'试算':'正在试算'):row?.status??(s.basisOnly?'仅供参考':'待核价');
     return <tr key={s.id} className={current?'active':''} aria-current={current}>
      <td><b>{s.color||'—'}</b>{s.description&&'　'+s.description}</td>
      {amounts.map((amount,i)=><td key={costs[i][1]} className="num">{format(amount)}</td>)}
      <td className="num">{format(current?trial?.sale.toolingShareCny:b?.toolingShareCny)}</td>
      <td className="num"><b>{format(current?trial?.amounts.cost:row?.cost)}</b></td>
      <td className="num">{percent(current?trial?.sale.targetMarginPercent:b?.marginPercent)}</td>
      <td className="num"><b className="green">{format(current?trial?.sale.targetCny:b?.targetCny)}</b></td>
      <td className="num">{customerPrice}{customerPrice==='—'?'':' *'}</td>
      <td><span className={status==='待补全'?'tag w':'tag'}>{status}</span></td>
      <td><Button type="button" variant="ghost" className="link small" disabled={current} onClick={()=>select(s.id)}>打开</Button></td>
     </tr>;
    })}</tbody>
   </table>
  </div>
  <div className="foot hint">成本及出厂价均为元 / 副。带 * 的对客价仅供核对，其他配色显示最新核价草稿或来源原价。</div>
 </section>;
}

export default function DeskOverview(props:DeskEditorProps){
 return <>
  <div className="desk-overview">
   <div className="stack">
    <Product {...props}/>
    <QuickPlate {...props}/>
    <Costs {...props}/>
   </div>
   <DeskPricing {...props}/>
  </div>
  <ColorComparison {...props}/>
 </>;
}
