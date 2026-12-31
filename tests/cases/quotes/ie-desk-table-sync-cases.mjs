import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {sourceFixture} from '../../helpers/ie-quote-source-fixture.mjs';

export async function testDeskTableSync({pass}){
 const bundle=await build({stdin:{resolveDir:process.cwd(),contents:[
  'export * from "./lib/ie-desk-table-sync";','export * from "./lib/ie-quote-source-trial";',
  'export * from "./lib/ie-desk-materials";','export * from "./lib/ie-source-rfq";'
 ].join('\n')},bundle:true,write:false,format:'esm',platform:'node',plugins:[{
  name:'isolated-sync',setup(b){
   b.onResolve({filter:/^\.\/store$/},()=>({path:'store',namespace:'sync'}));
   b.onLoad({filter:/.*/,namespace:'sync'},()=>({contents:'export class AppError extends Error {}'}));
  }
 }]});
 const {syncTableInput,normalizeSourceTrial,initialSourceReview,editableBom,applyRfqSheet}=await import(
  'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
 const from=sourceFixture({customerCode:'SYN',customer:'合成客户',id:'synthetic'});
 const to={...from,id:'synthetic-target',color:'C02',plating:{...from.plating,first:6}};
 const source=initialSourceReview(from).input;
 const target={...initialSourceReview(to).input,priceOverride:{currency:'USD',unitPrice:31,stage:'final'},
  business:{reference:'SYN',customerModel:'',title:'',terms:'',sales:'',currency:'USD'}};
 const sync=(table,ids,input,previous=target,src={},dest={})=>{
  const before=structuredClone([input,previous,src,dest]);
  const value=syncTableInput(table,ids,from,input,src,to,previous,dest);
  assert.deepEqual([input,previous,src,dest],before);
  const next=normalizeSourceTrial(to,value).input;
  assert.deepEqual(next.priceOverride,target.priceOverride);
  assert.deepEqual(next.business,target.business);
  return next;
 };
 const bom=editableBom(from,source),[a,b]=bom.rows;
 const createBom=rows=>editableBom({...to,materials:rows},target);
 const local={...target,bom:createBom([{...b,id:'m1'},{...a,id:'m2',tool:9}])};
 const edit={...source,bom:createBom([{...a,basePrice:19,tool:12},b]),units:[{id:b.id,unit:'个',reason:'合成'}],
  materialEdits:[{id:a.id,usage:3,coefficient:2}],fees:{...source.fees,lossPercent:8}};
 const partial=sync('materials',[a.id],edit,local);
 assert.deepEqual(partial.bom.rows,[local.bom.rows[0],{...local.bom.rows[1],basePrice:19}]);
 assert.deepEqual(partial.materialEdits,[{id:'m2',usage:3,coefficient:2}]);
 assert.equal(partial.fees.lossPercent,target.fees.lossPercent);
 assert.deepEqual(partial.units,[]);
 assert.deepEqual(sync('materials',[a.id],edit,partial),partial);
 assert.deepEqual(normalizeSourceTrial(to,partial).trial.materialAmounts,[4,114]);
 const whole=sync('materials',[],edit,local);
 assert.deepEqual(whole.bom.rows.map(row=>row.id),['m2','m1']);
 assert.deepEqual(whole.bom.routes.map(row=>row.id),['m2','m1']);
 assert.equal(whole.fees.lossPercent,8);
 assert.equal(whole.bom.rows[0].tool,9);
 assert.deepEqual(whole.units,[{id:'m1',unit:'个',reason:'合成'}]);
 assert.deepEqual(sync('materials',['m2','m1'],edit,local),whole);
 assert.throws(()=>sync('materials',['m2','missing'],edit),/重新读取/);
 const rename=sync('materials',['m1'],{...source,bom:createBom([{...a,name:'修正名称'},b])});
 assert.deepEqual(rename.bom.rows.map(r=>r.name),['修正名称',b.name]);
 const colliding={...target,bom:createBom([{...a,materialCode:'OLD',name:'独有行'}])};
 const added=sync('materials',[a.id],edit,colliding);
 assert.deepEqual(added.bom.rows.map(r=>r.name),['独有行',a.name]);
 assert.deepEqual(added.bom.rows.map(r=>r.id),added.bom.routes.map(r=>r.id));
 assert.deepEqual(sync('materials',[a.id],edit,added),added);
 assert.throws(()=>sync('materials',['missing'],edit),/重新读取/);
 assert.throws(()=>sync('materials',[b.id,b.id],edit),/重新读取/);
 assert.throws(()=>sync('materials',[],{...edit,bom:createBom([])}),/为空/);
 pass('子表同步按材料身份匹配错行旧表，勾选仅合并用量、系数等行字段，整表同步顺序、单位和损耗，重复操作不增行');

 const reply=(record,input,id,price)=>applyRfqSheet(record,input,{vendor:record.color,vendorCode:'',filename:'',sha256:'',
  sheet:'',date:'2026-01-01',acknowledged:true,items:[{id,unit:'件',row:1,price,tax:0,tool:null,note:''}]});
 const quoted=reply(to,local,'m2',18);
 const donor=reply(from,edit,a.id,15);
 const kept=sync('materials',[],donor,quoted);
 assert.deepEqual(kept.rfq,quoted.rfq);
 assert.equal(kept.materialEdits[0].basePrice,18);
 assert.equal(kept.materialEdits[0].usage,3);
 assert.equal(normalizeSourceTrial(to,kept).trial.materialAmounts[0],54);
 const plain=sync('materials',['m1'],donor);
 assert.equal(plain.rfq,undefined);
 assert.equal(plain.materialEdits[0].basePrice,undefined);
 assert.equal(plain.bom.rows[0].tool,undefined);
 assert.throws(()=>sync('materials',[],{...source,bom:createBom([b])},quoted),/关联供应商回价/);
 pass('子表同步保留各色供应商回价与模具信息，无法安全关联的整表替换拒绝提交');

 const row=(id,name,price)=>({id,name,price,quantity:2,factor:1.5});
 const labor={rows:[row('p1','开料',2),row('p2','装配',3)],description:'工艺顺序'};
 const own={rows:[row('p1','打磨',1),row('p7','开料',1)],description:'本色'};
 const base={...target,processes:{labor:own}};
 const changed=sync('labor',['p1'],source,base,{processes:{labor}});
 assert.deepEqual(changed.processes.labor.rows,[own.rows[0],{...labor.rows[0],id:'p7'}]);
 assert.equal(changed.fees.labor,9);
 assert.equal(changed.processes.labor.description,'本色');
 const more=sync('labor',['p2'],{...source,processes:{labor}},changed);
 assert.equal(more.fees.labor,18);
 assert.deepEqual(sync('labor',['p2'],{...source,processes:{labor}},more),more);
 const replaced=sync('labor',[],{...source,processes:{labor}},more);
 assert.deepEqual(replaced.processes.labor,labor);
 assert.deepEqual(sync('labor',['p1','p2'],{...source,processes:{labor}},more),replaced);
 assert.equal(replaced.fees.labor,15);
 const amountOnly=sync('labor',[],source,more);
 assert.equal(amountOnly.fees.labor,source.fees.labor);
 assert.equal(amountOnly.processes.labor.manual,true);
 assert.deepEqual(amountOnly.processes.labor.rows,more.processes.labor.rows);
 assert.throws(()=>sync('labor',[],{...source,fees:{...source.fees,labor:null}}),/没有明细或核定金额/);
 assert.throws(()=>sync('labor',['p2'],{...source,processes:{labor}},
  {...base,processes:{labor:{rows:[row('a','装配',3),row('b','装配',2)]}}}),/无法唯一匹配/);
 const charges={...source,includeRack:true,fees:{...source.fees,rack:10},
  processes:{fixed:{rows:[row('f','管理费',55)]},outsourcing:{rows:[row('o','喷漆',13)]}}};
 const extraFixed={...charges,processes:{fixed:{rows:[...charges.processes.fixed.rows,row('f2','折旧',3)]}}};
 assert.equal(sync('fixed',['f'],extraFixed).fees.rack,target.fees.rack);
 assert.deepEqual(sync('fixed',['f'],charges),sync('fixed',[],charges));
 assert.equal(sync('fixed',[],charges).fees.rack,10);
 assert.equal(sync('fixed',[],charges).fees.fixed,55);
 assert.equal(sync('outsourcing',['o'],charges).fees.outsourcing,26);
 assert.equal(sync('outsourcing',[],charges).fees.fixed,target.fees.fixed);
 pass('人工与外发勾选更新或新增，整表替换按顺序重算，旧表仅有总额时保护工序，挂具仅跟随固定成本整表');

 const plate={rows:[{...row('coat','镜腿',7),finish:'哑光',unit:'支'}]};
 const plated=normalizeSourceTrial(from,{...source,processes:{plating:plate},plating:{...source.plating,mode:'once',
  yieldPercent:90,rework:3,extra:0,scrap:0,plan:{model:'once',verified:true,price:100}}}).input;
 const existing={...target,plating:{...target.plating,plan:{verified:true,reconciled:true,price:13}}};
 const twoParts={...plated,processes:{plating:{rows:[...plate.rows,row('other','镜框',5)]}}};
 const selected=sync('plating',['coat'],twoParts,existing);
 assert.equal(selected.plating.mode,'net');
 assert.equal(selected.plating.plan.verified,false);
 assert.equal(selected.fees.plating,14);
 const all=sync('plating',[],plated,existing);
 assert.deepEqual(sync('plating',['coat'],plated,existing),all);
 assert.equal(all.plating.mode,'once');
 assert.equal(all.plating.first,to.plating.first);
 assert.equal(all.plating.plan.price,13);
 assert.equal(all.plating.plan.verified,false);
 assert.equal(all.plating.plan.reconciled,false);
 assert.equal(normalizeSourceTrial(to,all).trial.amounts.plating,14.3);
 const checked={...all,plating:{...all.plating,plan:{...all.plating.plan,verified:true}}};
 assert.deepEqual(sync('plating',[],plated,checked),checked);
 assert.deepEqual(sync('plating',['coat'],plated,checked),checked);
 const excluded=sync('plating',[],{...source,processes:{plating:{rows:[row('hidden','隐藏工序',2)],excluded:true,manual:true}}},all);
 assert.equal(normalizeSourceTrial(to,excluded).trial.amounts.plating,0);
 assert.deepEqual(excluded.processes.plating.rows,all.processes.plating.rows);
 pass('电镀整表与选行独立同步，原首镀记录与本色单报价格保留，仅变更时重新核对，无需电镀保留本色明细');
}
