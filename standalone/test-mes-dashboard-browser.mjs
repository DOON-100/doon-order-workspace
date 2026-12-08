// Real browser + standalone HTTP handlers. Only disposable synthetic data and local fake MES.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
const output=path.resolve('test-output'),dist=path.resolve(process.env.DOON_BUILD_DIR||'test-output/mes-dashboard-build');
assert(dist.startsWith(output+path.sep));await fs.mkdir(output,{recursive:true});
const root=await fs.mkdtemp(path.join(output,'mes-browser-'));
const syncDay='2026-12-06';
const failingEndpoints=new Set();
let server,serverDone,browser,db,logs='',cookie='',syntheticHttpRequests=0;
const fixtures=Array.from({length:61},(_,i)=>({woid:String(100+i),workorderNo:'SYN-MES-'+String(i).padStart(3,'0'),customerNo:i%2?'A':'B',materialNo:'MAT-'+i,materialDesc:'Synthetic product '+i,materialSpec:'SYN',unit:'副',planQty:i===1?null:100,completedQty:i===1?0:12,status:i===2?9:i===3?2:3,currentProcedure:i===2?'':'包装',endTime:i===2?'2026-12-02 00:00:00':'2020-01-01 00:00:00',actualCompleteTime:i===2?'2026-12-01 12:00:00':null,remark:i===60?'ONLY-LAST-PAGE '+('完整备注\n'.repeat(80)):'Synthetic note',customerRequirement:'Synthetic requirement',errorInfo:i===3?'Synthetic exception':'',allProcedure:'焊接 → 包装'}));
const schedule=(workorderNo,wtid)=>({wopid:1,workorderNo,procedureNo:'P1',procedureName:'包装',productionBackWorkcenters:[{wtid,workcenterName:'Synthetic WC',machineNo:'M1',machineName:'Synthetic machine',departmentName:'装配车间 / 包装线',planQty:90,workDate:syncDay,estimatedStartTime:syncDay+' 08:00:00',estimatedEndTime:syncDay+' 18:00:00'}]});
const stopNote='SYNTHETIC STOP DETAILS\n'+('完整停机说明\n'.repeat(80));
const resultRows=({startTime})=>[{wtaid:'SYN-RESULT',workorderNo:'SYN-MES-060',procedureNo:'P1',procedureName:'包装',unit:'副',goodQty:6,badQtyManufacturing:0,badQtyIncoming:0,taskEndTime:startTime,workDate:syncDay,taskActionRemark:'SYN-RESULT-DETAIL '+('完整结果备注\n'.repeat(40)),approverName:'SYN-QA'}];
const fixtureRows={
 selectWorkorderReportDataByTime:resultRows,
 selectProceduresReportDataByTime:resultRows,
 filterWorkorder:()=>fixtures,
 selectWorkorderProcedure:()=>[{wopid:1,workorderNo:'SYN-MES-060',procedureNo:'P1',procedureName:'包装',planQty:100,pendingQty:10,arrangedQty:90,completedQty:12}],
 selectProductionBackParamsByTime:()=>[schedule('SYN-MES-059','T1'),schedule('SYN-MES-060','T2')],
 selectWorkorderTaskActionStatistics:()=>[{wtaid:1,workorderNo:'SYN-MES-060',taskNo:'TASK-1',procedureNo:'P1',procedureName:'包装',unit:'副',goodQty:12,badQtyManufacturing:0,badQtyIncoming:0,approveStatus:'1',endTime:syncDay+' 12:00:00',productionBatchNo:'SYN-BATCH'}],
 getMachineList:()=>[{mid:'M1',machineNo:'M1',machineName:'Synthetic machine',sim:'SIM-1',status:1,departmentName:'装配车间 / 包装线'}],
 getTrilightCurrentColorList:()=>[{sim:'SIM-1',currentState:'001',updateDate:1796529600000,onLineStatus:true}],
 selectComplishReport:({status})=>[{sid:String(status),workDate:syncDay,departmentName:'装配车间 / 包装线',shiftName:'白班',taskCount:3,completedTaskCount:2,taskQty:300,completedTaskQty:200}],
 selectOeeReport:()=>[{mid:'M1',machineNo:'M1',machineName:'Synthetic machine',simDate:syncDay,departmentName:'装配车间 / 包装线',shiftName:'白班',oeeRate:75,greenRate:70}],
 selectErrorReport:({date})=>date===syncDay?[{lwlId:'E1',workDate:syncDay,workorderNo:'SYN-MES-060',machineNo:'M1',waitReason:'Synthetic stop',duration:20,description:stopNote}]:[],
 andonApiController:()=>[{arId:'A1',machineNo:'M1',createDate:syncDay+' 10:00:00',andonTitle:'合成安灯记录',andonStatus:'已完成'}],
 queryCraftHours:()=>[],
 selectTaskUseMaterial:()=>[{id:'SYN-USE-1',useTime:syncDay+' 11:00:00',workorderNo:'SYN-MES-060',departmentName:'装配车间 / 包装线',useMaterial:'SYN-RAW-1',useMaterialName:'合成投料用料',useQty:4,unit:'副',batchNo:'SYN-MATERIAL-BATCH'}],
};
const fake=http.createServer(async(req,res)=>{
 try{assert.equal(req.method,'POST');assert.equal(req.headers.accesskeyid,'synthetic-browser-key');assert.equal(req.headers.accesskeysecret,'synthetic-browser-secret');let bytes='';for await(const chunk of req)bytes+=chunk;const body=JSON.parse(bytes),name=req.url.split('/').at(-1);
  assert(Object.hasOwn(fixtureRows,name));syntheticHttpRequests++;
  if(failingEndpoints.has(name)){res.writeHead(name==='filterWorkorder'?503:403);res.end();return;}
  const unpaged=['selectWorkorderReportDataByTime','selectProceduresReportDataByTime'].includes(name);
  if(unpaged)assert.deepEqual(Object.keys(body).sort(),['endTime','startTime']);
  const rows=fixtureRows[name](body),data=name==='getTrilightCurrentColorList'||unpaged?rows:rows.slice((body.pageNum-1)*100,body.pageNum*100);
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({success:true,code:1000,totalItems:unpaged?undefined:rows.length,data}));
 }catch{res.writeHead(500);res.end('Synthetic fixture contract failed');}
});
await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve));const fakePort=fake.address().port;
const probe=http.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port,origin='http://127.0.0.1:'+port;await new Promise(resolve=>probe.close(resolve));
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_|^SMTP_|^IE_MAIL_/i.test(name))),DOON_BUILD_DIR:dist,DOON_DATA_DIR:root,DOON_PORT:String(port),DOON_HOST:'127.0.0.1',DOON_SERVER_MODE:'internal',DOON_NO_AUTO_BACKUP:'1',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_MES_HISTORY_START:'2099-01-01',DOON_MES_PROCEDURE_HISTORY_START:'2099-01-01',DOON_MES_RECENT_RECHECK_DAYS:'1',DOON_MES_READONLY_ENABLED:'1',DOON_MES_ALLOW_HTTP:'1',DOON_MES_BASE_URL:`http://127.0.0.1:${fakePort}/lightmesapi`,DOON_MES_ACCESS_KEY_ID:'synthetic-browser-key',DOON_MES_ACCESS_KEY_SECRET:'synthetic-browser-secret',DOON_MES_WORKORDER_STATUSES:'[1,2,3,5,9]',DOON_MES_DEPARTMENT_ID:'1',DOON_MES_SHIFT_START:'08:00:00',DOON_MES_SHIFT_END:'20:00:00'};
const checks=[];const pass=m=>{checks.push(m);console.log('PASS '+m);};
async function api(route,body){const response=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];const result=await response.json();assert.equal(response.status,200,route+' '+JSON.stringify(result));return result;}
try{
 execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
 const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});serverDone=new Promise(resolve=>server.once('exit',resolve));server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);
 let ready=false;for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Synthetic server exited');try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert(ready);
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password:'Synthetic-Mes-Browser-2026!'});
 const before=await api('workspace/data');await api('workspace/mes-dashboard-refresh',{date:syncDay});
 const pw=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await pw.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});const context=await browser.newContext({viewport:{width:1440,height:1000}});const split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin}]);const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/department');const group=page.locator('[data-department-id="production"]');
 const toggle=group.locator('.department-navigation-toggle');if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 await group.locator('[data-nav-id="mes-dashboard"]').click();await page.waitForURL('**/mes-dashboard');await page.getByRole('heading',{name:'MES 看板',exact:true}).waitFor();assert.equal(await group.locator('[data-nav-id="mes"]').count(),1);pass('Production workshop submenu opens the standalone MES dashboard and retains existing MES reconciliation.');
 const dashboard=page.locator('[data-mes-dashboard]'),ledger=page.getByRole('button',{name:/明细台账/});
 const tab=(name)=>page.getByRole('tab',{name});
 const sourceTable=(name)=>page.getByRole('table',{name,exact:true});
 const workorderLink=(table,number)=>table.getByRole('button',{name:`查看工单 SYN-MES-${number} 详情`,exact:true});
 const customer=page.getByLabel('MES 客户筛选',{exact:true});
 await dashboard.locator('.pmc-dash-kpis').waitFor();assert.equal(await dashboard.locator('.pmc-dash-kpis .pmc-dash-kpi').count(),6);
 const ranges=page.getByRole('group',{name:'统计时间范围',exact:true});
 const coverage=page.getByRole('region',{name:'MES 时间范围覆盖',exact:true});
 const requestsBeforeRangeSelection=syntheticHttpRequests;
 for(const label of ['近半年','全部']){
  const range=ranges.getByRole('button',{name:label,exact:true});await range.click();assert.equal(await range.getAttribute('aria-pressed'),'true');
  await coverage.waitFor();const scopeText=await coverage.innerText();assert.match(scopeText,/工序.*排产.*报工/s);assert.match(scopeText,/达成率/);assert.match(scopeText,/投料明细/);assert.match(scopeText,/2026-09-08/);assert.match(scopeText,/2026-11-07/);assert.match(scopeText,/2026-12-06/);
 }
 await ranges.getByRole('button',{name:'近90天',exact:true}).click();assert.equal(syntheticHttpRequests,requestsBeforeRangeSelection);pass('Long time selections explain the verified report and single-day workorder query coverage without another MES query.');
 const timely=dashboard.locator('.pmc-dash-donut-list').getByRole('button',{name:/按期完工/});
 await timely.click();const orderCards=dashboard.locator('.mes-order-card');await orderCards.first().waitFor();assert.equal(await orderCards.count(),1);assert.match(await orderCards.first().innerText(),/SYN-MES-002/);
 await orderCards.first().click();const orderDialog=page.getByRole('dialog',{name:'订单生产进度 · SYN-MES-002',exact:true});await orderDialog.locator('.mes-subwo-card').click();const completedDetail=page.getByRole('dialog',{name:'子工单详情 · SYN-MES-002',exact:true});await completedDetail.waitFor();await page.keyboard.press('Escape');await completedDetail.waitFor({state:'hidden'});pass('The OTD legend drills down to the single on-time order and opens its sub-workorder detail.');
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(root,'mes-dashboard-desktop.png'),fullPage:true});
 await ledger.click();const table=sourceTable('MES 子工单总览');await table.waitFor();
 const ledgerPage=page.getByRole('tabpanel');const detailName='子工单详情 · SYN-MES-060';const dialog=page.getByRole('dialog',{name:detailName,exact:true});
 await ledgerPage.getByRole('button',{name:'下一页',exact:true}).click();await ledgerPage.getByRole('button',{name:'下一页',exact:true}).click();
 const detailOnLastPage=workorderLink(table,'060');await detailOnLastPage.click();await dialog.getByText('ONLY-LAST-PAGE',{exact:false}).waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert(await detailOnLastPage.evaluate(el=>document.activeElement===el));
 await page.getByRole('button',{name:'筛选工单备注',exact:true}).click();const pop=page.locator('.excel-filter-popover');
 await pop.getByRole('button',{name:'按条件筛选',exact:true}).click();await pop.getByLabel('筛选工单备注起始值',{exact:true}).fill('ONLY-LAST-PAGE');await pop.getByRole('button',{name:'确定',exact:true}).click();
 await workorderLink(table,'060').waitFor();assert.equal(await table.locator('.mes-order-link').count(),1);pass('A column condition finds a record beyond page one using the complete authorized dataset.');
 await customer.selectOption('A');await page.getByText('当前范围暂无记录。',{exact:false}).waitFor();await customer.selectOption('B');
 db=new DatabaseSync(path.join(root,'workspace.sqlite'),{readOnly:true});const fingerprint=()=>db.prepare('SELECT id,kind,data FROM records ORDER BY id').all();const beforeDetail=fingerprint();
 const trigger=workorderLink(table,'060');await trigger.click();await dialog.waitFor();await dialog.getByText('ONLY-LAST-PAGE',{exact:false}).waitFor();assert((await dialog.locator('dd').filter({hasText:'ONLY-LAST-PAGE'}).innerText()).includes('完整备注\n完整备注'));await dialog.getByRole('table',{name:'工单报工详情',exact:true}).getByText('审批完成',{exact:true}).waitFor();await dialog.getByText(/查询窗口.*2026-12-06.*2026-12-07/).waitFor();
 assert.deepEqual(fingerprint(),beforeDetail);await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);pass('Customer and column filters combine; clicked details show full notes, tasks and reports without writes, and Escape returns focus.');
 await page.getByRole('button',{name:'清除列筛选',exact:true}).click();await page.getByRole('button',{name:'重置条件',exact:true}).click();
 await tab(/排产情况/).click();const schedules=sourceTable('MES 排产情况');
 await customer.selectOption('A');await workorderLink(schedules,'059').waitFor();await workorderLink(schedules,'060').waitFor({state:'hidden'});
 const search=page.getByLabel('搜索 MES 订单或工单',{exact:true});await search.fill('SYN-MES-060');await workorderLink(schedules,'059').waitFor({state:'hidden'});assert.equal(await schedules.locator('.mes-order-link').count(),0);
 await customer.selectOption('B');await workorderLink(schedules,'060').waitFor();await search.clear();await page.getByRole('button',{name:'重置条件',exact:true}).click();pass('Schedule rows and counts apply customer and order search together.');
 for(const [name,label] of [[/工序进度/,'MES 工序进度'],[/排产情况/,'MES 排产情况'],[/报工明细/,'MES 报工明细']]){
  await tab(name).click();await workorderLink(sourceTable(label),'060').click();await dialog.getByRole('table',{name:'工单报工详情',exact:true}).getByText('审批完成',{exact:true}).waitFor();await dialog.getByRole('button',{name:'关闭订单进度详情',exact:true}).click();await dialog.waitFor({state:'hidden'});
 }
 pass('Procedure, schedule and report links open the source-window workorder details with reports and approvals.');
 for(const [name,detail,sample] of [[/达成率报表/,'达成率记录','白班'],[/设备 OEE/,'OEE 记录','Synthetic machine'],[/异常停机/,'停机记录','SYNTHETIC STOP DETAILS'],[/安灯记录/,'安灯记录','合成安灯记录'],[/投料明细/,'投料记录','SYN-MATERIAL-BATCH'],[/设备三色灯/,'设备','Synthetic machine']]){
  await tab(name).click();const button=page.getByRole('button',{name:`查看${detail}详情`,exact:true}).first();await button.click();const record=page.getByRole('dialog',{name:new RegExp(`^${detail}详情`)});await record.getByText(sample,{exact:false}).first().waitFor();
  if(detail==='停机记录')assert.match(await record.innerText(),/完整停机说明\s+完整停机说明/);
  await page.keyboard.press('Escape');await record.waitFor({state:'hidden'});assert(await button.evaluate(el=>document.activeElement===el));
 }
 for(const label of ['工单报工结果','工序报工结果']){
  await tab(new RegExp(label)).click();const resultTable=sourceTable('MES '+label);await resultTable.getByRole('button',{name:'查看'+label+'详情',exact:true}).click();
  const resultDialog=page.getByRole('dialog',{name:label+'详情',exact:true});await resultDialog.getByText('SYN-QA',{exact:true}).waitFor();assert.match(await resultDialog.innerText(),/SYN-RESULT-DETAIL/);
  await page.keyboard.press('Escape');await resultDialog.waitFor({state:'hidden'});assert.equal(await resultTable.getByRole('button',{name:'查看'+label+'详情',exact:true}).evaluate(el=>document.activeElement===el),true);
 }
 pass('Both report-result source views open complete read-only details and restore focus without combining their quantities.');
 assert.deepEqual(fingerprint(),beforeDetail);pass('Six source ledgers open read-only record details, preserve long text and return keyboard focus.');
 await page.getByRole('button',{name:/机器状态与实效/}).click();await page.getByRole('button',{name:'查看设备详情',exact:true}).click();const deviceCardDetail=page.getByRole('dialog',{name:'设备详情',exact:true});await deviceCardDetail.getByText('Synthetic machine',{exact:true}).waitFor();await page.keyboard.press('Escape');await deviceCardDetail.waitFor({state:'hidden'});pass('The equipment board opens the read-only detail from the device card.');
 await ledger.click();
 const syncButton=page.getByRole('button',{name:'同步 MES',exact:true});await page.getByLabel('同步查询日期',{exact:true}).fill(syncDay);
 await tab(/达成率报表/).click();failingEndpoints.add('selectComplishReport');failingEndpoints.add('selectTaskUseMaterial');await syncButton.click();
 const reportStatus=page.getByRole('tabpanel').getByLabel('MES 达成率数据状态',{exact:true});await reportStatus.filter({hasText:/上次|过期|沿用|较旧|保留/}).waitFor();
 await tab(/投料明细/).click();const materialStatus=page.getByRole('tabpanel').getByLabel('MES 投料明细数据状态',{exact:true});await materialStatus.filter({hasText:/上次|过期|沿用|较旧|保留/}).waitFor();await sourceTable('MES 投料明细').getByText('合成投料用料',{exact:true}).waitFor();
 const statusAfterOptionalFailure=(await api('workspace/mes-dashboard-data')).sourceStatus;assert.equal(statusAfterOptionalFailure.complish.state,'stale');assert.equal(statusAfterOptionalFailure.materialUses.state,'stale');pass('Failed optional reports and material queries show their prior source status while the core snapshot stays usable.');
 await tab(/MES 子工单/).click();const successful=(await api('workspace/mes-dashboard-data')).lastSuccessAt;failingEndpoints.clear();failingEndpoints.add('filterWorkorder');await syncButton.click();await page.getByText('最近同步未完成：',{exact:false}).waitFor();assert.equal((await api('workspace/mes-dashboard-data')).lastSuccessAt,successful);assert.equal(await table.locator('.mes-order-link').count(),25);failingEndpoints.clear();pass('A failed core query leaves the previous snapshot visible with a failure notice.');
 await page.setViewportSize({width:390,height:844});await page.reload();await page.getByRole('heading',{name:'MES 看板',exact:true}).waitFor();await ledger.click();await table.waitFor();const geometry=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth}));assert(geometry.document<=geometry.width+1,JSON.stringify(geometry));await page.screenshot({path:path.join(root,'mes-dashboard-mobile.png'),fullPage:true});pass('Mobile layout contains wide source tables without overflowing the page.');
 const after=await api('workspace/data');for(const name of ['orders','reports','attachments','corrections'])assert.deepEqual(after[name],before[name]);assert.deepEqual(errors,[]);
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({passed:checks.length,checks,realMesRequests:0,syntheticHttpRequests,productionTouched:false},null,2));console.log(JSON.stringify({passed:checks.length,report:path.join(root,'result.json')}));
}catch(error){await fs.writeFile(path.join(root,'failure.log'),String(error)+'\n'+logs);throw error;}
finally{db?.close();await browser?.close();if(server&&server.exitCode===null)server.kill();await serverDone;await new Promise(resolve=>fake.close(resolve));}
