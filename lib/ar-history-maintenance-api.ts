import {arModuleAccess} from './ar-module-access';
import {all,newId,now,type Entity,type Member,type State} from './domain';
import {fixedToolBytesHash,readFixedToolBody} from './fixed-data-tools-common';
import {fixedWorkbookArchiveBytes,readFixedWorkbookSheet} from './fixed-tool-workbook';
import {AppError,bucket,commit,database,json,snapshot} from './store';
import {publishWithNewObjects} from './workspace-object-publication';

const archiveKind='ar_history_maintenance_archive';
const rowsKind='ar_history_maintenance_rows';
const sheetName='应付款';
const xlsxType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const standardHeaders=['PAYMENT STATUS','CUSTOMER CODE','Due Date','Invoice Date','INVOICE NO','DEBIT (USD)','remark','Payment Terms','po/PL#'];
export const arHistoryMaintenanceKinds=['member','customer_project_team','ar_access_grant',archiveKind] as const;
export const arHistoryMaintenanceReads=new Set(['ar-history-maintenance-data','ar-history-maintenance-file']);
export const arHistoryMaintenanceWrite='ar-history-maintenance-upload';

type WorkbookInspection=ReturnType<typeof readFixedWorkbookSheet>;
export type HistoryCell=WorkbookInspection['rows'][number]['cells'][number]&{correctedFrom?:{formula:string;display:string}};
export type HistoryColorGroup={label:string;color:string};
export type HistoryColumn={column:number;letter:string;label:string;hidden:boolean};
export type HistoryRow={row:number;hidden:boolean;cells:HistoryCell[];colors:string[];colorGroup:HistoryColorGroup|null;kind:'detail'|'subtotal'|'total'|'other'|'blank'};
export type HistoryArchive={
 id:string;filename:string;sha256:string;size:number;sheet:string;createdAt:string;createdBy:string;
 rowCount:number;formulaCells:number;missingFormulaCaches:number;errorCells:number;range:string;
};
type Archive=Entity&HistoryArchive&{
 kind:typeof archiveKind;fileKey:string;date1904:boolean;columns:HistoryColumn[];colorGroups:HistoryColorGroup[];
 chunkCount:number;sourceRowCount?:number;
};
type StoredRows=Entity&{kind:typeof rowsKind;archiveId:string;rows:HistoryRow[]};

function scopedAccess(req:Request,s:State,m:Member){
 const access=arModuleAccess(s,m);
 if(!access.admin)throw new AppError('仅有公司范围应收授权的成员可以查看此历史工作簿。',403);
 if(req.headers.get('X-Workspace-Team')?.trim()||new URL(req.url).searchParams.get('teamId')?.trim()){
  throw new AppError('历史工作簿是公司范围资料，请切换到全部业务组后查看。',403);
 }
 return access;
}

function publicArchive({id,filename,sha256,size,sheet,createdAt,createdBy,rowCount,formulaCells,missingFormulaCaches,errorCells,range}:Archive):HistoryArchive{
 return {id,filename,sha256,size,sheet,createdAt,createdBy,rowCount,formulaCells,missingFormulaCaches,errorCells,range};
}

function readArchive(s:State,id:string|null){
 const archives=(all(s,archiveKind) as Archive[]).slice().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
 const archive=id===null?archives[0]:archives.find(row=>row.id===id);
 if(id!==null&&!archive)throw new AppError('历史工作簿批次不存在。',404);
 return {archives,archive};
}

function isContent(cell:HistoryCell){return cell.value!==null||cell.cacheStatus!=='not-formula'||cell.unknownReason==='error';}
function projectRows(book:WorkbookInspection){
 const header=book.rows.find(row=>row.row===1);
 if(!header||!standardHeaders.every((label,index)=>header.cells[index]?.column===index+1&&header.cells[index].display.trim().toUpperCase()===label.toUpperCase())){
  throw new AppError('“应付款”第 1 行的 A–I 列标题不符合历史应收模板，请核对文件。');
 }
 const colorGroups:HistoryColorGroup[]=[];
 const legendColumns=new Set<number>();
 for(let index=standardHeaders.length;index+1<header.cells.length;index+=2){
  const mark=header.cells[index],label=header.cells[index+1];
  if(mark.display||!mark.fillColor||!label.display.trim())continue;
  colorGroups.push({color:mark.fillColor,label:label.display.trim()});
  legendColumns.add(mark.column);legendColumns.add(label.column);
 }
 const sourceRows=book.rows.filter(row=>row.row!==1);
 const contentRows=sourceRows.filter(row=>row.cells.some(isContent));
 if(!contentRows.length)throw new AppError('“应付款”没有可导入的历史行。');
 const activeColumns=new Set(contentRows.flatMap(row=>row.cells.filter(isContent).map(cell=>cell.column)));
 const columns:HistoryColumn[]=header.cells.filter(cell=>cell.column<=standardHeaders.length||activeColumns.has(cell.column)||!legendColumns.has(cell.column)&&isContent(cell)).map(cell=>{
  const letter=cell.address.replace(/\d+$/,'');
  const label=legendColumns.has(cell.column)?`小计（${letter}列）`:cell.display.trim()||letter;
  return {column:cell.column,letter,label,hidden:book.hiddenColumns[cell.column-1]||false};
 });
 const indexes=columns.map(column=>column.column-1);
 const rows:HistoryRow[]=sourceRows.map(row=>{
  const status=row.cells[0],customer=row.cells[1],invoice=row.cells[4],debit=row.cells[5];
  const grandTotal=/总计|總計|grand\s+total/i.test(customer.display);
  const kind=isContent(invoice)?'detail':debit.formula?(grandTotal?'total':'subtotal'):row.cells.some(isContent)?'other':'blank';
  const cells=indexes.map(index=>row.cells[index]);
  const colors=[...new Set(cells.map(cell=>cell.fillColor).filter((color):color is string=>!!color&&color!=='#FFFFFF'))];
  const colorGroup=kind==='detail'?colorGroups.find(group=>group.color===status.fillColor)||null:null;
  return {row:row.row,hidden:row.hidden,cells,kind,colors,colorGroup};
 });
 const cells=rows.flatMap(row=>row.cells);
 return {columns,colorGroups,rows,date1904:book.date1904,range:book.range,rowCount:contentRows.length,sourceRowCount:rows.length,
  formulaCells:cells.filter(cell=>cell.cacheStatus!=='not-formula').length,
  missingFormulaCaches:cells.filter(cell=>cell.cacheStatus==='missing').length,
  errorCells:cells.filter(cell=>cell.unknownReason==='error').length};
}

const chunkId=(archiveId:string,index:number)=>`${archiveId}_rows_${index}`;
function chunkRows(archiveId:string,rows:HistoryRow[]){
 const chunks:StoredRows[]=[];
 for(let start=0;start<rows.length;start+=25){
  const index=chunks.length;
  const chunk:StoredRows={id:chunkId(archiveId,index),kind:rowsKind,archiveId,rows:rows.slice(start,start+25)};
  if(new TextEncoder().encode(JSON.stringify(chunk)).byteLength>1024*1024)throw new AppError('历史应收记录内容超过单次导入上限，请拆分工作簿。',413);
  chunks.push(chunk);
 }
 return chunks;
}

async function storedRows(archive:Archive){
 const ids=Array.from({length:archive.chunkCount},(_,index)=>chunkId(archive.id,index));
 const data=await database().prepare(`SELECT data FROM records WHERE kind=? AND id IN (${ids.map(()=>'?').join(',')})`)
  .bind(rowsKind,...ids).all<{data:string}>();
 const chunks=new Map(data.results.map(item=>{const row=JSON.parse(item.data) as StoredRows;return [row.id,row];}));
 const rows=ids.flatMap(id=>chunks.get(id)?.rows||[]);
 if(chunks.size!==archive.chunkCount||rows.length!==(archive.sourceRowCount??archive.rowCount)||rows.filter(row=>row.kind!=='blank').length!==archive.rowCount){
  throw new AppError('历史应收批次记录不完整，请联系管理员核查。',503);
 }
 return rows;
}

async function original(archive:Archive){
 const item=await bucket().get(archive.fileKey);
 if(!item)throw new AppError('历史原工作簿缺失，请联系管理员核查。',503);
 const bytes=await readFixedToolBody(new Response(item.body),fixedWorkbookArchiveBytes);
 if(bytes.byteLength!==archive.size||await fixedToolBytesHash(bytes)!==archive.sha256)throw new AppError('历史原工作簿完整性核对失败。',409);
 return bytes;
}

// Older archives stored only populated rows. Recover their source positions
// from the hash-checked original without rewriting the saved batch. Keep at
// most one decoded workbook and share its read among concurrent requests.
let legacyProjection:{fileKey:string;sha256:string;result:Promise<ReturnType<typeof projectRows>>}|undefined;
function legacySourceRows(archive:Archive){
 if(legacyProjection?.fileKey===archive.fileKey&&legacyProjection.sha256===archive.sha256)return legacyProjection.result;
 const result=original(archive).then(bytes=>projectRows(readFixedWorkbookSheet(bytes,archive.sheet)));
 legacyProjection={fileKey:archive.fileKey,sha256:archive.sha256,result};
 void result.catch(()=>{if(legacyProjection?.result===result)legacyProjection=undefined;});
 return result;
}

async function sourceRows(archive:Archive){
 const stored=await storedRows(archive);
 if(archive.sourceRowCount!==undefined)return {rows:stored,sourceRange:archive.range};
 const source=await legacySourceRows(archive);
 const savedByRow=new Map(stored.map(row=>[row.row,row]));
 const populatedPositions=new Set(source.rows.filter(row=>row.kind!=='blank').map(row=>row.row));
 if(savedByRow.size!==populatedPositions.size||!stored.every(row=>populatedPositions.has(row.row))){
  throw new AppError('历史应收记录行号与归档工作簿不一致，请联系管理员核查。',409);
 }
 return {rows:source.rows.map(row=>savedByRow.get(row.row)||row),sourceRange:source.range};
}

async function applyTotalCorrection(archive:Archive,rows:HistoryRow[]){
 const found=await database().prepare("SELECT data FROM records WHERE id=? AND kind='ar_history_maintenance_total_correction'").bind(archive.id+'_total_correction').first<{data:string}>();
 if(!found)return rows;
 const edit=JSON.parse(found.data);
 const row=rows.find(item=>item.kind==='total'&&item.row===edit.row);
 const cell=row?.cells.find(field=>field.column===6);
 if(!row||!cell||edit.archiveId!==archive.id||edit.sha256!==archive.sha256||cell.formula!==edit.originalFormula||cell.cachedValue!==edit.originalValue||!cell.formula||!Number.isFinite(edit.value)||!edit.formula||!edit.display){
  throw new AppError('历史总计更正与原表不匹配，请核查该版本。',409);
 }
 const corrected:HistoryCell={...cell,correctedFrom:{formula:cell.formula,display:cell.display},formula:edit.formula,cachedValue:edit.value,display:edit.display};
 return rows.map(item=>item===row?{...row,cells:row.cells.map(field=>field===cell?corrected:field)}:item);
}

export async function arHistoryMaintenanceGet(action:string,req:Request,s:State,m:Member){
 const access=scopedAccess(req,s,m),id=new URL(req.url).searchParams.get('id');
 const {archives,archive}=readArchive(s,id);
 if(action==='ar-history-maintenance-file'){
  if(!id||!archive)throw new AppError('请选择历史工作簿批次。');
  return new Response(await original(archive),{headers:{'Content-Type':xlsxType,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(archive.filename)}`,
   'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'X-Content-SHA256':archive.sha256}});
 }
 const view=archive?await sourceRows(archive):{rows:[],sourceRange:null};
 if(archive)view.rows=await applyTotalCorrection(archive,view.rows);
 return json({canManage:!access.readOnly,archives:archives.map(publicArchive),archive:archive?publicArchive(archive):null,
  columns:archive?.columns||[],...view,sourceRowCount:view.rows.length,date1904:archive?.date1904||false,colorGroups:archive?.colorGroups||[]});
}

export async function arHistoryMaintenancePost(req:Request,s:State,m:Member){
 if(scopedAccess(req,s,m).readOnly)throw new AppError('当前应收授权仅限查看。',403);
 const body=await readFixedToolBody(req,fixedWorkbookArchiveBytes+1024*1024);
 let form:FormData;
 try{form=await new Response(body,{headers:{'Content-Type':req.headers.get('content-type')||''}}).formData();}
 catch{throw new AppError('请使用 XLSX 文件上传表单。');}
 const file=form.get('file');
 if([...form.keys()].length!==1||!(file instanceof File))throw new AppError('请上传一份 XLSX 工作簿。');
 return json(await archiveWorkbook(file,m,s));
}

async function archiveWorkbook(file:File,operator:{id:string;name:string},s:State){
 if(!file.size||file.size>fixedWorkbookArchiveBytes||!/\.xlsx$/i.test(file.name)){
  throw new AppError('请上传一份非空且不超过 20 MiB 的 XLSX 工作簿。');
 }
 const bytes=await file.arrayBuffer(),sha256=await fixedToolBytesHash(bytes),id=`${archiveKind}_${sha256}`;
 const existing=all(s,archiveKind).find(item=>item.id===id) as Archive|undefined;
 if(existing){await Promise.all([original(existing),storedRows(existing)]);return {ok:true,alreadyPresent:true,archive:publicArchive(existing)};}
 const collision=await database().prepare('SELECT kind FROM records WHERE id=?').bind(id).first();
 if(collision)throw new AppError('历史工作簿标识冲突，请刷新后核对批次。',409);
 const {rows,...workbook}=projectRows(readFixedWorkbookSheet(bytes,sheetName));
 const chunks=chunkRows(id,rows),filename=file.name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g,'_').slice(0,200);
 const archive:Archive={id,kind:archiveKind,filename,sha256,size:bytes.byteLength,sheet:sheetName,createdAt:now(),createdBy:operator.name,
  fileKey:newId('ar_history_workbook_object'),chunkCount:chunks.length,...workbook};
 const audit:Entity={id:newId('ar_history_maintenance_audit'),kind:'ar_history_maintenance_audit',action:'导入历史应收工作簿',archiveId:id,
  actorId:operator.id,createdAt:archive.createdAt,sha256,sheet:sheetName,rowCount:archive.rowCount};
 const storage=bucket();
 await publishWithNewObjects({put:async(key,data)=>{await storage.put(key,data);await original(archive);},delete:key=>storage.delete(key)},
  [{key:archive.fileKey,bytes}],()=>commit(s.revision,[archive,...chunks,audit]));
 return {ok:true,alreadyPresent:false,archive:publicArchive(archive)};
}

/** Called only from a local runtime maintenance process with its own audited operator. */
export async function archiveLocalArHistoryWorkbook(file:File,operator:{id:string;name:string}){
 return await archiveWorkbook(file,operator,await snapshot([archiveKind]));
}
