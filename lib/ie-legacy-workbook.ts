import {strFromU8} from 'fflate';
import * as XLSX from 'xlsx';
import {hasIeCostPrecision,ieCostMultiply,ieCostSum} from './ie-quote-calculation';
import type {IeQuoteSource} from './ie-quote-source';
import {readIeWorkbookArchive} from './ie-quote-workbook';

type LegacyRow={source:IeQuoteSource;warnings:string[]};
type Origin=Pick<IeQuoteSource,'sheet'|'sheetIndex'|'filename'|'sha256'>;

const detailTitle='产品物料清单及报价明细';
const headers:Record<string,string>={
 B3:'客户:',D3:'样办图纸号',C6:'物料编码',D6:'物料名称',E6:'物料规格描述',F6:'用量/副',
 G6:'单价(未税)',H6:'金额(未税)',B62:'成本合计(元/副)',B73:'工厂价格'
};
const normalize=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
const blank=(cell?:XLSX.CellObject)=>!cell||cell.t==='z'||cell.v==null||String(cell.v).trim()==='';
const text=(cell?:XLSX.CellObject)=>{
 if(!cell||blank(cell)||!['n','s','str'].includes(cell.t))return '';
 return (cell.t==='n'?cell.w??String(cell.v):String(cell.v)).trim();
};
const formula=(cell?:XLSX.CellObject)=>cell?.f?.replace(/[\s$]/g,'').toUpperCase()??'';

// 只识别本模板明写的乘数，不执行表达式，也不拿总价倒算数量或汇率。
function multiplier(cell:XLSX.CellObject|undefined,reference:string){
 const factors=formula(cell).split('*');
 if(factors.length!==2||!factors.includes(reference))return null;
 const factor=factors.find(v=>v!==reference);
 return factor&&/^\d+(?:\.\d+)?$/.test(factor)?Number(factor):null;
}

function basisQuantity(tab:XLSX.WorkSheet){
 const note=normalize(text(tab.H67)).match(/^(\d+)(?:付|副)订单数量/);
 const quantities=[multiplier(tab.E73,'D73'),multiplier(tab.E72,'D72'),note?Number(note[1]):null]
  .filter((n):n is number=>n!==null);
 const value=quantities[0];
 return Number.isInteger(value)&&value>0&&value<=1e9&&quantities.every(n=>n===value)?value:null;
}

function detail(tab:XLSX.WorkSheet,origin:Origin):LegacyRow{
 const sheetNo='第 '+origin.sheetIndex+' 页';
 const {e}=XLSX.utils.decode_range(tab['!fullref']||tab['!ref']||'A1');
 if(e.r>=1000||e.c>=100)throw Error(sheetNo+'明细范围过大，请保留 1000 行、100 列以内的报价明细。');
 for(const [address,value] of Object.entries(headers)){
  if(normalize(text(tab[address]))!==value)throw Error(sheetNo+' '+address+' 与旧版报价明细布局不符，请核对原表。');
 }
 const currency=normalize(text(tab.I2));
 if(currency&&!/^(人民币|CNY|RMB|￥|¥)$/i.test(currency))throw Error(sheetNo+' I2 币别不支持，请使用人民币成本明细。');
 const customerCode=text(tab.C3),model=text(tab.E3),color=origin.sheet.trim().replace(/^col\s*[.．]\s*/i,'').trim();
 if(!customerCode||!model||!color)throw Error(sheetNo+' 缺少客户编码（C3）、款号（E3）或页签配色。');
 const warnings=['原表金额取自已保存的数值和公式缓存，未重新计算或更新外部链接。'];
 const invalid=new Set<string>();
 function amount(address:string,fee=false):number|null{
  const cell:XLSX.CellObject|undefined=tab[address];
  if(!cell||blank(cell)&&!cell.f)return null;
  const value=cell.v;
  if(cell.t==='n'&&typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1e9&&(!fee||hasIeCostPrecision(value)))return value;
  invalid.add(address);
  return null;
 }
 function total(addresses:string[]){
  const values=addresses.map(address=>amount(address,true));
  if(values.some(n=>n===null))return null;
  const result=ieCostSum(values as number[]);
  if(result>1e9)throw Error(sheetNo+' 费用合计超出可导入范围。');
  return result;
 }

 const materials:IeQuoteSource['materials']=[],different:string[]=[];
 let unpricedCount=0;
 for(let row=7;row<=35;row++){
  const name=text(tab['D'+row]),materialCode=text(tab['C'+row]);
  const price=tab['G'+row],lineAmount=amount('H'+row);
  // 旧模板预填了常用名称和用量，空单价也有金额为零的公式。已指定物料或金额异常的行保留待补录。
  if(!materialCode&&blank(price)&&!price?.f&&!lineAmount&&!invalid.has('H'+row)){
   if(name)unpricedCount++;
   continue;
  }
  if(!name)throw Error(sheetNo+' D'+row+' 缺少已计价的物料名称。');
  const usage=amount('F'+row,true),basePrice=amount('G'+row,true);
  if(usage===null)invalid.add('F'+row);
  if(basePrice===null)invalid.add('G'+row);
  if(usage!==null&&basePrice!==null&&lineAmount!==null&&ieCostMultiply([usage,basePrice],2)!==lineAmount)
   different.push('H'+row);
  materials.push({
   id:'m'+row,materialCode,name,specification:text(tab['E'+row]),usage,basePrice,coefficient:1,
   unit:'',candidateUnit:'',alternateUnit:'',unitStatus:'unknown'
  });
 }
 if(!materials.length)warnings.push('未识别到已定价材料，请核对原表。');
 if(unpricedCount)warnings.push('另有 '+unpricedCount+' 行未定价参考材料，保留在原件中。');
 if(different.length)warnings.push(different.join('、')+' 与用量乘单价后取分的结果不符，请核对原表。');

 const contracted=['H43'];
 for(let row=44;row<=49;row++){
  if(text(tab['C'+row])||text(tab['F'+row])||text(tab['G'+row])||amount('H'+row))contracted.push('H'+row);
 }
 const plating=amount('H42',true),labor=amount('H53',true),outsourcing=total(contracted);
 const fixed=total(['H54','H55','H56','H57','H58','H59']),rack=amount('H60',true);
 const subtotal=formula(tab.H61);
 const rackIncluded=subtotal==='SUM(H53:H60)'?true:subtotal==='SUM(H53:H59)'?false:null;
 const rate=amount('G38',true),lossPercent=rate===null||rate>1?null:Number((rate*100).toFixed(6));
 const conversion=multiplier(tab.D73,'C73');
 const fx=conversion!==null&&conversion>0&&conversion<=1e6?conversion:null;
 const dollarRate=/^I66\/(\d+(?:\.\d+)?)$/.exec(formula(tab.I67));
 if(dollarRate&&formula(tab.C73)==='I67'&&fx!==null&&Number(dollarRate[1])!==fx){
  warnings.push('原表使用两种汇率。工作台沿用工厂价格的换算汇率，并按原成本和人民币价推算目标毛利率，请核对。');
 }
 const quantity=basisQuantity(tab);
 const original={
  material:amount('H37'),loss:amount('H38'),plating:amount('H42'),cost:amount('H62'),cny:amount('D73'),usd:amount('C73')
 };
 if(invalid.size)warnings.push('数值无效、精度超限或公式结果缺失，已留空，请核对 '+[...invalid].join('、')+'。');
 if(quantity===null)warnings.push('无法确认原报价数量，请核对 E72、E73 和 H67。');
 if([plating,labor,outsourcing,fixed,rack,lossPercent].includes(null))warnings.push('费用或损耗率不完整，请核对原表。');
 if(Object.values(original).includes(null))warnings.push('原表成本或工厂价格不完整，缺失金额已留空。');
 return {warnings,source:{
  ...origin,sourceFilename:origin.filename,id:'ie_source_'+origin.sha256+'_'+origin.sheetIndex,kind:'ie_quote_source',version:1,
  customerAccountId:'',customerCode,customerName:'',model,color,drawingNo:text(tab.G3),drawingVersion:'',
  quantity,basisOnly:true,precision:2,lossPercent,materials,unpricedCount,
  plating:{mode:plating===null?'pending':'net',first:plating,yieldPercent:null,rework:null,extra:null,scrap:null},
  labor,outsourcing,fixed,rack,rackIncluded,fx,marginPercent:null,original
 }};
}

export function parseLegacyWorkbook(bytes:Uint8Array,filename:string,sha256:string){
 if(!/\.xlsx$/i.test(filename))throw Error('请上传旧版 .xlsx 报价表。');
 const entries=readIeWorkbookArchive(bytes);
 const types=entries['[Content_Types].xml'],manifest=entries['xl/workbook.xml'];
 if(!types||!manifest)throw Error('旧报价表缺少工作簿目录。');
 // SheetJS 即使没有二进制部件也会声明 bin 的默认类型，实际部件和显式的工作簿类型分别核对。
 if(/<(?:\w+:)?Override\b[^>]*(?:macroEnabled|vbaProject|activeX|oleObject)/i.test(strFromU8(types))||
  Object.keys(entries).some(k=>/vbaProject|activeX|embeddings|\.bin$|connections\.xml|queryTables/i.test(k))){
  throw Error('请上传不含宏、嵌入程序和数据连接的旧报价表。');
 }
 if((strFromU8(manifest).match(/<(?:\w+:)?sheet\b/g)||[]).length>100)throw Error('旧报价表最多支持 100 个工作表。');
 let book:XLSX.WorkBook;
 try{
  // 只需读取模板前段，保留 !fullref 以便检查明细页完整行列范围。
  book=XLSX.read(bytes,{type:'array',sheetRows:105,cellFormula:true,cellHTML:false,bookVBA:false});
 }catch{throw Error('无法读取旧报价表，请上传未加密的 XLSX 文件。');}
 const rows:LegacyRow[]=[];
 let customerCode='';
 for(const [index,name] of book.SheetNames.entries()){
  const tab=book.Sheets[name];
  if(!tab||normalize(text(tab.E1))!==detailTitle)continue;
  // 原件保留整本，隐藏的报价明细也必须归属同一个客户。
  const code=text(tab.C3).normalize('NFKC').trim().toUpperCase();
  if(!code||customerCode&&code!==customerCode)throw Error('一本旧报价表只能包含同一客户的明细页，请核对第 '+(index+1)+' 页 C3 客户编码。');
  customerCode=code;
  if(book.Workbook?.Sheets?.[index]?.Hidden)continue;
  rows.push(detail(tab,{filename,sha256,sheet:name,sheetIndex:index+1}));
 }
 if(!rows.length)throw Error('没有找到可见的“产品物料清单及报价明细”工作表。');
 return {sheetCount:book.SheetNames.length,customerCode,rows,entries};
}
