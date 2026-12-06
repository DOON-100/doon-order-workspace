import {orderPiDay,orderPiDue,orderPiDueInfo} from './ar-order-pi-due';
export {orderPiDay,orderPiDue,orderPiDueInfo} from './ar-order-pi-due';
import {all,canRead,clean,indexReadState,readStateIndexToken,recordById,type CustomerAccount,type Entity,type Member,type Order,type State} from './domain';
import {arModuleAccess,arModuleActor,arModuleAdmin,arModuleCustomerAllowed,arModuleRecordAllowed} from './ar-module-access';
import {assignedServiceCustomer,serviceOrderCustomerKeys} from './service-workspace';
import {activePaymentTerm} from './payment-terms';
import {piClaimKind,piClaimState,piReceived} from './ar-order-pi-cash';

export const orderPiKinds=['order','kingdee_sales_draft','sales_order_source'] as const;
export const orderPiEntities=[{id:'doon_cn',name:'深圳度昂'},{id:'moni_cn',name:'魔你'},{id:'doon_hk',name:'香港度昂'},{id:'doon_jp',name:'日本公司'}] as const;
export const orderPiCurrencies=['CNY','USD','HKD','EUR','GBP','JPY','AUD','CAD'] as const;
export const orderPiRules=[
 {id:'cash',name:'现金／立即付',trigger:'sent',days:0},
 ...[30,45,60].map(days=>({id:'ship'+days,name:'本批出货后 '+days+' 天',trigger:'shipment',days})),
 ...[30,45,60].map(days=>({id:'complete'+days,name:'出齐后 '+days+' 天',trigger:'completed',days})),
 {id:'fixed',name:'固定付款日（需管理员确认）',trigger:'fixed',days:0},
];
const key=(value:unknown)=>clean(value).toLowerCase();
export const orderPiToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function orderPiCustomer(s:State,m:Member,id:string){const c=recordById(s,id,'customer_account') as CustomerAccount|undefined;return c&&arModuleCustomerAllowed(s,m,id)&&assignedServiceCustomer(s,arModuleActor(s,m),c)?c:undefined;}
export function orderPiWritable(s:State,m:Member){const access=arModuleAccess(s,m);return access.allowed&&!access.readOnly&&(access.admin||['sales','clerk','pmc'].includes(arModuleActor(s,m).role));}
export function orderPiVisible(s:State,m:Member,r:Entity){const a=arModuleAccess(s,m);return a.allowed&&(a.admin||a.teamIds.includes(r.teamId)&&arModuleCustomerAllowed(s,m,r.customerId));}
/** Only unique exact customer identities are joined. A missing code is never guessed. */
const sourceCustomerIndexes=new WeakMap<object,Map<string,CustomerAccount[]>>();
export function orderPiSourceCustomer(s:State,r:Entity){const view=readStateIndexToken(s)?s:indexReadState({...s,records:s.records.slice()}),token=readStateIndexToken(view)!;let index=sourceCustomerIndexes.get(token);if(!index){index=new Map();for(const c of all(view,'customer_account') as CustomerAccount[])for(const value of serviceOrderCustomerKeys(view,c)){const k=key(value);if(!k)continue;const matches=index.get(k)||[];if(!matches.some(a=>a.id===c.id))matches.push(c);index.set(k,matches);}sourceCustomerIndexes.set(token,index);}const matches=index.get(key(r.customer))||[];return matches.length===1?matches[0]:undefined;}
export function orderPiSource(s:State,m:Member,kind:string,id:string,customerId:string){
 if(!orderPiKinds.includes(kind as any))return null;const r=recordById(s,id,kind),c=orderPiCustomer(s,m,customerId);if(!r||!c||orderPiSourceCustomer(s,r)?.id!==c.id)return null;
 if(kind==='order'&&(!canRead(m,r as Order)||r.lifecycle==='archived'||r.sourceStatus==='已取消'))return null;
 if(kind==='kingdee_sales_draft'&&(r.status!=='uploaded'||!r.remoteNumber))return null;
 if(!arModuleRecordAllowed(s,m,{...r,customerId}))return null;
 let currency='',quantity:number|null=null,amountCents:number|null=null;
 if(kind==='order')quantity=Number.isFinite(r.quantity)?r.quantity:null;
 if(kind==='sales_order_source')quantity=r.source?.lines?.reduce((n:number,l:Entity)=>n+l.quantity,0)??null;
 if(kind==='kingdee_sales_draft'){
  const currencies:Record<string,string>={'美元':'USD','人民币':'CNY','港币':'HKD','欧元':'EUR','日元':'JPY','英镑':'GBP'};currency=currencies[clean(r.inputs?.currencyName)]||clean(r.inputs?.currencyName).toUpperCase();if(!orderPiCurrencies.includes(currency as any))currency='';
  const raw=String(r.validation?.grossAmount??'');if(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(raw)){const [whole,decimal='']=raw.split('.');amountCents=Number(whole)*100+Number(decimal.padEnd(2,'0'));}
  const q=String(r.validation?.totalQuantity??'');if(/^\d+(?:\.\d+)?$/.test(q))quantity=Number(q);
 }
 return {id:r.id,kind:r.kind,version:r.version||1,customerId:c.id,orderNo:clean(kind==='kingdee_sales_draft'?r.remoteNumber:r.orderNo),customerPO:clean(r.customerPO||r.inputs?.customerPO||r.source?.customerPO),currency,quantity,amountCents,label:kind==='kingdee_sales_draft'?'金蝶已上传订单':kind==='sales_order_source'?'销售原单':'中台订单',sourceTeamId:clean(r.teamId)};
}
export function orderPiTerm(s:State,code:string){
 const standard=orderPiRules.find(r=>r.id===code);if(standard)return {...standard,source:'standard',version:1};
 const [prefix,id,stageId]=code.split('|');if(prefix!=='approved')return null;const term=activePaymentTerm(s,id),stage=term?.bulk.find(t=>t.id===stageId);if(!term||!stage)return null;
 const triggers={issue:stage.days===0?'sent':'issue',before_shipment:'before',after_shipment:'shipment',shipment_month_end:'month_end'};
 return {id:code,name:term.name+' · '+stage.label,trigger:triggers[stage.trigger],days:stage.days,source:'approved',version:term.version,sourceTermId:term.id,sourceStageId:stage.id};
}
export function orderPiCovered(s:State,piId:string,excludeId=''){return all(s,'ar_order_pi').filter(p=>p.status==='registered'&&p.id!==excludeId).flatMap(p=>p.covers||[]).filter(c=>c.piId===piId).reduce((n,c)=>n+c.amountCents,0);}
/** Cash remains in the existing bank ledger; only explicit final-confirmed allocations reduce a PI. */
export function orderPiReceived(s:State,piId:string){return piReceived(s,piId);}
export function orderPiDto(s:State,m:Member,r:Entity):Entity{const c=recordById(s,r.customerId,'customer_account'),team=recordById(s,r.teamId,'customer_project_team'),receivedCents=orderPiReceived(s,r.id),balanceCents=r.chargeCents-receivedCents,dueDate=orderPiDue(r),today=orderPiToday(),remainingDepositCents=r.piType==='prepayment'?r.chargeCents-orderPiCovered(s,r.id):0;
 const claims=all(s,piClaimKind).filter(c=>c.piIds.includes(r.id)).map(c=>piClaimState(s,c)),pendingClaims=claims.filter(c=>['submitted','exception'].includes(c.status)).length,paymentStatus=r.status==='draft'?'draft':r.status==='pending_review'?'pending_review':balanceCents===0?'paid':receivedCents>0?'partial':pendingClaims?'reported':claims.some(c=>c.status==='matched')?'bank_confirmed':'unpaid';
 const writable=orderPiWritable(s,m);
 return {...r,customer:clean(c?.customer),customerCode:clean(c?.customerCode),teamName:clean(team?.name),receivedCents,balanceCents,dueDate,remainingDepositCents,pendingClaims,paymentStatus,canWrite:writable,canEdit:writable&&r.status==='draft',canSubmit:writable&&r.status==='draft',canWithdraw:writable&&r.status==='pending_review',canApprove:arModuleAdmin(s,m)&&writable&&r.status==='pending_review',canRegister:writable&&r.status==='draft',collectionStatus:r.status==='draft'?'draft':r.status==='pending_review'?'pending_review':balanceCents===0?'settled':!dueDate?'pending_start':dueDate<today?'overdue':dueDate===today?'due_today':dueDate<=new Date(Date.parse(today+'T00:00:00Z')+7*86400000).toISOString().slice(0,10)?'due_soon':'not_due'};
}
