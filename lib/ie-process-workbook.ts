import * as XLSX from 'xlsx';
import {readNamedListTables} from './ie-list-tables';
import {defaultPlatingUnit,entryKey,processEntrySchema,processLabels,type ProcessEntry,type ProcessKind} from './ie-process-settings';
import {processColumns} from './ie-process-columns';

const normal=(s:string)=>s.normalize('NFKC').toUpperCase().replace(/\([^)]*\)|【[^】]*】|\s|[*:_.\-/]/g,'')
 .replace(/(?:人民币|RMB|CNY|¥|元(?:次|副|付|件|个)?)$/,'');
type Tables=ReturnType<typeof readNamedListTables>;
export function readProcessList(kind:ProcessKind,file:string,bytes:Uint8Array,sheetName?:string){
 return processTableRows(kind,readNamedListTables(file,bytes),sheetName);
}
export function processTableRows(kind:ProcessKind,tables:Tables,sheetName?:string){
 const cols=processColumns[kind],name=processLabels[kind],data:ProcessEntry[]=[];
 const columns=cols.map(([,title,aliases])=>[title,...(aliases?.split('|')??[])].map(normal));
 const required=kind==='plate'?[0]:kind==='labor'?[0,1]:kind==='out'?[0,3]:cols.slice(0,3).map((_,i)=>i);
 const seen=new Set<string>();
 for(const {name:sheet,rows,numbers} of tables){
  if(sheetName!==undefined&&sheet!==sheetName)continue;
  if(kind==='labor'||kind==='out'){
   const headers=rows.slice(0,20).map(row=>row.map(normal));
   const external=/外发|委外/.test(normal(sheet))||headers.some(h=>['货物名称','计数单位','单价'].every(v=>h.includes(v)));
   const labor=/人工成本|直接人工/.test(normal(sheet))||headers.some(h=>h.includes('工序工艺路线列表')&&h.some(v=>v.startsWith('标准单位人工成本')));
   if(kind==='labor'&&external||kind==='out'&&labor)continue;
  }
  let indexes:number[]|undefined;
  let combinedGrade=false;
  for(const [r,row] of rows.entries()){
   if(!indexes&&r>=30)break;
   if(!indexes){
    const fields=row.map(normal);
    if(kind==='difficulty'&&fields[7]==='工序难易系数代码'&&fields[8]==='工序难易系数'){
     indexes=[7,8,-1];combinedGrade=true;continue;
    }
    const hits=columns.map(names=>{
     for(const alias of names){
      const index=fields.indexOf(alias);
      if(index>=0)return index;
     }
     return -1;
    });
    if(required.every(i=>hits[i]>=0))indexes=hits;
    continue;
   }
   if(!indexes.some(i=>row[i]))continue;
   const entry:Record<string,unknown>={kind,name:'',...(kind==='labor'?{factor:1}:{})};
   cols.forEach(([key],i)=>{
    const col=indexes![i];
    const value=row[col]??'';
    if(combinedGrade&&key==='name'){
     const pair=value.normalize('NFKC').match(/^(.+?)\s*[*×xX]\s*(\d*\.?\d+)$/);
     if(!pair)throw Error('第 '+(r+1)+' 行难度请填写名称 × 系数。');
     entry.name=pair[1];entry.factor=Number(pair[2]);return;
    }
    const raw=numbers.get(r+':'+col);
    if(raw!==undefined&&(key==='price'||key==='factor')){
     entry[key]=kind==='condition'&&/%$/.test(value)?Number((raw*100).toPrecision(15)):raw;
     return;
    }
    if(!value)return;
    if(key==='factor'||key==='price'){
     const amount=value.normalize('NFKC').replace(/^¥\s*/,'').replace(/^(\d{1,3}(?:,\d{3})+)(\.\d+)?$/,s=>s.replaceAll(',',''));
     const number=kind==='condition'?amount.replace(/%$/,''):amount;
     if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(number))throw Error('第 '+(r+1)+' 行金额或系数有误。');
     entry[key]=Number(number);
    }else if(key==='tax')entry.tax=/^(?:含税\s*)?13%?$/.test(value)?13:/^(?:未税|0%?)$/.test(value)?0:null;
    else if(key==='bespoke')entry.bespoke=/^(是|按款|按款询价|1)$/.test(value)?true:/^(否|通用|0)$/.test(value)?false:null;
    else entry[key]=key==='code'?value.normalize('NFKC').toUpperCase():value;
   });
   if(kind==='rate'&&!String(entry.unit??'').trim())entry.unit=defaultPlatingUnit;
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
