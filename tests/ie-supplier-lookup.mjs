import assert from 'node:assert/strict';
import {build} from 'esbuild';

const built=await build({entryPoints:['lib/ie-supplier-lookup.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {isSupplierOffer,lookupSupplierPrices,normalizeOfferCode,offerState,offerStates}=await import('data:text/javascript;base64,'+
 Buffer.from(built.outputFiles[0].contents).toString('base64'));
const input=Object.freeze({code:'AB-100-L',customerAccountId:'test-account',name:'合成配件',unit:'件',
 specification:'',date:'2026-12-20',quantity:100,usage:1});
const entry=(id,props={})=>Object.freeze({id,version:1,category:'material',materialCode:'AB100',supplierCode:id,
 name:'合成配件甲',specification:'测试规格',unit:'对',active:true,basePrice:3,effectiveDate:'2026-12-01',...props});
const lookup=(rows,props={})=>lookupSupplierPrices(Object.freeze(rows),{...input,...props});
const single=(price,props)=>lookup([entry('single',price)],props)[0];
const recommended=rows=>rows.filter(r=>r.recommended).map(r=>r.item.id);
assert.equal(isSupplierOffer({materialCode:' ',hold:false,minimumQuantity:0,taxRate:null}),false);
assert.equal(isSupplierOffer({materialCode:'AB100',taxRate:null}),true);
assert.equal(normalizeOfferCode(' Ａｂ－ 1 0 0‑L '),'AB100-L');
const general=entry('general',{basePrice:18,materialCode:'AB-100-L'});
const customer=entry('specific',{basePrice:6,customerAccountId:input.customerAccountId});
const exact=entry('exact',{basePrice:4,materialCode:'AB100-L',customerAccountId:input.customerAccountId});
const candidates=[general,customer,entry('wrong-customer',{customerAccountId:'another'}),entry('wrong-category',{category:'process'}),
 entry('wrong-side',{materialCode:'AB100-R'}),entry('wrong-code',{materialCode:'AB101'})];
const scoped=lookup(candidates);
assert.deepEqual(scoped.map(r=>r.item.id),['specific','general']);
assert.deepEqual(recommended(scoped),['specific']);
assert.deepEqual(recommended(lookup([...candidates,exact])),['exact']);
assert.deepEqual(lookup(candidates,{customerAccountId:''}).map(r=>r.item.id),['general']);
assert.equal(lookup([general],{code:'AB100'}).length,0);
const names=lookup([entry('first'),entry('second',{name:'不同名称'})],{code:'',name:'合成'});
assert.deepEqual(names.map(r=>r.item.id),['first']);
assert.deepEqual(recommended(names),[]);
assert.equal(lookup(candidates,{code:'',name:'',unit:''}).length,4);
assert.deepEqual(recommended(lookup([general],{unit:''})),[]);
console.log('PASS 供应商速查按客户、编码、左右件及材料类别隔离，客户优先于通用价，完整编码优先，名称查找不自动取价');

const sameSupplier={supplierCode:'test-vendor'};
const before=entry('old',{...sameSupplier,effectiveDate:'2026-11-01'});
const now=entry('now',{...sameSupplier,materialCode:' ab-100 ',effectiveDate:input.date,expiresAt:input.date});
const future=entry('future',{...sameSupplier,effectiveDate:'2026-12-21'});
const inactive=entry('disabled',{...sameSupplier,active:false});
const expired=entry('expired',{expiresAt:'2026-12-19'});
const held=entry('held',{hold:true});
const states=lookup([before,now,future,inactive,expired,held]);
assert.deepEqual(Object.fromEntries(states.map(r=>[r.item.id,r.status])),{
 old:'历史价',now:'可用',future:'未生效',disabled:'已停用',expired:'已过期',held:'待核实'
});
assert.equal(offerState(now,input.date),'启用');
assert.deepEqual(Object.fromEntries(offerStates([future,now,before,held,inactive],input.date)),{
 old:'历史价',now:'启用',future:'未生效',disabled:'已停用',held:'待核实'
});
assert.deepEqual(recommended(states),['now']);
assert(states.filter(r=>r.item.id!=='now').every(r=>r.netPrice===null));
assert.deepEqual(recommended(lookup([before,entry('new',{...sameSupplier,hold:true})])),[]);
assert.deepEqual(recommended(lookup([before,entry('new',{...sameSupplier,expiresAt:'2026-12-10'})])),[]);
assert.deepEqual(recommended(lookup([before,future,inactive])),['old']);
assert.equal(lookup([before,entry('new',{...sameSupplier,name:'更新后名称'})],{code:'',name:'合成'})[0].status,'历史价');
assert.equal(lookup([before,entry('new',{...sameSupplier,minimumQuantity:500})])[0].status,'可用');
console.log('PASS 同一价格依据识别历史、已停用、待核实和有效期，最新价格待核实或失效时不回退到历史价');

const left={code:'AB100-L',unit:'件',usage:1},right={...left,code:'AB-100-R'};
const lines=[left,right,{...left,unit:'副'},{...left,code:'AB-200'}];
assert.equal(single({minimumQuantity:100},{lines}).status,'可用');
assert.equal(single({minimumQuantity:101},{lines}).status,'未达起订量');
assert.equal(single({minimumQuantity:51}).status,'未达起订量');
assert.equal(single({unit:'件',minimumQuantity:29},{usage:0.29}).status,'可用');
assert.equal(single({minimumQuantity:0.000001},{usage:0.000001,quantity:1}).status,'未达起订量');
assert.equal(single({minimumQuantity:1},{quantity:null}).status,'数量待核实');
assert.equal(single({minimumQuantity:1},{usage:null}).status,'数量待核实');
assert.equal(single({minimumQuantity:1},{lines:[left,{...right,usage:null}]}).status,'数量待核实');
assert.equal(single({unit:'件',minimumQuantity:101},{lines}).status,'未达起订量');
assert.equal(single({unit:'付'},{unit:'副'}).factor,1);
assert.equal(single({unit:'个'},{unit:'粒'}).factor,1);
assert.equal(single({unit:'对'},{unit:'支'}).factor,0.5);
assert.equal(single({unit:'件'},{unit:'对'}).status,'单位待核实');
assert.equal(single({unit:''}).status,'单位待核实');
console.log('PASS 按订货单位核对起订量，左右件对价按同根编码合并，缺用量或件数不放行，不任意反向换算');

const imports={currency:'USD',exchangeRateCnyPerUnit:7,taxRate:0.13,taxBasis:'inclusive'};
assert.equal(single({...imports,basePrice:1.13}).netPrice,3.5);
assert.equal(single({...imports,basePrice:1}).netPrice,3.097345);
assert.equal(single({...imports,taxBasis:'exclusive',basePrice:1}).netPrice,3.5);
assert.equal(single({...imports,taxRate:undefined}).status,'税率待核实');
assert.equal(single({...imports,exchangeRateCnyPerUnit:0}).status,'汇率待核实');
assert.equal(single({basePrice:null}).netPrice,null);
assert.equal(single({basePrice:0}).netPrice,0);
assert.equal(single({basePrice:0}).recommended,true);
assert.equal(single({basePrice:0.000001}).netPrice,0.000001);
const similar=[entry('net-price',{unit:'件',basePrice:2}),entry('pair-price',{basePrice:3})];
assert.deepEqual(recommended(lookup(similar)),['net-price']);
const mixed=[...similar,entry('other-spec',{specification:'合成规格乙',basePrice:9})];
assert.deepEqual(recommended(lookup(mixed)),[]);
const specified=lookup(mixed,{specification:'测试规格'});
assert.deepEqual(recommended(specified),['net-price']);
assert.equal(specified.find(row=>row.item.id==='other-spec').status,'规格不符');
assert.equal(specified.find(row=>row.item.id==='other-spec').netPrice,null);
console.log('PASS 同规格按人民币未税最高价推荐，规格歧义不自动采用，外币含税按单位一次折算，空价与明确零价分开');
