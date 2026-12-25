import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {sourceFixture} from '../tests/helpers/ie-quote-source-fixture.mjs';

const output=await fs.realpath('test-output');
const dist=await fs.realpath(process.env.DOON_BUILD_DIR||'test-output/ie-source-build');
assert(dist.startsWith(output+path.sep),'请指定 test-output 下的合成测试构建。');
const playwright=process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright';
const executablePath=process.env.DOON_CHROMIUM_PATH;
const root=await fs.mkdtemp(path.join(output,'desk-management-'));
const cleanup=process.env.DOON_TEST_CLEANUP==='1';
const listener=createServer();
await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
assert(![8787,8797].includes(port));
const origin='http://127.0.0.1:'+port;
for(const k of Object.keys(process.env))if(/^DOON_/i.test(k))delete process.env[k];
Object.assign(process.env,{
 DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_DATA_DIR:root,DOON_BUILD_DIR:dist,
 DOON_SERVER_MODE:'internal',DOON_REVIEW_MODE:'0',DOON_NO_AUTO_BACKUP:'1',DOON_STUDIO_SCHEDULES_ENABLED:'0',
 DOON_IE_MAIL_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',
 DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_MES_SYNC_ENABLED:'0'
});
const password=randomUUID(),username='desk_admin';
const customer={id:'synthetic-desk-customer',kind:'customer_account',customerCode:'SYN-01',customer:'合成报价客户',
 active:true,salesMemberIds:[],serviceMemberIds:[]};
const source=sourceFixture(customer,{rackIncluded:false});
Object.assign(source.materials[1],{unitStatus:'confirmed',unit:'个',candidateUnit:'',alternateUnit:''});
async function seed(){
 const {db,dataDir,transaction,saveRecords}=await import(pathToFileURL(path.join(dist,'runtime.mjs')));
 try{
  assert.equal(dataDir,root);
  const {createAccount}=await import(pathToFileURL(path.join(dist,'auth.mjs')));
  const member=async(username,name,role='production')=>(
   await createAccount({username,name,role,password},null,{owner:role==='admin'})
  ).memberId;
  const policy={id:'synthetic-desk-policy',kind:'ie_quote_policy',version:1,
   finalApproverMemberId:await member(username,'合成管理员','admin'),engineerMemberId:await member('desk_ie','合成工程师'),
   reviewerMemberId:await member('desk_review','合成复核员')};
  transaction(()=>saveRecords([customer,policy,source]));
 }finally{db.close();}
}

const button=(where,name)=>where.getByRole('button',{name,exact:true});
const field=(where,name)=>where.getByLabel(name,{exact:true});
async function exercise(context){
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const result=async(action,start)=>{
  const [response]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/workspace/'+action&&r.request().method()==='POST'),start()]);
  const body=await response.json();
  assert.equal(response.status(),200,body.error??action);
  return body;
 };
 const manage=(where,name)=>result('ie-desk-manage',()=>button(where,name).click());
 const desk=page.locator('.ie-desk:not(.desk-dialog)').first();
 const tabs=desk.locator('.desk-tabs'),picks=desk.locator('.desk-picks');
 const dialog=page.getByRole('dialog');
 const auto=field(desk,'自动保存'),margin=field(desk,'目标毛利率（%）');
 const saveUrl=origin+'/api/workspace/ie-quote-source-save';
 let saves=0;
 page.on('request',r=>{if(r.url()===saveUrl&&r.method()==='POST')saves++;});
 const active=async(model,color)=>{
  await desk.locator('.desk-product-id').filter({hasText:model}).filter({hasText:color}).waitFor();
  assert.equal(page.url(),origin+'/ie-quotes?tab=desk');
 };
 await page.goto(origin+'/ie-quotes?tab=desk');
 await active(source.model,source.color);
 assert(await auto.isChecked());
 await button(desk,'新建报价').click();
 await dialog.getByPlaceholder('度昂款号').fill('SYN-CREATED');
 await manage(dialog,'创建报价');
 await active('SYN-CREATED','C1');
 await field(picks,'款号').selectOption({label:source.model});
 await active(source.model,source.color);
 console.log('PASS 新建报价后留在原工作台，可直接切换同客户款号');

 await button(tabs,'图纸与资料').click();
 await button(desk,'编辑资料').click();
 await field(desk,'客户颜色及工艺要求').fill('合成配色说明');
 await field(desk,'CAD 图号').fill('D-NEXT');
 await manage(desk,'保存资料');
 await button(desk,'编辑资料').waitFor();
 assert.equal(await field(desk,'CAD 图号').inputValue(),'D-NEXT');
 await button(tabs,'核价总览').click();
 await desk.getByRole('heading',{name:'合成配色说明'}).waitFor();
 await button(picks,'新增配色').click();
 assert.equal(await dialog.locator('select:disabled').inputValue(),customer.id);
 await dialog.getByRole('textbox',{name:'新色号'}).fill(source.color);
 await button(dialog,'创建配色').click();
 await dialog.getByRole('alert').filter({hasText:'重复'}).waitFor();
 await button(dialog,'连续新增三个').click();
 const colors=await manage(dialog,'创建配色');
 assert.equal(colors.ids.length,3);
 await active(source.model,'C02');
 await desk.getByRole('heading',{name:'合成配色说明'}).waitFor();
 console.log('PASS 资料修改持久化，重复色号被拦截，新增三色后自动打开第一个新色');

 assert.equal(saves,0);
 const saved=await result('ie-quote-source-save',async()=>{
  await margin.fill('26');
  await margin.fill('27');
 });
 assert.equal(saved.input.marginPercent,27);
 await button(desk,'已保存').waitFor();
 assert(await margin.evaluate(field=>field===document.activeElement),'自动保存后应能继续输入');
 assert.equal(saves,1);
 console.log('PASS 自动保存默认开启，浏览不写入，连续修改毛利率只保存最后一次输入');
 await button(desk,'同步同款成本').click();
 await dialog.getByRole('checkbox',{name:'目标毛利率'}).check();
 await button(dialog,'全部选择').click();
 const sync=await manage(dialog,'确认同步到 3 个配色');
 assert.equal(sync.ids.length,3);
 await active(source.model,'C02');
 for(const id of sync.ids){
  const r=await context.request.get(origin+'/api/workspace/ie-quote-sources?id='+encodeURIComponent(id));
  assert.equal(r.status(),200);
  assert.equal((await r.json()).input.marginPercent,27);
 }
 await button(desk,'报价版本').click();
 await dialog.getByText('核价草稿 v2').waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 assert.equal(saves,1);
 console.log('PASS 保存毛利率、多色同步及逐条回读，查看历史版本后可按 Esc 返回');

 await button(tabs,'图纸与资料').click();
 await button(desk,'复制为其他款号').click();
 await dialog.getByPlaceholder('度昂款号').fill('SYN-COPY');
 const copy=await manage(dialog,'创建报价');
 await active('SYN-COPY','C02');
 assert.equal(await field(desk,'目标毛利率（%）').inputValue(),'27');
 await button(desk,'数据管理').click();
 page.once('dialog',prompt=>void prompt.accept());
 await manage(dialog,'删除当前配色 · SYN-COPY C02');
 await desk.locator('.desk-product-id').waitFor();
 assert.equal((await context.request.get(origin+'/api/workspace/ie-quote-sources?id='+copy.ids[0])).status(),403);
 await button(desk,'数据管理').click();
 await dialog.getByText(/已删除配色（1）/).click();
 await manage(dialog,'恢复配色');
 await active('SYN-COPY','C02');
 assert.equal(await field(desk,'目标毛利率（%）').inputValue(),'27');
 console.log('PASS 跨款复制保留成本，管理员删除后不可直接访问，恢复后保留原有资料');
 await page.route(saveUrl,route=>route.fulfill({status:503,json:{error:'合成保存失败'}}),{times:1});
 await margin.fill('28');
 await desk.getByRole('alert').filter({hasText:'合成保存失败'}).waitFor();
 assert.equal(await margin.inputValue(),'28');
 await delay(3000);
 assert.equal(saves,2);
 await auto.uncheck();
 await margin.fill('29');
 await button(desk.locator('.desk-feedback'),'保存核价草稿').waitFor();
 await delay(3000);
 assert.equal(saves,2);
 const manual=await result('ie-quote-source-save',()=>button(desk.locator('.desk-team'),'保存核价草稿').click());
 assert.equal(manual.input.marginPercent,29);
 assert.equal(saves,3);
 console.log('PASS 自动保存失败保留输入且不反复重试，关闭后可手动保存');
 assert.deepEqual(errors,[]);
}
let server,browser;
try{
 await seed();
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{windowsHide:true,stdio:'ignore'});
 let ready=false;
 for(let i=0;i<120&&server.exitCode===null;i++){
  try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}
  await delay(100);
 }
 assert(ready,'合成测试服务未就绪。');
 const {chromium}=await import(playwright);
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel:'msedge'}),args:['--no-proxy-server']});
 const context=await browser.newContext({viewport:{width:1536,height:1050},locale:'zh-CN'});
 context.setDefaultTimeout(15000);
 async function auth(action,data){
  const response=await context.request.post(origin+'/api/auth/'+action,{headers:{Origin:origin},data});
  assert.equal(response.status(),200,'合成账号登录异常');
 }
 await auth('login',{username,password});
 await auth('password',{currentPassword:password,password:randomUUID()});
 try{await exercise(context);}
 catch(error){
  const page=context.pages()[0];
  if(page&&page.url().startsWith(origin+'/')){
   console.error('当前合成测试视图',new URL(page.url()).pathname,
    (await page.locator('[role="dialog"],[role="alert"]').allTextContents()).join(' / ').slice(0,250));
  }
  throw error;
 }
}finally{
 await browser?.close();
 if(server&&server.exitCode===null){
  const exited=new Promise(resolve=>server.once('exit',resolve));
  server.kill();
  await exited;
 }
 if(cleanup&&path.dirname(root)===output&&path.basename(root).startsWith('desk-management-')&&await fs.realpath(root)===root)
  await fs.rm(root,{recursive:true,maxRetries:3});
}
