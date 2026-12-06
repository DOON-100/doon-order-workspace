import {all,clean,type Entity,type Member,type State} from './domain';
import {arModuleAccess,arModuleCustomerAllowed,arModuleRecordAllowed} from './ar-module-access';
export const arOptionFields=['customerCode','customerName','customerCategory','salesCode','salesName','serviceName','contactPhone','remark','department','currency','account','payer','paymentMethod','paymentTerms','documentType','paymentStatus','poNo','packingListNo','contractRef'] as const;
export type ArOptionField=typeof arOptionFields[number];
export const arFieldAliases:Record<ArOptionField,string[]>={
 customerCode:['客户编码','客户号','客户编号','CUSTOMERCODE'],customerName:['客户名称','收款客户.名称','客户'],customerCategory:['客户分类'],salesCode:['默认业务员编码','业务员编码'],salesName:['默认业务员','业务员','业务员.名称'],serviceName:['结算客户编码.跟单员或者客服','跟单员','客服'],contactPhone:['结算客户编码.联系电话','联系电话'],remark:['备注','单据备注','收款备注','remark'],department:['部门','部门.名称'],currency:['币别','币种','币别.名称'],account:['收款账户.名称','收款账户','实际收款账户'],payer:['對方名稱','对方名称','转账账户','付款人'],paymentMethod:['收款方式.名称','收款方式','付款方式'],paymentTerms:['结算期限','PaymentTerms','付款条件','付款条款'],documentType:['单据类型','源单类型.名称'],paymentStatus:['PAYMENTSTATUS','当前状况','信用状态'],poNo:['客户订单编号','客户订单号新','po/PL#','po#','PO/PL#'],packingListNo:['PL#','装箱单号'],contractRef:['合同号']};
export const arHeaderKey=(v:string)=>v.normalize('NFKC').split('#')[0].replace(/^[*\s]+/,'').replace(/[\s：:]/g,'').toLowerCase();
export function arOptionFieldOf(header:string):ArOptionField|undefined{return arOptionFields.find(k=>arFieldAliases[k].some(a=>arHeaderKey(a)===arHeaderKey(header)));}
export const arOptionKey=(v:string)=>v.normalize('NFKC').trim().toLocaleLowerCase();
export function arCanonicalOption(field:ArOptionField,value:string){
 const raw=value.trim();if(!raw||raw.length>1000||/^#(?:N\/A|REF!|VALUE!|DIV\/0!|NAME\?)/i.test(raw)||/^[=+@]/.test(raw))return '';
 if(field==='currency'){const aliases:Record<string,string>={'美金':'USD','美元':'USD','人民币':'CNY','rmb':'CNY','港币':'HKD','欧元':'EUR','英镑':'GBP','日元':'JPY','加元':'CAD','澳元':'AUD'};return aliases[raw.toLowerCase()]||(['USD','CNY','HKD','EUR','GBP','JPY','AUD','CAD'].includes(raw.toUpperCase())?raw.toUpperCase():'');}
 if(field==='paymentMethod'){const aliases:Record<string,string>={'银行转账':'bank_transfer','现金':'cash','现金支付':'cash','微信':'wechat','微信支付':'wechat','支付宝':'alipay','支付宝支付':'alipay','银行支票':'cheque','第三方平台':'platform','信用证':'letter_of_credit'};return aliases[raw]||(['bank_transfer','cash','wechat','alipay','cheque','platform','letter_of_credit'].includes(raw)?raw:'');}
 return raw;
}
export type ArFieldCandidate={field:ArOptionField;value:string;aliases:string[];count:number;dictionary:boolean;sourceRefs:{hash:string;sheet:string;column:string;rows:number[]}[];customerId?:string;teamId?:string};
/** Options never include monetary values, rates, dates, quantities or computed formula results. */
export function arFieldOptionValues(s:State,m:Member,field:ArOptionField,query='',customerId=''){
 const scope=arModuleAccess(s,m);if(!scope.allowed)return [];
 const grouped=new Map<string,ArFieldCandidate>();
 const add=(candidate:ArFieldCandidate)=>{const value=arCanonicalOption(field,candidate.value);if(!value)return;const key=arOptionKey(value),previous=grouped.get(key);if(previous){previous.count+=candidate.count;previous.aliases=[...new Set([...previous.aliases,...candidate.aliases])];}else grouped.set(key,{...candidate,value,aliases:candidate.aliases.slice()});};
 for(const catalog of all(s,'ar_field_catalog').filter(c=>c.status==='active'))for(const c of catalog.candidates||[]){
  if(c.field!==field||!scope.admin&&(!c.customerId||!c.teamId||c.customerId!==customerId||!arModuleCustomerAllowed(s,m,c.customerId,c.teamId)))continue;
  if(c.count<2&&!c.dictionary)continue;add(c);
 }
 // Authorized existing facts continue growing the choices after the initial extraction.
 for(const r of [...all(s,'ar_order_pi'),...all(s,'ar_ledger_document')])if((!customerId||r.customerId===customerId)&&arModuleRecordAllowed(s,m,r)){
  const names:Partial<Record<ArOptionField,unknown>>={account:r.receivingAccount||r.account,paymentTerms:r.paymentTermsRaw||r.termSnapshot?.name,paymentMethod:r.paymentMethod,currency:r.currency,poNo:r.poNo||r.sourceSnapshot?.customerPO,packingListNo:r.packingListNo};
  const v=names[field];if(typeof v==='string'&&v.trim())add({field,value:v,aliases:[],count:1,dictionary:false,sourceRefs:[]});
 }
 if(scope.admin)for(const r of all(s,'ar_order_pi_receipt').filter(r=>r.status==='confirmed')){const value=field==='account'?r.account:field==='payer'?r.payer:field==='paymentMethod'?r.paymentMethod:field==='currency'?r.currency:'';if(value)add({field,value,aliases:[],count:1,dictionary:false,sourceRefs:[]});}
 const parts=arOptionKey(query).split(/\s+/).filter(Boolean);
 return [...grouped.values()].filter(c=>parts.every(p=>arOptionKey([c.value,...c.aliases].join(' ')).includes(p))).sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value,'zh-CN'));
}
