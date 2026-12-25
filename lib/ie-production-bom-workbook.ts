import * as XLSX from 'xlsx';
import {strFromU8} from 'fflate';
import {readIeWorkbookArchive,IE_TEMPLATE_MAX_BYTES} from './ie-quote-workbook';
import {
 bomKey,defaultDestination,destination,emptyLine,isGroup,netQuantity,productionPlan,reviewProduction,semiGroups,
 type BomDifference,type BomLine,type BomParent,type ProductionData,type ProductionView
} from './ie-production-bom';

type Sheet={name:string;rows:(number|string|null)[][]};
export type BomExport='template'|'pack'|'kingdee';
export type BomImport={data:ProductionData;changes:BomDifference[];missing:string[];count:number};

function template(d:ProductionData):Sheet{
 const header=['行标识','款号','色号','物料名称','物料编码','单位','材料用量','产品产量','损耗率(%)','层级',
  '半成品分类','父项编码','父项单位','BOM单编号','半成品每副用量','成品编号','成品单位','成品BOM单编号','部位','投产计划'];
 const rows=productionPlan(d).active.map(line=>{
  const group=isGroup(line.slot)?d.groups[line.slot]:null;
  const parent=group??d.finish;
  return [line.id,d.model,d.color,line.name,line.code,line.unit,line.qty,line.out,line.loss,group?'第一层':line.slot?'第二层':'',
   destination(line.slot),parent.code,parent.unit,parent.number,group?.qty??'',d.finish.code,d.finish.unit,d.finish.number,line.pos,line.launch];
 });
 return {name:'投产物料',rows:[header,...rows]};
}

function packing(d:ProductionData,batch:number|null):Sheet{
 const header=['款号','色号','成品编号','领用方式','物料编码','物料名称','单位','每副净用量',
  d.orderQty===null?'报价基数（仅试算）':'投产副数','备料净用量','损耗率(%)','投产计划'];
 const rounded=(v:number|null)=>v===null?null:Number(v.toFixed(8));
 const rows=productionPlan(d).packing.map(line=>[
  d.model,d.color,d.finish.code,destination(line.slot),line.code,line.name,line.unit,rounded(netQuantity(line)),batch,
  rounded(netQuantity(line,batch)),line.loss,line.launch
 ]);
 return {name:'包装备料',rows:[header,...rows]};
}

// 金蝶以首条记录的前八列标记一张 BOM 单，其余材料分录留空。
const kingdeeHeader=[
 '*BOM单编号 # number','*商品.编码 # productid.number','*单位.名称 # product_unitid.name','成品率(%) # yield',
 '尺码 # custom_field__1__3canh12352jn','倾角 # custom_field__1__3canhjf8sa4s','架弯 # custom_field__1__3cani005z6p7','片弯 # custom_field__1__3canigdyhae6ps',
 '*物料编码.编码 # materialid.number','*单位.名称 # material_unitid.name','规格型号 # material_model_export',
 '产品产量 # dosage_denominator','*材料用量 # dosage_numerator','固定损耗 # fixed_loss','损耗率(%) # scrap','工位 # machinepos','物料备注 # material_remark'
];
function kingdee(d:ProductionData):Sheet{
 const {used,active,components}=productionPlan(d);
 const rows:Sheet['rows']=[
  ['BOM单 # pmbd_bom',...Array(7).fill(''),'*材料分录 # material_entity',...Array(8).fill('')],
  ['请将鼠标移到灰色标题行查看字段录入要求'],kingdeeHeader
 ];
 function append(parent:BomParent,items:BomLine[]){
  items.forEach((line,index)=>{
   const head=index?Array(8).fill(''):[parent.number,parent.code,parent.unit,'','','','',''];
   rows.push([...head,line.code,line.unit,line.pos,line.out,line.qty,'',line.loss,'',line.launch]);
  });
 }
 for(const group of used)append(d.groups[group],active.filter(line=>line.slot===group));
 append(d.finish,[...components,...active.filter(line=>!isGroup(line.slot))]);
 return {name:'sheet1',rows};
}
export function exportProduction(view:ProductionView,type:BomExport){
 if(type==='kingdee'&&(!view.locked||reviewProduction(view.data,view.quote).length))
  throw new Error('请先通过核对并锁定投产版。');
 const sheets=type==='kingdee'?[kingdee(view.data)]:[
  ...(type==='template'?[template(view.data)]:[]),packing(view.data,view.batch)
 ];
 const book=XLSX.utils.book_new();
 for(const {name,rows} of sheets){
  const sheet=XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols']=rows[0].map((_,i)=>({wch:Math.min(48,Math.max(14,...rows.slice(0,50).map(row=>String(row[i]??'').length*2+2)))}));
  XLSX.utils.book_append_sheet(book,sheet,name);
 }
 return XLSX.write(book,{bookType:'xlsx',type:'array',compression:true}) as ArrayBuffer;
}

const aliases:Record<string,string[]>={
 物料名称:['材料名称','品名','配件名称','配件名','零件名称','名称','物料名称及规格'],
 物料编码:['正式物料编码','子项编码','子件编码','材料编码','配件编码','物料编号','原材料编码','料号','编码'],
 单位:['物料单位','子项单位','计量单位','材料单位'],材料用量:['用量','单耗','单位用量','数量'],
 父项编码:['商品.编码','父件编码'],BOM单编号:['BOM编号'],'损耗率(%)':['损耗率%','损耗率'],
 部位:['规格型号'],半成品分类:['半成品编号类别','领料去向'],层级:['BOM层级'],款号:['款式'],色号:['配色'],成品编号:['成品编码']
};
const names=new Map(Object.entries(aliases).flatMap(([title,variants])=>variants.map(key=>[key,title] as const)));
const kdNames=new Map(kingdeeHeader.map((title,i)=>[title.split('# ')[1],
 ['BOM单编号','父项编码','父项单位','成品率','尺码','倾角','架弯','片弯','物料编码','单位','部位','产品产量','材料用量','固定损耗','损耗率(%)','工位','投产计划'][i]]));
function header(value:string){
 const [name,field]=value.normalize('NFKC').replace(/[*\s]/g,'').split('#');
 return kdNames.get(field)??names.get(name)??name;
}

function records(bytes:Uint8Array,file:string){
 if(!bytes.length||bytes.length>IE_TEMPLATE_MAX_BYTES)throw new Error('请选择不超过 12 MB 的 XLSX 或 CSV 文件。');
 let book:XLSX.WorkBook;
 if(/\.csv$/i.test(file)){
  let text:string;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
  if(/[\0]|^\s*</.test(text))throw new Error('CSV 内容无效，请检查文件格式。');
  book=XLSX.read(text,{type:'string',raw:true,cellHTML:false,sheetRows:1250});
 }else if(/\.xlsx$/i.test(file)){
  const files=readIeWorkbookArchive(bytes);
  if(Object.entries(files).some(([path,content])=>/vbaProject|activeX|embeddings|xl\/workbook\.bin/i.test(path)||
    path==='[Content_Types].xml'&&/<Override\b[^>]*(?:macroEnabled|vbaProject|activeX|oleObject)/i.test(strFromU8(content))))
   throw new Error('请使用不含宏或嵌入程序的 XLSX 文件。');
  book=XLSX.read(bytes,{type:'array',cellFormula:true,cellHTML:false,bookVBA:false,sheetRows:1250});
 }else throw new Error('请选择 XLSX 或 CSV 文件。');
 const sheets=book.SheetNames.includes('投产物料')?['投产物料']:book.SheetNames;
 for(const sheetName of sheets){
  const sheet=book.Sheets[sheetName];
  if(!sheet['!ref'])continue;
  const range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']);
  if(range.e.c>100||range.e.r>=1250)throw new Error('工作表过大，请使用单款色回填表。');
  const rows=Array.from({length:range.e.r+1},(_,r)=>Array.from({length:range.e.c+1},(_,c)=>{
   const cell=sheet[XLSX.utils.encode_cell({r,c})];
   if(!cell)return '';
   if(cell.f||cell.F||cell.t==='e')throw new Error('第 '+(r+1)+' 行含公式或错误值，请核对后以纯值导入。');
   return String(cell.w??cell.v??'').trim();
  }));
  const start=rows.findIndex(row=>row.filter(Boolean).length>=2&&row.some(v=>['行标识','物料名称','物料编码'].includes(header(v))));
  if(start<0)continue;
  const keys=rows[start].map(header),filled=keys.filter(Boolean);
  if(new Set(filled).size!==filled.length)throw new Error('表头存在重复列，请使用当前款色回填表。');
  const kd=rows[start].some(item=>/#\s*materialid\.number/.test(item));
  let master:Record<string,string>={};
  return rows.slice(start+1).filter(row=>row.some(Boolean)).map(row=>{
   const record=Object.fromEntries(keys.flatMap((k,i)=>k?[[k,row[i]]]:[])) as Record<string,string>;
   if(kd){
    if(record.BOM单编号||record.父项编码)master={BOM单编号:record.BOM单编号,父项编码:record.父项编码,父项单位:record.父项单位};
    else Object.assign(record,master);
   }
   return record;
  });
 }
 throw new Error('未找到物料编码或名称表头，请下载本款回填表。');
}

function parseNumber(value:string,title:string){
 if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||!Number.isFinite(Number(value)))throw new Error(title+'须为非负数字。');
 return Number(value);
}

export function importProduction(bytes:Uint8Array,file:string,original:ProductionData):BomImport{
 const entries=records(bytes,file);
 if(!entries.length||entries.length>1200)throw new Error('请选择含 1 至 1200 行的当前款色生产清单。');
 const data=structuredClone(original);
 data.file=file;
 const seen=new Set<string>(),changes:BomDifference[]=[],assigned=new Map<object,Map<string,string>>();
 function assign(parent:BomParent,key:keyof BomParent|'qty',value:string,why:string){
  if(!value)return;
  const fields=assigned.get(parent)??new Map<string,string>();
  if(fields.has(key)&&fields.get(key)!==value)throw new Error('多行中的'+why+'不一致，请先统一。');
  fields.set(key,value);assigned.set(parent,fields);
  if(key!=='qty')parent[key]=value;
  else if('qty' in parent)parent.qty=parseNumber(value,why);
 }
 data.rows=entries.map((entry,i)=>{
  const {行标识:id,款号:model,色号:color,物料名称:name,物料编码:code,部位:pos,单位:unit}=entry;
  const title='第 '+(i+1)+' 条记录';
  if(model&&bomKey(model)!==bomKey(data.model)||color&&bomKey(color)!==bomKey(data.color))
   throw new Error(title+'的款色与当前款色不符。');
  if(!id&&!name&&!code)throw new Error(title+'缺少可识别的物料，请删除合计或说明行。');
  let hits=id?original.rows.filter(row=>row.id===id):[];
  if(id&&!hits.length)throw new Error('行标识不属于本款当前版本，请下载本款回填表。');
  if(!hits.length&&code)hits=original.rows.filter(row=>bomKey(row.code)===bomKey(code));
  if(!hits.length&&name)hits=original.rows.filter(row=>bomKey(row.name)===bomKey(name));
  const filters={name,pos,unit};
  for(const [key,value] of Object.entries(filters))if(hits.length>1&&value)
   hits=hits.filter(row=>bomKey(row[key as keyof typeof filters])===bomKey(value));
  if(hits.length>1)throw new Error(title+'有多个匹配项，请用回填表的行标识区分。');
  const previous=hits[0];
  if(previous&&seen.has(previous.id))throw new Error(title+'重复匹配同一行，请核对用量。');
  if(previous)seen.add(previous.id);
  const line=previous?{...previous,skip:false}:emptyLine(crypto.randomUUID());
  if(name)line.name=name;
  if('物料编码' in entry)line.code=code;
  if(unit)line.unit=unit;
  if(pos)line.pos=pos;
  if(entry.投产计划)line.launch=entry.投产计划;
  const group=(entry.半成品分类||'').replace(/半成品(编号)?$/,''),level=entry.层级;
  if(!line.slot&&!group&&!level)line.slot=defaultDestination(line.name,line.pos,line.unit);
  const semi=semiGroups.find(item=>item===group);
  if(semi)line.slot=semi;
  else if(/直发包装|包装直发|总装|^包装$/.test(group))line.slot='pack';
  else if(/半成品回货/.test(group))line.slot='semi';
  else if(group&&!['待定','待分配'].includes(group))throw new Error(title+'的半成品分类无法识别。');
  else if(/第二层|二级|^2$/.test(level)&&line.slot!=='semi')line.slot='pack';
  if(/第[三3]层|三级|^3$/.test(level))throw new Error('成品编号请填在成品编号列，不能作为物料重复导入。');
  if(/第一层|一级|^1$/.test(level)&&!isGroup(line.slot))line.slot='';
  for(const [field,key] of [['qty','材料用量'],['out','产品产量'],['loss','损耗率(%)']] as const){
   if(entry[key])line[field]=parseNumber(entry[key],title+'的'+key);
   else if(field==='qty'&&key in entry)line.qty=null;
  }
  assign(data.finish,'code',entry.成品编号,'成品编号');
  assign(data.finish,'unit',entry.成品单位,'成品单位');
  assign(data.finish,'number',entry.成品BOM单编号,'成品 BOM 单编号');
  if(line.slot){
   const parent=isGroup(line.slot)?data.groups[line.slot]:data.finish;
   const dest=destination(line.slot);
   assign(parent,'code',entry.父项编码||(parent===data.finish?entry.成品编号:entry.半成品编号),dest+'编号');
   assign(parent,'unit',entry.父项单位,dest+'单位');
   assign(parent,'number',entry.BOM单编号,dest+' BOM 单编号');
   if(parent!==data.finish)assign(parent,'qty',entry.半成品每副用量,dest+'每副用量');
  }
  if(!previous||previous.skip)changes.push([line.name||line.code,previous?'恢复':'新增',destination(line.slot)]);
  else{
   const fields={name:'名称',code:'编码',unit:'单位',qty:'用量',out:'产量',loss:'损耗率',slot:'归属',pos:'部位',launch:'投产计划'};
   const diffs=(Object.keys(fields) as (keyof typeof fields)[]).filter(k=>previous[k]!==line[k]).map(k=>
    fields[k]+' '+(previous[k]??'空')+' → '+(line[k]??'空'));
   if(diffs.length)changes.push([line.name,'变更',diffs.join('，')]);
  }
  return line;
 });
 const kept=original.rows.filter(row=>!seen.has(row.id));
 const missing=kept.filter(row=>!row.skip);
 for(const item of missing)changes.push([item.name||item.code,'缺行','本次表中没有，默认保留']);
 data.rows.push(...kept);
 if(data.rows.length>1500)throw new Error('合并后行数超过 1500，请先核对重复物料。');
 return {data,changes,missing:missing.map(row=>row.id),count:entries.length};
}
