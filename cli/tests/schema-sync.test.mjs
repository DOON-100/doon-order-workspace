import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {ArWriteService} from '../dist/ar-write.js';
import {EngineeringWriteService} from '../dist/engineering-write.js';
import {QuoteWriteService} from '../dist/quote-write.js';
import {validateWriteInput} from '../dist/write-input.js';
import {store,session} from './helpers.mjs';

async function fixture(Service, respond) {
  const state = await store();
  await state.setup('https://employee.test');
  await state.saveSession(session('https://employee.test'));
  const calls = [];
  const service = new Service(state, async (url, init) => {
    const request = new URL(url);
    calls.push({request, init});
    if (request.pathname.endsWith('/ar-cli-contract')) return Response.json({contract:'ar-cli-v1'});
    const data = respond(request, init);
    return data instanceof Response ? data : Response.json(data);
  });
  const input = async data => {
    const file = path.join(state.directory, 'synthetic.json');
    await fs.writeFile(file, JSON.stringify(data));
    return file;
  };
  return {service, input, calls};
}

test('IE forms keep the Excel formula inputs and omit unrelated file metadata', async () => {
  const sourceFormula = {
    version:'ie-source-excel-v1', sourceFilename:'synthetic.xlsx', sourceSha256:'a'.repeat(64),
    costExchangeRateCnyPerUsd:7.1, quoteExchangeRateCnyPerUsd:7.2, finalExchangeRateCnyPerUsd:null,
    factoryMarkupRate:0, resultBasis:'source-C73-D73',
  };
  const {service} = await fixture(QuoteWriteService, () => ({
    quote:{id:'q', version:1, calculationMode:'source-excel-v1', sourceFormula:{...sourceFormula, privateFile:'hidden'}},
  }));
  const {record} = await service.form('ie', 'q');
  assert.equal(record.calculationMode, 'source-excel-v1');
  assert.deepEqual(record.sourceFormula, sourceFormula);
  const {calculationMode,sourceFormula:formula} = service.schema('ie').fields;
  validateWriteInput(record.sourceFormula, formula.properties);
  validateWriteInput({calculationMode:'standard'}, {calculationMode});
  validateWriteInput({}, {calculationMode, sourceFormula:formula});
  assert.throws(() => validateWriteInput({...sourceFormula, resultBasis:'guess'}, formula.properties), {code:'INVALID_INPUT'});
});

test('IE note-only edits keep material codes, supplier snapshots and legacy rows intact', async () => {
  const legacy = {id:'m1',basePrice:0,usage:null,coefficient:1,notApplicable:false};
  const offer = {...legacy,id:'m2',materialCode:'SYN-010-L',unit:'件',basePrice:1.234567,
    catalogId:'catalog',catalogVersion:3,priceSource:'synthetic'};
  const materials = [legacy, offer, {...legacy,id:'m3',materialCode:'00123'}];
  const lines = [{id:'l1',quantityMin:100,quantityMax:null,materials,processes:[],outsourcing:[]}];
  let quote = {id:'q',version:2,customerAccountId:'c',exchangeRateCnyPerUsd:null,notes:'old',lines,tooling:[]};
  const {service,input,calls} = await fixture(QuoteWriteService, (_url,init) => {
    if (init.method === 'POST') quote = {...JSON.parse(init.body),version:3};
    return {ok:true,quote};
  });
  assert.equal(service.schema('ie').updateOnly,true);
  assert.equal(service.schema('ie').fields.id.required,true);
  assert.equal(service.schema('ie').fields.version.min,1);
  assert.match(service.schema('ie').semantics,/\/ie-quotes\?tab=desk/);
  await assert.rejects(service.save('ie',await input({notes:'new'}),'0'),{code:'UNSUPPORTED_OPERATION',message:/\/ie-quotes\?tab=desk/});
  await assert.rejects(service.save('ie',await input({notes:'missing id'}),'2'),{code:'INVALID_INPUT',message:/\/ie-quotes\?tab=desk/});
  assert.deepEqual(calls,[]);
  assert.deepEqual((await service.form('ie','q')).record.lines,lines);
  const {record} = await service.save('ie',await input({id:'q',notes:'updated'}),'2');
  assert.deepEqual(calls.map(c=>c.init.method),['GET','GET','POST','GET']);
  const posted = JSON.parse(calls[2].init.body);
  assert.equal(posted.notes,'updated');
  assert.deepEqual(posted.lines,lines);
  assert.deepEqual(record.lines,lines);
  const fields = service.schema('ie').fields.lines.items.properties.materials.items.properties;
  assert.throws(()=>validateWriteInput({...legacy,materialCode:'x'.repeat(241)},fields),{code:'INVALID_INPUT'});
});

test('drawing fields accept single or multiple people and only return the authorized roster', async () => {
  const assignees = [{id:'a',name:'A'}, {id:'b',name:'B'}];
  const row = {id:'d',version:3,assignees,assignee:'A、B'};
  let authorized = false;
  const {service, input, calls} = await fixture(EngineeringWriteService, (_url, init) => {
    if (init.method === 'POST') return {ok:true, record:row};
    return {records:[row], ...(authorized ? {assignmentMembers:[{...assignees[0],privateField:'hidden'}]} : {})};
  });
  const fields = service.schema('drawing').fields;
  validateWriteInput({assignee:'A'}, fields);
  assert.throws(() => validateWriteInput({assignees:Array(21).fill(assignees[0])}, fields), {code:'INVALID_INPUT'});
  assert.throws(() => validateWriteInput({assignees:[{name:'A',admin:true}]}, fields), {code:'INVALID_INPUT'});
  assert.equal(Object.hasOwn(await service.references('drawing'),'assignmentMembers'), false);
  authorized = true;
  assert.deepEqual((await service.references('drawing')).assignmentMembers,[assignees[0]]);
  const result = await service.saveDrawing(await input({id:row.id,assignees}), '2');
  assert.deepEqual(result.record.assignees,assignees);
  assert.deepEqual(JSON.parse(calls.find(call=>call.init.method==='POST').init.body), {id:row.id,assignees,version:2});
});

test('invoice imports support the legacy cutoff and explicit scope, and statement fields accept additional currencies', async () => {
  const service = new ArWriteService(await store());
  const fields = service.schema('invoice-import').fields;
  const invoice = {invoiceNo:'SYN-1',documentType:'PI',invoiceDate:'2026-10-01',currency:'JPY',amountCents:null,sourceSheet:'S',sourceCells:[],issues:[]};
  const manifest = {customerId:'c',sourceAsOf:null,invoices:[invoice],statementRows:[],issues:[]};
  validateWriteInput({...manifest,sourceCutoff:'1'},fields);
  validateWriteInput({...manifest,scopeMode:'explicit'},fields);
  assert.throws(() => validateWriteInput({...manifest,scopeMode:'any'},fields),{code:'INVALID_INPUT'});
  for (const currency of ['USD','JPY','AUD','CAD']) {
    validateWriteInput({customerId:'c',teamId:'t',currency,asOf:'2026-10-01'},service.schema('statement').fields);
  }
  assert(service.schema('master-link').fields.targetKind.enum.includes('ar_order_pi'));
});

test('AR master writes verify authorized rows, team and converted amounts without retry', async () => {
  const change = {
    id:'master',version:1,sourceHash:'a'.repeat(64),customerId:'c',teamId:'t',currency:'JPY',amountBasis:'opening_balance',
    asOf:null,amountCents:null,receivedCents:null,balanceCents:100,reviewStatus:'pending',reason:'synthetic',
    exchangeRate:'0.05',baseAmountCents:null,baseBalanceCents:5,receivingEntity:'doon_jp',paymentMethod:'bank_transfer',
  };
  const item = {...change,version:2,kind:'ar_master_entry',privateField:'hidden'};
  let response = {rows:[item],totalsByCurrency:{JPY:{balanceCents:100}}};
  const {service,input,calls} = await fixture(ArWriteService, (_url,init) => init.method==='POST' ? {ok:true,item} : response);
  const file = await input(change);
  const {record} = await service.save('master-save',file,randomUUID());
  assert.equal(record.baseBalanceCents,5);
  assert.equal(record.exchangeRate,'0.05');
  assert.equal(record.privateField,undefined);
  assert.deepEqual(Object.fromEntries(calls.at(-1).request.searchParams), {customerId:'c',teamId:'t',id:'master'});
  assert.deepEqual((await service.list('master')).totals,{JPY:{balanceCents:100}});
  for (const mismatch of [{teamId:'other'},{baseBalanceCents:6}]) {
    response = {rows:[{...item,...mismatch}]};
    await assert.rejects(service.save('master-save',file,randomUUID()), {code:'READBACK_FAILED'});
  }
  assert.equal(calls.filter(call=>call.init.method==='POST').length,3);
  response = Response.json({error:'denied'}, {status:403});
  await assert.rejects(service.form('master','master',{teamId:'other'}), {code:'FORBIDDEN'});
});
