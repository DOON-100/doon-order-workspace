import assert from 'node:assert/strict';
import {build} from 'esbuild';

export async function testIeSrmStaff({source,input,basisKey,rfqMaterials,pass}){
 const outfile='test-output/ie-srm-staff-test.mjs';
 await build({entryPoints:['app/ie-srm-model.ts'],outfile,bundle:true,platform:'node',format:'esm',packages:'external'});
 const {loadSheet,publishPayload,distribute}=await import('../../'+outfile);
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
}
