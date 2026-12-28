import {z} from 'zod';
import {today} from './business-date';
import {businessTeamHeader} from './business-team-scope';
import {newId,now,type Entity,type Member,type State} from './domain';
import {iePolicyMember,ieQuotePolicy,isIeEngineeringMember,canConfigureIeQuotes,canFinalApproveIeSales} from './ie-quote-access';
import {profileFor} from './ie-desk-profile-record';
import {readableSource,requireSource,visibleCustomers} from './ie-quote-source-api';
import {legacyWorkbookFor} from './ie-legacy-files';
import {readProcessBook,readSourceExtras} from './ie-quote-source-extras';
import {readSourceDraft,sourceDraftContext} from './ie-quote-source-draft';
import {ieSourceTargetCny} from './ie-quote-source-costs';
import {ieSourceProcessesSchema,platingApprovalIssues} from './ie-source-process';
import {laborTemplateCommand} from './ie-labor-template';
import {laborTemplates} from './ie-labor-template-api';
import {plateDefaultsSchema} from './ie-plating-plan';
import {actualPlatingSchema,entryKey,mergedEntries,processDataSchema,processEntrySchema,
 type ProcessData,type ProcessHistory,type ProcessSettings} from './ie-process-settings';
import {sha256Json} from './sha256';
import {AppError,audit,commit,database,json} from './store';

const base=z.object({id:z.string().trim().min(1).max(120),basisKey:z.string().regex(/^[a-f0-9]{64}$/),
 version:z.number().int().nonnegative().safe(),draftVersion:z.number().int().nonnegative().safe()}).strict();
const commands=z.discriminatedUnion('action',[
 base.extend({action:z.literal('catalog'),entries:z.array(processEntrySchema).min(1).max(1000)}),
 base.extend({action:z.literal('defaults'),defaults:plateDefaultsSchema}),
 base.extend({action:z.literal('actual'),actual:actualPlatingSchema}),
 base.extend({action:z.literal('review')}),
 base.extend({action:z.literal('approve'),confirmLow:z.boolean().optional()})
]);
type Signature={id:string;name:string;at:string};
export type PlateFile=Entity&{kind:'ie_plate_review';customerAccountId:string;sourceDigest:string;snapshotHash?:string;
 review?:Signature;approval?:Signature;actual?:ProcessSettings['actual']};
type RateRecord=Entity&{kind:'ie_process_settings';customerAccountId:string;version:number;data:ProcessData;requestHash:string};

function response(value:unknown){
 const result=json(value);
 result.headers.set('Vary',businessTeamHeader);
 result.headers.set('Cache-Control','no-store');
 return result;
}
async function load<T extends Entity>(id:string,kind:string){
 const result=await database().prepare('SELECT data FROM records WHERE id=? AND kind=?').bind(id,kind).first<{data:string}>();
 if(!result)return;
 const record=JSON.parse(result.data) as T;
 if(record.id!==id||record.kind!==kind)throw new AppError('工序设置记录异常，请刷新。',409);
 return record;
}
export async function plateSignatures(s:State,source:Parameters<typeof profileFor>[1],sourceDigest:string,
 current:{snapshotHash:string}|undefined,plate:PlateFile){
 const snapshotHash=current&&await sha256Json([current.snapshotHash,sourceDigest,profileFor(s,source)?.version??0,ieQuotePolicy(s)?.version]);
 const valid=snapshotHash&&snapshotHash===plate.snapshotHash&&source.customerAccountId===plate.customerAccountId&&
  plate.sourceDigest===sourceDigest&&plate.id==='ie_plate_review_'+sourceDigest;
 const review=valid&&plate.review?.id===iePolicyMember(s,'reviewer')?.id?plate.review:undefined;
 const approval=review&&plate.approval?.id===iePolicyMember(s,'finalApprover')?.id?plate.approval:undefined;
 return {snapshotHash,review,approval};
}
async function processSource(req:Request,s:State,m:Member,id:string|null){
 const customers=visibleCustomers(req,s,m),source=await requireSource(customers,id);
 return {customers,source,canEdit:isIeEngineeringMember(s,m)||canConfigureIeQuotes(m)};
}
async function context(req:Request,s:State,m:Member,id:string|null){
 const {customers,source,canEdit}=await processSource(req,s,m,id);
 const {current,basisKey,sourceDigest}=await sourceDraftContext(s,m,customers.teamId,source);
 const customerAccountId=source.customerAccountId;
 const settingsId='ie_process_settings_'+await sha256Json(customerAccountId);
 const fileId='ie_plate_review_'+sourceDigest;
 const [record,file]=await Promise.all([load<RateRecord>(settingsId,'ie_process_settings'),load<PlateFile>(fileId,'ie_plate_review')]);
 if(record&&(record.customerAccountId!==customerAccountId||!processDataSchema.safeParse(record.data).success)||
    file&&(file.customerAccountId!==customerAccountId||file.sourceDigest!==sourceDigest))
  throw new AppError('工序设置或电镀复核记录不匹配，请核对来源。',409);
 const settings:RateRecord=record??{id:settingsId,kind:'ie_process_settings',version:0,customerAccountId,data:{entries:[]},requestHash:''};
 const plate:PlateFile=file??{id:fileId,kind:'ie_plate_review',customerAccountId,sourceDigest};
 const draftVersion=current?.version??0;
 const {snapshotHash,review,approval}=await plateSignatures(s,source,sourceDigest,current,plate);
 const canReview=m.id===iePolicyMember(s,'reviewer')?.id&&m.id!==current?.updatedById;
 const canApprove=canFinalApproveIeSales(s,m)&&m.id!==current?.updatedById;
 const publicSignature=(sign?:Signature)=>sign?{name:sign.name,at:sign.at}:undefined;
 const data:ProcessSettings={...settings.data,version:settings.version,draftVersion,canEdit,canReview,canApprove,
  signatures:{review:publicSignature(review),approval:publicSignature(approval)},actual:plate.actual};
 return {source,current,basisKey,settings,plate,data,snapshotHash,customers};
}

type Context=Awaited<ReturnType<typeof context>>;
// 目录和历史工艺都须先核实来源绑定，不共享其他客户的工序及价格。
async function originals({source,customers}:Context,withRows:boolean){
 const result=await database().prepare(`
  SELECT s.data AS source,json_extract(p.data,'$.catalogHash') AS catalogHash,
   ${withRows?"json_extract(p.data,'$.processes')":"NULL"} AS processes
  FROM records p JOIN records s ON s.id=json_extract(p.data,'$.sourceId') AND s.kind='ie_quote_source'
  WHERE p.kind='ie_quote_source_processes' AND json_extract(p.data,'$.customerAccountId')=?
   AND p.id='ie_processes_'||s.id AND json_extract(p.data,'$.sourceVersion')=json_extract(s.data,'$.version')
   AND json_extract(p.data,'$.sourceSha256')=json_extract(s.data,'$.sha256')
   AND json_extract(p.data,'$.sheetIndex')=json_extract(s.data,'$.sheetIndex')
   ${withRows?'':"AND json_extract(p.data,'$.catalogHash') IS NOT NULL"} LIMIT 301
 `).bind(source.customerAccountId).all<{source:string;catalogHash:string|null;processes:string|null}>();
 if(!withRows&&result.results.length>300)return [];
 return result.results.flatMap(r=>{
  const current=readableSource(JSON.parse(r.source),customers);
  return current?.customerAccountId===source.customerAccountId?[{...r,source:current}]:[];
 });
}
async function presented(ctx:Context,s:State){
 // 旧表导入保留原文件名，但和手工新建一样不自带工艺目录。仅对已核验原件关联的报价继承清单。
 if(!ctx.source.sourceFilename||legacyWorkbookFor(s,ctx.source)){
  const candidates=await originals(ctx,false);
  if(candidates.length&&new Set(candidates.map(c=>c.catalogHash)).size===1)
   ctx.data.inheritedCatalog=(await readSourceExtras(candidates[0].source)).processCatalog;
  if(!candidates.length)ctx.data.inheritedCatalog=await readProcessBook();
 }
 return response(ctx.data);
}

// 只在打开历史参考时读取已授权客户的工序明细，不把报价正文返回给目录。
async function history(ctx:Context){
 const result=await database().prepare(`
  SELECT json_extract(r.data,'$.source.model') AS model,json_extract(r.data,'$.source.color') AS color,
    json_extract(r.data,'$.updatedAt') AS updated,json_extract(r.data,'$.input.processes') AS processes,s.data AS source
  FROM records r JOIN records s ON s.id=json_extract(r.data,'$.source.id') AND s.kind='ie_quote_source'
  WHERE r.kind='ie_quote_source_revision' AND json_extract(r.data,'$.source.customerAccountId')=?
   AND json_extract(r.data,'$.source.version')=json_extract(s.data,'$.version')
   AND json_extract(r.data,'$.source.sha256')=json_extract(s.data,'$.sha256')
   AND json_type(r.data,'$.input.processes')='object' ORDER BY updated DESC LIMIT 300
 `).bind(ctx.source.customerAccountId).all<{model:string;color:string;updated:string;processes:string;source:string}>();
 const revisions=result.results.filter(r=>readableSource(JSON.parse(r.source),ctx.customers)?.customerAccountId===ctx.source.customerAccountId);
 const imported=(await originals(ctx,true)).map(({source,processes})=>({
  model:source.model,color:source.color,updated:source.sourceUpdatedDate||'原表',processes
 }));
 const rows:ProcessHistory=[],seen=new Set<string>();
 for(const record of [...revisions,...imported]){
  if(!record.processes)continue;
  const checked=ieSourceProcessesSchema.safeParse(JSON.parse(record.processes));
  if(!checked.success)continue;
  for(const kind of ['labor','outsourcing','fixed','plating'] as const){
   for(const {id,...values} of checked.data[kind]?.rows??[]){
    if(!values.name||values.price===null)continue;
    const key=JSON.stringify([kind,record.model,record.color,values]);
    if(seen.has(key))continue;
    seen.add(key);
    rows.push({kind,model:record.model,color:record.color,date:record.updated.slice(0,10),row:{id,...values}});
    if(rows.length>=4000)return rows;
   }
  }
 }
 return rows;
}

export async function ieProcessSettings(req:Request,s:State,m:Member){
 const params=new URL(req.url).searchParams;
 if(params.get('laborTemplates')==='1'){
  const {source,customers,canEdit}=await processSource(req,s,m,params.get('id'));
  return response(await laborTemplates(s,m,{customerAccountId:source.customerAccountId,visible:customers.byId,canEdit}));
 }
 const ctx=await context(req,s,m,params.get('id'));
 return params.get('history')==='1'?response(await history(ctx)):presented(ctx,s);
}

export async function saveIeProcessSettings(req:Request,s:State,m:Member){
 const body=await req.json().catch(()=>null);
 if(body&&typeof body==='object'&&'action' in body&&body.action==='laborTemplate'){
  const parsed=laborTemplateCommand.safeParse(body);
  if(!parsed.success)throw new AppError('请填写模板名和完整的人工工序、基准人工、难度系数及次数，核对模板版本。');
  const cmd=parsed.data;
  const {source,customers,canEdit}=await processSource(req,s,m,cmd.id);
  const {basisKey}=await sourceDraftContext(s,m,customers.teamId,source);
  if(cmd.basisKey!==basisKey)throw new AppError('报价来源或权限已变化，请重新读取。',409);
  return response(await laborTemplates(s,m,{customerAccountId:source.customerAccountId,visible:customers.byId,canEdit},cmd));
 }
 const parsed=commands.safeParse(body);
 if(!parsed.success)throw new AppError('请核对工序项目、单位、费率、数量和版本。');
 const cmd=parsed.data;
 const ctx=await context(req,s,m,cmd.id);
 const {source,settings,plate,basisKey,current,data,snapshotHash}=ctx;
 if(basisKey!==cmd.basisKey||cmd.draftVersion!==data.draftVersion)throw new AppError('报价版本或权限已变化，请刷新后再核对。',409);
 if(!(cmd.action==='review'?data.canReview:cmd.action==='approve'?data.canApprove:data.canEdit))
  throw new AppError('当前账号无权执行该操作，填报人与复核审批人须分开。',403);
 const requestHash=await sha256Json([m.id,cmd]);
 if(settings.requestHash===requestHash)return response(data);
 if(settings.version!==cmd.version)throw new AppError('工序设置已更新，请重新读取。',409);
 const at=now(),signature={id:m.id,name:m.name,at};
 const next:RateRecord={...settings,version:settings.version+1,requestHash};
 const records:Entity[]=[next];
 if(cmd.action==='catalog'){
  if(new Set(cmd.entries.map(entryKey)).size!==cmd.entries.length)throw new AppError('清单中存在重复条目，请先合并。');
  const entries=mergedEntries(settings.data.entries,cmd.entries);
  if(entries.length>4000)throw new AppError('工序清单超过 4000 项。');
  next.data={...next.data,entries};
 }else if(cmd.action==='defaults'){
  next.data={...next.data,defaults:cmd.defaults};
 }else{
  if(!current)throw new AppError('请先保存本配色的核价草稿。');
  const {input,trial}=await readSourceDraft(current),cost=trial.amounts.plating;
  if(cost===null||input.processes?.plating?.excluded)throw new AppError('请先核定本色电镀成本。');
  const file={...plate};
  if(cmd.action==='actual'){
   file.actual={...cmd.actual,ref:file.actual?.ref??cost,day:today()};
  }else{
   const issues=platingApprovalIssues(input,true);
   if(issues.length)throw new AppError(issues[0]);
   const plan=input.plating.plan!;
   if(plan.validUntil&&plan.validUntil<today())throw new AppError('单独报价已过有效期。');
   if(!source.model||!source.color)throw new AppError('请补全款号与配色。');
   if(data.signatures.approval)throw new AppError('本版本电镀报价已经批准。',409);
   if(cmd.action==='review'){
    if(data.signatures.review)throw new AppError('本版本电镀报价已经复核。',409);
    file.snapshotHash=snapshotHash;
    file.review=signature;
    delete file.approval;
   }else{
    if(!data.signatures.review||file.review?.id===m.id)throw new AppError('须先由指定复核人核对当前版本。',409);
    const suggestion=ieSourceTargetCny(cost,plan.margin??20);
    if(!cmd.confirmLow&&Math.round(plan.price!*100)<Math.round((suggestion??cost)*100))
     throw new AppError('单价低于成本或目标毛利，请复核后确认。');
    file.approval=signature;
   }
  }
  records.push(file);
 }
 const action={catalog:'维护工序清单',defaults:'保存客户电镀常用参数',review:'复核电镀单报',approve:'批准电镀单报',actual:'登记电镀结案复盘'}[cmd.action];
 const revisionId=newId('ie_process_revision');
 records.push({kind:'ie_process_revision',id:revisionId,settingsId:next.id,version:next.version,sourceId:source.id,
  draftId:current?.revisionId,action:cmd.action,actor:signature,
  changes:cmd.action==='catalog'?cmd.entries:cmd.action==='defaults'?cmd.defaults:records[1]},
  audit(m,next,{version:settings.version},action,'报价工作台',{version:next.version,revisionId}));
 await commit(s.revision,records);
 return response((await context(req,s,m,cmd.id)).data);
}
