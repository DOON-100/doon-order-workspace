'use client';

import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {BookOpen,Calculator,Clock3,Database,FileText,FileUp,FolderOpen,Infinity as Loops,Layers,Plus,Save} from 'lucide-react';
import type {CustomerAccount} from '@/lib/domain';
import type {IeSourceDetail,IeSourceSummary} from '@/lib/ie-quote-source';
import type {IeQuoteLibraryRow} from '@/lib/ie-quote-library';
import {deskModelKey,type DeskCustomer,type DeskList} from '@/lib/ie-desk-management';
import {ServiceSearchSelect} from './service-search-select';
import {deskSource} from '@/lib/ie-desk-materials';
import type {DeskCatalogResponse} from '@/lib/ie-desk-catalog';
import {matchLegacyBom} from '@/lib/ie-legacy-material-match';
import type {Catalog} from './ie-quote-panel';
import {SourceReview,type SourceEditor} from './ie-quote-source-panel';
import {ReadFailure,useSourceRead} from './ie-quote-source-shared';
import {businessTeamFetch,getBusinessTeamScope} from './business-team-client';
import {deskTabs,type DeskTab,type DeskEditorProps} from './ie-desk-types';
import DeskOverview from './ie-desk-overview';
import DeskPages from './ie-desk-pages';
import DeskRegisters from './ie-desk-registers';
import {DeskDialog,type DeskModal} from './ie-desk-dialog';
import {DeskHandoffDialog} from './ie-desk-handoff';
import {LegacyImportDialog,LegacyOriginal} from './ie-legacy-import-dialog';
import {useDeskTableSync} from './ie-desk-table-sync';
import {useDeskColors} from './ie-desk-color-tabs';
import './styles/ie-desk.css';

const nav=[
 ['work','报价工作台',Calculator],['list','报价台账',BookOpen],
 ['clients','客户档案',FolderOpen],['vendor','配件报价库',Layers],
] as const;
type View=typeof nav[number][0];
export type DeskProps={
 customers:DeskCustomer[];accounts?:CustomerAccount[];catalog:Catalog[];
 revision:number;selection:string;requestedCustomer?:string;onSelect:(id:string)=>void;
 onDirtyChange:(dirty:boolean)=>void;onSaved:()=>Promise<void>;onError:(cause:unknown)=>void;
 openTools:(page:'engineering'|'library'|'catalog',id?:string)=>void;openCustomers:()=>void;
};
type WorkProps={selection:IeSourceSummary;team:string;reject:(msg:string)=>void;saving:boolean;
 setSaving:(value:boolean)=>void;onDirtyChange:DeskProps['onDirtyChange'];onSave:(d:IeSourceDetail)=>void;
 render:(detail:IeSourceDetail,editor:SourceEditor,artwork?:string,matchedBom?:boolean)=>ReactNode;
 placeholder:(state:ReactNode)=>ReactNode};

function LegacyMaterials({detail,team,reject,placeholder,children}:Pick<WorkProps,'team'|'reject'|'placeholder'>&{
 detail:IeSourceDetail;children:(detail:IeSourceDetail)=>ReactNode;
}){
 const {value,error,retry}=useSourceRead<DeskCatalogResponse>('ie-desk-catalog',team,reject);
 const working=useMemo(()=>{
  if(!value)return detail;
  const bom=matchLegacyBom(detail.source,detail.input,value.catalog.standards);
  if(!bom)return detail;
  const confirmed=new Set(detail.input.units.map(item=>item.id));
  const pendingUnits=bom.rows.filter(row=>row.unitStatus!=='confirmed'&&!confirmed.has(row.id)).length;
  // 用匹配结果初始化编辑基线，打开旧表不触发自动保存或改写原件。
  return {...detail,input:{...detail.input,bom},trial:{...detail.trial,pendingUnits}};
 },[detail,value]);
 if(error)return placeholder(<ReadFailure message={error} retry={retry}/>);
 if(!value)return placeholder(<p role="status">正在匹配配件清单…</p>);
 return children(working);
}

function Work({selection,team,reject,saving,setSaving,onDirtyChange,onSave,render,placeholder}:WorkProps){
 const action='ie-quote-sources?id='+encodeURIComponent(selection.id);
 const {value,setValue,error,retry}=useSourceRead<IeSourceDetail>(action,team,reject);
 const [artwork,setArtwork]=useState<string>();
 const [unavailable,setUnavailable]=useState(false);
 const changed=value&&(value.source.id!==selection.id||selection.version!==value.source.version||
  value.source.customerAccountId!==selection.customerAccountId);
 const hasImage=!!selection.artworkBox;
 useEffect(()=>{
  if(!hasImage)return;
  const controller=new AbortController();
  let url='';
  const active=()=>!controller.signal.aborted&&getBusinessTeamScope()===team;
  void businessTeamFetch('/api/workspace/'+action+'&artwork=1',{cache:'no-store',signal:controller.signal}).then(async response=>{
   if(!active())return;
   if(response.status===401||response.status===403){reject('彩图的授权范围已改变，请重新读取。');return;}
   if(!response.ok||!response.headers.get('content-type')?.startsWith('image/png'))throw new Error();
   const blob=await response.blob();
   if(active()){url=URL.createObjectURL(blob);setArtwork(url);}
  }).catch(()=>{if(active())setUnavailable(true);});
  return ()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[hasImage,action,team,reject]);
 if(error||changed)return placeholder(<ReadFailure message={error||'报价来源已变化。'} retry={retry}/>);
 if(!value)return placeholder(<p role="status">正在读取款色资料…</p>);
 const review=(detail:IeSourceDetail)=><>
  {unavailable&&<div className="desk-error" role="alert">彩图暂不可用，请重新读取。</div>}
  <SourceReview detail={detail} team={team} reject={reject} saving={saving} setSaving={setSaving}
   onDirtyChange={onDirtyChange} accept={d=>{setValue(d);onSave(d);}} reload={retry}>
   {editor=>render(detail,editor,artwork,value.input!==detail.input)}
  </SourceReview>
 </>;
 return value.legacyWorkbook?<LegacyMaterials detail={value} team={team} reject={reject} placeholder={placeholder}>
  {review}
 </LegacyMaterials>:review(value);
}

export default function IeDesk(props:DeskProps){
 useEffect(()=>{
  const before=document.title;
  document.title='报价工作台 · '+before;
  return ()=>{document.title=before;};
 },[]);
 const [invalid,reject]=useState('');
 const [attempt,setAttempt]=useState(0);
 const [dirty,setDirty]=useState(false);
 const [auxDirty,setAuxDirty]=useState(false);
 const [saving,setSaving]=useState(false);
 const {onDirtyChange}=props;
 useEffect(()=>{onDirtyChange(dirty||auxDirty||saving);},[dirty,auxDirty,saving,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange(false),[onDirtyChange]);
 if(invalid)return <ReadFailure message={invalid} retry={()=>{reject('');setDirty(false);setSaving(false);setAuxDirty(false);}}/>;
 return <DeskSession key={attempt} {...props} reject={reject} dirty={dirty} saving={saving} setDirty={setDirty} setSaving={setSaving}
  auxDirty={auxDirty} setAuxDirty={setAuxDirty} refresh={()=>setAttempt(n=>n+1)}/>;
}

function AutoSave({editor,enabled}:{editor:SourceEditor;enabled:boolean}){
 const {input,dirty,canSave,save,saved,failure}=editor;
 const resume=useRef<(()=>void)|null>(null);
 useLayoutEffect(()=>{
  if(!saved&&!failure)return;
  resume.current?.();
  resume.current=null;
 },[saved,failure]);
 useEffect(()=>{
  if(!enabled||!dirty||!canSave||failure)return;
  const timer=window.setTimeout(()=>{
   // 保存时禁用表单会导致输入框失焦。用户已切换焦点时不抢回。
   const field=document.activeElement;
   if((field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement)&&field.closest('.desk-edit')){
    const {selectionStart,selectionEnd}=field;
    resume.current=()=>{
     if(!field.isConnected||document.activeElement!==document.body)return;
     field.focus({preventScroll:true});
     if(selectionStart!==null&&selectionEnd!==null)field.setSelectionRange(selectionStart,selectionEnd);
    };
   }
   void save();
  },2500);
  return ()=>window.clearTimeout(timer);
 },[enabled,dirty,canSave,input,failure,save]);
 return null;
}

function DeskSession(props:DeskProps&{reject:(msg:string)=>void;dirty:boolean;saving:boolean;setDirty:(v:boolean)=>void;
 auxDirty:boolean;setAuxDirty:(v:boolean)=>void;
 setSaving:(v:boolean)=>void;refresh:()=>void}){
 const {catalog,accounts,openTools,revision,selection,onSelect,reject,saving,dirty,setDirty,setSaving}=props;
 const team=getBusinessTeamScope();
 const list=useSourceRead<DeskList>('ie-quote-sources',team,reject);
 const history=useSourceRead<{items:IeQuoteLibraryRow[]}>('ie-quote-library',team,reject);
 const [view,setView]=useState<View>('work');
 const [tab,setTab]=useState<DeskTab>('home');
 const [modal,setModal]=useState<DeskModal|'review'|'legacy'>();
 const [imported,setImported]=useState<{id:string;count:number}>();
 const [customer,setCustomer]=useState('');
 const [auto,setAuto]=useState(true);
 const [composing,setComposing]=useState(false);
 const [curr,setCurrency]=useState<'USD'|'CNY'>();
 const [readRevision,setReadRevision]=useState(revision);
 const [epoch,setEpoch]=useState(0);
 const sources=list.value?.items??[],library=history.value?.items??[];
 const customers=list.value?.customers??props.customers;
 const active=selection?sources.find(row=>row.id===selection&&(!props.requestedCustomer||props.requestedCustomer===row.customerAccountId))
  :sources.find(row=>row.artworkBox)??sources[0];
 const siblings=active?sources.filter(v=>v.customerAccountId===active.customerAccountId&&deskModelKey(v.model)===deskModelKey(active.model)):[];
 const customerOptions=new Map(sources.map(row=>[row.customerAccountId,[row.customerCode,row.customerName].filter(Boolean).join(' · ')]));
 const models=new Map(sources.filter(v=>v.customerAccountId===active?.customerAccountId).map(v=>[v.model,v.model]));
 const {auxDirty,setAuxDirty}=props;
 const tableSync=useDeskTableSync({active,siblings,saving,setSaving,auxDirty,dirty,refresh:ids=>{
  list.refresh();history.refresh();
  if(active&&ids.includes(active.id))setEpoch(n=>n+1);
 }});
 const mayLeave=()=>!saving&&(!(dirty||auxDirty)||window.confirm('放弃本轮未保存的修改？'));
 const go=(next:DeskTab)=>{
  if(next===tab||saving||(auxDirty&&!window.confirm('离开将放弃当前页面未确认的修改，继续吗？')))return;
  setAuxDirty(false);setTab(next);
 };
 const change=(next:View,id?:string,nextTab:DeskTab='home')=>{
  if(view===next&&(!id||id===active?.id)){if(id)go(nextTab);return;}
  if(!mayLeave())return;
  setDirty(false);setAuxDirty(false);setView(next);setTab(nextTab);setModal(undefined);setCurrency(undefined);setImported(undefined);
  if(id)onSelect(id);
  window.scrollTo(0,0);
 };
 const select=(id:string)=>change('work',id,view==='work'?tab:'home');
 const reload=()=>{
  if(!mayLeave())return;
  setDirty(false);props.refresh();void props.onSaved();
 };
 const tools=(page:Parameters<DeskProps['openTools']>[0],id?:string)=>{
  if(mayLeave()){setDirty(false);openTools(page,id);}
 };
 const create=(customerId?:string)=>{setCustomer(customerId??active?.customerAccountId??'');setModal('new');};
 const refreshSource=(id:string,keepTab=false)=>{
  setDirty(false);setAuxDirty(false);setModal(undefined);setCurrency(undefined);
  if(!keepTab&&(id!==active?.id||view!=='work'))setTab('home');
  setView('work');onSelect(id);list.retry();history.retry();setEpoch(n=>n+1);
 };
 const colors=useDeskColors({active,siblings,list:list.value,saving,setSaving,select,add:()=>setModal('color'),
  refresh:id=>{setImported(undefined);refreshSource(id,!!id);}});
 function onSave(detail:IeSourceDetail){
  const updated=new Map(detail.updatedTargets?.map(target=>[target.id,target]));
  list.setValue(current=>current&&({...current,items:current.items.map(r=>r.id===detail.source.id?
   {...r,draftVersion:detail.draft?.version??null,pendingUnits:detail.trial.pendingUnits}:
   updated.has(r.id)?{...r,...updated.get(r.id)}:r)}));
  history.retry();
 }
 useEffect(()=>{
  if(readRevision===revision||dirty||auxDirty||saving)return;
  setReadRevision(revision);list.retry();history.retry();setEpoch(n=>n+1);
 },[revision,dirty,auxDirty,saving,readRevision]);
 const display=(body:ReactNode,editor?:SourceEditor,context?:DeskEditorProps)=>{
  const status=saving?'保存中…':dirty||auxDirty?'未保存':editor?.saved?'已保存':'已同步 · V'+revision;
  const changed=(editor?.dirty??dirty)||auxDirty||!!editor?.editing;
  return <div className="ie-desk" onKeyDown={e=>{
   if(editor&&!e.nativeEvent.isComposing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
    e.preventDefault();if(!modal&&!auxDirty&&editor.canSave)void editor.save();
   }
  }}>
   <header>
    <div className="desk-team"><div className="desk-frame wrap">
     <div className="row"><strong>度昂业务中台</strong><span>工程报价</span>
      <button type="button" onClick={reload} disabled={saving} title="重新读取共享数据">{status}</button></div>
     <div className="row tight">
      <button type="button" onClick={()=>tools('library')}>报价库</button>
      <button type="button" disabled={!context||saving} onClick={context?.openReview}
       title={context?'复核当前报价 · '+context.detail.source.model+' / '+context.detail.source.color:'请先打开一份报价'}>工程复核</button>
      {editor&&<button type="button" disabled={saving||auxDirty||!editor.canSave} onClick={()=>void editor.save()}>保存核价草稿</button>}
      {editor&&<><label className="row"><input type="checkbox" checked={auto} disabled={saving} onChange={e=>setAuto(e.target.checked)}/>自动保存</label>
       <AutoSave editor={editor} enabled={auto&&!saving&&!auxDirty&&!composing&&!modal&&!context?.detail.needsReview&&view==='work'}/></>}
      <button type="button" onClick={reload} disabled={saving}>立即同步</button>
     </div>
    </div></div>
    <div className="desk-frame desk-bar">
     <div className="desk-logo"><span aria-label="DOON">D<Loops aria-hidden="true" strokeWidth={2.5}/>N</span><i/>报价中台</div>
     <nav className="desk-nav" aria-label="报价中台">
      {nav.map(([k,n,Icon])=><button key={k} className={view===k?'on':''} aria-current={view===k?'page':undefined}
       onClick={()=>change(k)}><Icon size={17}/>{n}</button>)}
     </nav>
     <div className="row tight desk-aux">
      <button className="flat" aria-label="数据管理" onClick={()=>setModal('data')}><Database size={17}/><span>数据管理</span></button>
      {list.value?.canManage&&<button className="flat" aria-label="导入旧报价" title="导入旧报价" disabled={saving}
       onClick={()=>setModal('legacy')}><FileUp size={17}/><span>导入旧报价</span></button>}
      <button className="primary" onClick={()=>create()} disabled={saving}><Plus size={17}/>新建报价</button>
     </div>
    </div>
   </header>
   <main className="desk-frame">
    {active&&view==='work'&&<>
     <div className="wrap desk-context">
      <div className="row desk-picks">
       <ServiceSearchSelect aria-label="客户编码" value={active.customerAccountId}
        onChange={e=>{const first=sources.find(v=>v.customerAccountId===e.target.value);if(first)select(first.id);}}>
        {[...customerOptions].map(([id,code])=><option key={id} value={id}>{code}</option>)}
       </ServiceSearchSelect>
       <ServiceSearchSelect aria-label="款号" inputClassName="desk-model" value={active.model}
        onChange={e=>{const first=sources.find(v=>v.customerAccountId===active.customerAccountId&&v.model===e.target.value);if(first)select(first.id);}}>
        {[...models.keys()].map(model=><option key={model}>{model}</option>)}
       </ServiceSearchSelect>
       <span className="tag w">{active.draftVersion?'核价草稿':active.basisOnly?'仅供参考':'待核价'}</span>
       <i/>{colors.tabs(changed)}
       {active.colorLabel&&<small className="hint">业务色号 {active.color}</small>}
      </div>
      <div className="btnrow">
       <button onClick={()=>setModal('history')}><Clock3 size={17}/>报价版本</button>
       <button className="soft" disabled={!context} onClick={()=>setModal('factory')}><Save size={17}/>工厂出厂报价单</button>
       <button disabled={!context} onClick={()=>setModal('preview')}><FileText size={17}/>客户报价单</button>
      </div>
     </div>
     <nav className="desk-tabs" aria-label="报价明细">
      {(Object.keys(deskTabs) as DeskTab[]).map(k=><button key={k} className={tab===k?'on':''}
       aria-current={tab===k?'page':undefined} onClick={()=>go(k)}>{deskTabs[k]}</button>)}
     </nav>
    </>}
    {imported&&imported.id===context?.detail.source.id&&<div className="wrap desk-feedback desk-imported" role="status">
     <span>已导入 {imported.count} 份报价，可继续编辑。</span>
     <div className="btnrow">
      <button className="small" onClick={()=>change('list')}>查看报价台账</button>
      <button className="small flat" onClick={()=>setImported(undefined)}>知道了</button>
     </div>
    </div>}
    {view==='work'&&colors.feedback(changed)}
    {view==='work'&&tableSync.feedback}
    {editor&&context?.detail.needsReview&&
     <div className="wrap desk-feedback" role="status">当前按更新后的回价与模具规则试算，确认并保存后才会生成新版本。旧版金额可在报价库查看。</div>}
    {editor&&(editor.failure||editor.trialError||!editor.trial||dirty)&&<div className="wrap desk-feedback">
     <span role={editor.failure||editor.trialError?'alert':'status'}>{editor.failure||editor.trialError||
      (editor.editing?'请先确认或取消正在编辑的单位':!editor.trial?'正在试算…':'本轮试算未保存')}</span>
     <div className="btnrow">
      {editor.trialError&&<button className="small" onClick={editor.retry}>重新试算</button>}
      {editor.editing&&tab!=='mat'&&<button className="small" onClick={()=>go('mat')}>返回材料核对</button>}
      {dirty&&<button className="small" disabled={saving||auxDirty} onClick={()=>{if(mayLeave())editor.reset();}}>重置本轮修改</button>}
      <button className="small primary" disabled={saving||auxDirty||!editor.canSave} onClick={()=>void editor.save()}>保存核价草稿</button>
     </div>
    </div>}
    {history.error&&<ReadFailure message={history.error} retry={history.retry}/>}
    {body}
   </main>
    {modal==='review'&&context&&<DeskHandoffDialog key={context.detail.source.id} editor={context} close={()=>setModal(undefined)}/>}
    {modal==='legacy'&&list.value?.canManage&&<LegacyImportDialog close={()=>setModal(undefined)} setSaving={setSaving}
     changed={changed} open={(id,count)=>{
      setImported(count?{id,count}:undefined);refreshSource(id);
     }}/>}
    {modal&&modal!=='review'&&modal!=='legacy'&&<DeskDialog modal={modal} close={()=>setModal(undefined)} customers={customers} customer={customer}
     active={view==='work'?active:undefined} editor={editor} context={context} library={library} openTools={tools}
     list={list.value??{items:[]}} refreshSource={refreshSource} saving={saving} setSaving={setSaving}
     changed={changed}/>}
  </div>;
 };
 if(list.error)return display(<ReadFailure message={list.error} retry={list.retry}/>);
 if(!list.value)return display(<p role="status">正在读取报价资料…</p>);
 if(view!=='work')return display(<DeskRegisters view={view} sources={sources} library={library} select={select}
  archive={list.value.canManage?{saving,setSaving,done:id=>{
   if(id===selection)onSelect('');
   list.setValue(prev=>prev&&({...prev,items:prev.items.filter(row=>row.id!==id)}));
   list.refresh();history.refresh();
  }}:undefined}
  revision={revision} customers={customers} accounts={accounts} catalog={catalog} canEdit openTools={tools}
  currentId={active?.id} openBom={active?()=>change('work',active.id,'mat'):undefined}
  onSaved={props.onSaved} onDirtyChange={setDirty} onError={props.onError}
  newQuote={create} openCustomers={()=>{if(mayLeave()){setDirty(false);props.openCustomers();}}}/>);
 if(!active&&selection)return display(<section className="card sp stack">
  <h2 role="alert">指定款色不存在或不在当前授权范围</h2>
  <button type="button" onClick={()=>change('list')}>查看报价台账</button>
 </section>);
 if(!active)return display(<section className="card sp stack">
  <h2>当前工作组暂无报价来源</h2>
  <div className="btnrow"><button className="primary" onClick={()=>create()}>新建报价</button>
   <button onClick={()=>tools('engineering')}>查看工程报价</button></div>
 </section>);
 return <Work key={active.id+':'+epoch} selection={active} team={team} reject={reject} saving={saving}
  setSaving={setSaving} onDirtyChange={setDirty} onSave={onSave} placeholder={display}
  render={(detail,editor,artwork,matchedBom)=>{
   const {source:s}=detail;
   const context:DeskEditorProps={detail:{...detail,source:deskSource(detail.source,editor.input)},
    originalSource:detail.source,refreshSource,input:editor.input,trial:editor.trial,patch:editor.patch,
    syncTable:(table,ids)=>void tableSync.sync(table,ids,detail,editor,matchedBom),
    tab,go,siblings,select,library,newColor:()=>setModal('color'),copyModel:()=>setModal('copy'),artwork,artworkBox:active.artworkBox,
    dirty:editor.dirty,saving,auxDirty,setAuxDirty,setBomSaving:setSaving,catalog,saveRfq:editor.saveRfq,openProcessCatalog:()=>tools('catalog'),
    description:active.description,editing:editor.editing,edit:editor.edit,preview:()=>setModal('preview'),
    factory:()=>setModal('factory'),openReview:()=>setModal('review'),openCatalog:()=>change('vendor'),
    currency:curr??editor.input.business?.currency??editor.input.priceOverride?.currency??s.historyPrice?.currency??'USD',setCurrency};
   return display(<fieldset disabled={saving} aria-busy={saving} className="desk-edit"
    onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)} onBlur={()=>setComposing(false)}>
    {detail.legacyWorkbook?tab==='home'&&<LegacyOriginal detail={detail}/>:s.basisOnly&&<section className="card sp desk-basis">
     <div className="wrap">
      <div><small>{s.customerCode}　/　{active.rfq||s.model}</small><h2>{s.model}　{s.color}　{active.description}</h2></div>
      <button className="small" onClick={()=>go('inquiry')}><FolderOpen size={16}/>后补供应商回价</button>
     </div>
     <div className="row sm">
      <span>原 IE 美元单价 <b>{s.original.usd?.toFixed(4)??'—'}</b></span>
      <span>原成本 <b>{s.original.cost===null?'—':'¥'+s.original.cost.toFixed(3)}</b></span>
      <span>计价基准 <b>每款 {s.quantity??'—'} 副</b></span>
     </div>
     <p className="hint sm">沿用 IE 核价，未回价的配件保留原单价。原表未计价行仅供备查。本单按款报单价，不累计各配色数量。原表 {s.filename} · 第 {s.sheetIndex} 页签。</p>
    </section>}
    {tab==='home'?<DeskOverview {...context}/>:<DeskPages {...context}/>}
   </fieldset>,editor,context);
  }}/>;
}
