import {all,strictDate,type State} from './domain';
import {sourceText,type KingdeeConfig} from './kingdee-client';
import type {KingdeePendingOrderScope} from './kingdee-readonly-types';
import {apiRecords,KINGDEE_SYNC_RULE} from './kingdee-sync-records';
import {AppError} from './store';

export type KingdeePendingWindow={start:string;end:string;initial:boolean};

export function kingdeePendingWindow(s:State,c:KingdeeConfig,cutoff:number,weekly=false):KingdeePendingWindow{
 const initial=!all(s,'kingdee_pending_sync_state').some(marker=>marker.accountId===c.accountId&&
  marker.instanceId===c.instanceId&&marker.clientId===c.clientId&&marker.fullSyncRule===KINGDEE_SYNC_RULE&&!!marker.fullSyncedAt);
 const end=new Date(cutoff).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 const start=new Date(end+'T00:00:00Z');
 if(initial||weekly){
  const year=start.getUTCFullYear()-1,month=start.getUTCMonth(),day=start.getUTCDate();
  const lastDay=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  start.setUTCFullYear(year,month,Math.min(day,lastDay));
 }else start.setUTCDate(start.getUTCDate()-29);
 let from=start.toISOString().slice(0,10);
 if(weekly){
  for(const record of apiRecords(s)){
   if(record.accountId!==c.accountId||record.clientId!==c.clientId||record.instanceId!==c.instanceId)continue;
   const date=record.row.values[1];
   if(!date||strictDate(date)!==date||date>end)throw new AppError('采购来源单据日期异常，每周全量同步未执行。',409);
   if(date<from)from=date;
  }
 }
 return {start:from,end,initial};
}

export function kingdeePendingListQuery(page:number,pageSize:number,cutoff:number,window:KingdeePendingWindow){
 return {page:String(page),page_size:String(pageSize),bill_status:'C',start_bill_date:window.start,end_bill_date:window.end,create_end_time:String(cutoff)};
}

export function matchesKingdeePendingBillDate(value:unknown,window:KingdeePendingWindow){
 try{const date=strictDate(value);return date>=window.start&&date<=window.end;}
 catch{return false;}
}

export function kingdeePendingOrderCandidates(summaries:Record<string,unknown>[],window:KingdeePendingWindow){
 const candidates:{summary:Record<string,unknown>;scope:KingdeePendingOrderScope}[]=[];
 let unknownOrders=0;
 for(const summary of summaries){
  if(!matchesKingdeePendingBillDate(summary.bill_date,window))throw new AppError('金蝶采购单据日期无效或超出查询范围，本次未同步。',409);
  const inboundStatus=sourceText(summary.real_io_status),executionStatus=sourceText(summary.io_status);
  if(inboundStatus==='C'||executionStatus==='A')continue;
  if((inboundStatus==='A'||inboundStatus==='Z')&&(executionStatus==='Z'||executionStatus==='C')){
   candidates.push({summary,scope:{inboundStatus,executionStatus}});
  }else unknownOrders++;
 }
 return {candidates,unknownOrders};
}
