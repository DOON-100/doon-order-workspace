import * as XLSX from 'xlsx';
import {readIeWorkbookArchive,IE_TEMPLATE_MAX_BYTES} from './ie-quote-workbook';

export type ListTable={name:string;rows:string[][];numbers:Map<string,number>};

export function readNamedListTables(file:string,bytes:Uint8Array,rowLimit=1050){
 if(!bytes.length||bytes.length>IE_TEMPLATE_MAX_BYTES)throw Error('请选择 12 MB 以内的清单。');
 const text=/\.(csv|tsv)$/i.test(file);
 let raw='';
 if(text){
  try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{raw=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
  if(/[\0]|^\s*</.test(raw))throw Error('文本清单内容无效。');
 }else{
  if(!/\.xlsx$/i.test(file))throw Error('请选择 XLSX、CSV 或 TSV。');
  const files=readIeWorkbookArchive(bytes);
  if(Object.keys(files).some(k=>/vbaProject|activeX|embeddings|workbook\.bin/i.test(k)))throw Error('请使用不含宏或嵌入程序的清单。');
 }
 const options={cellHTML:false,sheetRows:rowLimit+1};
 const book=text?XLSX.read(raw,{...options,type:'string',raw:true,...(/\.tsv$/i.test(file)?{FS:'\t'}:{})}):
  XLSX.read(bytes,{...options,type:'array',cellFormula:true});
 const tables:ListTable[]=[];
 let cells=0;
 for(const name of book.SheetNames){
  const table=book.Sheets[name];
  if(!table['!ref'])continue;
  const {e}=XLSX.utils.decode_range(table['!fullref']||table['!ref']);
  cells+=(e.r+1)*(e.c+1);
  if(e.r>=rowLimit||e.c>=100||cells>1000000)throw Error('工作表过大，请拆分后再导入。');
  // 显示值保留编码前导零，金额和系数另读未舍入的数值。
  const numbers=new Map<string,number>();
  const rows=Array.from({length:e.r+1},(_,r)=>Array.from({length:e.c+1},(_,c)=>{
   const cell=table[XLSX.utils.encode_cell({r,c})];
   if(!cell)return '';
   const value=String(cell.w??cell.v??'').trim();
   if(cell.f||cell.F||cell.t==='e'||text&&value.startsWith('='))throw Error(name+' 第 '+(r+1)+' 行含公式或错误，请以纯值导入。');
   if(cell.t==='n'&&typeof cell.v==='number')numbers.set(r+':'+c,cell.v);
   return value;
  }));
  tables.push({name,rows,numbers});
 }
 if(!tables.length)throw Error('清单没有可读取的内容。');
 return tables;
}
