import * as XLSX from 'xlsx';
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate';

export function legacyWorkbook({customerCode='SYN-SRC-A',model='SYN-OLD',pages=[{name:'col.15-07'}]}={}){
 const book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['报价统计表']]),'总表');
 for(const page of pages){
  const tab=XLSX.utils.aoa_to_sheet([]);
  const cells={
   E1:'产品物料清单及报价明细',H2:'币别：',I2:'人民币',
   B3:'客户：',C3:page.customerCode??customerCode,D3:'样办图纸号',E3:page.model??model,F3:'DN图纸号',
   B5:'(1）原材料成本',B6:'序号',C6:'物料编码',D6:'物料名称',E6:'物料规格描述',F6:'用量/副',
   G6:'单价（未税）',H6:'金额（未税）',I6:'备注',
   B7:1,C7:'SYN-1',D7:'合成铰链',E7:'合成规格',F7:2,G7:3.5,H7:7,
   B37:'原材料成本小计',H37:7,B38:'损耗',G38:0.1,H38:0.7,H39:7.7,
   C42:'电镀',H42:1,C43:'外发费用',H43:0.2,H50:1.2,
   C53:'直接人工',H53:2.5,H54:0.1,H55:0.1,H56:0.1,H57:0.1,H58:0.1,H59:0.1,H60:0,H61:3.1,
   B62:'成本合计（元/副）',H62:12,I66:15.6,I67:2.4,B73:'工厂价格',C73:2.4,D73:15.6,E73:4680,
   ...page.cells
  };
  for(const [address,value] of Object.entries(cells)){
   if(value==null)continue;
   tab[address]=typeof value==='object'?value:{t:typeof value==='number'?'n':'s',v:value};
  }
  tab['!ref']='B1:R103';
  XLSX.utils.book_append_sheet(book,tab,page.name);
  if(page.hidden)XLSX.utils.book_set_sheet_visibility(book,page.name,XLSX.utils.consts.SHEET_HIDDEN);
 }
 return new Uint8Array(XLSX.write(book,{bookType:'xlsx',type:'array'}));
}

export function withLegacyPicture(bytes){
 const files=unzipSync(bytes);
 const ns='http://schemas.openxmlformats.org',rel=ns+'/officeDocument/2006/relationships';
 const links=(kind,target)=>strToU8(`<Relationships xmlns="${ns}/package/2006/relationships">
  <Relationship Id="rId4" Type="${rel}/${kind}" Target="${target}"/></Relationships>`);
 let types='<Default Extension="png" ContentType="image/png"/>';
 // 总表放 2×1 干扰图，第二页的 1×1 图使用不同的页序、绘图序和图片序。
 for(const [page,drawing,image,png] of [
  [1,5,1,'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgdPsHRAAG8AKLVdci0AAAAABJRU5ErkJggg=='],
  [2,3,7,'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgdPsHAAGRAUZM6+32AAAAAElFTkSuQmCC']
 ]){
  const sheet='sheet'+page+'.xml',part='drawing'+drawing+'.xml';
  files['xl/worksheets/'+sheet]=strToU8(strFromU8(files['xl/worksheets/'+sheet])
   .replace('</worksheet>','<drawing r:id="rId4"/></worksheet>'));
  files['xl/worksheets/_rels/'+sheet+'.rels']=links('drawing','../drawings/'+part);
  files['xl/drawings/'+part]=strToU8(`<xdr:wsDr xmlns:xdr="${ns}/drawingml/2006/spreadsheetDrawing" xmlns:a="${ns}/drawingml/2006/main" xmlns:r="${rel}">
   <xdr:oneCellAnchor><xdr:pic><xdr:blipFill><a:blip r:embed="rId4"/></xdr:blipFill></xdr:pic></xdr:oneCellAnchor></xdr:wsDr>`);
  files['xl/drawings/_rels/'+part+'.rels']=links('image','../media/image'+image+'.png');
  files['xl/media/image'+image+'.png']=Buffer.from(png,'base64');
  types+='<Override PartName="/xl/drawings/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';
 }
 files['[Content_Types].xml']=strToU8(strFromU8(files['[Content_Types].xml']).replace('</Types>',types+'</Types>'));
 return zipSync(files);
}
