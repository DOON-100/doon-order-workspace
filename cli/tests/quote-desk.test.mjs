import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {QuoteDeskService} from '../dist/quote-desk.js';
import {store,session,temporary} from './helpers.mjs';

const bytes=Buffer.from('504b030401020304','hex');
const sha256=createHash('sha256').update(bytes).digest('hex');
const id='ie_source_'+sha256+'_3',basisKey='b'.repeat(64);
const team='team-1',origin='https://employee.test';
const type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function fixture(){
 const state=await store();
 await state.setup(origin,false);
 await state.saveSession(session(origin));
 const material={id:'part-1',name:'合成配件',usage:3,unit:'',unitStatus:'unknown',basePrice:0,hidden:'SENSITIVE'};
 const source={id,kind:'ie_quote_source',version:1,model:'SYN-DESK',color:'C01',customerAccountId:'account-1',
  filename:'synthetic.xlsx',sheet:'col.C01',sheetIndex:3,sha256,unpricedCount:1,
  materials:[{...material,usage:1}],original:{cost:0,cny:null,usd:0},raw:'SENSITIVE'};
 const data={
  list:{items:[{...source,id:'other',model:'other'},source,{...source,id:'color-2',color:'C02'}],
   customers:[{id:'SENSITIVE'}],deleted:[{id:'SENSITIVE'}]},
  detail:{source,draft:{version:2},basisKey,profile:{version:1,rfq:'SYN-RFQ'},legacyWorkbook:{canDownload:true},
   input:{id,version:1,quantity:310,fees:{labor:0,plating:null},bom:{rows:[material]},
    units:[{id:material.id,unit:'副'}],materialEdits:[{id:material.id,basePrice:null}]},
   trial:{amounts:{cost:null,material:0},sale:{targetCny:null},materialAmounts:[null],pendingUnits:0,issues:[]}},
  flow:{id,basisKey,draftVersion:2,version:4,stage:'submitted',allowed:['review'],issues:[],currency:'CNY',
   history:[{stage:'submitted',note:'合成记录',hidden:'SENSITIVE'}]},
  bytes
 };
 const calls=[];
 const service=new QuoteDeskService(state,async(url,init)=>{
  const {pathname,searchParams}=new URL(url);
  calls.push({path:pathname,query:Object.fromEntries(searchParams),method:init.method,team:init.headers['X-Workspace-Team']});
  if(data.denied)return new Response(null,{status:data.denied});
  if(pathname==='/api/workspace/ie-quote-sources')return Response.json(searchParams.has('id')?data.detail:data.list);
  if(pathname==='/api/workspace/ie-desk-flow')return Response.json(data.flow);
  if(pathname==='/api/workspace/ie-quote-legacy-download')return new Response(data.bytes,{headers:{'Content-Type':type}});
  return new Response(null,{status:404});
 });
 return {data,service,calls,state};
}

test('报价工作台按工作组查询，在分页前筛选，保留草稿 BOM 调整值与原价，省略内部字段',async()=>{
 const {service,calls,data}=await fixture();
 const list=await service.list({team,search:'syn-desk',limit:'1',offset:'1'});
 assert.equal(list.page.total,2);
 assert.equal(list.page.rows[0].id,'color-2');
 const show=await service.show(id,{team});
 assert.equal(show.record.draftVersion,2);
 assert.equal(show.origin.original.cost,0);
 assert.equal(show.origin.original.cny,null);
 assert.equal(show.materials[0].usage,3);
 assert.equal(show.materials[0].basePrice,null);
 assert.equal(show.materials[0].unit,'副');
 assert.equal(show.pricing.fees.labor,0);
 assert.equal(show.trial.amounts.cost,null);
 assert(!JSON.stringify({show,list}).includes('SENSITIVE'));
 delete data.detail.input.bom;
 assert.equal((await service.show(id,{team})).materials[0].usage,1);
 assert(calls.every(c=>c.method==='GET'&&c.team===team));
 data.detail.source.id='wrong';
 await assert.rejects(service.show(id,{team}),{code:'INVALID_RESPONSE'});
});

test('工程复核只读当前款色，拒绝串单、核价依据变化及过期版本',async()=>{
 const {service,calls,data}=await fixture();
 const result=await service.review(id,{team});
 assert.equal(result.record.color,'C01');
 assert.equal(result.review.stage,'submitted');
 assert.equal(result.review.history[0].note,'合成记录');
 assert(!JSON.stringify(result).includes('SENSITIVE'));
 assert.deepEqual(calls[1],{path:'/api/workspace/ie-desk-flow',query:{id,draft:'2'},method:'GET',team});
 const original=data.flow;
 for(const update of [{id:'wrong'},{basisKey:'c'.repeat(64)},{draftVersion:1}]){
  data.flow={...original,...update};
  await assert.rejects(service.review(id,{team}),{code:'CONFLICT'});
 }
 data.detail.draft=null;
 data.flow={...original,draftVersion:0,stage:'draft',issues:['请先保存核价草稿。']};
 assert.equal((await service.review(id,{team})).review.issues[0],'请先保存核价草稿。');
 assert.equal(calls.at(-1).query.draft,'0');
 assert(calls.every(c=>c.method==='GET'&&c.team===team));
});

test('整本原件下载复核权限和摘要，同名或异常文件不落盘',async()=>{
 const {service,calls,data}=await fixture();
 const output=path.join(await temporary(),'synthetic.xlsx');
 data.detail.legacyWorkbook.canDownload=false;
 await assert.rejects(service.download(id,{team,output}),{code:'NOT_IN_SCOPE'});
 assert.equal(calls.length,1);
 data.detail.legacyWorkbook.canDownload=true;
 data.bytes=Buffer.concat([bytes,Buffer.from('invalid')]);
 await assert.rejects(service.download(id,{team,output}),{code:'INVALID_RESPONSE'});
 await assert.rejects(stat(output),{code:'ENOENT'});
 data.bytes=bytes;
 const saved=await service.download(id,{team,output});
 assert.equal(saved.file.sha256,sha256);
 assert.deepEqual(calls.at(-1),{path:'/api/workspace/ie-quote-legacy-download',query:{id,legacy:'1'},method:'GET',team});
 await assert.rejects(service.download(id,{team,output}),{code:'OUTPUT_EXISTS'});
 await assert.rejects(service.download(id,{team,output:output+'.txt'}),{code:'INVALID_ARGUMENT'});
 assert.deepEqual(await readFile(output),bytes);
});

test('非法编号、无权和过期会话均不继续读取或下载',async()=>{
 const {service,calls,data,state}=await fixture();
 await assert.rejects(service.review(' '),{code:'INVALID_ARGUMENT'});
 await assert.rejects(service.list({team:'\n'}),{code:'INVALID_ARGUMENT'});
 assert.equal(calls.length,0);
 data.denied=403;
 await assert.rejects(service.review(id,{team}),{code:'FORBIDDEN'});
 data.denied=401;
 await assert.rejects(service.list({team}),{code:'AUTH_REQUIRED'});
 assert.equal(await state.session(await state.config()),null);
 await assert.rejects(service.show(id,{team}),{code:'AUTH_REQUIRED'});
 assert.equal(calls.length,2);
});
