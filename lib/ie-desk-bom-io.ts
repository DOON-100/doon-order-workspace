import * as XLSX from 'xlsx';
import {readIeWorkbookArchive} from './ie-quote-workbook';
import type {DeskCatalog} from './ie-desk-catalog';
import type {DeskMaterial} from './ie-desk-materials';
import {hasIeCostPrecision} from './ie-quote-calculation';
import {readDxfMaterials} from './ie-desk-dxf';

export type IncomingMaterial={row:DeskMaterial;position:string;supply:string;slot:string;launch:string;warning?:string};
export function readBomFile(name:string,bytes:Uint8Array,model:string,color:string,catalog:DeskCatalog):IncomingMaterial[]{
 if(/\.dxf$/i.test(name))return readDxfMaterials(name,bytes,model,catalog.standards);
 if(!bytes.length||bytes.length>10*1024*1024)throw Error('请选择不超过 10 MB 的清单文件。');
 function decoded(){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{return new TextDecoder('gb18030').decode(bytes);}
 }
 const csv=/\.csv$/i.test(name);
 if(!csv){
  if(!/\.xlsx$/i.test(name))throw Error('请使用 XLSX、CSV 或 DXF。');
  readIeWorkbookArchive(bytes);
 }
 const book=csv?XLSX.read(decoded(),{type:'string',raw:true,sheetRows:1100}):XLSX.read(bytes,{type:'array',sheetRows:1100,cellFormula:true});
 const sheet=book.Sheets[book.SheetNames[0]];
 if(!sheet||Object.values(sheet).some(cell=>cell&&typeof cell==='object'&&'f' in cell))throw Error('请使用没有公式的清单，复制后粘贴为数值。');
 const range=XLSX.utils.decode_range(sheet['!fullref']??sheet['!ref']??'A1');
 if(range.e.r>1098||range.e.c>120)throw Error('清单超出行列范围，请拆分后导入。');
 const table=XLSX.utils.sheet_to_json<string[]>(sheet,{header:1,raw:false,defval:'',blankrows:false});
 const norm=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
 const start=table.findIndex(row=>row.some(v=>/^(物料名称|配件名称|材料名称|名称|品名|零件名称)$/.test(norm(v))));
 if(start<0)throw Error('未找到物料名称列。');
 const titles=table[start].map(norm);
 if(table.length===start+1||table.length>start+1001)throw Error('没有识别到物料，或清单超过 1000 行。');
 return table.slice(start+1).map((line,index)=>{
  const get=(...names:string[])=>String(line[titles.findIndex(t=>names.includes(t))]??'').trim();
  const numeric=(...keys:string[])=>{
   const value=get(...keys);if(!value)return null;
   const n=Number(value);
   if(!/^\d+(\.\d+)?$/.test(value)||!Number.isFinite(n)||!hasIeCostPrecision(n)||n>1e9)throw Error('第 '+(start+index+2)+' 行的'+keys[0]+'无效。');
   return n;
  };
  if(get('款号','度昂款号')&&get('款号','度昂款号')!==model||get('色号','配色')&&get('色号','配色')!==color)
   throw Error('清单中存在其他款号或色号，请拆分后再导入。');
  const unit=get('单位','计量单位'),materialName=get('物料名称','配件名称','材料名称','名称','品名','零件名称');
  if(!materialName)throw Error('第 '+(start+index+2)+' 行缺少物料名称。');
  const rate=get('损耗比%','损耗比','损耗率%','损耗率').normalize('NFKC').replace(/\s*%$/,'');
  if(rate&&(!/^\d+(\.\d+)?$/.test(rate)||!hasIeCostPrecision(Number(rate))||Number(rate)>1e9))
   throw Error('第 '+(start+index+2)+' 行损耗比无效。');
  return {row:{id:'import-'+index,name:materialName,materialCode:get('物料编码','编码','料号','配件编码'),unit,
   ...(rate?{lossPercent:Number(rate)}:{}),
   specification:get('规格','规格型号'),candidateUnit:'',alternateUnit:'',unitStatus:unit?'confirmed':'unknown',
   usage:numeric('用量/副','用量','单耗','数量','材料用量'),coefficient:numeric('系数')??1,basePrice:numeric('未税单价','单价','基价'),
   tool:numeric('模具费','模具费(元)'),bidA:numeric('供应商A','A单价','报价A'),bidB:numeric('供应商B','B单价','报价B'),
   abbr:get('简称','字母简称'),note:get('备注')},position:get('部位','安装部位'),supply:get('供应方式'),slot:get('领料去向','半成品分类','去向'),launch:get('投产计划')};
 });
}
