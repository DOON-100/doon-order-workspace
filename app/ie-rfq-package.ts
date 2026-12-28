import type {RfqPack} from '@/lib/ie-source-rfq-export';
import {businessTeamFetch} from './business-team-client';
import {deskFilesAction,type DeskFileEntry} from './ie-desk-files';
import {request} from './workspace-request';

export type RfqFileSelection={vendor:string;files:DeskFileEntry[]};

export async function loadRfqPackages(sourceId:string,selections:RfqFileSelection[],signal:AbortSignal){
 const action=deskFilesAction(sourceId);
 const current:{items:DeskFileEntry[]}=await request(action,undefined,{signal});
 const available=new Map(current.items.map(file=>[file.id,file]));
 const chosen=new Map<string,DeskFileEntry>();
 let total=0;
 for(const {files} of selections)for(const file of files){
  const item=available.get(file.id);
  if(!item||item.version!==file.version||item.digest!==file.digest||item.size!==file.size||
   item.filename!==file.filename||item.area!==file.area||item.contentType!==file.contentType)
   throw Error('附件「'+file.filename+'」已变更或移除，请重新打开询价单核对。');
  total+=item.size;
  if(total>128*1024*1024)throw Error('资料包合计超过 128 MB，请分批下载。');
  chosen.set(item.id,item);
 }
 // 同一原件可以发给多家。按本款授权读取一次，只在各家勾选的包中使用。
 const contents=new Map<string,RfqPack['files'][number]>();
 for(const item of chosen.values()){
  signal.throwIfAborted();
  const response=await businessTeamFetch('/api/workspace/'+action+'&file='+encodeURIComponent(item.id),{signal,cache:'no-store'});
  if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]!==item.contentType)
   throw Error('附件「'+item.filename+'」读取失败，请核对文件和权限后重试。');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(!bytes.length||bytes.length!==item.size)throw Error('附件「'+item.filename+'」不完整，请重试。');
  contents.set(item.id,{name:item.filename,bytes});
 }
 return selections.map(({vendor,files})=>({vendor,files:files.map(f=>contents.get(f.id)!)}));
}
