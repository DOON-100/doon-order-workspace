import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {sourceFixture} from '../tests/helpers/ie-quote-source-fixture.mjs';

const output=await fs.realpath('test-output');
const dist=await fs.realpath(process.env.DOON_BUILD_DIR||'test-output/customer-quote-build');
assert(dist.startsWith(output+path.sep),'请指定 test-output 下的测试构建。');
const playwright=process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright';
const executablePath=process.env.DOON_CHROMIUM_PATH;
const listener=createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
assert(![8787,8797].includes(port));
const origin='http://127.0.0.1:'+port;
const root=await fs.mkdtemp(path.join(output,'customer-srm-history-'));
for(const key of Object.keys(process.env))if(/^(DOON_|SMTP_|IE_MAIL_)/i.test(key))delete process.env[key];
Object.assign(process.env,{
 DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_DATA_DIR:root,DOON_BUILD_DIR:dist,DOON_SERVER_MODE:'internal',
 DOON_NO_AUTO_BACKUP:'1',DOON_STUDIO_SCHEDULES_ENABLED:'0',DOON_IE_MAIL_ENABLED:'0',DOON_MES_SYNC_ENABLED:'0',
 DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0'
});
const initial=randomUUID();
const customer={id:'history-customer',kind:'customer_account',customerCode:'SYN-HISTORY',customer:'合成历史客户',
 active:true,salesMemberIds:[],serviceMemberIds:[],salesName:'',serviceName:'',pmcName:'',version:1};
const sources=['A','B'].map(letter=>{
 const source=sourceFixture(customer,{id:'history-source-'+letter,model:'SYN-MODEL-'+letter,color:'C-'+letter});
 Object.assign(source.materials[1],{unitStatus:'confirmed',unit:'个',candidateUnit:'',alternateUnit:''});
 return source;
});
const suppliers=['甲','乙'].map((label,index)=>({
 id:'history-supplier-'+index,kind:'supplier',name:'合成供应商'+label,quoteCode:'SYN-VENDOR-'+index,active:true
}));
async function seed(){
 const {db,dataDir,transaction,saveRecords}=await import(pathToFileURL(path.join(dist,'runtime.mjs')));
 try{
  assert.equal(dataDir,root);
  const {createAccount}=await import(pathToFileURL(path.join(dist,'auth.mjs')));
  const member=async(username,role='production',extra={})=>(await createAccount({
   username,name:'合成'+username,role,password:initial,...extra
  },null,{owner:role==='admin'})).memberId;
  const policy={kind:'ie_quote_policy',id:'history-policy',version:1,finalApproverMemberId:await member('history_admin','admin'),
   engineerMemberId:await member('history_ie'),reviewerMemberId:await member('history_review')};
  transaction(()=>saveRecords([customer,policy,...sources,...suppliers]));
  for(const [i,supplier] of suppliers.entries())await member('supplier_'+i,'supplier',{supplierId:supplier.id,srmQuote:true});
 }finally{db.close();}
}

const historyPath='/api/workspace/customer-srm-history';
const historyUrl=origin+historyPath;
const pageUrl=origin+'/customer-quotes';
const button=(where,name)=>where.getByRole('button',{name,exact:true});
async function api(context,route,data){
 const url=origin+'/api/'+route;
 const response=data===undefined?await context.request.get(url):await context.request.post(url,{headers:{Origin:origin},data});
 assert.equal(response.status(),200,route+' 请求失败（'+response.status()+'）');
 return response.json();
}
async function login(browser,username){
 const context=await browser.newContext({locale:'zh-CN',viewport:{width:1500,height:980}});
 context.setDefaultTimeout(15000);
 await api(context,'auth/login',{username,password:initial});
 await api(context,'auth/password',{currentPassword:initial,password:randomUUID()});
 return context;
}
async function publish(admin,source,supplier){
 const detail=await api(admin,'workspace/ie-quote-sources?id='+encodeURIComponent(source.id));
 const row=source.materials[0];
 return api(admin,'workspace/ie-srm-publish',{
  sourceId:source.id,sourceVersion:source.version,basisKey:detail.basisKey,draftVersion:0,staffDraftVersion:0,
  token:randomUUID(),title:'样品配件询价',deadline:new Date(Date.now()+86400000).toISOString(),
  tax:13,freight:'供方承担',leadStart:'订单确认',note:'',
  items:[{materialId:row.id,name:'合成铰链',spec:'左右各一件',unit:row.unit,qty:500,requirement:'外观无划痕'}],
  recipients:[{supplierId:supplier.id,lines:[{materialId:row.id,fileIds:[]}]}]
 });
}
async function answer(context,publication,submit){
 const {invitations}=await api(context,'workspace/srm-data');
 const invitation=invitations.find(entry=>entry.rfqNo===publication.rfqNo);
 assert(invitation);
 const {id,version,quoteVersion,prices}=invitation;
 return api(context,submit?'workspace/srm-submit':'workspace/srm-save',{
  id,version,quoteVersion,token:randomUUID(),
  prices:prices.map(({id})=>({id,unitPrice:11.3,moldFee:0,moq:200,leadDays:14,note:submit?'首批分两次交货':'未交草稿不公开'}))
 });
}

async function exercise(browser){
 const admin=await login(browser,'history_admin');
 const vendorA=await login(browser,'supplier_0'),vendorB=await login(browser,'supplier_1');
 assert.equal((await vendorA.request.get(historyUrl)).status(),403);
 const quoteNo='SYNTHETIC-CUSTOMER-ONLY';
 await api(admin,'workspace/customer-quote-save',{
  customerAccountId:customer.id,customerName:customer.customer,customerCode:customer.customerCode,
  companyZh:'合成报价公司',companyEn:'Synthetic Company',quoteNo,quoteDate:'2026-12-10',validUntil:'2026-12-31',
  currency:'USD',terms:[],reviewNotes:[],lines:[{id:'line',model:'CUSTOMER-ONLY',descriptionZh:'合成镜架',
   descriptionEn:'Synthetic frame',quantity:300,unitPrice:30,toolingFee:0}]
 });
 const first=await publish(admin,sources[0],suppliers[0]);
 await answer(vendorA,first,false);
 assert.deepEqual((await api(admin,'workspace/customer-srm-history')).rows,[]);
 const page=await admin.newPage();
 const errors=[],writes=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{
  const {pathname}=new URL(request.url());
  if(request.method()!=='GET'&&/^\/api\/workspace\/(customer-(?:srm|quote)|(?:ie-)?srm)/.test(pathname))writes.push(pathname);
 });
 const heading=page.getByRole('heading',{name:/供应商报价历史/});
 const search=page.getByLabel('搜索供应商报价',{exact:true});
 await page.goto(pageUrl);
 await heading.waitFor();
 await page.getByText('暂无供应商报价',{exact:true}).waitFor();
 assert.doesNotMatch(await page.locator('body').innerText(),/未交草稿不公开|SYNTHETIC-CUSTOMER-ONLY/);
 await button(page,'对客报价单').click();
 await page.getByRole('heading',{name:'客户报价 · 同一份数据，双语呈现',exact:true}).waitFor();
 await page.getByLabel('报价列表').getByRole('button').filter({hasText:quoteNo}).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('tab'),'documents');
 console.log('PASS 默认历史表不包含旧对客报价和供应商草稿，对客单据可单独查阅');

 const sentA=await answer(vendorA,first,true);
 const second=await publish(admin,sources[1],suppliers[1]);
 const sentB=await answer(vendorB,second,true);
 const history=await api(admin,'workspace/customer-srm-history');
 assert.equal(history.rows.length,2);
 for(const [index,sent] of [sentA,sentB].entries()){
  const row=history.rows.find(row=>row.receiptNo===sent.receipt.receiptNo);
  assert.equal(row?.company,suppliers[index].name);
  assert.equal(row.model,sources[index].model);
  assert.equal(row.moldFee,0);
  assert.equal(row.unitPrice,11.3);
  assert.equal(row.netPrice,10);
 }
 await button(page,'供应商报价历史').click();
 await heading.waitFor();
 const receiptA=button(page,sentA.receipt.receiptNo),receiptB=button(page,sentB.receipt.receiptNo);
 await receiptA.waitFor();
 await receiptB.waitFor();
 await search.fill(sources[0].model);
 await receiptB.waitFor({state:'hidden'});
 assert(await receiptA.isVisible());
 await search.fill('SYN-NO-SUCH-ORDER');
 await page.getByText('没有匹配的报价',{exact:true}).waitFor();
 await search.fill(suppliers[1].name);
 await receiptB.waitFor();
 assert.equal(await receiptA.count(),0);
 await receiptB.press('Enter');
 const dialog=page.getByRole('dialog',{name:'报价明细'});
 await dialog.waitFor();
 const text=await dialog.innerText();
 for(const value of [sentB.receipt.receiptNo,second.rfqNo,sources[1].model,suppliers[1].name,'首批分两次交货']){
  assert(text.includes(value),'明细缺少 '+value);
 }
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 await page.locator('button:focus').filter({hasText:sentB.receipt.receiptNo}).waitFor();
 await page.getByRole('combobox',{name:'报价来源'}).click();
 await page.getByRole('option',{name:'手工回价'}).click();
 await page.getByText('没有匹配的报价',{exact:true}).waitFor();
 await button(page,'清空筛选').click();
 await receiptA.waitFor();
 assert.equal(await search.inputValue(),'');
 console.log('PASS 两款不同供应商的正式报价自动汇总，搜索款号和供应商、键盘打开回执、Esc 关闭明细');

 const match=url=>url.pathname===historyPath;
 const paused=Promise.withResolvers();
 const fail=async route=>{
  await paused.promise;
  await route.fulfill({status:503,json:{error:'合成收件读取失败'}});
 };
 await page.route(match,fail);
 try{
  await button(page,'刷新').click();
  await page.getByText('正在读取供应商报价…',{exact:true}).waitFor();
  assert.equal(await receiptA.count(),0);
 }finally{paused.resolve();}
 await page.getByText(/合成收件读取失败/).first().waitFor();
 assert.equal(await receiptA.count(),0);
 await page.unroute(match,fail);
 await button(page,'重新读取').click();
 await receiptB.waitFor();
 await page.setViewportSize({width:390,height:844});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(writes,[]);
 assert.deepEqual(errors,[]);
 assert.deepEqual(await api(admin,'workspace/customer-srm-history'),history);
 console.log('PASS 读取失败不显示旧回价，重试恢复，手机宽度无整页横向溢出，查看过程无业务写入');
}

let server,browser;
try{
 await seed();
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{stdio:'ignore',windowsHide:true});
 let ready=false;
 for(let attempt=0;attempt<150&&server.exitCode===null;attempt++){
  try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}
  await delay(100);
 }
 assert(ready,'合成测试服务未就绪。');
 const {chromium}=await import(playwright);
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel:'chrome'}),args:['--no-proxy-server']});
 await exercise(browser);
}finally{
 await browser?.close();
 if(server&&server.exitCode===null){
  const done=new Promise(resolve=>server.once('exit',resolve));
  server.kill();
  await done;
 }
 if(path.dirname(root)===output&&path.basename(root).startsWith('customer-srm-history-')&&await fs.realpath(root)===root)
  await fs.rm(root,{recursive:true,maxRetries:3});
}
