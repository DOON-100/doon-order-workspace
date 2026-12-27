import {rfqComparison,rfqKey,type RfqItem,type RfqMaterial,type RfqSheet} from './ie-source-rfq';
import type {SrmPublication,SrmReceipt} from './srm-contract';

type OnlineLine={item:RfqItem;receipt:SrmReceipt};
type Company={vendor:string;vendorCode:string;lines:Map<string,OnlineLine>};

// This view is never persisted as a pricing sheet. Only a confirmed receipt can
// supply a price, and only for the exact material in the published source.
export function compareRfqReplies(materials:RfqMaterial[],offline:RfqSheet[],publications:SrmPublication[],sourceVersion:number,precise:boolean){
 const units=new Map(materials.map(m=>[m.id,m.unit]));
 const companies=new Map<string,Company>();
 let skipped=0;
 const latest=[...publications].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||b.version-a.version);
 for(const pub of latest)for(const inv of pub.invitations){
  if(!inv.receipt)continue;
  if(pub.sourceVersion!==sourceVersion){skipped+=inv.items.length;continue;}
  const prices=new Map(inv.prices.map(price=>[price.id,price]));
  for(const line of inv.items){
   const price=prices.get(line.id);
   if(!price||price.unitPrice===null||!line.unit||units.get(line.materialId)!==line.unit){skipped++;continue;}
   let company=companies.get(inv.supplierId);
   if(!company){
    company={vendor:inv.company,vendorCode:inv.supplierCode,lines:new Map()};
    companies.set(inv.supplierId,company);
   }
   if(company.lines.has(line.materialId))continue;
   const item:RfqItem={id:line.materialId,unit:line.unit,row:line.lineNo,price:price.unitPrice,
    tax:pub.tax,tool:price.moldFee,note:price.note};
   company.lines.set(line.materialId,{item,receipt:inv.receipt});
  }
 }

 const sheets=offline.slice();
 const receipts=new Map<RfqItem,SrmReceipt>(),online=new Set<RfqSheet>();
 const codes=new Map<string,number>();
 for(const company of companies.values()){
  const code=rfqKey(company.vendorCode);
  if(code)codes.set(code,(codes.get(code)??0)+1);
 }
 for(const {vendor,vendorCode,lines} of companies.values()){
  // A hand-filled name alone is not a master-data link. Preserve unrelated
  // offline rows when the same verified supplier also quoted on paper.
  const code=rfqKey(vendorCode);
  const matches=codes.get(code)===1?offline.filter(s=>rfqKey(s.vendorCode)===code):[];
  const previous=matches.length===1?matches[0]:undefined;
  const items=previous?.items.filter(item=>!lines.has(item.id))??[];
  let date='';
  for(const {item,receipt} of lines.values()){
   receipts.set(item,receipt);
   items.push(item);
   if(receipt.submittedAt>date)date=receipt.submittedAt;
  }
  const sheet:RfqSheet={vendor,vendorCode,filename:'',sha256:'',sheet:'',date:date.slice(0,10),acknowledged:true,items};
  online.add(sheet);
  if(previous)sheets[offline.indexOf(previous)]=sheet;
  else sheets.push(sheet);
 }
 return {sheets,rows:rfqComparison(materials,sheets,precise||online.size>0),receipts,online,skipped};
}

export type RfqComparisonView=ReturnType<typeof compareRfqReplies>;
