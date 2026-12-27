import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {main} from '../../dist/program.js';
import {salesEntryCommands} from '../../dist/sales-entry-catalog.js';
import {png, jpeg, paddedPng, sha} from '../sales-entry-images.mjs';

const runProcess = promisify(execFile);

export async function verifySalesEntry({services, dir, origin, env, root, pass, processState}) {
  assert.equal(env.DOON_SYNTHETIC_ONLY, '1');
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  assert(!['8787', '8797'].includes(new URL(origin).port));
  const {state, foundation} = services.sales_a;
  const session = await state.session(await state.config());
  const headers = {Cookie: session.cookie, Origin: origin, 'X-Workspace-Team': 't1', 'Content-Type': 'application/json', Connection:'close'};
  const id = randomUUID(), rowId = randomUUID();
  const order = {po:'', customerPo:'KEPT', customer:'C1', salesperson:'', billDate:'2026-10-01', deliveryDate:'',
    collection:'', orderType:'大货单', styleCode:'CP', customerGrade:'AAA', qualityGrade:'3Q'};
  const line = {image:'', drawing:'SYN-D', model:'', color:'C01', material:'AC', lensType:'optical', quantity:'',
    sourcePrice:'3.25', unit:'副', requestedDelivery:'', urgent:false, remark:'', pFields:{P10:'Black'}};
  const draft = {order, lines:[line], pColumns:['P10'], zhOverrides:{'0:P10':'黑色'}, layoutReady:true};
  async function createWebDraft(draftId, customerPo, lineId, po = '') {
    const created = await fetch(origin + '/api/workspace/sales-entry-draft-save', {
      method: 'POST', headers, body: JSON.stringify({
        id:draftId, teamId:'t1', customerId:'c1', token:randomUUID(), version:0,
        draft:{...draft, order:{...order, customerPo, po}}, rowIds:[lineId],
        ...(po ? {fixedPoYear:po.slice(0,4)} : {}),
      }),
    });
    assert.equal(created.status, 200);
    assert.equal((await created.json()).version, 1);
  }
  async function webDraft(draftId) {
    const response = await fetch(origin + '/api/workspace/sales-entry-draft?teamId=t1&id=' + draftId, {headers});
    assert.equal(response.status, 200);
    return response.json();
  }
  async function webNumber({billDate,orderType}) {
    const query = new URLSearchParams({teamId:'t1',customerId:'c1',year:billDate.slice(0,4),orderType});
    const response = await fetch(origin + '/api/workspace/sales-entry-number?' + query, {headers});
    assert.equal(response.status,200);
    return (await response.json()).po;
  }
  await createWebDraft(id, order.customerPo, rowId);
  const flag = process.argv.indexOf('--cli-root');
  const cliRoot = flag < 0 ? path.join(root, 'cli') : path.resolve(process.argv[flag + 1]);
  const binary = flag < 0 ? process.execPath : path.join(cliRoot, 'node.exe');
  const tested = new Set();
  async function run(action, ...params) {
    const args = ['sales','entry',action,...params,'--team','t1','--json'];
    let raw = '';
    if (processState) {
      // Keep the event loop free to process idle HTTP socket closures between CLI processes.
      const result = await runProcess(binary, [path.join(cliRoot, 'dist/index.js'), ...args],
        {windowsHide:true, encoding:'utf8', env:{...env, DOON_CLI_HOME:processState.directory}});
      raw = result.stdout;
    } else {
      const stdout = process.stdout.write;
      process.stdout.write = chunk => {raw += chunk; return true;};
      try { assert.equal(await main(args, foundation), 0, raw); }
      finally { process.stdout.write = stdout; }
    }
    const result = JSON.parse(raw);
    assert.equal(result.ok, true);
    assert.equal(result.command, 'sales entry ' + action);
    assert(result.next.message);
    assert(result.next.actions.every(name => salesEntryCommands.some(cmd => cmd.name === name)));
    if (action === 'draft-find' && !result.data.target) assert.equal(result.next.status, 'needs_confirmation');
    else if (action.endsWith('-apply') || (action.endsWith('-preview') && !result.data.changed && !result.data.columnsChanged)) {
      assert.equal(result.next.status, 'completed');
      assert.deepEqual(result.next.actions, []);
    }
    else if (action === 'page-show') assert.equal(result.next.status, 'conflict');
    else assert.equal(result.next.status, 'ready');
    tested.add(result.command);
    return result.data;
  }
  const rules = await run('rules');
  assert.equal(rules.teamId,'t1');
  assert.equal(rules.schemaVersion,1);
  assert.equal(rules.parts.length,67);
  assert.equal(rules.header.find(field=>field.field==='customer').writable,false);
  assert.equal(rules.line.find(field=>field.field==='quantity').requiredForApproval,true);
  const optionalFields = ['modelName','model','customerColor','sku'];
  const clips = ['GJ','GJ-AC','GJ-TI','GJ-AC+TI'];
  assert.deepEqual(rules.optionalColumns.fields.map(item=>item.field),optionalFields);
  assert.deepEqual(rules.optionalColumns.default,[]);
  assert.deepEqual(rules.line.find(item=>item.field==='lensType').optionalMaterials,clips);
  assert.deepEqual(rules.partCells.channels,['source','zh','en']);
  assert.deepEqual(rules.lookup.required,['customerId']);
  assert.deepEqual(rules.lookup.optional,['customerPo','po']);
  assert.equal(rules.images.writable,true);
  assert.equal(rules.images.maxNoteImages,4);
  const raw = await fetch(origin+'/api/workspace/sales-entry-rules',{headers});
  assert.equal(raw.status,200);
  assert.deepEqual(await raw.json(),rules);
  const exported = path.join(dir,'sales-entry-rules.json');
  assert((await run('rules','--output',exported)).file.sha256);
  assert.deepEqual(JSON.parse(await fs.readFile(exported,'utf8')),rules);
  pass();
  assert((await run('draft-list')).page.rows.some(row => row.id === id));
  assert.equal((await run('draft-show', id)).page.rows[0].rowId, rowId);
  assert.equal((await run('cell-get', id, '--row','1','--field','P10','--channel','zh')).cell.value, '黑色');
  assert.equal((await run('empty-cells', id, '--field','quantity')).page.rows[0].rowId, rowId);
  await assert.rejects(services.admin_test.foundation.salesEntry().read('draft-show', id, {team:'t1'}), {code:'FORBIDDEN'});
  pass();
  const input = path.join(dir, 'sales-entry-edit.json');
  await fs.writeFile(input, JSON.stringify({id, operations:[
    {sheet:'header', op:'set', field:'customerPo', value:'AUTO'},
    {sheet:'lines', rowId, op:'set', field:'quantity', value:'12'},
    {sheet:'lines', rowId, op:'set', field:'color', expected:'C01', value:'C02'},
  ]}));
  const edit = ['--input', input, '--version', '1'];
  const preview = await run('edit-preview', ...edit);
  assert.equal(preview.changed, 2);
  assert.equal(preview.skipped, 1);
  assert.equal((await run('draft-show', id)).record.version, 1);
  const apply = [...edit, '--preview-hash', preview.previewHash, '--request-id', randomUUID()];
  const before = await run('progress');
  assert.deepEqual(before.scope,{teamId:'t1',readOnly:true});
  assert(![...before.inFlight,...before.runs].some(row=>row.id===id));
  const saved = await run('edit-apply', ...apply);
  assert.equal(saved.version, 2);
  assert.equal(saved.verified, true);
  const progress = await run('progress');
  const recent = progress.runs.filter(row=>row.id===id);
  assert.equal(recent.length,1);
  assert.deepEqual(recent[0],{runId:recent[0].runId,id,version:1,phase:'done',totalChanges:2,skipped:1});
  assert(!JSON.stringify(progress).includes(order.customerPo));
  assert.equal((await run('edit-apply', ...apply)).version, 2);
  const changes = await run('changes', id, '--since-version','1');
  assert.equal(changes.page.rows.find(row => row.key === 'lines.' + rowId + '.quantity')?.meta.origin, 'cli');
  const current = await webDraft(id);
  assert.equal(current.draft.order.customerPo, 'KEPT');
  assert.equal(preview.suggestedPo, await webNumber(order));
  assert.equal(saved.suggestedPo, preview.suggestedPo);
  assert.equal(current.draft.order.po, preview.suggestedPo);
  assert.equal(current.draft.lines[0].quantity, '12');
  assert.equal(current.draft.lines[0].color, 'C02');
  assert.equal(current.draft.zhOverrides['0:P10'], '黑色');
  pass();

  const customers = await run('customers', '--search', 'C1', '--limit', '1', '--offset', '0');
  const customer = customers.page.rows[0];
  assert.equal(customer.id, 'c1');
  assert.equal(customer.teamId, 't1');
  assert.equal(customer.customerCode, 'C1');
  assert(customer.salespeople.includes(customer.salesName));
  const customerId = customer.id;
  async function find(customerPo,po) {
    const file = path.join(dir, 'sales-entry-find.json');
    await fs.writeFile(file, JSON.stringify({customerId, customerPo}));
    const result = await run('draft-find', '--input', file, ...po ? ['--po',po] : []);
    assert.equal(result.teamId, 't1');
    assert.equal(result.customerId, customerId);
    return result;
  }
  async function plan(customerPo, target, operations, po, optionalColumns) {
    const file = path.join(dir, 'sales-entry-fill-' + target.id + '.json');
    await fs.writeFile(file, JSON.stringify({id:target.id, customerId, customerPo, operations, po, optionalColumns}));
    const args = ['--input', file, '--version', String(target.version)];
    const preview = await run('fill-preview', ...args);
    assert.match(preview.previewHash, /^[0-9a-f]{64}$/);
    const requestId = randomUUID();
    const submit = [...args, '--preview-hash', preview.previewHash, '--request-id', requestId];
    const options = {team:'t1', input:file, version:String(target.version), requestId, previewHash:preview.previewHash};
    return {preview, options, apply:() => run('fill-apply', ...submit)};
  }

  // The web-entered price must survive a mixed batch that also fills a blank cell.
  const existing = await find('KEPT');
  assert.equal(existing.matches.length, 1);
  assert.deepEqual(existing.target, {id, version:2});
  const filling = await plan('KEPT', existing.target, [
    {sheet:'lines', rowId, op:'set', field:'sourcePrice', value:'9.00'},
    {sheet:'lines', rowId, op:'set', field:'model', value:'SYN-M'},
  ]);
  assert.equal(filling.preview.mode, 'fill');
  assert.equal(filling.preview.changed, 1);
  assert.equal(filling.preview.skipped, 1);
  assert.equal(filling.preview.page.rows.find(row => row.protected)?.key, 'lines.' + rowId + '.sourcePrice');
  assert.deepEqual(await webDraft(id), current);
  const filled = await filling.apply();
  assert.equal(filled.mode, 'fill');
  assert.equal(filled.verified, true);
  assert.equal(filled.version, 3);
  const afterFill = await webDraft(id);
  assert.deepEqual(afterFill.draft, {...current.draft, lines:[{...current.draft.lines[0], model:'SYN-M'}]});
  assert.deepEqual(afterFill.rowIds, [rowId]);
  assert.equal((await run('cell-get', id, '--row-id', rowId, '--field', 'sourcePrice')).cell.meta.origin, 'web');
  pass();

  const customerPo = 'SYN-W3-ENTRY-NEW';
  const missing = await find(customerPo);
  assert.deepEqual(missing.matches, []);
  assert.equal(missing.target.version, 0);
  const creating = await plan(customerPo, missing.target, [
    {sheet:'header', op:'set', field:'orderType', value:'样板单'},
    {sheet:'lines', rowId:'new:1', op:'set', field:'drawing', value:'SYN-NEW-A'},
    {sheet:'lines', rowId:'new:1', op:'set', field:'quantity', value:'2'},
    {sheet:'lines', rowId:'new:1', op:'set', field:'lensType', value:'sun'},
    {sheet:'lines', rowId:'new:2', op:'set', field:'drawing', value:'SYN-NEW-B'},
  ]);
  assert.equal(creating.preview.mode, 'create');
  assert.equal(creating.preview.skipped, 0);
  assert.equal((await find(customerPo)).matches.length, 0, 'Preview must not create a draft');
  const created = await creating.apply();
  assert.equal(created.mode, 'create');
  assert.equal(created.version, 1);
  assert.equal(created.verified, true);
  assert.equal((await creating.apply()).version, 1);
  const found = await find('  ｓｙｎ — Ｗ３－ｅｎｔｒｙ－ｎｅｗ  ');
  assert.equal(found.matches.length, 1);
  assert.deepEqual(found.target, {id:missing.target.id, version:1});
  const entry = await webDraft(found.target.id);
  assert.equal(entry.draft.order.customerPo, customerPo);
  assert.equal(entry.draft.order.customer, customer.customerCode);
  assert.equal(entry.draft.order.salesperson, customer.salesName);
  assert.equal(entry.draft.order.orderType, '样板单');
  assert.equal(creating.preview.suggestedPo, await webNumber(entry.draft.order));
  assert.equal(created.suggestedPo, creating.preview.suggestedPo);
  assert.equal(entry.draft.order.po, created.suggestedPo);
  assert.equal(entry.fixedPoYear, undefined);
  assert.equal(entry.draft.layoutReady, true);
  assert(entry.draft.pColumns.includes('P39'));
  assert.deepEqual(entry.draft.lines.map(row => row.drawing), ['SYN-NEW-A', 'SYN-NEW-B']);
  assert.equal(entry.draft.lines[0].quantity, '2');
  assert.equal(new Set(entry.rowIds).size, 2);
  pass();

  // Without either reference the caller must explicitly choose an existing draft or the version-zero option.
  const choices = await find();
  assert.equal(choices.target,null);
  assert(choices.matches.some(row => row.id === id));
  assert.equal(choices.newDraft.version,0);
  const unnumbered = await plan(undefined, choices.newDraft, [
    {sheet:'header', op:'set', field:'orderType', value:'大货单'},
    {sheet:'lines', rowId:'new:1', op:'set', field:'drawing', value:'SYN-NO-PO'},
  ]);
  const savedNoPo = await unnumbered.apply();
  const chosen = await webDraft(savedNoPo.id);
  assert.equal(chosen.draft.order.customerPo,'');
  assert.equal(chosen.draft.order.po,await webNumber(chosen.draft.order));
  assert.equal(chosen.draft.order.po,unnumbered.preview.suggestedPo);
  assert.equal(savedNoPo.verified,true);
  const selection = (await find('  ')).matches.find(row=>row.id===chosen.id);
  assert.equal(selection.version,1);
  const resume = await plan(undefined, selection, [
    {sheet:'lines', rowId:chosen.rowIds[0], op:'set', field:'drawing', value:'SYN-IGNORED'},
    {sheet:'lines', rowId:chosen.rowIds[0], op:'set', field:'quantity', value:'3'},
  ]);
  assert.equal(resume.preview.skipped,1);
  assert.equal(resume.preview.changed,1);
  assert.equal((await resume.apply()).verified,true);
  const resumed = await webDraft(chosen.id);
  assert.equal(resumed.draft.lines[0].drawing,'SYN-NO-PO');
  assert.equal(resumed.draft.lines[0].quantity,'3');
  assert.deepEqual(resumed.draft.order,chosen.draft.order);
  pass();

  const duplicateId = randomUUID();
  await createWebDraft(duplicateId, customerPo, randomUUID());
  const ambiguous = await find(customerPo);
  assert.deepEqual(new Set(ambiguous.matches.map(row => row.id)), new Set([found.target.id, duplicateId]));
  assert.equal(ambiguous.target, null);
  assert.deepEqual(await webDraft(found.target.id), entry);
  pass();

  // A web draft appeared after a preview that had no matching order.
  const racePo = 'SYN-W3-ENTRY-RACE';
  const candidate = await plan(racePo, (await find(racePo)).target, [
    {sheet:'header', op:'set', field:'orderType', value:'大货单'},
    {sheet:'lines', rowId:'new:1', op:'set', field:'drawing', value:'SYN-RACE'},
  ]);
  const webId = randomUUID();
  await createWebDraft(webId, racePo, randomUUID());
  const human = await webDraft(webId);
  await assert.rejects(foundation.salesEntry().edit('fill-apply', candidate.options), {code:'CONFLICT'});
  assert.deepEqual((await find(racePo)).target, {id:webId, version:1});
  assert.deepEqual(await webDraft(webId), human);
  pass();

  // Only the production number identifies this web draft. Keep both original header values.
  const byNumberId = randomUUID(), byNumberRow = randomUUID(), productionPo = '2026-C1-901';
  const externalPo = 'SYN-W3-EXTERNAL';
  await createWebDraft(byNumberId,'',byNumberRow,productionPo);
  const byNumber = await find(externalPo,productionPo);
  assert.deepEqual(byNumber.target,{id:byNumberId,version:1});
  const additional = await plan(externalPo,byNumber.target,[
    {op:'set',sheet:'lines',rowId:byNumberRow,field:'model',value:'SYN-BY-NUMBER'},
  ],productionPo);
  assert.equal((await additional.apply()).verified,true);
  const reread = await webDraft(byNumberId);
  assert.equal(reread.draft.order.po,productionPo);
  assert.equal(reread.draft.order.customerPo,'');
  assert.equal(reread.draft.lines[0].model,'SYN-BY-NUMBER');
  const conflicts = await find('KEPT',productionPo);
  assert.equal(conflicts.matches.length,2);
  assert.equal(conflicts.target,null);
  const singleId = randomUUID();
  await createWebDraft(singleId,'SYN-W3-SINGLE',randomUUID(),'2026-C1-902');
  const single = await find('SYN-W3-SINGLE','2026-C1-903');
  assert.deepEqual(single.matches.map(row=>row.id),[singleId]);
  assert.equal(single.target,null);
  assert.match(single.warning,/核对/);
  pass();

  // Original images go to the authenticated API only. Reads and receipts contain markers and hashes.
  const photoPo='SYN-W3-PHOTO', photoTarget=(await find(photoPo)).target;
  const productPath='SYN-PRODUCT.png', notePath='SYN-NOTE.jpg', noteKey='note.images.1';
  await fs.writeFile(path.join(dir,productPath),png);
  await fs.writeFile(path.join(dir,notePath),jpeg);
  const rowUpload = {op:'set',sheet:'lines',rowId:'new:1',field:'image',file:productPath};
  const noteUpload = {op:'set',sheet:'note',field:'images.1',file:notePath};
  const uploading = await plan(photoPo,photoTarget,[
    {op:'set',sheet:'lines',rowId:'new:1',field:'drawing',value:'SYN-PHOTO'},rowUpload,noteUpload,
  ]);
  const receipts = uploading.preview.page.rows;
  assert.equal(receipts[1].sha256,sha(png));
  assert.equal(receipts[2].sha256,sha(jpeg));
  assert.equal(receipts[2].bytes,jpeg.length);
  assert(!JSON.stringify(receipts).includes('data:image/'));
  await fs.writeFile(path.join(dir,productPath),paddedPng(8192));
  await assert.rejects(foundation.salesEntry().edit('fill-apply',uploading.options),{code:'CONFLICT'});
  assert.equal((await find(photoPo)).matches.length,0);
  await fs.writeFile(path.join(dir,productPath),png);
  const uploaded=await uploading.apply();
  assert.equal(uploaded.verified,true);
  assert.equal(uploaded.version,1);
  const photoId = uploaded.id, detail = await run('draft-show',photoId);
  const photoRow = detail.page.rows[0].rowId, imageKey='lines.'+photoRow+'.image';
  assert.deepEqual(detail.record.imageHashes,{[imageKey]:sha(png),[noteKey]:sha(jpeg)});
  assert.equal(detail.page.rows[0].image,'[image]');
  const download=path.join(dir,'SYN-DOWNLOADED.png');
  const cell = await run('cell-get',photoId,'--path',imageKey,'--output',download);
  assert.equal(cell.cell.sha256,sha(png));
  assert.deepEqual(await fs.readFile(download),png);
  const kept=await plan(photoPo,{id:photoId,version:1},[{...rowUpload,rowId:photoRow,file:notePath},noteUpload]);
  assert.equal(kept.preview.changed,0);
  assert.equal(kept.preview.skipped,2);
  assert.equal((await kept.apply()).version,1);
  pass();

  const imageInput = path.join(dir,'image-edit.json');
  const editImages = async (version,operations) => {
    await fs.writeFile(imageInput,JSON.stringify({id:photoId,operations}));
    const args=['--input',imageInput,'--version',String(version)];
    const preview=await run('edit-preview',...args);
    const result=await run('edit-apply',...args,'--preview-hash',preview.previewHash,'--request-id',randomUUID());
    assert.equal(result.verified,true);
    return preview;
  };
  const replace={...rowUpload,rowId:photoRow,file:notePath,expected:sha(png)};
  const replaced=await editImages(1,[replace,{...noteUpload,field:'images.2',file:productPath}]);
  assert.equal(replaced.page.rows[0].beforeSha256,sha(png));
  assert.equal(replaced.page.rows[0].sha256,sha(jpeg));
  assert.equal((await run('cell-get',photoId,'--path',imageKey)).cell.sha256,sha(jpeg));
  const clear={op:'clear',sheet:'note',field:'images.1',expected:sha(jpeg)};
  await fs.writeFile(imageInput,JSON.stringify({id:photoId,operations:[clear]}));
  await assert.rejects(foundation.salesEntry().edit('edit-preview',{input:imageInput,team:'t1',version:'2'}),{code:'REQUEST_REJECTED'});
  await fs.writeFile(imageInput,JSON.stringify({id:photoId,operations:[replace]}));
  await assert.rejects(foundation.salesEntry().edit('edit-preview',{input:imageInput,team:'t1',version:'2'}),{code:'CONFLICT'});
  const removed=await editImages(2,[{...clear,field:'images.2',expected:sha(png)},clear,
    {op:'clear',sheet:'lines',field:'image',rowId:photoRow,expected:sha(jpeg)}]);
  assert.equal(removed.changed,3);
  const empty=await run('draft-show',photoId);
  assert.deepEqual(empty.record.imageHashes,{});
  assert.equal(empty.page.rows[0].image,'');
  assert.deepEqual(empty.record.note.images,[]);
  pass();

  // Four 2 MiB originals exceed the previous 8 MiB JSON transport limit after base64 encoding.
  const large = paddedPng(2*1024*1024);
  await fs.writeFile(path.join(dir,productPath),large);
  const images = Array.from({length:4},(_,index)=>({...noteUpload,field:'images.'+(index+1),file:productPath}));
  const batch = await editImages(3,images);
  assert.equal(batch.changed,4);
  assert(batch.page.rows.every(value=>value.bytes===large.length && value.sha256===sha(large)));
  pass();

  const mixedPo = 'SYN-MIXED-OPTIONAL', sku = '000aB-SYN-MIXED';
  const emptyHeader = await plan(mixedPo,(await find(mixedPo)).target,[],undefined,['modelName']);
  assert.equal(emptyHeader.preview.changed,0);
  assert.equal(emptyHeader.preview.columnsChanged,true);
  const first = await emptyHeader.apply();
  assert.equal(first.verified,true);
  const firstDraft = await webDraft(first.id);
  assert.deepEqual(firstDraft.draft.optionalColumns,['modelName']);
  const mixedRows = [...clips,'AC'].map((material,i)=>({
    material, drawing:'SYN-CLIP-'+i, ...(i===0 && {sku,customerColor:'001',model:'0A'}),
  }));
  const mixed = await plan(mixedPo,first,mixedRows.flatMap((row,i)=>Object.entries(row).map(([field,value])=>({
    sheet:'lines',rowId:i ? 'new:'+i : firstDraft.rowIds[0],op:'set',field,value,
  }))));
  assert.deepEqual(mixed.preview.previousOptionalColumns,['modelName']);
  assert.deepEqual(mixed.preview.optionalColumns,optionalFields);
  const savedMixed = await mixed.apply();
  assert.equal(savedMixed.verified,true);
  const web = await webDraft(savedMixed.id);
  assert.deepEqual(web.draft.optionalColumns,optionalFields);
  assert.deepEqual(web.draft.pColumns,[]);
  assert.equal(web.draft.lines[0].sku,sku);
  const actual = await run('draft-show',savedMixed.id);
  assert.deepEqual(actual.record.optionalColumns,optionalFields);
  assert.deepEqual(actual.page.rows.map(row=>row.lensType),Array(5).fill(''));
  assert.equal((await run('cell-get',savedMixed.id,'--row','1','--field','sku')).cell.value,sku);
  const emptyLenses = await run('empty-cells',savedMixed.id,'--field','lensType');
  assert.deepEqual(emptyLenses.page.rows.map(row=>row.requiredForApproval),[false,false,false,false,true]);
  const changed = await run('changes',savedMixed.id,'--since-version','1','--limit','100');
  assert.equal(changed.page.rows.find(row=>row.key==='optionalColumns.sku')?.value,true);
  const args = ['--input',input,'--version',String(savedMixed.version)];
  await fs.writeFile(input,JSON.stringify({id:savedMixed.id,operations:[],optionalColumns:[]}));
  await assert.rejects(foundation.salesEntry().edit('edit-preview',{team:'t1',input,version:String(savedMixed.version)}),{code:'REQUEST_REJECTED'});
  await fs.writeFile(input,JSON.stringify({id:savedMixed.id,operations:[],optionalColumns:optionalFields.slice(1)}));
  const headerEdit = await run('edit-preview',...args);
  assert.equal(headerEdit.columnsChanged,true);
  assert.equal(headerEdit.changed,0);
  const headerResult = await run('edit-apply',...args,'--preview-hash',headerEdit.previewHash,'--request-id',randomUUID());
  assert.equal(headerResult.version,savedMixed.version+1);
  assert.deepEqual((await webDraft(savedMixed.id)).draft.optionalColumns,optionalFields.slice(1));
  assert.equal((await run('cell-get',savedMixed.id,'--path','optionalColumns.modelName')).cell.value,false);
  pass();

  // Publish a temporary page using a separate synthetic web session. The two CLI commands only read it.
  const webLogin = await fetch(origin + '/api/auth/login', {
    method:'POST', headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({username:'sales_a',password:'Synthetic-Only-2026!'}),
  });
  assert.equal(webLogin.status,200);
  const webHeaders = {...headers,Cookie:webLogin.headers.get('set-cookie').split(';')[0]};
  const workspace = await fetch(origin + '/api/workspace/sales-entry',{headers:webHeaders});
  assert.equal(workspace.status,200);
  const {draftPageOwnerId:ownerId} = await workspace.json();
  assert(ownerId);
  const pageId = randomUUID(), localId = 'SYN-PERSONAL', teamId = 't1';
  const currentForm = {id:'',teamId,customerId,status:'editing',draft:{...draft,optionalColumns:['sku'],
    order:{...order,customerPo:'SYN-PAGE-CURRENT'},lines:[{...line,sku,image:'[image]',remark:'SYN-PAGE-PRIVATE'}]}};
  const local = {...currentForm,id:localId,status:'local',draft:{...draft,
    order:{...order,customerPo:'SYN-PAGE-LOCAL'},note:{text:'SYN-LOCAL-NOTE',images:['[image]']}}};
  const pageState = {view:'new',mode:'new',modal:'',preview:'pmc',visible:true,
    focus:{field:'drawing',row:1},current:currentForm,drafts:[local]};
  const pagePath = '/api/workspace/sales-entry-page-state';
  const publish = async (seq, fields) => {
    const response = await fetch(origin + pagePath,{method:'POST',headers:webHeaders,
      body:JSON.stringify({teamId,pageId,ownerId,seq,...fields})});
    assert.equal(response.status,200);
    assert.equal((await response.json()).accepted,true);
  };
  await publish(1,{state:pageState});
  const [tab] = (await run('page-state')).pages;
  assert.equal(tab.pageId,pageId);
  assert.equal(tab.current.customerPo,currentForm.draft.order.customerPo);
  assert.deepEqual(tab.focus,pageState.focus);
  assert.equal(tab.drafts[0].id,localId);
  const page = await run('page-show',pageId);
  assert.equal(page.scope.readOnly,true);
  assert.equal(page.record.status,'editing');
  assert.deepEqual(page.record.optionalColumns,['sku']);
  assert.equal(page.page.rows[0].sku,sku);
  assert.equal(page.page.rows[0].image,'[image]');
  assert.equal(page.page.rows[0].remark,currentForm.draft.lines[0].remark);
  const personal = await run('page-show',pageId,'--draft',localId);
  assert.equal(personal.record.status,'local');
  assert.deepEqual(personal.record.note,local.draft.note);
  assert.equal(personal.page.rows[0].zhOverrides.P10,'黑色');
  assert(!(await run('draft-list')).page.rows.some(row=>row.customerPo===local.draft.order.customerPo));
  await publish(2,{closed:true});
  assert.deepEqual((await run('page-state')).pages,[]);
  await assert.rejects(foundation.salesEntry().pageShow(pageId,{team:teamId}),{code:'FORBIDDEN'});
  const db = new DatabaseSync(path.join(env.DOON_DATA_DIR,'workspace.sqlite'),{readOnly:true});
  try {
    const audit = db.prepare("SELECT * FROM cli_operations WHERE command LIKE 'sales entry page-%'").all();
    assert.deepEqual(new Set(audit.map(row=>row.command)),new Set(['sales entry page-show','sales entry page-state']));
    assert(audit.every(row=>row.path===pagePath && row.method==='GET' && row.operation==='view' && row.username==='sales_a'));
    const log = JSON.stringify(audit);
    assert(!log.includes(pageId) && !log.includes(localId) && !log.includes('SYN-PAGE'));
    for (const [action,method] of [['rules','GET'],['progress','GET'],['draft-find','POST']]) {
      const reads = db.prepare('SELECT * FROM cli_operations WHERE command=?').all('sales entry '+action);
      assert(reads.length>0 && reads.every(row=>row.method===method && row.operation==='view'));
      assert(!JSON.stringify(reads).includes(productionPo));
    }
    const uploads = db.prepare("SELECT * FROM cli_operations WHERE command LIKE 'sales entry %'").all();
    const auditText = JSON.stringify(uploads);
    for (const secret of [productPath,notePath,'data:image/',sha(png),sha(jpeg),photoPo,mixedPo,sku])
      assert(!auditText.includes(secret));
  } finally { db.close(); }
  assert.deepEqual(tested, new Set(salesEntryCommands.map(c => c.name)));
  pass();
  return [...tested];
}
