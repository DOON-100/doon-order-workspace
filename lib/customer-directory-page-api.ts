import {z} from 'zod';
import {arModuleAccess} from './ar-module-access';
import {filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {customerDirectoryGrades} from './customer-directory';
import {
 bucket,customerDirectoryPageSize,defaultFilters,grade,groups,isPending,matchesCustomerFilters,owner,sourceCode,
 type CustomerDirectoryContact,type CustomerDirectoryPage,type CustomerDirectoryQuery,
} from './customer-directory-page';
import {customerMasterFeed} from './customer-master-policy';
import {customerContactFields,type CustomerWorkflowProfile} from './customer-workflow';
import {all,clean,type CustomerAccount,type Member,type State} from './domain';
import {compileExcelFilters,excelConditionError,normalizeExcelValue,type ExcelFilters} from './excel-filters';
import {paymentTermKind,paymentTermsCapabilities,type PaymentTerm} from './payment-terms';
import {assignedServiceCustomer,type ServiceRecord} from './service-workspace';
import {AppError} from './store';

const column=z.number().int().min(0).max(12);
const sortSchema=z.object({column,dir:z.enum(['asc','desc'])}).strict();
const operand=z.string();
const condition=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('text'),operator:z.enum(['contains','notContains','equals','notEquals','startsWith','endsWith']),value:operand}),
 z.object({kind:z.literal('number'),operator:z.enum(['equals','notEquals','gt','gte','lt','lte','between']),value:operand,to:operand.optional()}),
 z.object({kind:z.literal('date'),operator:z.enum(['equals','before','after','between']),value:operand,to:operand.optional()}),
 z.object({kind:z.literal('blank'),operator:z.enum(['empty','notEmpty'])}),
]).refine(value=>!excelConditionError(value));
const filtersSchema=z.record(z.string().regex(/^(?:[0-9]|1[0-2])$/),z.union([z.array(operand),condition]));
const wholeNumber=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const querySchema=z.object({
 search:z.string().optional(),
 manager:z.string().optional(),
 group:z.string().refine(value=>groups.some(g=>g.id===value)).optional(),
 level:z.union([z.literal(''),z.enum(customerDirectoryGrades)]).optional(),
 page:wholeNumber.optional(),
 id:z.string().trim().min(1).max(160).optional(),
 exactName:z.string().transform(value=>clean(value).toLowerCase()).pipe(z.string().min(1)).optional(),
 options:column.optional(),
 filters:filtersSchema.optional(),
 sort:sortSchema.optional(),
 revision:wholeNumber.optional(),
}).strict().refine(query=>!query.id||!query.exactName);
const collator=new Intl.Collator('zh-CN',{numeric:true});

// 只在读取联系方式时建立一次索引，未授权的客户不提供任何联系字段。
function contactLookup(s:State,m:Member,team:string,exporting:boolean){
 const profiles=new Map<string,CustomerWorkflowProfile>();
 for(const profile of all(s,'customer_workflow_profile') as CustomerWorkflowProfile[]){
  if(!profiles.has(profile.customerId))profiles.set(profile.customerId,profile);
 }
 const legacy=new Map<string,ServiceRecord[]>();
 const legacyProfiles=(all(s,'service_record') as ServiceRecord[]).filter(row=>row.type==='customer_profile');
 for(const row of filterBusinessTeamRows(s,legacyProfiles,team)){
  const records=legacy.get(row.customerId);
  if(records)records.push(row);else legacy.set(row.customerId,[row]);
 }
 return (account:CustomerAccount):CustomerDirectoryContact=>{
  if(!assignedServiceCustomer(s,m,account))return {label:'需客户资料权限',...(exporting?{exportLabel:'需客户资料权限'}:{})};
  const profile=profiles.get(account.id)?.fields||{},records=legacy.get(account.id)||[];
  const fields=Object.fromEntries(customerContactFields.flatMap(({key})=>{
   let value:unknown=profile[key];
   if(records.length===1&&!Object.hasOwn(profile,key)&&['contactPerson','email','phone'].includes(key)){
    value=records[0].details?.[key];
   }
   return typeof value==='string'&&value?[[key,value]]:[];
  }));
  const label=Object.values(fields).join(' · ');
  if(label&&!exporting)return {label,fields};
  const fallback=records.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
   .map(({details})=>[details?.contactPerson,details?.email,details?.phone].filter(Boolean).join(' · ')).filter(Boolean).join('；')||'待补充';
  return {label:label||fallback,...(label?{fields}:{}),...(exporting?{exportLabel:fallback}:{})};
 };
}

function paymentTermLookup(s:State,m:Member){
 if(!arModuleAccess(s,m).allowed)return ()=>'条件读取失败';
 const rights=paymentTermsCapabilities(s,m),labels=new Map<string,string>();
 for(const t of all(s,paymentTermKind) as PaymentTerm[]){
  if(t.status==='draft'&&t.createdById!==m.id&&!rights.authorize&&!rights.configure)continue;
  labels.set(t.id,t.name+' · V'+t.termVersion+(t.status==='active'?'':' · 已停用'));
 }
 return (id:string)=>labels.get(id)||'条件待核对';
}

function directoryValues(s:State,m:Member,team:string,exporting:boolean){
 let getContact:ReturnType<typeof contactLookup>|undefined;
 let getTerm:ReturnType<typeof paymentTermLookup>|undefined;
 const cached=new Map<string,CustomerDirectoryContact>();
 function contact(a:CustomerAccount){
  const found=cached.get(a.id);
  if(found)return found;
  getContact??=contactLookup(s,m,team,exporting);
  const result=getContact(a);
  cached.set(a.id,result);
  return result;
 }
 const known=(v?:string)=>v?.trim()?v:'待核查';
 function cell(a:CustomerAccount,col:number){
  const d=a.directory;
  switch(col){
   case 0:return a.customerCode||(sourceCode(a)?sourceCode(a)+' 来源编号 · 待核查':'待核查');
   case 1:return a.customer+' '+bucket(a)+(d?.focus?' · 重点关注':'')+(isPending(a)?' · 待核查':'');
   case 2:return known(d?.country);
   case 3:return grade(a)+' '+(d?.gradeStatus||'待确认');
   case 4:return known(d?.qualityGrade);
   case 5:return known(d?.productDifficulty);
   case 6:return contact(a).label;
   case 7:return owner(a);
   case 8:return a.serviceName||'待分配';
   case 9:return a.pmcName||'待分配';
   case 10:return d?.registeredOn||'待核查';
   case 11:return d?.handoffOn||'待核查';
   case 12:
    if(!d?.defaultPaymentTermId)return '待完善';
    getTerm??=paymentTermLookup(s,m);
    return getTerm(d.defaultPaymentTermId);
   default:throw new AppError('客户列表列号无效。');
  }
 }
 return {contact,value:(a:CustomerAccount,col:number)=>normalizeExcelValue(cell(a,col))};
}

export function customerDirectoryPage(req:Request,s:State,m:Member,body:unknown):CustomerDirectoryPage|{memberId:string;values:string[]}{
 if(!m.active||m.role==='supplier')throw new AppError('没有客户总表读取权限。',403);
 const parsed=querySchema.safeParse(body);
 if(!parsed.success)throw new AppError('客户列表查询条件无效。');
 const query:CustomerDirectoryQuery=parsed.data;
 const {id,exactName,options,revision,sort}=query;
 const team=requireBusinessTeamScope(req,s,m);
 if(revision!==undefined&&revision!==s.revision)throw new AppError('客户资料已更新，请刷新列表后重试。',409);
 const accounts=filterBusinessTeamRows(s,all(s,'customer_account') as CustomerAccount[],team);
 const top={...defaultFilters,...query};
 const lookup=!!(id||exactName);
 const base=id?accounts.filter(a=>a.id===id):exactName?accounts.filter(a=>clean(a.customer).toLowerCase()===exactName):accounts.filter(a=>matchesCustomerFilters(a,top));
 const {contact,value}=directoryValues(s,m,team,revision!==undefined);
 if(options!==undefined){
  return {memberId:m.id,values:[...new Set(base.map(a=>value(a,options)))].sort(collator.compare)};
 }
 const filters:ExcelFilters=lookup?{}:query.filters??{};
 const columns=Object.keys(filters).map(Number);
 const accepts=compileExcelFilters(filters);
 let matches=columns.length?base.filter(a=>{
  const values:string[]=[];
  for(const col of columns)values[col]=value(a,col);
  return accepts(values);
 }):base;
 if(!lookup&&sort){
  const sign=sort.dir==='asc'?1:-1;
  matches=matches.map(a=>({a,key:value(a,sort.column)})).sort((a,b)=>sign*collator.compare(a.key,b.key)).map(row=>row.a);
 }
 const total=base.length,filtered=matches.length;
 const page=Math.min(query.page??0,Math.max(0,Math.ceil(filtered/customerDirectoryPageSize)-1));
 const start=page*customerDirectoryPageSize,customerAccounts=matches.slice(start,start+customerDirectoryPageSize);
 return {revision:s.revision,memberId:m.id,customerAccounts,page,total,filtered,
  managers:[...new Set((lookup?base:accounts).map(owner))].sort(),
  contacts:Object.fromEntries(customerAccounts.map(a=>[a.id,contact(a)])),
  ...(revision===undefined?{master:customerMasterFeed(s,m,customerAccounts)}:{}),
  paymentTermLabels:Object.fromEntries(customerAccounts.map(a=>[a.id,value(a,12)])),
 };
}
