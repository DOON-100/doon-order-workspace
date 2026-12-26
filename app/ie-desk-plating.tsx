'use client';

import {useRef,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {today} from '@/lib/business-date';
import {hasIeCostPrecision} from '@/lib/ie-quote-calculation';
import {ieSourceTargetCny} from '@/lib/ie-quote-source-costs';
import {ieProcessAmount,ieProcessTotal,platingApprovalIssues,type IeProcessRow} from '@/lib/ie-source-process';
import {actualPlatingSchema,type ActualPlating} from '@/lib/ie-process-settings';
import {platingSimulation,rateKeys,rateLabels,sopPlate,withPlateDefaults,
 type IePlatingPlan,type PlatingRates,type PlateDefaults} from '@/lib/ie-plating-plan';
import type {IeSourcePlating} from '@/lib/ie-quote-source';
import type {DeskEditorProps} from './ie-desk-types';
import type {SettingsEditor} from './ie-desk-process-settings';
import {SourceNumber,money} from './ie-quote-source-shared';
import {formatIeAmount,IeCellNumber} from './ie-manual-cost-cell';
import {Field,Input} from './ui';

type Props={editor:DeskEditorProps;settings:SettingsEditor};
const yuan=(value?:number|null)=>value==null?'—':'¥'+formatIeAmount(value,2);
const amount=(v?:number|null)=>v==null?'—':money.format(v);

function Comparison({p,first,quantity}:{p:IeSourcePlating;first:number|null;quantity:number|null}){
 const scenarios=(['once','repeat'] as const).map(mode=>platingSimulation(p,first,quantity,mode));
 const row=(name:string,cell:(result:typeof scenarios[number])=>string)=><tr key={name}><td>{name}</td>
  {scenarios.map((s,i)=><td key={i} className={p.mode===(i?'repeat':'once')?'green num':'num'}>{cell(s)}</td>)}</tr>;
 return <section className="stack">
  <h3>两种模型对比</h3>
  <div className="scroll"><table><thead><tr><th>电镀成本项目</th><th>A · 一次返电</th><th>B · 重复返电</th></tr></thead>
   <tbody>
    {row('首次电镀',()=>yuan(first!=null&&quantity?first*quantity:null))}
    {row('预计返电付次',s=>amount(s.count))}
    {scenarios[0].parts?rateKeys.map((key,i)=>row(rateLabels[key],s=>yuan(s.parts?.[i]))):
     row('返工合计',s=>yuan(s.count!=null&&s.rework!=null?s.count*s.rework:null))}
    {row('整单其他及报废补件',()=>yuan(p.extra!=null&&p.scrap!=null?p.extra+p.scrap:null))}
    {row('整单电镀成本',s=>yuan(s.total))}{row('电镀成本 / 副',s=>yuan(s.cost))}{row('单独报价 / 副',s=>yuan(s.price))}
   </tbody></table></div>
 </section>;
}

export function PlateParameters({editor:{input,patch},settings}:Props){
 const {fees,plating:p}=input,first=fees.plating;
 const custom=settings.value?.defaults,defaults=custom??sopPlate;
 const current=p.plan?.rates??(p.reworkFollowsFirst?sopPlate.rates:undefined);
 const rates=current??defaults.rates;
 const useDefaults=(d:PlateDefaults)=>patch({plating:withPlateDefaults(p,d,first)});
 const edit=(changes:Partial<PlatingRates>)=>{
  const next={...rates,...changes};
  patch({plating:{...p,plan:{...p.plan,rates:next,verified:false},extra:p.extra??0,scrap:p.scrap??0}});
 };
 const remember=()=>{
  if(!window.confirm('保存返电模型、分项费用和单报毛利率？仅用于本客户后续试算，合格率和整单费用不共用。'))return;
  void settings.save({action:'defaults',defaults:{rates,method:p.mode==='once'?'once':'repeat',margin:p.plan?.margin??20}});
 };
 return <>
  <div className="line wrap"><h3>返工费用 · 元 / 次</h3>
   <div className="btnrow">
    {custom&&<button type="button" className="soft small" onClick={()=>useDefaults(custom)}>采用本客户常用参数</button>}
    {settings.value?.canEdit&&<button type="button" className="small" disabled={!current||settings.busy||p.mode==='pending'} onClick={remember}>设为本客户常用参数</button>}
    <button type="button" className="small" onClick={()=>useDefaults(sopPlate)}>恢复 SOP 试算参数</button>
   </div>
  </div>
  {current?<><div className="desk-cols">
   {rateKeys.map(key=>{
    const value=rates[key],fallback=defaults.rates[key];
    return <SourceNumber key={key} showLabel label={rateLabels[key]+' / 次'} value={value==='same'?first:value}
     original={fallback==='same'?first:fallback} onChange={next=>edit({[key]:next??fallback})}
     onRestore={()=>edit({[key]:fallback})}/>;
   })}
   <label className="row tight"><input type="checkbox" checked={rates.electro==='same'} disabled={first===null&&rates.electro==='same'}
    onChange={e=>edit({electro:e.target.checked?'same':first!})}/>返电跟随首镀原价</label>
  </div>
  <p className="hint">分项留空沿用{custom?'客户常用参数':'SOP 参数'}，免费请填 0。直接改“单次返工合计”可切回手填总额。整单附加及报废补件只加一次。</p></>:
  <p className="desk-note">{p.rework===null?'请选择客户常用参数或 SOP 试算参数。':'已采用单次返工合计。选择分项参数将替换合计，不会重复计费。'}</p>}
  <Comparison p={p} first={first} quantity={input.quantity}/>
 </>;
}

export function PlateRun({editor:{input,patch,trial},settings,rows}:Props&{rows:IeProcessRow[]}){
 const p=input.plating;
 const defaults=settings.value?.defaults??sopPlate;
 const [test,setTest]=useState<{method:PlateDefaults['method'];yieldPercent:number|null}>();
 const method=test?.method??(p.mode==='once'||p.mode==='repeat'?p.mode:defaults.method);
 const rate=test?test.yieldPercent:p.yieldPercent??85;
 const issues:string[]=[],filled:IeProcessRow[]=[];
 let unconfirmed=0;
 rows.forEach((row,index)=>{
  if(row.unit?.trim()&&ieProcessAmount('plating',row)!==null){filled.push(row);return;}
  const fields:string[]=[];
  if(!row.name.trim())fields.push('电镀部位');
  if(!row.unit?.trim())fields.push('报价单位');
  if(row.price==null||row.price<0||!hasIeCostPrecision(row.price))fields.push('未税单价');
  if(row.quantity==null||row.quantity<=0||!hasIeCostPrecision(row.quantity))fields.push('用量 / 副（须大于 0）');
  if(row.condition?.trim()&&(row.surchargePercent==null||row.surchargePercent<0||!hasIeCostPrecision(row.surchargePercent)))
   fields.push('加价率');
  issues.push('第 '+(index+1)+' 行'+(row.name.trim()?' · '+row.name:'')+'　'+(fields.join('、')||'金额超出可计算范围'));
  if(row.unit?.trim()&&row.condition?.trim()&&row.surchargePercent==null){
   const base={...row,surchargePercent:0};
   if(ieProcessAmount('plating',base)!==null){filled.push(base);unconfirmed++;}
  }
 });
 const first=ieProcessTotal('plating',filled),missing=issues.length;
 const preview=p.rework===null&&!p.plan?.rates?withPlateDefaults(p,defaults,first):p;
 const next:IeSourcePlating={...preview,mode:method,yieldPercent:rate,extra:p.extra??0,scrap:p.scrap??0,
  plan:{...preview.plan,margin:p.plan?.margin??preview.plan?.margin,source:p.plan?.source||'按电镀部位和供应商未税价汇总',model:method,verified:false}};
 const result=platingSimulation(next,first,input.quantity,method);
 const current=trial?.amounts.plating;
 const pending=method!==p.mode||rate!==p.yieldPercent||current!==result.cost||input.processes?.plating?.manual;
 const guidance=rate==null?'请填写电镀一次合格率。':
  !Number.isFinite(rate)||rate<0||rate>100?'一次合格率应在 0% 至 100% 之间。':
  method==='repeat'&&rate===0?'多次循环返电的合格率须大于 0%。':
  !input.quantity||input.quantity<0||!Number.isSafeInteger(input.quantity)?'请填写正整数的订单数量。':
  missing?'':result.cost===null?'请核对电镀明细合计和返工费用。':
  pending?'按 '+rate+'% 合格率预览，点击「采用测算成本」后计入本色报价。':'';
 const apply=()=>{
  if(missing||result.cost===null)return;
  const previous=input.processes?.plating;
  patch({plating:next,processes:{...input.processes,plating:{rows,manual:false,excluded:false,
   override:previous?.manual?input.fees.plating:previous?.override}}});
  setTest(undefined);
 };
 return <section className="card sp stack">
  <div className="wrap"><h2>电镀返电测算</h2><span className="hint">按部位未税价、条件加价率和用量计算。点击采用后才调整本色计价依据。</span></div>
  <div className="desk-cols two">
   <Field label="电镀一次合格率 %"><IeCellNumber label="电镀一次合格率" value={rate} onChange={v=>setTest({method,yieldPercent:v===''?null:Number(v)})}/></Field>
   <Field label="返电方式"><select aria-label="返电方式" value={method} onChange={e=>setTest({method:e.target.value as PlateDefaults['method'],yieldPercent:rate})}>
    <option value="repeat">多次循环返电，每次合格率相同</option><option value="once">返电一次后 100% 合格</option>
   </select></Field>
  </div>
  {!!missing&&<div className="desk-note warning" role="status">
   <p>还需核对 {missing} 行。{filled.length?'下方仅预估 '+filled.length+' 行。':'补齐明细后自动测算。'}
    {!!unconfirmed&&<>其中 {unconfirmed} 行未含加价，请填加价率或选择「不加价（0%）」后再采用。</>}</p>
   <ul className="max-h-36 overflow-auto">{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>
  </div>}
  <div className="desk-stats">
   <div><small>{missing?'首镀预估小计':'首镀原价合计'} / 副</small><strong>{yuan(first)}</strong></div>
   <div><small>返工及附加 / 副</small><strong>{yuan(result.cost!=null&&first!=null?result.cost-first:null)}</strong></div>
   <div><small>电镀成本 / 副</small><strong>{yuan(result.cost)}</strong></div>
   <div><small>{missing?'已填部分预估':'电镀应报单价'} / 副</small><strong>{yuan(result.price)}</strong></div>
  </div>
  {guidance&&<p className="hint" role="status">{guidance}</p>}
  <div className="wrap"><span className="hint">预计返电 {amount(result.count)} 副次 · 整单 {yuan(result.total)}</span>
   <span>当前计入　{current==null?'待核定':yuan(current)+' / 副'}</span>
   <button type="button" className="primary" disabled={!!missing||result.cost===null} onClick={apply}>采用测算成本</button></div>
 </section>;
}

const actualLabels={sent:'首次送镀数量',pass:'首次合格数量',repeat:'实际返电付次',ok:'最终合格交付数量',scrap:'报废数量',paid:'实际整单净成本（元）'};
function Recap({editor:{detail,trial,dirty},settings,close}:Props&{close:()=>void}){
 const actual=settings.value?.actual;
 const [fields,setFields]=useState<Partial<ActualPlating>>(()=>actual?{
  sent:actual.sent,pass:actual.pass,repeat:actual.repeat,ok:actual.ok,scrap:actual.scrap,paid:actual.paid}: {});
 const parsed=actualPlatingSchema.safeParse(fields);
 const cost=fields.ok&&fields.paid!=null?fields.paid/fields.ok:null;
 const ref=actual?.ref??trial?.amounts.plating;
 const keyList=Object.keys(actualLabels) as (keyof ActualPlating)[];
 return <Dialog open onOpenChange={v=>{if(!v&&!settings.busy)close();}}><DialogContent className="ie-desk desk-dialog">
  <DialogHeader><DialogTitle>结案复盘 · {detail.source.model} · {detail.source.color}</DialogTitle>
   <DialogDescription>复盘不修改原核价。采用首次登记时的单副成本 {yuan(ref)}。</DialogDescription></DialogHeader>
  <div className="grid2">{keyList.map(key=><Field label={actualLabels[key]} key={key}>
   <IeCellNumber label={actualLabels[key]} value={fields[key]??null}
    onChange={v=>setFields(old=>({...old,[key]:v===''?undefined:Number(v)}))}/></Field>)}</div>
  <p>一次合格率 {fields.sent&&fields.pass!=null?amount(100*fields.pass/fields.sent)+'%':'—'} · 实际单副成本 {yuan(cost)} · 差异 {yuan(cost!=null&&ref!=null?cost-ref:null)}</p>
  {!parsed.success&&<p className="hint">请填齐数量和成本，送镀及交付数量须大于零，首次合格数不得超过送镀数。</p>}
  {settings.status}
  <div className="btnrow">{settings.value?.canEdit&&<button type="button" disabled={settings.busy||!parsed.success||dirty||!detail.draft} className="primary"
   onClick={async()=>{if(parsed.success&&await settings.save({action:'actual',actual:parsed.data}))close();}}>保存并计算</button>}
   <button type="button" onClick={close}>关闭</button></div>
 </DialogContent></Dialog>;
}

const planLabels={vendor:'电镀供应商（可后补）',spec:'镀层与验收标准',responsibility:'返工责任 / 次数限制',source:'报价或质量记录来源'};
export function PlateApproval({editor,settings}:Props){
 const paper=useRef<HTMLDivElement>(null);
 const {input,detail,patch,trial,dirty}=editor,{source}=detail;
 const p=input.plating,plan=p.plan??{},price=plan.price??null;
 const update=(changes:Partial<IePlatingPlan>)=>patch({plating:{...p,plan:{...plan,verified:false,...changes}}});
 const [dialog,setDialog]=useState<'actual'|'offer'>();
 const {value,save,busy}=settings;
 const issues=platingApprovalIssues(input,true);
 const signatures=!dirty&&value?.draftVersion===detail.draft?.version?value?.signatures:undefined;
 const cost=trial?.amounts.plating,expected=ieSourceTargetCny(cost??null,plan.margin??20);
 const low=price!==null&&expected!==null&&Math.round(price*100)<Math.round(expected*100);
 const expired=!!plan.validUntil&&plan.validUntil<today();
 const canShow=!!signatures?.approval&&!issues.length&&!expired&&cost!=null;
 const group=input.processes?.plating;
 const vendors=[...new Set((group??detail.processes?.plating)?.rows.map(row=>row.vendor?.trim()).filter(Boolean))];
 const total=group&&ieProcessTotal('plating',group.rows);
 const reconcile=group?.manual&&!!group.rows.length&&input.fees.plating!==null&&(total==null||Math.abs(total-input.fees.plating)>.005);
 const unit=price===null?null:Math.round((price+1e-9)*100)/100;
 const approve=()=>{
  if(low&&!window.confirm('电镀审批价低于成本或目标毛利率，请核对审批依据及单价。确认批准？'))return;
  void save({action:'approve',confirmLow:low});
 };
 const printOffer=()=>{
  if(!paper.current||!canShow)return;
  const frame=document.createElement('iframe');
  frame.title='电镀报价打印';frame.width='0';frame.height='0';
  document.body.appendChild(frame);
  const win=frame.contentWindow;
  if(!win){frame.remove();return;}
  win.document.title='电镀单独报价';
  win.document.body.appendChild(paper.current.cloneNode(true));
  win.addEventListener('afterprint',()=>frame.remove(),{once:true});
  win.print();
  window.setTimeout(()=>frame.remove(),60_000);
 };
 return <>
  <div className="hint">明细供应商　<output className="desk-plate-vendors" aria-label="明细供应商">{vendors.join('、')||'未选择'}</output></div>
  <div className="desk-cols three">
   {(Object.keys(planLabels) as (keyof typeof planLabels)[]).map(key=><Field key={key} label={planLabels[key]}>
    <Input aria-label={planLabels[key]} value={plan[key]??''} maxLength={500} onChange={e=>update({[key]:e.target.value})}/></Field>)}
   <Field label="有效期至"><Input aria-label="电镀单报有效期至" type="date" value={plan.validUntil??''} onChange={e=>update({validUntil:e.target.value})}/></Field>
   <Field label="审批单价 · 元 / 副"><IeCellNumber label="审批单价 · 元 / 副" value={price} onChange={v=>update({price:v===''?null:Number(v)})}/></Field>
  </div>
  <div className="btnrow">
   <button type="button" className="small soft" onClick={()=>update({source:[source.filename,source.sheet].join(' · ').slice(0,500)})}>采用原表来源</button>
   <button type="button" className="small soft" disabled={expected==null} onClick={()=>update({price:expected==null?null:Number(expected.toFixed(2))})}>采用建议报价</button>
   <button type="button" className="small" onClick={()=>setDialog('actual')}>结案复盘</button>
  </div>
  {reconcile&&<label><input type="checkbox" checked={!!plan.reconciled} onChange={e=>update({reconciled:e.target.checked})}/>
   明细合计 {yuan(total)}，已核对差异并采用核定金额 {yuan(input.fees.plating)}</label>}
  <label><input type="checkbox" checked={!!plan.verified} onChange={e=>update({verified:e.target.checked})}/> 已核实原价、合格率、返工费及估算参数</label>
  {(issues.length>0||expired||low)&&<div className="desk-note warning">
   {issues.map(issue=><p key={issue}>{issue}</p>)}{expired&&<p>已过有效期，请更新单独报价。</p>}{low&&<p>单报审批价低于目标毛利率或成本，请确认。</p>}
  </div>}
  <div className="wrap"><span className="hint">{dirty||!detail.draft?'请先保存核价草稿。':signatures?.approval?
   '已批准 · '+signatures.approval.name:signatures?.review?'已复核 · '+signatures.review.name:'待指定复核人核对本版单报。'}</span>
   <div className="btnrow">
    {!signatures?.review&&value?.canReview&&<button type="button" className="soft" disabled={busy||!signatures||!!issues.length||expired} onClick={()=>save({action:'review'})}>复核电镀单报</button>}
    {signatures?.review&&!signatures.approval&&value?.canApprove&&<button type="button" className="primary" disabled={busy||!!issues.length||expired} onClick={approve}>批准电镀单报</button>}
    <button type="button" className="soft" disabled={!canShow} onClick={()=>setDialog('offer')}>预览电镀单独报价</button>
   </div>
  </div>
  {dialog==='actual'&&<Recap editor={editor} settings={settings} close={()=>setDialog(undefined)}/>}
  {dialog==='offer'&&canShow&&<Dialog open onOpenChange={open=>{if(!open)setDialog(undefined);}}><DialogContent className="ie-desk desk-dialog desk-plate-offer">
   <div className="stack" ref={paper}>
   <DialogHeader><DialogTitle>电镀单独报价</DialogTitle><DialogDescription>{source.customerName} · {input.business?.customerModel||source.model} · {source.color}</DialogDescription></DialogHeader>
   <p>电镀工艺　{plan.spec||editor.description||'—'}</p><p>交付数量　{input.quantity} 副</p>
   <p>未税单价　{yuan(unit)} / 副</p><h2>合计　{yuan(input.quantity&&unit!=null?input.quantity*unit:null)}</h2>
   {plan.validUntil&&<p>有效期至　{plan.validUntil}</p>}
   </div>
   <button type="button" className="primary" onClick={printOffer}>打印</button>
  </DialogContent></Dialog>}
 </>;
}
