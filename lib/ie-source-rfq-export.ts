import {strToU8,zipSync,type Zippable} from 'fflate';
import {escapeXml} from './markup-escape';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';
import {rfqKey,rfqMatcher,rfqMaterials,rfqSelection,type RfqMaterial} from './ie-source-rfq';

const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing='http://schemas.openxmlformats.org/drawingml/2006';
const part=(body:string)=>strToU8(xml+body);
const text=(value:string)=>escapeXml(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/_x([\da-f]{4})_/gi,'_x005F_x$1_'));
const columns=['款号','物料编码','物料名称','规格','使用部位','字母简称','用量 / 副','单位','单价','是否含税','模具费','供应商备注'];
const widths=[16,19,23,21,16,12,12,10,14,13,14,25];
const lastColumn='L';
const header=6;
const first=header+1;
const address=(column:number,row:number)=>String.fromCharCode(65+column)+row;

function relationships(links:[string,string][]){
 return part(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([type,target],i)=>
  `<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')}</Relationships>`);
}

// Excel 脱离网页后仍须保留中台的品牌蓝、文字、边框与浅色填充。
function styles(){
 const brand='0071E3',deep='005BB5',ink='1D1D1F',muted='515154',white='FFFFFF';
 const font=(size:number,color:string,bold=false,face='Microsoft YaHei')=>
  `<font>${bold?'<b/>':''}<sz val="${size}"/><color rgb="FF${color}"/><name val="${face}"/></font>`;
 const fonts=[font(11,ink,false,'Calibri'),font(10,ink),font(20,ink,true),font(10,brand,true,'Arial'),
  font(10,muted),font(11,ink,true),font(10,white,true),font(10,deep,true),font(10,deep)];
 const fills=['none','gray125'].map(pattern=>`<fill><patternFill patternType="${pattern}"/></fill>`);
 for(const color of [white,brand,deep,'F5F5F7','EBF5FF','CCE5FF']){
  fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`);
 }
 const edges=(color:string)=>'<border>'+['left','right','top','bottom'].map(side=>
  `<${side} style="thin"><color rgb="FF${color}"/></${side}>`).join('')+'<diagonal/></border>';
 const borders=['<border><left/><right/><top/><bottom/><diagonal/></border>',edges('E5E5EA'),edges('CCE5FF')];
 const formats:string[]=[];
 function style(font:number,fill:number,border=0,align='center',format=0,wrap=false){
  const indent=align==='center'||align==='general'?'':' indent="1"';
  const alignment=`<alignment horizontal="${align}" vertical="center"${indent} ${wrap?'wrapText':'shrinkToFit'}="1"/>`;
  formats.push(`<xf xfId="0" fontId="${font}" fillId="${fill}" borderId="${border}" numFmtId="${format}" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1">${alignment}</xf>`);
  return formats.length-1;
 }
 style(0,0,0,'general');
 const ids={
  accent:style(0,3),title:style(2,2),subtitle:style(3,2),meta:style(4,2,0,'right'),date:style(5,2,0,'right'),
  label:style(7,6),value:style(5,5),vendor:style(5,5,0,'left'),note:style(4,2,0,'left'),
  header:style(6,4),fillHeader:style(6,3),
  data:[2,5].map(fill=>({
   code:style(1,fill,1,'center',49),description:style(1,fill,1,'left',49,true),usage:style(1,fill,1,'center',164)
  })),
  price:style(7,6,2,'right',165),tax:style(8,6,2,'center'),tool:style(8,6,2,'right',166),remark:style(8,6,2,'left',49,true)
 };
 const section=(key:string,list:string[])=>`<${key} count="${list.length}">${list.join('')}</${key}>`;
 const content=part(`<styleSheet xmlns="${main}">
  <numFmts count="3"><numFmt numFmtId="164" formatCode="0.00####"/><numFmt numFmtId="165" formatCode="#,##0.0000##"/><numFmt numFmtId="166" formatCode="#,##0.00####"/></numFmts>
  ${section('fonts',fonts)}${section('fills',fills)}${section('borders',borders)}
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  ${section('cellXfs',formats)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
 </styleSheet>`);
 return {ids,content};
}

function logoDrawing(){
 // 使用中台原图的 5:2 比例。标志与表头一起打印，不依赖外部图片地址。
 const size='cx="1428750" cy="571500"';
 return part(`<xdr:wsDr xmlns:xdr="${drawing}/spreadsheetDrawing" xmlns:a="${drawing}/main" xmlns:r="${rel}">
  <xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>142875</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:from>
  <xdr:ext ${size}/><xdr:pic>
   <xdr:nvPicPr><xdr:cNvPr id="2" name="DOON" descr="DOON Eyewear Manufacturing"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
   <xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
   <xdr:spPr><a:xfrm><a:off x="142875" y="146050"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
  </xdr:pic><xdr:clientData/></xdr:oneCellAnchor>
 </xdr:wsDr>`);
}

function cell(ref:string,value:string|number|null,style:number){
 const start=`<c r="${ref}" s="${style}"`;
 if(value===null||value==='')return start+'/>';
 if(typeof value==='number')return start+'><v>'+value+'</v></c>';
 return start+' t="inlineStr"><is><t xml:space="preserve">'+text(value)+'</t></is></c>';
}
function line(index:number,height:number,cells:string){
 return `<row r="${index}" ht="${height}" customHeight="1">${cells}</row>`;
}

function template(source:IeQuoteSource,input:IeSourceInput,materials:RfqMaterial[],date:string,logo:Uint8Array){
 const {ids:s,content}=styles();
 const last=header+materials.length;
 const merges=['A1:L1','A2:B3','C2:J2','C3:J3','K2:L2','K3:L3','B4:F4','H4:I4','K4:L4','A5:L5'];
 const meta=source.drawingVersion?'图纸版本  '+source.drawingVersion:'报价币种  CNY';
 const rows=[
  line(1,4,cell('A1',null,s.accent)),
  line(2,36,cell('C2','配件询价单',s.title)+cell('K2','询价日期    '+date,s.date)),
  line(3,24,cell('C3','REQUEST FOR QUOTATION',s.subtitle)+cell('K3',meta,s.meta)),
  line(4,32,cell('A4','供应商',s.label)+'<c r="B4" t="s" s="'+s.vendor+'"><v>0</v></c>'+
   cell('G4','数量',s.label)+cell('H4',input.quantity?input.quantity.toLocaleString('zh-CN')+' 副':'—',s.value)+
   cell('J4','款号',s.label)+cell('K4',source.model,s.value)),
  line(5,30,cell('A5','请填写浅蓝色区域。单价按表内单位报人民币，含税按 13% 计算。未报价请留空，免模具费填 0。',s.note)),
  line(header,28,columns.map((title,i)=>cell(address(i,header),title,i<8?s.header:s.fillHeader)).join(''))
 ];
 for(const [index,m] of materials.entries()){
  const r=first+index,d=s.data[index%2];
  const values=[source.model,m.code,m.name,m.spec,m.position,input.bom?.rows[m.index]?.abbr??'',m.usage,m.unit,null,null,null,null];
  const formats=[d.code,d.code,d.description,d.description,d.description,d.code,d.usage,d.code,s.price,s.tax,s.tool,s.remark];
  const lines=Math.max(...[m.name,m.spec,m.position].map((v,i)=>Math.ceil(v.replace(/[^\x00-\xff]/g,'xx').length/(widths[i+2]-3))));
  rows.push(line(r,Math.min(390,Math.max(32,lines*16+6)),values.map((v,i)=>cell(address(i,r),v,formats[i])).join('')));
 }
 const parts:Zippable={
  '_rels/.rels':relationships([['officeDocument','xl/workbook.xml']]),
  'xl/_rels/workbook.xml.rels':relationships([['worksheet','worksheets/sheet1.xml'],['styles','styles.xml'],['sharedStrings','sharedStrings.xml']]),
  'xl/styles.xml':content,
  'xl/media/doon.jpg':[logo,{level:0}],
  'xl/drawings/drawing1.xml':logoDrawing(),
  'xl/drawings/_rels/drawing1.xml.rels':relationships([['image','../media/doon.jpg']]),
  'xl/worksheets/_rels/sheet1.xml.rels':relationships([['drawing','../drawings/drawing1.xml']]),
  '[Content_Types].xml':part(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
   <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
   <Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>
   <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
   <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
   <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
   <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
   <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
  </Types>`),
  'xl/workbook.xml':part(`<workbook xmlns="${main}" xmlns:r="${rel}">
   <sheets><sheet name="配件询价单" sheetId="1" r:id="rId1"/></sheets>
   <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'配件询价单'!$1:$${header}</definedName>
   <definedName name="_xlnm.Print_Area" localSheetId="0">'配件询价单'!$A$1:$L$${last}</definedName></definedNames>
  </workbook>`),
  'xl/worksheets/sheet1.xml':part(`<worksheet xmlns="${main}" xmlns:r="${rel}">
   <sheetPr><tabColor rgb="FF0071E3"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${lastColumn}${last}"/>
   <sheetViews><sheetView showGridLines="0" workbookViewId="0" zoomScale="90">
    <pane ySplit="${header}" topLeftCell="A${first}" activePane="bottomLeft" state="frozen"/>
    <selection pane="bottomLeft" activeCell="I${first}" sqref="I${first}"/>
   </sheetView></sheetViews>
   <sheetFormatPr defaultRowHeight="20"/>
   <cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols>
   <sheetData>${rows.join('')}</sheetData>
   <mergeCells count="${merges.length}">${merges.map(ref=>`<mergeCell ref="${ref}"/>`).join('')}</mergeCells>
   <dataValidations count="2">
    <dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="税别" error="请选择是或否" sqref="J${first}:J${last}"><formula1>"是,否"</formula1></dataValidation>
    <dataValidation type="decimal" operator="between" allowBlank="1" showErrorMessage="1" error="请填写非负金额" sqref="I${first}:I${last} K${first}:K${last}"><formula1>0</formula1><formula2>100000000</formula2></dataValidation>
   </dataValidations>
   <printOptions horizontalCentered="1"/>
   <pageMargins left="0.25" right="0.25" top="0.35" bottom="0.5" header="0.15" footer="0.25"/>
   <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
   <headerFooter><oddFooter>&amp;LDOON Eyewear Manufacturing&amp;R&amp;P / &amp;N</oddFooter></headerFooter>
   <drawing r:id="rId1"/>
  </worksheet>`)
 };
 // 各家文件只替换 B4 指向的唯一共享字符串，绝不把其他收件人写入工作簿。
 return (vendor:string)=>{
  parts['xl/sharedStrings.xml']=part(`<sst xmlns="${main}" count="1" uniqueCount="1"><si><t xml:space="preserve">${text(vendor)}</t></si></sst>`);
  return zipSync(parts,{level:1});
 };
}

async function brandLogo(){
 const response=await fetch('/brand/doon-eyewear-manufacturing.jpg',{credentials:'same-origin'});
 if(!response.ok)throw Error('公司标志读取失败，请重试。');
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff)throw Error('公司标志文件无效，请刷新后重试。');
 return bytes;
}

// 给日期、重名序号和后缀留出空间，解压到限制 255 字节的文件系统时仍可用。
function fileLabel(value:string,limit:number){
 const label=Array.from(value.normalize('NFKC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_'))
  .slice(0,limit).join('').trim().replace(/^[. ]+|[. ]+$/g,'');
 return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(label)?'_'+label:label;
}

function uniqueName(used:Set<string>,stem:string,ext:string){
 let name=stem+ext,n=1;
 while(used.has(rfqKey(name)))name=stem+'_'+(++n)+ext;
 used.add(rfqKey(name));
 return name;
}

function exportScope(source:IeQuoteSource,input:IeSourceInput,selected:readonly string[],date:string,
 excluded:readonly string[]|undefined,vendors:readonly string[]){
 const all=rfqMaterials(source,input,excluded),materials=rfqSelection(all,selected);
 const match=rfqMatcher(all);
 const ambiguous=materials.find(m=>match(m).length!==1);
 if(ambiguous)throw Error('“'+ambiguous.name+'”回价时无法唯一匹配，请补齐物料编码、规格或使用部位。');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('请核对询价日期。');
 const names=new Map<string,string>();
 for(const raw of vendors){
  const key=rfqKey(raw);
  if(!key||raw.trim().length>240)throw Error('请核对所选供应商名称。');
  if(!names.has(key))names.set(key,raw.trim());
 }
 const base=(fileLabel(source.model,22)||'款号')+'_配件询价单';
 const filename=(vendor:string)=>[base,fileLabel(vendor,30),date].filter(Boolean).join('_');
 return {materials,names,base,filename};
}

export async function rfqDownload(source:IeQuoteSource,input:IeSourceInput,selected:readonly string[],date:string,
 excluded:readonly string[]|undefined,vendors:readonly string[],logo?:Uint8Array){
 const {materials,names,base,filename}=exportScope(source,input,selected,date,excluded,vendors);
 const make=template(source,input,materials,date,logo??await brandLogo());
 if(names.size<=1){
  const vendor=names.values().next().value??'';
  return {bytes:make(vendor),filename:filename(vendor)+'.xlsx'};
 }
 const files:Zippable={},used=new Set<string>();
 let lastYield=Date.now();
 for(const name of names.values()){
  files[uniqueName(used,filename(name),'.xlsx')]=make(name);
  if(Date.now()-lastYield>40){
   await new Promise(resolve=>setTimeout(resolve,0));
   lastYield=Date.now();
  }
 }
 return {bytes:zipSync(files,{level:0}),filename:base+'_'+names.size+'家_'+date+'.zip'};
}

export type RfqPack={vendor:string;files:{name:string;bytes:Uint8Array}[]};

function checkPackageSize(bytes:number){
 if(bytes>128*1024*1024)throw Error('询价资料包总计超过 128 MB，请减少附件或分批下载。');
}

export async function rfqPackageDownload(source:IeQuoteSource,input:IeSourceInput,selected:readonly string[],date:string,
 excluded:readonly string[]|undefined,packs:readonly RfqPack[],logo?:Uint8Array){
 if(!packs.length||packs.length>64)throw Error('每次可打包 1 至 64 份询价资料。');
 const generic=packs.length===1&&!packs[0].vendor.trim();
 const {materials,names,base,filename}=exportScope(source,input,selected,date,excluded,generic?[]:packs.map(p=>p.vendor));
 if(!generic&&names.size!==packs.length)throw Error('同一供应商不能重复打包。');
 let total=0;
 const plans=packs.map(({vendor,files})=>{
  if(files.length>=65535)throw Error('单个 ZIP 附件数量过多，请分批下载。');
  const entries:Zippable={},used=new Set<string>();
  for(const file of files){
   const ext=file.name.match(/\.(?:pdf|jpe?g|png|webp|dxf|dwg)$/i)?.[0];
   if(!ext||!file.bytes.length)throw Error('附件为空或格式不支持，请重新核对。');
   total+=file.bytes.length;
   checkPackageSize(total);
   const stem=fileLabel(file.name.slice(0,-ext.length),48)||'附件';
   entries['附件/'+uniqueName(used,stem,ext)]=file.bytes;
  }
  return {vendor:vendor.trim(),entries};
 });
 const make=template(source,input,materials,date,logo??await brandLogo());
 const bundles:Zippable={},used=new Set<string>();
 let size=0;
 for(const {vendor,entries} of plans){
  const stem=filename(vendor);
  entries[stem+'.xlsx']=make(vendor);
  const bytes=zipSync(entries,{level:0});
  size+=bytes.length;
  checkPackageSize(size);
  if(packs.length===1)return {bytes,filename:stem+'.zip'};
  bundles[uniqueName(used,stem,'.zip')]=bytes;
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 const bytes=zipSync(bundles,{level:0});
 checkPackageSize(bytes.length);
 return {bytes,filename:base+'及附件_'+packs.length+'家_'+date+'.zip'};
}
