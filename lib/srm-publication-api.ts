import {z} from 'zod';
import {all,clean,newId,now,recordOfKind,type Entity,type Member,type State} from './domain';
import {sourceDraftContext,readSourceDraft,sourceFormula} from './ie-quote-source-draft';
import {initialSourceReview} from './ie-quote-source-trial';
import {inquiryExcluded,readSourceExtras} from './ie-quote-source-extras';
import type {IeQuoteSource} from './ie-quote-source';
import {filesFor} from './ie-desk-files-api';
import {rfqMaterials} from './ie-source-rfq';
import {sha256Json} from './sha256';
import {AppError,audit,commit,json} from './store';
import {deskPreview,publicFile,validatePreview,type FileRecord} from './srm-file-api';
import type {SrmFile,SrmPublishInput,SrmStaffData,SrmStaffDraftInput} from './srm-contract';
import {publications,publicTerms,quoteSuppliers,sameScope,staffPublication,type PublicationRecord,type SourceScope} from './srm-records';

const id=z.string().min(1).max(160);
const version=z.number().int().nonnegative().safe();
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const fileLimit=100;
const required=(limit:number)=>z.string().trim().min(1).max(limit);
const publishInput=z.object({
 sourceId:id,sourceVersion:version,draftVersion:version,staffDraftVersion:version,
 basisKey:digest,token:z.string().uuid(),
 title:required(120),deadline:z.string().datetime({offset:true}),tax:z.union([z.literal(0),z.literal(13)]),
 freight:required(150),leadStart:required(150),note:z.string().trim().max(1000),
 items:z.array(z.object({
  materialId:id,name:required(240),spec:z.string().trim().max(1000),unit:required(40),
  qty:z.number().finite().positive().max(1e10).refine(n=>Number(n.toFixed(8))===n),
  requirement:z.string().trim().max(1000)
 }).strict()).min(1).max(1000),
 recipients:z.array(z.object({
  supplierId:id,lines:z.array(z.object({
   materialId:id,fileIds:z.array(id).max(20)
  }).strict()).min(1).max(1000),
  deskFiles:z.array(z.object({id,version,digest}).strict()).max(fileLimit).optional()
 }).strict()).min(1).max(64)
}).strict();

type StaffDraft=Entity&SrmStaffDraftInput&SourceScope&{kind:'srm_staff_draft';memberId:string};
function draftFor(s:State,m:Member,scope:SourceScope):StaffDraft{
 const draft=all(s,'srm_staff_draft').find(row=>sameScope(row,scope)&&row.memberId===m.id);
 if(draft)return draft as StaffDraft;
 return {...scope,kind:'srm_staff_draft',id:newId('srm_staff_draft'),memberId:m.id,draft:null,version:0};
}
function draftDto({sourceId,version,draft}:StaffDraft):SrmStaffDraftInput{
 return {sourceId,version,draft};
}
function nextDraft(s:State,m:Member,scope:SourceScope,version:number,draft:unknown):StaffDraft{
 const current=draftFor(s,m,scope);
 if(current.version!==version)throw new AppError('询价草稿已被更新，请重新读取后再操作。',409);
 return {...current,draft,version:version+1,updatedAt:now()};
}
const draftInput=z.object({sourceId:id,version,draft:z.record(z.unknown()).nullable()}).strict();
export async function saveStaffDraft(s:State,m:Member,scope:SourceScope,body:unknown){
 const parsed=draftInput.safeParse(body);
 if(!parsed.success||parsed.data.sourceId!==scope.sourceId)throw new AppError('请核对询价草稿及版本。');
 const {draft,version}=parsed.data;
 if(new TextEncoder().encode(JSON.stringify(draft)).length>3*1024*1024)throw new AppError('询价草稿过大，最多 3 MB。');
 const row=nextDraft(s,m,scope,version,draft);
 await commit(s.revision,[row]);
 return json(draftDto(row));
}

export function staffData(s:State,m:Member,scope:SourceScope){
 const rows=publications(s).filter(row=>sameScope(row,scope));
 const owned=new Set(rows.filter(row=>row.publishedBy===m.id).map(row=>row.id));
 return json({
  suppliers:[...quoteSuppliers(s).values()].map(row=>({id:row.id,name:clean(row.name)})),
  publications:rows.map(row=>staffPublication(s,row)),
  staffDraft:draftDto(draftFor(s,m,scope)),
  notifications:all(s,'srm_notice').filter(row=>row.recipientId===m.id&&owned.has(row.publicationId))
   .reverse().map(({rfqNo,company,submittedAt,receiptNo})=>({rfqNo,company,submittedAt,receiptNo}))
 } satisfies SrmStaffData);
}

async function verifyMaterials(s:State,m:Member,source:IeQuoteSource,scope:SourceScope,input:SrmPublishInput){
 const {current,basisKey}=await sourceDraftContext(s,m,scope.teamId,source);
 if(source.version!==input.sourceVersion||basisKey!==input.basisKey||(current?.version??0)!==input.draftVersion||
    current&&current.formula!==sourceFormula)
  throw new AppError('来源、工作组或已保存的核价版本已变化，请重新核对物料。',409);
 const review=current?await readSourceDraft(current):initialSourceReview(source);
 const allowed=rfqMaterials(source,review.input,inquiryExcluded(await readSourceExtras(source)));
 const selected=new Map(input.items.map(item=>[item.materialId,item]));
 if(selected.size!==input.items.length)throw new AppError('同一来源物料不能重复发布。');
 for(const item of input.items){
  const rows=allowed.filter(row=>row.id===item.materialId);
  if(rows.length!==1||rows[0].unit!==item.unit||!rows[0].usage||rows[0].usage<=0)
   throw new AppError('所选物料、用量或单位与已保存的 BOM 不符，请保存后重新核对。',409);
 }
 return {selected,revisionId:current?.revisionId??null};
}

async function freezeInvitations(s:State,m:Member,scope:SourceScope,source:IeQuoteSource,input:SrmPublishInput){
 const {selected,revisionId}=await verifyMaterials(s,m,source,scope,input);
 const suppliers=quoteSuppliers(s);
 const assigned=new Set<string>(),seen=new Set<string>(),previews=new Map<string,SrmFile>();
 const originals=new Map(filesFor(s,source).map(item=>[item.id,item]));
 const links=new Map<string,FileRecord>();
 function checkLimit(){
  if(previews.size+links.size>=fileLimit)throw new AppError('单次询价最多支持 100 份附件。');
 }
 const invitations:PublicationRecord['invitations']=[];
 for(const recipient of input.recipients){
  const supplier=suppliers.get(recipient.supplierId);
  if(!supplier)throw new AppError('所选企业尚无有效报价账号，请重新核对。',409);
  if(seen.has(supplier.id))throw new AppError('每家企业只能邀请一次。');
  seen.add(supplier.id);
  const included=new Set<string>(),items=[];
  for(const row of recipient.lines){
   const item=selected.get(row.materialId);
   if(!item||included.has(row.materialId))throw new AppError('企业分配的物料不在所选范围内或重复。');
   if(new Set(row.fileIds).size!==row.fileIds.length)throw new AppError('同一物料的附件不能重复分发。');
   assigned.add(row.materialId);
   included.add(row.materialId);
   const files:SrmFile[]=[];
   for(const fileId of row.fileIds){
    let file=previews.get(fileId);
    if(!file){
     checkLimit();
     file=await validatePreview(s,m,scope,source.version,fileId);
     previews.set(fileId,file);
    }
    files.push(file);
   }
   items.push({...item,id:newId('srm_line'),lineNo:items.length+1,files});
  }
  const files:SrmFile[]=[],references=new Set<string>();
  for(const ref of recipient.deskFiles??[]){
   if(references.has(ref.id))throw new AppError('同一企业不能重复分发本单附件。');
   references.add(ref.id);
   const item=originals.get(ref.id);
   if(!item||item.version!==ref.version||item.digest!==ref.digest)
    throw new AppError('本单附件已变更、移除或不属于当前报价单，请重新核对。',409);
   let link=links.get(item.id);
   if(!link){
    checkLimit();
    link=await deskPreview(scope,m,item);
    links.set(item.id,link);
   }
   files.push(publicFile(link));
  }
  invitations.push({
   id:newId('srm_invitation'),supplierId:supplier.id,company:clean(supplier.name),
   supplierCode:clean(supplier.kingdeeImportCode)||clean(supplier.quoteCode),items,files
  });
 }
 if(assigned.size!==selected.size)throw new AppError('每行所选物料都必须分配给至少一家企业。');
 return {revisionId,invitations,links:[...links.values()]};
}

export async function publish(s:State,m:Member,scope:SourceScope,source:IeQuoteSource,body:unknown){
 const parsed=publishInput.safeParse(body);
 if(!parsed.success)throw new AppError('请核对发布版本、商务条件、数量和每家企业获邀的物料。');
 const input:SrmPublishInput=parsed.data;
 const fingerprint=await sha256Json({scope,actor:m.id,input});
 const publicationId='srm_publication_'+input.token;
 const prior=recordOfKind<PublicationRecord>(s,'srm_publication',publicationId);
 if(prior){
  if(prior.fingerprint!==fingerprint)throw new AppError('发布请求编号已使用，请刷新后核对。',409);
  return json(staffPublication(s,prior));
 }
 const cleared=nextDraft(s,m,scope,input.staffDraftVersion,null);
 const {links,...frozen}=await freezeInvitations(s,m,scope,source,input);
 const publishedAt=now();
 if(Date.parse(input.deadline)<=Date.parse(publishedAt))throw new AppError('报价截止时间必须晚于发布时间。');
 const rfqNo='RFQ-'+publishedAt.slice(0,10).replaceAll('-','')+'-'+crypto.randomUUID().slice(0,8).toUpperCase();
 const row:PublicationRecord={
  ...scope,...publicTerms(input),...frozen,id:publicationId,kind:'srm_publication',publishedBy:m.id,
  sourceVersion:source.version,draftVersion:input.draftVersion,rfqNo,version:1,publishedAt,fingerprint
 };
 await commit(s.revision,[row,cleared,...links,audit(m,row,null,'发布 SRM 询价','SRM',{
  id:row.id,kind:row.kind,sourceId:row.sourceId,version:row.version,suppliers:row.invitations.length
 })]);
 return json(staffPublication(s,row));
}
