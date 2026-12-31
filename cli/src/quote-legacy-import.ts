import {createHash} from 'node:crypto';
import {basename} from 'node:path';
import {ApiClient} from './client.js';
import {collection,fields,identifier,pick,type Row} from './business.js';
import {CliError} from './errors.js';
import {readQuoteFile} from './quote-files.js';
import type {StateStore} from './state.js';

type UploadOptions={file:string;team?:string;splitDuplicates?:boolean};
type ImportOptions=UploadOptions&{previewKey:string;sheets:string;confirm?:boolean};
const maxBytes=12*1024*1024;
const keyPattern=/^[0-9a-f]{64}$/;
const previewFields=fields('id sheetIndex sheet customerCode customerName model color materials unpriced cost cny usd artwork status warnings distinguishable');
const recordFields=fields('id customerCode model color draftVersion pendingUnits');

function selection(options:ImportOptions){
 if(options.confirm!==true)throw new CliError('CONFIRMATION_REQUIRED','核对预览和页签后，请用 --confirm 确认导入。',2);
 if(typeof options.previewKey!=='string'||!keyPattern.test(options.previewKey))
  throw new CliError('INVALID_ARGUMENT','请提供 legacy-preview 返回的完整 --preview-key。',2);
 const raw=options.sheets;
 if(typeof raw!=='string'||!/^([1-9]\d?|100)(,([1-9]\d?|100)){0,99}$/.test(raw))
  throw new CliError('INVALID_ARGUMENT','--sheets 须用逗号分隔原工作簿的正整数页签序号，范围 1 到 100。',2);
 const indexes=raw.split(',').map(Number);
 if(new Set(indexes).size!==indexes.length)throw new CliError('INVALID_ARGUMENT','页签序号不能重复。',2);
 return indexes;
}

function rowsOf(data:any,digest:string,preview:boolean,splitDuplicates=false){
 const invalid=()=>new CliError('INVALID_RESPONSE','旧报价结果无法核对，请重新预览原表。',5,preview?{}:{outcomeUnknown:true});
 if(data?.preview!==preview||typeof data.previewKey!=='string'||!keyPattern.test(data.previewKey)||
    !Number.isInteger(data.sheetCount)||data.sheetCount<1||data.sheetCount>100||
    !Array.isArray(data.insertedIds)||(preview&&data.insertedIds.length)||
    !Array.isArray(data.rows)||!data.rows.length||data.rows.length>data.sheetCount)throw invalid();
 const seen=new Set<number>();
 return (data.rows as Row[]).map(row=>{
  const index=row?.sheetIndex;
  if(!Number.isInteger(index)||index<1||index>data.sheetCount||seen.has(index)||
     row.id!=='ie_source_'+digest+'_'+index||!['ready','existing','unmatched','conflict'].includes(row.status)||
     !['sheet','customerCode','customerName','model','color'].every(key=>typeof row[key]==='string')||
     (row.distinguishable!==undefined&&row.distinguishable!==true)||
     (row.distinguishable&&(splitDuplicates?!row.color.endsWith('（第'+index+'页）'):row.status==='ready'))||
     !['materials','unpriced'].every(key=>Number.isSafeInteger(row[key])&&row[key]>=0)||
     !['cost','cny','usd'].every(key=>row[key]===null||Number.isFinite(row[key]))||
     typeof row.artwork!=='boolean'||!Array.isArray(row.warnings)||row.warnings.some((s:unknown)=>typeof s!=='string'))throw invalid();
  seen.add(index);
  return pick(row,previewFields);
 });
}

export class QuoteLegacyImportService{
 constructor(private store:StateStore,private transport:typeof fetch=fetch){}

 private async upload(options:UploadOptions){
  const team=identifier(options.team,'业务组');
  if(options.splitDuplicates!==undefined&&typeof options.splitDuplicates!=='boolean')
   throw new CliError('INVALID_ARGUMENT','--split-duplicates 是开关，无需填写参数。',2);
  const filename=typeof options.file==='string'?basename(options.file):'';
  if(filename.length>255||!/^[^\\/:\u0000-\u001f\u007f]+\.xlsx$/i.test(filename))
   throw new CliError('INVALID_INPUT','请选择旧版 .xlsx 报价表。',2);
  const config=await this.store.config(),session=await this.store.session(config);
  if(!session)throw new CliError('AUTH_REQUIRED','请先运行 doon login。',4);
  const bytes=await readQuoteFile(options.file,maxBytes);
  if(bytes.length<4||bytes.readUInt32LE(0)!==0x04034b50)
   throw new CliError('INVALID_INPUT','请选择未加密的 .xlsx 工作簿。',2);
  const digest=createHash('sha256').update(bytes).digest('hex');
  const form=new FormData();
  form.set('file',new File([Uint8Array.from(bytes)],filename,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  if(options.splitDuplicates)form.set('splitDuplicates','1');
  return {api:new ApiClient(config,this.transport,30000),session,team,scope:{teamId:team??null},form,digest};
 }

 async preview(options:UploadOptions){
  const {api,session,team,scope,form,digest}=await this.upload(options);
  const {data}=await api.request('/api/workspace/ie-quote-source-import-preview',session,form,{team});
  const rows=rowsOf(data,digest,true,options.splitDuplicates);
  return {scope,preview:true,previewKey:data.previewKey,sheetCount:data.sheetCount,rows,
   ...(options.splitDuplicates?{splitDuplicates:true}:{})};
 }

 async import(options:ImportOptions){
  const indexes=selection(options);
  const {api,session,team,scope,form,digest}=await this.upload(options);
  form.set('previewKey',options.previewKey);
  form.set('sheetIndexes',JSON.stringify(indexes));
  const {data}=await api.request('/api/workspace/ie-quote-source-import',session,form,{team});
  const selected=rowsOf(data,digest,false,options.splitDuplicates).filter(row=>indexes.includes(row.sheetIndex));
  const insertedIds:string[]=data.insertedIds;
  // 上次提交成功后原样重放，服务端只返回已存在的页，不再新增草稿。
  const replayed=insertedIds.length===0;
  if(selected.length!==indexes.length||(replayed
    ?selected.some(row=>row.status!=='existing')
    :data.previewKey!==options.previewKey||insertedIds.length!==selected.length||
     selected.some(row=>row.status!=='ready'||!insertedIds.includes(row.id))))
   throw new CliError('INVALID_RESPONSE','选中的报价与导入结果不一致，请重新预览原表。',5,{outcomeUnknown:true});
  try{
   const list=await api.request('/api/workspace/ie-quote-sources',session,undefined,{team});
   const items=collection(list.data,'items');
   const records=selected.map(row=>{
    const matches=items.filter(item=>item.id===row.id);
    const current=matches[0];
    if(matches.length!==1||current.customerCode!==row.customerCode||!Number.isSafeInteger(current.draftVersion)||
       current.draftVersion<1||!current.model||!current.color||
       (!replayed&&row.distinguishable&&(current.model!==row.model||current.color!==row.color)))throw Error();
    return {sheetIndex:row.sheetIndex,...pick(current,recordFields)};
   });
   return {scope,preview:false,insertedIds,replayed,records,...(options.splitDuplicates?{splitDuplicates:true}:{})};
  }catch{
   throw new CliError('READBACK_FAILED','已收到导入响应，未能从报价台账核对全部草稿，请先重新预览原表。',5,{outcomeUnknown:true});
  }
 }
}
