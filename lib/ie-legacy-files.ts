import {businessTeamHeader} from './business-team-scope';
import {all,clean,newId,type Entity,type State} from './domain';
import {validateIeAttachment} from './ie-quote-attachments';
import type {IeQuoteSource} from './ie-quote-source';
import {IE_TEMPLATE_MAX_BYTES} from './ie-quote-workbook';
import {sha256Hex} from './sha256';
import {AppError,bucket} from './store';
import {publishWithNewObjects} from './workspace-object-publication';

type Artwork={bytes:Uint8Array;box:number[]};
type Attributes=Record<string,string>;
type Entries=Record<string,Uint8Array>;
type LegacyWorkbookRecord=Entity&{
 kind:'ie_legacy_workbook';sourceIds:string[];customerAccountId:string;
 sourceFileKey:string;sourceSha256:string;filename:string;size:number;
};

// 只检查已通过 readIeWorkbookArchive 校验的包内关系。存在多个候选时保留原件，避免误配彩图。
function tags(entries:Entries,path:string,name:string){
 const rows:Attributes[]=[];
 const bytes=entries[path];
 if(!bytes)return rows;
 const xml=new TextDecoder().decode(bytes);
 if(xml.includes('<!--')||xml.includes('<![CDATA['))return rows;
 const pattern=new RegExp('<(?:[\\w.-]+:)?'+name+'(?=[\\s/>])[^<>]*>','g');
 for(const [tag] of xml.matchAll(pattern)){
  if(rows.length>=1024||tag.length>8192)return [];
  rows.push(Object.fromEntries([...tag.matchAll(/\s([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
   .map(match=>[match[1],match[2]??match[3]])));
 }
 return rows;
}

function target(rels:Attributes[],id:string,type:'worksheet'|'drawing'|'image'){
 if(!id)return;
 const links=rels.filter(row=>row.Id===id);
 if(links.length!==1)return;
 const link=links[0];
 if(!link.Type?.endsWith('/'+type)||link.TargetMode!==undefined&&link.TargetMode!=='Internal')return;
 const path=link.Target??'';
 const relative=type==='worksheet'?path:path.startsWith('../')?path.slice(3):'';
 const part=path.startsWith('/xl/')?path.slice(1):'xl/'+relative;
 if(type==='worksheet'&&/^xl\/worksheets\/[\w.-]+\.xml$/.test(part)||
    type==='drawing'&&/^xl\/drawings\/[\w.-]+\.xml$/.test(part)||
    type==='image'&&/^xl\/media\/[\w.-]+\.png$/i.test(part))return part;
}

function relationships(entries:Entries,part:string){
 return tags(entries,part.replace(/\/([^/]+)$/,'/_rels/$1.rels'),'Relationship');
}

export function readLegacyArtwork(entries:Entries,sources:readonly IeQuoteSource[]){
 const result=new Map<number,Artwork>();
 const sheets=tags(entries,'xl/workbook.xml','sheet'),rels=relationships(entries,'xl/workbook.xml');
 const entities:Record<string,string>={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'};
 let remaining=40*1024*1024;
 for(const source of sources){
  const sheet=sheets[source.sheetIndex-1];
  if(!sheet?.name||clean(sheet.name.replace(/&(amp|quot|apos|lt|gt);/g,(_,key)=>entities[key]))!==clean(source.sheet))continue;
  const page=target(rels,sheet['r:id'],'worksheet');
  if(!page)continue;
  const drawings=tags(entries,page,'drawing');
  if(drawings.length!==1)continue;
  const drawing=target(relationships(entries,page),drawings[0]['r:id'],'drawing');
  if(!drawing||tags(entries,drawing,'pic').length!==1)continue;
  const images=tags(entries,drawing,'blip');
  if(images.length!==1||images[0]['r:link']!==undefined)continue;
  const file=target(relationships(entries,drawing),images[0]['r:embed'],'image');
  const bytes=file&&entries[file];
  if(!bytes||bytes.length>remaining)continue;
  remaining-=bytes.length;
  try{validateIeAttachment(bytes,'artwork.png','image/png');}
  catch(error){if(error instanceof AppError)continue;throw error;}
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const width=header.getUint32(16),height=header.getUint32(20);
  if(width>20000||height>20000)continue;
  result.set(source.sheetIndex,{bytes,box:[0,0,width,height,width,height]});
 }
 return result;
}

export function validLegacyFilename(name:unknown):name is string{
 return typeof name==='string'&&name.length<=255&&/^[^\\/:\u0000-\u001f\u007f]+\.xlsx$/i.test(name);
}

function matchingSheet(source:IeQuoteSource){
 return Number.isSafeInteger(source.sheetIndex)&&source.sheetIndex>0&&
  source.id==='ie_source_'+source.sha256+'_'+source.sheetIndex;
}

function validWorkbook(row:Entity,source:IeQuoteSource):row is LegacyWorkbookRecord{
 const key=typeof row.sourceFileKey==='string'&&/^ie-legacy-workbook\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/([a-f0-9]{64})\.xlsx$/.exec(row.sourceFileKey);
 return !!key&&key[1]===source.sha256&&row.sourceSha256===source.sha256&&
  !!source.customerAccountId&&row.customerAccountId===source.customerAccountId&&
  Number.isSafeInteger(row.size)&&row.size>0&&row.size<=IE_TEMPLATE_MAX_BYTES&&
  validLegacyFilename(row.filename)&&Array.isArray(row.sourceIds);
}

export function legacyWorkbookFor(s:State,source:IeQuoteSource):LegacyWorkbookRecord|undefined{
 if(!matchingSheet(source))return;
 const matches=all(s,'ie_legacy_workbook').filter(row=>Array.isArray(row.sourceIds)&&row.sourceIds.includes(source.id));
 if(matches.length===1&&validWorkbook(matches[0],source))return matches[0];
}

async function verifiedWorkbook(row:LegacyWorkbookRecord){
 const object=await bucket().get(row.sourceFileKey);
 if(!object)throw new AppError('旧报价原件暂不可用。',404);
 const size=ArrayBuffer.isView(object.body)?object.body.byteLength:object.size;
 if(size!==undefined&&size!==row.size)throw new AppError('旧报价原件大小不符。',409);
 const bytes=await new Response(object.body).arrayBuffer();
 if(bytes.byteLength!==row.size||await sha256Hex(bytes)!==row.sourceSha256)
  throw new AppError('旧报价原件完整性校验失败。',409);
 return bytes;
}

export async function legacyWorkbookResponse(s:State,source:IeQuoteSource){
 const row=legacyWorkbookFor(s,source);
 if(!row)throw new AppError('当前来源没有匹配的旧报价原件。',404);
 const filename=encodeURIComponent(row.filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
 return new Response(await verifiedWorkbook(row),{headers:{
  'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'Content-Disposition':"attachment; filename*=UTF-8''"+filename,
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin','Vary':businessTeamHeader
 }});
}

export async function publishLegacyFiles<T>(bytes:Uint8Array,sources:readonly IeQuoteSource[],artwork:Map<number,Artwork>,
 publish:(records:Entity[])=>Promise<T>,s:State):Promise<T>{
 if(!sources.length)return publish([]);
 const source=sources[0],sourceIds=sources.map(row=>row.id);
 if(!bytes.length||bytes.length>IE_TEMPLATE_MAX_BYTES||!validLegacyFilename(source.filename)||!source.customerAccountId||
    new Set(sourceIds).size!==sourceIds.length||sources.some(row=>row.customerAccountId!==source.customerAccountId||
     row.version!==1||row.filename!==source.filename||row.sha256!==source.sha256||!matchingSheet(row)))
  throw new AppError('旧报价原件和工作表关联无效，请重新预检。',409);
 const workbook=new Uint8Array(bytes).buffer;
 if(await sha256Hex(workbook)!==source.sha256)throw new AppError('旧报价原件已变化，请重新预检。',409);
 // 分次导入共用已有对象，新增独立的来源关联。回滚只清理本次上传的唯一对象。
 const prior=all(s,'ie_legacy_workbook').filter(row=>row.sourceSha256===source.sha256);
 const importId=crypto.randomUUID();
 const objects:{key:string;bytes:ArrayBuffer}[]=[];
 let sourceFileKey='ie-legacy-workbook/'+importId+'/'+source.sha256+'.xlsx';
 for(const row of prior){
  if(!validWorkbook(row,source)||row.size!==bytes.length||row.sourceFileKey!==prior[0].sourceFileKey||
     sourceIds.some(id=>row.sourceIds.includes(id)))
   throw new AppError('旧报价原件已有不同的客户或工作表关联，请重新预检。',409);
  if(row===prior[0]){
   await verifiedWorkbook(row);
   sourceFileKey=row.sourceFileKey;
  }
 }
 if(!prior.length)objects.push({key:sourceFileKey,bytes:workbook});
 const record:LegacyWorkbookRecord={id:newId('ie_legacy_workbook'),kind:'ie_legacy_workbook',sourceIds,sourceFileKey,
  sourceSha256:source.sha256,filename:source.filename,customerAccountId:source.customerAccountId,size:bytes.length};
 const records:Entity[]=[record];
 for(const row of sources){
  const image=artwork.get(row.sheetIndex);
  if(!image)continue;
  const data=new Uint8Array(image.bytes).buffer,sha256=await sha256Hex(data);
  const fileKey='ie-quote-artwork/'+row.id+'/'+importId+'/'+sha256+'.png';
  objects.push({key:fileKey,bytes:data});
  records.push({id:'ie_art_'+row.id,kind:'ie_quote_source_artwork',importId,sourceId:row.id,sourceVersion:row.version,
   customerAccountId:row.customerAccountId,sourceSha256:row.sha256,sheetIndex:row.sheetIndex,fileKey,sha256,box:image.box});
 }
 return publishWithNewObjects(bucket(),objects,()=>publish(records));
}
