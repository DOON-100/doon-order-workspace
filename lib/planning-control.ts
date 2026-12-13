import {canRead,type Member,type Order,type State} from './domain';

import {planningScenarios,type PlanningModule} from './planning-control-schemas';
export * from './planning-control-schemas';

export type PlanningPriority='普通'|'重要'|'紧急';
export type PlanningValues=Record<string,string|number>;
export type PlanningSaveInput={token:string;id?:string;expectedVersion:number;scenarioId:string;moduleId:string;title:string;ownerId:string;start:string;due:string;priority:PlanningPriority;note:string;evidence:string;sourceOrderId:string;values:PlanningValues};
export type PlanningTransitionInput={token:string;id:string;expectedVersion:number;operation:'advance'|'return'|'archive'|'restore';reason:string};
export type PlanningCalculationInput={token:string;id?:string;expectedVersion:number;scenarioId:string;toolId:'capacityGap'|'setupVariance';title:string;sourceOrderId:string;note:string;inputs:Record<string,number>};
export type PlanningRecord={id:string;kind:'framework_planning_record';version:number;code:string;scenarioId:string;moduleId:string;title:string;ownerId:string;start:string;due:string;priority:PlanningPriority;note:string;evidence:string;sourceOrderId:string;sourceOrderVersion:number;sourceOrderLabel:string;values:PlanningValues;stage:number;archived:boolean;createdAt:string;createdBy:string;updatedAt:string;updatedBy:string};
export type PlanningCalculation={id:string;kind:'framework_planning_calculation';version:number;scenarioId:string;toolId:'capacityGap'|'setupVariance';title:string;sourceOrderId:string;sourceOrderVersion:number;sourceOrderLabel:string;note:string;inputs:Record<string,number>;result:Record<string,number|null>;inputHash:string;createdAt:string;createdBy:string;updatedAt:string;updatedBy:string};
export type PlanningRecordDto=Omit<PlanningRecord,'kind'>&{status:string;ownerName:string;sourceChanged:boolean;canEdit:boolean;canProgress:boolean;canAdvance:boolean;canReturn:boolean;canArchive:boolean;canRestore:boolean;editableValueKeys:string[]};
export type PlanningCalculationDto=Omit<PlanningCalculation,'kind'>&{sourceChanged:boolean;canEdit:boolean};
export type PlanningWindowDto={id:string;version:number;name:string;date:string;availableMinutes:number;occupiedMinutes:number;remainingMinutes:number;canEdit:boolean;createdAt:string;createdBy:string;updatedAt:string;updatedBy:string};
export type PlanningAllocationDto={id:string;version:number;windowId:string;windowVersion:number;windowName:string;windowDate:string;sourceOrderId:string;sourceOrderVersion:number;sourceOrderLabel:string;quantity:number;unitMinutes:number;unit:string;loadMinutes:number;remainingQuantity:number|null;basis:string;status:'draft'|'confirmed'|'cancelled';sourceChanged:boolean;canEdit:boolean;canConfirm:boolean;canCancel:boolean;createdAt:string;createdBy:string;updatedAt:string;updatedBy:string};
export type PlanningFeed={records:PlanningRecordDto[];calculations:PlanningCalculationDto[];windows:PlanningWindowDto[];allocations:PlanningAllocationDto[];members:{id:string;name:string;role:string}[];sourceOrders:{id:string;version:number;label:string;unit:string;remainingQuantity:number|null}[];canCreate:boolean;canCalculate:boolean;canManageCapacity:boolean;asOf:string};

export const PLANNING_SCENARIOS=planningScenarios;
export const planningModule=(scenarioId:string,moduleId:string)=>planningScenarios.find(s=>s.id===scenarioId)?.modules.find(m=>m.key===moduleId);
export const planningLive=(m:Member)=>m.active&&m.role!=='supplier';
export const planningManager=(m:Member)=>planningLive(m)&&['admin','pmc'].includes(m.role);
export const planningAssignee=(m:Member)=>planningLive(m)&&['admin','pmc','production','clerk'].includes(m.role);
export function planningSource(s:State,id:string){const rows=s.records.filter(r=>r.id===id);return rows.length===1&&rows[0].kind==='order'?rows[0] as Order:undefined;}
export const planningSourceLabel=(o:Order)=>[o.orderNo,o.customerPO,o.drawing,o.color,o.batch].filter(Boolean).join(' / ');
export function planningVisible(s:State,m:Member,r:PlanningRecord|PlanningCalculation){
 if(!planningLive(m))return false;
 if(r.sourceOrderId){const o=planningSource(s,r.sourceOrderId);return !!o&&canRead(m,o);}
 return planningManager(m)||r.kind==='framework_planning_record'&&r.ownerId===m.id&&planningAssignee(m);
}
export const planningSourceChanged=(s:State,r:PlanningRecord|PlanningCalculation)=>!!r.sourceOrderId&&planningSource(s,r.sourceOrderId)?.version!==r.sourceOrderVersion;
export function planningValueError(module:PlanningModule,values:PlanningValues,finish=false){
 const keys=module.fields.map(f=>f.key);
 if(Object.keys(values).length!==keys.length||Object.keys(values).some(k=>!keys.includes(k)))return '记录字段与所选场景不符。';
 for(const f of module.fields){const v=values[f.key];
  if(f.type==='number'){
   if(typeof v!=='number'||!Number.isFinite(v)||v<(f.min??0)||v>(f.max??1000000)||Math.abs(v*1000-Math.round(v*1000))>0.000001||f.integer&&!Number.isInteger(v))return f.label+'须在有效范围内，'+(f.integer?'使用整数。':'最多保留三位小数。');
  }else if(typeof v!=='string'||v.length>2000)return f.label+'内容无效或过长。';
  else if(f.type==='select'&&!f.options?.includes(v))return f.label+'请选择支持的选项。';
 }
 for(const c of [...module.checks,...(finish?module.finishChecks:[])]){const left=values[c.left] as number,right=values[c.right] as number;if(c.kind==='lte'?left>right:left!==right)return c.message;}
 return '';
}
export function planningCalculationResult(toolId:'capacityGap'|'setupVariance',inputs:Record<string,number>):Record<string,number|null>{
 const round=(n:number)=>Math.round(n*1000)/1000;
 if(toolId==='capacityGap'){const total=inputs.existing+inputs.newDemand;return {totalDemand:round(total),remainingHours:round(Math.max(0,inputs.available-total)),gapHours:round(Math.max(0,total-inputs.available)),loadPercent:inputs.available===0?null:round(total/inputs.available*100)};}
 const variance=inputs.actual-inputs.planned;return {varianceMinutes:round(variance),variancePercent:inputs.planned===0?null:round(variance/inputs.planned*100)};
}
