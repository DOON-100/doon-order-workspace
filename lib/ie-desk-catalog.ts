import {z} from 'zod';
import {bomKey,productionSlots} from './ie-production-bom';

const text=z.string().trim().max(500),name=text.min(1).max(120);
const part=z.object({group:name,position:text,name,abbr:text.max(40),unit:text.max(40),hint:text,source:text});
const plan=z.object({id:name,family:text,code:name,kind:text,variant:text,title:text,hint:text,parts:z.array(z.number().int().nonnegative()).max(1000)});
const standard=z.object({name,abbr:text.max(40),unit:text.max(40),code:text.max(240).optional(),slot:z.enum(productionSlots),launch:text});
export type DeskStandard=z.infer<typeof standard>;
export const standardLabel=(row:DeskStandard)=>[row.code,row.name,row.abbr,row.unit].filter(Boolean).join(' · ');
export const emptyStandard=():DeskStandard=>({name:'',abbr:'',unit:'',code:'',slot:'',launch:''});
const clean=(v:string)=>v.replace(/[\u200B-\u200D\u2060\uFEFF]/g,'').trim();
export function checkedStandard(row:DeskStandard):DeskStandard{
 const name=clean(row.name),abbr=clean(row.abbr),unit=clean(row.unit),code=bomKey(clean(row.code??'')),launch=clean(row.launch);
 if(!name||!abbr||!unit)throw Error('请填写物料名称、字母简称和单位。');
 if(!/^[a-z]+$/i.test(abbr))throw Error('字母简称只能填写英文字母 A–Z。');
 if(!/\p{L}/u.test(unit)||/^(待补|待定|待核|未填|无|空白|N\/A|NULL|#N\/A)$/i.test(unit))throw Error('请填写有效单位，例如粒、支、付、片。');
 if([name,unit,code,launch].some(s=>/\p{Cc}/u.test(s)))throw Error('清单含有不可见字符，请核对。');
 const parsed=standard.safeParse({name,abbr:abbr.toUpperCase(),unit,...(code?{code}:{}),slot:row.slot,launch});
 if(!parsed.success)throw Error('配件名称、编码、单位或投产计划超长，或领料去向无效。');
 return parsed.data;
}
export function standardConflict(rows:DeskStandard[],item:DeskStandard,except=-1){
 if(rows.some((r,i)=>i!==except&&bomKey(r.name)===bomKey(item.name)))return '已有相同物料名称，请编辑原记录。';
 if(item.code&&rows.some((r,i)=>i!==except&&r.code&&bomKey(r.code)===item.code))return '已有相同物料编码，请编辑原记录。';
 return '';
}
export const deskCatalog=z.object({
 edition:text,sha256:text,parts:z.array(part).max(4000),plans:z.array(plan).max(1000),standards:z.array(standard).max(3000).default([])
}).refine(c=>c.plans.every(p=>p.parts.every(i=>i<c.parts.length))&&
 new Set(c.plans.map(p=>p.id)).size===c.plans.length&&new Set(c.standards.map(p=>p.name)).size===c.standards.length);
export type DeskCatalog=z.infer<typeof deskCatalog>;
export type DeskCatalogResponse={version:number;catalog:DeskCatalog;manage:boolean};
export type DeskPart=DeskCatalog['parts'][number];
export const baseItem=(p:DeskPart)=>['基础','待核','拼料'].includes(p.group);
export function certainUnit(unit:string){return !unit||/[、，,／/待核待定—]/.test(unit)?'':unit;}
