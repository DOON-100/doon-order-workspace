import {createHash} from 'node:crypto';
import {Worker,workerData,parentPort} from 'node:worker_threads';
import {resolve} from 'node:path';
import {mesConfigurationFor,mesSyncIntervalFor} from './mes-configuration.mjs';
import {intervalSchedule} from './fixed-schedule.mjs';
import {createFixedScheduler} from './fixed-scheduler.mjs';

if(parentPort&&workerData?.mesTask){
 const {db}=await import('./runtime.mjs');
 try{
  const {runMesDashboardWorker}=await import('./workspace-api.mjs');
  parentPort.postMessage(await runMesDashboardWorker(workerData.mesTask));
 }finally{db.close();}
}

export function runMesThread(input,settings=process.env){
 const env=Object.fromEntries(Object.entries(settings).filter(([name,value])=>name.startsWith('DOON_MES_')&&typeof value==='string'));
 if(process.env.TZ)env.TZ=process.env.TZ;
 env.DOON_DATA_DIR=resolve(process.env.DOON_DATA_DIR||'lan-data');
 return new Promise((done,fail)=>{
  const worker=new Worker(new URL(import.meta.url),{env,execArgv:[],workerData:{mesTask:input}});
  let result;
  worker.once('message',value=>{result=value;});
  worker.once('error',fail);
  worker.once('exit',code=>code===0&&result?.completedAt?done(result):fail(Error('MES 后台同步未完成。')));
 });
}

export function mesDashboardScheduleConfig(env=process.env){
 if(env.DOON_MES_SYNC_ENABLED!=='1')return null;
 const {config}=mesConfigurationFor(env);
 if(!config)throw Error('MES 连接配置尚未就绪。');
 const seconds=mesSyncIntervalFor(env);if(seconds===null)throw Error('MES 定时间隔无效。');
 return {schedule:intervalSchedule(seconds),leaseMs:45000,renewMs:10000,bindingHash:createHash('sha256').update(JSON.stringify(config)).digest('hex')};
}
export function createMesDashboardScheduler(options){
 const clock=options.clock||Date.now,baseTimers=options.timers||{setTimeout,clearTimeout};
 let failures=0,notBefore=0;
 return createFixedScheduler({...options,clock,leaseTable:'mes_dashboard_lease',statusTable:'mes_dashboard_schedule_status',taskLabel:'MES 定时同步',
  timers:{setTimeout:(fn,delay)=>baseTimers.setTimeout(fn,Math.max(delay,notBefore-clock())),clearTimeout:timer=>baseTimers.clearTimeout(timer)},
  runWorker:async input=>{
   try{const result=await options.runWorker(input);failures=0;notBefore=clock()+options.config.schedule.intervalMs;return result;}
   catch(error){failures++;notBefore=clock()+Math.min(900000,60000*2**Math.min(failures-1,4));throw error;}
  }});
}
