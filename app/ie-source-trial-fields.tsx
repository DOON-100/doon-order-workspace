'use client';

import {useState} from 'react';
import {Button} from '@/components/ui/button';
import type {IeSourceDetail,IeSourceFees,IeSourceInput,IeSourcePlating,IeSourcePrice,IeSourceTrial} from '@/lib/ie-quote-source';
import {money,SourceNumber} from './ie-quote-source-shared';
import {Choice,Field,Input} from './ui';

type TrialProps={
 detail:IeSourceDetail;input:IeSourceInput;trial?:IeSourceTrial;
 patch:(change:Partial<IeSourceInput>)=>void;
};
const display=(value:number|null|undefined)=>value==null?null:Number(value.toFixed(6));
const displayAmount=(value:number|null|undefined,suffix='')=>value==null?'待核':money.format(value)+suffix;

export function PriceField({label,currency,stage,price,calculated,onChange,desk=false}:{
 desk?:boolean;
 label:string;currency:IeSourcePrice['currency'];stage?:'final';price:IeSourcePrice|null;
 calculated:number|null|undefined;onChange:(value:IeSourcePrice|null)=>void;
}){
 const [cleared,setCleared]=useState(false);
 const manual=price?.currency===currency&&price.stage===stage;
 return <div className="ieq-source-number">
  <Field label={label}>
   <div className="ieq-manual-number">
    <Input aria-label={label} type="number" min={0} step="any" placeholder={cleared?'留空恢复建议价':'待核'}
     value={cleared?'':manual?price.unitPrice:desk&&calculated!=null?calculated.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false}):display(calculated)??''}
     onFocus={event=>event.target.select()} onBlur={()=>setCleared(false)}
     onChange={event=>{
      const empty=event.target.value==='';
      setCleared(empty);
      onChange(empty?null:{currency,unitPrice:event.target.valueAsNumber,...(stage?{stage}:{})});
     }}/>
    {manual&&<Button size="icon-xs" variant="ghost" aria-label={label+'恢复建议价'} title="恢复按比例报价"
     onClick={()=>onChange(null)}>↺</Button>}
   </div>
  </Field>
  {manual&&<small className="ieq-source-delta">手动指定</small>}
 </div>;
}

function CostFields({input,detail,patch}:TrialProps){
 const {fees,plating:p}=input,initial=(detail.initial??detail).input;
 const setPlating=(fields:Partial<IeSourcePlating>)=>patch({plating:{...p,...fields}});
 const fee=(key:keyof IeSourceFees,label:string)=>
  <SourceNumber showLabel label={label} original={initial.fees[key]} value={fees[key]}
   onChange={value=>patch({fees:{...fees,[key]:value}})}/>;
 const platingField=(key:'yieldPercent'|'rework'|'extra'|'scrap',label:string)=>
  <SourceNumber showLabel label={label} original={initial.plating[key]} value={p[key]}
   onChange={value=>setPlating({[key]:value})}/>;
 return <>
  <div className="ieq-form-grid ieq-source-grid">
   <SourceNumber showLabel label="数量" value={input.quantity} original={initial.quantity} onChange={quantity=>patch({quantity})}/>
   {fee('lossPercent','材料损耗率（%）')}
   {fee('labor','人工费')}
   {fee('outsourcing','一般外发')}
   {fee('fixed','固定费用')}
   {fee('plating',p.mode==='net'?'电镀净额':'首镀单价')}
   <Field label="挂具费">
    <Choice label="挂具费" value={String(input.includeRack)} onChange={v=>patch({includeRack:v==='null'?null:v==='true'})}
     options={[{value:'null',label:'待确认'},{value:'true',label:'计入'},{value:'false',label:'不计入'}]}/>
   </Field>
   {fee('rack','挂具单价')}
   {p.mode!=='net'&&<Field label="电镀方案">
    <Choice label="电镀方案" value={p.mode} onChange={mode=>setPlating({mode:mode as IeSourcePlating['mode']})}
     options={[{value:'pending',label:'待定'},{value:'once',label:'单次返电'},{value:'repeat',label:'循环返电'}]}/>
   </Field>}
   {(p.mode==='once'||p.mode==='repeat')&&<>
    {platingField('yieldPercent','良率（%）')}
    {platingField('rework','单次返工合计')}
    {platingField('extra','整单附加费')}
    {platingField('scrap','整单报废费')}
   </>}
  </div>
 </>;
}

export function TrialFields(props:TrialProps){
 const {input,detail,patch,trial}=props;
 const {sale,amounts}=trial??{};
 const {priceOverride:price,pricingBasis}=input;
 const markup=pricingBasis==='markup';
 const original=detail.initial??detail,initial=original.input;
 const {historyPrice,tooling}=detail.source;
 const matchesHistory=historyPrice&&price?.stage==='final'&&price.currency===historyPrice.currency&&price.unitPrice===historyPrice.unitPrice;
 const manual=price?(price.currency==='CNY'?'人民币':'美元')+(price.stage==='final'?'最终报价':'折前单价'):null;
 const changePrice=(priceOverride:IeSourcePrice|null)=>patch({priceOverride});
 const summary=[
  ['工程成本（元 / 副）',displayAmount(amounts?.cost)],
  ['建议单价（元 / 副）',displayAmount(sale?.targetCny)],
  ['每副毛利（元）',displayAmount(sale?.grossProfit)],
  ['实际毛利率',displayAmount(sale?.grossMarginPercent,'%')],
 ];
 return <>
  <div className="ieq-record-context ieq-source-summary" aria-live="polite">
   {summary.map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}
  </div>
  <div className="row-actions ieq-trial-heading">
   <h3>报价试算</h3>
   <span className={'ieq-pill '+(manual?'warning':'neutral')}>{manual?'手动指定'+manual:markup?'按成本加价率':'按目标毛利率'}</span>
   {manual&&<Button size="sm" variant="outline" onClick={()=>changePrice(null)}>恢复建议价</Button>}
  </div>
  {historyPrice&&<div className="row-actions ieq-source-history">
   <span>历史人工单价　<strong>{displayAmount(historyPrice.unitPrice)} {historyPrice.currency} / 副</strong></span>
   <Button size="sm" variant="outline" disabled={!!matchesHistory}
    onClick={()=>changePrice({...historyPrice,stage:'final'})}>采用历史单价</Button>
   <span className="muted">{matchesHistory?'最终报价与历史单价一致':'仅供参考，采用后作为该币种的最终报价。'}</span>
  </div>}
  <div className="ieq-form-grid ieq-source-grid">
   <SourceNumber showLabel label="目标毛利率（%）" original={markup?display(sale?.targetMarginPercent):initial.marginPercent}
    value={markup?display(sale?.targetMarginPercent):input.marginPercent}
    onChange={marginPercent=>patch({pricingBasis:'margin',marginPercent,markupPercent:null,priceOverride:null})}/>
   <SourceNumber showLabel label="成本加价率（%）" original={display(markup?original.trial.sale.targetMarkupPercent:sale?.targetMarkupPercent)}
    value={markup?input.markupPercent:display(sale?.targetMarkupPercent)}
    onRestore={()=>patch({pricingBasis:initial.pricingBasis,marginPercent:initial.marginPercent,markupPercent:null,priceOverride:null})}
    onChange={markupPercent=>patch({pricingBasis:'markup',markupPercent,priceOverride:null})}/>
   <SourceNumber showLabel label="折扣优惠（%）" original={initial.discountPercent}
    value={input.discountPercent} onChange={discountPercent=>patch({discountPercent})}/>
   <SourceNumber showLabel label="美元汇率" original={initial.fx} value={input.fx} onChange={fx=>patch({fx})}/>
   <PriceField label="折前单价（元）" currency="CNY" price={price} calculated={sale?.unitCny} onChange={changePrice}/>
   <PriceField label="折前单价（美元）" currency="USD" price={price} calculated={sale?.unitUsd} onChange={changePrice}/>
   <PriceField label="最终报价（元）" currency="CNY" stage="final" price={price} calculated={amounts?.cny} onChange={changePrice}/>
   <PriceField label="最终报价（美元）" currency="USD" stage="final" price={price} calculated={amounts?.usd} onChange={changePrice}/>
  </div>
  <p className="ieq-help">优惠 10% 即九折。{manual?'保留手填金额和币种，修改任一核算比例或清空手填价可恢复自动报价。':'修改毛利率或加价率，另一项自动换算。也可直接改折前单价或最终报价。'}</p>
  <div className="row-actions ieq-trial-heading"><h3>成本明细</h3><span className="muted">人民币元 / 副，整单费用另标</span></div>
  <CostFields {...props}/>
  {input.quantity!==null&&<p className="ieq-help">
   {detail.source.basisOnly?'基准量':'产品'}小计（{input.quantity} 副）　{displayAmount(sale?.productCny,' 元')}　/　{displayAmount(sale?.productUsd,' 美元')}。
   各币种最终单价取两位小数后乘数量，不含单列模具费。
  </p>}
  {tooling?.mode==='separate'&&<>
   <div className="row-actions ieq-trial-heading"><h3>单列模具费</h3><span className="muted">整单收取一次，不计入产品成本或毛利。</span></div>
   <div className="ieq-form-grid ieq-source-grid">
    <SourceNumber showLabel label="单列模具费（元）" original={initial.toolingCny} value={input.toolingCny}
     onChange={toolingCny=>patch({toolingCny})}/>
    <div className="ieq-record-context ieq-source-totals" aria-live="polite">
     <div><span>单列模具费（美元）</span><strong>{displayAmount(sale?.toolingUsd)}</strong></div>
     <div><span>含模具费合计（元）</span><strong>{displayAmount(sale?.totalCny)}</strong></div>
     <div><span>含模具费合计（美元）</span><strong>{displayAmount(sale?.totalUsd)}</strong></div>
    </div>
   </div>
  </>}
  {!!detail.derived.length&&<p className="ieq-help">初始试算参考 · {detail.derived.join('，')}。仅用于核对。</p>}
 </>;
}
