import {z} from 'zod';
import {all,newId,now,type Entity,type Member,type State} from './domain';
import {AppError,audit,commit,json} from './store';
import {arModuleAccess} from './ar-module-access';
import {arOptionFields,arFieldOptionValues,arCanonicalOption} from './ar-field-options';
import {sha} from './workbooks';
const hash=z.string().regex(/^[a-f0-9]{64}$/),text=(max:number)=>z.string().max(max);
export const arFieldCatalogSchema=z.object({format:z.literal('doon-ar-field-catalog-v1'),sources:z.array(z.object({filename:text(240),hash,sheets:z.array(text(100)).max(64)}).strict()).min(1).max(20),headers:z.array(z.object({hash,sheet:text(100),column:text(4),header:text(2000),group:text(2000),field:z.enum(arOptionFields).nullable(),role:z.enum(['choice','variable','reference','unmapped']),format:text(300)}).strict()).max(2000),candidates:z.array(z.object({field:z.enum(arOptionFields),value:text(1000),aliases:z.array(text(1000)).max(50),count:z.number().int().positive(),dictionary:z.boolean(),sourceRefs:z.array(z.object({hash,sheet:text(100),column:text(4),rows:z.array(z.number().int().positive()).max(10000)}).strict()).max(100),customerId:text(160).optional(),teamId:text(160).optional()}).strict()).max(10000)}).strict();
function parse<T extends z.ZodTypeAny>(schema:T,v:unknown):z.output<T>{const r=schema.safeParse(v);if(!r.success)throw new AppError(r.error.issues.slice(0,4).map(i=>i.path.join('.')+'：'+i.message).join('；'));return r.data;}
export function validateArFieldCatalog(value:unknown){const data=parse(arFieldCatalogSchema,value),hashes=new Set(data.sources.map(s=>s.hash));for(const c of data.candidates){if(arCanonicalOption(c.field,c.value)!==c.value)throw new AppError('候选值尚未规范化或含无效值。');if(c.sourceRefs.some(r=>!hashes.has(r.hash)))throw new AppError('候选来源不属于本批原件。');}if(data.headers.some(h=>!hashes.has(h.hash)))throw new AppError('字段来源不属于本批原件。');return data;}
export async function arFieldCatalogGet(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['ar-field-options','ar-field-catalog-data'].includes(action))return null;const scope=arModuleAccess(s,m);if(!scope.allowed)throw new AppError('请联系管理员开通',403);
 if(action==='ar-field-catalog-data'){if(!scope.admin)throw new AppError('原表字段清单仅财务管理员可查看。',403);return json({catalogs:all(s,'ar_field_catalog').filter(c=>c.status==='active').map(c=>({id:c.id,sources:c.sources,headers:c.headers,candidateCount:c.candidates.length}))});}
 const p=new URL(req.url).searchParams,field=parse(z.enum(arOptionFields),p.get('field')),query=parse(text(300),p.get('q')||''),customerId=parse(text(160),p.get('customerId')||'');
 const options=arFieldOptionValues(s,m,field,query,customerId);return json({field,options:options.map(c=>({value:c.value,label:[c.value,...c.aliases.filter(a=>a!==c.value)].join(' · '),count:c.count})),total:options.length,allowCustom:true});
}
export async function arFieldCatalogPost(action:string,req:Request,s:State,m:Member):Promise<Response|null>{
 if(!['ar-field-catalog-preview','ar-field-catalog-import'].includes(action))return null;const access=arModuleAccess(s,m);if(!access.admin||access.readOnly)throw new AppError('仅有维护权限的应收管理员可维护原表候选。',403);
 const input=parse(z.object({catalog:arFieldCatalogSchema,previewHash:hash.optional(),token:z.string().uuid().optional()}).strict(),await req.json()),catalog=validateArFieldCatalog(input.catalog),previewHash=await sha(JSON.stringify(catalog));
 if(action==='ar-field-catalog-preview')return json({previewHash,sourceCount:catalog.sources.length,headerCount:catalog.headers.length,candidateCount:catalog.candidates.length,monetaryOptions:0});
 if(input.previewHash!==previewHash||!input.token)throw new AppError('候选清单预览已变化，请重新预览。',409);
 const existing=all(s,'ar_field_catalog').find(c=>c.catalogHash===previewHash);if(existing)return json({ok:true,idempotent:true,id:existing.id});
 const catalogRow:Entity={...catalog,id:'ar_field_catalog_'+previewHash,kind:'ar_field_catalog',status:'active',catalogHash:previewHash,createdAt:now(),createdById:m.id,sourceVerification:'prepared-reference'};
 // Only option metadata is added; no customer/order/money or authorization records are rewritten.
 await commit(s.revision,[catalogRow,audit(m,catalogRow,null,action,'原表字段及选项维护'),{id:newId('ar_field_catalog_import'),kind:'ar_field_catalog_import',catalogId:catalogRow.id,actorId:m.id,createdAt:now()}]);return json({ok:true,id:catalogRow.id});
}
