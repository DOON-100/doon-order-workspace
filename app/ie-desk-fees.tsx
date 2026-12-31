'use client';

import {Check,Settings2} from 'lucide-react';
import type {IeSourceInput,IeSourcePlating} from '@/lib/ie-quote-source';
import {ieSourceTargetCny} from '@/lib/ie-quote-source-costs';
import {ieProcessTotal,linkedPlating} from '@/lib/ie-source-process';
import type {DeskEditorProps,DeskTab} from './ie-desk-types';
import {DeskProcessGrid} from './ie-desk-process-grid';
import {SyncTableButton} from './ie-desk-table-sync';
import {useProcessSettings} from './ie-desk-process-settings';
import {detailPlating,sopPlate,withPlateDefaults,type PlateDefaults} from '@/lib/ie-plating-plan';
import {PlateParameters,PlateRun,PlateApproval} from './ie-desk-plating';
import {SourceNumber,show} from './ie-quote-source-shared';
import {formatIeAmount} from './ie-manual-cost-cell';
import {Field} from './ui';

export const yuan=(value:number|null|undefined)=>value==null?'—':'¥'+formatIeAmount(value,2);
export function fixedWithRack({fees,includeRack}:IeSourceInput){
 if(includeRack===false)return fees.fixed;
 return includeRack===true&&fees.rack!==null&&fees.fixed!==null?fees.rack+fees.fixed:null;
}

// V21 首次快算采用反复返电。返电同首镀，打磨 5、滚桶 3；已经核定的参数保留原值。
export function quickPlating({plating,fees,processes}:IeSourceInput,yieldPercent:number|null,defaults?:PlateDefaults):Partial<IeSourceInput>{
 if(plating.mode==='net')return {};
 const group=processes?.plating;
 if(group?.rows.length&&!group.manual&&!group.excluded)
  return {plating:{...detailPlating(plating,fees.plating,defaults),yieldPercent}};
 if(yieldPercent===null||plating.mode!=='pending')return {plating:{...plating,yieldPercent}};
 if(defaults&&plating.rework===null&&!plating.plan?.rates)
  return {plating:withPlateDefaults({...plating,yieldPercent},{...defaults,margin:plating.plan?.margin??defaults.margin},fees.plating)};
 return {plating:linkedPlating({...plating,yieldPercent,mode:'repeat',reworkFollowsFirst:plating.rework===null||plating.reworkFollowsFirst,
  extra:plating.extra??0,scrap:plating.scrap??0},fees.plating)};
}

const nextTitles={plate:'电镀',labor:'直接人工',out:'外发工序',fix:'固定成本',sales:'业务报价',mat:'BOM 材料'};
export function DeskNext({trial,go,next}:{trial:DeskEditorProps['trial'];go:(tab:DeskTab)=>void;next:keyof typeof nextTitles}){
 return <section className="card sp wrap desk-next">
  <div><span className="muted">当前度昂成本 / 副　</span><b>{yuan(trial?.amounts.cost)}</b></div>
  <div className="btnrow">
   <button type="button" onClick={()=>go('home')}>核价总览</button>
   <button type="button" className="primary" onClick={()=>go(next)}>{next==='labor'?'下一步':'继续'} · {nextTitles[next]}</button>
  </div>
 </section>;
}

export function DeskQuantity({input,detail,patch}:DeskEditorProps){
 return <SourceNumber showLabel label={detail.source.basisOnly?'每款计价基数 / 副':'订单数量 / 副'} original={detail.initial.input.quantity}
  value={input.quantity} onChange={quantity=>patch({quantity})}/>;
}

type PlateValue='yieldPercent'|'rework'|'extra'|'scrap';
const plateText={yieldPercent:'一次合格率（%）',rework:'单次返工合计',extra:'整单其他费用',scrap:'整单报废补件'};

export function DeskPlating(props:DeskEditorProps){
 const settings=useProcessSettings(props);
 const {input,detail,trial,patch,go,description}=props;
 const {source,initial}=detail,{plating:p,fees}=input,net=p.mode==='net';
 const saved=input.processes?.plating,group=saved??detail.processes?.plating;
 const excluded=!!group?.excluded;
 const manual=saved?!!saved.manual:!group||!!group.manual||fees.plating!==initial.input.fees.plating||
  ieProcessTotal('plating',group.rows)!==fees.plating;
 const defaults=settings.value?.defaults;
 function patchDetails(fields:Partial<IeSourceInput>){
  const next=fields.processes?.plating;
  if(!next||next.manual||next.excluded||net||next.rows.some(row=>!row.unit?.trim()))return patch(fields);
  if(p.mode!=='pending'&&p.plan?.model===p.mode)return patch(fields);
  const first=ieProcessTotal('plating',next.rows);
  // 一次编辑同时交给原试算和自动保存。首镀由明细汇总，返工只在试算时分摊。
  patch(first===null?fields:{...fields,plating:detailPlating(p,first,defaults)});
 }
 function setBasis(value:string){
  const override=manual?fees.plating:group?.override;
  const plating={rows:group?.rows??[],manual:value==='none'?manual:value==='manual',excluded:value==='none',override};
  patchDetails({processes:{...input.processes,plating},fees:{...fees,plating:value==='manual'&&override!==undefined?override:fees.plating}});
 }
 const margin=p.plan?.margin??sopPlate.margin;
 const amount=trial?.amounts.plating,price=ieSourceTargetCny(amount??null,margin);
 const setPlate=(value:Partial<IeSourcePlating>)=>patch({plating:{...p,...value}});
 const field=(k:PlateValue)=><SourceNumber key={k} showLabel label={plateText[k]} value={p[k]} original={initial.input.plating[k]}
  onChange={value=>k==='yieldPercent'?patch(quickPlating(input,value,defaults)):setPlate({[k]:value,...(k==='rework'?{reworkFollowsFirst:false}:{})})}/>;
 const base=<SourceNumber showLabel label={net?'核定完整成本 / 副':'首镀原价（元 / 副）'} value={fees.plating} original={initial.input.fees.plating}
  onChange={plating=>patch({fees:{...fees,plating}})}/>;
 return <div className="stack desk-page">
  <section className="card sp stack">
   <div className="wrap"><h2>{net?source.model+' · '+source.color+' 电镀核价':'电镀报价'}</h2>
    <span className="tag">{net?'核定净额':source.model+' · '+source.color}</span>
    <small className="muted">人民币 · 未税</small>
    {excluded&&<SyncTableButton editor={props} table="plating"/>}
   </div>
   {excluded?<div className="desk-note">已选无需电镀，整架不计电镀费用。明细与返工参数保留备查。</div>:
    net?<div className="desk-note">本款采用已含返工的核定成本 {yuan(amount)} / 副，无需重复计费。</div>:<>
    <div className="desk-cols three">{base}<DeskQuantity {...props}/>{field('yieldPercent')}</div>
    <div className="grid2 desk-offers" aria-live="polite">
     <div><div className="between"><b>建议电镀单报价</b><small>毛利率 {show(margin)}%</small></div>
      <strong>{yuan(price)} <small>元 / 副</small></strong>
      <small>{price==null?'请核对首镀价、合格率及费用参数':'按单报毛利率计算，四舍五入到分'}</small></div>
     <div><b>整架出厂价</b><strong>{yuan(trial?.sale.targetCny)} <small>元 / 副</small></strong>
      <small>整架成本 {yuan(trial?.amounts.cost)}</small></div>
    </div>
    <div className="desk-stats">
     <div><small>电镀成本 / 副</small><strong className="green">{yuan(amount)}</strong></div>
     <div><small>返工及附加 / 副</small><strong>{yuan(amount!=null&&fees.plating!=null?amount-fees.plating:null)}</strong></div>
     <div><small>单次返工合计</small><strong>{yuan(p.rework)}</strong></div>
     <div><small>整单电镀成本</small><strong>{yuan(amount!=null&&input.quantity!=null?amount*input.quantity:null)}</strong></div>
    </div>
    <p className="desk-note">{p.mode==='pending'?defaults?'首次输入合格率后带出本客户常用参数，已核定的费用保留。':'输入一次合格率后，按 SOP 试算重复返电。返电同首镀，打磨 5 元、滚桶 3 元，其余缺项按 0 计。':
     (p.mode==='once'?'一次返电':'重复返电')+' · 返工 '+yuan(p.rework)+' / 次 · 整单其他费用 '+yuan(p.extra)+' · 整单报废补件 '+yuan(p.scrap)} 请在电镀设置中核实。</p>
   </>}
  </section>
  <details className="card desk-fold">
   <summary><Settings2 size={18}/><b>电镀设置</b><span className="hint">原价、返电费用、毛利率和部位明细</span></summary>
   <div className="sp stack">
    <div className="desk-cols three">
     <Field label="首镀原价来源"><select aria-label="首镀原价来源" value={excluded?'none':manual?'manual':'detail'}
      onChange={e=>setBasis(e.target.value)}>
      <option value="detail">按部位明细合计</option><option value="manual">手填核定金额</option>
      <option value="none">无需电镀</option>
     </select></Field>
     {!excluded&&<>{net&&base}<Field label="返电模型"><select aria-label="返电模型" value={p.mode}
      onChange={event=>{
       const mode=event.target.value as IeSourcePlating['mode'];
       if(net&&mode!=='net'&&!window.confirm('当前核定金额已含返工。请改用首镀原价并核实费用，避免重复计价。'))return;
       if(mode==='net'||mode==='pending')return setPlate({mode,plan:{...p.plan,model:mode==='net'?mode:undefined}});
       if(!manual&&group?.rows.length){
        const next=detailPlating(p,fees.plating,defaults);
        return setPlate({...next,mode,plan:{...next.plan,model:mode}});
       }
       const preset=defaults??sopPlate;
       const next=(net||p.mode==='pending')&&p.rework===null&&!p.plan?.rates?withPlateDefaults(p,{...preset,margin:p.plan?.margin??preset.margin},fees.plating):p;
       setPlate({...next,mode,plan:{...next.plan,model:mode}});
      }}>
      {source.plating.mode!=='net'&&<option value="pending">待核定</option>}<option value="repeat">反复返电，逐次合格率相同</option>
      <option value="once">一次返电后全部合格</option>
      <option value="net">原价已含全部返工成本</option>
     </select></Field>
     {!net&&<>{field('rework')}{field('extra')}{field('scrap')}</>}
     <SourceNumber showLabel label="单报毛利率 %" value={margin} original={20}
      onChange={value=>setPlate({plan:{...p.plan,margin:value??20,verified:false}})}/>
     </>}
    </div>
    {margin!=null&&margin>=100&&<p role="alert" className="desk-note warning">单报毛利率须小于 100%。</p>}
    {!excluded&&!net&&<PlateParameters editor={props} settings={settings}/>}
    <div className="btnrow"><button type="button" className="small" onClick={()=>{
     const processes={...input.processes};
     if(saved)processes.plating={...saved,manual:true,excluded:false,override:initial.input.fees.plating};
     patch({fees:{...fees,plating:initial.input.fees.plating},plating:initial.input.plating,
      processes:Object.keys(processes).length?processes:undefined});
    }}>恢复原电镀参数</button></div>
   </div>
  </details>
  {settings.status}
  {!excluded&&<DeskProcessGrid key={source.id} editor={{...props,patch:patchDetails}} kind="plating" settings={settings}/>}
  {!excluded&&!!group?.rows.length&&(manual||net?
   <p className="desk-note">{manual?'当前保留手填金额。切回「按部位明细合计」后跟随明细。':''}
    {net?'核定净额已含返工。如需按首镀价测算，请在电镀设置中更改返电模型。':''}</p>:
   <PlateRun editor={props} settings={settings} rows={group.rows}/>)}
  {!excluded&&<details className="card desk-fold">
   <summary><Check size={18}/><b>复核与单独报价</b><span className="hint">核价依据及建议单价</span></summary>
   <div className="sp stack"><h2>核价依据</h2>
    <div className="desk-cols three">
     <div><small>客户配色要求</small><p>{description||source.color}</p></div>
     <div><small>报价来源</small><p>{source.filename} · {source.sheet}</p></div>
     <div><small>原电镀成本 / 副</small><h2>{yuan(source.original.plating)}</h2></div>
    </div>
    <div className="line wrap"><h2>电镀单独报价</h2><b>建议报价 / 副　{yuan(price)}</b>
     <button type="button" className="primary" onClick={()=>go('sales')}>整架业务报价</button></div>
    <PlateApproval editor={props} settings={settings}/>
   </div>
  </details>}
  <DeskNext trial={trial} go={go} next="labor"/>
 </div>;
}

const processes={
 labor:{title:'直接人工',field:'labor',label:'人工费 / 副',next:'out'},
 out:{title:'外发工序',field:'outsourcing',label:'一般外发 / 副',next:'fix'},
 fix:{title:'固定成本',field:'fixed',label:'固定费用 / 副',next:'sales'}
} as const;

export function DeskProcess(props:DeskEditorProps){
 const settings=useProcessSettings(props);
 const {tab,input,detail,patch,trial,go}=props;
 const {field,label,next}=processes[tab==='out'||tab==='fix'?tab:'labor'];
 const {fees,includeRack}=input,original=detail.initial.input.fees;
 const editor=(key:typeof field|'rack',name:string)=><SourceNumber showLabel label={name} value={fees[key]} original={original[key]}
  onChange={value=>patch({fees:{...fees,[key]:value}})}/>;
 const total=field==='fixed'?fixedWithRack(input):fees[field];
 return <div className="stack desk-page">
  {tab!=='labor'&&<div className="desk-note">{tab==='out'?'外发费用 = 一般报价 × 用量。电镀和镜片材料费单独核算。':'以下按单副固定成本计入。间接人工与直接人工分列，挂具费按本配色的计价依据计入。'}</div>}
  <DeskProcessGrid key={detail.source.id+field} kind={field} editor={props} settings={settings}/>
  <details className="card desk-fold" open={field==='fixed'||!detail.processes?.[field]}>
   <summary><Settings2 size={18}/><b>手动核定合计</b><span className="hint">人民币 · 未税 · 仅影响当前配色</span></summary>
   <div className="sp desk-cols three">
    {editor(field,label)}
    {field==='fixed'?<>
     <Field label="挂具费"><select aria-label="挂具费" value={String(includeRack)}
      onChange={e=>patch({includeRack:e.target.value==='null'?null:e.target.value==='true'})}>
      <option value="null">待确认</option><option value="true">计入</option><option value="false">不计入</option>
     </select></Field>{editor('rack','挂具单价')}
    </>:<><div><small>原表合计 / 副</small><h2>{yuan(original[field])}</h2></div><div><small>核价依据</small><p>{detail.source.sheet}</p></div></>}
   </div>
   <div className="desk-foot wrap"><button type="button" className="link small" onClick={()=>go('art')}>查看图纸与资料</button>
    <div>合计 / 副　<b>{yuan(total)}</b></div></div>
  </details>
  <DeskNext trial={trial} go={go} next={next}/>
 </div>;
}
