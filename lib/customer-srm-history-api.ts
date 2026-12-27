import {businessTeamHeader} from './business-team-scope';
import {assignedCustomerQuoteAccount,canSeeCustomerQuoteInternal,isCustomerQuoteAdministrator} from './customer-quote-access';
import {offlineHistory} from './customer-rfq-history';
import type {CustomerSrmHistory,CustomerSrmRow} from './customer-srm-history';
import {all,personnelTypeOf,type Member,type State} from './domain';
import {readableSource,sourceCustomerDirectory} from './ie-quote-source-api';
import type {IeQuoteSource} from './ie-quote-source';
import {rfqNet} from './ie-source-rfq';
import {publications,quoteFor,sameScope} from './srm-records';
import {AppError,json} from './store';

export const customerSrmKinds=[
 'ie_quote_source','ie_quote_source_profile','ie_quote_source_draft','ie_quote_source_revision',
 'srm_publication','srm_quote'
];

function onlineHistory(s:State,current:Map<string,IeQuoteSource>,teamId:string){
 const rows:CustomerSrmRow[]=[];
 for(const pub of publications(s)){
  const source=current.get(pub.sourceId);
  if(!source||!sameScope(pub,{sourceId:source.id,customerAccountId:source.customerAccountId,teamId}))continue;
  const {customerCode,customerName,model,color}=source;
  const {sourceVersion,rfqNo,title,tax}=pub;
  for(const invitation of pub.invitations){
   const quote=quoteFor(s,invitation);
   if(!quote?.receipt)continue;
   const {receiptNo,submittedAt,submittedBy}=quote.receipt;
   const {company,supplierCode,items}=invitation;
   const prices=new Map(quote.prices.map(price=>[price.id,price]));
   for(const {id,name,spec,qty,unit,requirement} of items){
    const price=prices.get(id);
    if(!price||price.unitPrice===null)continue;
    const {unitPrice,moldFee,moq,leadDays,note}=price;
    const netPrice=rfqNet({price:unitPrice,tax});
    if(netPrice===null)continue;
    rows.push({
     channel:'srm',customerCode,customerName,model,color,sourceVersion,company,supplierCode,
     rfqNo,receiptNo,title,submittedAt,submittedBy,name,spec,unit,qty,requirement,
     unitPrice,tax,netPrice,moldFee,moq,leadDays,note
    });
   }
  }
 }
 return rows;
}

export function customerSrmHistory(req:Request,s:State,m:Member){
 if(personnelTypeOf(m)!=='internal'||!canSeeCustomerQuoteInternal(s,m))
  throw new AppError('查看供应商报价需要客户报价的内部成本权限。',403);
 const customers=sourceCustomerDirectory(req,s,m,
  account=>assignedCustomerQuoteAccount(s,m,account)&&canSeeCustomerQuoteInternal(s,m,account),
  isCustomerQuoteAdministrator(m,s));
 const current=new Map<string,IeQuoteSource>();
 for(const record of all(s,'ie_quote_source')){
  const source=readableSource(record,customers);
  if(source)current.set(source.id,source);
 }
 const rows=onlineHistory(s,current,customers.teamId).concat(offlineHistory(s,customers,current));
 rows.sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)||a.company.localeCompare(b.company,'zh-CN'));
 const result=json({rows} satisfies CustomerSrmHistory);
 result.headers.set('Vary',businessTeamHeader);
 return result;
}
