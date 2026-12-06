/** Decimal arithmetic shared by historical documents, PI and bank metadata. No float rounding. */
export const arMoneyLimit=100_000_000_000;
export function arSignedMoney(value:string):number{
 const raw=value.trim();if(!/^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(raw))throw new Error('金额须为整分十进制数，最多两位小数');
 const [whole,fraction='']=raw.replace(/^-/,'').split('.');const n=(BigInt(whole)*BigInt(100)+BigInt(fraction.padEnd(2,'0')))*(raw.startsWith('-')?-BigInt(1):BigInt(1));
 if(n>BigInt(arMoneyLimit)||n< -BigInt(arMoneyLimit))throw new Error('金额超出范围');return Number(n);
}
export function arRate(value:string,currency:string){
 const raw=value.trim();if(!raw)return currency==='CNY'?'1':'';
 if(!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,10})?$/.test(raw)||!Number(raw))throw new Error('汇率须为正数，最多十位小数');
 if(currency==='CNY'&&Number(raw)!==1)throw new Error('人民币本位币汇率须为 1');return raw;
}
export function arBaseCents(cents:number|null,rate:string):number|null{
 if(cents===null||!rate)return null;const [whole,fraction='']=rate.split('.'),scale=BigInt(10)**BigInt(fraction.length),n=BigInt(cents)*(BigInt(whole)*scale+BigInt(fraction||'0')),abs=n<BigInt(0)?-n:n;
 const rounded=(abs+scale/BigInt(2))/scale*(n<BigInt(0)?-BigInt(1):BigInt(1));if(rounded>BigInt(Number.MAX_SAFE_INTEGER)||rounded< -BigInt(Number.MAX_SAFE_INTEGER))throw new Error('本位币金额超出安全范围');return Number(rounded);
}
export const arPaymentMethods=['bank_transfer','cash','wechat','alipay','cheque','platform','letter_of_credit'] as const;
export const arPaymentMethodLabels:Record<string,string>={bank_transfer:'银行转账',cash:'现金',wechat:'微信',alipay:'支付宝',cheque:'银行支票',platform:'第三方平台',letter_of_credit:'信用证'};
export function arMoneyMetadata(r:Record<string,any>,amount:number|null,balance:number|null){
 let rate='',issue='';try{rate=arRate(String(r.exchangeRate??''),r.currency||'');}catch{issue='单据汇率无效，本位币折算待核对';}
 const original=(value:unknown,derived:number|null)=>{if(value===null||value===undefined)return derived;if(typeof value==='number'&&Number.isSafeInteger(value))return value;issue='来源本位币金额无效，须核对原件';return null;};
 const baseAmountCents=original(r.baseAmountCents,arBaseCents(amount,rate)),baseBalanceCents=original(r.baseBalanceCents,arBaseCents(balance,rate));
 return {exchangeRate:rate,exchangeRateIssue:issue,baseCurrency:'CNY',baseAmountCents,baseBalanceCents,baseAmountBasis:r.baseAmountCents!==null&&r.baseAmountCents!==undefined?'source':'document_rate',baseBalanceBasis:r.baseBalanceCents!==null&&r.baseBalanceCents!==undefined?'source':'document_rate'};
}
