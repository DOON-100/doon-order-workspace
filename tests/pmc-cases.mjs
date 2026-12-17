import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
export async function testPmc({ok,call,state,original,admin,clerk,sales,pass}){
 const sheet={I3:{t:'s',v:'订单号'},M3:{t:'s',v:'订单数量'},BF3:{t:'s',v:'包装入仓数量'}};
 for(let row=4;row<=6;row++)for(const [col,value] of Object.entries({B:'CANDY',C:'测试客户甲',I:'PMC-TEST',J:'DN-PMC',L:row===6?'C2':'C1',H:'白片',M:100,T:row<6?'2026-10-01':'',U:'2026-09-20',V:'26-10',W:row<6?'钛架':'',AB:'原备注',AC:'2026-09-18',AD:row===4?'-':row===5?'2026-09-19':'',BF:row===5?100:0,...(row<6?{AF:'2026-09-17',AG:50,BD:100}:{})}))sheet[col+row]={t:typeof value==='number'?'n':'s',v:value};
 sheet.B5={t:'s',v:'李湘'};
 sheet.B6={t:'s',v:'Candy'};
 sheet.AP4={t:'s',v:'2026-09-21'};
 sheet.BB4={t:'s',v:'2026-09-22'};
 const tinaVariants=['TINA','Tina','tina',' tInA '];
 const ownerNames=[...tinaVariants,'原跟单员','Tina','Tina-2'];
 for(const [index,name] of ownerNames.entries()){
  const values={B:name,C:'跟单测试客户',I:'PMC-OWNERS',J:'DN-OWNERS',L:'O'+index,M:10};
  for(const [col,v] of Object.entries(values))sheet[col+(7+index)]={t:typeof v==='number'?'n':'s',v};
 }
 sheet['!ref']='A1:BF'+(6+ownerNames.length);const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'动态表');const job=await original(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),'active','PMC核对测试.xlsx');await ok('ledger-commit',{id:job.id,offset:0});
 const getRows=async()=>(await state()).orders.filter(o=>o.orderNo==='PMC-TEST').sort((a,b)=>a.ledger.sourceRow-b.ledger.sourceRow);
 let [a,b,c]=await getRows();const initialA=a;
 async function exportedRows(filters={},user=admin){
  const response=await call('ledger-export?'+new URLSearchParams({mode:'active',production:'internal',q:'PMC-TEST',...filters}),undefined,user);
  assert.equal(response.status,200);
  const workbook=XLSX.read(await response.arrayBuffer());
  return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
 }
 const exportedIds=async(filters,user)=>(await exportedRows(filters,user)).map(row=>row['_明细编号']);
 const byColumns=columns=>({pmcColumns:JSON.stringify(columns)});
 const tina={userId:'test_tina',username:'tina',email:'tina@test.invalid',displayName:'合成跟单员'};
 await ok('member',{name:tina.displayName,email:tina.email,role:'pmc',customers:[],active:true});
 await ok('enroll',{},tina);
 const ownerRows=(await state()).orders.filter(o=>o.orderNo==='PMC-OWNERS').sort((x,y)=>x.ledger.sourceRow-y.ledger.sourceRow);
 assert.deepEqual(ownerRows.map(o=>o.ledger.columns.B),ownerNames.map(name=>name.trim()));
 const [boundToTina,reassigned,similarName]=ownerRows.slice(tinaVariants.length);
 for(const [order,ownerUsername] of [[boundToTina,tina.username],[reassigned,clerk.username]]){
  await ok('edit-order',{id:order.id,version:order.version,patch:{ownerUsername}});
 }
 const beforeExport=await state();
 const ownerScope={q:'PMC-OWNERS'};
 const tinaIds=[...ownerRows.slice(0,tinaVariants.length),boundToTina].map(o=>o.id);
 assert.deepEqual((await exportedRows(ownerScope)).map(row=>row['跟单员']),[...tinaIds.map(()=>'TINA'),clerk.username,'Tina-2']);
 for(const filters of [{owner:'TINA'},{owner:'tina'},byColumns({owner:'Tina'}),{owner:'Tina',...byColumns({owner:' tina '})}]){
  const rows=await exportedRows({...ownerScope,...filters});
  assert.deepEqual(rows.map(row=>row['_明细编号']),tinaIds);
  assert(rows.every(row=>row['跟单员']==='TINA'));
 }
 assert.deepEqual(await exportedIds({...ownerScope,owner:'mine'},tina),[boundToTina.id]);
 assert.deepEqual(await exportedIds({...ownerScope,owner:'TINA'},sales),[]);
 assert.deepEqual(await exportedIds({...ownerScope,owner:'Tina-2'}),[similarName.id]);
 pass('PMC导出按绑定优先归并 TINA 的不同拼写，兼容旧筛选值，保留账号归属和授权范围');
 const revision=String(beforeExport.revision);
 const metricResponse=await call('metric-export?'+new URLSearchParams({revision,metric:'orders',owner:'tina',orderNo:'PMC-OWNERS'}));
 assert.equal(metricResponse.status,200);
 const metricBook=XLSX.read(await metricResponse.arrayBuffer());
 const summary=XLSX.utils.sheet_to_json(metricBook.Sheets['订单汇总']);
 assert.equal(summary.length,1);
 assert.equal(summary[0]['跟单员'],'TINA');
 assert.equal(summary[0]['明细条数'],tinaIds.length);
 assert.equal(summary[0]['订单数量'],10*tinaIds.length);
 const deliveryFilters={revision,asOf:beforeExport.asOf,owner:'Tina',customer:'跟单测试客户',columns:JSON.stringify({4:['tina']})};
 const deliveryResponse=await call('delivery-dashboard-export?'+new URLSearchParams(deliveryFilters));
 assert.equal(deliveryResponse.status,200);
 const deliveryRows=XLSX.utils.sheet_to_json(XLSX.read(await deliveryResponse.arrayBuffer()).Sheets['交期明细']);
 assert.deepEqual(deliveryRows.map(row=>row['明细编号']).sort(),[...tinaIds].sort());
 assert(deliveryRows.every(row=>row['跟单员']==='TINA'));
 assert.equal((await state()).revision,beforeExport.revision);
 pass('订单汇总与交期看板按 TINA 统一计数和数量，旧跟单员选项与列筛选相交不漏行、不重复且不写回');
 assert.deepEqual(await exportedIds({currentStage:'包装入仓'}),[a.id]);
 assert.deepEqual(await exportedIds({currentStage:'入仓足量 · 待结单'}),[b.id]);
 assert.deepEqual(await exportedIds({currentStage:'待齐料 / 核对'}),[c.id]);
 assert.deepEqual(await exportedIds({stage:'welding'}),[a.id,b.id]);
 assert.deepEqual(await exportedIds({currentStage:'钛焊'}),[]);
 assert.deepEqual(await exportedIds({currentStage:'入仓足量 · 待结单',owner:'CANDY',q:'DN-PMC C1'}),[b.id]);
 assert.deepEqual(await exportedIds({currentStage:'入仓足量 · 待结单',owner:'CANDY',q:'DN-PMC C2'}),[]);
 assert.deepEqual(await exportedIds({currentStage:'包装入仓',owner:'TINA'}),[]);
 assert.deepEqual(await exportedIds({currentStage:'包装入仓',production:'external'}),[]);
 assert.deepEqual(await exportedIds(byColumns({sourceRow:'5',order:'PMC-TEST · 测试客户甲 · DN-PMC · C1 · 白片',productType:'钛架',owner:'CANDY',V:'26-10',U:'2026-09-20',AB:'原备注',color:'C1',lens:'白片',quantity:'100',balance:'0',requestedDate:'2026-09-20',AC:'2026-09-18',AD:'2026-09-19',AE:'',AF:'2026-09-17',stage:'入仓足量 · 待结单',close:'办理结单',review:'未开始'})),[b.id]);
 assert.deepEqual(await exportedIds(byColumns({color:'C1'})),[a.id,b.id]);
 assert.deepEqual(await exportedIds({...byColumns({color:'C1',balance:'100'}),currentStage:'包装入仓',owner:'CANDY',q:'DN-PMC C1'}),[a.id]);
 assert.deepEqual(await exportedIds({...byColumns({color:'C2'}),currentStage:'包装入仓'}),[]);
 assert.deepEqual(await exportedIds(byColumns({balance:'0'})),[b.id]);
 assert.deepEqual(await exportedIds(byColumns({balance:''})),[]);
 assert.deepEqual(await exportedIds(byColumns({AD:'-'})),[a.id]);
 assert.deepEqual(await exportedIds(byColumns({AD:'',AF:'',requestedDate:'2026-09-20',productType:'未填写'})),[c.id]);
 assert.deepEqual(await exportedIds(byColumns({review:'未开始'})),[a.id,b.id,c.id]);
 assert.deepEqual(await exportedIds(byColumns({review:'已核对'})),[]);
 assert.deepEqual(await exportedIds({...byColumns({color:'C1'}),production:'external'}),[]);
 assert.deepEqual(await exportedIds(byColumns({sourceRow:'5',color:'C1'}),sales),[]);
 assert.deepEqual(await exportedIds(byColumns({})),[a.id,b.id,c.id]);
 for(const invalid of ['', '{', 'null', '[]', '"C1"', '{"unknown":"x"}', '{"color":null}', '{"quantity":100}', '{"color":["C1"]}', '{"__proto__":"x"}']){
  const response=await call('ledger-export?'+new URLSearchParams({mode:'active',q:'PMC-TEST',pmcColumns:invalid}));assert.equal(response.status,400);assert.match((await response.json()).error,/PMC列筛选/);
 }
 const afterExport=await state();assert.equal(afterExport.revision,beforeExport.revision);assert.deepEqual(afterExport.orders,beforeExport.orders);
 pass('PMC导出按显示的当前工序精确筛选，保留原工序在制量口径，组合跟单员、搜索及生产范围且不改数据');
 pass('PMC全部19列表头筛选按显示值精确取交集，区分空白、零和不适用，保持原行序并拒绝无效筛选');
 const workingResponse=await call('export',{type:'working',filters:{q:'tina',owner:'Tina',customer:'跟单测试客户'}});
 assert.equal(workingResponse.status,200);
 const workingBook=XLSX.read(await workingResponse.arrayBuffer());
 const workingRows=XLSX.utils.sheet_to_json(workingBook.Sheets[workingBook.SheetNames[0]]);
 assert.deepEqual(workingRows.map(row=>row['_明细编号']).sort(),[...tinaIds].sort());
 assert.equal(workingRows.find(row=>row['_明细编号']===boundToTina.id)['负责人登录名'],'tina');
 const archiveLine=ownerRows[1];
 await ok('ledger-lifecycle',{id:archiveLine.id,version:archiveLine.version,mode:'archived',reason:'合成归档验证',closedDate:'2026-09-17'});
 const archiveRows=await exportedRows({...ownerScope,mode:'archived',owner:'tina'});
 assert.deepEqual(archiveRows.map(row=>[row['_明细编号'],row['跟单员']]),[[archiveLine.id,'TINA']]);
 assert.deepEqual(await exportedIds({...ownerScope,owner:'TINA'}),tinaIds.filter(id=>id!==archiveLine.id));
 pass('动态订单按统一名称查询，回传工作表保留真实登录名，已归档明细只在归档范围统计');
 const save=(o,col,value)=>({changes:[{id:o.id,version:o.version,col,value}]});
 assert.equal((await call('pmc-save',save(a,'U','2026-09-22'),clerk)).status,403);assert.equal((await call('pmc-data',undefined,sales)).status,403);assert.equal((await call('pmc-save',{changes:[{id:a.id,version:a.version,col:'BF',value:'999'}]})).status,400);
 assert.equal((await call('pmc-save',save(a,'U','2026-02-30'))).status,400);pass('PMC总表服务端拦截越权、非PMC工序与非法日期');
 const candy={userId:'test_candy',username:'candy',email:'unrelated-login-email@test.invalid',displayName:'李湘',fullName:'李湘'};await ok('member',{name:'李湘',email:candy.email,role:'pmc',customers:[],active:true});await ok('enroll',{},candy);
 const candyIds=[a.id,b.id,c.id];
 assert.deepEqual((await getRows()).map(o=>o.ledger.ownerName),['CANDY','李湘','Candy']);
 assert.deepEqual(await exportedIds({owner:'李湘',...byColumns({owner:'Candy'})}),candyIds);
 assert.deepEqual(await exportedIds({owner:'mine'},candy),[]);
 const candyMetric=await call('metric-export?'+new URLSearchParams({
  revision:String((await state()).revision),metric:'orders',orderNo:'PMC-TEST',q:'李湘',owner:'CANDY',
 }));
 assert.equal(candyMetric.status,200);
 const candyBook=XLSX.read(await candyMetric.arrayBuffer());
 assert.deepEqual(XLSX.utils.sheet_to_json(candyBook.Sheets['订单汇总']).map(row=>[row['跟单员'],row['明细条数'],row['订单数量']]),[['CANDY',3,300]]);
 const candyOrders=await call('export',{type:'working',filters:{q:'李湘',owner:'candy'}});
 assert.equal(candyOrders.status,200);
 const ordersBook=XLSX.read(await candyOrders.arrayBuffer());
 const matches=XLSX.utils.sheet_to_json(ordersBook.Sheets[ordersBook.SheetNames[0]]).filter(row=>row['订单号']==='PMC-TEST');
 assert.deepEqual(matches.map(row=>row['_明细编号']).sort(),candyIds.sort());
 assert(matches.every(row=>!row['负责人登录名']));
 pass('李湘与 CANDY 在动态订单查询、跟单筛选和汇总中合并，不改变原表姓名或自动绑定账号');
 assert.equal((await call('pmc-save',save(a,'V','27-1'))).status,403);assert.equal((await call('pmc-save',save(a,'V','2027/1'),candy)).status,400);
 const beforeMonth=a;
 assert.equal(beforeMonth.ledger.columns.AP,'2026-09-21');
 assert.equal(beforeMonth.ledger.columns.BB,'2026-09-22');
 await ok('pmc-save',save(beforeMonth,'V','2027-01'),candy);
 [a]=await getRows();
 assert.deepEqual(a,{
  ...beforeMonth,
  ledger:{...beforeMonth.ledger,columns:{...beforeMonth.ledger.columns,V:'27-1'}},
  extra:{...beforeMonth.extra,'V · 交期月':'27-1'},
  version:beforeMonth.version+1,
  updatedAt:a.updatedAt,
  updatedBy:candy.displayName,
 });
 assert.equal((await call('pmc-save',save(beforeMonth,'V','27-2'),candy)).status,409);
 assert.deepEqual((await getRows())[0],a);
 pass('交期月保存只修改 V 和版本元数据，保留原表齐套日并阻止旧交期月覆盖');
 const itAdmin={userId:'test_it_admin',username:'it_admin',email:'it-admin@test.invalid',displayName:'合成测试管理员',fullName:'合成测试管理员'};
 await ok('member',{name:itAdmin.displayName,email:itAdmin.email,role:'admin',customers:[],active:true});await ok('enroll',{},itAdmin);
 await ok('pmc-save',save(a,'V','2027-02'),itAdmin);[a]=await getRows();assert.equal(a.ledger.columns.V,'27-2');
 assert.deepEqual(await exportedIds(byColumns({V:'27-2'})),[a.id]);
 assert.equal((await call('pmc-save',save(b,'V','27-2'),clerk)).status,403);
 pass('candy PMC 与 it_admin 管理员可修改 V；其他管理员和文员被拒，V 列筛选与导出一致');
 assert.equal((await call('pmc-save',save(a,'T','2027-01-20'),clerk)).status,403);
 assert.equal((await call('pmc-save',save(a,'T','2027-02-30'))).status,400);
 const beforeDate=a;await ok('pmc-save',save(a,'T','2027-01-20'));[a]=await getRows();assert.equal(a.requestedDate,'2027-01-20');assert.equal(a.ledger.columns.T,a.requestedDate);assert.equal(a.plannedDate,beforeDate.plannedDate);
 assert.equal((await call('pmc-save',save(beforeDate,'T','2027-01-21'))).status,409);
 await ok('pmc-save',save(a,'T',beforeDate.requestedDate));[a]=await getRows();
 pass('PMC可更正客原交期，原表T同步，排期不变；文员越权、非法日期和旧版本覆盖被拦截');
 await ok('pmc-save',save(a,'U','2026-09-22'));await ok('pmc-save',save(a,'AB','先排期再记录状态'));
 [a,b,c]=await getRows();assert.equal(a.plannedDate,'2026-09-22');assert.equal(a.ledger.columns.U,a.plannedDate);assert.equal(a.notes,'先排期再记录状态');assert.equal(a.ledger.columns.AB,a.notes);assert.equal(b.notes,'原备注');
 assert.equal((await call('pmc-save',save(initialA,'AB','旧输入覆盖'))).status,409);pass('同键多行按稳定编号编辑，不同字段合并，同一字段过期修改被拦截');
 await ok('edit-order',{id:a.id,version:a.version,patch:{notes:'详情页新备注',plannedDate:'2026-09-24'}});[a]=await getRows();assert.equal(a.ledger.columns.AB,'详情页新备注');
 await ok('ledger-edit',{id:a.id,version:a.version,patch:{AC:'2026-09-19'},reason:'部门齐料测试'});[a]=await getRows();assert.equal(a.notes,'详情页新备注');assert.equal(a.plannedDate,'2026-09-24');pass('详情和原表字段保持同步，部门报工不回退PMC排期或备注');
 const oldB=b;await ok('pmc-save',save(b,'U','2026-09-25'));const beforeA=a.plannedDate;
 assert.equal((await call('pmc-save',{changes:[{id:a.id,version:a.version,col:'U',value:'2026-09-26'},{id:b.id,version:oldB.version,col:'U',value:'2026-09-26'}]})).status,409);
 [a,b,c]=await getRows();assert.equal(a.plannedDate,beforeA);await ok('pmc-save',{changes:[{id:a.id,version:a.version,col:'AB',value:'批量备注'},{id:b.id,version:b.version,col:'AB',value:'批量备注'}]});[a,b,c]=await getRows();assert.equal(a.notes,b.notes);assert.equal(c.notes,'原备注');pass('批量修改仅影响指定明细，冲突时整批不保存');
 const token=crypto.randomUUID(),roundInput={token,lineIds:[a.id,b.id],scope:'CANDY · 本轮两行'},round=(await ok('pmc-round',roundInput)).round;assert.equal((await ok('pmc-round',roundInput)).round.id,round.id);
 assert.equal((await ok('pmc-data')).roundContract,'pmc-round-content-v1');
 assert.equal((await call('pmc-round',{...roundInput,lineIds:[a.id]})).status,409);
 assert.equal((await call('pmc-round',{...roundInput,scope:'不同核对范围'})).status,409);
 assert.deepEqual((await ok('pmc-data')).rounds.find(r=>r.id===round.id).lineIds,[a.id,b.id]);
 pass('PMC轮次UUID绑定原范围和说明，不同内容重放被拒且原轮次保全');
 assert.equal((await call('pmc-review',{roundId:round.id,lineId:c.id,version:c.version,status:'done'})).status,400);
 assert.equal((await call('pmc-review',{roundId:round.id,lineId:a.id,version:a.version,status:'pending'})).status,400);
 await ok('pmc-review',{roundId:round.id,lineId:a.id,version:a.version,status:'done'});
 await ok('pmc-review',{roundId:round.id,lineId:b.id,version:b.version,status:'pending',note:'等仓库复核'});
 assert.deepEqual(await exportedIds({currentStage:'包装入仓',reviewStatus:'done'}),[a.id]);
 assert.deepEqual(await exportedIds({currentStage:'包装入仓',reviewStatus:'pending'}),[]);
 assert.deepEqual(await exportedIds({currentStage:'入仓足量 · 待结单',reviewStatus:'pending'}),[b.id]);
 const beforeReviewFilter=await state(),progressBeforeReviewFilter=await ok('pmc-data');
 assert.deepEqual(await exportedIds(byColumns({review:'已核对',color:'C1'})),[a.id]);
 assert.deepEqual(await exportedIds({...byColumns({review:'待处理',balance:'0'}),reviewStatus:'pending'}),[b.id]);
 assert.deepEqual(await exportedIds({...byColumns({review:'已核对'}),reviewStatus:'pending'}),[]);
 assert.deepEqual(await exportedIds(byColumns({review:'未纳入本轮'})),[c.id]);
 assert.deepEqual(await exportedIds(byColumns({review:'未开始'})),[]);
 const afterReviewFilter=await state();assert.equal(afterReviewFilter.revision,beforeReviewFilter.revision);assert.deepEqual(afterReviewFilter.orders,beforeReviewFilter.orders);assert.deepEqual(await ok('pmc-data'),progressBeforeReviewFilter);
 pass('PMC当前工序与本轮核对状态组合导出只包含共同符合的明细');
 pass('PMC列筛选复用本人本轮核对状态，导出不改变订单、轮次或核对记录');
 let progress=await ok('pmc-data');assert.equal(progress.rounds.find(r=>r.id===round.id).lastLineId,b.id);assert.equal(progress.reviews.filter(r=>r.roundId===round.id).length,2);assert.equal((await getRows())[0].version,a.version);pass('核对轮次固定范围、重试不重复，已核对与待处理跨请求持久保存且不改订单');
 await ok('pmc-save',save(a,'AB','核对后的新变化'));[a]=await getRows();progress=await ok('pmc-data');assert.notEqual(progress.reviews.find(r=>r.lineId===a.id).orderVersion,a.version);
 assert.equal((await call('pmc-review',{roundId:round.id,lineId:a.id,version:a.version-1,status:'done'})).status,409);pass('核对后订单变化使旧标记失效，不能用旧版本再次确认');
 const pmc2={userId:'test_pmc_two',email:'pmc2@test.invalid',displayName:'另一位PMC',fullName:'另一位PMC'};await ok('member',{name:'另一位PMC',email:pmc2.email,role:'pmc',customers:[],active:true});await ok('enroll',{},pmc2);
 assert.deepEqual(await exportedIds(byColumns({review:'需复核'})),[a.id]);
 assert.deepEqual(await exportedIds(byColumns({review:'未开始'}),pmc2),[a.id,b.id,c.id]);
 assert.deepEqual(await exportedIds(byColumns({review:'已核对'}),pmc2),[]);
 assert.equal((await call('pmc-review',{roundId:round.id,lineId:a.id,version:a.version,status:'done'},pmc2)).status,403);
 const other=(await ok('pmc-round',{token:crypto.randomUUID(),lineIds:[a.id],scope:'另一位的核对'},pmc2)).round;await ok('pmc-review',{roundId:other.id,lineId:a.id,version:a.version,status:'done'},pmc2);assert.equal((await ok('pmc-data')).rounds.length,2);
 await ok('pmc-round',{token:crypto.randomUUID(),lineIds:[a.id,b.id,c.id],scope:'新一轮包含新明细'});assert.equal((await call('pmc-review',{roundId:round.id,lineId:a.id,version:a.version,status:'done'})).status,409);pass('两位PMC进度独立且可互看，旧轮次不能污染新轮次');
 const concurrent=await Promise.all([call('pmc-save',save(a,'U','2026-09-27')),call('pmc-save',save(a,'U','2026-09-28'))]);assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
 [a]=await getRows();await ok('ledger-lifecycle',{id:a.id,version:a.version,mode:'archived',reason:'PMC测试归档',closedDate:'2026-09-17'});assert.equal((await call('pmc-save',save(a,'U','2026-09-30'))).status,409);pass('真实并发只成功一个同字段提交，归档明细不能再排期');
}
