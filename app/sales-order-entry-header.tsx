import {useMemo, useState, type ReactNode} from 'react'
import {ArrowRight, Check, ListFilter, Search} from 'lucide-react'
import {Card} from '@/components/ui/card'
import {Badge} from '@/components/ui/badge'
import {Button} from '@/components/ui/button'
import {DatePickerInput,normalizedPickerDate,type DatePickerInputProps} from '@/components/ui/date-picker-input'
import {addSalesDays,isSampleOrder,isUrgentDelivery,manualCustomerId,orderTypes,salesEntryCustomer,styleCodes,validSalesCustomerCode,validSalesDate,type SalesOrder} from '@/lib/sales-order-entry'
import type {SalesEntryCustomer,SalesEntryData} from '@/lib/sales-order-entry-contract'
import {isTbc,pOptions} from '@/lib/sales-order-translate'
import {Field,Input} from './ui'
import {SalesEntryPicker} from './sales-order-entry-picker'

export const choices=(values:string[])=>values.map(value=>({value,label:value||'不填'}))
const styles=styleCodes.map(([value,description])=>({value,label:value+' · '+description}))
const groups=[...new Set(pOptions.map(p=>p.group))]

function SalesEntryDate({ariaLabel,value,onChange,minDate,disabled}:DatePickerInputProps) {
  const tbc=minDate!==undefined && isTbc(value)
  const normal=normalizedPickerDate(value)??value.trim()
  return <DatePickerInput ariaLabel={ariaLabel} value={tbc?'':value} minDate={minDate}
    disabled={disabled||tbc} placeholder={tbc?'TBC 待复':'YYYY-MM-DD'} selectOnFocus
    onChange={onChange} onBlur={()=>{if(normal!==value)onChange(normal)}}/>
}

export function SalesDelivery({billDate,value,urgent=false,onChange,header=false,disabled=false,invalid}:{
  billDate:string;value:string;urgent?:boolean;header?:boolean;disabled?:boolean;invalid?:boolean
  onChange:(date:string,urgent:boolean)=>void
}) {
  const waiting=isTbc(value),date=isUrgentDelivery(value)?'':value
  const checked=!waiting&&(urgent||isUrgentDelivery(value))
  const toggle=(active:boolean)=>onChange(active&&header&&!validSalesDate(date)?addSalesDays(billDate,10):waiting?'':date,active)
  const change=(next:string)=>isUrgentDelivery(next)?onChange(header?addSalesDays(billDate,10):'',true):
    isTbc(next)?onChange('TBC',false):onChange(next,checked)
  const picker=<SalesEntryDate ariaLabel={header?'默认要求交期':'本行交期'} value={date} minDate={billDate}
    disabled={disabled} onChange={change}/>
  const options=<div className={header?'absolute top-0 right-0 flex gap-3 font-semibold text-primary':'flex min-h-9 items-center gap-4 self-end'}>
    <label className="flex cursor-pointer items-center gap-1"><input type="checkbox" disabled={disabled} checked={waiting} onChange={e=>change(e.target.checked?'TBC':'')}/>TBC 待复</label>
    <label className="flex cursor-pointer items-center gap-1"><input type="checkbox" disabled={disabled} checked={checked} onChange={e=>toggle(e.target.checked)}/>加急</label>
  </div>
  return header?<>{picker}{options}</>:<>
    <div data-field="requestedDelivery" aria-invalid={invalid}><Field label="本行交期">{picker}</Field></div>
    {options}
  </>
}

export function OrderHeader({order,customerId,data,onCustomer,onChange,mode,poHint,issue}:{
  order:SalesOrder; customerId:string; data:SalesEntryData; onCustomer:(customer:SalesEntryCustomer)=>void
  onChange:(values:Partial<SalesOrder>)=>void; mode:'new'|'copy'|'revise'|'restore'; poHint?:string; issue?:string
}) {
  const customer=salesEntryCustomer(data,customerId)
  const manual=customer&&customer.id===manualCustomerId(customer.teamId,customer.customerCode)
  const teams=data.teams.filter(t=>t.manualSalespeople?.length)
  const customers=useMemo(()=>data.customers.map(c=>({value:c.id,label:c.customerCode,keywords:c.customer})),[data.customers])
  function customerOptions(query:string){
    const code=query.toUpperCase()
    const exact=customers.filter(c=>c.label===code||c.keywords?.toUpperCase()===code)
    if(exact.length)return exact
    if(!validSalesCustomerCode(code)||code.length>80){
      if(customers.some(c=>c.keywords?.toUpperCase().includes(code)))return []
      return [{value:'',label:'客户编号限 80 位字母、数字或短横线',disabled:true}]
    }
    return teams.map(t=>({value:manualCustomerId(t.id,code),label:code+' · 手填开单'+(teams.length>1?' · '+t.name:'')}))
  }
  const poLocked=mode==='revise',categoryLocked=poLocked||mode==='copy'
  const numberHelp=poLocked?'已归档，保留原号':poHint||(isSampleOrder(order.orderType)?'默认带 YB，可自填后缀':'年份和客户编号后可自填')
  const field=(key:keyof SalesOrder,label:string,content:ReactNode,required=false)=>
    <div className="field relative min-w-0" data-field={key} data-invalid={key===issue}>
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
  return <Card className="soe-section gap-0 border-border py-0">
    <header><h3>订单抬头</h3><span>以下信息会自动带入所有订单明细</span><small><b>*</b> 必填项</small></header>
    <div className="soe-fields grid grid-cols-1 gap-4 p-4.5 @[546px]:grid-cols-2 @[821px]:grid-cols-3">
      {field('customer','客户',<SalesEntryPicker aria-label="客户" value={customerId} disabled={mode!=='new'}
        options={manual?[{value:customer.id,label:customer.customerCode,keywords:'手填 · 不建档'},...customers]:customers}
        inputOptions={teams.length?customerOptions:undefined}
        placeholder={teams.length?'搜索客户或直接输入新编号':'搜索客户编号或名称'}
        onChange={id=>{const next=salesEntryCustomer(data,id);if(next)onCustomer(next)}}/>,true)}
      {pick('orderType','订单类别',choices(orderTypes.filter(t=>!categoryLocked||isSampleOrder(t)===isSampleOrder(order.orderType))),true)}
      {pick('styleCode','类别代码',styles,true)}
      {field('po','生产单号',<Input aria-label="生产单号" aria-describedby="soe-po-help" aria-invalid={issue==='po'}
        readOnly={poLocked} disabled={!customer} value={order.po} maxLength={256} placeholder="选择客户后预填"
        onChange={e=>onChange({po:e.target.value})}
        onBlur={()=>{if(!poLocked&&order.po!==order.po.trim())onChange({po:order.po.trim()})}}/>,true)}
      {pick('salesperson','业务员',choices(customer?.salespeople||[]),true)}
      {field('billDate','单据日期',<SalesEntryDate ariaLabel="单据日期" value={order.billDate} onChange={billDate=>onChange({billDate})}/>,true)}
      <div className="field relative min-w-0"><span>订单币种</span><Input aria-label="订单币种" readOnly value="USD · 美元"/></div>
      {pick('customerGrade','客户等级',choices(['AAA','AA','A','B','']))}
      {pick('qualityGrade','品质等级',choices(['3Q+','3Q','2Q','1Q','Q','']))}
      {input('customerPo','客户原 PO','有客户原 PO 时填写')}
      {field('deliveryDate','默认要求交期',<SalesDelivery header billDate={order.billDate} value={order.deliveryDate}
        urgent={order.urgent} onChange={(deliveryDate,urgent)=>onChange({deliveryDate,urgent})}/>)}
      {input('collection','Collection / 系列','如 2026 AW')}
    </div>
    {!customers.length&&!teams.length && <p className="error sticky top-1 z-10">当前范围没有已编号的授权客户，请核对客户责任清单和工作组。</p>}
  </Card>
}

export function HeaderPicker({enabled,selected,ready,onSelect,onConfirm,onEdit}:{
  enabled:boolean; selected:string[]; ready:boolean; onSelect:(codes:string[])=>void; onConfirm:()=>void; onEdit:()=>void
}) {
  const [query,setQuery]=useState('')
  const filter=query.trim().toLowerCase()
  const toggle=(code:string)=>onSelect(pOptions.filter(p=>p.code===code?!selected.includes(code):selected.includes(p.code)).map(p=>p.code))
  const start=<Button disabled={!enabled} onClick={onConfirm}>开始填表<ArrowRight/></Button>
  return <Card className="soe-section gap-0 border-border py-0">
    <header><h3>选择表头 <Badge variant="secondary">{selected.length} 个颜色列</Badge></h3><span>固定列始终保留，只需勾选这张单要用的颜色和工艺列</span>
      <div className="row-actions min-w-0">
        {enabled && !ready && <div className="search max-w-full"><Search size={15}/><Input aria-label="搜索表头" placeholder="搜索 P 编号或中英文名称" value={query} onChange={e=>setQuery(e.target.value)}/></div>}
        {ready?<Button variant="outline" size="sm" onClick={onEdit}><ListFilter/>调整表头</Button>:start}
      </div>
    </header>
    {!enabled?<div className="soe-hint"><span>请先选择客户和订单类别</span></div>:<>
      {!ready && <div className="soe-groups divide-y divide-border px-4.5 py-1">
        {groups.map(group=>{
          const fields=pOptions.filter(p=>p.group===group && [p.en,p.zh,p.code,p.group].some(t=>t.toLowerCase().includes(filter)))
          return fields.length>0 && <div key={group} className="grid gap-2 py-3 @[821px]:grid-cols-[8rem_1fr]">
            <h4 className="font-semibold leading-7">{group}</h4><div className="row-actions min-w-0">
            {fields.map(p=><Button key={p.code} size="sm" variant={selected.includes(p.code)?'secondary':'outline'} title={p.en} aria-pressed={selected.includes(p.code)} onClick={()=>toggle(p.code)}>
              <small className="tabular-nums">{p.code}</small>{p.zh}{selected.includes(p.code)&&<Check size={13}/>}
            </Button>)}
          </div></div>
        })}
      </div>}
      <div className="row-actions min-w-0 border-t border-border px-4.5 py-4">{selected.length?pOptions.filter(p=>selected.includes(p.code)).map(p=><Badge variant="secondary" key={p.code} title={p.code+' · '+p.en}>{p.zh}</Badge>):<span>未选工艺列，可直接使用基础表头。</span>}
        {!ready && selected.length>0 && <Button variant="ghost" size="sm" onClick={()=>onSelect([])}>清空选择</Button>}
      </div>
    </>}
  </Card>
}
