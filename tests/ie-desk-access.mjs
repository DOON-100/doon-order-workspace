import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createProcessChangeHarness} from './helpers/process-change-harness.mjs';
import {sourceFixture} from './helpers/ie-quote-source-fixture.mjs';

const {request,rows,put,admin,other,viewer,files,close}=await createProcessChangeHarness();
const member=(key,role='production',name='合成'+key)=>({
 ...viewer,id:'member-'+key,userId:'user-'+key,email:key+'@example.invalid',username:key,
 role,name,personnelType:'internal',departments:['engineering','engineering_review']
});
const engineer=member('engineer'),reviewer=member('reviewer'),manager=member('manager');
const namesake=member('namesake','production',engineer.name),sales=member('sales','sales');
const reader=member('reader','sales'),quoteAdmin=member('quote-admin','sales');
const binding={engineerMemberId:engineer.id,reviewerMemberId:reviewer.id,finalApproverMemberId:manager.id};
const policy=()=>rows().find(row=>row.kind==='ie_quote_policy');
const account={...rows().find(row=>row.kind==='customer_account'),quoteMemberIds:[sales.id,reader.id]};
const source=sourceFixture(account);
const id='?id='+source.id;
const query='?sourceId='+source.id;

async function call(user,action,body,expected=200,headers={}){
 const response=await request(action,body,user,'https://synthetic.test',headers);
 const result=await response.json();
 assert.equal(response.status,expected,[user?.id,body===undefined?'GET':'POST',action,result.error].join(' '));
 return result;
}
async function access(user,expected){
 for(const endpoint of ['data?scope=navigation','data']){
  const data=await call(user,endpoint);
  assert.equal(data.ieDeskAccess,expected,user.id+' '+endpoint);
 }
}
async function denied(user,action,body,headers){
 const result=await call(user,action,body,403,headers);
 assert.equal(result.error,'未授权',user.id+' '+action);
}
async function allowed(user){
 await access(user,true);
 assert.equal((await call(user,'ie-quotes')).canUse,true);
 assert.equal((await call(user,'ie-quotes?scope=tasks')).canUse,true);
 const detail=await call(user,'ie-quote-sources'+id);
 assert.equal(detail.source.id,source.id);
 assert.equal((await call(user,'ie-desk-flow'+id)).basisKey,detail.basisKey);
 assert.deepEqual((await call(user,'ie-desk-files'+id)).items,[]);
 await call(user,'ie-quote-source-preview',detail.input);
 assert.equal((await call(user,'ie-production-bom'+id)).version,0);
 assert.equal((await call(user,'ie-srm-data'+query)).staffDraft.sourceId,source.id);
}
async function customerAccess(){
 for(const user of [sales,reader,quoteAdmin]){
  assert.equal((await call(user,'data?scope=navigation')).customerQuoteAccess,true);
  const data=await call(user,'customer-quotes');
  assert(data.customers.some(row=>row.id===account.id));
 }
 await call(reader,'customer-srm-history',undefined,403);
 for(const user of [sales,quoteAdmin]){
  const {rows}=await call(user,'customer-srm-history');
  assert.deepEqual(rows.map(row=>[row.receiptNo,row.unitPrice]),[['SYN-RECEIPT',12]]);
 }
}

try{
 for(const user of [engineer,reviewer,manager,namesake,sales,reader,quoteAdmin])put(user);
 put(account);
 put(source);
 put({kind:'customer_quote_access',id:'synthetic-sales-access',memberIds:[sales.id,reader.id,quoteAdmin.id],
  administratorMemberIds:[quoteAdmin.id],internalMemberIds:[sales.id],aliasesByMember:{}});
 put({kind:'srm_publication',id:'publication',sourceId:source.id,sourceVersion:1,customerAccountId:account.id,teamId:'',
  tax:0,rfqNo:'SYN-RFQ',title:'合成询价',invitations:[{id:'invitation',supplierId:'supplier',company:'合成供应商',
   items:[{id:'item',name:'合成配件',unit:'个',qty:10,files:[]}]}]});
 put({kind:'srm_quote',id:'srm_quote_invitation',invitationId:'invitation',supplierId:'supplier',
  prices:[{id:'item',unitPrice:12,moldFee:0,moq:10,leadDays:2,note:''}],
  receipt:{receiptNo:'SYN-RECEIPT',submittedAt:'2026-01-01T00:00:00.000Z',submittedBy:'合成供应商'}});
 await access(admin,true);
 await access(engineer,false);
 await call(null,'ie-quotes',undefined,401);
 await call(admin,'ie-quote-policy',{version:0,...binding});
 const {deskMemberIds:assigned,...oldPolicy}=policy();
 assert.deepEqual(assigned,[engineer.id],'首次绑定时应由服务端确定工作台授权');
 // 已有安装中，旧版策略仅包含角色绑定。
 put(oldPolicy);
 const revision=(await call(admin,'data?scope=navigation')).revision;
 const initial=rows(),objects=structuredClone(files);
 await allowed(admin);
 await allowed(other);
 await allowed(engineer);
 await customerAccess();
 assert.deepEqual(policy(),oldPolicy,'读取旧配置不得隐式写入授权');
 console.log('PASS 两个管理员和原工程主填人可进入报价工作台，销售回价和对客报价沿用各自权限');

 const detail=await call(engineer,'ie-quote-sources'+id);
 const save={basisKey:detail.basisKey,draftVersion:0,input:{...detail.input,materialEdits:[{id:'m1',usage:4}]}};
 const reads=[
  'ie-quotes','ie-quotes?includeInactive=if-authorized','ie-quotes?scope=tasks','ie-quote'+id,
  'ie-quote-library','ie-quote-sources','ie-quote-sources'+id,'ie-production-bom'+id,
  'ie-supplier-directory','ie-process-settings'+id,'ie-material-names',
  'ie-desk-package'+id,'ie-desk-files'+id,'ie-desk-flow'+id,'ie-desk-catalog'+id,
  'ie-srm-data'+query,'ie-srm-file'+query+'&fileId=synthetic'
 ];
 const writes=[
  ['ie-quote-source-save',save],['ie-quote-source-preview',detail.input],['ie-quote-source-import',{}],
  ['ie-quote-save',{}],['ie-quote-submit',{}],['ie-quote-review',{}],['ie-quote-preview',{}],
  ['ie-material-names-import',{}],['quote-request-start',{}],
  ['ie-quote-price-lookup',{}],['ie-quote-price-import',{}],['ie-process-settings-save',{}],
  ['ie-desk-manage',{requestId:randomUUID(),change:{action:'create',customerAccountId:account.id,model:'SYN-NEW',rfq:'SYN-RFQ',quantity:20,colors:['C1']}}],
  ['ie-desk-files',{}],['ie-desk-flow',{}],['ie-desk-output',{}],['ie-desk-catalog',{}],
  ['ie-production-bom-save',{}],['ie-srm-upload',{}],['ie-srm-publish',{sourceId:source.id}],
  ['ie-srm-draft',{sourceId:source.id,version:0,draft:{title:'合成未授权写入'}}]
 ];
 for(const user of [namesake,reviewer,manager,quoteAdmin,sales,reader,viewer]){
  await access(user,false);
  for(const action of reads)await denied(user,action);
  for(const [action,body] of writes)await denied(user,action,body);
 }
 await denied(sales,'ie-quote-sources'+id,undefined,{'X-Workspace-Team':'__ungrouped'});
 await call(engineer,'ie-quote-policy',{...binding,version:1},403);
 await call(admin,'ie-quote-policy',{...binding,version:1,deskMemberIds:[sales.id]},400);
 assert.equal((await call(admin,'data?scope=navigation')).revision,revision);
 assert.deepEqual(rows(),initial,'被拒请求不得改变账号、配置或业务记录');
 assert.deepEqual(files,objects,'被拒请求不得改动附件');
 console.log('PASS 同名、同部门、复核、审批和客户报价权限均不能读写工作台专属接口');

 const rebind={...binding,version:1,engineerMemberId:namesake.id,token:randomUUID()};
 await call(admin,'ie-quote-policy',rebind);
 assert.equal(policy().engineerMemberId,namesake.id);
 assert.deepEqual(policy().deskMemberIds,[engineer.id]);
 const after=rows();
 await call(admin,'ie-quote-policy',rebind);
 assert.deepEqual(rows(),after,'相同请求重放不能产生二次授权');
 await access(engineer,true);
 await access(namesake,false);
 await denied(namesake,'ie-quotes');
 await denied(namesake,'ie-quote-source-save',save);
 await call(admin,'ie-quote-policy',{...binding,version:2,engineerMemberId:reader.id});
 assert.deepEqual(policy().deskMemberIds,[engineer.id]);
 await access(reader,false);
 await access(engineer,true);
 await customerAccess();
 const protectedRows=records=>records.filter(row=>!['ie_quote_policy','audit','admin_policy_request'].includes(row.kind));
 assert.deepEqual(protectedRows(rows()),protectedRows(initial));
 console.log('PASS 调整报价岗位时锁定旧策略原主填人的成员 ID，普通角色变更不能转交工作台权限');

 for(const deskMemberIds of [[],null,[engineer.id,42]]){
  put({...oldPolicy,deskMemberIds});
  await access(engineer,false);
  await denied(engineer,'ie-quotes');
  await access(admin,true);
 }
 put({...oldPolicy,deskMemberIds:[engineer.id]});
 put({...engineer,active:false});
 await call(engineer,'data?scope=navigation',undefined,403);
 await call(engineer,'ie-quote-sources'+id,undefined,403);
 console.log('PASS 空名单或异常名单不会恢复岗位权限，已停用的授权成员不能访问工作台');
}finally{
 await close();
}
