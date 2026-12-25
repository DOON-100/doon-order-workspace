import {all,newId,now,type State,type Member} from './domain';
import {visibleCustomers} from './ie-quote-source-api';
import {canConfigureIeQuotes} from './ie-quote-access';
import {deskCatalog,type DeskCatalogResponse} from './ie-desk-catalog';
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
 const body=await req.json().catch(()=>null) as {catalog:unknown;version:number}|null;
 const parsed=deskCatalog.safeParse(body?.catalog);
 if(!parsed.success||!parsed.data.plans.length)throw new AppError('请检查商品清单、用料及方案引用。');
 const hash=await sha256Json(parsed.data);
 if(previous.version&&hash===await sha256Json(previous.catalog))return json(previous);
 if(previous.version!==body?.version)throw new AppError('用料总表已更新，请重新读取。',409);
 const next={kind:'ie_desk_catalog',id:'ie_desk_catalog_main',catalog:parsed.data,hash,version:previous.version+1,updatedAt:now(),updatedById:m.id};
 await commit(s.revision,[next,{...next,id:newId('ie_desk_catalog_revision'),kind:'ie_desk_catalog_revision'},
  audit(m,next,{version:previous.version},'维护商品结构用料表','报价工作台',{version:next.version,hash})]);
 return json({version:next.version,catalog:next.catalog,manage:true});
}
