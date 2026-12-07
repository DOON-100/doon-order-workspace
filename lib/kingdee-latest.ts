import {AppError} from './store';
import {strictDate} from './domain';
import {kingdeeRead,kingdeeDetails,object,sourceId,sourceText,type KingdeeConfig} from './kingdee-client';
import {kingdeeDetailRows} from './kingdee-readonly-api';
import {kingdeePendingListQuery,kingdeePendingOrderCandidates,type KingdeePendingWindow} from './kingdee-pending-scope';
import {kingdeePendingReceiptLookups,resolveKingdeePendingReceipts} from './kingdee-pending-receipts';
import {KINGDEE_SYNC_LIMIT} from './kingdee-sync-records';
import type {KingdeeQueryRow} from './kingdee-readonly-types';

function createdAt(value:unknown){
 const text=sourceText(value),match=/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
 if(!match||Number(match[2])>23||Number(match[3])>59||Number(match[4])>59)throw new AppError('金蝶创建时间格式不完整，无法确定最新记录。',502);
 try{strictDate(match[1]);}catch{throw new AppError('金蝶创建日期无效。',502);}
 return Date.parse(text.replace(' ','T')+'+08:00');
}

/** Apply report conditions before taking the latest 30 eligible lines. */
export async function latestKingdeeRows(config:KingdeeConfig,signal:AbortSignal,cutoff:number,window:KingdeePendingWindow){
 const sourceAsOf=new Date(cutoff).toISOString(),rows:KingdeeQueryRow[]=[];
 const receiptLookups:ReturnType<typeof kingdeePendingReceiptLookups>=[];
 const seenOrders=new Set<string>();let count:number|undefined,previousTime=cutoff,excludedUnknownOrders=0;
 for(let page=1;rows.length<KINGDEE_SYNC_LIMIT;page++){
  const data=await kingdeeRead(config,'list',kingdeePendingListQuery(page,KINGDEE_SYNC_LIMIT,cutoff,window),signal);
  if(!Number.isSafeInteger(data.count)||Number(data.count)<0||data.page!==page||data.page_size!==KINGDEE_SYNC_LIMIT||!Array.isArray(data.rows)||data.current_page_size!==data.rows.length||data.rows.length!==Math.min(KINGDEE_SYNC_LIMIT,Math.max(0,Number(data.count)-(page-1)*KINGDEE_SYNC_LIMIT)))throw new AppError('金蝶最新记录返回不完整，本次未同步。',502);
  if(count!==undefined&&data.count!==count)throw new AppError('金蝶采购列表在查询期间发生变化，本次未同步。',409);count=Number(data.count);
  const summaries=data.rows.map(object);
  for(const summary of summaries){
   const id=sourceId(summary.id),time=createdAt(summary.create_time);
   if(seenOrders.has(id)||summary.bill_status!=='C'||time>previousTime)throw new AppError('金蝶最新记录的顺序、标识或审核状态异常，本次未同步。',409);
   seenOrders.add(id);previousTime=time;
  }
  const {candidates:pending,unknownOrders}=kingdeePendingOrderCandidates(summaries,window);
  excludedUnknownOrders+=unknownOrders;
  for(let offset=0;offset<pending.length&&rows.length<KINGDEE_SYNC_LIMIT;offset+=3){
   const batch=pending.slice(offset,offset+3),details=await kingdeeDetails(config,batch.map(({summary})=>sourceId(summary.id)),signal);
   for(let index=0;index<batch.length&&rows.length<KINGDEE_SYNC_LIMIT;index++){
    const {summary,scope}=batch[index],detail=details[index],orderId=sourceId(summary.id);
    if(sourceId(detail.id)!==orderId||['bill_no','supplier_id','bill_date'].some(key=>sourceText(detail[key])!==sourceText(summary[key])))throw new AppError('金蝶采购单身份或单据日期不一致，本次未同步。',409);
    const selected=kingdeeDetailRows(detail,orderId,scope).rows.slice(0,KINGDEE_SYNC_LIMIT-rows.length);
    rows.push(...selected);
    receiptLookups.push(...kingdeePendingReceiptLookups(summary,detail,selected));
   }
  }
  if(page*KINGDEE_SYNC_LIMIT>=count)break;
 }
 await resolveKingdeePendingReceipts(config,receiptLookups,signal,false);
 return {rows,selected:rows.length,excludedUnknownOrders,sourceAsOf};
}
