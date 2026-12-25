import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {all,clean,type CustomerAccount,type Entity,type Member,type State} from './domain';
import {canFillIeQuote,canReadIeQuote} from './ie-quote-access';
import type {IeQuoteSource,IeSourceCandidate,IeSourceDetail,IeSourceSummary} from './ie-quote-source';
import {ieSourceSchema,initialSourceReview,normalizeSourceTrial} from './ie-quote-source-trial';
import {verifySourcePrices} from './ie-supplier-price-api';
import {draftInfo,readSourceDraft,saveSourceDraft,sourceDraftContext,sourceDraftSave,sourceDrafts} from './ie-quote-source-draft';
import {AppError,database,json,snapshot} from './store';

const text=(value:unknown)=>typeof value==='string'?clean(value):'';
const key=(value:unknown)=>text(value).toUpperCase();
const unknownValue=/^(?:[-—–/?？.]+|(?:色号|颜色)?(?:未知|不详|暂无|待定|待确认|待核对|未填(?:写)?|未指定|未提供|无|空白)(?:色号|颜色)?|N\/?A|NONE|NULL|TBD|UNKNOWN)$/i;
const known=(value:string)=>!!value&&!unknownValue.test(value);

export function visibleCustomers(req:Request,s:State,m:Member){
 if(!canFillIeQuote(s,m))throw new AppError('当前账号无权核对报价来源。',403);
 const teamId=requireBusinessTeamScope(req,s,m);
 const active=(all(s,'customer_account') as CustomerAccount[]).filter(row=>row.active===true&&key(row.customerCode));
 // 先核对整个有效主档里的代码唯一性，切换工作组不能使重码变成单一匹配。
 const counts=new Map<string,number>();
 for(const account of active){
  const code=key(account.customerCode);
  counts.set(code,(counts.get(code)??0)+1);
 }
 const byCode=new Map<string,CustomerAccount>();
 for(const account of filterBusinessTeamRows(s,active,teamId)){
  if(!text(account.customer)||counts.get(key(account.customerCode))!==1)continue;
  if(canReadIeQuote(s,m,{customerAccountId:account.id}))byCode.set(key(account.customerCode),account);
 }
 return {byCode,teamId};
}

export function readableSource(row:Entity|undefined,customers:ReturnType<typeof visibleCustomers>){
 if(!row)return null;
 const customer=customers.byCode.get(key(row.customerCode));
 if(!customer||key(row.customerName)!==key(customer.customer))return null;
 const parsed=ieSourceSchema.safeParse(row);
 if(!parsed.success)return null;
 const source:IeQuoteSource=parsed.data;
 // 未绑定来源只按唯一有效编码和全名解析；已绑定的 ID 不允许隐式改绑。
 if(source.id!==row.id||source.customerAccountId&&source.customerAccountId!==customer.id)return null;
 return {...source,customerAccountId:customer.id};
}

async function requireSource(customers:ReturnType<typeof visibleCustomers>,id:unknown){
 if(typeof id!=='string'||!id.trim()||id.length>120)throw new AppError('请提供有效的来源编号。');
 // 明细读取与改价只查一个主键，外层 readAtWorkspaceRevision 保证与客户权限处于同一版本。
 const row=await database().prepare("SELECT data FROM records WHERE id=? AND kind='ie_quote_source'").bind(id).first<{data:string}>();
 const source=row&&readableSource(JSON.parse(row.data),customers);
 if(!source||source.id!==id)throw new AppError('来源不存在或当前无权查看。',403);
 return source;
}

function colorMatch(left:string,right:string):IeSourceCandidate['colorMatch']{
 if(!known(left)||!known(right))return 'different';
 const parts=(color:string)=>color.split(/[、，,;/；+&|]/).map(key);
 const first=parts(left),second=parts(right);
 if(left===right&&first.every(known))return 'exact';
 const compact=(code:string)=>code.replace(/[\s._-]+/g,'').replace(/^C(?=\d)/,'');
 const candidates=new Set(first.filter(known).map(compact).filter(Boolean));
 return second.some(code=>known(code)&&candidates.has(compact(code)))?'possible':'different';
}

type CandidateLine=Omit<IeSourceCandidate,'colorMatch'>;
const styleKey=(customerId:string,model:string)=>JSON.stringify([customerId,key(model)]);
const quantity=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?value:null;
function candidateLines(s:State,sources:IeQuoteSource[]){
 const byStyle=new Map<string,CandidateLine[]>();
 for(const source of sources){
  if(known(key(source.model)))byStyle.set(styleKey(source.customerAccountId,source.model),[]);
 }
 if(!byStyle.size)return byStyle;
 const customerIds=new Set(sources.map(source=>source.customerAccountId));
 for(const quote of all(s,'ie_quote')){
  if(!customerIds.has(quote.customerAccountId)||!Array.isArray(quote.lines)||!text(quote.id)||
     !Number.isSafeInteger(quote.version)||quote.version<1)continue;
  for(const line of quote.lines){
   if(!text(line?.id))continue;
   const model=text(line.model),matches=byStyle.get(styleKey(quote.customerAccountId,model));
   if(!matches)continue;
   const quantityMin=quantity(line.quantityMin),quantityMax=quantity(line.quantityMax);
   matches.push({
    id:quote.id,lineId:line.id,version:quote.version,quoteNo:text(quote.quoteNo),model,color:text(line.color),
    drawingNo:text(line.drawingNo),drawingVersion:text(line.drawingRevision),quantityMin,quantityMax,
    quantity:quantityMin===quantityMax?quantityMin:null
   });
  }
 }
 return byStyle;
}

function response(data:unknown){
 const result=json(data);
 result.headers.set('Vary',businessTeamHeader);
 result.headers.set('Cache-Control','no-store');
 return result;
}

async function sourceDetail(s:State,m:Member,customers:ReturnType<typeof visibleCustomers>,source:IeQuoteSource,
 save?:Parameters<typeof saveSourceDraft>[4]){
 const context=await sourceDraftContext(s,m,customers.teamId,source);
 const draft=save?await saveSourceDraft(s,m,source,context,save):context.current;
 const lines=candidateLines(s,[source]).get(styleKey(source.customerAccountId,source.model))??[];
 const candidates=lines.map(line=>({...line,colorMatch:colorMatch(text(source.color),line.color)}));
 const {derived,...initial}=initialSourceReview(source);
 const review=draft?await readSourceDraft(draft):initial;
 return response({source,candidates,initial,...review,derived,draft:draftInfo(draft),basisKey:context.basisKey} satisfies IeSourceDetail);
}

export async function saveIeQuoteSource(req:Request,s:State,m:Member){
 const customers=visibleCustomers(req,s,m);
 const parsed=sourceDraftSave.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)throw new AppError('请重新读取来源并核对草稿版本和保存参数。');
 const source=await requireSource(customers,parsed.data.input.id);
 return sourceDetail(s,m,customers,source,parsed.data);
}

export async function ieQuoteSources(req:Request,s:State,m:Member){
 const customers=visibleCustomers(req,s,m),params=new URL(req.url).searchParams;
 if(params.getAll('id').length>1)throw new AppError('每次只能查看一条来源。');
 if(params.has('id')){
  const source=await requireSource(customers,params.get('id'));
  return sourceDetail(s,m,customers,source);
 }
 const sources:IeQuoteSource[]=[];
 for(const row of all(s,'ie_quote_source')){
  const source=readableSource(row,customers);
  if(source)sources.push(source);
 }
 const candidates=candidateLines(s,sources),findDraft=sourceDrafts(s);
 const items=sources.map((source):IeSourceSummary=>{
  const {id,version,customerAccountId,customerCode,customerName,model,color,drawingNo,drawingVersion,quantity,basisOnly}=source;
  const draft=findDraft(source);
  return {id,version,customerAccountId,customerCode,customerName,model,color,drawingNo,drawingVersion,quantity,basisOnly,
   draftVersion:draft?.version??null,pendingUnits:draft?.pendingUnits??source.materials.filter(row=>row.unitStatus!=='confirmed').length,
   candidateCount:candidates.get(styleKey(customerAccountId,model))?.length??0,
   filenameMismatch:!!source.sourceFilename&&source.filename!==source.sourceFilename};
 });
 return response({items});
}

export async function previewIeQuoteSource(req:Request,s:State,m:Member,input:unknown){
 const customers=visibleCustomers(req,s,m);
 const source=await requireSource(customers,input&&typeof input==='object'&&'id' in input?input.id:undefined);
 const review=normalizeSourceTrial(source,input);
 if(review.input.materialEdits.some(edit=>edit.offer)){
  const prices=await snapshot(['ie_quote_source_draft','ie_quote_catalog','ie_quote_catalog_revision']);
  const draft=sourceDrafts(prices)(source);
  verifySourcePrices(prices,source,review.input,draft?(await readSourceDraft(draft)).input:undefined);
 }
 return response(review.trial);
}
