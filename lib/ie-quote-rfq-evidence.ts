import {businessTeamHeader} from './business-team-scope';
import {newId,now,type Entity,type Member,type State} from './domain';
import {supplierIdentities} from './ie-supplier-directory';
import {supplierMatcher} from './ie-source-rfq-suppliers';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';
import {verifyRfqChange} from './ie-source-rfq';
import {verifyRfqUpload} from './ie-source-rfq-workbook';
import {sha256Hex,sha256Json} from './sha256';
import {AppError,bucket,database} from './store';

const limit=10*1024*1024;
type Evidence=Entity&{
 kind:'ie_quote_rfq_evidence';sourceId:string;sourceVersion:number;customerAccountId:string;
 sourceSha256:string;sheetIndex:number;sha256:string;fileKey:string;filename:string;size:number;
 createdAt:string;createdById:string;
};

export async function readDraftBody(req:Request):Promise<{payload:unknown;file?:File}>{
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data'))
  return {payload:await req.json().catch(()=>null)};
 const form=await req.formData().catch(()=>null);
 if(!form||form.getAll('file').length!==1||form.getAll('payload').length!==1||
    Array.from(form.keys()).some(key=>key!=='payload'&&key!=='file'))throw new AppError('请同时提交一份回价文件和核价参数。');
 const file=form.get('file'),body=form.get('payload');
 if(!(file instanceof File)||!file.size||file.size>limit||typeof body!=='string')
  throw new AppError('请上传一份非空且不超过 10 MB 的回价文件。');
 try{return {payload:JSON.parse(body),file};}catch{throw new AppError('回价核价参数无效。');}
}

export async function prepareRfqUpload(source:IeQuoteSource,input:IeSourceInput,file?:File,excluded?:string[]){
 if(!file)return;
 const bytes=await file.arrayBuffer(),sha256=await sha256Hex(bytes);
 const sheet=input.rfq?.sheets.at(-1);
 if(!sheet||sheet.filename!==file.name.trim()||!sheet.sha256)throw new AppError('请核对本次回价文件名称与原件。');
 // 内网 HTTP 浏览器可能没有 Web Crypto。原件指纹始终以服务端实际收到的文件为准。
 if(sheet.sha256==='0'.repeat(64))sheet.sha256=sha256;
 if(sheet.sha256!==sha256)throw new AppError('回价原件已变化，请重新核对。');
 try{await verifyRfqUpload(new Uint8Array(bytes),file.name,source,input,excluded);}
 catch(error){throw new AppError(error instanceof Error?error.message:'无法核验回价文件。');}
 return {bytes,sha256,filename:sheet.filename};
}

async function findEvidence(source:IeQuoteSource,sha256:string){
 const id='ie_rfq_'+await sha256Json([source.id,source.version,source.customerAccountId,source.sha256,source.sheetIndex,sha256]);
 const result=await database().prepare("SELECT data FROM records WHERE kind='ie_quote_rfq_evidence' AND id=?")
  .bind(id).first<{data:string}>();
 const row:Evidence|undefined=result?JSON.parse(result.data):undefined;
 if(row&&(row.id!==id||row.sourceId!==source.id||row.sourceVersion!==source.version||row.sourceSha256!==source.sha256||
    row.sheetIndex!==source.sheetIndex||row.customerAccountId!==source.customerAccountId||row.sha256!==sha256))
  throw new AppError('回价文件归属核验失败。',409);
 return {id,row};
}

export async function rfqEvidence(source:IeQuoteSource,member:Member,previous:IeSourceInput|undefined,input:IeSourceInput,
 upload:Awaited<ReturnType<typeof prepareRfqUpload>>,s:State){
 if(previous?.rfq?.sheets.length&&!input.rfq)throw new AppError('请在按款询价中确认回价变更。');
 let lookup:ReturnType<typeof supplierMatcher>|undefined;
 try{
  verifyRfqChange(previous?.rfq,input.rfq,upload?.sha256,sheet=>{
   lookup??=supplierMatcher(supplierIdentities(s));
   const {issue}=lookup(sheet.vendor,sheet.vendorCode);
   if(issue)throw Error(issue);
  });
 }
 catch(error){throw new AppError(error instanceof Error?error.message:'回价变更校验失败。');}
 if(!upload)return;
 const {sha256,filename,bytes}=upload;
 const {id,row}=await findEvidence(source,sha256);
 if(row){
  await readOriginal(row);
  return;
 }
 const record:Evidence={id,kind:'ie_quote_rfq_evidence',sourceId:source.id,sourceVersion:source.version,
  sourceSha256:source.sha256,sheetIndex:source.sheetIndex,customerAccountId:source.customerAccountId,
  sha256,filename,size:bytes.byteLength,fileKey:newId('ie_rfq_file'),createdById:member.id,createdAt:now()};
 return {record,object:{key:record.fileKey,bytes}};
}

async function readOriginal(row:Evidence){
 const stored=await bucket().get(row.fileKey);
 if(!stored)throw new AppError('找不到回价原件。',404);
 const bytes=await new Response(stored.body).arrayBuffer();
 if(!bytes.byteLength||bytes.byteLength>limit||bytes.byteLength!==row.size||await sha256Hex(bytes)!==row.sha256)
  throw new AppError('回价原件完整性校验失败。',409);
 return bytes;
}

export async function downloadRfq(source:IeQuoteSource,sha256:string){
 if(!/^[a-f0-9]{64}$/.test(sha256))throw new AppError('回价文件标识无效。');
 const {row}=await findEvidence(source,sha256);
 if(!row)throw new AppError('当前来源没有该回价原件。',404);
 return new Response(await readOriginal(row),{headers:{
  'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store',
  'Cross-Origin-Resource-Policy':'same-origin','Vary':businessTeamHeader,
  'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(row.filename).replaceAll("'","%27")
 }});
}

// 回价来自服务端已保存的同客户快照。新配色获得独立的授权索引，原件只保存一份。
export async function copyRfqEvidence(from:IeQuoteSource,to:IeQuoteSource,input:IeSourceInput,member:Member){
 if(from.customerAccountId!==to.customerAccountId)throw new AppError('不能跨客户复制回价。',403);
 const records:Entity[]=[];
 const hashes=new Set(input.rfq?.sheets.map(sheet=>sheet.sha256).filter(Boolean));
 for(const hash of hashes){
  const {row}=await findEvidence(from,hash);
  if(!row)throw new AppError('供应商回价原件无法核验，请先核对来源。',409);
  await readOriginal(row);
  const target=await findEvidence(to,hash);
  if(target.row)continue;
  records.push({...row,id:target.id,sourceId:to.id,sourceVersion:to.version,sourceSha256:to.sha256,
   sheetIndex:to.sheetIndex,createdAt:now(),createdById:member.id});
 }
 return records;
}
