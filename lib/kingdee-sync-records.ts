import {all,now,type Entity,type State} from './domain';
import {AppError,bucket} from './store';
import {sha} from './workbooks';
import {purchaseHeaders} from './purchases';
import {dateValue,today} from './ledger';
import {KINGDEE_PENDING_QUANTITY_MEANING,pendingCounts,type KingdeePendingRow,type KingdeePendingMetadata,type KingdeePendingSnapshot,type KingdeePendingImport} from './kingdee-pending';
import type {KingdeeQueryRow} from './kingdee-readonly-types';
import {env} from 'cloudflare:workers';

export const KINGDEE_SYNC_LIMIT=30;
export const KINGDEE_SYNC_RULE='kingdee-purchase-tracking-v3';
export type KingdeeApiRecord=Entity&{kind:'kingdee_pending_api_row';accountId:string;instanceId:string;clientId:string;row:KingdeeQueryRow;sourceHash:string;createdAt:string;actorId:string;batchId:string};
export async function savedKingdeeRows(source:KingdeePendingSnapshot|KingdeePendingImport){
 const blob=await bucket().get(source.rowsKey);if(!blob)throw new AppError('金蝶源表快照暂不可用，请重试。',503);
 const text=await new Response(blob.body).text();if(await sha(text)!==source.rowsHash)throw new AppError('金蝶源表明细校验未通过，请保留原文件并联系管理员。',409);
 const rows=JSON.parse(text);if(!Array.isArray(rows))throw new AppError('金蝶来源格式异常，未执行同步。',409);return rows as KingdeePendingRow[];
}
const normalized=(value:unknown)=>String(value??'').trim().normalize('NFKC').toUpperCase();
function legacyKey(po:unknown,code:unknown,supplier:unknown,unit:unknown){return JSON.stringify([po,code,supplier,unit].map(normalized));}
export function apiLegacyKey(row:KingdeeQueryRow){return legacyKey(row.values[0],row.values[5],row.values[2],row.values[8]);}
export async function apiRecordId(accountId:string,row:KingdeeQueryRow){return 'kingdee_api_row_'+await sha(JSON.stringify([accountId,row.values[14],row.values[15]]));}
export function apiRecords(s:State){return all(s,'kingdee_pending_api_row') as KingdeeApiRecord[];}
export async function existingKingdeeIndex(s:State){
 const legacyKeys=new Set<string>(),legacyOrders=new Set<string>();
 const add=(po:unknown,code:unknown,supplier:unknown,unit:unknown)=>{
  if(!normalized(po))return;legacyOrders.add(normalized(po));
  if([code,supplier,unit].every(value=>normalized(value)))legacyKeys.add(legacyKey(po,code,supplier,unit));
 };
 for(const p of all(s,'purchase'))add(p.po,p.itemCode,p.supplier,p.unit);
 for(const source of all(s,'kingdee_pending_snapshot') as KingdeePendingSnapshot[]){
  const rows=await savedKingdeeRows(source),column=(row:KingdeePendingRow,name:string)=>row.values[source.headers.indexOf(name)];
  for(const row of rows)if(row.rowType==='data')add(column(row,'单据编号'),column(row,'商品编码'),column(row,'供应商'),column(row,'单位'));
 }
 return {legacyKeys,legacyOrders,ids:new Set(apiRecords(s).map(row=>row.id))};
}
export function classifyKingdeeRow(row:KingdeeQueryRow,id:string,index:Awaited<ReturnType<typeof existingKingdeeIndex>>):'new'|'existing'|'uncertain'{
 if(index.ids.has(id))return 'existing';
 if(index.legacyKeys.has(apiLegacyKey(row)))return 'existing';
 if(index.legacyOrders.has(normalized(row.values[0])))return 'uncertain';
 if(row.uncertain||!['未入库','部分入库'].includes(row.values[11])||[0,2,5,8,9,14,15].some(i=>!row.values[i]?.trim()))return 'uncertain';
 if(!/^\d+(?:\.\d+)?$/.test(row.values[9])||!Number.isFinite(Number(row.values[9])))return 'uncertain';
 return 'new';
}

export function appendKingdeeView(s:State,selected:KingdeePendingSnapshot|undefined,originalRows:KingdeePendingRow[]){
 const {DOON_KINGDEE_ACCOUNT_ID:accountId,DOON_KINGDEE_INSTANCE_ID:instanceId,DOON_KINGDEE_CLIENT_ID:clientId}=env as unknown as Record<string,string>;
 const current=accountId&&instanceId&&clientId?{accountId,instanceId,clientId}:null;
 const matches=(record:Entity,source:typeof current|Entity|undefined)=>!source||record.accountId===source.accountId&&record.instanceId===source.instanceId&&record.clientId===source.clientId;
 const latest=all(s,'kingdee_pending_sync_state').filter(row=>matches(row,current)).sort((a,b)=>b.committedRevision-a.committedRevision)[0];
 const records=apiRecords(s).filter(r=>matches(r,current??latest)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
 const baseHeaders=purchaseHeaders.flatMap(header=>header==='数量'?[header,'辅助单位','辅助数量','已入库数量','已入库辅助数量']:[header]);
 const extras=['入库状态','执行状态','来源类型','金蝶账套 ID','金蝶单据 ID','金蝶行 ID','行入库状态','行关闭状态','商品规格'];
 const headers=[...baseHeaders,...extras.filter(header=>!baseHeaders.includes(header))];
 const rows:KingdeePendingRow[]=[];
 const todayMs=Date.parse(today());
 let sourceRow=0;
 for(const record of records){
  const {values:v,orderScope,auxiliary,receivedQty,receivedAuxQty}=record.row;
  const fields:Record<string,string>={'单据编号':v[0],'单据日期':v[1],'供应商':v[2],'业务员':v[3],'单据状态':'已审核','关闭状态':v[4],'预计交货日期':v[10],'商品编码':v[5],'商品名称':v[6],'单位':v[8],'数量':v[9],'商品行备注':v[13],'客户订单编号':'','入库状态':orderScope?orderScope.inboundStatus==='A'?'未入库':'部分入库':'','执行状态':orderScope?orderScope.executionStatus==='Z'?'部分执行':'全部执行':'','来源类型':'金蝶 API 当前记录','金蝶账套 ID':record.accountId,'金蝶单据 ID':v[14],'金蝶行 ID':v[15],'行入库状态':v[11],'行关闭状态':v[12],'商品规格':v[7]};
  fields['辅助单位']=auxiliary?.unit||'';
  const noReceipt=v[11]==='未入库'?0:null;
  const due=dateValue(v[10]);
  const numericFields:Record<string,number|string|null>={'辅助数量':auxiliary?.quantity??null,'已入库数量':receivedQty??noReceipt,'已入库辅助数量':auxiliary?.unit?receivedAuxQty??noReceipt:null,'剩余备货天数':due?(Date.parse(due)-todayMs)/86400000:null};
  const values=headers.map(header=>Object.hasOwn(numericFields,header)?numericFields[header]:fields[header]??'');
  rows.push({sourceRow:++sourceRow,values,displayValues:values.map(value=>String(value??'')),rowType:'data'});
 }
 const last=records.at(-1),timestamp=latest?.createdAt||last?.updatedAt||last?.createdAt||now();
 const metadata:KingdeePendingMetadata={filename:'金蝶当前未上货明细',hash:'',sourceAsOf:latest?.sourceAsOf||timestamp,sourceFilter:'整单已审核、未入库或部分入库、部分执行或全部执行。显示符合条件采购单的全部商品行。',sourceAccount:'已核验的金蝶账套',sourceSheet:'采购订单 API',headerRow:0,importedAt:timestamp,importedBy:'',quantityMeaning:KINGDEE_PENDING_QUANTITY_MEANING,...pendingCounts(headers,rows),apiAddedCount:records.length,syncMode:latest?.mode,fullSyncedAt:latest?.fullSyncedAt||'',fullSyncPending:latest?.fullSyncRule!==KINGDEE_SYNC_RULE,windowFrom:latest?.windowFrom,windowTo:latest?.windowTo};
 return {id:'kingdee_api_current',headers,rows,metadata};
}
