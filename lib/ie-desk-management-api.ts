import {z} from 'zod';
import {all,newId,now,recordOfKind,type Entity,type Member,type State} from './domain';
import {businessTeamHeader} from './business-team-scope';
import {canConfigureIeQuotes,ieQuotePolicy} from './ie-quote-access';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';
import {artworkFor,readableSource,visibleCustomers} from './ie-quote-source-api';
import {ieSourceSchema,initialSourceReview,normalizeSourceTrial} from './ie-quote-source-trial';
import {readSourceDraft,sourceDraftContext,stageDraft} from './ie-quote-source-draft';
import {inquiryExcluded,readSourceExtras} from './ie-quote-source-extras';
import {copyRfqEvidence} from './ie-quote-rfq-evidence';
import {editableBom} from './ie-desk-materials';
import {filesFor} from './ie-desk-files-api';
import {deskFieldsSchema,originalSource,profileFor,profileId,profileInfo,projectSource,type Profile} from './ie-desk-profile-record';
import {deskModelKey as key,syncTables,type DeskChangeResult,type DeskCustomer,type DeskFields,type DeskRef,type SyncField} from './ie-desk-management';
import {colorGroup,colorLabels,numberText,suggestColors,type AutoColor} from './ie-desk-colors';
import {colorOrders,type ColorOrder} from './ie-desk-color-order';
import {syncTableInput} from './ie-desk-table-sync';
import {prospectName,resolveProspect} from './ie-desk-customers';
import {AppError,audit,commit,database,json} from './store';
import {sha256Json} from './sha256';

const id=z.string().trim().min(1).max(120);
const version=z.number().int().nonnegative().safe();
const ref=z.object({id,version:version.positive(),draftVersion:version,profileVersion:version}).strict();
const code=z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f]*$/);
const field=z.enum(['materials','labor','outsourcing','fixed','margin']);
const undoId=z.string().regex(/^ie_desk_op_[0-9a-f]{64}$/);
const syncRow=z.string().min(1).max(240);
const undoRecord=z.object({
 scope:z.string(),sourceId:id,
 targets:z.array(z.object({after:ref,prior:z.object({
  revisionId:id,snapshotHash:z.string(),formula:z.string(),version:version.positive()
 }).nullable()})).min(1).max(100)
});
type UndoRecord=z.infer<typeof undoRecord>;
const operation=z.discriminatedUnion('action',[
 z.object({action:z.literal('create'),customerAccountId:id.optional(),prospectName:prospectName.optional(),rfq:deskFieldsSchema.shape.rfq,model:code,
  colors:z.array(code).min(1).max(50),automatic:z.boolean().optional(),quantity:z.number().int().positive().max(1e9),from:ref.optional()}).strict(),
 z.object({action:z.literal('renameColor'),target:ref,color:code}).strict(),
 z.object({action:z.literal('orderColors'),targets:z.array(ref).min(2).max(1000),orderVersion:version}).strict(),
 z.object({action:z.literal('profile'),target:ref,fields:deskFieldsSchema}).strict(),
 z.object({action:z.literal('archive'),target:ref}).strict(),
 z.object({action:z.literal('undelete'),target:ref}).strict(),
 z.object({action:z.literal('restore'),target:ref,version}).strict(),
 z.object({action:z.literal('sync'),from:ref,targets:z.array(ref).min(1).max(50),fields:z.array(field).min(1).max(5)}).strict(),
 z.object({action:z.literal('syncTable'),from:ref,targets:z.array(ref).min(1).max(100),
  table:z.enum(syncTables),rowIds:z.array(syncRow).max(1000)}).strict(),
 z.object({action:z.literal('undoSync'),undoId}).strict(),
 z.object({action:z.literal('import'),package:z.unknown(),previewKey:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict()
]);
const payload=z.object({requestId:z.string().uuid(),change:operation}).strict();
type Operation=z.infer<typeof operation>;
const colorKey=(owner:string,model:string,color:string)=>JSON.stringify([owner,key(model),key(color)]);
const changed=()=>new AppError('报价资料或版本已经变化，请重新读取并核对。',409);
const denied=()=>new AppError('报价不存在或当前无权操作。',403);
const duplicate=()=>new AppError('同一客户的款号和色号已存在或本次输入重复，请核对后再试。',409);

function session(req:Request,s:State,m:Member){
 const customers=visibleCustomers(req,s,m);
 const current=new Map<string,IeQuoteSource>(),colors=new Map<string,string>();
 for(const row of all(s,'ie_quote_source')){
  const source=readableSource(row,customers);
  if(!source)continue;
  current.set(source.id,source);
  colors.set(colorKey(source.customerAccountId,source.model,source.color),source.id);
 }
 const batch:{records:Entity[];undo?:UndoRecord}={records:[]};
 const context=(source:IeQuoteSource)=>sourceDraftContext(s,m,customers.teamId,source);
 const read=async(target:DeskRef,deleted=false)=>{
  let source=current.get(target.id);
  const profile=customers.profiles.get(target.id);
  if(deleted&&profile?.deleted&&canConfigureIeQuotes(m)){
   const raw=readableSource(recordOfKind(s,'ie_quote_source',target.id),customers,true);
   if(raw)source=projectSource(raw,profile,true)??undefined;
  }
  if(!source||!!profile?.deleted!==deleted)throw denied();
  const ctx=await context(source);
  if(target.version!==source.version||target.draftVersion!==(ctx.current?.version??0)||
     target.profileVersion!==(profile?.version??0))throw changed();
  return {source,ctx};
 };
 function reserve(customerId:string,model:string,color:string,except?:string){
  const k=colorKey(customerId,model,color);
  if(colors.has(k)&&colors.get(k)!==except)throw duplicate();
  colors.set(k,except??'');
 }
 function profile(source:IeQuoteSource,fields:DeskFields,deleted=false,generated?:AutoColor|null){
  const prior=profileFor(s,source);
  const autoColor=generated===null?undefined:generated??(fields.color===source.color&&key(fields.model)===key(source.model)?prior?.autoColor:undefined);
  const row:Profile={id:profileId(source.id),kind:'ie_quote_source_profile',version:(prior?.version??0)+1,
   sourceId:source.id,customerAccountId:source.customerAccountId,sourceVersion:source.version,sourceSha256:source.sha256,
   fields,deleted,...(autoColor?{autoColor}:{}),updatedById:m.id,updatedAt:now()};
  const change=deleted?'删除报价配色':prior?.deleted?'恢复报价配色':'保存报价资料';
  const revision={...row,id:newId('ie_profile_revision'),kind:'ie_quote_source_profile_revision'};
  batch.records.push(row,revision,audit(m,row,{version:prior?.version??0},change,'报价工作台',{version:row.version,revisionId:revision.id}));
 }
 async function write(source:IeQuoteSource,input:IeSourceInput,signature:string,donor?:IeQuoteSource){
  const ctx=await context(source),extras=await readSourceExtras(donor&&source.id!==donor.id&&!current.has(source.id)?donor:source);
  const review=normalizeSourceTrial(source,input,inquiryExcluded(extras));
  if(donor&&donor.id!==source.id&&review.input.rfq)
   batch.records.push(...await copyRfqEvidence(donor,source,review.input,m));
  // 此处只接受服务端校验过的版本或其同款副本。回价和取价引用沿用对应版本的凭据。
  await stageDraft(s,m,source,ctx,review,review,signature,undefined,batch);
 }
 return {s,m,batch,customers,current,colors,context,read,reserve,profile,write};
}
type Session=ReturnType<typeof session>;
export {session as ieDeskSession,colorKey as deskColorKey};
type Checked=Awaited<ReturnType<Session['read']>>;
async function reviewed({source,ctx}:Checked){
 return ctx.current?(await readSourceDraft(ctx.current)).input:initialSourceReview(source).input;
}

// 恢复只按当前来源关联的历史版本读回，绝不采用浏览器传来的金额、原件地址或审批结果。
async function history({source,ctx}:Checked,number:number){
 if(number===0)return initialSourceReview(source).input;
 const draft=ctx.current;
 if(!draft||number>draft.version)throw changed();
 if(number===draft.version)return (await readSourceDraft(draft)).input;
 const rows=await database().prepare(`SELECT data FROM records WHERE kind='ie_quote_source_revision'
  AND json_extract(data,'$.draftId')=? AND json_extract(data,'$.version')=? LIMIT 2`)
  .bind(draft.id,number).all<{data:string}>();
 if(rows.results.length!==1)throw changed();
 const revision=JSON.parse(rows.results[0].data);
 if(revision.source?.id!==source.id||revision.source.version!==source.version||revision.source.sha256!==source.sha256||
    revision.source.customerAccountId!==source.customerAccountId||revision.input?.id!==source.id||
    revision.input.version!==source.version||!['ie-source-cost-v1','ie-source-cost-v2'].includes(revision.formula))throw changed();
 return revision.input as IeSourceInput;
}

function freshSource(customer:DeskCustomer,model:string,color:string,quantity:number):IeQuoteSource{
 return {
  id:newId('ie_source'),kind:'ie_quote_source',version:1,customerAccountId:customer.id,
  customerCode:customer.customerCode,customerName:customer.customer,model,color,quantity,basisOnly:false,
  drawingNo:'',drawingVersion:'',filename:'工作台新建',sourceFilename:'',sheet:color,sheetIndex:1,sha256:'',
  precision:6,lossPercent:10,materials:[],plating:{mode:'pending',first:null,yieldPercent:null,rework:null,extra:null,scrap:null},
  labor:null,outsourcing:null,fixed:null,rack:null,fx:null,marginPercent:null,
  original:{material:null,plating:null,loss:null,cost:null,cny:null,usd:null}
 };
}
function copyExtras(c:Session,from:IeQuoteSource,to:IeQuoteSource,keepArt:boolean){
 if(keepArt)for(const file of filesFor(c.s,from)){
  const copy={...file,id:newId('desk_file'),sourceId:to.id,sourceVersion:to.version,sourceSha:to.sha256};
  c.batch.records.push(copy,audit(c.m,copy,null,'复制报价附件关联','报价工作台',{version:copy.version,originId:file.id}));
 }
 const binding={sourceId:to.id,sourceVersion:to.version,sourceSha256:to.sha256,sheetIndex:to.sheetIndex};
 const process=recordOfKind(c.s,'ie_quote_source_processes','ie_processes_'+from.id);
 if(process&&process.sourceId===from.id&&process.customerAccountId===to.customerAccountId&&
    process.sourceVersion===from.version&&process.sourceSha256===from.sha256&&process.sheetIndex===from.sheetIndex)
  c.batch.records.push({...process,id:'ie_processes_'+to.id,...binding});
 const art=recordOfKind(c.s,'ie_quote_source_artwork','ie_art_'+from.id);
 if(keepArt&&art&&artworkFor(c.s,from)?.artworkBox)c.batch.records.push({
  ...art,id:'ie_art_'+to.id,...binding,originalSourceId:art.originalSourceId??from.id
 });
}
// 手工新建和旧表导入都从可编辑的第一版资料和核价草稿开始。
export async function stageNewQuote(c:Session,source:IeQuoteSource,fields:DeskFields,signature:string,legacy=false,automatic?:AutoColor){
 c.batch.records.push(source,audit(c.m,source,null,legacy?'导入旧表报价':'新建报价','报价工作台',
  legacy?{version:1,sheetIndex:source.sheetIndex}:{version:1}));
 c.profile(source,fields,false,automatic);
 await c.write(source,initialSourceReview(source).input,signature);
}
// 原始色号不随删除补位重写。新增时为已归档及仍在用的原号留位，避免撤销删除时冲突。
function prepareColors(c:Session,op:Extract<Operation,{action:'create'}>,customerAccountId:string,from?:IeQuoteSource){
 const group=colorGroup({customerAccountId,model:op.model});
 const peers=[...c.current.values()].filter(row=>colorGroup(row)===group);
 const profiles=c.customers.profiles,labels=colorLabels(peers,profiles);
 const taken=new Set([...labels.values()].map(key));
 if(op.colors.some(color=>taken.has(key(color))))throw duplicate();
 if(!op.automatic)return {colors:op.colors};
 if(from&&colorGroup(from)!==group)throw changed();
 const visible=peers.map(row=>({...row,colorLabel:labels.get(row.id)}));
 const expected=from?suggestColors({...from,colorLabel:labels.get(from.id)},visible,op.colors.length):['C1'];
 if(expected.length!==op.colors.length||op.colors.some((color,i)=>color!==expected[i]||!/^C\d{1,16}$/.test(color)))throw changed();
 const digits=expected[0].slice(1);
 const sourceWidth=from&&profiles.get(from.id)?.autoColor?.width;
 const width=sourceWidth??(digits.startsWith('0')?digits.length:1);
 const occupied=new Set(visible.map(row=>key(row.colorLabel??row.color)));
 let first=Number(digits);
 while(first>1&&occupied.has(numberText(first-1,width)))first--;
 const automatic={first,width};
 const used=new Set(peers.map(row=>key(row.color)));
 for(const p of profiles.values()){
  if(p.deleted&&p.customerAccountId===customerAccountId&&key(p.fields.model)===key(op.model))used.add(key(p.fields.color));
 }
 const colors=expected.map(label=>{
  let n=Number(label.slice(1));
  while(used.has(numberText(n,width)))n++;
  const code=numberText(n,width);
  used.add(code);
  return code;
 });
 return {automatic,colors};
}

async function create(c:Session,op:Extract<Operation,{action:'create'}>,signature:string){
 if(!!op.customerAccountId===!!op.prospectName||op.prospectName&&op.from)
  throw new AppError('请选择一位客户或填写新的临时客户，复制配色时须使用原客户。');
 const customer=op.prospectName?resolveProspect(c.s,c.m,c.customers.teamId,c.customers.byId,op.prospectName,c.batch.records)
  :c.customers.byId.get(op.customerAccountId!);
 if(!customer)throw new AppError('客户不可选。请核对客户授权、工作组、客户状态及编号是否缺失或重复。',403);
 const base=op.from?await c.read(op.from):undefined;
 if(base&&base.source.customerAccountId!==customer.id)throw denied();
 const from=base?.source,template=base?await reviewed(base):undefined;
 const prior=from&&profileInfo(c.s,from,artworkFor(c.s,from)),same=!!from&&key(from.model)===key(op.model);
 const ids:string[]=[];
 const {colors,automatic}=prepareColors(c,op,customer.id,from);
 for(const color of colors)c.reserve(customer.id,op.model,color);
 for(const color of colors){
  const fresh=freshSource(customer,op.model,color,op.quantity);
  if(from)Object.assign(fresh,{
   filename:'工作台复制',drawingNo:same?from.drawingNo:'',drawingVersion:same?from.drawingVersion:'',
   materials:from.materials,precision:from.precision,lossPercent:from.lossPercent,plating:from.plating,
   labor:from.labor,outsourcing:from.outsourcing,fixed:from.fixed,rack:from.rack,rackIncluded:from.rackIncluded,
   fx:from.fx,marginPercent:from.marginPercent,tooling:from.tooling
  });
  fresh.sha256=await sha256Json(fresh);
  const source=ieSourceSchema.parse(fresh);
  const fields:DeskFields={model:op.model,color,drawingNo:source.drawingNo,drawingVersion:source.drawingVersion,
   rfq:op.rfq,title:same&&prior?prior.title:'',maker:same&&prior?prior.maker:'',design:same&&prior?prior.design:'',
   description:same&&prior?prior.description:''};
  if(from&&template){
   c.batch.records.push(source,audit(c.m,source,null,'复制报价配色','报价工作台',
    {version:1,sourceId:from.id,draftVersion:base?.ctx.current?.version}));
   c.profile(source,fields,false,automatic);
   copyExtras(c,from,source,same);
   const input={...template,id:source.id,version:source.version,quantity:source.quantity,priceOverride:null};
   if(!same){delete input.rfq;delete input.business;}
   else if(input.business)input.business={...input.business,customerModel:'',reference:''};
   await c.write(source,input,signature,from);
  }else await stageNewQuote(c,source,fields,signature,false,automatic);
  ids.push(source.id);
 }
 return {ids};
}

async function sync(c:Session,op:Extract<Operation,{action:'sync'}>,signature:string){
 const origin=await c.read(op.from),from=origin.source,input=await reviewed(origin);
 const selected=new Set<SyncField>(op.fields);
 if(selected.size!==op.fields.length)throw new AppError('同步项目不能重复。');
 const extras=await readSourceExtras(from),ids=new Set<string>();
 for(const target of op.targets){
  const dest=await c.read(target),to=dest.source;
  if(ids.has(to.id)||to.id===from.id||from.customerAccountId!==to.customerAccountId||
    key(to.model)!==key(from.model))throw new AppError('只能同步至同一客户、同一款号的其他配色。',409);
  ids.add(to.id);
  const previous=await reviewed(dest);
  const next:IeSourceInput={...previous,fees:{...previous.fees}};
  if(selected.has('materials')){
   const shared=editableBom(from,input,extras.bom);
   const local=new Map(previous.bom?.rows.map(row=>[row.id,row]));
   next.bom={...shared,rows:shared.rows.map(row=>{
    const own=local.get(row.id),{tool:_,...common}=row;
    return own&&own.name===row.name&&own.materialCode===row.materialCode&&own.specification===row.specification
     &&own.tool!==undefined?{...common,tool:own.tool}:common;
   })};
   next.materialEdits=input.materialEdits;next.units=input.units;next.rfq=input.rfq;
   next.fees.lossPercent=input.fees.lossPercent;
  }
  const fromProcesses=input.processes??extras.processes;
  const processes={...previous.processes};
  for(const k of ['labor','outsourcing','fixed'] as const){
   if(!selected.has(k))continue;
   next.fees[k]=input.fees[k];
   if(fromProcesses?.[k])processes[k]=fromProcesses[k];else delete processes[k];
   if(k==='fixed'){next.includeRack=input.includeRack;next.fees.rack=input.fees.rack;}
  }
  if(selected.has('labor')||selected.has('outsourcing')||selected.has('fixed'))next.processes=processes;
  if(selected.has('margin')){
   next.pricingBasis=input.pricingBasis;next.marginPercent=input.marginPercent;next.markupPercent=input.markupPercent;
  }
  await c.write(to,next,signature,selected.has('materials')?from:undefined);
 }
 return {ids:[...ids]};
}

function syncScope(c:Session){
 return sha256Json([c.m.id,c.m.userId,c.customers.teamId,ieQuotePolicy(c.s)?.version]);
}

async function syncTable(c:Session,op:Extract<Operation,{action:'syncTable'}>,signature:string){
 const origin=await c.read(op.from),from=origin.source;
 const peers=[...c.current.values()].filter(row=>row.id!==from.id&&
  row.customerAccountId===from.customerAccountId&&key(row.model)===key(from.model));
 const targets=new Map(op.targets.map(row=>[row.id,row]));
 if(peers.length!==targets.size||targets.size!==op.targets.length||peers.some(row=>!targets.has(row.id)))
  throw new AppError('同款配色列表已变化，请刷新后重新复制。',409);
 if(new Set(op.rowIds).size!==op.rowIds.length)throw new AppError('勾选行重复，请重新选择。');
 const input=await reviewed(origin),extras=await readSourceExtras(from);
 const undo:UndoRecord={scope:await syncScope(c),sourceId:from.id,targets:[]};
 for(const ref of op.targets){
  const dest=await c.read(ref),{source,ctx}=dest;
  const before=ctx.current?await readSourceDraft(ctx.current):initialSourceReview(source);
  const local=await readSourceExtras(source);
  const next=syncTableInput(op.table,op.rowIds,from,input,extras,source,before.input,local);
  const review=normalizeSourceTrial(source,next,inquiryExcluded(local));
  if(await sha256Json(before.input)===await sha256Json(review.input))continue;
  const draft=await stageDraft(c.s,c.m,source,ctx,review,before,signature,undefined,c.batch);
  const prior=ctx.current;
  undo.targets.push({after:{...ref,draftVersion:draft.version},prior:prior?{
   revisionId:prior.revisionId,version:prior.version,snapshotHash:prior.snapshotHash,formula:prior.formula
  }:null});
 }
 if(undo.targets.length)c.batch.undo=undo;
 return {ids:op.targets.map(t=>t.id),changed:undo.targets.length};
}

// 撤销只接受本人的操作编号。按当时的版本和快照摘要恢复，任何一色后来改过都不提交整批。
async function undoSync(c:Session,operationId:string,signature:string){
 const row=await database().prepare("SELECT data FROM records WHERE id=? AND kind='ie_desk_operation'")
  .bind(operationId).first<{data:string}>();
 const saved=row&&JSON.parse(row.data);
 if(!saved||saved.action!=='syncTable'||saved.createdById!==c.m.id)throw denied();
 const parsed=undoRecord.safeParse(saved.undo);
 if(!parsed.success||parsed.data.scope!==await syncScope(c)||!c.current.has(parsed.data.sourceId))throw denied();
 const ids:string[]=[];
 for(const {after,prior} of parsed.data.targets){
  const {source,ctx}=await c.read(after),draft=ctx.current;
  if(!draft||draft.requestHash!==saved.signature||draft.version!==(prior?.version??0)+1)throw changed();
  await readSourceDraft(draft);
  const restored=prior?await readSourceDraft({...draft,...prior}):initialSourceReview(source);
  await c.write(source,restored.input,signature);
  ids.push(source.id);
 }
 return {ids,changed:ids.length};
}

const packageFormat='doon-desk-handoff-v1';
const bundle=z.object({format:z.literal(packageFormat),scope:z.enum(['one','all']),
 items:z.array(z.object({
  source:z.unknown(),input:z.unknown(),fields:deskFieldsSchema,version,sha256:z.string().regex(/^[a-f0-9]{64}$/)
 }).strict()).min(1).max(500)
}).strict();
export async function exportIeDesk(req:Request,s:State,m:Member){
 const c=session(req,s,m),params=new URL(req.url).searchParams,id=params.get('id'),multiple=params.get('all')==='1';
 if(multiple&&!canConfigureIeQuotes(m))throw denied();
 if(multiple&&id||!multiple&&(!id||params.getAll('id').length!==1))throw new AppError('请选择单个配色或导出授权范围。');
 const sources=multiple?[...c.current.values()]:[c.current.get(id!)];
 if(!sources.length||sources.length>500)throw new AppError('请按工作组导出 1 至 500 个款色。');
 const items=[];
 for(const source of sources){
  if(!source)throw denied();
  const ctx=await c.context(source),input=await reviewed({source,ctx});
  const {version:_,...fields}=profileInfo(s,source,artworkFor(s,source));
  const value={source:originalSource(source),input,fields,version:ctx.current?.version??0};
  items.push({...value,sha256:await sha256Json(value)});
 }
 const body=JSON.stringify({format:packageFormat,scope:multiple?'all':'one',items});
 return new Response(body,{headers:{
  'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="doon-quote-'+(multiple?'backup':'handoff')+'.json"',
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':businessTeamHeader
 }});
}

// 导入只恢复有授权、能在本中台复核的提交。包内的文件位置、价格及客户信息均不能替换主档。
async function importBundle(c:Session,op:Extract<Operation,{action:'import'}>,signature:string){
 if(!canConfigureIeQuotes(c.m))throw denied();
 const parsed=bundle.safeParse(op.package);
 if(!parsed.success)throw new AppError('请上传报价工作台导出的交接包或报价备份。');
 const {items,scope}=parsed.data;
 if(scope==='one'&&items.length!==1)throw new AppError('交接包只能包含一个款色。');
 const targets=new Map<string,{source:IeQuoteSource;input:IeSourceInput}>();
 const stamps=[];
 for(const item of items){
  const {sha256,...content}=item;
  if(await sha256Json(content)!==sha256)throw new AppError('文件内容不完整或已被修改，请重新导出。');
  const raw=ieSourceSchema.safeParse(item.source),source=raw.success&&c.current.get(raw.data.id);
  if(!source||raw.data?.customerAccountId!==source.customerAccountId)throw denied();
  if(targets.has(source.id)||await sha256Json(originalSource(source))!==await sha256Json(raw.data))
   throw new AppError('报价来源重复或原件不一致，本批未写入。',409);
  const ctx=await c.context(source),input=await history({source,ctx},item.version);
  if(await sha256Json(item.input)!==await sha256Json(input))throw new AppError('交接包与原保存版本不一致。',409);
  stamps.push([source.id,ctx.basisKey,ctx.current?.version??0,ctx.current?.snapshotHash,sha256]);
  targets.set(source.id,{source,input});
 }
 const previewKey=await sha256Json(['ie-desk-import-v1',stamps]);
 const changes=[];
 for(const item of targets.values()){
  const {source,input}=item,current=await reviewed({source,ctx:await c.context(source)});
  if(await sha256Json(input)!==await sha256Json(current))changes.push(item);
 }
 const result={ids:[...targets.keys()],added:changes.length,existing:targets.size-changes.length};
 if(!op.previewKey)return {...result,previewKey};
 if(op.previewKey!==previewKey)throw changed();
 for(const {source,input} of changes)await c.write(source,input,signature);
 return result;
}

async function orderColors(c:Session,op:Extract<Operation,{action:'orderColors'}>){
 const ids=op.targets.map(target=>target.id),active=new Set(ids);
 const first=c.current.get(ids[0]);
 if(!first)throw denied();
 const group=colorGroup(first);
 const peers=[...c.current.values()].filter(row=>colorGroup(row)===group);
 if(active.size!==ids.length||peers.length!==ids.length||peers.some(row=>!active.has(row.id)))throw changed();
 const prior=colorOrders(c.s).get(group);
 if((prior?.version??0)!==op.orderVersion)throw changed();
 for(const target of op.targets)await c.read(target);
 // 已归档色保留原有位置。排序单独记版本，不改变各配色的审批依据与草稿版本。
 const slots=prior?.ids??[];
 let index=0;
 const ordered=slots.map(id=>active.has(id)?ids[index++]:id).concat(ids.slice(index));
 const row:ColorOrder={id:prior?.id??newId('ie_color_order'),kind:'ie_desk_color_order',ids:ordered,
  customerAccountId:first.customerAccountId,model:first.model,version:op.orderVersion+1,updatedAt:now(),updatedById:c.m.id};
 c.batch.records.push(row,audit(c.m,row,{version:op.orderVersion},'调整配色顺序','报价工作台',{version:row.version,count:ids.length}));
 return {ids};
}

async function run(c:Session,op:Operation,signature:string):Promise<DeskChangeResult>{
 if(op.action==='orderColors')return orderColors(c,op);
 if(op.action==='create')return create(c,op,signature);
 if(op.action==='sync')return sync(c,op,signature);
 if(op.action==='syncTable')return syncTable(c,op,signature);
 if(op.action==='undoSync')return undoSync(c,op.undoId,signature);
 if(op.action==='import')return importBundle(c,op,signature);
 if((op.action==='archive'||op.action==='undelete')&&!canConfigureIeQuotes(c.m))throw denied();
 const target=await c.read(op.target,op.action==='undelete'),{source}=target;
 if(op.action==='restore'){
  if(!canConfigureIeQuotes(c.m))throw denied();
  const input=await history(target,op.version);
  await c.write(source,input,signature);
 }else{
  const {version:_,...prior}=profileInfo(c.s,source,artworkFor(c.s,source));
  const fields=op.action==='profile'?op.fields:op.action==='renameColor'?{...prior,color:op.color}:prior;
  if(op.action==='profile'&&source.color&&!fields.color)throw new AppError('请输入色号。');
  const changedId=source.model!==fields.model||source.color!==fields.color;
  if(op.action==='undelete'||changedId)c.reserve(source.customerAccountId,fields.model,fields.color,source.id);
  if((changedId||source.drawingNo!==fields.drawingNo||source.drawingVersion!==fields.drawingVersion)&&
    all(c.s,'ie_production_bom').some(row=>row.sourceId===source.id&&row.sourceVersion===source.version))
   throw new AppError('该款色已有生产 BOM。变更款色或图版请复制为新款，原投产版本将保留。',409);
  c.profile(source,fields,op.action==='archive',op.action==='renameColor'?null:undefined);
 }
 return {ids:[source.id]};
}

export async function manageIeDesk(req:Request,s:State,m:Member){
 const body=payload.safeParse(await req.json().catch(()=>null));
 if(!body.success)throw new AppError('请核对客户、款号、色号、数量及当前版本。临时客户名称限 1 至 120 个字符。');
 const {requestId,change}=body.data;
 const c=session(req,s,m);
 const id='ie_desk_op_'+await sha256Json([m.id,requestId]);
 const signature=await sha256Json([m.id,m.userId,c.customers.teamId,ieQuotePolicy(s)?.version,change]);
 const prior=await database().prepare('SELECT kind,data FROM records WHERE id=?').bind(id).first<{kind:string;data:string}>();
 if(prior){
  if(prior.kind!=='ie_desk_operation')throw changed();
  const saved=JSON.parse(prior.data);
  if(saved.signature!==signature)throw changed();
  for(const sourceId of saved.result.ids)if(!c.current.has(sourceId)&&!(change.action==='archive'&&canConfigureIeQuotes(m)&&
   readableSource(recordOfKind(s,'ie_quote_source',sourceId),c.customers,true)))throw denied();
  return json(saved.result);
 }
 const result=await run(c,change,signature);
 if(result.previewKey||!c.batch.records.length)return json(result);
 if(c.batch.undo)result.undoId=id;
 c.batch.records.push({id,kind:'ie_desk_operation',action:change.action,signature,result,createdAt:now(),createdById:m.id,
  ...(c.batch.undo?{undo:c.batch.undo,table:change.action==='syncTable'?change.table:undefined}:{})});
 await commit(s.revision,c.batch.records);
 return json(result);
}
