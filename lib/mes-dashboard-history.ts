import {mesDate,mesText,type MesRow} from './mes-dashboard';
import type {MesSettings} from './mes-dashboard-config';

export const historySources=['procedures','schedules','orderResults','procedureResults','complish','oee','errors','andon'] as const;
export type MesHistorySource=typeof historySources[number];
export type MesHistoryProgress={start:string;nextDay:string;through:string;coveredFrom?:string;batchDays?:number;state:'pending'|'current'|'stale';message:string;round?:number;reconciledThrough?:string};
export type MesHistory={order?:'recent-first';rescan?:boolean;recent?:Partial<Record<MesHistorySource,{state:'current'|'stale';through:string;message:string}>>;nextSource:number;sources:Partial<Record<MesHistorySource,MesHistoryProgress>>};
export const mesHistoryLabels:Record<MesHistorySource,string>={procedures:'工序任务',schedules:'排产',orderResults:'工单报工结果',procedureResults:'工序报工结果',complish:'达成率',oee:'OEE',errors:'异常停机',andon:'安灯'};
export function mesShiftDay(day:string,n:number){return new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
export function mesHistoryPolicy(e:MesSettings){
 const day=(key:string,fallback:string)=>{const raw=e[key]??fallback;if(typeof raw!=='string'||mesDate(raw)!==raw||!/^20\d\d-\d\d-\d\d$/.test(raw))throw Error('MES 历史起始日期须为有效的 YYYY-MM-DD。');return raw;};
 const number=(key:string,fallback:number,max:number)=>{const raw=e[key]??String(fallback);if(typeof raw!=='string'||!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>max)throw Error('MES 重查天数或回补批次超出允许范围。');return Number(raw);};
 return {start:day('DOON_MES_HISTORY_START','2026-06-01'),procedureStart:day('DOON_MES_PROCEDURE_HISTORY_START','2026-01-01'),recentDays:number('DOON_MES_RECENT_RECHECK_DAYS',7,31),errorDays:number('DOON_MES_ERROR_RECHECK_DAYS',14,90),batchDays:number('DOON_MES_HISTORY_BATCH_DAYS',14,31)};
}
export function mesMergeRows(previous:MesRow[],incoming:MesRow[],keys:string[]){
 const map=new Map<string,MesRow>();
 for(const rows of [previous,incoming])for(const row of rows){
  if(keys.some(k=>!mesText(row[k])))throw Error('MES 历史记录缺少稳定标识。');
  const key=JSON.stringify(keys.map(k=>row[k])),saved=map.get(key);
  // 倒序回补可能再次返回同一任务，保留本轮较近日期已经读到的值。
  if(saved&&row._seen&&row._seen===saved._seen&&mesText(row._from)<mesText(saved._from))continue;
  map.set(key,row);
 }
 if(map.size>100000)throw Error('MES 历史缓存超过单来源上限，请缩小回补范围。');
 return [...map.values()];
}
type HistoryPolicy=ReturnType<typeof mesHistoryPolicy>;
type HistoryOptions={currentDay:boolean;maxBatches:number;deadline:number};
const isTaskSource=(name:MesHistorySource)=>name==='procedures'||name==='schedules';

// 近期查询已完整返回。跨日续跑时只有日期连续，才能直接推进上界。
function taskProgress(old:MesHistoryProgress|undefined,start:string,asOf:string,policy:HistoryPolicy,restart=false):MesHistoryProgress{
 const recentStart=mesShiftDay(asOf,1-policy.recentDays);
 if(restart||!old?.round||old.start!==start||old.state==='current'&&old.reconciledThrough!==asOf){
  const nextDay=mesShiftDay(recentStart,-1),complete=nextDay<start;
  return {start,nextDay,through:asOf,coveredFrom:start>recentStart?start:recentStart,
   round:(old?.round??0)+1,state:complete?'current':'pending',message:'',
   reconciledThrough:complete?asOf:undefined};
 }
 if(old.through>=asOf||old.through<mesShiftDay(recentStart,-1))return old;
 return {...old,through:asOf};
}

// 工序与排产的近期查询已成功。其他来源只跳过本次确认取全的日期。
export function mesRescanHistory(previous:MesHistory|undefined,policy:HistoryPolicy,asOf:string,verifiedFrom:Partial<Record<MesHistorySource,string>>={}):MesHistory{
 const sources:MesHistory['sources']={},yesterday=mesShiftDay(asOf,-1);
 for(const source of historySources){
  const start=source==='procedures'?policy.procedureStart:policy.start;
  if(isTaskSource(source)){
   sources[source]=taskProgress(previous?.sources[source],start,asOf,policy,true);
   continue;
  }
  const verified=verifiedFrom[source];
  const coveredFrom=verified&&verified<=yesterday&&start<=yesterday?(verified<start?start:verified):'';
  const nextDay=coveredFrom?mesShiftDay(coveredFrom,-1):yesterday;
  sources[source]={start,nextDay,coveredFrom,through:coveredFrom?yesterday:'',state:nextDay<start?'current':'pending',message:''};
 }
 return {order:'recent-first',rescan:true,nextSource:0,sources};
}

export function mesTaskRows(previous:MesRow[],history:MesRow[],recent:MesRow[],keys:string[],old:MesHistoryProgress|undefined,progress:MesHistoryProgress,asOf:string,currentDay:boolean){
 const round=progress.round??0;
 const scanned=history.concat(recent).map(row=>({...row,_seen:round}));
 // 工序没有变更时间，用返回该行的查询起点保护缩短范围后可能未覆盖的旧行。
 const cached=previous.map(row=>row._from||!old?row:{...row,_from:old.start});
 const merged=mesMergeRows(cached,scanned,keys);
 if(!currentDay||!round||progress.reconciledThrough!==asOf||old?.round===round&&old.reconciledThrough===asOf)return merged;
 return merged.filter(row=>row._seen===round||mesText(row._from)<progress.start||mesText(row._from)>asOf);
}

export async function mesHistoryBatch(previous:MesHistory|undefined,policy:HistoryPolicy,asOf:string,read:(source:MesHistorySource,start:string,end:string)=>Promise<void>,options:HistoryOptions={currentDay:true,maxBatches:1,deadline:Infinity}):Promise<MesHistory>{
 const sources={...(previous?.order==='recent-first'?previous.sources:{})};
 const first=Number.isSafeInteger(previous?.nextSource)&&previous!.nextSource>=0?previous!.nextSource%historySources.length:0;
 let nextSource=first,attempts=0;
 const yesterday=mesShiftDay(asOf,-1);
 for(const source of historySources){
  const start=source==='procedures'?policy.procedureStart:policy.start;
  if(isTaskSource(source)){
   if(options.currentDay&&start<=asOf){
    sources[source]=taskProgress(sources[source],start,asOf,policy);
    continue;
   }
   if(sources[source]?.round)continue;
  }
  const prior=sources[source];
  if(prior?.start!==start)sources[source]={start,nextDay:yesterday,through:'',coveredFrom:'',state:start>yesterday?'current':'pending',message:''};
  else if(previous?.rescan&&prior.state==='current'&&start<=yesterday&&prior.through<yesterday){
   sources[source]={...prior,nextDay:prior.through?prior.nextDay:yesterday,state:'pending'};
  }
 }
 for(let offset=0;offset<historySources.length;offset++){
  const index=(first+offset)%historySources.length,source=historySources[index],old=sources[source]!;
  if(isTaskSource(source)&&old.round&&(!options.currentDay||old.start!==(source==='procedures'?policy.procedureStart:policy.start)))continue;
  const {start}=old;
  const target=old.round?asOf:yesterday;
  const batchDays=Number.isSafeInteger(old.batchDays)&&(old.batchDays??0)>0?Math.min(old.batchDays!,policy.batchDays):policy.batchDays;
  const catchUp=Boolean(old.through&&old.through<target);
  const end=catchUp?[mesShiftDay(old.through,batchDays),target].sort()[0]:[old.nextDay,target].sort()[0];
  const from=catchUp?mesShiftDay(old.through,1):[mesShiftDay(end,1-batchDays),start].sort().at(-1)!;
  if(start>target||!catchUp&&old.nextDay<start)continue;
  if(attempts>=options.maxBatches||Date.now()>=options.deadline)break;
  attempts++;
  nextSource=(index+1)%historySources.length;
  try{
   await read(source,from,end);
   const nextDay=catchUp?old.nextDay:mesShiftDay(from,-1),through=catchUp||!old.through?end:old.through;
   const complete=nextDay<start&&through>=target;
   sources[source]={...old,nextDay,through,coveredFrom:old.coveredFrom?[old.coveredFrom,from].sort()[0]:from,batchDays,state:complete?'current':'pending',message:'',
    ...(old.round&&complete?{reconciledThrough:asOf}:{})};
  }catch{sources[source]={...old,batchDays:Math.max(1,Math.floor(batchDays/2)),state:'stale',message:'本批未完成，缩小批次并保留已有缓存，下轮继续。'};}
 }
 const rescan=previous?.rescan&&historySources.some(source=>sources[source]?.state!=='current');
 return {order:'recent-first',nextSource,sources,...(rescan?{rescan:true}:{})};
}
