import assert from 'node:assert/strict';
import {build} from 'esbuild';
import * as XLSX from 'xlsx';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';

export async function testIeProductionBom({ok,call,pass,rawRecords,rawInsert,rawUpdate}){
 const initial=rawRecords();
 const actor=id=>{
  const {userId,email,name}=initial.find(row=>row.kind==='member'&&row.id===id);
  return {userId,email,displayName:name,fullName:name};
 };
 const member=initial.find(row=>row.kind==='ie_quote_policy').engineerMemberId;
 const engineer=actor(member),other=actor('ie_test_synthetic-other');
 const account={kind:'customer_account',id:'synthetic-bom-customer',customer:'合成生产客户',customerCode:'SYN-PROD',
  active:true,salesName:'',serviceName:'',pmcName:'',quoteMemberIds:[],version:1};
 const source=sourceFixture(account,{id:'synthetic-production-bom'});
 rawInsert(account);rawInsert(source);
 const team='synthetic-bom-team';
 rawInsert({kind:'customer_project_team',id:team,name:'合成投产组',active:true,customerIds:[account.id]});
 const get='ie-production-bom?id='+source.id,save='ie-production-bom-save';
 const read=()=>ok(get,undefined,engineer);
 const post=body=>ok(save,body,engineer);
 const blocked=async(body,status=400)=>assert.equal((await call(save,body,engineer)).status,status);
 assert.equal((await call(get,undefined,other)).status,403);
 assert.equal((await call(get,undefined,undefined,'GET',{'X-Workspace-Team':'__ungrouped'})).status,403);
 const before=await read();
 assert.equal(before.version,0);assert.equal(before.data.rows[1].unit,'');
 assert(!JSON.stringify(before).includes('basePrice'));
 const detail=await ok('ie-quote-sources?id='+source.id,undefined,engineer);
 const input={...detail.input,materialEdits:[{id:'m1',usage:4}],units:[{id:'m2',unit:'个',reason:'核对材料单位'}]};
 const quote=await ok('ie-quote-source-save',{draftVersion:0,basisKey:detail.basisKey,input},engineer);
 const body=(view,action='save')=>({id:source.id,basisKey:view.basisKey,version:view.version,action,data:view.data});
 await blocked(body(before),409);
 const current=await read();
 assert.equal(current.data.rows[0].qty,4);assert.equal(current.data.rows[1].unit,'个');
 assert.equal((await call(save,body(current),other)).status,403);
 const adminView=await ok(get);
 assert.equal((await call(save,body(adminView),undefined,'POST',{'X-Workspace-Team':team})).status,409);
 await blocked({...body(current),updatedBy:'other'});
 await blocked(body(current,'lock'));
 const draft=await post(body(current));
 assert.equal(draft.version,1);
 assert.deepEqual(await post(body(current)),draft);
 await blocked({...body(current),data:{...current.data,orderQty:2}},409);
 pass('生产 BOM 绑定授权客户、工作组和已保存核价版本，独立保存、拒绝过期写入且重试不增版');

 const data=structuredClone(draft.data);
 data.finish={code:'FG',unit:'副',number:'B001'};
 data.groups.胶圈={code:'FRAME',unit:'副',number:'B002',qty:2};
 Object.assign(data.rows[0],{code:'RAW',slot:'胶圈',out:2});
 Object.assign(data.rows[1],{code:'M2',slot:'pack'});
 data.orderQty=50;
 const lock={...body(draft,'lock'),data};
 for(const invalid of [{code:'raw'},{code:'frame'},{loss:null},{loss:100},{loss:-1},{out:0},{unit:'个，件'},{slot:''}]){
  const copy=structuredClone(lock);
  Object.assign(copy.data.rows[1],invalid);
  await blocked(copy);
 }
 await blocked({...lock,data:{...data,rows:[data.rows[0],data.rows[0]]}});
 await blocked({...lock,data:{...data,finish:{...data.finish,number:'Ｂ００２'}}});
 await blocked({...lock,data:{...data,orderQty:2.5}});
 await blocked({...lock,data:{...data,color:'C99'}},409);
 const locked=await post(lock);
 assert.equal(locked.locked,1);assert.equal(locked.batch,50);
 assert.deepEqual(await post(lock),locked);
 assert.deepEqual(await post(body(locked,'lock')),locked);
 const first=await ok(get+'&version=1',undefined,engineer);
 assert.deepEqual(first,locked);
 const next=await post({...body(await read(),'lock'),data:{...data,orderQty:null}});
 assert.equal(next.locked,2);assert.equal(next.batch,source.quantity);
 assert.equal((await ok(get+'&version=1',undefined,engineer)).batch,50);
 assert.equal((await call(get+'&version=3',undefined,engineer)).status,404);
 const unchanged=await ok('ie-quote-sources?id='+source.id,undefined,engineer);
 assert.deepEqual(unchanged.input,quote.input);assert.deepEqual(unchanged.draft,quote.draft);
 const rows=rawRecords(),record=rows.find(row=>row.kind==='ie_production_bom'&&row.sourceId===source.id);
 const revisions=rows.filter(row=>row.kind==='ie_production_bom_revision'&&row.bomId===record.id);
 assert.equal(revisions.length,3);
 assert.equal(rows.filter(row=>row.kind==='audit'&&row.targetId===record.id&&row.actorId===member).length,3);
 const firstSnapshot=revisions.find(row=>row.locked===1);
 rawUpdate({...firstSnapshot,batch:999});
 assert.equal((await call(get+'&version=1',undefined,engineer)).status,409);
 rawUpdate(firstSnapshot);
 await ok('ie-quote-source-save',{draftVersion:1,basisKey:quote.basisKey,input:{...quote.input,quantity:200,materialEdits:[{id:'m1',usage:9}]}},engineer);
 const changed=await read();
 assert.equal(changed.originChanged,true);assert.equal(changed.batch,200);
 assert.equal(changed.data.rows[0].qty,4);assert.equal(changed.quote.rows[0].qty,9);
 assert.equal((await ok(get+'&version=2',undefined,engineer)).batch,source.quantity);
 pass('投产版校验编码冲突、重复领用、用量与损耗，锁定后按原版本回读并核验，保留历次投产副数且不回写核价');

 const module=await build({entryPoints:['lib/ie-production-bom-workbook.ts'],write:false,bundle:true,format:'esm',platform:'browser',target:'es2022'});
 const {exportProduction,importProduction}=await import('data:text/javascript;base64,'+Buffer.from(module.outputFiles[0].contents).toString('base64'));
 const template=new Uint8Array(exportProduction(locked,'template'));
 const parsed=importProduction(template,'template.xlsx',data);
 assert.deepEqual(parsed.data,{...data,file:'template.xlsx'});assert.deepEqual(parsed.changes,[]);
 const sheet=(buffer,name)=>XLSX.utils.sheet_to_json(XLSX.read(buffer,{type:'array'}).Sheets[name],{header:1,defval:''});
 const pack=sheet(template,'包装备料');
 assert.equal(pack.length,3);assert.equal(pack[1][4],'FRAME');assert.equal(pack[1][9],100);
 assert.equal(pack[2][4],'M2');assert.equal(pack[2][9],50);
 assert.throws(()=>exportProduction(draft,'kingdee'),/锁定/);
 const exported=sheet(exportProduction(locked,'kingdee'),'sheet1');
 assert.equal(exported.length,6);assert.equal(exported[3][0],'B002');assert.equal(exported[3][8],'RAW');
 assert.equal(exported[4][0],'B001');assert.equal(exported[4][8],'FRAME');
 assert.equal(exported[5][0],'');assert.equal(exported[5][8],'M2');
 const csv=text=>importProduction(new TextEncoder().encode('行标识,色号,物料编码,用量\n'+text),'bom.csv',data);
 const update=csv('m1,C01,00002,3');
 assert.deepEqual(update.missing,['m2']);assert.equal(update.data.rows[0].code,'00002');
 assert.equal(update.data.rows[0].qty,3);assert.equal(update.data.rows[1].skip,false);
 assert.throws(()=>csv('m1,C01,11,1\nm1,C01,22,3'),/重复匹配/);
 assert.throws(()=>csv('m1,C02,11,1'),/款色/);
 assert.throws(()=>csv('m1,C01,11,abc'),/非负数字/);
 pass('生产回填表往返、CSV 款色校验和缺行保留，包装不展开一级原料，金蝶分父项组单且仅允许锁定版导出');

 const aliases=['桩头正面角花','中梁庄头正面角花','脾头外大角花','脾内片仔','丝通','胶框','螺母螺帽胶垫片',
  '螺丝','螺丝-夹口','螺丝-铰链','钉铰+后铰','天地盖','3角螺杆','烟斗碗','水晶片','后铰链角花','脾外片仔','丝通','胶框拼料'];
 const catalog=sourceFixture(account,{id:'synthetic-bom-alias',materials:aliases.map((name,i)=>({
  ...source.materials[0],id:'alias-'+i,name,specification:i===5?'5厚':'',unit:'',unitStatus:'unknown'
 }))});
 Object.assign(catalog.materials[7],{unitStatus:'candidate',candidateUnit:'粒'});
 Object.assign(catalog.materials[16],{unitStatus:'confirmed',unit:'副'});
 Object.assign(catalog.materials[17],{unitStatus:'conflict',candidateUnit:'粒',alternateUnit:'副'});
 rawInsert(catalog);
 const direct=await ok('ie-production-bom?id='+catalog.id,undefined,engineer);
 assert.deepEqual(direct.data.rows.map(row=>row.slot),['pack','pack','pack','pack','烧焊','','pack','','烧焊','pack',
  '','','','','','','','烧焊','']);
 assert.equal(direct.data.rows[0].unit,'粒');
 assert.equal(direct.data.rows[6].unit,'');
 assert.equal(direct.data.rows[7].unit,'粒');
 assert.equal(direct.data.rows[16].unit,'副');
 assert.equal(direct.data.rows[17].unit,'');
 assert.equal(direct.routing['alias-7'],undefined);
 const routeBundle=await build({entryPoints:['lib/ie-production-bom.ts'],write:false,bundle:true,format:'esm',platform:'node'});
 const {productionFromQuote}=await import('data:text/javascript;base64,'+Buffer.from(routeBundle.outputFiles[0].contents).toString('base64'));
 const routes=[{id:'alias-18',slot:'胶圈'},{id:'alias-0',slot:'牛角',unit:'付'}];
 const supported=productionFromQuote(catalog,undefined,routes);
 assert.equal(supported.rows[5].slot,'胶圈');assert.equal(supported.rows[5].unit,'副');
 assert.equal(supported.rows[0].slot,'牛角');assert.equal(supported.rows[0].unit,'付');
 const noFactor=productionFromQuote(catalog,{units:[],materialEdits:[{id:'alias-5',coefficient:0}]},routes);
 assert.equal(noFactor.rows[5].slot,'');
 const formal=(text)=>importProduction(new TextEncoder().encode('行标识,物料名称,单位,用量,半成品分类,层级\n'+text),'formal.csv',direct.data);
 assert.equal(formal('alias-0,桩头正面角花,粒,1,烧焊,一级').data.rows[0].slot,'烧焊');
 assert.equal(formal('alias-7,螺丝,粒,1,,二级').data.rows[0].slot,'pack');
 assert.equal(formal(',脾尾角花,粒,1,,').data.rows[0].slot,'pack');
 pass('生产 BOM 按部位别名和板料证据带出，保留原去向、正式表分类和单位冲突，通用螺丝只带单位');

 // 同款配色只借用已锁定的领料去向，不能复制其它配色的生产数据。
 const customer2={...account,id:'synthetic-bom-customer-2',customer:'合成生产客户乙',customerCode:'SYN-PROD-2'};
 rawInsert(customer2);
 const lines=Array.from({length:9},(_,i)=>({...source.materials[0],id:'part-'+i,name:'合成通用件'+i,
  specification:'SPEC-'+i,materialCode:i?'PART-'+i:''}));
 function colorSource(color,overrides={},customer=account){
  const row=sourceFixture(customer,{id:'synthetic-bom-route-'+color,model:'SYN-ROUTE',color,materials:lines,
   sheetIndex:Number(color.slice(1))+10,...overrides});
  rawInsert(row);
  return row.id;
 }
 const view=id=>ok('ie-production-bom?id='+id,undefined,engineer);
 const publish=(id,state,action='save')=>post({id,basisKey:state.basisKey,version:state.version,action,data:state.data});
 const donor=colorSource('C10'),recipient=colorSource('C11'),independent=colorSource('C12');
 const mine=await view(independent);
 mine.data.rows[0].slot='木架';
 await publish(independent,mine);
 const setup=await view(donor);
 setup.data.finish={code:'FG-10',unit:'副',number:'FINISH-10'};
 setup.data.orderQty=500;
 for(const line of setup.data.rows)line.slot='pack';
 Object.assign(setup.data.rows[0],{code:'FORMAL-10',qty:5,out:2,loss:3,launch:'合成计划'});
 setup.data.rows[7].name='合成替代件';
 setup.data.rows[8].pos='合成替代部位';
 const pending=await publish(donor,setup);
 assert.equal((await view(recipient)).data.rows[0].slot,'');
 await publish(donor,pending,'lock');
 const inferred=await view(recipient);
 assert.equal(inferred.version,0);
 assert.equal(inferred.data.rows[0].slot,'pack');
 assert.equal(inferred.routing[lines[0].id].slot,'pack');
 assert.ok(inferred.routing[lines[0].id].reason.trim());
 assert.deepEqual(inferred.data.rows[0],{...mine.data.rows[0],slot:'pack'});
 assert.deepEqual(inferred.data.finish,mine.data.finish);
 assert.equal(inferred.data.orderQty,null);
 assert.deepEqual((await view(independent)).data,mine.data);
 assert.equal(inferred.data.rows[7].slot,'');
 assert.equal(inferred.data.rows[8].slot,'');
 assert.equal(rawRecords().filter(r=>r.kind==='ie_production_bom'&&r.sourceId===recipient).length,0);
 pass('生产 BOM 仅自动带出同款已锁定配色的领料去向，不带生产编码、投产数量、损耗或计划，不覆盖已有草稿');

 const mismatched=structuredClone(lines);
 mismatched[1].id='other-line';
 mismatched[2].name='合成通用件异名';
 mismatched[3].specification='SPEC-OTHER';
 mismatched[4].materialCode='PART-OTHER';
 mismatched[5].usage=2;
 mismatched[6].unit='副';
 const partial=await view(colorSource('C13',{materials:mismatched}));
 assert.deepEqual(partial.data.rows.map(r=>r.slot),lines.map((_,i)=>i?'':'pack'));
 for(const id of [colorSource('C14',{drawingVersion:'R2'}),colorSource('C15',{drawingNo:'OTHER'}),
   colorSource('C16',{model:'OTHER'}),colorSource('C17',{},customer2)]){
  const isolated=await view(id);
  assert.ok(isolated.data.rows.every(row=>!row.slot));
  assert.equal(Object.keys(isolated.routing??{}).length,0);
 }
 pass('同款投产去向复用按客户、款号、图号和图版隔离，逐项核对行号、名称、规格、原编码、报价用量和单位');

 const modified=await view(donor);
 modified.data.rows[0].slot='semi';
 const savedAgain=await publish(donor,modified);
 assert.equal((await view(recipient)).data.rows[0].slot,'pack');
 await publish(donor,savedAgain,'lock');
 const refreshed=await view(recipient);
 assert.equal(refreshed.data.rows[0].slot,'semi');
 refreshed.data.rows[0].slot='pack';
 refreshed.data.rows[0].code='FORMAL-11';
 refreshed.data.finish={code:'FG-11',unit:'副',number:'FINISH-11'};
 for(const i of [7,8])refreshed.data.rows[i].slot='pack';
 const chosen=await publish(recipient,refreshed,'lock');
 assert.equal(chosen.data.rows[0].slot,'pack');
 const conflicting=await view(colorSource('C18'));
 assert.equal(conflicting.data.rows[0].slot,'');
 assert.equal(conflicting.routing?.[lines[0].id],undefined);
 assert.equal(conflicting.data.rows[1].slot,'pack');
 assert.equal((await view(independent)).data.rows[0].slot,'木架');
 const donorArchive=await ok('ie-production-bom?id='+donor+'&version=1',undefined,engineer);
 assert.equal(donorArchive.data.rows[0].slot,'pack');
 assert.equal(donorArchive.data.rows[0].qty,5);
 pass('后续草稿不覆盖已锁定依据，仅采用每色最新锁定版，允许人工改选，跨配色冲突仅让对应物料待核，历史版保留');
}
