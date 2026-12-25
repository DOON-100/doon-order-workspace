import {z} from 'zod';
import {all,newId,now,type Entity,type Member,type State} from './domain';
import {ieQuotePolicy} from './ie-quote-access';
import type {IeQuoteSource,IeSourceDetail,IeSourceInput,IeSourceTrial} from './ie-quote-source';
import {initialSourceReview,normalizeSourceTrial} from './ie-quote-source-trial';
import {applyRfqSheet,mapRfqSibling} from './ie-source-rfq';
import {inquiryExcluded,readSourceExtras} from './ie-quote-source-extras';
import {verifySourcePrices} from './ie-supplier-price-api';
import {sha256Json} from './sha256';
import {AppError,audit,bucket,commit,database} from './store';
import {prepareRfqUpload,rfqEvidence} from './ie-quote-rfq-evidence';
import {publishWithNewObjects} from './workspace-object-publication';
import {originalSource,profileFor} from './ie-desk-profile-record';
import {deskSource} from './ie-desk-materials';

export const sourceFormula='ie-source-cost-v2';
const formula=sourceFormula;
type Draft=Entity&{
 kind:'ie_quote_source_draft';sourceId:string;sourceVersion:number;sourceDigest:string;
 customerAccountId:string;version:number;revisionId:string;formula:string;pendingUnits:number;
 updatedBy:string;updatedById:string;updatedAt:string;requestHash:string;snapshotHash:string;
};
type SavedReview={input:IeSourceInput;trial:IeSourceTrial};
type Revision=Entity&SavedReview&{
 kind:'ie_quote_source_revision';draftId:string;version:number;formula:string;source:IeQuoteSource;
 updatedAt:string;updatedById:string;updatedBy:string;
};

const versionCheck={
 draftVersion:z.number().int().nonnegative().safe(),
 basisKey:z.string().regex(/^[a-f0-9]{64}$/)
};
const target=z.object({id:z.string().trim().min(1).max(120),version:z.number().int().positive().safe(),...versionCheck}).strict();
export const sourceDraftSave=z.object({
 input:z.object({id:z.string().trim().min(1).max(120)}).passthrough(),
 ...versionCheck,targets:z.array(target).max(50).optional()
}).strict();
type Save=z.infer<typeof sourceDraftSave>;

export function sourceDrafts(s:State){
 const drafts=new Map<string,Draft>();
 for(const row of all(s,'ie_quote_source_draft') as Draft[]){
  const key=JSON.stringify([row.sourceId,row.sourceVersion]);
  if(drafts.has(key))throw new AppError('同一来源版本存在多份核价草稿，请先核对记录。',409);
  drafts.set(key,row);
 }
 return (source:IeQuoteSource)=>{
  const draft=drafts.get(JSON.stringify([source.id,source.version]));
  if(draft&&draft.customerAccountId!==source.customerAccountId)throw new AppError('来源客户已经变化，请重新核对客户关联。',409);
  return draft;
 };
}

export async function sourceDraftContext(s:State,m:Member,teamId:string,source:IeQuoteSource){
 const current=sourceDrafts(s)(source);
 const sourceDigest=await sha256Json(originalSource(source));
 if(current&&(current.sourceDigest!==sourceDigest||![formula,'ie-source-cost-v1'].includes(current.formula)))
  throw new AppError('来源数据或核价规则发生变化，需要核对草稿版本。',409);
 const basisKey=await sha256Json([formula,sourceDigest,ieQuotePolicy(s)?.version,m.id,teamId,profileFor(s,source)?.version??0]);
 return {current,sourceDigest,basisKey};
}
type DraftContext=Awaited<ReturnType<typeof sourceDraftContext>>;

// 列表只加载草稿索引。打开和保存后回读指定版本，避免将当时的金额交给另一版公式重算。
export async function readSourceDraft(draft:Draft):Promise<SavedReview>{
 const row=await database().prepare("SELECT data FROM records WHERE id=? AND kind='ie_quote_source_revision'")
  .bind(draft.revisionId).first<{data:string}>();
 const saved:Revision|undefined=row?JSON.parse(row.data):undefined;
 if(!saved||saved.id!==draft.revisionId||saved.draftId!==draft.id||saved.version!==draft.version||
    saved.formula!==draft.formula||!saved.input||!saved.trial||saved.source?.customerAccountId!==draft.customerAccountId||
    saved.input.id!==draft.sourceId||saved.input.version!==draft.sourceVersion||await sha256Json(saved)!==draft.snapshotHash)
  throw new AppError('核价草稿版本无法核验，已停止读取。',409);
 return {input:saved.input,trial:saved.trial};
}

export function draftInfo(row?:Draft):IeSourceDetail['draft']{
 return row?{version:row.version,updatedBy:row.updatedBy,updatedAt:row.updatedAt}:null;
}

type Upload=Awaited<ReturnType<typeof prepareRfqUpload>>;
type Batch={records:Entity[];object?:{key:string;bytes:ArrayBuffer}};

export async function stageDraft(s:State,m:Member,source:IeQuoteSource,context:DraftContext,review:SavedReview,
 previous:SavedReview|undefined,requestHash:string,upload:Upload,batch:Batch){
 const {current,sourceDigest}=context;
 const {input,trial}=review;
 verifySourcePrices(s,deskSource(source,input),input,previous?.input);
 const evidence=await rfqEvidence(source,m,previous?.input,input,upload,s);
 const draftId=current?.id??newId('ie_quote_source_draft');
 const version=(current?.version??0)+1;
 const author={updatedBy:m.name,updatedById:m.id,updatedAt:now()};
 const revision:Revision={
  id:newId('ie_quote_source_revision'),kind:'ie_quote_source_revision',draftId,version,formula,source,input,trial,...author
 };
 const draft:Draft={
  id:draftId,kind:'ie_quote_source_draft',version,formula,sourceId:source.id,sourceVersion:source.version,
  sourceDigest,customerAccountId:source.customerAccountId,revisionId:revision.id,pendingUnits:trial.pendingUnits,
  requestHash,snapshotHash:await sha256Json(revision),...author
 };
 const summary=(row:Draft)=>({version:row.version,revisionId:row.revisionId,formula:row.formula,sourceVersion:row.sourceVersion});
 batch.records.push(draft,revision,audit(m,draft,current?summary(current):null,'保存来源核价草稿','报价工作台',summary(draft)));
 if(evidence){
  // 一次确认只保存一份原件，下载仍逐配色校验来源和权限。
  batch.object??=evidence.object;
  evidence.record.fileKey=batch.object.key;
  batch.records.push(evidence.record,audit(m,evidence.record,null,'保存供应商回价原件','报价工作台',{revisionId:revision.id}));
 }
 return draft;
}

export async function saveSourceDraft(s:State,m:Member,source:IeQuoteSource,context:DraftContext,body:Save,
 options:{file?:File;excluded?:string[];teamId:string;loadTarget:(id:string)=>Promise<IeQuoteSource>}){
 const {current,basisKey}=context;
 if(body.basisKey!==basisKey)throw new AppError('核价依据或工作组已变化，请重新读取。',409);
 const {file,excluded,teamId,loadTarget}=options;
 const review=normalizeSourceTrial(source,body.input,excluded),{input}=review;
 const upload=await prepareRfqUpload(deskSource(source,input),input,file,excluded);
 const targets=body.targets??[];
 const requestHash=await sha256Json([basisKey,body.draftVersion,input,...(targets.length?[targets]:[])]);
 const replay=current&&current.updatedById===m.id&&current.requestHash===requestHash;
 const ids=new Set([source.id]);
 const siblings=[];
 for(const ref of targets){
  if(ids.has(ref.id))throw new AppError('同一配色只能确认一次。');
  ids.add(ref.id);
  const other=await loadTarget(ref.id);
  const ctx=await sourceDraftContext(s,m,teamId,other);
  if(ref.version!==other.version||ref.basisKey!==ctx.basisKey||(!replay&&ref.draftVersion!==(ctx.current?.version??0)))
   throw new AppError('同款配色已变化，请重新核对本次回价。',409);
  siblings.push({other,ctx});
 }
 const updatedTargets:NonNullable<IeSourceDetail['updatedTargets']>=[];
 const report=(d:Draft)=>({id:d.sourceId,draftVersion:d.version,pendingUnits:d.pendingUnits});
 if(replay)return {draft:current,updatedTargets:siblings.flatMap(({ctx})=>ctx.current?[report(ctx.current)]:[])};
 if((current?.version??0)!==body.draftVersion)throw new AppError('草稿已被更新，请重新读取最新版本后再修改。',409);
 const previous=current?await readSourceDraft(current):undefined;
 const unchanged=current?.formula===formula&&previous&&await sha256Json(previous.input)===await sha256Json(input);
 if(unchanged&&!targets.length)return {draft:current,updatedTargets};
 const batch:Batch={records:[]};
 const draft=await stageDraft(s,m,source,context,review,previous,requestHash,unchanged?undefined:upload,batch);
 for(const {other,ctx} of siblings){
  const sheet=input.rfq?.sheets.at(-1);
  if(!sheet||!!sheet.sha256!==!!upload)throw new AppError('请确认本次回价及其原件。');
  const prior=ctx.current?await readSourceDraft(ctx.current):undefined;
  const base=prior?.input??initialSourceReview(other).input;
  const skip=inquiryExcluded(await readSourceExtras(other));
  const mapped=mapRfqSibling(deskSource(source,input),input,sheet,{source:deskSource(other,base),input:base,inquiryExcluded:skip},excluded);
  if(!mapped)throw new AppError('同款配色没有可唯一匹配的待核价外购配件，请重新核对。',409);
  let next:IeSourceInput;
  try{next=applyRfqSheet(deskSource(other,base),base,mapped);}
  catch{throw new AppError('同款配色的回价信息有冲突，请逐色核对。');}
  const result=normalizeSourceTrial(other,next,skip);
  if(ctx.current&&await sha256Json(base)===await sha256Json(result.input)){
   updatedTargets.push(report(ctx.current));continue;
  }
  const hash=await sha256Json([requestHash,other.id,result.input]);
  updatedTargets.push(report(await stageDraft(s,m,other,ctx,result,prior,hash,upload,batch)));
 }
 const publish=()=>commit(s.revision,batch.records);
 if(batch.object)await publishWithNewObjects(bucket(),[batch.object],publish);
 else await publish();
 return {draft,updatedTargets};
}
