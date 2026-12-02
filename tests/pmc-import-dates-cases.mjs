import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
export async function testPmcImportDates({ok,call,state,preview,original,pass}){
 const base={'订单号':'SYN-PMC-DATE-001','客户':'合成日期客户','图纸编号':'SYN-DATE','色号':'C1','镜片类型':'白片','订单数量':12,'客人要求交期':'2027-01-01'};
 for(const [i,header,date,expected] of [[1,'PMC交期','2027-03-15','2027-03-15'],[2,'PMC 排期','2027/4/6','2027-04-06'],[3,'U · PMC排期',46386,'2026-12-30']]){
  const job=await preview([{...base,'订单号':'SYN-PMC-DATE-'+i,[header]:date}]);
  assert.equal(job.rows[0].status,'new');assert.equal(job.rows[0].after.plannedDate,expected);assert.equal(job.rows[0].after.requestedDate,expected);
  await ok('commit-import',{id:job.id,selected:[2]});const row=(await state()).orders.find(o=>o.id===job.rows[0].after.id);assert.equal(row.requestedDate,row.plannedDate);
 }
 const formattedRow={...base,'订单号':'SYN-PMC-FORMATTED','PMC交期':46386},formattedSheet=XLSX.utils.json_to_sheet([formattedRow]);
 const address=XLSX.utils.encode_cell({r:1,c:Object.keys(formattedRow).indexOf('PMC交期')});formattedSheet[address].z='m/d/yy';
 const formattedBook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(formattedBook,formattedSheet,'订单');
 let formatted=await preview([formattedRow],'orders',undefined,XLSX.write(formattedBook,{type:'buffer',bookType:'xlsx'}));assert.equal(formatted.rows[0].after.requestedDate,'2026-12-30');assert.equal(formatted.rows[0].after.plannedDate,'2026-12-30');
 formattedSheet[address].f='DATE(2026,12,30)';formatted=await preview([formattedRow],'orders',undefined,XLSX.write(formattedBook,{type:'buffer',bookType:'xlsx'}));assert.equal(formatted.rows[0].status,'error');assert.match(formatted.rows[0].reason,/含公式/);
 const blank=await preview([{...base,'订单号':'SYN-PMC-BLANK','PMC交期':''}]);assert.equal(blank.rows[0].after.requestedDate,'2027-01-01');assert.equal(blank.rows[0].after.plannedDate,'');
 const ordinary=await preview([{...base,'订单号':'SYN-PMC-OTHER','预计完工日':'2027-04-01'}]);assert.equal(ordinary.rows[0].after.requestedDate,'2027-01-01');assert.equal(ordinary.rows[0].after.plannedDate,'2027-04-01');
 for(const row of [{...base,'PMC交期':'2027-02-30'},{...base,'PMC交期':'2027-04-01','PMC排期':'2027-05-01'}]){const job=await preview([row]);assert.equal(job.rows[0].status,'error');assert.equal((await call('commit-import',{id:job.id,selected:[2]})).status,400);}
 const make=(number,u)=>{const cells={I3:'订单号',M3:'订单数量',BF3:'包装入仓数量',U3:'PMC交期',A4:'度昂',C4:'合成日期客户',I4:number,J4:'SYN-DATE',L4:'C1',H4:'白片',M4:12,T4:'2027-01-01',U4:u,BF4:0};const sheet=Object.fromEntries(Object.entries(cells).map(([k,v])=>[k,{t:typeof v==='number'?'n':'s',v}]));sheet['!ref']='A1:BF4';const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'动态表');return XLSX.write(book,{type:'buffer',bookType:'xlsx'});};
 const bytes=make('SYN-PMC-LEDGER','2027-06-01'),saved=Buffer.from(bytes);let job=await original(bytes);assert.deepEqual(bytes,saved);await ok('ledger-commit',{id:job.id,offset:0});
 let row=(await state()).orders.find(o=>o.orderNo==='SYN-PMC-LEDGER');assert.equal(row.requestedDate,'2027-06-01');assert.equal(row.requestedDate,row.plannedDate);assert.equal(row.ledger.columns.T,row.requestedDate);assert.equal(row.ledger.originalRequestedDate,'2027-01-01');
 const update=await preview([{...base,'订单号':row.orderNo,'_明细编号':row.id,'PMC交期':'2027-07-01'}]);assert.equal(update.rows[0].after.ledger.columns.T,'2027-07-01');await ok('commit-import',{id:update.id,selected:[2],reason:'合成测试核对上传PMC交期'});row=(await state()).orders.find(o=>o.id===row.id);assert.equal(row.ledger.columns.T,row.requestedDate);assert.equal(row.ledger.columns.U,row.requestedDate);
 job=await original(make('SYN-PMC-ARCHIVE','2027-06-01'),'archived');await ok('ledger-commit',{id:job.id,offset:0});row=(await state()).orders.find(o=>o.orderNo==='SYN-PMC-ARCHIVE');assert.equal(row.requestedDate,'2027-01-01');assert.equal(row.plannedDate,'2027-06-01');
 pass('上传自动识别PMC交期别名及Excel日期，普通表和在制原表同步客人交期，更新T/U一致，空白不猜测、冲突和非法日期不能提交，归档历史与原件保留');
}
