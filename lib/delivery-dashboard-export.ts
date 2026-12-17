import * as XLSX from 'xlsx';
import {z} from 'zod';
import {businessTeamHeader,filterBusinessTeamRows,requireBusinessTeamScope} from './business-team-scope';
import {all,canRead,type Member,type Order,type State} from './domain';
import {readDeliveryDateEvidence} from './delivery-date-evidence';
import {deliveryBusinessDate,deliveryDashboardColumns,deliveryDashboardColumnValues,deliveryDashboardLabels,deliveryDashboardRows,filterDeliveryDashboardOrders,filterDeliveryDashboardRows,type DeliveryDashboardBucket} from './delivery-dashboard';
import {excelConditionError,matchesExcelFilters,type ExcelFilters} from './excel-filters';
import {normalizeOwnerLabel} from './ledger';
import {AppError} from './store';

const operand=z.string().max(3000);
const condition=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('text'),operator:z.enum(['contains','notContains','equals','notEquals','startsWith','endsWith']),value:operand}),
 z.object({kind:z.literal('number'),operator:z.enum(['equals','notEquals','gt','gte','lt','lte','between']),value:operand,to:operand.optional()}),
 z.object({kind:z.literal('date'),operator:z.enum(['equals','before','after','between']),value:operand,to:operand.optional()}),
 z.object({kind:z.literal('blank'),operator:z.enum(['empty','notEmpty'])}),
]);
const filterSchema=z.record(z.union([z.array(operand),condition]));
const dateColumns=[deliveryDashboardColumns.indexOf('客户交期'),deliveryDashboardColumns.indexOf('PMC 排期')];

function workbookDate(value:string){
 return value?{t:'n',v:(Date.parse(value)-Date.UTC(1899,11,30))/86400000,z:'yyyy-mm-dd'}:null;
}

function parseColumns(raw:string|null):ExcelFilters{
 if(raw===null)return {};
 const invalid=()=>new AppError('交期明细列筛选无效，请重新选择筛选条件。');
 let parsed:unknown;
 try{parsed=JSON.parse(raw);}catch{throw invalid();}
 const result=filterSchema.safeParse(parsed);
 if(!result.success)throw invalid();
 for(const [key,filter] of Object.entries(result.data)){
  if(!/^\d{1,2}$/.test(key)||Number(key)>=deliveryDashboardColumns.length||(!Array.isArray(filter)&&excelConditionError(filter)))throw invalid();
  if(deliveryDashboardColumns[Number(key)]==='跟单员'&&Array.isArray(filter))result.data[key]=filter.map(normalizeOwnerLabel);
 }
 return result.data;
}

export async function deliveryDashboardExport(req:Request,s:State,m:Member){
 if(m.role==='supplier')throw new AppError('供应商只能访问获分配的成品外发任务。',403);
 const params=new URL(req.url).searchParams;
 if(params.get('revision')!==String(s.revision))throw new AppError('共享数据已更新，请刷新交期看板后再导出。',409);
 const bucket=params.get('deliveryBucket')||'all';
 if(bucket!=='all'&&!Object.hasOwn(deliveryDashboardLabels,bucket))throw new AppError('交期指标无效。');
 const asOf=params.get('asOf')||'';
 const day=deliveryBusinessDate(asOf);
 if(!day||new Date(asOf).toISOString()!==asOf)throw new AppError('交期看板统计日期无效，请刷新后重试。');
 const columns=parseColumns(params.get('columns'));
 const scope={customer:params.get('customer')||'',owner:params.get('owner')||'',month:params.get('month')||''};
 const visible=filterBusinessTeamRows(s,(all(s,'order') as Order[]).filter(order=>canRead(m,order)),requireBusinessTeamScope(req,s,m));
 const orders=filterDeliveryDashboardOrders(visible,scope);
 const evidence=await readDeliveryDateEvidence(orders);
 const selected=filterDeliveryDashboardRows(deliveryDashboardRows(orders,asOf,evidence),bucket as DeliveryDashboardBucket|'all');
 const rows=selected.filter(row=>matchesExcelFilters(deliveryDashboardColumnValues(row),columns));
 const book=XLSX.utils.book_new();
 const headers=[...deliveryDashboardColumns,'明细编号','版本'];
 const values=rows.map(row=>[
  ...deliveryDashboardColumnValues(row).map((value,index)=>dateColumns.includes(index)?workbookDate(String(value??'')):value),
  row.order.id,row.order.version,
 ]);
 const detail=XLSX.utils.aoa_to_sheet([headers,...values]);
 detail['!autofilter']={ref:detail['!ref']||'A1'};
 detail['!cols']=headers.map(h=>({wch:h==='状态备注'?46:h==='交期风险'||h==='客户交期依据'?32:19}));
 XLSX.utils.book_append_sheet(book,detail,'交期明细');
 const title=bucket==='all'?'全部在制交期明细':deliveryDashboardLabels[bucket as DeliveryDashboardBucket];
 const summary=XLSX.utils.aoa_to_sheet([
  ['项目','内容'],['统计范围',title],['数据版本',s.revision],['快照时间（UTC）',asOf],['统计日期（北京时间）',day],
  ['订单数',new Set(rows.map(row=>row.order.orderNo||row.order.id)).size],['明细数',rows.length],
  ['已知欠数',rows.reduce((sum,row)=>sum+(row.remaining??0),0)],['欠数待核对行数',rows.filter(row=>row.remaining===null).length],
 ]);
 summary['!cols']=[{wch:27},{wch:38}];
 XLSX.utils.book_append_sheet(book,summary,'导出说明');
 const bytes=XLSX.write(book,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
 return new Response(bytes,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(`度昂订单交期明细_${day}.xlsx`)}`,
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':businessTeamHeader}});
}
