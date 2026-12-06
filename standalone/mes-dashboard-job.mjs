import {createHash} from 'node:crypto';
import {mesConfigurationFor,mesSyncIntervalFor} from './mes-configuration.mjs';
import {intervalSchedule} from './fixed-schedule.mjs';
import {createFixedScheduler} from './fixed-scheduler.mjs';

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
