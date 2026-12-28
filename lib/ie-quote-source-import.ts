import {z} from 'zod';
import {all,clean,type Entity,type Member,type State} from './domain';
import {canConfigureIeQuotes,canFillIeQuote,ieQuotePolicy} from './ie-quote-access';
import type {IeQuoteSource} from './ie-quote-source';
import {readableSource,visibleCustomers} from './ie-quote-source-api';
import {ieSourceSchema} from './ie-quote-source-trial';
import {sha256Json} from './sha256';
import {AppError,audit,commit,database,json} from './store';
import {importLegacyWorkbook} from './ie-legacy-import-api';

const rule='ie-quote-source-import-v1';
const bodySchema=z.object({
 sources:z.array(z.unknown()).min(1).max(100),previewKey:z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();
const incoming=ieSourceSchema.extend({id:ieSourceSchema.shape.id.optional(),version:z.literal(1)}).strict();

// 旧记录读取允许忽略扩展字段。新导入连嵌套对象也只接受规范化业务字段。
function knownFields(raw:unknown,parsed:unknown):boolean{
 if(!raw||typeof raw!=='object')return true;
 if(!parsed||typeof parsed!=='object')return false;
 return Object.entries(raw).every(([key,value])=>Object.hasOwn(parsed,key)&&knownFields(value,(parsed as Record<string,unknown>)[key]));
}

function normalize(raw:unknown):IeQuoteSource{
 const parsed=incoming.safeParse(raw);
 if(!parsed.success||!knownFields(raw,parsed.data))throw new AppError('仅接受规范化的初始报价来源，不可附带其他字段。');
 const value=parsed.data,sha256=value.sha256.toLowerCase();
 const id='ie_source_'+sha256+'_'+value.sheetIndex;
 if(value.id!==undefined&&value.id!==id)throw new AppError('来源编号必须与原件摘要和工作表序号一致。');
 if([value.filename,value.sourceFilename].some(v=>v==='.'||v==='..'||v.includes(':')))
  throw new AppError('原件名称只允许填写文件名。');
 return {...value,id,sha256};
}

export async function importIeQuoteSources(req:Request,s:State,m:Member,previewOnly=false){
 if(!canConfigureIeQuotes(m)||!canFillIeQuote(s,m))throw new AppError('仅有工程报价配置及填报权限的管理员可接收历史报价。',403);
 if(/^multipart\/form-data(?:\s*;|$)/i.test(req.headers.get('content-type')??''))return importLegacyWorkbook(req,s,m,previewOnly);
 if(previewOnly)throw new AppError('旧报价预览只接受上传的 XLSX 文件。');
 const customers=visibleCustomers(req,s,m);
 const body=bodySchema.safeParse(await req.json().catch(()=>null));
 if(!body.success)throw new AppError('请提供 1 至 100 条规范化报价来源，写入前请先预检。');
 const {sources,previewKey:provided}=body.data;
 const records=sources.map(normalize);
 const counts=new Map<string,number>(),names=new Map<string,number>();
 for(const row of records)counts.set(row.id,(counts.get(row.id)??0)+1);
 for(const account of all(s,'customer_account')){
  if(account.active!==true)continue;
  const name=clean(account.customer).toUpperCase();
  names.set(name,(names.get(name)??0)+1);
 }
 // commit 支持更新，先在全局主键空间拦截不同记录类型的同号记录。并发写入由工作区版本校验拦截。
 const ids=[...counts.keys()];
 const occupied=await database().prepare('SELECT id FROM records WHERE id IN ('+ids.map(()=>'?').join(',')+')')
  .bind(...ids).all<{id:string}>();
 const present=new Set(occupied.results.map((row:{id:string})=>row.id));
 const prior=new Map(all(s,'ie_quote_source').map(row=>[row.id,row]));
 const ready:IeQuoteSource[]=[],bindings:(string|null)[]=[];
 let existing=0,unmatched=0,conflicts=0;
 for(const record of records){
  const source=names.get(clean(record.customerName).toUpperCase())===1?readableSource(record,customers):null;
  bindings.push(source?.customerAccountId??null);
  if(counts.get(record.id)!==1){conflicts++;continue;}
  if(!source){unmatched++;continue;}
  if(!present.has(record.id)){ready.push(source);continue;}
  const current=readableSource(prior.get(record.id),customers);
  if(current&&JSON.stringify(current)===JSON.stringify(source))existing++;
  else conflicts++;
 }

 const preview=provided===undefined;
 const previewKey=await sha256Json([rule,m.id,m.userId,customers.teamId,ieQuotePolicy(s)?.version,sources,bindings,conflicts]);
 if(!preview){
  if(provided!==previewKey)throw new AppError('来源、客户关联或授权范围已变化，请重新预检。',409);
  if(conflicts)throw new AppError('存在重复来源或同号内容冲突，本批未写入。',409);
  if(ready.length){
   const changes:Entity[]=[];
   for(const source of ready)changes.push(source,audit(m,source,null,'接收历史报价来源','报价工作台',{version:source.version,rule}));
   await commit(s.revision,changes);
  }
 }
 return json({ok:true,preview,previewKey,total:records.length,ready:ready.length,existing,unmatched,conflicts,inserted:preview?0:ready.length});
}
