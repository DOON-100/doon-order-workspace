import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import * as XLSX from 'xlsx';
const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const ownersOnly=process.argv.includes('--owners-only');
const windowRows=45;
const root=await fs.mkdtemp(path.resolve('test-output/pmc-browser-')),dist=path.resolve(process.env.DOON_TEST_DIST||'test-output/pmc-build'),origin='http://127.0.0.1:18791',env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_KINGDEE_/i.test(name))),DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_DATA_DIR:root,DOON_HOST:'127.0.0.1',DOON_PORT:'18791',DOON_NO_AUTO_BACKUP:'1'};
execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe'});
const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
const server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});let logs='';server.stderr.on('data',b=>logs+=b);server.stdout.on('data',()=>{});
let browser,cookie='';const checks=[],errors=[];const pass=s=>{checks.push(s);console.log('PASS '+s);};
async function api(route,body){const res=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Cookie:cookie,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];const d=await res.json();assert.equal(res.status,200,JSON.stringify(d));return d;}
async function eventually(fn){for(let i=0;i<50;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail('Condition not met');}
async function checkOrderColumns(page){
 const scroll=page.locator('.pmc-scroll');
 const label='筛选订单 / 图纸编号';
 const trigger=scroll.getByRole('button',{name:label,exact:true});
 const menu=page.getByRole('dialog',{name:label,exact:true});
 const shift=()=>scroll.evaluate(view=>{
  const row=view.querySelector('tr[data-line-id]');
  const cells=[...view.querySelectorAll('thead th')].slice(0,2).concat(row.cells[0],row.cells[1]);
  const before=cells.map(cell=>cell.getBoundingClientRect().x);
  view.scrollLeft=400;
  const delta=cells.map((cell,i)=>before[i]-cell.getBoundingClientRect().x);
  view.scrollLeft=0;
  return delta;
 });
 await trigger.waitFor();
 assert((await shift()).every(dx=>Math.abs(dx-400)<2),'默认横滚时原行号和订单列随表格移动');
 await trigger.click();
 await menu.getByRole('button',{name:'冻结至此列',exact:true}).click();
 await menu.waitFor({state:'hidden'});
 assert((await shift()).every(dx=>Math.abs(dx)<2),'手动冻结至订单列后表头和内容应保持对齐');
 await trigger.click();
 await menu.getByRole('button',{name:'取消冻结',exact:true}).click();
 await menu.waitFor({state:'hidden'});
 assert((await shift()).every(dx=>Math.abs(dx-400)<2));
 pass('原行号与订单默认不固定，可手动冻结至订单列并取消');
}
async function checkOwnerGrouping(page){
 const owner=page.getByLabel('PMC跟单员',{exact:true});
 const status=page.locator('.pmc-sheet-status');
 const waitCount=count=>status.getByText(String(count),{exact:true}).waitFor();
 async function checkRows(count){
  await waitCount(count);
  assert.deepEqual(await owner.getByRole('option',{name:/^tina$/i}).allTextContents(),['TINA']);
  const column=await page.getByRole('columnheader',{name:'跟单员',exact:true}).evaluate(th=>th.cellIndex);
  const rows=page.locator('.pmc-sheet tr[data-line-id]');
  await rows.first().waitFor();
  assert.deepEqual([...new Set(await rows.evaluateAll((list,index)=>list.map(row=>row.cells[index].innerText),column))],['TINA']);
 }
 const before=await api('workspace/data');
 const ids=before.orders.filter(o=>o.ledger.sourceRow<=1174&&o.ledger.sourceRow%2).map(o=>o.id);
 assert.equal(ids.length,585);
 assert.deepEqual(await owner.getByRole('option',{name:/^tina$/i}).allTextContents(),['TINA']);
 await owner.selectOption('TINA');
 await checkRows(ids.length);
 await owner.selectOption('');
 await waitCount(1171);
 await page.getByRole('button',{name:'筛选跟单员',exact:true}).click();
 const menu=page.getByRole('dialog',{name:'筛选跟单员',exact:true});
 await menu.getByLabel('搜索跟单员筛选值',{exact:true}).fill('tina');
 const options=menu.getByRole('button',{name:/^tina$/i});
 assert.deepEqual(await options.allTextContents(),['TINA']);
 await options.click();
 await checkRows(ids.length);
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出当前总表',exact:true}).click()]);
 const book=XLSX.read(await fs.readFile(await download.path()));
 const exported=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
 assert.deepEqual(exported.map(row=>row['_明细编号']).sort(),ids.sort());
 assert.deepEqual([...new Set(exported.map(row=>row['跟单员']))],['TINA']);
 pass('三种大小写的跟单员在工具栏、列筛选和导出中均归为 TINA，585 条厂内明细无遗漏或重复');
 for(const [scope,route,count] of [['厂内自制','/pmc',585],['成品外发','/finished-outsourcing',3]]){
  await page.goto(origin+'/pmc-dashboard');
  await page.getByRole('button',{name:'全部时间',exact:true}).click();
  await page.getByRole('group',{name:'生产范围'}).getByRole('button',{name:scope,exact:true}).click();
  const rank=page.locator('.pmc-dash-hbar').filter({has:page.getByText(/^tina$/i)});
  await rank.first().waitFor();
  assert.deepEqual(await rank.locator('.pmc-dash-hbar-name').allTextContents(),['TINA']);
  assert.equal(await rank.getAttribute('title'),`点击查看「TINA」对应的 ${count} 条明细`);
  await rank.click();
  await page.waitForURL(url=>url.pathname===route);
  await checkRows(count);
  assert.equal(await owner.inputValue(),'TINA');
  await status.locator('.dashboard-handoff-chip').waitFor();
  await page.reload();
  await waitCount(scope==='厂内自制'?1171:3);
  assert.equal(await owner.inputValue(),'');
  assert.equal(await status.locator('.dashboard-handoff-chip').count(),0);
 }
 await page.goto(origin+'/orders');
 const orderOwner=page.getByLabel('负责人筛选',{exact:true});
 await orderOwner.click();
 const orderOptions=page.getByRole('option',{name:/^tina$/i});
 await orderOptions.first().waitFor();
 assert.deepEqual(await orderOptions.allTextContents(),['TINA']);
 await orderOptions.click();
 await page.locator('.panel-tools').getByText('588 条',{exact:true}).waitFor();
 pass('排期看板厂内、外发各只列一个 TINA，点击回查条数与看板一致，动态订单负责人筛选包含两个范围');
 const candyAlias=/^(CANDY|李湘)$/i;
 const candyCount=page.locator('.panel-tools').getByText('586 条',{exact:true});
 await orderOwner.click();
 const choices=page.getByRole('option',{name:candyAlias});
 await choices.first().waitFor();
 assert.deepEqual(await choices.allTextContents(),['CANDY']);
 await choices.click();
 await candyCount.waitFor();
 await page.getByRole('button',{name:'重置',exact:true}).click();
 await page.locator('.panel-tools').getByText('1174 条',{exact:true}).waitFor();
 const search=page.getByLabel('搜索订单',{exact:true});
 await search.fill('李湘');
 await candyCount.waitFor();
 await search.fill('CANDY-TEST-NO-MATCH');
 await page.getByText('没有符合筛选的订单',{exact:true}).waitFor();
 await search.clear();
 await page.locator('.panel-tools').getByText('1174 条',{exact:true}).waitFor();
 const table=page.locator('.order-table');
 await table.getByRole('button',{name:'筛选负责人',exact:true}).click();
 const columnMenu=page.getByRole('dialog',{name:'筛选负责人',exact:true});
 await columnMenu.waitFor();
 assert.deepEqual((await columnMenu.locator('.excel-filter-options label').allTextContents()).sort(),['CANDY','TINA']);
 await columnMenu.getByRole('button',{name:'全不选',exact:true}).click();
 await columnMenu.getByRole('checkbox',{name:'CANDY',exact:true}).check();
 await columnMenu.getByRole('button',{name:'确定',exact:true}).click();
 await candyCount.waitFor();
 const ownerIndex=await table.getByRole('columnheader',{name:/负责人/}).evaluate(th=>th.cellIndex);
 const visibleOwners=await table.locator('tbody:not([data-excel-ui]) tr').evaluateAll((rows,index)=>rows.map(row=>row.cells[index].innerText),ownerIndex);
 assert.deepEqual([...new Set(visibleOwners)],['CANDY']);
 await page.getByRole('button',{name:'查看有效订单明细',exact:true}).click();
 const summaryOwner=page.getByLabel('明细跟单员筛选',{exact:true});
 await summaryOwner.waitFor();
 assert.deepEqual(await summaryOwner.getByRole('option',{name:candyAlias}).allTextContents(),['CANDY']);
 await summaryOwner.selectOption('CANDY');
 assert.match(await page.locator('.metric-detail-summary').innerText(),/上方条件筛选后\s*391\s*项\s*·\s*586\s*条明细/);
 const summary=page.locator('tr[data-record-id="2026-TEST-003"]');
 assert.deepEqual(await summary.locator('td').evaluateAll(cells=>cells.slice(5,8).map(cell=>cell.innerText)),['CANDY','2','100']);
 assert.deepEqual((await api('workspace/data')).orders,before.orders);
 pass('动态订单将已绑定的 candy 账号、原表李湘与 CANDY 合并，负责人下拉、列筛选与汇总均为 586 条且原始明细未改');
}
try{
 for(let i=0;i<50;i++){try{if((await fetch(origin+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password:'PMC-Test-Admin-2026!'});
 for(const username of ['candy_test','tina_test'])await api('auth/accounts',{username,name:username==='candy_test'?'Candy 验收':'Tina 验收',role:'pmc',password:'PMC-Test-Initial-2026!',customers:[]});
 await api('auth/accounts',{username:'candy',name:'李湘',role:'pmc',password:'PMC-Test-Initial-2026!',customers:[]});
 await api('auth/accounts',{username:'sales_test',name:'销售验收',role:'sales',password:'PMC-Test-Initial-2026!',orderScope:'assigned',customers:['C00']});
 const sheet={I3:{t:'s',v:'订单号'},M3:{t:'s',v:'订单数量'},BF3:{t:'s',v:'包装入仓数量'}};
 for(let row=4;row<1175;row++)for(const [col,v] of Object.entries({B:row%2?'TINA':'CANDY',C:'C00',I:'2026-TEST-'+String(Math.floor((row-4)/3)+1).padStart(3,'0'),J:'DN'+(2100+Math.floor((row-4)/3)),L:'C'+((row-4)%3+1),H:'太阳片',M:50,N:50,T:'2026-09-25',U:'2026-09-24',AB:'待电镀回货后进入包装。',AC:'2026-09-15',AD:'2026-09-16',AE:'2026-09-16',AF:'2026-09-17',BF:0}))sheet[col+row]={t:typeof v==='number'?'n':'s',v};
 sheet.BF5={t:'n',v:50};sheet.BD6={t:'n',v:50};sheet.BF6={t:'n',v:20};delete sheet.AC7;sheet.AC8={t:'s',v:'-'};
 sheet.C9={t:'s',v:'C01'};
 sheet.B12={t:'s',v:'李湘'};
 for(const [i,name] of ['tina','Tina','TINA'].entries()){
  sheet['B'+(5+i*2)]={t:'s',v:name};
  const row=1175+i;
  for(const col of ['C','J','L','H','M','N','T','U','BF'])sheet[col+row]=sheet[col+(7+i)];
  sheet['A'+row]={t:'s',v:'合成外发厂'};
  sheet['B'+row]={t:'s',v:name};
  sheet['I'+row]={t:'s',v:'TEST-EXTERNAL-'+i};
 }
 sheet['!ref']='A1:BF1177';const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'动态表');const form=new FormData();form.set('file',new File([XLSX.write(book,{type:'buffer',bookType:'xlsx'})],'PMC验收虚拟订单.xlsx'));form.set('mode','active');let job=await api('workspace/ledger-preview',form);while(job.status!=='已完成')job=await api('workspace/ledger-commit',{id:job.id,offset:job.offset});
 const assigned=(await api('workspace/data')).orders.find(o=>o.ledger.sourceRow===10);
 await api('workspace/edit-order',{id:assigned.id,version:assigned.version,patch:{ownerUsername:'candy'}});
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']});
 async function login(name){const context=await browser.newContext({viewport:{width:1600,height:1080}}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByLabel('登录账号',{exact:true}).fill(name);await page.getByLabel('登录密码',{exact:true}).fill('PMC-Test-Initial-2026!');await page.getByRole('button',{name:'登录',exact:true}).click();await page.getByLabel('当前密码',{exact:true}).fill('PMC-Test-Initial-2026!');await page.getByLabel('新密码',{exact:true}).fill('PMC-Test-Personal-2026!');await page.getByLabel('确认新密码',{exact:true}).fill('PMC-Test-Personal-2026!');await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/password'&&r.ok()),page.getByRole('button',{name:'保存密码并进入',exact:true}).click()]);await page.getByRole('button',{name:'保存密码并进入',exact:true}).waitFor({state:'hidden'});await page.goto(origin+'/pmc');return {context,page};}
 const {context,page}=await login('candy_test');await page.getByRole('heading',{name:'PMC 排期总表',exact:true}).waitFor();assert.equal(new URL(page.url()).pathname,'/pmc');await page.locator('.pmc-sheet-status').getByText('1171',{exact:true}).waitFor();pass('PMC账号登录后打开排期总表，共1171条明细');
 await checkOwnerGrouping(page);
 const sales=await login('sales_test');
 await sales.page.getByLabel('PMC跟单员',{exact:true}).selectOption('TINA');
 await sales.page.locator('.pmc-sheet-status').getByText('584',{exact:true}).waitFor();
 assert(await sales.page.getByRole('button',{name:/^原表5行 PMC排期/}).isDisabled());
 await sales.page.getByRole('button',{name:'清除筛选',exact:true}).click();
 pass('按客户授权的只读账号仅能筛出 584 条 TINA 明细，不能修改排期');
 if(!ownersOnly){
 await page.goto(origin+'/pmc');
 await page.locator('.pmc-sheet-status').getByText('1171',{exact:true}).waitFor();
 await checkOrderColumns(page);
 const table=page.locator('.pmc-sheet'),row4=table.locator('tr[data-line-id]').first();assert.match(await row4.innerText(),/^4\s/);if(Math.round((await row4.boundingBox()).height)!==76)console.log(await row4.evaluate(el=>[...el.cells].map(c=>({text:c.innerText.slice(0,20),height:c.getBoundingClientRect().height,padding:getComputedStyle(c).padding,child:[...c.children].map(x=>({tag:x.tagName,height:x.getBoundingClientRect().height,line:getComputedStyle(x).lineHeight,margin:getComputedStyle(x).margin}))}))));assert.equal(Math.round((await row4.boundingBox()).height),76);
 assert.equal(await table.locator('tr[data-line-id]').count(),windowRows);
 const stageFilter=page.getByLabel('PMC当前工序',{exact:true});
 await page.locator('.pmc-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
 await stageFilter.selectOption('包装入仓');await eventually(async()=>await table.locator('tr[data-line-id]').count()===1);assert.match(await table.locator('tr[data-line-id]').innerText(),/^6\s/);assert.equal(await page.locator('.pmc-scroll').evaluate(el=>el.scrollTop),0);
 await page.getByLabel('PMC跟单员',{exact:true}).selectOption('TINA');await page.getByText('没有符合当前筛选的明细。清除筛选后可继续核对。',{exact:true}).waitFor();
 await page.getByLabel('PMC跟单员',{exact:true}).selectOption('CANDY');await table.locator('tr[data-line-id]').waitFor();
 await page.getByLabel('搜索PMC总表',{exact:true}).fill('2026-TEST-002');await page.getByText('没有符合当前筛选的明细。清除筛选后可继续核对。',{exact:true}).waitFor();await page.getByLabel('搜索PMC总表',{exact:true}).fill('');
 await page.getByRole('button',{name:'开始核对',exact:true}).click();const stageRound=page.getByRole('dialog',{name:'开始PMC核对轮次'});await stageRound.waitFor();assert.match(await stageRound.innerText(),/当前工序「包装入仓」/);await stageRound.getByRole('button',{name:'确认开始 1 条',exact:true}).waitFor();await stageRound.getByRole('button',{name:'取消',exact:true}).click();
 await page.getByLabel('PMC跟单员',{exact:true}).selectOption('');await stageFilter.selectOption('入仓足量 · 待结单');await eventually(async()=>/^5\s/.test(await table.locator('tr[data-line-id]').innerText()));
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();assert.equal(await stageFilter.inputValue(),'');await page.locator('.pmc-sheet-status').getByText('1171',{exact:true}).waitFor();
 pass('当前工序筛选与展示一致，可组合跟单员和搜索，重置滚动、核对范围及清除筛选正确');
 const sourceHeader=table.getByRole('columnheader',{name:'原行号',exact:true});
 assert(await sourceHeader.getByRole('checkbox',{name:'全选当前筛选明细'}).isEnabled());
 const columnLabels=['原行号','订单 / 图纸编号','产品类型','跟单员','交期月','PMC排期','状态备注','色号','镜片','订单数','欠数','客原交期','配件齐日期','板料齐期','配套齐料期','投产日','当前工序','结单','本轮核对'];
 for(const label of columnLabels){
  const trigger=table.getByRole('button',{name:'筛选'+label,exact:true});assert.equal(await trigger.count(),1,label);await trigger.click();
  const menu=page.getByRole('dialog',{name:'筛选'+label,exact:true});await menu.waitFor();
  const box=await menu.boundingBox(),viewport=page.viewportSize();assert(box&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,label+'筛选弹层须完整可见');
  if(label==='当前工序')await page.screenshot({path:path.join(root,'pmc-column-filter.png'),fullPage:true});
  await menu.press('Escape');await menu.waitFor({state:'hidden'});
 }
 const headerWidths=await table.locator('thead th').evaluateAll(cells=>cells.map(cell=>Math.round(cell.getBoundingClientRect().width)));
 assert.deepEqual(headerWidths,[76,278,125,95,120,130,290,110,95,90,90,120,130,130,130,130,160,110,185]);
 async function chooseColumn(label,value,target=page,search=''){
  await target.getByRole('button',{name:'筛选'+label,exact:true}).click();
  const menu=target.getByRole('dialog',{name:'筛选'+label,exact:true});await menu.waitFor();
  if(search)await menu.getByLabel('搜索'+label+'筛选值',{exact:true}).fill(search);
  await menu.getByRole('button',{name:value,exact:true}).click();await menu.waitFor({state:'hidden'});
 }
 const beforeColumnFilters=await api('workspace/data');
 await chooseColumn('欠数','0');await eventually(async()=>await table.locator('tr[data-line-id]').count()===1);assert.match(await table.locator('tr[data-line-id]').innerText(),/^5\s/);
 await chooseColumn('跟单员','CANDY');await page.getByText('没有符合当前筛选的明细。清除筛选后可继续核对。',{exact:true}).waitFor();
 await chooseColumn('跟单员','全部');await chooseColumn('本轮核对','未开始');assert.match(await table.locator('tr[data-line-id]').innerText(),/^5\s/);
 const [columnExport,columnDownload]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/workspace/ledger-export'),page.waitForEvent('download'),page.getByRole('button',{name:'导出当前总表',exact:true}).click()]);
 assert.equal(columnExport.status(),200);assert.deepEqual(JSON.parse(new URL(columnExport.url()).searchParams.get('pmcColumns')),{balance:'0',review:'未开始'});
 await columnDownload.saveAs(path.join(root,'column-filter-export.xlsx'));const columnExportBytes=await fs.readFile(path.join(root,'column-filter-export.xlsx'));
 const columnBook=XLSX.read(columnExportBytes),columnExportRows=XLSX.utils.sheet_to_json(columnBook.Sheets[columnBook.SheetNames[0]]);
 assert(columnExportBytes.length>0,'筛选导出应下载非空Excel文件');
 assert.deepEqual(columnExportRows.map(row=>row['_明细编号']),[beforeColumnFilters.orders.find(o=>o.ledger.sourceRow===5).id]);
 await page.getByRole('button',{name:'开始核对',exact:true}).click();await page.getByRole('dialog',{name:'开始PMC核对轮次'}).getByRole('button',{name:'确认开始 1 条',exact:true}).waitFor();await page.getByRole('dialog',{name:'开始PMC核对轮次'}).getByRole('button',{name:'取消',exact:true}).click();
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();await page.locator('.pmc-sheet-status').getByText('1171',{exact:true}).waitFor();
 await chooseColumn('跟单员','CANDY');await chooseColumn('色号','C1');
 const candyC1=beforeColumnFilters.orders.filter(o=>o.ledger.columns.B==='CANDY'&&o.color==='C1');await page.locator('.pmc-sheet-status').getByText(String(candyC1.length),{exact:true}).waitFor();
 assert.deepEqual(await table.locator('tr[data-line-id]').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-line-id'))),candyC1.sort((a,b)=>a.ledger.sourceRow-b.ledger.sourceRow).slice(0,windowRows).map(o=>o.id));
 await page.getByLabel('搜索PMC总表',{exact:true}).fill('2026-TEST-001');await eventually(async()=>await table.locator('tr[data-line-id]').count()===1);
 await chooseColumn('订单 / 图纸编号','2026-TEST-001 · C00 · DN2100 · C1 · 太阳片',page,'DN2100');assert.match(await table.locator('tr[data-line-id]').innerText(),/^4\s/);
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();await chooseColumn('配件齐日期','（空白）');await eventually(async()=>await table.locator('tr[data-line-id]').count()===1);assert.match(await table.locator('tr[data-line-id]').innerText(),/^7\s/);
 await chooseColumn('配件齐日期','-');await eventually(async()=>/^8\s/.test(await table.locator('tr[data-line-id]').innerText()));
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();await page.locator('.pmc-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);await page.getByText('1174',{exact:true}).waitFor();
 await chooseColumn('原行号','1174',page,'1174');await eventually(async()=>await table.locator('tr[data-line-id]').count()===1);assert.match(await table.locator('tr[data-line-id]').innerText(),/^1174\s/);assert.equal(await page.locator('.pmc-scroll').evaluate(el=>el.scrollTop),0);
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();await page.locator('.pmc-sheet-status').getByText('1171',{exact:true}).waitFor();assert.match(await table.locator('tr[data-line-id]').first().innerText(),/^4\s/);
 assert.deepEqual(await table.locator('thead th').evaluateAll(cells=>cells.map(cell=>Math.round(cell.getBoundingClientRect().width))),headerWidths);
 assert((await table.locator('tr[data-line-id]').evaluateAll(rows=>rows.map(row=>Math.round(row.getBoundingClientRect().height)))).every(height=>height===76));
 const afterColumnFilters=await api('workspace/data');assert.equal(afterColumnFilters.revision,beforeColumnFilters.revision);assert.deepEqual(afterColumnFilters.orders,beforeColumnFilters.orders);assert.deepEqual(afterColumnFilters.reports,beforeColumnFilters.reports);
 pass('19列表头可下拉搜索筛选，支持多列交集、零欠数、空白与横线日期；导出一致且不改数据、列宽、行高和原行序');
 await page.getByRole('button',{name:'字段顺序',exact:true}).click();await page.getByRole('button',{name:'当前工序向左移动',exact:true}).click();let stageAt=await table.getByRole('columnheader',{name:'当前工序',exact:true}).evaluate(x=>x.cellIndex),startAt=await table.getByRole('columnheader',{name:/AF\s*投产日/}).evaluate(x=>x.cellIndex);assert(stageAt<startAt);await page.reload();stageAt=await table.getByRole('columnheader',{name:'当前工序',exact:true}).evaluate(x=>x.cellIndex);startAt=await table.getByRole('columnheader',{name:/AF\s*投产日/}).evaluate(x=>x.cellIndex);assert(stageAt<startAt);pass('业务字段可向左或向右移动，并按账号浏览器保存字段顺序');
 await page.getByRole('button',{name:/^原表4行 PMC排期/}).click();await page.getByLabel('编辑 4 PMC排期',{exact:true}).fill('2026-09-27');await page.getByRole('button',{name:'保存后结单',exact:true}).first().click();const closeDialog=page.getByRole('dialog',{name:'办理订单结单'});await closeDialog.waitFor();assert.match(await closeDialog.innerText(),/当前欠数/);assert.equal(await page.getByLabel('PMC结单日期').inputValue(),new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}));await page.getByRole('button',{name:'取消结单',exact:true}).click();await closeDialog.waitFor({state:'hidden'});let autoSaved=await api('workspace/data');assert.equal(autoSaved.orders.find(o=>o.ledger.sourceRow===4).plannedDate,'2026-09-27');pass('有待填单元格时结单会先自动保存，再展示日期、依据、入仓数及欠数提醒');
 await page.locator('.pmc-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);await page.getByText('1174',{exact:true}).waitFor();
 assert((await table.locator('tr[data-line-id]').count())<=windowRows);
 assert(await table.evaluate(el=>{
  const head=el.tHead.getBoundingClientRect(),view=el.closest('.pmc-scroll').getBoundingClientRect();
  return Math.abs(head.top-view.top)<3&&el.tHead.contains(document.elementFromPoint(view.left+50,head.top+15));
 }),'滚动到末行仍能看到表头');
 await page.locator('.pmc-scroll').evaluate(el=>el.scrollTop=0);await page.getByRole('button',{name:/^原表4行 PMC排期/}).waitFor();pass('连续虚拟滚动保持76像素行高，原表4至1174行全部可达');
 await page.getByRole('button',{name:/^原表4行 PMC排期/}).click();await page.getByLabel('编辑 4 PMC排期',{exact:true}).fill('2026-09-28');await page.getByLabel('编辑 4 PMC排期',{exact:true}).press('Enter');await page.getByLabel('编辑 5 PMC排期',{exact:true}).waitFor();await page.getByLabel('编辑 5 PMC排期',{exact:true}).press('Escape');
 let state=await api('workspace/data'),a=state.orders.find(o=>o.ledger.sourceRow===4);assert.equal(a.plannedDate,'2026-09-28');assert.equal(a.ledger.columns.U,a.plannedDate);pass('单元格回车保存并移动下一行，总表及原表字段同步');
 await page.getByRole('button',{name:'开始核对',exact:true}).click();await page.getByRole('button',{name:'确认开始 1171 条',exact:true}).click();await page.getByRole('button',{name:'核对原表4行',exact:true}).click();await eventually(async()=>/已核对\s*1/.test(await page.locator('.pmc-counts').innerText()));await page.reload();await page.getByText('本轮 1171 条',{exact:false}).waitFor();assert.match(await page.locator('.pmc-counts').innerText(),/已核对\s*1/);pass('开始固定范围核对，逐行标记后刷新仍保留进度');
 await page.getByRole('button',{name:/^原表4行 状态备注/}).click();const edit=page.getByLabel('编辑 4 状态备注',{exact:true});await edit.fill('Candy 待保存备注');state=await api('workspace/data');a=state.orders.find(o=>o.ledger.sourceRow===4);await api('workspace/pmc-save',{changes:[{id:a.id,version:a.version,col:'AB',value:'其他同事刚更新'}]});await edit.press('Enter');await page.getByText('单元格未保存',{exact:false}).waitFor();assert.match(await page.locator('.pmc-conflict').innerText(),/Candy 待保存备注/);assert.match(await page.locator('.pmc-conflict').innerText(),/其他同事刚更新/);await page.getByRole('button',{name:'采用最新值',exact:true}).click();await eventually(async()=>/需复核\s*1/.test(await page.locator('.pmc-counts').innerText()));pass('同格冲突保留输入并展示双方内容，已核对的变更行转需复核');
 await page.getByRole('button',{name:'选此订单',exact:true}).first().click();await page.getByRole('button',{name:'批量排期 / 备注',exact:true}).click();await page.getByLabel('批量修改字段',{exact:true}).selectOption('AB');await page.getByLabel('批量修改内容',{exact:true}).fill('9月17日供应商复期');assert.equal(await page.locator('.pmc-batch-preview tbody tr').count(),3);await page.getByRole('button',{name:'确认保存 3 条',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});state=await api('workspace/data');assert.equal(state.orders.filter(o=>o.notes.includes('9月17日供应商复期')).length,3);pass('按订单选3行，预览后批量追加备注只修改指定行');
 await page.getByRole('button',{name:'待处理原表5行',exact:true}).click();await page.getByLabel('待处理原因',{exact:true}).fill('等电镀仓核对数量');await page.getByRole('button',{name:'保存待处理',exact:true}).click();await eventually(async()=>/待处理\s*1/.test(await page.locator('.pmc-counts').innerText()));await page.getByRole('button',{name:'回到上次位置',exact:true}).click();await page.getByText('等电镀仓核对数量',{exact:true}).waitFor();pass('待处理必须记录原因，继续核对可回到上次位置');
 const tina=await login('tina_test');await tina.page.getByRole('heading',{name:'PMC 排期总表',exact:true}).waitFor();assert.match(await tina.page.locator('.pmc-review-card').innerText(),/开始第一轮核对/);assert.match(await tina.page.locator('.pmc-peer-progress').innerText(),/Candy 验收/);pass('Tina首页独立核对进度，可见Candy进度概要');
 await sales.page.getByRole('heading',{name:'权限受限',exact:true}).waitFor();assert(await sales.page.getByRole('button',{name:/^原表4行 PMC排期/}).isDisabled());pass('销售进入总表显示彩色只读提醒，编辑入口禁用');
 await chooseColumn('原行号','5',sales.page,'5');await eventually(async()=>await sales.page.locator('.pmc-sheet tr[data-line-id]').count()===1);assert.match(await sales.page.locator('.pmc-sheet tr[data-line-id]').innerText(),/^5\s/);assert(await sales.page.getByRole('button',{name:/^原表5行 PMC排期/}).isDisabled());await sales.page.getByRole('button',{name:'清除筛选',exact:true}).click();pass('只读成员可按表头筛选，筛选不开放编辑权限');
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();await page.locator('.pmc-scroll').evaluate(el=>{el.scrollTop=0;el.scrollLeft=0;});
 const rowHeights=await table.locator('tr[data-line-id]').evaluateAll(rows=>rows.map(r=>Math.round(r.getBoundingClientRect().height)));assert(rowHeights.every(h=>h===76),JSON.stringify(rowHeights));
 await page.route('**/api/workspace/pmc-save',route=>route.abort());await page.getByRole('button',{name:/^原表4行 PMC排期/}).click();await page.getByLabel('编辑 4 PMC排期',{exact:true}).fill('2026-09-29');await page.getByLabel('编辑 4 PMC排期',{exact:true}).press('Tab');await page.getByText('单元格未保存',{exact:false}).waitFor();assert.match(await page.locator('.pmc-conflict').innerText(),/2026-09-29/);await page.getByRole('button',{name:'动态订单总表',exact:false}).click();assert.equal(new URL(page.url()).pathname,'/pmc');await page.unroute('**/api/workspace/pmc-save');await page.getByRole('button',{name:'已核对，保存我的输入',exact:true}).click();await page.locator('.pmc-conflict').waitFor({state:'hidden'});state=await api('workspace/data');assert.equal(state.orders.find(o=>o.id===a.id).plannedDate,'2026-09-29');pass('断网保存失败保留输入，阻止离页，恢复后可重新保存');
 await page.screenshot({path:path.join(root,'pmc-overview.png'),fullPage:true});await page.getByRole('button',{name:'专注表格',exact:true}).click();await page.screenshot({path:path.join(root,'pmc-focus.png'),fullPage:true});await page.locator('.pmc-scroll').evaluate(el=>el.scrollLeft=el.scrollWidth);await page.screenshot({path:path.join(root,'pmc-dates-review.png'),fullPage:true});assert.deepEqual(errors,[]);pass('核对和待处理行保持固定高度，专注模式与页面无浏览器运行错误');
 }
 assert.deepEqual(errors,[]);
 await fs.writeFile(ownersOnly?path.join(root,'owners-result.json'):'test-output/pmc-browser-result.json',JSON.stringify({passed:checks.length,checks,root,at:new Date().toISOString()},null,2));console.log(JSON.stringify({root,passed:checks.length}));
}catch(e){console.error(logs);if(browser){const page=browser.contexts()[0]?.pages()[0];if(page){await page.screenshot({path:path.join(root,'failure.png'),fullPage:true}).catch(()=>{});await fs.writeFile(path.join(root,'failure.txt'),await page.locator('body').innerText());}}console.error('Evidence: '+root);throw e;}
finally{await browser?.close();server.kill();}

