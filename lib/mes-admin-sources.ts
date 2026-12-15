import type {MesColumn,MesRow} from './mes-dashboard';
import type {MesAdminPage} from './mes-admin-pages';

export type MesAdminInput={source:string;ref?:string;start?:string;end?:string};
export type MesAdminResult={rows:MesRow[];total:number;syncedAt?:string};
type Filter='light'|'machine'|'material'|'department'|'entity'|'period';

const text=(key:string,label:string):MesColumn=>({key,label});
const number=(key:string,label:string):MesColumn=>({key,label,type:'number'});
const date=(key:string,label:string):MesColumn=>({key,label,type:'date'});
const group=(group:MesAdminPage)=><K extends string>(key:K,label:string,columns:MesColumn[],filter?:Filter)=>({key,label,group,columns,filter});
const equipment=group('mes-equipment'),light=group('mes-lights'),production=group('mes-piecework'),quality=group('mes-quality'),organization=group('mes-organization');
export const mesEmployeeFields={pieceWork:'employeeNo',points:'operatorEmployeeNo',workcenterOwners:'ownerEmployeeNo'} as const;
const machineNo=text('machineNo','设备编号'),sim=text('sim','三色灯 SIM'),departmentName=text('departmentName','部门名称');
const mouldNo=text('mouldNo','模具编号'),workorderNo=text('workorderNo','工单号'),taskNo=text('taskNo','任务单号');
const recordNo=text('recordNo','记录编号'),createTime=date('createTime','创建时间'),updateTime=date('updateTime','更新时间');
const finishTime=date('finishTime','完成时间'),confirmTime=date('confirmTime','确认时间');
const maintainer=text('maintainerEmployeeNo','保养人工号'),inspector=text('inspectorEmployeeNo','检验员工号');
const statusColumns=[text('statusName','状态'),number('status','状态编码')];
const fieldColumns=[text('fieldCode','字段编码'),text('fieldLabel','显示名称')];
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
const materialColumns=[...mesMaterialRouteColumns,...mesMaterialProcedureColumns,...mesMaterialHoursColumns];
const materialOverview=['materialNo','materialDesc','materialSpec','unit','routingsName','procedureNo','procedureName',
 'departmentName','tdepartmentName','singleTripQty','singleTripTime','timeMachining','timeLabor'];
function materialOrder({key}:MesColumn){
 const index=materialOverview.indexOf(key);
 return index<0?materialOverview.length:index;
}

export const mesAdminSources=[
 equipment('machineCount','设备数量',[number('count','设备数量')]),
 equipment('machineDetail','设备详情',[
  machineNo,text('machineName','设备名称'),departmentName,number('status','启用状态'),sim,
  text('machineBrand','品牌'),text('machineModel','型号'),text('machineFunction','概要'),text('serialNumber','序列号'),
  text('fixedAssetsCode','固定资产编码'),text('supplier','供应商'),text('manufacturer','制造商'),
  date('productionDate','出厂日期'),date('receiveDate','安装验收日期'),date('firstDate','启用日期'),text('useTime','使用时间'),text('mid','设备 ID'),
 ],'machine'),
 equipment('spotInspections','设备点检',[
  machineNo,date('inspectionDate','点检日期'),text('shiftName','班次'),...statusColumns,text('problem','发现的问题'),
  text('inspectorEmployeeNo','点检人工号'),finishTime,updateTime,recordNo,
 ],'period'),
 equipment('repairs','故障维修',[
  text('repairNo','维修单号'),machineNo,...statusColumns,date('reportTime','报修时间'),text('reporterEmployeeNo','报修人工号'),
  text('repairmanEmployeeNo','维修人工号'),finishTime,confirmTime,updateTime,recordNo,
 ],'period'),
 equipment('maintenance','设备保养',[
  taskNo,machineNo,date('planDate','计划日期'),...statusColumns,maintainer,finishTime,
  text('confirmerEmployeeNo','确认人工号'),confirmTime,updateTime,recordNo,
 ],'period'),
 equipment('mouldChanges','换模记录',[
  mouldNo,machineNo,number('type','换模类型（1 上模 / 2 下模）'),text('changerEmployeeNo','换模人员工号'),
  date('upMouldTime','上模时间'),date('downMouldTime','下模时间'),updateTime,recordNo,
 ],'period'),
 equipment('mouldMaintenance','模具保养',[
  text('maintainOrder','保养单号'),mouldNo,maintainer,date('maintainTime','保养时间'),text('stateName','审核状态'),
  number('state','审核状态编码'),updateTime,recordNo,
 ],'period'),
 light('lightCurrent','实时灯色',[sim,text('currentState','灯色编码'),text('onLineStatus','是否在线'),date('updateDate','更新时间')],'light'),
 light('lightChanges','灯色变化',[date('startTime','开始时间'),date('endTime','结束时间'),text('color','灯色编码')],'light'),
 light('lightDay','每日时长',durationColumns,'light'),
 light('lightDuration','区间时长',durationColumns,'light'),
 light('pulseCount','脉冲计数',[sim,number('countSize','脉冲总数')],'light'),
 light('pulseDetails','脉冲明细',[sim,number('sno','三色灯序号'),number('endtime','结束时间戳'),number('duration','持续时间'),...mesPulseCounters],'light'),
 production('pieceWork','个人计件',[
  text('employeeName','姓名'),text('employeeNo','员工工号'),workorderNo,taskNo,text('procedure','工序'),machineNo,number('allocatedQty','分配数量'),
  number('participationHours','参与时长（小时）'),number('allocatedHours','分配工时'),date('productionDate','绩效归属生产日期'),
  date('reportTime','报工完成时间'),number('status','报工状态编码'),text('reportRecordNo','报工记录编号'),createTime,updateTime,recordNo,
 ],'period'),
 production('points','作业员积分',[
  text('employeeName','作业员姓名'),text('operatorEmployeeNo','作业员工号'),date('recordTime','积分产生时间'),text('pointItem','积分项'),number('points','分值'),
  text('relatedBizNo','关联单号'),text('remark','补充说明'),updateTime,recordNo,
 ],'period'),
 production('workcenterOwners','工作中心责任人',[
  text('workcenterNo','工作中心编号'),text('workcenterName','工作中心名称'),machineNo,text('employeeName','责任人姓名'),text('ownerEmployeeNo','责任人工号'),
  date('effectiveTime','生效时间'),updateTime,recordNo,
 ]),
 quality('inspectionBatches','生产检验批',[
  text('inspectionNo','检验批号'),text('inspectionTypeName','检验类型'),text('resultName','判定结果'),date('inspectionTime','检验日期'),
  workorderNo,taskNo,text('procedure','工序'),machineNo,inspector,text('productionEmployeeNo','生产人员工号'),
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
 organization('fieldDefs','自定义字段',[
  ...fieldColumns,text('entityType','实体类型'),text('fieldType','字段类型'),number('required','是否必填'),number('enabled','是否启用'),
  number('sortNo','排序序号'),number('maxLength','最大长度'),text('optionsJson','扩展配置'),text('webId','列配置 ID'),text('ecfdId','字段 ID'),
 ],'entity'),
 organization('optionalFields','可选字段',fieldColumns,'entity'),
];
export type MesAdminSource=typeof mesAdminSources[number];
