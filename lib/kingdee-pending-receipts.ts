import {strictDate} from './domain';
import {AppError} from './store';
import {kingdeeRead,type KingdeeConfig,type KingdeeReceiptOperation} from './kingdee-client';
import type {KingdeeQueryRow} from './kingdee-readonly-types';

type Source=Record<string,unknown>;
type Quantity={digits:bigint;exponent:number};
const zero:Quantity={digits:BigInt(0),exponent:0};
const ten=BigInt(10);
const pageSize=100;

type OrderReturns={ordered:Quantity;orderedBase:Quantity;returnedBase:Quantity;returnedUnit:Quantity};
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
 returns?:OrderReturns;
};

type ReceiptHeader={id:string;billNo:string;billDate:string;supplierId:string;supplierNumber:string;status:string};
type ReceiptLine={
 id:string;sourceId:string;sourceLineId:string;sourceBillNo:string;sourceType:string;materialNumber:string;
 unitId:string;primary:Quantity|null;base:Quantity|null;returnedBase:Quantity|null;auxUnitId:string;aux:Quantity|null;
};
type ReceiptDetails={header:ReceiptHeader;lines:ReceiptLine[]};
type ReceiptGroup={start:string;lookups:KingdeePendingReceiptLookup[]};
type ReceiptRead=(operation:KingdeeReceiptOperation,query:Record<string,string>)=>Promise<Source>;
type ReceiptCache={receiptList:Map<string,ReceiptDetails>;returnList:Map<string,ReceiptDetails>};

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

function quantity(value:unknown,signed=false):Quantity|null{
 if(typeof value!=='number'&&typeof value!=='string')return null;
 const text=String(value).trim();
 if(text.length>128)return null;
 const match=/^([+-]?\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
 if(!match||!signed&&text.startsWith('-'))return null;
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

function subtract(first:Quantity,second:Quantity){
 return add(first,{digits:-second.digits,exponent:second.exponent});
}

function multiply(first:Quantity,second:Quantity):Quantity{
 return {digits:first.digits*second.digits,exponent:first.exponent+second.exponent};
}

function equal(first:Quantity,second:Quantity){
 const exponent=Math.min(first.exponent,second.exponent);
 return atExponent(first,exponent)===atExponent(second,exponent);
}

function exactNumber(value:Quantity){
 const output=Number(`${value.digits}e${value.exponent}`),roundTrip=quantity(output);
 return roundTrip&&equal(roundTrip,value)?output:undefined;
}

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
  const returnedBase=quantity(line.return_qty),returnedUnit=quantity(line.return_qty_unit);
  if(!lineId||!row||row.values[14]!==orderId||!unitId||!materialNumber||!executed||!returnedBase||!returnedUnit)continue;
  let returns:OrderReturns|undefined;
  if(returnedBase.digits>zero.digits){
   const ordered=quantity(line.qty),orderedBase=quantity(line.base_qty),remaining=quantity(line.un_out_qty,true);
   if(!ordered?.digits||!orderedBase?.digits||!remaining||!equal(add(executed,remaining),ordered))continue;
   returns={ordered,orderedBase,returnedBase,returnedUnit};
  }else if(returnedUnit.digits||!executed.digits)continue;
  lookups.push({row,orderId,lineId,billDate:date,supplierId,supplierNumber,materialNumber,unitId,auxUnitId:field(line.aux_unit_id),executed,returns});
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
 throw new AppError('金蝶入库单或退货单分页或明细不完整，已保留上次同步结果，请重新同步。',502);
}

async function* readDocuments(group:ReceiptGroup,read:ReceiptRead,cache:ReceiptCache,operation:keyof ReceiptCache,sourceLines?:Map<string,Set<string>>){
 const {supplierId,supplierNumber,materialNumber}=group.lookups[0];
 const detailOperation=operation==='receiptList'?'receiptDetail':'returnDetail';
 const seen=new Set<string>();
 let count:number|undefined;
 for(let page=1;;page++){
  const data=await read(operation,{page:String(page),page_size:String(pageSize),start_bill_date:group.start,supplier_number:supplierNumber,material_number:materialNumber});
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
   const document=cache[operation].get(header.id)??receiptDetails(await read(detailOperation,{id:header.id}),sourceLines);
   if(!document||!sameReceipt(document.header,header))incompleteReceipts();
   cache[operation].set(header.id,document);
   yield document;
  }
  if(seen.size===count)return;
 }
}

function receiptDetails(value:Source|null,sourceLines?:Map<string,Set<string>>):ReceiptDetails|null{
 const header=value&&receiptHeader(value);
 if(!value||!header||!Array.isArray(value.material_entity)||
  !value.material_entity.length||value.material_entity.length>2000)return null;
 const lines:ReceiptLine[]=[],seen=new Set<string>();
 for(const raw of value.material_entity){
  const line=object(raw),id=line&&field(line.id);
  if(!line||!id||seen.has(id))return null;
  seen.add(id);
  const sourceId=field(line.src_inter_id),sourceLineId=field(line.src_entry_id),related=sourceLines?.get(sourceId);
  if(sourceLines&&(!related||sourceLineId&&!related.has(sourceLineId)))continue;
  lines.push({id,sourceId,sourceLineId,sourceBillNo:field(line.src_bill_no),sourceType:field(line.src_bill_type_id),materialNumber:field(line.material_number),
   unitId:field(line.unit_id),primary:quantity(line.qty),base:quantity(line.base_qty),returnedBase:quantity(line.return_qty),
   auxUnitId:field(line.aux_unit_id),aux:quantity(line.aux_qty)});
 }
 return {header,lines};
}

type ReceiptTotals={lookup:KingdeePendingReceiptLookup;primary:Quantity;aux:Quantity;returnedBase:Quantity;valid:boolean;auxValid:boolean};
type ReturnSource={totals:ReceiptTotals;billNo:string;expected:Quantity;returned:Quantity;auxLeft:Quantity|null};
type ReturnSources=Map<string,Map<string,ReturnSource>>;

function matchesOrderUnit(order:OrderReturns,primary:Quantity,base:Quantity){
 return !!primary.digits&&equal(multiply(primary,order.orderedBase),multiply(base,order.ordered));
}

function accumulateReceipt(totals:ReceiptTotals,header:ReceiptHeader,line:ReceiptLine,sources:ReturnSources){
 const {lookup}=totals;
 if(header.status!=='C'||line.sourceType!=='pur_bill_order'||line.materialNumber!==lookup.materialNumber||
  line.unitId!==lookup.unitId||!line.primary||!line.returnedBase){
  totals.valid=false;
  return;
 }
 if(lookup.returns){
  if(!line.base||!matchesOrderUnit(lookup.returns,line.primary,line.base)||subtract(line.base,line.returnedBase).digits<zero.digits){
   totals.valid=false;
   return;
  }
  const entries=sources.get(header.id)??new Map<string,ReturnSource>();
  entries.set(line.id,{totals,billNo:header.billNo,expected:line.returnedBase,returned:zero,auxLeft:line.aux});
  sources.set(header.id,entries);
 }else if(line.returnedBase.digits){
  totals.valid=false;
  return;
 }
 totals.primary=add(totals.primary,line.primary);
 if(totals.auxValid&&line.aux&&line.auxUnitId===lookup.auxUnitId)totals.aux=add(totals.aux,line.aux);
 else totals.auxValid=false;
}

function deductReturn(source:ReturnSource,header:ReceiptHeader,line:ReceiptLine){
 const {totals}=source,{lookup}=totals;
 if(header.status!=='C'||line.sourceType!=='pur_bill_inbound'||line.sourceBillNo!==source.billNo||
  line.materialNumber!==lookup.materialNumber||line.unitId!==lookup.unitId||!lookup.returns||
  !line.primary||!line.base||!matchesOrderUnit(lookup.returns,line.primary,line.base)){
  totals.valid=false;
  return;
 }
 source.returned=add(source.returned,line.base);
 totals.returnedBase=add(totals.returnedBase,line.base);
 totals.primary=subtract(totals.primary,line.primary);
 if(totals.auxValid&&source.auxLeft&&line.aux&&line.auxUnitId===lookup.auxUnitId){
  source.auxLeft=subtract(source.auxLeft,line.aux);
  totals.aux=subtract(totals.aux,line.aux);
  if(source.auxLeft.digits<zero.digits)totals.auxValid=false;
 }else totals.auxValid=false;
}

async function resolveReturns(group:ReceiptGroup,read:ReceiptRead,cache:ReceiptCache,sources:ReturnSources){
 if(!sources.size)return;
 for await(const {header,lines} of readDocuments(group,read,cache,'returnList')){
  for(const line of lines){
   const entries=sources.get(line.sourceId);
   if(!entries)continue;
   const source=entries.get(line.sourceLineId);
   if(source)deductReturn(source,header,line);
   else if(!line.sourceLineId&&line.materialNumber===group.lookups[0].materialNumber){
    for(const entry of entries.values())entry.totals.valid=false;
   }
  }
 }
 for(const entries of sources.values())for(const source of entries.values()){
  if(!equal(source.returned,source.expected))source.totals.valid=false;
 }
}

async function resolveReceiptGroup(group:ReceiptGroup,read:ReceiptRead,sourceLines:Map<string,Set<string>>,cache:ReceiptCache){
 const candidates=new Map<string,Map<string,ReceiptTotals>>();
 const sources:ReturnSources=new Map();
 for(const lookup of group.lookups){
  const lines=candidates.get(lookup.orderId)||new Map<string,ReceiptTotals>();
  lines.set(lookup.lineId,{lookup,primary:zero,aux:zero,returnedBase:zero,valid:true,auxValid:!!lookup.auxUnitId&&!!lookup.row.auxiliary?.unit});
  candidates.set(lookup.orderId,lines);
 }
 for await(const {header,lines} of readDocuments(group,read,cache,'receiptList',sourceLines)){
  for(const line of lines){
   const related=candidates.get(line.sourceId);
   if(!related)continue;
   const match=related.get(line.sourceLineId);
   if(match)accumulateReceipt(match,header,line,sources);
   else if(!line.sourceLineId&&line.materialNumber===group.lookups[0].materialNumber){
    for(const totals of related.values())totals.valid=false;
   }
  }
 }
 await resolveReturns(group,read,cache,sources);
 for(const lines of candidates.values())for(const totals of lines.values()){
  const {lookup,primary,aux}=totals;
  if(!totals.valid||!equal(primary,lookup.executed))continue;
  const returns=lookup.returns;
  // 金蝶有退货时 return_qty_unit 也可能为 0，始终按退货分录核对基本单位数量。
  if(returns&&(!equal(totals.returnedBase,returns.returnedBase)||
   returns.returnedUnit.digits&&!matchesOrderUnit(returns,returns.returnedUnit,totals.returnedBase)))continue;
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
 const cache:ReceiptCache={receiptList:new Map(),returnList:new Map()};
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
