import {all,type Entity,type State} from './domain';
import type {IeQuoteSource,IeSourceInput,IeSourceTrial} from './ie-quote-source';
import {readableSource,type visibleCustomers} from './ie-quote-source-api';

export type SourceRevision=Entity&{
 draftId:string;version:number;formula:string;source:IeQuoteSource;input:IeSourceInput;trial:IeSourceTrial;
 updatedAt:string;updatedBy:string;
};
export const validQuoteVersion=(v:number)=>Number.isSafeInteger(v)&&v>0;

// 旧来源仍可查询，但当前来源、草稿索引和当时的快照必须关联同一客户。
export function* sourceHistory(s:State,customers:ReturnType<typeof visibleCustomers>,current:Map<string,IeQuoteSource>,
 target:{id:string;version:number}|null=null){
 const drafts=new Map(all(s,'ie_quote_source_draft').map(draft=>[draft.id,draft]));
 for(const saved of all(s,'ie_quote_source_revision') as SourceRevision[]){
  if(target&&(target.id!==saved.draftId||target.version!==saved.version))continue;
  const draft=drafts.get(saved.draftId);
  if(!draft||!validQuoteVersion(saved.version)||!validQuoteVersion(draft.version)||saved.version>draft.version||
     saved.version===draft.version&&draft.revisionId!==saved.id||!saved.trial||!saved.input)continue;
  const live=current.get(draft.sourceId),snapshot=saved.source;
  if(!live||snapshot?.customerAccountId!==live.customerAccountId||draft.customerAccountId!==live.customerAccountId||
     snapshot.id!==live.id||snapshot.version!==draft.sourceVersion||snapshot.version>live.version||
     saved.input.id!==snapshot.id||saved.input.version!==snapshot.version)continue;
  const source=readableSource(snapshot,customers,true);
  if(source)yield {draft,saved,source,live};
 }
}
