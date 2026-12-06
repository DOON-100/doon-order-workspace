import {env} from 'cloudflare:workers';
import {AppError} from './store';
import {mesText,mesNumber,type MesRow,type MesColumn,mesOrderColumns,mesProcedureColumns,mesScheduleColumns,mesReportColumns} from './mes-dashboard';

type Settings=Record<string,unknown>;
export type MesConfig={baseUrl:string;keyId:string;secret:string;statuses:number[];departmentId:number|null;shiftStart:string;shiftEnd:string};
export function mesSettings(){return env as unknown as Settings;}
export function mesConfiguration():{config:MesConfig|null;message:string}{
 const e=mesSettings();
 if(e.DOON_MES_READONLY_ENABLED!=='1'||!mesText(e.DOON_MES_ACCESS_KEY_ID)||!mesText(e.DOON_MES_ACCESS_KEY_SECRET))return {config:null,message:'尚未配置 MES 只读凭证。请由管理员在服务端私有配置中设置 AccessKeyId、AccessKeySecret。'};
 try{
  const url=new URL(mesText(e.DOON_MES_BASE_URL));
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname.replace(/\/$/,'')!=='/lightmesapi')throw Error();
  if(url.protocol==='http:'&&e.DOON_MES_ALLOW_HTTP!=='1')return {config:null,message:'MES 地址使用 HTTP，须先确认 HTTPS 或明确配置受控网络通道。'};
  const statuses=JSON.parse(mesText(e.DOON_MES_WORKORDER_STATUSES)||'null');
  if(!Array.isArray(statuses)||!statuses.length||statuses.length>20||!statuses.every(n=>Number.isSafeInteger(n)&&n>=0))return {config:null,message:'请先配置已核实的 MES 工单查询状态范围。'};
  const did=mesNumber(e.DOON_MES_DEPARTMENT_ID),departmentId=did!==null&&Number.isSafeInteger(did)&&did>0?did:null;
  const shiftStart=mesText(e.DOON_MES_SHIFT_START),shiftEnd=mesText(e.DOON_MES_SHIFT_END);
  return {config:{baseUrl:url.toString().replace(/\/$/,''),keyId:mesText(e.DOON_MES_ACCESS_KEY_ID),secret:mesText(e.DOON_MES_ACCESS_KEY_SECRET),statuses:[...new Set(statuses)],departmentId,shiftStart,shiftEnd},message:''};
 }catch{return {config:null,message:'MES 服务端连接配置无效，请检查地址及查询状态配置。'};}
}
export async function mesHash(value:unknown){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value)))),n=>n.toString(16).padStart(2,'0')).join('');}
export function mesBinding(config:MesConfig){return mesHash(config);}
/** Preserve int64 identifiers before JSON.parse can round them; do not alter string tokens. */
export function parseMesJson(raw:string):any{return JSON.parse(raw.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,token=>token[0]!=='"'&&/^-?\d+$/.test(token)&&!Number.isSafeInteger(Number(token))?JSON.stringify(token):token));}
const paths={orders:'/open/workorderController/filterWorkorder',procedures:'/open/workorderController/selectWorkorderProcedure',schedules:'/open/workorderController/selectProductionBackParamsByTime',reports:'/open/workorderController/selectWorkorderTaskActionStatistics'} as const;
export type MesCollection=keyof typeof paths;
let nextRequestAt=0;
async function reserveRequest(){const wait=Math.max(0,nextRequestAt-Date.now());nextRequestAt=Math.max(nextRequestAt,Date.now())+150;if(wait)await new Promise(resolve=>setTimeout(resolve,wait));}
export async function mesQuery(c:MesConfig,collection:MesCollection,body:Record<string,unknown>){
 await reserveRequest();let response:Response;
 try{response=await fetch(c.baseUrl+paths[collection],{method:'POST',headers:{'Content-Type':'application/json',AccessKeyId:c.keyId,AccessKeySecret:c.secret},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw new AppError('MES 查询连接失败或超时；上次成功数据仍保留。',502);}
 if(!response.ok)throw new AppError('MES 查询未成功（HTTP '+response.status+'）；请核对连接和只读权限。',502);
 const length=Number(response.headers.get('Content-Length')||0);if(length>8*1024*1024)throw new AppError('MES 单页响应超过安全读取范围，请缩小查询范围。',502);
 let raw='';const reader=response.body?.getReader();if(!reader)throw new AppError('MES 未返回完整查询结果。',502);
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>8*1024*1024){await reader.cancel();throw Error();}chunks.push(part.value);}const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}raw=new TextDecoder().decode(bytes);}catch{throw new AppError('MES 响应读取失败或超过限制，上次数据仍保留。',502);}
 let result:any;try{result=parseMesJson(raw);}catch{throw new AppError('MES 响应不是有效 JSON。',502);}
 if(result?.success!==true||!Array.isArray(result.data)||!Number.isSafeInteger(result.totalItems)||result.totalItems<0)throw new AppError('MES 查询响应不完整或业务校验未通过。',502);
 return {rows:result.data as Record<string,unknown>[],total:result.totalItems as number,raw};
}
export async function mesPages(c:MesConfig,collection:MesCollection,body:Record<string,unknown>){
 const rows:Record<string,unknown>[]=[],raw:string[]=[];let total:number|undefined,bytes=0;
 for(let page=1;page<=200;page++){
  const result=await mesQuery(c,collection,{...body,pageNum:page,pageSize:100});
  if(total===undefined)total=result.total;
  if(total!==result.total||total>20000)throw new AppError('MES 查询范围过大或分页期间记录数变化，请重新同步。',502);
  bytes+=new TextEncoder().encode(result.raw).byteLength;if(bytes>32*1024*1024)throw new AppError('MES 查询批次超过读取范围，请缩小来源范围。',502);
  raw.push(result.raw);rows.push(...result.rows);
  if(rows.length===total)return {rows,raw};
  if(rows.length>total||!result.rows.length)throw new AppError('MES 分页未完整返回，保留上次成功数据。',502);
 }
 throw new AppError('MES 分页超过限制，保留上次成功数据。',502);
}
const numeric=new Set(['status',...[...mesOrderColumns,...mesProcedureColumns,...mesScheduleColumns,...mesReportColumns].filter(c=>c.type==='number').map(c=>c.key)]);
export function mesPick(raw:Record<string,unknown>,columns:MesColumn[],extra:string[]=[]):MesRow{
 const row:MesRow={};for(const key of new Set([...columns.map(c=>c.key),...extra])){
  const value=raw[key];if(value!==null&&value!==undefined&&typeof value!=='string'&&typeof value!=='number')throw new AppError('MES 字段类型与接口定义不符。',502);
  if(numeric.has(key)){const number=mesNumber(value);if(value!==null&&value!==undefined&&value!==''&&number===null)throw new AppError('MES 数量或状态字段无效，未替换成功快照。',502);row[key]=number;}
  else row[key]=value===null||value===undefined?null:mesText(value);
 }
 return row;
}
export function mesUnique(rows:MesRow[],keys:string[]){const seen=new Set<string>();for(const row of rows){if(keys.some(k=>!mesText(row[k])))throw new AppError('MES 数据缺少稳定标识，未替换成功快照。',502);const key=JSON.stringify(keys.map(k=>row[k]));if(seen.has(key))throw new AppError('MES 分页返回重复标识，未替换成功快照。',502);seen.add(key);}return rows;}
