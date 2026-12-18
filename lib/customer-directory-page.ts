import {customerDirectorySourceCode} from './customer-directory-fields';
import type {CustomerProfileData} from './customer-workflow';
import type {CustomerAccount} from './domain';
import type {ExcelFilters} from './excel-filters';

export const customerDirectoryPageSize=30;
export type MasterRights={
 create:boolean;
 master:boolean;
 directory:boolean;
 responsibility:boolean;
 quoteMembers:boolean;
 activation:boolean;
};
export type MasterFeed=MasterRights&{policyVersion:string;customers:(MasterRights&{id:string})[]};
export type CustomerDirectoryQuery={
 search?:string;
 manager?:string;
 group?:string;
 level?:string;
 page?:number;
 id?:string;
 exactName?:string;
 options?:number;
 filters?:ExcelFilters;
 sort?:{column:number;dir:'asc'|'desc'};
 revision?:number;
};
export type CustomerDirectoryContact={label:string;fields?:Partial<CustomerProfileData>;exportLabel?:string};
export type CustomerDirectoryPage={
 revision:number;
 memberId:string;
 customerAccounts:CustomerAccount[];
 page:number;
 total:number;
 filtered:number;
 managers:string[];
 contacts:Record<string,CustomerDirectoryContact>;
 master?:MasterFeed;
 paymentTermLabels?:Record<string,string>;
};

export const bucket=(a:CustomerAccount)=>a.directory?.bucket||'待核查';
export const grade=(a:CustomerAccount)=>a.directory?.grade||'待核查';
export const sourceCode=(a:CustomerAccount)=>customerDirectorySourceCode(a.notes);
export const owner=(a:CustomerAccount)=>a.salesName||'待分配';
export const isPending=(a:CustomerAccount)=>!!a.notes?.includes('待核查');
export const isPriorityCustomer=(a:CustomerAccount)=>a.directory?.focus===true||['AAA','AA'].includes(grade(a));

export const groups=[
 {id:'all',label:'全部客户',test:()=>true},
 {id:'potential',label:'潜力／在谈',test:(a:CustomerAccount)=>bucket(a)==='潜力／在谈'},
 {id:'existing',label:'现有客户',test:(a:CustomerAccount)=>bucket(a)==='现有合作'},
 {id:'owner-pending',label:'现有客户归属待核实',test:(a:CustomerAccount)=>bucket(a)==='现有合作'&&!a.salesName?.trim()},
 {id:'pool',label:'搁置与公海',test:(a:CustomerAccount)=>bucket(a)==='搁置与公海'},
 {id:'focus',label:'重点客户',test:isPriorityCustomer},
 {id:'pending',label:'待核查',test:isPending},
];

export const defaultFilters={search:'',group:'all',level:'',manager:''};
export type CustomerDirectoryFilters=typeof defaultFilters;

export function matchesCustomerFilters(a:CustomerAccount,filters:CustomerDirectoryFilters){
 const group=groups.find(item=>item.id===filters.group);
 if(!group?.test(a)||filters.level&&grade(a)!==filters.level||filters.manager&&owner(a)!==filters.manager)return false;
 const term=filters.search.trim().toLocaleLowerCase();
 return !term||[a.customer,a.customerCode,a.salesName,a.serviceName,a.pmcName,a.notes,a.directory?.country].join(' ').toLocaleLowerCase().includes(term);
}
