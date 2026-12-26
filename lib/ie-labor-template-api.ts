import {newId,now,type Entity,type Member,type State} from './domain';
import {laborTemplateKey,laborTemplateSchema,type LaborTemplate,type LaborTemplateCommand,type LaborTemplates} from './ie-labor-template';
import {sha256Json} from './sha256';
import {AppError,audit,commit,database} from './store';

type TemplateRecord=Entity&Omit<LaborTemplate,'canManage'|'customerCode'>&{
 kind:'ie_labor_template';customerAccountId:string;requestHash:string;deleted:boolean;
 updatedById:string;updatedAt:string;
};
type TemplateScope={customerAccountId:string;visible:ReadonlyMap<string,{customerCode:string}>;canEdit:boolean};

async function readRecords({visible}:TemplateScope,templateId?:string){
 const rows=await database().prepare(
  "SELECT id,data FROM records WHERE kind='ie_labor_template' AND (json_extract(data,'$.deleted')=0 OR id=?) "+
  "AND json_extract(data,'$.customerAccountId') IN (SELECT value FROM json_each(?)) ORDER BY rowid DESC"
 ).bind(templateId??'',JSON.stringify([...visible.keys()])).all<{id:string;data:string}>();
 return rows.results.map(({id,data})=>{
  const row=JSON.parse(data) as TemplateRecord;
  const fields=laborTemplateSchema.safeParse({id:row.id,version:row.version,name:row.name,description:row.description,rows:row.rows});
  if(!fields.success||row.kind!=='ie_labor_template'||row.id!==id||!visible.has(row.customerAccountId)||typeof row.deleted!=='boolean')
   throw new AppError('直接人工模板记录异常，请核对模板。',409);
  return row;
 });
}

function present(records:TemplateRecord[],scope:TemplateScope):LaborTemplates{
 const items=records.filter(row=>!row.deleted).map(({id,name,version,rows,description,customerAccountId})=>({
  id,name,version,rows,description,customerCode:scope.visible.get(customerAccountId)!.customerCode,
  canManage:scope.canEdit&&customerAccountId===scope.customerAccountId
 }));
 items.sort((a,b)=>Number(b.canManage)-Number(a.canManage)||a.name.localeCompare(b.name,'zh-CN'));
 return {items,canEdit:scope.canEdit};
}

export async function laborTemplates(s:State,m:Member,scope:TemplateScope,cmd?:LaborTemplateCommand){
 if(cmd&&!scope.canEdit)throw new AppError('当前账号无权维护直接人工模板。',403);
 const records=await readRecords(scope,cmd&&'templateId' in cmd?cmd.templateId:undefined);
 if(!cmd)return present(records,scope);
 // 跨客户只读套用，覆盖、删除和同名校验均在当前客户内完成。
 const own=records.filter(row=>row.customerAccountId===scope.customerAccountId);
 const requestHash=await sha256Json([m.id,cmd]);
 const before='templateId' in cmd?own.find(row=>row.id===cmd.templateId):
  own.find(row=>row.requestHash===requestHash);
 if('templateId' in cmd&&!before)throw new AppError('模板不存在或不属于当前客户。',403);
 if(before?.requestHash===requestHash)return present(records,scope);
 if(before?.deleted||before&&before.version!==cmd.version)throw new AppError('模板已更新或删除，请刷新模板库。',409);
 const remove='remove' in cmd;
 if(!remove&&own.some(row=>!row.deleted&&row.id!==before?.id&&laborTemplateKey(row.name)===laborTemplateKey(cmd.name)))
  throw new AppError('当前客户已有同名模板，请确认覆盖或更换名称。',409);
 const {name,rows,description}=remove?before!:cmd;
 const next:TemplateRecord={kind:'ie_labor_template',id:before?.id??newId('ie_labor_template'),
  customerAccountId:scope.customerAccountId,version:cmd.version+1,name,rows,description,deleted:remove,
  requestHash,updatedAt:now(),updatedById:m.id};
 const revisionId=newId('ie_labor_template_revision');
 const action=remove?'删除直接人工模板':before?'覆盖直接人工模板':'新增直接人工模板';
 await commit(s.revision,[next,
  {kind:'ie_labor_template_revision',id:revisionId,templateId:next.id,version:next.version,snapshot:next},
  audit(m,next,{version:cmd.version},action,'报价工作台',{version:next.version,revisionId})
 ]);
 return present([next,...records.filter(row=>row.id!==next.id)],scope);
}
