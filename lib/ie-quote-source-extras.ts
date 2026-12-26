import {ieProcessCatalogSchema,ieSourceProcessesSchema} from './ie-source-process';
import {bomRoutingSchema,type BomRouting} from './ie-production-bom';
import type {IeQuoteSource,IeSourceDetail} from './ie-quote-source';
import {AppError,database} from './store';
import {sha256Json} from './sha256';

type Extras=Pick<IeSourceDetail,'processes'|'processCatalog'>&{bom?:BomRouting[]};

export function inquiryExcluded({bom}:Extras){
 return bom?.filter(line=>line.supply!=='外购').map(line=>line.id);
}

// 只允许与 V21 原版内置四类公共清单逐项核验过的版本供新客户使用。
// 客户专属目录、回价、工序历史均不参与兜底。
const v21StandardBook='7abbdef6c9b9bde72fa2fee96e362cb4128451504f1673e9372a857b377e009c';
export async function readProcessBook(hash=v21StandardBook){
 const id='ie_process_catalog_'+hash;
 const result=await database().prepare("SELECT data FROM records WHERE kind='ie_quote_process_catalog' AND id=?")
  .bind(id).first<{data:string}>();
 if(!result&&hash===v21StandardBook)return;
 const row=result&&JSON.parse(result.data);
 const parsed=ieProcessCatalogSchema.safeParse(row?.data);
 if(!parsed.success||row.id!==id||row.kind!=='ie_quote_process_catalog'||await sha256Json(parsed.data)!==hash)
  throw new AppError('工序目录版本无法核验，请检查来源资料。',409);
 return parsed.data;
}

// 仅在核验当前来源权限之后读取，原件、客户或页签变化时不得沿用旧明细。
export async function readSourceExtras(source:IeQuoteSource):Promise<Extras>{
 const id='ie_processes_'+source.id;
 const record=await database().prepare("SELECT data FROM records WHERE kind='ie_quote_source_processes' AND id=?")
  .bind(id).first<{data:string}>();
 if(!record)return {};
 const row=JSON.parse(record.data);
 if(row.id!==id||row.sourceId!==source.id||row.customerAccountId!==source.customerAccountId||
    row.sourceVersion!==source.version||row.sourceSha256!==source.sha256||row.sheetIndex!==source.sheetIndex)return {};
 const processes=ieSourceProcessesSchema.safeParse(row.processes);
 const bom=bomRoutingSchema.array().optional().safeParse(row.bom);
 const materials=new Set(source.materials.map(m=>m.id));
 if(!processes.success||!bom.success||bom.data?.some(m=>!materials.delete(m.id)))
  throw new AppError('工序明细或生产材料归属无法核验，请检查来源资料。',409);
 const extras:Extras={processes:processes.data,bom:bom.data};
 if(row.catalogHash){
  extras.processCatalog=await readProcessBook(row.catalogHash);
  if(!extras.processCatalog)throw new AppError('工序目录版本无法核验，请检查来源资料。',409);
 }
 return extras;
}
