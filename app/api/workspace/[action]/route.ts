import {arPiStatementGet,arPiStatementPost} from '@/lib/ar-pi-statements';
import {arModuleAccess,arPendingMessage} from '@/lib/ar-module-access';
import {adminManagementGet,adminManagementPost} from '@/lib/admin-management-api';
import {workspaceToolsGet,workspaceToolsPost} from '@/lib/workspace-tools-api';
import {businessFollowupGet,businessFollowupPost} from '@/lib/business-followup-api';
import {arCliGet,arCliPost} from '@/lib/ar-cli-api';
import {processWorkspaceGet,processWorkspacePost} from '@/lib/process-workspace-api';
import {quoteRequestGet,quoteRequestPost,quoteRequestTasks} from '@/lib/quote-request-api';
import {productionWorkspaceGet,productionWorkspacePost} from '@/lib/production-workspace-api';
import {accessoryReadKinds,accessoryData,saveAccessoryTracking} from '@/lib/pmc-accessory-api';
import {mesAdminPost,mesDashboardGet,mesDashboardPost,mesReadKinds} from '@/lib/mes-dashboard-api';
import {readDeliveryDateEvidence} from '@/lib/delivery-date-evidence';
import {deliveryDashboardExport} from '@/lib/delivery-dashboard-export';
import {processChangeGet,processChangePost} from '@/lib/process-change-api';
import {purchaseChangeGet,purchaseChangePost} from '@/lib/purchase-change-api';
import {assertHandoffProductionGate,requiresProductionGate} from '@/lib/handoff-production-gate';
import {commitImport} from '@/lib/import-commit';
import {drawingCorrectionPost} from '@/lib/drawing-correction-api';
import {drawingTodos,engineeringDrawingGet,engineeringDrawingPost} from '@/lib/engineering-drawing-api';
import {engineeringSopGet,engineeringSopPost} from '@/lib/engineering-sop-api';
import {finishedSupplierGet,finishedSupplierPost,assertLegacyFinishedMutation} from '@/lib/finished-supplier-api';
import {srmGet,srmPost,srmReads,srmWrites,srmKinds} from '@/lib/srm-api';
import {customerSrmHistory,customerSrmKinds} from '@/lib/customer-srm-history-api';
import {customerEngineeringKinds} from '@/lib/customer-quote-engineering-api';
import {active,warehouse,balance,currentStage,matchesOrderSearch,normalizeOwnerLabel,ownerLabel} from '@/lib/ledger';
import {departmentColumns} from '@/lib/departments';
import {operationGet,operationPost} from '@/lib/operations';
import {syncFollowColumns} from '@/lib/ledger-edit';
import {orderExportExtras} from '@/lib/order-export';
import {z} from 'zod';
import {personnelTypeOf} from '@/lib/domain';
import {actor,audit,AppError,bucket,commit,database,enroll,failure,json,sameOrigin,snapshot,readVersion} from '@/lib/store';
import {publishWithNewObjects} from '@/lib/workspace-object-publication';
import {all,countPreviewRows,indexReadState,recordById,allowedFields,broad,readsAllOrders,roles,canRead,clean,email,fields,fieldLabels,mergeFields,newId,normalizeField,now,packed,productTypeOf,progress,validApproval,type Entity,type Member,type Order,type Report,type State} from '@/lib/domain';
import {makeWorkbook,openWorkbook,previewOrders,previewReports,sha,sheetRows,suggestMapping,isOriginalLedger,detectHeader} from '@/lib/workbooks';
import {canSeeSupplierPrice} from '@/lib/suppliers';
import {customerQuoteGet,customerQuotePost} from '@/lib/customer-quote-api';
import {requireIeDesk,ieQuoteGet,ieQuotePost,ieQuoteTasks,previewIeDraft} from '@/lib/ie-quote-api';
import {ieQuoteLibrary,ieQuoteLibraryKinds} from '@/lib/ie-quote-library-api';
import {importIeQuoteSources} from '@/lib/ie-quote-source-import';
import {supplierPriceLookup} from '@/lib/ie-supplier-price-api';
import {importSupplierPrices} from '@/lib/ie-supplier-price-import';
import {ieQuoteSources,previewIeQuoteSource,saveIeQuoteSource} from '@/lib/ie-quote-source-api';
import {ieProductionBom,saveIeProductionBom} from '@/lib/ie-production-bom-api';
import {deskReads,deskWrites,deskKinds} from '@/lib/ie-desk-api';
import {ieMaterialNamesGet,ieMaterialNamesPost} from '@/lib/ie-material-names-api';
import {acetateMaterialsGet,acetateMaterialsPost} from '@/lib/acetate-materials-api';
import {acetateBomGet,acetateBomPost} from '@/lib/acetate-bom-api';
import {canEnterIeDesk,canUseIeQuotes,canFinalApproveIeSales} from '@/lib/ie-quote-access';
import {customerPriceArchiveGet,customerPriceArchivePost} from '@/lib/customer-price-archive-api';
import {customerQuotePolicyPost} from '@/lib/customer-quote-policy-api';
import {canReadCustomerPriceAudit,publicCustomerPriceAudit} from '@/lib/customer-price-audit';
import {canReadCustomerQuoteHistory,readableCustomerQuoteAccounts} from '@/lib/customer-quote-access';
import {assertFrameworkMemberDisableAllowed} from '@/lib/framework-offboarding';
import {serviceWorkspaceGet,serviceWorkspacePost} from '@/lib/service-workspace-api';
import {customerProjectGet,customerProjectPost} from '@/lib/customer-project-api';
import {projectCollaborationGet,projectCollaborationPost} from '@/lib/project-collaboration-api';
import {customerProjectFollowupGet,customerProjectFollowupPost} from '@/lib/customer-project-followup-api';
import {unifiedCommunicationGet,unifiedCommunicationPost} from '@/lib/unified-communication-api';
import {handoffBusinessGet,handoffBusinessPost} from '@/lib/handoff-business-api';
import {proofInboxGet,proofInboxPost} from '@/lib/payment-proof-inbox';
import {frameworkGet,frameworkPost} from '@/lib/handoff-framework-api';
import {planningControlGet,planningControlPost} from '@/lib/planning-control-api';
import {customerWorkflowGet,customerWorkflowPost} from '@/lib/customer-workflow-api';
import {customerProjectFinanceGet,customerProjectFinancePost,projectFinanceSchemas} from '@/lib/customer-project-finance-api';
import {canReadServiceRecord} from '@/lib/service-workspace';
import {collaborationAssignments} from '@/lib/collaboration-api';
import {canReadCustomerQuote,type CustomerQuote} from '@/lib/customer-quotes';
import {businessTeamAuditPredicate,businessTeamData,businessTeamHeader,requireBusinessTeamScope,scopeBusinessTeamPayload,scopeBusinessTeamResponse,filterBusinessTeamRows} from '@/lib/business-team-scope';
import {arWorkspaceGet,arWorkspacePost} from '@/lib/ar-workspace-api';
import {arOrderPiGet,arOrderPiPost} from '@/lib/ar-order-pi-api';
import {arOrderPiFileGet,arOrderPiFilePost} from '@/lib/ar-order-pi-files';
import {arOrderPiPaymentsGet,arOrderPiPaymentsPost} from '@/lib/ar-order-pi-payments';
import {arInvoiceLedgerGet,arInvoiceLedgerPost} from '@/lib/ar-invoice-ledger-api';
import {arCustomerProfilesGet,arCustomerProfilesPost} from '@/lib/ar-customer-profiles-api';
import {arMasterLedgerGet,arMasterLedgerPost} from '@/lib/ar-master-ledger-api';
import {arHistoryMaintenanceGet,arHistoryMaintenanceKinds,arHistoryMaintenancePost,arHistoryMaintenanceReads,arHistoryMaintenanceWrite} from '@/lib/ar-history-maintenance-api';
import {canUseSalesEntry,salesEntryGet,salesEntryKinds,salesEntryPost,salesEntryReads,salesEntryWrites} from '@/lib/sales-order-entry-api';
import {paymentTermsGet,paymentTermsPost} from '@/lib/payment-terms-api';
import {kingdeePendingGet,kingdeePendingPost} from '@/lib/kingdee-pending-api';
import {kingdeeReadonlyGet} from '@/lib/kingdee-readonly-api';
import {kingdeeSyncGet,kingdeeSyncPost} from '@/lib/kingdee-sync-api';
import {kingdeeSupplierCatalogGet,kingdeeSupplierCatalogPost,kingdeeSupplierCatalogState} from '@/lib/kingdee-supplier-catalog';
import {kingdeeSyncState} from '@/lib/kingdee-sync-state';
import {fixedDataToolsGet,fixedDataToolsPost} from '@/lib/fixed-data-tools-api';
import {salesColorFieldsGet,salesColorFieldsPost} from '@/lib/sales-color-fields-api';
import {salesOrderSourcesGet,salesOrderSourcesPost} from '@/lib/sales-order-sources-api';
import {kingdeeSalesGet,kingdeeSalesPost} from '@/lib/kingdee-sales-api';
import {outsourcingCatalogGet,outsourcingCatalogPost} from '@/lib/outsourcing-catalog-api';
import {outsourcingWorkbookGet,outsourcingWorkbookPost} from '@/lib/outsourcing-workbook-api';
import {metalOutsourcingGet,metalOutsourcingPost} from '@/lib/metal-outsourcing-api';
import {customerDirectoryPage} from '@/lib/customer-directory-page-api';
export const dynamic='force-dynamic';
const directoryContextReadKinds=['member','customer_account','customer_project_team','sales_entry_grant','ar_access_grant','customer_quote_access','ie_quote_policy'] as const;
const navigationReadKinds=[...directoryContextReadKinds,'service_record','customer_workflow_identity'] as const;
const teamDirectoryReadKinds=[...navigationReadKinds,'project_finance_grant','order'] as const;
const deskDirectoryReadKinds=(req:Request)=>[
 ...(req.headers.get(businessTeamHeader)?.trim()?teamDirectoryReadKinds:directoryContextReadKinds),'ie_quote_prospect'
];
const quoteRequestReadKinds=['member','customer_account','customer_quote_access','ar_access_grant','ie_quote_policy','quote_request','quote_request_attachment','ie_quote'] as const;
const drawingReadKinds=['engineering_drawing','engineering_drawing_event','engineering_drawing_detail','engineering_drawing_person'] as const;
const sopReadKinds=['engineering_drawing','engineering_drawing_deleted','engineering_sop','engineering_sop_attachment','engineering_sop_upload'] as const;
const knowledgeReadKinds=['member','customer_quote_access','framework_knowledge_document'] as const;
const priceArchiveReadKinds=['customer_price_archive','customer_price_selection'] as const;
const scopedReadKinds:Record<string,readonly string[]>={
 'data-navigation':navigationReadKinds,
 'data-navigation-team':teamDirectoryReadKinds,
 'customer-directory':[...directoryContextReadKinds,'collaboration_template'],
 'customer-directory-team':[...teamDirectoryReadKinds,'collaboration_template'],
 'customer-master-capabilities':['member','customer_account','customer_quote_access','ar_access_grant'],
 'customer-directory-page':[...navigationReadKinds,'customer_workflow_profile','payment_term','payment_term_authority'],
 'customer-directory-page-team':[...teamDirectoryReadKinds,'customer_workflow_profile','payment_term','payment_term_authority'],
 'data-imports':[...navigationReadKinds,'import','ledger_import'],
 'offboarding-directory':['member','framework_offboarding_plan','framework_offboarding_history'],
 'notification-directory':['member','member_notification_mailbox','ie_quote_notification_mailbox'],
 'business-team-data':teamDirectoryReadKinds,
 'project-collaboration-data':['member','customer_account','customer_project_team','customer_quote_access','ar_access_grant','customer_project','customer_project_round','customer_project_task','customer_project_followup','customer_project_collaboration_task','customer_project_assignment_roster','ar_order_pi','ar_order_pi_claim','ar_order_pi_claim_event','ar_order_pi_todo_open','ar_order_pi_receipt','ar_order_pi_receipt_cancel','ar_order_pi_claim_match'],
 'quote-request-data':quoteRequestReadKinds,
 'quote-request-data-team':[...new Set([...teamDirectoryReadKinds,...quoteRequestReadKinds])],
 'drawing-data':['member','customer_account',...drawingReadKinds],
 'drawing-data-team':[...teamDirectoryReadKinds,...drawingReadKinds],
 'sop-data':['member','customer_account',...sopReadKinds],
 'sop-data-team':[...teamDirectoryReadKinds,...sopReadKinds],
 'pmc-data':['member','pmc_round','pmc_review'],
 'pmc-data-team':[...teamDirectoryReadKinds,'pmc_round','pmc_review'],
 'factory-orders':['member','order','factory_order'],
 'factory-orders-team':[...teamDirectoryReadKinds,'factory_order'],
 'factory-order-templates':['member','collaboration_template'],
 'factory-order-templates-team':[...teamDirectoryReadKinds,'collaboration_template'],
 'planning-control-data':['member','order','report','framework_planning_record','framework_planning_calculation','framework_planning_window','framework_planning_allocation'],
 'payment-terms-data':['member','customer_project_team','ar_access_grant','payment_term','payment_term_authority'],
 'framework-knowledge':knowledgeReadKinds,
 'framework-knowledge-document':knowledgeReadKinds,
 'customer-price-archive':['member','customer_account','customer_quote_access',...priceArchiveReadKinds],
 'customer-price-archive-team':[...teamDirectoryReadKinds,...priceArchiveReadKinds],
 'customer-project-data':[...teamDirectoryReadKinds,'customer_project','customer_project_team','customer_project_assignment_roster','customer_project_item','customer_project_round','customer_project_communication','customer_project_task','customer_project_collaboration_task','customer_project_followup','customer_project_drawing','customer_project_confirmation','customer_project_quote_link','customer_project_sample','customer_project_dispatch','customer_project_feedback','customer_project_handover','customer_project_attachment','customer_quote','customer_quote_revision'],
 'pmc-accessories-data':accessoryReadKinds,
 'mes-dashboard-data':mesReadKinds,
 'acetate-materials':['member','acetate_material_catalog'],
 'acetate-material-image':['member','acetate_material_catalog'],
 'acetate-material-original':['member','acetate_material_catalog'],
 'service-history':['member','service_record','service_revision','customer_account','customer_quote_access','customer_project_team','ar_access_grant'],
 'kingdee-supplier-diagnostic':['member'],
 'outsourcing-workbooks':['member','outsourcing_workbook_archive'],
 'outsourcing-workbook-sheet':['member','outsourcing_workbook_archive'],
 'outsourcing-workbook-file':['member','outsourcing_workbook_archive'],
};
const currentReadActions=new Set([
 'customer-quotes','customer-quote-completed','ie-quotes','ie-quote-handoffs',
 'unified-communication-data','handoff-business-data','framework-channels','service-data',
 'ar-order-pi-data','ar-order-pi-payments-data','ar-pi-statements',
 'kingdee-sales-data','sales-order-sources-data',
 'purchase-data','customer-workflow-data','customer-project-followup-data',
]);

function scopedReadAction(action:string,params:URLSearchParams,team:boolean){
 const scope=action==='data'?params.get('scope'):null;
 if(scope==='customer-directory')return team?scope+'-team':scope;
 if(!team&&action==='framework-offboarding'&&!params.get('memberId'))return 'offboarding-directory';
 if(!team&&action==='member-notification-mailboxes')return 'notification-directory';
 if(action==='data'&&params.get('scope')==='navigation')return team?'data-navigation-team':'data-navigation';
 if(action==='data'&&params.get('scope')==='imports')return team?'data-navigation-team':'data-imports';
 if(action==='quote-request-data'&&team&&params.get('mine')!=='1')return 'quote-request-data-team';
 if(team&&['drawing-data','sop-data','pmc-data','factory-orders','factory-order-templates','customer-price-archive'].includes(action))return action+'-team';
 return action;
}
// 有直接可见的客户就能确认组权限。仅通过历史订单获得权限或旧联系人可能关联订单时，仍用完整范围核对。
async function directorySnapshot(kinds:readonly string[],req:Request,summary=false){
 if(!kinds.includes('order'))return snapshot(kinds);
 const directory=indexReadState(await snapshot(kinds.filter(kind=>kind!=='order')));
 if(kinds.includes('customer_workflow_profile')&&all(directory,'service_record').some(row=>row.type==='customer_profile')){
  return snapshot(kinds);
 }
 const visible=businessTeamData(directory,await actor(directory),true).teams;
 if(summary){
  if(visible.length===all(directory,'customer_project_team').length)return directory;
 }else if(visible.some(team=>team.id===req.headers.get(businessTeamHeader)?.trim()))return directory;
 return snapshot(kinds);
}
const workspaceDataSnapshot=()=>snapshot(undefined,{excludeAudit:true});
async function workspaceDataAudits(s:State,m:Member,orderIds:Set<string>,orderId?:string,teamId=''):Promise<Entity[]>{
 const db=database(),result:Entity[]=[];let cursor:string|undefined;
 const inTeam=businessTeamAuditPredicate(s,teamId),batchSize=orderId===undefined?250:64;
 const {yieldAuditBatch}=db as typeof db&{yieldAuditBatch?:()=>Promise<void>};
 while(result.length<250){
  if(yieldAuditBatch)await yieldAuditBatch();
  const sql="SELECT CAST(rowid AS TEXT) AS cursor,data FROM records WHERE kind='audit'"+
   (orderId===undefined?'':" AND json_extract(data,'$.lineId')=?")+(cursor===undefined?'':' AND rowid<?')+' ORDER BY rowid DESC LIMIT '+batchSize;
  const params=[orderId,cursor].filter((value):value is string=>value!==undefined),statement=db.prepare(sql);
  const rows=await (params.length?statement.bind(...params):statement).all<{cursor:string;data:string}>();
  if(!rows.results.length)break;
  for(const row of rows.results){
   const entry=JSON.parse(row.data) as Entity;
   if(!visibleWorkspaceAudit(s,m,entry,orderIds))continue;
   const visibleEntry=publicCustomerPriceAudit(s,m,entry);
   if(inTeam(visibleEntry))result.push(visibleEntry);
   if(result.length===250)break;
  }
  if(rows.results.length<batchSize)break;
  cursor=rows.results[rows.results.length-1].cursor;
 }
 return result;
}

function readIeDesk(readState:()=>Promise<State>,read:(s:State,m:Member)=>Promise<Response>){
 return readAtWorkspaceRevision(readState,(s,m)=>read(s,requireIeDesk(s,m)));
}
async function readAtWorkspaceRevision(readState:()=>Promise<State>,read:(s:State,m:Member)=>Promise<Response>,scope:'internal'|'external'='internal'){
 for(let attempt=0;attempt<3;attempt++){
  const s=indexReadState(await readState()),m=await actor(s,scope),response=await read(s,m);
  if(!response.ok)return response;
  const end=await database().prepare("SELECT revision FROM workspace_revision WHERE id='main'").first<{revision:number}>();
  if(end?.revision===s.revision){
   response.headers.set('X-Workspace-Revision',String(s.revision));
   return response;
  }
  // 修订号已变化，不再发送这次读取的响应，立即释放它可能注册的进度订阅。
  await response.body?.cancel();
 }
 throw new AppError('其他成员正在更新，请刷新后重试。',409);
}
function requireArAction(s:State,m:Member,action:string){if((/^(ar-|payment-terms-|payment-proof-|receipt-ledger-|collection-)/.test(action)||['project-finance-data','project-finance-history','project-document-print'].includes(action)||Object.prototype.hasOwnProperty.call(projectFinanceSchemas,action))&&!arModuleAccess(s,m).allowed)throw new AppError(arPendingMessage,403);}
type Context={params:Promise<{action:string}>;revalidateSession?:()=>boolean};
function requireAdmin(m:Member){if(m.role!=='admin')throw new AppError('此操作需要管理员权限。',403);}
function requirePMC(m:Member){if(!broad(m))throw new AppError('此操作需要 PMC 或管理员权限。',403);}
function line(s:State,m:Member,id:string){const o=s.records.find(r=>r.id===id&&r.kind==='order') as Order|undefined;if(!o||!canRead(m,o))throw new AppError('没有此订单明细的访问权限。',403);return o;}
function visible(s:State,m:Member){return (all(s,'order') as Order[]).filter(o=>canRead(m,o));}
function orderReadId(req:Request){
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!id.trim()||id.length>160)throw new AppError('订单明细编号无效。');
 return id;
}

function assertOrderTeam(s:State,order:Order,teamId:string){
 if(!filterBusinessTeamRows(s,[order],teamId).length)throw new AppError('没有此订单明细的访问权限。',403);
}

async function orderDetail(req:Request,s:State,m:Member,id:string){
 const db=database(),teamId=requireBusinessTeamScope(req,s,m);
 const row=teamId?null:await db.prepare("SELECT data FROM records WHERE kind='order' AND id=?").bind(id).first<{data:string}>();
 const order=teamId?line(s,m,id):row?JSON.parse(row.data) as Order:null;
 if(!order||!canRead(m,order))throw new AppError('没有此订单明细的访问权限。',403);
 assertOrderTeam(s,order,teamId);
 const orderRows=!teamId&&order.orderNo
  ?await db.prepare("SELECT data FROM records WHERE kind='order' AND json_extract(data,'$.orderNo')=? ORDER BY rowid").bind(order.orderNo).all<{data:string}>()
  :null;
 const siblings=teamId&&order.orderNo?(all(s,'order') as Order[]).filter(row=>row.orderNo===order.orderNo):orderRows?.results.map(row=>JSON.parse(row.data) as Order)||[order];
 const records=await db.prepare("SELECT data FROM records WHERE kind IN ('report','comment','correction','attachment','loss') AND json_extract(data,'$.lineId')=? ORDER BY rowid").bind(id).all<{data:string}>();
 const detail=indexReadState({revision:s.revision,records:records.results.map(row=>JSON.parse(row.data) as Entity)});
 const payload={me:m,orders:siblings.filter(row=>canRead(m,row)),reports:all(detail,'report'),comments:all(detail,'comment'),corrections:all(detail,'correction'),attachments:all(detail,'attachment'),losses:all(detail,'loss'),revision:s.revision};
 return json(teamId?scopeBusinessTeamPayload('order-detail',payload,s,teamId,req):payload);
}

async function orderHistory(req:Request,s:State,m:Member,id:string){
 const teamId=requireBusinessTeamScope(req,s,m),order=line(s,m,id);
 assertOrderTeam(s,order,teamId);
 return json({audits:await workspaceDataAudits(s,m,new Set([id]),id,teamId)});
}

function visibleWorkspaceAudit(s:State,m:Member,record:Entity,orderIds:Set<string>){
 const target=recordById(s,record.targetId),parts=[target,record.before,record.after].filter(Boolean);
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('srm_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('business_followup')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&(v.kind.startsWith('process_record')||v.kind.startsWith('quote_request'))))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('fixed_tool_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&(v.kind.startsWith('outsourcing_catalog')||v.kind.startsWith('outsourcing_workbook'))))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('metal_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('sales_color_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('sales_order_source')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('sales_entry_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('kingdee_sales_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&(v.kind.startsWith('ar_')||v.kind.startsWith('payment_term'))))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('engineering_')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('unified_communication')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&['handoff_business_','customer_shared_','customer_workflow_','framework_'].some(prefix=>v.kind.startsWith(prefix))))return false;
 if(parts.some(v=>typeof v.kind==='string'&&(v.kind.startsWith('customer_project')||v.kind.startsWith('project_'))))return false;
 const priceArchive=canReadCustomerPriceAudit(s,m,record);if(priceArchive!==null)return priceArchive;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('service_'))){
  const serviceRecord=target?.kind==='service_record'?target:recordById(s,target?.recordId,'service_record');
  if(!serviceRecord||!canReadServiceRecord(s,m,serviceRecord))return false;
  return parts.every(v=>v.kind==='service_record'?canReadServiceRecord(s,m,v):v.kind==='service_revision'?!!v.snapshot&&canReadServiceRecord(s,m,v.snapshot):!v.customerId||canReadServiceRecord(s,m,{...serviceRecord,customerId:v.customerId}));
 }
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('ie_quote')))return false;
 if(parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('acetate_')))return false;
 if(parts.some(v=>v.kind==='member_notification_mailbox'))return m.role==='admin';
 if(!parts.some(v=>typeof v.kind==='string'&&v.kind.startsWith('customer_quote')))return broad(m)||orderIds.has(record.lineId);
 if(m.role==='admin')return true;
 if(parts.some(v=>v.kind==='customer_quote_access'))return false;
 const quote=target?.kind==='customer_quote'?target:recordById(s,target?.quoteId,'customer_quote');
 if(!quote||!canReadCustomerQuote(s,m,quote as CustomerQuote))return false;
 return parts.every(v=>v.kind==='customer_quote'?canReadCustomerQuote(s,m,v as CustomerQuote):v.kind==='customer_quote_revision'?!!v.snapshot&&canReadCustomerQuote(s,m,v.snapshot):false);
}
function filterOrders(orders:Order[],reports:Report[],m:Member,f:Record<string,string>){
 const q=clean(f.q),owner=normalizeOwnerLabel(f.owner||'');
 return orders.filter(o=>active(o)&&matchesOrderSearch(o,q)&&(!f.customer||o.customer===f.customer)&&(!owner||ownerLabel(o)===owner)&&(!f.mine||!!m.username&&o.ownerUsername===m.username)&&(!f.status|| (f.status==='unfinished'?(balance(o,reports)??o.quantity)>0:f.status==='packed'?(balance(o,reports)??o.quantity)<=0: f.status==='late'?!!o.requestedDate&&o.requestedDate<new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})&&(balance(o,reports)??o.quantity)>0:true)));
}
function validatePatch(input:unknown){if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError('字段内容无效。');const patch:Record<string,any>={};for(const [k,v] of Object.entries(input)){if(!fields.some(([key])=>key===k))throw new AppError('不支持的修改字段。');try{patch[k]=normalizeField(k,v);}catch(e){throw new AppError(`${fieldLabels[k]}：${(e as Error).message}`);}}return patch;}
function fileResponse(bytes:BodyInit,name:string,type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'){return new Response(bytes,{headers:{'Content-Type':type,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
function workspaceContext(s:State,m:Member,includeCustomerAccounts=true){
 return {
  me:m,revision:s.revision,arModuleAccess:arModuleAccess(s,m),collaborationAssignments:includeCustomerAccounts?collaborationAssignments(s,m):[],
  canUseSalesEntry:canUseSalesEntry(s,m),
  customerQuoteAccess:canReadCustomerQuoteHistory(s,m)||canFinalApproveIeSales(s,m),ieQuoteAccess:canUseIeQuotes(s,m),ieDeskAccess:canEnterIeDesk(s,m),
  quoteAuthorizedCustomerIds:includeCustomerAccounts?readableCustomerQuoteAccounts(s,m).map(a=>a.id):[],customerAccounts:includeCustomerAccounts?all(s,'customer_account'):[],
  members:all(s,'member').map(u=>m.role==='admin'?u:{id:u.id,name:u.name,email:u.email,username:u.username,active:u.active,role:u.role,personnelType:personnelTypeOf(u)}),
  integration:{mode:'file',mesConnected:false,kingdeeConnected:false},
 };
}
function workspaceImports(s:State,m:Member){
 const readAll=broad(m);
 const imports=all(s,'import').filter(r=>readAll||r.actorId===m.id).map(({rows,...job})=>({...job,counts:countPreviewRows(rows)})).reverse();
 return {imports,ledgerImports:readAll?all(s,'ledger_import'):[]};
}
async function workspaceGet(req:Request,ctx:Context,s:State,m:Member){try{
 const {action}=await ctx.params,url=new URL(req.url);
 const catalog=await outsourcingCatalogGet(action,req,s,m);if(catalog)return catalog;
 const workbook=await outsourcingWorkbookGet(action,req,s,m);if(workbook)return workbook;
 const metal=await metalOutsourcingGet(action,req,s,m);if(metal)return metal;
 const businessFollowup=await businessFollowupGet(action,req,s,m);if(businessFollowup)return businessFollowup;
 const supplier=await finishedSupplierGet(action,req,s,m);if(supplier)return supplier;
 const scope=action==='data'?url.searchParams.get('scope'):null;
 if(scope==='navigation'||scope==='imports'||scope==='customer-directory')return json({
  ...workspaceContext(s,m,scope!=='customer-directory'),...(scope==='imports'?workspaceImports(s,m):{imports:[],ledgerImports:[]}),
  collaborationTemplates:scope==='customer-directory'?all(s,'collaboration_template').filter(t=>t.templateType==='kingdee').map(t=>({templateType:t.templateType})):[],
  losses:[],suppliers:[],supplierQuotes:[],supplierFollowups:[],outsource:[],receipts:[],orders:[],reports:[],comments:[],corrections:[],attachments:[],audits:[],exports:[],asOf:now()
 });
 const orders=visible(s,m),ids=new Set(orders.map(o=>o.id));
 const kingdeeSales=await kingdeeSalesGet(action,req,s,m);if(kingdeeSales)return kingdeeSales;
 const kingdeeSync=await kingdeeSyncGet(action,req,s,m);if(kingdeeSync)return kingdeeSync;
 const kingdeeQuery=await kingdeeReadonlyGet(action,req,m);if(kingdeeQuery)return kingdeeQuery;
 const pendingPurchase=await kingdeePendingGet(action,req,s,m);if(pendingPurchase)return pendingPurchase;
 const proofInbox=await proofInboxGet(action,req,s,m);if(proofInbox)return proofInbox;
 const handoffBusiness=await handoffBusinessGet(action,req,s,m);if(handoffBusiness)return handoffBusiness;
 const framework=await frameworkGet(action,req,s,m);if(framework)return framework;
 const customerWorkflow=await customerWorkflowGet(action,req,s,m);if(customerWorkflow)return customerWorkflow;
 const communication=await unifiedCommunicationGet(action,req,s,m);if(communication)return communication;
 const engineering=await engineeringDrawingGet(action,req,s,m);if(engineering)return engineering;
 const engineeringSop=await engineeringSopGet(action,req,s,m);if(engineeringSop)return engineeringSop;
 const projectFinance=await customerProjectFinanceGet(action,req,s,m);if(projectFinance)return projectFinance;
 const followup=await customerProjectFollowupGet(action,req,s,m);if(followup)return followup;
 const collaboration=projectCollaborationGet(action,req,s,m);if(collaboration)return collaboration;
 const projects=await customerProjectGet(action,req,s,m);if(projects)return projects;
 const historicalPrice=await customerPriceArchiveGet(action,req,s,m);if(historicalPrice)return historicalPrice;
 if(action==='ie-material-names')requireIeDesk(s,m);
 const materialNames=ieMaterialNamesGet(action,url,s,m);if(materialNames)return materialNames;
 const materialLibrary=await acetateMaterialsGet(action,req,s,m);if(materialLibrary)return materialLibrary;
 const acetate=acetateBomGet(action,url,s,m);if(acetate)return acetate;
 const ieQuotation=await ieQuoteGet(action,url,s,m,req);if(ieQuotation)return ieQuotation;
 const quotation=await customerQuoteGet(action,req,s,m);if(quotation)return quotation;
 const service=await serviceWorkspaceGet(action,req,s,m);if(service)return service;
 const operation=await operationGet(action,req,s,m);if(operation)return operation;
 if(action==='data'){
  const deliveryDateEvidence=url.searchParams.get('deliveryDashboard')==='1'
   ?await readDeliveryDateEvidence(filterBusinessTeamRows(s,orders,requireBusinessTeamScope(req,s,m)).filter(active))
   :undefined;
  return json({deliveryDateEvidence,...workspaceContext(s,m),...workspaceImports(s,m),collaborationTemplates:all(s,'collaboration_template').map(({fileKey,...r})=>r),losses:all(s,'loss').filter(r=>ids.has(r.lineId)),suppliers:all(s,'supplier').filter(v=>readsAllOrders(m)||all(s,'outsource').some(x=>ids.has(x.lineId)&&x.supplier===v.name)),supplierQuotes:canSeeSupplierPrice(m)?all(s,'supplier_quote'):[],supplierFollowups:all(s,'supplier_followup').filter(v=>ids.has(v.lineId)),outsource:all(s,'outsource').filter(r=>ids.has(r.lineId)),receipts:all(s,'receipt').filter(r=>r.lines.some((l:any)=>ids.has(l.lineId))).map(r=>({...r,lines:r.lines.filter((l:any)=>ids.has(l.lineId))})),orders,reports:all(s,'report').filter(r=>readsAllOrders(m)||ids.has(r.lineId)),comments:all(s,'comment').filter(r=>ids.has(r.lineId)),corrections:all(s,'correction').filter(r=>ids.has(r.lineId)),attachments:all(s,'attachment').filter(r=>ids.has(r.lineId)),audits:url.searchParams.get('includeAudit')==='0'?[]:await workspaceDataAudits(s,m,ids),exports:all(s,'export').filter(r=>r.actorId===m.id||broad(m)).map(({lines,...r})=>r).reverse(),asOf:now()});
 }
 if(action==='job'){const job=s.records.find(r=>r.id===url.searchParams.get('id')&&r.kind==='import');if(!job||(job.actorId!==m.id&&!broad(m)))throw new AppError('无权访问导入批次。',403);return json(job);}
 if(action==='file'){
  const file=s.records.find(r=>r.id===url.searchParams.get('id')&&['attachment','import','export'].includes(r.kind));if(!file)throw new AppError('文件不存在。',404);
  if(file.kind==='attachment')line(s,m,file.lineId);else if(file.actorId!==m.id&&!broad(m))throw new AppError('无权下载该文件。',403);
  if(file.kind==='export'&&!broad(m))for(const id of file.orderIds||[])line(s,m,id);
  const blob=await bucket().get(file.fileKey);if(!blob)throw new AppError('文件暂不可用。',404);return fileResponse(blob.body,file.filename,file.contentType||'application/octet-stream');
 }
 if(action==='template'){
  const mes=url.searchParams.get('type')==='mes',columns=mes?['报工编号','订单号','图纸编号','圈色','镜片类型','良品数','报工时间','审批状态','工单号','生产任务号','生产批号']:fields.map(([,label])=>label);
  return fileResponse(makeWorkbook([],mes?'包装报工':'订单明细',columns),mes?'MES包装报工整理模板.xlsx':'PMC订单导入模板.xlsx');
 }
 if(action==='backup'){requireAdmin(m);const data={format:'doon-workspace-snapshot-v1',createdAt:now(),revision:s.revision,records:s.records,note:'结构化数据快照。原始工作表和附件保存在文件存储，需分别保留；恢复前需校验文件与账号映射。'};return fileResponse(JSON.stringify(data,null,2),'订单中台数据快照.json','application/json');}
 throw new AppError('接口不存在。',404);
}catch(e){return failure(e);}}
export async function GET(req:Request,ctx:Context){try{
 const {action}=await ctx.params;
 if(action==='customer-quote-engineering'){
  return await readAtWorkspaceRevision(()=>snapshot([...deskDirectoryReadKinds(req),...customerEngineeringKinds]),
   (s,m)=>workspaceRead(req,ctx,action,s,m));
 }
 if(action==='customer-srm-history'){
  return await readAtWorkspaceRevision(()=>snapshot([...deskDirectoryReadKinds(req),...customerSrmKinds]),
   async(s,m)=>customerSrmHistory(req,s,m));
 }
 if(srmReads.has(action)){
  const scope=action.startsWith('srm-')?'external':'internal';
  return await readAtWorkspaceRevision(()=>snapshot(srmKinds(scope,deskDirectoryReadKinds(req))),
   (s,m)=>srmGet(action,req,s,scope==='internal'?requireIeDesk(s,m):m),scope);
 }
 if(action==='read-version')return json(await readVersion());
 if(salesEntryReads.has(action))return await readAtWorkspaceRevision(()=>snapshot(salesEntryKinds(action)),(s,m)=>salesEntryGet(action,req,s,m,ctx.revalidateSession));
 if(arHistoryMaintenanceReads.has(action))return await readAtWorkspaceRevision(()=>snapshot(arHistoryMaintenanceKinds),(s,m)=>arHistoryMaintenanceGet(action,req,s,m));
 if(action==='delivery-dashboard-export')return await readAtWorkspaceRevision(workspaceDataSnapshot,(s,m)=>deliveryDashboardExport(req,s,m));
 const team=!!req.headers.get(businessTeamHeader)?.trim();
 const deskRead=deskReads.get(action);
 if(deskRead)return await readIeDesk(()=>snapshot(deskKinds(action,deskDirectoryReadKinds(req))),(s,m)=>deskRead(req,s,m));
 if(action==='ie-quote-library'){
  const kinds=ieQuoteLibraryKinds(req,[...deskDirectoryReadKinds(req),'ie_quote_source_profile']);
  return await readIeDesk(()=>snapshot(kinds),(s,m)=>ieQuoteLibrary(req,s,m));
 }
 if(action==='ie-production-bom'){
  const directory=deskDirectoryReadKinds(req);
  return await readIeDesk(()=>snapshot([...directory,'ie_production_bom','ie_quote_source_draft','ie_quote_source_profile']),(s,m)=>ieProductionBom(req,s,m));
 }
 if(action==='ie-quote-sources'||action==='ie-quote-legacy-download'){
  const directory=deskDirectoryReadKinds(req);
  const kinds=[...directory,'ie_quote','ie_quote_source_draft','ie_quote_source_artwork','ie_quote_source_profile','ie_legacy_workbook'];
  if(!new URL(req.url).searchParams.has('id'))kinds.push('ie_quote_source','ie_desk_color_order');
  return await readIeDesk(()=>snapshot(kinds),(s,m)=>ieQuoteSources(req,s,m,action==='ie-quote-legacy-download'));
 }
 if(action==='drawing-todos'){
  return await readAtWorkspaceRevision(()=>snapshot(team?teamDirectoryReadKinds:['member']),(s,m)=>drawingTodos(req,s,m));
 }
 if(action==='order-detail'){
  const id=orderReadId(req);
  return await readAtWorkspaceRevision(()=>snapshot(team?teamDirectoryReadKinds:['member']),(s,m)=>orderDetail(req,s,m,id));
 }
 if(action==='order-history'){
  const id=orderReadId(req);
  return await readAtWorkspaceRevision(workspaceDataSnapshot,(s,m)=>orderHistory(req,s,m,id));
 }
 if(action==='kingdee-supplier-catalog'||action==='kingdee-supplier-catalog-result'){
  const s=await kingdeeSupplierCatalogState(),m=await actor(s),response=(await kingdeeSupplierCatalogGet(action,req,s,m))!;
  response.headers.set('X-Workspace-Revision',String(s.revision));return response;
 }
 if(action==='kingdee-sync-result'||action==='kingdee-sync-ready'){
  const s=await kingdeeSyncState(),m=await actor(s),response=(await kingdeeSyncGet(action,req,s,m))!;
  response.headers.set('X-Workspace-Revision',String(s.revision));return response;
 }
 if(action==='kingdee-pending-data'&&!req.headers.get('X-Workspace-Team')?.trim()){
  const s=await kingdeeSyncState(),m=await actor(s);
  if(broad(m)||readsAllOrders(m)){
   const response=(await kingdeePendingGet(action,req,s,m))!;
   response.headers.set('X-Workspace-Revision',String(s.revision));return response;
  }
 }
 const params=new URL(req.url).searchParams;
 if(action==='ie-quotes'&&params.get('scope')==='tasks'){
  return await readIeDesk(()=>snapshot(['member','customer_account','customer_quote_access','ie_quote_policy']),ieQuoteTasks);
 }
 if(action==='quote-request-data'&&params.get('mine')==='1'&&params.get('summary')==='1'){
  return await readAtWorkspaceRevision(()=>snapshot(['member','ie_quote_policy','ar_access_grant']),quoteRequestTasks);
 }
 const readAction=scopedReadAction(action,params,team);
 const teamSummary=readAction==='business-team-data'&&params.get('scope')==='summary';
 if(readAction==='customer-directory-team'||teamSummary){
  return await readAtWorkspaceRevision(()=>directorySnapshot(scopedReadKinds[readAction],req,teamSummary),(s,m)=>workspaceRead(req,ctx,action,s,m));
 }
 if(readAction==='data'&&(params.get('includeAudit')!=='0'||params.get('deliveryDashboard')==='1'))return await readAtWorkspaceRevision(workspaceDataSnapshot,(s,m)=>workspaceRead(req,ctx,action,s,m));
 const s=indexReadState(readAction==='data'||currentReadActions.has(readAction)?await workspaceDataSnapshot():await snapshot(scopedReadKinds[readAction])),m=await actor(s);requireArAction(s,m,action);
 const response=await workspaceRead(req,ctx,action,s,m);
 response.headers.set('X-Workspace-Revision',String(s.revision));return response;
}catch(e){return failure(e);}}
async function workspaceRead(req:Request,ctx:Context,action:string,s:State,m:Member){
 if(action==='pmc-accessories-data')return json(await accessoryData(req,s,m));
 const mesDashboard=await mesDashboardGet(action,req,s,m);if(mesDashboard)return mesDashboard;
 const adminManagement=await adminManagementGet(action,req,s,m);if(adminManagement)return adminManagement;
 const tools=await workspaceToolsGet(action,req,s,m);if(tools)return tools;
 const cliAr=await arCliGet(action,req,s,m);if(cliAr)return cliAr;
 const production=await productionWorkspaceGet(action,req,s,m);if(production)return production;
 const salesSources=await salesOrderSourcesGet(action,req,s,m);if(salesSources)return salesSources;
 const colorFields=await salesColorFieldsGet(action,req,s,m);if(colorFields)return colorFields;
 const purchaseChange=await purchaseChangeGet(action,req,s,m);if(purchaseChange)return purchaseChange;
 const processChange=await processChangeGet(action,req,s,m);if(processChange)return processChange;
 const processWorkspace=await processWorkspaceGet(action,req,s,m);if(processWorkspace)return processWorkspace;
 const quoteRequest=await quoteRequestGet(action,req,s,m);if(quoteRequest)return quoteRequest;
 const fixedTools=await fixedDataToolsGet(action,req,s,m);if(fixedTools)return fixedTools;
 const planning=await planningControlGet(action,req,s,m);if(planning)return planning;
 const orderPiPayments=await arOrderPiPaymentsGet(action,req,s,m);if(orderPiPayments)return orderPiPayments;
 const orderPiFile=await arOrderPiFileGet(action,req,s,m);if(orderPiFile)return orderPiFile;
 const piStatement=await arPiStatementGet(action,req,s,m);if(piStatement)return piStatement;
 const orderPi=await arOrderPiGet(action,req,s,m);if(orderPi)return orderPi;
 const ar=await arWorkspaceGet(action,req,s,m);if(ar)return ar;
 const invoiceLedger=await arInvoiceLedgerGet(action,req,s,m);if(invoiceLedger)return invoiceLedger;
 const arProfiles=await arCustomerProfilesGet(action,req,s,m);if(arProfiles)return arProfiles;
 const arMaster=await arMasterLedgerGet(action,req,s,m);if(arMaster)return arMaster;
 const paymentTerms=await paymentTermsGet(action,req,s,m);if(paymentTerms)return paymentTerms;
 if(action==='business-team-data')return json(businessTeamData(s,m,new URL(req.url).searchParams.get('scope')==='summary'));
 const response=await workspaceGet(req,ctx,s,m);
 return await scopeBusinessTeamResponse(action,req,s,m,response);
}
export async function POST(req:Request,ctx:Context){try{
 sameOrigin(req);const {action}=await ctx.params;
 if(srmWrites.has(action)){
  const scope=action.startsWith('srm-')?'external':'internal';
  const s=indexReadState(await snapshot(srmKinds(scope,deskDirectoryReadKinds(req),action)));
  const m=await actor(s,scope);
  return await srmPost(action,req,s,scope==='internal'?requireIeDesk(s,m):m);
 }
 const deskWrite=deskWrites.get(action);
 if(deskWrite){
  const s=await snapshot(deskKinds(action,deskDirectoryReadKinds(req),true));
  return await deskWrite(req,s,requireIeDesk(s,await actor(s)));
 }
 if(action==='ie-quote-price-lookup'||action==='ie-quote-price-import'){
  const directory=req.headers.get(businessTeamHeader)?.trim()?teamDirectoryReadKinds:directoryContextReadKinds;
  const kinds=[...directory,'ie_quote_catalog'];
  if(action==='ie-quote-price-lookup'){
   kinds.push('ie_quote_prospect');
   const input:unknown=await req.json().catch(()=>null);
   return await readIeDesk(()=>snapshot(kinds),async(s,m)=>supplierPriceLookup(req,s,m,input));
  }
  const s=await snapshot(kinds);
  return await importSupplierPrices(req,s,requireIeDesk(s,await actor(s)));
 }
 if(action==='ie-quote-source-import'||action==='ie-quote-source-import-preview'){
  const directory=deskDirectoryReadKinds(req);
  const s=await snapshot([...directory,'ie_quote_source','ie_quote_source_profile','ie_quote_source_draft','ie_quote_source_artwork','ie_legacy_workbook']);
  return await importIeQuoteSources(req,s,requireIeDesk(s,await actor(s)),action==='ie-quote-source-import-preview');
 }
 if(action==='ie-production-bom-save'){
  const directory=deskDirectoryReadKinds(req);
  const s=await snapshot([...directory,'ie_production_bom','ie_quote_source_draft','ie_quote_source_profile']);
  return await saveIeProductionBom(req,s,requireIeDesk(s,await actor(s)));
 }
 if(action==='ie-quote-source-save'){
  const directory=deskDirectoryReadKinds(req);
  const s=await snapshot([...directory,'ie_quote','ie_quote_source_draft','ie_quote_source_artwork','ie_legacy_workbook','ie_quote_catalog','ie_quote_catalog_revision','ie_quote_source_profile','supplier']);
  return await saveIeQuoteSource(req,s,requireIeDesk(s,await actor(s)));
 }
 if(action==='ie-quote-source-preview'){
  const input:unknown=await req.json().catch(()=>{throw new AppError('来源试算输入格式无效。');});
  const directory=deskDirectoryReadKinds(req);
  return await readIeDesk(()=>snapshot([...directory,'ie_quote_source_profile']),(s,m)=>previewIeQuoteSource(req,s,m,input));
 }
 if(action==='ie-quote-preview'){
  const input:unknown=await req.json().catch(()=>{throw new AppError('试算输入格式无效。');});
  const directory=req.headers.get(businessTeamHeader)?.trim()?teamDirectoryReadKinds:directoryContextReadKinds;
  const kinds=[...directory,'ie_quote','ie_quote_attachment','ie_quote_catalog','ie_quote_catalog_revision','ie_material_name_catalog','ie_quote_tooling'];
  // 仅跨报价核对模具收费时需要历史发布版本。
  const tooling=(input as {tooling?:unknown}|null)?.tooling;
  if(Array.isArray(tooling)&&tooling.some(t=>t?.chargeMode==='charge'||t?.chargeMode==='included_in_batch'))kinds.push('ie_quote_revision');
  return await readIeDesk(()=>snapshot(kinds),(s,m)=>previewIeDraft(req,s,m,input));
 }
 if(action==='customer-directory-page'){
  const kinds=scopedReadKinds[req.headers.get(businessTeamHeader)?.trim()?action+'-team':action];
  const query:unknown=await req.json().catch(()=>{throw new AppError('客户清单查询格式无效。');});
  return await readAtWorkspaceRevision(()=>directorySnapshot(kinds,req),async(s,m)=>{
   const response=json(customerDirectoryPage(req,s,m,query));
   response.headers.set('Vary',businessTeamHeader);
   response.headers.set('Cache-Control','no-store');
   return response;
  });
 }
 if(action==='pmc-accessory-followup')return await saveAccessoryTracking(req);
 if(action==='mes-dashboard-refresh')return await mesDashboardPost(req,await actor(await snapshot(['member'])));
 if(action==='mes-admin-query')return await mesAdminPost(req);
 if(salesEntryWrites.has(action)){const s=await snapshot(salesEntryKinds(action,true));return await salesEntryPost(action,req,s,await actor(s),ctx.revalidateSession);}
 if(action===arHistoryMaintenanceWrite){const s=await snapshot(arHistoryMaintenanceKinds);return await arHistoryMaintenancePost(req,s,await actor(s));}
 let s=action==='kingdee-sync-run'?await kingdeeSyncState():action==='kingdee-supplier-catalog-sync'?await kingdeeSupplierCatalogState():await snapshot(action==='enroll'?['member']:undefined);
 if(action==='enroll'){await enroll(s);return json({ok:true});}
 const m=await actor(s);requireArAction(s,m,action);
 const catalog=await outsourcingCatalogPost(action,req,s,m);if(catalog)return catalog;
 const workbook=await outsourcingWorkbookPost(action,req,s,m);if(workbook)return workbook;
 const metal=await metalOutsourcingPost(action,req,s,m);if(metal)return metal;
 const kingdeeSupplierCatalog=await kingdeeSupplierCatalogPost(action,req,s,m);if(kingdeeSupplierCatalog)return kingdeeSupplierCatalog;
 const businessFollowup=await businessFollowupPost(action,req,s,m);if(businessFollowup)return businessFollowup;
 const production=await productionWorkspacePost(action,req,s,m);if(production)return production;
 const cliAr=await arCliPost(action,req,s,m);if(cliAr)return cliAr;
 const adminManagement=await adminManagementPost(action,req,s,m);if(adminManagement)return adminManagement;
 const tools=await workspaceToolsPost(action,req,s,m);if(tools)return tools;
 const kingdeeSales=await kingdeeSalesPost(action,req,s,m);if(kingdeeSales)return kingdeeSales;
 const salesSources=await salesOrderSourcesPost(action,req,s,m);if(salesSources)return salesSources;
 const colorFields=await salesColorFieldsPost(action,req,s,m);if(colorFields)return colorFields;
 if(action==='ie-material-names-import'||action==='quote-request-start')requireIeDesk(s,m);
 const materialNames=await ieMaterialNamesPost(action,req,s,m);if(materialNames)return materialNames;
 const materialLibrary=await acetateMaterialsPost(action,req,s,m);if(materialLibrary)return materialLibrary;
 const acetate=await acetateBomPost(action,req,s,m);if(acetate)return acetate;
 const purchaseChange=await purchaseChangePost(action,req,s,m);if(purchaseChange)return purchaseChange;
 const processChange=await processChangePost(action,req,s,m);if(processChange)return processChange;
 const processWorkspace=await processWorkspacePost(action,req,s,m);if(processWorkspace)return processWorkspace;
 const quoteRequest=await quoteRequestPost(action,req,s,m);if(quoteRequest)return quoteRequest;
 const fixedTools=await fixedDataToolsPost(action,req,s,m);if(fixedTools)return fixedTools;
 const planning=await planningControlPost(action,req,s,m);if(planning)return planning;
 const orderPiPayments=await arOrderPiPaymentsPost(action,req,s,m);if(orderPiPayments)return orderPiPayments;
 const orderPiFile=await arOrderPiFilePost(action,req,s,m);if(orderPiFile)return orderPiFile;
 const piStatement=await arPiStatementPost(action,req,s,m);if(piStatement)return piStatement;
 const orderPi=await arOrderPiPost(action,req,s,m);if(orderPi)return orderPi;
 const ar=await arWorkspacePost(action,req,s,m);if(ar)return ar;
 const invoiceLedger=await arInvoiceLedgerPost(action,req,s,m);if(invoiceLedger)return invoiceLedger;
 const arProfiles=await arCustomerProfilesPost(action,req,s,m);if(arProfiles)return arProfiles;
 const arMaster=await arMasterLedgerPost(action,req,s,m);if(arMaster)return arMaster;
 const paymentTerms=await paymentTermsPost(action,req,s,m);if(paymentTerms)return paymentTerms;
 const supplier=await finishedSupplierPost(action,req,s,m);if(supplier)return supplier;
 const kingdeeSync=await kingdeeSyncPost(action,req,s,m);if(kingdeeSync)return kingdeeSync;
 const pendingPurchase=await kingdeePendingPost(action,req,s,m);if(pendingPurchase)return pendingPurchase;
 const proofInbox=await proofInboxPost(action,req,s,m);if(proofInbox)return proofInbox;
 const handoffBusiness=await handoffBusinessPost(action,req,s,m);if(handoffBusiness)return handoffBusiness;
 const framework=await frameworkPost(action,req,s,m);if(framework)return framework;
 const customerWorkflow=await customerWorkflowPost(action,req,s,m);if(customerWorkflow)return customerWorkflow;
 const communication=await unifiedCommunicationPost(action,req,s,m);if(communication)return communication;
 const engineering=await engineeringDrawingPost(action,req,s,m);if(engineering)return engineering;
 const engineeringSop=await engineeringSopPost(action,req,s,m);if(engineeringSop)return engineeringSop;
 const projectFinance=await customerProjectFinancePost(action,req,s,m);if(projectFinance)return projectFinance;
 const followup=await customerProjectFollowupPost(action,req,s,m);if(followup)return followup;
 const collaboration=await projectCollaborationPost(action,req,s,m);if(collaboration)return collaboration;
 const projects=await customerProjectPost(action,req,s,m);if(projects)return projects;
 const drawingCorrection=await drawingCorrectionPost(action,req,s,m);if(drawingCorrection)return drawingCorrection;
 if(['ledger-edit','ledger-lifecycle','pack'].includes(action))assertLegacyFinishedMutation(s,action,await req.clone().json());
 const historicalPrice=await customerPriceArchivePost(action,req,s,m);if(historicalPrice)return historicalPrice;const ieQuotation=await ieQuotePost(action,req,s,m);if(ieQuotation)return ieQuotation;const quotePolicy=await customerQuotePolicyPost(action,req,s,m);if(quotePolicy)return quotePolicy;const quotation=await customerQuotePost(action,req,s,m);if(quotation)return quotation;const service=await serviceWorkspacePost(action,req,s,m);if(service)return service;if(['finance','programmer'].includes(m.role)&&action!=='export')throw new AppError('此角色仅可查询与导出授权报表，不能修改业务数据。',403);const operation=await operationPost(action,req,s,m);if(operation)return operation;
 if(['inspect','preview','attachment'].includes(action)){
  const form=await req.formData(),file=form.get('file');if(!(file instanceof File)||!file.size)throw new AppError('请选择非空文件。');if(file.size>10*1024*1024)throw new AppError('文件不能超过 10 MB。');
  const bytes=await file.arrayBuffer(),filename=file.name.replace(/[\\/\r\n]/g,'_').slice(0,180);
  if(action==='attachment'){
   const o=line(s,m,clean(form.get('lineId')));if(!allowedFields(m,o).length)throw new AppError('没有添加附件权限。',403);
   if(!/\.(pdf|xlsx|xls|csv|png|jpg|jpeg|webp|docx)$/i.test(filename))throw new AppError('附件支持 PDF、Excel、图片和 DOCX。');
   const item={id:newId('file'),kind:'attachment',lineId:o.id,filename,fileKey:newId('attachment'),actorId:m.id,actor:m.name,size:file.size,createdAt:now(),contentType:'application/octet-stream'};
   await publishWithNewObjects(bucket(),[{key:item.fileKey,bytes}],()=>commit(s.revision,[item,audit(m,item,null,'添加附件')]));return json({ok:true});
  }
  if(!['admin','pmc','clerk','sales'].includes(m.role))throw new AppError('权限受限：业务、客服、PMC 或管理员可上传订单表。',403);
  if(!/\.(xlsx|xls|csv)$/i.test(filename))throw new AppError('请上传 XLSX、XLS 或 CSV 工作表。');
  const book=openWorkbook(bytes),original=form.get('type')!=='mes'&&isOriginalLedger(book),sheetName=clean(form.get('sheet'))||(original?'动态表':book.SheetNames[0]),header=clean(form.get('header'))?Number(form.get('header')):(original?3:detectHeader(book,sheetName)),parsed=sheetRows(book,sheetName,header);
  if(action==='preview'&&original)throw new AppError('已识别度昂原版工作簿，请使用“度昂原版工作簿导入”，由系统自动分批。');
  if(action==='inspect')return json({format:original?'doon-ledger':'standard',sheets:book.SheetNames,sheet:sheetName,header,headers:parsed.headers,rowCount:parsed.body.length,mapping:suggestMapping(parsed.headers),sample:parsed.body.slice(0,3)});
  let map:Record<string,string>,lensMap:Record<string,string>;try{map=z.record(z.string().max(200)).parse(JSON.parse(clean(form.get('mapping'))||'{}'));lensMap=z.record(z.string().max(50)).parse(JSON.parse(clean(form.get('lensMapping'))||'{}'));}catch{throw new AppError('字段映射无效。');}
  const kind=form.get('type')==='mes'?'mes':'orders';
  const rows=kind==='mes'?await previewReports(s,m,book,sheetName,header,lensMap,filename):await previewOrders(s,m,book,sheetName,header,map,filename);
  const job={id:newId('import'),kind:'import',importType:kind,...(kind==='orders'?{writeContract:'workspace-orders-v1'}:{}),filename,hash:await sha(bytes),sheet:sheetName,header,mapping:map,lensMapping:lensMap,rows,actorId:m.id,actor:m.name,createdAt:now(),status:'待确认',fileKey:newId('source'),contentType:'application/octet-stream'};
  await publishWithNewObjects(bucket(),[{key:job.fileKey,bytes}],()=>commit(s.revision,[job]));return json(job);
 }
 const body=await req.json();
 if(action==='commit-import')return await commitImport(body,s,m);
 if(action==='edit-order'){
  const input=z.object({id:z.string(),version:z.number().int(),patch:z.record(z.unknown())}).parse(body),o=line(s,m,input.id),patch=validatePatch(input.patch),permitted=allowedFields(m,o);
  for(const k of Object.keys(patch))if(!permitted.includes(k))throw new AppError(`无权在线修改${fieldLabels[k]}；正式订单信息请从金蝶源单更正后导入。`,403);
  if(patch.ownerUsername&&!all(s,'member').some(u=>u.username===patch.ownerUsername&&u.active))throw new AppError('负责人必须是有效成员。');
  let base=o;if(o.version!==input.version){const revisions=all(s,'audit').filter(a=>a.lineId===o.id).flatMap(a=>[a.before,a.after]);base=revisions.find(x=>x?.kind==='order'&&x.version===input.version);if(!base)throw new AppError('原版本已过期，请刷新详情。',409);}
  const {next,conflicts}=mergeFields(o,base,patch);if(conflicts.length)throw new AppError(`以下字段已被修改：${conflicts.map(k=>fieldLabels[k]).join('、')}。请刷新详情并核对。`,409);
  if(requiresProductionGate(o,next))assertHandoffProductionGate(s,m,o);
  if(next.promiseConfirmed&&!next.promisedDate)throw new AppError('请先填写回复交期。');
  if(JSON.stringify({...next,version:0})===JSON.stringify({...o,version:0}))return json({ok:true,unchanged:true});
  Object.assign(next,{version:o.version+1,updatedAt:now(),updatedBy:m.name});const synced=syncFollowColumns(next);await commit(s.revision,[synced,audit(m,synced,o,'更新订单跟进')]);return json({ok:true});
 }
 if(action==='comment'){
  const input=z.object({lineId:z.string(),text:z.string().trim().min(1).max(3000),dueDate:z.string().default('')}).parse(body),o=line(s,m,input.lineId);if(!allowedFields(m,o).length&&!departmentColumns(m,o).length)throw new AppError('没有跟进权限。',403);
  const item={id:newId('comment'),kind:'comment',lineId:o.id,text:input.text,dueDate:normalizeField('plannedDate',input.dueDate),done:false,actorId:m.id,actor:m.name,createdAt:now()};await commit(s.revision,[item,audit(m,item,null,'添加跟进')]);return json({ok:true});
 }
 if(action==='task'){
  const input=z.object({id:z.string(),done:z.boolean()}).parse(body),item=s.records.find(r=>r.id===input.id&&r.kind==='comment');if(!item)throw new AppError('跟进事项不存在。');const o=line(s,m,item.lineId);if(!allowedFields(m,o).length&&!departmentColumns(m,o).length)throw new AppError('没有跟进权限。',403);const next={...item,done:input.done,completedBy:m.name,completedAt:now()};await commit(s.revision,[next,audit(m,next,item,'更新待办状态')]);return json({ok:true});
 }
 if(action==='member'){
  requireAdmin(m);const input=z.object({id:z.string().optional(),name:z.string().trim().min(1).max(100),email:z.string().email(),role:z.enum(roles),personnelType:z.enum(['internal','external']).optional(),supplierId:z.string().optional(),srmQuote:z.boolean().optional(),orderScope:z.enum(['all','assigned']).optional(),customers:z.array(z.string().trim().min(1).max(100)).max(1000),departments:z.array(z.enum(['pmc','titanium','outsourcing','plating','semifinished','plastic','finished','engineering','engineering_review'])).default([]),active:z.boolean()}).parse(body);
  const existing=input.id?s.records.find(r=>r.id===input.id&&r.kind==='member'):undefined;if(input.id&&!existing)throw new AppError('成员不存在。');
  if(existing?.active&&!input.active)await assertFrameworkMemberDisableAllowed(s,existing as Member);
  if((existing?.role==='supplier')!==(input.role==='supplier')&&existing)throw new AppError('供应商账号与员工账号不能互换角色，请分别建立账号。',403);
  input.personnelType??=personnelTypeOf(existing||input);
  if(input.role==='supplier'&&input.personnelType!=='external')throw new AppError('供应商账号必须为外部人员。');
  if(input.role==='supplier'){
   if(!existing)throw new AppError('请通过内网账号管理创建供应商账号。',403);
   input.supplierId=input.supplierId||existing.supplierId;
   if(input.supplierId!==existing.supplierId)throw new AppError('供应商账号不能更换所属供应商，请创建新账号。',403);
   if(input.active&&!all(s,'supplier').some(v=>v.id===input.supplierId&&v.active!==false))throw new AppError('所属供应商不存在或已停用。');
   input.orderScope='assigned';input.customers=[];input.departments=[];
  }else if(input.supplierId||input.srmQuote!==undefined)throw new AppError('仅供应商账号可绑定企业或设置报价权限。');
  if(existing?.owner&&(!input.active||input.role!=='admin'||email(input.email)!==existing.email))throw new AppError('初始管理员的角色、邮箱和启用状态不可在此更改。');
  if(existing&&email(input.email)!==existing.email)throw new AppError('已建立成员不能更换邮箱，请新增成员。');
  if(all(s,'member').some(u=>u.email===email(input.email)&&u.id!==existing?.id))throw new AppError('此邮箱已存在。');
  const item={...existing,...input,id:existing?.id||newId('member'),kind:'member',email:email(input.email),userId:existing?.userId||'',createdAt:existing?.createdAt||now()};await commit(s.revision,[item,audit(m,item,existing||null,'更新成员权限')]);return json({ok:true});
 }
 if(action==='match'){
  requirePMC(m);const input=z.object({reportId:z.string(),lineId:z.string(),version:z.number().int(),reason:z.string().trim().min(3).max(1000)}).parse(body),r=s.records.find(x=>x.id===input.reportId&&x.kind==='report');if(!r)throw new AppError('报工不存在。');if(r.version!==input.version)throw new AppError('报工版本已改变，请刷新。',409);const o=line(s,m,input.lineId);
  if([r.orderNo,r.drawing,r.color].map(clean).join('|').toUpperCase()!==[o.orderNo,o.drawing,o.color].map(clean).join('|').toUpperCase())throw new AppError('订单号、图号或圈色不符，不能强行关联。');
  const next={...r,lineId:o.id,lens:o.lens,version:r.version+1,updatedAt:now(),updatedBy:m.name};await commit(s.revision,[next,audit(m,next,r,'人工关联报工',input.reason)]);return json({ok:true});
 }
 if(action==='correction'){
  const input=z.object({reportId:z.string(),quantity:z.number().int().min(0).max(10000000),reason:z.string().trim().min(3).max(3000)}).parse(body),r=s.records.find(x=>x.id===input.reportId&&x.kind==='report');if(!r?.lineId)throw new AppError('请先关联订单再提交更正。');const o=line(s,m,r.lineId);if(!allowedFields(m,o).length)throw new AppError('没有更正申请权限。',403);if(r.quantity===input.quantity)throw new AppError('建议数量与当前数量相同。');
  const item={id:newId('correction'),kind:'correction',lineId:o.id,reportId:r.id,reportVersion:r.version,before:r.quantity,proposed:input.quantity,reason:input.reason,status:'待审核',actorId:m.id,actor:m.name,createdAt:now()};await commit(s.revision,[item,audit(m,item,null,'提交 MES 更正申请')]);return json({ok:true});
 }
 if(action==='review'){
  requirePMC(m);const input=z.object({id:z.string(),decision:z.enum(['approve','reject','verify']),note:z.string().trim().min(3).max(1000)}).parse(body),item=s.records.find(x=>x.id===input.id&&x.kind==='correction');if(!item)throw new AppError('更正申请不存在。');const r=s.records.find(x=>x.id===item.reportId&&x.kind==='report');
  if(input.decision==='verify'){if(item.status!=='待 MES 人工处理')throw new AppError('此申请尚未进入 MES 处理阶段。');if(!r||r.version<=item.reportVersion||r.quantity!==item.proposed||!validApproval(r as Report))throw new AppError('导入报工尚未与建议值一致且通过审批。请在 MES 更正后重新导入，不能直接标记完成。');}
  else{if(item.status!=='待审核')throw new AppError('此申请已审核，请刷新。',409);if(input.decision==='approve'&&r?.version!==item.reportVersion)throw new AppError('报工已发生变化，请重新核对并提交申请。',409);}
  const next={...item,status:input.decision==='approve'?'待 MES 人工处理':input.decision==='reject'?'已驳回':'导出回读已核验',reviewer:m.name,reviewedAt:now(),reviewNote:input.note};await commit(s.revision,[next,audit(m,next,item,'审核 / 核验 MES 更正')]);return json({ok:true});
 }
 if(action==='export'){
  const input=z.object({type:z.enum(['working','summary','customer','completion','progress']),filters:z.record(z.string()).default({})}).parse(body);
  const allReports=all(s,'report') as Report[],orders=filterBusinessTeamRows(s,filterOrders(visible(s,m),allReports,m,input.filters),input.filters.businessTeamId||''),ids=new Set(orders.map(o=>o.id));const exportId=newId('export'),createdAt=now();
  let rows:Record<string,any>[],title:string;
  if(input.type==='completion'){
   title='包装完工明细';rows=allReports.filter(r=>ids.has(r.lineId)&&validApproval(r)&&(!input.filters.from||r.reportedAt.slice(0,10)>=input.filters.from)&&(!input.filters.to||r.reportedAt.slice(0,10)<=input.filters.to)).map(r=>{const o=orders.find(o=>o.id===r.lineId)!;return {'客户':o.customer,'订单号':o.orderNo,'产品类型':productTypeOf(o),'图纸编号':o.drawing,'色号':o.color,'镜片类型':o.lens,'交货批次':o.batch,'报工编号':r.nativeId||r.id,'工单号':r.workOrder,'良品数':r.quantity,'报工时间':r.reportedAt,'审批状态':r.approval,'来源文件':r.source,'数据截止时间':createdAt};});
  }else if(input.type==='customer'||input.type==='progress'){
   title=input.type==='customer'?'客户交期回复表':'客户订单进度表';rows=orders.map(o=>({'客户':o.customer,'客户 PO':o.customerPO,'订单号':o.orderNo,'产品类型':productTypeOf(o),'图纸编号':o.drawing,'色号':o.color,'镜片类型':o.lens,'交货批次':o.batch,'订单数量':o.quantity,'客户要求交期':o.requestedDate,'已确认回复交期':o.promiseConfirmed?o.promisedDate:'待确认','包装完成数量':packed(o,allReports),'包装入仓数量':warehouse(o)??'未记录','剩余数量':Math.max(0,balance(o,allReports)??o.quantity),'分批交货安排':o.arrangement,'对客备注':o.customerNote,'数据截止时间':createdAt,'回复版本':exportId}));
  }else if(input.type==='working'){
   if(['viewer','finance','programmer'].includes(m.role))throw new AppError('此角色可导出查询报表，不能导出可回传工作表。',403);
   title='订单工作表';rows=orders.map(o=>({...Object.fromEntries(fields.map(([k,l])=>[l,k==='promiseConfirmed'?(o[k]?'是':'否'):k==='productType'?productTypeOf(o):o[k]])),...orderExportExtras(o),'_明细编号':o.id,'_版本':o.version,'_导出批次':exportId}));
  }else{title='订单进度汇总';rows=orders.map(o=>({'订单号':o.orderNo,'客户':o.customer,'产品类型':productTypeOf(o),'图纸编号':o.drawing,'色号':o.color,'镜片类型':o.lens,'交货批次':o.batch,'负责人登录名':o.ownerUsername,'订单数量':o.quantity,'包装完成数量':packed(o,allReports),'包装入仓数量':warehouse(o)??'未记录','剩余数量':Math.max(0,balance(o,allReports)??o.quantity),'状态':o.ledger?currentStage(o):progress(o,allReports),'客户要求交期':o.requestedDate,'数据截止时间':createdAt}));}
  const bytes=makeWorkbook(rows,title,rows.length?undefined:['当前筛选无数据']),filename=`${title}_${createdAt.slice(0,10)}.xlsx`,fileKey=newId('exportfile');
  const record={id:exportId,kind:'export',reportType:input.type,filename,fileKey,actorId:m.id,actor:m.name,createdAt,filters:input.filters,count:rows.length,hash:await sha(bytes),size:bytes.byteLength,orderIds:orders.map(o=>o.id),lines:input.type==='working'?orders:[],revision:s.revision};
  await publishWithNewObjects(bucket(),[{key:fileKey,bytes}],()=>commit(s.revision,[record]));
  const exported=fileResponse(bytes,filename);exported.headers.set('X-Workspace-Export-Id',exportId);exported.headers.set('X-Workspace-Export-Sha256',await sha(bytes));return exported;
 }
 throw new AppError('接口不存在。',404);
}catch(e){if(e instanceof z.ZodError)return json({error:'提交内容格式不正确，请检查必填项、邮箱和数值。'},400);return failure(e);}}
