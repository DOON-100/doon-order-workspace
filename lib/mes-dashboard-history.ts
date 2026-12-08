import {mesDate,mesText,type MesRow} from './mes-dashboard';
import type {MesSettings} from './mes-dashboard-config';

export const historySources=['procedures','schedules','orderResults','procedureResults','complish','oee','errors','andon'] as const;
export type MesHistorySource=typeof historySources[number];
export type MesHistoryProgress={start:string;nextDay:string;through:string;coveredFrom?:string;batchDays?:number;state:'pending'|'current'|'stale';message:string};
export type MesHistory={order?:'recent-first';recent?:Partial<Record<MesHistorySource,{state:'current'|'stale';through:string;message:string}>>;nextSource:number;sources:Partial<Record<MesHistorySource,MesHistoryProgress>>};
export const mesHistoryLabels:Record<MesHistorySource,string>={procedures:'工序任务',schedules:'排产',orderResults:'工单报工结果',procedureResults:'工序报工结果',complish:'达成率',oee:'OEE',errors:'异常停机',andon:'安灯'};
export function mesShiftDay(day:string,n:number){return new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
export function mesHistoryPolicy(e:MesSettings){
 const day=(key:string,fallback:string)=>{const raw=e[key]??fallback;if(typeof raw!=='string'||mesDate(raw)!==raw||!/^20\d\d-\d\d-\d\d$/.test(raw))throw Error('MES 历史起始日期须为有效的 YYYY-MM-DD。');return raw;};
 const number=(key:string,fallback:number,max:number)=>{const raw=e[key]??String(fallback);if(typeof raw!=='string'||!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>max)throw Error('MES 重查天数或回补批次超出允许范围。');return Number(raw);};
 return {start:day('DOON_MES_HISTORY_START','2026-06-01'),procedureStart:day('DOON_MES_PROCEDURE_HISTORY_START','2026-01-01'),recentDays:number('DOON_MES_RECENT_RECHECK_DAYS',7,31),errorDays:number('DOON_MES_ERROR_RECHECK_DAYS',14,90),batchDays:number('DOON_MES_HISTORY_BATCH_DAYS',14,31)};
}
/** Upsert source facts by stable identity. An empty change-window response never erases history. */
export function mesMergeRows(previous:MesRow[],incoming:MesRow[],keys:string[]){
 const map=new Map<string,MesRow>();
 for(const row of [...previous,...incoming]){
  if(keys.some(k=>!mesText(row[k])))throw Error('MES 历史记录缺少稳定标识。');
  map.set(JSON.stringify(keys.map(k=>row[k])),row);
 }
 if(map.size>100000)throw Error('MES 历史缓存超过单来源上限，请缩小回补范围。');
 return [...map.values()];
}
/** One bounded source batch per tick; failure does not advance that source's cursor. */
export async function mesHistoryBatch(previous:MesHistory|undefined,policy:ReturnType<typeof mesHistoryPolicy>,asOf:string,read:(source:MesHistorySource,start:string,end:string)=>Promise<void>):Promise<MesHistory>{
 const sources={...(previous?.order==='recent-first'?previous.sources:{})};
 const next=Number.isSafeInteger(previous?.nextSource)&&previous!.nextSource>=0?previous!.nextSource%historySources.length:0;
 const yesterday=mesShiftDay(asOf,-1);
 for(const source of historySources){
  const start=source==='procedures'?policy.procedureStart:policy.start;
  if(sources[source]?.start!==start)sources[source]={start,nextDay:yesterday,through:'',coveredFrom:'',state:start>yesterday?'current':'pending',message:''};
 }
 for(let offset=0;offset<historySources.length;offset++){
  const index=(next+offset)%historySources.length,source=historySources[index],old=sources[source]!;
  const {start}=old;
  const batchDays=Number.isSafeInteger(old.batchDays)&&(old.batchDays??0)>0?Math.min(old.batchDays!,policy.batchDays):policy.batchDays;
  // Fill newest history first, then move backwards. Completed sources catch up new days
  // without discarding their older coverage or restarting the whole scan.
  const catchUp=Boolean(old.through&&old.through<yesterday);
  const end=catchUp?[mesShiftDay(old.through,batchDays),yesterday].sort()[0]:[old.nextDay,yesterday].sort()[0];
  const from=catchUp?mesShiftDay(old.through,1):[mesShiftDay(end,1-batchDays),start].sort().at(-1)!;
  if(start>yesterday||!catchUp&&old.nextDay<start){sources[source]={...old,state:'current'};continue;}
  try{
   await read(source,from,end);
   const nextDay=catchUp?old.nextDay:mesShiftDay(from,-1),through=catchUp||!old.through?end:old.through;
   sources[source]={start,nextDay,through,coveredFrom:old.coveredFrom?[old.coveredFrom,from].sort()[0]:from,batchDays,state:nextDay<start&&through>=yesterday?'current':'pending',message:''};
  }catch{sources[source]={...old,batchDays:Math.max(1,Math.floor(batchDays/2)),state:'stale',message:'本批未完成，缩小批次并保留已有缓存，下轮继续。'};}
  return {order:'recent-first',nextSource:(index+1)%historySources.length,sources};
 }
 return {order:'recent-first',nextSource:next,sources};
}
