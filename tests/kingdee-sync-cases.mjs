import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';

export async function testKingdeeSync({call,ok,api,identity,admin,clerk,files,rawRecords,rawInsert,pass}){
 const settings=globalThis.__testEnv,oldFetch=globalThis.fetch,oldBatch=settings.DB.batch;
 const config={DOON_KINGDEE_READONLY_ENABLED:'1',DOON_KINGDEE_CLIENT_ID:'sync-synthetic-client',DOON_KINGDEE_CLIENT_SECRET:'sync-synthetic-secret',DOON_KINGDEE_INSTANCE_ID:'sync-synthetic-instance',DOON_KINGDEE_ACCOUNT_ID:'sync-synthetic-account'};
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),[year,month,day]=today.split('-').map(Number);
 const anniversary=`${year-1}-${today.slice(5,7)}-${String(Math.min(day,new Date(Date.UTC(year-1,month,0)).getUTCDate())).padStart(2,'0')}`;
 const dayAtOffset=days=>new Date(Date.parse(today+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
 const latestStart=dayAtOffset(-29),createdAtBase=Date.now()-120000;
 const uuid=()=>({requestId:randomUUID()}),saved=()=>rawRecords().filter(r=>r.kind==='kingdee_pending_api_row');
 const headers=['单据编号','单据日期','供应商','业务员','单据状态','关闭状态','预计交货日期','商品编码','商品名称','单位','数量','商品行备注','剩余备货天数','客户订单编号'];
 const values=['SYNC-PO-2','2026-10-21','合成同步供应商','合成采购员','已审核','未关闭','2026-10-25','SYNC-MAT','合成物料','副',99,'原始备注','',''];
 const rows=[{sourceRow:2,values,displayValues:values.map(String),rowType:'data'}],rowsText=JSON.stringify(rows),hash=createHash('sha256').update(rowsText).digest('hex');
 const seed={id:'sync-synthetic-snapshot',kind:'kingdee_pending_snapshot',headers,rowsKey:'sync-synthetic-rows',rowsHash:hash,fileKey:'sync-synthetic-file',hash:'synthetic',committedRevision:999999,createdAt:'2026-10-21T00:00:00Z',metadata:{filename:'synthetic.xlsx',hash:'synthetic',sourceAsOf:'2026-10-21',sourceFilter:'合成测试',sourceAccount:'合成账套',sourceSheet:'合成表',headerRow:1,importedAt:'2026-10-21T00:00:00Z',importedBy:'合成用户',rowCount:1,sourceRowCount:1,orderCount:1,supplierCount:1,quantityMeaning:'原表数量'}};
 files.set(seed.rowsKey,rowsText);files.set(seed.fileKey,new Uint8Array([1,2,3]));rawInsert(seed);
 rawInsert({id:'sync-synthetic-purchase-known',kind:'purchase',po:'SYNC-PO-4',itemCode:'SYNC-MAT',supplier:'合成同步供应商',unit:'副',lifecycle:'archived',quantity:99});
 rawInsert({id:'sync-synthetic-purchase-ambiguous',kind:'purchase',po:'SYNC-PO-3',itemCode:'OTHER',supplier:'合成同步供应商',unit:'副',lifecycle:'active',quantity:99});
 const originals=rawRecords(),beforeFiles=new Map(files),calls=[],dateWindows=[],queries=[];
 const oldPrepare=settings.DB.prepare;settings.DB.prepare=sql=>{queries.push(sql);return oldPrepare(sql);};
 let mode='legacy',active=0,peak=0;
 const receiptOrders={
  'receipt-paged':{material:'BL-SYN-PAGED',auxiliary:true,count:301,executed:90.3,lines:[{qty:0.3,aux_qty:0.05}]},
  'receipt-ordinary':{material:'SYN-ORDINARY',quantity:10,executed:9.6,lines:[{qty:4.4},{qty:5.2},{qty:20,src_entry_id:'unrelated-line'},{qty:20,src_inter_id:'unrelated-order'}]},
  'receipt-bl':{material:'BL-SYN-GOOD',auxiliary:true,lines:[{qty:50,aux_qty:10},{qty:46,aux_qty:9.05}]},
  'receipt-wrong-aux':{material:'BL-SYN-WRONG-UNIT',auxiliary:true,lines:[{aux_unit_id:'other-aux-unit'}]},
  'receipt-wrong-unit':{material:'SYN-WRONG-UNIT',lines:[{unit_id:'other-main-unit'}]},
  'receipt-unapproved':{material:'SYN-UNAPPROVED',status:'Z'},
  'receipt-order-return':{material:'SYN-ORDER-RETURN',orderReturn:1},
  'receipt-returned':{material:'SYN-RECEIPT-RETURN',lines:[{return_qty:1}]},
  'receipt-mismatched-total':{material:'SYN-MISMATCHED-TOTAL',lines:[{qty:95}]},
 };
 const receiptSummary=(id,fixture)=>({id:'inbound-'+id,bill_no:'SYN-INBOUND-'+id,bill_date:today,bill_status:fixture.status||'C',supplier_id:'SYNC-SUP',supplier_number:'SYN-SUP-CODE'});
 const receiptLists=new Map(),receiptDetails=new Map();
 for(const [id,fixture] of Object.entries(receiptOrders)){
  const headers=Array.from({length:fixture.count??1},(_,index)=>{
   const header=receiptSummary(fixture.count?id+'-'+(index+1):id,fixture);
   receiptDetails.set(header.id,{id,header,fixture});
   return header;
  });
  receiptLists.set(fixture.material,headers);
 }
 const reshipId='same-order-reship',reshipMaterial='BL-SYN-RESHIP';
 const reshipLines=[
  {in_qty:10,return_qty:2,un_out_qty:0,close_state:'1',entry_realio_status:'C',entry_ios_tatus:'C'},
  {in_qty:3.75,return_qty:1.25,un_out_qty:6.25,close_state:'2',entry_realio_status:'Z',entry_ios_tatus:'Z'},
  {in_qty:11,return_qty:1,un_out_qty:-1,close_state:'0',entry_realio_status:'C',entry_ios_tatus:'C'},
 ];
 const inboundBills=['original','replacement'].map(name=>receiptSummary(name,{}));
 receiptLists.set(reshipMaterial,inboundBills);
 const movements=[
  [[10,2,2],[4,0.8,1],[10,2,1]],
  [[2,0.4,0],[1,0.2,0.25],[2,0.4,0]],
 ];
 for(const [bill,header] of inboundBills.entries()){
  const lines=movements[bill].map(([qty,aux_qty,return_qty],index)=>({
   src_entry_id:'line-'+reshipId+'-'+index,src_bill_no:'SYNC-PO-'+reshipId,qty,base_qty:qty,aux_qty,return_qty,
  }));
  receiptDetails.set(header.id,{id:reshipId,header,fixture:{material:reshipMaterial,lines}});
 }
 const pagedReturns=()=>mode==='return-missing-page'||mode==='return-paged';
 const returnHeaders=()=>Array.from({length:pagedReturns()?101:2},(_,index)=>({
  id:'ret-'+index,bill_no:'SYN-RET-'+index,bill_date:today,supplier_id:'SYNC-SUP',supplier_number:'SYN-SUP-CODE',
  bill_status:mode==='return-unapproved'&&index===1?'Z':'C',
 }));
 function returnedLines(position){
  const index=[0,pagedReturns()?100:1].indexOf(position);
  const original=inboundBills[index];
  if(!original)return [{id:'other-'+position,src_bill_type_id:'pur_bill_inbound',src_inter_id:'other-inbound',src_entry_id:'other-line',
   src_bill_no:'SYN-OTHER',material_number:reshipMaterial,unit_id:'main-unit',qty:1,base_qty:1}];
  return movements[index].flatMap(([,,qty],line)=>{
   if(!qty)return [];
   const sourceLine=mode==='return-swapped-lines'&&index===0&&line<2?1-line:line;
   return [{id:'ret-line-'+index+'-'+line,src_bill_type_id:'pur_bill_inbound',src_bill_no:mode==='return-wrong-number'&&line===0?'SYN-OTHER':original.bill_no,
    src_inter_id:original.id,src_entry_id:'inbound-line-'+original.id+'-'+sourceLine,material_number:reshipMaterial,
    qty,base_qty:qty,unit_id:'main-unit',unit_name:'副',aux_unit_id:mode==='return-wrong-aux'&&line===2?'wrong-aux':'aux-unit',aux_qty:qty/5}];
  });
 }
 const ids=()=>{
  if(mode==='legacy')return Array.from({length:32},(_,i)=>String(i+1));
  if(mode==='excluded-page')return Array.from({length:60},(_,i)=>'page-'+i);
  if(mode==='short')return ['short-complete','short-unknown','short-unknown-inbound','short-unexecuted','short-a','short-z'];
  if(mode==='wide')return ['wide',...Array.from({length:29},(_,i)=>'wide-other-'+i)];
  if(mode==='date-window')return ['outside-date','inside-date','today-date'];
  if(mode==='receipts')return Object.keys(receiptOrders);
  if(mode.startsWith('return-'))return ['new-'+mode,reshipId];
  if(mode==='missing-receipt-page'||mode==='bad-receipt-detail')return ['new-before-receipt-failure','receipt-paged'];
  return [...(mode==='one-new'?['new']:mode==='retry-new'?['retry']:[]),...Array.from({length:30},(_,i)=>'bulk-'+i)].slice(0,30);
 };
 const orderStatuses={
  '5':['Z',''],'6':['C','Z'],'short-complete':['C',''],'short-unknown':['Z',''],'short-unknown-inbound':['','Z'],
  'short-unexecuted':['Z','A'],'short-a':['A','C'],'short-z':['Z','Z'],
 };
 const summary=(id,index)=>{
  const statuses=mode==='excluded-page'&&index<30?(index<15?['C','Z']:['Z','A']):orderStatuses[id]??['Z','Z'];
  const [inbound,execution]=statuses;
  const billDate=id==='outside-date'?dayAtOffset(-30):id==='inside-date'?latestStart:today;
  const createTime=new Date(createdAtBase+8*3600000-index*1000).toISOString().slice(0,19).replace('T',' ');
  return {id,bill_no:'SYNC-PO-'+id,bill_date:billDate,create_time:createTime,bill_status:mode==='unapproved'&&index===0?'Z':'C',bill_close_state:id==='short-z'?'H':'C',real_io_status:inbound,io_status:execution,supplier_id:'SYNC-SUP',supplier_number:'SYN-SUP-CODE',supplier_name:'合成同步供应商',emp_name:'合成采购员'};
 };
 globalThis.fetch=async(url,options)=>{
  const u=new URL(url);calls.push({path:u.pathname,method:options.method,id:u.searchParams.get('id'),page:u.searchParams.get('page'),material:u.searchParams.get('material_number')});
  if(u.pathname.endsWith('push_app_authorize'))return Response.json({code:200,data:[{clientId:config.DOON_KINGDEE_CLIENT_ID,outerInstanceId:config.DOON_KINGDEE_INSTANCE_ID,accountId:config.DOON_KINGDEE_ACCOUNT_ID,status:1,appKey:'sync-key',appSecret:'sync-secret',domain:'https://tf.jdy.com'}]});
  if(u.pathname.endsWith('kingdee_auth_token'))return Response.json({errcode:0,data:{'app-token':'SYNC-TOKEN'}});
  assert.equal(options.method,'GET');assert.equal(u.origin,'https://api.kingdee.com');
  if(mode==='network')throw new Error('synthetic-network');
  if(u.pathname.endsWith('/pur_order')){
   const page=Number(u.searchParams.get('page'));assert.equal(u.searchParams.get('page_size'),'30');assert.equal(u.searchParams.get('bill_status'),'C');assert(Number(u.searchParams.get('create_end_time'))<=Date.now());assert.equal(u.searchParams.get('io_status'),null);assert.equal(u.searchParams.get('real_io_status'),null);
   const start=u.searchParams.get('start_bill_date'),end=u.searchParams.get('end_bill_date');dateWindows.push([start,end]);
   const all=ids().map(summary).filter(row=>row.bill_date>=start&&row.bill_date<=end),rows=all.slice((page-1)*30,page*30);if(mode==='unordered')rows.reverse();
   return Response.json({errcode:0,data:{count:all.length,total_page:Math.ceil(all.length/30),page,page_size:30,current_page_size:rows.length,rows}});
  }
  if(u.pathname.endsWith('/pur_inbound')){
   const all=receiptLists.get(u.searchParams.get('material_number'));
   assert(all);assert.equal(u.searchParams.get('supplier_number'),'SYN-SUP-CODE');assert.equal(u.searchParams.get('start_bill_date'),today);
   const page=Number(u.searchParams.get('page')),pageSize=Number(u.searchParams.get('page_size'));
   assert.equal(pageSize,100);
   const rows=mode==='missing-receipt-page'&&page===2?[]:all.slice((page-1)*pageSize,page*pageSize);
   return Response.json({errcode:0,data:{count:all.length,total_page:Math.ceil(all.length/pageSize),page,page_size:pageSize,current_page_size:rows.length,rows}});
  }
  if(u.pathname.endsWith('/pur_inbound_detail')){
   const {id,header,fixture}=receiptDetails.get(u.searchParams.get('id'));
   if(mode==='bad-receipt-detail'&&header.id==='inbound-receipt-paged-101')return Response.json({errcode:0,data:{...header,material_entity:null}});
   const material_entity=(fixture.lines||[{}]).map((patch,index)=>({
    id:'inbound-line-'+header.id+'-'+index,src_bill_type_id:'pur_bill_order',src_inter_id:id,src_entry_id:'line-'+id+'-0',material_number:fixture.material,
    qty:96,return_qty:0,unit_id:'main-unit',unit_name:'副',aux_unit_id:'aux-unit',aux_unit_name:'箱',aux_qty:19.05,...patch,
   }));
   return Response.json({errcode:0,data:{...header,material_entity}});
  }
  if(u.pathname.endsWith('/pur_ret')){
   assert.equal(u.searchParams.get('material_number'),reshipMaterial);
   assert.equal(u.searchParams.get('supplier_number'),'SYN-SUP-CODE');assert.equal(u.searchParams.get('start_bill_date'),today);
   assert.equal(u.searchParams.get('bill_status'),null);
   const all=returnHeaders(),page=Number(u.searchParams.get('page')),pageSize=Number(u.searchParams.get('page_size'));
   assert.equal(pageSize,100);
   const rows=mode==='return-missing-page'&&page===2?[]:all.slice((page-1)*pageSize,page*pageSize);
   return Response.json({errcode:0,data:{count:all.length,total_page:Math.ceil(all.length/pageSize),page,page_size:pageSize,current_page_size:rows.length,rows}});
  }
  if(u.pathname.endsWith('/pur_ret_detail')){
   const header=returnHeaders().find(row=>row.id===u.searchParams.get('id'));assert(header);
   const material_entity=mode==='return-bad-detail'&&header.id==='ret-1'?null:returnedLines(Number(header.id.slice(4)));
   return Response.json({errcode:0,data:{...header,material_entity}});
  }
  assert.equal(u.pathname,'/jdy/v2/scm/pur_order_detail');active++;peak=Math.max(peak,active);
  try{
   await new Promise(resolve=>setTimeout(resolve,2));
   const id=u.searchParams.get('id'),list=ids(),detail={...summary(id,list.indexOf(id)),material_entity:Array.from({length:id==='wide'?40:1},(_,n)=>({
    id:'line-'+id+'-'+n,entry_realio_status:id==='short-a'||id==='wide'&&n<10?'C':id==='1'?'Z':'A',entry_ios_tatus:id==='short-a'||id==='short-z'?'A':'C',
    close_state:'1',qty:mode==='existing-changed'?999:10,delivery_date:({'short-a':dayAtOffset(2),'short-z':today,'1':dayAtOffset(-1),'2':'','3':'日期待核对'})[id]??'2026-10-25',material_number:'SYNC-MAT',material_name:'合成物料',unit_name:'副',comment:'合成原文',
    ...(id==='short-a'?{aux_unit_name:'箱',aux_qty:1.25}:id==='short-z'?{aux_unit_name:'箱',aux_qty:0}:{}),
   }))};
   const fixture=receiptOrders[id];
   if(id===reshipId)detail.material_entity=reshipLines.map((patch,index)=>({
    ...detail.material_entity[0],id:'line-'+id+'-'+index,material_number:reshipMaterial,qty:10,base_qty:10,unit_id:'main-unit',
    return_qty_unit:0,aux_unit_id:'aux-unit',aux_unit_name:'箱',aux_qty:2,...patch,
    ...(mode==='return-order-conflicts'?[{un_out_qty:1},{return_qty:1},{return_qty_unit:2}][index]:{}),
   }));
   if(fixture)Object.assign(detail.material_entity[0],{
    material_number:fixture.material,unit_id:'main-unit',qty:fixture.quantity??100,entry_realio_status:'Z',entry_ios_tatus:'Z',
    in_qty:fixture.executed??96,return_qty:fixture.orderReturn??0,return_qty_unit:fixture.orderReturn??0,
    ...(fixture.auxiliary?{aux_unit_id:'aux-unit',aux_unit_name:'箱',aux_qty:20}:{}),
   });
   if(mode==='bad-detail'&&list.indexOf(id)===1)detail.id='wrong';
   return Response.json({errcode:0,data:detail});
  }finally{active--;}
 };
 try{
  assert.equal((await call('kingdee-sync-run',uuid())).status,503);Object.assign(settings,config);
  for(const user of [null,clerk]){assert.equal((await call('kingdee-sync-run',uuid(),user)).status,user?403:401);assert.equal((await call('kingdee-sync-result',undefined,user)).status,user?403:401);assert.equal((await call('kingdee-sync-ready',undefined,user)).status,user?403:401);}
  for(const headers of [{'X-Workspace-Team':'group'},{Origin:'https://evil.invalid'}]){
   const res=await identity.run(admin,()=>api.POST(new Request('https://orders.test/api/workspace/kingdee-sync-run',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(uuid())}),{params:Promise.resolve({action:'kingdee-sync-run'})}));assert.equal(res.status,403);
  }
  for(const body of [{},{...uuid(),limit:31},{...uuid(),rows:[]},{requestId:'bad'}])assert.equal((await call('kingdee-sync-run',body)).status,400);
  assert.equal(calls.length,0);pass('最新 30 条同步仍校验身份、范围、同源及固定载荷，不能由浏览器扩大数量或提交源行');
  const beforeReady=JSON.stringify(rawRecords());assert.equal((await ok('kingdee-sync-ready')).ready,true);assert.equal(JSON.stringify(rawRecords()),beforeReady);assert.equal(calls.length,2);assert(calls.every(c=>c.path.includes('/app_management/')));await ok('kingdee-sync-ready');assert.equal(calls.length,2);
  const firstKey=uuid(),first=await ok('kingdee-sync-run',firstKey);assert.equal(first.selected,30);assert.equal(first.inserted,30);assert.equal(first.skipped,0);assert.equal(first.held,0);assert.equal(first.updated,0);assert.equal(first.excludedUnknownOrders,1);assert.equal(saved().length,30);assert.equal(peak,3);
  const firstRecords=JSON.stringify(saved()),beforeRetry=calls.length,afterFirst=JSON.stringify(rawRecords());
  assert.deepEqual(dateWindows,[[anniversary,today],[anniversary,today]]);
  assert.deepEqual(await ok('kingdee-sync-run',firstKey),first);assert.equal(calls.length,beforeRetry);assert.equal(JSON.stringify(rawRecords()),afterFirst);
  assert.deepEqual((await ok('kingdee-sync-result?requestId='+firstKey.requestId)).receipt,first);assert.equal((await ok('kingdee-sync-result?requestId='+randomUUID())).status,'not-completed');
  assert.equal(calls.filter(c=>c.path.endsWith('/pur_order')).length,2);const firstDetails=calls.filter(c=>c.path.endsWith('/pur_order_detail'));assert.equal(firstDetails.length,30);assert(firstDetails.every(c=>!['5','6'].includes(c.id)));
  assert(!queries.some(sql=>/^SELECT data FROM records ORDER BY rowid$/i.test(sql)));
  pass('先按整单状态筛选，再跨页取最新 30 条商品明细；详情只读一次、三路并发且不读取整库');
  const repeated=await ok('kingdee-sync-run',uuid());assert.equal(repeated.inserted,0);assert.equal(repeated.skipped,30);assert.equal(JSON.stringify(saved()),firstRecords);assert.equal(rawRecords().filter(r=>r.kind==='kingdee_sync_cursor').length,0);
  const beforeView=queries.length;const data=await ok('kingdee-pending-data');assert(!queries.slice(beforeView).some(sql=>/^SELECT data FROM records ORDER BY rowid$/i.test(sql)));assert.equal(data.snapshot.metadata.apiAddedCount,30);assert(data.snapshot.headers.includes('金蝶行 ID'));
  assert.equal(data.snapshot.rows.length,30);assert.equal(data.history.length,0);assert.equal(data.canDownloadOriginal,false);assert.equal(data.snapshot.metadata.importedAt,repeated.completedAt);assert.notEqual(repeated.completedAt,first.completedAt);assert.equal(data.snapshot.metadata.syncMode,'latest30');
  assert.deepEqual((await ok('kingdee-pending-data?id='+seed.id)).snapshot.rows,rows);assert.equal((await ok('kingdee-pending-data',undefined,clerk)).snapshot.rows.some(r=>String(r.values[0]).startsWith('SYNC-PO-')),false);
  mode='bulk';assert.equal((await ok('kingdee-sync-run',uuid())).inserted,30);const bulkBefore=JSON.stringify(saved());
  mode='existing-changed';const changed=await ok('kingdee-sync-run',uuid());assert.equal(changed.inserted,0);assert.equal(changed.updated,30);assert.notEqual(JSON.stringify(saved()),bulkBefore);assert(saved().filter(r=>r.row.values[14].startsWith('bulk-')).every(r=>r.row.values[9]==='999'));
  mode='one-new';const one=await ok('kingdee-sync-run',uuid());assert.equal(one.inserted,1);assert.equal(one.updated,29);assert.equal(one.skipped,0);assert.equal(one.selected,30);assert.equal(saved().length,61);assert.equal(saved().find(r=>r.row.values[14]==='bulk-29').row.values[9],'999');
  const currentBeforeReplay=JSON.stringify(saved());assert.deepEqual(await ok('kingdee-sync-run',firstKey),first);assert.equal(JSON.stringify(saved()),currentBeforeReplay);
  pass('手动最近30条按稳定ID新增或更新，窗口外保持不变，不累计旧版本；无变化也更新时间，旧批次重试不回滚当前数据');
  mode='wide';const beforeWide=calls.length,wide=await ok('kingdee-sync-run',uuid());assert.equal(wide.inserted,30);assert.equal(wide.selected,30);assert.equal(calls.slice(beforeWide).filter(c=>c.path.endsWith('/pur_order_detail')).length,3);
  assert.equal((await ok('kingdee-sync-run',uuid())).inserted,0);const wideRows=saved().filter(r=>r.row.values[14]==='wide');assert.equal(wideRows.length,30);assert.equal(wideRows.filter(r=>r.row.values[11]==='全部入库').length,10);assert(wideRows.every(r=>Number(r.row.values[15].split('-').at(-1))<30));
  pass('符合报表条件的整单保留全部商品行，行入库状态不改变前 30 条范围；重复点击不继续补历史');
  mode='excluded-page';const beforePages=calls.length,fromNext=await ok('kingdee-sync-run',uuid());assert.equal(fromNext.selected,30);assert.equal(fromNext.inserted,30);assert.equal(calls.slice(beforePages).filter(c=>c.path.endsWith('/pur_order')).length,2);const details=calls.slice(beforePages).filter(c=>c.path.endsWith('/pur_order_detail'));assert.equal(details.length,30);assert(details.every(c=>Number(c.id.split('-').at(-1))>=30));
  mode='short';const beforeShort=calls.length,short=await ok('kingdee-sync-run',uuid());assert.equal(short.selected,2);assert.equal(short.inserted,2);assert.equal(short.excludedUnknownOrders,2);assert.deepEqual(calls.slice(beforeShort).filter(c=>c.path.endsWith('/pur_order_detail')).map(c=>c.id).sort(),['short-a','short-z']);assert.deepEqual(saved().filter(r=>r.row.values[14].startsWith('short-')).map(r=>[r.row.values[14],r.row.values[11],r.row.values[4]]),[['short-a','全部入库','未关闭'],['short-z','未入库','手动关闭']]);
  const statusView=(await ok('kingdee-pending-data')).snapshot,statusColumns=['入库状态','执行状态','行入库状态'].map(name=>statusView.headers.indexOf(name));
  const sourceRow=id=>statusView.rows.find(r=>r.values[statusView.headers.indexOf('金蝶单据 ID')]===id);
  const remainingDaysColumn=statusView.headers.indexOf('剩余备货天数');assert(remainingDaysColumn>=0);
  assert.deepEqual(['short-a','short-z','1','2','3'].map(id=>sourceRow(id).values[remainingDaysColumn]),[2,0,-1,null,null]);
  assert.deepEqual(['short-a','short-z','1','2','3'].map(id=>sourceRow(id).displayValues[remainingDaysColumn]),['2','0','-1','','']);
  const shortA=sourceRow('short-a');
  assert.deepEqual(statusColumns.map(column=>shortA.values[column]),['未入库','全部执行','全部入库']);
  const auxiliaryColumns=['辅助单位','辅助数量'].map(name=>statusView.headers.indexOf(name));
  assert.deepEqual(statusView.headers.slice(statusView.headers.indexOf('数量'),auxiliaryColumns[1]+1),['数量','辅助单位','辅助数量']);
  assert.deepEqual(['short-a','short-z','1'].map(id=>auxiliaryColumns.map(column=>sourceRow(id).values[column])),[['箱',1.25],['箱',0],['',null]]);
  assert.deepEqual(['short-a','short-z','1'].map(id=>sourceRow(id).displayValues[auxiliaryColumns[1]]),['1.25','0','']);
  const receivedColumn=statusView.headers.indexOf('已入库数量');assert(receivedColumn>=0);
  assert.equal(shortA.values[receivedColumn],null);assert.equal(shortA.displayValues[receivedColumn],'');
  assert.equal(sourceRow('short-z').values[receivedColumn],0);assert.equal(sourceRow('short-z').displayValues[receivedColumn],'0');
  assert(statusView.rows.some(row=>row.values[statusColumns[2]]==='部分入库'&&row.values[receivedColumn]===null));
  pass('整页不合口径直接跳过详情；已审核且整单入库状态为未入库或部分入库、执行状态为部分执行或全部执行时保留商品行');
  for(const failure of ['unordered','unapproved','bad-detail']){mode=failure;const before=JSON.stringify(rawRecords());assert.equal((await call('kingdee-sync-run',uuid())).status,409);assert.equal(JSON.stringify(rawRecords()),before);assert.equal(active,0);}
  mode='retry-new';let before=JSON.stringify(rawRecords());settings.DB.batch=async statements=>{await oldBatch([oldPrepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'")]);return oldBatch(statements);};assert.equal((await call('kingdee-sync-run',uuid())).status,409);assert.equal(JSON.stringify(rawRecords()),before);settings.DB.batch=oldBatch;
  settings.DB.batch=async statements=>oldBatch([...statements,oldPrepare('INSERT INTO transaction_guards (id,valid) VALUES (?,0)').bind('synthetic-failure')]);const failedKey=uuid();assert.equal((await call('kingdee-sync-run',failedKey)).status,409);assert.equal(JSON.stringify(rawRecords()),before);assert.equal((await ok('kingdee-sync-result?requestId='+failedKey.requestId)).status,'not-completed');settings.DB.batch=oldBatch;
  const raceKeys=[failedKey,uuid()],race=await Promise.all(raceKeys.map(key=>call('kingdee-sync-run',key)));assert.deepEqual(race.map(r=>r.status).sort(),[200,429]);
  const winner=race.findIndex(r=>r.status===200),loser=1-winner,won=await race[winner].json();assert.equal(won.inserted,1);
  assert.deepEqual((await ok('kingdee-sync-result?requestId='+raceKeys[winner].requestId)).receipt,won);
  assert.equal((await ok('kingdee-sync-result?requestId='+raceKeys[loser].requestId)).status,'not-completed');
  const afterRace=JSON.stringify(rawRecords()),afterRaceCalls=calls.length;assert.deepEqual(await ok('kingdee-sync-run',raceKeys[winner]),won);assert.equal(calls.length,afterRaceCalls);assert.equal(JSON.stringify(rawRecords()),afterRace);
  const afterRaceRows=JSON.stringify(saved()),retried=await ok('kingdee-sync-run',raceKeys[loser]);assert.equal(retried.inserted,0);assert.equal(JSON.stringify(saved()),afterRaceRows);assert.deepEqual((await ok('kingdee-sync-result?requestId='+raceKeys[loser].requestId)).receipt,retried);
  pass('源标识或时间顺序异常零写入；并发修订、存储失败整批回滚，重复请求查原回执，同账套并发只执行一个');
  const seedFullRule=fullSyncRule=>{
   const marker=rawRecords().find(r=>r.kind==='kingdee_pending_sync_state'&&r.accountId===config.DOON_KINGDEE_ACCOUNT_ID);
   return oldPrepare('UPDATE records SET data=? WHERE id=?').bind(JSON.stringify({...marker,fullSyncRule,fullSyncedAt:new Date().toISOString()}),marker.id).run();
  };
  mode='date-window';await seedFullRule('kingdee-purchase-current-v2');assert.equal((await ok('kingdee-sync-run',uuid())).selected,3);assert.deepEqual(dateWindows.at(-1),[anniversary,today]);
  await seedFullRule('kingdee-purchase-tracking-v3');const beforeDateWindow=calls.length;assert.equal((await ok('kingdee-sync-run',uuid())).selected,2);assert.deepEqual(dateWindows.at(-1),[latestStart,today]);
  assert.deepEqual(calls.slice(beforeDateWindow).filter(c=>c.path.endsWith('/pur_order_detail')).map(c=>c.id).sort(),['inside-date','today-date']);
  assert(saved().some(r=>r.row.values[14]==='outside-date'));
  pass('手动同步以北京时间单据日期取数，新规则全量完成前读一年范围，完成后读含今天的最近 30 日');
  mode='receipts';const beforeReceipts=calls.length,receiptsResult=await ok('kingdee-sync-run',uuid());
  const receiptIds=Object.keys(receiptOrders);assert.equal(receiptsResult.selected,receiptIds.length);assert.equal(receiptsResult.inserted,receiptIds.length);
  const receiptView=(await ok('kingdee-pending-data')).snapshot;
  const receiptOrderColumn=receiptView.headers.indexOf('金蝶单据 ID');
  const receiptColumns=['已入库数量','已入库辅助数量'].map(header=>receiptView.headers.indexOf(header));assert(receiptColumns.every(column=>column>=0));
  const amounts=id=>receiptColumns.map(column=>receiptView.rows.find(row=>row.values[receiptOrderColumn]===id).displayValues[column]);
  const verifiedAmounts={'receipt-paged':['90.3','15.05'],'receipt-ordinary':['9.6',''],'receipt-bl':['96','19.05'],'receipt-wrong-aux':['96','']};
  for(const id of receiptIds)assert.deepEqual(amounts(id),verifiedAmounts[id]??['',''],id);
  const linkedCalls=calls.slice(beforeReceipts).filter(call=>call.path.endsWith('/pur_inbound_detail'));
  assert(linkedCalls.some(call=>call.id==='inbound-receipt-bl'));
  assert(!linkedCalls.some(call=>call.id==='inbound-receipt-order-return'));
  assert(!calls.slice(beforeReceipts).some(call=>call.path.endsWith('/pur_ret')||call.path.endsWith('/pur_ret_detail')));
  pass('仅按关联且已审核的入库分录回读实际数量，BL 辅助量核对单位，退货依据不足、未审核或数量对不上时留空');
  const pagedLists=calls.slice(beforeReceipts).filter(call=>call.path.endsWith('/pur_inbound')&&call.material==='BL-SYN-PAGED');
  assert.deepEqual(pagedLists.map(call=>call.page),['1','2','3','4']);
  const pagedDetails=linkedCalls.filter(call=>call.id.startsWith('inbound-receipt-paged-')).map(call=>call.id);
  assert.deepEqual(pagedDetails.sort(),receiptLists.get('BL-SYN-PAGED').map(header=>header.id).sort());
  pass('手动同步超过 90 次入库查询后继续核对，同一供应商商品的 301 张入库单分四页各读一次并累加主辅数量');
  for(const failure of ['missing-receipt-page','bad-receipt-detail']){
   mode=failure;
   const key=uuid(),beforeFailure=JSON.stringify(rawRecords()),start=calls.length;
   const response=await call('kingdee-sync-run',key);
   assert.equal(response.status,502);assert.match((await response.json()).error,/入库/);
   const attempted=calls.slice(start);
   assert(attempted.some(call=>call.path.endsWith('/pur_inbound')&&call.page==='2'));
   if(mode==='bad-receipt-detail')assert(attempted.some(call=>call.id==='inbound-receipt-paged-101'));
   assert.equal(JSON.stringify(rawRecords()),beforeFailure);
   assert.equal((await ok('kingdee-sync-result?requestId='+key.requestId)).status,'not-completed');
  }
  pass('入库单第二页缺失或详情格式异常时整批失败，原入库数量和成功时间不变，不生成成功回执');
  const netAmounts=async()=>{
   const snapshot=(await ok('kingdee-pending-data')).snapshot;
   const lineColumn=snapshot.headers.indexOf('金蝶行 ID');
   return reshipLines.map((_,index)=>{
    const row=snapshot.rows.find(r=>r.values[receiptOrderColumn]===reshipId&&r.values[lineColumn]==='line-'+reshipId+'-'+index);
    assert.equal(row.values[snapshot.headers.indexOf('行关闭状态')],['未关闭','手动关闭','已关闭'][index]);
    return receiptColumns.map(column=>row.values[column]);
   });
  };
  const net=[[10,2],[3.75,0.75],[11,2.2]],blank=[null,null];
  for(const [scenario,expected] of [
   ['return-unapproved',[net[0],blank,net[2]]],
   ['return-swapped-lines',[blank,blank,net[2]]],
   ['return-wrong-number',[blank,net[1],net[2]]],
   ['return-wrong-aux',[net[0],net[1],[11,null]]],
   ['return-order-conflicts',[blank,blank,blank]],
   ['return-ok',net],
   ['return-paged',net],
  ]){
   mode=scenario;const start=calls.length;
   assert.equal((await ok('kingdee-sync-run',uuid())).selected,4);
   assert.deepEqual(await netAmounts(),expected,scenario);
   const reads=calls.slice(start);
   assert.deepEqual(reads.filter(c=>c.path.endsWith('/pur_ret')).map(c=>c.page),pagedReturns()?['1','2']:['1']);
   assert.deepEqual(reads.filter(c=>c.path.endsWith('/pur_ret_detail')).map(c=>c.id),returnHeaders().map(header=>header.id));
  }
  pass('同单同商品按入库分录跨批核对退货、重发及再次退货，保留手动关闭行的净量和超收量，来源、审核、数量或单位冲突只影响对应数量');
  for(const failure of ['return-bad-detail','return-missing-page']){
   mode=failure;
   const key=uuid(),beforeFailure=JSON.stringify(rawRecords()),start=calls.length;
   const response=await call('kingdee-sync-run',key);
   assert.equal(response.status,502);assert.match((await response.json()).error,/退货单|入库单/);
   const attempted=calls.slice(start);
   if(mode==='return-missing-page')assert(attempted.some(c=>c.path.endsWith('/pur_ret')&&c.page==='2'));
   else assert(attempted.some(c=>c.path.endsWith('/pur_ret_detail')&&c.id==='ret-1'));
   assert.equal(JSON.stringify(rawRecords()),beforeFailure);
   assert.equal((await ok('kingdee-sync-result?requestId='+key.requestId)).status,'not-completed');
   assert.deepEqual(await netAmounts(),net);
  }
  pass('退货单缺页或详情损坏时手动同步整批失败，保留已核实净入库量、原单和上次成功时间');
  before=JSON.stringify(rawRecords());mode='network';assert((await call('kingdee-sync-run',uuid())).status>=400);assert.equal(JSON.stringify(rawRecords()),before);
  const afterRecords=new Map(rawRecords().map(record=>[record.id,record]));for(const original of originals)assert.deepEqual(afterRecords.get(original.id),original);assert.deepEqual(files,beforeFiles);
  assert(calls.every(c=>c.method==='GET'||c.path==='/jdyconnector/app_management/push_app_authorize'));assert(rawRecords().filter(r=>r.kind==='kingdee_sync_receipt').every(r=>r.inserted<=30));
  pass('金蝶业务全程只读，旧业务、账号、原件及历史版本不变，API 新增与摘要审计保持原子提交');
 }finally{globalThis.fetch=oldFetch;settings.DB.batch=oldBatch;settings.DB.prepare=oldPrepare;for(const key of Object.keys(config))delete settings[key];}
}
