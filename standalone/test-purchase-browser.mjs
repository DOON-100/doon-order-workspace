import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import * as XLSX from 'xlsx';
import {purchaseFixture} from '../tests/purchase-fixture.mjs';
const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const root=await fs.mkdtemp(path.resolve('test-output/purchase-browser-')),dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/purchase-build'),origin='http://127.0.0.1:18792',env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_KINGDEE_/i.test(name))),DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_DATA_DIR:root,DOON_HOST:'127.0.0.1',DOON_PORT:'18792',DOON_NO_AUTO_BACKUP:'1'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe'});
const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});let logs='';server.stderr.on('data',b=>logs+=b);server.stdout.on('data',()=>{});
let browser,cookie='';const checks=[],errors=[];const pass=s=>{checks.push(s);console.log('PASS '+s);};
async function api(route,body){const r=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Cookie:cookie,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];const d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;}
async function eventually(fn){for(let i=0;i<80;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail('Condition not met');}
async function navigate(page,department,view){
 const group=page.locator(`[data-department-id="${department}"]`);
 const toggle=group.locator('.department-navigation-toggle');
 if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 await group.locator(`[data-nav-id="${view}"]`).click();
}
async function verifyPurchaseTable(page){
 const view=page.locator('.purchase-scroll');
 const table=view.locator('table.purchase-sheet.excel-table');
 const firstRow=table.locator('tr[data-purchase-id]').first();
 await firstRow.waitFor();
 const freeze=view.getByRole('button',{name:'冻结首列',exact:true});
 const unfreeze=view.getByRole('button',{name:'已冻结 1 列',exact:true});
 await freeze.waitFor();
 async function verifyScroll(frozen){
  const positions=await view.evaluate(async scroll=>{
   const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const read=()=>{
    const header=scroll.querySelector('thead th'),cell=scroll.querySelector('tr[data-purchase-id] td');
    const rect=scroll.getBoundingClientRect(),h=header.getBoundingClientRect(),c=cell.getBoundingClientRect();
    return {x:h.left,y:h.top-rect.top-scroll.clientTop,bodyX:c.left,left:scroll.scrollLeft,top:scroll.scrollTop};
   };
   scroll.scrollTo(0,240);
   await settle();
   const start=read();
   scroll.scrollLeft=420;
   await settle();
   const end=read();
   scroll.scrollTo(0,0);
   await settle();
   return {start,end};
  });
  const {start,end}=positions,info=JSON.stringify({frozen,...positions});
  assert(start.top>0&&end.top>0&&end.left>start.left,info);
  assert(Math.abs(start.y)<=2&&Math.abs(end.y)<=2,info);
  assert(Math.abs(start.x-start.bodyX)<=2&&Math.abs(end.x-end.bodyX)<=2,info);
  const distance=frozen?0:end.left-start.left;
  assert(Math.abs(start.x-end.x-distance)<=2&&Math.abs(start.bodyX-end.bodyX-distance)<=2,info);
 }
 await verifyScroll(false);
 await freeze.click();
 await unfreeze.waitFor();
 await verifyScroll(true);
 await unfreeze.click();
 await freeze.waitFor();
 await verifyScroll(false);
 pass('采购表纵滚表头吸顶，横滚首列默认随表移动，手动冻结与取消后表头和数据保持对齐');
}
try{
 for(let i=0;i<50;i++){try{if((await fetch(origin+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password:'Purchase-Test-Admin-2026!'});
 for(const role of ['pmc','finance'])await api('auth/accounts',{username:role+'_test',name:role==='pmc'?'Candy 采购验收':'财务验收',role,password:'Purchase-Test-Initial-2026!',customers:[]});
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']});
 async function login(name){const context=await browser.newContext({viewport:{width:1600,height:1080}}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/receiving');await page.getByLabel('登录账号',{exact:true}).fill(name);await page.getByLabel('登录密码',{exact:true}).fill('Purchase-Test-Initial-2026!');await page.getByRole('button',{name:'登录',exact:true}).click();await page.getByLabel('当前密码',{exact:true}).fill('Purchase-Test-Initial-2026!');await page.getByLabel('新密码',{exact:true}).fill('Purchase-Test-Personal-2026!');await page.getByLabel('确认新密码',{exact:true}).fill('Purchase-Test-Personal-2026!');await page.getByRole('button',{name:'保存密码并进入',exact:true}).click();await page.getByLabel('当前密码',{exact:true}).waitFor({state:'hidden'});await navigate(page,'warehouse','receiving');await page.getByRole('heading',{name:'采购部跟单总表',exact:true}).waitFor();return page;}
 const fixture=purchaseFixture(),fixturePath=path.join(root,'synthetic-purchases.xlsx');await fs.writeFile(fixturePath,fixture.bytes);
 const page=await login('pmc_test');await page.getByRole('button',{name:'更新金蝶表',exact:true}).click();await page.getByLabel('采购导出截至日期').fill('2026-09-17');await page.getByLabel('上传金蝶采购跟踪表').setInputFiles(fixturePath);await page.getByRole('button',{name:'读取并预览',exact:true}).click();await page.getByText(`源表 ${fixture.count} 行，新增 ${fixture.count} 行，更新 0 行，暂缓 0 行。`,{exact:true}).waitFor();await page.getByRole('button',{name:'确认分批写入',exact:true}).click();await page.getByText(`已写入 ${fixture.count} / ${fixture.count}。`,{exact:false}).waitFor();await page.keyboard.press('Escape');await page.locator('.purchase-toolbar').getByText(new RegExp(fixture.count.toLocaleString('en-US')+' 条明细')).waitFor();pass('浏览器上传合成金蝶Excel并分批导入全部测试行，预览与入库数字一致');
 await verifyPurchaseTable(page);
 const table=page.locator('.purchase-sheet');assert((await table.locator('tr[data-purchase-id]').count())<=30);const heights=await table.locator('tr[data-purchase-id]').evaluateAll(rs=>rs.map(r=>Math.round(r.getBoundingClientRect().height)));assert(heights.every(h=>h===80),JSON.stringify(heights));await page.locator('.purchase-scroll').evaluate(e=>e.scrollTop=e.scrollHeight);await page.getByText('源行 '+(fixture.count+3),{exact:true}).waitFor();await page.locator('.purchase-scroll').evaluate(e=>e.scrollTop=0);await page.getByText('源行 4',{exact:true}).waitFor();pass('Excel式固定表头与原行序虚拟滚动，全部测试行全部可达');
 let state=await api('workspace/purchase-data');const first=state.rows[0],supplier=first.supplier;await page.getByLabel('供应商',{exact:true}).selectOption(supplier);assert.match(await page.locator('.purchase-toolbar').innerText(),new RegExp(supplier));const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'按上方条件导出供应商 Excel',exact:true}).click()]);const dest=path.join(root,'supplier.xlsx');await download.saveAs(dest);const wb=XLSX.read(await fs.readFile(dest)),exported=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);assert.equal(exported.length,state.rows.filter(p=>p.supplier===supplier).length);assert(exported.every(r=>r.供应商===supplier));pass('按供应商提取Excel只含该供应商全部筛选明细与可筛选表头');
 const input=page.getByLabel('源行 4 供应商复期',{exact:true});await input.fill('2026-09-25');await input.press('Enter');await eventually(async()=>!(await page.locator('.purchase-unsaved').count()));state=await api('workspace/purchase-data');assert.equal(state.rows.find(p=>p.id===first.id).promisedDate,'2026-09-25');await page.reload();await page.getByLabel('源行 4 供应商复期',{exact:true}).waitFor();assert.equal(await page.getByLabel('源行 4 供应商复期',{exact:true}).inputValue(),'2026-09-25');pass('采购复期单元格回车自动保存，刷新后仍保留');
 await page.route('**/api/workspace/purchase-save',r=>r.abort());const note=page.getByLabel('源行 4 采购跟进备注',{exact:true});await note.fill('断网保留的采购跟进');await note.press('Tab');await page.getByRole('button',{name:'已核对，保存我的输入',exact:true}).waitFor();await navigate(page,'planning','orders');assert.equal(new URL(page.url()).pathname,'/receiving');await page.unroute('**/api/workspace/purchase-save');await page.getByRole('button',{name:'已核对，保存我的输入',exact:true}).click();await eventually(async()=>!(await page.locator('.purchase-unsaved').count()));pass('断网输入保留、阻止跳页，可重试恢复保存');
 await table.locator('tr[data-purchase-id]').first().getByRole('button',{name:'核对已收数量',exact:true}).click();await page.getByRole('button',{name:'核对初始数量',exact:true}).click();await page.getByLabel('采购业务数量').fill('0');await page.getByLabel('采购退货待补数量').fill('0');await page.getByLabel('采购业务凭证号').fill('OPEN-UI-001');await page.getByLabel('采购业务说明').fill('核对仓库历史记录');await page.getByRole('button',{name:'确认登记并更新数量',exact:true}).click();await page.getByRole('button',{name:'普通收货',exact:true}).waitFor();await page.getByRole('button',{name:'普通收货',exact:true}).click();await page.getByLabel('采购业务数量').fill(String(first.quantity));await page.getByLabel('采购业务凭证号').fill('RECEIPT-UI-001');await page.getByLabel('采购业务说明').fill('按实际供应商送货单验收');await page.getByRole('button',{name:'确认登记并更新数量',exact:true}).click();await page.getByText('采购收货 · '+first.quantity+' '+first.unit,{exact:true}).waitFor();await page.keyboard.press('Escape');await table.locator('tr[data-purchase-id]').first().getByRole('button',{name:'已齐货，存档',exact:true}).click();await page.getByRole('button',{name:'确认存档 1 条',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await page.getByRole('button',{name:/^供应商已交货档案/}).click();await table.getByText('已齐货 · 已存档',{exact:true}).waitFor();assert.equal(await table.locator('tr[data-purchase-id]').count(),1);pass('页面核对初始已收、登记收货、确认齐货并移入独立供应商交货档案');
 await page.screenshot({path:path.join(root,'purchase-archive.png'),fullPage:true});await table.getByRole('button',{name:'收货 / 退补 / 历史',exact:true}).click();await page.getByRole('button',{name:'退货待补',exact:true}).click();await page.getByLabel('采购业务数量').fill(String(first.quantity));await page.getByLabel('采购业务凭证号').fill('RETURN-UI-001');await page.getByLabel('采购业务说明').fill('客户验收退回，需要供应商补货');await page.getByRole('button',{name:'确认登记并更新数量',exact:true}).click();await page.getByText('退货待补 · '+first.quantity+' '+first.unit,{exact:true}).waitFor();await page.keyboard.press('Escape');await page.getByRole('button',{name:'采购跟进总表',exact:true}).click();await page.getByLabel('跟进状态',{exact:true}).selectOption('退货待补');assert.equal(await table.locator('tr[data-purchase-id]').count(),1);state=await api('workspace/purchase-data');assert.equal(state.rows.find(r=>r.id===first.id).received,0);pass('已存档订单登记退货后自动返回跟单表，退货待补可筛选');
 const finance=await login('finance_test');await finance.getByText('权限受限 · 仅可查看',{exact:true}).waitFor();assert.equal(await finance.getByLabel('源行 4 供应商复期',{exact:true}).getAttribute('readonly'),'');assert.equal(await finance.getByRole('button',{name:'更新金蝶表',exact:true}).count(),0);await finance.getByRole('button',{name:'工序外发与送货单',exact:true}).click();await finance.getByRole('heading',{name:'供应商交期与收货',exact:true}).waitFor();pass('财务看到共享采购数据和彩色只读提醒，原工序外发与收货页面保留');
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();await page.locator('.purchase-scroll').evaluate(e=>{e.scrollTop=0;e.scrollLeft=0;});await page.screenshot({path:path.join(root,'purchase-overview.png'),fullPage:true});await page.getByRole('button',{name:'专注表格',exact:true}).click();await page.locator('.purchase-scroll').evaluate(e=>e.scrollLeft=700);await page.screenshot({path:path.join(root,'purchase-quantities.png'),fullPage:true});assert.deepEqual(errors,[]);pass('页面无运行错误，数量与复期表格截图验收');
 await fs.writeFile('test-output/purchase-browser-result.json',JSON.stringify({passed:checks.length,checks,root,at:new Date().toISOString()},null,2));console.log(JSON.stringify({root,passed:checks.length}));
}catch(e){console.error(logs);if(browser){const page=browser.contexts()[0]?.pages()[0];if(page){await page.screenshot({path:path.join(root,'failure.png'),fullPage:true}).catch(()=>{});await fs.writeFile(path.join(root,'failure.txt'),await page.locator('body').innerText());}}console.error('Evidence: '+root);throw e;}finally{await browser?.close();server.kill();}
