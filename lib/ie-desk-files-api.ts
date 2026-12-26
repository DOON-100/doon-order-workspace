import {z} from 'zod';
import {all,newId,now,type Member,type State,type Entity} from './domain';
import {businessTeamHeader} from './business-team-scope';
import {requireSource,visibleCustomers} from './ie-quote-source-api';
import {sourceDraftContext} from './ie-quote-source-draft';
import {validateIeAttachment} from './ie-quote-attachments';
import {AppError,audit,bucket,commit,json} from './store';
import {publishWithNewObjects} from './workspace-object-publication';
import {sha256Hex,sha256Json} from './sha256';
import type {IeQuoteSource} from './ie-quote-source';

const area=z.enum(['art','cad','color','plate','labor','out','mat','inquiry']);
type Entry=Entity&{
 kind:'ie_desk_file';sourceId:string;sourceVersion:number;sourceSha:string;customerAccountId:string;
 area:z.infer<typeof area>;filename:string;fileKey:string;contentType:string;digest:string;size:number;
 note:string;author:string;createdAt:string;removed:boolean;version:number;operation:string;
};
export function filesFor(s:State,source:IeQuoteSource){
 return (all(s,'ie_desk_file') as Entry[]).filter(r=>r.sourceId===source.id&&r.customerAccountId===source.customerAccountId&&
  r.sourceVersion===source.version&&r.sourceSha===source.sha256&&!r.removed);
}
const presented=(r:Entry)=>({id:r.id,filename:r.filename,area:r.area,note:r.note,author:r.author,contentType:r.contentType,
 createdAt:r.createdAt,size:r.size,version:r.version,digest:r.digest});
export async function readDeskFiles(req:Request,s:State,m:Member){
 const params=new URL(req.url).searchParams;
 const source=await requireSource(visibleCustomers(req,s,m),params.get('id'));
 const files=filesFor(s,source);
 if(!params.has('file'))return json({items:files.map(presented)});
 const item=files.find(f=>f.id===params.get('file'));
 if(!item)throw new AppError('该款色下没有此附件。',404);
 const object=await bucket().get(item.fileKey);
 if(!object)throw new AppError('附件不存在。',404);
 const bytes=await new Response(object.body).arrayBuffer();
 if(bytes.byteLength!==item.size||await sha256Hex(bytes)!==item.digest)throw new AppError('附件完整性核对失败。',409);
 return new Response(bytes,{headers:{'Cache-Control':'private, no-store','Content-Type':item.contentType,
  'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',Vary:businessTeamHeader,
  'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(item.filename).replaceAll("'","%27")}});
}
export async function saveDeskFiles(req:Request,s:State,m:Member){
 const form=await req.formData().catch(()=>null);
 if(!form)throw new AppError('请提供图纸或凭证资料。');
 const customers=visibleCustomers(req,s,m);
 const source=await requireSource(customers,form.get('id'));
 const context=await sourceDraftContext(s,m,customers.teamId,source);
 if(context.basisKey!==form.get('basisKey'))throw new AppError('资料已变更，请刷新。',409);
 const selected=area.safeParse(form.get('area'));
 const note=String(form.get('note')??'').trim();
 if(!selected.success||note.length>1000)throw new AppError('请检查附件类别和备注长度。');
 const fileArea=selected.data;
 const existing=filesFor(s,source);
 if(form.has('remove')){
  const target=existing.find(r=>r.id===form.get('remove')&&r.area===fileArea);
  if(!target||String(target.version)!==form.get('version'))throw new AppError('附件已变化，请刷新后再移除。',409);
  const next={...target,removed:true,version:target.version+1};
  await commit(s.revision,[next,audit(m,next,{version:target.version},'移除报价资料关联','报价工作台',{version:next.version})]);
  return json({items:existing.filter(r=>r!==target).map(presented)});
 }
 const files=form.getAll('file');
 if(!files.length||files.length>12)throw new AppError('请选择 1 至 12 份附件。');
 const records:Entry[]=[],objects:{key:string;bytes:ArrayBuffer}[]=[];
 let total=0;
 for(const file of files){
  if(typeof file==='string'||file.size===0||(total+=file.size)>10*1024*1024)throw new AppError('每批附件须非空且合计不超过 10 MB。');
  const bytes=await file.arrayBuffer(),view=new Uint8Array(bytes);
  let meta;
  if(fileArea==='cad'&&/\.(dxf|dwg)$/i.test(file.name)||fileArea==='art'&&/\.dxf$/i.test(file.name)){
   const head=new TextDecoder().decode(view.slice(0,10000));
   if(/[\\/\x00-\x1f]/.test(file.name)||file.name.length>160||!(/\.dwg$/i.test(file.name)?/^AC10\d\d/.test(head):/\bSECTION\s+2\s+(HEADER|ENTITIES|TABLES|CLASSES|BLOCKS)\b/i.test(head)))
    throw new AppError('请核对 CAD 文件内容。');
   meta={filename:file.name,contentType:'application/octet-stream'};
  }else meta=validateIeAttachment(view,file.name,file.type);
  const digest=await sha256Hex(bytes);
  const operation=await sha256Json([fileArea,digest,meta.filename,note]);
  if([...existing,...records].some(r=>r.operation===operation))continue;
  const key=newId('desk_original');
  records.push({id:newId('desk_file'),kind:'ie_desk_file',sourceId:source.id,sourceVersion:source.version,sourceSha:source.sha256,
   customerAccountId:source.customerAccountId,area:fileArea,...meta,digest,size:file.size,fileKey:key,author:m.name,
   createdAt:now(),note,removed:false,version:1,operation});
  objects.push({key,bytes});
 }
 if(records.length)await publishWithNewObjects(bucket(),objects,()=>commit(s.revision,[...records,
  ...records.map(r=>audit(m,r,null,'添加报价资料','报价工作台',{area:r.area,version:1,digest:r.digest}))]));
 return json({items:[...existing,...records].map(presented)});
}
