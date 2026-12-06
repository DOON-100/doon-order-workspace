/** Independent MES source facts. These records never enter Order/Report quantities. */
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
 {key:'departmentName',label:'生产部门'},{key:'planQty',label:'排产数量',type:'number'},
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
export const mesText=(v:unknown)=>v==null?'':String(v).trim();
export function mesNumber(v:unknown):number|null{if(v===null||v===undefined||typeof v==='string'&&!v.trim()||typeof v==='boolean')return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n:null;}
export function mesValue(v:unknown){return v===null||v===undefined||v===''?'未提供':String(v);}
export function mesDate(v:unknown){
 const raw=mesText(v),prefix=raw.match(/^(\d{4})-(\d\d)-(\d\d)/);if(!prefix)return '';
 const check=new Date(Date.UTC(+prefix[1],+prefix[2]-1,+prefix[3]));
 if(check.getUTCFullYear()!==+prefix[1]||check.getUTCMonth()!==+prefix[2]-1||check.getUTCDate()!==+prefix[3])return '';
 const local=raw.match(/^\d{4}-\d\d-\d\d(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?$/);
 if(local)return +(local[1]||0)>23||+(local[2]||0)>59||+(local[3]||0)>59?'':raw.slice(0,10);
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(raw))return '';
 const date=new Date(raw);return Number.isNaN(date.getTime())?'':date.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
}
export function mesFinished(row:MesRow){return row.status===9||!!mesDate(row.actualCompleteTime);}
export function mesOverdue(row:MesRow,day=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})){const date=mesDate(row.endTime);return !!date&&date<day&&!mesFinished(row);}
export function mesOrderView(row:MesRow,day?:string):MesRow{
 const status=mesText(row.status),qty=mesNumber(row.completedQty);
 return {...row,statusLabel:({'1':'待确认','2':'异常','3':'已确认','5':'部分确认','9':'已结产'} as Record<string,string>)[status]||(status?'待核实（'+status+'）':'未提供'),
 productionState:mesFinished(row)?'已完成':row.currentProcedure||qty!==null&&qty>0?'生产中':'待生产',overdueLabel:mesOverdue(row,day)?'已逾期':mesDate(row.endTime)?'未逾期':mesText(row.endTime)?'交期待核实':'交期未提供'};
}
export function mesMetrics(rows:MesRow[],day?:string){return {total:rows.length,inProgress:rows.filter(r=>!mesFinished(r)&&(!!r.currentProcedure||(mesNumber(r.completedQty)||0)>0)).length,completed:rows.filter(mesFinished).length,exception:rows.filter(r=>r.status===2||!!r.errorInfo).length,overdue:rows.filter(r=>mesOverdue(r,day)).length};}
export type MesDashboardData={configured:boolean;configurationMessage:string;canRefresh:boolean;lastSuccessAt:string;lastAttemptAt:string;lastError:string;sourceLabel:string;windowStart:string;windowEnd:string;reportMessage:string;workorders:MesRow[];procedures:MesRow[];schedules:MesRow[];reports:MesRow[]};
