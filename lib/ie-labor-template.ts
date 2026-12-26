import {z} from 'zod';
import {ieProcessTotal,ieSourceProcessesSchema,type IeProcessRow} from './ie-source-process';

export const laborTemplateKey=(name:string)=>name.normalize('NFKC').toUpperCase().replace(/\s+/g,'');

const laborFields=new Set<keyof IeProcessRow>(['id','name','remark','price','factor','grade','quantity']);
const rows=ieSourceProcessesSchema.shape.labor.unwrap().shape.rows.refine(items=>
 items.every(row=>Object.keys(row).every(key=>laborFields.has(key as keyof IeProcessRow)))&&ieProcessTotal('labor',items)!==null);
const id=z.string().trim().min(1).max(120);
const version=z.number().int().positive().safe();
const contents=z.object({
 name:z.string().trim().min(1).max(120),description:z.string().max(2000),rows
}).strict();
export const laborTemplateSchema=contents.extend({id,version});
export type LaborTemplate=z.infer<typeof laborTemplateSchema>&{canManage:boolean;customerCode:string};
export type LaborTemplates={items:LaborTemplate[];canEdit:boolean};

const base=z.object({action:z.literal('laborTemplate'),id,basisKey:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const existing=base.extend({templateId:id,version});
export const laborTemplateCommand=z.union([
 base.extend({version:z.literal(0),...contents.shape}),
 existing.extend(contents.shape),
 existing.extend({remove:z.literal(true)})
]);
export type LaborTemplateCommand=z.infer<typeof laborTemplateCommand>;
