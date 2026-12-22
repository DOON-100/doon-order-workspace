export type MesRow=Record<string,string|number|null>;
export type MesColumn={key:string;label:string;type?:'number'|'date'};
export const mesOrderColumns:MesColumn[]=[
 {key:'workorderNo',label:'工单号'},{key:'customerNo',label:'客户代码'},{key:'salesorderNo',label:'销售单号'},
 {key:'materialNo',label:'产品编码'},{key:'materialDesc',label:'品名'},{key:'materialSpec',label:'规格'},
 {key:'unit',label:'单位'},{key:'planQty',label:'计划数量',type:'number'},{key:'completedQty',label:'MES 完工数量',type:'number'},
 {key:'statusLabel',label:'工单状态'},{key:'currentProcedure',label:'当前工序'},{key:'nextProcedure',label:'下一工序'},
 {key:'endTime',label:'MES 工单交期',type:'date'},{key:'estimatedEndTime',label:'预计完工时间',type:'date'},
 {key:'actualCompleteTime',label:'实际完工时间',type:'date'},{key:'createTime',label:'创建时间',type:'date'},
 {key:'productionState',label:'生产情况'},{key:'overdueLabel',label:'交期情况'},
 {key:'projectNumber',label:'项目号'},{key:'orderNumber',label:'订单号'},{key:'customizationNo',label:'客制代码'},
 {key:'allProcedure',label:'工艺路线'},{key:'customerRequirement',label:'客户定制说明'},{key:'remark',label:'工单备注'},{key:'errorInfo',label:'异常信息'},
 {key:'woid',label:'MES 工单 ID'},
];
export const mesProcedureColumns:MesColumn[]=[
 {key:'workorderNo',label:'工单号'},{key:'procedureNo',label:'工序编号'},{key:'procedureName',label:'工序名称'},
 {key:'planQty',label:'计划数',type:'number'},{key:'pendingQty',label:'待排产数',type:'number'},
 {key:'arrangedQty',label:'已排产数',type:'number'},{key:'completedQty',label:'完工数',type:'number'},
 {key:'wopid',label:'工序任务 ID'},
];
export const mesScheduleColumns:MesColumn[]=[
 {key:'workorderNo',label:'工单号'},{key:'procedureNo',label:'工序编号'},{key:'procedureName',label:'工序名称'},
 {key:'workcenterName',label:'工作中心'},{key:'machineNo',label:'设备编号'},{key:'machineName',label:'设备名称'},
 {key:'departmentName',label:'生产部门'},{key:'planQty',label:'排产数量',type:'number'},{key:'unit',label:'单位'},
 {key:'workDate',label:'排产时间',type:'date'},{key:'estimatedStartTime',label:'预计开始时间',type:'date'},
 {key:'estimatedEndTime',label:'预计结束时间',type:'date'},{key:'wtid',label:'任务 ID'},
];
export const mesReportColumns:MesColumn[]=[
 {key:'workorderNo',label:'工单号'},{key:'taskNo',label:'生产任务号'},{key:'procedureNo',label:'工序编号'},
 {key:'procedureName',label:'工序名称'},{key:'unit',label:'单位'},{key:'goodQty',label:'良品数',type:'number'},
 {key:'badQtyManufacturing',label:'加工不良',type:'number'},{key:'badQtyIncoming',label:'来料不良',type:'number'},
 {key:'approvalLabel',label:'审批状态'},{key:'startTime',label:'开始加工时间',type:'date'},
 {key:'endTime',label:'报工时间',type:'date'},{key:'productionBatchNo',label:'生产批号'},
 {key:'machineName',label:'设备名称'},{key:'departmentName',label:'车间名称'},{key:'taskActionRemark',label:'报工备注'},
 {key:'wtaid',label:'任务执行 ID'},
];
export const mesResultColumns:MesColumn[]=[...mesReportColumns,
 {key:'workDate',label:'生产日期',type:'date'},{key:'workshopName',label:'来源车间'},
 {key:'approverName',label:'审批人'},{key:'approverTime',label:'审批时间',type:'date'},
 {key:'queryDay',label:'来源查询日期',type:'date'},
];
export const mesMachineColumns:MesColumn[]=[
 {key:'machineNo',label:'设备编号'},{key:'machineName',label:'设备名称'},
 {key:'departmentName',label:'车间 / 产线'},{key:'statusLabel',label:'启用状态'},
 {key:'lightLabel',label:'三色灯状态'},{key:'onlineLabel',label:'在线状态'},
 {key:'lightUpdatedAt',label:'状态更新时间',type:'date'},{key:'sim',label:'三色灯 SIM'},
 {key:'mid',label:'MES 设备 ID'},
];
export const mesText=(v:unknown)=>v==null?'':String(v).trim();
export function mesWorkOrderStatuses(value:string):number[]|null{
 try{
  const statuses=JSON.parse(value);
  if(!Array.isArray(statuses)||!statuses.length||statuses.length>20||!statuses.every(n=>Number.isSafeInteger(n)&&n>=0))return null;
  return [...new Set<number>(statuses)];
 }catch{return null;}
}
export function mesKey(value:unknown){
 const key=mesText(value).normalize('NFKC').trim().toUpperCase();
 return key==='-'||key==='—'?'':key;
}
export function mesParentWorkorderNo(workorderNo:unknown,customerNo:unknown){
 const workorder=mesText(workorderNo),customer=mesText(customerNo).toUpperCase();
 const encoded=workorder.match(/^\d{4}-([^-\s]+)-(.+)-\d+$/);
 return customer&&encoded&&customer===encoded[1].toUpperCase()&&encoded[2].split('-').every(part=>part.trim())
  ? workorder.replace(/-\d+$/,'') : '';
}
export function mesNumber(v:unknown):number|null{if(typeof v!=='number'&&(typeof v!=='string'||!v.trim()))return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n:null;}
export function mesValue(v:unknown){return v===null||v===undefined||v===''?'未提供':String(v);}
export function mesDate(v:unknown){
 if(typeof v==='number'&&Number.isFinite(v)&&v>100000000000){
  const date=new Date(v);return Number.isNaN(date.getTime())?'':date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 }
 const raw=mesText(v),prefix=raw.match(/^(\d{4})-(\d\d)-(\d\d)/);if(!prefix)return '';
 const check=new Date(Date.UTC(+prefix[1],+prefix[2]-1,+prefix[3]));
 if(check.getUTCFullYear()!==+prefix[1]||check.getUTCMonth()!==+prefix[2]-1||check.getUTCDate()!==+prefix[3])return '';
 const local=raw.match(/^\d{4}-\d\d-\d\d(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?$/);
 if(local)return +(local[1]||0)>23||+(local[2]||0)>59||+(local[3]||0)>59?'':raw.slice(0,10);
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(raw))return '';
 const date=new Date(raw);return Number.isNaN(date.getTime())?'':date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
}
export function mesLocalTimestamp(value:unknown){
 const raw=mesText(value);
 if(raw.length<=10||!mesDate(raw))return null;
 const time=Date.parse(raw.replace(' ','T')+'+08:00');
 return Number.isFinite(time)?time:null;
}
export function mesFinished(row:MesRow){return row.status===9||!!mesDate(row.actualCompleteTime);}
export function mesOverdue(row:MesRow,day=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})){const date=mesDate(row.endTime);return !!date&&date<day&&!mesFinished(row);}
export function mesOrderView(row:MesRow,day?:string):MesRow{
 const status=mesText(row.status),qty=mesNumber(row.completedQty);
 return {...row,statusLabel:({'1':'待确认','2':'异常','3':'已确认','5':'部分确认','9':'已结产'} as Record<string,string>)[status]||(status?'待核实（'+status+'）':'未提供'),
 productionState:mesFinished(row)?'已完成':row.currentProcedure||qty!==null&&qty>0?'生产中':'待生产',overdueLabel:mesOverdue(row,day)?'已逾期':mesDate(row.endTime)?'未逾期':mesText(row.endTime)?'交期待核实':'交期未提供'};
}
export function mesMetrics(rows:MesRow[],day?:string){return {total:rows.length,inProgress:rows.filter(r=>!mesFinished(r)&&(!!r.currentProcedure||(mesNumber(r.completedQty)||0)>0)).length,completed:rows.filter(mesFinished).length,exception:rows.filter(r=>r.status===2||!!r.errorInfo).length,overdue:rows.filter(r=>mesOverdue(r,day)).length};}
export function mesMachineView(row:MesRow):MesRow{
 const status=mesText(row.status),light=mesText(row.currentState),sim=mesText(row.sim),online=row.onLineStatus;
 const lightNames:Record<string,string>={'001':'绿灯','010':'黄灯','100':'红灯','000':'关灯'};
 const raw=row.updateDate,stamp=typeof raw==='number'?new Date(raw):null;
 const lightUpdatedAt=stamp&&!Number.isNaN(stamp.getTime())?stamp.toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}):mesDate(raw)?mesText(raw):'';
 const on=mesText(online);
 return {...row,
  statusLabel:status==='1'?'启用':status==='0'?'停用':status?'待核实（'+status+'）':'未提供',
  lightLabel:!sim?'未绑定三色灯':light?lightNames[light]||('待核实（'+light+'）'):'无实时回传',
  onlineLabel:!sim?'—':on==='true'||on==='1'?'在线':on==='false'||on==='0'?'离线':'无实时回传',
  lightUpdatedAt};
}
export const mesComplishColumns:MesColumn[]=[
 {key:'workDate',label:'生产日期',type:'date'},{key:'departmentName',label:'生产部门'},{key:'shiftName',label:'班次'},
 {key:'dimension',label:'统计维度'},{key:'unit',label:'单位'},{key:'taskCount',label:'计划任务数',type:'number'},{key:'completedTaskCount',label:'完成任务数',type:'number'},
 {key:'unCompletedTaskCount',label:'欠数任务',type:'number'},{key:'taskQty',label:'计划产量',type:'number'},{key:'completedTaskQty',label:'完成产量',type:'number'},
 {key:'unCompletedTaskQty',label:'欠数产量',type:'number'},{key:'completeRate',label:'任务达成率%',type:'number'},{key:'qtyCompleteRate',label:'数量达成率%',type:'number'},
];
export const mesOeeColumns:MesColumn[]=[
 {key:'simDate',label:'日期',type:'date'},{key:'departmentName',label:'部门 / 产线'},{key:'machineNo',label:'设备编号'},
 {key:'machineName',label:'设备名称'},{key:'shiftName',label:'班次'},{key:'oeeRate',label:'OEE%',type:'number'},
 {key:'greenRate',label:'绿灯稼动率%',type:'number'},{key:'yellowRate',label:'黄灯待机%',type:'number'},{key:'redRate',label:'红灯故障%',type:'number'},
 {key:'closeRate',label:'关灯占比%',type:'number'},
 {key:'goodQty',label:'良品产量',type:'number'},{key:'waitCount',label:'待料/等待次数',type:'number'},{key:'faultCount',label:'故障次数',type:'number'},
];
export const mesErrorColumns:MesColumn[]=[
 {key:'workDate',label:'日期',type:'date'},{key:'machineNo',label:'设备编号'},{key:'machineName',label:'设备名称'},
 {key:'waitReason',label:'异常原因'},{key:'reasonClassification',label:'原因分类'},{key:'duration',label:'停机时长(分)',type:'number'},
 {key:'workorderNo',label:'关联工单'},{key:'materialNo',label:'产品编码'},{key:'userName',label:'上报人'},{key:'description',label:'异常说明'},
];
export const mesAndonColumns:MesColumn[]=[
 {key:'createDate',label:'发起时间',type:'date'},{key:'machineNo',label:'设备编号'},{key:'andonTitle',label:'安灯主题'},
 {key:'andonStatus',label:'状态'},{key:'allTime',label:'总耗时(分)',type:'number'},{key:'responseTimeout',label:'响应超时'},
 {key:'processingTimeout',label:'处理超时'},{key:'submitName',label:'发起人'},{key:'finishName',label:'处理人'},
];
export const mesSourceLabels={reports:'报工明细',machines:'设备台账',trilights:'三色灯',complish:'达成率',oee:'OEE',errors:'异常停机',andon:'安灯',craft:'工艺资料'} as const;
export type MesOptionalSource=keyof typeof mesSourceLabels;
export type MesSourceStatus={
 state:'unavailable'|'current'|'stale'|'restricted';
 message:string;
 lastAttemptAt:string;
 lastSuccessAt:string;
 windowStart:string;
 windowEnd:string;
};
export type MesPmcOrderMetrics={
 key:string;
 orderNo:string;
 customerCode:string;
 lineCount:number;
 inboundShortage:number|null;
 shortageReason?:string;
 inboundTimeliness:'on_time'|'late'|null;
 kitRecordedLines:number;
 lineConflict?:true;
};
export type MesPmcData={
 orders:MesPmcOrderMetrics[];
 links:Record<string,string>;
 unmatchedReasons?:Record<string,string>;
 accessoryLinks?:Record<string,string>;
};
export type MesDashboardData={configured:boolean;configurationMessage:string;canRefresh:boolean;syncIntervalSeconds?:number|null;lastSuccessAt:string;lastAttemptAt:string;lastError:string;sourceLabel:string;windowStart:string;windowEnd:string;reportMessage:string;machineMessage:string;sourceStatus:Record<MesOptionalSource,MesSourceStatus>;history?:import('./mes-dashboard-history').MesHistory;orderResults?:MesRow[];procedureResults?:MesRow[];workorders:MesRow[];procedures:MesRow[];schedules:MesRow[];reports:MesRow[];machines:MesRow[];complishReports?:MesRow[];oeeReports?:MesRow[];errorReports?:MesRow[];andonReports?:MesRow[];craftHours?:MesRow[];pmc?:MesPmcData};
