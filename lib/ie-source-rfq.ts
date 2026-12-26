import {z} from 'zod';
import {hasIeCostPrecision,ieCostMultiply,ieCostRoundCents,ieCostSum} from './ie-quote-calculation';
import type {IeQuoteSource,IeSourceDetail,IeSourceInput} from './ie-quote-source';
import {convertedPrice,normalizeOfferCode} from './ie-supplier-lookup';
import {deskLinePrice,deskRoutes,deskSource,type DeskMaterial} from './ie-desk-materials';

const id=z.string().trim().min(1).max(120);
const amount=z.number().finite().nonnegative().max(1e8).refine(hasIeCostPrecision);
const itemSchema=z.object({
 id,unit:z.string().trim().min(1).max(40),row:z.number().int().positive().max(5000),
 price:amount.nullable(),tax:z.union([z.literal(0),z.literal(13)]).nullable(),
 tool:amount.nullable(),note:z.string().trim().max(1000)
}).strict();
const sheetSchema=z.object({
 vendor:z.string().trim().min(1).max(240),vendorCode:z.string().trim().max(120),
 filename:z.string().trim().max(255).regex(/^[^\\/\u0000-\u001f]*$/),
 sha256:z.union([z.literal(''),z.string().regex(/^[a-f0-9]{64}$/)]),
 sheet:z.string().trim().max(120),date:z.string().date(),
 acknowledged:z.boolean(),items:z.array(itemSchema).min(1).max(1000)
}).strict();
export const ieSourceRfqSchema=z.object({
 sheets:z.array(sheetSchema).max(64),netPrecision:z.literal(10).optional(),
 purchase:z.array(z.object({id,vendorKey:z.string().min(2).max(500)}).strict()).max(1000).optional(),
 // 旧版双供应商表虽写入了回价，但仍用 A/B 核价。只在本行重新确认时切换计价依据。
 applied:z.array(z.object({id,price:amount,pair:z.literal(true).optional()}).strict()).max(1000)
}).strict();
export type IeSourceRfq=z.infer<typeof ieSourceRfqSchema>;
export type RfqSheet=z.infer<typeof sheetSchema>;
export type RfqItem=z.infer<typeof itemSchema>;
type Vendor=Pick<RfqSheet,'vendor'|'vendorCode'>;
export const rfqKey=(s:string)=>s.normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'');
export const rfqVendorKey=(s:Vendor)=>s.vendorCode?'#'+rfqKey(s.vendorCode):'@'+rfqKey(s.vendor);
export const rfqVendorLabel=(s:Vendor)=>[s.vendorCode,s.vendor].filter(Boolean).join(' · ');
export const rfqCanAsk=({name}:{name:string})=>!/板料|客供|委外|自制|半成品/.test(name);

export function rfqMaterials(source:IeQuoteSource,input:IeSourceInput,excluded?:readonly string[]){
 const skipped=new Set(excluded);
 for(const route of deskRoutes(input)){
  if(route.supply==='外购'&&route.slot!=='semi')skipped.delete(route.id);
  else skipped.add(route.id);
 }
 const units=new Map(input.units.map(row=>[row.id,row.unit]));
 const edits=new Map(input.materialEdits.map(row=>[row.id,row]));
 return deskSource(source,input).materials.map((m,index)=>{
  const edit=edits.get(m.id);
  return {id:m.id,index,name:m.name,code:edit?.offer?.code||m.materialCode||'',spec:m.specification,
   position:input.bom?.routes[index]?.pos??'',
   unit:units.get(m.id)??(m.unitStatus==='confirmed'?m.unit:''),
   usage:edit?.usage===undefined?m.usage:edit.usage};
 }).filter(row=>!skipped.has(row.id)&&rfqCanAsk(row));
}
export type RfqMaterial=ReturnType<typeof rfqMaterials>[number];

// 下载前和回价时都在全款中查找。缺少编码或规格的行不能靠勾选范围或表格顺序消除歧义。
export function rfqMatcher(materials:RfqMaterial[]){
 const byLine=new Map(materials.map(m=>['R'+(m.index+1),[m]]));
 const byCode=new Map<string,RfqMaterial[]>(),byName=new Map<string,RfqMaterial[]>();
 function group(map:Map<string,RfqMaterial[]>,key:string,row:RfqMaterial){
  const found=map.get(key);
  if(found)found.push(row);
  else map.set(key,[row]);
 }
 for(const material of materials){
  group(byCode,normalizeOfferCode(material.code),material);
  group(byName,rfqKey(material.name),material);
 }
 return ({name,code,spec,unit,position}:Partial<RfqMaterial>,line='')=>{
  const label=rfqKey(name??''),sku=normalizeOfferCode(code??'');
  const candidates=line?byLine.get(rfqKey(line)):code?byCode.get(sku):byName.get(label);
  // 旧版行号表保留原先对空编码、空规格的严格校验。
  return (candidates??[]).filter(m=>
   (!name||rfqKey(m.name)===label)&&
   (!(code||line&&code!==undefined)||normalizeOfferCode(m.code)===sku)&&
   (!(spec||line&&spec!==undefined)||rfqKey(m.spec)===rfqKey(spec??''))&&
   (!unit||rfqKey(m.unit)===rfqKey(unit))&&(!position||!!line||rfqKey(m.position)===rfqKey(position)));
 };
}

function materialKey(row:RfqMaterial,includePosition=false){
 return JSON.stringify([normalizeOfferCode(row.code),rfqKey(row.name),rfqKey(row.spec),rfqKey(row.unit),includePosition?rfqKey(row.position):'']);
}

export function rfqSelection(materials:RfqMaterial[],selected:readonly string[]){
 const ids=new Set(selected),rows=materials.filter(row=>ids.has(row.id));
 if(!rows.length)throw Error('请先选择需要询价的配件。');
 if(rows.length!==ids.size)throw Error('询价配件已变化，请重新勾选。');
 const counts=new Map<string,number>();
 const count=(key:string)=>counts.set(key,(counts.get(key)??0)+1);
 for(const row of materials){
  // 部位留空时回价只能按基础字段匹配，导出前也按该范围判重。
  count(materialKey(row));
  if(rfqKey(row.position))count(materialKey(row,true));
 }
 for(const row of rows){
  if(!row.name||!row.unit||!row.usage||row.usage<0)throw Error('请补齐所选行的名称、单位和用量，或取消该行勾选。');
  if(counts.get(materialKey(row,true))!==1)throw Error('有重复配件，请核对物料编码、名称、规格、单位和使用部位。');
 }
 return rows;
}

function draftPrice({price,tax}:Pick<RfqItem,'price'|'tax'>){
 if(price===null||tax===null)return null;
 const net=convertedPrice({basePrice:price,currency:'CNY',taxBasis:tax===13?'inclusive':'exclusive',taxRate:tax/100},1);
 return typeof net==='number'?net:null;
}

// V21 含税回价先折算到十位，乘用量后到分。材料编辑字段沿用原有六位协议。
function preciseNet(item:Pick<RfqItem,'price'|'tax'>,draft:number,precise:boolean){
 return precise&&item.tax===13&&item.price!==null?Number((item.price/1.13).toFixed(10)):draft;
}
export function rfqNet(item:Pick<RfqItem,'price'|'tax'>,precise=true){
 const price=draftPrice(item);
 return price===null?null:preciseNet(item,price,precise);
}
export function rfqLineAmount(net:number,usage:number,count=1){
 return Math.round((net*usage*count+1e-9)*100)/100;
}
type Quote={sheet:RfqSheet;item:RfqItem;net:number;draft:number};
function indexedQuotes(sheets:RfqSheet[],precise=true,verify=false){
 const index=new Map<string,Quote[]>();
 for(const sheet of sheets)for(const item of sheet.items){
  const draft=draftPrice(item);
  if(draft===null){
   if(verify&&item.price!==null)throw Error('请核对回价单价和税别，仅支持未税或含税 13%。');
   continue;
  }
  const list=index.get(item.id)??[];
  const net=preciseNet(item,draft,precise);
  list.push({sheet,item,net,draft});
  index.set(item.id,list);
 }
 return index;
}

function extremes(list:Quote[]){
 let best:Quote|undefined,low:Quote|undefined;
 for(const row of list){
  if(!best||row.net>best.net)best=row;
  if(!low||row.net<low.net)low=row;
 }
 return {best,low};
}

export function rfqComparison(materials:RfqMaterial[],sheets:RfqSheet[],precise=true){
 const index=indexedQuotes(sheets,precise);
 return materials.map(row=>{
  const quotes=index.get(row.id)??[],{best,low}=extremes(quotes);
  const gap=best&&low&&row.usage!=null?rfqLineAmount(best.net-low.net,row.usage):null;
  return {row,quotes,best,low,gap};
 });
}

// 手调价、清空单价及从价格库选用的价格优先于自动回填。原 IE 价格始终留在来源行。
function autoPrices(input:Pick<IeSourceInput,'materialEdits'|'rfq'>){
 const edits=new Map(input.materialEdits.map(edit=>[edit.id,edit]));
 return new Map((input.rfq?.applied??[]).filter(({id,price})=>{
  const edit=edits.get(id);
  return edit?.basePrice===price&&!edit.offer;
 }).map(row=>[row.id,row]));
}

type RfqInput=Pick<IeSourceInput,'materialEdits'|'rfq'|'bom'>;
function protectedPicks({bom}:RfqInput){
 const ids=new Set<string>();
 if(bom?.mode==='pair'||bom?.mode==='library')for(const row of bom.rows){
  if(row.pick==='manual'||row.pick==='skip')ids.add(row.id);
 }
 return ids;
}

export function mapRfqSibling(source:IeQuoteSource,input:IeSourceInput,sheet:RfqSheet,
 target:Pick<IeSourceDetail,'source'|'input'|'inquiryExcluded'>,excluded?:readonly string[]):RfqSheet|undefined{
 const other=target.source;
 if(!source.customerAccountId||other.customerAccountId!==source.customerAccountId||source.id===other.id||
    !source.model||source.model!==other.model||!other.color||rfqKey(source.color)===rfqKey(other.color)||
    source.drawingVersion!==other.drawingVersion||!input.quantity||input.quantity!==target.input.quantity||
    other.historyPrice||other.tooling?.mode==='separate'||target.input.toolMode==='separate'||target.input.priceOverride||
    input.id!==source.id||input.version!==source.version||target.input.id!==other.id||target.input.version!==other.version)return;
 const sourceRows=rfqMaterials(source,input,excluded),byId=new Map(sourceRows.map(m=>[m.id,m]));
 const targetRows=rfqMaterials(other,target.input,target.inquiryExcluded);
 function unique(rows:RfqMaterial[]){
  const matches=new Map<string,RfqMaterial|null>();
  for(const row of rows){
   const key=materialKey(row);
   matches.set(key,matches.has(key)?null:row);
  }
  return matches;
 }
 const from=unique(sourceRows),to=unique(targetRows);
 const auto=autoPrices(target.input),protectedIds=protectedPicks(target.input);
 for(const edit of target.input.materialEdits){
  if(edit.offer||edit.basePrice!==undefined&&!auto.has(edit.id))protectedIds.add(edit.id);
 }
 const items:RfqItem[]=[];
 for(const item of sheet.items){
  const row=byId.get(item.id);
  if(!row||!row.unit||item.unit!==row.unit||!row.usage)continue;
  const key=materialKey(row),match=to.get(key);
  if(from.get(key)!==row||!match?.unit||!match.usage||protectedIds.has(match.id))continue;
  items.push({...item,id:match.id,unit:match.unit});
 }
 if(!items.some(item=>item.price!==null))return;
 // 本轮只更新命中的材料，避免整表替换时撤销目标配色的其它回价。
 const old=target.input.rfq?.sheets.find(s=>rfqVendorKey(s)===rfqVendorKey(sheet));
 const matched=new Set(items.map(item=>item.id));
 if(old?.items.some(item=>!matched.has(item.id)))return;
 return {...sheet,items};
}

function selectedQuotes(input:RfqInput,mode:'verify'|'applied'|'reference'){
 const verify=mode==='verify';
 const picked=new Map<string,Quote>(),rfq=input.rfq;
 if(!rfq||!verify&&!rfq.applied.length)return picked;
 const index=indexedQuotes(rfq.sheets,rfq.netPrecision===10,verify);
 const protectedIds=protectedPicks(input),auto=mode==='reference'?undefined:autoPrices(input),seen=new Set<string>();
 for(const {id,price,pair} of rfq.applied){
  const {best}=extremes(index.get(id)??[]);
  if(verify){
   if(seen.has(id)||best?.draft!==price)throw Error('材料回填价与最高未税价不一致。');
   if(pair&&rfq.netPrecision!==10)throw Error('双供应商回价需按十位未税价核算，请重新确认回价。');
   seen.add(id);
  }
  if(auto&&!auto.has(id)||protectedIds.has(id)||input.bom?.mode==='pair'&&!pair)continue;
  if(best?.draft===price)picked.set(id,best);
 }
 return picked;
}

export function appliedRfqQuotes(input:RfqInput){
 return selectedQuotes(input,'applied');
}

// 输入框、批量补价和价格库横向比价共用实际未税价。恢复时只回写六位草稿字段。
export function materialPriceChoices(materials:DeskMaterial[],input:RfqInput){
 const references=selectedQuotes(input,'reference'),edits=new Map(input.materialEdits.map(edit=>[edit.id,edit]));
 const pair=input.bom?.mode==='pair';
 return materials.map(row=>{
  const edit=edits.get(row.id),reference=references.get(row.id);
  const quote=reference&&edit?.basePrice===reference.draft&&!edit.offer?reference:undefined;
  const manual=edit?.basePrice===undefined?row.basePrice:edit.basePrice;
  const current=deskLinePrice(input,row,manual,quote,edit);
  const original=deskLinePrice(input,row,row.basePrice,reference);
  const skip=current.picked==='skip';
  const fillable=current.price===null&&edit?.basePrice===undefined&&!edit?.offer&&
   !((pair||input.bom?.mode==='library')&&row.pick==='manual');
  const source=quote?rfqVendorLabel(quote.sheet):current.vendor||edit?.offer?.priceSource||(edit?.basePrice!==undefined?'人工调整':'');
  const display=({price,vendor}:typeof current)=>pair&&vendor&&price!==null?Number(price.toFixed(10)):price;
  return {price:display(current),original:display(original),draft:reference?.draft,source,skip,fillable};
 });
}

export function rfqVendorByMaterial(input:RfqInput){
 return new Map(Array.from(appliedRfqQuotes(input),([id,q])=>[id,rfqVendorLabel(q.sheet)]));
}

export function rfqToolByMaterial(input:RfqInput){
 return new Map(Array.from(appliedRfqQuotes(input),([id,q])=>[id,q.item.tool]));
}

type ToolOffer={
 id?:string;version?:number;toolPrice?:number;currency?:string;exchangeRateCnyPerUnit?:number;
 taxBasis?:'inclusive'|'exclusive';taxRate?:number|null;name:string;materialCode?:string;supplier?:string;
};
export function rfqCatalogTools(input:Pick<IeSourceInput,'materialEdits'|'bom'>,offers:ToolOffer[]){
 const prices=new Map(offers.map(o=>[o.id,o])),seen=new Set<string>();
 const skipped=new Set(input.bom?.mode==='library'?input.bom.rows.filter(r=>r.pick==='skip').map(r=>r.id):[]);
 const items:{name:string;amount:number}[]=[];
 let pending=0;
 for(const {id,offer} of input.materialEdits){
  if(!offer||seen.has(offer.id)||skipped.has(id)||input.bom?.mode==='pair')continue;
  seen.add(offer.id);
  const price=prices.get(offer.id);
  if(!price||price.version!==offer.version){pending++;continue;}
  if(!price.toolPrice)continue;
  const amount=convertedPrice({...price,basePrice:price.toolPrice,taxRate:price.taxRate??undefined},1);
  if(typeof amount==='string'){pending++;continue;}
  items.push({name:[price.materialCode,price.name,price.supplier].filter(Boolean).join(' · '),amount:ieCostRoundCents(amount)});
 }
 return {items,pending,total:items.length?ieCostSum(items.map(row=>row.amount)):null};
}

export function rfqPurchase(source:IeQuoteSource,input:IeSourceInput,count:number|null,excluded?:readonly string[]){
 const selected=new Map(input.rfq?.purchase?.map(row=>[row.id,row.vendorKey]));
 return rfqComparison(rfqMaterials(source,input,excluded),input.rfq?.sheets??[],input.rfq?.netPrecision===10).map(({row,quotes,low})=>{
  const vendorKey=selected.get(row.id);
  const chosen=vendorKey?quotes.find(q=>rfqVendorKey(q.sheet)===vendorKey):low;
  const stale=!!vendorKey&&!chosen,usage=row.usage;
  const required=usage&&count?ieCostMultiply([usage,count],8):null;
  const amount=chosen&&usage?rfqLineAmount(chosen.net,usage):null;
  const total=chosen&&usage&&count?rfqLineAmount(chosen.net,usage,count):null;
  const status=stale?'原选供应商已无有效价格，请重选':!chosen?'待回价':vendorKey?'指定供应商':quotes.length===1?'仅一家报价':'最低未税价';
  return {row,quotes,low,vendorKey,chosen,stale,required,amount,total,status};
 });
}

export function normalizeRfq(source:IeQuoteSource,input:IeSourceInput,excluded?:readonly string[]){
 const rfq=input.rfq;
 if(!rfq)return new Map<string,Quote>();
 const materials=rfqMaterials(source,input,excluded),byId=new Map(materials.map(m=>[m.id,m]));
 const choices=new Set<string>();
 for(const choice of rfq.purchase??[]){
  if(!byId.has(choice.id)||choices.has(choice.id))throw Error('采购选择应唯一对应当前外购材料。');
  choices.add(choice.id);
 }
 const vendors=new Set<string>(),names=new Set<string>(),ids=new Set<string>();
 for(const sheet of rfq.sheets){
  const key=rfqVendorKey(sheet),name=rfqKey(sheet.vendor);
  if(vendors.has(key)||names.has(name))throw Error('同一供应商只保留一张回价表，请核对编号和名称。');
  vendors.add(key);names.add(name);
  if(!!sheet.sha256!==!!sheet.filename||!!sheet.sha256!==!!sheet.sheet)throw Error('回价原件信息不完整。');
  const seen=new Set<string>(),rows=new Set<number>();
  let priced=false;
  for(const item of sheet.items){
   const material=byId.get(item.id);
   if(!material||item.unit!==material.unit)throw Error('回价配件或单位与当前材料不一致，请移除相应回价后重新核对。');
   if(seen.has(item.id)||rows.has(item.row))throw Error('同一回价表内配件或行号重复。');
   seen.add(item.id);rows.add(item.row);ids.add(item.id);
   if(item.price===null)continue;
   priced=true;
  }
  if(!priced)throw Error('至少需要一个有效单价，空白不作为零价。');
 }
 if(ids.size)rfqSelection(materials,[...ids]);
 return selectedQuotes(input,'verify');
}

// 一次确认只新增、替换或移除一份表。保留原件的记录不得借普通保存修改文件内容。
export function verifyRfqChange(previous:IeSourceRfq|undefined,next:IeSourceRfq|undefined,uploadSha?:string,
 checkVendor?:(sheet:RfqSheet)=>void):void{
 const prior=new Map(previous?.purchase?.map(row=>[row.id,row.vendorKey]));
 const index=indexedQuotes(next?.sheets??[]);
 for(const {id,vendorKey} of next?.purchase??[]){
  if(prior.get(id)===vendorKey)continue;
  const choice=index.get(id)?.find(q=>rfqVendorKey(q.sheet)===vendorKey);
  if(!choice)throw Error('请选择当前有有效回价的采购供应商。');
  checkVendor?.(choice.sheet);
 }
 const before=new Map((previous?.sheets??[]).map(s=>[rfqVendorKey(s),s]));
 let changes=0,uploads=0;
 for(const sheet of next?.sheets??[]){
  const key=rfqVendorKey(sheet),old=before.get(key);
  before.delete(key);
  if(JSON.stringify(sheet)===JSON.stringify(old)){
   if(uploadSha&&sheet.sha256===uploadSha&&sheet===next?.sheets.at(-1))uploads++;
   continue;
  }
  changes++;
  checkVendor?.(sheet);
  if(sheet.sha256){
   if(sheet.sha256!==uploadSha||sheet!==next?.sheets.at(-1))throw Error('回价原件或内容已变化，请重新上传并确认。');
   uploads++;
  }
 }
 if(changes+before.size>1||uploads!==(uploadSha?1:0))throw Error('请一次确认一家供应商的回价，核对上传的文件。');
}

export function applyRfqSheet(source:IeQuoteSource,input:IeSourceInput,sheet:RfqSheet,remove=false):IeSourceInput{
 const old=input.rfq?.sheets??[],key=rfqVendorKey(sheet);
 const previous=old.find(s=>rfqVendorKey(s)===key),sheets=old.filter(s=>rfqVendorKey(s)!==key);
 if(remove&&!previous)throw Error('该供应商回价已变化，请重新读取。');
 if(!remove)sheets.push(sheetSchema.parse(sheet));
 const touched=new Set([...(previous?.items??[]),...sheet.items].map(i=>i.id));
 const edits=new Map(input.materialEdits.map(edit=>[edit.id,edit]));
 const pair=input.bom?.mode==='pair'&&!remove;
 const confirmed=new Set(pair?sheet.items.filter(item=>item.price!==null).map(item=>item.id):[]);
 const protectedIds=protectedPicks(input);
 const precise=input.rfq?.netPrecision===10||!old.length||pair;
 const applied=autoPrices(input),index=indexedQuotes(sheets,precise);
 for(const id of touched){
  const edit=edits.get(id);
  if(!applied.has(id)&&(edit?.basePrice!==undefined||edit?.offer))continue;
  const {best}=extremes(index.get(id)??[]);
  if(best&&!protectedIds.has(id)){
   const usePair=confirmed.has(id)||applied.get(id)?.pair;
   applied.set(id,{id,price:best.draft,...(usePair?{pair:true}:{})});
   edits.set(id,{...edit,id,basePrice:best.draft});
  }else if(applied.delete(id)&&edit){
   const {basePrice,offer,...rest}=edit;
   if(rest.usage!==undefined||rest.coefficient!==undefined)edits.set(id,rest);
   else edits.delete(id);
  }
 }
 const rfq=ieSourceRfqSchema.parse({...input.rfq,...(precise?{netPrecision:10}:{}),sheets,applied:[...applied.values()]});
 const next={...input,rfq,materialEdits:[...edits.values()]};
 normalizeRfq(source,next);
 return next;
}
