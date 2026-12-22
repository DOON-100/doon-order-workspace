import {all,broad,now,readsAllOrders,type CustomerAccount,type Member,type State} from './domain';
import {actor,AppError,audit,commit,json,snapshot} from './store';
import {kingdeeConfig} from './kingdee-client';
import {accessoryCache,accessoryKind} from './pmc-accessory-sync';
import {canonical,joinAccessories,type AccessoryData,type AccessoryLine,type AccessoryNote} from './pmc-accessories';
import {mesDate,type MesRow} from './mes-dashboard';
import {mesBinding,mesConfiguration} from './mes-dashboard-client';
import {canViewMesDashboard} from './mes-admin-pages';
import {businessTeamData,filterBusinessTeamRows,ungroupedBusinessTeam} from './business-team-scope';
import {sha256Json} from './sha256';
import {today} from './ledger';

const trackingKind='pmc_accessory_followup';
export const accessoryReadKinds=['member','customer_account','customer_project_team','customer_quote_access',
  'mes_dashboard_snapshot','mes_dashboard_status',accessoryKind,trackingKind];
function source(s:State){
  const config=kingdeeConfig(),cache=config?accessoryCache(s,config):undefined;
  const entries=cache?.entries??[];
  const pending=entries.filter(row=>!row.checkedAt).length;
  const message=!config?'金蝶只读连接未启用':cache?.failed?'金蝶同步异常，已保留上次可用数据':
    !cache?.checkedAt?'等待首次金蝶同步':Date.now()-Date.parse(cache.checkedAt)>3600000?'同步超过一小时，数据可能滞后':
    pending?'金蝶销售单正在分批核对，当前仅汇总已读取明细':'';
  return {lines:entries.flatMap(row=>row.lines),message,cache};
}
export function accessoryLinks(s:State,work:MesRow[]){
  const result=new Map<string,string>();
  for(const row of joinAccessories(source(s).lines,work,new Map())){
    for(const job of row.jobs)result.set(job.no,row.orderNo);
  }
  return Object.fromEntries(result);
}

function visibleLines(s:State,m:Member,req:Request,lines:AccessoryLine[]){
  if(!canViewMesDashboard(m)||m.role==='supplier')throw new AppError('没有配件跟进表权限。',403);
  const team=req.headers.get('X-Workspace-Team')?.trim()||'';
  if(team&&team!==ungroupedBusinessTeam&&!businessTeamData(s,m).teams.some(t=>t.id===team))
    throw new AppError('业务组不在可见范围。',403);
  if(!team&&readsAllOrders(m))return lines;
  const byCode=new Map<string,CustomerAccount[]>();
  for(const c of all(s,'customer_account') as CustomerAccount[]){
    const key=canonical(c.customerCode),matches=byCode.get(key)??[];
    matches.push(c);byCode.set(key,matches);
  }
  const rows=lines.flatMap(line=>{
    const matches=byCode.get(line.customer)??[];
    const customer=matches.length===1?matches[0]:undefined;
    if(!readsAllOrders(m)&&(!customer||!m.customers.includes(customer.customer)))return [];
    return [{line,customerId:customer?.id||''}];
  });
  return filterBusinessTeamRows(s,rows,team).map(r=>r.line);
}
export async function accessoryData(req:Request,s:State,m:Member):Promise<AccessoryData>{
  const {lines,message,cache}=source(s),visible=visibleLines(s,m,req,lines);
  const {config}=mesConfiguration(),binding=config?await mesBinding(config):'';
  const saved=binding&&all(s,'mes_dashboard_snapshot').find(row=>row.binding===binding&&row.id==='mes_dashboard_snapshot_current');
  const status=all(s,'mes_dashboard_status').find(row=>row.binding===binding);
  const notes=new Map<string,AccessoryNote>();
  for(const r of all(s,trackingKind))if(cache&&r.binding===cache.binding)
    notes.set(r.sourceLine,{owner:r.owner,expected:r.expected,note:r.note,version:r.version});
  return {editable:broad(m),today:today(),message:[message,!saved?'等待 MES 工单同步':status?.error?'MES 同步异常，工单沿用上次快照':''].filter(Boolean).join(' · '),
    checkedAt:cache?.checkedAt||'',mesAt:status?.lastSuccessAt||'',rows:joinAccessories(visible,saved?saved.workorders:[],notes)};
}
export async function saveAccessoryTracking(req:Request){
  const s=await snapshot(accessoryReadKinds),m=await actor(s);
  if(!broad(m))throw new AppError('仅 PMC 和管理员可更新配件跟进。',403);
  const input=await req.json() as Record<string,unknown>;
  if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.version!=='number'
    ||typeof input.owner!=='string'||typeof input.expected!=='string'||typeof input.note!=='string')throw new AppError('请核对跟进字段。');
  if(typeof input.id!=='string'||!Number.isSafeInteger(input.version)
    ||input.owner.length>80||input.note.length>500||input.expected&&mesDate(input.expected)!==input.expected)
    throw new AppError('请核对责任人、预计完成日期和备注。');
  const {lines,cache}=source(s);
  const line=visibleLines(s,m,req,lines).find(row=>row.id===input.id);
  if(!line||!cache||line.orderNo!==input.orderNo||line.material!==input.material||line.customer!==input.customer)
    throw new AppError('配件来源已变化或超出当前范围，请刷新。',409);
  const id=trackingKind+'_'+await sha256Json([cache.binding,line.id]);
  const old=all(s,trackingKind).find(row=>row.id===id);
  if((old?.version??0)!==input.version)throw new AppError('其他同事已更新，请刷新后再保存。',409);
  const next={id,kind:trackingKind,binding:cache.binding,sourceLine:line.id,orderNo:line.orderNo,
    owner:input.owner.trim(),expected:input.expected,note:input.note.trim(),version:input.version+1,updatedAt:now(),updatedBy:m.id};
  await commit(s.revision,[next,audit(m,next,old??null,'更新配件订单跟进')]);
  return json({ok:true,version:next.version});
}
