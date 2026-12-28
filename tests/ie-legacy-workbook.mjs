import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {strFromU8,strToU8,zipSync} from 'fflate';
import {legacyWorkbook} from './helpers/ie-legacy-workbook-fixture.mjs';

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
