import * as XLSX from 'xlsx';
import {checkedStandard,parseFixedPrice,type DeskStandard} from './ie-desk-catalog';
import {bomKey,productionSlots,semiGroups,slotTitle} from './ie-production-bom';
import {readNamedListTables} from './ie-list-tables';

const headers=['配件名称','字母简称','单位','物料编码','BOM层级','半成品分类','投产计划','固定价格（元，未税）'];
const header=(v:string)=>bomKey(v).replace(/\([^)]*\)|【[^】]*】|\s|[＊*：:_.\-/]/g,'');
const aliases=[
 '物料名称|物料名|材料名称|零件名称|配件名|配件|名称|品名|物料品名|PartName',
 '物料简称|配件简称|字母缩写|简称|Abbr',
 '规则表单位|标准单位|基本单位|物料单位|配件单位|计量单位|用量单位|采购单位|Unit',
 '编码|配件编号|配件编码|物料编号|材料编码|物料代码|料号|Code|PartNo',
 '层级|BOM等级|层级与领料去向','半成品归属|领料去向','齐料要求','固定单价|未税固定单价|FixedPrice'
].map((v,i)=>new Set([headers[i],...v.split('|')].map(header)));

function destination(level:string,group:string,old?:DeskStandard):DeskStandard['slot']{
 if(!level&&!group)return old?.slot??'';
 const first=header(level),second=header(group);
 const whole=productionSlots.find(s=>header(slotTitle(s))===first||s&&bomKey(s)===first);
 if(whole!==undefined&&!second)return whole;
 const kind=semiGroups.find(s=>[s,s+'半成品'].includes(second));
 if(!first||/^(1|一)级?$/.test(first)){
  if(kind)return kind;
  if(first&&old?.slot&&semiGroups.some(s=>s===old.slot)&&!group)return old.slot;
 }
 if(!first||/^(2|二)级?$/.test(first)){
  if(!second||['直发包装','包装','PACK'].includes(second))return 'pack';
  if(['半成品','半成品回货','SEMI'].includes(second))return 'semi';
 }
 throw Error('BOM 层级或半成品分类不明确，请核对领料去向。');
}

export type PartsPreview={
 name:string;added:number;updated:number;same:number;duplicates:number;preserved:number;
 issues:string[];next:DeskStandard[];changes:{line:number;item:DeskStandard;before?:DeskStandard}[];
};

export function readPartsSheets(file:string,bytes:Uint8Array,existing:DeskStandard[]):PartsPreview[]{
 const byCode=new Map<string,number>(),byName=new Map<string,number>();
 existing.forEach((r,i)=>{byName.set(bomKey(r.name),i);if(r.code)byCode.set(bomKey(r.code),i);});
 const previews:PartsPreview[]=[];
 for(const {name,rows,numbers} of readNamedListTables(file,bytes,3080)){
  let start=-1,indices:number[]=[],score=0;
  rows.slice(0,80).forEach((row,r)=>{
   const titles=row.map(header);
   const chosen=aliases.map(options=>titles.findIndex(t=>options.has(t)));
   const quality=chosen.filter(i=>i>=0).length;
   if(chosen.slice(0,3).every(i=>i>=0)&&quality>score){start=r;indices=chosen;score=quality;}
  });
  if(start<0)continue;
  const preview:PartsPreview={name,added:0,updated:0,same:0,duplicates:0,preserved:0,issues:[],next:[...existing],changes:[]};
  const prices=rows[start].filter(title=>aliases[7].has(header(title)));
  if(prices.length>1)preview.issues.push('固定价格列重复，请只保留一列。');
  if(prices.some(title=>title.includes('含税')))preview.issues.push('固定价格按人民币未税价导入，请先核对税别。');
  const seen=new Map<string,{line:number;item:DeskStandard}>();
  for(let i=start+1;i<rows.length;i++){
   const line=i+1;
   const [name,abbr,unit,number,level,group,launch,displayPrice]=indices.map(j=>rows[i][j]??'');
   const price=String(numbers.get(i+':'+indices[7])??displayPrice);
   if(![name,abbr,unit,number,level,group,launch,price].some(Boolean))continue;
   try{
    const code=bomKey(number);
    const fromName=byName.get(bomKey(name)),fromCode=byCode.get(code);
    if(fromName!==undefined&&fromCode!==undefined&&fromName!==fromCode)throw Error('名称与编码指向不同配件。');
    const index=fromCode??fromName;
    const before=index===undefined?undefined:existing[index];
    if(before?.code&&code&&code!==bomKey(before.code))throw Error('同名配件的编码不一致。');
    if(before&&!abbr&&!unit&&!code&&!level&&!group&&!launch&&!price){preview.preserved++;continue;}
    const fixedPrice=parseFixedPrice(price)??before?.fixedPrice;
    const item=checkedStandard({name,abbr,unit,code:code||before?.code,slot:destination(level,group,before),launch:launch||before?.launch||'',fixedPrice});
    const keys=['name:'+bomKey(item.name)];
    if(item.code)keys.push('code:'+item.code);
    if(index!==undefined)keys.push('row:'+index);
    const prior=keys.map(k=>seen.get(k)).find(Boolean);
    if(prior){
     if(JSON.stringify(prior.item)!==JSON.stringify(item))throw Error('与第 '+prior.line+' 行重复，内容不同。');
     preview.duplicates++;continue;
    }
    for(const k of keys)seen.set(k,{line,item});
    if(before&&before.name===item.name&&before.abbr===item.abbr&&before.unit===item.unit&&
       (before.code??'')===(item.code??'')&&before.slot===item.slot&&before.launch===item.launch&&before.fixedPrice===item.fixedPrice){preview.same++;continue;}
    if(index===undefined){preview.added++;preview.next.push(item);}
    else{preview.updated++;preview.next[index]=item;}
    preview.changes.push({line,before,item});
   }catch(cause){preview.issues.push('第 '+line+' 行 '+(cause as Error).message);}
  }
  if(preview.next.length>3000)preview.issues.push('合并后超过 3000 项，请拆分并核对。');
  previews.push(preview);
 }
 if(!previews.length)throw Error('没有匹配的表头，请至少包含配件名称、字母简称和单位。');
 return previews;
}

export function partsWorkbook(rows:DeskStandard[]){
 const data=rows.map(r=>[r.name,r.abbr,r.unit,r.code??'',r.slot?r.slot==='pack'||r.slot==='semi'?'二级':'一级':'',
  r.slot==='pack'?'直发包装':r.slot==='semi'?'半成品':r.slot,r.launch,r.fixedPrice??null]);
 const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([headers,...data]);
 sheet['!cols']=headers.map((_,i)=>({wch:i===0||i===6?30:18}));
 XLSX.utils.book_append_sheet(book,sheet,'配件清单');
 return book;
}

export function savePartsList(rows:DeskStandard[],template=false){
 XLSX.writeFile(partsWorkbook(rows),template?'配件清单导入模板.xlsx':'配件清单.xlsx');
}
