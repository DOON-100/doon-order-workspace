import {DatabaseSync, backup} from 'node:sqlite';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash, randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {createReadStream,mkdirSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {createIeMailAdapter} from './ie-mail.mjs';
import {personnelTypeOf} from './personnel.mjs';

export const dataDir=path.resolve(process.env.DOON_DATA_DIR||'lan-data');
mkdirSync(dataDir,{recursive:true});
export const db=new DatabaseSync(path.join(dataDir,'workspace.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
db.exec(`CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_records_kind ON records(kind);
CREATE TABLE IF NOT EXISTS workspace_revision(id TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS transaction_guards(id TEXT PRIMARY KEY,valid INTEGER NOT NULL,CONSTRAINT revision_must_match CHECK(valid=1));
INSERT OR IGNORE INTO workspace_revision VALUES('main',0);
CREATE TABLE IF NOT EXISTS local_accounts(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,member_id TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,must_change INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS local_sessions(token_hash TEXT PRIMARY KEY,account_id TEXT NOT NULL,expires_at INTEGER NOT NULL,last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts(key TEXT PRIMARY KEY,failures INTEGER NOT NULL,until_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS local_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);

export const context=new AsyncLocalStorage();
// Identity is established by the local password/session handler, never by request headers.
export async function getChatGPTUser(){return context.getStore()?.identity||null;}
class Statement {
 constructor(sql,args=[]){this.sql=sql;this.args=args;}
 bind(...args){return new Statement(this.sql,args);}
 async first(){return db.prepare(this.sql).get(...this.args)||null;}
 async all(){return {results:db.prepare(this.sql).all(...this.args)};}
 async run(){return db.prepare(this.sql).run(...this.args);}
}
export function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const value=fn();db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}}
export function records(){return db.prepare('SELECT data FROM records ORDER BY rowid').all().map(r=>JSON.parse(r.data));}
// Yielding readers must not accumulate an unbounded number of full snapshots.
// Only member-only reads bypass this FIFO so enrollment stays responsive.
let snapshotReaders=0;
const snapshotWaiters=[];
async function acquireSnapshotReader(){
 if(snapshotReaders<2){snapshotReaders++;return;}
 await new Promise(resolve=>snapshotWaiters.push(resolve));
}
function releaseSnapshotReader(){const next=snapshotWaiters.shift();if(next)next();else snapshotReaders--;}
// No long-lived cursor/transaction crosses an await. snapshot() checks the
// workspace revision around all batches and retries a changed read, never a write.
// One indivisible legacy record may exceed the byte budget; it is preserved whole.
export async function readSnapshot(kinds,excludeAudit=false){
 if(kinds&&!kinds.length)return [];
 const bulk=!kinds||kinds.some(kind=>kind!=='member');
 if(bulk)await acquireSnapshotReader();
 try{return await readSnapshotBatches(kinds,excludeAudit);}finally{if(bulk)releaseSnapshotReader();}
}
async function readSnapshotBatches(kinds,excludeAudit){
 const usernames=new Map(db.prepare('SELECT member_id,username FROM local_accounts').all().map(a=>[a.member_id,a.username]));
 const items=[];let cursor;
 const filter=kinds?'kind IN ('+kinds.map(()=>'?').join(',')+')':excludeAudit?"kind!='audit'":null;
 const first=db.prepare('SELECT CAST(rowid AS TEXT) AS cursor,data FROM records'+(filter?' WHERE '+filter:'')+' ORDER BY rowid LIMIT 64');
 const next=db.prepare('SELECT CAST(rowid AS TEXT) AS cursor,data FROM records WHERE '+(filter?filter+' AND ':'')+'rowid>? ORDER BY rowid LIMIT 64');
 while(true){
  await yieldTurn();let count=0,bytes=0;
  // String cursors preserve negative, zero and full 64-bit SQLite rowids.
  for(const row of (cursor===undefined?first:next).iterate(...(kinds||[]),...(cursor===undefined?[]:[cursor]))){
   const item=JSON.parse(row.data);if(item.kind==='member'&&usernames.has(item.id))item.username=usernames.get(item.id);
   items.push(item);cursor=row.cursor;count++;bytes+=Buffer.byteLength(row.data);
   if(bytes>=1024*1024)break;
  }
  if(!count)return items;
 }
}
export function saveRecords(items){for(const item of items)db.prepare('INSERT INTO records VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,data=excluded.data').run(item.id,item.kind,JSON.stringify(item));db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'").run();}
export function memberFor(account){const row=account&&db.prepare("SELECT data FROM records WHERE id=? AND kind='member'").get(account.member_id);return row?{...JSON.parse(row.data),username:account.username}:null;}
function drawingRequesters(){
 return db.prepare("SELECT a.id,a.username,r.data FROM local_accounts a JOIN records r ON r.id=a.member_id AND r.kind='member'").all()
  .filter(row=>{const member=JSON.parse(row.data);return member.active&&member.userId===row.id&&personnelTypeOf(member)==='internal';})
  .map(row=>row.username).sort((a,b)=>a.localeCompare(b));
}
export function auditLocal(member,action,target){return {id:'audit_'+randomUUID(),kind:'audit',actorId:member.id,actor:member.name,action,targetId:target,source:'内网账号管理',createdAt:new Date().toISOString()};}
const objectDir=path.join(dataDir,'files');mkdirSync(objectDir,{recursive:true});
function objectName(key){return createHash('sha256').update(String(key)).digest('hex');}
function objectPath(key){return path.join(objectDir,objectName(key));}
// Server-only credentials: never included in the browser build or stored in business records.
const kingdeeReadonlyEnv=Object.fromEntries(['READONLY_ENABLED','SALES_WRITE_ENABLED','SUPPLIER_SYNC_ENABLED','PENDING_SYNC_ENABLED','CLIENT_ID','CLIENT_SECRET','INSTANCE_ID','ACCOUNT_ID'].map(key=>['DOON_KINGDEE_'+key,process.env['DOON_KINGDEE_'+key]]));
const mesReadonlyEnv=Object.fromEntries(['READONLY_ENABLED','BASE_URL','ACCESS_KEY_ID','ACCESS_KEY_SECRET','ALLOW_HTTP','WORKORDER_STATUSES','DEPARTMENT_ID','SHIFT_START','SHIFT_END','MEMBER_SCOPES','SYNC_ENABLED','SYNC_INTERVAL_SECONDS','HISTORY_START','PROCEDURE_HISTORY_START','RECENT_RECHECK_DAYS','ERROR_RECHECK_DAYS','HISTORY_BATCH_DAYS'].map(key=>['DOON_MES_'+key,process.env['DOON_MES_'+key]]));
export const env={...kingdeeReadonlyEnv,...mesReadonlyEnv,IE_MAIL:createIeMailAdapter(),DB:{prepare:sql=>new Statement(sql),drawingRequesters,readSnapshot,batch:async statements=>transaction(()=>statements.map(s=>db.prepare(s.sql).run(...s.args)))},BUCKET:{
 async delete(key){await fs.rm(objectPath(key),{force:true});},
 async put(key,value){const target=objectPath(key),temp=target+'.'+randomUUID()+'.tmp';const bytes=typeof value==='string'?Buffer.from(value):Buffer.from(value);await fs.writeFile(temp,bytes);await fs.rename(temp,target);},
 async get(key){try{const body=await fs.readFile(objectPath(key));return {body,json:async()=>JSON.parse(body.toString()),arrayBuffer:async()=>body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength)};}catch(e){if(e.code==='ENOENT')return null;throw e;}}
}};
const sha256Pattern=/^[0-9a-f]{64}$/i;
async function fileDigest(filename){
 const hash=createHash('sha256');
 let bytes=0;
 for await(const chunk of createReadStream(filename)){hash.update(chunk);bytes+=chunk.length;}
 return {bytes,sha256:hash.digest('hex')};
}

function addBackupReference(references,key,digest){
 if(typeof key!=='string'||!key)return;
 const name=objectName(key);
 const expected=typeof digest==='string'&&sha256Pattern.test(digest)?digest.toLowerCase():null;
 const previous=references.get(name);
 if(previous&&expected&&previous!==expected)throw new Error('备份中的原件引用摘要相互冲突');
 references.set(name,previous||expected);
}

function addBackupImage(references,key){
 if(typeof key!=='string'||!key)return;
 addBackupReference(references,key,/^acetate-image-([0-9a-f]{64})\.(?:png|jpg)$/.exec(key)?.[1]);
}

function addRecordBackupReferences(record,references,materialBatches){
 if(!record||typeof record!=='object')return;
 // These are persisted object keys. Other business fields named "key" are not objects.
 addBackupReference(references,record.fileKey,record.sha256||record.hash||record.sourceHash);
 addBackupReference(references,record.sourceFileKey,record.sourceSha256||record.sourceHash);
 addBackupReference(references,record.preparedFileKey,record.preparedSha256);
 addBackupReference(references,record.templateFileKey,record.templateBinding?.sourceHash);
 addBackupReference(references,record.resultFileKey,record.resultHash);
 addBackupReference(references,record.rowsKey,record.rowsHash);
 addBackupReference(references,record.rawKey,record.rawHash);
 addBackupReference(references,record.originalKey,record.sourceSha256);
 addBackupImage(references,record.imageKey);
 if(record.kind==='customer_price_archive'){
  for(const file of Object.values(record.files||{}))addBackupReference(references,file?.fileKey,file?.sha256);
 }
 const batches=record.kind==='acetate_material_catalog'&&Array.isArray(record.batches)?record.batches:record.kind==='acetate_material_batch'?[record]:[];
 for(const batch of batches){
  addBackupReference(references,batch?.key);
  if(typeof batch?.key==='string'&&batch.key)materialBatches.add(objectName(batch.key));
 }
}

async function readBackupSnapshot(filename){
 // Any journal change is confined to the backup so the snapshot stands on its own.
 const check=new DatabaseSync(filename);
 try{
  check.exec('PRAGMA journal_mode=DELETE');
  const result=check.prepare('PRAGMA integrity_check').all();
  if(result.length!==1||Object.values(result[0])[0]!=='ok')throw new Error('备份数据库完整性检查失败');
  const references=new Map(),materialBatches=new Set();
  const {count}=check.prepare('SELECT COUNT(*) AS count FROM records').get();
  let scanned=0;
  for(const {data} of check.prepare('SELECT data FROM records').iterate()){
   const record=JSON.parse(data);
   addRecordBackupReferences(record,references,materialBatches);
   if(record.kind==='audit'){
    addRecordBackupReferences(record.before,references,materialBatches);
    addRecordBackupReferences(record.after,references,materialBatches);
   }
   if(++scanned%256===0)await yieldTurn();
  }
  return {count,references,materialBatches};
 }finally{check.close();}
}

async function copyBackupObjects(directory,references,materialBatches){
 await fs.mkdir(directory);
 const copied=new Map();
 for(const entry of await fs.readdir(objectDir,{withFileTypes:true})){
  if(entry.name.endsWith('.tmp')&&entry.isFile())continue;
  if(!entry.isFile()||!/^[0-9a-f]{64}$/.test(entry.name))throw new Error('原件目录包含非对象文件');
  const source=path.join(objectDir,entry.name),target=path.join(directory,entry.name);
  let original;
  try{
   await fs.copyFile(source,target);
   original=await fileDigest(source);
  }catch(error){
   // A concurrent upload may remove a newly written object after its transaction was rolled back.
   if(error.code!=='ENOENT'||references.has(entry.name))throw error;
   await fs.rm(target,{force:true});
   continue;
  }
  const saved=await fileDigest(target);
  if(original.bytes!==saved.bytes||original.sha256!==saved.sha256)throw new Error('备份原件副本与存储对象不一致');
  copied.set(entry.name,saved);
 }
 for(const name of materialBatches){
  if(!copied.has(name))throw new Error('备份缺少数据库引用的原件');
  const rows=JSON.parse(await fs.readFile(path.join(directory,name),'utf8'));
  if(!Array.isArray(rows))throw new Error('备份的板料批次原件无法核验');
  for(const row of rows)addBackupImage(references,row?.imageKey);
 }
 for(const [name,digest] of references){
  const saved=copied.get(name);
  if(!saved)throw new Error('备份缺少数据库引用的原件');
  if(digest&&saved.sha256!==digest)throw new Error('备份原件与数据库保存的摘要不一致');
 }
 return [...copied].sort(([a],[b])=>a.localeCompare(b)).map(([name,value])=>({name,...value}));
}

export async function makeBackup(){
 const root=path.join(dataDir,'backups');
 const target=path.join(root,new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,6));
 await fs.mkdir(root,{recursive:true});
 const pending=await fs.mkdtemp(path.join(root,'.pending-'));
 try{
  const databaseFile=path.join(pending,'workspace.sqlite');
  await backup(db,databaseFile);
  const {count,references,materialBatches}=await readBackupSnapshot(databaseFile);
  // Copy after the online snapshot so every committed reference should have a stored object.
  const files=await copyBackupObjects(path.join(pending,'files'),references,materialBatches);
  const database=await fileDigest(databaseFile);
  const metadata={at:new Date().toISOString(),folder:target,integrity:'ok',records:count,files:files.length};
  const manifest={format:'doon-native-backup-v1',...metadata,database,files,verifiedReferences:references.size};
  await fs.writeFile(path.join(pending,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
  await fs.rename(pending,target);
  db.prepare("INSERT INTO local_meta VALUES('last_backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(metadata));
  return metadata;
 }finally{
  if(path.dirname(pending)===root&&path.basename(pending).startsWith('.pending-'))await fs.rm(pending,{recursive:true,force:true});
 }
}
