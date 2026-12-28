// 仅供内部核对。工厂价和业务价分别来自原记录，空值表示原版未提供。
export type CustomerEngineeringLine={
 id:string;model:string;customerModel:string;color:string;drawingNo:string;
 quantityMin:number|null;quantityMax:number|null;
 costCny:number|null;factoryCny:number|null;factoryUsd:number|null;saleCny:number|null;saleUsd:number|null;
 notes:string;
};

export type CustomerEngineeringItem={
 id:string;source:'engineering'|'desk';sourceId:string;version:number;
 customerAccountId:string;customerCode:string;customerName:string;
 quoteNo:string;quoteDate:string;status:string;updatedAt:string;updatedBy:string;
 notes:string;lines:CustomerEngineeringLine[];
};

export type CustomerEngineeringResult={canView:boolean;items:CustomerEngineeringItem[]};
