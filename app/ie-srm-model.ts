import {z} from 'zod';
import {ieCostMultiply} from '@/lib/ie-quote-calculation';
import type {IeSourceDetail} from '@/lib/ie-quote-source';
import {rfqSelection,type RfqMaterial} from '@/lib/ie-source-rfq';
import type {
 SrmFile,SrmPublishInput,SrmRecipient,SrmStaffData
} from '@/lib/srm-contract';
import type {DeskEditorProps} from './ie-desk-types';

const text=z.string(),id=text.min(1);
const file=z.object({id,name:id,type:text,size:z.number().int().positive()});
const template=z.object({
 sourceVersion:z.number().int(),draftVersion:z.number().int(),basisKey:id,
 title:text,deadline:text,tax:z.union([z.literal(0),z.literal(13)]),freight:text,leadStart:text,note:text,
 items:z.array(z.object({
  materialId:id,name:text,spec:text,qty:text,unit:id,requirement:text,files:z.array(file)
 })).min(1),
 recipients:z.array(z.object({
  supplierId:id,lines:z.array(z.object({materialId:id,fileIds:z.array(id)})),
  deskFiles:z.array(z.object({id,version:z.number().int().positive(),digest:text.regex(/^[a-f0-9]{64}$/)})).optional()
 }))
});

export type SrmSheet=z.infer<typeof template>;
export type SrmRow=SrmSheet['items'][number];
export type SrmEditor={
 editor:DeskEditorProps;materials:RfqMaterial[];selected:string[];close:(message?:string)=>void;
};
export type SrmStaffView=SrmEditor&{
 data:SrmStaffData;preview:(file:SrmFile)=>void;
 run:(task:(active:()=>boolean)=>Promise<void>)=>void;busy:boolean;fail:(message:string)=>void;
};

function basis(detail:IeSourceDetail){
 return {sourceVersion:detail.source.version,draftVersion:detail.draft?.version??0,basisKey:detail.basisKey};
}

export function loadSheet({editor,materials,selected,data}:SrmStaffView,reset:boolean):SrmSheet{
 const {detail,input}=editor;
 const version=basis(detail);
 if(data.staffDraft.draft!==null&&!reset){
  const result=template.safeParse(data.staffDraft.draft);
  if(!result.success)throw Error('之前保存的询价草稿格式有误，请用本次勾选重新制单。');
  const sheet=result.data;
  if(sheet.sourceVersion!==version.sourceVersion||sheet.draftVersion!==version.draftVersion||sheet.basisKey!==version.basisKey)
   throw Error('询价草稿对应的 BOM 已更新，请核对本次勾选后重新制单。');
  return sheet;
 }
 const items=rfqSelection(materials,selected).map(row=>({
  materialId:row.id,name:row.name,spec:row.spec,qty:row.usage&&input.quantity?String(ieCostMultiply([row.usage,input.quantity],8)):'',
  unit:row.unit,requirement:'',files:[]
 }));
 return {...version,title:'',deadline:'',tax:13,freight:'',leadStart:'',note:'',items,recipients:[]};
}

function withoutItems(sheet:SrmSheet,ids:Set<string>):SrmSheet{
 if(!ids.size)return sheet;
 return {...sheet,
  items:sheet.items.filter(row=>!ids.has(row.materialId)),
  recipients:sheet.recipients.map(target=>({...target,lines:target.lines.filter(line=>!ids.has(line.materialId))}))
 };
}

export function removeSrmItem(sheet:SrmSheet,materialId:string){
 return withoutItems(sheet,new Set([materialId]));
}

export function omitBlankSrmItems(sheet:SrmSheet){
 const blankIds=new Set<string>();
 for(const row of sheet.items){
  if(!row.name.trim()&&!row.spec.trim()&&!row.qty.trim()&&!row.requirement.trim()&&!row.files.length)
   blankIds.add(row.materialId);
 }
 return withoutItems(sheet,blankIds);
}

export class SrmInputError extends Error{
 constructor(message:string,readonly field:'title'|'freight'|'leadStart'|'deadline'|'name'|'qty',readonly materialId?:string){
  super(message);
 }
}

export function checkedItems(input:SrmSheet){
 const sheet=omitBlankSrmItems(input);
 if(!sheet.items.length)throw Error('本次询价至少保留一项物料，请填写物料名称和需求量。');
 if(!sheet.title.trim())throw new SrmInputError('请填写对外询价标题。','title');
 if(!sheet.freight.trim())throw new SrmInputError('请填写运费承担。','freight');
 if(!sheet.leadStart.trim())throw new SrmInputError('请填写交期起算点。','leadStart');
 const deadline=new Date(sheet.deadline+':00+08:00');
 if(!Number.isFinite(deadline.getTime())||deadline.getTime()<=Date.now())throw new SrmInputError('请填写晚于当前时间的报价截止时间（北京时间）。','deadline');
 const items=sheet.items.map(row=>{
  const {materialId,name,spec,qty,unit,requirement}=row;
  const invalid=(field:'name'|'qty',message:string)=>new SrmInputError('第 '+(input.items.indexOf(row)+1)+' 行'+message,field,materialId);
  if(!name.trim())throw invalid('name','缺少对外名称，请补填或删除该行。');
  const amount=Number(qty);
  if(!qty.trim())throw invalid('qty','「'+name+'」缺少需求量，请补填或删除该行。');
  if(!/^\d+(?:\.\d{1,8})?$/.test(qty)||!Number.isFinite(amount)||amount<=0||amount>1e10)
   throw invalid('qty','「'+name+'」的需求量应大于 0 且不超过 100 亿，最多保留 8 位小数。');
  return {materialId,name:name.trim(),spec:spec.trim(),qty:amount,unit,requirement:requirement.trim()};
 });
 return {sheet,items,deadline:deadline.toISOString()};
}

export function publishPayload(input:SrmSheet,suppliers:SrmStaffData['suppliers'],sourceId:string,
 staffDraftVersion:number,token:string):SrmPublishInput{
 const {sheet,items,deadline}=checkedItems(input);
 const {recipients}=sheet;
 if(!recipients.length)throw Error('请先选择要邀请的企业。');
 const rows=new Map(sheet.items.map(row=>[row.materialId,row]));
 const assigned=new Set<string>();
 for(const {supplierId,lines} of recipients){
  const supplier=suppliers.find(row=>row.id===supplierId);
  if(!supplier)throw Error('有企业已不可用，请移除后重新核对。');
  if(!lines.length)throw Error('请为'+supplier.name+'分配物料，或移除这家企业。');
  for(const line of lines){
   const row=rows.get(line.materialId);
   if(!row||line.fileIds.some(id=>!row.files.some(f=>f.id===id)))throw Error('物料或图纸已变化，请重新核对分发范围。');
   assigned.add(line.materialId);
  }
 }
 const outgoing=items.filter(row=>assigned.has(row.materialId));
 // 勾选顺序可能受筛选影响。每家收到的行序与最终预览保持一致。
 const recipientsInOrder=recipients.map(({lines,...recipient})=>{
  const byId=new Map(lines.map(line=>[line.materialId,line]));
  return {...recipient,lines:outgoing.flatMap(item=>byId.get(item.materialId)??[])};
 });
 return {...sheet,sourceId,token,staffDraftVersion,items:outgoing,deadline,recipients:recipientsInOrder};
}

export function distribute(row:SrmRow,targets:SrmRecipient[],supplierId:string,checked:boolean,fileId?:string){
 return targets.map(target=>{
  if(target.supplierId!==supplierId)return target;
  const assigned=target.lines.find(line=>line.materialId===row.materialId);
  if(fileId&&!assigned)return target;
  if(fileId)return {...target,lines:target.lines.map(line=>line!==assigned?line:{
   ...line,fileIds:checked?[...line.fileIds,fileId]:line.fileIds.filter(id=>id!==fileId)
  })};
  const lines=target.lines.filter(line=>line.materialId!==row.materialId);
  if(checked)lines.push({materialId:row.materialId,fileIds:[]});
  return {...target,lines};
 });
}
