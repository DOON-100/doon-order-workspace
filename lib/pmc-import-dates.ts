import {clean} from './domain';
import {dateValue} from './ledger';

export function isPmcScheduleHeader(value:string){
 return /^(?:U)?PMC(?:交期|排期|交货期|交货日期)$/i.test(clean(value).replace(/[\s·]/g,''));
}

export function pmcImportDate(value:unknown){
 const raw=clean(value);if(!raw||raw==='-')return '';
 const date=dateValue(raw);if(!date)throw new Error('PMC交期无法识别，请填写有效日期后重新预览。');
 return date;
}
