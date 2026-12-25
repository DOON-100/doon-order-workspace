import * as XLSX from 'xlsx';
import {ieCatalogInput,type IeCatalogInput} from './ie-price-catalog';
import {normalizeOfferCode} from './ie-supplier-lookup';
import {supplierMatcher} from './ie-source-rfq-suppliers';
import type {IePriceImportOptions,IePriceImportRow} from './ie-price-import';

const fields={
 supplier:['供应商','供应商名称','供应商全称','供应商简称'],supplierCode:['供应商编号','供应商编码','供应商代码'],
 materialCode:['物料编码','配件编码'],name:['配件名称','物料名称','品名','名称'],spec:['规格','物料规格','规格描述'],
 unit:['单位','计价单位'],price:['单价','基价','含税单价','未税单价'],tax:['含税率%','税率%','税率','税点'],basis:['税价口径','是否含税'],
 fx:['汇率','汇率人民币'],currency:['币种','币别'],tool:['模具费'],client:['适用客户','客户编码','客户编号'],
 minimum:['起订量','最小起订量'],start:['生效日期'],end:['有效期至','到期日期'],notes:['备注'],hold:['待核实','核实标记']
};
type Field=keyof typeof fields;
const normalized=(v:unknown)=>String(v??'').normalize('NFKC').replace(/[()\s]/g,'').toUpperCase();
function number(raw:string){
 if(!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))return null;
 const value=Number(raw.replace(/,/g,''));
 return Number.isFinite(value)?value:null;
}

function date(raw:string,epoch1904:boolean){
 if(/^\d+(\.\d+)?$/.test(raw)){
  const day=Math.floor(Number(raw));
  if(!epoch1904&&(day===0||day===60))return raw;
  const parsed=XLSX.SSF.parse_date_code(day,{date1904:epoch1904});
  return parsed?[parsed.y,String(parsed.m).padStart(2,'0'),String(parsed.d).padStart(2,'0')].join('-'):raw;
 }
 const parsed=/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(raw);
 return parsed?[parsed[1],parsed[2].padStart(2,'0'),parsed[3].padStart(2,'0')].join('-'):raw;
}

// 原版按配件编码取价。缺少物料编码列的通用材料表仍由原有目录导入器处理。
export function pricePartRows(options:IePriceImportOptions,sheetName:string,sheet:XLSX.WorkSheet,
 rows:unknown[][],epoch1904:boolean,seen:Map<string,IePriceImportRow>){
 const header=rows.slice(0,30).findIndex(row=>row.some(v=>fields.materialCode.includes(normalized(v)))&&
  row.some(v=>fields.price.includes(normalized(v))));
 if(header<0)return;
 const headers=rows[header].map(normalized);
 const index=new Map<Field,number>();
 for(const key of Object.keys(fields) as Field[]){
  const matches=headers.flatMap((v,c)=>fields[key].includes(v)?[c]:[]);
  if(matches.length>1)throw Error('第 '+(header+1)+' 行有重复的「'+fields[key][0]+'」列。');
  if(matches.length)index.set(key,matches[0]);
 }
 const result:IePriceImportRow[]=[];
 const matchVendor=supplierMatcher(options.suppliers??[]);
 for(let i=header+1;i<rows.length;i++){
  const row=rows[i],sourceRow=i+1;
  const get=(key:Field)=>String(row[index.get(key)??-1]??'').trim();
  if(!row.some(v=>String(v??'').trim())||/^(小计|合计|总计)$/.test(get('name')||get('materialCode')))continue;
  const issues:string[]=[];
  for(const [key,c] of index){
   const cell=sheet[XLSX.utils.encode_cell({r:i,c})];
   if(cell?.f||cell?.F||cell?.t==='e')issues.push(fields[key][0]+'含公式或错误值，请在原表核实后提供明确数值。');
  }
  const supplierName=get('supplier')||options.supplier,supplierCode=get('supplierCode');
  const {match:registered,issue}=matchVendor(supplierName,supplierCode);
  if(issue)issues.push(issue);
  const supplier=registered?.name||supplierName,code=registered?.code||supplierCode;
  if(!supplier)issues.push('请填写供应商名称或已有供应商编号。');
  const materialCode=get('materialCode'),unit=get('unit');
  if(!materialCode||!unit)issues.push('物料编码和单位不能为空。');
  const rawPrice=number(get('price'));
  if(rawPrice==null)issues.push('未提供有效单价，空白不作零价。');
  const client=get('client');
  const customer=client&&client!=='通用'?options.customers?.get(client.toUpperCase()):undefined;
  if(client&&client!=='通用'&&!customer)issues.push('客户编码无唯一可用档案，请核对客户或工作组。');
  const rawRate=get('tax').replace('％','%'),rate=number(rawRate.replace(/%$/,''));
  const column=index.get('tax'),isPercent=column!=null&&headers[column].endsWith('%');
  const formatted=column!=null&&String(sheet[XLSX.utils.encode_cell({r:i,c:column})]?.z??'').includes('%');
  const taxRate=rate===null?null:rawRate.endsWith('%')||isPercent&&!formatted?rate/100:rate;
  const priceHeader=headers[index.get('price')!],basis=get('basis').toLowerCase();
  const explicit=/^(是|含税|inclusive)$/.test(basis)?'inclusive':/^(否|未税|不含税|exclusive)$/.test(basis)?'exclusive':null;
  const inferred=priceHeader==='含税单价'?'inclusive':priceHeader==='未税单价'?'exclusive':null;
  const taxBasis=explicit||inferred||(isPercent&&taxRate!==null?taxRate>0?'inclusive':'exclusive':null);
  if(!taxBasis||basis&&!explicit||explicit&&inferred&&explicit!==inferred)issues.push('税价口径不明确或与单价列冲突。');
  if(taxRate===null&&(rawRate||isPercent||taxBasis!=='exclusive')||taxRate!==null&&taxRate>1)issues.push('税率须为有效百分数，未税填 0。');
  const currencyKey=normalized(get('currency')),currency=['','RMB','人民币'].includes(currencyKey)?'CNY':currencyKey;
  if(!['CNY','USD','EUR','HKD'].includes(currency))issues.push('币种须为 CNY、USD、EUR 或 HKD。');
  const decimal=(field:Field,fallback?:number)=>{
   if(!get(field))return fallback;
   const v=number(get(field));
   if(v===null)issues.push(fields[field][0]+'须为非负数字。');
   return v??undefined;
  };
  const fx=decimal('fx',currency==='CNY'?1:undefined);
  if(!fx||currency==='CNY'&&fx!==1)issues.push('人民币汇率为 1，外币需提供大于零的汇率。');
  const hold=get('hold');
  if(hold&&!/^(是|否|待核实|正常|0|1)$/.test(hold))issues.push('核实标记请填待核实或正常。');
  const entry:IeCatalogInput={
   category:options.category,materialCode,name:get('name')||materialCode,specification:get('spec'),unit,supplier,
   supplierCode:code||undefined,customerAccountId:customer?.id,currency,exchangeRateCnyPerUnit:fx,basePrice:rawPrice??-1,
   taxBasis:taxBasis??'exclusive' as const,taxRate:taxRate??0,toolPrice:decimal('tool'),minimumQuantity:decimal('minimum',1),
   effectiveDate:date(get('start'),epoch1904)||options.effectiveDate,expiresAt:date(get('end'),epoch1904)||undefined,
   hold:/^(是|待核实|1)$/.test(hold),notes:get('notes'),active:true,standardSeconds:null,
   priceSource:options.filename+' / '+sheetName+' / 第 '+sourceRow+' 行'
  };
  const valid=ieCatalogInput.safeParse(entry);
  if(!valid.success)issues.push('请核对金额、日期范围、汇率及字段长度。');
  const item:IePriceImportRow={rowId:0,sheetName,sourceRow,status:issues.length?'error':'new',issues,
   entry:valid.success?valid.data:entry};
  if(!issues.length){
   const key=JSON.stringify([normalized(code||supplier),normalizeOfferCode(materialCode),normalized(entry.specification),
    normalized(unit),entry.minimumQuantity,customer?.id,entry.effectiveDate]);
   const other=seen.get(key);
   if(other){
    const issue='同日同供应商、编码、规格、单位、客户及起订量重复，请核对。';
    if(other.status!=='error')other.issues.push(issue);
    other.status=item.status='error';item.issues.push(issue);
   }else seen.set(key,item);
  }
  result.push(item);
 }
 return result;
}
