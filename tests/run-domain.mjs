import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

import * as XLSX from 'xlsx';
import {domainTests} from './helpers/domain-cases.mjs';
import {testPmc} from './pmc-cases.mjs';
import {testPmcImportDates} from './pmc-import-dates-cases.mjs';
const suite=process.argv[2];
assert(process.argv.length===3&&['projects','engineering','purchase','pmc','materials'].includes(suite),'Expected projects, engineering, purchase, pmc or materials');
let passed=0;
function pass(message){passed++;console.log('PASS '+message);}
async function check(test,context={}){
 const before=passed;
 await test({...context,pass});
 assert(passed>before,test.name+' executed no checks');
}

async function runApi(db,outfile){
 for(const file of (await fs.readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec(await fs.readFile('drizzle/'+file,'utf8'));
 function prepare(sql,args=[]){
  const stmt=db.prepare(sql);
  return {bind:(...values)=>prepare(sql,values),first:()=>stmt.get(...args)??null,all:()=>({results:stmt.all(...args)}),run:()=>stmt.run(...args)};
 }
 const files=new Map(),identity=new AsyncLocalStorage();
 const DB={prepare,async batch(rows){
  db.exec('BEGIN');
  try{const results=rows.map(row=>row.run());db.exec('COMMIT');return results;}
  catch(error){db.exec('ROLLBACK');throw error;}
 }};
 const BUCKET={put:async(key,data)=>files.set(key,data),get:async key=>files.has(key)?{body:files.get(key),json:async()=>JSON.parse(files.get(key))}:null};
 globalThis.__testIdentity=identity;globalThis.__testEnv={DB,BUCKET};
 await build({entryPoints:['app/api/workspace/[action]/route.ts'],outfile,bundle:true,format:'esm',platform:'node',packages:'external',alias:{'@':process.cwd()},plugins:[{
  name:'synthetic-workspace',setup(b){
   b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'synthetic'}));
   b.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'export const env=globalThis.__testEnv;export async function getChatGPTUser(){return globalThis.__testIdentity.getStore()??null}'}));
  }
 }]});
 const api=await import(pathToFileURL(outfile).href);
 const member=username=>({userId:'test_'+username,username,email:username+'@test.invalid',displayName:'合成'+username});
 const admin=member('admin'),sales=member('sales'),clerk=member('clerk');
  function call(action,body,user=admin,method=body===undefined?'GET':'POST'){
    const req=new Request('https://synthetic.invalid/api/workspace/'+action,{method,...(body instanceof FormData?{body}:
      {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
    return identity.run(user,()=>api[method==='HEAD'?'GET':method](req,{params:Promise.resolve({action:action.split('?')[0]})}));
  }
  async function ok(...args){
    const res=await call(...args),result=await res.json();
    assert.equal(res.status,200,JSON.stringify(result));return result;
  }
  const harness={admin,ok,call,state:()=>ok('data'),pass,
    rawRecords:()=>db.prepare('SELECT data FROM records ORDER BY rowid').all().map(r=>JSON.parse(r.data)),
    rawInsert:r=>db.prepare('INSERT INTO records (id,kind,data) VALUES (?,?,?)').run(r.id,r.kind,JSON.stringify(r)),
    rawUpdate:r=>db.prepare('UPDATE records SET data=? WHERE id=? AND kind=?').run(JSON.stringify(r),r.id,r.kind)};
 await ok('enroll',{});
 if(suite==='projects'||suite==='engineering'){
  for await(const {test} of domainTests(suite))await check(test,harness);
  return;
 }
 for(const user of [sales,clerk]){
  await ok('member',{name:user.displayName,email:user.email,role:user.username,customers:[],active:true});
  await ok('enroll',{},user);
 }
 if(suite==='purchase'){
  const data={...harness,api,identity,clerk,files};
  for await(const {name,test} of domainTests('purchasing')){
   await check(test,name==='purchase'?{ok,call,sales}:data);
   if(name==='purchase')harness.rawInsert({id:'synthetic_control',kind:'order',orderNo:'SYN-CONTROL',customer:'SYN-OTHER',ownerUsername:'',version:1,quantity:1,extra:{}});
  }
  return;
 }
 const upload=(bytes,name)=>{
  const form=new FormData();
  form.set('file',new File([bytes],name));
  return form;
 };
 const original=(bytes,mode='active',name='合成原表.xlsx')=>{
  const form=upload(bytes,name);
  form.set('mode',mode);
  return ok('ledger-preview',form);
 };
 async function preview(rows,type='orders',user=admin,bytes){
  if(!bytes){
   const book=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),'订单');
   bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
  }
  const form=upload(bytes,type+'.xlsx');
  form.set('type',type);
  form.set('mapping',JSON.stringify((await ok('inspect',form,user)).mapping));
  return ok('preview',form,user);
 }
 const context={ok,call,admin,clerk,sales,state:()=>ok('data'),original,preview};
 await check(testPmcImportDates,context);
 await check(testPmc,context);
}

if(suite==='materials'){
 for await(const {test} of domainTests('materials'))await check(test);
}else{
 await fs.mkdir('test-output',{recursive:true});
 const dir=await fs.mkdtemp(path.resolve('test-output',suite+'-')),outfile=path.join(dir,'api.mjs');
 const db=new DatabaseSync(':memory:');
 try{await runApi(db,outfile);}
 finally{db.close();delete globalThis.__testIdentity;delete globalThis.__testEnv;await fs.rm(outfile,{force:true});await fs.rmdir(dir);}
}
console.log(suite+' · '+passed+' checks passed.');
