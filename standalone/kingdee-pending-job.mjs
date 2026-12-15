import {createHash} from 'node:crypto';
import {dailySchedule,weeklySchedule} from './fixed-schedule.mjs';
import {createFixedScheduler} from './fixed-scheduler.mjs';

export function kingdeePendingScheduleConfig(env=process.env){
 if(env.DOON_KINGDEE_PENDING_SYNC_ENABLED!=='1')return null;
 const bindingHash=createHash('sha256').update(JSON.stringify(['kingdee-pending-schedule-v1',env.DOON_KINGDEE_CLIENT_ID||'',env.DOON_KINGDEE_INSTANCE_ID||'',env.DOON_KINGDEE_ACCOUNT_ID||''])).digest('hex');
 return {
  schedule:dailySchedule({start:env.DOON_KINGDEE_PENDING_START_TIME??'08:00',count:Number(env.DOON_KINGDEE_PENDING_DAILY_COUNT??2),spacingMinutes:Number(env.DOON_KINGDEE_PENDING_SPACING_MINUTES??240)}),
  weekly:weeklySchedule({weekday:Number(env.DOON_KINGDEE_PENDING_WEEKDAY??6),start:env.DOON_KINGDEE_PENDING_WEEKLY_TIME??'22:00',retryMinutes:Number(env.DOON_KINGDEE_PENDING_RETRY_MINUTES??30)}),
  leaseMs:45000,renewMs:10000,bindingHash
 };
}
export function createKingdeePendingScheduler(options){
 const shared={...options,leaseTable:'kingdee_pending_schedule_lease'};
 const daily=createFixedScheduler({...shared,statusTable:'kingdee_pending_schedule_status',taskLabel:'金蝶采购未上货定时同步'});
 const weekly=createFixedScheduler({
  ...shared,config:{...options.config,schedule:options.config.weekly},
  statusTable:'kingdee_pending_weekly_status',taskLabel:'金蝶采购未上货每周全量同步',
  runWorker:input=>options.runWorker({...input,weekly:true})
 });
 return {
  start(){daily.start();weekly.start();},
  stop(){daily.stop();weekly.stop();},
  get running(){return daily.running||weekly.running;},
  runOnce:daily.runOnce
 };
}
