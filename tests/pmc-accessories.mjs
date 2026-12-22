import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({stdin:{contents:`
  export * from './lib/pmc-accessories';
  export {accessoryLines,collectAccessories} from './lib/pmc-accessory-sync';
  export {mesInboundSummary} from './lib/mes-dashboard-analytics';
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{
  name:'readonly-sales',setup(b){
    b.onResolve({filter:/^(cloudflare:workers|\.\/store)$/},()=>({path:'readonly',namespace:'synthetic'}));
    b.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'export const env={},snapshot=null,commit=null;export class AppError extends Error {}'}));
  },
}]});
const {collectAccessories,accessoryLines,joinAccessories,accessoryTotals,accessoryMatches,mesInboundSummary}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const now=Date.now(),no='2099-SYN-400',customer='SYN';
const line=(id,part,unit,qty)=>({id,material_number:'PJ-SYN-'+part,material_name:'配件 '+part,unit_name:unit,
  qty,out_qty:0,un_out_qty:qty,close_state:'1',delivery_date:'2099-04-12'});
const lines=[line('a','A','粒',42),line('b','A-X','粒',70),line('c','B','片',60)];
const row={id:'sale',bill_no:no,bill_status:'C',customer_number:customer};
const sale={...row,material_entity:[...lines,{material_number:'FR-05',material_name:'镜架'}]};
const work=lines.map((l,i)=>({workorderNo:no+'-'+(i+1),customerNo:customer,unit:l.unit_name,planQty:l.qty,
  materialSpec:l.material_number,materialDesc:l.material_name,materialNo:l.id,completedQty:null,endTime:'2099-04-05'}));
const read=async op=>op==='salesList'?{rows:[row],page:1,total_page:1,count:1}:sale;
const cache=await collectAccessories(read,work,undefined,now,Infinity);
assert.equal(cache.failed,false);
const matched=joinAccessories(cache.entries[0].lines,work,new Map());
assert.deepEqual(matched.map(x=>x.jobs[0].no),work.map(x=>x.workorderNo));
assert.deepEqual(accessoryTotals(matched,'2099-04-06'),{orders:1,jobs:3,units:[['粒',112],['片',60]],late:0,soon:1,ready:0,verify:0});
assert.equal(matched[0].productionDue,null);
assert.ok(accessoryMatches(matched[0],'productionLate','2099-04-06'));
const pmc={orders:[{key:'p',orderNo:'p',inboundShortage:9}],links:{main:'p'},accessoryLinks:Object.fromEntries(work.map(w=>[w.workorderNo,no]))};
const summary=mesInboundSummary(pmc,[...work,{workorderNo:'main'},{workorderNo:'unknown'}]);
assert.equal(summary.total,9);
assert.equal(summary.unmatched,1);
assert.equal(summary.accessories.length,3);
const original=cache.entries[0].lines;
for(const change of [{unit:'片'},{customerNo:'other'},{salesorderNo:'other'},{materialDesc:'其他物料'},{materialSpec:'other'}]){
  assert.equal(joinAccessories(original,[{...work[0],...change}],new Map()).flatMap(r=>r.jobs).length,0);
}
assert.equal(joinAccessories([...original,{...original[0],id:'duplicate'}],work,new Map())[0].jobs.length,0);
const split=joinAccessories(original,[{...work[0],planQty:20,completedQty:22},
  {...work[0],workorderNo:no+'-4',planQty:22,completedQty:4}],new Map());
assert.equal(split[0].productionDue,18);
assert.equal(split[0].remaining,42);
const convert=change=>accessoryLines({...sale,material_entity:[{...lines[0],...change}]},cache.entries[0],'date')[0];
assert.equal(convert({out_qty:20,un_out_qty:22,return_qty:2}).remaining,22);
assert.equal(convert({out_qty:20,un_out_qty:24}).remaining,null);
assert.equal(convert({out_qty:null}).remaining,null);
assert.equal(convert({close_state:'2'}).remaining,0);
assert.equal(convert({close_state:'?',un_out_qty:0}).remaining,null);
await assert.rejects(collectAccessories(async()=>({rows:[row,row],page:1,count:2,total_page:1}),work,undefined,now,Infinity));
const preserved=await collectAccessories(async()=>{throw Error('offline');},work,cache,now+12*60000,Infinity);
assert.ok(preserved.failed);
assert.deepEqual(preserved.entries[0].lines,cache.entries[0].lines);
assert.equal(preserved.entries[0].checkedAt,cache.entries[0].checkedAt);
const splitRead=await collectAccessories(async(op,q)=>{
  if(op==='salesList')return {rows:[{...row,id:'invalid'},row],page:1,total_page:1,count:2};
  if(q.id==='invalid')throw Error('Missing data');
  return sale;
},work,undefined,now,Infinity);
assert.ok(splitRead.failed);
assert.equal(splitRead.entries[1].lines.length,3);
assert.equal((await collectAccessories(read,[],undefined,now,Infinity)).entries[0].lines.length,3);
console.log('PASS 配件销售行分页、拆单与去重、缺数保留、退货、失败保留缓存、交期和成品欠数隔离');
