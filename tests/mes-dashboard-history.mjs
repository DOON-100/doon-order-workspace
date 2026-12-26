import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundled=await build({entryPoints:['lib/mes-dashboard-history.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {mesHistoryPolicy,mesHistoryBatch:refreshHistory,mesRescanHistory,mesMergeRows,mesTaskRows,historySources}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const mesHistoryBatch=(...args)=>refreshHistory(...args,{currentDay:false,maxBatches:1,deadline:Infinity});
const policy=mesHistoryPolicy({DOON_MES_HISTORY_START:'2026-12-01',DOON_MES_PROCEDURE_HISTORY_START:'2026-11-01',DOON_MES_HISTORY_BATCH_DAYS:'2'});
assert.equal(policy.recentDays,7);assert.equal(policy.errorDays,14);
for(const invalid of [{DOON_MES_HISTORY_START:'2026-02-30'},{DOON_MES_HISTORY_START:'2026-06-01 trailing'},{DOON_MES_RECENT_RECHECK_DAYS:'0'},{DOON_MES_ERROR_RECHECK_DAYS:'91'},{DOON_MES_HISTORY_BATCH_DAYS:'32'}])assert.throws(()=>mesHistoryPolicy(invalid));
let history,reads=[];
const read=async(...args)=>reads.push(args);
history=await mesHistoryBatch(history,policy,'2026-12-08',read);
assert.deepEqual(reads,[['procedures','2026-12-06','2026-12-07']]);
assert.equal(history.sources.procedures.nextDay,'2026-12-05');
history=JSON.parse(JSON.stringify(history));
history=await mesHistoryBatch(history,policy,'2026-12-08',()=>{throw Error('synthetic secret is never persisted');});
assert.equal(history.sources.schedules.nextDay,'2026-12-07');assert.equal(history.sources.schedules.through,'');assert.equal(history.sources.schedules.state,'stale');assert(!JSON.stringify(history).includes('synthetic secret'));
for(let i=0;i<historySources.length;i++)history=await mesHistoryBatch(history,policy,'2026-12-08',read);
assert.equal(history.sources.schedules.nextDay,'2026-12-06');
assert(reads.some(([name,start,end])=>name==='schedules'&&start==='2026-12-07'&&end==='2026-12-07'));
const previous=[{wopid:'9223372036854775806',completedQty:null},{wopid:'2',completedQty:4}];
assert.deepEqual(mesMergeRows(previous,[],['wopid']),previous);
assert.deepEqual(mesMergeRows(previous,[{wopid:'2',completedQty:0}],['wopid']),[previous[0],{wopid:'2',completedQty:0}]);
assert.throws(()=>mesMergeRows(previous,[{completedQty:9}],['wopid']));
const reset=await mesHistoryBatch({...history,nextSource:0},{...policy,procedureStart:'2026-10-01'},'2026-12-08',read);
assert.equal(reset.sources.procedures.start,'2026-10-01');assert.deepEqual(reset.sources.schedules,history.sources.schedules);
for(let i=0;i<200;i++)history=await mesHistoryBatch(history,policy,'2026-12-08',read);
assert(historySources.every(name=>history.sources[name].state==='current'));
reads=[];history=await mesHistoryBatch(history,policy,'2026-12-08',read);assert.deepEqual(reads,[]);
history=await mesHistoryBatch(history,policy,'2026-12-09',read);assert.equal(reads.length,1);assert.equal(reads[0][1],'2026-12-08');
console.log('PASS MES history: bounded fair batches, persisted restart/resume, failed-window retry, valid dates, stable IDs, unknown/zero, empty-day preservation and next-day catch-up.');

const options={currentDay:true,maxBatches:3,deadline:Infinity};
const daily={...policy,procedureStart:'2026-12-01',recentDays:2};
const sweep=async(previous,day,read=async()=>{},config=daily)=>refreshHistory(previous,config,day,read,options);
const rowsFor=(before,after,rows,historical=[],recent=[])=>mesTaskRows(rows,historical,recent,['wopid'],before?.sources.procedures,after.sources.procedures,after.sources.procedures.through,true);
const damaged={...history,nextSource:0};
const expired=await refreshHistory(damaged,daily,'2026-12-08',assert.fail,{...options,deadline:0});
assert.equal(expired.nextSource,0);
assert.equal(expired.sources.procedures.nextDay,'2026-12-06');
assert.equal(expired.sources.procedures.reconciledThrough,undefined);
assert.equal(expired.sources.procedures.round,1);
assert.deepEqual(rowsFor(damaged,expired,previous).map(row=>row.wopid),previous.map(row=>row.wopid));
reads=[];
let active=await sweep(expired,'2026-12-08',async(...args)=>{
 reads.push(args);
 if(args[0]==='procedures')throw Error('invalid page');
});
assert.deepEqual(reads,[['procedures','2026-12-05','2026-12-06'],['schedules','2026-12-05','2026-12-06']]);
assert.equal(active.sources.procedures.state,'stale');
assert.equal(active.sources.procedures.nextDay,'2026-12-06');
assert.equal(active.sources.procedures.batchDays,1);
let taskRows=rowsFor(expired,active,previous,[],[{wopid:'recent',_from:'2026-12-07'}]);
assert.equal(taskRows.length,3);
const manual=await mesHistoryBatch(active,daily,'2026-12-03',assert.fail);
assert.deepEqual(manual.sources.procedures,active.sources.procedures);
assert.deepEqual(manual.sources.schedules,active.sources.schedules);
const days=[];
for(let i=0;i<6;i++){
 const prior=active;
 active=await sweep(structuredClone(prior),'2026-12-08',async(source,from,end)=>{
  if(source!=='procedures')return;
  assert.equal(from,end);
  days.push(from);
 });
 const historical=i===0?[{wopid:'2',completedQty:0,_from:'2026-12-06'}]:i===1?[{wopid:'2',completedQty:5,_from:'2026-12-05'}]:[];
 taskRows=rowsFor(prior,active,taskRows,historical);
 assert.equal(taskRows.length,i===5?2:3);
}
assert.deepEqual(days,['2026-12-06','2026-12-05','2026-12-04','2026-12-03','2026-12-02','2026-12-01']);
assert.equal(active.sources.procedures.reconciledThrough,'2026-12-08');
assert.equal(active.sources.schedules.reconciledThrough,'2026-12-08');
assert.deepEqual(taskRows.map(row=>row.wopid),['2','recent']);
assert.equal(taskRows[0].completedQty,0);
assert.deepEqual(await sweep(active,'2026-12-08',assert.fail),active);
reads=[];
const repeat=await sweep({...active,nextSource:0},'2026-12-09',read);
assert.equal(reads.length,3);
assert.deepEqual(reads[0],['procedures','2026-12-06','2026-12-07']);
assert.equal(repeat.sources.procedures.round,2);
assert.equal(repeat.sources.procedures.reconciledThrough,undefined);
const later=await sweep({...repeat,nextSource:0},'2026-12-10');
assert.equal(later.sources.procedures.round,2);
assert.equal(later.sources.procedures.nextDay,'2026-12-03');
assert.equal(later.sources.procedures.through,'2026-12-10');
reads=[];
const gap=await sweep({...later,nextSource:0},'2026-12-17',read);
assert.deepEqual(reads[0],['procedures','2026-12-11','2026-12-12']);
assert.equal(gap.sources.procedures.nextDay,'2026-12-03');
assert.equal(gap.sources.procedures.through,'2026-12-12');
assert.equal(gap.sources.procedures.reconciledThrough,undefined);
const narrowed=await sweep(gap,'2026-12-17',read,{...daily,procedureStart:'2026-12-16'});
assert.equal(narrowed.sources.procedures.round,3);
assert.equal(narrowed.sources.procedures.reconciledThrough,'2026-12-17');
assert.deepEqual(rowsFor(gap,narrowed,taskRows),taskRows);
console.log('PASS MES task reconciliation: full validated rounds only, resumable daily scans, no missing days after downtime, bounded fair catch-up and protected historical queries.');

const asOf='2026-04-01';
const longRange={start:'2025-12-24',procedureStart:'2025-12-20',batchDays:8,recentDays:3,errorDays:9};
const shortRange={...longRange,start:'2026-03-31',procedureStart:'2026-03-30'};
const taskSources=['procedures','schedules'];
function checkCoverage(result,config){
 for(const source of historySources){
  const entry=result.sources[source],start=source==='procedures'?config.procedureStart:config.start;
  assert.equal(entry.state,'current',source);
  assert.equal(entry.start,start,source);
  assert.equal(entry.coveredFrom,start,source);
  assert(entry.nextDay<start,source);
  assert.equal(entry.through,taskSources.includes(source)?asOf:'2026-03-31',source);
  if(taskSources.includes(source))assert.equal(entry.reconciledThrough,asOf,source);
 }
}
const verifiedFrom={
 orderResults:'2026-03-30',procedureResults:'2026-03-30',errors:'2026-03-24',
 complish:'2026-01-02',oee:'2026-01-02',andon:'2026-01-02',
};
const shortScan=mesRescanHistory(undefined,shortRange,asOf,verifiedFrom);
assert.equal(shortScan.rescan,true);
checkCoverage(shortScan,shortRange);
assert.equal((await sweep(shortScan,asOf,assert.fail,shortRange)).rescan,undefined);
const crossedMidnight=await refreshHistory(shortScan,{...shortRange,recentDays:4},'2026-04-02',assert.fail,{...options,deadline:0});
assert.equal(crossedMidnight.rescan,true);
assert.equal(crossedMidnight.sources.oee.state,'pending');
assert.equal(shortScan.sources.oee.state,'current');
const unverified=mesRescanHistory(shortScan,shortRange,asOf);
const singleDayReads=[];
const readSingleDay=async(...args)=>singleDayReads.push(args);
const unfinished=await sweep(unverified,asOf,readSingleDay,shortRange);
assert.equal(unfinished.rescan,true);
const completed=await sweep(unfinished,asOf,readSingleDay,shortRange);
assert.deepEqual(singleDayReads.sort(),Object.keys(verifiedFrom).sort().map(source=>[source,'2026-03-31','2026-03-31']));
checkCoverage(completed,shortRange);
assert.equal(completed.rescan,undefined);
const partial=mesRescanHistory(completed,shortRange,asOf,{orderResults:'2026-03-30'});
assert.equal(partial.sources.orderResults.state,'current');
assert.equal(partial.sources.procedureResults.state,'pending');

const lastDays={
 procedures:'2026-03-29',schedules:'2026-03-29',orderResults:'2026-03-29',procedureResults:'2026-03-29',
 errors:'2026-03-23',complish:'2026-01-01',oee:'2026-01-01',andon:'2026-01-01',
};
function calendarDays(start,end){
 const result=[];
 for(let t=Date.parse(start);t<=Date.parse(end);t+=86400000)result.push(new Date(t).toISOString().slice(0,10));
 return result;
}
const collected=Object.fromEntries(historySources.map(source=>[source,[]]));
const originalScan=structuredClone(completed);
let rescan=mesRescanHistory(completed,longRange,asOf,verifiedFrom);
assert.equal(rescan.rescan,true);
assert.equal(expired.rescan,undefined);
assert.deepEqual(await refreshHistory(rescan,longRange,asOf,assert.fail,{...options,deadline:0}),rescan);
for(const source of historySources)assert.equal(rescan.sources[source].nextDay,lastDays[source],source);
for(const source of taskSources)assert.equal(rescan.sources[source].round,completed.sources[source].round+1);
const originalRows=[
 {wopid:'before-range',_seen:completed.sources.procedures.round,_from:'2025-12-19'},
 {wopid:'obsolete',_seen:completed.sources.procedures.round,_from:'2025-12-20'},
];
let refreshed=rowsFor(completed,rescan,originalRows);
assert.deepEqual(refreshed,originalRows);
const failedWindows=[];
for(let i=0;i<200&&historySources.some(source=>rescan.sources[source].state!=='current');i++){
 const prior=rescan;
 const received=[];
 let failed=false;
 rescan=await sweep(prior,asOf,async(source,from,end)=>{
  if(source==='procedures'&&failedWindows.length<4){
   failedWindows.push([from,end]);
   failed=true;
   throw Error('temporary upstream error');
  }
  collected[source].push(...calendarDays(from,end));
  if(source==='procedures')received.push({wopid:'received',_from:from});
 },longRange);
 assert.equal(rescan.rescan,historySources.some(source=>rescan.sources[source].state!=='current')?true:undefined);
 if(failed){
  assert.equal(rescan.sources.procedures.state,'stale');
  assert.equal(rescan.sources.procedures.nextDay,prior.sources.procedures.nextDay);
  assert.equal(rescan.sources.procedures.reconciledThrough,undefined);
  assert.equal(rescan.sources.procedures.batchDays,[4,2,1,1][failedWindows.length-1]);
  assert(historySources.some(source=>source!=='procedures'&&collected[source].length>0));
 }
 refreshed=rowsFor(prior,rescan,refreshed,received);
 if(rescan.sources.procedures.state!=='current')assert(refreshed.some(row=>row.wopid==='obsolete'));
}
assert.deepEqual(failedWindows,['2026-03-22','2026-03-26','2026-03-28','2026-03-29'].map(from=>[from,'2026-03-29']));
assert.deepEqual(completed,originalScan);
checkCoverage(rescan,longRange);
assert.equal(rescan.rescan,undefined);
for(const source of historySources){
 const start=source==='procedures'?longRange.procedureStart:longRange.start;
 assert.deepEqual(collected[source].sort(),calendarDays(start,lastDays[source]),source);
}
assert.deepEqual(refreshed.map(row=>row.wopid),['before-range','received']);
const resumed=await sweep(rescan,asOf,assert.fail,longRange);
assert.deepEqual(resumed.sources,rescan.sources);
console.log('PASS MES rescan skips only verified windows, retries a failed day while other sources progress, and retires old rows only after full coverage.');
