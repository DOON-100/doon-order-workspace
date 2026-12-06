/** Presentation never converts decimals through binary floating point. */
export function moneyEntry(value:string,places=2,signed=false){
 let raw=value.trim(),error='';
 if(raw.includes(',')){if(!/^-?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(raw))error='千分位格式不正确';else raw=raw.replaceAll(',','');}
 if(raw.startsWith('.'))raw='0'+raw;if(raw.startsWith('-.'))raw='-0'+raw.slice(1);
 if(raw===''||raw==='-')return {value:raw,display:raw,error:''};
 if(!/^-?\d+(?:\.\d*)?$/.test(raw))error='请输入十进制金额，不接受科学计数法';
 if(!signed&&raw.startsWith('-'))error='此项金额不能为负数';
 const negative=raw.startsWith('-'),[whole,fraction]=raw.replace(/^-/,'').split('.');
 if(fraction!==undefined&&fraction.length>places)error=`最多保留 ${places} 位小数，未自动舍入`;
 const normalized=whole?.replace(/^0+(?=\d)/,'')||'0';
 const display=(negative?'-':'')+normalized.replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+(fraction||'').padEnd(places,'0');
 return {value:error?value:(negative?'-':'')+normalized+(fraction!==undefined?'.'+fraction:''),display:error&& !/^-?\d+(?:\.\d*)?$/.test(raw)?value:display,error};
}
export const arFinancialPrecision={amount:2,exchangeRate:10} as const;
export function arRateDisplay(rate:string,places=6){
 if(!rate||!/^\d+(?:\.\d+)?$/.test(rate))return rate;const [whole,fraction='']=rate.split('.');
 const factor=BigInt(10)**BigInt(places),base=BigInt(whole)*factor+BigInt((fraction+'0'.repeat(places)).slice(0,places));
 const n=base+(Number(fraction[places]||'0')>=5?BigInt(1):BigInt(0)),digits=n.toString().padStart(places+1,'0'),dec=digits.slice(-places).replace(/0+$/,'');return digits.slice(0,-places)+(dec?'.'+dec:'');
}
