import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const parent=path.resolve('test-output');
await fs.mkdir(parent,{recursive:true});
const directory=await fs.mkdtemp(path.join(parent,'native-backup-integrity-'));
process.env.DOON_DATA_DIR=directory;
const {db,env,saveRecords,makeBackup}=await import('./runtime.mjs');
const sha=value=>createHash('sha256').update(value).digest('hex');
const backs=path.join(directory,'backups');
const copyFile=fs.copyFile;
const objectPath=key=>path.join(directory,'files',sha(key));
const lastBackup=()=>JSON.parse(db.prepare("SELECT value FROM local_meta WHERE key='last_backup'").get().value);

try{
 const key='synthetic-invoice-original',bytes=Buffer.from('synthetic original');
 const legacyKey='synthetic-legacy-original';
 const batchKey='synthetic-material-batch',image=Buffer.from('synthetic board-colour evidence');
 const imageKey='acetate-image-'+sha(image)+'.png';
 await env.BUCKET.put(key,bytes);
 await env.BUCKET.put(legacyKey,'synthetic legacy bytes');
 await env.BUCKET.put(batchKey,JSON.stringify([{imageKey}]));
 await env.BUCKET.put(imageKey,image);
 await fs.writeFile(objectPath(key)+'.synthetic.tmp','still being uploaded');
 saveRecords([
  {id:'a1',kind:'ar_invoice_attachment',fileKey:key,hash:sha(bytes)},
  {id:'a2',kind:'attachment',fileKey:legacyKey},
  {id:'m1',kind:'acetate_material_catalog',batches:[{key:batchKey}]},
 ]);

 let inserted=false;
 fs.copyFile=async (source,destination)=>{
  if(!inserted){
   inserted=true;
   saveRecords([{id:'late',kind:'order'}]);
  }
  return copyFile(source,destination);
 };
 const result=await makeBackup();
 fs.copyFile=copyFile;
 assert.equal(result.records,3);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records').get().n,4);
 const snapshotFile=path.join(result.folder,'workspace.sqlite');
 const snapshot=new DatabaseSync(snapshotFile,{readOnly:true});
 assert.equal(snapshot.prepare('SELECT COUNT(*) AS n FROM records').get().n,3);
 snapshot.close();
 const manifest=JSON.parse(await fs.readFile(path.join(result.folder,'manifest.json'),'utf8'));
 assert.equal(manifest.format,'doon-native-backup-v1');
 assert.equal(manifest.verifiedReferences,4);
 assert.equal(manifest.database.sha256,sha(await fs.readFile(snapshotFile)));
 assert.equal(manifest.files.length,4);
 assert.deepEqual(manifest.files.find(file=>file.name===sha(key)),{name:sha(key),bytes:bytes.length,sha256:sha(bytes)});
 assert.equal(manifest.files.find(file=>file.name===sha(legacyKey)).sha256,sha('synthetic legacy bytes'));
 assert.equal(lastBackup().folder,result.folder);

 // A missing referenced original must not publish a new success or remove older backups.
 await env.BUCKET.delete(imageKey);
 await assert.rejects(makeBackup(),/缺少数据库引用的原件/);
 await env.BUCKET.put(imageKey,image);
 await env.BUCKET.put(key,'synthetic corrupt original');
 await assert.rejects(makeBackup(),/与数据库保存的摘要不一致/);
 await env.BUCKET.put(key,bytes);
 fs.copyFile=async (source,destination)=>{
  await copyFile(source,destination);
  if(source===objectPath(key))await fs.writeFile(destination,'synthetic copy corruption');
 };
 await assert.rejects(makeBackup(),/副本与存储对象不一致/);
 assert.deepEqual(lastBackup(),result);
 assert.deepEqual(await fs.readdir(backs),[path.basename(result.folder)]);
 assert.equal(sha((await env.BUCKET.get(key)).body),sha(bytes));
 console.log('PASS native online backup verifies snapshot counts, original references, SHA-256 manifests, and failure leaves the last verified backup intact');
}finally{
 fs.copyFile=copyFile;
 db.close();
 if(path.dirname(directory)===parent&&path.basename(directory).startsWith('native-backup-integrity-'))await fs.rm(directory,{recursive:true,force:true});
}
