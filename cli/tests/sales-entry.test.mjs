import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {FoundationService} from '../dist/service.js';
import {main} from '../dist/program.js';
import {routes} from '../dist/routes.js';
import {store, session} from './helpers.mjs';
import {png, jpeg, sha, paddedPng} from './sales-entry-images.mjs';

const id = randomUUID(), rowId = randomUUID();
const team = 'team-one', origin = 'https://synthetic.example.test';
const before = 'a'.repeat(64), after = 'b'.repeat(64), previewHash = 'c'.repeat(64);
const key = 'lines.' + rowId + '.drawing';
const snapshot = () => ({
  id, teamId:team, customerId:'customer', version:2, digest:before, origin:'web',
  draft:{order:{customerPo:'SYNTHETIC-KEEP'}, note:{text:'', images:['[image]']}, pColumns:['P10','P38'],
    lines:[{image:'[image]', drawing:'', color:'C01', urgent:false, lensType:'sun', pFields:{P10:'Black'}}],
    zhOverrides:{'0:P10':'黑色'}, layoutReady:true},
  columns:[{code:'P10'}, {code:'P38'}], issues:[], rowIds:[rowId], computed:[{rowId, sourceAmount:0, productionQty:null}],
  cellMeta:{[key]:{version:2, origin:'web', at:'2026-12-01', actorId:'test'}},
});

async function fixture(handler) {
  const state = await store(), requests = [];
  await state.setup(origin, false);
  await state.saveSession(session(origin));
  const foundation = new FoundationService(state, (url, init) => {
    const request = {url:new URL(url), method:init.method, headers:new Headers(init.headers), body:init.body && JSON.parse(init.body)};
    requests.push(request);
    return handler(request);
  });
  async function run(...args) {
    let text = '';
    const stdout = process.stdout.write;
    process.stdout.write = chunk => {text += chunk; return true;};
    try {
      const code = await main(['sales', 'entry', ...args, '--team',team,'--json'], foundation);
      const result = JSON.parse(text);
      assert.equal(result.ok, code === 0);
      return result;
    } finally { process.stdout.write = stdout; }
  }
  const file = name => path.join(state.directory, name);
  const input = async operations => {
    await fs.writeFile(file('edits.json'), JSON.stringify({id, operations}));
    return ['--input',file('edits.json'),'--version','2'];
  };
  return {run, file, input, requests};
}

const pageId = randomUUID(), localId = 'local-draft:1';
const revision = {pageId, seq:7, updatedAt:'2026-12-01T00:00:00.000Z'};
const localForm = {teamId:team,id:localId,customerId:'customer',status:'local',version:0,
  choosing:['P10'],previousId:'previous',sourceId:'source'};
const current = {...localForm,id:'',status:'editing',remoteId:id,version:2};

test('entry progress makes one authenticated read and includes only identifiers, phases and counters', async () => {
  const secret = 'SYNTHETIC-PRIVATE';
  const inFlight = ['filling','saving','failed','unchanged'].map((phase,index) => ({
    runId:randomUUID(), id, version:index, phase, processed:index === 0 ? 2 : 3, total:3,
    changed:phase === 'unchanged' ? 0 : 1, skipped:1
  }));
  const runs = [{runId:randomUUID(), id, version:0, phase:'done', totalChanges:4, skipped:1}];
  const decorate = row => ({...row, teamId:team, customer:secret, customerPo:secret, changes:[{before:secret}],
    operations:[{value:secret}], debug:secret});
  const f = await fixture(() => Response.json({teamId:team, listVersion:secret,
    inFlight:inFlight.map(decorate), runs:runs.map(decorate)}));
  const result = await f.run('progress');
  assert.deepEqual(result.data,{scope:{teamId:team,readOnly:true}, inFlightSupported:true, inFlight, runs});
  assert.equal(f.requests.length,1);
  const [request] = f.requests;
  assert.equal(request.url.pathname,'/api/workspace/sales-entry-draft-live');
  assert.equal(request.url.search,'');
  assert.equal(request.method,'GET');
  assert.equal(request.headers.get('x-workspace-team'),team);
  assert.equal(request.headers.get('x-doon-cli-command'),'sales entry progress');
  assert(request.headers.has('cookie'));
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(!JSON.stringify(result).includes(secret));
  assert(![secret, id, inFlight[0].runId].some(value => log.includes(value)));
});

test('entry progress distinguishes an idle server, a legacy feed and a missing endpoint', async () => {
  const finished = {runId:randomUUID(), id, version:2, phase:'done', totalChanges:9, skipped:0};
  const f = await fixture(() => Response.json({teamId:team, runs:[{...finished,teamId:team,changes:[],durationMs:0}]}));
  assert.deepEqual((await f.run('progress')).data,
    {scope:{teamId:team,readOnly:true},inFlightSupported:false,inFlight:[],runs:[finished]});
  const empty = await fixture(() => Response.json({teamId:team, inFlight:[], runs:[]}));
  assert.deepEqual((await empty.run('progress')).data,
    {scope:{teamId:team,readOnly:true},inFlightSupported:true,inFlight:[],runs:[]});
  for (const [status,code] of [[401,'AUTH_REQUIRED'],[403,'FORBIDDEN'],[404,'NOT_FOUND']]) {
    const blocked = await fixture(() => new Response(null,{status}));
    const {error,next} = await blocked.run('progress');
    assert.equal(error.code,code);
    assert.equal(next.status,'blocked');
    assert.deepEqual(next.actions,[]);
    assert.equal(next.options,undefined);
    if (status===404) assert.match(error.message,/draft-show/);
    assert.equal(blocked.requests.length,1);
  }
});

test('entry progress rejects mismatched scopes and malformed counters without returning the payload', async () => {
  const secret = 'SYN-DO-NOT-RETURN';
  const live = {teamId:team,runId:randomUUID(),id,version:1,phase:'filling',processed:3,total:4,changed:2,skipped:1};
  const done = {teamId:team,runId:randomUUID(),id,version:0,phase:'done',totalChanges:1,skipped:0};
  const badRows = [{teamId:'other'}, {version:-1}, {processed:5}, {phase:secret}, {id:secret}, {runId:[id]},
    {skipped:1.5}, {changed:3}, {processed:'3'}, {total:null}];
  for (const bad of [{teamId:'other'}, {inFlight:null}, {runs:{}}, {runs:[{...done,teamId:'other'}]},
    {runs:[{...done,totalChanges:-1}]}, ...badRows.map(patch=>({inFlight:[{...live,...patch}]}))]) {
    const f = await fixture(() => Response.json({teamId:team, inFlight:[], runs:[], ...bad}));
    const result = await f.run('progress');
    assert.equal(result.error.code,'INVALID_RESPONSE');
    assert(!JSON.stringify(result).includes(secret));
  }
});

test('entry rules preserves the complete server rule set and writes only to a new JSON file', async () => {
  const rules = {teamId:team,schemaVersion:1,
    header:[{field:'orderType',choices:['大货单','样板单']}],line:[{field:'quantity',minimum:0,editable:true}],
    parts:Array.from({length:67},(_,index)=>({code:'P'+(index+1),required:false})),
    extra:{conditions:[{when:null,message:'SYNTHETIC-RULE'}]}};
  const f = await fixture(() => Response.json(rules));
  const target = f.file('rules.json');
  assert.equal((await f.run('rules','--output',f.file('rules.txt'))).error.code,'INVALID_ARGUMENT');
  assert.equal(f.requests.length,0);
  assert.deepEqual((await f.run('rules')).data,rules);
  const exported = await f.run('rules','--output',target);
  const bytes = await fs.readFile(target);
  assert.deepEqual(JSON.parse(bytes.toString('utf8')),rules);
  assert.equal(exported.data.file.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal((await f.run('rules','--output',target)).error.code,'OUTPUT_EXISTS');
  for (const request of f.requests) {
    assert.equal(request.url.pathname,'/api/workspace/sales-entry-rules');
    assert.equal(request.url.search,'');
    assert.equal(request.headers.get('x-workspace-team'),team);
    assert.equal(request.headers.get('x-doon-cli-command'),'sales entry rules');
    assert.equal(request.method,'GET');
    assert.equal(request.body,undefined);
  }
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(!log.includes('SYNTHETIC-RULE') && !log.includes('rules.json'));
  const entries = log.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(entries.map(entry=>entry.operations),[['local'],['view'],['view'],['view']]);
  for (const mismatch of [{teamId:'other'}, {schemaVersion:2}, {header:null}, {line:{}}, {parts:undefined}]) {
    const bad = await fixture(() => Response.json({...rules,...mismatch}));
    const file = bad.file('invalid.json');
    assert.equal((await bad.run('rules','--output',file)).error.code,'INVALID_RESPONSE');
    await assert.rejects(fs.stat(file),{code:'ENOENT'});
  }
});

test('entry page-state lists tabs and scoped summaries without exposing form contents or logging input', async () => {
  const summary = {...localForm, customerPo:'SYNTHETIC-LOCAL', total:0, totalQuantity:0, lineCount:2};
  const tab = {...revision,view:'new',mode:'new',modal:'',preview:'pmc',visible:true,focus:{field:'P10',row:2},
    current, drafts:[{...summary, draft:snapshot().draft, rowIds:[rowId]}]};
  const state = {teamId:team,pages:[tab,{...tab,pageId:randomUUID(),current:null,drafts:[],visible:false}]};
  const f = await fixture(() => Response.json(state));
  const {data} = await f.run('page-state');
  assert.equal(data.scope.readOnly,true);
  assert.equal(data.pages.length,2);
  assert.deepEqual(data.pages[0],{...tab,drafts:[summary]});
  assert.equal(data.pages[1].current,null);
  const target = f.file('tabs.json');
  assert.equal((await f.run('page-state','--output',target)).data.count,2);
  assert.deepEqual(JSON.parse(await fs.readFile(target,'utf8')),data);
  assert(f.requests.every(r => r.method === 'GET' && !r.url.search && r.headers.get('x-workspace-team') === team));
  tab.drafts[0].teamId = 'other';
  assert.equal((await f.run('page-state')).error.code,'INVALID_RESPONSE');
  state.pages = [];
  assert.deepEqual((await f.run('page-state')).data.pages,[]);
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(!log.includes(summary.customerPo) && !log.includes(pageId) && !log.includes(localId));
  assert.deepEqual(JSON.parse(log.split('\n')[0]).operations,['view']);
});

test('entry page-show reads current and local form cells, including unsaved translations, with stable paging and full export', async () => {
  const draft = snapshot().draft;
  draft.optionalColumns = ['customerColor','sku'];
  draft.lines[0].sku = '00001a';
  draft.lines.push({...draft.lines[0],remark:'SYNTHETIC\nSECOND',pFields:{P10:'绿'}});
  draft.enOverrides = {'1:P10':'Green'};
  const f = await fixture(({url}) => Response.json({teamId:team,...revision,
    form:url.searchParams.has('draftId') ? {...localForm,draft} : {...current,draft,rowIds:[rowId,id]}}));
  const show = (await f.run('page-show',pageId,'--limit','1')).data;
  assert.equal(show.seq,revision.seq);
  assert.equal(show.scope.readOnly,true);
  assert.equal(show.record.status,'editing');
  assert.equal(show.record.remoteId,id);
  assert.deepEqual(show.record.order,draft.order);
  assert.deepEqual(show.record.optionalColumns,draft.optionalColumns);
  assert.equal(show.page.rows[0].sku,'00001a');
  assert.deepEqual(show.record.note,draft.note);
  assert.equal(show.page.rows[0].image,'[image]');
  assert.equal(show.page.rows[0].rowId,rowId);
  assert.equal(show.page.rows[0].zhOverrides.P10,'黑色');
  assert.equal(show.page.nextOffset,1);
  const local = ['page-show',pageId,'--draft',localId];
  const next = (await f.run(...local,'--offset','1')).data;
  assert.equal(next.record.status,'local');
  assert.equal(next.page.rows[0].row,2);
  assert.equal(next.page.rows[0].rowId,undefined);
  assert.equal(next.page.rows[0].remark,draft.lines[1].remark);
  assert.equal(next.page.rows[0].enOverrides.P10,'Green');
  assert.equal(next.page.nextOffset,null);
  const target = f.file('page.json');
  const result = await f.run(...local,'--output',target);
  assert(result.data.file.sha256);
  assert.deepEqual(JSON.parse(await fs.readFile(target,'utf8')).record,{...localForm,draft});
  assert.equal((await f.run(...local,'--output',target)).error.code,'OUTPUT_EXISTS');
  assert.deepEqual(Object.fromEntries(f.requests[0].url.searchParams),{pageId});
  assert.deepEqual(Object.fromEntries(f.requests[1].url.searchParams),{pageId,draftId:localId});
  assert(f.requests.every(r => r.method === 'GET' && r.url.pathname === '/api/workspace/sales-entry-page-state' &&
    r.headers.get('x-workspace-team') === team && r.headers.get('x-doon-cli-command') === 'sales entry page-show'));
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(!log.includes('SYNTHETIC') && !log.includes(pageId) && !log.includes(localId));
});

test('entry page-show fails closed on invalid references, mixed scopes, malformed rows or embedded image payloads', async () => {
  const draft = snapshot().draft;
  const data = {teamId:team,...revision,form:{...localForm,draft}};
  const f = await fixture(() => Response.json(data));
  for (const args of [['bad'], [pageId,'--draft',' '], [pageId,'--draft','x'.repeat(161)],
    [pageId,'--limit','1','--output',f.file('invalid.json')]])
    assert.equal((await f.run('page-show',...args)).error.code,'INVALID_ARGUMENT');
  assert.equal(f.requests.length,0);
  const read = () => f.run('page-show',pageId,'--draft',localId);
  for (const patch of [{teamId:'other'}, {pageId:randomUUID()}, {seq:0}]) {
    Object.assign(data,patch);
    assert.equal((await read()).error.code,'INVALID_RESPONSE');
    Object.assign(data,{teamId:team,...revision});
  }
  for (const patch of [{id:'other'}, {teamId:'other'}, {status:'unknown'}, {rowIds:[]},
    {draft:{...draft,note:{text:'',images:['data:image/png;base64,private']}}},
    {draft:{...draft,lines:[{...draft.lines[0],image:'private'}]}}]) {
    data.form = {...localForm,draft,...patch};
    assert.equal((await read()).error.code,'INVALID_RESPONSE');
  }
  const denied = await fixture(() => new Response('',{status:403}));
  assert.equal((await denied.run('page-show',pageId)).error.code,'FORBIDDEN');
  assert.equal(denied.requests.length,1);
});

test('sales entry reads preserve source, overrides, zero, null, cleared cells and team boundaries', async () => {
  const draft = snapshot();
  const f = await fixture(({url}) => Response.json(url.pathname.endsWith('drafts') ? {teamId:team, drafts:[draft]} : draft));
  const list = await f.run('draft-list');
  assert.equal(list.data.page.rows[0].draft, undefined);
  const show = (await f.run('draft-show',id)).data;
  assert.equal(show.record.version, 2);
  assert.equal(show.page.rows[0].rowId, rowId);
  assert.equal(show.page.rows[0].zhOverrides.P10, '黑色');
  assert.equal((await f.run('cell-get',id,'--row','1','--field','P10')).data.cell.value, 'Black');
  assert.equal((await f.run('cell-get',id,'--path','lines.'+rowId+'.P10.zh')).data.cell.value, '黑色');
  assert.equal((await f.run('cell-get',id,'--row-id',rowId,'--field','urgent')).data.cell.value, false);
  assert.equal((await f.run('cell-get',id,'--row','1','--field','sourceAmount')).data.cell.value, 0);
  assert.equal((await f.run('cell-get',id,'--row','1','--field','productionQty')).data.cell.value, null);
  assert.equal((await f.run('empty-cells',id,'--sheet','lines','--field','P38')).data.page.total, 0);
  assert.equal((await f.run('empty-cells',id,'--field','drawing')).data.page.rows[0].key, key);
  const changes = (await f.run('changes',id,'--since-version','1')).data.page.rows;
  assert.equal(changes[0].meta.origin, 'web');
  assert.equal(changes[0].value, '');
  assert.equal((await f.run('changes',id,'--since-version','2')).data.page.total, 0);
  assert.equal((await f.run('cell-get',id,'--path','lines.'+rowId+'.__proto__')).error.code, 'INVALID_ARGUMENT');
  assert(f.requests.every(r => r.method === 'GET' && r.headers.get('x-workspace-team') === team));
  assert(f.requests.slice(1).every(r => r.url.searchParams.get('view') === 'cells'));
  draft.teamId = 'another';
  assert.equal((await f.run('draft-show',id)).error.code, 'INVALID_RESPONSE');
});

test('sales entry large drafts page by original positions and save a complete JSON file without overwriting', async () => {
  const draft = snapshot();
  draft.rowIds = Array.from({length:1000}, () => randomUUID());
  draft.draft.lines = draft.rowIds.map(() => ({...draft.draft.lines[0], remark:'合'.repeat(1000)}));
  const f = await fixture(() => Response.json(draft));
  const first = await f.run('draft-show',id,'--limit','100');
  const {rows, nextOffset, total} = first.data.page;
  assert.equal(total, 1000);
  assert(rows.length > 0 && rows.length < 100);
  assert.equal(nextOffset, rows.length);
  const next = await f.run('draft-show',id,'--offset',String(nextOffset));
  assert.equal(next.data.page.rows[0].rowId, draft.rowIds[nextOffset]);
  const target = f.file('draft.json');
  assert.equal((await f.run('draft-show',id,'--output',target)).ok, true);
  assert.equal(JSON.parse(await fs.readFile(target,'utf8')).record.rowIds[999], draft.rowIds[999]);
  assert.equal((await f.run('draft-show',id,'--output',target)).error.code,'OUTPUT_EXISTS');
  assert.equal((await f.run('draft-show',id,'--output',target,'--offset','1')).error.code,'INVALID_ARGUMENT');
  assert.equal(routes['/api/workspace/sales-entry-draft'].maxResponseBytes, 96*1024*1024);
  assert.equal(routes['/api/workspace/sales-entry-draft-edit-apply'].maxResponseBytes, 64*1024*1024);
});

test('sales entry images are bound to version, verified and never overwrite existing paths', async () => {
  const image = Buffer.from('synthetic fixture'), hash = createHash('sha256').update(image).digest('hex');
  let valid = true;
  const f = await fixture(({url}) => url.pathname.endsWith('-image')
    ? new Response(image, {headers:{'X-Content-SHA256':valid ? hash : before}}) : Response.json(snapshot()));
  const output = f.file('new.png');
  assert.equal((await f.run('cell-get',id,'--path','note.images.1','--output',output)).data.file.sha256,hash);
  assert.equal(f.requests[1].url.searchParams.get('noteIndex'),'1');
  assert.equal(f.requests[1].url.searchParams.get('version'),'2');
  assert.equal((await f.run('cell-get',id,'--row','1','--field','image','--output',output)).error.code,'OUTPUT_EXISTS');
  assert.equal(f.requests[3].url.searchParams.get('rowId'),rowId);
  valid = false;
  const broken = f.file('bad.png');
  assert.equal((await f.run('cell-get',id,'--path','note.images.1','--output',broken)).error.code,'INVALID_RESPONSE');
  await assert.rejects(fs.stat(broken),{code:'ENOENT'});
});

const operations = [
  {op:'set',sheet:'lines',rowId,field:'drawing',value:'SYNTHETIC-DRAWING'},
  {op:'set',sheet:'header',field:'customerPo',value:'SYNTHETIC-SKIP'},
];
const plan = {id,teamId:team,version:2,previewHash,digest:before,changed:1,skipped:1,
  changes:[{index:0,key,before:'',after:'SYNTHETIC-DRAWING'}],protected:[{index:1,key:'header.customerPo'}],
  issues:[],totalQuantity:12,total:0};
const commit = ['--request-id',randomUUID(),'--preview-hash',previewHash];

test('optional entry columns follow the stored selection, source cells and resolved per-row lens rules', async () => {
  const data = snapshot();
  const f = await fixture(() => Response.json(data));
  assert.deepEqual((await f.run('draft-show',id)).data.record.optionalColumns,['model']);
  data.draft.optionalColumns = ['modelName','customerColor','sku'];
  data.optionalLensMaterials = ['GJ','GJ-AC','GJ-TI','GJ-AC+TI'];
  const materials = [...data.optionalLensMaterials,'AC','TI'];
  data.rowIds = [rowId,...materials.slice(1).map(()=>randomUUID())];
  data.draft.lines = materials.map((material,index)=>({material,image:'',lensType:'',pFields:index===5 ? {P38:'Blue'} : {},
    ...(index===0 && {sku:'00012a'})}));
  data.computed = data.rowIds.map((rowId,index)=>({rowId,lensType:index===5 ? 'optical' : ''}));
  data.cellMeta = {'optionalColumns.model':data.cellMeta[key], 'optionalColumns.sku':data.cellMeta[key]};
  const show = (await f.run('draft-show',id)).data;
  assert.deepEqual(show.record.optionalColumns, data.draft.optionalColumns);
  assert.equal((await f.run('cell-get',id,'--path','optionalColumns.sku')).data.cell.value,true);
  assert.equal((await f.run('cell-get',id,'--row','1','--field','sku')).data.cell.value,'00012a');
  assert.equal((await f.run('cell-get',id,'--row','1','--field','modelName')).data.cell.value,'');
  const changes = (await f.run('changes',id,'--since-version','1')).data.page.rows;
  assert.deepEqual(changes.map(row=>[row.key,row.value]),[['optionalColumns.model',false],['optionalColumns.sku',true]]);
  const empty = (await f.run('empty-cells',id,'--sheet','lines','--limit','100')).data.page.rows;
  assert(!empty.some(row=>row.field==='model'));
  assert.equal((await f.run('empty-cells',id,'--field','model')).data.page.total,0);
  assert.deepEqual(empty.filter(row=>row.field==='sku').map(row=>row.row),[2,3,4,5,6]);
  assert.deepEqual(empty.filter(row=>row.field==='lensType').map(row=>row.requiredForApproval),[false,false,false,false,true]);
  assert.deepEqual(empty.filter(row=>row.field==='P38').map(row=>row.row),[5]);
  for (const bad of [['sku','sku'], ['drawing'], null]) {
    data.draft.optionalColumns = bad;
    assert.equal((await f.run('draft-show',id)).error.code,'INVALID_RESPONSE');
  }
});

test('column-only edits advance versions, preserve precise selections and require successful readback', async () => {
  const current = {...snapshot(),version:3,digest:after};
  const preview = {...plan,changed:0,skipped:0,changes:[],protected:[],previousOptionalColumns:['model'],optionalColumns:[]};
  current.draft.optionalColumns = [];
  const f = await fixture(({method,url}) => {
    if (method === 'GET') return Response.json(current);
    return Response.json(url.pathname.endsWith('-apply') ? {...preview,version:3,digest:after} : preview);
  });
  const input = f.file('columns.json'), args = ['--input',input,'--version','2'];
  for (const optionalColumns of [['model','model'],['color'],['P38'],['sku',null],false]) {
    await fs.writeFile(input,JSON.stringify({id,operations:[],optionalColumns}));
    assert.equal((await f.run('edit-preview',...args)).error.code,'INVALID_INPUT');
  }
  for (const value of [42,'z'.repeat(257)]) {
    assert.equal((await f.run('edit-preview',...await f.input([{...operations[0],field:'sku',value}]))).error.code,'INVALID_INPUT');
  }
  assert.equal(f.requests.length,0);
  await fs.writeFile(input,JSON.stringify({id,operations:[],optionalColumns:[]}));
  const check = await f.run('edit-preview',...args);
  assert.deepEqual(f.requests[0].body.optionalColumns,[]);
  assert.equal(check.data.changed,0);
  assert.equal(check.data.columnsChanged,true);
  assert.deepEqual(check.next.actions,['sales entry edit-apply']);
  assert.equal((await f.run('edit-apply',...args,...commit)).data.verified,true);
  current.draft.optionalColumns = ['sku'];
  assert.equal((await f.run('edit-apply',...args,...commit)).error.code,'READBACK_FAILED');
  preview.previousOptionalColumns = [];
  assert.equal((await f.run('edit-preview',...args)).next.status,'completed');
  preview.optionalColumns = ['sku'];
  assert.equal((await f.run('edit-preview',...args)).error.code,'INVALID_RESPONSE');
});

test('new entry can select an empty column and auto-enable independent text fields with verified values', async () => {
  const values = {modelName:'SYN-Name',model:'0000a',customerColor:'C-01',sku:'0000-SKU'};
  const columns = Object.keys(values);
  const changes = columns.map((field,index)=>({index,key:'lines.'+rowId+'.'+field,before:'',after:values[field]}));
  const preview = {...plan,mode:'create',version:0,changed:0,skipped:0,changes:[],protected:[],
    previousOptionalColumns:[],optionalColumns:['sku']};
  const current = {...snapshot(),digest:after,version:1};
  current.draft.optionalColumns = ['sku'];
  const f = await fixture(({method,url}) => method === 'GET' ? Response.json(current)
    : Response.json(url.pathname.endsWith('-apply') ? {...preview,version:1,digest:after} : preview));
  const select = await fillFile(f,0,[],{...lookup,optionalColumns:['sku']});
  assert.deepEqual((await f.run('fill-preview',...select)).next.actions,['sales entry fill-apply']);
  assert.equal((await f.run('fill-apply',...select,...commit)).data.verified,true);
  Object.assign(preview,{optionalColumns:columns,changed:4,changes});
  current.draft.optionalColumns = columns;
  Object.assign(current.draft.lines[0],values);
  const args = await fillFile(f,0,columns.map(field=>({op:'set',sheet:'lines',rowId:'new:1',field,value:values[field]})));
  assert.deepEqual((await f.run('fill-preview',...args)).data.optionalColumns,columns);
  assert.equal((await f.run('fill-apply',...args,...commit)).data.verified,true);
  current.draft.lines[0].sku = 'DIFFERENT';
  assert.equal((await f.run('fill-apply',...args,...commit)).error.code,'READBACK_FAILED');
  assert(!(await fs.readFile(f.file('operations.jsonl'),'utf8')).includes(values.sku));
});

test('image preview verifies original bytes, hides data URLs and binds the readback to the exact image key and hash', async () => {
  const op = {op:'set',sheet:'lines',rowId,field:'image',file:'子目录/合成图.png'};
  const imageKey = 'lines.'+rowId+'.image';
  const receipt = {index:0,key:imageKey,before:'',after:'[image]',bytes:png.length,sha256:sha(png)};
  const result = {...plan,changes:[receipt],skipped:0,protected:[]};
  const draft = {...snapshot(),version:3,digest:after,imageHashes:{[imageKey]:sha(png)}};
  const f = await fixture(({method,url})=>Response.json(method==='GET' ? draft :
    url.pathname.endsWith('-apply') ? {...result,version:3,digest:after} : result));
  await fs.mkdir(f.file('子目录'));
  await fs.writeFile(f.file(op.file),png);
  const input = await f.input([op]);
  const preview = await f.run('edit-preview',...input);
  assert.deepEqual(preview.data.page.rows,[receipt]);
  assert.deepEqual(f.requests[0].body.operations,[{op:'set',sheet:'lines',rowId,field:'image',
    value:'data:image/png;base64,'+png.toString('base64')}]);
  const target = f.file('upload.json');
  assert((await f.run('edit-preview',...input,'--output',target)).ok);
  assert.deepEqual(JSON.parse(await fs.readFile(target,'utf8')).changes,[receipt]);
  const apply = () => f.run('edit-apply',...input,...commit);
  const saved = await apply();
  assert.equal(saved.data.verified,true);
  assert.equal((await f.run('cell-get',id,'--row-id',rowId,'--field','image')).data.cell.sha256,sha(png));
  assert.deepEqual((await f.run('draft-show',id)).data.record.imageHashes,draft.imageHashes);
  const display = JSON.stringify([preview,saved])+await fs.readFile(f.file('operations.jsonl'),'utf8');
  for (const privateText of [op.file,'合成图','data:image/',png.toString('base64')]) assert(!display.includes(privateText));
  for (const mismatch of [{sha256:after},{bytes:1},{key:'lines.'+randomUUID()+'.image'},
    {after:'data:image/png;base64,'+png.toString('base64')},{beforeSha256:before},{file:op.file}]) {
    result.changes = [{...receipt,...mismatch}];
    assert.equal((await f.run('edit-preview',...input)).error.code,'INVALID_RESPONSE');
  }
  result.changes = [receipt];
  draft.imageHashes[imageKey] = before;
  assert.equal((await apply()).error.code,'READBACK_FAILED');
  delete draft.imageHashes;
  assert.equal((await apply()).error.code,'READBACK_FAILED');
});

test('image edit supports hash-bound replacement, exact no-op and removal, only masked receipts are accepted', async () => {
  const op = {op:'set',sheet:'note',field:'images.1',file:'note.JPEG',expected:sha(png)};
  const slot='note.images.1', receipt = {index:0,key:slot,before:'[image]',beforeSha256:sha(png),
    after:'[image]',bytes:jpeg.length,sha256:sha(jpeg)};
  const result = {...plan,changes:[receipt],skipped:0,protected:[]};
  const draft = {...snapshot(),version:3,digest:after,imageHashes:{[slot]:sha(jpeg)}};
  const f = await fixture(({method,url})=>Response.json(method==='GET' ? draft :
    url.pathname.endsWith('-apply') ? {...result,version:draft.version,digest:after} : result));
  await fs.writeFile(f.file(op.file),jpeg);
  const input = await f.input([op]);
  assert.equal((await f.run('edit-preview',...input)).data.page.rows[0].beforeSha256,sha(png));
  assert.equal(f.requests[0].body.operations[0].value,'data:image/jpeg;base64,'+jpeg.toString('base64'));
  assert.equal(f.requests[0].body.operations[0].expected,op.expected);
  assert.equal((await f.run('edit-apply',...input,...commit)).data.verified,true);
  assert.equal((await f.run('cell-get',id,'--path',slot)).data.cell.sha256,sha(jpeg));
  const same = await f.input([{...op,expected:sha(jpeg)}]);
  result.changes=[];result.changed=0;draft.version=2;
  assert.equal((await f.run('edit-apply',...same,...commit)).data.verified,true);
  const remove = await f.input([{op:'clear',sheet:'note',field:op.field,expected:sha(jpeg)}]);
  result.changes=[{index:0,key:slot,before:'[image]',after:'',beforeSha256:sha(jpeg)}];
  result.changed=1;draft.version=3;
  assert.equal((await f.run('edit-preview',...remove)).data.page.rows[0].after,'');
  assert.equal((await f.run('edit-apply',...remove,...commit)).error.code,'READBACK_FAILED');
  draft.draft.note.images=[];draft.imageHashes={};
  assert.equal((await f.run('edit-apply',...remove,...commit)).data.verified,true);
});

test('image uploads reject absolute and parent paths, devices, links, invalid formats and unsupported edit modes before transport', async () => {
  const f = await fixture(()=>{throw Error('unexpected request');});
  const slot = {op:'set',sheet:'note',field:'images.1',file:'photo.png'};
  await fs.writeFile(f.file('photo.png'),png);
  await fs.writeFile(f.file('fake.png'),Buffer.from('not an image'));
  await fs.writeFile(f.file('wrong.jpg'),png);
  await fs.writeFile(f.file('huge.png'),paddedPng(2*1024*1024+1));
  await fs.mkdir(f.file('inside'));
  await fs.writeFile(f.file('inside/copy.png'),png);
  await fs.symlink(f.file('inside'),f.file('linked'),process.platform==='win32'?'junction':'dir');
  await fs.link(f.file('inside/copy.png'),f.file('hard.png'));
  for (const file of ['',f.file('photo.png'),'/etc/other.png','../photo.png','..\\photo.png','inside/../photo.png',
    'D:other.png','\\\\net\\secret.png','photo.png:stuff.png','NUL.png','https://example.test/x.png',
    'linked/copy.png','hard.png','fake.png','wrong.jpg','huge.png','missing.jpg']) {
    const result = await f.run('edit-preview',...await f.input([{...slot,file}]));
    assert.equal(result.error.code,'INVALID_INPUT');
    if (file) assert(!JSON.stringify(result).includes(file));
  }
  for (const patch of [{channel:'zh'},{field:'images.0'},{field:'images.5'},{field:'text'},{rowId},
    {value:'data:image/png;base64,'+png.toString('base64')},{expected:'[image]'},{expected:before.toUpperCase()},
    {op:'clear',expected:before},{op:'clear',file:undefined},{sheet:'lines',field:'image',rowId:'new:1',expected:before}])
    assert.equal((await f.run('edit-preview',...await f.input([{...slot,...patch}]))).error.code,'INVALID_INPUT');
  for (const patch of [{expected:before},{op:'clear',file:undefined,expected:before}])
    assert.equal((await f.run('fill-preview',...await fillFile(f,2,[{...slot,...patch}]))).error.code,'INVALID_INPUT');
  assert.equal(f.requests.length,0);
});

test('image batches accept the exact 2 MiB boundary and reject excess bytes, text requests keep their original limit', async () => {
  const file = 'large.png', photo = paddedPng(2*1024*1024);
  const rows = Array.from({length:12},()=>({op:'set',sheet:'lines',field:'image',rowId:randomUUID(),file}));
  const f = await fixture(({body})=>Response.json({...plan,changed:0,changes:[],skipped:body.operations.length,
    protected:body.operations.map((op,index)=>({index,key:'lines.'+op.rowId+'.image'}))}));
  await fs.writeFile(f.file(file),photo);
  const allowed = await f.run('edit-preview',...await f.input(rows.slice(0,4)));
  assert.equal(allowed.data.skipped,4);
  assert.equal((await f.run('edit-preview',...await f.input(rows))).error.code,'INVALID_INPUT');
  const text = Array.from({length:2100},()=>({...operations[0],field:'remark',value:'X'.repeat(4000)}));
  assert.equal((await f.run('edit-preview',...await f.input(text))).error.code,'INVALID_INPUT');
  assert.equal(f.requests.length,1);
});

test('sales entry preview protects existing fields, apply verifies version and digest, audit omits business input', async () => {
  const f = await fixture(({url, body}) => {
    if (url.pathname.endsWith('-preview')) return Response.json(plan);
    if (body) return Response.json({...plan,version:3,digest:after});
    return Response.json({...snapshot(),version:3,digest:after});
  });
  const edit = await f.input(operations);
  const preview = await f.run('edit-preview', ...edit, '--limit','1','--offset','1');
  assert.equal(preview.data.previewHash,previewHash);
  assert.equal(preview.next.status,'ready');
  assert.deepEqual(preview.next.actions,['sales entry edit-apply']);
  assert.match(preview.next.warnings.join(' '),/授权/);
  assert(!JSON.stringify(preview.next).includes('SYNTHETIC'));
  assert.equal(preview.data.page.rows[0].protected,true);
  assert.deepEqual(f.requests[0].body, {teamId:team,id,version:2,operations});
  assert.equal(f.requests[0].headers.get('x-doon-cli-phase'), 'preview');
  assert.equal(f.requests[0].headers.get('origin'), origin);
  const applied = await f.run('edit-apply',...edit,...commit);
  assert.equal(applied.data.version,3);
  assert.equal(applied.data.verified,true);
  assert.deepEqual(f.requests.map(r=>r.method),['POST','POST','GET']);
  assert.equal(f.requests[1].body.previewHash,previewHash);
  assert.equal(f.requests[1].body.token,commit[1]);
  assert.equal(f.requests[1].headers.get('x-doon-cli-phase'),'apply');
  assert.equal(f.requests[1].headers.get('x-doon-cli-invocation'),f.requests[2].headers.get('x-doon-cli-invocation'));
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(!log.includes('SYNTHETIC-') && !log.includes(commit[1]) && !log.includes(id) && !log.includes('edits.json'));
});

test('sales entry rejects unbounded, malformed or destructive operations locally and never retries uncertain writes', async () => {
  const f = await fixture(({method}) => method === 'GET' ? Response.json(snapshot()) : Response.json({...plan,version:3,digest:after}));
  for (const invalid of [
    [], Array(10001).fill(operations[0]), [{...operations[0],rowId:'1'}], [{...operations[0],field:'image'}],
    [{...operations[0],field:'urgent'}], [{...operations[0],value:''}], [{...operations[0],unknown:true}],
    [{...operations[0],op:'clear',value:undefined}], [{...operations[0],field:'productionQty'}],
  ]) assert.equal((await f.run('edit-preview',...await f.input(invalid))).error.code,'INVALID_INPUT');
  assert.equal(f.requests.length, 0);
  const edit = await f.input(operations);
  const failed = await f.run('edit-apply',...edit,...commit);
  assert.equal(failed.error.code,'READBACK_FAILED');
  assert.equal(failed.error.outcomeUnknown,true);
  assert.equal(failed.next.status,'blocked');
  assert.deepEqual(failed.next.actions,['sales entry draft-show','sales entry changes']);
  assert.deepEqual(f.requests.map(r=>r.method), ['POST','GET']);
  const conflict = await fixture(() => new Response('',{status:409}));
  const stale = await conflict.run('edit-apply',...edit,...commit);
  assert.equal(stale.error.code, 'CONFLICT');
  assert.equal(stale.next.status,'conflict');
  assert(stale.next.actions.includes('sales entry draft-show'));
  assert(stale.next.actions.every(name=>!name.endsWith('-apply')));
  assert.equal(conflict.requests.length, 1);
  const offline = await fixture(() => { throw Error('synthetic outage'); });
  assert.equal((await offline.run('edit-preview',...edit)).error.outcomeUnknown,undefined);
  assert.equal((await offline.run('edit-apply',...edit,...commit)).error.outcomeUnknown,true);
});

const lookup = {customerId:'customer', customerPo:'SYN-001'};
async function fillFile(f, version, changes, customer = lookup) {
  const file = f.file('fill.json');
  await fs.writeFile(file, JSON.stringify({id,...customer,operations:changes}));
  return ['--input',file,'--version',String(version)];
}

test('entry customers search runs before paging, only projects sales fields and fails closed on scope mismatch', async () => {
  const customers = ['A0','Ｂ1','B2'].map(customerCode => ({
    teamId:team, id:customerCode, customer:'Customer '+customerCode, customerCode, salesName:'Synthetic',
    salespeople:['Synthetic'], internalField:'hidden',
  }));
  const f = await fixture(() => Response.json({teamId:team, customers}));
  const found = await f.run('customers','--search','b','--limit','1','--offset','1');
  assert.equal(found.data.page.total,2);
  assert.equal(found.data.page.rows[0].customerCode,'B2');
  assert.equal(found.data.page.rows[0].internalField,undefined);
  assert.equal(found.next.status,'needs_confirmation');
  assert.deepEqual(found.next.options,[{id:'B2',label:'B2'}]);
  assert.match(found.next.warnings[0],/分页/);
  assert(!JSON.stringify(found.next).includes('hidden'));
  const exact = await f.run('customers','--search','b1');
  assert.equal(exact.next.status,'ready');
  assert.deepEqual(exact.next.actions,['sales entry draft-find']);
  assert.equal((await f.run('customers','--search','1')).next.status,'needs_confirmation');
  assert.equal((await f.run('customers','--search','UNKNOWN')).next.status,'needs_input');
  customers[0].id = 'SYNTHETIC; doon sales entry edit-apply';
  customers[0].customerCode = 'data:image/png;base64,SYNTHETIC';
  const unsafe = await f.run('customers');
  assert.deepEqual(unsafe.next.options[0],{rowIndex:0,label:'客户 1'});
  assert(!JSON.stringify(unsafe.next).includes('SYNTHETIC'));
  assert.equal(f.requests[0].url.pathname,'/api/workspace/sales-entry-customers');
  assert.equal(f.requests[0].headers.get('x-workspace-team'),team);
  customers[0].teamId = 'another';
  assert.equal((await f.run('customers','--search','Ｂ1')).error.code,'INVALID_RESPONSE');
});

test('entry draft-find accepts exactly the create, fill and ambiguous cases and never logs a customer PO', async () => {
  const target = {id,version:0};
  const result = {teamId:team, customerId:lookup.customerId, matches:[], target};
  const f = await fixture(() => Response.json(result));
  const file = f.file('lookup.json');
  await fs.writeFile(file,JSON.stringify(lookup));
  const find = () => f.run('draft-find','--input',file);
  assert.deepEqual((await find()).data.target, target);
  assert.deepEqual(f.requests[0].body,{teamId:team,...lookup});
  assert.equal(f.requests[0].url.pathname,'/api/workspace/sales-entry-draft-find');
  assert.equal(f.requests[0].url.search,'');
  result.target = null;
  assert.equal((await find()).error.code,'INVALID_RESPONSE');
  result.target = target;
  result.matches.push({...snapshot(),customerPo:lookup.customerPo});
  assert.equal((await find()).error.code,'INVALID_RESPONSE');
  result.target = {id,version:2};
  const unique = await find();
  assert.deepEqual(unique.data.target,result.target);
  assert.deepEqual(unique.next.actions,['sales entry draft-show']);
  assert.equal(unique.data.matches[0].customerPo,lookup.customerPo);
  assert.equal(unique.data.matches[0].draft,undefined);
  result.matches.push({...snapshot(),id:randomUUID()});
  assert.equal((await find()).error.code,'INVALID_RESPONSE');
  result.target = null;
  assert.equal((await find()).data.target,null);
  result.matches[0].customerId = 'outside';
  assert.equal((await find()).error.code,'INVALID_RESPONSE');
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert.equal(log.includes(lookup.customerPo),false);
  assert.deepEqual(JSON.parse(log.split('\n')[0]).operations,['view']);
});

test('draft-find without customer PO keeps even one candidate separate from the option to start a new draft', async () => {
  const customerId = lookup.customerId, fresh = {id:randomUUID(), version:0};
  const result = {teamId:team, customerId, matches:[], target:fresh};
  const f = await fixture(() => Response.json(result));
  const file = f.file('lookup.json');
  const find = async args => {
    await fs.writeFile(file, JSON.stringify({customerId,...args}));
    return f.run('draft-find','--input',file);
  };
  const create = await find();
  assert.deepEqual(create.data.target,fresh);
  assert.equal(create.next.status,'ready');
  assert(create.next.actions.includes('sales entry fill-preview'));
  const po = '2026-SYN-019';
  result.matches = [{...snapshot(),po}];
  result.target = null;
  result.newDraft = {...fresh, ignored:'extra'};
  for (const customerPo of [undefined,'','  ']) {
    const {data,next} = await find({customerPo});
    assert.deepEqual(f.requests.at(-1).body,{teamId:team,customerId,customerPo:''});
    assert.equal(data.target,null);
    assert.deepEqual(data.newDraft,fresh);
    assert.equal(data.matches[0].id,id);
    assert.match(data.warning,/newDraft/);
    assert.equal(next.status,'needs_confirmation');
    assert.match(next.question,/新建/);
    assert.deepEqual(next.options.map(({id,version})=>({id,version})),[{id,version:2},fresh]);
    assert(!JSON.stringify(next).includes(po));
  }
  for (const bad of [{id,version:0},{...fresh,version:1},{id:'bad',version:0},null,undefined]) {
    result.newDraft = bad;
    assert.equal((await find()).error.code,'INVALID_RESPONSE');
  }
  result.newDraft = fresh;
  assert.equal((await find({po})).error.code,'INVALID_RESPONSE');
  delete result.newDraft;
  const suggestion = await find({po});
  assert.equal(suggestion.data.target,null);
  assert.equal(suggestion.next.status,'needs_confirmation');
  assert.equal(suggestion.next.options.length,1);
  assert(!suggestion.next.actions.some(name=>name.includes('fill')));
  result.target = {id,version:2};
  assert.equal((await find()).error.code,'INVALID_RESPONSE');
  assert.deepEqual((await find({po})).data.target,result.target);
  assert.deepEqual(f.requests.at(-1).body,{teamId:team,customerId,customerPo:'',po});
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(![id,po,fresh.id].some(value=>log.includes(value)));
});

test('entry production number is an extra lookup condition, keeps a single conflict unresolved and stays out of logs', async () => {
  const po = '2026-SYN-ONLY-007';
  const match = {...snapshot(),customerPo:lookup.customerPo,po:'2026-SYN-ONLY-008'};
  const f = await fixture(() => Response.json({teamId:team,customerId:lookup.customerId,matches:[match],target:null}));
  const file = f.file('lookup.json');
  await fs.writeFile(file,JSON.stringify(lookup));
  const find = value => f.run('draft-find','--input',file,'--po',value);
  for (const bad of ['   ','2026-SYN-','2026-SYN—','k'.repeat(257)])
    assert.equal((await find(bad)).error.code,'INVALID_ARGUMENT');
  assert.equal(f.requests.length,0);
  const {data} = await find('  '+po+'  ');
  assert.equal(data.target,null);
  assert.match(data.warning,/核对/);
  assert.equal(data.matches[0].po,match.po);
  assert.deepEqual(f.requests[0].body,{teamId:team,...lookup,po});
  assert.equal(f.requests[0].url.search,'');
  await fs.writeFile(file,JSON.stringify({...lookup,po}));
  assert.equal((await find(po)).error.code,'INVALID_ARGUMENT');
  assert.equal((await f.run('draft-find','--input',file)).data.target,null);
  assert.deepEqual(f.requests[1].body,f.requests[0].body);
  await fs.writeFile(file,JSON.stringify({...lookup,po:' '}));
  assert.equal((await f.run('draft-find','--input',file)).error.code,'INVALID_INPUT');
  assert.equal(f.requests.length,2);
  const log = await fs.readFile(f.file('operations.jsonl'),'utf8');
  assert(!log.includes(po) && !log.includes(match.po) && !log.includes(lookup.customerPo));
});

test('entry guidance never promotes a protected fill to an edit, explicit edits can continue after exact preview', async () => {
  const color = {op:'set',sheet:'lines',rowId,field:'color',value:'C02'};
  const colorKey = 'lines.' + rowId + '.color';
  const protectedFill = {...plan,mode:'fill',protected:[{index:1,key:colorKey}],issues:[{message:'SYNTHETIC-PRIVATE'}],
    next:{actions:['SYNTHETIC-UNTRUSTED']}};
  const f = await fixture(({url}) => url.pathname.endsWith('-fill-preview') ? Response.json(protectedFill)
    : Response.json({...plan,skipped:0,protected:[],changes:[{index:0,key:colorKey,before:'C01',after:'C02'}]}));
  const args = await fillFile(f,2,[operations[0],color]);
  const more = await f.run('fill-preview',...args,'--limit','1');
  assert.deepEqual(more.next.actions,['sales entry fill-preview']);
  const preview = await f.run('fill-preview',...args);
  assert.deepEqual(preview.next.actions,['sales entry fill-apply']);
  assert.match(preview.next.warnings.join(' '),/保留已有内容 1 格/);
  assert.match(preview.next.warnings.join(' '),/校验/);
  assert(!JSON.stringify(preview.next).includes('SYNTHETIC'));
  Object.assign(protectedFill,{changed:0,changes:[],protected:[{index:0,key:colorKey}]});
  const none = await f.run('fill-preview',...await fillFile(f,2,[color]));
  assert.equal(none.next.status,'completed');
  assert.deepEqual(none.next.actions,[]);
  const attempted = await f.run('fill-preview',...await fillFile(f,2,[{...color,expected:'C01'}]));
  assert.equal(attempted.next.status,'needs_input');
  assert.equal(attempted.error.code,'INVALID_INPUT');
  const precise = await f.run('edit-preview',...await f.input([{...color,expected:'C01'}]));
  assert.equal(precise.next.status,'ready');
  assert.equal(precise.next.question,undefined);
  assert.deepEqual(precise.next.actions,['sales entry edit-apply']);
  assert.match(precise.next.warnings.join(' '),/原值不符时停止/);
  assert.equal(f.requests.length,4);
});

test('entry fill validates changed mode, preview, operation UUID and post-apply tenant, customer and digest', async () => {
  for (const version of [0,2]) {
    const mode = version ? 'fill' : 'create';
    const ops = [{...operations[0],rowId:version ? rowId : 'new:1'}];
    const result = {...plan,mode,version,skipped:0,protected:[]};
    const current = {...snapshot(),version:version+1,digest:after};
    const f = await fixture(({url,method}) => {
      if (method === 'GET') return Response.json(current);
      return Response.json(url.pathname.endsWith('-apply') ? {...result,version:version+1,digest:after} : result);
    });
    const input = await fillFile(f,version,ops);
    const po = '2026-SYN-ONLY-007';
    if (version) input.push('--po',po);
    const preview = await f.run('fill-preview',...input);
    assert.equal(preview.data.mode,mode);
    assert.equal(preview.data.previewHash,previewHash);
    assert.deepEqual(f.requests[0].body,{teamId:team,...lookup,id,version,operations:ops,...(version && {po})});
    assert.equal(f.requests[0].url.pathname,'/api/workspace/sales-entry-draft-fill-preview');
    const saved = await f.run('fill-apply',...input,...commit);
    assert.equal(saved.data.mode,mode);
    assert.equal(saved.data.verified,true);
    assert.equal(saved.data.version,version+1);
    assert.deepEqual(f.requests.map(r=>r.method),['POST','POST','GET']);
    assert.equal(f.requests[1].url.pathname,'/api/workspace/sales-entry-draft-fill-apply');
    assert.deepEqual(f.requests[1].body,{...f.requests[0].body,token:commit[1],previewHash});
    assert.equal(f.requests[2].url.searchParams.get('id'),id);
    current.customerId = 'wrong-customer';
    assert.equal((await f.run('fill-apply',...input,...commit)).error.code,'READBACK_FAILED');
    result.mode = mode === 'create' ? 'fill' : 'create';
    assert.equal((await f.run('fill-preview',...input)).error.code,'INVALID_RESPONSE');
  }
});

test('fill without customer PO verifies the automatic production number separately from edited cells', async () => {
  for (const version of [0,2]) {
    const mode = version ? 'fill' : 'create';
    const suggestedPo = version ? '2026-SYN-YB-009' : '2026-SYN-';
    const ops = [{...operations[0],rowId:version ? rowId : 'new:1'}];
    const proposal = {...plan,mode,version,suggestedPo,skipped:0,protected:[]};
    const current = {...snapshot(),version:version+1,digest:after};
    current.draft.order.po = suggestedPo;
    const f = await fixture(({url,method}) => {
      if (method === 'GET') return Response.json(current);
      return Response.json(url.pathname.endsWith('-apply') ? {...proposal,version:version+1,digest:after} : proposal);
    });
    const customerId = lookup.customerId;
    const input = await fillFile(f,version,ops,{customerId,customerPo:version ? '   ' : undefined});
    const preview = await f.run('fill-preview',...input);
    assert.equal(preview.data.suggestedPo,suggestedPo);
    assert.deepEqual(preview.next.actions,['sales entry fill-apply']);
    assert(!JSON.stringify(preview.next).includes(suggestedPo));
    assert.equal(preview.next.warnings.some(text=>text.includes('前缀')),version===0);
    assert.equal(preview.data.changed,1);
    assert.deepEqual(f.requests[0].body,{id,teamId:team,customerId,customerPo:'',version,operations:ops});
    const saved = await f.run('fill-apply',...input,...commit);
    assert.equal(saved.data.suggestedPo,suggestedPo);
    assert.equal(saved.next.status,'completed');
    assert.deepEqual(saved.next.actions,[]);
    assert.equal(saved.data.verified,true);
    assert.deepEqual(f.requests[1].body,{...f.requests[0].body,token:commit[1],previewHash});
    current.draft.order.po = '2026-SYN-OTHER';
    assert.equal((await f.run('fill-apply',...input,...commit)).error.code,'READBACK_FAILED');
    for (const bad of [42,' ',null,[], 'X'.repeat(257)]) {
      proposal.suggestedPo = bad;
      assert.equal((await f.run('fill-preview',...input)).error.code,'INVALID_RESPONSE');
    }
    assert(!(await fs.readFile(f.file('operations.jsonl'),'utf8')).includes(suggestedPo));
  }
});

test('entry fill refuses overwrites, clearing, substitute customer POs, empty operations and existing row IDs on creation', async () => {
  const f = await fixture(() => new Response('', {status:409}));
  for (const [version, changes, customer] of [
    [2, [{...operations[0],expected:''}]], [2, [{op:'clear',sheet:'lines',rowId,field:'color',expected:'C01'}]],
    [2, [operations[1]]], [0, [operations[0]]], [0, []], [2, [operations[0]],{customerId:' '}],
    [2, [operations[0]],{}], [2, [operations[0]],{...lookup,customerPo:null}],
    [2, [operations[0]],{...lookup,customerPo:'A'.repeat(257)}],
  ]) {
    const input = await fillFile(f,version,changes,customer);
    assert.equal((await f.run('fill-preview',...input)).error.code, 'INVALID_INPUT');
    assert.equal((await f.run('fill-apply',...input,...commit)).error.code, 'INVALID_INPUT');
  }
  assert.equal(f.requests.length,0);
  const input = await fillFile(f,2,[{...operations[0],rowId:'new:2'}]);
  assert.equal((await f.run('fill-apply',...input,...commit)).error.code,'CONFLICT');
  assert.equal(f.requests.length,1);
});
