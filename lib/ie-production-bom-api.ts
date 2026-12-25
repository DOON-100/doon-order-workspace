import {z} from 'zod';
import {businessTeamHeader} from './business-team-scope';
import {all,newId,now,type Entity,type Member,type State} from './domain';
import {readableSource,requireSource,visibleCustomers} from './ie-quote-source-api';
import type {IeQuoteSource} from './ie-quote-source';
import {readSourceDraft,sourceDraftContext} from './ie-quote-source-draft';
import {readSourceExtras} from './ie-quote-source-extras';
import {deskRoutes,deskSource} from './ie-desk-materials';
import {originalSource} from './ie-desk-profile-record';
import {productionFromQuote,productionSlots,reviewProduction,type BomLine,type LockedVersion,type ProductionData,type ProductionView,type RoutingHints} from './ie-production-bom';
import {sha256Json} from './sha256';
import {AppError,audit,commit,database,json} from './store';

const field=z.string().trim().max(500).regex(/^[^\u0000-\u001f]*$/);
const id=field.min(1).max(120);
const unit=field.max(40);
const number=z.number().finite().nullable();
const parent=z.object({code:field,unit,number:field}).strict();
const group=parent.extend({qty:number});
const material=z.object({
 id,name:field,code:field,unit,pos:field,launch:field,slot:z.enum(productionSlots),
 qty:number,out:number,loss:number,skip:z.boolean()
}).strict();
const production=z.object({
 model:field.min(1),color:field,orderQty:number,file:field.max(255).regex(/^[^\\/]*$/),
 finish:parent,groups:z.object({胶圈:group,胶脾:group,烧焊:group,木架:group,牛角:group}).strict(),
 rows:z.array(material).max(1500).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length)
}).strict();
const saveSchema=z.object({
 id,action:z.enum(['save','lock']),version:z.number().int().nonnegative().safe(),
 basisKey:z.string().regex(/^[a-f0-9]{64}$/),data:production
}).strict();

type Reference={revisionId:string;digest:string};
type BomRecord=Entity&{
 kind:'ie_production_bom';sourceId:string;sourceVersion:number;sourceDigest:string;customerAccountId:string;
 model?:string;version:number;updatedById:string;requestHash:string;current:Reference;history:(Reference&LockedVersion)[];
};
type BomRevision=Entity&{
 kind:'ie_production_bom_revision';bomId:string;version:number;updatedBy:string;updatedAt:string;updatedById:string;
 sourceDigest:string;sourceRevisionId:string|null;locked:number|null;batch:number|null;
 data:ProductionData;quote:ProductionData;
};

function sameMaterial(line:BomLine,original:BomLine|undefined,actual:BomLine|undefined){
 if(!original||!actual||actual.skip||!actual.slot||line.qty===null||line.qty!==original.qty)return false;
 if(line.name!==original.name||line.name!==actual.name||line.pos!==original.pos||line.pos!==actual.pos)return false;
 if(line.code!==original.code||line.code&&line.code!==actual.code)return false;
 return new Set([line.unit,original.unit,actual.unit].filter(Boolean)).size<=1;
}

// 仅借用其他配色已锁定的去向。先查同客户的索引，再按批复核来源权限和图版。
async function reuseLockedRoutes(source:IeQuoteSource,customers:ReturnType<typeof visibleCustomers>,
 records:BomRecord[],quote:ProductionData,routing:RoutingHints){
 const pending=quote.rows.filter(line=>!line.slot);
 if(!pending.length||!source.model||!source.drawingNo||!source.color)return;
 const candidates=records.filter(r=>r.sourceId!==source.id&&r.customerAccountId===source.customerAccountId&&
  (!r.model||r.model===source.model)&&r.history.length);
 const slots=new Map<string,Set<BomLine['slot']>>();
 for(let i=0;i<candidates.length;i+=80){
  const batch=candidates.slice(i,i+80);
  const rows=await database().prepare("SELECT id,data FROM records WHERE kind='ie_quote_source' AND id IN ("+
   batch.map(()=>'?').join(',')+')').bind(...batch.map(r=>r.sourceId)).all<{id:string;data:string}>();
  const sources=new Map<string,string>(rows.results.map((row:{id:string;data:string})=>[row.id,row.data]));
  for(const record of batch){
   const raw=sources.get(record.sourceId);
   const other=raw&&readableSource(JSON.parse(raw),customers);
   if(!other||other.id!==record.sourceId||other.version!==record.sourceVersion||other.customerAccountId!==source.customerAccountId||
     other.model!==source.model||other.drawingNo!==source.drawingNo||other.drawingVersion!==source.drawingVersion||
     !other.color||other.color===source.color||await sha256Json(originalSource(other))!==record.sourceDigest)continue;
   const last=record.history.at(-1)!;
   const locked=await revision(record,last.version);
   const originals=new Map(locked.quote.rows.map(row=>[row.id,row]));
   const actuals=new Map(locked.data.rows.map(row=>[row.id,row]));
   for(const line of pending){
    const actual=actuals.get(line.id);
    if(!actual||!sameMaterial(line,originals.get(line.id),actual))continue;
    const found=slots.get(line.id)??new Set<BomLine['slot']>();
    found.add(actual.slot);
    slots.set(line.id,found);
   }
  }
 }
 for(const line of pending){
  const found=slots.get(line.id);
  if(found?.size!==1)continue;
  line.slot=[...found][0];
  routing[line.id]={slot:line.slot,reason:'同款同图版的其他配色已锁定此去向'};
 }
}

async function context(req:Request,s:State,m:Member,sourceId:unknown,useSiblings=true){
 const customers=visibleCustomers(req,s,m);
 const source=await requireSource(customers,sourceId);
 const {current,sourceDigest,basisKey:sourceKey}=await sourceDraftContext(s,m,customers.teamId,source);
 const records=all(s,'ie_production_bom') as BomRecord[];
 const matches=records.filter(row=>row.sourceId===source.id&&row.sourceVersion===source.version);
 const record=matches[0] as BomRecord|undefined;
 if(matches.length>1||record&&(record.sourceDigest!==sourceDigest||record.customerAccountId!==source.customerAccountId))
  throw new AppError('生产 BOM 与报价来源不一致，请核对客户和来源版本。',409);
 const input=current?(await readSourceDraft(current)).input:undefined;
 const {bom}=await readSourceExtras(source);
 const routing:RoutingHints=Object.create(null);
 const quote=productionFromQuote(input?deskSource(source,input):source,input,input?deskRoutes(input,bom):bom,routing);
 if(useSiblings)await reuseLockedRoutes(source,customers,records,quote,routing);
 const sourceRevisionId=current?.revisionId??null;
 const basisKey=await sha256Json(['ie-production-bom-v1',sourceKey,sourceRevisionId,current?.snapshotHash,quote]);
 return {basisKey,quote,routing,source,sourceDigest,sourceRevisionId,record,draftVersion:current?.version??0,
  quantity:input?input.quantity:source.quantity};
}
type Context=Awaited<ReturnType<typeof context>>;

// 版本索引只保留引用，查看历史时仅单独读取这份已授权、可校验的快照。
async function revision(record:BomRecord,locked:number|null){
 const ref=locked===null?record.current:record.history.find(row=>row.version===locked);
 if(!ref)throw new AppError('没有找到该投产版本。',404);
 const row=await database().prepare("SELECT data FROM records WHERE id=? AND kind='ie_production_bom_revision'")
  .bind(ref.revisionId).first<{data:string}>();
 const saved:BomRevision|undefined=row?JSON.parse(row.data):undefined;
 if(!saved||saved.id!==ref.revisionId||saved.bomId!==record.id||saved.sourceDigest!==record.sourceDigest||
   (locked===null?saved.version!==record.version:saved.locked!==locked)||await sha256Json(saved)!==ref.digest)
  throw new AppError('生产 BOM 版本无法核验，请重新读取。',409);
 return saved;
}

async function view(ctx:Context,record:BomRecord|undefined,locked:number|null){
 if(locked!==null&&!record)throw new AppError('没有找到该投产版本。',404);
 const saved=record?await revision(record,locked):undefined;
 const data=saved?.data??ctx.quote;
 const result:ProductionView={
  basisKey:ctx.basisKey,version:record?.version??0,draftVersion:ctx.draftVersion,
  data,quote:locked!==null&&saved?saved.quote:ctx.quote,locked,quoteQuantity:ctx.quantity,
  routing:locked===null&&Object.keys(ctx.routing).length?ctx.routing:undefined,
  batch:locked!==null&&saved?saved.batch:data.orderQty??ctx.quantity,
  originChanged:locked===null&&!!saved&&JSON.stringify(saved.quote)!==JSON.stringify(ctx.quote),
  history:record?.history.map(({version,updatedAt,updatedBy})=>({version,updatedAt,updatedBy}))??[]
 };
 const response=json(result);
 response.headers.set('Vary',businessTeamHeader);
 return response;
}

export async function ieProductionBom(req:Request,s:State,m:Member){
 const params=new URL(req.url).searchParams;
 if(params.getAll('id').length!==1||params.getAll('version').length>1)throw new AppError('请指定一份报价和投产版本。');
 const version=params.get('version');
 if(version!==null&&(!/^[1-9]\d*$/.test(version)||!Number.isSafeInteger(Number(version))))throw new AppError('投产版本号无效。');
 const ctx=await context(req,s,m,params.get('id'),version===null);
 return view(ctx,ctx.record,version===null?null:Number(version));
}

export async function saveIeProductionBom(req:Request,s:State,m:Member){
 const parsed=saveSchema.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)throw new AppError('请核对生产 BOM 参数、行标识、物料数量与版本。');
 const {id,action,version,basisKey,data}=parsed.data;
 const ctx=await context(req,s,m,id);
 const {record,source,quote,sourceDigest,sourceRevisionId}=ctx;
 if(ctx.basisKey!==basisKey||data.model!==source.model||data.color!==source.color)
  throw new AppError('报价资料或工作组已变化，请重新读取并核对。',409);
 const lock=action==='lock',requestHash=await sha256Json(parsed.data);
 if(record&&record.updatedById===m.id&&record.requestHash===requestHash)
  return view(ctx,record,lock?record.history.length:null);
 if((record?.version??0)!==version)throw new AppError('生产草稿已更新，请重新读取最新版本。',409);
 if(lock){
  const issues=reviewProduction(data,quote);
  if(issues.length)throw new AppError('投产前需核对 '+issues.length+' 项，'+issues[0]);
 }
 if(record){
  const previous=await revision(record,null);
  if(previous.sourceRevisionId===sourceRevisionId&&JSON.stringify(previous.quote)===JSON.stringify(quote)&&
    JSON.stringify(previous.data)===JSON.stringify(data)&&(!lock||previous.locked!==null))
   return view(ctx,record,lock?previous.locked:null);
 }
 const history=record?.history??[];
 const locked=lock?history.length+1:null;
 const bomId=record?.id??newId('ie_production_bom');
 const saved:BomRevision={
  kind:'ie_production_bom_revision',id:newId('ie_production_bom_revision'),bomId,version:version+1,
  updatedById:m.id,updatedBy:m.name,updatedAt:now(),sourceDigest,sourceRevisionId,locked,
  quote,data,batch:data.orderQty??ctx.quantity
 };
 const current={revisionId:saved.id,digest:await sha256Json(saved)};
 const next:BomRecord={
  kind:'ie_production_bom',id:bomId,sourceId:id,sourceVersion:source.version,sourceDigest,
  customerAccountId:source.customerAccountId,model:source.model,version:saved.version,updatedById:m.id,current,requestHash,
  history:locked?[...history,{...current,version:locked,updatedBy:m.name,updatedAt:saved.updatedAt}]:history
 };
 const summary=(r:BomRecord)=>({sourceId:r.sourceId,sourceVersion:r.sourceVersion,version:r.version,
  revisionId:r.current.revisionId,lockedVersions:r.history.length});
 await commit(s.revision,[next,saved,audit(m,next,record?summary(record):null,
  lock?'审核并锁定生产 BOM':'保存生产 BOM 草稿','报价工作台',summary(next))]);
 return view(ctx,next,locked);
}
