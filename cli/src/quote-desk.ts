import {createHash} from 'node:crypto';
import {ApiClient} from './client.js';
import {CliError} from './errors.js';
import type {StateStore} from './state.js';
import {collection,failResponse,fields,identifier,newXlsxPath,object,page,pagination,pick,writeNewXlsx,type Row} from './business.js';

type ScopeOptions={team?:string};
type ListOptions=ScopeOptions&{search?:string;limit?:string;offset?:string};
type DeskRoute='/api/workspace/ie-quote-sources'|'/api/workspace/ie-desk-flow'|'/api/workspace/ie-quote-legacy-download';
const sourceFields=fields('id version customerAccountId customerCode customerName model color drawingNo drawingVersion quantity basisOnly');
const listFields=[...sourceFields,...fields('description rfq draftVersion profileVersion pendingUnits candidateCount filenameMismatch')];
const amountFields=fields('material loss plating cost cny usd');
const materialFields=fields('id materialCode name specification usage unit unitStatus candidateUnit alternateUnit basePrice coefficient lossPercent note abbr priceBasis pick');
const saleFields=fields('targetCny targetUsd unitCny unitUsd grossProfit grossMarginPercent targetMarginPercent targetMarkupPercent productCny productUsd toolingCny toolingUsd toolingShareCny toolTotalCny totalCny totalUsd');
const hash=/^[a-f0-9]{64}$/;
const validVersion=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const sourceId=(raw:string)=>{
 const id=identifier(raw,'报价来源',true)!;
 if(id.length>120)throw new CliError('INVALID_ARGUMENT','报价来源编号最多 120 个字符。',2);
 return id;
};

// 使用当前草稿的 BOM 与逐行调整值，计价金额只读服务器试算结果。
function materialRows(source:Row,input:Row,trial:Row){
 const rows=input.bom===undefined?collection(source,'materials'):collection(input.bom,'rows');
 if(!Array.isArray(trial.materialAmounts)||trial.materialAmounts.length!==rows.length)return failResponse();
 const edits=new Map(collection(input,'materialEdits').map(row=>[row.id,row]));
 const units=new Map(collection(input,'units').map(row=>[row.id,row.unit]));
 return rows.map((row,i)=>({
  ...pick(row,materialFields),...pick(edits.get(row.id)??{},fields('usage basePrice coefficient')),
  ...(units.has(row.id)?{unit:units.get(row.id),unitStatus:'confirmed'}:{}),
  amount:trial.materialAmounts[i],amountWithLoss:trial.materialWithLoss?.[i]
 }));
}

export class QuoteDeskService {
 constructor(private store:StateStore,private transport:typeof fetch=fetch){}

 private async client(options:ScopeOptions){
  const team=identifier(options.team,'业务组');
  const config=await this.store.config(),session=await this.store.session(config);
  if(!session)throw new CliError('AUTH_REQUIRED','请先运行 doon login。',4);
  const api=new ApiClient(config,this.transport,30000);
  const read=async(route:DeskRoute,query?:Record<string,string>)=>{
   try{return (await api.request(route,session,undefined,{team,query})).data;}
   catch(error){
    if(error instanceof CliError&&error.code==='AUTH_REQUIRED')await this.store.clearSession();
    throw error;
   }
  };
  return {read,scope:{teamId:team??null,authorization:'current-server-permissions'}};
 }

 async list(options:ListOptions={}){
  const window=pagination(options),search=options.search?.trim()??'';
  if(search.length>200||/[\u0000-\u001f\u007f]/.test(search))throw new CliError('INVALID_ARGUMENT','搜索条件最多 200 个字符，不可含控制字符。',2);
  const {read,scope}=await this.client(options);
  const items=collection(await read('/api/workspace/ie-quote-sources'),'items');
  const keys=fields('id customerCode customerName model color drawingNo rfq description');
  const rows=items.filter(row=>!search||keys.some(k=>typeof row[k]==='string'&&row[k].toLowerCase().includes(search.toLowerCase())));
  return {scope:{...scope,search:search||null,pagination:'client'},page:page(rows.map(row=>pick(row,listFields)),window)};
 }

 private async current(rawId:string,options:ScopeOptions){
  const id=sourceId(rawId);
  const {read,scope}=await this.client(options);
  const detail=object(await read('/api/workspace/ie-quote-sources',{id}));
  const source=object(detail.source),input=object(detail.input),trial=object(detail.trial);
  if(source.id!==id||source.kind!=='ie_quote_source'||!validVersion(source.version)||
     !source.customerAccountId||input.id!==id||input.version!==source.version||
     !hash.test(detail.basisKey)||detail.draft!==null&&!validVersion(detail.draft?.version))return failResponse();
  const record={...pick(source,sourceFields),draftVersion:detail.draft?.version??null};
  return {id,read,scope:{...scope,customerId:source.customerAccountId},record,source,input,trial,detail};
 }

 async show(id:string,options:ScopeOptions={}){
  const {scope,record,source,input,trial,detail}=await this.current(id,options);
  return {
   scope,record,
   profile:pick(detail.profile,fields('version rfq title maker description design')),
   draft:detail.draft&&pick(detail.draft,fields('version updatedAt updatedBy')),
   origin:{...pick(source,fields('filename sheet sheetIndex sourceUpdatedDate unpricedCount')),
    original:pick(source.original,amountFields),canDownload:detail.legacyWorkbook?.canDownload===true},
   pricing:{...pick(input,fields('quantity includeRack fx marginPercent pricingBasis markupPercent discountPercent toolingCny toolMode')),
    fees:pick(input.fees,fields('labor outsourcing fixed rack lossPercent plating'))},
   materials:materialRows(source,input,trial),
   trial:{...pick(trial,fields('pendingUnits issues materialTotal materialWithLossTotal')),
    amounts:pick(trial.amounts,amountFields),sale:pick(trial.sale,saleFields)},
   ...pick(detail,fields('derived needsReview'))
  };
 }

 async review(rawId:string,options:ScopeOptions={}){
  const {id,read,scope,record,detail,trial}=await this.current(rawId,options);
  const draftVersion=record.draftVersion??0;
  const flow=object(await read('/api/workspace/ie-desk-flow',{id,draft:String(draftVersion)}));
  if(flow.id!==id||flow.basisKey!==detail.basisKey||flow.draftVersion!==draftVersion)
   throw new CliError('CONFLICT','报价款色、核价依据或草稿版本已变化，请重新读取。',2);
  if(!Array.isArray(flow.history)||!Array.isArray(flow.issues)||!Array.isArray(flow.allowed)||
     !Number.isSafeInteger(flow.version)||flow.version<0||typeof flow.stage!=='string')return failResponse();
  return {scope,record,amounts:pick(trial.amounts,amountFields),
   review:{...pick(flow,fields('version stage allowed issues currency')),
    history:flow.history.map((row:Row)=>pick(row,fields('stage author time note')))}};
 }

 async download(rawId:string,options:ScopeOptions&{output:string}){
  const filename=await newXlsxPath(options.output);
  const {id,read,scope,source,detail}=await this.current(rawId,options);
  if(detail.legacyWorkbook?.canDownload!==true)throw new CliError('NOT_IN_SCOPE','该报价无旧表原件或当前账号无权下载。',7);
  if(!hash.test(source.sha256)||id!=='ie_source_'+source.sha256+'_'+source.sheetIndex)return failResponse();
  const bytes=await read('/api/workspace/ie-quote-legacy-download',{id,legacy:'1'});
  if(!Buffer.isBuffer(bytes)||createHash('sha256').update(bytes).digest('hex')!==source.sha256)
   throw new CliError('INVALID_RESPONSE','报价原件与来源摘要不一致，未写入文件。',5);
  return {scope,id,file:await writeNewXlsx(filename,bytes)};
 }
}
