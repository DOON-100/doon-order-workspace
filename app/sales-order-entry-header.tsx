import {useMemo, useState, type ReactNode} from 'react'
import {ArrowRight, Check, ListFilter, Search, X} from 'lucide-react'
import {Card} from '@/components/ui/card'
import {Badge} from '@/components/ui/badge'
import {Button} from '@/components/ui/button'
import {DatePickerInput,normalizedPickerDate,type DatePickerInputProps} from '@/components/ui/date-picker-input'
import {addSalesDays,customerGrades,isSampleOrder,isSalesEntryAccount,isUrgentDelivery,optionalColumnDefinitions,orderTypes,qualityGrades,salesEntryCustomer,styleCodes,validSalesDate,type SalesLine,type SalesOrder} from '@/lib/sales-order-entry'
import type {SalesEntryCustomer,SalesEntryData} from '@/lib/sales-order-entry-contract'
import {isTbc,pOptions} from '@/lib/sales-order-translate'
import {Field,Input} from './ui'
import {SalesEntryPicker} from './sales-order-entry-picker'

export const choices=(values:string[])=>values.map(value=>({value,label:value||'不填'}))
const styles=styleCodes.map(([value,description])=>({value,label:value+' · '+description}))
const basic=optionalColumnDefinitions.map(({field,zh,en})=>({code:field,zh,en,group:'基础信息'}))
const headers=[...basic,...pOptions]
const groups=[...new Set(headers.map(p=>p.group))]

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
  const customers=useMemo(()=>data.customers.filter(isSalesEntryAccount).map(c=>({value:c.id,label:c.customerCode,keywords:c.customer})),[data.customers])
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
      {field('customer','客户',<SalesEntryPicker aria-label="客户" value={customerId} options={customers} disabled={mode!=='new'||!customers.length}
        placeholder="搜索客户编号或名称" emptyText="未找到客户，请先在客户管理中建档。"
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
      {pick('customerGrade','客户等级',choices(customerGrades))}
      {pick('qualityGrade','品质等级',choices(qualityGrades))}
      {input('customerPo','客户原 PO','有客户原 PO 时填写')}
      {field('deliveryDate','默认要求交期',<SalesDelivery header billDate={order.billDate} value={order.deliveryDate}
        urgent={order.urgent} onChange={(deliveryDate,urgent)=>onChange({deliveryDate,urgent})}/>)}
      {input('collection','Collection / 系列','如 2026 AW')}
    </div>
    {!customers.length&&<p role="status" className="soe-hint">暂无可选客户，请核对工作组或到“客户管理”建档并填写客户编号。</p>}
  </Card>
}

export function HeaderPicker({enabled,selected,lines,ready,onSelect,onConfirm,onEdit}:{
  enabled:boolean; selected:string[]; lines:SalesLine[]; ready:boolean; onSelect:(codes:string[])=>void; onConfirm:()=>void; onEdit:()=>void
}) {
  const [query,setQuery]=useState('')
  const [warning,setWarning]=useState('')
  const filter=query.trim().toLowerCase()
  const chosen=headers.filter(p=>selected.includes(p.code))
  const basicCount=basic.filter(p=>selected.includes(p.code)).length
  function select(next:string[]){
    for(const {code,zh} of basic){
      if(!selected.includes(code)||next.includes(code))continue
      const count=lines.filter(line=>line[code]?.trim()).length
      if(count)return setWarning(zh+' 列已有 '+count+' 行数据，请先清空该列内容，再取消此表头。')
    }
    setWarning('')
    onSelect(next)
  }
  const toggle=(code:string)=>select(headers.filter(p=>p.code===code?!selected.includes(code):selected.includes(p.code)).map(p=>p.code))
  const start=<Button disabled={!enabled} onClick={()=>{setWarning('');setQuery('');onConfirm()}}>开始填表<ArrowRight/></Button>
  return <Card className="soe-section gap-0 border-border py-0">
    <header><h3>选择表头 <Badge variant="secondary">基础列 {basicCount} 个</Badge> <Badge variant="secondary">工艺列 {selected.length-basicCount} 个</Badge></h3><span>勾选本单需要的基础信息和工艺列，可全部不选。</span>
      <div className="row-actions min-w-0">
        {enabled && !ready && <div className="search max-w-full"><Search size={15}/><Input aria-label="搜索表头" placeholder="搜索 P 编号或中英文名称" value={query} onChange={e=>setQuery(e.target.value)}/></div>}
        {ready?<Button variant="outline" size="sm" onClick={onEdit}><ListFilter/>调整表头</Button>:start}
      </div>
    </header>
    {!enabled?<div className="soe-hint"><span>请先选择客户和订单类别</span></div>:<>
      {warning&&!ready&&<p className="error mx-4" role="alert">{warning}</p>}
      {!ready && <div className="soe-groups divide-y divide-border px-4.5 py-1">
        {groups.map(group=>{
          const fields=headers.filter(p=>p.group===group && [p.en,p.zh,p.code,p.group].some(t=>t.toLowerCase().includes(filter)))
          return fields.length>0 && <div key={group} className="grid gap-2 py-3 @[821px]:grid-cols-[8rem_1fr]">
            <h4 className="font-semibold leading-7">{group}</h4><div className="row-actions min-w-0">
            {fields.map(p=><Button key={p.code} size="sm" variant={selected.includes(p.code)?'secondary':'outline'} title={p.en} aria-pressed={selected.includes(p.code)} onClick={()=>toggle(p.code)}>
              {p.group!=='基础信息'&&<small className="tabular-nums">{p.code}</small>}{p.zh}{selected.includes(p.code)&&<Check size={13}/>}
            </Button>)}
          </div></div>
        })}
      </div>}
      <div className="row-actions min-w-0 border-t border-border px-4.5 py-4">{chosen.length?chosen.map(p=>
        ready?<Badge variant="secondary" key={p.code} title={p.en}>{p.zh}</Badge>:
          <Button key={p.code} size="xs" variant="secondary" aria-label={'取消选择'+p.zh} title={p.en} onClick={()=>toggle(p.code)}>{p.zh}<X/></Button>
      ):<span>当前仅使用固定表头。</span>}
        {!ready && selected.length>0 && <Button variant="ghost" size="sm" onClick={()=>select([])}>清空选择</Button>}
      </div>
    </>}
  </Card>
}
