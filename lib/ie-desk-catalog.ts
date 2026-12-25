import {z} from 'zod';
import {productionSlots} from './ie-production-bom';

const text=z.string().trim().max(500),name=text.min(1).max(120);
const part=z.object({group:name,position:text,name,abbr:text.max(40),unit:text.max(40),hint:text,source:text});
const plan=z.object({id:name,family:text,code:name,kind:text,variant:text,title:text,hint:text,parts:z.array(z.number().int().nonnegative()).max(1000)});
const standard=z.object({name,abbr:text.max(40),unit:text.max(40),slot:z.enum(productionSlots),launch:text});
export const deskCatalog=z.object({
 edition:text,sha256:text,parts:z.array(part).max(4000),plans:z.array(plan).max(1000),standards:z.array(standard).max(3000).default([])
}).refine(c=>c.plans.every(p=>p.parts.every(i=>i<c.parts.length))&&
 new Set(c.plans.map(p=>p.id)).size===c.plans.length&&new Set(c.standards.map(p=>p.name)).size===c.standards.length);
export type DeskCatalog=z.infer<typeof deskCatalog>;
export type DeskCatalogResponse={version:number;catalog:DeskCatalog;manage:boolean};
export type DeskPart=DeskCatalog['parts'][number];
export const baseItem=(p:DeskPart)=>['基础','待核','拼料'].includes(p.group);
export function certainUnit(unit:string){return !unit||/[、，,／/待核待定—]/.test(unit)?'':unit;}
