import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import * as XLSX from 'xlsx';

// Use the real route and revision CHECK with isolated synthetic records and objects.
const db=new DatabaseSync(':memory:');
db.exec(await fs.readFile('drizzle/0000_skinny_maria_hill.sql','utf8'));
class Statement{
 constructor(sql,args=[]){this.sql=sql;this.args=args;}
 bind(...args){return new Statement(this.sql,args);}
 async first(){return db.prepare(this.sql).get(...this.args)||null;}
 async all(){return {results:db.prepare(this.sql).all(...this.args)};}
 async run(){return db.prepare(this.sql).run(...this.args);}
}

const existingKey='synthetic-existing-original',files=new Map([[existingKey,Buffer.from('unchanged original')]]);
const puts=[],deletions=[];
let outcome='ok',failPutAfter=0,failDelete=false;
const identity={userId:'synthetic-publication-admin',email:'publication@test.invalid'};
globalThis.__publicationIdentity=identity;
globalThis.__publicationEnv={
 DB:{prepare:sql=>new Statement(sql),async batch(statements){
  if(outcome==='conflict')db.exec("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'");
  db.exec('BEGIN');
  let result;
  try{
   result=statements.map(statement=>db.prepare(statement.sql).run(...statement.args));
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  if(outcome==='lost-reply')throw new Error('Synthetic database acknowledgement was lost');
  return result;
 }},
 BUCKET:{async put(key,bytes){
  puts.push(key);
  files.set(key,Buffer.from(bytes));
  if(failPutAfter>0&&--failPutAfter===0)throw new Error('Synthetic object upload reply was lost');
 },async delete(key){
  deletions.push(key);
  if(failDelete)throw new Error('Synthetic object removal was unavailable');
  files.delete(key);
 }},
};

const root=path.resolve('test-output');
await fs.mkdir(root,{recursive:true});
const dir=await fs.mkdtemp(path.join(root,'workspace-object-publication-'));
const outfile=path.join(dir,'api.mjs');
try{
 await build({entryPoints:['app/api/workspace/[action]/route.ts'],outfile,bundle:true,format:'esm',platform:'node',packages:'external',alias:{'@':process.cwd()},plugins:[{
  name:'publication-test-bindings',setup(plugin){
   plugin.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'test'}));
   plugin.onResolve({filter:/chatgpt-auth$/},()=>({path:'identity',namespace:'test'}));
   plugin.onLoad({filter:/.*/,namespace:'test'},args=>({contents:args.path==='env'?'export const env=globalThis.__publicationEnv':'export const getChatGPTUser=async()=>globalThis.__publicationIdentity'}));
  },
 }]});
 const {POST}=await import(pathToFileURL(outfile).href);
 function post(action,body){
  const form=body instanceof FormData;
  return POST(new Request(`https://publication.test/api/workspace/${action}`,{method:'POST',headers:form?{}:{'Content-Type':'application/json'},body:form?body:JSON.stringify(body)}),{params:Promise.resolve({action})});
 }
 const insert=record=>db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)').run(record.id,record.kind,JSON.stringify(record));
 const records=()=>db.prepare('SELECT data FROM records ORDER BY id').all().map(row=>JSON.parse(row.data));
 const customer='synthetic-customer',project='synthetic-project',lineId='synthetic-order',pdf='%PDF-1.7\nsynthetic attachment';
 insert({id:'synthetic-admin',kind:'member',...identity,name:'合成测试账号',role:'admin',active:true,customers:[]});
 insert({id:customer,kind:'customer_account',customer:'合成客户',customerCode:'SYN-CUSTOMER',active:true});
 insert({id:project,kind:'customer_project',customerId:customer,status:'active'});
 insert({id:lineId,kind:'order',customer:'合成客户',orderNo:'SYN-ORDER',quantity:10,lifecycle:'active',version:1});
 insert({id:'synthetic-existing-attachment',kind:'attachment',lineId,fileKey:existingKey});
 const file=(filename,bytes,fields={})=>{
  const form=new FormData();
  for(const [key,value] of Object.entries(fields))form.set(key,value);
  form.set('file',new File([bytes],filename));
  return form;
 };
 const book=XLSX.utils.book_new(),sheet={'!ref':'A1:DH4'};
 for(const [cell,value] of Object.entries({I3:'订单号',M3:'订单数量',BF3:'包装入仓数量',I4:'SYN-LEDGER',C4:'合成客户',M4:5,BF4:0})){
  sheet[cell]={t:typeof value==='number'?'n':'s',v:value};
 }
 XLSX.utils.book_append_sheet(book,sheet,'动态表');
 const ledgerBytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
 const ledger=()=>file('synthetic-ledger.xlsx',ledgerBytes);
 const projectFile=()=>file('synthetic-original.msg',pdf,{projectId:project,category:'original-communication'});
 async function rejected(action,body,objectCount,{status=409}={}){
  const beforeRecords=records(),beforeFiles=new Map(files),putStart=puts.length,deleteStart=deletions.length;
  const response=await post(action,body);
  assert.equal(response.status,status,await response.text());
  assert.equal(puts.length-putStart,objectCount,`${action} put count`);
  assert.deepEqual(deletions.slice(deleteStart),puts.slice(putStart),`${action} must clean only attempted objects`);
  assert.deepEqual(files,beforeFiles,`${action} must preserve all earlier objects`);
  assert.deepEqual(records(),beforeRecords,`${action} must preserve database records`);
 }

 outcome='conflict';
 await rejected('attachment',file('synthetic-order.pdf',pdf,{lineId}),1);
 const orderCsv='订单号,客户,图纸编号,色号,镜片类型,订单数量\nSYN-IMPORT,合成客户,SYN-DRAWING,01,白片,10';
 const mapping=JSON.stringify({orderNo:'订单号',customer:'客户',drawing:'图纸编号',color:'色号',lens:'镜片类型',quantity:'订单数量'});
 await rejected('preview',file('synthetic-order.csv',orderCsv,{type:'orders',mapping}),1);
 await rejected('export',{type:'summary'},1);
 await rejected('customer-project-attachment',projectFile(),1);
 await rejected('receipt-photo',file('synthetic-receipt.pdf',pdf),1);
 await rejected('ledger-preview',ledger(),2);

 outcome='ok';
 failPutAfter=2;
 await rejected('ledger-preview',ledger(),2,{status:500});
 const successful=await post('customer-project-attachment',projectFile());
 assert.equal(successful.status,200,await successful.text());
 const published=records().find(record=>record.kind==='customer_project_attachment');
 assert.equal(files.get(published.fileKey).toString(),pdf);

 outcome='lost-reply';
 const deletedBefore=deletions.length;
 const unknown=await post('attachment',file('synthetic-unknown.pdf',pdf,{lineId}));
 assert.equal(unknown.status,500);
 const committed=records().find(record=>record.filename==='synthetic-unknown.pdf');
 assert.equal(files.get(committed.fileKey).toString(),pdf);
 assert.equal(deletions.length,deletedBefore);

 outcome='conflict';
 failDelete=true;
 const beforeFailedCleanup=records();
 const conflict=await post('attachment',file('synthetic-cleanup-error.pdf',pdf,{lineId}));
 assert.equal(conflict.status,409);
 assert.match((await conflict.json()).error,/本次未写入/);
 assert.equal(deletions.at(-1),puts.at(-1));
 assert.deepEqual(records(),beforeFailedCleanup);
 assert.equal(files.get(existingKey).toString(),'unchanged original');
 console.log('PASS workspace object publication: rollback cleanup, partial upload, successful publication, ambiguous commit and cleanup failure');
}finally{
 db.close();
 await fs.rm(outfile,{force:true});
 await fs.rmdir(dir);
}
