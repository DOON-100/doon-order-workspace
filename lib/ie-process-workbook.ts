import * as XLSX from 'xlsx';
import {readIeWorkbookArchive,IE_TEMPLATE_MAX_BYTES} from './ie-quote-workbook';
import {entryKey,processEntrySchema,processLabels,type ProcessEntry,type ProcessKind} from './ie-process-settings';
import {processColumns} from './ie-process-columns';

const normal=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
export function readProcessList(kind:ProcessKind,file:string,bytes:Uint8Array){
 if(!bytes.length||bytes.length>IE_TEMPLATE_MAX_BYTES)throw Error('请选择 12 MB 以内的清单。');
 const csv=/\.csv$/i.test(file);
 if(!csv){
  if(!/\.xlsx$/i.test(file))throw Error('请选择 XLSX 或 CSV。');
  const files=readIeWorkbookArchive(bytes);
  if(Object.keys(files).some(k=>/vbaProject|activeX|embeddings|workbook\.bin/i.test(k)))throw Error('请使用不含宏或嵌入程序的清单。');
 }
 let raw='';
 if(csv){
  try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{raw=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
  if(/[\0]|^\s*</.test(raw))throw Error('CSV 内容无效。');
 }
 const book=csv?XLSX.read(raw,{type:'string',raw:true,cellHTML:false,sheetRows:1050}):
  XLSX.read(bytes,{type:'array',cellFormula:true,cellHTML:false,sheetRows:1050});
 const cols=processColumns[kind],name=processLabels[kind],data:ProcessEntry[]=[];
 const seen=new Set<string>();
 for(const sheet of book.SheetNames){
  const table=book.Sheets[sheet];
  if(!table['!ref'])continue;
  const range=XLSX.utils.decode_range(table['!fullref']||table['!ref']);
  if(range.e.r>=1050||range.e.c>=100)throw Error('工作表过大，请使用单页清单模板。');
  let indexes:number[]|undefined;
  for(let r=0;r<=range.e.r;r++){
   if(!indexes&&r>=30)break;
   const row=Array.from({length:range.e.c+1},(_,c)=>{
    const cell=table[XLSX.utils.encode_cell({r,c})];
    if(!cell)return '';
    if(cell.f||cell.F||cell.t==='e')throw Error('第 '+(r+1)+' 行含公式或错误，请以纯值导入。');
    return String(cell.w??cell.v??'').trim();
   });
   if(!indexes){
    const fields=row.map(normal);
    const hits=cols.map(([,title,aliases])=>{
     const names=[title,...(aliases?.split('|')??[])].map(normal);
     return fields.findIndex(v=>names.includes(v));
    });
    if(hits[0]>=0&&hits[1]>=0&&hits.filter(i=>i>=0).length>=Math.min(3,cols.length))indexes=hits;
    continue;
   }
   if(!row.some(Boolean))continue;
   const entry:Record<string,unknown>={kind};
   cols.forEach(([key],i)=>{
    const value=row[indexes![i]]??'';
    if(!value)return;
    if(key==='factor'||key==='price'){
     const number=kind==='condition'?value.replace(/%$/,''):value;
     if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(number))throw Error('第 '+(r+1)+' 行金额或系数有误。');
     entry[key]=Number(number);
    }else if(key==='tax')entry.tax=/^(?:含税\s*)?13%?$/.test(value)?13:/^(?:未税|0%?)$/.test(value)?0:null;
    else if(key==='bespoke')entry.bespoke=/^(是|按款|按款询价|1)$/.test(value)?true:/^(否|通用|0)$/.test(value)?false:null;
    else entry[key]=value;
   });
   const result=processEntrySchema.safeParse(entry);
   if(!result.success)throw Error('第 '+(r+1)+' 行'+name+'项目不完整，请按导入模板核对。');
   const key=entryKey(result.data);
   if(seen.has(key))throw Error('第 '+(r+1)+' 行项目重复，请检查编号、名称及单位。');
   seen.add(key);data.push(result.data);
  }
 }
 if(!data.length||data.length>1000)throw Error('请使用包含 1 至 1000 行的'+name+'清单。');
 return data;
}
export function saveProcessList(kind:ProcessKind,entries:ProcessEntry[]){
 const cols=processColumns[kind];
 const rows=[cols.map(([,title])=>title),...entries.map(item=>cols.map(([key])=>
  key==='bespoke'?item.bespoke?'是':'否':item[key]??''))];
 const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(rows);
 sheet['!cols']=cols.map(()=>({wch:23}));
 XLSX.utils.book_append_sheet(book,sheet,processLabels[kind]);
 XLSX.writeFile(book,processLabels[kind]+(entries.length?'清单':'导入模板')+'.xlsx');
}
