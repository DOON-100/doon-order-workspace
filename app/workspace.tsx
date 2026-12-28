'use client';
import {ArAuthorizationBoundary} from './ar-authorization-boundary';
import type {ArModuleAccess} from '@/lib/ar-module-access';
import {useExcelColumnFilters} from './excel-table';
import {BusinessFollowupProvider,BusinessFollowupSlot} from './business-followup-panel';
import {AccessNotice,PanelBoundary} from './access-notice';
import {BusinessTeamBar,BusinessTeamProvider,type BusinessTeamCatalog} from './business-team-context';
import {setBusinessTeamScope} from './business-team-client';
import {workspaceReadQueue,setWorkspaceReadRevision,workspaceFetch} from './workspace-read-queue';
import {workspaceQueryPolicy,refreshWorkspaceQueries} from './workspace-query-policy';
import {panels,prepareWorkspaceView} from './workspace-routes';
import {canOpenIeDesk,showIeDeskEntry} from './ie-desk-access';
import {notify} from './ui-feedback';
import {customerDirectoryStart} from './customer-directory-start';
import {savedWorkspaceTeam,usesNavigationData,verifyWorkspaceIdentity,type WorkspaceStart} from './workspace-start';
const {Dashboard,ArchivePanel,DepartmentPanel,ImportsPanel,LossPanel,PmcPanel,PmcDashboardPanel,PmcAccessoriesPanel,CustomerDirectoryPanel,CustomerFollowupQueue,CustomerProjectPanel,ArRedesignPreviewPanel,PaymentTermsPanel,PersonalTasksPanel,CustomerProjectPersonalPanel,KingdeePendingDashboardPanel,SalesOrderEntryPanel,CustomerPriceArchivePanel,MesPanel,MesDashboardPanel,MembersPanel,ReportsPanel,MetricCards,MetricDetails,IeQuotePanel,UnifiedCommunicationPanel,HandoffSettingsPanel}=panels;
import type {MetricKey} from '@/lib/metric-details';
import type {DeliveryDateEvidence} from '@/lib/delivery-date-evidence';
import {canEditDeliveryMonth,readsAllOrders} from '@/lib/domain';
import {deliveryMonthLabel,deliveryMonthOf,pmcOrderColumnRestriction} from '@/lib/pmc';
import {canUseFixedDataTools} from '@/lib/fixed-data-tools-access';
import {canViewMesDashboard,isMesAdminPage} from '@/lib/mes-admin-pages';
import {lazy,Suspense,useState,useMemo,useEffect,useRef,useCallback} from 'react';
import {WorkspacePageLoading,WorkspaceDialogLoading} from './workspace-panel-loading';
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query';
import {useReactTable,getCoreRowModel,getSortedRowModel,getPaginationRowModel,flexRender,type CellContext,type ColumnDef,type SortingState,type VisibilityState} from '@tanstack/react-table';
import {LayoutGrid,ClipboardList,UploadCloud,Factory,FileBarChart2,Users,Search,Plus,ArrowUpRight,RefreshCw,Download,SlidersHorizontal,ArrowDownUp,X,BriefcaseBusiness,Headphones,ContactRound,Languages,FileText,PanelLeftClose,PanelLeftOpen,Check} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {CompanyLogo} from '@/components/company-logo';
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {SidebarProvider,Sidebar} from '@/components/ui/sidebar';
import {DropdownMenu,DropdownMenuContent,DropdownMenuCheckboxItem,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {Progress} from '@/components/ui/progress';
import {Input,Choice,Empty,request,type Act} from './ui';
const ReceivingPanel=lazy(()=>import('./supplier-panel').then(module=>({default:module.SupplierPanel})));
import {active,warehouse,currentStage,matchesOrderSearch,normalizeOwnerLabel,orderOwnerDisplay,ownerLabel,balance} from '@/lib/ledger';
const FinishedSupplierPanel=lazy(()=>import('./finished-supplier-panel').then(module=>({default:module.FinishedSupplierPanel})));
const CollaborationPanel=lazy(()=>import('./collaboration-panel').then(module=>({default:module.CollaborationPanel})));
const ServiceWorkspacePanel=lazy(()=>import('./service-workspace-panel').then(module=>({default:module.ServiceWorkspacePanel})));
const EngineeringDepartmentPanel=lazy(()=>import('./engineering-department-panel').then(module=>({default:module.EngineeringDepartmentPanel})));
import {clientId} from '@/lib/client-id';
const FrameworkWorkbench=lazy(()=>import('./framework-panel').then(module=>({default:module.FrameworkWorkbench})));
const FrameworkRulesPanel=lazy(()=>import('./framework-panel').then(module=>({default:module.FrameworkRulesPanel})));
import {handoffNavigation,memberWorkspaceNavigation,existingBusinessTools,isHandoffDocumentView,workspacePrimaryView,readWorkspaceContext,departmentNavigationContext,resolveWorkspaceRoute,ieDeskHref,type WorkspaceNavigationContext} from '@/lib/handoff-navigation';
import {DepartmentFrame} from './department-frame';
const ProductionPlanningPanel=lazy(()=>import('./production-planning-panel').then(module=>({default:module.ProductionPlanningPanel})));
const PlanningControlPanel=lazy(()=>import('./planning-control-panel').then(module=>({default:module.PlanningControlPanel})));
import {DepartmentWorkspaceNavigation,QuoteDeskLinkDialog} from './department-workspace-navigation';
import {departmentWorkspaceNavigation,departmentWorkspaceBreadcrumb} from '@/lib/department-workspace-navigation';
const ProcessWorkspacePanel=lazy(()=>import('./process-workspace-panel').then(module=>({default:module.ProcessWorkspacePanel})));
const RfqWorkspacePanel=lazy(()=>import('./rfq-workspace-panel').then(module=>({default:module.RfqWorkspacePanel})));
const QuoteRequestTasksPanel=lazy(()=>import('./quote-tasks-panel').then(module=>({default:module.QuoteRequestTasksPanel})));
const BusinessProcessPanel=lazy(()=>import('./business-process-panel').then(module=>({default:module.BusinessProcessPanel})));
import {PRODUCTION_PLANNING_ID,PRODUCTION_PLANNING_TITLE,isProductionPlanningView} from '@/lib/production-planning';
import {SUPPLIER_WORKSPACE_ID,isSupplierWorkspaceView,supplierWorkspaceTitle,canSeeSupplierWorkspace} from '@/lib/supplier-workspace';
const KingdeePendingPanel=lazy(()=>import('./kingdee-pending-panel').then(module=>({default:module.KingdeePendingPanel})));
const SupplierOperationsPanel=lazy(()=>import('./supplier-operations-panel').then(module=>({default:module.SupplierOperationsPanel})));
const HandoffOrderHub=lazy(()=>import('./handoff-order-hub').then(module=>({default:module.HandoffOrderHub})));
const HandoffBusinessPanel=lazy(()=>import('./handoff-business-panel').then(module=>({default:module.HandoffBusinessPanel})));
const BusinessToolsPanel=lazy(()=>import('./business-tools-panel').then(module=>({default:module.BusinessToolsPanel})));
const HandoffChannelPanel=lazy(()=>import('./handoff-framework-panel').then(module=>({default:module.HandoffChannelPanel})));
import {Mail,MessageCircle,MessagesSquare,BookOpen,Package,Truck,DraftingCompass,Files,FileCheck2,Settings2,FolderOpen,PackageCheck} from 'lucide-react';
import './styles/handoff-shell.css';
const AcetateMaterialsPanel=lazy(()=>import('./acetate-materials-panel').then(module=>({default:module.AcetateMaterialsPanel})));
const FactoryOrderPanel=lazy(()=>import('./factory-order-panel').then(module=>({default:module.FactoryOrderPanel})));
const KingdeeSalesPanel=lazy(()=>import('./kingdee-sales-panel').then(module=>({default:module.KingdeeSalesPanel})));
const CustomerQuotePanel=lazy(()=>import('./customer-quote-panel').then(module=>({default:module.CustomerQuotePanel})));
const CustomerQuoteEngineeringPanel=lazy(()=>import('./customer-quote-engineering-panel'));
const CustomerSrmHistoryPanel=lazy(()=>import('./customer-srm-history-panel'));
const IeQuoteTasksPanel=lazy(()=>import('./quote-tasks-panel').then(module=>({default:module.IeQuoteTasksPanel})));
import {lossBalance,type LossRecord} from '@/lib/losses';
const DetailPanel=lazy(()=>import('./detail-panel').then(module=>({default:module.DetailPanel})));
import {packed,productTypeOf,progress,roleLabels,type Member,type Order,type Report,type Entity,type CustomerAccount,type Role,type PersonnelType} from '@/lib/domain';
export type Data={arModuleAccess?:ArModuleAccess;collaborationAssignments?:Array<{customerId:string;orderKeys:string[];sales:boolean;service:boolean;pmc:boolean}>;customerQuoteAccess?:boolean;canUseSalesEntry?:boolean;ieQuoteAccess?:boolean;ieDeskAccess?:boolean;quoteAuthorizedCustomerIds?:string[];customerAccounts?:CustomerAccount[];collaborationTemplates?:Entity[];losses?:LossRecord[];suppliers?:Entity[];supplierQuotes?:Entity[];supplierFollowups?:Entity[];me:Member;orders:Order[];reports:Report[];members:Member[];comments:Entity[];corrections:Entity[];attachments:Entity[];imports:Entity[];audits:Entity[];exports:Entity[];ledgerImports:Entity[];outsource:Entity[];receipts:Entity[];revision:number;asOf:string;deliveryDateEvidence?:Record<string,DeliveryDateEvidence>};
type Props={start?:WorkspaceStart;identity:{id:string;name:string;email:string;role?:Role;personnelType?:PersonnelType}|null;signInUrl:string;initialView?:string;accountControls?:React.ReactNode;AccountPanel?:React.ComponentType<{data:Data;act:Act;busy:boolean;onDirtyChange?:(dirty:boolean)=>void}>;MaintenancePanel?:React.ComponentType<{data:Data}>};
type ProjectAssignmentIntent={projectId:string;key:string};
type ProjectAssignmentProps={projectAssignmentIntent:ProjectAssignmentIntent|null;setProjectAssignmentIntent:React.Dispatch<React.SetStateAction<ProjectAssignmentIntent|null>>};
const deliveryMonthColumnId='extra:'+deliveryMonthLabel;
type DeliveryMonthChange={id:string;version:number;value:string};
function DeliveryMonthCell({order,value,disabled,save}:{order:Order;value:string;disabled:boolean;save:(change:DeliveryMonthChange)=>Promise<unknown>}){
 const [edit,setEdit]=useState<(DeliveryMonthChange&{originalValue:string})|null>(null);
 const [saving,setSaving]=useState(false);
 const commit=async()=>{
  if(disabled||saving||!edit||edit.id!==order.id)return;
  if(edit.value.trim()===edit.originalValue){setEdit(null);return;}
  setSaving(true);
  try{
   await save({id:edit.id,version:edit.version,value:edit.value});
   setEdit(null);
  }catch{
  }finally{setSaving(false);}
 };
 if(disabled)return <span className="text-sm tabular-nums text-slate-700">{value||'—'}</span>;
 if(!edit||edit.id!==order.id)return <button type="button" className="m-0 border-0 bg-transparent p-0 text-left text-sm tabular-nums text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" title="点击修改交期月" aria-label={`${order.orderNo} 当前交期月 ${value||'未填写'}，点击修改`} onClick={()=>setEdit({id:order.id,version:order.version,value,originalValue:value})}>{value||'—'}</button>;
 return <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white p-1 shadow-sm">
  <Input autoFocus aria-label={`${order.orderNo} 交期月`} className="h-7 w-24 px-2 text-sm tabular-nums" value={edit.value} disabled={saving} placeholder="26-12" onChange={event=>setEdit({...edit,value:event.target.value})} onKeyDown={event=>{
   if(event.nativeEvent.isComposing)return;
   if(event.key==='Enter'){event.preventDefault();void commit();}
   else if(event.key==='Escape'){event.preventDefault();setEdit(null);}
  }}/>
  <button type="button" className="inline-flex size-7 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50" aria-label="保存交期月" title="保存" disabled={saving} onClick={()=>void commit()}><Check className="size-4" aria-hidden="true"/></button>
  <button type="button" className="inline-flex size-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-50" aria-label="取消修改交期月" title="取消" disabled={saving} onClick={()=>setEdit(null)}><X className="size-4" aria-hidden="true"/></button>
 </div>;
}
const navigation=[{id:PRODUCTION_PLANNING_ID,label:PRODUCTION_PLANNING_TITLE,group:'工作空间'},...handoffNavigation,...existingBusinessTools,{id:'documents',label:'文本与单据处理',group:'工作区'},{id:'payment-terms',label:'公司付款条件库',group:'客户业务'}];
const navIcons={home:LayoutGrid,mail:Mail,message:MessageCircle,messages:MessagesSquare,customer:ContactRound,project:FolderOpen,orders:Package,document:FileCheck2,engineering:DraftingCompass,production:ClipboardList,shipment:PackageCheck,truck:Truck,finance:Files,book:BookOpen,settings:Settings2,business:BriefcaseBusiness,chart:FileBarChart2,text:FileText,support:Headphones,languages:Languages,people:Users,factory:Factory,upload:UploadCloud,sliders:SlidersHorizontal};
export default function Workspace(props:Props){return <BusinessScopedWorkspace key={props.identity?.id||'guest'} {...props}/>;}
function BusinessScopedWorkspace(props:Props){
 const storageKey='doon-business-team:'+String(props.identity?.id||'guest');
 const [teamId,setTeamId]=useState(()=>savedWorkspaceTeam(props.identity?.id||'guest'));
 const [projectAssignmentIntent,setProjectAssignmentIntent]=useState<ProjectAssignmentIntent|null>(null);
 setBusinessTeamScope(teamId);
 workspaceReadQueue.setScope(String(props.identity?.id||'guest')+':'+teamId);
 const changeTeam=(id:string)=>{try{sessionStorage.setItem(storageKey,id);}catch{}setBusinessTeamScope(id);setTeamId(id);};
 return <ScopedWorkspace key={String(props.identity?.id)+':'+teamId} {...props} teamId={teamId} onTeamChange={changeTeam} projectAssignmentIntent={projectAssignmentIntent} setProjectAssignmentIntent={setProjectAssignmentIntent}/>;
}
function ScopedWorkspace(props:Props&ProjectAssignmentProps&{teamId:string;onTeamChange:(id:string)=>void}){
 const [client]=useState(()=>new QueryClient({defaultOptions:{queries:workspaceQueryPolicy,mutations:{retry:false}}}));
 useEffect(()=>()=>workspaceReadQueue.clear(),[]);
 return <QueryClientProvider client={client}><Surface {...props} initialView={typeof location==='undefined'?props.initialView:location.pathname.slice(1)||'workbench'}/></QueryClientProvider>;
}
const CompanyGlossaryDialog=lazy(()=>import('./sales-order-entry-history').then(({CompanyGlossaryDialog})=>({default:CompanyGlossaryDialog})));
function GlossaryMenu(){
 const [open,setOpen]=useState(false);
 return <div className="lan-account-actions">
  <Button variant="ghost" size="sm" onClick={()=>setOpen(true)}><BookOpen/>开单词库</Button>
  {open&&<Suspense fallback={<span role="status">正在打开词库…</span>}><CompanyGlossaryDialog close={()=>setOpen(false)}/></Suspense>}
 </div>;
}
function Surface({start:entry,identity,signInUrl,initialView='workbench',accountControls,AccountPanel,MaintenancePanel,teamId,onTeamChange,projectAssignmentIntent,setProjectAssignmentIntent}:Props&ProjectAssignmentProps&{teamId:string;onTeamChange:(id:string)=>void}){
 const [narrowNavigation,setNarrowNavigation]=useState(false),[mobileNavigationOpen,setMobileNavigationOpen]=useState(false);
 const [railCollapsed,setRailCollapsed]=useState(false);
 useEffect(()=>{const media=window.matchMedia('(max-width: 760px)');const sync=()=>{setNarrowNavigation(media.matches);setMobileNavigationOpen(false);};sync();media.addEventListener('change',sync);try{setRailCollapsed(localStorage.getItem('doon-navigation-collapsed')==='true');}catch{}return()=>media.removeEventListener('change',sync);},[]);
 const navigationCollapsed=!narrowNavigation&&railCollapsed;
 const navigationExpanded=narrowNavigation?mobileNavigationOpen:!railCollapsed;
 const navigationHidden=narrowNavigation&&!mobileNavigationOpen;
 const toggleNavigation=()=>{if(narrowNavigation)setMobileNavigationOpen(value=>!value);else{const next=!railCollapsed;try{localStorage.setItem('doon-navigation-collapsed',String(next));}catch{}setRailCollapsed(next);}};
 const agentStudioUrl=identity&&identity.personnelType==='internal'&&identity.role!=='supplier'?'/studio/':undefined;
 useEffect(()=>{if(!narrowNavigation||!mobileNavigationOpen)return;const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMobileNavigationOpen(false);document.getElementById('workspace-navigation-toggle')?.focus();}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[narrowNavigation,mobileNavigationOpen]);
 const [metric,setMetric]=useState<MetricKey|null>(null);
 const [initialRoute]=useState(()=>resolveWorkspaceRoute(
  identity&&identity.role!=='supplier'&&['workbench','login'].includes(initialView)?'personal-tasks':initialView,
  typeof location==='undefined'?{}:readWorkspaceContext(location.search),
 ));
 const [navigationContext,setNavigationContext]=useState<WorkspaceNavigationContext>(initialRoute.context);
 const navigationContextRef=useRef(navigationContext);navigationContextRef.current=navigationContext;
 const cache=useQueryClient(),[view,changeView]=useState(initialRoute.view),[q,setQ]=useState(''),[customer,setCustomer]=useState(''),[owner,setOwner]=useState(''),[status,setStatus]=useState(''),[notice,setNotice]=useState<{text:string;error:boolean}|null>(null),[selected,setSelected]=useState<Order|null>(null),[sorting,setSorting]=useState<SortingState>([]),[columnChoices,setVisibility]=useState<VisibilityState>({[deliveryMonthColumnId]:false}),[busy,setBusy]=useState(false),[reportType,setReportType]=useState('customer');
 const [linkedOrder,setLinkedOrder]=useState<{id:string;page:string}|null>(null);
 const linkedOrderTrigger=useRef<HTMLButtonElement|null>(null);
 const [evidenceDirty,setEvidenceDirty]=useState(false);
 const [pmcDirty,setPmcDirty]=useState(false),[supplierDirty,setSupplierDirty]=useState(false),[supplierScheduleDirty,setSupplierScheduleDirty]=useState(false),pageDirty=pmcDirty||supplierDirty||supplierScheduleDirty||evidenceDirty,pmcDirtyRef=useRef(false),landingApplied=useRef(false),currentViewRef=useRef(view);pmcDirtyRef.current=pageDirty;currentViewRef.current=view;
 const personalDirtyChanged=useCallback((value:boolean)=>{pmcDirtyRef.current=value;setPmcDirty(value);},[]);
 useEffect(()=>{if(!pageDirty)setNotice(n=>n?.text.startsWith('当前页面还有')?null:n);},[pageDirty]);
 useEffect(()=>{const pop=()=>{if(pmcDirtyRef.current){const params=new URLSearchParams(navigationContextRef.current as Record<string,string>);history.pushState({},'','/'+currentViewRef.current+(params.size?'?'+params.toString():''));setNotice({text:'当前页面还有未保存内容，请先处理后再离开。',error:true});return;}setProjectAssignmentIntent(null);const route=resolveWorkspaceRoute(location.pathname.slice(1)||'workbench',readWorkspaceContext(location.search));setNavigationContext(route.context);changeView(route.view);};addEventListener('popstate',pop);return()=>removeEventListener('popstate',pop);},[]);
 const changeTeam=(id:string)=>{if(id===teamId)return;if(selected||linkedOrder||metric){setNotice({text:'请先完成或关闭当前详情，再切换工作组。',error:true});return;}if(pmcDirtyRef.current||busy){setNotice({text:'当前页面还有未保存内容或正在处理的操作，请完成后再切换工作组。',error:true});return;}setProjectAssignmentIntent(null);history.replaceState({},'',location.pathname);onTeamChange(id);};
 const openProjectInTeam=(projectId:string,targetTeamId:string,arrangeNext=false)=>{pmcDirtyRef.current=false;setPmcDirty(false);const context:WorkspaceNavigationContext={projectId,tab:'directory'};setProjectAssignmentIntent(arrangeNext?{projectId,key:clientId()}:null);setNavigationContext(context);changeView('customer-projects');history.replaceState({},'','/customer-projects?'+new URLSearchParams(context as Record<string,string>));onTeamChange(targetTeamId);};
 const clearProjectContext=()=>{const {projectId:_projectId,recordId:_recordId,tab:_tab,customerId:_customerId,...context}=navigationContext;setProjectAssignmentIntent(null);setNavigationContext(context);const params=new URLSearchParams(context as Record<string,string>);history.replaceState({},'',location.pathname+(params.size?'?'+params.toString():''));};
 const mesLedgerTab=navigationContext.tab==='reports'?'reports':undefined;
 const mesTopic=isMesAdminPage(view);
 const mesView=mesTopic||view==='mes-dashboard';
 const readPage=view+':'+JSON.stringify(navigationContext);
 workspaceReadQueue.setPage(readPage);
 // 原生会话已经关联在职成员。未关联成员的入口仍需先办理加入。
 const enrolled=useRef(!!identity?.role);
 const start=entry?.matches(identity?.id||'',teamId,readPage)?entry:undefined;
 useEffect(()=>{
  if(entry!==start)entry?.clear();
  return ()=>start?.clear();
 },[entry,start]);
 const navigationOnly=usesNavigationData(view);
 const dataScope=view==='customers'?'customer-directory':navigationOnly?'navigation':view==='imports'?'imports':view==='dashboard'?'delivery-dashboard':'full';
 const dataPath={
  'customer-directory':'data?scope=customer-directory',
  navigation:'data?scope=navigation',
  imports:'data?includeAudit=0&scope=imports',
  'delivery-dashboard':'data?includeAudit=0&deliveryDashboard=1',
  full:'data?includeAudit=0',
 }[dataScope];
 const directoryStart=useMemo(()=>view==='customers'?(start?.directory??customerDirectoryStart()):undefined,[view,start]);
 const query=useQuery<Data>({queryKey:['workspace',dataScope],enabled:!!identity,initialData:()=>start?.ready(),queryFn:async({signal})=>{
  if(!enrolled.current){await request('enroll',{}, {signal});enrolled.current=true;}
  const current=start?.take(signal);
  if(!current&&directoryStart&&!cache.getQueryData(['workspace',dataScope]))directoryStart.load(signal);
  try{
   if(current)return await current;
   const result:Data=await request(dataPath,undefined,{signal});
   if(identity?.role)verifyWorkspaceIdentity(result,identity.id,identity.role);
   return result;
  }
  catch(error){start?.clear();directoryStart?.clear();throw error;}
 }});
 const linkedOrderId=linkedOrder?.page===readPage?linkedOrder.id:undefined;
 useEffect(()=>{setLinkedOrder(null);linkedOrderTrigger.current=null;},[readPage]);
 const closeLinkedOrder=()=>{
  setLinkedOrder(null);
  const trigger=linkedOrderTrigger.current;linkedOrderTrigger.current=null;
  if(trigger)requestAnimationFrame(()=>{if(trigger.isConnected)trigger.focus();});
 };
 const openLinkedOrder=(id:string,trigger?:HTMLButtonElement)=>{
  if(trigger)linkedOrderTrigger.current=trigger;
  setLinkedOrder({id,page:readPage});
 };
 const orderDetailQuery=useQuery<Pick<Data,'orders'|'reports'|'comments'|'corrections'|'attachments'|'losses'|'revision'>&Partial<Pick<Data,'me'|'members'>>>({
  queryKey:['workspace','order-detail',identity?.id,linkedOrderId],enabled:!!identity&&!!linkedOrderId,
  queryFn:({signal})=>request('order-detail?id='+encodeURIComponent(linkedOrderId!),undefined,{signal}),gcTime:0,refetchOnMount:'always',
 });
 const data=query.data,me=data?.me;
 const ieDeskAccess=canOpenIeDesk(data);
 const ieDeskBlocked=view==='ie-quotes'&&!ieDeskAccess;
 const [deskLink,setDeskLink]=useState('');
 useEffect(()=>{
  if(!ieDeskAccess){setDeskLink('');return;}
  if(view!=='ie-quotes')return;
  const href=ieDeskHref(navigationContext);
  if(location.pathname+location.search!==href)history.replaceState(history.state,'',href+location.hash);
 },[view,navigationContext,ieDeskAccess]);
 const setView=useCallback((requested:string,requestedContext:WorkspaceNavigationContext={})=>{
  const {view:v,context}=resolveWorkspaceRoute(requested,requestedContext);
  if(v==='ie-quotes'&&!ieDeskAccess){
   notify.error('未授权','当前账号无权进入工程部报价工作台。');
   return;
  }
  if(v==='ie-quotes'&&view!=='ie-quotes'){
   const href=ieDeskHref(context);
   setDeskLink(href);
   window.open(href,'_blank','noopener,noreferrer');
   return;
  }
  if(pmcDirtyRef.current&&(v!==view||JSON.stringify(context)!==JSON.stringify(navigationContextRef.current))){
   setNotice({text:'当前页面还有未保存内容，请先保存或处理冲突，再离开。',error:true});
   return;
  }
  setProjectAssignmentIntent(null);setNavigationContext(context);changeView(v);
  const params=new URLSearchParams();
  for(const [k,value] of Object.entries(context))if(value&&value.length<=160)params.set(k,value);
  history.pushState({},'',(v==='workbench'?'/':'/'+v)+(params.size?'?'+params.toString():''));
 },[view,setProjectAssignmentIntent,ieDeskAccess]);
 const openTask=(destination:string,context?:WorkspaceNavigationContext)=>{
  if(pmcDirtyRef.current)return;
  setView(destination,context);
  if(teamId&&['customer-projects','ar-workspace'].includes(destination))onTeamChange('');
 };
 const openPackagingHistory=()=>setView('mes',{tab:'history'});
 const needsCatalog=!ieDeskBlocked&&!mesTopic&&!['personal-tasks','completed','losses','department','imports'].includes(view);
 const teamSummary=view==='customers';
 const teamQuery=useQuery<BusinessTeamCatalog>({
  queryKey:teamSummary?['business-team-catalog',identity?.id,'summary']:['business-team-catalog',identity?.id],
  enabled:!!identity&&!query.isPending&&needsCatalog,
  queryFn:({signal})=>request(teamSummary?'business-team-data?scope=summary':'business-team-data',undefined,{signal}),
 });
 const showsOrders=['orders','mine','reports'].includes(view);
 const orders=useMemo(()=>showsOrders?(data?.orders||[]).filter(active):[],[data?.orders,showsOrders]),reports=data?.reports||[];
 const mesAllowed=canViewMesDashboard(me);
 useEffect(()=>{if(identity&&(!mesView||mesAllowed))prepareWorkspaceView(view);},[identity?.id,view,mesView,mesAllowed]);
 const orderDetail=orderDetailQuery.isError?undefined:orderDetailQuery.data;
 const linkedDetailOrder=orderDetail?.orders.find(order=>order.id===linkedOrderId);
 const linkedDetailData=data&&orderDetail?{...data,...orderDetail}:undefined;
 useEffect(()=>{if(data)setWorkspaceReadRevision(data.revision);},[data?.revision]);
 const isArView=['ar-workspace','payment-terms','project-finance','service-receivables','finance-documents'].includes(view);
 const arCatalog=isArView&&!data?.arModuleAccess?.admin&&teamQuery.data?{...teamQuery.data,teams:teamQuery.data.teams.filter(t=>data?.arModuleAccess?.teamIds.includes(t.id))}:teamQuery.data;
 const openedOrderContext=useRef('');
 useEffect(()=>{if(!data)return;const key=[me?.id,view,navigationContext.orderId,navigationContext.recordId,navigationContext.tab].join(':');if(openedOrderContext.current!==key){openedOrderContext.current=key;const canOpen=['orders','mine','sales','pmc-handoff','department','losses','dashboard','completed','mes'].includes(view);setSelected(canOpen&&navigationContext.orderId?data.orders.find(o=>o.id===navigationContext.orderId)||null:null);}else setSelected(current=>current&&!data.orders.some(o=>o.id===current.id)?null:current);},[data,me?.id,view,navigationContext.orderId,navigationContext.recordId,navigationContext.tab]);
 useEffect(()=>{if(!me||landingApplied.current)return;landingApplied.current=true;if(me.role!=='supplier'&&['workbench','login'].includes(initialView)){changeView('personal-tasks');history.replaceState({},'','/personal-tasks');}},[me,initialView]);
 const previousPage=useRef(view);
 useEffect(()=>{
  if(!me)return;
  if(view!==previousPage.current)window.scrollTo({top:0,behavior:'instant'});
  previousPage.current=view;
  if(view==='personal-tasks')return;
  const target=document.querySelector(`[data-nav-id="${view}"]`);
  if(!target)return;
  // 避免在表头和工具栏刚挂载时强制全页布局。
  const frame=requestAnimationFrame(()=>target.scrollIntoView({block:'nearest'}));
  return ()=>cancelAnimationFrame(frame);
 },[view,me?.id]);
 const action=useCallback<Act>(async(name,body)=>{setBusy(true);try{const result=await request(name,body);await cache.invalidateQueries({queryKey:['workspace']});setNotice({text:name==='commit-import'?`已合并 ${result.count||0} 条记录。`:name==='preview'?'差异预览已生成，请核对后提交。':'已保存。',error:false});return result;}catch(e){setNotice({text:(e as Error).message,error:true});throw e;}finally{setBusy(false);}},[cache]);
 const filters={q,customer,owner,status,mine:view==='mine'?'1':''};
 const baseOrders=useMemo(()=>['orders','mine','reports'].includes(view)?orders.filter(o=>(view!=='mine'||!!me?.username&&o.ownerUsername===me.username)&&matchesOrderSearch(o,q)&&(!customer||o.customer===customer)&&(!owner||ownerLabel(o)===owner)&&(!status||(status==='unfinished'?(balance(o,reports)??o.quantity)>0:status==='packed'?(balance(o,reports)??o.quantity)<=0:!!o.requestedDate&&o.requestedDate<new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})&&(balance(o,reports)??o.quantity)>0))):[],[orders,reports,me,view,q,customer,owner,status]);
 const displayOwner=(o:Order)=>orderOwnerDisplay(o,o.ownerUsername&&data?.members.find(m=>m.username===o.ownerUsername)?.name);
 const extraValue=(o:Order,key:string)=>{
  const value=o.extra[key]||'';
  return key==='B · 跟单员'||key==='跟单员'?normalizeOwnerLabel(value):value;
 };
 const extraKeys=useMemo(()=>[...new Set(orders.flatMap(o=>Object.keys(o.extra||{})))].filter(key=>key!==deliveryMonthLabel),[orders]);
 const hiddenExtras=useMemo<VisibilityState>(()=>Object.fromEntries(extraKeys.map(k=>['extra:'+k,false])),[extraKeys]);
 const visibility=useMemo(()=>({...hiddenExtras,...columnChoices}),[hiddenExtras,columnChoices]);
 const mayEditDeliveryMonth=canEditDeliveryMonth(me);
 const renderDeliveryMonth=useCallback(({row}:CellContext<Order,unknown>)=>{
  const order=row.original;
  return <DeliveryMonthCell order={order} value={deliveryMonthOf(order)} disabled={!mayEditDeliveryMonth||!!pmcOrderColumnRestriction(order,'V')} save={change=>action('pmc-save',{changes:[{...change,col:'V'}]})}/>;
 },[action,mayEditDeliveryMonth]);
 const columns=useMemo<ColumnDef<Order>[]>(()=>[
  {accessorKey:'orderNo',header:'订单 / 客户',size:205,cell:({row})=><button className="text-link" onClick={()=>setSelected(row.original)}><span className="order-id">{row.original.orderNo}</span><span className="subline">{row.original.customer}{row.original.customerPO?' · '+row.original.customerPO:''}</span></button>},
  {accessorKey:'drawing',header:'图纸编号',size:140,cell:({row})=><><b>{row.original.drawing}</b><span className="subline">{row.original.batch||'未分批'}</span></>},
  {id:'productType',header:'产品类型',size:125,accessorFn:o=>productTypeOf(o)||'未填写',cell:({getValue})=><b>{String(getValue())}</b>},
  {id:'colorLens',header:'色号 · 镜片',size:158,accessorFn:o=>o.color+' · '+o.lens},
  {id:'owner',header:'负责人',size:145,accessorFn:displayOwner},
  {accessorKey:'quantity',header:'订单数量',size:110,cell:({getValue})=><b>{Number(getValue()).toLocaleString()}</b>},
  {id:'packed',header:'包装入仓',size:143,accessorFn:o=>warehouse(o)??packed(o,reports),cell:({row})=><div><b>{(warehouse(row.original)??packed(row.original,reports)).toLocaleString()}</b><span className="muted"> / {row.original.quantity.toLocaleString()}</span><Progress className="h-1.5 mt-2 w-24" value={row.original.quantity?Math.min(100,100*(warehouse(row.original)??packed(row.original,reports))/row.original.quantity):0}/></div>},
  {id:'balance',header:'出货欠数',size:110,accessorFn:o=>balance(o,reports),cell:({row})=><b className={(balance(row.original,reports)??0)>0?'text-orange-700':''}>{balance(row.original,reports)?.toLocaleString()??'待核对'}</b>},
  {id:'loss',header:'确认损耗（工序合计）',size:175,accessorFn:o=>lossBalance(data?.losses||[],o.id),cell:({row})=><span>{data?.losses?.some(r=>r.lineId===row.original.id)?<b className="text-orange-700">{lossBalance(data.losses,row.original.id).toLocaleString()}</b>:'未确认'}</span>},
  {accessorKey:'plannedDate',header:'PMC 排期',size:130},
  {accessorKey:'notes',header:'状态备注 / 跟进',size:230,cell:({getValue})=><span className="wrap">{String(getValue()||'—')}</span>},
  {accessorKey:'requestedDate',header:'客户要求交期',size:140,cell:({getValue})=>String(getValue()||'待确认')},
  {id:'promise',header:'回复交期',size:140,accessorFn:o=>o.promiseConfirmed?o.promisedDate:'待确认'},
  {id:'progress',header:'当前进度',size:180,accessorFn:o=>o.ledger?currentStage(o):progress(o,reports),cell:({row})=><span className={'pill '+((warehouse(row.original)??packed(row.original,reports))>row.original.quantity?'red':(warehouse(row.original)??packed(row.original,reports))>0?'green':'blue')}>{row.original.ledger?currentStage(row.original):progress(row.original,reports)}</span>},
  {id:deliveryMonthColumnId,header:deliveryMonthLabel,accessorFn:deliveryMonthOf,size:220,cell:renderDeliveryMonth},
  ...extraKeys.map(k=>({id:'extra:'+k,header:k,accessorFn:(o:Order)=>extraValue(o,k),size:170})),
 ],[reports,data?.members,data?.losses,extraKeys,renderDeliveryMonth]);
 const visibleColumnKeys=columns.map(column=>column.id||('accessorKey' in column?String(column.accessorKey):'')).filter(key=>visibility[key]!==false);
 const orderFilterValues=useCallback((o:Order)=>visibleColumnKeys.map(key=>{
  switch(key){
   case 'orderNo':return [o.orderNo,o.customer,o.customerPO].filter(Boolean).join(' · ');
   case 'drawing':return [o.drawing,o.batch||'未分批'].join(' · ');
   case 'productType':return productTypeOf(o)||'未填写';
   case 'colorLens':return o.color+' · '+o.lens;
   case 'owner':return displayOwner(o);
   case 'quantity':return o.quantity.toLocaleString();
   case 'packed':return `${(warehouse(o)??packed(o,reports)).toLocaleString()} / ${o.quantity.toLocaleString()}`;
   case 'balance':return balance(o,reports)?.toLocaleString()??'待核对';
   case 'loss':return data?.losses?.some(r=>r.lineId===o.id)?lossBalance(data.losses,o.id).toLocaleString():'未确认';
   case 'plannedDate':return o.plannedDate;
   case 'notes':return o.notes||'—';
   case 'requestedDate':return o.requestedDate||'待确认';
   case 'promise':return o.promiseConfirmed?o.promisedDate:'待确认';
   case 'progress':return o.ledger?currentStage(o):progress(o,reports);
   case deliveryMonthColumnId:return deliveryMonthOf(o);
   default:return key.startsWith('extra:')?extraValue(o,key.slice(6)):'';
  }
 }),[visibleColumnKeys.join('|'),reports,data?.members,data?.losses]);
 const columnModel=useExcelColumnFilters(baseOrders,orderFilterValues),filtered=columnModel.rows;
 const visibleColumnKey=visibleColumnKeys.join('|');
 useEffect(()=>columnModel.clearFilters(),[visibleColumnKey,view,me?.id]);
 const table=useReactTable({data:filtered,columns,getRowId:order=>order.id,state:{sorting,columnVisibility:visibility},onSortingChange:setSorting,onColumnVisibilityChange:next=>setVisibility(previous=>typeof next==='function'?next({...hiddenExtras,...previous}):next),getCoreRowModel:getCoreRowModel(),getSortedRowModel:getSortedRowModel(),getPaginationRowModel:getPaginationRowModel(),columnResizeMode:'onChange',initialState:{pagination:{pageSize:20}}});
 async function exportFile(type:string,additional:Record<string,string>={}){setBusy(true);try{const res=await workspaceFetch('/api/workspace/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,filters:{...filters,...additional,businessTeamId:teamId}})});if(!res.ok)throw new Error(((await res.json()) as any).error);const blob=await res.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=decodeURIComponent(res.headers.get('Content-Disposition')?.split("UTF-8''")[1]||'订单报表.xlsx');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);await cache.invalidateQueries({queryKey:['workspace']});setNotice({text:'报表已生成，已发起下载。也可在报表中心下载该版本。',error:false});}catch(e){setNotice({text:(e as Error).message,error:true});}finally{setBusy(false);}}
 const toolsRef=useRef({data,filtered,setView,setQ,view});toolsRef.current={data,filtered,setView,setQ,view};
 useEffect(()=>{const ctx=(document as any).modelContext;if(!ctx?.registerTool)return;const lifecycle=new AbortController();const tools=[{name:'read_visible_orders',title:'读取当前筛选订单',description:'读取当前页面授权且筛选后的订单；不修改数据。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},execute:(input:any)=>{if(!input||Object.keys(input).length)throw new Error('不接受参数');if(!['orders','mine','reports'].includes(toolsRef.current.view))throw new Error('请先打开动态订单总表或我的订单，再读取当前筛选明细。');return {orders:toolsRef.current.filtered.map(o=>({id:o.id,orderNo:o.orderNo,customer:o.customer,drawing:o.drawing,quantity:o.quantity})),count:toolsRef.current.filtered.length};}},{name:'filter_order_workspace',title:'筛选订单工作空间',description:'打开订单总表并设置搜索词，仅改变可见筛选，不写入业务数据。',inputSchema:{type:'object',properties:{query:{type:'string',maxLength:100}},required:['query'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute:async(input:any)=>{if(typeof input?.query!=='string'||input.query.length>100||Object.keys(input).some(k=>k!=='query'))throw new Error('query 必须是最多 100 字的字符串');toolsRef.current.setQ(input.query);toolsRef.current.setView('orders');await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));return {view:'orders',query:input.query};}}];for(const tool of tools)Promise.resolve(ctx.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{});return()=>lifecycle.abort();},[]);
 const visibleNavigation=memberWorkspaceNavigation(me).filter(item=>(!['customer-quotes','customer-price-archive'].includes(item.id)||data?.customerQuoteAccess===true)&&(item.id!=='sales-order-entry'||data?.canUseSalesEntry===true)&&(item.id!=='ie-quotes'||showIeDeskEntry(me))&&(item.id!=='maintenance'||!!MaintenancePanel&&!!me&&['admin','programmer'].includes(me.role))),primaryView=workspacePrimaryView(view),activeNavigation=visibleNavigation.some(n=>n.id===view)?view:primaryView,currentNavigation=visibleNavigation.find(n=>n.id===view)||handoffNavigation.find(n=>n.id===primaryView)||navigation.find(n=>n.id===view),departmentNavigation=departmentWorkspaceNavigation(visibleNavigation,me),departmentBreadcrumb=departmentWorkspaceBreadcrumb(departmentNavigation,view,navigationContext,activeNavigation),title=view==='mes'?'历史包装报工':departmentBreadcrumb?.label||supplierWorkspaceTitle(view)||currentNavigation?.label||'工作台',isFrameworkView=['business-process','process-workspace','sales-order-entry','customer-followup-queue'].includes(view)||isSupplierWorkspaceView(view)||view===PRODUCTION_PLANNING_ID||!isProductionPlanningView(view)&&handoffNavigation.some(n=>n.id===primaryView),pending=view==='mine'?data?.comments.filter(c=>c.dueDate&&!c.done&&orders.find(o=>o.id===c.lineId)?.ownerUsername===me?.username)||[]:[];
 const [refreshing,setRefreshing]=useState(false);
 const refreshWorkspace=async()=>{
  if(refreshing||busy||pageDirty)return;
  setRefreshing(true);
  try{
   await refreshWorkspaceQueries(cache,()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
  }catch(e){setNotice({text:(e as Error).message||'刷新未完成，请重试。',error:true});}finally{setRefreshing(false);}
 };
 if(view==='ie-quotes'&&identity&&!data&&!query.isError)return <WorkspacePageLoading/>;
 if(view==='ie-quotes'&&ieDeskAccess&&identity&&data){
  return <BusinessTeamProvider value={{teamId,changeTeam,catalog:arCatalog}}>
   <PanelBoundary key={view} onBack={()=>setView('workbench')}>
    {query.isError&&<div role="alert" className="error notice">共享数据刷新失败。<Button variant="outline" onClick={()=>query.refetch()}>重试刷新</Button></div>}
    {notice&&<div role="status" className="notice">{notice.text}<Button variant="ghost" onClick={()=>setNotice(null)}>关闭提示</Button></div>}
    <Suspense fallback={<WorkspacePageLoading/>}>
     <IeQuotePanel data={data} onDirtyChange={setPmcDirty} initialContext={navigationContext} onNavigate={setView}/>
    </Suspense>
   </PanelBoundary>
  </BusinessTeamProvider>;
 }
 return <BusinessTeamProvider value={{teamId,changeTeam,catalog:arCatalog}}><SidebarProvider className="workspace handoff-shell" data-framework-view={isFrameworkView} data-navigation-collapsed={navigationCollapsed} data-navigation-drawer={narrowNavigation&&mobileNavigationOpen}><Sidebar collapsible="none" className="rail" id="workspace-navigation" aria-hidden={navigationHidden} inert={navigationHidden}><div className="brand"><div className="brand-logo"><CompanyLogo/></div><span>度昂业务中台</span></div><DepartmentWorkspaceNavigation items={visibleNavigation} member={me} ieDeskAccess={ieDeskAccess} view={view} activeView={activeNavigation} icons={navIcons} onNavigate={(target,context)=>{setView(target,target==='personal-tasks'?{}:context);if(narrowNavigation)setMobileNavigationOpen(false);}} context={navigationContext} collapsed={navigationCollapsed} agentStudioUrl={agentStudioUrl}/><div className="rail-bottom">{accountControls?<Popover><PopoverTrigger asChild><button type="button" className="account account-trigger" aria-label="账号菜单"><span className="avatar">{me?.name.slice(0,1)||'访'}</span><div><b title={identity?.email}>{me?.name||identity?.name||'尚未登录'}</b><span>{me?roleLabels[me.role]:'登录后协作'}</span></div></button></PopoverTrigger><PopoverContent side="top" align="start" sideOffset={8} className="account-popover"><div className="account-popover-head"><b>{me?.name||identity?.name||'当前账号'}</b><span>{me?roleLabels[me.role]:'访客'}</span></div>{view!=='sales-order-entry'&&identity?.personnelType==='internal'&&identity.role!=='supplier'&&<GlossaryMenu key={identity.id}/>}{accountControls}</PopoverContent></Popover>:<div className="account"><span className="avatar">{me?.name.slice(0,1)||'访'}</span><div><b title={identity?.email}>{me?.name||identity?.name||'尚未登录'}</b><span>{me?roleLabels[me.role]:'登录后协作'}</span></div></div>}</div></Sidebar>{narrowNavigation&&mobileNavigationOpen&&<button type="button" className="navigation-backdrop" aria-label="关闭导航遮罩" onClick={()=>setMobileNavigationOpen(false)}/>}<div className="main"><header className="topbar"><button id="workspace-navigation-toggle" className="workspace-navigation-toggle" type="button" aria-controls="workspace-navigation" aria-expanded={navigationExpanded} aria-label={navigationExpanded?'收起导航栏':'展开导航栏'} title={navigationExpanded?'收起导航栏':'展开导航栏'} onClick={toggleNavigation}>{navigationExpanded?<PanelLeftClose size={19}/>:<PanelLeftOpen size={19}/>}</button><div className="production-planning-breadcrumb"><span>{departmentBreadcrumb?.departmentLabel||currentNavigation?.group||'工作区'}</span><span>/</span><b>{title}</b></div><div className="topbar-account">{identity&&!ieDeskBlocked&&(view==='mes-dashboard'&&mesAllowed||['customer-projects','customers','customer-followup-queue','customer-quotes','sales-order-entry','customer-price-archive','kingdee-sales','communications','documents','mail','whatsapp','service-workspace','production-shipments','logistics-waybills','shipment-followups','ar-workspace','project-finance','service-receivables','finance-documents','orders','mine','reports','engineering-drawings','engineering-materials','ie-quotes','business-process','process-workspace','pmc-handoff'].includes(view))&&(!['ar-workspace','project-finance','service-receivables','finance-documents'].includes(view)||data?.arModuleAccess?.allowed)&&<BusinessTeamBar compact teamId={teamId} changeTeam={changeTeam} catalog={arCatalog} allowUngrouped={view!=='sales-order-entry'&&(!isArView||!!data?.arModuleAccess?.admin)} loading={teamQuery.isPending} error={teamQuery.isError} onRetry={()=>void teamQuery.refetch()} disabled={busy}/>}{identity&&<Button variant="outline" size="sm" disabled={busy||pageDirty||refreshing} onClick={()=>void refreshWorkspace()}>{refreshing?'正在刷新…':'刷新共享资料'}</Button>}</div></header><main className="content"><div className="heading"><div><p className="eyebrow">ORDER WORKSPACE</p><h1>{title}</h1><p className="subtitle">{view==='business-process'?'从客户需求到交付、收款与客诉闭环，按部门交接和工序展开。':view==='process-workspace'?'记录责任人、期限、依据和异常，跟进每一道工序的交接。':isSupplierWorkspaceView(view)?'采购、供应商交期、物料与外协，在同一处跟进。':view==='planning-control'?'按生产计划九个场景核对方案、数量、期限与依据。':mesTopic?'全厂 MES 数据 · 只读':view==='mes-dashboard'?'独立查看 MES 工单、工序、排产与报工来源。':view==='pmc-accessories'?'按销售明细跟进配件生产和交付，各单位单独统计。':view==='pmc-dashboard'?'实时汇总 PMC 排期总表的交期健康、工序瓶颈、齐料进度与逾期预警。':view==='ar-workspace'?'按组管理应收、回款与客户贡献。':view==='payment-terms'?'指定业务负责人授权后，供客户责任清单和 PI 选择。':view==='personal-tasks'?'我的跨部门待办、跟进回复与项目反馈。':view==='ie-quotes'?'结构分析、逐项核价、生产复核，再由业务定价并交总经理批准。':view==='engineering-drawings'?'需求、画图、审批和交接，在同一张表中跟进。':view==='customer-quotes'?'查看工程核价和销售报价，核对中英文单据后再对客。':view==='mine'?'我负责的明细与待办，直接更新到总表。':'订单、生产进度和客户交期，在同一处跟进。'}</p></div><div className="actions" style={mesView||isSupplierWorkspaceView(view)||['business-process','process-workspace','planning-control','pmc-dashboard','pmc-accessories','ar-workspace','payment-terms','personal-tasks','customers','customer-followup-queue','ie-quotes','sales-order-entry','engineering-drawings','workbench','communications','documents','mail','whatsapp','business-rules'].includes(view)?{display:'none'}:undefined}><Button variant="outline" disabled={busy} onClick={()=>['mine','orders'].includes(view)?void exportFile(me&&['viewer','finance','programmer'].includes(me.role)?'summary':'working'):setView('reports')}><Download/>导出报表</Button>{me&&['admin','pmc','clerk','sales'].includes(me.role)&&<Button onClick={()=>setView('imports')}><Plus/>上传订单表</Button>}</div></div>
 {query.isError&&data&&<div className="error notice" role="alert"><span>刷新共享数据失败，当前显示上次读取的内容。未保存编辑仍保留；保存时将重新检查权限和版本。{(query.error as Error).message}</span><Button variant="outline" onClick={()=>query.refetch()}>重试刷新</Button></div>}
 {notice&&<div role={notice.error?'alert':'status'} className={notice.error?'error notice':'success notice'}><span>{notice.text}</span><Button variant="ghost" size="icon" aria-label="关闭提示" onClick={()=>setNotice(null)}><X/></Button></div>}
 {!identity?<section className="panel"><Empty title="登录你的协作工作空间" detail="订单仅向获授权成员开放。"><Button asChild><a href={signInUrl} target="_top">登录并进入</a></Button></Empty></section>:query.isError&&!data?<section className="panel"><Empty title="暂时无法加载工作空间" detail={(query.error as Error).message}><Button onClick={()=>query.refetch()}>重新加载</Button></Empty></section>:!data?<div className="workspace-loading-state" role="status" aria-label="正在加载"><span className="workspace-spinner"/></div>:
 ieDeskBlocked?<section className="panel" role="status"><Empty title="未授权" detail="当前账号无权进入工程部报价工作台。"/></section>:
 <PanelBoundary key={view} onBack={()=>setView('workbench')}><BusinessFollowupProvider module={view} identityKey={data.me.id} enabled={!mesView&&!['settings','members','maintenance','workbench','business-rules','business-tools','ar-workspace','payment-terms','customer-followup-queue','pmc-dashboard','pmc-accessories','supplier-pending-dashboard'].includes(view)} onDirtyChange={setEvidenceDirty}><DepartmentFrame view={view} context={navigationContext} data={data} onNavigate={setView}><Suspense key={view} fallback={<WorkspacePageLoading/>}>
 {view==='business-process'&&<BusinessProcessPanel data={data} onNavigate={setView} initialContext={navigationContext}/>}
 {view==='process-workspace'&&((navigationContext.tab||'rfq')==='rfq'?<RfqWorkspacePanel data={data} initialContext={navigationContext} onDirtyChange={personalDirtyChanged} onNavigate={setView}/>:<ProcessWorkspacePanel key={navigationContext.tab} data={data} initialContext={navigationContext} onDirtyChange={personalDirtyChanged} onNavigate={setView}/>)}
 {view===PRODUCTION_PLANNING_ID&&<ProductionPlanningPanel data={data} onNavigate={setView}/>}
 {isSupplierWorkspaceView(view)&&(canSeeSupplierWorkspace(data.me)?(view==='supplier-pending-dashboard'?<KingdeePendingDashboardPanel data={data} onNavigate={setView} onDirtyChange={personalDirtyChanged}/>:view===SUPPLIER_WORKSPACE_ID||view==='supplier-pending'?<KingdeePendingPanel overview={view===SUPPLIER_WORKSPACE_ID} onNavigate={setView} onDirtyChange={personalDirtyChanged}/>:<SupplierOperationsPanel view={view} data={data} act={action} busy={busy} openOrder={setSelected} onDirtyChange={personalDirtyChanged} onNavigate={setView}/>):<AccessNotice me={data.me} title="暂无供应商工作台访问权限" detail="请使用当前账号授权的工作空间。"/>)}
 {view==='planning-control'&&<PlanningControlPanel data={data} onNavigate={setView} onDirtyChange={personalDirtyChanged} initialContext={navigationContext}/>}
 {['communications','documents','customer-quotes','customer-price-archive'].includes(view)&&<nav className="handoff-subtabs" aria-label="统一沟通模式"><button aria-current={view==='communications'?'page':undefined} onClick={()=>{if(view!=='communications')setView('communications',departmentNavigationContext(navigationContext));}}>消息沟通</button><button aria-current={view!=='communications'?'page':undefined} onClick={()=>{if(view==='communications')setView('documents',departmentNavigationContext(navigationContext));}}>文本与单据处理</button></nav>}
 {['orders','mine','reports'].includes(view)&&<MetricCards data={data} onOpen={setMetric}/>}
 {(view==='orders'||view==='mine')&&<><div className="intake-banner"><span className="banner-icon"><UploadCloud/></span><div><b>{orders.length?'多人跟进同一份订单':'查看共享订单'}</b><p>{orders.length?'点击“刷新共享资料”获取最新数据。包装入仓按原表工序维护；各部门只录入自己负责的字段。':'资料统一保存在公司主机；如没有可见订单，请检查账号的查看范围。'}</p></div><Button variant="ghost" onClick={()=>setView('imports')}>上传与更新 <ArrowUpRight/></Button></div>{view==='mine'&&pending.length>0&&<section className="panel section-pad mb-5"><h2 className="section-title">待跟进 · {pending.length} 项</h2>{pending.map(c=><div className="source-line" key={c.id}><button className="text-link" onClick={()=>setSelected(orders.find(o=>o.id===c.lineId)||null)}>{c.text}</button><span>{c.dueDate}</span></div>)}</section>}</>}
 {['orders','mine','reports'].includes(view)&&<div className="filterbar no-print"><div className="search"><Search size={17}/><Input value={q} onChange={e=>setQ(e.target.value)} placeholder="搜索订单、客户、图纸编号" aria-label="搜索订单"/></div><Choice label="客户筛选" value={customer} onChange={setCustomer} options={[{value:'',label:'全部客户'},...[...new Set(orders.map(o=>o.customer))].map(v=>({value:v,label:v}))]}/><Choice label="负责人筛选" value={owner} onChange={setOwner} options={[{value:'',label:'全部负责人'},...[...new Set(orders.map(ownerLabel))].map(v=>({value:v,label:v}))]}/><Choice label="进度筛选" value={status} onChange={setStatus} options={[{value:'',label:'全部进度'},{value:'unfinished',label:'包装未足量'},{value:'packed',label:'包装已足量'},{value:'late',label:'交期已逾期'}]}/><Button variant="ghost" onClick={()=>{setQ('');setCustomer('');setOwner('');setStatus('');}}>重置</Button></div>}
 {['orders','mine'].includes(view)&&<section className="panel"><div className="panel-tools"><b>{view==='mine'?'我负责的订单':'订单明细'} <span className="muted">{filtered.length} 条</span></b><span className="muted ml-auto">点击订单查看详情 · 表头下拉筛选 · 拖动表头边缘调整列宽</span><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline"><SlidersHorizontal size={16}/>显示列</Button></DropdownMenuTrigger><DropdownMenuContent className="max-h-80 overflow-y-auto">{table.getAllLeafColumns().filter(c=>c.id!=='orderNo').map(c=><DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={v=>c.toggleVisibility(!!v)}>{String(c.columnDef.header)}</DropdownMenuCheckboxItem>)}</DropdownMenuContent></DropdownMenu><Button variant="outline" size="icon" title="刷新订单" aria-label="刷新订单" onClick={()=>query.refetch()}><RefreshCw className={query.isFetching?'animate-spin':''}/></Button></div><div className="order-table"><Table filterModel={columnModel} style={{width:table.getTotalSize()}}><TableHeader>{table.getHeaderGroups().map(hg=><TableRow key={hg.id}>{hg.headers.map(h=><TableHead key={h.id} style={{width:h.getSize(),position:'relative'}}><Button variant="ghost" size="sm" onClick={h.column.getToggleSortingHandler()}>{flexRender(h.column.columnDef.header,h.getContext())}{h.column.getIsSorted()?h.column.getIsSorted()==='asc'?' ↑':' ↓':<ArrowDownUp size={12}/>}</Button><div onMouseDown={h.getResizeHandler()} onTouchStart={h.getResizeHandler()} className="resizer" aria-hidden="true"/></TableHead>)}</TableRow>)}</TableHeader><TableBody>{table.getRowModel().rows.length?table.getRowModel().rows.map(row=><TableRow key={row.id}>{row.getVisibleCells().map(cell=><TableCell key={cell.id} style={{width:cell.column.getSize()}}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</TableCell>)}</TableRow>):<TableRow><TableCell colSpan={table.getVisibleLeafColumns().length}><Empty title={orders.length?'没有符合筛选的订单':'暂无可查看的在制订单'} detail={orders.length?'调整客户、负责人或进度筛选后再试。':readsAllOrders(data.me)?'如总表尚未建立，请由 PMC 导入原始工作簿；已完成订单可在档案页查询。':'当前账号按客户或负责人限制查看。请联系管理员分配客户、负责人或总表查看范围，无需重复上传。'}/></TableCell></TableRow>}</TableBody></Table></div><div className="table-footer"><span>共 {filtered.length} 条明细 · 第 {table.getState().pagination.pageIndex+1} / {Math.max(1,table.getPageCount())} 页</span><div className="flex gap-2"><Button variant="outline" size="sm" onClick={()=>exportFile('working')} disabled={busy||!filtered.length||me?.role==='viewer'||me?.role==='finance'||me?.role==='programmer'}><Download/>按上方条件导出工作表</Button><Button variant="outline" size="sm" disabled={!table.getCanPreviousPage()} onClick={()=>table.previousPage()}>上一页</Button><Button variant="outline" size="sm" disabled={!table.getCanNextPage()} onClick={()=>table.nextPage()}>下一页</Button></div></div></section>}
 {view==='dashboard'&&<Dashboard data={data} act={action} busy={busy} openOrder={setSelected}/>}
 {view==='sales'&&<CollaborationPanel side="sales" data={data} act={action} busy={busy} openOrder={setSelected}/>}
 {view==='personal-tasks'&&ieDeskAccess&&<Suspense fallback={<p className="muted" role="status">正在读取工程报价和询价待办…</p>}>
  <IeQuoteTasksPanel data={data} onNavigate={setView}/>
  <QuoteRequestTasksPanel data={data} onNavigate={setView}/>
 </Suspense>}
 {view==='customer-quotes'&&(navigationContext.tab==='suppliers'?
  <CustomerSrmHistoryPanel key={JSON.stringify([data.me.id,teamId,data.revision])} team={teamId}
    openDocuments={()=>setView('customer-quotes',{tab:'documents'})}/>:
  <>
   <div className="row-actions mb-3 no-print">
    {navigationContext.customerId||navigationContext.recordId||navigationContext.tab==='documents'||navigationContext.tab==='ie-source'?
     <Button variant="outline" size="sm" onClick={()=>setView('customer-quotes')}>销售报价汇总</Button>:
     <Button variant="outline" size="sm" onClick={()=>setView('customer-quotes',{tab:'documents'})}>对客报价单</Button>}
   </div>
   {!navigationContext.customerId&&!navigationContext.recordId&&navigationContext.tab!=='documents'&&navigationContext.tab!=='ie-source'&&
    <CustomerQuoteEngineeringPanel key={JSON.stringify([data.me.id,teamId,data.revision])} team={teamId} openDesk={ieDeskAccess?setView:undefined}/>}
   <CustomerQuotePanel data={data} onDirtyChange={personalDirtyChanged} initialContext={navigationContext}/>
  </>)}
 {view==='sales-order-entry'&&(data.canUseSalesEntry?<SalesOrderEntryPanel key={data.me.id+':'+data.me.role} refreshId={query.dataUpdatedAt} userId={data.me.id} userName={data.me.name} onDirtyChange={personalDirtyChanged}/>:<AccessNotice me={data.me} title="暂无销售开单权限" detail="请核对当前账号所属的业务组与客户授权。"/>)}
 {view==='customer-price-archive'&&<CustomerPriceArchivePanel data={data} onDirtyChange={setPmcDirty}/>}
 {view==='personal-tasks'&&<PersonalTasksPanel data={data} start={start} onNavigate={openTask} initialContext={navigationContext} onDirtyChange={personalDirtyChanged}/>}
 {view==='personal-tasks'&&<CustomerProjectPersonalPanel data={data} start={start} onNavigate={openTask} initialContext={navigationContext}/>}
 {view==='workbench'&&<FrameworkWorkbench data={data} onNavigate={setView}/>}
 {view==='business-tools'&&(canUseFixedDataTools(data.me)?<BusinessToolsPanel data={data} onNavigate={setView} maintenanceAvailable={!!MaintenancePanel}/>:<AccessNotice me={data.me} title="暂无固定工具访问权限" detail="固定工具仅对有效管理员开放。"/>)}
 {view==='communications'&&<UnifiedCommunicationPanel data={data} onDirtyChange={setPmcDirty} initialContext={navigationContext}/>}
 {view==='documents'&&<HandoffBusinessPanel data={data} onNavigate={setView} onDirtyChange={setPmcDirty} initialSection="documents" initialContext={navigationContext}/>}
 {isHandoffDocumentView(view)&&<ArAuthorizationBoundary enabled={view==='finance-documents'} access={data.arModuleAccess}><HandoffBusinessPanel data={data} onNavigate={setView} onDirtyChange={setPmcDirty} initialContext={navigationContext} initialSection={({"order-confirmations":'customer-invoices',"engineering-materials":'engineering',"production-orders":'production',"production-shipments":'shipments',"logistics-waybills":'logistics',"finance-documents":'finance'} as Record<string,string>)[view]}/></ArAuthorizationBoundary>}
 {view==='project-finance'&&<ArAuthorizationBoundary access={data.arModuleAccess}><CustomerProjectPanel onClearProjectContext={clearProjectContext} data={data} openOrder={openLinkedOrder} onOpenProjectInTeam={openProjectInTeam} onDirtyChange={setPmcDirty} initialArea="finance" initialContext={navigationContext}/></ArAuthorizationBoundary>}
 {view==='ar-workspace'&&<ArAuthorizationBoundary access={data.arModuleAccess}><ArRedesignPreviewPanel data={data} onNavigate={setView} onDirtyChange={setPmcDirty}/></ArAuthorizationBoundary>}
 {view==='payment-terms'&&<ArAuthorizationBoundary access={data.arModuleAccess}><PaymentTermsPanel data={data} onDirtyChange={setPmcDirty}/></ArAuthorizationBoundary>}
 {view==='mail'&&<HandoffChannelPanel data={data} channel="email" onNavigate={setView} onDirtyChange={setPmcDirty} initialContext={navigationContext}/>}
 {view==='whatsapp'&&<HandoffChannelPanel data={data} channel="whatsapp" onNavigate={setView} onDirtyChange={setPmcDirty} initialContext={navigationContext}/>}
 {view==='business-rules'&&<FrameworkRulesPanel data={data} onNavigate={setView}/>}
 {view==='service'&&<HandoffOrderHub data={data} openOrder={setSelected} onNavigate={setView} initialContext={navigationContext}/>}
 {view==='service-workspace'&&<ServiceWorkspacePanel data={data} openOrder={setSelected} onDirtyChange={setPmcDirty} initialContext={navigationContext}><CollaborationPanel side="service" data={data} act={action} busy={busy} openOrder={setSelected}/></ServiceWorkspacePanel>}
 {view==='service-followups'&&<ServiceWorkspacePanel data={data} openOrder={setSelected} onDirtyChange={setPmcDirty} initialContext={navigationContext} embedded initialQueue="all" allowedQueues={['all','today','week','month','customer','factory','jennifer','orders']}><CollaborationPanel side="service" data={data} act={action} busy={busy} openOrder={setSelected}/></ServiceWorkspacePanel>}
 {view==='shipment-followups'&&<ServiceWorkspacePanel data={data} openOrder={setSelected} onDirtyChange={setPmcDirty} initialContext={navigationContext} embedded initialQueue="shipment" allowedQueues={['shipment']} allowedTypes={['shipment']}/>}
 {view==='service-receivables'&&<ArAuthorizationBoundary access={data.arModuleAccess}><ServiceWorkspacePanel data={data} openOrder={setSelected} onDirtyChange={setPmcDirty} initialContext={navigationContext} embedded initialQueue="receivable" allowedQueues={['receivable']} allowedTypes={['receivable']}/></ArAuthorizationBoundary>}
 {view==='engineering-drawings'&&<EngineeringDepartmentPanel data={data} onDirtyChange={setPmcDirty} initialContext={navigationContext}/>}
 {view==='customer-projects'&&<CustomerProjectPanel onClearProjectContext={clearProjectContext} assignmentIntent={projectAssignmentIntent} onAssignmentIntentConsumed={key=>setProjectAssignmentIntent(previous=>previous?.key===key?null:previous)} data={data} openOrder={openLinkedOrder} onOpenProjectInTeam={openProjectInTeam} onDirtyChange={setPmcDirty} initialContext={navigationContext}/>}
 {view==='acetate-materials'&&<AcetateMaterialsPanel key={data.me.id+':'+data.me.role+':'+data.revision}/>}
 {view==='factory-orders'&&<FactoryOrderPanel data={data} act={action} busy={busy} onOpenOrder={setSelected} onDirtyChange={setPmcDirty} initialContext={navigationContext} onNavigate={setView}/>}
 {view==='kingdee-sales'&&<KingdeeSalesPanel data={data} onDirtyChange={setPmcDirty} initialSourceId={navigationContext.recordId}/>}
 {view==='customers'&&<CustomerDirectoryPanel start={directoryStart} data={data} busy={busy} onNavigate={setView} onDirtyChange={personalDirtyChanged} initialContext={navigationContext}/>}
 {view==='customer-followup-queue'&&<CustomerFollowupQueue data={data} onNavigate={setView} onDirtyChange={personalDirtyChanged} initialContext={navigationContext}/>}
 {view==='pmc-handoff'&&<CollaborationPanel side="pmc" data={data} act={action} busy={busy} openOrder={setSelected}/>}
 {view==='finished-outsourcing'&&<div className="space-y-6"><FinishedSupplierPanel data={data} initialOrderId={navigationContext.orderId} onDirtyChange={setSupplierDirty}/><PmcPanel productionScope="external" data={data} openOrder={setSelected} onDirtyChange={setSupplierScheduleDirty}/></div>}
 {view==='pmc'&&<PmcPanel data={data} openOrder={setSelected} onDirtyChange={setPmcDirty}/>}
 {view==='pmc-accessories'&&<PmcAccessoriesPanel key={teamId} actorId={data.me.id} initialFilter={navigationContext.tab} orderNo={navigationContext.recordId}/>}
 {view==='pmc-dashboard'&&<PmcDashboardPanel data={data} onNavigate={setView}/>}
 {view==='completed'&&<ArchivePanel data={data} act={action} busy={busy} openOrder={setSelected}/>}
 {view==='department'&&<DepartmentPanel data={data} act={action} busy={busy} openOrder={setSelected}/>}
 {view==='losses'&&<LossPanel data={data} openOrder={setSelected}/>}
 {view==='receiving'&&<ReceivingPanel data={data} act={action} busy={busy} openOrder={setSelected} onDirtyChange={setPmcDirty}/>}
 {view==='imports'&&<ImportsPanel data={data} act={action} busy={busy}/>}
 {view==='mes'&&<MesPanel data={data} act={action} busy={busy} onReports={()=>setView('mes-dashboard',{tab:'reports'})} openOrder={setSelected}/>}
 {mesView&&(mesAllowed?<MesDashboardPanel key={mesTopic?view:mesLedgerTab} actorId={data.me.id} initialLedgerTab={mesLedgerTab} topic={mesTopic?view:undefined}/>:<AccessNotice me={data.me} title="暂无 MES 看板访问权限" detail="仅限已启用的内部员工查看。"/>)}
 {view==='reports'&&<><section className="panel section-pad mb-5"><h2 className="section-title">部门损耗月报</h2><p className="subtitle">按确认月份查看各部门损耗新增、冲减与逐笔凭证，导出月度汇总及明细。</p><Button variant="outline" className="mt-4" onClick={()=>setView('losses')}><Download size={16}/>选择月份并导出损耗报表</Button></section><ReportsPanel data={data} onOpenHistory={openPackagingHistory} orders={filtered} type={reportType} setType={setReportType} exportFile={exportFile} busy={busy} onOpenOrder={setSelected}/></>}

 {['settings','members','maintenance'].includes(view)&&<HandoffSettingsPanel data={data} onNavigate={setView} onDirtyChange={setPmcDirty} initialTab={view==='maintenance'?'runs':'members'} membersPanel={onMembersDirty=>AccountPanel?<AccountPanel data={data} act={action} busy={busy} onDirtyChange={onMembersDirty}/>:<MembersPanel data={data} act={action} busy={busy} onDirtyChange={onMembersDirty}/>} maintenancePanel={MaintenancePanel&&['admin','programmer'].includes(data.me.role)?<MaintenancePanel data={data}/>:undefined}/>}


 {!['customer-projects','project-finance','ar-workspace','payment-terms','pmc-dashboard','pmc-accessories','supplier-pending-dashboard'].includes(view)&&(!isArView||data.arModuleAccess?.allowed)&&<BusinessFollowupSlot title="本业务记录的附件与沟通"/>}</Suspense></DepartmentFrame></BusinessFollowupProvider></PanelBoundary>}
 {data&&<footer className="page-footer"><span>DOON 度昂业务中台</span><span>{`共享数据版本 ${data.revision} · 刷新于 ${new Date(data.asOf).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}`}</span></footer>}
 </main></div>{metric&&data&&<Suspense fallback={<WorkspaceDialogLoading title="正在打开指标详情" onClose={()=>setMetric(null)}/>}><MetricDetails key={metric} kind={metric} data={data} onClose={()=>setMetric(null)} openOrder={setSelected} openMes={openPackagingHistory} refresh={()=>query.refetch()}/></Suspense>} {selected&&data&&<Suspense fallback={<WorkspaceDialogLoading title="正在打开订单详情" onClose={()=>setSelected(null)}/>}><DetailPanel order={selected} data={data} onClose={()=>setSelected(null)} onSelect={setSelected} act={action} busy={busy} initialTab={navigationContext.tab==='followups'?'follow':undefined}/></Suspense>}
 {linkedOrderId&&(linkedDetailOrder&&linkedDetailData?<Suspense fallback={<WorkspaceDialogLoading title="正在打开订单详情" onClose={closeLinkedOrder}/>}><DetailPanel order={linkedDetailOrder} data={linkedDetailData} onClose={closeLinkedOrder} onSelect={order=>openLinkedOrder(order.id)} act={action} busy={busy}/></Suspense>:<WorkspaceDialogLoading title="订单进度" description="读取当前明细的订单资料。" error={orderDetailQuery.isError?orderDetailQuery.error.message:orderDetail?'指定订单当前不可见。':undefined} onRetry={()=>void orderDetailQuery.refetch()} onClose={closeLinkedOrder}/>)}
 {deskLink&&ieDeskAccess&&<QuoteDeskLinkDialog href={deskLink} close={()=>setDeskLink('')}/>}
 </SidebarProvider></BusinessTeamProvider>;
}
