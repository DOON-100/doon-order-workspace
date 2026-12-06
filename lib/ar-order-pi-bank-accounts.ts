import {all,clean,recordById,type Entity,type State} from './domain';
import {piReceiptActive} from './ar-order-pi-cash';
import {sha} from './workbooks';

type Source={kind:string;id:string;version:number;customerId:string;receivingEntity:string;currency:string;account:string};
const key=(account:string)=>clean(account).normalize('NFKC').toLowerCase();
/** Only structured beneficiary fields and final-confirmed bank facts are eligible. */
export function orderPiBankAccountResolver(s:State){
 const sources:Source[]=[];
 const add=(r:Entity,entity:string,currency:string)=>{const account=clean(r.account);if(!account||!entity||!currency)return;sources.push({kind:r.kind,id:r.id,version:r.version||1,customerId:r.customerId||'',receivingEntity:entity,currency,account});};
 const reversed=new Set(all(s,'project_receipt_reversal').map(r=>r.receiptId));
 for(const r of all(s,'project_receipt'))if(!reversed.has(r.id))add(r,r.receivingEntity||r.legalEntity||'',r.currency);
 for(const r of all(s,'ar_order_pi_receipt'))if(piReceiptActive(s,r))add(r,r.receivingEntity,r.currency);
 for(const r of all(s,'receipt_master_entry'))if(r.finalStatus==='confirmed'&&r.category==='receipt'&&!r.duplicateOf&&recordById(s,r.proofId,'payment_proof_inbox')?.hash===r.proofHash)for(const currency of new Set<string>((r.lines||[]).map((l:Entity)=>l.currency)))add(r,r.legalEntity||'',currency);
 return async(c:Entity)=>{
  const pis:Source[]=(c.piIds||[]).map((id:string)=>recordById(s,id,'ar_order_pi')).filter((p:Entity|undefined):p is Entity=>!!p&&p.status==='registered'&&p.customerId===c.customerId&&p.receivingEntity===c.receivingEntity&&p.currency===c.currency&&!!clean(p.receivingAccount)).map((p:Entity)=>({kind:p.kind,id:p.id,version:p.version,customerId:p.customerId,receivingEntity:p.receivingEntity,currency:p.currency,account:clean(p.receivingAccount)}));
  const history=sources.filter(r=>r.receivingEntity===c.receivingEntity&&r.currency===c.currency),customer=history.filter(r=>r.customerId===c.customerId),preferred=pis.length?pis:customer.length?customer:history;
  const unique=(rows:Source[])=>{const values=new Map<string,string>();for(const r of rows)if(!values.has(key(r.account)))values.set(key(r.account),r.account);return [...values.values()].sort((a,b)=>a.localeCompare(b,'zh-CN'));};
  const preferredAccounts=unique(preferred),accounts=unique([...preferred,...history]),basis=pis.length?'PI 收款账户':customer.length?'该客户已确认收款':'同主体同币种已确认账户';
  const signature=JSON.stringify({piIds:(c.piIds||[]).slice().sort(),customerId:c.customerId,receivingEntity:c.receivingEntity,currency:c.currency,preferred:preferred.slice().sort((a,b)=>(a.kind+a.id+a.currency).localeCompare(b.kind+b.id+b.currency)),accounts});
  return {account:preferredAccounts.length===1?preferredAccounts[0]:'',accounts,basis:accounts.length?basis:'资料未维护',status:preferredAccounts.length===1?'ready':accounts.length?'choose':'missing',fingerprint:await sha(new TextEncoder().encode(signature).buffer)};
 };
}

/** Payer accounts never come from the company's beneficiary/account field. */
export function customerPayerAccounts(s:State,customerId:string,currency:string){
 const values=new Map<string,{account:string;payer:string;basis:string}>();
 const take=(r:Entity)=>{if(r.customerId!==customerId||r.currency!==currency||r.payerAccountOwner!=='customer'||!clean(r.payerAccount))return;const account=clean(r.payerAccount);const prior=values.get(key(account)),payer=clean(r.payer);values.set(key(account),{account:prior?.account||account,payer:prior&&prior.payer!==payer?'':payer,basis:'已确认客户付款账号'});};
 for(const r of all(s,'ar_order_pi_receipt'))if(piReceiptActive(s,r))take(r);
 const reversed=new Set(all(s,'project_receipt_reversal').map(r=>r.receiptId));for(const r of all(s,'project_receipt'))if(!reversed.has(r.id))take(r);
 return [...values.values()].sort((a,b)=>a.account.localeCompare(b.account,'zh-CN'));
}
