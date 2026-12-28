import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {sourceFixture} from '../tests/helpers/ie-quote-source-fixture.mjs';

const output=path.resolve('test-output'),views=path.join(output,'ie-source-views');
const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/ie-source-build');
assert(dist.startsWith(output+path.sep),'仅允许使用 test-output 内的测试构建。');
const playwright=process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright';
const executablePath=process.env.DOON_CHROMIUM_PATH;
await fs.mkdir(views,{recursive:true});
const root=await fs.mkdtemp(path.join(output,'ie-source-browser-'));
const listener=createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
assert(![8787,8797].includes(port));
const origin='http://127.0.0.1:'+port;
const listPath='/api/workspace/ie-quote-sources',previewPath='/api/workspace/ie-quote-source-preview';
const savePath='/api/workspace/ie-quote-source-save';
const libraryPath='/api/workspace/ie-quote-library';
const lookupPath='/api/workspace/ie-quote-price-lookup';

// 在导入原生运行时前隔离数据目录、账号和外部服务配置。
for(const key of Object.keys(process.env))if(/^DOON_/i.test(key))delete process.env[key];
Object.assign(process.env,{
 DOON_DATA_DIR:root,DOON_BUILD_DIR:dist,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),
 DOON_SERVER_MODE:'internal',DOON_REVIEW_MODE:'0',DOON_NO_AUTO_BACKUP:'1',
 DOON_STUDIO_SCHEDULES_ENABLED:'0',DOON_IE_MAIL_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',
 DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_MES_SYNC_ENABLED:'0',
});
const account={id:'syn-source-account',kind:'customer_account',customer:'合成光学客户',customerCode:'SYN-01',active:true,salesMemberIds:[],serviceMemberIds:[]};
const first=sourceFixture(account,{rackIncluded:false});
first.materials.push({...first.materials[0],id:'m3',name:'合成材料丙',specification:'SYN-C',basePrice:0,
 unit:'',candidateUnit:'件',unitStatus:'candidate'});
first.materials.push({...first.materials[1],id:'m4',basePrice:0,candidateUnit:'',alternateUnit:'',unitStatus:'unknown'});
const second=sourceFixture(account,{
 id:'synthetic-source-2',model:'SYN-SECOND',color:'C02',drawingNo:'D-02',sheet:'SYN-SECOND',
 filename:'synthetic-second.xlsx',sourceFilename:'synthetic-revision.xlsx',sheetIndex:2,
 sha256:'b'.repeat(64),basisOnly:true,quantity:null,rackIncluded:null,fx:null,marginPercent:null,unpricedCount:3,
});
const additional=Array.from({length:37},(_,i)=>sourceFixture(account,{
 id:'synthetic-extra-'+i,model:'DEMO-'+(3100+Math.floor(i/4)),color:'C0'+(i%4+1),
 drawingNo:'D-'+(31+Math.floor(i/4)),drawingVersion:'R'+(i%3+1),
 quantity:[100,200,300,500][i%4],sheetIndex:i+3,basisOnly:i<18,precision:i<18?6:2,
 sourceFilename:i<18?'synthetic-original.xlsx':''
}));
additional[11].quantity=additional[8].quantity;
Object.assign(additional[8].materials[0],{unitStatus:'candidate',candidateUnit:'件',unit:''});
const draftSource=additional[0];
Object.assign(draftSource,{
 model:'SYN-DRAFT',basisOnly:false,customerAccountId:'',sourceFilename:'synthetic-source.xlsx',
 historyPrice:{currency:'USD',unitPrice:5},tooling:{mode:'separate',amountCny:70}
});
const material=draftSource.materials[0];
material.materialCode='SYN-100-L';
const supplierOffers=[11.3,13.56].map((basePrice,index)=>({
 id:'syn-offer-'+index,kind:'ie_quote_catalog',version:1,category:'material',active:true,
 customerAccountId:account.id,materialCode:'SYN100',name:material.name,specification:material.specification,
 supplier:['合成配件甲厂','合成配件乙厂'][index],supplierCode:'SYN-V'+index,unit:'对',basePrice,standardSeconds:null,
 taxBasis:'inclusive',taxRate:0.13,currency:'CNY',exchangeRateCnyPerUnit:1,effectiveDate:'2026-01-01',
 priceSource:'合成配件报价表',updatedAt:'2026-01-01T08:00:00Z',updatedBy:'合成工程师'
}));
const candidateNo='IE-SYN-REFERENCE';
const firstPassword=randomUUID();
async function seed(){
 const {db,dataDir,transaction,saveRecords}=await import(pathToFileURL(path.join(dist,'runtime.mjs')));
 try{
  assert.equal(dataDir,root);
  const {createAccount}=await import(pathToFileURL(path.join(dist,'auth.mjs')));
  const member=async(username,name,role='production')=>(
   await createAccount({username,name,role,password:firstPassword},null,{owner:role==='admin'})
  ).memberId;
  const admin=await member('source_admin','合成管理员','admin');
  const engineer=await member('source_ie','合成工程师');
  const reviewer=await member('source_reviewer','合成复核员');
  await member('source_other','合成未授权员工');
  const policy={id:'syn-source-policy',kind:'ie_quote_policy',version:1,engineerMemberId:engineer,reviewerMemberId:reviewer,finalApproverMemberId:admin};
  const materials=['SYN-100-L','SYN-100-R','SYN100'].map((materialCode,index)=>({
   id:'syn-batch-material-'+index,materialCode,name:material.name,specification:material.specification,unit:'件',usage:1,
   coefficient:1,lossRate:0.1,lossAdjustmentReason:'',notApplicable:false,notes:'',catalogId:'',catalogVersion:null,
   basePrice:index===2?8:null,priceSource:index===2?'合成人工核定价':''
  }));
  const line={id:'syn-line',model:first.model,customerModel:'',color:first.color,drawingNo:first.drawingNo,drawingRevision:first.drawingVersion,
   quantityMin:100,quantityMax:100,structureNotes:'合成结构',scopeNotes:'合成范围',materials:[],processes:[],outsourcing:[]};
  const candidate={
   id:'syn-quote',kind:'ie_quote',version:1,revision:1,status:'draft',quoteNo:candidateNo,quoteDate:'2026-01-01',validUntil:'',batchId:'SYN-BATCH',
   customerAccountId:account.id,customerCode:account.customerCode,customerName:account.customer,
   materialPricingMode:'checklist',calculationMode:'standard',exchangeRateCnyPerUsd:7,exchangeRateDate:'2026-01-01',exchangeRateSource:'合成汇率',
   notes:'',lines:[{...line,materials},{...line,id:'syn-alt',color:'C01、C08',quantityMin:200,quantityMax:300}],tooling:[],manualAdjustments:[],attachmentRefs:[],policyVersion:1,preparedByIds:[engineer],createdById:engineer,
   createdAt:'2026-01-01T08:00:00Z',updatedAt:'2026-01-01T08:00:00Z',createdBy:'合成工程师',updatedBy:'合成工程师',updatedById:engineer,
  };
  const revisions=supplierOffers.map(item=>({
   id:item.id+'-revision-1',kind:'ie_quote_catalog_revision',catalogId:item.id,version:item.version,snapshot:structuredClone(item)
  }));
  const online=['合成在线报价厂','合成在线乙公司'].map((name,n)=>({
   id:'syn-rfq-online-'+n,kind:'supplier',active:true,name,version:1
  }));
  transaction(()=>saveRecords([account,policy,first,second,...additional,candidate,...supplierOffers,...revisions,...online]));
  for(const [n,supplier] of online.entries()){
   await createAccount({username:'source_srm_'+n,name:'合成报价员'+n,role:'supplier',supplierId:supplier.id,password:firstPassword},null);
  }
 }finally{db.close();}
}
function snapshot(){
 const db=new DatabaseSync(path.join(root,'workspace.sqlite'),{readOnly:true});
 try{
  return {
   revision:db.prepare("SELECT revision FROM workspace_revision WHERE id='main'").get().revision,
   records:db.prepare('SELECT id,kind,data FROM records ORDER BY id').all(),
  };
 }finally{db.close();}
}

const checks=[],errors=[];
function pass(message){checks.push(message);console.log('PASS '+message);}
const previewBody={id:first.id,version:first.version,units:[{id:'m2',unit:'个',reason:'合成单位依据'}],
 plating:first.plating,quantity:first.quantity,includeRack:true,fx:first.fx,marginPercent:first.marginPercent};
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const tab=(scope,name)=>scope.getByRole('tab',{name,exact:true});
const field=(scope,name)=>scope.getByLabel(name,{exact:true});
const table=(scope,name)=>scope.getByRole('table',{name,exact:true});
const detailDialog=page=>page.getByRole('dialog',{name:'来源核对详情',exact:true});
const sourceTable=page=>table(page,'报价来源清单');
async function openEngineeringTools(page){
 await page.locator('.desk-product').waitFor();
 await button(page.locator('.ie-desk'),'数据管理').click();
 await button(page.getByRole('dialog',{name:'数据管理',exact:true}),'工程复核与资料').click();
}
const capture=async(page,view)=>{
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 await page.screenshot({path:path.join(views,view+'.png'),animations:'disabled'});
};
async function login(browser,username){
 const context=await browser.newContext({viewport:{width:1536,height:1050},locale:'zh-CN'});
 context.setDefaultTimeout(15000);
 const post=async(action,data)=>{
  const response=await context.request.post(origin+'/api/auth/'+action,{headers:{Origin:origin},data});
  assert.equal(response.status(),200,'合成账号 '+action+' 失败');
 };
 await post('login',{username,password:firstPassword});
 await post('password',{currentPassword:firstPassword,password:randomUUID()});
 return context;
}
async function checkDeskTab(launcher,engineer){
 const entry=launcher.locator('a[data-nav-view="ie-quotes"]:visible');
 await entry.waitFor();
 assert.equal(await entry.getAttribute('target'),'_blank');
 assert.match(await entry.getAttribute('rel'),/noopener/);
 const original=launcher.url(),before=snapshot();
 const [page]=await Promise.all([engineer.waitForEvent('page'),entry.click()]);
 try{
  await page.waitForURL(origin+'/ie-quotes?tab=desk');
  const fallback=launcher.getByRole('dialog',{name:'报价工作台'});
  await fallback.waitFor();
  assert.equal(await fallback.getByLabel('报价工作台网址').inputValue(),page.url());
  assert.equal(await fallback.getByRole('link',{name:'打开报价工作台'}).getAttribute('href'),'/ie-quotes?tab=desk');
  await launcher.keyboard.press('Escape');
  await fallback.waitFor({state:'hidden'});
  const desk=page.locator('.ie-desk');
  await desk.locator('.desk-product').waitFor();
  assert.equal(launcher.url(),original);
  assert.equal(await page.locator('#workspace-navigation').count(),0);
  await button(desk.locator('.desk-tabs'),'业务报价').click();
  await desk.getByRole('heading',{name:'业务定价',exact:true}).waitFor();
  await button(desk.locator('.desk-nav'),'报价台账').click();
  await desk.locator('.desk-register table').first().waitFor();
  assert.deepEqual(snapshot(),before);
 }finally{await page.close();}
 pass('侧栏报价工作台打开独立标签页，原工作区不跳转，查看业务报价和台账不写入');
}

async function checkAccess(outsider){
 const requests=[
  outsider.request.get(origin+listPath),
  outsider.request.get(origin+listPath+'?id='+encodeURIComponent(first.id)),
  outsider.request.post(origin+previewPath,{headers:{Origin:origin},data:previewBody}),
 ];
 for(const response of await Promise.all(requests)){
  assert.equal(response.status(),403,'未授权员工访问来源');
  const body=await response.text();
  for(const secret of [first.model,first.filename,first.sha256,first.materials[0].name,candidateNo])assert(!body.includes(secret));
 }
 pass('同岗位未授权员工无法访问来源清单、详情和差异试算，拒绝响应无来源内容。');
}
async function checkList(page){
 const workbench=page.locator('.ieq-workspace');
 const sourceTab=tab(workbench,'来源核对');
 await sourceTab.waitFor();
 assert.equal(await sourceTable(page).count(),0);
 const isList=url=>url.pathname===listPath&&!url.searchParams.has('id');
 await page.route(isList,route=>route.fulfill({status:503,json:{error:'合成来源清单读取失败'}}),{times:1});
 await sourceTab.focus();
 await sourceTab.press('Enter');
 await page.getByText('合成来源清单读取失败',{exact:false}).waitFor();
 const retry=page.waitForResponse(response=>isList(new URL(response.url()))&&response.ok());
 await button(workbench.getByRole('alert').filter({hasText:'合成来源清单读取失败'}),'重新读取').click();
 const {items}=await (await retry).json();
 assert.equal(items.length,39);
 assert(items.every(item=>!('materials' in item)&&!('original' in item)));
 const summary=items.find(item=>item.id===first.id);
 assert.equal(summary.pendingUnits,3);
 assert.equal(summary.candidateCount,2);
 const list=sourceTable(page),search=field(page,'搜索报价来源');
 await list.getByText(first.model,{exact:true}).waitFor();
 await list.getByText(second.model,{exact:true}).waitFor();
 assert.equal(await search.getAttribute('data-slot'),'input');
 await capture(page,'01-list');
 assert.equal(await list.locator('tbody tr').count(),20);
 const last=additional.at(-1).model;
 assert.equal(await button(list,last).count(),0);
 await search.fill(last);
 await button(list,last).waitFor();
 await workbench.getByText('匹配 1 / 39 条',{exact:true}).waitFor();
 await search.fill('SYN-NOT-FOUND');
 await list.getByText(first.model,{exact:true}).waitFor({state:'hidden'});
 await workbench.getByText('匹配 0 / 39 条',{exact:true}).waitFor();
 await search.fill(first.model);
 await list.getByText(first.model,{exact:true}).waitFor();
 assert.equal(await list.getByText(second.model,{exact:true}).count(),0);
 await button(workbench,'清空筛选').click();
 assert.equal(await search.inputValue(),'');
 await list.getByText(second.model,{exact:true}).waitFor();
 pass('键盘进入来源核对，失败后可重试，空结果、搜索与清空筛选正确，清单未提前下发费用和材料。');
}

const isPreview=response=>new URL(response.url()).pathname===previewPath&&response.request().method()==='POST';
const trials=[],detailIds=[];
const settle=async(page)=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
async function openFirst(page,act){
 const before={details:detailIds.length,trials:trials.length};
 const response=page.waitForResponse(r=>{
  const url=new URL(r.url());
  return url.pathname===listPath&&url.searchParams.get('id')===first.id;
 });
 await act();
 const result=await response;
 assert.equal(result.status(),200);
 const detail=await result.json();
 assert.equal(detail.source.id,first.id);
 assert.equal(detail.input.id,first.id);
 assert.equal(detail.input.version,first.version);
 assert.equal(detail.input.fx,7);
 assert.equal(detail.input.includeRack,false);
 assert.deepEqual(detail.input.units,[]);
 assert.equal(detail.trial.pendingUnits,3);
 assert.equal(detail.trial.amounts.cost,20);
 assert.equal(detail.trial.amounts.cny,25);
 assert.equal(detail.trial.amounts.usd,25/7);
 assert(Object.hasOwn(detail,'derived'),'详情应包含默认参数的来源说明');
 await detailDialog(page).getByText('已自动试算',{exact:true}).waitFor();
 await page.waitForTimeout(450);
 assert.deepEqual(detailIds.slice(before.details),[first.id],'打开一条来源应仅读取一次详情');
 assert.equal(trials.length,before.trials,'来源详情已经包含试算结果，不应重复发起试算请求');
}
async function trialAfter(page,act,status=200){
 const response=page.waitForResponse(isPreview);
 await act();
 const result=await response;
 assert.equal(result.status(),status);
 return result.json();
}
async function guardDiscard(page,act,accept){
 const prompts=[];
 const handler=async dialog=>{
  prompts.push(dialog.type());
  if(accept)await dialog.accept();
  else await dialog.dismiss();
 };
 page.on('dialog',handler);
 try{await act();}finally{page.off('dialog',handler);}
 assert.deepEqual(prompts,['confirm'],'应明确询问是否放弃本轮修改');
}
async function holdResponse(page,match){
 const gate=Promise.withResolvers(),done=Promise.withResolvers();
 let intercepted=false;
 await page.route(match,async route=>{
  intercepted=true;
  try{
   const response=await route.fetch();
   await gate.promise;
   await route.fulfill({response});
  }finally{done.resolve();}
 },{times:1});
 return async()=>{
  gate.resolve();
  if(intercepted)await done.promise;
  await settle(page);
 };
}
async function checkDelayedDetail(page){
 const list=sourceTable(page),dialog=detailDialog(page);
 const release=await holdResponse(page,url=>url.pathname===listPath&&url.searchParams.get('id')===second.id);
 try{
  const row=list.locator('tbody tr').filter({hasText:second.model});
  const requested=page.waitForRequest(req=>new URL(req.url()).searchParams.get('id')===second.id);
  await button(row,'查看详情').click();
  await requested;
  await dialog.getByText('正在读取来源详情…',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.textContent==='查看详情');
  const link=button(list,first.model);
  await link.focus();
  await openFirst(page,()=>link.press('Enter'));
 }finally{await release();}
 const candidates=table(dialog,'同款报价候选');
 await candidates.waitFor();
 const lines=await candidates.locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.innerText.trim())));
 assert.equal(lines.length,2);
 assert(lines.every(row=>row[0]===candidateNo&&row[2]===first.model&&row[5]===first.drawingNo));
 assert(lines.some(row=>row[4]==='相同'&&row[7]==='100'&&row[8]==='100'));
 assert(lines.some(row=>row[4]==='可能相同'&&row[7]==='200'&&row[8]==='300'));
 assert(!(await dialog.innerText()).includes(second.model));
 await capture(page,'02-detail');
 pass('查看详情立即显示加载，Esc 归还焦点，迟到详情未覆盖当前来源，同款候选逐行区分色号与数量档。一次详情读取带回初始试算，无额外试算请求。');
}
async function checkUnits(page){
 const dialog=detailDialog(page),materials=table(dialog,'来源材料单位');
 await tab(dialog,'材料单位').click();
 const matching=materials.locator('tbody tr').filter({hasText:first.materials[1].name});
 const conflict=matching.first();
 await conflict.getByText('冲突',{exact:false}).first().waitFor();
 await button(dialog,'确认建议单位').click();
 const accepted=materials.locator('tbody tr').filter({hasText:first.materials[2].name});
 await accepted.getByText('本轮已确认',{exact:false}).first().waitFor();
 await button(conflict,'核对单位').click();
 const unit=field(dialog,'本轮单位'),reason=field(dialog,'核对依据');
 assert.equal(await unit.inputValue(),'','冲突单位不可自动代选');
 await button(dialog,'选用单位 个').click();
 assert.equal(await unit.inputValue(),'个');
 await reason.fill('合成依据');
 await reason.clear();
 await dialog.getByRole('checkbox',{name:/同时确认另外 1 行/}).check();
 await capture(page,'03-unit');
 await button(dialog,'确认单位').click();
 await conflict.getByText('本轮已确认',{exact:false}).first().waitFor();
 assert.equal(await matching.getByText('本轮已确认',{exact:true}).count(),2);
 await dialog.getByText('待核单位 0 / 4 行',{exact:true}).waitFor();
 await guardDiscard(page,()=>button(dialog,'关闭详情').click(),false);
 await conflict.getByText('本轮已确认',{exact:false}).first().waitFor();
 await tab(dialog,'费用与差异').click();
 await table(dialog,'原价与试算差异').waitFor();
 assert.equal(await button(dialog,'差异试算').count(),0);
 await page.waitForTimeout(450);
 assert.equal(trials.length,0,'初始展示、单位确认和普通文本编辑均不应重复核价');
 pass('建议单位批量确认保留冲突项，依据可留空，拒绝放弃后保留已确认项，单位与文本编辑不触发算价。');
}
async function checkAmount(dialog,label,expected){
 const row=table(dialog,'原价与试算差异').locator('tbody tr').filter({hasText:label});
 await row.waitFor();
 const actual=(await row.locator('td,th').allTextContents()).slice(1);
 assert.equal(actual.length,3,label);
 expected.forEach((value,i)=>{
  assert(actual[i].trim()!==''&&Math.abs(Number(actual[i])-value)<0.000001,label+' 第 '+(i+1)+' 个数值与合成预期不符：'+actual[i]);
 });
}
async function checkPricing(page){
 const dialog=detailDialog(page);
 await checkAmount(dialog,'工程成本',[20,20,0]);
 const include=field(dialog,'挂具费');
 const before=trials.length;
 const rack=await trialAfter(page,async()=>{
  await include.click();
  await page.getByRole('option',{name:'计入',exact:true}).click();
 });
 assert.equal(trials.at(-1).includeRack,true);
 assert.deepEqual(trials.at(-1).units.map(u=>[u.id,u.unit]).sort(),[['m2','个'],['m3','件'],['m4','个']]);
 assert.equal(rack.pendingUnits,0);
 assert.equal(rack.amounts.cost,21);
 await settle(page);
 await checkAmount(dialog,'工程成本',[20,21,1]);
 const rate=field(dialog,'美元汇率'),margin=field(dialog,'目标毛利率（%）');
 const changed=await trialAfter(page,async()=>{
  await rate.fill('8');
  await margin.fill('24');
  await margin.fill('25');
 });
 await page.waitForTimeout(450);
 assert.equal(trials.length,before+2,'连续修改应合并为一次自动试算');
 assert.equal(trials.at(-1).fx,8);
 assert.equal(trials.at(-1).marginPercent,25);
 assert.equal(changed.amounts.cny,28);
 assert.equal(changed.amounts.usd,3.5);
 for(const [label,expected] of [
  ['材料净额',[10,10,0]],['材料损耗',[1,1,0]],['电镀费',[3,3,0]],
  ['工程成本',[20,21,1]],['人民币报价',[25,28,3]],['美元报价',[25/7,3.5,3.5-25/7]],
 ])await checkAmount(dialog,label,expected);
 await capture(page,'04-comparison');
 pass('挂具单列与计入差额、连续改价防抖、工程成本、人民币及美元差额均匹配合成预期。');
}

async function checkFailureAndReset(page){
 const dialog=detailDialog(page),rate=field(dialog,'美元汇率');
 const before=trials.length;
 await page.route(url=>url.pathname===previewPath,route=>route.fulfill({status:503,json:{error:'合成试算失败'}}),{times:1});
 await trialAfter(page,()=>rate.fill('10'),503);
 await dialog.getByRole('alert').filter({hasText:'合成试算失败'}).waitFor();
 const row=table(dialog,'原价与试算差异').locator('tbody tr').filter({hasText:'美元报价'});
 assert.equal(await row.locator('td').nth(2).innerText(),'未试算','失败后应撤下上一次的试算结果');
 const retry=await trialAfter(page,()=>button(dialog,'重新试算').click());
 assert.equal(retry.amounts.usd,2.8);
 await dialog.getByText('已自动试算',{exact:true}).waitFor();
 await checkAmount(dialog,'美元报价',[25/7,2.8,2.8-25/7]);
 assert.equal(trials.length,before+2,'失败后点击重试只应补发一次请求');
 const detailsBefore=detailIds.length;
 await guardDiscard(page,()=>button(dialog,'重置本轮修改').click(),true);
 await dialog.getByText('待核单位 3 / 4 行',{exact:true}).waitFor();
 await dialog.getByText('已自动试算',{exact:true}).waitFor();
 await checkAmount(dialog,'工程成本',[20,20,0]);
 await checkAmount(dialog,'美元报价',[25/7,25/7,0]);
 assert.equal(await rate.inputValue(),'7');
 assert(await button(dialog,'重置本轮修改').isDisabled());
 await page.waitForTimeout(450);
 assert.equal(trials.length,before+2,'重置时应复用详情中的初始试算');
 assert.equal(detailIds.length,detailsBefore,'重置不应重复读取详情');
 pass('试算失败清除旧金额，可重试。重置复用初始试算，恢复原始汇率、费用和全部待核单位，未重复请求。');
}

async function checkStalePreview(page){
 const dialog=detailDialog(page),rate=field(dialog,'美元汇率');
 const release=await holdResponse(page,url=>url.pathname===previewPath);
 try{
  const pending=page.waitForRequest(request=>new URL(request.url()).pathname===previewPath);
  await rate.fill('5');
  await pending;
  await dialog.getByText('正在试算…',{exact:true}).waitFor();
  const latest=await trialAfter(page,()=>rate.fill('10'));
  assert.equal(latest.amounts.usd,2.5);
  await dialog.getByText('已自动试算',{exact:true}).waitFor();
 }finally{await release();}
 await checkAmount(dialog,'美元报价',[25/7,2.5,2.5-25/7]);
 await guardDiscard(page,()=>button(dialog,'关闭详情').click(),true);
 await dialog.waitFor({state:'hidden'});
 await openFirst(page,()=>button(sourceTable(page),first.model).click());
 await tab(dialog,'费用与差异').click();
 await dialog.getByText('已自动试算',{exact:true}).waitFor();
 assert.equal(await rate.inputValue(),'7');
 pass('迟到试算未覆盖新金额，确认放弃本轮修改并重新进入时恢复原始数据。');
}
async function checkInvalidated(page){
 const dialog=detailDialog(page);
 await page.route(url=>url.pathname===previewPath,route=>route.fulfill({status:409,json:{error:'合成来源版本已变化'}}),{times:1});
 await trialAfter(page,()=>field(dialog,'美元汇率').fill('9'),409);
 await dialog.waitFor({state:'hidden'});
 const message=page.locator('.ieq-source').getByRole('alert');
 await message.waitFor();
 assert.equal(await sourceTable(page).count(),0);
 await button(message,'重新读取').click();
 await button(sourceTable(page),first.model).waitFor();
 pass('出现版本冲突时撤回详情、金额与来源清单，重新读取后恢复显示。');
}

async function checkManualTrial(page){
 const dialog=detailDialog(page);
 const value=label=>field(dialog,label);
 async function change(act){
  const trial=await trialAfter(page,act);
  await dialog.getByText('已自动试算',{exact:true}).waitFor();
  return trial;
 }
 const fill=(label,n)=>value(label).fill(String(n));
 const expectValue=async(label,n)=>assert.equal(await value(label).inputValue(),String(n),label);
 await openFirst(page,()=>button(sourceTable(page),first.model).click());
 await tab(dialog,'材料单位').click();
 const row=table(dialog,'来源材料单位').locator('tbody tr').first();
 await button(row,'修改单位').click();
 await expectValue('本轮单位','件');
 await fill('本轮单位','对');
 await button(dialog,'确认单位').click();
 await button(row,'撤回确认').click();
 await button(row,'修改单位').waitFor();
 const manualRow=await change(()=>fill('第1行材料单价',8));
 assert.deepEqual(trials.at(-1).materialEdits,[{id:'m1',basePrice:8}]);
 assert.equal(manualRow.amounts.cost,22.2);
 assert.equal(manualRow.amounts.cny,27.75);
 await capture(page,'07-material-price');
 const blank=await change(()=>value('第1行材料单价').clear());
 assert.equal(blank.amounts.cost,null);
 assert.deepEqual(blank.materialAmounts,[null,4,0,0]);
 const beforeRestore=trials.length;
 await button(row,'第1行材料单价恢复原值').click();
 await expectValue('第1行材料单价',6);
 await tab(dialog,'费用与差异').click();
 await checkAmount(dialog,'工程成本',[20,20,0]);
 await page.waitForTimeout(350);
 assert.equal(trials.length,beforeRestore);
 pass('可调整和撤回原单位，修改材料单价联动成本、报价，清空仅阻断依赖金额，单格还原不重复试算。');

 await expectValue('成本加价率（%）',25);
 const markup=await change(()=>fill('成本加价率（%）',50));
 assert.equal(markup.sale.targetCny,30);
 await expectValue('目标毛利率（%）','33.333333');
 const discount=await change(()=>fill('折扣优惠（%）',10));
 assert.equal(discount.amounts.cost,20);
 assert.equal(discount.amounts.cny,27);
 await expectValue('折前单价（元）',30);
 await expectValue('最终报价（元）',27);
 const fixed=await change(()=>fill('折前单价（元）',35));
 assert.equal(fixed.amounts.cny,31.5);
 await expectValue('折前单价（美元）',5);
 const fee=await change(()=>fill('人工费',5));
 assert.equal(fee.amounts.cost,22);
 assert.equal(fee.sale.targetCny,33);
 assert.equal(fee.sale.grossProfit,9.5);
 await expectValue('最终报价（元）',31.5);
 await capture(page,'08-trial-manual');
 pass('加价率换算目标毛利，优惠仅作用于报价，人工改成本联动建议价及折后毛利，保留手填单价。');

 await expectValue('最终报价（美元）',4.5);
 const net=await change(()=>fill('最终报价（美元）',2.25));
 assert.equal(net.sale.unitUsd,2.5);
 const updated=await change(()=>fill('美元汇率',8));
 assert.equal(updated.amounts.cny,18);
 assert.equal(updated.sale.unitCny,20);
 assert.equal(updated.sale.grossProfit,-4);
 await expectValue('最终报价（美元）',2.25);
 await expectValue('折前单价（美元）',2.5);
 await change(()=>button(dialog,'恢复建议价').click());
 await expectValue('最终报价（元）',29.7);
 const below=await change(()=>fill('最终报价（元）',18));
 assert.equal(below.sale.grossProfit,-4);
 await dialog.getByText('折后报价低于工程成本。',{exact:true}).waitFor();
 const margin=await change(()=>fill('目标毛利率（%）',20));
 assert.equal(margin.sale.targetCny,27.5);
 assert.equal(margin.amounts.cny,24.75);
 assert.equal(trials.at(-1).priceOverride,null);
 await expectValue('成本加价率（%）',25);
 await expectValue('最终报价（元）',24.75);
 const larger=await change(()=>fill('数量',200));
 assert.equal(larger.sale.productCny,4950);
 assert.equal(larger.sale.productUsd,618);
 assert.equal(larger.amounts.cost,22);
 await dialog.getByText(/产品小计（200 副）.*4950 元.*618 美元/).waitFor();
 const desktop=page.viewportSize();
 try{
  await page.setViewportSize({width:390,height:844});
  await settle(page);
  await dialog.evaluate(el=>{el.scrollTop=0;});
  for(const label of ['最终报价（美元）','折前单价（元）','成本加价率（%）','折扣优惠（%）']){
   const bounds=await value(label).boundingBox();
   assert(bounds&&bounds.x>=0&&bounds.x+bounds.width<=390,'窄屏报价输入框不可越界');
  }
  await capture(page,'09-trial-mobile');
 }finally{await page.setViewportSize(desktop);}
 await guardDiscard(page,()=>button(dialog,'重置本轮修改').click(),true);
 await expectValue('最终报价（元）',25);
 await expectValue('折扣优惠（%）',0);
 await expectValue('人工费',3);
 await button(dialog,'关闭详情').click();
 await dialog.waitFor({state:'hidden'});
 pass('锁定美元最终报价后正确反推折前单价，汇率变化只影响人民币及毛利，支持低价提示、恢复建议及整轮还原。');
}

async function checkDerived(page){
 const dialog=detailDialog(page),before=trials.length;
 await button(sourceTable(page),second.model).click();
 await tab(dialog,'费用与差异').click();
 await dialog.getByText(/按原成本推算，挂具费未计入/).waitFor();
 assert.equal(await field(dialog,'目标毛利率（%）').inputValue(),'20');
 assert.equal(await field(dialog,'美元汇率').inputValue(),'7');
 await checkAmount(dialog,'人民币报价',[25,25,0]);
 await capture(page,'05-auto');
 const desktop=page.viewportSize();
 try{
  await page.setViewportSize({width:390,height:844});
  await settle(page);
  const bounds=await dialog.boundingBox();
  assert(bounds&&bounds.x>=0&&bounds.x+bounds.width<=390,'窄屏对话框须在视口范围内');
  for(const label of ['美元汇率','目标毛利率（%）']){
   const fieldBounds=await field(dialog,label).boundingBox();
   assert(fieldBounds&&fieldBounds.x>=0&&fieldBounds.x+fieldBounds.width<=390,'窄屏试算字段越界');
  }
  await capture(page,'06-auto-mobile');
 }finally{await page.setViewportSize(desktop);}
 await tab(dialog,'材料单位').click();
 await dialog.getByText(/另有 3 行未定价参考材料/).waitFor();
 await button(dialog,'关闭详情').click();
 await dialog.waitFor({state:'hidden'});
 assert.equal(trials.length,before);
 pass('原价可反推的挂具、毛利和汇率自动带出，标明参考依据，未定价参考材料另行提示。');
}

function checkDraftStorage(before,expectedVersion){
 const after=snapshot(),previous=new Set(before.records.map(row=>row.id));
 assert.deepEqual(after.records.filter(row=>previous.has(row.id)),before.records,
  '保存草稿不应修改任何已有来源、客户、报价、版本或其他业务记录');
 const added=after.records.filter(row=>!previous.has(row.id));
 const data=kind=>added.filter(row=>row.kind===kind).map(row=>JSON.parse(row.data));
 assert.equal(after.revision,before.revision+expectedVersion);
 assert.equal(added.length,1+expectedVersion*2,'只能写入一张核价草稿及每版的快照和审计');
 const drafts=data('ie_quote_source_draft');
 assert.equal(drafts.length,1);
 const [draft]=drafts;
 assert.equal(draft.sourceId,draftSource.id);
 assert.equal(draft.customerAccountId,account.id);
 assert.equal(draft.version,expectedVersion);
 const versions=data('ie_quote_source_revision').sort((a,b)=>a.version-b.version);
 assert.deepEqual(versions.map(row=>row.version),Array.from({length:expectedVersion},(_,i)=>i+1));
 assert(versions.every(row=>row.draftId===draft.id));
 assert.equal(versions.at(-1).id,draft.revisionId);
 const audits=data('audit');
 assert.equal(audits.length,expectedVersion);
 assert(audits.every(row=>row.targetId===draft.id&&row.actorId===draft.updatedById));
 return versions;
}

async function checkSavedDraft(page,outsider,before,writes){
 const dialog=detailDialog(page),save=button(dialog,'保存核价草稿');
 const expectValue=async(label,value)=>assert.equal(await field(dialog,label).inputValue(),String(value),label);
 const status=()=>dialog.getByText('已自动试算',{exact:true}).waitFor();
 const open=async()=>{
  const result=page.waitForResponse(r=>{
   const url=new URL(r.url());
   return url.pathname===listPath&&url.searchParams.get('id')===draftSource.id;
  });
  await button(sourceTable(page),draftSource.model).click();
  const response=await result;
  assert.equal(response.status(),200);
  await status();
  return response.json();
 };
 const close=async()=>{
  await button(dialog,'关闭详情').click();
  await dialog.waitFor({state:'hidden'});
 };
 const saveResponse=()=>page.waitForResponse(r=>new URL(r.url()).pathname===savePath&&r.request().method()==='POST');
 const post=(context,data)=>context.request.post(origin+savePath,{headers:{Origin:origin},data});
 const confirmVersion=async version=>{
  await dialog.getByText('草稿 v'+version,{exact:true}).waitFor();
  await dialog.getByText('已保存，未发布正式报价。',{exact:true}).waitFor();
  assert(await save.isDisabled(),'同一版本未修改时不能重复保存');
 };
 async function checkSavedPrice(){
  await expectValue('单列模具费（元）',140);
  await expectValue('最终报价（美元）',5);
  await expectValue('最终报价（元）',35);
  await checkAmount(dialog,'工程成本',[20,22.2,2.2]);
  for(const [name,value] of [['含模具费合计（元）',3640],['含模具费合计（美元）',520]]){
   const total=dialog.locator('.ieq-source-totals>div').filter({hasText:name}).locator('strong');
   assert.equal(Number((await total.innerText()).replaceAll(',','')),value,name);
  }
 }
 const original=await open();
 assert.equal(original.source.customerAccountId,account.id);
 assert.equal(original.draft,null);
 assert.equal(original.input.priceOverride,null);
 assert.equal(original.trial.amounts.cny,25,'历史人工价不可自动覆盖工程建议价');
 await tab(dialog,'材料单位').click();
 await button(dialog,'核对单位').click();
 assert(await save.isDisabled(),'单位编辑中不可保存不完整输入');
 await button(dialog,'选用单位 个').click();
 await button(dialog,'确认单位').click();
 await trialAfter(page,()=>field(dialog,'第1行材料单价').fill('8'));
 await status();
 await tab(dialog,'费用与差异').click();
 await trialAfter(page,()=>button(dialog,'采用历史单价').click());
 await status();
 const preview=await trialAfter(page,()=>field(dialog,'单列模具费（元）').fill('140'));
 await status();
 await checkSavedPrice();
 assert.equal(preview.pendingUnits,0);
 assert.equal(preview.sale.totalCny,3640);
 assert.equal(preview.sale.totalUsd,520);
 assert.deepEqual(snapshot(),before);
 const release=await holdResponse(page,url=>url.pathname===savePath);
 const pending=saveResponse();
 try{
  await save.click();
  assert(await button(dialog,'保存中…').isDisabled());
  assert(await button(dialog,'关闭详情').isDisabled());
  assert(await field(dialog,'单列模具费（元）').isDisabled());
 }finally{await release();}
 const response=await pending;
 assert.equal(response.status(),200);
 const payload=response.request().postDataJSON(),saved=await response.json();
 assert.deepEqual(Object.keys(payload).sort(),['basisKey','draftVersion','input']);
 assert.equal(payload.draftVersion,0);
 assert.equal(payload.basisKey,original.basisKey);
 assert.equal(saved.draft.version,1);
 assert.deepEqual(saved.input.units.map(({id,unit})=>[id,unit]),[['m2','个']]);
 assert.deepEqual(saved.input.priceOverride,{currency:'USD',unitPrice:5,stage:'final'});
 assert.deepEqual(saved.input.materialEdits,[{id:'m1',basePrice:8}]);
 assert.equal(saved.input.toolingCny,140);
 assert.deepEqual(saved.trial,preview);
 assert.deepEqual(saved.initial,original.initial);
 await confirmVersion(1);
 await checkSavedPrice();
 await dialog.evaluate(el=>{el.scrollTop=0;});
 await capture(page,'10-source-saved');
 const [version1]=checkDraftStorage(before,1);
 assert.deepEqual(version1.input,saved.input);
 assert.deepEqual(version1.trial,preview);
 const afterSave=snapshot();
 assert.equal((await post(outsider,payload)).status(),403);
 const duplicate=await post(page.context(),payload);
 assert.equal(duplicate.status(),200);
 assert.equal((await duplicate.json()).draft.version,1);
 assert.deepEqual(snapshot(),afterSave,'无权限或同一请求重试不能新增版本或审计');
 await close();
 pass('缺少客户 ID 时唯一匹配授权主档，明确采用历史人工价后保存，原件和正式报价不变，重复请求幂等。');

 await page.reload();
 await openEngineeringTools(page);
 await tab(page,'来源核对').click();
 const row=sourceTable(page).locator('tbody tr').filter({hasText:draftSource.model});
 await row.getByText('草稿 v1',{exact:true}).waitFor();
 const reopened=await open();
 assert.equal(reopened.draft.version,1);
 assert.deepEqual(reopened.input,saved.input);
 assert.deepEqual(reopened.trial,preview);
 assert(await save.isDisabled());
 await tab(dialog,'材料单位').click();
 await expectValue('第1行材料单价',8);
 await dialog.getByText('待核单位 0 / 2 行',{exact:true}).waitFor();
 const material=table(dialog,'来源材料单位').locator('tbody tr').nth(1);
 assert.equal(await material.locator('td').nth(6).innerText(),'个','必须在本轮单位列回显已确认单位');
 await button(material,'撤回确认').waitFor();
 await tab(dialog,'费用与差异').click();
 await checkSavedPrice();
 await dialog.locator('.ieq-source-totals').evaluate(el=>el.scrollIntoView({block:'center'}));
 await capture(page,'11-source-reopen');
 await trialAfter(page,()=>button(dialog,'恢复建议价').click());
 await status();
 await expectValue('最终报价（元）',27.75);
 await guardDiscard(page,()=>button(dialog,'重置本轮修改').click(),true);
 await checkSavedPrice();
 await guardDiscard(page,()=>button(dialog,'恢复来源参数').click(),true);
 await status();
 await expectValue('最终报价（元）',25);
 await expectValue('单列模具费（元）',70);
 await dialog.getByText('待核单位 1 / 2 行',{exact:true}).waitFor();
 assert.deepEqual(snapshot(),afterSave,'恢复来源参数须显式保存才生效');
 const resetResponse=saveResponse();
 await save.click();
 const reset=await resetResponse;
 assert.equal(reset.status(),200);
 const version2=await reset.json();
 await confirmVersion(2);
 assert.deepEqual(version2.input,original.initial.input);
 assert.deepEqual(version2.trial,original.initial.trial);
 assert.deepEqual(checkDraftStorage(before,2)[0],version1);
 pass('刷新后草稿单位、材料、单价、模具和双币合计原样回显，已存版本与初始参数可分别恢复，旧快照保留。');

 await trialAfter(page,()=>field(dialog,'人工费').fill('6'));
 await status();
 const competing=await post(page.context(),{
  basisKey:version2.basisKey,draftVersion:2,input:{...version2.input,quantity:200}
 });
 assert.equal(competing.status(),200);
 assert.equal((await competing.json()).draft.version,3);
 const latest=snapshot();
 const conflict=saveResponse();
 await save.click();
 assert.equal((await conflict).status(),409);
 const alert=dialog.getByRole('alert').filter({hasText:'本轮输入已保留'});
 await alert.waitFor();
 await expectValue('人工费',6);
 assert(await save.isDisabled());
 await guardDiscard(page,()=>button(alert,'重新读取').click(),true);
 await dialog.getByText('草稿 v3',{exact:true}).waitFor();
 await tab(dialog,'费用与差异').click();
 await expectValue('数量',200);
 await expectValue('人工费',3);
 await close();
 assert.deepEqual(snapshot(),latest);
 const versions=checkDraftStorage(before,3);
 assert.deepEqual(versions[0],version1);
 assert.deepEqual(versions[1].input,version2.input);
 assert.deepEqual(writes,[savePath,savePath,savePath]);
 pass('真实并发更新后旧版本保存返回冲突，保留本轮输入并阻止重复提交，重新读取得到最新版本，历史和原业务记录未改。');
}

async function checkLibrary(page,outsider,writes){
 const before=snapshot(),writeCount=writes.length,trialCount=trials.length;
 const draftId=before.records.find(row=>row.kind==='ie_quote_source_draft').id;
 const draftUrl=libraryPath+'?'+new URLSearchParams({kind:'draft',id:draftId,version:'1',lineId:''});
 for(const path of [libraryPath,draftUrl]){
  const denied=await outsider.request.get(origin+path);
  assert.equal(denied.status(),403);
  const body=await denied.text();
  for(const secret of [draftId,draftSource.model,draftSource.filename,account.customer,candidateNo]){
   assert(!body.includes(secret),'越权响应不能包含报价库内容');
  }
 }
 const dialog=page.getByRole('dialog',{name:'报价历史详情',exact:true});
 const list=table(page,'历史报价'),search=field(page,'搜索历史报价');
 const drafts=list.locator('tbody tr').filter({hasText:'核价草稿'}).filter({hasText:draftSource.model});
 const history=button(drafts,'历史');
 const versions=n=>button(dialog,'v'+n);
 const listing=page.waitForResponse(r=>new URL(r.url()).pathname===libraryPath&&!new URL(r.url()).search);
 const trigger=tab(page,'报价库');
 await trigger.focus();
 await trigger.press('Enter');
 const reply=await listing;
 assert.equal(reply.status(),200);
 const {items,canReadArchive}=await reply.json();
 assert.equal(typeof canReadArchive,'boolean');
 assert(items.every(row=>!('materials' in row)&&!('fields' in row)&&!('input' in row)));
 assert.equal(items.filter(row=>row.kind==='source').length,39);
 assert.equal(items.filter(row=>row.kind==='engineering'&&row.number===candidateNo).length,2);
 const historyRows=items.filter(row=>row.kind==='draft'&&row.id===draftId).sort((a,b)=>a.version-b.version);
 assert.deepEqual(historyRows.map(row=>[row.version,row.quantity,row.cost,row.cny]),[[1,100,22.2,35],[2,100,20,25],[3,200,20,25]]);
 await list.waitFor();
 await settle(page);
 await capture(page,'12-library');
 await search.fill(additional.at(-1).model);
 await list.getByText(additional.at(-1).model,{exact:true}).first().waitFor();
 await search.fill(draftSource.model);
 await drafts.first().waitFor();
 assert.equal(await drafts.count(),1,'清单只显示草稿的最新版本');
 assert.equal(await list.getByText(additional.at(-1).model,{exact:true}).count(),0);
 await drafts.getByText('v3',{exact:true}).waitFor();
 const choose=async(label,option)=>{
  await field(page,label).click();
  await page.getByRole('option',{name:option,exact:true}).click();
 };
 await choose('筛选报价类别','核价草稿');
 await choose('筛选报价版本','全部版本');
 await drafts.getByText('v1',{exact:true}).waitFor();
 assert.equal(await list.locator('tbody tr').count(),3);
 await choose('筛选报价版本','最新版本');
 await choose('筛选报价类别','全部类别');
 await history.waitFor();
 pass('报价库按权限汇总来源、工程款色和已存草稿，跨页搜索后每张草稿只显示最新版本。');

 async function inspect(version,act){
  const pending=page.waitForResponse(r=>{
   const url=new URL(r.url()),params=url.searchParams;
   return url.pathname===libraryPath&&params.get('kind')==='draft'&&params.get('id')===draftId&&params.get('version')===String(version);
  });
  await act();
  const result=await pending;
  assert.equal(result.status(),200);
  const detail=await result.json();
  assert.deepEqual(detail.row,historyRows[version-1]);
  await dialog.waitFor();
  await versions(version).waitFor();
  assert(await versions(version).isDisabled(),'当前查看的版本应禁用重复选择');
  const materials=table(dialog,'历史材料明细');
  await materials.waitFor();
  const rendered=await materials.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[row.cells[2].innerText,row.cells[4].innerText]));
  assert.deepEqual(rendered,detail.materials.map(item=>[item.unit||'—',String(item.basePrice)]),'回显的材料必须与选中版本相符');
  assert.equal(await dialog.getByRole('button',{name:/保存|采用|编辑|提交/}).count(),0);
  await settle(page);
  return detail;
 }
 await history.focus();
 const latest=await inspect(3,()=>history.press('Enter'));
 assert.equal(latest.row.quantity,200);
 const firstVersion=await inspect(1,()=>versions(1).click());
 assert.equal(firstVersion.materials[0].basePrice,8);
 assert.equal(firstVersion.materials[1].unit,'个');
 assert.equal(firstVersion.fields.find(field=>field.label==='总额（元）')?.value,3640);
 assert.equal(firstVersion.fields.find(field=>field.label==='总额（美元）')?.value,520);
 await dialog.evaluate(el=>{el.scrollTop=0;});
 await capture(page,'13-library-history');
 const desktop=page.viewportSize();
 try{
  await page.setViewportSize({width:390,height:844});
  await settle(page);
  const bounds=await dialog.boundingBox();
  assert(bounds&&bounds.x>=0&&bounds.x+bounds.width<=390,'历史详情在手机宽度不可越界');
  await capture(page,'14-library-mobile');
 }finally{await page.setViewportSize(desktop);}
 const secondVersion=await inspect(2,()=>versions(2).click());
 assert.equal(secondVersion.materials[0].basePrice,6);
 assert.equal(secondVersion.materials[1].unit,'');
 assert.equal(secondVersion.fields.find(field=>field.label==='单列模具费（元）')?.value,70);
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 await settle(page);
 assert(await history.evaluate(element=>element===document.activeElement),'Esc 关闭后焦点应回到历史入口');
 pass('从键盘打开最新草稿，可切换原有 v1 和 v2，原单价、单位、单列费及总额按各版回显，Esc 正确归焦。');

 const source=list.locator('tbody tr').filter({hasText:draftSource.model}).filter({hasText:'来源原价'});
 const delayed=url=>url.pathname===libraryPath&&url.searchParams.get('kind')==='source'&&url.searchParams.get('id')===draftSource.id;
 const release=await holdResponse(page,delayed);
 try{
  const requested=page.waitForRequest(r=>delayed(new URL(r.url())));
  await button(source,'查看详情').click();
  await requested;
  await dialog.waitFor();
  await button(dialog,'关闭').last().click();
  await dialog.waitFor({state:'hidden'});
  await tab(page,'来源核对').click();
  await sourceTable(page).waitFor();
 }finally{await release();}
 assert.equal(await dialog.count(),0,'离开报价库后，迟到的详情不能重新打开窗口');
 assert.equal(writes.length,writeCount);
 assert.equal(trials.length,trialCount);
 assert.deepEqual(snapshot(),before,'查看历史不能修改任何业务记录或版本');
 pass('关闭加载中的历史详情后切页，迟到响应不重开窗口，浏览与版本切换均未触发试算或写入。');
}

async function checkSupplierPrices(page,outsider,before,writes){
 const initial=snapshot(),writeCount=writes.length;
 const dialog=detailDialog(page),comparison=page.getByRole('dialog',{name:'供应商比价',exact:true});
 await field(page,'搜索报价来源').fill(draftSource.model);
 await button(sourceTable(page),draftSource.model).click();
 await dialog.getByText('草稿 v3',{exact:true}).waitFor();
 await tab(dialog,'材料单位').click();
 const price=field(dialog,'第1行材料单价');
 assert.equal(await price.inputValue(),'6');
 const pending=page.waitForResponse(r=>new URL(r.url()).pathname===lookupPath&&r.request().method()==='POST');
 await button(dialog,'第1行材料查价').click();
 const response=await pending;
 assert.equal(response.status(),200);
 const body=response.request().postDataJSON();
 assert.equal(body.customerAccountId,account.id);
 assert.equal(body.lines[0].code,material.materialCode);
 assert.equal(body.lines[0].unit,'件');
 const {items}=await response.json();
 assert.deepEqual(items.map(item=>[item.id,item.netPrice,item.factor,item.recommended]),[
  [supplierOffers[0].id,5,0.5,false],[supplierOffers[1].id,6,0.5,true]
 ]);
 const denied=await outsider.request.post(origin+lookupPath,{headers:{Origin:origin},data:body});
 assert.equal(denied.status(),403);
 const deniedBody=await denied.text();
 for(const offer of supplierOffers)assert(!deniedBody.includes(offer.supplier));
 const candidates=table(comparison,'供应商比价结果').locator('tbody tr');
 await candidates.nth(1).waitFor();
 assert.equal(await candidates.count(),2);
 assert((await candidates.first().innerText()).includes(supplierOffers[0].supplier));
 await settle(page);
 await capture(page,'15-supplier-compare');
 const desktop=page.viewportSize();
 try{
  await page.setViewportSize({width:390,height:844});
  await settle(page);
  const bounds=await comparison.boundingBox();
  assert(bounds&&bounds.x>=0&&bounds.x+bounds.width<=390);
  const cards=comparison.locator('[aria-label="供应商价格卡片"]');
  await cards.getByText('未税 ¥ 5 / 件',{exact:true}).waitFor();
  await cards.getByText('未税 ¥ 6 / 件',{exact:true}).waitFor();
  await capture(page,'18-supplier-mobile');
  await cards.locator('summary').first().click();
  await cards.getByText('13%',{exact:true}).first().waitFor();
  await button(comparison,'表格筛选').click();
  await table(comparison,'供应商比价结果').waitFor();
  await button(comparison,'返回比价').click();
 }finally{await page.setViewportSize(desktop);}
 const trial=await trialAfter(page,()=>button(candidates.first(),'采用').click());
 await comparison.waitFor({state:'hidden'});
 await dialog.getByText('已自动试算',{exact:true}).waitFor();
 assert.equal(await price.inputValue(),'5');
 assert.equal(trial.amounts.cost,18.9);
 assert.deepEqual(snapshot(),initial,'比价和试算不应修改资料');
 const committed=page.waitForResponse(r=>new URL(r.url()).pathname===savePath&&r.request().method()==='POST');
 await button(dialog,'保存核价草稿').click();
 const saved=await committed;
 assert.equal(saved.status(),200);
 const result=await saved.json();
 const edit=result.input.materialEdits.find(row=>row.id===material.id);
 assert.equal(edit.basePrice,5);
 assert.equal(edit.offer.id,supplierOffers[0].id);
 assert.equal(edit.offer.version,1);
 assert.equal(edit.offer.priceSource,items[0].priceSource);
 assert.deepEqual(result.trial,trial);
 await dialog.getByText('草稿 v4',{exact:true}).waitFor();
 await button(dialog,'关闭详情').click();
 await dialog.waitFor({state:'hidden'});
 const stored=checkDraftStorage(before,4).at(-1);
 assert.deepEqual(stored.input,result.input);
 const detail=await page.context().request.get(origin+listPath+'?id='+encodeURIComponent(draftSource.id));
 assert.equal(detail.status(),200);
 const reopened=await detail.json();
 assert.equal(reopened.draft.version,4);
 assert.deepEqual(reopened.input,stored.input);
 assert.deepEqual(reopened.trial,trial);
 assert.deepEqual(writes.slice(writeCount),[savePath]);
 pass('供应商专价限授权员工，左右件按对折算未税价，手工选低价联动成本，保存后单价、来源和版本均可回读。');

 const afterSave=snapshot();
 await tab(page,'价格速查').click();
 const search=field(page,'搜索价格与工艺库'),catalog=table(page,'价格与工艺库');
 await field(page,'按客户筛选价格').fill(account.customerCode);
 await page.getByRole('option',{name:account.customerCode+' · '+account.customer,exact:true}).click();
 await search.fill('SYN-UNMATCHED');
 await page.getByText('匹配 0 / 2 项',{exact:true}).waitFor();
 await search.fill('SYN-100');
 await page.getByText('匹配 2 / 2 项',{exact:true}).waitFor();
 for(const offer of supplierOffers)await catalog.getByText(offer.supplier,{exact:true}).waitFor();
 await settle(page);
 await capture(page,'16-supplier-library');
 assert.deepEqual(snapshot(),afterSave);
 pass('价格速查按客户和规范化物料编码搜索，空结果可恢复，两家原币含税报价均可查，浏览不写记录。');
}

async function checkEngineeringPrices(page){
 const workbench=page.locator('.ieq-workspace'),sheet=workbench.locator('.ieq-sheet');
 const batch=page.getByRole('dialog',{name:'批量补齐空价',exact:true});
 const prices=()=>Promise.all([1,2,3].map(n=>field(sheet,'材料'+n+'基价').inputValue()));
 const post=async(pathname,act)=>{
  const pending=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===pathname);
  await act();
  const response=await pending;
  assert.equal(response.status(),200,pathname+' 应成功');
  return response.json();
 };
 const save=async(version,values)=>{
  const saved=await post('/api/workspace/ie-quote-save',()=>button(workbench,'保存草稿').click());
  await workbench.getByText('当前记录 · v'+version,{exact:true}).waitFor();
  const response=await page.context().request.get(origin+'/api/workspace/ie-quote?id=syn-quote');
  assert.equal(response.status(),200);
  const {quote}=await response.json();
  assert.equal(quote.version,version);
  const rows=quote.lines[0].materials;
  assert.deepEqual(rows,saved.quote.lines[0].materials);
  assert.deepEqual(rows.map(r=>r.basePrice),values);
  assert.equal(rows[2].priceSource,'合成人工核定价');
  assert.equal(quote.lines[1].materials.length,0);
  return rows;
 };
 await tab(workbench,'工程复核').click();
 await workbench.locator('.ieq-quote-item').filter({hasText:candidateNo}).click();
 await field(sheet,'材料1基价').waitFor();
 assert.deepEqual(await prices(),['','','8']);
 const before=snapshot();
 const result=await post(lookupPath,()=>button(sheet,'批量补齐空价（2）').click());
 assert.deepEqual(result.items.map(item=>[item.index,item.id,item.netPrice]),[[0,supplierOffers[1].id,6],[1,supplierOffers[1].id,6]]);
 await button(batch,'采用 2 行').waitFor();
 await settle(page);
 await capture(page,'17-engineering-supplier-batch');
 const preview=await post('/api/workspace/ie-quote-preview',()=>button(batch,'采用 2 行').click());
 await batch.waitFor({state:'hidden'});
 assert.deepEqual(await prices(),['6','6','8']);
 assert.equal(preview.costs.lines[0].material,20);
 assert.equal(preview.costs.lines[0].materialWithLoss,22);
 assert.deepEqual(snapshot(),before,'批量比价和试算不应写入资料');
 const rows=await save(2,[6,6,8]);
 assert.deepEqual(rows.slice(0,2).map(r=>[r.materialCode,r.catalogId,r.catalogVersion]),[
  ['SYN-100-L',supplierOffers[1].id,1],['SYN-100-R',supplierOffers[1].id,1]
 ]);
 assert.equal(rows[2].catalogId,'');
 pass('工程核价批量补齐两行空价，同规格取适用的最高未税价，保留左右件编码和手填价，试算后保存回读目录版本。');
 const manual=await post('/api/workspace/ie-quote-preview',()=>field(sheet,'材料1基价').fill('7'));
 assert.equal(manual.costs.lines[0].material,21);
 assert(await button(sheet,'批量补齐空价（0）').isDisabled());
 const updated=await save(3,[7,6,8]);
 assert.equal(updated[0].catalogId,'');
 assert.equal(updated[0].catalogVersion,null);
 assert.match(updated[0].priceSource,/^人工调整，参考 /);
 assert.deepEqual(updated.slice(1),rows.slice(1));
 assert.deepEqual(await prices(),['7','6','8']);
 pass('工程材料手改基价仅解除当前行的目录引用，旧手填价和其他已选价格保留，再次保存后回读一致。');
}

async function checkDeskOperations(engineer){
 const {checkDeskProcess}=await import('../tests/helpers/ie-desk-process-browser.mjs');
 const {checkDeskRfq}=await import('../tests/helpers/ie-desk-rfq-browser.mjs');
 const {checkDeskBom}=await import('../tests/helpers/ie-desk-bom-browser.mjs');
 const scenarios=[[8,checkDeskRfq],[12,checkDeskProcess],[16,checkDeskBom]];
 for(const [index,run] of scenarios){
  const page=await engineer.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.goto(origin+'/ie-quotes?tab=desk');
   await page.locator('.desk-product').waitFor();
   const model=additional[index].model;
   await page.locator('.desk-model').fill(model);
   await page.getByRole('option',{name:model,exact:true}).click();
   await page.locator('.desk-product').waitFor();
   assert.equal(await page.locator('.desk-model').inputValue(),model);
   await run({page,button,pass,capture,loginSupplier:n=>login(browser,'source_srm_'+n)});
  }catch(error){
   await capture(page,'desk-failure-'+index).catch(()=>{});
   throw error;
  }finally{await page.close();}
 }
}

let server,browser;
try{
 await seed();
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{windowsHide:true,stdio:'ignore'});
 let ready=false;
 for(let i=0;i<100&&server.exitCode===null;i++){
  try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}
  await delay(100);
 }
 assert(ready,'未启动合成测试服务。');
 const {chromium}=await import(playwright);
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel:'msedge'}),args:['--no-proxy-server']});
 const engineer=await login(browser,'source_ie'),outsider=await login(browser,'source_other');
 const page=await engineer.newPage();
 page.on('pageerror',error=>errors.push(error.message));
 const writes=[];
 page.on('request',request=>{
  const {pathname,searchParams}=new URL(request.url());
  if(pathname===listPath&&request.method()==='GET'&&searchParams.has('id'))detailIds.push(searchParams.get('id'));
  if(request.method()!=='POST'||!pathname.startsWith('/api/workspace/'))return;
  if(pathname===previewPath)trials.push(request.postDataJSON());
  else if(pathname.startsWith('/api/workspace/ie-')&&pathname!==lookupPath)writes.push(pathname);
 });
 await page.goto(origin+'/personal-tasks');
 const toggle=page.locator('[data-department-id="engineering"] .department-navigation-toggle');
 await toggle.waitFor();
 if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 await checkDeskTab(page,engineer);
 await page.goto(origin+'/ie-quotes');
 await page.waitForURL(origin+'/ie-quotes?tab=desk');
 await openEngineeringTools(page);
 await tab(page,'来源核对').waitFor();
 assert.equal(await page.getByText('导入报价草稿',{exact:true}).count(),0);
 assert.equal(await page.getByText('新建工程报价',{exact:true}).count(),0);
 detailIds.length=0;
 assert.match(await page.evaluate(()=>navigator.userAgent),/Edg\//,'请使用 Microsoft Edge。');
 const before=snapshot();
 await checkAccess(outsider);
 await checkList(page);
 assert.equal(trials.length,0,'清单和筛选不应触发试算');
 await checkDelayedDetail(page);
 await checkUnits(page);
 await checkPricing(page);
 await checkFailureAndReset(page);
 await checkStalePreview(page);
 await checkInvalidated(page);
 await checkDerived(page);
 assert.deepEqual(detailIds,[second.id,first.id,first.id,second.id]);
 assert.deepEqual(trials.map(trial=>trial.fx),[7,8,10,10,5,10,9],'核对每次改价、重试、迟到及版本变更对应的请求');
 await checkManualTrial(page);
 assert.deepEqual(errors,[]);
 assert.deepEqual(writes,[]);
 assert.deepEqual(snapshot(),before,'来源核对不应写入任何业务记录或改变工作区版本');
 pass('整个核对过程未提交业务写入，SQLite 全部记录与工作区版本保持一致，页面无运行错误。');
 await checkSavedDraft(page,outsider,before,writes);
 await checkLibrary(page,outsider,writes);
 await checkSupplierPrices(page,outsider,before,writes);
 await checkEngineeringPrices(page);
 await checkDeskOperations(engineer);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({passed:checks.length,shots:views,browser:browser.version(),details:detailIds.length,previewPosts:trials.length}));
}catch(error){
 const page=browser?.contexts()[0]?.pages()[0];
 if(page?.url().startsWith(origin+'/ie-quotes'))await capture(page,'failure').catch(()=>{});
 throw error;
}finally{
 await browser?.close();
 if(server&&server.exitCode===null){
  const exited=new Promise(resolve=>server.once('exit',resolve));
  server.kill();
  await exited;
 }
}
