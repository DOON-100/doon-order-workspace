import {AppError} from './store';
import {mesDate,mesText,type MesColumn,type MesRow} from './mes-dashboard';
import {mesFormatTimestamp,mesRead,type MesConfig} from './mes-dashboard-client';
import {
 mesAdminSources,mesPulseCounters,mesMaterialRouteColumns,mesMaterialProcedureColumns,mesMaterialHoursColumns,
 type MesAdminInput,type MesAdminResult,type MesAdminSource,
} from './mes-admin-sources';

type Fields=Record<string,unknown>;
type Route={path:string;shape:'paged'|'list'|'object'|'count';params?:Fields};
const routes:Record<MesAdminSource['key'],Route>={
 machineCount:{path:'/open/machine/getMachineCount',shape:'count'},
 machineDetail:{path:'/open/machine/getMachineDetailById',shape:'object'},
 spotInspections:{path:'/open/equipmentInspection/selectSpotInspections',shape:'paged'},
 repairs:{path:'/open/equipmentInspection/selectRepairRecords',shape:'paged',params:{statusList:[0,1,2,3,4]}},
 maintenance:{path:'/open/equipmentInspection/selectMaintenanceTasks',shape:'paged',params:{statusList:[0,1,2,3,4]}},
 mouldChanges:{path:'/open/equipmentInspection/selectMouldChanges',shape:'paged'},
 mouldMaintenance:{path:'/open/equipmentInspection/selectMouldMaintenances',shape:'paged',params:{stateList:[0,1]}},
 lightCurrent:{path:'/open/trilightSummary/getTrilightCurrentColor',shape:'object'},
 lightChanges:{path:'/open/trilightSummary/getTrilightSummaryDurationTime',shape:'list'},
 lightDay:{path:'/open/trilightSummary/getTrilightEfficiencyOneDay',shape:'object'},
 lightDuration:{path:'/open/trilightSummary/getTrilightEfficiencyDurationTime',shape:'object'},
 pulseCount:{path:'/open/trilightSummary/getTrilightCountByTimeSim',shape:'object'},
 pulseDetails:{path:'/open/trilightSummary/getTimecountMessagesByTimeSim',shape:'object'},
 pieceWork:{path:'/open/points/selectPieceWorkDetails',shape:'paged'},
 points:{path:'/open/points/selectPointsRecords',shape:'paged'},
 workcenterOwners:{path:'/open/points/selectWorkcenterOwners',shape:'paged'},
 inspectionBatches:{path:'/open/equipmentInspection/selectInspectionBatches',shape:'paged',params:{statusList:[1,2,3]}},
 materialDetail:{path:'/open/material/queryCraftHoursDetails',shape:'list'},
 departments:{path:'/open/userController/getDepartmentList',shape:'list'},
 users:{path:'/open/userController/getUserList',shape:'paged'},
 andonConfig:{path:'/open/userController/selectAndonConfigByDName',shape:'list'},
 fieldDefs:{path:'/open/entityCustomFieldDefController/listDefs',shape:'list'},
 optionalFields:{path:'/open/entityCustomFieldDefController/listOptionalCustomFieldCodes',shape:'list'},
};

function queryDay(value?:string){
 if(!value||!/^20\d\d-\d\d-\d\d$/.test(value)||mesDate(value)!==value)throw new AppError('请填写有效的 MES 查询日期。');
 return value;
}

function parameters({key,filter}:MesAdminSource,input:MesAdminInput):Fields{
 const allowed=filter==='period'?['start','end']:filter==='light'?['ref','start']:filter?['ref']:[];
 if(Object.entries(input).some(([name,value])=>typeof value!=='string'||name!=='source'&&!allowed.includes(name))){
  throw new AppError('MES 查询条件与所选来源不符。');
 }
 const ref=mesText(input.ref);
 switch(filter){
  case 'light':{
   if(!/^[A-Za-z0-9_-]{1,64}$/.test(ref))throw new AppError('请填写有效的三色灯 SIM。');
   if(key==='lightCurrent')return {sim:ref};
   const day=queryDay(input.start);
   return key==='lightDay'?{sim:ref,date:day}:{sim:ref,startTime:day+' 00:00:00',endTime:day+' 23:59:59'};
  }
  case 'period':{
   const start=queryDay(input.start??'2026-06-01'),end=queryDay(input.end??mesDate(Date.now()));
   if(start>end)throw new AppError('MES 查询开始日期不能晚于结束日期。');
   return {startTime:start+' 00:00:00',endTime:end+' 23:59:59'};
  }
  case 'entity':
   if(ref!=='WORKORDER'&&ref!=='WORKORDER_PROCEDURE')throw new AppError('请选择工单或工单工序。');
   return {entityType:ref};
  case 'department':
   if(!ref||ref.length>128||/[\u0000-\u001f\u007f]/.test(ref))throw new AppError('请填写有效的部门名称。');
   return {departmentName:ref};
  case 'machine':
  case 'material':{
   if(!/^[1-9]\d{0,18}$/.test(ref)||ref.length===19&&ref>'9223372036854775807')throw new AppError('请填写有效的 MES 设备或物料 ID。');
   return filter==='machine'?{mid:ref}:{mtid:ref};
  }
  default:return {};
 }
}

function invalid():never{throw new AppError('MES 查询返回的记录或字段格式不完整。',502);}
function object(value:unknown):Fields{
 if(!value||typeof value!=='object'||Array.isArray(value))invalid();
 return value as Fields;
}
function list(value:unknown):unknown[]{
 if(!Array.isArray(value))invalid();
 return value;
}
function project(raw:Fields,columns:MesColumn[]):MesRow{
 const row:MesRow={};
 for(const {key,type} of columns){
  const value=raw[key];
  if(value==null||value===''){row[key]=null;continue;}
  if(key==='onLineStatus'&&typeof value==='boolean'){row[key]=value?'是':'否';continue;}
  if(typeof value!=='string'&&typeof value!=='number')invalid();
  if(type==='number'){
   const n=Number(value);
   if(!mesText(value)||!Number.isFinite(n))invalid();
   row[key]=Math.abs(n)>Number.MAX_SAFE_INTEGER?mesText(value):n;
  }else row[key]=type==='date'?mesFormatTimestamp(value):mesText(value);
 }
 return row;
}

// 子表无记录时仍保留工艺路线与工序；父子同名字段分列显示。
function* materialRows(raw:Fields){
 const route=project(raw,mesMaterialRouteColumns);
 const procedures=list(raw.routingsProcedureMsgList??[]);
 if(!procedures.length)yield route;
 for(const entry of procedures){
  const p=object(entry);
  const procedure=project({...p,procedureRemark:p.remark,procedureAuxiliaryUnit:p.auxiliaryUnit},mesMaterialProcedureColumns);
  const hours=list(p.routingsProcedureParameterMsgList??[]);
  if(!hours.length)yield {...route,...procedure};
  for(const hour of hours)yield {...route,...procedure,...project(object(hour),mesMaterialHoursColumns)};
 }
}
function* sourceRows(source:MesAdminSource,raw:Fields){
 if(source.key==='materialDetail')yield* materialRows(raw);
 else if(source.key==='pulseDetails'){
  for(const message of list(raw.countMessages)){
   const item=object(message),counts=list(item.count);
   if(counts.length!==mesPulseCounters.length)invalid();
   const row:Fields={sim:raw.sim,sno:item.sno,endtime:item.endtime,duration:item.duration};
   mesPulseCounters.forEach(({key},i)=>{row[key]=counts[i];});
   yield project(row,source.columns);
  }
 }else yield project(raw,source.columns);
}

const maxRows=20000,maxBytes=32*1024*1024;
function tooLarge():never{throw new AppError('MES 结果超过 20,000 条或 32 MiB，请缩小查询范围。',502);}

export async function mesAdminQuery(config:MesConfig,input:MesAdminInput):Promise<MesAdminResult>{
 const source=mesAdminSources.find(s=>s.key===input?.source);
 if(!source)throw new AppError('请选择有效的 MES 只读来源。');
 const {path,shape,params}=routes[source.key],paged=shape==='paged';
 const body={...params,...parameters(source,input)},deadline=Date.now()+60000;
 const rows:MesRow[]=[],seen=new Set<string>(),encoder=new TextEncoder();
 let received=0,output=0,total:number|undefined;
 for(let pageNum=1;pageNum<=200;pageNum++){
  const {result,bytes}=await mesRead(config,path,paged?{...body,pageNum,pageSize:500}:body,deadline);
  received+=bytes;
  if(received>maxBytes)tooLarge();
  if(shape==='count'){
   if(!Number.isSafeInteger(result.data)||result.data<0)invalid();
   return {rows:[{count:result.data}],total:1};
  }
  const data=shape==='object'?[result.data]:list(result.data);
  if(data.length>maxRows)tooLarge();
  if(paged){
   const count=result.totalItems;
   if(!Number.isSafeInteger(count)||count<0||total!==undefined&&total!==count||rows.length+data.length>count)invalid();
   if(count>maxRows)tooLarge();
   total=count;
  }
  for(const item of data){
   for(const row of sourceRows(source,object(item))){
    if(!Object.values(row).some(value=>value!==null&&value!==''))invalid();
    if(paged){
     const id=mesText(source.key==='users'?row.uid:row.recordNo);
     if(!id||seen.has(id))throw new AppError('MES 分页记录缺少唯一标识或出现重复，请重新查询。',502);
     seen.add(id);
    }
    output+=encoder.encode(JSON.stringify(row)).length;
    if(rows.length>=maxRows||output>maxBytes)tooLarge();
    rows.push(row);
   }
  }
  if(Date.now()>=deadline)throw new AppError('MES 查询超时，请缩小查询范围。',504);
  if(!paged||rows.length===total)return {rows,total:rows.length};
  if(!data.length)invalid();
 }
 throw new AppError('MES 查询超过分页上限，请缩小查询范围。',502);
}
