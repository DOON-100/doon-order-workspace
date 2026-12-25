import {IE_QUOTE_STATUS_LABELS} from '../app/ie-quote-confirmation';
import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {canReadCustomerQuoteHistory} from './customer-quote-access';
import {all,indexReadState,type Entity,type Member,type State} from './domain';
import {canFillIeQuote,canReadIeQuote,canUseIeQuotes} from './ie-quote-access';
import {ieAdjustmentTargets} from './ie-quote-calculation';
import type {IeQuoteLibraryDetail,IeQuoteLibraryRow} from './ie-quote-library';
import type {IeQuoteSource,IeSourceInput,IeSourceTrial} from './ie-quote-source';
import {readableSource,visibleCustomers} from './ie-quote-source-api';
import type {IeQuote,IeQuoteCosts,IeQuoteLine,IeQuoteRevision} from './ie-quotes';
import {AppError,database,json} from './store';

export function ieQuoteLibraryKinds(req:Request,directory:readonly string[]){
 if(new URL(req.url).searchParams.size)return directory;
 return [...new Set([...directory,'customer_quote_access','ie_quote','ie_quote_revision','ie_quote_source','ie_quote_source_draft','ie_quote_source_revision'])];
}
type Target=Pick<IeQuoteLibraryRow,'kind'|'id'|'version'|'lineId'>;
type SourceRevision=Entity&{
 draftId:string;version:number;formula:string;source:IeQuoteSource;input:IeSourceInput;trial:IeSourceTrial;
 updatedAt:string;updatedBy:string;
};
type LineCost=IeQuoteCosts['lines'][number];
type Details=Omit<IeQuoteLibraryDetail,'row'>;
type Append=(row:IeQuoteLibraryRow,detail:()=>Details)=>void;
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const validVersion=(v:number)=>Number.isSafeInteger(v)&&v>0;
const fields=(facts:[string,unknown][])=>facts.map(([label,v])=>({label,value:typeof v==='string'?v:num(v)}));

function selection(req:Request):Target|null{
 const params=new URL(req.url).searchParams;
 if(!params.size)return null;
 const kind=params.get('kind'),id=str(params.get('id')),lineId=str(params.get('lineId')),raw=params.get('version')??'';
 const version=Number(raw);
 if([...params.keys()].some(k=>!['kind','id','version','lineId'].includes(k)||params.getAll(k).length!==1)||
    (kind!=='source'&&kind!=='draft'&&kind!=='engineering')||!id||id.length>120||
    !validVersion(version)||String(version)!==raw||lineId.length>120||(kind==='engineering')!==!!lineId)
  throw new AppError('请指定报价类型、单据、版本和对应款色行。');
 return {kind,id,version,lineId};
}

// 切换历史版本时只取目标快照及校验当前客户归属需要的记录，沿用清单的授权和字段筛选。
async function withSelectedVersion(s:State,target:Target){
 const db=database(),{kind,id,version}=target;
 const query=kind==='engineering'?db.prepare(`
  SELECT data FROM records WHERE kind='ie_quote' AND id=?
  UNION ALL SELECT data FROM records WHERE kind='ie_quote_revision'
   AND json_extract(data,'$.quoteId')=? AND json_extract(data,'$.version')=?
 `).bind(id,id,version):kind==='draft'?db.prepare(`
  SELECT data FROM records WHERE kind='ie_quote_source_draft' AND id=?
  UNION ALL SELECT data FROM records WHERE kind='ie_quote_source' AND id=(
   SELECT json_extract(data,'$.sourceId') FROM records WHERE kind='ie_quote_source_draft' AND id=?)
  UNION ALL SELECT data FROM records WHERE kind='ie_quote_source_revision'
   AND json_extract(data,'$.draftId')=? AND json_extract(data,'$.version')=?
 `).bind(id,id,id,version):db.prepare("SELECT data FROM records WHERE kind='ie_quote_source' AND id=?").bind(id);
 const rows=await query.all<{data:string}>();
 return indexReadState({...s,records:s.records.concat(rows.results.map(row=>JSON.parse(row.data)))});
}

function sourceRecord(source:IeQuoteSource,saved?:SourceRevision):IeQuoteLibraryRow{
 const amounts=saved?saved.trial.amounts:source.original;
 const {customerName,customerCode,model,color,drawingNo}=source;
 return {
  kind:saved?'draft':'source',id:saved?saved.draftId:source.id,version:saved?saved.version:source.version,lineId:'',
  number:source.filename+' · '+source.sheet,status:saved?'核价草稿':source.basisOnly?'仅供参考':'来源原价',
  customerName,customerCode,model,color,drawingNo,quantity:num(saved?saved.input.quantity:source.quantity),
  cost:num(amounts?.cost),cny:num(amounts?.cny),usd:num(amounts?.usd),date:str(saved?saved.updatedAt:source.sourceUpdatedDate),updatedBy:str(saved?.updatedBy)
 };
}

function sourceDetail(source:IeQuoteSource,saved?:SourceRevision):Details{
 const {historyPrice,tooling}=source;
 const input=saved?.input,trial=saved?.trial,sale=trial?.sale;
 const edits=new Map((input?.materialEdits??[]).map(edit=>[edit.id,edit]));
 const units=new Map((input?.units??[]).map(edit=>[edit.id,edit.unit]));
 const fees=input?.fees;
 const amounts=saved?trial?.amounts:source.original;
 const materials=source.materials.map((item,i)=>{
  const edit=edits.get(item.id);
  const {usage,basePrice,coefficient}={...item,...edit};
  return {name:item.name,specification:item.specification,unit:str(units.get(item.id)??item.unit),
   materialCode:str(edit?.offer?.code??item.materialCode),priceSource:edit?.offer?.priceSource??(edit?.basePrice!==undefined?'人工调整':''),
   usage:num(usage),basePrice:num(basePrice),coefficient:num(coefficient),amount:num(trial?.materialAmounts?.[i])};
 });
 const facts=fields([
  ['来源更新日期',source.sourceUpdatedDate],['来源版本',source.version],['图纸版次',source.drawingVersion],['计价数量',source.basisOnly?'基准量':'订单数量'],
  ['来源数量',source.quantity],['原工程成本',source.original.cost],['原人民币报价',source.original.cny],['原美元报价',source.original.usd],
  ['历史业务单价',historyPrice?.unitPrice],['历史业务币种',historyPrice?.currency],
  ['材料净额',amounts?.material],['材料损耗',amounts?.loss],['材料损耗率（%）',saved?fees?.lossPercent:source.lossPercent],
  ['电镀费',amounts?.plating],['人工费',saved?fees?.labor:source.labor],['一般外发',saved?fees?.outsourcing:source.outsourcing],
  ['固定费用',saved?fees?.fixed:source.fixed],['挂具单价',saved?fees?.rack:source.rack],
  ['汇率',saved?input?.fx:source.fx],['目标毛利率（%）',saved?sale?.targetMarginPercent:source.marginPercent],
  ['单列模具费（元）',saved?sale?.toolingCny:tooling?.mode==='separate'?tooling.amountCny:null],
  ['未定价参考行',source.unpricedCount]
 ]);
 if(saved)facts.push(...fields([
  ['核价规则',saved.formula],['待核单位行',trial?.pendingUnits],['成本加价率（%）',sale?.targetMarkupPercent],
  ['折扣优惠（%）',input?.discountPercent],['手填单价',input?.priceOverride?.unitPrice],['手填币种',input?.priceOverride?.currency],
  ['建议单价（元）',sale?.targetCny],['折前单价（元）',sale?.unitCny],['折前单价（美元）',sale?.unitUsd],
  ['每副毛利（元）',sale?.grossProfit],['实际毛利率（%）',sale?.grossMarginPercent],
  ['产品小计（元）',sale?.productCny],['产品小计（美元）',sale?.productUsd],['单列模具费（美元）',sale?.toolingUsd],
  ['总额（元）',sale?.totalCny],['总额（美元）',sale?.totalUsd]
 ]));
 facts.push(...fields([['原件文件名',source.filename],['内嵌文件名',source.sourceFilename],['工作表',source.sheet],['页签序号',source.sheetIndex],['原件摘要',source.sha256]]));
 return {fields:facts,materials};
}

function sourceRows(req:Request,s:State,m:Member,target:Target|null,append:Append){
 const customers=visibleCustomers(req,s,m);
 const current=new Map<string,IeQuoteSource>();
 for(const record of all(s,'ie_quote_source')){
  if(target?.kind==='source'&&record.id!==target.id)continue;
  const source=readableSource(record,customers);
  if(!source)continue;
  current.set(source.id,source);
  if(!target||target.kind==='source')append(sourceRecord(source),()=>sourceDetail(source));
 }
 if(target?.kind==='source')return;
 const drafts=new Map(all(s,'ie_quote_source_draft').map(draft=>[draft.id,draft]));
 for(const saved of all(s,'ie_quote_source_revision') as SourceRevision[]){
  if(target&&(target.id!==saved.draftId||target.version!==saved.version))continue;
  const draft=drafts.get(saved.draftId);
  if(!draft||!validVersion(saved.version)||!validVersion(draft.version)||saved.version>draft.version||
     saved.version===draft.version&&draft.revisionId!==saved.id||!saved.trial||!saved.input)continue;
  // 旧来源仍可查询，但当前来源、草稿索引和当时的快照必须关联同一客户。
  const live=current.get(draft.sourceId),snapshot=saved.source;
  if(!live||snapshot?.customerAccountId!==live.customerAccountId||draft.customerAccountId!==live.customerAccountId||
     snapshot.id!==live.id||snapshot.version!==draft.sourceVersion||snapshot.version>live.version||
     saved.input.id!==snapshot.id||saved.input.version!==snapshot.version)continue;
  const source=readableSource(snapshot,customers);
  if(!source)continue;
  append(sourceRecord(source,saved),()=>sourceDetail(source,saved));
 }
}

function quantity(line:IeQuoteLine){
 const min=num(line.quantityMin),max=num(line.quantityMax);
 if(min===max)return min;
 if(min===null)return '≤ '+max;
 if(max===null)return '≥ '+min;
 return min+' – '+max;
}

function engineeringDetail(quote:IeQuote,line:IeQuoteLine,cost:LineCost|undefined):Details{
 const basis=quote.sourceFormula;
 const facts=fields([
  ['修订序号',quote.revision],['报价日期',quote.quoteDate],['有效期至',quote.validUntil],['批次编号',quote.batchId],
  ['更新日期',quote.updatedAt],['客款',line.customerModel],['图纸版次',line.drawingRevision],
  ['数量下限',line.quantityMin],['数量上限',line.quantityMax],['结构分析',line.structureNotes],['报价范围',line.scopeNotes],
  ['公式版本',quote.costs?.formulaVersion],['来源文件',basis?.sourceFilename],['原件摘要',basis?.sourceSha256],
  ['汇率',quote.exchangeRateCnyPerUsd],['汇率日期',quote.exchangeRateDate],['汇率依据',quote.exchangeRateSource],
  ['材料净额',cost?.material],['材料损耗',cost?.materialLoss],['直接人工',cost?.process],['电镀费',cost?.plating],
  ['一般外发',cost?.outsourcing],['间接费用',cost?.indirect],['美元成本',cost?.productionCostUsd],
  ['整单一次性费用（元）',quote.costs?.toolingChargeCny],['报价备注',quote.notes]
 ]);
 const cells=new Map((Array.isArray(quote.costs?.adjustmentCells)?quote.costs.adjustmentCells:[])
  .filter(cell=>cell?.target).map(cell=>[cell.target,cell]));
 const materials=(Array.isArray(line.materials)?line.materials:[]).map((item,index)=>{
  const cell=cells.get(ieAdjustmentTargets.material(line.id,str(item?.id)||String(index)));
  return {name:str(item?.name),specification:str(item?.specification),unit:str(item?.unit),
   materialCode:str(item?.materialCode),priceSource:str(item?.priceSource),
   usage:num(item?.usage),basePrice:num(item?.basePrice),coefficient:num(item?.coefficient),amount:num(cell?.effectiveValue)};
 });
 return {fields:facts,materials};
}

function engineeringRows(s:State,m:Member,teamId:string,target:Target|null,append:Append){
 const current=new Map<string,IeQuote>();
 function add(quote:IeQuote){
  if(!Array.isArray(quote.lines)||target&&quote.version!==target.version)return;
  const costs=new Map((Array.isArray(quote.costs?.lines)?quote.costs.lines:[]).filter(cost=>cost?.lineId).map(cost=>[cost.lineId,cost]));
  for(const line of quote.lines){
   const lineId=str(line?.id);
   if(!lineId||target&&target.lineId!==lineId)continue;
   const cost=costs.get(lineId);
   append({
    kind:'engineering',id:quote.id,version:quote.version,lineId,number:str(quote.quoteNo)||str(line.model)||'未编号',
    status:Object.hasOwn(IE_QUOTE_STATUS_LABELS,quote.status)?IE_QUOTE_STATUS_LABELS[quote.status]:'状态待核',
    date:str(quote.quoteDate)||str(quote.updatedAt),customerCode:str(quote.customerCode),customerName:str(quote.customerName),
    model:str(line.model),color:str(line.color),drawingNo:str(line.drawingNo),quantity:quantity(line),updatedBy:str(quote.updatedBy),
    cost:num(cost?.productionCost),cny:num(cost?.factoryPriceCny),usd:num(cost?.factoryPriceUsd)
   },()=>engineeringDetail(quote,line,cost));
  }
 }
 for(const quote of filterBusinessTeamRows(s,all(s,'ie_quote') as IeQuote[],teamId)){
  if(target&&quote.id!==target.id||!validVersion(quote.version)||!canReadIeQuote(s,m,quote))continue;
  current.set(quote.id,quote);
  add(quote);
 }
 // 当前单与修订快照会同时落库。同版本只展示当前单，旧版本不补算缺失金额。
 for(const revision of all(s,'ie_quote_revision') as IeQuoteRevision[]){
  const live=current.get(revision.quoteId),quote=revision.snapshot;
  if(!live||!validVersion(revision.version)||revision.version>=live.version||quote?.id!==live.id||
     quote.version!==revision.version||quote.customerAccountId!==live.customerAccountId||
     !canReadIeQuote(s,m,quote)||!filterBusinessTeamRows(s,[quote],teamId).length)continue;
  add(quote);
 }
}

export async function ieQuoteLibrary(req:Request,s:State,m:Member){
 if(!canUseIeQuotes(s,m))throw new AppError('没有查看报价库的权限。',403);
 const target=selection(req),items:IeQuoteLibraryRow[]=[];
 const teamId=requireBusinessTeamScope(req,s,m);
 if(target){
  if(target.kind!=='engineering'&&!canFillIeQuote(s,m))throw new AppError('报价记录不存在或不在当前授权范围内。',403);
  s=await withSelectedVersion(s,target);
 }
 let detail:IeQuoteLibraryDetail|undefined;
 const append:Append=(row,read)=>{
  if(!target){items.push(row);return;}
  if(row.kind!==target.kind||row.id!==target.id||row.version!==target.version||row.lineId!==target.lineId)return;
  if(detail)throw new AppError('报价版本或款色行重复，请核对来源记录。',409);
  detail={row,...read()};
 };
 if((!target||target.kind!=='engineering')&&canFillIeQuote(s,m))sourceRows(req,s,m,target,append);
 if(!target||target.kind==='engineering')engineeringRows(s,m,teamId,target,append);
 if(target&&!detail)throw new AppError('报价记录不存在或不在当前授权范围内。',403);
 if(!target)items.sort((a,b)=>b.date.localeCompare(a.date)||b.version-a.version||a.number.localeCompare(b.number,'zh-CN'));
 const response=json(detail??{items,canReadArchive:canReadCustomerQuoteHistory(s,m)});
 response.headers.set('Vary',businessTeamHeader);
 response.headers.set('Cache-Control','no-store');
 return response;
}
