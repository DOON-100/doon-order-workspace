import {z} from 'zod';
import {all,type Member,type State} from './domain';
import {deskColorKey,ieDeskSession,stageNewQuote} from './ie-desk-management-api';
import {deskFieldsSchema,originalSource,profileId} from './ie-desk-profile-record';
import {publishLegacyFiles,readLegacyArtwork,validLegacyFilename} from './ie-legacy-files';
import {ieLegacyMaxBytes,type IeLegacyImportResult,type IeLegacyImportRow} from './ie-legacy-import';
import {parseLegacyWorkbook} from './ie-legacy-workbook';
import {ieQuotePolicy} from './ie-quote-access';
import type {IeQuoteSource} from './ie-quote-source';
import {ieSourceSchema,initialSourceReview} from './ie-quote-source-trial';
import {sha256Hex,sha256Json} from './sha256';
import {AppError,commit,database,json} from './store';

const rule='ie-legacy-workbook-v1';
const selection=z.array(z.number().int().positive().safe()).min(1).max(100);
const stale=()=>new AppError('原件、报价记录、客户关联或授权范围已变化，请重新预览。',409);
const invalid=()=>new AppError('请先上传一份旧报价表预览，再勾选本次导入的明细页。');

async function readUpload(req:Request){
 const form=await req.formData().catch(()=>null);
 if(!form||form.getAll('file').length!==1||form.getAll('previewKey').length!==form.getAll('sheetIndexes').length||
    form.getAll('previewKey').length>1||Array.from(form.keys()).some(key=>!['file','previewKey','sheetIndexes'].includes(key)))
  throw invalid();
 const file=form.get('file');
 if(!(file instanceof File)||!file.size||file.size>ieLegacyMaxBytes)
  throw new AppError('请上传一份非空且不超过 12 MB 的旧报价表。');
 const filename=file.name.trim();
 if(!validLegacyFilename(filename))throw new AppError('请使用 .xlsx 格式的旧报价表。');
 const provided=form.get('previewKey'),indexes=form.get('sheetIndexes');
 const selected=new Set<number>();
 if(provided!==null){
  if(typeof provided!=='string'||!/^[a-f0-9]{64}$/.test(provided)||typeof indexes!=='string'||indexes.length>2048)throw invalid();
  let raw:unknown;
  try{raw=JSON.parse(indexes);}catch{throw invalid();}
  const parsed=selection.safeParse(raw);
  if(!parsed.success)throw invalid();
  for(const index of parsed.data)selected.add(index);
  if(selected.size!==parsed.data.length)throw invalid();
 }
 const bytes=new Uint8Array(await file.arrayBuffer());
 return {bytes,filename,sha256:await sha256Hex(bytes),provided,selected};
}

// 工作台写入支持更新。新建前连同固定编号的资料、图片一起核对全局主键，不能覆盖其他类型的记录。
async function occupiedIds(sources:IeQuoteSource[]){
 const keys=sources.flatMap(({id})=>[id,profileId(id),'ie_art_'+id]);
 const present=new Set<string>();
 for(let i=0;i<keys.length;i+=100){
  const ids=keys.slice(i,i+100);
  const rows=await database().prepare('SELECT id FROM records WHERE id IN ('+ids.map(()=>'?').join(',')+')')
   .bind(...ids).all<{id:string}>();
  for(const row of rows.results)present.add(row.id);
 }
 return present;
}

function fieldsFor({model,color,drawingNo,drawingVersion}:IeQuoteSource){
 return {model,color,drawingNo,drawingVersion,rfq:'',title:'',maker:'',description:'',design:''};
}

export async function importLegacyWorkbook(req:Request,s:State,m:Member,previewOnly=false){
 const c=ieDeskSession(req,s,m);
 const {bytes,filename,sha256,provided,selected}=await readUpload(req);
 if(previewOnly&&provided!==null)throw new AppError('只读预览不接受导入确认参数。');
 let book:ReturnType<typeof parseLegacyWorkbook>,artwork:ReturnType<typeof readLegacyArtwork>;
 try{
  book=parseLegacyWorkbook(bytes,filename,sha256);
  artwork=readLegacyArtwork(book.entries,book.rows.map(row=>row.source));
 }catch(error){
  if(error instanceof AppError)throw error;
  throw new AppError(error instanceof Error?error.message:'无法读取旧报价表，请核对格式。');
 }
 const customer=c.customers.byCode.get(book.customerCode);
 const sources=book.rows.map(({source})=>{
  if(!customer)return source;
  const parsed=ieSourceSchema.safeParse({...source,
   customerAccountId:customer.id,customerName:customer.customer,customerCode:customer.customerCode});
  if(!parsed.success||!deskFieldsSchema.safeParse(fieldsFor(parsed.data)).success)
   throw new AppError('第 '+source.sheetIndex+' 页报价资料不符合工作台要求，请核对款色、物料及金额。');
  return parsed.data;
 });
 const present=customer?await occupiedIds(sources):new Set<string>();
 const drafts=new Set(all(s,'ie_quote_source_draft').map(d=>d.sourceId));
 const keys=sources.map(source=>deskColorKey(source.customerAccountId,source.model,source.color));
 const repeats=new Set(keys.filter((key,i)=>keys.indexOf(key)!==i));
 const rows:IeLegacyImportRow[]=sources.map((source,i)=>{
  const {id,sheetIndex,sheet,customerCode,customerName,model,color,materials,original}=source;
  const warnings=[...book.rows[i].warnings];
  const existing=c.current.get(id);
  let status:IeLegacyImportRow['status']='ready';
  if(!customer){
   status='unmatched';warnings.push('客户编码未匹配到当前工作组唯一可用的客户，请核对编码及授权。');
  }else if(repeats.has(keys[i])){
   status='conflict';warnings.push('本文件中有重复的客户、款号和配色，请核对后重新上传。');
  }else if(existing&&existing.customerAccountId===customer.id&&existing.sha256===sha256&&existing.sheetIndex===sheetIndex&&
   JSON.stringify({...originalSource(existing),filename,sourceFilename:source.sourceFilename})===JSON.stringify(source)){
   status='existing';
  }else if(present.has(id)||present.has(profileId(id))||present.has('ie_art_'+id)||drafts.has(id)){
   status='conflict';warnings.push('原表对应的记录已占用或已归档，请核对原记录。');
  }else if(c.colors.has(keys[i])){
   status='conflict';warnings.push('工作台中该客户已有相同款号和配色，不能覆盖。');
  }else initialSourceReview(source);
  return {id,sheetIndex,sheet,customerCode,customerName,model,color,materials:materials.length,
   unpriced:source.unpricedCount??0,cost:original.cost,cny:original.cny,usd:original.usd,
   artwork:artwork.has(sheetIndex),status,warnings};
 });
 const fingerprint=(result:IeLegacyImportRow[])=>sha256Json([rule,m.id,m.userId,c.customers.teamId,ieQuotePolicy(s)?.version,
  filename,sha256,customer?.id,customer?.version,result]);
 const previewKey=await fingerprint(rows),insertedIds:string[]=[];
 if(provided!==null){
  const chosen=rows.filter(row=>selected.has(row.sheetIndex));
  if(chosen.length!==selected.size)throw invalid();
  if(provided!==previewKey){
   // 上次已成功但响应丢失时，仅允许同一预览的相同选页重放，不再写入记录或原件。
   if(!chosen.every(row=>row.status==='existing')||
      await fingerprint(rows.map(row=>selected.has(row.sheetIndex)?{...row,status:'ready'}:row))!==provided)throw stale();
  }else{
   if(chosen.some(row=>row.status!=='ready'))throw new AppError('只能勾选可导入的明细页，本次没有写入。',409);
   const batch=sources.filter(source=>selected.has(source.sheetIndex));
   const signature=await sha256Json([previewKey,batch.map(row=>row.sheetIndex)]);
   for(const source of batch){
    c.reserve(source.customerAccountId,source.model,source.color);
    await stageNewQuote(c,source,fieldsFor(source),signature,true);
    insertedIds.push(source.id);
   }
   await publishLegacyFiles(bytes,batch,artwork,records=>commit(s.revision,[...c.batch.records,...records]),s);
  }
 }
 return json({preview:provided===null,previewKey,sheetCount:book.sheetCount,rows,insertedIds} satisfies IeLegacyImportResult);
}
