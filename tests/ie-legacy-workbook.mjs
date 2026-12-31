import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {strFromU8,strToU8,zipSync} from 'fflate';
import {compactLegacyPage,legacyWorkbook} from './helpers/ie-legacy-workbook-fixture.mjs';

const outfile='test-output/ie-legacy-workbook/entry.mjs';
const bundle=await build({entryPoints:['lib/ie-legacy-workbook.ts'],outfile,bundle:true,platform:'node',
 format:'esm',packages:'external',metafile:true});
assert(!bundle.metafile.inputs['lib/store.ts']);
const {parseLegacyWorkbook}=await import('../'+outfile);
const sha256='a'.repeat(64),filename='synthetic-old.xlsx';
const parse=bytes=>parseLegacyWorkbook(bytes,filename,sha256);
const one=cells=>parse(legacyWorkbook({pages:[{name:'col.09',cells}]})).rows[0];
const formula=(f,v)=>({t:'n',f,v});

const parsed=parse(legacyWorkbook({pages:[
 {name:'col.隐藏',hidden:true,cells:{E3:null}},
 {name:'col. 07-13',cells:{D73:formula('$C$73*6.5',15.6),E73:formula('$D$73*420',6552),
  E72:formula('420*D72',0),H67:'420付订单数量对应最低美金报价',I66:98,I67:77,
  H61:formula('SUM(H53:H60)',3.1),D9:'预设名称',F9:1,H9:formula('ROUND(F9*G9,2)',0)}},
 {name:'辅助页',cells:{E1:'工序目录',E3:null}},
 {name:'COL．07-13挂架',model:'SYN-CLIP',cells:{H67:'250副订单数量对应最低美金报价',C44:'合成外发费',H44:0.5}}
]}));
assert.equal(parsed.sheetCount,5);
assert.deepEqual(parsed.rows.map(r=>[r.source.sheetIndex,r.source.model,r.source.color,r.source.quantity]),
 [[3,'SYN-OLD','07-13',420],[5,'SYN-CLIP','07-13挂架',250]]);
assert.ok(parsed.entries['xl/workbook.xml'] instanceof Uint8Array);
const first=parsed.rows[0].source;
assert.notEqual(first.id,parsed.rows[1].source.id);
assert.deepEqual([first.filename,first.sourceFilename,first.sha256,first.sheet],[filename,filename,sha256,'col. 07-13']);
assert.deepEqual([first.customerCode,first.customerName,first.customerAccountId],['SYN-SRC-A','','']);
assert.deepEqual([first.lossPercent,first.fixed,first.labor,first.outsourcing,first.rack,first.rackIncluded],[10,0.6,2.5,0.2,0,true]);
assert.deepEqual(first.original,{material:7,loss:0.7,plating:1,cost:12,cny:15.6,usd:2.4});
assert.deepEqual([first.basisOnly,first.fx,first.marginPercent,first.unpricedCount,first.materials.length],[true,6.5,null,1,1]);
assert.deepEqual([first.materials[0].materialCode,first.materials[0].usage,first.materials[0].unitStatus],['SYN-1',2,'unknown']);
assert.equal(parsed.rows[1].source.outsourcing,0.7);

const pending=one({G7:null,H7:0,D8:'合成合计行',F8:1,H8:8,D9:'合成空缓存',G9:formula('A1*2'),H9:0,
 G38:null,H42:0,H54:null,H60:null,H62:formula('SUM(H39,H50,H61)'),C73:null,D73:{t:'e',v:7,f:'1/0'}});
assert.deepEqual(pending.source.materials.map(row=>row.basePrice),[null,null,null]);
assert.deepEqual([pending.source.lossPercent,pending.source.fixed,pending.source.rack,pending.source.original.plating],
 [null,null,null,0]);
assert.deepEqual([pending.source.original.cost,pending.source.original.cny,pending.source.original.usd],[null,null,null]);
assert.deepEqual([pending.source.quantity,pending.source.fx,pending.source.marginPercent],[null,null,null]);
assert.ok(pending.warnings.some(w=>w.includes('G7')));
const zero=one({G7:0,H7:0,G38:0,D73:0,C73:0}).source;
assert.deepEqual([zero.materials[0].basePrice,zero.lossPercent,zero.original.cny,zero.original.usd],[0,0,0,0]);
const inconsistent=one({H7:formula('F7*G7',99),H37:99,E72:formula('D72*200',0),E73:formula('D73*300',0)});
assert.equal(inconsistent.source.quantity,null);
assert.equal(inconsistent.source.original.material,99);
assert.ok(inconsistent.warnings.some(w=>w.includes('H7')));

const compact=cells=>parse(legacyWorkbook({pages:[compactLegacyPage({cells})]})).rows[0];
const mixed=compact({
 F7:1,G7:1.21,H7:formula('$G$7*1.2',1.452),
 D8:'合成配件',F8:1.5,G8:0.25,H8:formula('ROUND(F8*G8,2)',0.38),
 H22:formula('SUM(H7:H21)',1.832),H23:formula('ROUND(H22*G23,2)',0.18),H24:2.012,H47:6.312,
 I52:formula('I51/6',2.4),D58:formula('6.5*$C$58',15.6)
});
assert.deepEqual(mixed.source.materials.map(m=>[m.id,m.usage,m.basePrice,m.coefficient,m.roundToCents]),
 [['m7',1,1.21,1.2,undefined],['m8',1.5,0.25,1,true]]);
assert.deepEqual(mixed.source.original,{material:1.832,loss:0.18,plating:1,cost:6.312,cny:15.6,usd:2.4});
assert.deepEqual([mixed.source.precision,mixed.source.quantity,mixed.source.fx,mixed.source.fixed,mixed.source.rackIncluded],[6,420,6.5,0.6,true]);
assert.ok(mixed.warnings.some(w=>w.includes('两种汇率')));
assert.ok(!mixed.warnings.some(w=>w.includes('不一致')||w.includes('不符')));
assert.equal(compact({H7:formula('2*G7',7)}).source.materials[0].coefficient,1);
assert.equal(compact({H7:formula('F7*1.5*G7',10.5)}).source.materials[0].coefficient,1.5);
const unknown=compact({H7:formula('G7*3',10.5)});
assert.equal(unknown.source.materials[0].coefficient,null);
assert.ok(unknown.warnings.some(w=>w.includes('系数已留空')));
const changed=compact({H22:9,H47:99,H52:'10副订单数量',C58:null});
assert.equal(changed.source.quantity,null);
assert.equal(changed.source.original.usd,null);
for(const ref of ['H22','H47','E58'])assert.ok(changed.warnings.some(w=>w.includes(ref)));
assert.throws(()=>compact({B60:'工厂价格'}),/多个.*工厂价格/);
assert.throws(()=>compact({B47:null}),/未找到.*成本合计/);
assert.throws(()=>compact({B35:'税费'}),/B35/);
assert.throws(()=>compact({C38:null}),/直接人工/);
assert.throws(()=>compact({B47:null,B36:'成本合计（元\/副）'}),/先后位置/);
// 插入材料行后，所有费用和分析区段随小计下移，不能按原页码或行号选模板。
const shifted=compactLegacyPage();
const moved={};
for(const [address,value] of Object.entries(shifted.cells)){
 if(value==null||Number(address.slice(1))<22)continue;
 moved[address]=null;
}
for(const [address,value] of Object.entries(shifted.cells)){
 if(value==null||Number(address.slice(1))<22)continue;
 const next=address[0]+(Number(address.slice(1))+2);
 moved[next]=value.f?formula(value.f.replace(/([A-Z])(\d+)/g,(_,c,r)=>c+(Number(r)+2)),value.v):value;
}
const displaced=compact({...moved,H24:formula('SUM(H7:H23)',7),D23:'合成末行',F23:2,G23:0,H23:0});
assert.deepEqual(displaced.source.original,compact({}).source.original);
assert.equal(displaced.source.materials.at(-1).id,'m23');
assert.equal(displaced.source.quantity,420);
assert.equal(displaced.source.fx,6.5);

assert.throws(()=>one({C3:null}),/C3/);
assert.throws(()=>parse(legacyWorkbook({pages:[{name:'col.1'},{name:'col.2',customerCode:'SYN-OTHER',hidden:true}]})),/同一客户/);
assert.ok(one({I67:formula('I66/6',2.4),C73:formula('I67',2.4),D73:formula('C73*6.5',15.6)})
 .warnings.some(w=>w.includes('两种汇率')));
assert.throws(()=>one({E3:null}),/E3/);
assert.throws(()=>one({G6:'含税'}),/G6/);
assert.throws(()=>one({I2:'USD'}),/I2/);
assert.throws(()=>one({D7:null}),/D7/);
assert.throws(()=>one({E1:'其他工作表'}),/没有找到/);
assert.throws(()=>parse(new Uint8Array(10)),/模板/);
assert.throws(()=>parse(zipSync({...parsed.entries,'xl/vbaProject.bin':new Uint8Array(1)})),/含宏/);
const page='xl/worksheets/sheet3.xml';
for(const range of ['B1:R1001','B1:ZZ103']){
 const tooLarge=strToU8(strFromU8(parsed.entries[page]).replace('B1:R103',range));
 assert.throws(()=>parse(zipSync({...parsed.entries,[page]:tooLarge})),/明细范围过大/);
}
assert.throws(()=>parse(legacyWorkbook({pages:Array.from({length:100},(_,i)=>({name:'col.'+i}))})),/100 个工作表/);
console.log('PASS legacy quotation workbook parser, historical amounts, incomplete lines and workbook validation');
