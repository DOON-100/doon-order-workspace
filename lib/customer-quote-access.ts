import {z} from 'zod';
import {all,clean,readStateIndexToken,type CustomerAccount,type Entity,type Member,type State} from './domain';
import {explicitCustomerResponsibility,matchesCustomerResponsibility} from './customer-responsibility';

export type CustomerQuoteAccessPolicy=Entity & {
 kind:'customer_quote_access';memberIds:string[];aliasesByMember:Record<string,string[]>;
 administratorMemberIds?:string[];internalMemberIds?:string[];writableMemberIds?:string[];customerMemberIds?:Record<string,string[]>;
};
const nonempty=z.string().trim().min(1).max(240);
const accessPolicySchema=z.object({
 id:nonempty,kind:z.literal('customer_quote_access'),
 memberIds:z.array(nonempty).max(1000).refine(ids=>new Set(ids).size===ids.length),
  aliasesByMember:z.record(z.array(nonempty).max(30)),
  administratorMemberIds:z.array(nonempty).max(1000).optional(),
  internalMemberIds:z.array(nonempty).max(1000).optional(),
  writableMemberIds:z.array(nonempty).max(1000).optional(),
  customerMemberIds:z.record(z.array(nonempty).max(1000)).optional(),
}).passthrough();

const readPolicies=new WeakMap<object,CustomerQuoteAccessPolicy|null>();
export function customerQuoteAccessPolicy(s:State):CustomerQuoteAccessPolicy|null{
 const token=readStateIndexToken(s);
 if(!token)return parseCustomerQuoteAccessPolicy(s);
 const saved=readPolicies.get(token);
 if(saved!==undefined)return saved;
 const policy=parseCustomerQuoteAccessPolicy(s);
 readPolicies.set(token,policy);
 return policy;
}

function parseCustomerQuoteAccessPolicy(s:State):CustomerQuoteAccessPolicy|null{
 const records=all(s,'customer_quote_access');
 if(records.length!==1)return null;
 const result=accessPolicySchema.safeParse(records[0]);
 if(!result.success)return null;
 const policy=result.data as CustomerQuoteAccessPolicy;
 for(const ids of [policy.administratorMemberIds||[],policy.internalMemberIds||[],policy.writableMemberIds||[],...Object.values(policy.customerMemberIds||{})])if(new Set(ids).size!==ids.length||ids.some(id=>!policy.memberIds.includes(id)))return null;
 return policy;
}
export const isCustomerQuoteAdministrator=(m:Member,s?:State)=>!!m.active&&(m.role==='admin'||!!(s&&customerQuoteAccessPolicy(s)?.administratorMemberIds?.includes(m.id)));
export const canSeeCustomerQuoteInternal=(s:State,m:Member,account?:CustomerAccount)=>canUseCustomerQuotes(s,m)&&(!account||!customerQuoteServiceLimited(s,m,account))&&(isCustomerQuoteAdministrator(m,s)||!!customerQuoteAccessPolicy(s)?.internalMemberIds?.includes(m.id));
export function canUseCustomerQuotes(s:State,m:Member){
 return !!m.active&&(isCustomerQuoteAdministrator(m,s)||!!customerQuoteAccessPolicy(s)?.memberIds.includes(m.id));
}

const nameKey=(value:unknown)=>clean(value).toLowerCase();
export function assignedCustomerQuoteAccount(s:State,m:Member,account:CustomerAccount){
 if(!m.active||!account.active||!canUseCustomerQuotes(s,m))return false;
 if(isCustomerQuoteAdministrator(m,s))return true;
 const explicit=explicitCustomerResponsibility(account,m,'quote');if(explicit!==undefined)return explicit;
 const policy=customerQuoteAccessPolicy(s)!;
 if(policy.customerMemberIds&&Object.prototype.hasOwnProperty.call(policy.customerMemberIds,account.id))return policy.customerMemberIds[account.id].includes(m.id);
 const aliases=Object.prototype.hasOwnProperty.call(policy.aliasesByMember,m.id)?policy.aliasesByMember[m.id]:[];
 const names=new Set([m.name,...aliases].map(nameKey).filter(Boolean));
 return [account.salesName,account.serviceName].some(name=>!!nameKey(name)&&names.has(nameKey(name)));
}
export function eligibleCustomerQuoteAccounts(s:State,m:Member){
 return (all(s,'customer_account') as CustomerAccount[]).filter(account=>assignedCustomerQuoteAccount(s,m,account));
}
export function canCreateCustomerQuote(s:State,m:Member){
 return isCustomerQuoteAdministrator(m,s)||eligibleCustomerQuoteAccounts(s,m).some(a=>!customerQuoteServiceReadOnly(s,m,a));
}

export function customerServiceQuoteReader(s:State,m:Member,account:CustomerAccount){
 if(!m.active||!account.active||!['sales','clerk','pmc'].includes(m.role))return false;
 const aliases=customerQuoteAccessPolicy(s)?.aliasesByMember?.[m.id]||[];
 return matchesCustomerResponsibility(account,m,'service',aliases);
}
export function customerQuoteServiceLimited(s:State,m:Member,account:CustomerAccount){
 if(isCustomerQuoteAdministrator(m,s)||!customerServiceQuoteReader(s,m,account))return false;
 const aliases=customerQuoteAccessPolicy(s)?.aliasesByMember?.[m.id]||[];
 return !matchesCustomerResponsibility(account,m,'sales',aliases);
}
export function customerQuoteServiceReadOnly(s:State,m:Member,account:CustomerAccount){
 if(!customerQuoteServiceLimited(s,m,account))return false;
 return !(['sales','clerk','pmc'].includes(m.role)&&customerQuoteAccessPolicy(s)?.writableMemberIds?.includes(m.id));
}
export function readableCustomerQuoteAccounts(s:State,m:Member){
 return (all(s,'customer_account') as CustomerAccount[]).filter(a=>assignedCustomerQuoteAccount(s,m,a)||customerServiceQuoteReader(s,m,a));
}
export function canReadCustomerQuoteHistory(s:State,m:Member){return canUseCustomerQuotes(s,m)||readableCustomerQuoteAccounts(s,m).length>0;}
export function canMaintainCustomerQuoteAccount(s:State,m:Member,account:CustomerAccount){return assignedCustomerQuoteAccount(s,m,account)&&!customerQuoteServiceReadOnly(s,m,account);}
