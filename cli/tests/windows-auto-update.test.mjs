import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {root,temporary,token,user} from './helpers.mjs';
import {inventory} from '../scripts/package-windows.mjs';
import {StateStore,windowsCodec} from '../dist/state.js';
import {version} from '../dist/catalog.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('installed whoami returns before background HTTPS update and next invocation runs the new CLI',
  {skip:process.platform!=='win32'||process.arch!=='x64',timeout:150000},async t=>{
  const dir=await temporary(),cli=path.join(root,'cli'),home=path.join(dir,'state'),install=path.join(dir,'installed');
  const stage=path.join(dir,'package'),entry=path.join(install,'bin','doon.cmd');
  const cert=path.join(dir,'loopback.pem'),key=path.join(dir,'loopback.key');
  const env={...process.env,DOON_CLI_HOME:home,LOCALAPPDATA:path.join(dir,'appdata'),TEST_ENTRY:entry};
  for(const name of ['NODE_OPTIONS','NODE_PATH','NODE_TLS_REJECT_UNAUTHORIZED','NODE_USE_ENV_PROXY','DOON_CLI_AUTO_UPDATE'])delete env[name];
  const run=(exe,args)=>promisify(execFile)(exe,args,{cwd:dir,env,windowsHide:true,timeout:45000,maxBuffer:4*1024*1024});
  const ps=args=>run(path.join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',...args]);
  const invoke=async command=>{
    const {stdout,stderr}=await ps(['-Command','& $env:TEST_ENTRY '+command+'; exit $LASTEXITCODE']);
    assert.equal(stderr,'');
    return stdout.trim();
  };

  // Only the isolated CLI processes trust this fixture. No system certificate store changes.
  const gitOpenSSL=path.join(env.ProgramFiles,'Git/usr/bin/openssl.exe');
  const openssl=await fs.access(gitOpenSSL).then(()=>gitOpenSSL,()=> 'openssl.exe');
  await fs.writeFile(path.join(dir,'openssl.cnf'),'[req]\ndistinguished_name=dn\n[dn]\n');
  await run(openssl,['req','-config','openssl.cnf','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert]);
  env.NODE_EXTRA_CA_CERTS=cert;
  const paths=[],cookie='doon_employee_cli_session='+token;
  let release,archive,unblock;
  const gate=new Promise(resolve=>{unblock=resolve;});
  const server=https.createServer({cert:await fs.readFile(cert),key:await fs.readFile(key)},async(req,res)=>{
    paths.push(req.url);
    if(req.headers.cookie!==cookie||req.method!=='GET'){res.writeHead(401).end();return;}
    if(req.url==='/api/cli-update/package'){
      res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(archive);
      return;
    }
    if(req.url==='/api/cli-update/latest')await gate;
    else if(req.url!=='/api/auth/session'){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(req.url==='/api/auth/session'?{user}:release));
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(async()=>{unblock();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  const origin='https://127.0.0.1:'+server.address().port;
  const store=new StateStore(home,windowsCodec);
  await store.setup(origin,false);
  await store.saveSession({origin,cookie,username:user.username,expiresAt:Date.now()+3600000});
  const hashes=()=>Promise.all(['config.json','session.dpapi'].map(async name=>sha(await fs.readFile(path.join(home,name)))));
  const before=await hashes();

  await fs.mkdir(stage);
  await fs.cp(path.join(cli,'dist'),path.join(stage,'dist'),{recursive:true});
  await fs.cp(path.join(cli,'node_modules/commander'),path.join(stage,'node_modules/commander'),{recursive:true});
  await fs.copyFile(process.execPath,path.join(stage,'node.exe'));
  for(const name of ['install.ps1','update.ps1','doon.cmd'])await fs.copyFile(path.join(cli,'windows',name),path.join(stage,name));
  const pkg=JSON.parse(await fs.readFile(path.join(cli,'package.json'),'utf8'));
  async function manifest(v,commit){
    await fs.writeFile(path.join(stage,'package.json'),JSON.stringify({...pkg,version:v}));
    const data={format:'doon-cli-windows-v1',platform:'win32-x64',version:v,commit,sourceDirty:false,files:await inventory(stage)};
    await fs.writeFile(path.join(stage,'release.json'),JSON.stringify(data));
    return data;
  }
  await manifest(version,'a'.repeat(40));
  await ps(['-File',path.join(stage,'install.ps1'),'-InstallRoot',install,'-UpdateOnly','-SkipPathUpdate']);
  assert.equal((await fs.readFile(path.join(install,'.update-source'),'utf8')).trim(),before[0]);
  const next=version.split('.').map((n,i)=>i===2?String(Number(n)+1):n).join('.'),commit='b'.repeat(40);
  const catalog=path.join(stage,'dist/catalog.js');
  await fs.writeFile(catalog,(await fs.readFile(catalog,'utf8')).replace(version,next));
  const expected=await manifest(next,commit);
  await ps(['-Command',"Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $PWD 'package'),(Join-Path $PWD 'next.zip'))"]);
  archive=await fs.readFile(path.join(dir,'next.zip'));
  release={format:'doon-cli-update-v1',version:next,commit,file:'doon-cli-'+next+'-'+commit.slice(0,12)+'-windows-x64.zip',
    sourceDirty:false,bytes:archive.length,sha256:sha(archive)};

  // A foreground wait on the updater would deadlock here. Parsing the whole output also catches extra worker output.
  const result=JSON.parse(await invoke('whoami --json'));
  assert.equal(result.ok,true);
  assert.equal(result.command,'whoami');
  assert.equal(result.data.username,user.username);
  assert((await fs.readFile(entry,'utf8')).includes(version+'-aaaaaaaaaaaa'));
  unblock();
  const status=path.join(install,'.auto-update.json');
  let state;
  for(let i=0;i<300;i++){
    state=await fs.readFile(status,'utf8').then(JSON.parse,()=>null);
    if(state?.status==='updated'||state?.status==='failed')break;
    await delay(200);
  }
  assert.equal(state?.status,'updated','Background update did not finish. '+state?.errorCode+' Routes: '+paths.join(', '));
  assert.deepEqual(paths.slice().sort(),['/api/auth/session','/api/cli-update/latest','/api/cli-update/package']);
  assert.equal(await invoke('--version'),next);
  assert.deepEqual(await inventory(path.join(install,'programs',next+'-bbbbbbbbbbbb')),expected.files);
  assert.deepEqual(await hashes(),before);
  assert.equal((await store.session(await store.config()))?.username,user.username);
  assert.equal(JSON.parse(await invoke('whoami --json')).ok,true);
  assert.deepEqual(paths.filter(p=>p.startsWith('/api/cli-update/')),['/api/cli-update/latest','/api/cli-update/package']);

  // A second day with an invalid package must leave the current CLI and session intact.
  const yesterday=new Date();
  yesterday.setDate(yesterday.getDate()-1);
  await fs.writeFile(status,JSON.stringify({...state,checkedAt:yesterday.getTime()}));
  release.version=next.split('.').map((n,i)=>i===2?String(Number(n)+1):n).join('.');
  release.file='doon-cli-'+release.version+'-bbbbbbbbbbbb-windows-x64.zip';
  release.sha256='0'.repeat(64);
  const parallel=await Promise.all([invoke('whoami --json'),invoke('whoami --json')]);
  assert(parallel.every(text=>JSON.parse(text).ok));
  for(let i=0;i<120;i++){
    state=JSON.parse(await fs.readFile(status,'utf8'));
    if(state.status==='failed')break;
    await delay(200);
  }
  assert.equal(state.errorCode,'INVALID_RELEASE');
  assert.equal(JSON.parse(await invoke('whoami --json')).ok,true);
  assert.equal(await invoke('--version'),next);
  assert.deepEqual(paths.filter(p=>p.startsWith('/api/cli-update/')),Array(2).fill(['/api/cli-update/latest','/api/cli-update/package']).flat());
  assert.deepEqual(await hashes(),before);
});
