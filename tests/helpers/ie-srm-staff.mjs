import assert from 'node:assert/strict';
import {build} from 'esbuild';

export async function testIeSrmStaff({source,input,basisKey,rfqMaterials,pass}){
 const outfile='test-output/ie-srm-staff-test.mjs';
 await build({entryPoints:['app/ie-srm-model.ts'],outfile,bundle:true,platform:'node',format:'esm',packages:'external'});
 const {loadSheet,publishPayload,distribute,checkedItems,removeSrmItem,omitBlankSrmItems}=await import('../../'+outfile);
 const materials=rfqMaterials(source,input);
 const suppliers=[{id:'sup-1',name:'合成甲'},{id:'sup-2',name:'合成乙'}];
 const editor={input,detail:{source,basisKey,draft:null}};
 const view={editor,materials,selected:['m1'],data:{suppliers,staffDraft:{draft:null,version:0}}};
 const draft=loadSheet(view,false);
 const first=draft.items[0];
 assert.equal(first.qty,String(input.quantity));
 assert.equal(first.materialId,'m1');
 assert.throws(()=>publishPayload(draft,suppliers,source.id,0,'token'),/标题/);
 first.files=[{id:'approved',name:'合成图纸.pdf',type:'application/pdf',size:80}];
 Object.assign(draft,{title:'合成询价',deadline:'2099-03-02T09:00',leadStart:'确认订单',freight:'供方承担',
  recipients:suppliers.map(s=>({supplierId:s.id,lines:[]}))});
 assert.throws(()=>publishPayload(draft,suppliers,source.id,0,'token'),/分配物料/);
 for(const supplier of suppliers)draft.recipients=distribute(first,draft.recipients,supplier.id,true);
 draft.recipients=distribute(first,draft.recipients,'sup-1',true,'approved');
 const requested=publishPayload(draft,suppliers,source.id,0,'token');
 assert.equal(requested.deadline,'2099-03-02T01:00:00.000Z');
 assert.deepEqual(requested.recipients.map(r=>r.lines[0].fileIds),[['approved'],[]]);
 assert.equal('files' in requested.items[0],false);
 assert.deepEqual(distribute(first,draft.recipients,'sup-1',false)[0].lines,[]);
 view.data.staffDraft.draft=draft;
 assert.deepEqual(loadSheet(view,false),draft);
 assert.throws(()=>loadSheet({...view,editor:{input,detail:{source,basisKey,draft:{version:2}}}},false),/BOM 已更新/);
 pass('按款询价按企业分发物料与附件，SRM 草稿核对来源版本，报价数量按核定批量换算');

 const extra={...first,materialId:'extra',name:'',qty:'',files:[{...first.files[0],id:'extra-file',name:'合成配件.pdf'}]};
 const saved={...draft,items:[first,extra],recipients:draft.recipients.map(target=>({
  ...target,lines:[...target.lines,{materialId:extra.materialId,fileIds:['extra-file']}]
 }))};
 const reopen=sheet=>loadSheet({...view,data:{suppliers,staffDraft:{draft:sheet,version:1}}},false);
 const loaded=reopen(saved);
 const before=structuredClone({source,input,materials,loaded,saved});
 assert.throws(()=>checkedItems(loaded),{message:/第 2 行.*名称/,materialId:'extra',field:'name'});
 const named={...loaded.items[1],name:'合成标准件'};
 for(const qty of ['', '0', '1.123456789']){
  assert.throws(()=>checkedItems({...loaded,items:[first,{...named,qty}]}),
   {message:/第 2 行.*需求量/,materialId:'extra',field:'qty'});
 }
 const reduced=removeSrmItem(loaded,'extra');
 assert.deepEqual(reduced,draft);
 const reopened=reopen(reduced);
 assert.deepEqual(reopened,reduced);
 assert.deepEqual(publishPayload(reopened,suppliers,source.id,1,'token'),{...requested,staffDraftVersion:1});
 assert.deepEqual({source,input,materials,loaded,saved},before);
 pass('SRM 草稿空名称和无效数量定位到具体行，删除空白行后回载和发布均只保留其余物料及原有授权');

 const complete={...loaded,items:[loaded.items[0],{...named,qty:'25'}]};
 const common={id:'desk-common',version:2,digest:'a'.repeat(64)};
 const selectedFiles=[[common,{id:'desk-part',version:1,digest:'b'.repeat(64)}],[common]];
 const withFiles=reopen({...complete,recipients:complete.recipients.map((r,i)=>({...r,deskFiles:selectedFiles[i]}))});
 const revised=removeSrmItem(withFiles,'m1');
 assert.deepEqual(revised.recipients.map(r=>r.deskFiles),selectedFiles);
 const send=publishPayload(reopen(revised),suppliers,source.id,1,'token');
 assert.deepEqual(send.recipients.map(r=>r.deskFiles),selectedFiles);
 assert.deepEqual(send.recipients.map(r=>r.lines[0].fileIds),[['extra-file'],['extra-file']]);
 pass('SRM 本单附件随企业保存和回载，删除物料只撤销该行旧附件，发布时保留共用和单独勾选的文件');
 const original=structuredClone(complete);
 const split={...complete,recipients:distribute(first,complete.recipients,'sup-2',false)};
 const unassigned=removeSrmItem(split,'extra');
 assert.deepEqual(unassigned.recipients,[draft.recipients[0],{supplierId:'sup-2',lines:[]}]);
 assert.throws(()=>publishPayload(reopen(unassigned),suppliers,source.id,1,'token'),/合成乙.*分配物料/);
 const remaining=removeSrmItem(complete,'m1');
 assert.deepEqual(remaining.items,[original.items[1]]);
 assert.deepEqual(remaining.recipients,suppliers.map(s=>({supplierId:s.id,lines:[{materialId:'extra',fileIds:['extra-file']}]})));
 const outgoing=publishPayload(reopen(remaining),suppliers,source.id,1,'token');
 assert.deepEqual(outgoing.items.map(row=>[row.materialId,row.qty]),[['extra',25]]);
 assert.deepEqual(outgoing.recipients,remaining.recipients);
 const empty=removeSrmItem(remaining,'extra');
 assert.deepEqual(empty.items,[]);
 assert.deepEqual(empty.recipients,suppliers.map(s=>({supplierId:s.id,lines:[]})));
 assert.throws(()=>checkedItems(empty),/至少保留/);
 assert.deepEqual(complete,original);
 assert.deepEqual({source,input,materials,loaded,saved},before);
 pass('SRM 删除有效行时同步撤销各企业对应图纸授权，保留勾选企业，空单不能分发，不改原草稿和 BOM');

 const part={...complete.items[1],name:'合成配件'};
 const standard={...named,materialId:'standard',qty:'100',files:[{...first.files[0],id:'standard-file',name:'合成标准件.pdf'}]};
 const selective={...split,items:[first,standard,part],recipients:distribute(part,split.recipients,'sup-1',false)};
 const expected=[draft.recipients[0],{supplierId:'sup-2',lines:[{materialId:'extra',fileIds:['extra-file']}]}];
 assert.deepEqual(selective.recipients,expected);
 const reselected=distribute(part,selective.recipients,'sup-1',true);
 assert.deepEqual(reselected[0].lines,[...expected[0].lines,{materialId:'extra',fileIds:[]}]);
 assert.deepEqual(reselected[1],expected[1]);
 const restored=reopen(selective);
 assert.deepEqual(restored,selective);
 const publish=sheet=>publishPayload(sheet,suppliers,source.id,1,'token');
 const single=publish({...restored,recipients:[restored.recipients[0]]});
 assert.deepEqual(single.items,requested.items);
 assert.deepEqual(single.recipients,[expected[0]]);
 const result=publish(restored);
 assert.deepEqual(result.items,checkedItems({...complete,items:[first,part]}).items);
 assert.deepEqual(result.recipients,expected);
 assert.deepEqual(restored,selective);
 assert.deepEqual(complete,original);
 assert.deepEqual({source,input,materials,loaded,saved},before);
 pass('SRM 同款按企业分别发出指定配件，未分配的标准件和图纸只留在草稿，重新勾选不恢复附件授权');

 assert.throws(()=>publish({...selective,recipients:[]}),/选择.*企业/);
 for(const line of [{materialId:'missing',fileIds:[]},{materialId:'m1',fileIds:['standard-file']}]){
  const invalid={...selective,recipients:[{supplierId:'sup-1',lines:[line]},expected[1]]};
  assert.throws(()=>publish(invalid),/物料或图纸已变化/);
 }
 pass('SRM 部分外发仍须选择企业，拒绝不存在的物料及跨行图纸授权');

 const blank={materialId:'blank',unit:'粒',name:'',spec:'',qty:'',requirement:'',files:[]};
 const spaces={...blank,materialId:'spaces',name:'　',spec:' ',qty:'  ',requirement:'\t'};
 const padded={...complete,items:[blank,complete.items[0],spaces,complete.items[1],{...blank,materialId:'end'}],
  recipients:complete.recipients.map(target=>({...target,lines:[
   {materialId:'blank',fileIds:[]},...target.lines,{materialId:'spaces',fileIds:[]},{materialId:'end',fileIds:[]}
  ]}))};
 const prior=structuredClone(padded);
 const cleaned=omitBlankSrmItems(padded);
 assert.deepEqual(cleaned,original);
 assert.deepEqual(reopen(cleaned),original);
 assert.deepEqual(checkedItems(reopen(padded)),checkedItems(original));
 assert.deepEqual(checkedItems(padded).sheet,original);
 assert.deepEqual(publishPayload(padded,suppliers,source.id,1,'token'),publishPayload(original,suppliers,source.id,1,'token'));
 assert.deepEqual(padded,prior);
 const onlyBlanks={...draft,items:[blank,spaces],recipients:suppliers.map(s=>({
  supplierId:s.id,lines:[{materialId:'blank',fileIds:[]}]
 }))};
 assert.deepEqual(omitBlankSrmItems(onlyBlanks),empty);
 assert.throws(()=>checkedItems(onlyBlanks),/至少保留/);
 pass('SRM 自动忽略首尾及中间全空行，清除对应分发且保留企业和其他附件，回载、核对和发布一致');

 for(const field of [{name:'合成配件'},{spec:'不锈钢'},{qty:'0'},{qty:'12'},{requirement:'抛光'},{files:first.files}]){
  const partial={...blank,...field};
  const mixed={...draft,items:[first,spaces,partial]};
  assert.deepEqual(omitBlankSrmItems(mixed).items,[first,partial]);
  assert.throws(()=>checkedItems(mixed),{message:/第 3 行/,materialId:'blank',field:field.name?'qty':'name'});
 }
 pass('SRM 保留有名称、规格、数量、加工要求或附件的未完成行，零数量也须逐行校验');
}
