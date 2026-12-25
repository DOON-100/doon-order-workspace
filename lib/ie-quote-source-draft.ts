import {z} from 'zod';
import {all,newId,now,type Entity,type Member,type State} from './domain';
import {ieQuotePolicy} from './ie-quote-access';
import type {IeQuoteSource,IeSourceDetail,IeSourceInput,IeSourceTrial} from './ie-quote-source';
import {normalizeSourceTrial} from './ie-quote-source-trial';
import {verifySourcePrices} from './ie-supplier-price-api';
import {sha256Json} from './sha256';
import {AppError,audit,commit,database} from './store';

const formula='ie-source-cost-v1';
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

export const sourceDraftSave=z.object({
 input:z.object({id:z.string().trim().min(1).max(120)}).passthrough(),
 draftVersion:z.number().int().nonnegative().safe(),
 basisKey:z.string().regex(/^[a-f0-9]{64}$/)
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
 const sourceDigest=await sha256Json(source);
 if(current&&(current.sourceDigest!==sourceDigest||current.formula!==formula))
  throw new AppError('来源数据或核价规则发生变化，需要核对草稿版本。',409);
 const basisKey=await sha256Json([formula,sourceDigest,ieQuotePolicy(s)?.version,m.id,teamId]);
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

export async function saveSourceDraft(s:State,m:Member,source:IeQuoteSource,context:DraftContext,body:Save){
 const {current,sourceDigest,basisKey}=context;
 if(body.basisKey!==basisKey)throw new AppError('核价依据或工作组已变化，请重新读取。',409);
 const {input,trial}=normalizeSourceTrial(source,body.input);
 const requestHash=await sha256Json([basisKey,body.draftVersion,input]);
 if(current&&current.updatedById===m.id&&current.requestHash===requestHash)return current;
 if((current?.version??0)!==body.draftVersion)throw new AppError('草稿已被更新，请重新读取最新版本后再修改。',409);
 const previous=current?await readSourceDraft(current):undefined;
 if(current&&previous&&await sha256Json(previous.input)===await sha256Json(input))return current;
 verifySourcePrices(s,source,input,previous?.input);
 const draftId=current?.id??newId('ie_quote_source_draft');
 const version=body.draftVersion+1;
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
 await commit(s.revision,[draft,revision,audit(m,draft,current?summary(current):null,'保存来源核价草稿','报价工作台',summary(draft))]);
 return draft;
}
