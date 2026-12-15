import {sha256Hex,sha256Json} from './sha256';
import {env} from 'cloudflare:workers';
import {AppError} from './store';
import {mesDate,mesText,mesNumber,type MesRow,type MesColumn,mesOrderColumns,mesProcedureColumns,mesScheduleColumns,mesReportColumns,mesResultColumns,mesMachineColumns} from './mes-dashboard';
import {mesConfigurationFor,type MesConfig} from './mes-dashboard-config';
export type {MesConfig} from './mes-dashboard-config';

type Settings=Record<string,unknown>;
export function mesSettings(){return env as unknown as Settings;}
export function mesConfiguration(){return mesConfigurationFor(mesSettings());}
export const mesHash=(value:unknown)=>typeof value==='string'?sha256Hex(value):sha256Json(value);
export function mesBinding(config:MesConfig){return mesHash(config);}
export function parseMesJson(raw:string):any{
 if(!/\d{16}/.test(raw))return JSON.parse(raw);
 return JSON.parse(raw.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,token=>token[0]!=='"'&&/^-?\d+$/.test(token)&&!Number.isSafeInteger(Number(token))?JSON.stringify(token):token));}
const paths={orders:'/open/workorderController/filterWorkorder',procedures:'/open/workorderController/selectWorkorderProcedure',schedules:'/open/workorderController/selectProductionBackParamsByTime',reports:'/open/workorderController/selectWorkorderTaskActionStatistics',orderResults:'/open/workorderController/selectWorkorderReportDataByTime',procedureResults:'/open/workorderController/selectProceduresReportDataByTime',machines:'/open/machine/getMachineList',trilights:'/open/trilightSummary/getTrilightCurrentColorList',complish:'/open/workorderController/selectComplishReport',oee:'/open/trilightSummary/selectOeeReport',errors:'/open/errorReportAPIController/selectErrorReport',andon:'/open/trilightSummary/andonApiController',craft:'/open/material/queryCraftHours',materialUses:'/open/workorderController/selectTaskUseMaterial'} as const;
export type MesCollection=keyof typeof paths;
export class MesRangeError extends AppError{}
let nextRequestAt=0;
async function reserveRequest(deadline:number){
 const start=Math.max(nextRequestAt,Date.now());
 if(start>=deadline)throw new AppError('MES 查询已达到本轮时间上限。',504);
 const wait=Math.max(0,start-Date.now());
 nextRequestAt=start+150;
 if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
}
export async function mesRead(c:MesConfig,path:string,body:Record<string,unknown>,deadline:number){
 await reserveRequest(deadline);
 const timeout=Math.min(15000,deadline-Date.now());
 if(timeout<=0)throw new AppError('MES 查询已达到本轮时间上限。',504);
 let response:Response;
 try{response=await fetch(c.baseUrl+path,{method:'POST',headers:{'Content-Type':'application/json',AccessKeyId:c.keyId,AccessKeySecret:c.secret},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeout)});}catch{throw new AppError('MES 查询连接失败或超时；上次成功数据仍保留。',502);}
 if(!response.ok)throw new AppError('MES 查询未成功（HTTP '+response.status+'）；请核对连接和只读权限。',502);
 const length=Number(response.headers.get('Content-Length')||0);if(length>8*1024*1024)throw new AppError('MES 单页响应超过安全读取范围，请缩小查询范围。',502);
 let raw='';const reader=response.body?.getReader();if(!reader)throw new AppError('MES 未返回完整查询结果。',502);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>8*1024*1024){await reader.cancel();throw Error();}chunks.push(part.value);}const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}raw=new TextDecoder().decode(bytes);}catch{throw new AppError('MES 响应读取失败或超过限制，上次数据仍保留。',502);}
 let result:any;try{result=parseMesJson(raw);}catch{throw new AppError('MES 响应不是有效 JSON。',502);}
 if(result?.success!==true)throw new AppError('MES 查询响应不完整或业务校验未通过。',502);
 return {result,bytes:size};
}
export async function mesQuery(c:MesConfig,collection:MesCollection,body:Record<string,unknown>,deadline=Infinity){
 const unpaged=collection==='orderResults'||collection==='procedureResults';
 const {result,bytes:size}=await mesRead(c,paths[collection],unpaged?{startTime:body.startTime,endTime:body.endTime}:body,deadline);
 if(!Array.isArray(result.data)||!unpaged&&(!Number.isSafeInteger(result.totalItems)||result.totalItems<0)||result.data.some((row:unknown)=>!row||typeof row!=='object'||Array.isArray(row)))throw new AppError('MES 查询响应不完整或业务校验未通过。',502);
 return {rows:result.data as Record<string,unknown>[],total:(unpaged?result.data.length:result.totalItems) as number,bytes:size};
}
export async function mesPages(c:MesConfig,collection:MesCollection,body:Record<string,unknown>,beforePage?:()=>Promise<void>,deadline=Infinity){
 const tasks=collection==='procedures'||collection==='schedules';
 const day=tasks&&Date.parse(String(body.endTime).slice(0,10))-Date.parse(String(body.startTime).slice(0,10))===86400000;
 const dailyTasks=new Map<string,Record<string,unknown>>();
 let pageSize=collection==='reports'?1000:tasks?500:100;
 const rows:Record<string,unknown>[]= [];let total:number|undefined,bytes=0,page=0;
 for(let request=0;request<200;request++){
  await beforePage?.();
  const result=await mesQuery(c,collection,{...body,pageNum:++page,pageSize},deadline);
  if(total===undefined)total=result.total;
  if(total!==result.total)throw new AppError('MES 分页期间记录数变化，请重新同步。',502);
  if(total>20000)throw new MesRangeError('MES 查询范围过大，请缩小时间范围。',502);
  bytes+=result.bytes;if(bytes>32*1024*1024)throw new AppError('MES 查询批次超过读取范围，请缩小来源范围。',502);
  rows.push(...result.rows);
  if(rows.length===total){
   // 同时排产会导致跨页重叠。只合并总数稳定、同一任务内容完全一致的单日结果。
   if(day&&page>1&&rows.every(r=>mesText(r.wopid))){
    for(const row of rows){
     const id=mesText(row.wopid),previous=dailyTasks.get(id);
     if(previous&&JSON.stringify(previous)!==JSON.stringify(row))throw new AppError('MES 工序分页期间任务内容发生变化。',502);
     dailyTasks.set(id,row);
    }
    if(dailyTasks.size===total)return {rows:[...dailyTasks.values()]};
    if(dailyTasks.size>total)throw new AppError('MES 工序分页期间任务标识发生变化。',502);
    if(pageSize<=400)throw new MesRangeError('MES 工序分页标识重复，未替换成功快照。',502);
    rows.length=0;
    page=0;
    pageSize-=50;
    continue;
   }
   return {rows};
  }
  if(rows.length>total||!result.rows.length)throw new AppError('MES 分页未完整返回，保留上次成功数据。',502);
 }
 throw new AppError('MES 分页超过限制，保留上次成功数据。',502);
}
const columns=[...mesOrderColumns,...mesProcedureColumns,...mesScheduleColumns,...mesReportColumns,...mesResultColumns];
const numeric=new Set(['status',...columns.filter(c=>c.type==='number').map(c=>c.key)]);
const dateFields=new Set(columns.filter(c=>c.type==='date').map(c=>c.key));
const timestamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
export function mesFormatTimestamp(value:unknown,dateOnly=false):string|null{
 const day=mesDate(value);
 if(dateOnly)return day||null;
 if(day&&(typeof value==='number'||typeof value==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(value.trim())))return timestamp.format(new Date(typeof value==='string'?value.trim():value));
 return mesText(value)||null;
}
function picker(fields:MesColumn[],...extra:string[]){
 const keys=[...new Set([...fields.map(c=>c.key),...extra])];
 return (raw:Record<string,unknown>):MesRow=>{
  const row:MesRow={};
  for(const key of keys){
   const value=raw[key];if(value!==null&&value!==undefined&&typeof value!=='string'&&typeof value!=='number')throw new AppError('MES 字段类型与接口定义不符。',502);
   if(numeric.has(key)){const number=mesNumber(value);if(value!==null&&value!==undefined&&value!==''&&number===null)throw new AppError('MES 数量或状态字段无效，未替换成功快照。',502);row[key]=number;}
   else if(dateFields.has(key)){row[key]=mesFormatTimestamp(value);}
   else row[key]=value===null||value===undefined?null:mesText(value);
  }
  return row;
 };
}
const pickReport=picker(mesReportColumns,'approveStatus');
function report(raw:Record<string,unknown>):MesRow{
 const row=pickReport(raw),status=mesText(row.approveStatus);
 if(status==='1'||status==='审批完成')return {...row,approveStatus:'1',approvalLabel:'审批完成'};
 if(status==='0'||/^审批中(?:\s*(?:\([^()]*\)|（[^（）]*）))?$/.test(status))
  return {...row,approveStatus:'0',approvalLabel:'审批中'};
 return {...row,approveStatus:null,approvalLabel:'未提供'};
}
export const mesPick={
 order:picker(mesOrderColumns,'status','allProcedure','planFollowWordNo'),
 procedure:picker(mesProcedureColumns),
 schedule:picker(mesScheduleColumns),
 report,
 result:picker(mesResultColumns),
 machine:picker(mesMachineColumns.filter(c=>!['statusLabel','lightLabel','onlineLabel','lightUpdatedAt'].includes(c.key)),'status'),
};
export function mesUnique(rows:MesRow[],keys:string[]){const seen=new Set<string>();for(const row of rows){if(keys.some(k=>!mesText(row[k])))throw new AppError('MES 数据缺少稳定标识，未替换成功快照。',502);const key=JSON.stringify(keys.map(k=>row[k]));if(seen.has(key))throw new MesRangeError('MES 分页返回重复标识，未替换成功快照。',502);seen.add(key);}return rows;}
