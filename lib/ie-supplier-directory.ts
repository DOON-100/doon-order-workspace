import {env} from 'cloudflare:workers';
import {all,clean,type Member,type State} from './domain';
import {businessTeamHeader,requireBusinessTeamScope} from './business-team-scope';
import {canFillIeQuote} from './ie-quote-access';
import {managesSuppliers} from './suppliers';
import {AppError,json} from './store';
import {rfqKey} from './ie-source-rfq';
import type {SupplierIdentity} from './ie-source-rfq-suppliers';

export type IeDirectorySupplier={
 id:string;version:number;vendor:string;vendorCode:string;alias:string;category:string;
 tax:0|13|null;active:boolean;linked:boolean;contact?:string;phone?:string;notes?:string;
};
export type IeDirectory={canManage:boolean;items:IeDirectorySupplier[];names?:string[]};

export function supplierIdentities(s:State):SupplierIdentity[]{
 return all(s,'supplier').map(row=>({code:clean(row.kingdeeImportCode)||clean(row.quoteCode),
  name:clean(row.name),alias:clean(row.quoteAlias),active:row.active===true}));
}

// 只读中台快照，历史名称按手填处理，不建立供应商关联。
function supplierNames(s:State,items:IeDirectorySupplier[]){
 const names=new Map<string,string>(),reserved=new Set<string>(),linked=new Set<string>();
 for(const item of items){
  const key=rfqKey(item.vendor);
  if(item.active&&key&&!names.has(key))names.set(key,item.vendor);
  reserved.add(key);
  if(item.alias)reserved.add(rfqKey(item.alias));
  if(item.vendorCode&&(item.linked||!item.active))linked.add(rfqKey(item.vendorCode));
 }
 const {DOON_KINGDEE_CLIENT_ID:clientId,DOON_KINGDEE_INSTANCE_ID:instanceId,DOON_KINGDEE_ACCOUNT_ID:accountId}=env as unknown as Record<string,unknown>;
 if(![clientId,instanceId,accountId].every(id=>typeof id==='string'&&id.trim()))return [...names.values()];
 const conflicts=new Set(all(s,'kingdee_supplier_catalog_issue')
  .filter(row=>row.accountId===accountId).flatMap(row=>[rfqKey(clean(row.code)),rfqKey(clean(row.previousCode))]).filter(Boolean));
 for(const row of all(s,'kingdee_supplier_catalog')){
  if(row.accountId!==accountId||row.instanceId!==instanceId||row.clientId!==clientId)continue;
  if(typeof row.name!=='string'||row.active===false||row.disabled===true)continue;
  const name=clean(row.name),key=rfqKey(name),code=rfqKey(clean(row.code));
  if(!key||name.length>200||/[\u0000-\u001f\u007f]/.test(name))continue;
  if(!reserved.has(key)&&!names.has(key)&&!linked.has(code)&&!conflicts.has(code))names.set(key,name);
 }
 return [...names.values()];
}

export async function ieSupplierDirectory(req:Request,s:State,m:Member):Promise<Response>{
 if(!canFillIeQuote(s,m))throw new AppError('当前账号没有工程核价权限。',403);
 requireBusinessTeamScope(req,s,m);
 const canManage=managesSuppliers(m);
 const items:IeDirectorySupplier[]=all(s,'supplier').map(row=>({
  id:row.id,version:row.version,vendor:clean(row.name),vendorCode:clean(row.kingdeeImportCode)||clean(row.quoteCode),
  alias:clean(row.quoteAlias),category:clean(row.quoteCategory),linked:!!clean(row.kingdeeImportCode),
  active:row.active===true,tax:row.quoteTax===0||row.quoteTax===13?row.quoteTax:null,
  ...(canManage?{contact:clean(row.contact),phone:clean(row.phone),notes:clean(row.notes)}:{})
 }));
 const response=json({canManage,items,names:supplierNames(s,items)});
 response.headers.set('Cache-Control','private, no-store');
 response.headers.set('Vary',businessTeamHeader);
 return response;
}
