import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {QueryClient,QueryObserver} from '@tanstack/react-query';

const {outputFiles}=await build({entryPoints:['app/workspace-read-queue.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {WorkspaceReadQueue}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));

for(const action of ['data','data?scope=navigation','business-team-data']){
 const queue=new WorkspaceReadQueue(0);queue.setPage('personal-tasks');
 let release,signal;
 const pending=queue.read(':'+action,async current=>{signal=current;await new Promise(resolve=>release=resolve);return new Response('{"revision":1}',{headers:{'Content-Type':'application/json'}});});
 queue.setPage('ar-workspace');
 assert.equal(signal.aborted,false,'A shared '+action+' read must survive navigation');
 release();assert.deepEqual(await (await pending).json(),{revision:1});queue.clear();
}
{
 const queue=new WorkspaceReadQueue(0);queue.setPage('customer-projects');
 let release;
 const pending=queue.read(':customer-project-data',async()=>{await new Promise(resolve=>release=resolve);return new Response('{}',{headers:{'Content-Type':'application/json'}});});
 queue.setPage('personal-tasks');release();
 await assert.rejects(pending,error=>error.name==='AbortError','The previous page must still cancel its own list read');queue.clear();
}
console.log('PASS navigation keeps shared lightweight/full identity reads alive and cancels the previous page list');

{
 const queue=new WorkspaceReadQueue(0);
 queue.setScope('member-a:all');
 queue.setPage('imports');
 let release;
 const pending=queue.read(':data?includeAudit=0&scope=imports',async()=>{
  await new Promise(resolve=>release=resolve);
  return Response.json({imports:[{id:'old-batch'}]});
 });
 queue.setScope('member-a:team-b');
 release();
 await assert.rejects(pending,error=>error.name==='AbortError');
 queue.clear();
}
console.log('PASS changing teams drops late import history from the previous scope');

const policyBuild=await build({entryPoints:['app/workspace-query-policy.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {workspaceQueryPolicy,refreshWorkspaceQueries}=await import('data:text/javascript;base64,'+Buffer.from(policyBuild.outputFiles[0].text).toString('base64'));
const client=new QueryClient({defaultOptions:{queries:workspaceQueryPolicy}});
let navigationReads=0,fullReads=0;
await client.fetchQuery({queryKey:['workspace','full'],queryFn:async()=>{fullReads++;return {scope:'full'};}});
const observer=new QueryObserver(client,{queryKey:['workspace','navigation'],queryFn:async()=>({revision:++navigationReads})});
const stop=observer.subscribe(()=>{});
try{
 await observer.refetch();const initial=navigationReads;
 await refreshWorkspaceQueries(client,async()=>{});
 assert.equal(navigationReads,initial+1,'Manual refresh must reload the active scoped workspace query once');
 assert.equal(fullReads,1,'Manual refresh must not download the hidden full ledger');
}finally{stop();client.clear();}
console.log('PASS manual refresh updates the active navigation scope once without loading the hidden order scope');

await import('./workspace-start.mjs');
