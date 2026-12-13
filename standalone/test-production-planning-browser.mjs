import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {verifyCustomerPriceBuildEvidence} from '../scripts/customer-price-build-evidence.mjs';

const testOutput=path.resolve('test-output');
const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/production-planning-build');
assert(dist.startsWith(testOutput+path.sep),'Use an isolated build inside test-output.');
const invocationDirectory=process.cwd(),sourceDirectory=path.resolve(process.env.DOON_TEST_SOURCE_DIR||'.');
let buildEvidence;
try{process.chdir(sourceDirectory);buildEvidence=await verifyCustomerPriceBuildEvidence(dist);}finally{process.chdir(invocationDirectory);}
await fs.mkdir(testOutput,{recursive:true});
const root=await fs.mkdtemp(path.join(testOutput,'production-planning-browser-'));
const port=18826,origin=`http://127.0.0.1:${port}`;
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_KINGDEE_/i.test(name))),DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_SERVER_MODE:'internal',DOON_REVIEW_MODE:'0',DOON_DATA_DIR:root,DOON_BUILD_DIR:dist,DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_NO_AUTO_BACKUP:'1',DOON_TLS_CERT:'',DOON_TLS_KEY:''};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const firstPassword='Synthetic-Planning-Initial-2026!',personalPassword='Synthetic-Planning-Personal-2026!';
const title='度昂生产计划工作台';
const spaceIds=['pmc-handoff','pmc','planning-control','orders','mine','receiving','department','finished-outsourcing','mes','dashboard','losses','completed','imports','reports'];
const admin={cookie:''},sessions={},checks=[],errors=[];
const pass=message=>{checks.push(message);console.log('PASS '+message);};
let server,browser,page,logs='';

async function api(route,body,session=admin){
 const response=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(session.cookie?{Cookie:session.cookie}:{}),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(response.headers.get('set-cookie'))session.cookie=response.headers.get('set-cookie').split(';')[0];
 const result=await response.json();assert.equal(response.status,200,route+' '+JSON.stringify(result));return result;
}
async function signedPage(session,viewport,route='/production-planning'){
 const context=await browser.newContext({viewport}),split=session.cookie.indexOf('=');
 await context.addCookies([{name:session.cookie.slice(0,split),value:session.cookie.slice(split+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
 const current=await context.newPage();current.setDefaultTimeout(15000);current.on('pageerror',error=>errors.push(error.message));
 await current.goto(origin+route);
 await current.locator('.rail .account b').filter({hasText:session.name}).waitFor({state:'attached'});
 return {context,page:current};
}
async function overview(current){
 await current.getByRole('heading',{name:title,level:1,exact:true}).waitFor();
 assert.equal(await current.getByRole('heading',{name:title,level:1,exact:true}).count(),1,'The overview has one clear page title.');
 await current.locator('[data-space-id="pmc"]').waitFor();
 assert.equal(new URL(current.url()).pathname,'/production-planning');
 const ids=await current.locator('[data-space-id]').evaluateAll(elements=>elements.map(element=>element.dataset.spaceId));
 assert.deepEqual(ids,spaceIds,'All 14 existing spaces appear in workflow order.');
 assert.equal(new Set(ids).size,14);
}
async function routeHeading(current,route,label){
 await current.waitForURL(url=>url.pathname===route);
 await current.getByRole('heading',{name:label,level:1,exact:true}).waitFor();
}
async function assertInFirstScreen(current,id){
 const button=current.locator(`[data-nav-id="${id}"]`);await button.waitFor();
 const geometry=await button.evaluate(element=>{
  const r=element.getBoundingClientRect(),n=element.closest('nav').getBoundingClientRect();
  return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,navTop:n.top,navBottom:n.bottom,width:innerWidth,height:innerHeight};
 });
 assert(geometry.top>=Math.max(0,geometry.navTop)&&geometry.bottom<=Math.min(geometry.height,geometry.navBottom)+1&&geometry.left>=0&&geometry.right<=geometry.width,`${id} must be visible before menu scrolling: ${JSON.stringify(geometry)}`);
}
async function assertNoHorizontalOverflow(current){
 const geometry=await current.evaluate(()=>{
  const selectors=['nav[aria-label="中台主导航"]','[data-nav-id]','.production-planning-nav-toggle','[data-production-planning]','[data-space-id]'];
  const rectangles=[...document.querySelectorAll(selectors.join(','))].filter(element=>element.getClientRects().length).map(element=>{
   const rect=element.getBoundingClientRect();
   return {id:element.getAttribute('data-nav-id')||element.getAttribute('data-space-id')||element.className,left:rect.left,right:rect.right,width:rect.width,scrollWidth:element.scrollWidth,clientWidth:element.clientWidth};
  });
  return {viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,rectangles};
 });
 assert(geometry.documentWidth<=geometry.viewport+1&&geometry.bodyWidth<=geometry.viewport+1,'The page must not overflow horizontally: '+JSON.stringify(geometry));
 for(const rect of geometry.rectangles){
  assert(rect.left>=-1&&rect.right<=geometry.viewport+1,'Navigation/card stays within the viewport: '+JSON.stringify(rect));
  assert(rect.scrollWidth<=rect.clientWidth+1,'Navigation/card content fits its width: '+JSON.stringify(rect));
 }
}

try{
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});
 server.stdout.on('data',value=>logs+=value);server.stderr.on('data',value=>logs+=value);
 let ready=false;for(let attempt=0;attempt<100;attempt++){assert.equal(server.exitCode,null,'Isolated server exited before readiness.');try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
 assert(ready,'Isolated production planning test server did not start.');
 await api('auth/login',{username:'admin',password:initial});
 await api('auth/password',{currentPassword:initial,password:'Synthetic-Planning-Admin-2026!'});
 for(const entry of [{username:'synthetic_planning_pmc',name:'合成生产计划PMC',role:'pmc',departments:[]},{username:'synthetic_planning_finished',name:'合成生产计划成品文员',role:'clerk',departments:['finished','outsourcing']}]){
  await api('auth/accounts',{...entry,password:firstPassword,orderScope:'all',customers:[]});
  const session={cookie:'',name:entry.name};
  await api('auth/login',{username:entry.username,password:firstPassword},session);
  await api('auth/password',{currentPassword:firstPassword,password:personalPassword},session);
  sessions[entry.username]=session;
 }
 const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});

 const desktop=await signedPage(sessions.synthetic_planning_pmc,{width:1536,height:1000});page=desktop.page;
 await overview(page);await page.reload();await overview(page);
 await page.screenshot({path:path.join(root,'production-planning-desktop.png'),fullPage:true});
 pass('Direct access and refresh show the exact overview title and all 14 secondary workspace cards.');

 const navigation=page.getByRole('navigation',{name:'中台主导航',exact:true});
 const toggle=navigation.locator('button[aria-controls="production-planning-spaces"]'),children=navigation.locator('#production-planning-spaces');
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 const rootColors=await navigation.locator('[data-nav-id="production-planning"]').evaluate(element=>{
  const style=getComputedStyle(element),textStyle=getComputedStyle(element.querySelector('span')||element);
  return {color:textStyle.color,backgroundColor:style.backgroundColor};
 });
 assert.notEqual(rootColors.color,rootColors.backgroundColor,'Active root text remains visible against its background: '+JSON.stringify(rootColors));
 const allNav=await navigation.locator('[data-nav-id]').evaluateAll(elements=>elements.map(element=>({id:element.dataset.navId,secondary:!!element.closest('#production-planning-spaces')})));
 assert.equal(new Set(allNav.map(item=>item.id)).size,allNav.length,'Navigation destinations occur only once.');
 assert.deepEqual(allNav.filter(item=>item.secondary).map(item=>item.id),spaceIds,'All production destinations are nested under the parent.');
 for(const id of ['workbench','customer-projects','sales','service-workspace','engineering-drawings','factory-orders','customers','members','mail','whatsapp','communications','service','order-confirmations','engineering-materials','production-orders','production-shipments','logistics-waybills','finance-documents','business-rules','settings'])assert(allNav.some(item=>item.id===id&&!item.secondary),'Unrelated navigation is retained: '+id);
 await toggle.click();await children.waitFor({state:'hidden'});assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 assert.equal(new URL(page.url()).pathname,'/production-planning','Collapsing the menu does not navigate away.');
 await toggle.click();await children.waitFor({state:'visible'});assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 pass('The active parent text stays visible, expansion is accessible, production children are nested and unrelated entrances are preserved.');

 await page.locator('[data-space-id="pmc"]').click();await routeHeading(page,'/pmc','PMC 排期总表');
 assert.equal(await page.locator('[data-nav-id="pmc"]').getAttribute('aria-current'),'page');
 await page.locator('.production-planning-breadcrumb').getByRole('button',{name:title,exact:true}).click();await overview(page);
 await page.locator('[data-nav-id="orders"]').click();await routeHeading(page,'/orders','动态订单总表');
 await page.goBack();await overview(page);
 await page.goForward();await routeHeading(page,'/orders','动态订单总表');
 await page.locator('.production-planning-breadcrumb').getByRole('button',{name:title,exact:true}).click();await overview(page);
 pass('PMC and order entry points, the overview breadcrumb and browser back/forward retain working routes.');

 const search=page.getByRole('searchbox',{name:'查找二级工作空间',exact:true});
 await search.fill('MES');await page.locator('[data-space-id="mes"]').waitFor();
 assert.deepEqual(await page.locator('[data-space-id]').evaluateAll(elements=>elements.map(element=>element.dataset.spaceId)),['mes']);
 await page.getByRole('button',{name:'清除工作空间搜索',exact:true}).click();await overview(page);assert.equal(await search.inputValue(),'');
 await search.fill('SYNTHETIC-NO-MATCH');await page.getByRole('heading',{name:'没有匹配的工作空间',exact:true}).waitFor();assert.equal(await page.locator('[data-space-id]').count(),0);
 await page.getByRole('button',{name:'查看全部工作空间',exact:true}).click();await overview(page);
 pass('Search filters matching spaces, supports an empty result and restores all cards when cleared.');
 await desktop.context.close();

 for(const viewport of [{width:1536,height:900},{width:1280,height:600}]){
  const signed=await signedPage(sessions.synthetic_planning_finished,viewport,'/workbench');page=signed.page;
  const ids=await page.locator('[data-nav-id]').evaluateAll(elements=>elements.map(element=>element.dataset.navId));
  assert.deepEqual(ids.slice(0,3),['workbench','finished-outsourcing','department']);
  for(const id of ['finished-outsourcing','department']){
   assert.equal(ids.filter(value=>value===id).length,1,id+' is a unique shortcut.');
   assert.equal(await page.locator(`#production-planning-spaces [data-nav-id="${id}"]`).count(),0,id+' is not duplicated beneath the parent.');
   await assertInFirstScreen(page,id);
  }
  await page.screenshot({path:path.join(root,`finished-shortcuts-${viewport.width}x${viewport.height}.png`)});
  await signed.context.close();
 }
 pass('Finished clerks keep both unique priority shortcuts visible without scrolling at desktop and short-window heights.');

 const mobile=await signedPage(sessions.synthetic_planning_pmc,{width:390,height:844});page=mobile.page;
 await overview(page);await assertNoHorizontalOverflow(page);
 await page.screenshot({path:path.join(root,'production-planning-mobile-390.png'),fullPage:true});
 const mobileToggle=page.locator('button[aria-controls="production-planning-spaces"]');
 await mobileToggle.click();await page.locator('#production-planning-spaces').waitFor({state:'hidden'});await assertNoHorizontalOverflow(page);
 await mobileToggle.click();await page.locator('#production-planning-spaces').waitFor({state:'visible'});await assertNoHorizontalOverflow(page);
 pass('At 390px the expanded and collapsed navigation and all cards stay within the viewport without horizontal overflow.');
 await mobile.context.close();

 assert.deepEqual(errors,[],'No browser runtime errors.');
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({passed:checks.length,checks,buildEvidence,at:new Date().toISOString()},null,2));
 console.log(JSON.stringify({root,passed:checks.length}));
}catch(error){
 if(page&&!page.isClosed()){await page.screenshot({path:path.join(root,'failure.png'),fullPage:true}).catch(()=>{});await fs.writeFile(path.join(root,'failure.txt'),await page.locator('body').innerText()).catch(()=>{});}
 console.error(logs);console.error('Synthetic evidence: '+root);throw error;
}finally{await browser?.close();if(server&&!server.killed)server.kill();}
