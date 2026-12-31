import {checkInquiryEditing} from '../tests/helpers/ie-desk-inquiry-browser.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {sourceFixture} from '../tests/helpers/ie-quote-source-fixture.mjs';
import {checkDeskLedgerArchive} from '../tests/helpers/ie-desk-ledger-browser.mjs';
import {checkDeskColorTabs} from '../tests/helpers/ie-desk-color-tabs-browser.mjs';
import {checkDeskTableSync,checkSingleColorSync} from '../tests/helpers/ie-desk-table-sync-browser.mjs';
import {checkLegacyImport} from '../tests/helpers/ie-legacy-import-browser.mjs';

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
 await checkSingleColorSync({desk,tabs,button});
 await button(desk,'新建报价').click();
 const account=field(dialog,'客户编码');
 await account.fill('syn 报价客');
 await page.getByRole('option',{name:/SYN-01.*合成报价客户/}).waitFor();
 await account.press('Enter');
 assert.match(await account.inputValue(),/SYN-01/);
 assert(await dialog.isVisible());
 await dialog.getByPlaceholder('度昂款号').fill('SYN-CREATED');
 const created=await manage(dialog,'创建报价');
 await active('SYN-CREATED','C1');
 await checkDeskColorTabs({context,origin,desk,dialog,button,field,result,manage,active,firstId:created.ids[0],source});
 await field(picks,'款号').fill(source.model.toLowerCase());
 await page.getByRole('option',{name:source.model,exact:true}).click();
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
 assert(await account.isDisabled());
 assert.match(await account.inputValue(),/SYN-01/);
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
 await checkDeskLedgerArchive({page,desk,dialog,source,colors,active,manage,button});
 await checkDeskTableSync({context,origin,desk,tabs,source,colors,button,field,result});
 await button(desk,'新建报价').click();
 await account.fill('测试未建档客户');
 await page.getByText(/未找到客户，可选择上方/).waitFor();
 await account.press('Escape');
 assert(await dialog.isVisible());
 await button(dialog,'填写清单外客户').click();
 assert.equal(await field(dialog,'清单外客户名称').inputValue(),'测试未建档客户');
 await dialog.getByPlaceholder('度昂款号').fill('SYN-OUTSIDE');
 await manage(dialog,'创建报价');
 await active('SYN-OUTSIDE','C1');
 const selected=field(picks,'客户编码');
 const code=await selected.inputValue();
 assert.match(code,/LS-.+测试未建档客户/);
 await page.reload();
 await picks.waitFor();
 await selected.fill('未建档');
 await page.getByRole('option',{name:/测试未建档客户/}).click();
 await active('SYN-OUTSIDE','C1');
 assert.equal(await selected.inputValue(),code);
 console.log('PASS 客户与款号模糊检索，找不到可沿用输入新建清单外客户，刷新后仍可选用');
 await button(tabs,'按款询价').click();
 await button(desk,'IE 清单管理').click();
 await button(dialog,'新增配件').click();
 for(const [label,text] of [['物料名称','合成镜脚'],['字母简称','HJ'],['单位','支'],['物料编码','SYN-001']])
  await field(dialog,label).fill(text);
 const book=await result('ie-desk-catalog',()=>button(dialog,'保存').click());
 assert.equal(book.catalog.standards[0].name,'合成镜脚');
 await button(dialog,'新增配件').click();
 for(const [label,text] of [['物料名称','合成锁片'],['字母简称','SP'],['单位','片'],['物料编码','SYN-PL'],['固定价格','9.876']])
  await field(dialog,label).fill(text);
 await result('ie-desk-catalog',()=>button(dialog,'保存').click());
 await field(dialog,'搜索配件清单').fill('镜脚');
 await dialog.getByText('合成镜脚',{exact:true}).waitFor();
 for(const title of ['颜色编号','工序 / 工艺路线','难度系数','外发项目','配件清单']){
  const item=dialog.getByRole('navigation',{name:'IE 基础清单分类'}).getByRole('button',{name:title});
  await item.click();
  await dialog.locator('[aria-pressed="true"]').filter({hasText:title}).waitFor();
 }
 await dialog.getByText('合成镜脚',{exact:true}).waitFor();
 await button(dialog,'关闭').click();
 await button(desk,'IE 清单管理').click();
 await dialog.getByText('合成镜脚',{exact:true}).waitFor();
 await button(dialog,'关闭').click();
 console.log('PASS 询价入口支持五类 IE 基础清单切换、配件新增、检索和重新打开');
 for(const [title,content] of [
  ['颜色编号','颜色编号,中文描述字段,英文描述字段\nSYN-01,,Test'],
  ['工序 / 工艺路线','工序 / 工艺路线,基准人工（元）\n合成新工序,1.23'],
  ['难度系数',',,,,,,,工序难易系数代码,工序难易系数\n,,,,,,,A,合成难度 × 1.5'],
  ['外发项目','外发项目,单价（元）,计数单位,货物名称\n合成外发,0.4,件,测试件']
 ]){
  await button(desk,'IE 清单管理').click();
  await dialog.getByRole('navigation',{name:'IE 基础清单分类'}).getByRole('button',{name:title}).click();
  await field(dialog,'导入清单').setInputFiles({name:'list.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
  await button(dialog,'确认保存 1 项').waitFor();
  if(title==='颜色编号')await dialog.getByText('待补',{exact:true}).waitFor();
  await result('ie-process-settings-save',()=>button(dialog,'确认保存 1 项').click());
  await dialog.waitFor({state:'hidden'});
 }
 await checkInquiryEditing({page,desk,dialog,tabs,button,field,result});
 await button(tabs,'直接人工').click();
 const processGrid=desk.locator('.desk-process');
 await button(processGrid,'选择工序').first().click();
 await dialog.getByRole('button',{name:/合成新工序/}).click();
 await button(dialog,'加入报价 · 1').click();
 const amount=processGrid.locator('td[data-field="amount"]').last();
 assert.equal(Number(await processGrid.locator('td[data-field="price"] input').last().inputValue()),1.23);
 await processGrid.locator('td[data-field="quantity"] input').last().fill('2');
 await amount.getByText('¥2.46',{exact:true}).waitFor();
 console.log('PASS 原版四类清单预览导入、色号待补、工序单价与默认系数联动核价');
 await button(tabs,'电镀').click();
 assert.ok(Number(await field(desk,'订单数量 / 副').inputValue())>0);
 await button(processGrid,'新增一行').click();
 await field(processGrid,'电镀部位，第 1 行').fill('合成镜圈');
 const platePrice=field(processGrid,'未税单价，第 1 行');
 await platePrice.fill('9');
 const run=desk.getByRole('heading',{name:'电镀返电测算'}).locator('../..');
 const rate=field(run,'电镀一次合格率');
 const counted=text=>run.getByText(/^当前计入/).filter({hasText:text}).waitFor();
 await counted('¥12.00');
 assert.equal(await rate.inputValue(),'85');
 assert.equal(await field(run,'返电方式').inputValue(),'repeat');
 const saveCost=async()=>{
  const saved=await result('ie-quote-source-save',()=>button(desk.locator('.desk-team'),'保存核价草稿').click());
  await desk.locator('.desk-feedback').waitFor({state:'hidden'});
  return saved;
 };
 const initial=await saveCost();
 assert.equal(initial.input.fees.plating,9);
 assert.equal(initial.input.plating.rework,17);
 assert.equal(initial.input.plating.yieldPercent,85);
 assert.equal(initial.input.plating.mode,'repeat');
 assert.ok(Math.abs(initial.trial.amounts.plating-12)<1e-8);
 await rate.fill('');
 await counted('待核定');
 assert.equal(await rate.inputValue(),'');
 const topRate=field(desk,'一次合格率（%）');
 assert.equal(await topRate.inputValue(),'');
 await topRate.fill('100');
 assert.equal(await rate.inputValue(),'100');
 await counted('¥9.00');
 await topRate.fill('');
 await platePrice.fill('10');
 await counted('待核定');
 assert.equal(await rate.inputValue(),'');
 await rate.fill('100');
 await counted('¥10.00');
 await platePrice.fill('9');
 const unit=field(processGrid,'报价单位，第 1 行');
 await unit.fill('');
 await unit.press('Escape');
 await counted('待核定');
 await field(processGrid,'用量 / 副，第 1 行').fill('1');
 assert.equal(await unit.inputValue(),'副');
 await counted('¥9.00');
 const first=field(desk,'首镀原价（元 / 副）');
 await first.fill('11');
 await desk.getByText(/当前保留手填金额/).waitFor();
 await platePrice.fill('13');
 await amount.getByText('¥13.00',{exact:true}).waitFor();
 assert.equal(await first.inputValue(),'11');
 const fixedCost=await saveCost();
 assert.equal(fixedCost.input.processes.plating.manual,true);
 assert.equal(fixedCost.input.fees.plating,11);
 assert.equal(fixedCost.trial.amounts.plating,11);
 await button(processGrid,'按部位明细合计').click();
 await counted('¥13.00');
 await platePrice.fill('14');
 await counted('¥14.00');
 const following=await saveCost();
 assert.equal(following.input.plating.yieldPercent,100);
 assert.equal(following.input.fees.plating,14);
 assert.equal(following.input.plating.rework,22);
 assert.equal(following.trial.amounts.plating,14);
 console.log('PASS 新报价电镀明细按 85% 重复返电自动计入，清空合格率待核定，手填金额保留，切回明细后跟随单价并保存');
 await checkLegacyImport({page,desk,dialog,button,field,result,active,customer});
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
