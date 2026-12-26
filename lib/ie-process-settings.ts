import {z} from 'zod';
import {hasIeCostPrecision} from './ie-quote-calculation';
import {plateDefaultsSchema,platingNet} from './ie-plating-plan';
import type {IeProcessCatalog,IeProcessKey,IeProcessRow} from './ie-source-process';

const text=z.string().trim().max(240);
const amount=z.number().finite().nonnegative().max(1e9).refine(hasIeCostPrecision);
const count=z.number().int().nonnegative().max(1e9);
export const processKinds=['labor','out','difficulty','plate','fixed','condition','rate'] as const;
export const processLabels={labor:'工序',out:'外发项目',difficulty:'难度系数',plate:'颜色编号',fixed:'固定项目',condition:'电镀条件',rate:'电镀供应商报价'};
export const processEntrySchema=z.object({
 kind:z.enum(processKinds),name:text,code:text.optional(),unit:text.optional(),vendor:text.optional(),
 part:text.optional(),remark:z.string().trim().max(500).optional(),price:amount.optional(),factor:amount.optional(),
 tax:z.union([z.literal(0),z.literal(13)]).optional(),bespoke:z.boolean().optional(),disabled:z.boolean().optional()
}).strict().superRefine((entry,ctx)=>{
 const {kind,code,unit,price,factor,vendor,bespoke,name,tax}=entry;
 const bad=(message:string)=>ctx.addIssue({code:'custom',message});
 if(kind!=='plate'&&!name)bad('请填写项目名称。');
 if((kind==='plate'||kind==='difficulty')&&!code)bad('请填写编号。');
 if((kind==='rate'||kind==='condition')&&!vendor)bad('请填写供应商。');
 if(kind==='rate'&&!bespoke&&!unit)bad('请核对报价单位。');
 if((kind==='labor'||kind==='difficulty')&&!factor)bad('难度系数须大于零。');
 if(kind==='condition'&&factor===undefined)bad('请填写条件加价率。');
 if(kind==='fixed'&&name.normalize('NFKC').replace(/\s/g,'').includes('挂具'))bad('挂具费已单列，请勿在固定明细重复添加。');
 if((kind==='labor'||kind==='out'||kind==='fixed'||kind==='rate'&&!bespoke)&&price===undefined)bad('请填写报价。');
 if(kind==='rate'&&!bespoke&&tax===undefined)bad('请核对税别。');
 if(bespoke&&(kind!=='rate'||price!==undefined))bad('按款询价项目不带入通用单价。');
});
export const actualPlatingSchema=z.object({
 sent:count.refine(n=>n>0),pass:count,repeat:count,ok:count.refine(n=>n>0),scrap:count,paid:amount
}).strict().refine(v=>v.pass<=v.sent);
export const processDataSchema=z.object({
 entries:z.array(processEntrySchema).max(4000),defaults:plateDefaultsSchema.optional()
}).strict();
export type ProcessData=z.infer<typeof processDataSchema>;
export type ProcessEntry=z.infer<typeof processEntrySchema>;
export type ProcessKind=ProcessEntry['kind'];
export type ActualPlating=z.infer<typeof actualPlatingSchema>;
export type ProcessSignatures={review?:{name:string;at:string};approval?:{name:string;at:string}};
export type ProcessSettings=ProcessData&{
 version:number;draftVersion:number;canEdit:boolean;canReview:boolean;canApprove:boolean;
 inheritedCatalog?:IeProcessCatalog;
 signatures:ProcessSignatures;actual?:ActualPlating&{ref:number;day:string};
};
export type ProcessHistory={kind:IeProcessKey;model:string;color:string;date:string;row:IeProcessRow}[];
export type ProcessCommand=
 | {action:'catalog';entries:ProcessEntry[]}
 | {action:'defaults';defaults:NonNullable<ProcessData['defaults']>}
 | {action:'actual';actual:ActualPlating}
 | {action:'review'|'approve';confirmLow?:boolean};

const key=(parts:(string|undefined)[])=>JSON.stringify(parts.map(v=>v?.trim().normalize('NFKC').toUpperCase()||''));
export function entryKey({kind,name,vendor,part,unit,code}:ProcessEntry){
 if(kind==='plate'||kind==='difficulty')return key([kind,code]);
 if(kind==='condition')return key([kind,vendor,name]);
 if(kind==='out'||kind==='rate')return key([kind,name,part,unit,vendor]);
 return key([kind,name]);
}
export function mergedEntries(current:ProcessEntry[],changes:ProcessEntry[]){
 const items=new Map(current.map(r=>[entryKey(r),r]));
 for(const row of changes)items.set(entryKey(row),row);
 return [...items.values()];
}
export function processList(book:IeProcessCatalog|undefined,custom:ProcessEntry[]){
 const source:ProcessEntry[]=[
  ...(book?.labor??[]).map(({name,remark,base,factor})=>({kind:'labor' as const,name,remark,price:base,factor})),
  ...(book?.out??[]).map(v=>({kind:'out' as const,...v})),
  ...(book?.difficulty??[]).map(v=>({kind:'difficulty' as const,...v})),
  ...(book?.plate??[]).map(({name,code,en})=>({kind:'plate' as const,name,code,remark:en}))
 ];
 return mergedEntries(source,custom);
}
export const defaultPlatingUnit='副';
export function platingUsage(unit:string){
 switch(unit.trim().normalize('NFKC')){
  case '付':case '副':case '对':return 1;
  case '支':return 2;
  default:return null;
 }
}
export function rateValues(entry:ProcessEntry):Partial<IeProcessRow>{
 const {name:finish,vendor,price,tax,bespoke}=entry;
 const unit=entry.unit?.trim()||defaultPlatingUnit;
 return {finish,vendor,...(entry.part?{name:entry.part}:{}),unit,price:bespoke?null:platingNet(price??null,tax??0),
  gross:tax===13&&!bespoke?price:null,quantity:platingUsage(unit),bespoke,tax,condition:'',surchargePercent:null,
  conditionVendor:undefined,conditionRule:undefined,defaultSurcharge:undefined};
}
export function rateEntry(row:IeProcessRow):ProcessEntry|null{
 if(row.bespoke||row.price==null||!row.vendor?.trim()||!row.finish?.trim()||!row.unit?.trim())return null;
 const result=processEntrySchema.safeParse({kind:'rate',name:row.finish,vendor:row.vendor,part:row.name,unit:row.unit,
  price:row.tax===13?row.gross:row.price,tax:row.tax??0,remark:row.remark});
 return result.success?result.data:null;
}
