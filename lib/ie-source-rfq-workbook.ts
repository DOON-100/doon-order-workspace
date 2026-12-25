import type * as XLSX from 'xlsx';
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate';
import {hasIeCostPrecision} from './ie-quote-calculation';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';
import {normalizeOfferCode} from './ie-supplier-lookup';
import {sha256Hex} from './sha256';
import {rfqKey,rfqMaterials,rfqSelection,type RfqMaterial,type RfqItem,type RfqSheet} from './ie-source-rfq';

export const rfqFileLimit=10*1024*1024;
const fields={
 model:'款号|度昂款号|型号|款式|产品款号|DN款号|Model|产品型号',line:'询价行号|询价编号',
 code:'配件编号|料号|物料编码|物料编号|编码|配件编码|材料编码|零件编号|物料代码|Code',
 name:'配件|名称|物料名称|品名|配件名称|材料名称|产品名称|物料描述|零件名称|Name',
 spec:'规格|规格说明|物料规格|规格型号|规格描述|规格尺寸',unit:'单位|计量单位|物料单位|价格单位|报价单位|配件单位|Unit',
 vendor:'供应商|供应商名称|供应商全称|供应商简称|厂家|报价单位名称|报价供应商|Supplier|供方名称',
 vendorCode:'供应商编号|供应商编码|供应商代码|供方编号|供方编码|VendorCode|SupplierCode',
 price:'单价|报价|报价单价|单价元|配件单价|人民币单价|单价人民币|含税单价|未税单价|不含税单价|含税价|未税价|不含税价|单价含税|单价未税|单价不含税|单价CNY|Price|单价RMB',
 tax:'是否含税|含税|税别|含税率|含税率%|税率|税率%|含税状态|含税情况|税价类型',
 tool:'模具费|模具费用|开模费|模费|模具费元|模具价格|模具费人民币|工模费|模具单价',
 note:'供应商备注|说明|备注|报价备注',currency:'币别|币种|货币|结算币种|Currency'
};
type Field=keyof typeof fields;
const headerKey=(text:string)=>rfqKey(text).replace(/[()【】/:·_¥￥]/g,'');
const aliases=new Map<string,Field>();
for(const key of Object.keys(fields) as Field[])for(const label of fields[key].split('|'))aliases.set(headerKey(label),key);

function header(rows:string[][]){
 for(let i=0;i<Math.min(35,rows.length);i++){
  const map=new Map<Field,number>();
  let duplicate:Field|undefined;
  rows[i].forEach((value,j)=>{
   const field=aliases.get(headerKey(value));
   if(!field)return;
   if(map.has(field))duplicate=field;
   map.set(field,j);
  });
  const price=map.get('price');
  if(price!==undefined&&(map.has('code')||map.has('name')||map.has('line'))){
   const title=rows[i][price],tax:RfqItem['tax']=/不含税|未税/.test(title)?0:/含税/.test(title)?13:null;
   return {i,map,tax,duplicate} as const;
  }
 }
}
type Header=NonNullable<ReturnType<typeof header>>;

function parseTax(text:string):RfqItem['tax']{
 const value=rfqKey(text);
 if(!value)return null;
 if(/^(是|含|含税|含税价|含税13%?|13%?含税|13(?:\.0+)?%?|0\.13|Y|YES|TRUE|有税|含13%税)$/.test(value))return 13;
 if(/^(否|不含|不含税价?|未税价?|未含税|无税|0(?:\.0+)?%?|N|NO|FALSE)$/.test(value))return 0;
 throw Error('税别无法识别，请填含税 13% 或未税。');
}

function parseMoney(text:string){
 if(!text||/^(未报(?:价)?|待报(?:价)?|无报价|[-—/]|N\/A)$/i.test(text))return null;
 const raw=text.replace(/^[¥￥]\s*/,'').replace(/元$/,'');
 const value=Number(raw.replace(/,/g,''));
 if(!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(raw)||value>1e8||!hasIeCostPrecision(value))
  throw Error('单价或模具费应为非负数字，最多 6 位小数。');
 return value;
}

function vendorHeader(rows:string[][]){
 const supplier={vendor:'',vendorCode:''};
 function accept(key:keyof typeof supplier,value:string){
  if(!value)return;
  if(supplier[key]&&rfqKey(supplier[key])!==rfqKey(value))throw Error('同表内有不同供应商，请核对编号和名称并分表上传。');
  supplier[key]=value;
 }
 for(const row of rows)row.forEach((text,i)=>{
  const match=/^(供应商编号|供应商编码|供方编号|供应商代码|供应商名称|供应商|供方名称|报价单位|供方|厂家名称|供应商简称|厂商名称|供应商全称)\s*(?:[:：]\s*(.*))?$/.exec(text);
  if(match)accept(/编号|编码|代码/.test(match[1])?'vendorCode':'vendor',match[2]||row[i+1]||'');
 });
 return {supplier,accept};
}

export type RfqPreview={sheet:RfqSheet;missing:boolean};

function parseRows(rows:string[][],head:Header,source:IeQuoteSource,input:IeSourceInput,selected?:readonly string[],excluded?:readonly string[]){
 if(head.duplicate)throw Error('回价表出现多个'+fields[head.duplicate].split('|')[0]+'列，请每张表只保留一列。');
 const materials=rfqMaterials(source,input,excluded);
 const allowed=selected?new Set(selected):null;
 const pool=materials.filter(m=>!allowed||allowed.has(m.id));
 if(!pool.length)throw Error('请先选择需要询价的配件。');
 const byLine=new Map(pool.map(m=>['R'+(m.index+1),[m]]));
 const byCode=new Map<string,RfqMaterial[]>(),byName=new Map<string,RfqMaterial[]>();
 const group=(map:Map<string,RfqMaterial[]>,key:string,row:RfqMaterial)=>{
  const found=map.get(key);
  if(found)found.push(row);
  else map.set(key,[row]);
 };
 for(const material of pool){
  group(byCode,normalizeOfferCode(material.code),material);
  group(byName,rfqKey(material.name),material);
 }
 const {supplier,accept}=vendorHeader(rows.slice(0,head.i));
 const items:RfqItem[]=[],seen=new Set<string>(),errors:string[]=[];
 let missing=false;
 for(let j=head.i+1;j<rows.length;j++){
  const row=rows[j],get=(key:Field)=>row[head.map.get(key)??-1]??'';
  const model=get('model'),name=get('name'),code=get('code'),unit=get('unit'),line=get('line'),spec=get('spec');
  if(/^(小计|合计|总计)$/.test(name||code||model)||!(name||code||line||get('price')||get('tool')))continue;
  try{
   if(!name&&!code)throw Error('缺少配件名称和编码。');
   if(model&&rfqKey(model)!==rfqKey(source.model))throw Error('款号与本款不同。');
   if(get('currency')&&!['CNY','RMB','人民币','元','¥'].includes(rfqKey(get('currency'))))throw Error('按款询价只接受人民币单价。');
   accept('vendor',get('vendor'));accept('vendorCode',get('vendorCode'));
   const sku=normalizeOfferCode(code),label=rfqKey(name);
   const candidates=line?byLine.get(rfqKey(line)):code?byCode.get(sku):byName.get(label);
   const matches=(candidates??[]).filter(m=>
    (!name||rfqKey(m.name)===label)&&
    (!(code||line&&head.map.has('code'))||normalizeOfferCode(m.code)===sku)&&
    (!(spec||line&&head.map.has('spec'))||rfqKey(m.spec)===rfqKey(spec))&&(!unit||rfqKey(unit)===rfqKey(m.unit)));
   if(matches.length!==1)throw Error('无法唯一匹配，请核对勾选、行号、编码、名称、规格和单位。');
   const material=matches[0];
   if(seen.has(material.id))throw Error('配件重复，请核对物料编码。');
   const price=parseMoney(get('price')),tool=parseMoney(get('tool')),tax=parseTax(get('tax')),note=get('note');
   if(note.length>1000)throw Error('供应商备注不能超过 1000 字。');
   if(tax!==null&&head.tax!==null&&tax!==head.tax)throw Error('单价列与税别不一致。');
   if(!model||!unit)missing=true;
   seen.add(material.id);
   items.push({id:material.id,unit:material.unit,row:j+1,price,tool,tax:tax??head.tax,note});
  }catch(error){
   errors.push('第 '+(j+1)+' 行　'+(error instanceof Error?error.message:'数据不合法。'));
   if(errors.length>=6)break;
  }
 }
 if(errors.length)throw Error(errors.join('\n'));
 if(!items.length)throw Error('此表没有可匹配的配件。');
 rfqSelection(materials,[...seen]);
 return {...supplier,items,missing};
}

function checkWorkbook(bytes:Uint8Array){
 if(bytes[0]!==80||bytes[1]!==75)throw Error('请上传标准 XLSX 工作簿。');
 let total=0,count=0;
 // 先检查 ZIP 目录，不展开工作簿内容。
 unzipSync(bytes,{filter:entry=>{
  total+=entry.originalSize;
  if(++count>1000||total>40*1024*1024||/vbaProject|externalLinks\//i.test(entry.name))throw Error('工作簿过大，或含宏及外部链接。');
  return false;
 }});
}

function textTable(bytes:Uint8Array){
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{return new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
}

function tableRows(xlsx:typeof XLSX,sheet:XLSX.WorkSheet){
 const rows:string[][]=[];
 if(!sheet['!ref'])return rows;
 const range=xlsx.utils.decode_range(sheet['!ref']);
 if(range.e.r>=5000||range.e.c>=100)throw Error('工作表最多支持 5000 行、100 列。');
 for(const address of Object.keys(sheet)){
  if(address[0]==='!')continue;
  const {r,c}=xlsx.utils.decode_cell(address),cell=sheet[address] as XLSX.CellObject;
  if(r<0||r>=5000||c<0||c>=100)throw Error('工作表超出询价范围。');
  if(cell.f||cell.F||cell.t==='e')throw Error('第 '+(r+1)+' 行含公式或错误值，请核对后粘贴为数值。');
  const value=String(cell.v??'').trim();
  if(value.length>3000)throw Error('第 '+(r+1)+' 行单元格文字过长。');
  if(value)(rows[r]??=[])[c]=value;
 }
 return Array.from({length:rows.length},(_,i)=>rows[i]??[]);
}

export async function readRfqWorkbook(bytes:Uint8Array,filename:string){
 if(!bytes.length||bytes.length>rfqFileLimit)throw Error('回价文件须为非空文件，且不超过 10 MiB。');
 if(!/\.(xlsx|csv|tsv)$/i.test(filename)||/[\\/\u0000-\u001f]/.test(filename)||filename.length>255)throw Error('请选择 XLSX、CSV 或 TSV 回价文件。');
 const xlsx=await import('xlsx');
 let book:XLSX.WorkBook;
 try{
  if(/\.xlsx$/i.test(filename)){
   checkWorkbook(bytes);
   book=xlsx.read(new Uint8Array(bytes),{type:'array',cellFormula:true,cellHTML:false,sheetStubs:true});
  }else{
   const text=textTable(bytes);
   if(text.includes('\0')||/^\s*</.test(text))throw Error();
   book=xlsx.read(text,{type:'string',raw:true,FS:/\.tsv$/i.test(filename)?'\t':','});
  }
 }catch{throw Error('回价文件无法读取，请检查格式、容量、宏及外部链接。');}
 if(book.SheetNames.length>32)throw Error('回价文件请保留 32 张以内的工作表。');
 const tables=new Map<string,{rows:string[][];head:Header}>();
 for(const name of book.SheetNames){
  const rows=tableRows(xlsx,book.Sheets[name]),head=header(rows);
  if(head)tables.set(name,{rows,head});
 }
 if(!tables.size)throw Error('未找到回价表，请保留物料名称或编码、单位和单价列。支持 XLSX、CSV、TSV。');
 // 局域网 HTTP 浏览器可能没有 Web Crypto；占位只用于当前预览，后端在确认前重算。
 const sha256=typeof window!=='undefined'&&!globalThis.crypto?.subtle?'0'.repeat(64):await sha256Hex(new Uint8Array(bytes).buffer);
 return {
  names:[...tables.keys()],
  preview(name:string,source:IeQuoteSource,input:IeSourceInput,selected?:readonly string[],excluded?:readonly string[]):RfqPreview{
   const table=tables.get(name);
   if(!table)throw Error('未找到所选回价工作表。');
   const {missing,...result}=parseRows(table.rows,table.head,source,input,selected,excluded);
   return {sheet:{...result,filename:filename.trim(),sheet:name,sha256,date:'',acknowledged:false},missing};
  }
 };
}

export async function verifyRfqUpload(bytes:Uint8Array,filename:string,source:IeQuoteSource,input:IeSourceInput,excluded?:readonly string[]):Promise<void>{
 const sheet=input.rfq?.sheets.at(-1);
 if(!sheet||!sheet.sha256||sheet.filename!==filename.trim())throw Error('回价原件与待确认记录不一致。');
 const book=await readRfqWorkbook(bytes,filename);
 const {sheet:original,missing}=book.preview(sheet.sheet,source,input,undefined,excluded);
 if(original.sha256!==sheet.sha256||original.items.length!==sheet.items.length)throw Error('回价文件或行数已变化，请重新预览。');
 if((missing||rfqKey(sheet.vendor)!==rfqKey(original.vendor)||rfqKey(sheet.vendorCode)!==rfqKey(original.vendorCode))&&!sheet.acknowledged)
  throw Error('请核实回价供应商、款号和材料单位。');
 const taxes=new Set<number>();
 original.items.forEach((row,i)=>{
  const item=sheet.items[i];
  if(row.id!==item.id||row.unit!==item.unit||row.row!==item.row||row.price!==item.price||row.tool!==item.tool||
   row.note!==item.note||row.tax!==null&&row.tax!==item.tax)throw Error('第 '+row.row+' 行与回价原件不符，请重新预览。');
  if(row.tax===null&&item.tax!==null)taxes.add(item.tax);
 });
 if(taxes.size>1)throw Error('整表补填税别必须一致。');
}

export async function rfqTemplate(source:IeQuoteSource,input:IeSourceInput,selected:readonly string[],date:string,excluded?:readonly string[],
 vendor?:Pick<RfqSheet,'vendor'|'vendorCode'>){
 const rows=rfqSelection(rfqMaterials(source,input,excluded),selected);
 const xlsx=await import('xlsx'),book=xlsx.utils.book_new();
 const title='度昂眼镜    |    配件询价单    '+source.model+(source.drawingVersion?'    图纸版本 '+source.drawingVersion:'')+
  (input.quantity?'    数量 '+input.quantity+' 副':'')+'    '+date;
 const instructions='请核对 H 列供应商和 M 列编号，填写 I 至 L 列。单价按原单位报人民币，是否含税填“是”或“否”，含税按 13% 处理。未报价留空，免模具费填 0。请保留原物料信息。';
 const spec=rows.some(row=>row.spec);
 const headers=['款号','询价行号','物料编码','物料名称','字母简称','用量 / 副','单位','供应商','单价','是否含税','模具费','供应商备注','供应商编号','使用部位'];
 if(spec)headers.push('规格');
 const line=(m:RfqMaterial)=>[source.model,'R'+(m.index+1),m.code,m.name,input.bom?.rows[m.index]?.abbr??'',m.usage,m.unit,
  vendor?.vendor??'','','','','',vendor?.vendorCode??'',input.bom?.routes[m.index]?.pos??'',...(spec?[m.spec]:[])];
 const sheet=xlsx.utils.aoa_to_sheet([[title],[instructions],headers,...rows.map(line)]);
 sheet['!cols']=[18,13,20,26,16,13,23,26,16,15,16,27,18,18,20].slice(0,headers.length).map(wch=>({wch}));
 sheet['!merges']=[0,1].map(r=>({s:{r,c:0},e:{r,c:headers.length-1}}));
 sheet['!rows']=[34,33,32,...rows.map(()=>30)].map(hpt=>({hpt}));
 xlsx.utils.book_append_sheet(book,sheet,'配件询价单');
 const parts=unzipSync(new Uint8Array(xlsx.write(book,{type:'array',bookType:'xlsx'}))),key='xl/worksheets/sheet1.xml';
 const validation='<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="税别" error="请选择是或否" sqref="J4:J'+(rows.length+3)+'"><formula1>"是,否"</formula1></dataValidation></dataValidations>';
 parts[key]=strToU8(strFromU8(parts[key]).replace('</mergeCells>','</mergeCells>'+validation));
 return zipSync(parts);
}
