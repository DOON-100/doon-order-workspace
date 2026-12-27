import type {CustomerSrmRow} from './customer-srm-history';
import type {State} from './domain';
import type {IeQuoteSource} from './ie-quote-source';
import type {visibleCustomers} from './ie-quote-source-api';
import {sourceHistory} from './ie-quote-source-history';
import {savedRfqInput} from './ie-quote-source-trial';
import {rfqMaterials,rfqNet} from './ie-source-rfq';

export function offlineHistory(s:State,customers:ReturnType<typeof visibleCustomers>,current:Map<string,IeQuoteSource>):CustomerSrmRow[]{
 const rows:CustomerSrmRow[]=[];
 const last=new Map<string,Set<string>>();
 const snapshots=[...sourceHistory(s,customers,current)].sort((a,b)=>a.saved.version-b.saved.version);
 for(const {saved,source} of snapshots){
  const {input,draftId}=saved;
  const previous=last.get(draftId),seen=new Set<string>();
  last.set(draftId,seen);
  if(!input.rfq?.sheets?.length)continue;
  const result=savedRfqInput.safeParse(input);
  if(!result.success||!result.data.rfq)continue;
  const {rfq}=result.data;
  // 一张已确认的表会随核价反复保存。只比对上一版，撤回后重录或价格改回原值仍保留。
  const sheets=rfq.sheets.filter(sheet=>{
   const key=JSON.stringify(sheet);
   seen.add(key);
   return !previous?.has(key);
  });
  if(!sheets.length)continue;
  const materials=new Map(rfqMaterials(source,{...input,...result.data}).map(row=>[row.id,row]));
  for(const sheet of sheets){
   if(!!sheet.sha256!==!!sheet.filename||!!sheet.sha256!==!!sheet.sheet)continue;
   // acknowledged 只用于补充核实缺少供应商等信息的原件，正常回价无需勾选。
   for(const item of sheet.items){
    const material=materials.get(item.id);
    if(!material||material.unit!==item.unit||item.price===null||item.tax===null)continue;
    const netPrice=rfqNet(item,rfq.netPrecision===10);
    if(netPrice===null)continue;
    rows.push({
     channel:sheet.sha256?'upload':'manual',
     customerCode:source.customerCode,customerName:source.customerName,model:source.model,color:source.color,sourceVersion:source.version,
     company:sheet.vendor,supplierCode:sheet.vendorCode,rfqNo:'',receiptNo:'',title:[sheet.filename,sheet.sheet].filter(Boolean).join(' · '),
     submittedAt:sheet.date,submittedBy:'',
     name:material.name,spec:material.spec,unit:item.unit,qty:null,requirement:'',
     unitPrice:item.price,tax:item.tax,netPrice,moldFee:item.tool,moq:null,leadDays:null,note:item.note
    });
   }
  }
 }
 return rows;
}
