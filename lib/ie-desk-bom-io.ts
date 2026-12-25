import * as XLSX from 'xlsx';
import {readIeWorkbookArchive} from './ie-quote-workbook';
import type {DeskCatalog} from './ie-desk-catalog';
import type {DeskMaterial} from './ie-desk-materials';
import {hasIeCostPrecision} from './ie-quote-calculation';

export type IncomingMaterial={row:DeskMaterial;position:string;supply:string;slot:string;launch:string};
export function readBomFile(name:string,bytes:Uint8Array,model:string,color:string,catalog:DeskCatalog):IncomingMaterial[]{
 if(!bytes.length||bytes.length>10*1024*1024)throw Error('请选择不超过 10 MB 的清单或 DXF 文件。');
 function decoded(){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{return new TextDecoder('gb18030').decode(bytes);}
 }
 let table:string[][];
 if(/\.dxf$/i.test(name)){
  const text=decoded();
  if(!/\bSECTION\s+2\s+ENTITIES\b/i.test(text)||text.includes('\0'))throw Error('请选择 ASCII DXF，二进制图请先另存为文本 DXF。');
  const lines=text.split(/\r?\n/),labels:string[]=[];
  let value='',reading=false,inEntities=false;
  for(let i=0;i+1<lines.length;i+=2){
   const key=lines[i].trim(),str=lines[i+1].trim().toUpperCase();
   if(key==='0'){
    if(reading&&value)labels.push(value);
    if(str==='SECTION')inEntities=lines[i+2]?.trim()==='2'&&lines[i+3]?.trim().toUpperCase()==='ENTITIES';
    if(str==='ENDSEC')inEntities=false;
    reading=inEntities&&['TEXT','MTEXT','ATTRIB'].includes(str);value='';
   }else if(reading&&(key==='1'||key==='3'))value+=lines[i+1];
   if(labels.length>12000)throw Error('图纸文字太多，请分图导入。');
  }
  table=[['物料名称','物料编码','规格','单位','用量','备注']];
  for(const raw of labels){
   const s=raw.replace(/\\P|\\[A-Za-z][^;]*;|[{}]/g,' ').trim();
   const drawing=s.match(/(?:款号|MODEL)\s*[:：]\s*([a-z0-9_-]+)/i);
   if(drawing&&drawing[1].toUpperCase()!==model.toUpperCase())throw Error('DXF 款号与当前报价不一致。');
   const label=drawing?s.replace(drawing[0],'').trim():s;
   if(!label)continue;
   const codePattern=/\b[A-Za-z]{1,8}-?\d{3,}(?:-[LR])?\b/gi;
   const code=label.match(codePattern)?.[0]??'';
   const hit=catalog.standards.filter(m=>label.includes(m.name));
   // 料号中的 X 和数字（如 AX1234）不表示数量。用量缺失时留空待核对。
   const q=label.replace(codePattern,' ').match(/(?:数量\s*[:：]?|(?:^|[^a-z0-9_])X|[×*])\s*(\d+(?:\.\d+)?)\s*(粒|副|支|片|个|套|付)?/i);
   if(!hit.length&&(!code||!q))continue;
   const standard=hit.length===1?hit[0]:undefined;
   const title=standard?.name||label.split(/[,，;；\s×*]/)[0];
   if(title)table.push([title,code,'',q?.[2]||standard?.unit||'',q?.[1]??'','图纸标注 '+s.slice(0,300)]);
  }
 }else{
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
  table=XLSX.utils.sheet_to_json<string[]>(sheet,{header:1,raw:false,defval:'',blankrows:false});
 }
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
  return {row:{id:'import-'+index,name:materialName,materialCode:get('物料编码','编码','料号','配件编码'),unit,
   specification:get('规格','规格型号'),candidateUnit:'',alternateUnit:'',unitStatus:unit?'confirmed':'unknown',
   usage:numeric('用量/副','用量','单耗','数量','材料用量'),coefficient:numeric('系数')??1,basePrice:numeric('未税单价','单价','基价'),
   tool:numeric('模具费','模具费(元)'),bidA:numeric('供应商A','A单价','报价A'),bidB:numeric('供应商B','B单价','报价B'),
   abbr:get('简称','字母简称'),note:get('备注')},position:get('部位','安装部位'),supply:get('供应方式'),slot:get('领料去向','半成品分类','去向'),launch:get('投产计划')};
 });
}
