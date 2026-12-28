import {personnelTypeOf,type Member,type State} from './domain';
import {AppError} from './store';
import {requireSource,visibleCustomers} from './ie-quote-source-api';
import {externalPreview,staffPreview,uploadPreview} from './srm-file-api';
import {publish,saveStaffDraft,staffData} from './srm-publication-api';
import {saveQuote,supplierData} from './srm-quote-api';

export const srmReads=new Set(['srm-data','srm-file','ie-srm-data','ie-srm-file']);
export const srmWrites=new Set(['srm-save','srm-submit','ie-srm-upload','ie-srm-publish','ie-srm-draft']);

export function srmKinds(scope:'internal'|'external',directory:readonly string[],action?:string){
 const shared=['supplier','srm_publication','srm_quote','srm_preview'];
 return scope==='external'?['member',...shared]:[
  ...directory,...shared,'srm_staff_draft','srm_notice','ie_quote_source_profile','ie_quote_source_draft',
  ...(action==='ie-srm-publish'?['ie_desk_file']:[])
 ];
}

async function staffSource(req:Request,s:State,m:Member,id:unknown){
 if(personnelTypeOf(m)!=='internal')throw new AppError('此操作仅限内部人员。',403);
 const directory=visibleCustomers(req,s,m);
 const source=await requireSource(directory,id);
 return {source,scope:{sourceId:source.id,customerAccountId:source.customerAccountId,teamId:directory.teamId}};
}

export async function srmGet(action:string,req:Request,s:State,m:Member){
 const q=new URL(req.url).searchParams;
 if(action==='srm-data')return supplierData(s,m);
 if(action==='srm-file')return externalPreview(s,m,q);
 const {scope}=await staffSource(req,s,m,q.get('sourceId'));
 if(action==='ie-srm-data')return staffData(s,m,scope);
 if(action==='ie-srm-file')return staffPreview(s,m,scope,q.get('fileId'));
 throw new AppError('接口不存在。',404);
}

export async function srmPost(action:string,req:Request,s:State,m:Member){
 if(action==='ie-srm-upload'){
  const form=await req.formData().catch(()=>{throw new AppError('请提供预览文件。');});
  const {source,scope}=await staffSource(req,s,m,form.get('sourceId'));
  return uploadPreview(s,m,scope,source.version,form.get('file'));
 }
 const body:unknown=await req.json().catch(()=>null);
 if(action==='srm-save'||action==='srm-submit')return saveQuote(s,m,body,action==='srm-submit');
 const {source,scope}=await staffSource(req,s,m,(body as {sourceId?:unknown}|null)?.sourceId);
 if(action==='ie-srm-draft')return saveStaffDraft(s,m,scope,body);
 if(action==='ie-srm-publish')return publish(s,m,scope,source,body);
 throw new AppError('接口不存在。',404);
}
