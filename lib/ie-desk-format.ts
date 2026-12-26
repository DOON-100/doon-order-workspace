// V21 的小数位只用于展示。录入和试算保留原值。
const formats=[0,1,2,3,4].map(places=>new Intl.NumberFormat('en-US',{
 minimumFractionDigits:places,maximumFractionDigits:places
}));

export function deskNumber(value:number|null|undefined,places:0|1|2|3|4=2){
 return value==null||!Number.isFinite(value)?'—':formats[places].format(value);
}
