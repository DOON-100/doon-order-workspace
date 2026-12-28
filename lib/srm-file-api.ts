import {newId,now,recordOfKind,type Entity,type Member,type State} from './domain';
import {validateSrmCad} from './srm-cad';
import {validateIeAttachment} from './ie-quote-attachments';
import type {filesFor} from './ie-desk-files-api';
import {ownInvitation,publications,sameScope,type InvitationSnapshot,type SourceScope} from './srm-records';
import type {SrmFile} from './srm-contract';
import {sha256Hex} from './sha256';
import {AppError,audit,bucket,commit,json} from './store';
import {publishWithNewObjects} from './workspace-object-publication';

export type FileRecord=Entity&SrmFile&SourceScope&{
 kind:'srm_preview';key:string;hash:string;uploadedBy:string;uploadedAt:string;sourceVersion:number;
 deskFileId?:string;deskFileVersion?:number;
};

function previewFormat(name:string,type:string,bytes:Uint8Array){
 if(!/\.srmcad$/i.test(name))return validateIeAttachment(bytes,name,type);
 if(type!=='application/json'||!validateSrmCad(bytes))throw new AppError('请重新转换并核对 CAD 预览文件。');
 return {filename:name,contentType:'application/json'};
}

export function publicFile({id,name,size,type}:FileRecord):SrmFile{
 return {id,name,size,type};
}

export async function uploadPreview(s:State,m:Member,scope:SourceScope,version:number,value:FormDataEntryValue|null){
 if(!value||typeof value==='string'||!value.size||value.size>10*1024*1024)throw new AppError('单份预览文件须大于 0 且不超过 10 MB。');
 const filename=value.name.normalize('NFKC').trim();
 if(!filename||filename.length>180||/[/\\\u0000-\u001f\u007f]/.test(filename))throw new AppError('请检查预览文件的对外名称。');
 const bytes=await value.arrayBuffer();
 const {filename:name,contentType:type}=previewFormat(filename,value.type,new Uint8Array(bytes));
 const id=newId('srm_preview'),key='srm-preview/'+id;
 const file:FileRecord={
  ...scope,id,kind:'srm_preview',sourceVersion:version,name,size:bytes.byteLength,type,
  key,hash:await sha256Hex(bytes),uploadedBy:m.id,uploadedAt:now()
 };
 await publishWithNewObjects(bucket(),[{key,bytes}],()=>commit(s.revision,[
  file,audit(m,file,null,'上传 SRM 对外预览件','SRM',{id,kind:file.kind,sourceId:scope.sourceId})
 ]));
 return json(publicFile(file));
}

function getFile(s:State,id:string|null){
 const row=recordOfKind<FileRecord>(s,'srm_preview',id);
 if(!row)throw new AppError('附件不存在或当前账号无权查看。',403);
 return row;
}

async function checkedBytes(row:FileRecord){
 const object=await bucket().get(row.key);
 if(!object)throw new AppError('对外预览文件已不可用，请重新核对。',409);
 const bytes=await new Response(object.body).arrayBuffer();
 if(bytes.byteLength!==row.size||await sha256Hex(bytes)!==row.hash)
  throw new AppError('预览文件完整性校验未通过。',409);
 return bytes;
}

export async function validatePreview(s:State,m:Member,scope:SourceScope,version:number,id:string){
 const row=getFile(s,id);
 if(row.deskFileId||!sameScope(row,scope)||row.uploadedBy!==m.id||row.sourceVersion!==version)
  throw new AppError('只能发布本人为本次来源版本上传并核对过的预览件。',403);
 await checkedBytes(row);
 return publicFile(row);
}

// 原件按不可变对象保存。每轮发布只新增外部引用，报价台移除关联不影响历史邀请。
export async function deskPreview(scope:SourceScope,m:Member,item:ReturnType<typeof filesFor>[number]){
 const row:FileRecord={
  ...scope,kind:'srm_preview',id:newId('srm_preview'),sourceVersion:item.sourceVersion,
  name:item.filename,type:item.contentType,size:item.size,key:item.fileKey,hash:item.digest,
  deskFileId:item.id,deskFileVersion:item.version,uploadedBy:m.id,uploadedAt:now()
 };
 await checkedBytes(row);
 return row;
}

async function preview(row:FileRecord){
 const bytes=await checkedBytes(row);
 const disposition=row.type==='application/octet-stream'?'attachment':'inline';
 return new Response(bytes,{headers:{
  'Content-Type':row.type,'Content-Disposition':disposition+"; filename*=UTF-8''"+encodeURIComponent(row.name),
  'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Content-Security-Policy':"sandbox; default-src 'none'"
 }});
}

function includesFile(invitation:InvitationSnapshot,id:string|null){
 return invitation.files?.some(file=>file.id===id)||invitation.items.some(item=>item.files.some(file=>file.id===id));
}

export function externalPreview(s:State,m:Member,q:URLSearchParams){
 const {publication,invitation}=ownInvitation(s,m,q.get('id'));
 const id=q.get('fileId');
 if(!includesFile(invitation,id))throw new AppError('未获授权查看此附件。',403);
 const file=getFile(s,id);
 if(!sameScope(file,publication)||file.sourceVersion!==publication.sourceVersion)throw new AppError('附件与发布版本不匹配。',409);
 return preview(file);
}

export function staffPreview(s:State,m:Member,scope:SourceScope,id:string|null){
 const file=getFile(s,id);
 const published=publications(s).some(row=>sameScope(row,file)&&row.invitations.some(invite=>includesFile(invite,id)));
 if(!sameScope(file,scope)||!published&&file.uploadedBy!==m.id)
  throw new AppError('无权访问此预览件。',403);
 return preview(file);
}
