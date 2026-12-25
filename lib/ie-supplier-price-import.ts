import {z} from 'zod';
import {all,clean,newId,now,type Entity,type Member,type State} from './domain';
import {ieCatalogFields,publicIeCatalog} from './ie-price-catalog';
import {canConfigureIeQuotes,canFillIeQuote,ieQuotePolicy} from './ie-quote-access';
import {visibleCustomers} from './ie-quote-source-api';
import type {IeCatalog} from './ie-quotes';
import {sha256Json} from './sha256';
import {AppError,audit,commit,database,json} from './store';

const rule='ie-supplier-price-import-v1';
const required=(length:number)=>z.string().trim().min(1).max(length);
const incoming=ieCatalogFields.omit({id:true,version:true,customerAccountId:true,evidenceId:true}).extend({
 externalId:required(240),customerCode:required(500),customerName:required(500),
 category:z.literal('material'),materialCode:required(240),supplier:required(240),unit:required(40),
 name:z.string().trim().max(240),currency:ieCatalogFields.shape.currency.unwrap(),
 taxRate:ieCatalogFields.shape.taxRate.unwrap(),taxBasis:ieCatalogFields.shape.taxBasis.unwrap()
}).strict().refine(row=>!row.expiresAt||row.expiresAt>=row.effectiveDate)
 .refine(row=>row.currency==='CNY'?(row.exchangeRateCnyPerUnit??1)===1:!!row.exchangeRateCnyPerUnit);
const bodySchema=z.object({
 offers:z.array(incoming).min(1).max(100),previewKey:z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();

export async function importSupplierPrices(req:Request,s:State,m:Member){
 if(!canConfigureIeQuotes(m)||!canFillIeQuote(s,m))throw new AppError('仅有工程报价配置及填报权限的管理员可接收供应商报价。',403);
 const {teamId,byCode}=visibleCustomers(req,s,m);
 const parsed=bodySchema.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)throw new AppError('请提供 1 至 100 条规范化材料报价，核对编码、客户、单位、日期、币种和税价口径。');
 const {offers,previewKey:provided}=parsed.data;
 const names=new Map<string,number>();
 for(const account of all(s,'customer_account')){
  if(account.active!==true)continue;
  const name=clean(account.customer).toUpperCase();
  names.set(name,(names.get(name)??0)+1);
 }
 // 主键只跟随原记录编号，客户改绑、金额变更或规则升级时均不得另存一份。
 const ids=await Promise.all(offers.map(async row=>'ie_quote_catalog_v21_'+await sha256Json(row.externalId)));
 const counts=new Map<string,number>();
 for(const id of ids)counts.set(id,(counts.get(id)??0)+1);
 const occupied=await database().prepare('SELECT id FROM records WHERE id IN ('+ids.map(()=>'?').join(',')+')')
  .bind(...ids).all<{id:string}>();
 const present=new Set(occupied.results.map((row:{id:string})=>row.id));
 const prior=new Map((all(s,'ie_quote_catalog') as IeCatalog[]).map(row=>[row.id,row]));
 const ready:IeCatalog[]=[],bindings:(string|null)[]=[];
 let existing=0,unmatched=0,conflicts=0;
 const updatedAt=now();
 for(const [index,{externalId,customerCode,customerName,...fields}] of offers.entries()){
  const id=ids[index],name=clean(customerName).toUpperCase();
  const account=byCode.get(clean(customerCode).toUpperCase());
  const customerAccountId=account&&names.get(name)===1&&clean(account.customer).toUpperCase()===name?account.id:null;
  bindings.push(customerAccountId);
  if(counts.get(id)!==1){conflicts++;continue;}
  if(!customerAccountId){unmatched++;continue;}
  const row:IeCatalog={...fields,id,kind:'ie_quote_catalog',version:1,customerAccountId,
   name:fields.name||fields.materialCode,hold:!fields.name||!!fields.hold,updatedAt,updatedBy:m.name};
  if(!present.has(id)){ready.push(row);continue;}
  const current=prior.get(id);
  if(current&&JSON.stringify(publicIeCatalog(current))===JSON.stringify(publicIeCatalog(row)))existing++;
  else conflicts++;
 }

 const preview=provided===undefined;
 const previewKey=await sha256Json([rule,m.id,m.userId,teamId,ieQuotePolicy(s)?.version,offers,bindings,conflicts]);
 if(!preview){
  if(provided!==previewKey)throw new AppError('报价、客户关联或授权范围已变化，请重新预检。',409);
  if(conflicts)throw new AppError('存在重复来源或同号内容冲突，本批未写入。',409);
  if(ready.length){
   const changes:Entity[]=[];
   for(const row of ready){
    const revision={id:newId('ie_quote_catalog_revision'),kind:'ie_quote_catalog_revision',catalogId:row.id,
     version:row.version,snapshot:structuredClone(row)};
    changes.push(row,revision,audit(m,row,null,'接收供应商材料报价','报价工作台',{version:row.version,revisionId:revision.id,rule}));
   }
   await commit(s.revision,changes);
  }
 }
 return json({ok:true,preview,previewKey,total:offers.length,ready:ready.length,existing,unmatched,conflicts,inserted:preview?0:ready.length});
}
