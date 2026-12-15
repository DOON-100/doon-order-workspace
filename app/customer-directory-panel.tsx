'use client';
import {ExcelTable} from './excel-table';
import {downloadBusinessTeamFile,getBusinessTeamScope} from './business-team-client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Download,Plus,Pencil,ArrowLeft,Save,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import type {CustomerAccount} from '@/lib/domain';
import {customerDirectoryGrades,type CustomerDirectory} from '@/lib/customer-directory';
import {Textarea} from '@/components/ui/textarea';
import {Dialog,DialogClose,DialogContent,DialogTitle} from '@/components/ui/dialog';
import type {Data} from './workspace';
import type {PaymentTermsFeed} from '@/lib/payment-terms';
import {Input,type Act} from './ui';
import {CustomerTeamFields,customerTeamPayload,type CustomerTeamDraft} from './customer-team-fields';
import {bucket,grade,sourceAllowed,sourceCode,isPending,owner,CustomerCode,CustomerFilters,useCustomerFilters,useCustomerSources,type ServiceFeed} from './customer-directory-shared';
import {CustomerDossierPanel} from './customer-dossier-panel';
import {CustomerWorkflowCreateFields,CustomerTransfersPanel,focusCustomerEditor,type CustomerWorkflowFeed,workflowRequest,unconfirmedWrite} from './customer-workflow-panel';
import {customerContactFields,workflowToday,type CustomerProfileData} from '@/lib/customer-workflow';
import type {WorkspaceNavigate,WorkspaceNavigationContext} from '@/lib/handoff-navigation';
import {useDirtyChange} from './use-dirty-change';
type Props={data:Data;act:Act;busy:boolean;onNavigate:WorkspaceNavigate;onDirtyChange?:(dirty:boolean)=>void;initialContext?:WorkspaceNavigationContext};
type CustomerPanel={mode:'view';id:string}|{mode:'edit';baseline:CustomerTeamDraft};
type MasterRights={create:boolean;master:boolean;directory:boolean;responsibility:boolean;quoteMembers:boolean;activation:boolean};
type MasterFeed=MasterRights&{customers:(MasterRights&{id:string})[]};
const known=(v:unknown,fallback='待核查')=>typeof v==='string'&&v.trim()?v:fallback;
const date=(v:unknown)=>typeof v==='string'&&v?v.slice(0,10):'待安排';
function contactValue(account:CustomerAccount,source:ServiceFeed|undefined,context:Data){
 if(!sourceAllowed(account,source,context))return '需客户资料权限';
 const profiles=source!.records.filter(r=>r.customerId===account.id&&r.type==='customer_profile');
 return profiles.map(profile=>[profile.details?.contactPerson,profile.details?.email,profile.details?.phone].filter(Boolean).join(' · ')).filter(Boolean).join('；')||'待补充';
}
const workspaceKey=['workspace','full'] as const;
const showFeedback=(element:HTMLElement|null)=>element?.scrollIntoView({block:'center',behavior:'instant'});
const directoryKeys=['country','grade','gradeStatus','qualityGrade','productDifficulty','bucket','focus','registeredOn','handoffOn','defaultPaymentTermId'] as const;
function payloadFor(edit:CustomerTeamDraft,baseline:CustomerTeamDraft,admin:boolean,workflow?:{profile:CustomerProfileData}){
 const teams=admin?Object.fromEntries(Object.entries(customerTeamPayload(edit)).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(baseline[key as keyof CustomerTeamDraft])||(key!=='serviceMemberIds'&&edit.salesName!==baseline.salesName)||(key!=='salesMemberIds'&&edit.serviceName!==baseline.serviceName))):{};
 return {id:edit.id,expectedVersion:edit.version,createOnly:!edit.id,customer:edit.customer||'',customerCode:edit.customerCode||'',salesName:edit.salesName||'',serviceName:edit.serviceName||'',pmcName:edit.pmcName||'',notes:edit.notes||'',active:edit.active!==false,directory:Object.fromEntries(directoryKeys.filter(key=>Object.prototype.hasOwnProperty.call(edit.directory||{},key)).map(key=>[key,edit.directory![key]])),...teams,...(workflow?{workflow}:{})};
}
export function CustomerDirectoryPanel({data,busy,onNavigate,onDirtyChange,initialContext}:Props){
 const cache=useQueryClient(),workingRef=useRef(false),accounts=data.customerAccounts||[];
 const kingdeeCan=data.me.active&&['admin','pmc'].includes(data.me.role);
 const [handoffs,setHandoffs]=useState(false),[panel,setPanel]=useState<CustomerPanel|null>(null);
 const opener=useRef<HTMLElement|null>(null);
 const [panelDirty,setPanelDirty]=useState(false),[poolDirty,setPoolDirty]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[working,setWorking]=useState(false);
 const [file,setFile]=useState<File|null>(null),[template,setTemplate]=useState<File|null>(null);
 const model=useCustomerFilters(accounts);
 const {group,search}=model.filters;
 const archiveCustomers=useMemo(()=>new Set(data.customerQuoteAccess&&data.me.active?data.quoteAuthorizedCustomerIds:[]),[data.customerQuoteAccess,data.me.active,data.quoteAuthorizedCustomerIds]);
 const paymentTerms=useQuery<PaymentTermsFeed>({queryKey:['payment-terms',data.me.id,data.revision],queryFn:({signal})=>workflowRequest('payment-terms-data',undefined,signal),retry:false});
 const paymentTermLabel=(id?:string)=>{if(!id)return '待完善';const t=paymentTerms.data?.terms.find(t=>t.id===id);return t?t.name+' · V'+t.termVersion+(t.status==='active'?'':' · 已停用'):paymentTerms.isPending?'正在读取':paymentTerms.isError?'条件读取失败':'条件待核对';};
 const readOnly=paymentTerms.data?.capabilities.readOnly===true;
 const master=useQuery<MasterFeed>({queryKey:['customer-master-capabilities',data.me.id,data.revision],queryFn:({signal})=>workflowRequest('customer-master-capabilities',undefined,signal),retry:false});
 const customerRights=useMemo(()=>new Map(master.data?.customers.map(rights=>[rights.id,rights])),[master.data]);
 const rightsFor=(id:string)=>!master.isError&&!readOnly?customerRights.get(id):undefined;
 const canEdit=(id:string)=>{const rights=rightsFor(id);return !!(rights?.master||rights?.directory);};
 const canCreate=!readOnly&&!master.isError&&!!master.data?.create;
 const baseline=panel?.mode==='edit'?panel.baseline:undefined;
 const account=panel?.mode==='view'?accounts.find(row=>row.id===panel.id):undefined;
 const editRights=baseline?.id?rightsFor(baseline.id):master.data;
 const canSave=baseline?.id?canEdit(baseline.id):canCreate;
 const teamId=getBusinessTeamScope();
 const specificTeam=!!teamId&&teamId!=='__ungrouped';
 const [contactCard,setContactCard]=useState('');
 const {workflows,service}=useCustomerSources(data);
 const profiles=useMemo(()=>new Map(workflows.isError?[]:workflows.data?.customers.map(row=>[row.id,row.profile.fields])),[workflows.isError,workflows.data]);
 const contextApplied=useRef('');
 useEffect(()=>{
  const key=JSON.stringify(initialContext||{});
  if(contextApplied.current===key||panelDirty||working)return;
  contextApplied.current=key;
  if(initialContext?.tab==='workflow'){
   setPanel(null);setHandoffs(true);
   return;
  }
  setHandoffs(false);
  if(!initialContext?.customerId)return;
  if(!accounts.some(row=>row.id===initialContext.customerId)){
   setError('指定客户不在当前工作组的可见清单内，未打开详情。');
   return;
  }
  setPanel({mode:'view',id:initialContext.customerId});
 },[initialContext,accounts,panelDirty,working]);
 const dirty=panelDirty||poolDirty;
 useDirtyChange(dirty||working,onDirtyChange);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(dirty||working){e.preventDefault();e.returnValue='';}};addEventListener('beforeunload',warn);return()=>removeEventListener('beforeunload',warn);},[dirty,working]);
 const rows=accounts.filter(model.matches);
 function contact(a:CustomerAccount){const profile=profiles.get(a.id);if(profile){const values=customerContactFields.map(({key})=>profile[key]).filter(Boolean);if(values.length)return values.join(' · ');}if(service.isError)return '联系方式读取失败';if(!service.data)return '正在读取';return contactValue(a,service.data,data);}
 function openPanel(next:CustomerPanel){
  if(!panel)opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  setPanel(next);setContactCard('');setError('');setNotice('');
 }
 function closePanel(discard=false){
  if(working)return;
  if(panelDirty&&!discard){
   if(baseline&&!error)setError('请先保存或放弃当前编辑。');
   return;
  }
  setPanel(null);setError('');setNotice('');
 }
 function begin(a?:CustomerAccount){
  if(workingRef.current||busy||dirty)return;
  if(!(a?canEdit(a.id):canCreate))return;
  const value:CustomerTeamDraft=a?{...a}:{active:true,directory:{},...(data.me.role==='admin'?{}:data.me.role==='sales'
   ?{salesName:data.me.name,serviceName:'',pmcName:'',salesMemberIds:[data.me.id],serviceMemberIds:[]}
   :{salesName:'',serviceName:data.me.name,pmcName:'',salesMemberIds:[],serviceMemberIds:[data.me.id]})};
  openPanel({mode:'edit',baseline:value});
 }
 async function refresh(){await Promise.allSettled([cache.invalidateQueries({queryKey:['workspace']}),cache.invalidateQueries({queryKey:['directory-service']}),cache.invalidateQueries({queryKey:['directory-followup']}),cache.invalidateQueries({queryKey:['customer-master-capabilities']}),cache.invalidateQueries({queryKey:['customer-workflow-directory']})]);}
 function savedItem(item:CustomerAccount,message:string){
  if(!baseline?.id&&specificTeam){
   setPanel(null);
   setNotice('客户已新增，尚未分配工作组。请切换到“全部授权组”查看。');
   return;
  }
  cache.setQueryData<Data>(workspaceKey,previous=>{
   if(!previous||previous.me.id!==data.me.id)return previous;
   const rows=previous.customerAccounts||[],current=rows.find(a=>a.id===item.id);
   if((!current&&baseline?.id)||(current&&current.version>item.version))return previous;
   return {...previous,customerAccounts:current?rows.map(a=>a.id===item.id?item:a):[...rows,item]};
  });
  if(baseline?.id&&search){
   const term=search.trim().toLocaleLowerCase();
   if(term===baseline.customer?.toLocaleLowerCase())model.patch({search:item.customer});
   else if(term===baseline.customerCode?.toLocaleLowerCase())model.patch({search:item.customerCode||item.customer});
  }
  setNotice(message);setPanel({mode:'view',id:item.id});
 }
 async function upload(action:string,source:File|null){if(!source||workingRef.current||(action==='kingdee-template'?!kingdeeCan:!master.data||!(master.data.create||master.data.directory)))return;workingRef.current=true;setWorking(true);setError('');try{const payload=new FormData();payload.set('file',source);await workflowRequest(action,payload);if(action==='customer-import')setFile(null);else setTemplate(null);setNotice(action==='customer-import'?'客户责任清单已按原导入规则保存。':'金蝶模板已保存。');await refresh();}catch(e){setError((e as Error).message+(unconfirmedWrite(e)?'请先核对清单或模板，再决定是否重新上传。':''));}finally{workingRef.current=false;setWorking(false);}}
 async function exportRows(){
  if(workingRef.current)return;const selectedIds=new Set(rows.map(a=>a.id));workingRef.current=true;setWorking(true);setError('');
  try{
   const xlsx=await import('xlsx'),fresh:Data=await workflowRequest('data'),source:ServiceFeed=await workflowRequest('service-data'),termsExport:PaymentTermsFeed=await workflowRequest('payment-terms-data');
   if(fresh.me.id!==data.me.id||!fresh.me.active||!Array.isArray(fresh.customerAccounts)||!Array.isArray(source.customers)||!Array.isArray(source.records))throw new Error('当前身份或资料范围未完成核实，请重新读取后导出。');
   const values=fresh.customerAccounts.filter(a=>selectedIds.has(a.id)).map(a=>[a.customerCode||'待核查',sourceCode(a),a.customer,known(a.directory?.country),grade(a),known(a.directory?.qualityGrade),known(a.directory?.productDifficulty),contactValue(a,source,fresh),a.salesName||'待分配',a.serviceName||'待分配',a.pmcName||'待分配',a.directory?.registeredOn||'待核查',a.directory?.handoffOn||'待核查',bucket(a),a.directory?.focus===true?'重点':a.directory?.focus===false?'常规':'待核查',a.notes||'',a.directory?.defaultPaymentTermId?(()=>{const t=termsExport.terms.find(t=>t.id===a.directory?.defaultPaymentTermId);return t?t.name+' V'+t.termVersion+(t.status==='active'?'':'（已停用）'):'条件待核对';})():'待完善']);
   if(!values.length)throw new Error('当前筛选内没有仍可读取的客户记录。');
   const sheet=xlsx.utils.aoa_to_sheet([['正式客户编号','来源编号（待核查）','客户名称','国家','客户等级','品质等级','产品难度','联系方式（当前权限可见）','客户经理','客服','PMC','原始建档日期','移交日期','所在清单','重点标记','备注','默认付款条件'],...values]);const book=xlsx.utils.book_new();xlsx.utils.book_append_sheet(book,sheet,'客户资料');xlsx.writeFile(book,'客户清单_当前筛选.xlsx');
  }catch(e){setError((e as Error).message);}finally{workingRef.current=false;setWorking(false);}
 }
 async function exportScopedFile(action:string,filename:string){
  if(workingRef.current)return;workingRef.current=true;setWorking(true);setError('');
  try{await downloadBusinessTeamFile('/api/workspace/'+action,filename);setNotice('已按当前工作组范围生成文件并发起下载。');}
  catch(e){setError((e as Error).message);}finally{workingRef.current=false;setWorking(false);}
 }
 const cardAccount=accounts.find(a=>a.id===contactCard),cardFields=profiles.get(contactCard);
 const feedback=<>
  {error&&<p ref={panel?undefined:showFeedback} className={panel?"directory-sheet-error":"error"} role="alert">{error}</p>}
  {notice&&<p ref={panel?undefined:showFeedback} className={panel?"directory-sheet-success":"success"} role="status">{notice}</p>}
 </>;
 const permissionStatus=master.isPending?<p role="status" className="directory-note">正在读取客户编辑权限…</p>
  :master.isError?<div className="directory-warning" role="alert">客户编辑权限读取失败
   <Button type="button" size="sm" variant="outline" onClick={()=>void master.refetch()}>重试读取权限</Button>
  </div>:null;
 const blocked=busy||working||dirty;
 const draftHint=dirty&&<span role="status" className="directory-note">请先保存或放弃当前编辑。</span>;
 if(handoffs)return <div className="customer-directory">
  <header className="directory-title"><h2>交接与领取</h2>
   <Button variant="outline" disabled={poolDirty} onClick={()=>setHandoffs(false)}><ArrowLeft size={16}/>返回客户总表</Button>
  </header>
  <CustomerTransfersPanel key={data.me.id} data={data} onDirtyChange={setPoolDirty}/>
 </div>;
 return <div className="customer-directory">
  <header className="directory-title">
   <h2>客户管理</h2>
   <div className="row-actions">
    <Button variant="outline" disabled={blocked} onClick={()=>onNavigate('payment-terms')}>付款条件库</Button>
    <Button variant="outline" disabled={blocked} onClick={()=>setHandoffs(true)}>交接与领取</Button>
    <Button variant="outline" disabled={blocked||!rows.length} onClick={exportRows}><Download size={16}/>导出清单</Button>
    {(!panel&&permissionStatus)||(canCreate?<Button type="button" disabled={blocked} onClick={()=>begin()}><Plus size={16}/>新增客户</Button>
     :<span className="directory-note">无新增权限</span>)}
   </div>
  </header>
  {!panel&&feedback}{poolDirty&&draftHint}
  <CustomerFilters model={model} searchLabel="筛选当前客户列表" disabled={poolDirty}/>
  {group==='pool'&&<CustomerTransfersPanel key={data.me.id} data={data} onDirtyChange={setPoolDirty}/>}
  {(service.isError||workflows.isError||paymentTerms.isError)&&<div role="alert" className="directory-warning">
   {[service.isError&&'客服资料',workflows.isError&&'客户资料',paymentTerms.isError&&'付款条件'].filter(Boolean).join('、')}读取失败
   <Button variant="outline" size="sm" onClick={()=>{for(const query of [service,workflows,paymentTerms])if(query.isError)void query.refetch();}}>重试读取</Button>
  </div>}
  <p className="directory-note" role="status">{rows.length} 位客户</p>
  <section className="directory-table directory-master" aria-label="客户总表">
   <ExcelTable>
    <thead><tr>
     <th>客户编号</th><th>客户名称</th><th data-excel-no-filter="">操作</th>
     {['国家','客户等级','品质等级','产品难度','联系方式','客户经理','客服','PMC','建档日期','移交日期','付款条件'].map(label=><th key={label}>{label}</th>)}
    </tr></thead>
    <tbody>{rows.map(a=><tr key={a.id}>
     <td><CustomerCode customer={a}/></td>
     <td>
      <Button type="button" variant="link" className="h-auto max-w-full whitespace-normal p-0 text-left break-all" disabled={poolDirty} onClick={()=>openPanel({mode:'view',id:a.id})}>{a.customer}</Button>
      <small>{bucket(a)}{a.directory?.focus===true?' · 重点关注':''}{isPending(a)?' · 待核查':''}</small>
     </td>
     <td>
      <div className="directory-row-actions" data-excel-ui="">
       <Button variant="ghost" size="sm" disabled={poolDirty} onClick={()=>openPanel({mode:'view',id:a.id})}>查看</Button>
       {canEdit(a.id)&&<Button variant="outline" size="sm" disabled={blocked} onClick={()=>begin(a)}><Pencil/>编辑</Button>}
       {archiveCustomers.has(a.id)&&<Button variant="link" className="p-0" size="xs" asChild>
        <a href={'/customer-price-archive?customerId='+encodeURIComponent(a.id)} onClick={event=>{
         if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
         event.preventDefault();
         onNavigate('customer-price-archive',{customerId:a.id});
        }}>报价档案</a>
       </Button>}
      </div>
     </td>
     <td>{known(a.directory?.country)}</td>
     <td><span className="directory-grade">{grade(a)}</span><small>{a.directory?.gradeStatus||'待确认'}</small></td>
     <td>{known(a.directory?.qualityGrade)}</td>
     <td>{known(a.directory?.productDifficulty)}</td>
     <td><span className="directory-contact">{contact(a)}</span>
      <Button variant="link" className="p-0" size="xs" data-excel-ui="" onClick={()=>setContactCard(a.id)}>查看联系方式</Button>
     </td>
     <td>{owner(a)}</td><td>{a.serviceName||'待分配'}</td><td>{a.pmcName||'待分配'}</td>
     <td title={a.directory?.registeredOn?'原始建档日期':'系统建档时间 '+date(a.createdAt)}>{a.directory?.registeredOn||'待核查'}</td>
     <td>{a.directory?.handoffOn||'待核查'}</td><td>{paymentTermLabel(a.directory?.defaultPaymentTermId)}</td>
    </tr>)}
    {!rows.length&&<tr><td colSpan={14} className="directory-empty">没有符合条件的客户</td></tr>}</tbody>
   </ExcelTable>
  </section>
  <Dialog open={!!panel} onOpenChange={open=>{if(!open)closePanel();}}>
   <DialogContent className="directory-sheet translate-x-0 translate-y-0" aria-describedby={undefined} showCloseButton={false}
    onOpenAutoFocus={event=>{if(baseline)event.preventDefault();}}
    onCloseAutoFocus={event=>{
     event.preventDefault();
     if(opener.current?.isConnected)opener.current.focus({preventScroll:true});
     opener.current=null;
    }}>
    <header className="directory-sheet-header">
     <DialogTitle>{baseline?baseline.id?'编辑客户':'新增客户':account?.customer||'客户详情'}</DialogTitle>
     {account&&canEdit(account.id)&&<Button size="sm" disabled={blocked} onClick={()=>begin(account)}>
      <Pencil/>{rightsFor(account.id)?.master?'编辑客户':'编辑目录'}
     </Button>}
     <DialogClose asChild><Button variant="ghost" size="icon" disabled={working} aria-label="关闭"><X/></Button></DialogClose>
    </header>
    {feedback}{permissionStatus}{!baseline&&!error&&draftHint}
    {baseline?<CustomerEditor data={data} baseline={baseline} busy={busy} working={working} setWorking={setWorking}
     setError={setError} onDirtyChange={setPanelDirty} editRights={editRights} canSave={canSave}
     permissionLoading={!!permissionStatus} paymentTerms={paymentTerms.isError?undefined:paymentTerms.data}
     specificTeam={specificTeam} refresh={refresh} onSaved={savedItem}
     onDiscard={pending=>{closePanel(true);if(pending)setNotice('上次请求可能已保存，请先核对现有记录。');}}/>
     :panel&&<div className="directory-sheet-body">
      {account&&!canEdit(account.id)&&!permissionStatus&&<p className="directory-note">当前账号无权修改此客户的名称和编号。</p>}
      {account&&data.me.active?<CustomerDossierPanel key={account.id} data={data} customer={account}
       paymentTerm={paymentTermLabel(account.directory?.defaultPaymentTermId)}
       onNavigate={onNavigate} onDirtyChange={setPanelDirty}/>:<p role="alert">当前客户不在可见清单内。</p>}
     </div>}
   </DialogContent>
  </Dialog>
  <Dialog open={!!cardAccount} onOpenChange={open=>{if(!open)setContactCard('');}}>
   <DialogContent aria-describedby={undefined} className="max-h-[85vh] overflow-auto">
    <DialogTitle>{cardAccount?.customer} · 联系方式</DialogTitle>
    {workflows.isPending?<p>正在读取…</p>:!cardFields?<p>{cardAccount&&contact(cardAccount)}</p>:<dl className="cw-summary">
     {customerContactFields.map(({key,label})=><div key={key}><dt>{label}</dt><dd>{cardFields[key]||'待补充'}</dd></div>)}
    </dl>}
   </DialogContent>
  </Dialog>
  <details className="directory-maintenance">
   <summary>清单导入与模板</summary>
   <div className="directory-imports">
    <section>
     <h3>客户责任清单导入</h3>
     <Input type="file" aria-label="客户责任清单文件" accept=".xlsx,.xls,.csv" disabled={!(master.data?.create||master.data?.directory)||blocked} onChange={e=>setFile(e.target.files?.[0]||null)}/>
     <div className="row-actions">
      <Button variant="outline" asChild><a href="/api/workspace/customer-template">下载模板</a></Button>
      <Button disabled={!file||!(master.data?.create||master.data?.directory)||blocked} onClick={()=>upload('customer-import',file)}>上传并保存</Button>
      {data.me.role==='admin'&&<Button variant="outline" disabled={blocked} onClick={()=>void exportScopedFile('customer-workflow-export','客户完整资料.json')}>{teamId?'导出当前组客户资料 JSON':'导出完整客户资料 JSON'}</Button>}
     </div>
    </section>
    <section>
     <h3>金蝶订单模板</h3>
     <Input type="file" aria-label="金蝶模板文件" accept=".xlsx,.xls" disabled={!kingdeeCan||blocked} onChange={e=>setTemplate(e.target.files?.[0]||null)}/>
     <div className="row-actions">
      <Button disabled={!template||!kingdeeCan||blocked} onClick={()=>upload('kingdee-template',template)}>保存模板</Button>
      <Button variant="outline" disabled={blocked||!data.collaborationTemplates?.some(t=>t.templateType==='kingdee')} onClick={()=>void exportScopedFile('kingdee-export','金蝶订单导入.xlsx')}>生成当前范围金蝶导入表</Button>
     </div>
    </section>
   </div>
  </details>
 </div>;
}

type CustomerEditorProps={
 data:Data;
 baseline:CustomerTeamDraft;
 busy:boolean;
 working:boolean;
 setWorking:(working:boolean)=>void;
 setError:(message:string)=>void;
 onDirtyChange:(dirty:boolean)=>void;
 editRights?:MasterRights;
 canSave:boolean;
 permissionLoading:boolean;
 paymentTerms?:PaymentTermsFeed;
 specificTeam:boolean;
 refresh:()=>Promise<void>;
 onSaved:(customer:CustomerAccount,message:string)=>void;
 onDiscard:(pending:boolean)=>void;
};

function CustomerEditor({data,baseline,busy,working,setWorking,setError,onDirtyChange,editRights,canSave,permissionLoading,paymentTerms,specificTeam,refresh,onSaved,onDiscard}:CustomerEditorProps){
 const cache=useQueryClient(),workingRef=useRef(false);
 const [edit,setEdit]=useState(baseline),[newProfile,setNewProfile]=useState<CustomerProfileData>({});
 const [pendingSave,setPendingSave]=useState<ReturnType<typeof payloadFor>|null>(null);
 const liveEdit=edit.id?data.customerAccounts?.find(a=>a.id===edit.id):undefined;
 const stale=!!edit.id&&(!liveEdit||liveEdit.version!==edit.version);
 const disabled=busy||working||!!pendingSave||!canSave;
 const dirty=!!pendingSave||JSON.stringify(edit)!==JSON.stringify(baseline)||(!edit.id&&Object.keys(newProfile).length>0);
 const today=workflowToday();
 useDirtyChange(dirty,onDirtyChange);
 function meta<K extends keyof CustomerDirectory>(key:K,value:CustomerDirectory[K]){
  setEdit(current=>({...current,directory:{...current.directory,[key]:value}}));
 }
 async function save(){
  if(workingRef.current||pendingSave||!canSave||stale||!dirty||!edit.customer?.trim())return;
  const workflow=!edit.id&&Object.keys(newProfile).length?{profile:newProfile}:undefined;
  const payload=payloadFor(edit,baseline,!!editRights?.responsibility||!edit.id,workflow);
  workingRef.current=true;setWorking(true);setError('');
  try{
   const result=await workflowRequest('customer-save',payload);
   if(!result.item?.id||!Number.isInteger(result.item.version))throw new Error('服务器未返回完整的保存结果。');
   onSaved(result.item,'客户已保存');
   await refresh();
  }catch(e){
   const failure=e as Error&{status?:number};
   setError(failure.message);
   if(unconfirmedWrite(failure))setPendingSave(payload);
   else if(failure.status===409||failure.status===403)await refresh();
  }
  finally{workingRef.current=false;setWorking(false);}
 }
 async function verifySave(){
  if(!pendingSave||workingRef.current)return;workingRef.current=true;setWorking(true);setError('');
  try{
   const fresh:Data=await workflowRequest('data');if(fresh.me.id!==data.me.id||!fresh.me.active)throw new Error('登录身份已变化，请先核对当前账号。');
   cache.setQueryData<Data>(workspaceKey,previous=>previous&&previous.me.id===fresh.me.id&&previous.revision>fresh.revision?previous:fresh);
   const item=fresh.customerAccounts?.find(a=>pendingSave.id?a.id===pendingSave.id:a.customer.normalize('NFKC').trim().toLowerCase()===pendingSave.customer.normalize('NFKC').trim().toLowerCase());
   const matches=!!item&&Object.entries(pendingSave).every(([key,value])=>{
    if(['id','expectedVersion','createOnly','workflow'].includes(key))return true;
    if(key==='directory')return Object.entries(value||{}).every(([k,v])=>JSON.stringify(item.directory?.[k as keyof CustomerDirectory])===JSON.stringify(typeof v==='string'?v.trim():v));
    if(value===null)return item[key as keyof CustomerAccount]===undefined;
    return JSON.stringify(item[key as keyof CustomerAccount])===JSON.stringify(typeof value==='string'&&key!=='notes'?value.trim():value);
   });
   if(matches&&item&&pendingSave.workflow){const check:CustomerWorkflowFeed=await workflowRequest('customer-workflow-data?customerId='+encodeURIComponent(item.id));const wf=pendingSave.workflow;if(Object.entries(wf.profile).some(([key,value])=>check.profile.fields[key as keyof CustomerProfileData]!==value))throw new Error('主档已找到，但补充资料尚未完成核实，请保留此页并联系管理员核对。');}
   if(!matches)throw new Error('当前客户记录与本次提交尚不一致，结果不能确定。请核对最新清单；本页不会自动重复写入或覆盖。');
   onSaved(item!,'已核实客户资料');await refresh();
  }catch(e){setError((e as Error).message);}finally{workingRef.current=false;setWorking(false);}
 }

 return <>
  <div className="directory-sheet-body">
  {!permissionLoading&&!canSave&&<p className="directory-warning" role="alert">当前账号已无编辑权限。</p>}
  {pendingSave&&<div className="directory-warning" role="status">上次保存结果未确认，请先核实。<Button variant="outline" disabled={working} onClick={verifySave}>核实上次保存结果</Button></div>}{stale&&<p className="directory-warning" role="alert">资料已更新，请保留本次修改后重新打开客户。</p>}
  {edit.id&&!editRights?.master&&<p className="directory-note">客户名称和编号只读</p>}
  {!edit.id&&specificTeam&&<p className="directory-note">新客户保存后可在“全部授权组”查看。</p>}
  <fieldset ref={focusCustomerEditor} disabled={disabled} className="directory-form">
   {(['customer','customerCode'] as const).map(key=><label key={key}>{key==='customer'?'客户名称 *':'客户编号'}<Input aria-label={key==='customer'?'客户名称':'客户编号'} disabled={!!edit.id&&!editRights?.master} maxLength={key==='customer'?120:80} value={edit[key]||''} onChange={e=>setEdit({...edit,[key]:e.target.value})}/>
    {key==='customerCode'&&liveEdit&&!liveEdit.customerCode&&sourceCode(liveEdit)&&<small>来源编号 {sourceCode(liveEdit)} 待核查，填写后清单将显示正式编号。</small>}
   </label>)}
   <label>默认付款条件<select aria-label="默认付款条件" disabled={!paymentTerms||paymentTerms.capabilities.readOnly} value={edit.directory?.defaultPaymentTermId||''} onChange={e=>meta('defaultPaymentTermId',e.target.value)}><option value="">待完善（尚未选择）</option>{paymentTerms?.terms.filter(t=>t.status==='active'||t.id===edit.directory?.defaultPaymentTermId).map(t=><option key={t.id} value={t.id} disabled={t.status!=='active'}>{t.name} · V{t.termVersion}{t.status!=='active'?' · 已停用':''}</option>)}</select></label>
   <label>国家 / 市场<Input aria-label="国家或市场" maxLength={160} value={edit.directory?.country||''} onChange={e=>meta('country',e.target.value)}/></label>
   <label>客户等级<select aria-label="客户等级" disabled={!editRights?.directory} value={edit.directory?.grade||'待核查'} onChange={e=>setEdit({...edit,directory:{...edit.directory,grade:e.target.value as CustomerDirectory['grade'],gradeStatus:e.target.value==='待核查'?'待确认':'人工设置'}})}>{customerDirectoryGrades.map(v=><option key={v}>{v}</option>)}</select></label>
   {(['qualityGrade','productDifficulty'] as const).map(key=><label key={key}>{key==='qualityGrade'?'品质等级':'产品难度'}<Input aria-label={key==='qualityGrade'?'品质等级':'产品难度'} disabled={!editRights?.directory} maxLength={80} placeholder="待核查" value={edit.directory?.[key]||''} onChange={e=>meta(key,e.target.value)}/></label>)}
   <label>所在清单<select aria-label="所在清单" value={edit.directory?.bucket||'待核查'} onChange={e=>meta('bucket',e.target.value as CustomerDirectory['bucket'])}>{['待核查','潜力／在谈','现有合作',...(edit.directory?.bucket==='搁置与公海'?['搁置与公海']:[])].map(v=><option key={v}>{v}</option>)}</select></label>
   <label>重点标记<select aria-label="重点标记" disabled={!editRights?.directory} value={edit.directory?.focus===true?'yes':edit.directory?.focus===false?'no':'unknown'} onChange={e=>meta('focus',e.target.value==='unknown'?null:e.target.value==='yes')}><option value="unknown">待核查</option><option value="yes">重点关注</option><option value="no">常规</option></select></label>
   {(['registeredOn','handoffOn'] as const).map(key=><label key={key}>{key==='registeredOn'?'原始建档日期（可选）':'移交日期（可选）'}<Input aria-label={key==='registeredOn'?'原始建档日期':'移交日期'} type="date" max={today} value={edit.directory?.[key]||''} onInput={e=>meta(key,e.currentTarget.value)} onChange={e=>meta(key,e.target.value)}/></label>)}
   {(['salesName','serviceName','pmcName'] as const).map(key=><label key={key}>{{salesName:'客户经理',serviceName:'客服',pmcName:'PMC'}[key]}<Input aria-label={{salesName:'客户经理',serviceName:'客服负责人',pmcName:'PMC负责人'}[key]} disabled={!editRights?.responsibility||!edit.id&&data.me.role!=='admin'} maxLength={80} value={edit[key]||''} onChange={e=>setEdit({...edit,[key]:e.target.value})}/></label>)}
   <label>客户状态<select aria-label="客户状态" disabled={!editRights?.activation} value={edit.active===false?'inactive':'active'} onChange={e=>setEdit({...edit,active:e.target.value==='active'})}><option value="active">启用</option><option value="inactive">停用（保留历史）</option></select></label>
   <label className="directory-wide">备注与待核查事项<Textarea aria-label="客户备注" maxLength={1000} rows={4} value={edit.notes||''} onChange={e=>setEdit({...edit,notes:e.target.value})}/></label>
   <div className="directory-wide">
    {data.me.role==='admin'?<CustomerTeamFields edit={edit} members={data.members} onChange={setEdit} disabled={disabled}/>:edit.id&&editRights?.responsibility?<fieldset disabled={disabled}><legend>客户协作成员</legend>{(['salesMemberIds','serviceMemberIds'] as const).map(key=><div key={key}><b>{key==='salesMemberIds'?'业务协作':'客服协作'}</b>{data.members.filter(m=>m.active&&(key==='salesMemberIds'?m.role==='sales':['sales','clerk','pmc'].includes(m.role))).map(member=><label key={member.id}><input type="checkbox" checked={!!edit[key]?.includes(member.id)} disabled={!!baseline[key]?.includes(member.id)} onChange={e=>setEdit({...edit,[key]:e.target.checked?[...(edit[key]||[]),member.id]:(edit[key]||[]).filter(id=>id!==member.id)})}/>{member.name}</label>)}</div>)}</fieldset>:null}
   </div>
  </fieldset>
  {!edit.id&&<CustomerWorkflowCreateFields values={newProfile} onChange={setNewProfile} disabled={disabled}/>}
  </div>
  <footer className="directory-sheet-footer">
   <Button type="button" disabled={disabled||stale||!edit.customer?.trim()||!dirty} onClick={save}><Save/>{working?'保存中…':'保存客户'}</Button>
   <Button type="button" variant="outline" disabled={working} onClick={()=>onDiscard(!!pendingSave)}>放弃本次编辑</Button>
  </footer>
 </>;
}
