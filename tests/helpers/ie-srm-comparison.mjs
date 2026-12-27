import assert from 'node:assert/strict';
import {build} from 'esbuild';

const date=day=>'2026-01-'+String(day).padStart(2,'0')+'T08:00:00.000Z';
const material=(id,index,usage)=>({id,index,usage,name:'合成配件',code:'SYN',spec:'1 mm',unit:'支',position:id});
const materials=[material('left',0,2),material('right',1,1)];

function publication(day,supplierId,amounts,{tax=0,code=supplierId,company='合成同名企业',submitted=day,unit='支',sourceVersion=3}={}){
 const id='p'+day;
 const items=Object.keys(amounts).map((materialId,index)=>({
  id:id+'-line-'+index,lineNo:index+1,materialId,unit,name:'对外配件',spec:'1 mm',qty:500,requirement:'',files:[]
 }));
 // 供应商回传的行顺序不应影响物料匹配。
 const prices=items.map(line=>({id:line.id,unitPrice:amounts[line.materialId],moldFee:line.lineNo*20,
  moq:100,leadDays:7,note:line.materialId})).reverse();
 const receipt=submitted?{receiptNo:'R'+day,submittedAt:date(submitted),submittedBy:'合成报价员'}:null;
 return {id,rfqNo:'SYN-'+day,version:1,publishedAt:date(day),sourceVersion,draftVersion:1,
  title:'合成询价',deadline:date(31),tax,freight:'供方承担',leadStart:'订单确认',note:'',
  invitations:[{supplierId,supplierCode:code,company,items,receipt,prices}]};
}

function offline(vendorCode,amounts,vendor='合成同名企业'){
 const items=Object.entries(amounts).map(([id,price],row)=>({id,unit:'支',row:row+1,price,tax:0,tool:0,note:''}));
 return {vendor,vendorCode,filename:'合成回价.xlsx',sha256:'a'.repeat(64),sheet:'回价',date:'2026-01-01',acknowledged:true,items};
}

export function testIeSrmComparison({compareRfqReplies,pass}){
 function compare(sheets,publications){
  const inputs=[materials,sheets,publications];
  const snapshot=structuredClone(inputs);
  const result=compareRfqReplies(...inputs,3,true);
  assert.deepEqual(inputs,snapshot,'比价不得改写 BOM、线下原表或 SRM 发布和回执');
  return result;
 }
 const first=publication(1,'A',{left:25,right:6},{submitted:20,code:'OLD',company:'合成旧名'});
 const second=publication(2,'A',{left:11.3},{tax:13});
 const other=publication(3,'B',{left:8});
 const pending=publication(4,'A',{left:99},{submitted:null});
 // 第一轮提交时间更晚，左侧仍采用第二轮，右侧保留第一轮。
 const result=compare([],[first,pending,other,second]);
 const [left,right]=result.rows;
 assert.equal(result.sheets.length,2);
 assert.equal(result.online.size,2);
 assert.equal(result.receipts.size,3);
 assert.equal(left.quotes.length,2);
 assert.equal(right.quotes.length,1);
 assert.equal(left.best.sheet,right.best.sheet);
 assert.notEqual(left.low.sheet,left.best.sheet);
 assert.equal(left.best.sheet.vendorCode,'A');
 assert.equal(left.low.sheet.vendorCode,'B');
 assert.deepEqual([left.best.item.price,left.best.item.tax,left.best.net,left.low.net,left.gap],[11.3,13,10,8,4]);
 assert.deepEqual([right.best.item.price,right.best.item.tool,right.best.item.note],[6,40,'right']);
 assert.equal(result.receipts.get(left.best.item).receiptNo,'R2');
 assert.equal(result.receipts.get(right.best.item).receiptNo,'R1');
 assert.equal(result.receipts.get(left.low.item).receiptNo,'R3');
 pass('SRM 比价按企业及物料区分同名报价，逐行采用最新已交轮次，保留历史未重报行，以未税单价和每副用量算差额');

 const excluded=compare([],[pending,publication(5,'C',{left:23},{sourceVersion:2}),
  publication(6,'D',{right:24},{unit:'副'}),publication(7,'E',{removed:25})]);
 assert.equal(excluded.sheets.length,0);
 assert.equal(excluded.receipts.size,0);
 assert.equal(excluded.skipped,3);
 assert.ok(excluded.rows.every(row=>!row.quotes.length&&row.gap===null));
 pass('SRM 草稿、过期来源版本、不同单位与已移除的物料不进入比价');

 const matched=offline(' a ',{left:100,right:7},'合成企业别名');
 const unmatched=offline('Z',{left:9});
 const merged=compare([matched,unmatched],[second]);
 const [combined,retained]=merged.rows;
 assert.equal(merged.sheets.length,2);
 assert.equal(merged.online.size,1);
 assert.equal(combined.quotes.length,2);
 assert.equal(retained.quotes.length,1);
 assert.equal(combined.best.sheet,retained.best.sheet);
 assert.ok(merged.online.has(combined.best.sheet));
 assert.ok(!merged.online.has(combined.low.sheet));
 assert.deepEqual([combined.best.net,combined.low.net,combined.gap,retained.best.net],[10,9,2,7]);
 assert.equal(merged.receipts.get(combined.best.item).receiptNo,'R2');
 assert.ok(!merged.receipts.has(retained.best.item));
 assert.ok(!merged.receipts.has(combined.low.item));
 pass('线下唯一识别码命中时与 SRM 同列，重合物料采用正式回执，不重合物料保留原报价与来源');

 for(const [sheets,publications] of [
  [[offline('',{left:7})],[publication(8,'C',{left:8},{code:''})]],
  [[offline('A',{left:7})],[second,publication(9,'B',{left:8},{code:'A'})]],
  [[offline('A',{left:7}),offline('a',{left:8})],[second]]
 ]){
  const separate=compare(sheets,publications);
  assert.equal(separate.sheets.length,sheets.length+publications.length);
  assert.equal(separate.rows[0].quotes.length,separate.sheets.length);
  assert.equal(separate.receipts.size,publications.length);
 }
 pass('同名无识别码、线上同码多企业或线下同码多表均保留独立报价列');
}

if(import.meta.main){
 const bundle=await build({entryPoints:['lib/ie-srm-comparison.ts'],bundle:true,write:false,platform:'node',format:'esm'});
 const {compareRfqReplies}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
 testIeSrmComparison({compareRfqReplies,pass:console.log});
}
