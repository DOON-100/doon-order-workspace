import {ieProcessCatalogSchema,ieSourceProcessesSchema} from './ie-source-process';
import {bomRoutingSchema,type BomRouting} from './ie-production-bom';
import type {IeQuoteSource,IeSourceDetail} from './ie-quote-source';
import {AppError,database} from './store';
import {sha256Json} from './sha256';

type Extras=Pick<IeSourceDetail,'processes'|'processCatalog'>&{bom?:BomRouting[]};

export function inquiryExcluded({bom}:Extras){
 return bom?.filter(line=>line.supply!=='外购').map(line=>line.id);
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
  const catalogId='ie_process_catalog_'+row.catalogHash;
  const result=await database().prepare("SELECT data FROM records WHERE kind='ie_quote_process_catalog' AND id=?")
   .bind(catalogId).first<{data:string}>();
  const catalog=result&&JSON.parse(result.data);
  const parsed=ieProcessCatalogSchema.safeParse(catalog?.data);
  if(!parsed.success||catalog.id!==catalogId||await sha256Json(parsed.data)!==row.catalogHash)
   throw new AppError('工序目录版本无法核验，请检查来源资料。',409);
  extras.processCatalog=parsed.data;
 }
 return extras;
}
