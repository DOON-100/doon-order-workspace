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
const deviceReads=[];
const removedSources={
 spotInspections:'selectSpotInspections',repairs:'selectRepairRecords',maintenance:'selectMaintenanceTasks',
 mouldChanges:'selectMouldChanges',mouldMaintenance:'selectMouldMaintenances',
 fieldDefs:'listDefs',optionalFields:'listOptionalCustomFieldCodes',materialUses:'selectTaskUseMaterial',
 points:'selectPointsRecords',workcenterOwners:'selectWorkcenterOwners',
};
const removedReads=[];
let server,serverDone,browser,db,logs='',cookie='',syntheticHttpRequests=0;
const dashboardDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const daysBeforeSync=days=>new Date(Date.parse(dashboardDay+'T00:00:00Z')-days*86400000).toISOString().slice(0,10);
const dueDays=new Map([[0,3],[2,5],[4,4],[6,16],[59,-1],[60,45]]);
const fixtures=Array.from({length:61},(_,i)=>({woid:String(100+i),workorderNo:'SYN-MES-'+String(i).padStart(3,'0'),customerNo:i%2?'A':'B',materialNo:'MAT-'+i,materialDesc:'Synthetic product '+i,materialSpec:'SYN',unit:'副',planQty:i===1?null:100,completedQty:i===1?0:12,status:i===2?9:i===3?2:3,currentProcedure:i===2?'':'包装',endTime:i===8?null:daysBeforeSync(dueDays.get(i)??-14),actualCompleteTime:i===2?daysBeforeSync(6):null,remark:i===60?'ONLY-LAST-PAGE '+('完整备注\n'.repeat(80)):'Synthetic note',customerRequirement:'Synthetic requirement',errorInfo:i===3?'Synthetic exception':'',allProcedure:'焊接 → 包装'}));
for(const [i,row] of fixtures.entries()){
  if(i===1){row.workorderNo='2026-A-001-01-1';row.remark='2026-A-001-01';continue;}
  row.orderNumber=i===4?'SYN-MES-060':row.workorderNo;
}
const schedule=(workorderNo,wtid)=>({wopid:1,workorderNo,procedureNo:'P1',procedureName:'包装',productionBackWorkcenters:[{wtid,workcenterName:'Synthetic WC',machineNo:'M1',machineName:'自动装配机',departmentName:'装配车间 / 包装线',planQty:90,workDate:syncDay,estimatedStartTime:syncDay+' 08:00:00',estimatedEndTime:syncDay+' 18:00:00'}]});
const stopNote='SYNTHETIC STOP DETAILS\n'+('完整停机说明\n'.repeat(80));
const resultRows=({startTime})=>[{wtaid:'SYN-RESULT',workorderNo:'SYN-MES-060',procedureNo:'P1',procedureName:'包装',unit:'副',goodQty:6,badQtyManufacturing:0,badQtyIncoming:0,taskEndTime:startTime,workDate:syncDay,taskActionRemark:'SYN-RESULT-DETAIL '+('完整结果备注\n'.repeat(40)),approverName:'SYN-QA'}];
const fixtureRows={
 selectWorkorderReportDataByTime:resultRows,
 selectProceduresReportDataByTime:resultRows,
 filterWorkorder:()=>fixtures,
 selectWorkorderProcedure:()=>[{wopid:1,workorderNo:'SYN-MES-060',procedureNo:'P1',procedureName:'包装',planQty:100,pendingQty:10,arrangedQty:90,completedQty:12}],
 selectProductionBackParamsByTime:()=>[schedule('SYN-MES-059','T1'),schedule('SYN-MES-060','T2')],
 selectWorkorderTaskActionStatistics:body=>{
  if(body.status===1){
   assert(!Object.hasOwn(body,'statusList'));
   assert(Number.isInteger(body.pageNum)&&body.pageNum>0&&Number.isInteger(body.pageSize)&&body.pageSize>0);
   return [
    {wtaid:51,wtid:'T2',mid:'501',machineNo:'M1',workorderNo:'SYN-MES-060',taskNo:'TASK-51',procedureNo:'P1',procedureName:'包装',status:1,startTime:syncDay+' 09:30:00'},
    {wtaid:52,wtid:'T1',mid:'501',machineNo:'M1',workorderNo:'SYN-MES-059',taskNo:'TASK-52',procedureNo:'P2',procedureName:'复检',status:1,startTime:syncDay+' 08:00:00',endTime:syncDay+' 09:00:00'},
   ];
  }
  assert.deepEqual(body,{pageNum:1,pageSize:1000,startTime:syncDay,endTime:'2026-12-07',shiftStartTime:'',shiftEndTime:'',statusList:[0,1]});
  return [
   {wtaid:1,workorderNo:'SYN-MES-060',taskNo:'TASK-1',procedureNo:'P1',procedureName:'包装',unit:'副',goodQty:12,badQtyManufacturing:0,badQtyIncoming:0,approveStatus:'审批完成',endTime:syncDay+' 12:00:00',productionBatchNo:'SYN-BATCH'},
   {wtaid:2,workorderNo:'SYN-MES-059',procedureNo:'P1',procedureName:'包装',unit:'副',goodQty:5,approveStatus:'审批中(合成审批)',endTime:Date.parse(syncDay+'T09:00:00+08:00')},
   {wtaid:3,workorderNo:'SYN-HISTORY-ONLY',taskNo:'SYN-OLD-TASK',procedureNo:'P1',endTime:syncDay+' 10:00:00'},
   {wtaid:4,workorderNo:'SYN-MES-002',taskNo:'SYN-NO-SCHEDULE',procedureNo:'P1',departmentName:'装配车间 / 包装线',endTime:syncDay+' 11:00:00'},
  ];
 },
 getMachineList:()=>[
  {mid:'501',machineNo:'M1',machineName:'自动装配机',sim:'SIM-1',status:1,departmentName:'装配车间'},
  {mid:'502',machineNo:'M2',machineName:'手工装配台',sim:null,status:1,departmentName:'装配车间'},
  {mid:'503',machineNo:'M3',machineName:'光学检测仪',sim:'SIM-3',status:1,departmentName:'检验车间'},
  ...Array.from({length:66},(_,i)=>{
   const [departmentName,name]=[['切料车间','切料机'],['精加工车间','精雕机'],['打磨车间','打磨机'],['成型车间','热压机'],['表面处理','抛光机'],['焊接车间','焊接机'],['包装车间','封口机'],['工具房','铣床']][i%8];
   return {mid:String(504+i),machineNo:'M'+(4+i),machineName:'一二三四五六七八九'[Math.floor(i/8)]+'号'+name,departmentName,sim:i<15?'SIM-'+(4+i):null,status:1};
  }),
 ],
 getTrilightCurrentColorList:()=>[
  {sim:'SIM-1',currentState:'001',updateDate:1796529600000,onLineStatus:true},
  {sim:'SIM-3',currentState:'000',updateDate:1796529600000,onLineStatus:false},
  ...Array.from({length:15},(_,i)=>({sim:'SIM-'+(4+i),currentState:['001','010','100','001','001','000','001'][i%7],updateDate:1796529600000,onLineStatus:true})),
 ],
 selectComplishReport:({status})=>[{sid:String(status),workDate:syncDay,departmentName:'装配车间 / 包装线',shiftName:'白班',taskCount:3,completedTaskCount:2,taskQty:300,completedTaskQty:200}],
 selectOeeReport:()=>[{mid:'M1',machineNo:'M1',machineName:'自动装配机',simDate:syncDay,departmentName:'装配车间 / 包装线',shiftName:'白班',oeeRate:75,greenRate:70}],
 selectErrorReport:({date})=>date===syncDay?[{lwlId:'E1',workDate:syncDay,workorderNo:'SYN-MES-060',machineNo:'M1',waitReason:'Synthetic stop',duration:20,description:stopNote}]:[],
 andonApiController:()=>[{arId:'A1',machineNo:'M1',createDate:syncDay+' 10:00:00',andonTitle:'合成安灯记录',andonStatus:'已完成'}],
 queryCraftHours:()=>[{mtid:'902',materialNo:'MAT-1',materialDesc:'合成镜架',procedureName:'包装'}],
};
const adminFixtures={
 getDepartmentList:()=>[
  {did:'100',departmentName:'装配车间',parentDid:'0'},
  {did:'101',departmentName:'生产车间',parentDid:'100'},
  {did:'102',departmentName:'生产车间',parentDid:'100'},
 ],
 getTrilightCurrentColor:({sim})=>({sim,currentState:'001',onLineStatus:true}),
 getTrilightSummaryDurationTime:({startTime})=>{
  const day=startTime.slice(0,10);
  const next=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
  return [
   {color:'001',startTime:day+' 23:00:00',endTime:next+' 00:00:00'},
   {color:'100',startTime:day+' 08:00:00',endTime:null},
   {color:'010',startTime:day+' 09:00:00',endTime:day+' 09:00:00'},
  ];
 },
 getTrilightEfficiencyDurationTime:({sim})=>({sim,greenTime:3600,redTime:0,yellowTime:60,closeTime:0}),
 getTrilightCountByTimeSim:({sim})=>({sim,countSize:0}),
 getTimecountMessagesByTimeSim:({sim})=>({sim,countMessages:[]}),
 getMachineCount:()=>69,
 getMachineDetailById:({mid})=>{assert.equal(mid,'501');return {mid,machineNo:'M1',machineName:'自动装配机',departmentName:'装配车间',status:1};},
 selectInspectionBatches:()=>Array.from({length:14},(_,i)=>({
  recordNo:'SYN-QA-'+i,inspectionNo:'QA-'+i,inspectionTime:daysBeforeSync(i%7)+' 09:00:00',
  workorderNo:'SYN-WO-'+(100+i),procedure:i<3?'SYN-判退':i===3?'SYN-待定':'SYN-装配',
  ...i<4?{resultName:['未通过','未合格','NOT OK','待定'][i]}:{result:i%4,resultName:['待定','合格','不合格','特采'][i%4]},
 })),
 getTrilightEfficiencyOneDay:({sim,date})=>{assert.equal(sim,'SIM-1');return {sim,greenTime:date===syncDay?3600:7200,yellowTime:60,redTime:0,closeTime:null};},
 selectPieceWorkDetails:({startTime,endTime})=>{
  if(startTime===daysBeforeSync(13)+' 00:00:00'){
   return [['W1',0,10],['W2',1,null],['W3',9,0]].map(([employeeNo,offset,allocatedQty],index)=>({
    employeeNo,allocatedQty,productionDate:daysBeforeSync(offset),procedure:'包装',recordNo:'SYN-G'+index,workorderNo:'SYN-SHARED',
   }));
  }
  if(startTime===daysBeforeSync(10)+' 00:00:00')return [];
  assert(['2026-06-01',dashboardDay,daysBeforeSync(6),daysBeforeSync(29)].some(day=>startTime===day+' 00:00:00'));
  assert.equal(endTime,dashboardDay+' 23:59:59');
  return Array.from({length:32},(_,i)=>({employeeNo:'W'+(i%7+1),workorderNo:'SYN-WO-'+(100+i),taskNo:'TASK-'+(80+i),
   procedure:'包装',machineNo:'M'+(i%3+1),allocatedQty:20+i,participationHours:2,
   allocatedHours:i===0?0:i===1?null:(i%6+1)*0.5,productionDate:daysBeforeSync(6-Math.floor(i/5)),recordNo:'SYN-D'+i}))
   .filter(row=>row.productionDate>=startTime.slice(0,10));
 },
 queryCraftHoursDetails:({mtid})=>{
  assert.equal(mtid,'902');
  const material={materialNo:'MAT-1',materialDesc:'合成镜架',routingsName:'SYN-同名路线'};
  return [
   {...material,rid:'11',routingsProcedureMsgList:[
    {procedureName:'合成包装工序',routingsProcedureParameterMsgList:[{rppid:'SYN-FIRST',singleTripTime:10},{rppid:'SYN-SECOND',singleTripTime:20}]},
   ]},
   {...material,rid:'12',routingsProcedureMsgList:[]},
   {...material,rid:'13',routingsProcedureMsgList:[{procedureNo:'STEP-A'},{procedureNo:'STEP-B'}]},
  ];
 },
 selectAndonConfigByDName:({departmentName})=>departmentName==='装配车间'?[]:[{andonTitle:'合成安灯配置',andonContent:'只读安灯内容'}],
 getUserList:({pageSize})=>{
  assert.equal(pageSize,500);
  const workers=[['周宁','装配工'],['林晨','装配工'],['陈敏','检验工'],['陈敏','检验工'],['方悦','检验工'],['吴桐','包装工']];
  return Array.from({length:31},(_,i)=>({uid:i+1,employeeNo:i<6?'W'+(i+1):'SYN-EMP-'+i,
   employeeName:workers[i]?.[0]??'合成员工'+i,
   departmentName:i%2?'装配车间':'生产车间',did:i%2?'100':i%4===0?'101':'102',position:i===30?'合成末页岗位 '+('完整备注\n'.repeat(30)):workers[i]?.[1]??'包装员',status:1}));
 },
};
const fake=http.createServer(async(req,res)=>{
 try{assert.equal(req.method,'POST');assert.equal(req.headers.accesskeyid,'synthetic-browser-key');assert.equal(req.headers.accesskeysecret,'synthetic-browser-secret');let bytes='';for await(const chunk of req)bytes+=chunk;const body=JSON.parse(bytes),name=req.url.split('/').at(-1);
  if(Object.values(removedSources).includes(name))removedReads.push(name);
  assert(Object.hasOwn(fixtureRows,name)||Object.hasOwn(adminFixtures,name));syntheticHttpRequests++;
  const activeTasks=name==='selectWorkorderTaskActionStatistics'&&body.status===1;
  if(failingEndpoints.has(name)&&!activeTasks){res.writeHead(name==='filterWorkorder'?503:403);res.end();return;}
  if(Object.hasOwn(adminFixtures,name)){
   if(body.sim||name==='getMachineDetailById')deviceReads.push(body.sim||body.mid);
   const data=adminFixtures[name](body);
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({success:true,code:1000,data,totalItems:data.length}));return;
  }
  const unpaged=['selectWorkorderReportDataByTime','selectProceduresReportDataByTime'].includes(name);
  if(unpaged)assert.deepEqual(Object.keys(body).sort(),['endTime','startTime']);
  const rows=fixtureRows[name](body),data=name==='getTrilightCurrentColorList'||unpaged?rows:rows.slice((body.pageNum-1)*body.pageSize,body.pageNum*body.pageSize);
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({success:true,code:1000,totalItems:unpaged?undefined:rows.length,data}));
 }catch{res.writeHead(500);res.end('Synthetic fixture contract failed');}
});
await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve));const fakePort=fake.address().port;
const probe=http.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port,origin='http://127.0.0.1:'+port;await new Promise(resolve=>probe.close(resolve));
const env={...Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^DOON_|^SMTP_|^IE_MAIL_/i.test(name))),DOON_BUILD_DIR:dist,DOON_DATA_DIR:root,DOON_PORT:String(port),DOON_HOST:'127.0.0.1',DOON_SERVER_MODE:'internal',DOON_NO_AUTO_BACKUP:'1',DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0',DOON_MES_HISTORY_START:syncDay,DOON_MES_PROCEDURE_HISTORY_START:'2099-01-01',DOON_MES_RECENT_RECHECK_DAYS:'1',DOON_MES_READONLY_ENABLED:'1',DOON_MES_ALLOW_HTTP:'1',DOON_MES_BASE_URL:`http://127.0.0.1:${fakePort}/lightmesapi`,DOON_MES_ACCESS_KEY_ID:'synthetic-browser-key',DOON_MES_ACCESS_KEY_SECRET:'synthetic-browser-secret',DOON_MES_WORKORDER_STATUSES:'[1,2,3,5,9]'};
const checks=[];const pass=m=>{checks.push(m);console.log('PASS '+m);};
async function api(route,body){const response=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];const result=await response.json();assert.equal(response.status,200,route+' '+JSON.stringify(result));return result;}
function seedPmcOrders(){
 const seed=new DatabaseSync(path.join(root,'workspace.sqlite'));
 try{
  const insert=seed.prepare("INSERT INTO records(id,kind,data) VALUES (?,'order',?)");
  for(const [index,orderNo,quantity,received,kit] of [
   [1,'SYN-MES-002',100,100,'2026-12-03'],
   [2,'SYN-MES-060',120,85,''],
   [3,'SYN-MES-010',35000,'',''],
   [4,'SYN-MES-012',70,null,''],
  ]){
   const id=`synthetic-pmc-order-${index}`,plannedDate='2026-12-06';
   const order={id,kind:'order',version:1,createdAt:syncDay+'T00:00:00Z',updatedAt:syncDay+'T00:00:00Z',updatedBy:'Synthetic fixture',source:'synthetic-pmc.xlsx',orderNo,customer:'B',customerPO:'',drawing:'SYN-PMC',color:`SYN-${index}`,lens:'SYN',batch:'',quantity,requestedDate:plannedDate,ownerUsername:'',stage:'生产中',plannedDate,shipDate:'',promisedDate:'',promiseConfirmed:false,customerNote:'',arrangement:'',notes:'',sourceStatus:'正式订单',extra:{},lifecycle:'active',ledger:{columns:{A:'DOON',C:'B',I:orderNo,M:String(quantity),U:plannedDate,AC:'2026-12-01',AD:'-',AE:kit,BF:String(received),BG:'2026-12-05'},sourceRow:index+3,sheet:'动态表',filename:'synthetic-pmc.xlsx',sourceHash:'synthetic-pmc',issues:[],ownerName:'',originalOutstanding:String(quantity-received)}};
   if(received===null)delete order.ledger;
   insert.run(id,JSON.stringify(order));
  }
 }finally{seed.close();}
}
async function checkAdminBoards(page,assertNoPageOverflow){
 const nav=page.locator('[data-department-id="production"]');
 const link=topic=>nav.locator('[data-nav-id="mes-'+topic+'"]');
 const boards=page.locator('[data-mes-topic]');
 const button=name=>boards.getByRole('button',{name,exact:true});
 const field=name=>boards.getByLabel(name,{exact:true});
 const table=name=>boards.getByRole('table',{name:'MES '+name,exact:true});
 const chart=name=>boards.getByRole('figure',{name,exact:true});
 const card=label=>boards.locator('.pmc-dash-kpi').filter({has:page.getByText(label,{exact:true})});
 const endpoint='**/api/workspace/mes-admin-query';
 const open=async topic=>{
  const toggle=nav.locator('.department-navigation-toggle');
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  await link(topic).press('Enter');
  await page.waitForURL('**/mes-'+topic);
  await page.locator('[data-mes-topic="mes-'+topic+'"]').waitFor();
  assert.equal(await button('查询').count(),0);
 };
 const idle=async()=>{await boards.getByRole('status').filter({hasText:/分钟更新|已关闭自动同步/}).first().waitFor();};
 const dashboardEndpoint='**/api/workspace/mes-dashboard-data*';
 let syncIntervalSeconds=300,staleLights=false;
 const timedDashboard=async route=>{
  const response=await route.fetch();
  const data=await response.json();
  if(staleLights)data.sourceStatus.trilights.state='stale';
  await route.fulfill({response,json:{...data,lastError:'',syncIntervalSeconds}});
 };
 const captureBoard=async (topic,content)=>{
  await boards.getByRole('status').filter({hasText:/每\s*5\s*分钟更新/}).first().waitFor();
  await page.mouse.move(0,0);
  await page.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});
  await page.screenshot({path:path.join(root,'mes-'+topic+'-first-screen.png'),animations:'disabled'});
  const widget=content.locator('xpath=ancestor::article[contains(@class,"pmc-dash-widget")][1]');
  await widget.screenshot({path:path.join(root,'mes-'+topic+'-widget.png'),animations:'disabled'});
 };
 await page.setViewportSize({width:1440,height:1000});
 assert.equal(await page.getByRole('button',{name:/专题看板/}).count(),0);
 for(const topic of ['equipment','piecework','quality','organization'])assert.equal(await link(topic).count(),1);
 assert.equal(await link('lights').count(),0);
 const checkSource=req=>{
  if(!req.url().includes('/mes-admin-query')||req.method()!=='POST')return;
  const {source}=req.postDataJSON();
  if(Object.hasOwn(removedSources,source))removedReads.push(source);
 };
 page.on('request',checkSource);
 await page.route(dashboardEndpoint,timedDashboard);
 await open('equipment');
 const title=name=>boards.getByRole('heading',{level:3,name,exact:true});
 const widget=name=>boards.locator('.pmc-dash-widget').filter({has:page.getByRole('heading',{level:3,name,exact:true})});
 const checkDeviceBar=async()=>{
  const bar=boards.locator('.pmc-dash-bar');
  await bar.waitFor();
  assert.equal(await bar.locator('input[type="date"]').count(),0);
  assert.equal(await bar.getByRole('group',{name:'统计时间范围'}).count(),0);
  assert.equal(await bar.getByRole('button',{name:/^(今天|近\d+天|近半年|全部)$/}).count(),0);
 };
 const fleet=boards.getByLabel('MES 设备状态看板',{exact:true});
 const cards=fleet.locator('.device-card');
 const machine=fleet.locator('.device-card-name').filter({hasText:'自动装配机'});
 await machine.waitFor();
 await chart('设备在线分布').waitFor();
 await idle();
 await table('设备台账').waitFor();
 await title('实时状态').waitFor();
 assert.equal(await title('上次快照').count(),0);
 await checkDeviceBar();
 assert.doesNotMatch(await boards.innerText(),/设备点检|故障维修|设备保养|换模记录|模具保养/);
 assert.equal(await boards.getByRole('group',{name:'统计时间范围'}).count(),0);
 assert.equal(await boards.locator('input[type="date"]').count(),0);
 assert.equal(await field('查询日期').count(),0);
 assert.equal(await table('设备详情').count(),0);
 assert.equal(await cards.count(),69);
 const activeCard=await machine.innerText();
 assert.match(activeCard,/SYN-MES-060/);
 assert.match(activeCard,/包装/);
 assert.doesNotMatch(activeCard,/SYN-MES-059|复检/);
 assert.equal(await cards.filter({hasText:'SYN-MES-060'}).count(),1);
 const deviceGroups=fleet.locator('.mes-device-group');
 assert.equal(await deviceGroups.count(),10);
 assert.equal(await deviceGroups.filter({hasText:'装配车间'}).locator('.device-card').count(),2);
 assert.equal(await deviceGroups.filter({hasText:'检验车间'}).locator('.device-card').count(),1);
 await assertNoPageOverflow();
 await captureBoard('equipment',fleet);
 await fleet.screenshot({path:path.join(root,'mes-equipment-desktop.png')});
 await page.getByRole('button',{name:'收起导航栏',exact:true}).click();
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'展开导航栏',exact:true}).waitFor();
 await assertNoPageOverflow();
 assert.equal(await cards.count(),69);
 await page.mouse.move(0,0);
 await fleet.screenshot({path:path.join(root,'mes-equipment-mobile.png')});
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'展开导航栏',exact:true}).click();
 const search=boards.getByRole('searchbox',{name:'搜索设备',exact:true});
 await search.fill('SYN-MES-060');
 await cards.nth(1).waitFor({state:'hidden'});
 await machine.waitFor();
 assert.equal(await cards.count(),1);
 await search.fill('SYN-MES-059');
 await cards.first().waitFor({state:'hidden'});
 assert.equal(await cards.count(),0);
 pass('设备卡片显示正在加工的工单和工序，工单号可定位设备，同机已结束的任务不能命中。');
 await search.fill('光学检测');
 await cards.first().waitFor();
 assert.match(await cards.innerText(),/光学检测仪/);
 await search.fill('M69');
 await cards.getByText('九号精雕机',{exact:true}).waitFor();
 assert.equal(await cards.count(),1);
 await search.fill('装配车间');
 await machine.waitFor();
 assert.equal(await cards.count(),2);
 await button('筛选未接入').click();
 assert.equal(await cards.count(),1);
 assert.match(await cards.innerText(),/手工装配台/);
 await search.clear();
 await cards.nth(51).waitFor();
 assert.equal(await cards.count(),52);
 await button('筛选全部设备').click();
 assert.equal(await cards.count(),69);
 assert.deepEqual(deviceReads,[]);
 pass('设备名称、编号和部门搜索可与接入状态组合筛选，清空搜索保留状态筛选。桌面与手机均无页面溢出。');
 await button('只看已接入').click();
 assert.equal(await cards.count(),17);
 assert.equal(await cards.filter({hasText:'手工装配台'}).count(),0);
 assert.equal(await cards.filter({hasText:'光学检测仪'}).count(),1);
 assert.equal(await field('查询日期').count(),0);
 await captureBoard('lights',fleet);
 await fleet.screenshot({path:path.join(root,'mes-lights.png')});
 await button('筛选关灯').click();
 assert.equal(await cards.count(),2);
 await button('查看筛选设备明细').click();
 assert.equal(await table('设备台账').locator('tbody tr').count(),2);
 await button('查看全部明细').click();
 await button('筛选离线').click();
 assert.equal(await cards.count(),1);
 await button('查看筛选设备明细').click();
 await table('设备台账').getByText('光学检测仪',{exact:true}).waitFor();
 assert.equal(await table('设备台账').locator('tbody tr').count(),1);
 await button('查看全部明细').click();
 await button('筛选全部设备').click();
 assert.equal(await cards.count(),69);
 assert.deepEqual(deviceReads,[]);
 pass('设备信息可从全部 69 台切换到已接入三色灯的 17 台，按关灯或离线筛选明细，再恢复全部设备。');
 await machine.click();
 await table('设备详情').getByText('自动装配机',{exact:true}).waitFor();
 await chart('灯色时长分布').waitFor();
 await idle();
 await checkDeviceBar();
 const lightDetails=widget('三色灯明细');
 await lightDetails.getByLabel('查询日期',{exact:true}).waitFor();
 assert.equal(await field('查询日期').count(),1);
 assert.equal(await boards.locator('input[type="date"]').count(),1);
 assert.deepEqual(new Set(deviceReads),new Set(['501','SIM-1']));
 await card('每日时长').click();
 await table('每日时长').getByText('7200',{exact:true}).waitFor();
 await field('查询日期').fill(syncDay);
 await table('每日时长').getByText('3600',{exact:true}).waitFor();
 const timeline=chart('24 小时灯色时间轴');
 await timeline.getByText('1小时',{exact:true}).waitFor();
 await timeline.getByText('2 段时间缺失或无效，未计时。',{exact:true}).waitFor();
 assert.equal(await timeline.getByRole('listitem').count(),1);
 assert.match(await timeline.getByRole('listitem').getAttribute('title'),/23:00 - 24:00/);
 pass('跨午夜灯色按查询日截取，结束缺失和零时长不补时。');
 await table('每日时长').getByText('0',{exact:true}).waitFor();
 await table('每日时长').getByText('未提供',{exact:true}).waitFor();
 assert.equal(await boards.getByRole('alert').count(),0);
 await button('返回全部设备').click();
 await table('设备台账').waitFor();
 assert.equal(await field('查询日期').count(),0);
 assert.equal(await table('设备详情').count(),0);
 assert.equal(await cards.count(),69);
 assert.equal(await fleet.locator('.device-card[aria-pressed="true"]').count(),0);
 assert.equal(await boards.getByRole('alert').count(),0);
 assert.deepEqual(new Set(deviceReads),new Set(['501','SIM-1']));
 pass('选中设备后默认展示本机详情，仅三色灯明细提供单日查询。返回设备台账后清除选中状态。');
 staleLights=true;
 await page.goto(new URL('/mes-lights',page.url()).href,{waitUntil:'domcontentloaded'});
 await page.locator('[data-mes-topic="mes-equipment"]').waitFor();
 await title('上次快照').waitFor();
 assert.equal(await title('实时状态').count(),0);
 await checkDeviceBar();
 await page.unroute(dashboardEndpoint,timedDashboard);
 staleLights=false;
 pass('三色灯旧链接进入设备信息，过期时标为上次快照，页面顶部不出现日期或范围按钮。');
 await open('quality');
 await chart('检验结果分布').waitFor();
 await chart('按日检验批次').waitFor();
 await table('生产检验批').getByText('QA-0',{exact:true}).waitFor();
 assert.match(await field('物料').inputValue(),/合成镜架/);
 await card('物料工艺详情').click();
 await table('物料工艺详情').getByText('合成包装工序',{exact:true}).first().waitFor();
 const qa=chart('各工序质检合格率');
 const rejected=qa.getByRole('button').filter({hasText:'SYN-判退'});
 await rejected.getByText('合格率 0.0%',{exact:true}).waitFor();
 assert.match(await rejected.innerText(),/不良 3/);
 assert.doesNotMatch(await qa.getByRole('button').filter({hasText:'SYN-待定'}).innerText(),/%/);
 await rejected.click();
 await table('生产检验批').getByText('NOT OK',{exact:true}).waitFor();
 assert.equal(await table('生产检验批').locator('tbody tr').count(),3);
 pass('否定判定不计合格，待定批次不显示虚假合格率，点击返回原始检验批。');
 const flow=chart('物料工艺路线流程图');
 const route=flow.getByRole('region',{name:/SYN-同名路线.*ID 11/});
 await route.getByText('1 道工序',{exact:true}).waitFor();
 await flow.getByRole('region',{name:/SYN-同名路线.*ID 12/}).getByText('0 道工序',{exact:true}).waitFor();
 const numbered=flow.getByRole('region',{name:/SYN-同名路线.*ID 13/});
 for(const name of ['STEP-A','STEP-B'])await numbered.getByRole('button',{name,exact:true}).waitFor();
 assert.equal(await flow.getByRole('button').count(),3);
 await route.getByRole('button',{name:/2 条参数/}).press('Enter');
 await table('物料工艺详情').getByText('SYN-SECOND',{exact:true}).waitFor();
 assert.equal(await table('物料工艺详情').locator('tbody tr').count(),2);
 pass('同名路线分开，空路线不生成工序，只有编号的工序可区分，两套参数在一道工序中完整回读。');
 await boards.getByRole('status').filter({hasText:'已关闭自动同步'}).first().waitFor();
 syncIntervalSeconds=2;
 await page.route(dashboardEndpoint,timedDashboard);
 await open('piecework');
 assert.equal(await field('开始日期').inputValue(),'2026-06-01');
 assert.equal(await field('结束日期').inputValue(),dashboardDay);
 await table('个人计件').getByText('SYN-WO-100',{exact:true}).waitFor();
 await chart('按生产日分配工时').waitFor();
 const hours=chart('各工种员工分配工时');
 await hours.waitFor();
 await idle();
 assert.doesNotMatch(await boards.innerText(),/作业员积分|工作中心责任人/);
 await boards.getByRole('status').filter({hasText:'分钟更新'}).first().waitFor();
 await page.waitForResponse(res=>res.url().includes('/mes-admin-query')&&res.request().postDataJSON()?.source==='pieceWork'&&res.ok());
 syncIntervalSeconds=300;
 await captureBoard('piecework',hours);
 await page.unroute(dashboardEndpoint,timedDashboard);
 pass('保持在生产计件页面即可自动刷新，期间无需点查询或刷新。');
 await page.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:path.join(root,'mes-admin-desktop.png'),fullPage:true});
 await hours.locator('..').screenshot({path:path.join(root,'mes-positions.png')});
 await page.getByRole('button',{name:'收起导航栏',exact:true}).click();
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'展开导航栏',exact:true}).waitFor();
 await assertNoPageOverflow();
 await chart('按生产日分配工时').waitFor();
 await hours.waitFor();
 await page.mouse.move(0,0);
 await page.screenshot({path:path.join(root,'mes-admin-mobile.png'),fullPage:true});
 await checkRanking('检验工',[[/陈敏.*W3/,9.5],[/陈敏.*W4/,9],[/方悦/,7]]);
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'展开导航栏',exact:true}).click();
 function byPosition(name){return hours.getByRole('group',{name,exact:true});}
 const piecework=table('个人计件');
 async function checkRanking(position,expected){
  const employees=byPosition(position).getByRole('button');
  assert.equal(await employees.count(),expected.length);
  const bars=await employees.locator('.pmc-dash-hbar-track > span').evaluateAll(nodes=>nodes.map(bar=>({
   width:parseFloat(bar.style.width),actual:bar.getBoundingClientRect().width,
  })));
  assert(bars[0].actual>0);
  for(const [index,[name,value]] of expected.entries()){
   const row=employees.nth(index);
   assert.match(await row.innerText(),name);
   const {width,actual}=bars[index];
   assert(Math.abs(width-100*value/expected[0][1])<0.01,position+'应按本工种最大工时计算条形宽度');
   assert(Math.abs(actual-bars[0].actual*value/expected[0][1])<1,position+'同组条形实际长度应与数值成正比');
  }
 }
 await checkRanking('装配工',[[/林晨/,9],[/周宁/,7]]);
 await checkRanking('检验工',[[/陈敏.*W3/,9.5],[/陈敏.*W4/,9],[/方悦/,7]]);
 assert.equal(await hours.getByRole('button').count(),7);
 await button('筛选姓名').waitFor();
 const unknownRow=piecework.locator('tbody tr').filter({hasText:'SYN-WO-106'});
 await unknownRow.getByText('W7',{exact:true}).waitFor();
 const employeeNames=/周宁|林晨|陈敏|方悦|吴桐|合成员工/;
 assert.doesNotMatch(await unknownRow.innerText(),employeeNames);
 const beforeNames=syntheticHttpRequests;
 const matches=piecework.locator('tbody tr');
 for(const [position,code,name,value] of [['包装工','W6','吴桐',6],['工种未提供','W7','W7',5]]){
  const group=byPosition(position);
  const employee=group.getByRole('button');
  const label=await employee.innerText();
  assert(label.includes(name)&&label.includes(String(value)));
  if(code==='W7')assert.doesNotMatch(label,employeeNames);
  assert.equal(await group.locator('.pmc-dash-hbar-track').count(),0);
  await employee.click();
  await button('查看全部明细').waitFor();
  assert.equal(await matches.count(),4);
  assert.equal(await matches.getByText(code,{exact:true}).count(),4);
  await button('查看全部明细').click();
 }
 pass('分配工时在同工种内排序和比较，单人或未知工种只展示工时，仍能查看本人明细。');
 await byPosition('检验工').getByRole('button').filter({hasText:'W3'}).click();
 await button('查看全部明细').waitFor();
 assert.equal(await matches.count(),5);
 assert.equal(await matches.getByText('W3',{exact:true}).count(),5);
 const lastMatch=matches.filter({hasText:'SYN-WO-130'});
 await lastMatch.getByText('陈敏',{exact:true}).click();
 const pieceDetail=page.getByRole('dialog',{name:'个人计件详情',exact:true});
 for(const value of ['陈敏','W3','SYN-WO-130'])await pieceDetail.getByText(value,{exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await pieceDetail.waitFor({state:'hidden'});
 await button('查看全部明细').click();
 assert.equal(syntheticHttpRequests,beforeNames);
 pass('计件排名显示姓名，区分同名员工，未匹配工号不误配。按姓名筛选和打开明细无需再查询 MES。');
 async function checkColor(name,selector,tone){
  const [expected,...actual]=await chart(name).evaluate((figure,{selector,tone})=>{
   const marker=document.createElement('i');
   marker.style.backgroundColor='var(--pmc-chart-'+tone+')';
   figure.append(marker);
   const color=getComputedStyle(marker).backgroundColor;
   marker.remove();
   return [color,...Array.from(figure.querySelectorAll(selector),node=>getComputedStyle(node).backgroundColor)];
  },{selector,tone});
  assert.notEqual(expected,'rgba(0, 0, 0, 0)');
  assert.deepEqual([...new Set(actual)],[expected],name+' '+selector);
 }
 const periods=boards.getByRole('group',{name:'统计时间范围',exact:true});
 for(const [label,start,count] of [['今天',dashboardDay,2],['近7天',daysBeforeSync(6),32],['近30天',daysBeforeSync(29),32],['全部','2026-06-01',32]]){
  const shortcut=periods.getByRole('button',{name:label,exact:true});
  await shortcut.click();
  assert.equal(await shortcut.getAttribute('aria-pressed'),'true');
  assert.equal(await field('开始日期').inputValue(),start);
  assert.equal(await field('结束日期').inputValue(),dashboardDay);
  await idle();
  await card('个人计件').locator('.pmc-dash-kpi-val').filter({hasText:new RegExp('^'+count+'条$')}).waitFor();
  const totals=await boards.locator('.pmc-dash-kpis .pmc-dash-kpi-val').allTextContents();
  assert.deepEqual(totals,count===2?['2条','2','2','2','1.5']:['32条','3','7','32','52.5']);
  if(label==='近7天'){
   await page.mouse.move(0,0);
   for(const [trend,rank,tone] of [['每日计件记录','各工序计件记录','main'],['按生产日分配工时','各工种员工分配工时','safe']]){
    await checkColor(trend,'.mes-trend-dot.seg-ok',tone);
    await checkColor(trend,'.pmc-dash-legend .seg-ok',tone);
    await checkColor(rank,'.pmc-dash-hbar-track .seg-ok',tone);
   }
   pass('计件记录与工时的趋势、图例和条形分别显示蓝色和绿色。');
   const heatmap=chart('每日个人产出');
   const metric=name=>heatmap.getByRole('button',{name,exact:true});
   const assembly=heatmap.getByRole('region',{name:'装配工 · 包装',exact:true});
   const inspection=heatmap.getByRole('region',{name:'检验工 · 包装',exact:true});
   await assembly.waitFor();
   await inspection.waitFor();
   const grid=assembly.getByRole('table');
   const beforeHeatmap=syntheticHttpRequests;
   await metric('分配工时').click();
   assert.equal(await grid.getByRole('button',{name:'周宁，'+start+'，分配工时 0',exact:true}).innerText(),'0');
   await metric('林晨，'+start+'，分配工时 缺').waitFor();
   await grid.getByText('—',{exact:true}).first().waitFor();
   await metric('工单数').click();
   await metric('周宁，'+start+'，工单数 1').waitFor();
   await metric('分配数量').click();
   await metric('周宁，'+start+'，分配数量 20').press('Enter');
   await button('查看全部明细').waitFor();
   assert.equal(await matches.count(),1);
   await matches.getByText('SYN-WO-100',{exact:true}).waitFor();
   await card('涉及员工').press('Enter');
   await button('查看全部明细').waitFor({state:'hidden'});
   assert.equal(await matches.count(),25);
   assert.equal(syntheticHttpRequests,beforeHeatmap);
   pass('计件概览随日期汇总记录、设备、员工、工单和已知工时，键盘打开完整明细不重复查询。');
   pass('个人产出直接按工种和工序平铺多个视图并切换三项指标，区分零值、缺值和无记录。键盘选择员工日期只联动对应计件明细。');
   const captureWeek=async (width,height,file)=>{
    await page.setViewportSize({width,height});
    await page.mouse.move(0,0);
    await page.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});
    await assertNoPageOverflow();
    await page.screenshot({path:path.join(root,file),fullPage:true,animations:'disabled'});
   };
   await captureWeek(1440,2100,'mes-piecework-week-desktop.png');
   await page.getByRole('button',{name:'收起导航栏',exact:true}).click();
   await captureWeek(390,3800,'mes-piecework-week-mobile.png');
   await page.setViewportSize({width:1440,height:1000});
   await page.getByRole('button',{name:'展开导航栏',exact:true}).click();
   await page.mouse.move(0,0);
   await page.screenshot({path:path.join(root,'mes-piecework-week.png'),animations:'disabled'});
  }
 }
 await field('开始日期').fill(daysBeforeSync(13));
 const outputWeek=chart('每日个人产出');
 await outputWeek.getByText(/不完整.*已知 10/).waitFor();
 const previousPeriod=outputWeek.getByRole('button',{name:'上一期',exact:true});
 assert.equal(await outputWeek.getByRole('region').count(),1);
 await outputWeek.getByRole('button',{name:'工单数',exact:true}).click();
 await outputWeek.locator('.mes-heat-card-meta').getByText('1',{exact:true}).last().waitFor();
 assert.match(await outputWeek.locator('.mes-heat-card-meta').textContent(),/合计\s*1$/);
 await outputWeek.getByRole('button',{name:'分配数量',exact:true}).click();
 await previousPeriod.click();
 await outputWeek.getByRole('region',{name:'检验工 · 包装',exact:true}).waitFor();
 assert.equal(await outputWeek.getByRole('region').count(),1);
 assert.match(await outputWeek.locator('.mes-heat-card-meta').textContent(),/合计\s*0$/);
 await outputWeek.getByRole('button',{name:'下一期',exact:true}).click();
 await outputWeek.getByText(/不完整.*已知 10/).waitFor();
 pass('统一翻页后只展示当期工种，缺项保留已知小计，真实零值单列，共用工单跨人员和日期只计一次。');
 await field('开始日期').fill(daysBeforeSync(10));
 assert.equal(await periods.getByRole('button',{pressed:true}).count(),0);
 await card('个人计件').getByText('暂无记录').waitFor();
 assert.equal(await boards.getByRole('table').count(),0);
 assert.equal(await boards.getByRole('figure').count(),0);
 pass('四个车间子页面自动读取各自的专题，日期变化自行更新，设备和物料直接使用可选项。');

 await open('organization');
 await idle();
 assert.equal(await field('业务对象').count(),0);
 assert.doesNotMatch(await boards.innerText(),/自定义字段|可选字段/);
 await card('部门列表').click();
 await table('部门列表').getByText('装配车间',{exact:true}).waitFor();
 await card('安灯配置').click();
 await field('部门名称').fill('装配车间');
 await boards.getByText('当前范围暂无记录。',{exact:true}).waitFor();
 await page.screenshot({path:path.join(root,'mes-admin-empty.png'),fullPage:true});
 failingEndpoints.add('selectAndonConfigByDName');
 const department=await field('部门名称').evaluate(input=>Array.from(input.list.options,o=>o.value).find(s=>s.includes('包装线')));
 assert(department);
 await field('部门名称').fill(department);
 await boards.getByRole('alert').waitFor();
 await chart('部门人数分布').waitFor();
 failingEndpoints.clear();
 await button('重试').click();
 await table('安灯配置').getByText('只读安灯内容',{exact:true}).waitFor();
 await idle();
 await card('员工列表').click();
 const staff=table('员工列表');
 await staff.waitFor();
 await chart('部门人数分布').waitFor();
 const organization=chart('部门组织架构视图');
 const involved=boards.locator('.mes-plan-stat').filter({has:page.getByText('涉及部门',{exact:true})}).locator('strong');
 await involved.filter({hasText:/^3$/}).waitFor();
 for(const [did,code] of [['101','W1'],['102','W3']]){
  const group=organization.getByRole('button').filter({hasText:'生产车间 · ID '+did});
  await group.getByText('8 人',{exact:true}).waitFor();
  await group.press('Enter');
  await button('查看全部明细').waitFor();
  assert.equal(await staff.locator('tbody tr').count(),8);
  assert.equal(await involved.innerText(),'1');
  assert.equal(await staff.getByText(code,{exact:true}).count(),1);
  await button('查看全部明细').click();
 }
 assert.equal(await chart('部门人数分布').getByRole('button').count(),3);
 pass('同名部门按 ID 计算人数，组织树和部门排行一致，点开员工明细不串组。');
 const beforeFilter=syntheticHttpRequests;
 await chart('部门人数分布').getByRole('button').first().click();
 await button('查看全部明细').waitFor();
 const departments=await staff.locator('tbody tr').getByText(/^(装配车间|生产车间)$/).allTextContents();
 assert.equal(new Set(departments).size,1);
 assert.equal(departments.length,15);
 await button('查看全部明细').click();
 assert.equal(await staff.locator('tbody tr').count(),25);
 assert.equal(syntheticHttpRequests,beforeFilter);
 pass('车间看板显示分布与趋势，区分零值和缺失值。点击部门图表可筛选并恢复全部明细，无需重新查询。');
 await button('下一页').click();
 await staff.getByText('合成员工30',{exact:true}).waitFor();
 await button('上一页').click();
 await button('筛选职务').click();
 const pop=page.locator('.excel-filter-popover');
 await pop.getByRole('button',{name:'按条件筛选',exact:true}).click();
 await pop.getByLabel('筛选职务起始值',{exact:true}).fill('合成末页岗位');
 await pop.getByRole('button',{name:'确定',exact:true}).click();
 const employee=staff.getByText('合成员工30',{exact:true});
 await employee.press('Enter');
 const detail=page.getByRole('dialog',{name:'员工详情',exact:true});
 await detail.waitFor();
 assert.match(await detail.innerText(),/完整备注\n完整备注/);
 await page.keyboard.press('Escape');
 await detail.waitFor({state:'hidden'});
 assert(await employee.evaluate(el=>document.activeElement===el));
 pass('组织与配置支持空态、失败后重试、全量筛选后分页、完整详情及键盘返回焦点。');

 const gate=Promise.withResolvers();
 await page.route(endpoint,async route=>{
  await gate.promise;
  await route.fulfill({json:{rows:[{employeeName:'合成过期结果'}],total:1}}).catch(()=>{});
 },{times:1});
 try{
  await button('刷新').click();
  await boards.getByRole('status').filter({hasText:'正在读取'}).first().waitFor();
  await open('equipment');
 }finally{gate.resolve();}
 await card('设备台账').click();
 await table('设备台账').waitFor();
 assert.doesNotMatch(await boards.innerText(),/合成过期结果|合成员工30/);
 const team=page.getByRole('combobox',{name:'统一工作组',exact:true});
 async function switchTeam(value){
  await page.goto(origin+'/customers');
  await team.selectOption(value);
  await page.goto(origin+'/mes-dashboard');
  await page.locator('[data-mes-dashboard] .pmc-dash-kpis').waitFor();
 }
 await switchTeam('__ungrouped');
 assert.equal(await link('equipment').count(),1);
 assert.equal(await boards.count(),0);
 assert.equal(await page.getByRole('button',{name:'同步 MES',exact:true}).count(),0);
 const topicSnapshot=page.waitForResponse(res=>res.url().endsWith('/mes-dashboard-data?topic=mes-equipment'));
 await open('equipment');
 const topicData=await (await topicSnapshot).json();
 assert.equal(topicData.workorders.length,fixtures.length);
 assert.equal(topicData.canRefresh,false);
 assert.equal(topicData.pmc,undefined);
 assert.equal(await team.count(),0);
 await machine.filter({hasText:'SYN-MES-060'}).waitFor();
 await page.goto(origin+'/mes-dashboard');
 assert.equal(await team.inputValue(),'__ungrouped');
 pass('工作组选择只筛选主看板。设备专题显示全厂工单，不附带 PMC 数据，返回主看板仍保留原组。');
 await switchTeam('');
 await page.route(endpoint,route=>route.fulfill({status:403,json:{error:'合成撤权'}}));
 await link('equipment').click();
 await page.getByRole('alert').filter({hasText:'查询权限已变化'}).waitFor();
 assert.equal(await boards.count(),0);
 await page.unroute(endpoint);
 page.off('request',checkSource);
 assert.deepEqual(removedReads,[]);
 pass('打开看板、切换设备、自动刷新和调整日期均未请求已移除的 MES 来源。');
 pass('切换页面丢弃迟到结果，拒绝访问后撤回看板。');
}
try{
 execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,stdio:'pipe',windowsHide:true});
 seedPmcOrders();
 const initial=(await fs.readFile(path.join(root,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\n]+)/)[1];
 server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,stdio:'pipe',windowsHide:true});serverDone=new Promise(resolve=>server.once('exit',resolve));server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);
 let ready=false;for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Synthetic server exited');try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert(ready);
 await api('auth/login',{username:'admin',password:initial});await api('auth/password',{currentPassword:initial,password:'Synthetic-Mes-Browser-2026!'});
 const before=await api('workspace/data');await api('workspace/mes-dashboard-refresh',{date:syncDay});
 const pw=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
 browser=await pw.chromium.launch({headless:true,...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'}),args:['--no-proxy-server']});const context=await browser.newContext({viewport:{width:1440,height:1000}});const split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin}]);const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/department');const group=page.locator('[data-department-id="production"]');
 const toggle=group.locator('.department-navigation-toggle');if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
 await group.locator('[data-nav-id="mes-dashboard"]').click();await page.waitForURL('**/mes-dashboard');await page.getByRole('heading',{name:'MES 看板',exact:true}).waitFor();assert.equal(await group.locator('[data-nav-id="mes"]').count(),0);pass('The production submenu opens the MES dashboard without a manual reconciliation step.');
 const dashboard=page.locator('[data-mes-dashboard]'),ledger=page.getByRole('button',{name:/明细台账/});
 const tab=(name)=>page.getByRole('tab',{name});
 const sourceTable=(name)=>page.getByRole('table',{name,exact:true});
 const workorderLink=(table,number)=>table.getByRole('button',{name:`查看工单 SYN-MES-${number} 详情`,exact:true}).first();
 const customer=page.getByLabel('MES 客户筛选',{exact:true});
 const pmcMetrics=dialog=>dialog.getByRole('region',{name:'PMC 排期总表订单指标',exact:true});
 db=new DatabaseSync(path.join(root,'workspace.sqlite'),{readOnly:true});
 const fingerprint=()=>db.prepare('SELECT id,kind,data FROM records ORDER BY id').all(),beforeDetail=fingerprint();
 await dashboard.locator('.pmc-dash-kpis').waitFor();assert.equal(await dashboard.locator('.pmc-dash-kpis .pmc-dash-kpi').count(),6);
 const kpiCards=dashboard.locator('.pmc-dash-kpis .pmc-dash-kpi');
 assert.doesNotMatch(await dashboard.innerText(),/OTD|完工时效|订单准时率/i);
 assert.equal(await dashboard.getByRole('img',{name:/OTD|完工时效|准时率/i}).count(),0);
 const overdueKpi=kpiCards.filter({hasText:'逾期未完工订单'});
 const overdueValue=overdueKpi.locator('.pmc-dash-kpi-val');
 assert.match(await overdueValue.innerText(),/^3\s*单$/);
 assert.match(await overdueKpi.innerText(),/全部在制\s*·\s*基准日 \d{4}-\d{2}-\d{2}/);
 assert.match(await kpiCards.filter({hasText:'正在生产订单'}).innerText(),/在制 59 单 · 未完工 60 张工单/);
 assert.match(await overdueKpi.innerText(),/另有 1 单缺少工单交期/);
 assert.equal(await kpiCards.filter({hasText:'订单平均周期'}).locator('.pmc-dash-kpi-val').innerText(),'—');
 const shortageKpi=kpiCards.filter({hasText:'订单总欠数'});
 const shortageValue=shortageKpi.locator('.pmc-dash-kpi-val');
 assert.match(await shortageValue.innerText(),/^35,035\s*副$/);
 const kpiWidget=dashboard.locator('.pmc-dash-widget').filter({has:page.getByRole('heading',{name:/核心生产指标/})});
 async function checkKpiLayout(columns){
  const layout=await kpiCards.evaluateAll(cards=>({
   columns:new Set(cards.map(card=>card.offsetLeft)).size,
   overflow:cards.filter(card=>[card,...card.children].some(node=>
    node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1
   )).map(card=>card.innerText),
  }));
  assert.deepEqual(layout,{columns,overflow:[]});
 }
 await checkKpiLayout(6);
 const kpiMenu=kpiWidget.getByRole('button',{name:/核心生产指标.*菜单/});
 await kpiMenu.press('Enter');
 await page.getByRole('group',{name:'快捷宽度'}).getByRole('button',{name:'1/2',exact:true}).press('Enter');
 await page.keyboard.press('Escape');
 await checkKpiLayout(3);
 const handle=kpiWidget.locator('.pmc-dash-resize-e');
 await handle.scrollIntoViewIfNeeded();
 const box=await handle.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.down();
 await page.mouse.move(5,box.y+box.height/2,{steps:5});
 await page.mouse.up();
 await checkKpiLayout(2);
 await shortageKpi.click();
 const shortages=page.getByRole('dialog',{name:'订单入仓欠数明细',exact:true});
 await shortages.waitFor();
 const pendingShortages=shortages.getByRole('button',{name:/待核实\D*57\b/});
 const knownShortages=shortages.getByRole('button',{name:/已计算\D*2\b/});
 await pendingShortages.waitFor();
 assert.match(await shortages.innerText(),/SYN-MES-012/);
 assert.doesNotMatch(await shortages.innerText(),/SYN-MES-060|SYN-MES-010/);
 const shortageSearch=shortages.getByPlaceholder('搜索客户、订单号或工单号');
 await shortageSearch.fill('SYN-MES-058');
 await shortages.getByText('SYN-MES-058',{exact:false}).first().waitFor();
 assert.doesNotMatch(await shortages.innerText(),/SYN-MES-012/);
 await shortageSearch.clear();
 await knownShortages.click();
 const calculated=await shortages.innerText();
 assert.match(calculated,/SYN-MES-060/);
 assert.match(calculated,/35\s*副/);
 assert.match(calculated,/SYN-MES-010/);
 assert.match(calculated,/35,000\s*副/);
 assert.doesNotMatch(calculated,/SYN-MES-002|SYN-MES-012|SYN-MES-058/);
 await page.keyboard.press('Escape');
 await shortages.waitFor({state:'hidden'});
 await dashboard.getByRole('button',{name:'恢复默认布局',exact:true}).click();
 await checkKpiLayout(6);
 pass('MES KPI cards keep long values, units and descriptions inside their borders after keyboard resizing, dragging and reset.');
 assert.deepEqual(fingerprint(),beforeDetail);
 pass('PMC 入仓欠数按未完工工单关联的订单去重，空白入仓量按零计算，缺台账和未关联工单单独列出并可搜索。');
 const ranges=page.getByRole('group',{name:'统计时间范围',exact:true});
 const coverage=page.getByRole('region',{name:'MES 时间范围覆盖',exact:true});
 const requestsBeforeRangeSelection=syntheticHttpRequests;
 for(const label of ['近1天','近7天','近半年','全部']){
  const range=ranges.getByRole('button',{name:label,exact:true});await range.click();assert.equal(await range.getAttribute('aria-pressed'),'true');
  await coverage.waitFor();const scopeText=await coverage.innerText();assert.match(scopeText,/工序.*排产.*报工/s);assert.match(scopeText,/达成率/);assert.doesNotMatch(scopeText,/投料明细/);assert.match(scopeText,/2026-09-08/);assert.match(scopeText,/2026-12-06/);
 }
 const cycleValues=dashboard.locator('.pmc-dash-hbar-val');
 assert((await cycleValues.allTextContents()).some(value=>value.includes('—')));
 pass('MES headline cards separate PMC shortage, unknown cycle and missing due dates from verified overdue orders.');
 const pmcSummary=dashboard.getByRole('region',{name:'PMC 排期总表汇总指标',exact:true});await pmcSummary.waitFor();
 const summaryText=await pmcSummary.innerText();
 assert.match(summaryText,/来源\s*·\s*PMC 排期总表\s*·\s*已关联 4 单/);
 assert.match(summaryText,/56 张 MES 工单/);
 assert.match(summaryText,/入仓欠数\s*35,035\s*副/);
 assert.match(summaryText,/可计算/);
 assert.match(summaryText,/待核实/);
 assert.match(summaryText,/入仓准时\s*1 单按期/);
 assert.match(summaryText,/齐料进度\s*1 单已登记/);
 await page.getByRole('button',{name:/计划与齐套/}).click();
 assert.equal(await pmcSummary.innerText(),summaryText);
 await page.getByRole('button',{name:/订单进度/}).click();
 await ranges.getByRole('button',{name:'近90天',exact:true}).click();assert.equal(syntheticHttpRequests,requestsBeforeRangeSelection);pass('Long time selections explain the verified report and single-day workorder query coverage without another MES query.');
 const chart=dashboard.locator('.mes-overdue-donut');
 await chart.getByRole('img',{name:'未完工订单逾期天数分布',exact:true}).waitFor();
 assert.equal(await chart.locator('.pmc-dash-donut-center strong').innerText(),'3');
 const statusFilters=dashboard.getByRole('group',{name:'订单状态筛选',exact:true});
 const orderCards=dashboard.locator('.mes-order-card');
 const orderQuery=dashboard.getByLabel('搜索订单号、客户代码或款号',{exact:true});
 async function assertOrders(label,orders){
  const selected=statusFilters.getByRole('button',{name:label+' ('+orders.length+')',exact:true,pressed:true});
  await selected.waitFor();
  assert.equal(await orderQuery.inputValue(),'');
  assert.deepEqual((await orderCards.locator('.mes-order-no').allTextContents()).sort(),orders);
 }
 const sort=dashboard.getByRole('group',{name:'订单排序',exact:true});
 await statusFilters.getByRole('button',{name:'全部在制 (59)',exact:true,pressed:true}).waitFor();
 await sort.getByRole('button',{name:'临近优先',exact:true,pressed:true}).waitFor();
 assert.equal(await orderCards.first().locator('.mes-order-no').innerText(),'SYN-MES-059');
 assert.match(await orderCards.first().innerText(),/1 天后到期/);
 await sort.getByRole('button',{name:'按逾期',exact:true}).click();
 assert.equal(await orderCards.first().locator('.mes-order-no').innerText(),'SYN-MES-060');
 await sort.getByRole('button',{name:'临近优先',exact:true}).click();
 await statusFilters.getByRole('button',{name:'7天内到期 (1)',exact:true}).press('Enter');
 await assertOrders('7天内到期',['SYN-MES-059']);
 await statusFilters.getByRole('button',{name:'正常在制 (54)',exact:true}).click();
 await dashboard.getByRole('button',{name:/展开全部 54 张订单/}).click();
 assert.equal(await orderCards.filter({hasText:'正常在制'}).count(),54);
 await statusFilters.getByRole('button',{name:'缺交期 (1)',exact:true}).click();
 await assertOrders('缺交期',['SYN-MES-008']);
 await orderQuery.fill('SYN-MES-002');
 await overdueKpi.click();
 await assertOrders('逾期未完工',['SYN-MES-000','SYN-MES-006','SYN-MES-060']);
 const bands=[['逾期 1–7 天','SYN-MES-000'],['逾期 8–30 天','SYN-MES-006'],['逾期 31 天及以上','SYN-MES-060']];
 for(const [label,order] of bands){
  const legend=chart.getByRole('button').filter({hasText:label});
  assert.match(await legend.locator('.pmc-dash-donut-right').innerText(),/^1\s*单/);
  await legend.click();
  await assertOrders(label,[order]);
 }
 assert.match(await orderCards.first().innerText(),/含\s*2\s*张工单/);
 await orderCards.first().click();
 const grouped=page.getByRole('dialog',{name:'订单生产进度 · SYN-MES-060',exact:true});
 await grouped.locator('.mes-subwo-card').first().waitFor();
 assert.equal(await grouped.locator('.mes-subwo-card').count(),2);
 for(const child of ['SYN-MES-004','SYN-MES-060'])assert.equal(await grouped.locator('.mes-subwo-card').filter({hasText:child}).count(),1);
 await page.keyboard.press('Escape');await grouped.waitFor({state:'hidden'});
 await ranges.getByRole('button',{name:'近30天',exact:true}).click();
 assert.match(await overdueValue.innerText(),/^3\s*单$/);
 await overdueKpi.click();
 await assertOrders('逾期未完工',['SYN-MES-000','SYN-MES-006','SYN-MES-060']);
 const department=page.getByLabel('按生产部门筛选',{exact:true});
 await department.selectOption('装配车间');
 assert.match(await overdueValue.innerText(),/^1\s*单$/);
 assert.match(await shortageValue.innerText(),/^35\s*副$/);
 await assertOrders('逾期未完工',['SYN-MES-060']);
 await statusFilters.getByRole('button',{name:'全部在制 (2)',exact:true}).click();
 await assertOrders('全部在制',['SYN-MES-059','SYN-MES-060']);
 await department.selectOption('');
 assert.match(await shortageValue.innerText(),/^35,035\s*副$/);
 await ranges.getByRole('button',{name:'近90天',exact:true}).click();
 assert.equal(syntheticHttpRequests,requestsBeforeRangeSelection);
 pass('Verified overdue orders replace OTD. Counts, age groups and order details agree across time and department filters.');
 await statusFilters.getByRole('button',{name:'已完工 · 近90天 (1)',exact:true}).click();
 await assertOrders('已完工 · 近90天',['SYN-MES-002']);
 await orderCards.first().click();const orderDialog=page.getByRole('dialog',{name:'订单生产进度 · SYN-MES-002',exact:true});
 const pmcCompleted=pmcMetrics(orderDialog);await pmcCompleted.waitFor();
 await pmcCompleted.getByRole('heading',{name:'PMC 排期总表 · 整单指标',exact:true}).waitFor();
 assert.match(await pmcCompleted.innerText(),/入仓欠数\s*0\s*副/);
 assert.match(await pmcCompleted.innerText(),/入仓准时\s*按期入仓/);
 assert.match(await pmcCompleted.innerText(),/齐料进度\s*已登记/);
 await orderDialog.locator('.mes-subwo-card').click();const completedDetail=page.getByRole('dialog',{name:'子工单详情 · SYN-MES-002',exact:true});await completedDetail.waitFor();await page.keyboard.press('Escape');await completedDetail.waitFor({state:'hidden'});pass('The completed order filter opens the original order and its sub-workorder detail.');
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(root,'mes-dashboard-desktop.png'),fullPage:true});
 await ledger.click();const table=sourceTable('MES 子工单总览');await table.waitFor();
 const ledgerPage=page.getByRole('tabpanel');const detailName='子工单详情 · SYN-MES-060';const dialog=page.getByRole('dialog',{name:detailName,exact:true});
 await ledgerPage.getByRole('button',{name:'下一页',exact:true}).click();await ledgerPage.getByRole('button',{name:'下一页',exact:true}).click();
 const detailOnLastPage=workorderLink(table,'060');await detailOnLastPage.click();await dialog.getByText('ONLY-LAST-PAGE',{exact:false}).waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert(await detailOnLastPage.evaluate(el=>document.activeElement===el));
 await page.getByRole('button',{name:'筛选工单备注',exact:true}).click();const pop=page.locator('.excel-filter-popover');
 await pop.getByRole('button',{name:'按条件筛选',exact:true}).click();await pop.getByLabel('筛选工单备注起始值',{exact:true}).fill('ONLY-LAST-PAGE');await pop.getByRole('button',{name:'确定',exact:true}).click();
 await workorderLink(table,'060').waitFor();assert.equal(await table.locator('.mes-order-link').count(),1);pass('A column condition finds a record beyond page one using the complete authorized dataset.');
 await customer.selectOption('A');await page.getByText('当前范围暂无记录。',{exact:false}).waitFor();await customer.selectOption('B');
 const trigger=workorderLink(table,'060');await trigger.click();await dialog.waitFor();await dialog.getByText('ONLY-LAST-PAGE',{exact:false}).waitFor();assert((await dialog.locator('dd').filter({hasText:'ONLY-LAST-PAGE'}).innerText()).includes('完整备注\n完整备注'));await dialog.getByRole('table',{name:'工单报工详情',exact:true}).getByText('审批完成',{exact:true}).waitFor();await dialog.getByText(/查询窗口.*2026-12-06.*2026-12-07/).waitFor();
 const pmcPartial=pmcMetrics(dialog);await pmcPartial.waitFor();const partialText=await pmcPartial.innerText();
 assert.match(partialText,/入仓欠数\s*35\s*副/);assert.match(partialText,/入仓准时\s*待核实/);assert.match(partialText,/齐料进度\s*待核实/);
 assert.deepEqual(fingerprint(),beforeDetail);await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);pass('Customer and column filters combine; clicked details show full notes, tasks and reports without writes, and Escape returns focus.');
 await page.getByRole('button',{name:'清除列筛选',exact:true}).click();await page.getByRole('button',{name:'重置条件',exact:true}).click();
 await workorderLink(table,'000').click();const unmatched=page.getByRole('dialog',{name:'子工单详情 · SYN-MES-000',exact:true});
 const pmcUnmatched=pmcMetrics(unmatched);await pmcUnmatched.waitFor();
 assert.match(await pmcUnmatched.innerText(),/未能唯一关联.*PMC 订单/);
 assert.equal(await pmcUnmatched.getByText('待核实',{exact:true}).count(),3);
 await page.keyboard.press('Escape');await unmatched.waitFor({state:'hidden'});assert.deepEqual(fingerprint(),beforeDetail);
 pass('PMC order details expose the total-table source, real zero and known shortage, timing and kit status, and keep incomplete or unmatched metrics pending without writes.');
 await tab(/排产情况/).click();const schedules=sourceTable('MES 排产情况');
 await customer.selectOption('A');await workorderLink(schedules,'059').waitFor();await workorderLink(schedules,'060').waitFor({state:'hidden'});
 const search=page.getByLabel('搜索 MES 订单或工单',{exact:true});await search.fill('SYN-MES-060');await workorderLink(schedules,'059').waitFor({state:'hidden'});assert.equal(await schedules.locator('.mes-order-link').count(),0);
 await customer.selectOption('B');await workorderLink(schedules,'060').waitFor();await search.clear();await page.getByRole('button',{name:'重置条件',exact:true}).click();pass('Schedule rows and counts apply customer and order search together.');
 for(const [name,label] of [[/工序进度/,'MES 工序进度'],[/排产情况/,'MES 排产情况'],[/报工明细/,'MES 报工明细']]){
  await tab(name).click();await workorderLink(sourceTable(label),'060').click();await dialog.getByRole('table',{name:'工单报工详情',exact:true}).getByText('审批完成',{exact:true}).waitFor();await dialog.getByRole('button',{name:'关闭订单进度详情',exact:true}).click();await dialog.waitFor({state:'hidden'});
 }
 pass('Procedure, schedule and report links open the source-window workorder details with reports and approvals.');
 await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
 assert.doesNotMatch(await sourceTable('MES 报工明细').innerText(),/合成审批/);
 const reportDialog=page.getByRole('dialog',{name:/报工详情/});
 const historyLink=sourceTable('MES 报工明细').getByRole('button',{name:'查看工单 SYN-HISTORY-ONLY 详情'});
 await search.fill('syn-history-only');
 await historyLink.click();
 await reportDialog.getByText('SYN-OLD-TASK',{exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await reportDialog.waitFor({state:'hidden'});
 assert(await historyLink.evaluate(el=>document.activeElement===el));
 await customer.selectOption('A');
 await ledgerPage.getByText('当前范围暂无记录。',{exact:true}).waitFor();
 await customer.selectOption('');
 await historyLink.waitFor();
 const stateFilter=page.getByLabel('MES 生产情况筛选',{exact:true});
 await stateFilter.selectOption('已完成');
 await ledgerPage.getByText('当前范围暂无记录。',{exact:true}).waitFor();
 await search.clear();
 await department.selectOption('装配车间');
 await customer.selectOption('B');
 await workorderLink(sourceTable('MES 报工明细'),'002').waitFor();
 await department.selectOption('');
 await page.getByRole('button',{name:'重置条件',exact:true}).click();
 pass('Historical reports open by workorder number, respect customer and status filters, and use the report department even without a schedule.');
 const rowDetail=sourceTable('MES 报工明细').getByRole('button',{name:'查看报工详情'}).first();
 await rowDetail.click();
 await reportDialog.waitFor();await page.keyboard.press('Escape');await reportDialog.waitFor({state:'hidden'});
 assert(await rowDetail.evaluate(el=>document.activeElement===el));
 await page.getByRole('button',{name:/车间与产量/}).click();
 await page.getByRole('button',{name:/查看报工明细.*审批中 1 笔.*审批完成 1 笔/}).click();
 await tab(/报工明细/).waitFor();assert.equal(await tab(/报工明细/).getAttribute('aria-selected'),'true');
 pass('Approved and pending MES reports open directly from the workshop card without manual confirmation.');
 assert.equal(await tab(/投料明细/).count(),0);
 for(const [name,detail,sample] of [[/达成率报表/,'达成率记录','白班'],[/设备 OEE/,'OEE 记录','自动装配机'],[/异常停机/,'停机记录','SYNTHETIC STOP DETAILS'],[/安灯记录/,'安灯记录','合成安灯记录'],[/设备三色灯/,'设备','自动装配机']]){
  await tab(name).click();const button=page.getByRole('button',{name:`查看${detail}详情`,exact:true}).first();await button.click();const record=page.getByRole('dialog',{name:new RegExp(`^${detail}详情`)});await record.getByText(sample,{exact:false}).first().waitFor();
  if(detail==='停机记录')assert.match(await record.innerText(),/完整停机说明\s+完整停机说明/);
  await page.keyboard.press('Escape');await record.waitFor({state:'hidden'});assert(await button.evaluate(el=>document.activeElement===el));
 }
 assert.deepEqual(fingerprint(),beforeDetail);pass('Five source ledgers open read-only record details, preserve long text and return keyboard focus.');
 await page.getByRole('button',{name:/机器状态与实效/}).click();await page.locator('.device-card-name').filter({hasText:'自动装配机'}).click();const deviceCardDetail=page.getByRole('dialog',{name:'设备详情',exact:true});await deviceCardDetail.getByText('自动装配机',{exact:true}).waitFor();await page.keyboard.press('Escape');await deviceCardDetail.waitFor({state:'hidden'});pass('The equipment board opens the read-only detail from the device card.');
 await ledger.click();
 const syncButton=page.getByRole('button',{name:'同步 MES',exact:true});await page.getByLabel('同步查询日期',{exact:true}).fill(syncDay);
 await tab(/达成率报表/).click();failingEndpoints.add('selectComplishReport');failingEndpoints.add('selectWorkorderTaskActionStatistics');await syncButton.click();
 const reportStatus=page.getByRole('tabpanel').getByLabel('MES 达成率数据状态',{exact:true});await reportStatus.filter({hasText:/上次|过期|沿用|较旧|保留/}).waitFor();
 const statusAfterOptionalFailure=(await api('workspace/mes-dashboard-data')).sourceStatus;assert.equal(statusAfterOptionalFailure.complish.state,'stale');pass('Failed optional reports show their prior source status while the core snapshot stays usable.');
 await tab(/报工明细/).click();
 await page.getByRole('tabpanel').getByText(/报工明细本轮未更新/).waitFor();
 await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
 assert.equal(statusAfterOptionalFailure.reports.state,'stale');
 pass('The report ledger flags a failed refresh and keeps its previous rows.');
 await tab(/MES 子工单/).click();const successful=(await api('workspace/mes-dashboard-data')).lastSuccessAt;failingEndpoints.clear();failingEndpoints.add('filterWorkorder');await syncButton.click();await page.getByText('最近同步未完成：',{exact:false}).waitFor();assert.equal((await api('workspace/mes-dashboard-data')).lastSuccessAt,successful);assert.equal(await table.locator('.mes-order-link').count(),25);failingEndpoints.clear();pass('A failed core query leaves the previous snapshot visible with a failure notice.');
 const assertNoPageOverflow=async()=>{
  const geometry=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth}));
  assert(geometry.document<=geometry.width+1,JSON.stringify(geometry));
 };
 await page.setViewportSize({width:390,height:844});await page.reload();await page.getByRole('heading',{name:'MES 看板',exact:true}).waitFor();
 await pmcSummary.waitFor();await assertNoPageOverflow();
 await checkKpiLayout(1);
 await ledger.click();await table.waitFor();await assertNoPageOverflow();
 await page.screenshot({path:path.join(root,'mes-dashboard-mobile.png'),fullPage:true});pass('Mobile layout contains the PMC summary and wide source tables without overflowing the page.');
 const mesData=await api('workspace/mes-dashboard-data');assert.equal(mesData.orderResults.length,1);assert.equal(mesData.procedureResults.length,1);assert.equal(mesData.reports.filter(r=>r.wtaid==='SYN-RESULT').length,1);pass('Native unpaged report results feed the existing report ledger once, without adding a tab or changing the dashboard.');
 await checkAdminBoards(page,assertNoPageOverflow);
 const beforeLinks=syntheticHttpRequests;
 for(const route of ['/mes','/mes?recordId=SYN','/production-orders?tab=mes&orderId=SYN&recordId=SYN','/mes-dashboard?tab=reports']){
  await page.goto(origin+route);
  await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
  assert.equal(await tab(/报工明细/).getAttribute('aria-selected'),'true');
  assert.equal(await page.getByRole('button',{name:'导入报工'}).count(),0);
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(origin+'/production-orders?orderId=SYN');
 await page.locator('.department-tabs').getByRole('button',{name:/MES 报工/}).click();
 await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
 await page.goto(origin+'/production-planning');
 await page.locator('[data-space-id="mes"]').click();
 await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
 await page.goto(origin+'/mes?tab=history');
 await page.getByRole('heading',{name:'原包装记录与更正'}).waitFor();
 await page.getByRole('button',{name:'查看 MES 报工明细'}).click();
 await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
 await search.fill('SYN-NO-SUCH-WORKORDER');
 await page.getByRole('tabpanel').getByText('当前范围暂无记录。',{exact:true}).waitFor();
 await page.getByRole('button',{name:'重置条件',exact:true}).click();
 await sourceTable('MES 报工明细').getByText('审批中',{exact:true}).waitFor();
 assert.equal(syntheticHttpRequests,beforeLinks);
 pass('The old MES bookmark and report deep link both open the read-only automatic ledger.');
 const after=await api('workspace/data');for(const name of ['orders','reports','attachments','corrections'])assert.deepEqual(after[name],before[name]);assert.deepEqual(errors,[]);
 const viewerPassword='Synthetic-Mes-Viewer-2026!';
 for(const personnelType of ['internal','external']){
  await api('auth/accounts',{username:'mes_'+personnelType,name:'合成成员'+personnelType,role:'viewer',personnelType,orderScope:'assigned',customers:['A'],password:viewerPassword});
 }
 async function viewerPage(personnelType){
  cookie='';
  await api('auth/login',{username:'mes_'+personnelType,password:viewerPassword});
  await api('auth/password',{currentPassword:viewerPassword,password:'Synthetic-Mes-Viewer-Next-2026!'});
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
  const separator=cookie.indexOf('=');
  await ctx.addCookies([{name:cookie.slice(0,separator),value:cookie.slice(separator+1),url:origin}]);
  const memberPage=await ctx.newPage();
  memberPage.setDefaultTimeout(15000);
  memberPage.on('pageerror',e=>errors.push(e.message));
  return memberPage;
 }
 const viewer=await viewerPage('internal');
 const gate=Promise.withResolvers();
 await viewer.route('**/api/workspace/mes-dashboard-data*',async route=>{
  await gate.promise;
  await route.continue();
 },{times:1});
 try{
  await viewer.goto(origin+'/mes',{waitUntil:'domcontentloaded'});
  await viewer.getByText('正在读取 MES 看板…',{exact:true}).waitFor();
 }finally{gate.resolve();}
 await viewer.getByRole('table',{name:'MES 报工明细',exact:true}).getByText('审批中',{exact:true}).waitFor();
 assert.equal(await viewer.getByRole('button',{name:'同步 MES'}).count(),0);
 assert.equal(await viewer.getByLabel('同步查询日期').count(),0);
 const snapshot=await api('workspace/mes-dashboard-data');
 assert.equal(snapshot.workorders.length,fixtures.length);
 assert.equal(snapshot.canRefresh,false);
 assert.equal(snapshot.pmc.orders.length,0);
 assert.equal(syntheticHttpRequests,beforeLinks);
 for(const [topic,tableName,sample] of [['piecework','个人计件','SYN-WO-100'],['quality','生产检验批','QA-0'],['organization','员工列表','周宁'],['equipment','设备台账','自动装配机']]){
  await viewer.locator('[data-nav-id="mes-'+topic+'"]').press('Enter');
  const board=viewer.locator('[data-mes-topic="mes-'+topic+'"]');
  if(topic==='organization')await board.locator('.pmc-dash-kpi').filter({hasText:'员工列表'}).click();
  await board.getByRole('table',{name:'MES '+tableName,exact:true}).getByText(sample,{exact:true}).first().waitFor();
  assert.equal(await viewer.getByRole('button',{name:'同步 MES'}).count(),0);
 }
 await viewer.context().close();
 pass('未配置 MES 客户范围的内部只读成员可查全厂报工和四个专题，不能同步，原 PMC 权限不变。');
 const denied=await viewerPage('external');
 const beforeDenied=syntheticHttpRequests;
 for(const route of ['/mes','/mes-piecework']){
  await denied.goto(origin+route);
  await denied.getByText('暂无 MES 看板访问权限',{exact:true}).waitFor();
  assert.equal(await denied.locator('[data-nav-id^="mes-"], [data-mes-topic], [data-mes-dashboard]').count(),0);
  assert.equal(await denied.getByRole('button',{name:'同步 MES'}).count(),0);
 }
 assert.equal(syntheticHttpRequests,beforeDenied);
 assert.deepEqual(errors,[]);
 await denied.context().close();
 pass('外部只读成员看不到 MES 入口，通过旧链接或专题直达也无法读取看板。');
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({passed:checks.length,checks,realMesRequests:0,syntheticHttpRequests,productionTouched:false},null,2));console.log(JSON.stringify({passed:checks.length,report:path.join(root,'result.json')}));
}catch(error){await fs.writeFile(path.join(root,'failure.log'),String(error)+'\n'+logs);throw error;}
finally{db?.close();await browser?.close();if(server&&server.exitCode===null)server.kill();await serverDone;await new Promise(resolve=>fake.close(resolve));}
