import {strFromU8} from 'fflate';
import * as XLSX from 'xlsx';
import {hasIeCostPrecision,ieCostMultiply,ieCostRoundCents,ieCostSum} from './ie-quote-calculation';
import type {IeQuoteSource} from './ie-quote-source';
import {readIeWorkbookArchive} from './ie-quote-workbook';

type LegacyRow={source:IeQuoteSource;warnings:string[]};
type Origin=Pick<IeQuoteSource,'sheet'|'sheetIndex'|'filename'|'sha256'>;

const detailTitle='产品物料清单及报价明细';
const materialHeaders=['物料编码','物料名称','物料规格描述','用量/副','单价(未税)','金额(未税)'];
const normalize=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
const blank=(cell?:XLSX.CellObject)=>!cell||cell.t==='z'||cell.v==null||String(cell.v).trim()==='';
const text=(cell?:XLSX.CellObject)=>{
 if(!cell||blank(cell)||!['n','s','str'].includes(cell.t))return '';
 return (cell.t==='n'?cell.w??String(cell.v):String(cell.v)).trim();
};
const formula=(cell?:XLSX.CellObject)=>cell?.f?.replace(/[\s$]/g,'').toUpperCase()??'';

// 每个页签单独定位。先核对栏目、分段和先后顺序，再读取栏目内的值。
function layout(tab:XLSX.WorkSheet,page:string){
 const label=(addr:string)=>normalize(text(tab[addr]));
 function check(address:string,values:string[]){
  if(!values.includes(label(address)))throw Error(page+' '+address+' 应为“'+values[0]+'”，请核对旧报价的栏目位置。');
 }
 function locate(column:string,first:number,...values:string[]){
  const found:number[]=[];
  for(let i=first;i<=105;i++)if(values.includes(label(column+i)))found.push(i);
  if(found.length!==1)throw Error(page+(found.length?' 有多个':' 未找到')+'“'+values[0]+'”，无法确定报价明细范围。');
  return found[0];
 }
 check('B3',['客户:']);
 check('D3',['样办图纸号']);
 const header=locate('D',4,'物料名称');
 materialHeaders.forEach((value,i)=>check('CDEFGH'[i]+header,[value]));
 const materials=locate('B',4,'材料小计','原材料成本小计');
 const cost=locate('B',4,'成本合计(元/副)');
 const factory=locate('B',4,'工厂价格');
 const plating=locate('C',materials+1,'电镀','电镀费','电镀费用');
 const labor=locate('C',materials+1,'直接人工','直接人工费');
 if(header+1>=materials||plating<materials+3||labor<plating+5||cost!==labor+9||factory<=cost+5)
  throw Error(page+' 材料、外发、人工、成本和工厂价格的先后位置异常，请核对原表。');
 check('B'+(materials+1),['损耗','材料损耗']);
 check('C'+(plating+1),['外发费用','外发加工费','外发加工费用']);
 const outsourcing=labor-3,fees=cost-1;
 // 部分早期长表只在 H 列保留了小计，B 列没有小计标题。
 if(materials!==37||plating!==42||cost!==62){
  check('B'+(materials+2),['材料合计','原材料成本合计']);
  check('B'+outsourcing,['外发加工费用小计','外发费用小计','外发费用合计']);
  check('B'+fees,['人工及间接费用小计','人工间接合计']);
 }
 return {first:header+1,materials,loss:materials+1,plating,outsourcing,labor,fees,rack:fees-1,cost,factory,analysis:cost+5};
}

// 只识别本模板明写的乘数，不执行表达式，也不拿总价倒算数量或汇率。
function multiplier(cell:XLSX.CellObject|undefined,reference:string){
 const factors=formula(cell).split('*');
 if(factors.length!==2||!factors.includes(reference))return null;
 const factor=factors.find(v=>v!==reference);
 return factor&&/^\d+(?:\.\d+)?$/.test(factor)?Number(factor):null;
}

function materialFormula(cell:XLSX.CellObject|undefined,row:number,usage:number|null){
 const expression=formula(cell);
 const rounded=expression.match(/^ROUND\(([^()]+),(2|6)\)$/);
 const factors=(rounded?.[1]??expression).split('*');
 const price=factors.indexOf('G'+row);
 if(price<0)return {coefficient:1,precision:2};
 factors.splice(price,1);
 const qty=factors.indexOf('F'+row);
 if(qty>=0)factors.splice(qty,1);
 const precision=rounded?.[2]==='2'?2:6;
 if(!factors.length&&qty>=0)return {coefficient:1,precision};
 if(factors.length!==1||!/^\d+(?:\.\d+)?$/.test(factors[0]))return {coefficient:1,precision:2};
 const value=Number(factors[0]);
 // 部分历史行写作“单价 × 常数”。仅用量为 1 时，常数才能明确作为额外系数。
 if(qty<0&&value===usage)return {coefficient:1,precision};
 if((qty<0&&usage!==1)||value<=0||value>1e9||!hasIeCostPrecision(value))return {coefficient:null,precision};
 return {coefficient:value,precision};
}

function basisQuantity(tab:XLSX.WorkSheet,{factory,analysis}:ReturnType<typeof layout>){
 const note=normalize(text(tab['H'+analysis])).match(/^(\d+)(?:付|副)订单数量/);
 const quantities=[multiplier(tab['E'+factory],'D'+factory),multiplier(tab['E'+(factory-1)],'D'+(factory-1)),note?Number(note[1]):null]
  .filter((n):n is number=>n!==null);
 const value=quantities[0];
 return Number.isInteger(value)&&value>0&&value<=1e9&&quantities.every(n=>n===value)?value:null;
}

function detail(tab:XLSX.WorkSheet,origin:Origin):LegacyRow{
 const sheetNo='第 '+origin.sheetIndex+' 页';
 const {e}=XLSX.utils.decode_range(tab['!fullref']||tab['!ref']||'A1');
 if(e.r>=1000||e.c>=100)throw Error(sheetNo+'明细范围过大，请保留 1000 行、100 列以内的报价明细。');
 const pos=layout(tab,sheetNo);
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

 const materials:IeQuoteSource['materials']=[],different:string[]=[],unclear:string[]=[];
 const cents=new Set<string>();
 const amounts:(number|null)[]=[];
 let unpricedCount=0,precise=false;
 for(let row=pos.first;row<pos.materials;row++){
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
  amounts.push(lineAmount);
  const {coefficient,precision}=materialFormula(tab['H'+row],row,usage);
  if(precision===2)cents.add('m'+row);
  else if(coefficient!==1||lineAmount!==null&&Math.abs(ieCostRoundCents(lineAmount)-lineAmount)>0.0000005)precise=true;
  if(coefficient===null)unclear.push('H'+row);
  else if(usage!==null&&basePrice!==null&&lineAmount!==null&&Math.abs(ieCostMultiply([usage,basePrice,coefficient],precision)-lineAmount)>0.0000005)
   different.push('H'+row);
  materials.push({
   id:'m'+row,materialCode,name,specification:text(tab['E'+row]),usage,basePrice,coefficient,
   unit:'',candidateUnit:'',alternateUnit:'',unitStatus:'unknown'
  });
 }
 const precision=precise?6:2;
 if(precision===6)for(const material of materials)if(cents.has(material.id))material.roundToCents=true;
 if(!materials.length)warnings.push('未识别到已定价材料，请核对原表。');
 if(unpricedCount)warnings.push('另有 '+unpricedCount+' 行未定价参考材料，保留在原件中。');
 if(unclear.length)warnings.push(unclear.join('、')+' 的公式乘数与用量无法对应，系数已留空，请核对。');
 if(different.length)warnings.push(different.join('、')+' 与用量、单价和系数的计算结果不符，请核对原表。');

 const contracted=['H'+(pos.plating+1)];
 for(let row=pos.plating+2;row<pos.outsourcing;row++){
  if(text(tab['C'+row])||text(tab['F'+row])||text(tab['G'+row])||amount('H'+row))contracted.push('H'+row);
 }
 const plating=amount('H'+pos.plating,true),labor=amount('H'+pos.labor,true),outsourcing=total(contracted);
 const fixed=total(Array.from({length:6},(_,i)=>'H'+(pos.labor+1+i))),rack=amount('H'+pos.rack,true);
 const subtotal=formula(tab['H'+pos.fees]);
 const rackIncluded=subtotal==='SUM(H'+pos.labor+':H'+pos.rack+')'?true:subtotal==='SUM(H'+pos.labor+':H'+(pos.rack-1)+')'?false:null;
 const rate=amount('G'+pos.loss,true),lossPercent=rate===null||rate>1?null:Number((rate*100).toFixed(6));
 const conversion=multiplier(tab['D'+pos.factory],'C'+pos.factory);
 const fx=conversion!==null&&conversion>0&&conversion<=1e6?conversion:null;
 const dollarRate=/^I(\d+)\/(\d+(?:\.\d+)?)$/.exec(formula(tab['I'+pos.analysis]));
 if(dollarRate&&Number(dollarRate[1])===pos.analysis-1&&formula(tab['C'+pos.factory])==='I'+pos.analysis&&fx!==null&&Number(dollarRate[2])!==fx){
  warnings.push('原表使用两种汇率。工作台沿用工厂价格的换算汇率，并按原成本和人民币价推算目标毛利率，请核对。');
 }
 const quantity=basisQuantity(tab,pos);
 const original={
  material:amount('H'+pos.materials),loss:amount('H'+pos.loss),plating:amount('H'+pos.plating),cost:amount('H'+pos.cost),
  cny:amount('D'+pos.factory),usd:amount('C'+pos.factory)
 };
 function reconcile(row:number,parts:(number|null)[]){
  const saved=amount('H'+row);
  if(saved!==null&&parts.length&&parts.every((n):n is number=>n!==null)&&Math.abs(ieCostSum(parts)-saved)>0.0000005)
   warnings.push('H'+row+' 与分项合计不一致，已保留原表金额，请核对。');
 }
 reconcile(pos.materials,amounts);
 if(original.material!==null&&lossPercent!==null)
  reconcile(pos.loss,[ieCostMultiply([original.material,lossPercent,0.01],2)]);
 reconcile(pos.materials+2,[original.material,original.loss]);
 reconcile(pos.outsourcing,[plating,outsourcing]);
 if(rackIncluded!==null)reconcile(pos.fees,[labor,fixed,rackIncluded?rack:0]);
 reconcile(pos.cost,[pos.materials+2,pos.outsourcing,pos.fees].map(row=>amount('H'+row)));
 const orderTotal=amount('E'+pos.factory);
 if(quantity!==null&&original.cny!==null&&orderTotal!==null){
  const price=original.cny;
  if(Math.abs(orderTotal-price*quantity)>0.005)
   warnings.push('E'+pos.factory+' 与原表工厂单价乘数量不符，请核对原表。');
  else if(Math.abs(orderTotal-ieCostRoundCents(price)*quantity)>=0.005)
   warnings.push('原表 E'+pos.factory+' 按未取分单价计算。工作台按单价取分后乘数量，整单金额会有差异。');
 }
 if(invalid.size)warnings.push('数值无效、精度超限或公式结果缺失，已留空，请核对 '+[...invalid].join('、')+'。');
 if(quantity===null)warnings.push('无法确认原报价数量，请核对 E'+(pos.factory-1)+'、E'+pos.factory+' 和 H'+pos.analysis+'。');
 if([plating,labor,outsourcing,fixed,rack,lossPercent].includes(null))warnings.push('费用或损耗率不完整，请核对原表。');
 if(Object.values(original).includes(null))warnings.push('原表成本或工厂价格不完整，缺失金额已留空。');
 return {warnings,source:{
  ...origin,sourceFilename:origin.filename,id:'ie_source_'+origin.sha256+'_'+origin.sheetIndex,kind:'ie_quote_source',version:1,
  customerAccountId:'',customerCode,customerName:'',model,color,drawingNo:text(tab.G3),drawingVersion:'',
  quantity,basisOnly:true,precision,lossPercent,materials,unpricedCount,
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
