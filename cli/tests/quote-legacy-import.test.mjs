import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile,truncate} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {CliInvocation,cliInvocation} from '../dist/client.js';
import {QuoteLegacyImportService} from '../dist/quote-legacy-import.js';
import {store,session,temporary} from './helpers.mjs';

const origin='https://employee.test',team='synthetic-team';
const route='/api/workspace/ie-quote-source-import';
const previewKey='a'.repeat(64);
// 仅测文件边界和传输。工作簿内容由服务端解析器及其合成测试负责。
const bytes=Buffer.from('PK\x03\x04synthetic-workbook');
const digest=createHash('sha256').update(bytes).digest('hex');
const row=(index,status='ready')=>({
 id:'ie_source_'+digest+'_'+index,sheetIndex:index,sheet:'col.'+index,status,
 customerCode:'SYN',customerName:'合成客户',model:'SYN-MODEL',color:String(index),artwork:false,
 materials:1,unpriced:0,cost:0,cny:null,usd:null,warnings:['待核实计价基数'],privateData:'never-return'
});
function result(preview=true,overrides={}){
 return {preview,previewKey,sheetCount:5,rows:[row(2),row(3,'conflict'),row(5)],
  insertedIds:preview?[]:[row(2).id,row(5).id],...overrides};
}
async function fixture(transport,loggedIn=true){
 const state=await store();
 await state.setup(origin);
 if(loggedIn)await state.saveSession(session(origin));
 const file=join(await temporary(),'synthetic.xlsx');
 await writeFile(file,bytes);
 const options={file,team,previewKey,sheets:'5,2',confirm:true};
 return {service:new QuoteLegacyImportService(state,transport),options};
}

test('旧报价预览只传文件和工作组，审计只记录预览，保留缺失值和明确零值',async()=>{
 const invocation=new CliInvocation();
 invocation.select('engineering ie-quotes legacy-preview');
 const {service,options}=await fixture(async(url,request)=>{
  assert.equal(url,origin+route+'-preview');
  assert.equal(request.method,'POST');
  assert.equal(request.headers['X-Workspace-Team'],team);
  assert.equal(request.headers['X-Doon-CLI-Phase'],'preview');
  assert.equal(request.headers['X-Doon-CLI-Invocation'],invocation.id);
  assert.deepEqual([...request.body.keys()],['file']);
  const file=request.body.get('file');
  assert.equal(file.name,'synthetic.xlsx');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);
  return Response.json(result());
 });
 const output=await cliInvocation.run(invocation,()=>service.preview(options));
 assert.deepEqual(invocation.entry(0,false).operations,['preview']);
 assert.equal(output.previewKey,previewKey);
 assert.equal(output.rows[0].cost,0);
 assert.equal(output.rows[0].cny,null);
 assert.equal(output.rows[1].status,'conflict');
 assert.equal(output.rows[0].privateData,undefined);
 assert.deepEqual(output.rows[0].warnings,['待核实计价基数']);
});

test('未确认、无效预览键、含糊选页、非法工作组和不合规文件均不发请求',async()=>{
 let requests=0;
 const transport=async()=>{requests++;throw Error();};
 const {service,options}=await fixture(transport);
 for(const sheets of ['','all','0','2,2','3,','1-3','1.2','01','101','2, 3'])
  await assert.rejects(service.import({...options,sheets}),{code:'INVALID_ARGUMENT'});
 await assert.rejects(service.import({...options,confirm:false}),{code:'CONFIRMATION_REQUIRED'});
 await assert.rejects(service.import({...options,previewKey:'invalid'}),{code:'INVALID_ARGUMENT'});
 await assert.rejects(service.preview({...options,team:' '}),{code:'INVALID_ARGUMENT'});
 await assert.rejects(service.preview({...options,file:'synthetic.xlsm'}),{code:'INVALID_INPUT'});
 await writeFile(options.file,'not an xlsx');
 await assert.rejects(service.preview(options),{code:'INVALID_INPUT'});
 await truncate(options.file,12*1024*1024+1);
 await assert.rejects(service.preview(options),{code:'INVALID_INPUT'});
 const anonymous=await fixture(transport,false);
 await assert.rejects(anonymous.service.preview(anonymous.options),{code:'AUTH_REQUIRED'});
 assert.equal(requests,0);
});

test('旧报价导入只提交指定页签，一次同组台账回读，原样重放不误报新建',async()=>{
 for(const replayed of [false,true]){
  const calls=[];
  const {service,options}=await fixture(async(url,request)=>{
   calls.push([url,request.method,request.headers['X-Workspace-Team']]);
   if(request.method==='POST'){
    assert.equal(request.body.get('previewKey'),previewKey);
    assert.equal(request.body.get('sheetIndexes'),'[5,2]');
    assert.equal(request.body.get('file').name,'synthetic.xlsx');
    return Response.json(result(false,replayed?{
     previewKey:'b'.repeat(64),insertedIds:[],rows:[row(2,'existing'),row(3,'conflict'),row(5,'existing')]
    }:{}));
   }
   return Response.json({items:[2,4,5].map(index=>({...row(index),draftVersion:replayed?2:1}))});
  });
  const output=await service.import(options);
  assert.deepEqual(calls,[[origin+route,'POST',team],[origin+'/api/workspace/ie-quote-sources','GET',team]]);
  assert.equal(output.replayed,replayed);
  assert.deepEqual(output.insertedIds,replayed?[]:[row(2).id,row(5).id]);
  assert.deepEqual(output.records.map(r=>r.sheetIndex),[2,5]);
  assert(output.records.every(r=>r.draftVersion===(replayed?2:1)&&!('privateData' in r)));
 }
});

test('异常回执和缺少草稿标记待核实，冲突和权限错误保留原因，均不自动重放',async()=>{
 for(const [response,code,uncertain] of [
  [new Response(null,{status:409}),'CONFLICT',false],
  [new Response(null,{status:403}),'FORBIDDEN',false],
  [Response.json(result(false,{insertedIds:[row(2).id]})),'INVALID_RESPONSE',true],
  [Response.json(result(false,{previewKey:'b'.repeat(64)})),'INVALID_RESPONSE',true],
  [Response.json(result(false,{rows:[row(2),row(2)]})),'INVALID_RESPONSE',true],
  [Response.json(result(false)),'READBACK_FAILED',true]
 ]){
  let writes=0;
  const {service,options}=await fixture(async(_url,request)=>{
   if(request.method==='POST'){writes++;return response;}
   return Response.json({items:[{...row(2),draftVersion:1}]});
  });
  await assert.rejects(service.import(options),e=>e.code===code&&!!e.details.outcomeUnknown===uncertain);
  assert.equal(writes,1);
 }
});
