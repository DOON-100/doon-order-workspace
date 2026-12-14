import {strictDate} from './domain';
import {AppError} from './store';
import {kingdeeRead,type KingdeeConfig} from './kingdee-client';
import type {KingdeeQueryRow} from './kingdee-readonly-types';

type Source=Record<string,unknown>;
type Quantity={digits:bigint;exponent:number};
const zero:Quantity={digits:BigInt(0),exponent:0};
const ten=BigInt(10);
const pageSize=100;

export type KingdeePendingReceiptLookup={
 row:KingdeeQueryRow;
 orderId:string;
 lineId:string;
 billDate:string;
 supplierId:string;
 supplierNumber:string;
 materialNumber:string;
 unitId:string;
 auxUnitId:string;
 executed:Quantity;
};

type ReceiptHeader={id:string;billNo:string;billDate:string;supplierId:string;supplierNumber:string;status:string};
type ReceiptLine={
 orderId:string;lineId:string;sourceType:string;materialNumber:string;
 unitId:string;primary:Quantity|null;noReturns:boolean;auxUnitId:string;aux:Quantity|null;
};
type ReceiptDetails={header:ReceiptHeader;lines:ReceiptLine[]};
type ReceiptGroup={start:string;lookups:KingdeePendingReceiptLookup[]};
type ReceiptRead=(operation:'receiptList'|'receiptDetail',query:Record<string,string>)=>Promise<Source>;

function object(value:unknown):Source|null{
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Source:null;
}

function field(value:unknown){
 return typeof value==='string'&&value.length<=100&&value.trim()===value?value:'';
}

function billDate(value:unknown){
 if(typeof value!=='string')return '';
 try{return strictDate(value)===value?value:'';}catch{return '';}
}

function quantity(value:unknown):Quantity|null{
 if(typeof value!=='number'&&typeof value!=='string')return null;
 const text=String(value).trim();
 if(text.length>128)return null;
 const match=/^\+?(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
 if(!match)return null;
 const exponent=Number(match[3]||0),fraction=match[2]||'';
 if(Math.abs(exponent)>324)return null;
 return {digits:BigInt(match[1]+fraction),exponent:exponent-fraction.length};
}

function atExponent(value:Quantity,exponent:number){
 return value.digits*ten**BigInt(value.exponent-exponent);
}

function add(first:Quantity,second:Quantity):Quantity{
 const exponent=Math.min(first.exponent,second.exponent);
 return {digits:atExponent(first,exponent)+atExponent(second,exponent),exponent};
}

function equal(first:Quantity,second:Quantity){
 const exponent=Math.min(first.exponent,second.exponent);
 return atExponent(first,exponent)===atExponent(second,exponent);
}

function exactNumber(value:Quantity){
 const output=Number(`${value.digits}e${value.exponent}`),roundTrip=quantity(output);
 return roundTrip&&equal(roundTrip,value)?output:undefined;
}

function zeroQuantity(value:unknown){return quantity(value)?.digits===zero.digits;}

export function kingdeePendingReceiptLookups(summary:Source,detail:Source,rows:KingdeeQueryRow[]):KingdeePendingReceiptLookup[]{
 const orderId=field(detail.id),date=billDate(detail.bill_date),supplierId=field(detail.supplier_id),supplierNumber=field(detail.supplier_number);
 if(!orderId||!date||!supplierId||!supplierNumber||field(summary.id)!==orderId||billDate(summary.bill_date)!==date||
  field(summary.supplier_id)!==supplierId||field(summary.supplier_number)!==supplierNumber||!Array.isArray(detail.material_entity))return [];
 const byLine=new Map(rows.map(row=>[row.values[15],row]));
 const lookups:KingdeePendingReceiptLookup[]=[];
 for(const raw of detail.material_entity){
  const line=object(raw);
  if(!line||!['Z','C'].includes(field(line.entry_realio_status))||!['Z','C'].includes(field(line.entry_ios_tatus)))continue;
  const lineId=field(line.id),row=byLine.get(lineId),unitId=field(line.unit_id),materialNumber=field(line.material_number),executed=quantity(line.in_qty);
  if(!lineId||!row||row.values[14]!==orderId||!unitId||!materialNumber||!executed||executed.digits===zero.digits||
   !zeroQuantity(line.return_qty)||!zeroQuantity(line.return_qty_unit))continue;
  lookups.push({row,orderId,lineId,billDate:date,supplierId,supplierNumber,materialNumber,unitId,auxUnitId:field(line.aux_unit_id),executed});
 }
 return lookups;
}

function receiptHeader(value:Source):ReceiptHeader|null{
 const id=field(value.id),billNo=field(value.bill_no),date=billDate(value.bill_date),supplierId=field(value.supplier_id),supplierNumber=field(value.supplier_number),status=field(value.bill_status);
 return id&&billNo&&date&&supplierId&&supplierNumber&&status?{id,billNo,billDate:date,supplierId,supplierNumber,status}:null;
}

function sameReceipt(first:ReceiptHeader,second:ReceiptHeader){
 return first.id===second.id&&first.billNo===second.billNo&&first.billDate===second.billDate&&
  first.supplierId===second.supplierId&&first.supplierNumber===second.supplierNumber&&first.status===second.status;
}

function incompleteReceipts():never{
 throw new AppError('金蝶入库单分页或明细不完整，已保留上次同步结果，请重新同步。',502);
}

async function* readReceiptList(group:ReceiptGroup,read:ReceiptRead){
 const {supplierId,supplierNumber,materialNumber}=group.lookups[0];
 const seen=new Set<string>();
 let count:number|undefined;
 for(let page=1;;page++){
  const data=await read('receiptList',{page:String(page),page_size:String(pageSize),start_bill_date:group.start,supplier_number:supplierNumber,material_number:materialNumber});
  if(typeof data.count!=='number'||!Number.isSafeInteger(data.count)||data.count<0||
   (count!==undefined&&count!==data.count)||data.page!==page||data.page_size!==pageSize||!Array.isArray(data.rows))incompleteReceipts();
  count=data.count;
  const pages=Math.ceil(count/pageSize);
  if((data.total_page!==pages&&!(count===0&&data.total_page===1))||data.current_page_size!==data.rows.length||
   data.rows.length!==Math.min(pageSize,count-seen.size))incompleteReceipts();
  for(const raw of data.rows){
   const item=object(raw),header=item&&receiptHeader(item);
   if(!header||seen.has(header.id)||header.supplierId!==supplierId||header.supplierNumber!==supplierNumber||header.billDate<group.start)incompleteReceipts();
   seen.add(header.id);
   yield header;
  }
  if(seen.size===count)return;
 }
}

function receiptDetails(value:Source|null,sourceLines:Map<string,Set<string>>):ReceiptDetails|null{
 const header=value&&receiptHeader(value);
 if(!value||!header||!Array.isArray(value.material_entity)||
  !value.material_entity.length||value.material_entity.length>2000)return null;
 const lines:ReceiptLine[]=[],seen=new Set<string>();
 for(const raw of value.material_entity){
  const line=object(raw),id=line&&field(line.id);
  if(!line||!id||seen.has(id))return null;
  seen.add(id);
  const orderId=field(line.src_inter_id),lineId=field(line.src_entry_id),related=sourceLines.get(orderId);
  if(!related||lineId&&!related.has(lineId))continue;
  lines.push({orderId,lineId,sourceType:field(line.src_bill_type_id),materialNumber:field(line.material_number),
   unitId:field(line.unit_id),primary:quantity(line.qty),noReturns:zeroQuantity(line.return_qty),
   auxUnitId:field(line.aux_unit_id),aux:quantity(line.aux_qty)});
 }
 return {header,lines};
}

type ReceiptTotals={lookup:KingdeePendingReceiptLookup;primary:Quantity;aux:Quantity;valid:boolean;auxValid:boolean};
function accumulateReceipt(totals:ReceiptTotals,header:ReceiptHeader,line:ReceiptLine){
 const {lookup}=totals;
 if(header.status!=='C'||line.sourceType!=='pur_bill_order'||line.materialNumber!==lookup.materialNumber||
  line.unitId!==lookup.unitId||!line.primary||!line.noReturns){
  totals.valid=false;
  return;
 }
 totals.primary=add(totals.primary,line.primary);
 if(totals.auxValid&&line.aux&&line.auxUnitId===lookup.auxUnitId)totals.aux=add(totals.aux,line.aux);
 else totals.auxValid=false;
}

async function resolveReceiptGroup(group:ReceiptGroup,read:ReceiptRead,sourceLines:Map<string,Set<string>>,cache:Map<string,ReceiptDetails>){
 const candidates=new Map<string,Map<string,ReceiptTotals>>();
 for(const lookup of group.lookups){
  const lines=candidates.get(lookup.orderId)||new Map<string,ReceiptTotals>();
  lines.set(lookup.lineId,{lookup,primary:zero,aux:zero,valid:true,auxValid:!!lookup.auxUnitId&&!!lookup.row.auxiliary?.unit});
  candidates.set(lookup.orderId,lines);
 }
 for await(const header of readReceiptList(group,read)){
  const received=cache.get(header.id)??receiptDetails(await read('receiptDetail',{id:header.id}),sourceLines);
  if(!received||!sameReceipt(received.header,header))incompleteReceipts();
  cache.set(header.id,received);
  for(const line of received.lines){
   const related=candidates.get(line.orderId);
   if(!related)continue;
   const match=related.get(line.lineId);
   if(match)accumulateReceipt(match,header,line);
   else if(!line.lineId&&line.materialNumber===group.lookups[0].materialNumber){
    for(const totals of related.values())totals.valid=false;
   }
  }
 }
 for(const lines of candidates.values())for(const totals of lines.values()){
  const {lookup,primary,aux}=totals;
  if(!totals.valid||!equal(primary,lookup.executed))continue;
  const received=exactNumber(primary);
  if(received===undefined)continue;
  lookup.row.receivedQty=received;
  const receivedAux=totals.auxValid?exactNumber(aux):undefined;
  if(receivedAux!==undefined)lookup.row.receivedAuxQty=receivedAux;
 }
}

function pause(ms:number,signal:AbortSignal){
 signal.throwIfAborted();
 return new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
  function cancel(){clearTimeout(timer);reject(signal.reason);}
  signal.addEventListener('abort',cancel,{once:true});
 });
}

export async function resolveKingdeePendingReceipts(config:KingdeeConfig,lookups:KingdeePendingReceiptLookup[],signal:AbortSignal,full:boolean,ensureActive?:()=>Promise<void>){
 signal.throwIfAborted();
 const stats={requests:0,batches:0,retries:0};
 if(!lookups.length)return stats;
 const groups=new Map<string,ReceiptGroup>(),sourceLines=new Map<string,Set<string>>();
 for(const lookup of lookups){
  const key=JSON.stringify([lookup.supplierId,lookup.supplierNumber,lookup.materialNumber]);
  const group=groups.get(key)||{start:lookup.billDate,lookups:[]};
  if(lookup.billDate<group.start)group.start=lookup.billDate;
  group.lookups.push(lookup);
  groups.set(key,group);
  const orderLines=sourceLines.get(lookup.orderId)||new Set<string>();
  orderLines.add(lookup.lineId);
  sourceLines.set(lookup.orderId,orderLines);
 }
 const cache=new Map<string,ReceiptDetails>();
 const batchSize=full?300:90,batchMs=full?90000:20000;
 let remaining=0,nextBatchAt=0;
 const read:ReceiptRead=async(operation,query)=>{
  for(let attempt=0;;attempt++){
   signal.throwIfAborted();
   if(!remaining||Date.now()>=nextBatchAt){
    if(stats.batches)await pause(1000,signal);
    remaining=batchSize;
    nextBatchAt=Date.now()+batchMs;
    stats.batches++;
   }
   await ensureActive?.();
   signal.throwIfAborted();
   remaining--;
   stats.requests++;
   try{return await kingdeeRead(config,operation,query,signal);}
   catch(error){
    signal.throwIfAborted();
    if(!(error instanceof AppError)||![429,502].includes(error.status)||attempt>=2)throw error;
    stats.retries++;
    await pause((error.status===429?5000:1000)*2**attempt,signal);
   }
  }
 };
 for(const group of groups.values()){
  await resolveReceiptGroup(group,read,sourceLines,cache);
 }
 signal.throwIfAborted();
 return stats;
}
