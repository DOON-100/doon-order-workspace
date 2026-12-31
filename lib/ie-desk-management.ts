import type {IeSourceDetail,IeSourceSummary} from './ie-quote-source';

export type DeskFields={
 model:string;color:string;drawingNo:string;drawingVersion:string;
 rfq:string;title:string;maker:string;description:string;design:string;
};
export type DeskProfileInfo=DeskFields&{version:number};
export type DeskSourceDetail=IeSourceDetail&{profile?:DeskProfileInfo};
export type DeskRef={id:string;version:number;draftVersion:number;profileVersion:number};
export type DeskCustomer={id:string;customer:string;customerCode:string;prospect?:boolean};
export type DeskList={
 items:IeSourceSummary[];
 customers?:DeskCustomer[];
 canManage?:boolean;
 deleted?:Array<DeskRef&{model:string;color:string;customerCode:string}>;
};
export const syncLabels={
 materials:'材料、用量、损耗及供应商回价',labor:'直接人工及工序',outsourcing:'外发工序',fixed:'固定成本及挂具费',margin:'目标毛利率'
} as const;
export type SyncField=keyof typeof syncLabels;
export const syncTables=['materials','plating','labor','outsourcing','fixed'] as const;
export type SyncTable=typeof syncTables[number];
export const deskModelKey=(value:string)=>value.trim().normalize('NFKC').toUpperCase();
export type DeskChange=
 |({action:'create';rfq:string;model:string;colors:string[];quantity:number;automatic?:boolean}&(
    {customerAccountId:string;prospectName?:never;from?:DeskRef}|{prospectName:string;customerAccountId?:never;from?:never}))
 |{action:'renameColor';target:DeskRef;color:string}
 |{action:'orderColors';targets:DeskRef[];orderVersion:number}
 |{action:'profile';target:DeskRef;fields:DeskFields}
 |{action:'archive'|'undelete';target:DeskRef}
 |{action:'restore';target:DeskRef;version:number}
 |{action:'sync';from:DeskRef;targets:DeskRef[];fields:SyncField[]}
 |{action:'syncTable';from:DeskRef;targets:DeskRef[];table:SyncTable;rowIds:string[]}
 |{action:'undoSync';undoId:string}
 |{action:'import';package:unknown;previewKey?:string};
export type DeskChangeResult={ids:string[];previewKey?:string;existing?:number;added?:number;changed?:number;undoId?:string};
export const deskRef=(row:Pick<IeSourceSummary,'id'|'version'|'draftVersion'>&{profileVersion?:number}):DeskRef=>({
 id:row.id,version:row.version,draftVersion:row.draftVersion??0,profileVersion:row.profileVersion??0
});
export const detailRef=(row:DeskSourceDetail):DeskRef=>({
 id:row.source.id,version:row.source.version,draftVersion:row.draft?.version??0,profileVersion:row.profile?.version??0
});
export function deskFields(detail:DeskSourceDetail):DeskFields{
 const {model,color,drawingNo,drawingVersion}=detail.source;
 const fields=detail.profile;
 return {model,color,drawingNo,drawingVersion,rfq:fields?.rfq??'',title:fields?.title??'',maker:fields?.maker??'',
  description:fields?.description??'',design:fields?.design??''};
}
