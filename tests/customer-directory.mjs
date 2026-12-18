import {build} from 'esbuild';
import {DatabaseSync} from 'node:sqlite';
import {AsyncLocalStorage} from 'node:async_hooks';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const output=path.resolve('test-output','customer-directory-'+process.pid);
await fs.mkdir(output,{recursive:true});
const db=new DatabaseSync(':memory:');
for(const name of (await fs.readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort())db.exec(await fs.readFile(path.join('drizzle',name),'utf8'));
class Statement{
 constructor(sql,args=[]){this.sql=sql;this.args=args;}
 bind(...args){return new Statement(this.sql,args);}
 async first(){return db.prepare(this.sql).get(...this.args)||null;}
 async all(){return {results:db.prepare(this.sql).all(...this.args)};}
 async run(){return db.prepare(this.sql).run(...this.args);}
}
const identity=new AsyncLocalStorage();
globalThis.__directoryIdentity=identity;
globalThis.__directoryEnv={DB:{prepare:sql=>new Statement(sql),batch:async statements=>{
 db.exec('BEGIN');try{const result=statements.map(statement=>db.prepare(statement.sql).run(...statement.args));db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}
}},BUCKET:{put:async()=>{throw new Error('Directory save must not write attachments');},get:async()=>{throw new Error('Directory save must not read attachments');}}};
const outfile=path.join(output,'api.mjs');
await build({entryPoints:['app/api/workspace/[action]/route.ts'],outfile,bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':process.cwd()},plugins:[{name:'directory-test-bindings',setup(builder){
 builder.onResolve({filter:/^cloudflare:workers$/},()=>({path:'cloudflare',namespace:'directory-test'}));
 builder.onResolve({filter:/chatgpt-auth$/},()=>({path:'auth',namespace:'directory-test'}));
 builder.onLoad({filter:/.*/,namespace:'directory-test'},args=>({contents:args.path==='auth'?'export async function getChatGPTUser(){return globalThis.__directoryIdentity.getStore()||null}':'export const env=globalThis.__directoryEnv;'}));
}}]});
const api=await import(pathToFileURL(outfile).href);
const user=role=>({userId:'directory_'+role,email:'directory_'+role+'@test.invalid',displayName:'合成'+role,fullName:'合成'+role});
const admin=user('admin');
async function call(action,body,actor=admin,headers={}){
 const method=body===undefined?'GET':'POST';
 return identity.run(actor,()=>api[method](new Request('https://directory.test/api/workspace/'+action,{method,headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)}),{params:Promise.resolve({action:action.split('?')[0]})}));
}
async function ok(action,body,actor=admin){const response=await call(action,body,actor),result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;}
const raw=()=>db.prepare('SELECT id,kind,data FROM records ORDER BY id').all();
const current=id=>JSON.parse(db.prepare('SELECT data FROM records WHERE id=?').get(id).data);
const revision=()=>db.prepare("SELECT revision FROM workspace_revision WHERE id='main'").get().revision;
const insert=record=>db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)').run(record.id,record.kind,JSON.stringify(record));
const checks=[];
function pass(name){checks.push(name);console.log('PASS '+name);}
function preserveOthers(before,exceptId){const after=new Map(raw().map(row=>[row.id,row]));for(const row of before)if(row.id!==exceptId)assert.deepEqual(after.get(row.id),row,'Unrelated record must remain byte-identical: '+row.id);}
async function denied(body,actor,status){const before=raw(),beforeRevision=revision(),response=await call('customer-save',body,actor);assert.equal(response.status,status,await response.text());assert.deepEqual(raw(),before);assert.equal(revision(),beforeRevision);}
const input=(record,extra={})=>({id:record.id,expectedVersion:record.version,customer:record.customer,customerCode:record.customerCode,salesName:record.salesName,serviceName:record.serviceName,pmcName:record.pmcName,notes:record.notes,active:record.active,...extra});

await ok('enroll',{});
for(const role of ['pmc','sales','clerk','finance','viewer','programmer','production']){await ok('member',{name:user(role).displayName,email:user(role).email,role,customers:[],active:true});await ok('enroll',{},user(role));}
const members=raw().filter(row=>row.kind==='member').map(row=>JSON.parse(row.data));
const sales=members.find(member=>member.role==='sales');
const stamp='2026-10-01T00:00:00.000Z';
const base={kind:'customer_account',customerCode:'',salesName:sales.name,serviceName:'',pmcName:'',salesMemberIds:[sales.id],serviceMemberIds:[],quoteMemberIds:[],active:true,notes:'合成原始备注，不可丢失',version:1,createdAt:stamp,updatedAt:stamp,updatedBy:'合成原始作者'};
insert({...base,id:'directory_existing',customer:'目录合成客户甲',directory:{country:'原国家',grade:'AA',qualityGrade:'原品质要求',productDifficulty:'原难度',bucket:'现有合作',focus:false,registeredOn:'2024-02-29',handoffOn:''}});
insert({...base,id:'directory_legacy',customer:'目录合成旧客户乙'});
insert({...base,id:'directory_inactive',customer:'目录合成停用客户丙',active:false});
insert({id:'directory_opaque',kind:'directory_fixture',text:'原始合成资料\n换行与空格保留  ',nested:{unrelated:true}});
const original=raw(),originalRevision=revision();
const data=await ok('data');assert(!('directory' in data.customerAccounts.find(row=>row.id==='directory_legacy')));assert.deepEqual(raw(),original);assert.equal(revision(),originalRevision);
pass('读取不会补默认目录字段、迁移或修改任一旧记录');

let record=current('directory_existing'),before=raw();
const oldDirectory=structuredClone(record.directory);
let result=await ok('customer-save',input(record,{expectedVersion:undefined,notes:record.notes+'；旧客户端追加备注'}));
assert.deepEqual(result.item.directory,oldDirectory);assert.deepEqual(result.item.salesMemberIds,record.salesMemberIds);assert.deepEqual(result.item.quoteMemberIds,record.quoteMemberIds);preserveOthers(before,record.id);
pass('旧客户端省略directory时完整保留现有目录、责任名单及其他原始记录');

record=current(record.id);before=raw();
result=await ok('customer-save',input(record,{directory:{country:'新国家',focus:null}}),user('pmc'));
assert.deepEqual(result.item.directory,{...oldDirectory,country:'新国家',focus:null});
for(const field of ['customer','customerCode','salesName','serviceName','pmcName','salesMemberIds','serviceMemberIds','quoteMemberIds','notes','active','createdAt'])assert.deepEqual(result.item[field],record[field]);
preserveOthers(before,record.id);
pass('PMC可维护目录局部字段，遗漏字段原样保留，业务资料及责任权限不变');

record=current(record.id);
for(const directory of [{registeredOn:'2099-01-01'},{handoffOn:'2099-01-01'},{gradeStatus:'auto-verified'},{registeredOn:'2026-02-30'},{handoffOn:'2026/10/13'},{registeredOn:'2025-02-29'},{grade:'D'},{bucket:'陌生分组'},{focus:'true'},{country:'字'.repeat(161)},{qualityGrade:'字'.repeat(81)},{productDifficulty:'字'.repeat(81)},{contactEmail:'forbidden@test.invalid'},null])await denied(input(record,{directory}),admin,400);
pass('无效日期、枚举、类型、超长字段及目录未知键均拒绝，失败无任何写入');

for(const role of ['sales','clerk','finance','viewer','programmer','production'])await denied(input(record,{directory:{grade:'AAA'}}),user(role),403);
await denied(input(record,{directory:{grade:'AAA'}}),null,401);
pass('非管理员/PMC及匿名请求不能维护目录');

await denied(input(record,{directory:{country:'不能提交'},salesName:'尝试改负责人'}),user('pmc'),403);
await denied(input(record,{directory:{country:'不能提交'},salesMemberIds:[]}),user('pmc'),403);
await denied(input(current('directory_inactive'),{directory:{country:'不能提交'},active:true}),user('pmc'),403);
pass('目录维护未放开PMC修改责任人、责任名单或重新启用权限');

await denied(input(record,{expectedVersion:record.version-1,directory:{country:'过期值'}}),admin,409);
pass('目录编辑仍拒绝旧版本，冲突无部分写入');

await denied(input(record,{expectedVersion:undefined,directory:{country:'无版本值'}}),admin,409);
await denied(input(record,{expectedVersion:undefined,directory:{}}),user('pmc'),409);
await denied(input(current('directory_legacy'),{expectedVersion:undefined,directory:{grade:'待核查'}}),admin,409);
pass('所有既有客户显式维护directory必须带expectedVersion，空对象及首次补目录也不得绕过');

before=raw();record=current('directory_legacy');
result=await ok('customer-save',input(record,{notes:record.notes+'；仍无目录'}));
assert(!('directory' in result.item));preserveOthers(before,record.id);
pass('旧数据在普通保存后也不凭空增加目录默认值');

record=current('directory_existing');before=raw();
result=await ok('customer-save',input(record,{directory:{country:'',registeredOn:'',handoffOn:'2024-02-29',focus:true}}));
assert.equal(result.item.directory.country,'');assert.equal(result.item.directory.registeredOn,'');assert.equal(result.item.directory.handoffOn,'2024-02-29');assert.equal(result.item.directory.grade,'AA');preserveOthers(before,record.id);
pass('显式留空和有效闰日可保存，未提供字段仍保留');

before=raw();
result=await ok('customer-save',{createOnly:true,customer:'目录合成新增客户',directory:{country:'测试国家',grade:'待核查',bucket:'潜力／在谈',focus:null,registeredOn:'2026-10-13'}});
assert.equal(result.item.directory.grade,'待核查');for(const field of ['salesMemberIds','serviceMemberIds','quoteMemberIds'])assert.deepEqual(result.item[field]||[],[]);preserveOthers(before,result.item.id);
await denied({createOnly:true,customer:'目录合成新增客户',directory:{grade:'AAA'}},admin,409);
pass('新增目录遵循createOnly和原审计路径，不创建责任授权且不覆盖重名客户');

for(const member of members)assert.deepEqual(current(member.id),member);
assert.deepEqual(current('directory_opaque'),JSON.parse(original.find(row=>row.id==='directory_opaque').data));
await build({entryPoints:['lib/customer-directory.ts'],outfile:path.join(output,'directory-helper.mjs'),bundle:true,platform:'node',format:'esm',packages:'external'});
const {customerDirectorySourceCode}=await import(pathToFileURL(path.join(output,'directory-helper.mjs')).href);
assert.equal(customerDirectorySourceCode('合成备注 [20261231交接核查:SYN-A_10] 待核查'),'SYN-A_10');
assert.equal(customerDirectorySourceCode('[20000101交接核查:C000]'),'C000');
for(const value of ['SYN-A_10','[2026123交接核查:SYN-A_10]','[20261231交接核查:../secret]','[20261231交接核查:bad name]','[20261231交接核查:'+('A'.repeat(41))+']','[20261231交接核查:<script>]'])assert.equal(customerDirectorySourceCode(value),'');
pass('来源编号只读取通用八位日期显式备注标记，安全编码字符且长度受限，不含任何真实客户特例或名称推断');

const pageIds=Array.from({length:65},(_,i)=>'directory_page_'+String(i+1).padStart(3,'0'));
for(const [index,id] of pageIds.entries()){
 insert({...base,id,customer:'分页样本A'+index,customerCode:'PAGE-'+String(index+1).padStart(3,'0'),
  directory:{country:index===64?'末页地区':'测试地区',grade:index===64?'AAA':'B',bucket:'现有合作',defaultPaymentTermId:'directory_term'}});
}
const lastId=pageIds.at(-1),team='directory_team';
insert({id:team,kind:'customer_project_team',name:'分页验收组',active:true,customerIds:pageIds.slice(31),salesMemberIds:[sales.id]});
insert({id:'directory_term',kind:'payment_term',name:'合成付款条件',termVersion:2,status:'active'});
insert({id:'directory_profile',kind:'customer_workflow_profile',customerId:lastId,fields:{contactPerson:'末页联系人',bankPaymentInfo:'合成银行字段禁止返回'}});
insert({id:'directory_legacy_contact',kind:'service_record',type:'customer_profile',customerId:lastId,details:{phone:'合成电话'},updatedAt:stamp});
const otherTeam='directory_other_team';
insert({id:otherTeam,kind:'customer_project_team',name:'另一组',active:true,customerIds:[lastId],salesMemberIds:[sales.id]});
insert({id:'directory_other_contact',kind:'service_record',type:'customer_profile',customerId:lastId,teamId:otherTeam,details:{phone:'仅另一组可见'},updatedAt:stamp});
const clerk=members.find(member=>member.role==='clerk');
const privateId='directory_private';
insert({...base,id:privateId,customer:'分页独立权限客户',salesMemberIds:[],serviceMemberIds:[clerk.id],directory:{defaultPaymentTermId:'directory_draft'}});
insert({id:'directory_draft',kind:'payment_term',name:'不得披露的草稿付款条件',termVersion:1,status:'draft',createdById:clerk.id});
insert({id:'directory_readonly',kind:'ar_access_grant',memberId:clerk.id,active:true,readOnly:true});
const snapshot=raw(),version=revision();
async function directoryPage(params={},actor=admin,teamId='',status=200){
 const response=await call('customer-directory-page',{search:'PAGE-',...params},actor,teamId?{'X-Workspace-Team':teamId}:{});
 const body=await response.json();
 assert.equal(response.status,status,JSON.stringify(body));
 return body;
}
const shell=await ok('data?scope=customer-directory');
assert.deepEqual(shell.customerAccounts,[]);
assert.deepEqual(shell.orders,[]);
assert.deepEqual(shell.collaborationAssignments,[]);
const fullCatalog=await ok('business-team-data',undefined,user('sales'));
const summaryCatalog=await ok('business-team-data?scope=summary',undefined,user('sales'));
assert.ok(fullCatalog.customers.some(customer=>customer.id===lastId));
assert.ok(fullCatalog.teams.some(row=>row.id===team&&row.customerIds.includes(lastId)));
assert.ok(fullCatalog.members.some(member=>member.id===sales.id));
assert.deepEqual(summaryCatalog,{teams:fullCatalog.teams.map(row=>({...row,customerIds:[]})),members:fullCatalog.members,customers:[]});
pass('工作组摘要仅保留授权分组和成员名称及关系，不携带完整客户名单或组内客户编号');
const pages=[];
for(let page=0;page<3;page++){
 const part=await directoryPage({page,revision:version,sort:{column:0,dir:'asc'}});
 assert.deepEqual([part.revision,part.page,part.total,part.filtered,part.customerAccounts.length],[version,page,65,65,page===2?5:30]);
 assert.deepEqual(Object.keys(part.contacts),part.customerAccounts.map(a=>a.id));
 assert.equal(part.master,undefined);
 pages.push(...part.customerAccounts.map(a=>a.id));
}
assert.deepEqual(pages,pageIds);
await directoryPage({page:1,revision:version-1},admin,'',409);
pass('客户总表壳不加载主档，按同一版本分批取回 30、30、5 条无重漏，过期版本停止导出');

const byRegion={2:['末页地区'],3:{kind:'text',operator:'startsWith',value:'AAA'}};
const one=await directoryPage({filters:byRegion,page:2});
assert.deepEqual([one.page,one.total,one.filtered,one.customerAccounts.map(a=>a.id)],[0,65,1,[lastId]]);
assert.equal((await directoryPage({sort:{column:0,dir:'desc'}})).customerAccounts[0].id,lastId);
assert.deepEqual(new Set((await directoryPage({options:2,filters:byRegion})).values),new Set(['末页地区','测试地区']));
assert.equal((await directoryPage({group:'focus',level:'AAA',manager:sales.name})).total,1);
assert.deepEqual((await directoryPage({id:lastId,search:'当前列表无此客户'})).customerAccounts.map(a=>a.id),[lastId]);
assert.deepEqual((await directoryPage({exactName:'  分页样本ａ６４ ',search:'无匹配编号',filters:{2:['测试地区']}})).customerAccounts.map(a=>a.id),[lastId]);
assert.deepEqual((await directoryPage({exactName:'分页样本'})).customerAccounts,[]);
assert.deepEqual((await directoryPage({search:'无匹配编号'})).customerAccounts,[]);
for(const params of [{page:-1},{page:'1'},{options:13},{options:14},{sort:{column:13,dir:'asc'}},{filters:{13:['操作']}},{filters:{6:{kind:'text',operator:'contains',value:''}}},{exactName:' '},{id:lastId,exactName:'分页样本A64'},{filters:'{}'},{teamId:team}]){
 await directoryPage(params,admin,'',400);
}
pass('全量列候选、组合筛选、排序和指定客户可访问末页，缺失客户及非法列不回退到全表');

const manyValues=Array.from({length:500},(_,i)=>'大批量列筛选测试候选内容'+i);
manyValues.push('PAGE-065');
assert.ok(Buffer.byteLength(JSON.stringify(manyValues))>16*1024);
assert.deepEqual((await directoryPage({filters:{0:manyValues}})).customerAccounts.map(a=>a.id),[lastId]);
pass('使用只读 POST 在请求体传递超过 16 KiB 的列筛选值，支持末页数据筛选');

const first=await directoryPage({sort:{column:0,dir:'asc'}},user('sales'));
const legacyMaster=await ok('customer-master-capabilities',undefined,user('sales'));
const firstIds=pageIds.slice(0,30);
assert.deepEqual(first.master,{...legacyMaster,customers:legacyMaster.customers.filter(row=>firstIds.includes(row.id))});
assert.equal(first.master.customers.length,30);
assert.deepEqual(Object.keys(first.paymentTermLabels),firstIds);
assert.ok(Object.values(first.paymentTermLabels).every(label=>label==='合成付款条件 · V2'));
const noTerms=await directoryPage({id:'directory_legacy'},user('sales'));
assert.deepEqual(noTerms.paymentTermLabels,{directory_legacy:'待完善'});
const foreign=await directoryPage({id:privateId},user('sales'));
assert.equal(foreign.master.create,true);
assert.deepEqual(foreign.master.customers,[]);
assert.deepEqual(foreign.paymentTermLabels,{[privateId]:'条件待核对'});
assert.equal(JSON.stringify(foreign).includes('不得披露的草稿付款条件'),false);
assert.deepEqual((await directoryPage({id:privateId,options:12},user('sales'))).values,['条件待核对']);
const readonly=await directoryPage({id:privateId},user('clerk'));
assert.deepEqual(readonly.master,await ok('customer-master-capabilities',undefined,user('clerk')));
assert.deepEqual(readonly.master,{policyVersion:legacyMaster.policyVersion,create:false,master:false,directory:false,responsibility:false,quoteMembers:false,activation:false,customers:[]});
pass('本页只返回 30 位客户的编辑权限和付款标签，详情遵循原只读限制、责任名单以及付款草稿权限');

const scoped=await directoryPage({page:1},user('sales'),team);
assert.equal(scoped.memberId,sales.id);
assert.equal(scoped.filtered,34);
assert.deepEqual(scoped.customerAccounts.map(a=>a.id),pageIds.slice(61));
assert.deepEqual(scoped.master.customers.map(a=>a.id),pageIds.slice(61));
assert.deepEqual(Object.keys(scoped.paymentTermLabels),pageIds.slice(61));
assert.deepEqual(scoped.contacts[lastId],{label:'末页联系人 · 合成电话',fields:{contactPerson:'末页联系人',phone:'合成电话'}});
assert.deepEqual(new Set((await directoryPage({options:6},user('sales'),team)).values),new Set(['待补充','末页联系人 · 合成电话']));
assert.deepEqual(await directoryPage({options:12},user('sales'),team),{memberId:sales.id,values:['合成付款条件 · V2']});
const exported=await directoryPage({revision:version,id:lastId},user('sales'),team);
assert.equal(exported.contacts[lastId].exportLabel,'合成电话');
assert.equal(exported.contacts[lastId].label,scoped.contacts[lastId].label);
const outsideTeam=await directoryPage({id:pageIds[0]},user('sales'),team);
assert.deepEqual(outsideTeam.customerAccounts,[]);
assert.deepEqual(outsideTeam.master.customers,[]);
assert.deepEqual(outsideTeam.paymentTermLabels,{});
assert.deepEqual((await directoryPage({exactName:'分页样本A0'},user('sales'),team)).customerAccounts,[]);
assert.equal((await directoryPage({options:0},user('sales'),team)).values.length,34);
const restricted=await directoryPage({id:lastId},user('pmc'));
assert.equal(restricted.master.customers.length,1);
assert.equal(restricted.master.customers[0].directory,true);
assert.equal(restricted.master.customers[0].master,false);
assert.deepEqual(restricted.paymentTermLabels,{[lastId]:'条件读取失败'});
assert.deepEqual(restricted.contacts[lastId],{label:'需客户资料权限'});
assert.deepEqual(await directoryPage({options:6},user('pmc')),{memberId:restricted.memberId,values:['需客户资料权限']});
assert.equal((await directoryPage({filters:{6:['末页联系人 · 合成电话']}},user('pmc'))).filtered,0);
assert.equal((await directoryPage({revision:version,id:lastId},user('pmc'))).contacts[lastId].exportLabel,'需客户资料权限');
await directoryPage({},user('sales'),'missing-directory-team',403);
await directoryPage({},null,'',401);
assert.deepEqual(raw(),snapshot);
assert.equal(revision(),version);
pass('工作组和联系资料授权先于分页及候选计算，保留旧联系方式和付款条件，不返回银行字段且不写业务数据');

const orderTeam='directory_order_team',orderReader=user('order_reader');
insert({...orderReader,id:'directory_order_member',kind:'member',role:'sales',name:'合成订单成员',username:'synthetic_order_reader',active:true,customers:[]});
insert({id:orderTeam,kind:'customer_project_team',name:'合成订单组',active:true,customerIds:[privateId]});
const orderHeaders={'X-Workspace-Team':orderTeam};
assert.equal((await call('data?scope=customer-directory',undefined,orderReader,orderHeaders)).status,403);
assert.equal((await call('customer-directory-page',{page:0},orderReader,orderHeaders)).status,403);
insert({kind:'order',id:'directory_access_order',orderNo:'SYN-GROUP',ownerUsername:'synthetic_order_reader',customer:current(privateId).customer});
const visible=await ok('business-team-data?scope=summary',undefined,orderReader);
assert(visible.teams.some(group=>group.id===orderTeam));
assert.equal((await call('data?scope=customer-directory',undefined,orderReader,orderHeaders)).status,200);
const byOrder=await call('customer-directory-page',{page:0},orderReader,orderHeaders);
assert.equal(byOrder.status,200);
const scopedPage=await byOrder.json();
assert.deepEqual(scopedPage.customerAccounts.map(account=>account.id),[privateId]);
assert.equal(scopedPage.contacts[privateId].label,'需客户资料权限');
pass('仅由授权订单关联的客户组需完整核对，目录、上下文和分页一致，联系人权限仍独立判断');

const report={passed:checks.length,checks,at:new Date().toISOString(),scope:'synthetic in-memory database only; no production access',output,memberRecordsUnchanged:members.length,attachmentsTouched:0};
await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
db.close();console.log(JSON.stringify({passed:checks.length,report:path.join(output,'result.json')}));
