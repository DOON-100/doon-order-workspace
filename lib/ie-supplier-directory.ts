import {all,clean,type Member,type State} from './domain';
import {businessTeamHeader,requireBusinessTeamScope} from './business-team-scope';
import {canFillIeQuote} from './ie-quote-access';
import {managesSuppliers} from './suppliers';
import {AppError,json} from './store';
import type {SupplierIdentity} from './ie-source-rfq-suppliers';

export type IeDirectorySupplier={
 id:string;version:number;vendor:string;vendorCode:string;alias:string;category:string;
 tax:0|13|null;active:boolean;linked:boolean;contact?:string;phone?:string;notes?:string;
};
export type IeDirectory={canManage:boolean;items:IeDirectorySupplier[]};

export function supplierIdentities(s:State):SupplierIdentity[]{
 return all(s,'supplier').map(row=>({code:clean(row.kingdeeImportCode)||clean(row.quoteCode),
  name:clean(row.name),alias:clean(row.quoteAlias),active:row.active===true}));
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
 const response=json({canManage,items});
 response.headers.set('Cache-Control','private, no-store');
 response.headers.set('Vary',businessTeamHeader);
 return response;
}
