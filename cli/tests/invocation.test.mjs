import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {main} from '../dist/program.js';
import {commands, version} from '../dist/catalog.js';
import {FoundationService} from '../dist/service.js';
import {CliInvocation, cliInvocation} from '../dist/client.js';
import {store, session, user, token} from './helpers.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const logPath = state => path.join(state.directory, 'operations.jsonl');
const readLog = async state => (await fs.readFile(logPath(state),'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
async function fixture(transport) {
  const state = await store(), origin = 'https://synthetic.example.test';
  await state.setup(origin, false);
  await state.saveSession(session(origin));
  const service = new FoundationService(state, transport);
  return {state, run: async args => {
    const original = process.stdout.write;
    let output = '';
    process.stdout.write = chunk => { output += chunk; return true; };
    try {
      const code = await main([...args, '--json'], service);
      return {code, output: JSON.parse(output)};
    } finally { process.stdout.write = original; }
  }};
}

test('each catalog command has a canonical ID and declares phases only when explicit', () => {
  for (const {name} of commands) {
    const invocation = new CliInvocation();
    invocation.select(name);
    const headers = invocation.headers();
    assert.equal(headers['X-Doon-CLI-Command'],name);
    assert.match(name,/^[a-z0-9-]+(?: [a-z0-9-]+)*$/);
    assert.match(headers['X-Doon-CLI-Invocation'],uuid);
    assert.equal(headers['X-Doon-CLI-Phase'],name.endsWith('preview')?'preview':name.endsWith('apply')||name.endsWith('commit')?'apply':undefined);
  }
  const unregistered = new CliInvocation();
  unregistered.select('sales projects list --search private');
  assert.throws(()=>unregistered.headers(),{code:'UNSUPPORTED_OPERATION'});
  assert.equal(unregistered.entry(2,false).command,'unknown');
});

test('doctor shares one invocation across clients and does not add audit fields to output',async()=>{
  const requests=[];
  const {state,run} = await fixture(async(url,init)=>{
    requests.push(init.headers);
    return Response.json(url.endsWith('/health')?{ok:true,service:'synthetic'}:url.endsWith('/review-mode')?{readOnly:false}:{user});
  });
  const result=await run(['doctor']);
  assert.equal(result.code,0);
  assert.deepEqual(Object.keys(result.output),['schema','ok','command','data']);
  assert.equal(requests.length,3);
  const [entry]=await readLog(state);
  assert.match(entry.invocation,uuid);
  assert.equal(entry.result,'ok');
  assert.equal(entry.username,user.username);
  assert.deepEqual(new Set(entry.operations),new Set(['view','auth']));
  for(const headers of requests){
    assert.equal(headers['X-Doon-CLI-Command'],'doctor');
    assert.equal(headers['X-Doon-CLI-Invocation'],entry.invocation);
    assert.equal(headers['X-Doon-CLI-Phase'],undefined);
    assert.equal(headers['User-Agent'],'doon-cli/'+version);
  }
  await run(['whoami']);
  assert.notEqual(requests.at(-1)['X-Doon-CLI-Invocation'],entry.invocation);
});

test('whoami binds the verified actor to an old session without rewriting credentials or carrying it to another session',async()=>{
  const {state,run}=await fixture(async url=>url.endsWith('/api/auth/session')?Response.json({user}):Response.json({}, {status:403}));
  const config=await state.config(), file=path.join(state.directory,'session.dpapi'), before=await fs.readFile(file);
  assert.equal((await run(['whoami'])).code,0);
  assert.deepEqual(await fs.readFile(file),before);
  assert.equal((await state.session(config)).username,user.username);
  const tagFile=path.join(state.directory,'operation-actor.json');
  const tag=await fs.readFile(tagFile,'utf8');
  assert.ok(!tag.includes(token));
  assert.equal((await run(['update','check'])).output.error.code,'FORBIDDEN');
  assert.equal((await readLog(state)).at(-1).username,user.username);
  await fs.writeFile(tagFile,tag.replace(user.username,'different'));
  assert.equal((await state.session(config)).username,undefined);
  await fs.writeFile(tagFile,tag);
  const other=session(config.origin);
  await state.saveSession({...other,cookie:other.cookie.replace(token,'Y'.repeat(43))});
  assert.equal((await state.session(config)).username,undefined);
  await state.clearSession();
  await assert.rejects(fs.stat(tagFile), {code:'ENOENT'});
});

test('a refused login after a revoked session cannot be attributed to the previous user',async()=>{
  const {state}=await fixture(async()=>Response.json({user}));
  const config=await state.config();
  await state.saveSession({...session(config.origin),username:'previous'});
  const service=new FoundationService(state,async(url,init)=>init.headers.Cookie||!url.endsWith('/session')
    ? Response.json({}, {status:401}):Response.json({user:null,cliSessionSupported:true}));
  const invocation=new CliInvocation();
  invocation.select('login');
  await assert.rejects(cliInvocation.run(invocation,()=>service.login(async()=>({username:'next',password:'synthetic'}))),{code:'AUTH_REQUIRED'});
  assert.equal(invocation.entry(4,false).username,undefined);
});

test('a nested command logs only its fixed name, phase and valid server UUID on error',async()=>{
  const requestId=randomUUID(), requests=[];
  const {state,run}=await fixture(async(url,init)=>{
    requests.push(init.headers);
    return Response.json({error:'private-body'},{status:403,headers:{'X-Doon-Request-Id':requests.length===1?requestId:'private-header'}});
  });
  const args=['system','workspace','commit','--type','orders','--input','private-file'];
  for(let index=0;index<2;index++){
    const result=await run(args);
    assert.equal(result.code,4);
    assert.equal(result.output.error.code,'FORBIDDEN');
    assert.equal(requests[index]['X-Doon-CLI-Command'],'system workspace commit');
    assert.equal(requests[index]['X-Doon-CLI-Phase'],'apply');
  }
  const entries=await readLog(state);
  assert.equal(entries[0].requestId,requestId);
  assert.equal(entries[0].username,undefined);
  assert(!entries[0].operations.includes('local'));
  assert.equal(entries[0].invocation,requests[0]['X-Doon-CLI-Invocation']);
  assert.equal(entries[1].requestId,undefined);
  assert(!JSON.stringify(entries).includes(token));
  assert(!JSON.stringify(entries).includes('private'));
});

test('a multipart preview keeps its upload path, input and idempotency values out of the trace',async()=>{
  const requestId=randomUUID(), requests=[];
  const {state,run}=await fixture(async(url,init)=>{
    requests.push(init);
    return Response.json({error:'private-body'},{status:503,headers:{'X-Doon-Request-Id':requestId}});
  });
  const input=path.join(state.directory,'private-input.json'), workbook=path.join(state.directory,'private-sheet.xlsx');
  await fs.writeFile(input,'{}');
  await fs.writeFile(workbook,'private-file-data');
  const result=await run(['system','workspace','preview','--type','orders','--input',input,'--file',workbook]);
  assert.equal(result.code,5);
  assert.equal(requests.length,1);
  assert(requests[0].body instanceof FormData);
  const [entry]=await readLog(state);
  assert.equal(entry.command,'system workspace preview');
  assert.equal(entry.result,'unknown');
  assert.equal(entry.requestId,requestId);
  assert.equal(entry.phase,'preview');
  assert.equal(requests[0].headers['X-Doon-CLI-Invocation'],entry.invocation);
  assert.equal(requests[0].headers['X-Doon-CLI-Phase'],'preview');
  assert(!JSON.stringify(entry).includes('private'));
  assert(!JSON.stringify(entry).includes('orders'));
});

test('offline commands, help, unknown input and missing options never persist raw arguments',async()=>{
  let requests=0;
  const {state,run}=await fixture(async()=>{requests++;throw Error('No HTTP expected');});
  for(const args of [['--help'],['--version'],['commands'],['private-unknown'],['sales','projects','update','--input','private-file'],['login','--password','private-value']])await run(args);
  assert.equal(requests,0);
  const entries=await readLog(state);
  assert.deepEqual(entries.map(row=>row.command),['help','version','commands','unknown','sales projects update','login']);
  assert.deepEqual(entries.map(row=>row.result),['ok','ok','ok','failed','failed','failed']);
  assert(entries.every(row=>Number.isFinite(Date.parse(row.time))));
  assert(!JSON.stringify(entries).includes('private'));
});

test('bounded private logs serialize concurrent writers and tolerate a blocked destination',async()=>{
  const {state,run}=await fixture(async()=>{throw Error('No HTTP expected');});
  const invocation=new CliInvocation();
  invocation.select('modules');
  await fs.writeFile(logPath(state),(JSON.stringify(invocation.entry(0,false))+'\n').repeat(200),{mode:0o600});
  const batch=Array.from({length:4},()=>new CliInvocation());
  await Promise.all(batch.map(value=>state.logOperation(value,5,true)));
  const rows=await readLog(state);
  assert.equal(rows.length,200);
  for(const value of batch)assert(rows.some(row=>row.invocation===value.id&&row.result==='unknown'));
  const stat=await fs.stat(logPath(state));
  assert(stat.size<=65536);
  if(process.platform!=='win32')assert.equal(stat.mode&0o077,0);
  await fs.unlink(logPath(state));
  await fs.mkdir(logPath(state));
  const ok=await run(['modules']),bad=await run(['private-unknown']);
  assert.equal(ok.code,0);
  assert.equal(ok.output.command,'modules');
  assert.equal(bad.code,2);
  assert.equal(bad.output.error.code,'INVALID_ARGUMENT');
});

test('a linked log file cannot copy credentials into operation history',async()=>{
  const {state,run}=await fixture(async()=>{throw Error('No HTTP expected');});
  const existing=path.join(state.directory,'synthetic-secret');
  await fs.writeFile(existing,'test-only-marker');
  await fs.link(existing,logPath(state));
  assert.equal((await run(['modules'])).code,0);
  assert.equal(await fs.readFile(existing,'utf8'),'test-only-marker');
  assert.equal(await fs.readFile(logPath(state),'utf8'),'test-only-marker');
});
