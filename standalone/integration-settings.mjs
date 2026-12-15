import {createHash,randomUUID} from 'node:crypto';
import {mesConfigurationReadiness,mesConfigurationFor,mesWorkOrderStatuses} from './mes-configuration.mjs';
import {createIeMailAdapter} from './ie-mail.mjs';
import {integrationVault} from './integration-vault.mjs';
import {personnelTypeOf} from './personnel.mjs';
import {supplierCatalogScheduleConfig,createSupplierCatalogScheduler} from './supplier-catalog-job.mjs';
import {kingdeePendingScheduleConfig,createKingdeePendingScheduler} from './kingdee-pending-job.mjs';
import {mesDashboardScheduleConfig,createMesDashboardScheduler,runMesThread} from './mes-dashboard-job.mjs';

function fields(prefix,group,items){
 return items.map(([name,label,type='text',initial='',hint,options])=>({
  key:'DOON_'+prefix+'_'+name,label,type,initial,hint,options,group
 }));
}
const catalog={
 mes:{label:'MES',fields:[
  ...fields('MES','连接',[
   ['READONLY_ENABLED','启用只读连接','toggle','0'],
   ['BASE_URL','MES 服务地址','select','','切换地址时，请重新填写密钥编号和访问密钥。'],
   ['WORKORDER_STATUSES','工单状态','json','','按 MES 授权范围勾选，可多选。'],
   ['ACCESS_KEY_ID','MES 密钥编号（AccessKey ID）','secret'],
   ['ACCESS_KEY_SECRET','访问密钥（AccessKey Secret）','secret'],
  ]),
  ...fields('MES','报工范围',[
   ['DEPARTMENT_ID','报工产线 ID','number','','不限产线和班次时，三项都留空。限定范围时，三项都要填。'],
   ['SHIFT_START','班次开始时间','time'],
   ['SHIFT_END','班次结束时间','time'],
  ]),
  ...fields('MES','自动同步',[
   ['SYNC_ENABLED','启用自动同步','toggle','0'],
   ['SYNC_INTERVAL_SECONDS','同步间隔（秒）','number','60','60 至 86400 秒'],
  ]),
  ...fields('MES','历史回补',[
   ['HISTORY_START','报工历史开始日期','date','2026-06-01'],
   ['PROCEDURE_HISTORY_START','工序历史开始日期','date','2026-01-01'],
   ['RECENT_RECHECK_DAYS','近期重查天数','number','7','1 至 31 天'],
   ['ERROR_RECHECK_DAYS','异常重查天数','number','14','1 至 90 天'],
   ['HISTORY_BATCH_DAYS','每批回补天数','number','14','1 至 31 天'],
  ]),
  ...fields('MES','成员授权',[
   ['MEMBER_SCOPES','成员与客户代码','json','{}','成员还须有对应客户或订单的读取权限。'],
  ]),
 ]},
 kingdee:{label:'金蝶',fields:[
  ...fields('KINGDEE','应用与账套',[
   ['READONLY_ENABLED','启用只读查询','toggle','0'],
   ['SALES_WRITE_ENABLED','允许销售单写入','toggle','0','仍需完成原有销售单审核和上传确认。'],
   ['CLIENT_ID','金蝶应用 ID'],['CLIENT_SECRET','金蝶应用密钥','secret'],
   ['INSTANCE_ID','企业实例 ID'],['ACCOUNT_ID','账套 ID'],
  ]),
  ...fields('KINGDEE','采购未上货',[
   ['PENDING_SYNC_ENABLED','启用未上货同步','toggle','0'],
   ['PENDING_START_TIME','每日首次同步时间','time','08:00'],
   ['PENDING_DAILY_COUNT','每日同步次数','number','2'],
   ['PENDING_SPACING_MINUTES','同步间隔（分钟）','number','240'],
   ['PENDING_WEEKDAY','每周全量同步日','select','6','',Array.from('日一二三四五六',(day,i)=>({label:'星期'+day,value:String(i)}))],
   ['PENDING_WEEKLY_TIME','每周全量同步时间','time','22:00'],
   ['PENDING_RETRY_MINUTES','全量重试间隔（分钟）','number','30'],
  ]),
  ...fields('KINGDEE','供应商',[
   ['SUPPLIER_SYNC_ENABLED','启用供应商同步','toggle','0'],
   ['SUPPLIER_SCHEDULE_MODE','同步方式','select','daily','',[{label:'按日',value:'daily'},{label:'按间隔',value:'interval'}]],
   ['SUPPLIER_SYNC_START_TIME','每日开始时间','time','07:00'],
   ['SUPPLIER_SYNC_DAILY_COUNT','每日执行次数','number','1'],
   ['SUPPLIER_SYNC_SPACING_MINUTES','执行间隔（分钟）','number','60'],
   ['SUPPLIER_SYNC_EVERY_DAYS','同步周期（天）','number','1'],
   ['SUPPLIER_SCHEDULE_INTERVAL_SECONDS','按间隔执行（秒）','number','86400'],
   ['SUPPLIER_SCHEDULE_MAX_RUNS','执行次数上限','number','0','仅按间隔时可设，0 为不限。'],
  ]),
 ]},
 mail:{label:'工程报价邮件',fields:fields('IE','企业邮箱',[
  ['MAIL_ENABLED','启用报价邮件','toggle','0'],
  ['MAIL_FROM','发件邮箱'],['MAIL_AUTH_CODE','邮箱授权码','secret'],
  ['WORKSPACE_URL','中台访问地址','text','','邮件中使用的员工入口。'],
 ])},
 deepseek:{label:'DeepSeek',fields:fields('DEEPSEEK','共享模型',[
  ['ENABLED','启用共享模型','toggle','0'],['API_KEY','DeepSeek API 密钥','secret'],
 ])},
};
const actions={save:'保存配置',rollback:'恢复上一版',reset:'恢复服务器配置'};
const probeTriggerKeys={
 mes:['DOON_MES_READONLY_ENABLED','DOON_MES_BASE_URL','DOON_MES_WORKORDER_STATUSES','DOON_MES_ACCESS_KEY_ID','DOON_MES_ACCESS_KEY_SECRET','DOON_MES_DEPARTMENT_ID','DOON_MES_SHIFT_START','DOON_MES_SHIFT_END'],
 kingdee:['DOON_KINGDEE_READONLY_ENABLED','DOON_KINGDEE_SALES_WRITE_ENABLED','DOON_KINGDEE_CLIENT_ID','DOON_KINGDEE_CLIENT_SECRET','DOON_KINGDEE_INSTANCE_ID','DOON_KINGDEE_ACCOUNT_ID','DOON_KINGDEE_PENDING_SYNC_ENABLED','DOON_KINGDEE_SUPPLIER_SYNC_ENABLED'],
 mail:['DOON_IE_MAIL_ENABLED','DOON_IE_MAIL_FROM','DOON_IE_MAIL_AUTH_CODE','DOON_IE_WORKSPACE_URL'],
 deepseek:['DOON_DEEPSEEK_ENABLED','DOON_DEEPSEEK_API_KEY'],
};
function needsRemoteProbe(id,prev,next,testing,restoring){
 if(testing)return true;
 if(!enabled(id,next))return false;
 if(restoring||!enabled(id,prev))return true;
 return probeTriggerKeys[id].some(key=>prev[key]!==next[key]);
}
function changedFieldLabels(id,prev,next){
 return catalog[id].fields.filter(f=>prev[f.key]!==next[f.key]).map(f=>f.label);
}
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
function object(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function parseJson(text){
 try{return JSON.parse(text);}catch{fail('JSON 格式无效。');}
}
function edited(id,current,changes){
 const config={...current};
 for(const [key,value] of Object.entries(changes)){
  const f=catalog[id].fields.find(field=>field.key===key);
  if(!f||typeof value!=='string'||value.length>(f.type==='json'?64000:2048)||value.includes('\0'))fail('配置字段或长度无效。');
  if(f.type==='secret'&&!value)continue;
  const input=value.trim();
  if(f.type!=='json'&&/[\r\n]/.test(value))fail(f.label+'不能换行。');
  if(f.type==='toggle'&&!['1','0'].includes(input))fail('开关值无效。');
  if(f.options&&!f.options.some(o=>o.value===input))fail('选项无效。');
  if(f.type==='number'&&!(key==='DOON_MES_DEPARTMENT_ID'&&!input)&&!/^\d{1,16}$/.test(input))fail(f.label+'须为整数。');
  if(f.type==='secret'&&!input)fail('凭证不能为空格。');
  if(key==='DOON_MES_WORKORDER_STATUSES'){
   const encoded=/^\d+(?:\s*[,，]\s*\d+)*$/.test(input)?JSON.stringify(input.split(/[,，]/).map(Number)):input;
   const statuses=mesWorkOrderStatuses(encoded);
   if(!statuses)fail('请勾选 1 至 20 项有效的工单状态。');
   config[key]=JSON.stringify(statuses);
  }else config[key]=f.type==='json'?JSON.stringify(parseJson(input)):input;
 }
 if(id==='mes'){
  if(config.DOON_MES_BASE_URL!==current.DOON_MES_BASE_URL||config.DOON_MES_ACCESS_KEY_ID!==current.DOON_MES_ACCESS_KEY_ID){
   if(!changes.DOON_MES_ACCESS_KEY_ID||!changes.DOON_MES_ACCESS_KEY_SECRET)fail('更换地址或密钥编号时，请重新填写 MES 密钥编号和访问密钥。');
  }
  for(const key of ['DOON_MES_SHIFT_START','DOON_MES_SHIFT_END']){
   if(/^\d\d:\d\d$/.test(config[key]))config[key]+=':00';
  }
 }
 if(id==='kingdee'&&config.DOON_KINGDEE_CLIENT_ID!==current.DOON_KINGDEE_CLIENT_ID&&!changes.DOON_KINGDEE_CLIENT_SECRET)fail('更换金蝶应用须重新填写密钥。');
 if(id==='mail'&&config.DOON_IE_MAIL_FROM!==current.DOON_IE_MAIL_FROM&&!changes.DOON_IE_MAIL_AUTH_CODE)fail('更换发件邮箱须重新填写授权码。');
 return config;
}
function enabled(id,c){
 switch(id){
  case 'mes':return c.DOON_MES_READONLY_ENABLED==='1';
  case 'kingdee':return c.DOON_KINGDEE_READONLY_ENABLED==='1'||c.DOON_KINGDEE_SALES_WRITE_ENABLED==='1';
  case 'mail':return c.DOON_IE_MAIL_ENABLED==='1';
  case 'deepseek':return c.DOON_DEEPSEEK_ENABLED==='1';
 }
}
function present(value){return typeof value==='string'&&!!value.trim();}
function configured(id,c){
 switch(id){
  case 'mes':{
   const readiness=mesConfigurationReadiness(c);
   return readiness.keyIdPresent&&readiness.keySecretPresent&&readiness.reportsReady&&readiness.intervalValid;
  }
  case 'mail':return present(c.DOON_IE_MAIL_AUTH_CODE)&&createIeMailAdapter({...c,DOON_IE_MAIL_ENABLED:'1'}).configured;
  case 'kingdee':return ['CLIENT_ID','CLIENT_SECRET','INSTANCE_ID','ACCOUNT_ID'].every(name=>present(c['DOON_KINGDEE_'+name]));
  case 'deepseek':return present(c.DOON_DEEPSEEK_API_KEY);
 }
}
function serviceUrl(value){
 try{
  const u=new URL(value);
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)return null;
  return u;
 }catch{return null;}
}
function checkTarget(c,original,approved){
 const target=serviceUrl(c.DOON_MES_BASE_URL);
 if(!target||target.pathname.replace(/\/$/,'')!=='/lightmesapi')fail('MES 服务地址须以 /lightmesapi 结尾。');
 const same=target.origin===serviceUrl(original.DOON_MES_BASE_URL)?.origin;
 if(!same&&!(target.protocol==='https:'&&approved.has(target.origin)))fail('该 MES 地址未列入服务器允许的来源。');
 if(target.protocol==='http:'&&original.DOON_MES_ALLOW_HTTP!=='1')fail('请选择 HTTPS 连接。');
}
function checkMembers(db,scopes,previous){
 if(scopes===previous)return;
 const grants=parseJson(scopes||'{}');
 if(!object(grants))fail('成员授权须按成员填写客户代码。');
 let before;
 try{before=JSON.parse(previous);}catch{before={};}
 for(const [memberId,codes] of Object.entries(grants)){
  if(!Array.isArray(codes)||codes.some(code=>typeof code!=='string'||!code.trim()||code.length>160))fail('请核对授权客户代码。');
  if(JSON.stringify(before?.[memberId])===JSON.stringify(codes))continue;
  const row=db.prepare("SELECT data FROM records WHERE kind='member' AND id=?").get(memberId);
  const person=row&&JSON.parse(row.data);
  if(!person?.active||personnelTypeOf(person)!=='internal'||person.role==='admin')fail('只能为启用的内部普通成员配置客户。');
 }
}
function checkSchedules(c){
 try{
  supplierCatalogScheduleConfig({...c,DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'1'});
  kingdeePendingScheduleConfig({...c,DOON_KINGDEE_PENDING_SYNC_ENABLED:'1'});
 }catch{fail('请核对金蝶同步时间、次数、间隔和执行上限。');}
 if(c.DOON_KINGDEE_READONLY_ENABLED!=='1'&&(c.DOON_KINGDEE_SUPPLIER_SYNC_ENABLED==='1'||c.DOON_KINGDEE_PENDING_SYNC_ENABLED==='1'))fail('自动同步须启用金蝶只读查询。');
}
function checkKingdeeBinding(db,c){
 if(!enabled('kingdee',c))return;
 const conflict=db.prepare(`SELECT 1 FROM records
  WHERE kind IN ('kingdee_pending_api_row','kingdee_pending_sync_state','kingdee_supplier_catalog')
   AND json_extract(data,'$.accountId')=?
   AND (json_extract(data,'$.instanceId') IS NOT ? OR json_extract(data,'$.clientId') IS NOT ?)
  LIMIT 1`).get(c.DOON_KINGDEE_ACCOUNT_ID,c.DOON_KINGDEE_INSTANCE_ID,c.DOON_KINGDEE_CLIENT_ID);
 if(conflict)fail('此账套已有其他实例或应用的同步记录。请保留原绑定，或选择其他账套。');
}
function mask(field,value,addresses){
 const {initial,...presentation}=field;
 if(field.type==='secret')return {...presentation,value:'',present:present(value)};
 if((field.key==='DOON_MES_BASE_URL'||field.key==='DOON_IE_WORKSPACE_URL')&&!serviceUrl(value))value='';
 if(field.key==='DOON_MES_BASE_URL'){
  const options=[...new Set([value,...addresses])].map(url=>({value:url,label:url||'请选择服务器允许的地址'}));
  return {...presentation,value,options};
 }
 return {...presentation,value};
}
const jobs={
 mes:[['DOON_MES_SYNC_ENABLED','MES',mesDashboardScheduleConfig,createMesDashboardScheduler,
  (input,c,api)=>api.runMesDashboardWorker(input,task=>runMesThread(task,c))]],
 kingdee:[
  ['DOON_KINGDEE_SUPPLIER_SYNC_ENABLED','金蝶供应商',supplierCatalogScheduleConfig,createSupplierCatalogScheduler,
   async input=>(await import('./supplier-catalog-worker.mjs')).runKingdeeSupplierCatalogWorker(input)],
  ['DOON_KINGDEE_PENDING_SYNC_ENABLED','金蝶采购未上货',kingdeePendingScheduleConfig,createKingdeePendingScheduler,
   async input=>(await import('./kingdee-pending-worker.mjs')).runKingdeePendingWorker(input)],
 ],
};
function setupSchedules(id,c,db,api,onFailure){
 const tasks=[];
 for(const [flag,label,settings,create,run] of jobs[id]||[]){
  if(c[flag]!=='1')continue;
  try{tasks.push(create({db,config:settings(c),runWorker:input=>run(input,c,api)}));}
  catch{
   const message=label+'定时同步未启动，请检查连接和定时参数。';
   if(!onFailure)fail(message,503);
   onFailure(flag,message);
  }
 }
 return tasks;
}
function install(id,c,env){
 if(id==='deepseek'){
  Object.defineProperty(env,'DOON_DEEPSEEK_API_KEY',{value:enabled(id,c)?c.DOON_DEEPSEEK_API_KEY:undefined,writable:true});
 }else if(id==='mail')env.IE_MAIL=createIeMailAdapter(c);
 else{
  Object.assign(env,c);
  if(id==='kingdee'&&!enabled(id,c))env.DOON_KINGDEE_CLIENT_SECRET='';
 }
}
function statusOf(id,c,db,tasks){
 if(!enabled(id,c))return '已停用';
 const info=[];
 if(id==='mes'){
  const {config}=mesConfigurationFor(c);
  if(!config)return '连接参数不完整';
  const binding=createHash('sha256').update(JSON.stringify(config)).digest('hex');
  const row=db.prepare("SELECT data FROM records WHERE kind='mes_dashboard_status' AND id='mes_dashboard_status_current'").get();
  const latest=row&&JSON.parse(row.data);
  info.push(tasks.length?'自动同步已启用':'手动同步');
  if(latest?.binding!==binding)return info.concat('等待首次同步').join(' · ');
  if(latest.error)info.push('最近一次同步失败');
  if(latest.lastSuccessAt)info.push('工单同步 '+localTime(latest.lastSuccessAt));
  const reports=latest.sourceStatus?.reports;
  if(reports?.state==='current')info.push('报工同步 '+localTime(reports.lastSuccessAt));
  else info.push('报工未更新');
 }else if(id==='kingdee'){
  for(const [label,config,table] of [
   ['供应商',supplierCatalogScheduleConfig(c),'kingdee_supplier_catalog_schedule_status'],
   ['未上货',kingdeePendingScheduleConfig(c),'kingdee_pending_schedule_status'],
   ['每周全量',kingdeePendingScheduleConfig(c),'kingdee_pending_weekly_status'],
  ]){
   if(!config)continue;
   const item=db.prepare("SELECT last_result,last_success_at FROM "+table+" WHERE id='scheduler' AND binding_hash=?").get(config.bindingHash);
   const result={started:'进行中',complete:'已完成',failed:'失败'}[item?.last_result]||'待执行';
   info.push(label+result+(item?.last_success_at?'，上次成功 '+localTime(item.last_success_at):''));
  }
 }
 return info.join(' · ')||'已启用';
}
function localTime(iso){
 return new Date(iso).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
}
export function createIntegrationSettings({dataDir,db,env,api,port,restricted,environment=process.env}){
 const vault=integrationVault(dataDir),schedules={},warnings={};
 const allowed=new Set((environment.DOON_MES_ALLOWED_ORIGINS||'').split(',').map(serviceUrl)
  .filter(url=>url?.protocol==='https:'&&url.pathname==='/').map(url=>url.origin));
 const server=Object.fromEntries(Object.entries(catalog).map(([id,{fields}])=>[
  id,Object.fromEntries(fields.map(f=>[f.key,environment[f.key]??f.initial]))
 ]));
 server.mes.DOON_MES_ALLOW_HTTP=environment.DOON_MES_ALLOW_HTTP||'0';
 const original=serviceUrl(server.mes.DOON_MES_BASE_URL);
 const addresses=Array.from(allowed,origin=>origin+'/lightmesapi');
 if(original)addresses.unshift(server.mes.DOON_MES_BASE_URL);
 server.deepseek.DOON_DEEPSEEK_API_KEY=env.DOON_DEEPSEEK_API_KEY||'';
 server.deepseek.DOON_DEEPSEEK_ENABLED=env.DOON_DEEPSEEK_API_KEY?'1':'0';
 let locked=false,busy=false,stopped=false;
 let state={version:null,active:{},previous:{},history:[]};
 const initialVersion=randomUUID();
 const version=()=>state.version??initialVersion;
 const current=id=>state.active[id]??server[id];
 if(!restricted){
  try{state=vault.read()??state;}catch{
   locked=true;
   console.error('集成设置解密失败，已停止加载外部连接。');
  }
 }
 for(const id of Object.keys(catalog)){
  schedules[id]=[];
  if(locked||restricted){
   for(const [flag,label] of jobs[id]||[]){
    if(server[id][flag]==='1')console.error('当前入口未启动'+label+'定时同步。');
   }
   const empty=Object.fromEntries(catalog[id].fields.map(f=>[f.key,'']));
   install(id,empty,env);
   continue;
  }
  const c=current(id);
  if(id==='mes'&&state.active.mes&&enabled(id,c)){
   try{checkTarget(c,server.mes,allowed);}catch{
    warnings[id]='MES 来源未获服务器授权，已停用。';
    install(id,{...c,DOON_MES_READONLY_ENABLED:'0',DOON_MES_SYNC_ENABLED:'0'},env);
    continue;
   }
  }
  install(id,c,env);
  schedules[id]=setupSchedules(id,c,db,api,(flag,message)=>{
   warnings[id]=message;
   env[flag]='0';
   console.error(message);
  });
 }
 function view(message){
  const sections=Object.entries(catalog).map(([id,{label,fields}])=>{
   const c=current(id);
   return {id,label,configured:configured(id,c),enabled:enabled(id,c),source:state.active[id]?'web':'server',canRollback:Object.hasOwn(state.previous,id),
    status:warnings[id]||statusOf(id,c,db,schedules[id]),fields:fields.map(f=>mask(f,c[f.key],addresses))};
  });
  return {version:version(),sections,history:state.history,message};
 }
 async function validate(id,c,testing,restoring){
  const prev=current(id);
  const active=enabled(id,c);
  if(id==='mes'){
   if(!active&&c.DOON_MES_SYNC_ENABLED==='1'&&!testing)fail('自动同步须启用 MES 只读连接。');
   if(active||testing||c.DOON_MES_BASE_URL!==prev.DOON_MES_BASE_URL&&c.DOON_MES_BASE_URL)checkTarget(c,server.mes,allowed);
   if(!active&&!testing)return;
   const readiness=mesConfigurationReadiness({...c,DOON_MES_READONLY_ENABLED:'1'});
   if(!readiness.configured)fail(readiness.message);
   if(!readiness.reportsReady)fail('产线和班次时间须全部填写或全部留空。');
   if(!readiness.intervalValid)fail('MES 同步间隔须为 60 至 86400 秒。');
  }
  if(id==='kingdee'){
   checkSchedules(c);
   checkKingdeeBinding(db,c);
  }
  if(!active&&!testing)return '已停用。';
  if(!needsRemoteProbe(id,prev,c,testing,restoring))return '本地参数已校验。';
  if(id==='mail'){
   const adapter=createIeMailAdapter({...c,DOON_IE_MAIL_ENABLED:'1'});
   if(!adapter.configured)fail('请核对发件邮箱、授权码和中台访问地址。');
   if(!await adapter.verify().catch(()=>false))fail('邮箱登录测试失败，请检查邮箱和授权码。',502);
   return '邮箱登录成功，未发送邮件。';
  }
  try{return await api.probeIntegration(id,id==='mes'?{...c,DOON_MES_READONLY_ENABLED:'1'}:c);}
  catch(error){fail(error?.integrationProbe?error.message:'连接测试失败，原配置已保留。',502);}
 }
 function commit(id,action,override,c,actor){
  const prior=schedules[id];
  if(prior.some(task=>task.running))fail('同步任务正在执行，请在任务结束后重试。',423);
  const next=setupSchedules(id,c,db,api);
  const touched=changedFieldLabels(id,current(id),c);
  const event={section:catalog[id].label,action:actions[action],actor:actor.name,actorId:actor.id,at:new Date().toISOString(),...(touched.length?{fields:touched}:{})};
  const updated={version:randomUUID(),active:{...state.active,[id]:override},previous:{...state.previous,[id]:state.active[id]??null},
   history:[event,...state.history].slice(0,50)};
  try{
   next.forEach(task=>task.start());
   vault.write(updated,state.version);
  }catch(error){
   next.forEach(task=>task.stop());
   if(error.status===409||error.status===423)throw error;
   fail('无法启用或保存集成设置，原配置已保留。',503);
  }
  prior.forEach(task=>task.stop());
  install(id,c,env);
  state=updated;
  schedules[id]=next;
  delete warnings[id];
 }
 async function handle(body,authorize,inUse){
  if(restricted)fail('当前入口不允许管理集成。',403);
  const actor=authorize();
  if(locked||stopped)fail('集成设置不可用，请检查服务状态和加密文件。',503);
  if(body===undefined)return view();
  if(!object(body)||Object.keys(body).some(k=>!['section','action','version','changes'].includes(k)))fail('请求格式无效。');
  const {section:id,action,version:expected,changes}=body;
  if(typeof id!=='string'||!Object.hasOwn(catalog,id)||!['test','save','reset','rollback'].includes(action)||!object(changes))fail('不支持的配置操作。');
  const testing=action==='test',restoring=action==='reset'||action==='rollback';
  if(restoring&&Object.keys(changes).length)fail('恢复操作不接受新配置。');
  if(action==='rollback'&&!Object.hasOwn(state.previous,id))fail('没有可恢复的上一版。');
  if(expected!==version())fail('配置已变化，请刷新后重试。',409);
  if(busy)fail('其他配置正在验证，请稍后重试。',423);
  const override=action==='reset'?null:action==='rollback'?state.previous[id]:edited(id,current(id),changes);
  const c=override??server[id];
  if(id==='mes'&&!restoring)checkMembers(db,c.DOON_MES_MEMBER_SCOPES,current(id).DOON_MES_MEMBER_SCOPES);
  if(!testing&&JSON.stringify(override)===JSON.stringify(state.active[id]??null))return view('配置没有变化。');
  busy=true;
  try{
   const result=await validate(id,c,testing,restoring);
   const fresh=authorize();
   if(fresh.id!==actor.id||stopped)fail('当前会话已变化，操作未生效。',403);
   if(testing)return view(result);
   if(inUse())fail('业务请求尚未完成，请稍后重试。',423);
   if(id==='mes'&&!restoring)checkMembers(db,c.DOON_MES_MEMBER_SCOPES,current(id).DOON_MES_MEMBER_SCOPES);
   if(id==='kingdee')checkKingdeeBinding(db,c);
   commit(id,action,override,c,fresh);
   return view(catalog[id].label+'设置已生效。');
  }finally{busy=false;}
 }
 return {
  handle,
  start(){Object.values(schedules).flat().forEach(task=>task.start());},
  stop(){stopped=true;Object.values(schedules).flat().forEach(task=>task.stop());},
 };
}
