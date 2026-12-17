import type {DeliveryDateEvidence} from './delivery-date-evidence';
import type {Order} from './domain';
import {active,dateValue,normalizeOwnerLabel,outstanding,ownerLabel,promisedDue} from './ledger';

export const deliveryDashboardLabels={
 'customer-overdue':'客户交期逾期',
 'customer-pending-plan':'客户已逾期 · 未排到未来',
 'customer-rescheduled':'客户已逾期 · 已重排到未来',
 'pmc-overdue':'PMC 排期逾期',
 'customer-unverified':'客户交期待核实',
} as const;
export type DeliveryDashboardBucket=keyof typeof deliveryDashboardLabels;
type BucketSelection=DeliveryDashboardBucket|'all';
type DashboardScope={customer:string;owner:string;month:string};
type DeliveryDashboardMetric={orders:number;rows:number;remaining:number};
export type DeliveryDashboardRow={
 order:Order;
 customerDate:string;
 customerDateSource:string;
 pmcDate:string;
 remaining:number|null;
 customerOverdue:boolean;
 awaitingFuturePlan:boolean;
 rescheduled:boolean;
 pmcOverdue:boolean;
 customerUnverified:boolean;
};

export const deliveryDashboardColumns=['订单号','客户','款号','色号','跟单员','客户交期','客户交期依据','PMC 排期','欠数','交期风险','状态备注'] as const;

export function deliveryBusinessDate(asOf:string){
 const date=new Date(asOf);
 return Number.isFinite(date.getTime())?date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}):'';
}

export function filterDeliveryDashboardOrders(orders:readonly Order[],{customer,owner,month}:DashboardScope){
 const label=normalizeOwnerLabel(owner);
 return orders.filter(order=>active(order)&&(!customer||order.customer===customer)&&(!label||ownerLabel(order)===label)&&(!month||promisedDue(order).startsWith(month)));
}

export function deliveryDashboardRows(orders:readonly Order[],asOf:string,evidence:Readonly<Record<string,DeliveryDateEvidence>>={}):DeliveryDashboardRow[]{
 const day=deliveryBusinessDate(asOf);
 return orders.filter(active).map(order=>{
  const customerDate=evidence[order.id]?.date||'';
  const customerDateSource=evidence[order.id]?.source||'缺少可核实的客户交期来源';
  const pmcDate=dateValue(order.plannedDate);
  const debt=outstanding(order);
  const remaining=debt===null?null:Math.max(0,debt);
  const hasDebt=remaining!==null&&remaining>0;
  const customerOverdue=hasDebt&&!!customerDate&&customerDate<day;
  const rescheduled=customerOverdue&&pmcDate>day;
  return {order,customerDate,customerDateSource,pmcDate,remaining,customerOverdue,rescheduled,
   awaitingFuturePlan:customerOverdue&&!rescheduled,
   pmcOverdue:hasDebt&&!!pmcDate&&pmcDate<day,
   customerUnverified:!customerDate};
 });
}

const belongsTo:Record<DeliveryDashboardBucket,(row:DeliveryDashboardRow)=>boolean>={
 'customer-overdue':row=>row.customerOverdue,
 'customer-pending-plan':row=>row.awaitingFuturePlan,
 'customer-rescheduled':row=>row.rescheduled,
 'pmc-overdue':row=>row.pmcOverdue,
 'customer-unverified':row=>row.customerUnverified,
};
const buckets=Object.keys(deliveryDashboardLabels) as DeliveryDashboardBucket[];

export function filterDeliveryDashboardRows(rows:DeliveryDashboardRow[],bucket:BucketSelection){
 return bucket==='all'?rows:rows.filter(belongsTo[bucket]);
}

export function deliveryDashboardMetrics(rows:DeliveryDashboardRow[]){
 return Object.fromEntries(buckets.map(bucket=>{
  const selected=filterDeliveryDashboardRows(rows,bucket);
  return [bucket,{
   orders:new Set(selected.map(({order})=>order.orderNo||order.id)).size,
   rows:selected.length,
   remaining:selected.reduce((sum,row)=>sum+(row.remaining??0),0),
  }];
 })) as Record<DeliveryDashboardBucket,DeliveryDashboardMetric>;
}

export function deliveryDashboardRiskLabels(row:DeliveryDashboardRow){
 const labels=[
  row.awaitingFuturePlan?deliveryDashboardLabels['customer-pending-plan']:'',
  row.rescheduled?deliveryDashboardLabels['customer-rescheduled']:'',
  row.pmcOverdue?deliveryDashboardLabels['pmc-overdue']:'',
  row.customerUnverified?deliveryDashboardLabels['customer-unverified']:'',
  row.remaining===null?'欠数待核对':'',
 ];
 return labels.filter(Boolean).join(' · ')||'—';
}

export function deliveryDashboardColumnValues(row:DeliveryDashboardRow){
 const {order}=row;
 return [order.orderNo,order.customer,order.drawing,order.color,ownerLabel(order),row.customerDate,row.customerDateSource,row.pmcDate,row.remaining,deliveryDashboardRiskLabels(row),order.notes];
}
