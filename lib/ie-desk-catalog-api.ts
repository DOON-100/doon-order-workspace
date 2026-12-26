import {all,newId,now,type State,type Member} from './domain';
import {visibleCustomers} from './ie-quote-source-api';
import {canConfigureIeQuotes} from './ie-quote-access';
import {checkedStandard,deskCatalog,type DeskCatalogResponse} from './ie-desk-catalog';
import {bomKey} from './ie-production-bom';
import {audit,AppError,commit,json} from './store';
import {sha256Json} from './sha256';

function current(s:State,m:Member):DeskCatalogResponse{
 const row=all(s,'ie_desk_catalog')[0];
 const catalog=row?deskCatalog.parse(row.catalog):{parts:[],plans:[],standards:[],edition:'',sha256:''};
 return {version:row?.version??0,catalog,manage:canConfigureIeQuotes(m)};
}
export async function readPlans(req:Request,s:State,m:Member){
 visibleCustomers(req,s,m);
 return json(current(s,m));
}
export async function savePlans(req:Request,s:State,m:Member){
 visibleCustomers(req,s,m);
 const previous=current(s,m);
 if(!previous.manage)throw new AppError('仅管理员可维护通用用料总表。',403);
 const body=await req.json().catch(()=>null) as {catalog?:unknown;standards?:unknown;version:number}|null;
 const partsOnly=body?.standards!==undefined;
 if(partsOnly&&body?.catalog!==undefined)throw new AppError('请分别提交配件清单和商品用料方案。');
 const parsed=deskCatalog.safeParse(partsOnly?{...previous.catalog,standards:body?.standards}:body?.catalog);
 if(!parsed.success||!parsed.data.plans.length&&previous.catalog.plans.length)throw new AppError('请检查商品清单、用料及方案引用，不能清空已有方案。');
 const prior=new Map(previous.catalog.standards.map(r=>[bomKey(r.name),r]));
 const byCode=new Map(previous.catalog.standards.filter(r=>r.code).map(r=>[bomKey(r.code!),r]));
 const names=new Set<string>(),codes=new Set<string>();
 try{
  parsed.data.standards=parsed.data.standards.map(row=>{
   const old=prior.get(bomKey(row.name));
   if(!partsOnly&&old?.code&&row.code===undefined)row.code=old.code;
   // 老客户端未提交此列时沿用相同配件的价格。显式 null 才清空。
   const reference=old??(row.code?byCode.get(bomKey(row.code)):undefined);
   if(row.fixedPrice===undefined&&reference?.fixedPrice!==undefined&&reference.unit===row.unit)
    row.fixedPrice=reference.fixedPrice;
   // 旧清单中尚待补齐简称或单位的原行，允许只改已校验的固定价格。
   const unchanged=old&&JSON.stringify({...row,fixedPrice:old.fixedPrice})===JSON.stringify(old);
   const item=unchanged?row:checkedStandard(row);
   const key=bomKey(item.name),code=bomKey(item.code??'');
   if(names.has(key)||code&&codes.has(code))throw Error('物料名称或物料编码重复。');
   names.add(key);if(code)codes.add(code);
   return item;
  });
 }catch(cause){throw new AppError(cause instanceof Error?cause.message:'请核对配件清单。');}
 const hash=await sha256Json(parsed.data);
 if(previous.version&&hash===await sha256Json(previous.catalog))return json(previous);
 if(previous.version!==body?.version)throw new AppError('用料总表已更新，请重新读取。',409);
 const next={kind:'ie_desk_catalog',id:'ie_desk_catalog_main',catalog:parsed.data,hash,version:previous.version+1,updatedAt:now(),updatedById:m.id};
 await commit(s.revision,[next,{...next,id:newId('ie_desk_catalog_revision'),kind:'ie_desk_catalog_revision'},
  audit(m,next,{version:previous.version},partsOnly?'维护配件清单':'维护商品结构用料表','报价工作台',{version:next.version,hash})]);
 return json({version:next.version,catalog:next.catalog,manage:true});
}
