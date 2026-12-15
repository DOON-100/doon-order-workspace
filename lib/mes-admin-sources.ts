import type {MesColumn,MesRow} from './mes-dashboard';
import type {MesAdminPage} from './mes-admin-pages';

export type MesAdminInput={source:string;ref?:string;start?:string;end?:string};
export type MesAdminResult={rows:MesRow[];total:number;syncedAt?:string};
type Filter='light'|'machine'|'material'|'department'|'period';

const text=(key:string,label:string):MesColumn=>({key,label});
const number=(key:string,label:string):MesColumn=>({key,label,type:'number'});
const date=(key:string,label:string):MesColumn=>({key,label,type:'date'});
const group=(group:MesAdminPage)=><K extends string>(key:K,label:string,columns:MesColumn[],filter?:Filter)=>({key,label,group,columns,filter});
const equipment=group('mes-equipment'),production=group('mes-piecework'),quality=group('mes-quality'),organization=group('mes-organization');
const machineNo=text('machineNo','设备编号'),sim=text('sim','三色灯 SIM'),departmentName=text('departmentName','部门名称');
const workorderNo=text('workorderNo','工单号'),taskNo=text('taskNo','任务单号');
const recordNo=text('recordNo','记录编号'),createTime=date('createTime','创建时间'),updateTime=date('updateTime','更新时间');
const durationColumns=[sim,number('greenTime','绿灯时长（秒）'),number('yellowTime','黄灯时长（秒）'),
 number('redTime','红灯时长（秒）'),number('closeTime','关灯时长（秒）')];
export const mesPulseCounters=Array.from({length:10},(_,i)=>number('count'+(i+1),`第 ${i+1} 段脉冲（3 秒）`));

export const mesMaterialRouteColumns=[
 text('materialNo','物料编码'),text('materialDesc','物料描述'),text('materialSpec','规格'),text('unit','单位'),
 text('routingsName','工艺路线'),text('rid','路线 ID'),text('materialLedgerDesc','材料名称'),
 text('materialLedgerSpec','材料规格'),text('materialLedgerBrand','材料品牌'),text('remark','物料备注'),
 number('conversionCoefficient','转化系数'),text('auxiliaryUnit','辅助单位'),number('materialWeight','产品单重'),
 number('materialPrice','产品单价'),text('customizationNo','客制代码'),text('customizationName','客制产品名称'),
 text('customerRequirement','客户定制说明'),number('completiongStatge','工单进度索引'),text('ganttColor','甘特图颜色'),
 number('utilizationRate','产品利用率'),text('customerMaterialNo','客户料号'),number('materialNature','产品性质编码'),
 text('psfId','系列系数 ID'),text('seriesName','系列名称'),text('seriesCode','系列系数代码'),
];
export const mesMaterialProcedureColumns=[
 text('procedureNo','工序编号'),text('procedureName','工序名称'),number('procedureOrder','工序顺序'),text('rpid','工序 ID'),
 text('groupRpid','附属工序 ID'),text('groupNo','附属工序编码'),text('procedureContent','工艺内容'),
 text('procedureRemark','工序备注'),text('procedureAuxiliaryUnit','工序辅助单位'),number('conformityRate','良品率'),
 number('difficultyRate','难度系数'),text('difficultyDescription','难度说明'),number('unitPrice','计件单价'),
 text('predecessor','前序工序'),text('successor','紧后工序'),text('badSuccessor','不良品紧后工序'),
 text('component','子件'),text('componentName','子件名称'),number('componentMultiple','子件倍数'),
 text('materialCode','原料代号'),text('warehouse','仓库'),text('mould','模具'),text('schemeName','方案名称'),
 number('schemeScore','方案分数'),number('mainCoefficient','主单位系数'),number('secondCoefficient','辅助单位系数'),
 number('timeAuxiliaryWork','辅助作业时长'),number('machingDay','加工天数'),number('autoProduction','下工序自动派工'),
 number('maintainProcedure','维修工序'),number('auxiliaryReport','辅助单位报工'),number('batchProcessingControl','批次加工控制'),
 number('workControl','开工控制'),text('firstInspection','首检'),text('inprocessInspection','巡检'),text('tailInspection','尾检'),
];
export const mesMaterialHoursColumns=[
 text('rppid','工时参数 ID'),departmentName,text('wdid','车间 ID'),text('tdepartmentName','产线名称'),text('tdid','产线 ID'),
 number('singleTripQty','单趟数量'),number('singleTripPulse','单趟脉冲'),number('singleTripTime','单趟时长（秒）'),
 number('singleTripGreentime','绿灯时长（秒）'),number('timeMouldChange','换模时长（分钟）'),number('timePreparation','准备时长（分钟）'),
 text('manMachineRatio','人机比'),number('machineUnitPrice','设备件工费'),number('man','人数'),number('machine','设备数'),
 number('timeMachining','机加工时长（秒）'),number('timeLabor','人工时长（秒）'),text('sgUnit','时长单位'),
];
const materialColumns=[...mesMaterialRouteColumns,...mesMaterialProcedureColumns,...mesMaterialHoursColumns,
 number('routeIndex','来源路线序号'),number('procedureIndex','来源工序序号')];
const materialOverview=['materialNo','materialDesc','materialSpec','unit','routingsName','procedureNo','procedureName',
 'departmentName','tdepartmentName','singleTripQty','singleTripTime','timeMachining','timeLabor'];
function materialOrder({key}:MesColumn){
 const index=materialOverview.indexOf(key);
 return index<0?materialOverview.length:index;
}

export const mesAdminSources=[
 equipment('machineCount','设备数量',[number('count','设备数量')]),
 equipment('activeTasks','加工中工单',[
  workorderNo,machineNo,text('procedureNo','工序编号'),text('procedureName','工序名称'),
  date('startTime','开始加工时间'),date('endTime','报工时间'),taskNo,text('mid','设备 ID'),text('wtid','任务 ID'),text('wtaid','任务执行 ID'),
 ]),
 equipment('machineDetail','设备详情',[
  machineNo,text('machineName','设备名称'),departmentName,number('status','启用状态'),sim,
  text('machineBrand','品牌'),text('machineModel','型号'),text('machineFunction','概要'),text('serialNumber','序列号'),
  text('fixedAssetsCode','固定资产编码'),text('supplier','供应商'),text('manufacturer','制造商'),
  date('productionDate','出厂日期'),date('receiveDate','安装验收日期'),date('firstDate','启用日期'),text('useTime','使用时间'),text('mid','设备 ID'),
 ],'machine'),
 equipment('lightCurrent','实时灯色',[sim,text('currentState','灯色编码'),text('onLineStatus','是否在线'),date('updateDate','更新时间')],'light'),
 equipment('lightChanges','灯色变化',[date('startTime','开始时间'),date('endTime','结束时间'),text('color','灯色编码')],'light'),
 equipment('lightDay','每日时长',durationColumns,'light'),
 equipment('lightDuration','区间时长',durationColumns,'light'),
 equipment('pulseCount','脉冲计数',[sim,number('countSize','脉冲总数')],'light'),
 equipment('pulseDetails','脉冲明细',[sim,number('sno','三色灯序号'),number('endtime','结束时间戳'),number('duration','持续时间'),...mesPulseCounters],'light'),
 production('pieceWork','个人计件',[
  text('employeeName','姓名'),text('employeePosition','工种'),text('employeeNo','员工工号'),workorderNo,taskNo,text('procedure','工序'),machineNo,number('allocatedQty','分配数量'),
  number('participationHours','参与时长（小时）'),number('allocatedHours','分配工时'),date('productionDate','绩效归属生产日期'),
  date('reportTime','报工完成时间'),number('status','报工状态编码'),text('reportRecordNo','报工记录编号'),createTime,updateTime,recordNo,
 ],'period'),
 quality('inspectionBatches','生产检验批',[
  text('inspectionNo','检验批号'),text('inspectionTypeName','检验类型'),text('resultName','判定结果'),date('inspectionTime','检验日期'),
  workorderNo,taskNo,text('procedure','工序'),machineNo,text('inspectorEmployeeNo','检验员工号'),text('productionEmployeeNo','生产人员工号'),
  number('reviewerStatus','审核状态'),date('reviewerTime','审核时间'),number('status','检验状态编码'),
  number('inspectionType','检验类型编码'),number('result','判定结果编码'),updateTime,recordNo,
 ],'period'),
 quality('materialDetail','物料工艺详情',materialColumns.sort((a,b)=>materialOrder(a)-materialOrder(b)),'material'),
 organization('departments','部门列表',[
  departmentName,text('didType','部门类型编码'),number('departmentOrder','部门次序'),text('description','描述'),
  createTime,updateTime,text('did','部门 ID'),text('parentDid','上级部门 ID'),
 ]),
 organization('users','员工列表',[
  text('employeeNo','工号'),text('employeeName','姓名'),departmentName,text('position','职务'),number('status','启用状态'),
  number('adminFlag','管理员标记'),date('entryTime','入职时间'),createTime,text('uid','用户 ID'),text('did','部门 ID'),
 ]),
 organization('andonConfig','安灯配置',[text('andonTitle','配置标题'),text('andonContent','配置内容'),text('color','显示颜色'),
  text('wid','车间 ID'),text('ascId','配置 ID')],'department'),

];
export type MesAdminSource=typeof mesAdminSources[number];
