import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {all,clean,recordOfKind,type CustomerAccount,type Entity,type Member,type State} from './domain';
import {canConfigureIeQuotes,canFillIeQuote,canReadIeQuote} from './ie-quote-access';
import type {IeQuoteSource,IeSourceCandidate} from './ie-quote-source';
import {ieSourceSchema,initialSourceReview,normalizeSourceTrial} from './ie-quote-source-trial';
import {verifySourcePrices} from './ie-supplier-price-api';
import {draftInfo,readSourceDraft,saveSourceDraft,sourceDraftContext,sourceDraftSave,sourceDrafts,sourceFormula} from './ie-quote-source-draft';
import {AppError,bucket,database,json,snapshot} from './store';
import {sha256Hex} from './sha256';
import {inquiryExcluded,readSourceExtras} from './ie-quote-source-extras';
import {downloadRfq,readDraftBody} from './ie-quote-rfq-evidence';
import {profileInfo,profilesOf,projectSource} from './ie-desk-profile-record';
import type {DeskCustomer,DeskList,DeskSourceDetail} from './ie-desk-management';
import {arrangeColorTabs} from './ie-desk-color-order';
import {visibleProspects} from './ie-desk-customers';
import {deskSource} from './ie-desk-materials';
import {ieCostSum} from './ie-quote-calculation';
import {legacyWorkbookFor,legacyWorkbookResponse} from './ie-legacy-files';

const text=(value:unknown)=>typeof value==='string'?clean(value):'';
const key=(value:unknown)=>text(value).toUpperCase();
const unknownValue=/^(?:[-—–/?？.]+|(?:色号|颜色)?(?:未知|不详|暂无|待定|待确认|待核对|未填(?:写)?|未指定|未提供|无|空白)(?:色号|颜色)?|N\/?A|NONE|NULL|TBD|UNKNOWN)$/i;
const known=(value:string)=>!!value&&!unknownValue.test(value);

export function visibleCustomers(req:Request,s:State,m:Member){
 if(!canFillIeQuote(s,m))throw new AppError('当前账号无权核对报价来源。',403);
 return sourceCustomerDirectory(req,s,m,account=>canReadIeQuote(s,m,{customerAccountId:account.id}),true);
}

export function sourceCustomerDirectory(req:Request,s:State,m:Member,allowed:(a:CustomerAccount)=>boolean,includeProspects:boolean){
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
  if(allowed(account))byCode.set(key(account.customerCode),account);
 }
 const byId=new Map<string,DeskCustomer>();
 for(const {id,customer,customerCode} of byCode.values())byId.set(id,{id,customer,customerCode});
 if(includeProspects)for(const [id,prospect] of visibleProspects(s,m,teamId))byId.set(id,prospect);
 return {byCode,byId,teamId,profiles:profilesOf(s)};
}

export function readableSource(row:Entity|undefined,customers:ReturnType<typeof visibleCustomers>,historical=false){
 if(!row)return null;
 // 临时客户只按已保存的 ID 读取，不参与历史原件的编码匹配。
 const customer=row.customerAccountId?customers.byId.get(row.customerAccountId):customers.byCode.get(key(row.customerCode));
 if(!customer||key(row.customerCode)!==key(customer.customerCode)||key(row.customerName)!==key(customer.customer))return null;
 const parsed=ieSourceSchema.safeParse(row);
 if(!parsed.success)return null;
 const source:IeQuoteSource=parsed.data;
 // 未绑定来源只按唯一有效编码和全名解析；已绑定的 ID 不允许隐式改绑。
 if(source.id!==row.id||source.customerAccountId&&source.customerAccountId!==customer.id)return null;
 const bound={...source,customerAccountId:customer.id};
 return historical?bound:projectSource(bound,customers.profiles.get(bound.id));
}

export async function requireSource(customers:ReturnType<typeof visibleCustomers>,id:unknown){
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
 save?:Parameters<typeof saveSourceDraft>[4],file?:File){
 const context=await sourceDraftContext(s,m,customers.teamId,source);
 const extras=await readSourceExtras(source);
 const excluded=inquiryExcluded(extras);
 const loadTarget=async(id:string)=>{
  const other=await requireSource(customers,id);
  if(profileInfo(s,other,artworkFor(s,other)).rfq!==profileInfo(s,source,artworkFor(s,source)).rfq)
   throw new AppError('询价单号不一致，无法同时更新配色。',409);
  return other;
 };
 const saved=save?await saveSourceDraft(s,m,source,context,save,{file,excluded,teamId:customers.teamId,loadTarget}):undefined;
 const draft=saved?.draft??context.current;
 const lines=candidateLines(s,[source]).get(styleKey(source.customerAccountId,source.model))??[];
 const candidates=lines.map(line=>({...line,colorMatch:colorMatch(text(source.color),line.color)}));
 const {derived,...initial}=initialSourceReview(source);
 const savedReview=draft?await readSourceDraft(draft):initial;
 const needsReview=!!draft&&draft.formula!==sourceFormula;
 const review=needsReview?normalizeSourceTrial(source,savedReview.input,excluded):savedReview;
 // 旧快照仅记录整单损耗，直接展示存档金额，不把新行默认比例套到历史报价。
 if(review.trial.materialWithLoss===undefined){
  const {material,loss}=review.trial.amounts;
  review.trial={...review.trial,materialWithLoss:review.trial.materialAmounts,materialWithLossTotal:material,
   materialTotal:material===null||loss===null?null:ieCostSum([material,loss])};
 }
 return response({source,candidates,initial,...review,derived,processes:extras.processes,processCatalog:extras.processCatalog,
  ...(legacyWorkbookFor(s,source)?{legacyWorkbook:{canDownload:canConfigureIeQuotes(m)}}:{}),
  profile:profileInfo(s,source,artworkFor(s,source)),bomRouting:extras.bom,...(needsReview?{needsReview}:{}),
  inquiryExcluded:excluded,updatedTargets:saved?.updatedTargets.length?saved.updatedTargets:undefined,
  draft:draftInfo(draft),basisKey:context.basisKey} satisfies DeskSourceDetail);
}

export async function saveIeQuoteSource(req:Request,s:State,m:Member){
 const customers=visibleCustomers(req,s,m);
 const {payload,file}=await readDraftBody(req);
 const parsed=sourceDraftSave.safeParse(payload);
 if(!parsed.success)throw new AppError('请重新读取来源并核对草稿版本和保存参数。');
 const source=await requireSource(customers,parsed.data.input.id);
 return sourceDetail(s,m,customers,source,parsed.data,file);
}

// 展示资料独立于计价依据。绑定到已获授权的原件、工作表、客户和来源版本。
export function artworkFor(s:State,source:IeQuoteSource){
 const row=recordOfKind(s,'ie_quote_source_artwork','ie_art_'+source.id);
 if(!row||row.customerAccountId!==source.customerAccountId||row.sourceId!==source.id||
   row.sourceVersion!==source.version||row.sourceSha256!==source.sha256||row.sheetIndex!==source.sheetIndex)return;
 const box=row.box,origin=row.originalSourceId??source.id;
 if(origin!==source.id){
  const linked=recordOfKind(s,'ie_quote_source_artwork','ie_art_'+origin);
  if(!linked||linked.customerAccountId!==source.customerAccountId||linked.sourceId!==origin||
     linked.sha256!==row.sha256||linked.fileKey!==row.fileKey)return;
 }
 const segment=row.importId===undefined?'':typeof row.importId==='string'&&
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.importId)?row.importId+'/':null;
 const artworkBox=segment!==null&&Array.isArray(box)&&box.length===6&&box.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=20000)&&
  box[2]>0&&box[3]>0&&box[4]>0&&box[5]>0&&/^[a-f0-9]{64}$/.test(row.sha256)&&
  row.fileKey==='ie-quote-artwork/'+origin+'/'+segment+row.sha256+'.png'?box as number[]:undefined;
 return {description:text(row.description),rfq:text(row.rfq),artworkBox,fileKey:row.fileKey,sha256:row.sha256};
}

async function sourceArtwork(s:State,source:IeQuoteSource){
 const art=artworkFor(s,source);
 if(!art?.artworkBox)throw new AppError('当前来源没有匹配的彩图。',404);
 const stored=await bucket().get(art.fileKey);
 if(!stored)throw new AppError('彩图原件暂不可用。',404);
 const bytes=await new Response(stored.body).arrayBuffer();
 if(bytes.byteLength>12*1024*1024||bytes.byteLength<8||new DataView(bytes).getUint32(0)!==0x89504e47||
    await sha256Hex(bytes)!==art.sha256)throw new AppError('彩图原件完整性校验失败。',409);
 return new Response(bytes,{headers:{'Content-Type':'image/png','X-Content-Type-Options':'nosniff',
  'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin','Vary':businessTeamHeader}});
}

export async function ieQuoteSources(req:Request,s:State,m:Member,downloadOnly=false){
 const customers=visibleCustomers(req,s,m),params=new URL(req.url).searchParams;
 if(params.getAll('id').length>1)throw new AppError('每次只能查看一条来源。');
 if(downloadOnly||params.has('legacy')){
  if(!canConfigureIeQuotes(m))throw new AppError('仅报价配置管理员可下载整本报价原件。',403);
  if(!params.get('id')||params.getAll('legacy').length!==1||params.get('legacy')!=='1'||params.has('reply')||params.has('artwork'))
   throw new AppError('请指定一份报价来源下载旧表原件。');
  return legacyWorkbookResponse(s,await requireSource(customers,params.get('id')));
 }
 if(params.has('reply')&&(!params.has('id')||params.has('artwork')||params.getAll('reply').length!==1))
  throw new AppError('请指定一份来源的回价原件。');
 if(params.has('id')){
  const source=await requireSource(customers,params.get('id'));
  if(params.has('reply'))return downloadRfq(source,params.get('reply')!);
  if(params.get('artwork')==='1')return sourceArtwork(s,source);
  return sourceDetail(s,m,customers,source);
 }
 const sources:IeQuoteSource[]=[];
 const canManage=canConfigureIeQuotes(m),deleted:NonNullable<DeskList['deleted']>=[];
 const findDraft=sourceDrafts(s);
 for(const row of all(s,'ie_quote_source')){
  const source=readableSource(row,customers);
  if(source)sources.push(source);
  else if(canManage&&customers.profiles.get(row.id)?.deleted){
   const raw=readableSource(row,customers,true);
   if(!raw)continue;
   const p=customers.profiles.get(row.id)!;
   deleted.push({id:row.id,version:raw.version,customerCode:raw.customerCode,model:p.fields.model,color:p.fields.color,
    draftVersion:findDraft(raw)?.version??0,profileVersion:p.version});
  }
 }
 const candidates=candidateLines(s,sources);
 const items=sources.map((source):DeskList['items'][number]=>{
  const {id,version,customerAccountId,customerCode,customerName,model,color,drawingNo,drawingVersion,quantity,basisOnly}=source;
  const draft=findDraft(source),art=artworkFor(s,source),profile=customers.profiles.get(id);
  return {id,version,customerAccountId,customerCode,customerName,model,color,drawingNo,drawingVersion,quantity,basisOnly,
   ...(art?{description:art.description,rfq:art.rfq,artworkBox:art.artworkBox}:{}),
   ...(profile?{description:profile.fields.description,rfq:profile.fields.rfq,profileVersion:profile.version}:{}),
   draftVersion:draft?.version??null,pendingUnits:draft?.pendingUnits??source.materials.filter(row=>row.unitStatus!=='confirmed').length,
   candidateCount:candidates.get(styleKey(customerAccountId,model))?.length??0,
   filenameMismatch:!!source.sourceFilename&&source.filename!==source.sourceFilename};
 });
 arrangeColorTabs(s,items,customers.profiles);
 return response({items,customers:[...customers.byId.values()],...(canManage?{canManage,deleted}:{})} satisfies DeskList);
}

export async function previewIeQuoteSource(req:Request,s:State,m:Member,input:unknown){
 const customers=visibleCustomers(req,s,m);
 const source=await requireSource(customers,input&&typeof input==='object'&&'id' in input?input.id:undefined);
 const excluded=input&&typeof input==='object'&&'rfq' in input?inquiryExcluded(await readSourceExtras(source)):undefined;
 const review=normalizeSourceTrial(source,input,excluded);
 if(review.input.materialEdits.some(edit=>edit.offer)){
  const prices=await snapshot(['ie_quote_source_draft','ie_quote_catalog','ie_quote_catalog_revision']);
  const draft=sourceDrafts(prices)(source);
  verifySourcePrices(prices,deskSource(source,review.input),review.input,draft?(await readSourceDraft(draft)).input:undefined);
 }
 return response(review.trial);
}
