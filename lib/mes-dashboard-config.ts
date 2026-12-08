import {mesText,mesNumber} from './mes-dashboard';
import {mesHistoryPolicy} from './mes-dashboard-history';

export type MesConfig={baseUrl:string;keyId:string;secret:string;statuses:number[];departmentId:number|null;shiftStart:string;shiftEnd:string};
export type MesSettings=Record<string,unknown>;
/** Pure validation: no database, network, environment reads or logging. */
export function mesConfigurationFor(e:MesSettings):{config:MesConfig|null;message:string}{
 if(e.DOON_MES_READONLY_ENABLED!=='1'||!mesText(e.DOON_MES_ACCESS_KEY_ID)||!mesText(e.DOON_MES_ACCESS_KEY_SECRET))return {config:null,message:'尚未配置 MES 只读凭证。请由管理员在服务端私有配置中设置 AccessKeyId、AccessKeySecret。'};
 try{
  try{mesHistoryPolicy(e);}catch(error){return {config:null,message:(error as Error).message};}
  const url=new URL(mesText(e.DOON_MES_BASE_URL));
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname.replace(/\/$/,'')!=='/lightmesapi')throw Error();
  if(url.protocol==='http:'&&e.DOON_MES_ALLOW_HTTP!=='1')return {config:null,message:'MES 地址使用 HTTP，须先确认 HTTPS 或明确配置受控网络通道。'};
  const statuses=JSON.parse(mesText(e.DOON_MES_WORKORDER_STATUSES)||'null');
  if(!Array.isArray(statuses)||!statuses.length||statuses.length>20||!statuses.every(n=>Number.isSafeInteger(n)&&n>=0))return {config:null,message:'请先配置已核实的 MES 工单查询状态范围。'};
  const did=mesNumber(e.DOON_MES_DEPARTMENT_ID),departmentId=did!==null&&Number.isSafeInteger(did)&&did>0?did:null;
  const shiftStart=mesText(e.DOON_MES_SHIFT_START),shiftEnd=mesText(e.DOON_MES_SHIFT_END),time=/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
  if((shiftStart||shiftEnd)&&(!time.test(shiftStart)||!time.test(shiftEnd)))return {config:null,message:'MES 班次开始和结束时间须成对填写，格式为 HH:mm:ss。'};
  return {config:{baseUrl:url.toString().replace(/\/$/,''),keyId:mesText(e.DOON_MES_ACCESS_KEY_ID),secret:mesText(e.DOON_MES_ACCESS_KEY_SECRET),statuses:[...new Set<number>(statuses)],departmentId,shiftStart,shiftEnd},message:''};
 }catch{return {config:null,message:'MES 服务端连接配置无效，请检查地址及查询状态配置。'};}
}
export function mesSyncIntervalFor(e:MesSettings):number|null{
 const raw=e.DOON_MES_SYNC_INTERVAL_SECONDS??'60';
 if(typeof raw!=='string'||!/^\d{2,5}$/.test(raw))return null;
 const interval=Number(raw);return interval>=60&&interval<=86400?interval:null;
}
export function mesConfigurationReadiness(e:MesSettings){
 const {config,message}=mesConfigurationFor(e),interval=mesSyncIntervalFor(e);
 // Validate non-secret settings even before real keys have been supplied.
 const prepared=mesConfigurationFor({...e,DOON_MES_READONLY_ENABLED:'1',DOON_MES_ACCESS_KEY_ID:'validation-only',DOON_MES_ACCESS_KEY_SECRET:'validation-only'});
 return {enabled:e.DOON_MES_READONLY_ENABLED==='1',keyIdPresent:!!mesText(e.DOON_MES_ACCESS_KEY_ID),keySecretPresent:!!mesText(e.DOON_MES_ACCESS_KEY_SECRET),baseUrlPresent:!!mesText(e.DOON_MES_BASE_URL),statusesPresent:!!mesText(e.DOON_MES_WORKORDER_STATUSES),configured:!!config,message,parametersReady:!!prepared.config,parameterMessage:prepared.message,reportsReady:!!(prepared.config&&prepared.config.departmentId!==null&&prepared.config.shiftStart&&prepared.config.shiftEnd),automaticRequested:e.DOON_MES_SYNC_ENABLED==='1',intervalValid:interval!==null,intervalSeconds:interval};
}
