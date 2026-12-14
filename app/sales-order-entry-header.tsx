import {useMemo, useState, type ReactNode} from 'react'
import {ArrowRight, Check, ListFilter, Search} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {DatePickerInput,normalizedPickerDate} from '@/components/ui/date-picker-input'
import {Input} from '@/components/ui/input'
import {addSalesDays,isUrgentDelivery,orderTypes,styleCodes,validSalesDate,type SalesOrder} from '@/lib/sales-order-entry'
import type {SalesEntryCustomer,SalesEntryData} from '@/lib/sales-order-entry-contract'
import {isTbc,pOptions} from '@/lib/sales-order-translate'
import {SalesEntryPicker} from './sales-order-entry-picker'

export const choices=(values:string[])=>values.map(value=>({value,label:value||'不填'}))
const styles=styleCodes.map(([value,description])=>({value,label:value+' · '+description}))
const groups=[...new Set(pOptions.map(p=>p.group))]

export function SalesEntryDate({label,value,onChange,minDate,disabled=false}:{
  label:string;value:string;onChange:(value:string)=>void;minDate?:string;disabled?:boolean
}) {
  const tbc=minDate!==undefined && isTbc(value)
  const normal=normalizedPickerDate(value)??value.trim()
  return <DatePickerInput ariaLabel={label} value={tbc?'':value} minDate={minDate}
    disabled={disabled||tbc} placeholder={tbc?'TBC 待复':'YYYY-MM-DD'} selectOnFocus
    onChange={onChange} onBlur={()=>{if(normal!==value)onChange(normal)}}/>
}

export function OrderHeader({order,customerId,data,onCustomer,onChange,locked,poLocked,poHint,issue}:{
  order:SalesOrder; customerId:string; data:SalesEntryData; onCustomer:(customer:SalesEntryCustomer)=>void
  onChange:(values:Partial<SalesOrder>)=>void; locked:boolean; poLocked:boolean; poHint?:string; issue?:string
}) {
  const customers=useMemo(()=>data.customers.map(c=>({value:c.id,label:c.customerCode,keywords:c.customer})),[data.customers])
  const customer=data.customers.find(c=>c.id===customerId)
  const waiting=isTbc(order.deliveryDate)
  const urgent=!waiting&&(!!order.urgent||isUrgentDelivery(order.deliveryDate))
  function changeDelivery(value:string) {
    if(isTbc(value)) return onChange({deliveryDate:'TBC',urgent:false})
    if(isUrgentDelivery(value)) return onChange({deliveryDate:addSalesDays(order.billDate,10),urgent:true})
    onChange({deliveryDate:value,urgent})
  }
  const numberHelp=poLocked?'已归档，保留原号':poHint||(order.po.endsWith('-')?'请在末尾补填序号':'年份-客户编号-序号')
  const field=(key:keyof SalesOrder,label:string,content:ReactNode,required=false)=>
    <div className="soe-field" data-field={key} data-invalid={key===issue}>
      <span>{label}{['customerPo','collection','deliveryDate'].includes(key)?'（选填）':''}{required && <b> *</b>}
        {key==='po'&&<small id="soe-po-help">　{numberHelp}</small>}</span>{content}
    </div>
  const pick=(key:keyof SalesOrder,label:string,options:ReturnType<typeof choices>,required=false)=>
    field(key,label,<SalesEntryPicker aria-label={label} options={options} value={String(order[key]??'')}
      placeholder={required?'请选择'+label:undefined} disabled={key==='salesperson'&&!customer}
      onChange={value=>onChange({[key]:value})}/>,required)
  const input=(key:keyof SalesOrder,label:string,placeholder:string)=>
    field(key,label,<Input aria-label={label} placeholder={placeholder} maxLength={256}
      value={String(order[key]??'')} onChange={e=>onChange({[key]:e.target.value})}/>)
  return <section className="soe-section">
    <header><h3>订单抬头</h3><span>以下信息会自动带入所有订单明细</span><small><b>*</b> 必填项</small></header>
    <div className="soe-fields">
      {field('customer','客户',<SalesEntryPicker aria-label="客户" value={customerId} options={customers} disabled={locked}
        placeholder="搜索客户编号或名称" onChange={id=>onCustomer(data.customers.find(c=>c.id===id)!)}/>,true)}
      {pick('orderType','订单类别',choices(orderTypes.filter(t=>!locked||t.startsWith(order.orderType.slice(0,2)))),true)}
      {pick('styleCode','类别代码',styles,true)}
      {field('po','生产单号',<Input aria-label="生产单号" aria-describedby="soe-po-help" aria-invalid={issue==='po'}
        readOnly={poLocked} disabled={!customer} value={order.po} maxLength={256} placeholder="选择客户后预填"
        onChange={e=>onChange({po:e.target.value.trim()})}/>,true)}
      {pick('salesperson','业务员',choices(customer?.salespeople||[]),true)}
      {field('billDate','单据日期',<SalesEntryDate label="单据日期" value={order.billDate} onChange={billDate=>onChange({billDate})}/>,true)}
      <div className="soe-field"><span>订单币种</span><Input aria-label="订单币种" readOnly value="USD · 美元"/></div>
      {pick('customerGrade','客户等级',choices(['AAA','AA','A','B','']))}
      {pick('qualityGrade','品质等级',choices(['3Q+','3Q','2Q','1Q','Q','']))}
      {input('customerPo','客户原 PO','有客户原 PO 时填写')}
      {field('deliveryDate','默认要求交期',<div className="soe-due">
        <SalesEntryDate label="默认要求交期" minDate={order.billDate} value={isUrgentDelivery(order.deliveryDate)?'':order.deliveryDate}
          onChange={changeDelivery}/>
        <div className="soe-due-checks">
          <label><input type="checkbox" checked={waiting} onChange={e=>changeDelivery(e.target.checked?'TBC':'')}/>TBC 待复</label>
          <label><input type="checkbox" checked={urgent} onChange={e=>onChange({
            urgent:e.target.checked,
            deliveryDate:e.target.checked
              ?(validSalesDate(order.deliveryDate)?order.deliveryDate:addSalesDays(order.billDate,10))
              :(isUrgentDelivery(order.deliveryDate)?'':order.deliveryDate)
          })}/>加急</label>
        </div>
      </div>)}
      {input('collection','Collection / 系列','如 2026 AW')}
    </div>
    {!customers.length && <p className="soe-warning">当前范围没有已编号的授权客户，请核对客户责任清单和工作组。</p>}
  </section>
}

export function HeaderPicker({enabled,selected,ready,onSelect,onConfirm,onEdit}:{
  enabled:boolean; selected:string[]; ready:boolean; onSelect:(codes:string[])=>void; onConfirm:()=>void; onEdit:()=>void
}) {
  const [query,setQuery]=useState('')
  const filter=query.trim().toLowerCase()
  const toggle=(code:string)=>onSelect(pOptions.filter(p=>p.code===code?!selected.includes(code):selected.includes(p.code)).map(p=>p.code))
  const start=<Button disabled={!enabled} onClick={onConfirm}>开始填表<ArrowRight/></Button>
  return <section className="soe-section">
    <header><h3>选择表头 <em>{selected.length} 个颜色列</em></h3><span>固定列始终保留，只需勾选这张单要用的颜色和工艺列</span>
      <div className="soe-actions">
        {enabled && !ready && <div className="soe-search"><Search size={15}/><Input aria-label="搜索表头" placeholder="搜索 P 编号或中英文名称" value={query} onChange={e=>setQuery(e.target.value)}/></div>}
        {ready?<Button variant="outline" size="sm" onClick={onEdit}><ListFilter/>调整表头</Button>:start}
      </div>
    </header>
    {!enabled?<div className="soe-wait"><span>请先选择客户和订单类别</span></div>:<>
      {!ready && <div className="soe-groups">
        {groups.map(group=>{
          const fields=pOptions.filter(p=>p.group===group && [p.en,p.zh,p.code,p.group].some(t=>t.toLowerCase().includes(filter)))
          return fields.length>0 && <div key={group}><h4>{group}</h4><div>
            {fields.map(p=><button key={p.code} title={p.en} aria-pressed={selected.includes(p.code)} onClick={()=>toggle(p.code)}>
              <small>{p.code}</small>{p.zh}{selected.includes(p.code)&&<Check size={13}/>}
            </button>)}
          </div></div>
        })}
      </div>}
      <div className="soe-selection">{selected.length?pOptions.filter(p=>selected.includes(p.code)).map(p=><em key={p.code} title={p.code+' · '+p.en}>{p.zh}</em>):<span>未选工艺列，可直接使用基础表头。</span>}
        {!ready && selected.length>0 && <Button variant="ghost" size="sm" onClick={()=>onSelect([])}>清空选择</Button>}
      </div>
    </>}
  </section>
}
