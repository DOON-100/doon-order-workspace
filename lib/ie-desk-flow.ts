export const stages={draft:'待核价',submitted:'待生产复核',reviewed:'待业务定价',priced:'待总经理批准',approved:'已批准',returned:'已退回'} as const;
export type FlowStage=keyof typeof stages;
export type FlowAction='submit'|'review'|'price'|'approve'|'return';
export const actions={submit:'核价并转业务评估',review:'生产复核通过',price:'确认业务报价',approve:'批准报价',return:'退回修改'};
export type FlowView={
 id:string;version:number;draftVersion:number;basisKey:string;stage:FlowStage;allowed:FlowAction[];
 issues:string[];history:{stage:FlowStage;author:string;time:string;note:string}[];currency:'CNY'|'USD';
};
