import type {IeQuoteSource,IeSourceInput,IeSourceTrial,IeSourceDetail} from './ie-quote-source';
import {deskLinePrice,editableBom} from './ie-desk-materials';
import {ieProcessAmount} from './ie-source-process';
import {appliedRfqQuotes,rfqVendorLabel} from './ie-source-rfq';

export type QuotePart=Pick<IeSourceDetail,'processes'|'bomRouting'>&{source:IeQuoteSource;input:IeSourceInput;trial:IeSourceTrial;version:number};
export type SheetRows=(number|string|null)[][];
const cents=(n:number|null)=>n===null?null:Math.round((n+1e-9)*100)/100;
export function customerRows(parts:QuotePart[],currency:'USD'|'CNY',english:boolean):SheetRows{
 const {source,input}=parts[0],info=input.business;
 const usd=currency==='USD';
 const lines=parts.map(({source:s,input:i,trial:{sale,amounts}})=>[
  i.business?.reference||'',i.business?.customerModel||s.model,s.color,i.quantity,
  cents(usd?amounts.usd:amounts.cny),usd?sale.productUsd:sale.productCny,
  usd?sale.toolingUsd:sale.toolingCny,usd?sale.totalUsd:sale.totalCny
 ]);
 const totals=lines.map(r=>r[7]);
 const total=totals.every((n):n is number=>typeof n==='number')?cents(totals.reduce((a,b)=>a+b,0)):null;
 return [
  [info?.title||'',english?'QUOTATION':'客户报价单',currency],
  [english?'Customer':'客户',source.customerName,english?'Sales':'业务员',info?.sales||''],
  english?['Reference','Model','Colour','Quantity','Unit price','Subtotal','Tooling','Amount']:
   ['询价号','款号','色号','数量','单价','货款','模具费','合计'],
  ...lines,[english?'Total':'总计',currency,'','','','','',total],
  [english?'Terms':'报价条款',info?.terms||'']
 ];
}
export function factoryRows({source:s,input:i,trial:t,version,processes,bomRouting}:QuotePart):SheetRows{
 const bom=editableBom(s,i,bomRouting),quotes=appliedRfqQuotes(i);
 const edits=new Map(i.materialEdits.map(r=>[r.id,r])),units=new Map(i.units.map(r=>[r.id,r.unit]));
 const {amounts:a,sale}=t;
 const lineLoss=bom.rows.some(row=>row.lossPercent!==undefined);
 const rows:SheetRows=[
  ['工厂出厂报价单','内部核价 · 禁止外发',version?'V'+version:'来源原价'],
  ['客户',s.customerCode,s.customerName,'款号',s.model,'色号',s.color,'数量',i.quantity],
  ['图号',s.drawingNo,'图版',s.drawingVersion,'询价号',i.business?.reference||''],
  ['材料编码','材料名称','规格 / 部位','供应方式','单位','用量','单价','系数','金额 / 副','供应商','模具费','备注',
   ...(lineLoss?['损耗比 %','带损耗金额 / 副']:[])]
 ];
 bom.rows.forEach((m,index)=>{
  const edit=edits.get(m.id),r={...m,...edit},quote=quotes.get(m.id);
  const p=deskLinePrice(i,m,r.basePrice,quote,edit),single=quote||bom.mode!=='ie';
  rows.push([m.materialCode||'',r.name,r.specification,bom.routes[index].supply,units.get(m.id)||m.unit,r.usage,
   p.price,single?'按件':r.coefficient,t.materialAmounts[index],quote?rfqVendorLabel(quote.sheet):p.vendor||edit?.offer?.priceSource||(edit?.basePrice!==undefined?'人工调整':''),
   quote?quote.item.tool:m.tool??null,m.note||'',...(lineLoss?[m.lossPercent===undefined?0:m.lossPercent,t.materialWithLoss?.[index]??null]:[])]);
 });
 if(lineLoss)rows.push(['材料合计（未税）',a.material,'带损耗总价',t.materialWithLossTotal??null,
  '整单损耗比 %',i.fees.lossPercent,'含全部损耗总价',t.materialTotal??null,'损耗合计',a.loss]);
 else rows.push(['材料合计',a.material,'损耗率 %',i.fees.lossPercent,'损耗',a.loss]);
 for(const [key,label] of [['plating','电镀'],['labor','直接人工'],['outsourcing','外发工序'],['fixed','固定成本']] as const){
  const group=i.processes?.[key]??processes?.[key];
  rows.push([label,key==='plating'?a.plating:i.fees[key],group?.description||'',group?.manual?'手填核定':'']);
  if(!group?.rows.length)continue;
  rows.push(['项目','部位','供应商','单位','数量','单价','系数','金额','备注']);
  for(const r of group.rows)rows.push([r.name,r.part||'',r.vendor||'',r.unit||'',r.quantity??null,r.price,r.factor??null,ieProcessAmount(key,r),r.remark||'']);
 }
 rows.push(['挂具费',i.includeRack===false?0:i.includeRack?i.fees.rack:null,'模具总额',sale.toolTotalCny??i.toolingCny,'分摊 / 副',sale.toolingShareCny??null],
  ['成本 / 副',a.cost,'出厂价 CNY',cents(sale.targetCny),'出厂价 USD',cents(sale.targetUsd),'汇率',i.fx],
  ['目标毛利率 %',sale.targetMarginPercent,'成本加价率 %',sale.targetMarkupPercent],...t.issues.map(issue=>['核对提示',issue]));
 return rows;
}
export async function writeQuoteWorkbook(parts:QuotePart[],internal:boolean,currency:'CNY'|'USD',english:boolean){
 const XLSX=await import('xlsx');
 const book=XLSX.utils.book_new();
 const sheets=internal?parts.map((p,i)=>({name:(i+1)+'-'+p.source.color,rows:factoryRows(p)})):
  [{name:english?'Quotation':'客户报价单',rows:customerRows(parts,currency,english)}];
 for(const {name,rows} of sheets){
  const sheet=XLSX.utils.aoa_to_sheet(rows);
  rows.forEach((row,r)=>row.forEach((value,c)=>{
   if(typeof value!=='number')return;
   const cell=sheet[XLSX.utils.encode_cell({r,c})];
   if(!internal){cell.z=c===3?'#,##0':'#,##0.00';return;}
   if(r===1&&c===8){cell.z='#,##0';return;}
   const detail=row.length===12&&[5,6,7].includes(c)||row.length===14||row[0]==='材料合计（未税）'||
    row.length===9&&[4,5,6].includes(c)||row[c-1]==='汇率';
   cell.z=detail?'#,##0.00####':'#,##0.00';
  }));
  sheet['!cols']=Array.from({length:Math.max(...rows.map(r=>r.length))},(_,i)=>({wch:i<3?26:16}));
  const label=name.replace(/[\\/:?*\[\]\u0000-\u001f]/g,'-').slice(0,31);
  XLSX.utils.book_append_sheet(book,sheet,label);
 }
 return XLSX.write(book,{type:'array',bookType:'xlsx',compression:true}) as ArrayBuffer;
}
