// UI acceptance against a temporary native server; all query results are synthetic.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/kingdee-sync-build');
const dir=await fs.mkdtemp(path.resolve('test-output/kingdee-browser-')),origin='http://127.0.0.1:18836';
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_KINGDEE_/i.test(name))),DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_DATA_DIR:dir,DOON_HOST:'127.0.0.1',DOON_PORT:'18836',DOON_NO_AUTO_BACKUP:'1'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe'});
const initial=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'ignore',windowsHide:true});
let browser,cookie='';
async function api(route,body){const res=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];assert.equal(res.status,200);return res.json();}
try{
 for(let i=0;i<80;i++){try{if((await fetch(origin+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password:'Synthetic-Readonly-2026!'});
 const before=await api('workspace/data');
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.addInitScript(()=>Object.defineProperty(globalThis.crypto,'randomUUID',{value:undefined}));
 const split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin}]);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const preparation=page.waitForResponse(response=>response.url().endsWith('/kingdee-sync-ready'));
 await page.goto(origin+'/supplier-pending');await preparation;
 assert.deepEqual(await api('workspace/data').then(({asOf,...rest})=>rest),(({asOf,...rest})=>rest)(before));
 await page.getByRole('button',{name:'同步金蝶总表',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'更新金蝶总表',exact:true}).count(),0);
 assert.equal(await page.locator('input[type="file"]').count(),0);
 assert.equal(await page.getByRole('button',{name:'刷新中台',exact:true}).count(),1);
 await page.clock.install();
 const syncButton=page.getByRole('button',{name:'同步金蝶总表',exact:true}),toast=page.locator('.kingdee-sync-toast');
 const bounds=()=>syncButton.boundingBox(),baseline=await bounds();
 async function stationary(expected=baseline){const actual=await bounds();for(const key of ['x','y','width','height'])assert(Math.abs(actual[key]-expected[key])<.5,`Button ${key} changed`);assert.equal(await page.locator('.kingdee-sync-action p').count(),0);}
 async function topToast(){assert.equal(await toast.count(),1);const box=await toast.boundingBox(),view=page.viewportSize();assert(box.y>=0&&box.y<=24&&box.x>=0&&box.x+box.width<=view.width);assert.equal(await toast.evaluate(node=>node.parentElement===document.body),true);}
 async function expires(){await page.clock.fastForward(4000);assert(await toast.isVisible());await page.clock.fastForward(1100);assert.equal(await toast.count(),0);}
 await page.getByRole('button',{name:'同步金蝶总表',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'金蝶连接尚未配置'}).waitFor();
 await stationary();await topToast();await expires();assert.equal(await page.getByRole('dialog').count(),0);
 let mode='ok',runs=0,checks=0,release,keys=[];
 const receipt={inserted:1,skipped:29,held:0,selected:30,excludedComplete:0};
 await page.route('**/api/workspace/kingdee-sync-run',async route=>{
  runs++;assert.equal(route.request().method(),'POST');const body=route.request().postDataJSON();assert.deepEqual(Object.keys(body),['requestId']);keys.push(body.requestId);
  if(mode==='slow')await new Promise(resolve=>{release=resolve;});
  if(mode==='lost'||mode==='failure')return route.abort('failed');
  return route.fulfill({json:receipt});
 });
 await page.route('**/api/workspace/kingdee-sync-result?*',async route=>{checks++;return route.fulfill({json:mode==='lost'?{status:'complete',receipt}:{status:'not-completed'}});});
 mode='slow';await page.getByRole('button',{name:'同步金蝶总表',exact:true}).click();
 assert(await syncButton.isDisabled());assert.equal(await syncButton.getAttribute('aria-busy'),'true');await stationary();await topToast();
 for(let i=0;i<50&&!release;i++)await new Promise(r=>setTimeout(r,20));assert(release);release();
 await toast.filter({hasText:'本次新增 1 条，更新 0 条，无变化 29 条，待核查 0 条'}).waitFor();assert.equal(runs,1);assert.equal(await page.getByRole('dialog').count(),0);assert.match(await toast.innerText(),/仅同步最新 30 条未上货明细，定时全量同步会核对当前单据日期范围/);assert.doesNotMatch(await toast.innerText(),/下一页|继续|1263/);
 await stationary();await topToast();await page.screenshot({path:path.join(dir,'kingdee-sync-desktop.png'),fullPage:true});await expires();await stationary();
 mode='lost';await page.getByRole('button',{name:'同步金蝶总表',exact:true}).click();
 await page.getByRole('status').filter({hasText:'本次新增 1 条'}).waitFor();assert.equal(runs,2);assert(checks>=1);
 mode='failure';await page.getByRole('button',{name:'同步金蝶总表',exact:true}).click();await page.getByRole('alert').filter({hasText:'先核查本批结果'}).waitFor();assert.equal(runs,3);await topToast();await expires();await stationary();
 mode='ok';await page.getByRole('button',{name:'同步金蝶总表',exact:true}).click();await page.getByRole('status').filter({hasText:'本次新增 1 条'}).waitFor();assert.equal(runs,4);assert.equal(keys[2],keys[3]);assert.notEqual(keys[0],keys[1]);
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'同步金蝶总表',exact:true}).scrollIntoViewIfNeeded();
 const box=await page.locator('.kingdee-sync-action').boundingBox();assert(box&&box.width<=390&&box.x>=0&&box.x+box.width<=390);
 const mobileBaseline=await bounds();await syncButton.click();await toast.filter({hasText:'本次新增 1 条'}).waitFor();await stationary(mobileBaseline);await topToast();
 await page.screenshot({path:path.join(dir,'kingdee-sync-mobile.png')});await expires();await stationary(mobileBaseline);
 await page.setViewportSize({width:1440,height:1000});
 const overdueDate=new Date(Date.now()-2*86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
 const rows=[
  ['SYN-A','部分入库','部分执行','全部入库','箱',1.25,null,'BL-A',null,100,''],
  ['SYN-B','未入库','全部执行','未入库','箱',0,0,'BL-B',0,100,''],
  ['SYN-C','部分入库','部分执行','部分入库','',null,null,'SYN-C',null,100,''],
  ['SYN-D','部分入库','部分执行','部分入库','',null,95,'SYN-D',null,100,overdueDate],
  ['SYN-E','部分入库','部分执行','部分入库','箱',10,40,'BL-E',9.5,100,overdueDate],
  ['SYN-F','部分入库','部分执行','部分入库','箱',10,99,'BL-F',9.4999,100,overdueDate],
 ];
 await page.route('**/api/workspace/kingdee-pending-data',route=>route.fulfill({json:{canImport:true,canDownloadOriginal:false,history:[],snapshot:{id:'synthetic-tracking',headers:['单据编号','入库状态','执行状态','行入库状态','辅助单位','辅助数量','已入库数量','商品编码','已入库辅助数量','数量','预计交货日期'],metadata:{filename:'合成采购表',sourceSheet:'采购订单 API',importedAt:'2026-12-07T04:00:00Z',sourceAsOf:'2026-12-07T04:00:00Z',windowFrom:'2026-11-08',windowTo:'2026-12-07'},rows:rows.map((values,index)=>({sourceRow:index+1,values,displayValues:values.map(value=>String(value??'')),rowType:'data'}))}}}));
 await page.getByRole('button',{name:'刷新中台',exact:true}).click();
 await page.getByText('最近同步的单据日期范围 2026-11-08 至 2026-12-07').waitFor();
 await page.getByText('已入库数量或 BL 商品的已入库辅助数量为空时，等待金蝶入库明细核对。').waitFor();
 const table=page.locator('table.supplier-source-table');
 for(const [po,value] of [['SYN-A','1.25'],['SYN-B','0'],['SYN-C','—']])await table.getByRole('row').filter({hasText:po}).getByRole('cell',{name:value,exact:true}).last().waitFor();
 for(const [po,value] of [['SYN-A','—'],['SYN-B','0'],['SYN-C','—']])assert.equal(await table.getByRole('row').filter({hasText:po}).getByRole('cell').nth(7).innerText(),value);
 await table.getByRole('button',{name:'筛选辅助数量',exact:true}).click();
 await page.getByRole('checkbox',{name:'（空白）',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 const positions=await table.evaluate(element=>{
  const scrollBox=element.closest('.supplier-source-table-wrap');
  const limit=scrollBox.scrollWidth-scrollBox.clientWidth;
  const measure=cells=>Array.from(cells,cell=>{const rect=cell.getBoundingClientRect();return {x:rect.x,width:rect.width};});
  return [0,Math.floor(limit/2),limit].map(position=>{
   scrollBox.scrollLeft=position;
   return {scroll:scrollBox.scrollLeft,headers:measure(element.tHead.rows[0].cells),cells:measure(element.querySelector('tbody tr:not([aria-hidden])').cells)};
  });
 });
 assert(positions.at(-1).scroll>0);
 for(const {headers,cells} of positions){
  assert.equal(headers.length,cells.length);
  headers.forEach((header,index)=>{assert(Math.abs(header.x-cells[index].x)<1);assert(Math.abs(header.width-cells[index].width)<1);});
 }
 for(const position of positions.slice(1)){
  assert(Math.abs(positions[0].headers.at(-1).x-position.headers.at(-1).x-position.scroll)<1);
 }
 await table.getByRole('button',{name:'查看详情',exact:true}).first().click();
 await page.getByRole('dialog').getByRole('row').filter({hasText:'辅助数量'}).getByRole('cell',{name:'数字',exact:true}).waitFor();
 await page.getByRole('button',{name:'关闭采购原始明细详情'}).click();
 await page.getByRole('button',{name:'查看采购看板',exact:true}).click();
 const complete=page.getByTitle('点击查看上货完成明细',{exact:true});
 await complete.waitFor();
 assert.equal(await complete.locator('strong').innerText(),'2条');
 assert.equal(await page.getByTitle('点击查看一般逾期明细',{exact:true}).locator('strong').innerText(),'1条');
 await complete.click();
 await table.getByRole('row').filter({hasText:'SYN-E'}).waitFor();
 assert.equal(await table.getByRole('row').filter({hasText:'SYN-D'}).count(),1);
 assert.equal(await table.getByRole('row').filter({hasText:'SYN-F'}).count(),0);
 assert.deepEqual(await api('workspace/data').then(({asOf,...rest})=>rest),(({asOf,...rest})=>rest)(before));
 assert.deepEqual(errors,[]);console.log('PASS 一键无预览、桌面手机按钮位置尺寸不变、顶部 Toast 5 秒消失、运行中禁用、断线回执及提示消失后仍沿用批次重试');console.log('Synthetic screenshots: '+dir);
}finally{await browser?.close();server.kill();}
