'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {FileCheck2,LayoutDashboard} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {EngineeringDrawingPanel,type DrawingData} from './engineering-drawing-panel';
import {EngineeringSopPanel,type SopData} from './engineering-sop-panel';
import {engineeringDataQuery} from './engineering-data-query';
import type {Data} from './workspace';
import type {WorkspaceNavigationContext} from '@/lib/handoff-navigation';

export function EngineeringDepartmentPanel({data,onDirtyChange,initialContext={}}:{data:Data;onDirtyChange?:(dirty:boolean)=>void;initialContext?:WorkspaceNavigationContext}){
 const [tab,setTab]=useState<'drawing'|'sop'>('drawing'),[selected,setSelected]=useState(''),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const drawingQuery=useQuery(engineeringDataQuery<DrawingData>(data.me.id,'drawing-data'));
 const sopQuery=useQuery(engineeringDataQuery<SopData>(data.me.id,'sop-data'));
 const refetch=()=>Promise.all([drawingQuery.refetch(),sopQuery.refetch()]);
 // Recheck authorization without remounting a dirty editor. Each tab only waits
 // for the feeds it uses; a slow SOP read must not block the drawing workspace.
 const lastRevision=useRef(data.revision);
 useEffect(()=>{if(lastRevision.current!==data.revision){lastRevision.current=data.revision;void refetch();}},[data.me.id,data.revision]);
 const drawingData=drawingQuery.isError?undefined:drawingQuery.data,sopData=sopQuery.isError?undefined:sopQuery.data;
 const drawings=drawingData?.records||[],sops=sopData?.records||[],visible=!!drawingData&&!!sopData;
 const failed=tab==='drawing'?drawingQuery.isError:(drawingQuery.isError||sopQuery.isError);
 const ready=tab==='drawing'?!!drawingData:visible;
 const changed=useCallback((value:boolean)=>{setDirty(value);onDirtyChange?.(value);},[onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
 const contextKey=JSON.stringify(initialContext),applied=useRef('');
 useEffect(()=>{
  if(applied.current===contextKey)return;
  if(dirty){setError('当前工程资料有未保存内容，请先保存或放弃，再定位另一记录。');return;}
  const id=initialContext.recordId;
  if(id&&!visible&&!drawings.some(r=>r.id===id))return;
  applied.current=contextKey;
  if(id){
   const drawing=drawings.find(r=>r.id===id),sop=sops.find(r=>r.id===id);
   if(!drawing&&!sop){setSelected('');setTab('drawing');setError('指定工程资料不存在或当前无权查看；未替换成其他记录。');return;}
   setSelected(id);setTab(sop?'sop':'drawing');setError('');
  }else if(['drawings','drawing','sop','board'].includes(initialContext.tab||'')){
   setSelected('');setTab(initialContext.tab==='sop'?'sop':'drawing');setError('');
  }
 },[contextKey,drawingData,sopData,dirty]);

 const sopPending=useMemo(()=>sops.filter(r=>r.isCurrent!==false&&!['已确认','已取消'].includes(r.status)).length,[sops]);
 const sopSummary=useMemo(()=>({pending:sopPending,loaded:!!sopData,failed:sopQuery.isError}),[sopPending,sopData,sopQuery.isError]);

 const move=(next:typeof tab,id='')=>{
  if(next===tab&&id===selected)return;
  if(dirty&&tab==='drawing'){setError('当前画图内容尚未保存，请等待保存完成或处理错误后再切换。');return;}
  if(dirty&&!confirm('当前内容尚未保存，是否放弃并切换？'))return;
  setError('');changed(false);setSelected(id);setTab(next);
 };
 const selectedAllowed=!selected||(tab==='drawing'?drawings:sops).some(r=>r.id===selected);

 return <div className="ed-dept-shell">
  <header className="ed-dept-header">
   <div>
    <h1>工程画图部门</h1>
    <p>画图需求排期、负荷看板、跟进表与 MES SOP 闭环管理。</p>
   </div>
   <div className="segmented ed-dept-switcher" role="tablist" aria-label="工程画图部门视图">
    <button type="button" role="tab" aria-selected={tab==='drawing'} className={tab==='drawing'?'selected':''} onClick={()=>move('drawing')}>
     <LayoutDashboard size={15} aria-hidden="true"/>
     <span>画图总览与跟进表</span>
    </button>
    <button type="button" role="tab" aria-selected={tab==='sop'} className={tab==='sop'?'selected':''} onClick={()=>move('sop')}>
     <FileCheck2 size={15} aria-hidden="true"/>
     <span>MES 待上传 SOP</span>
     {sopData&&sopPending>0&&<span className="pill amber">{sopPending}</span>}
    </button>
   </div>
  </header>

  {error&&<p role="alert" className="error notice">{error}</p>}
  {failed&&<p className="error" role="alert">工程资料读取失败，对应列表与选定资料已隐藏。<Button variant="outline" onClick={()=>void refetch()}>重新读取工程资料</Button></p>}
  {!failed&&!ready&&<div className="workspace-loading-state" role="status" aria-label="正在核对当前工程资料权限"><span className="workspace-spinner"/><span>正在核对当前工程资料权限…</span></div>}
  {ready&&!selectedAllowed&&<p className="error" role="alert">选定工程资料已不在当前授权列表，内容已隐藏。</p>}

  {drawingData&&selectedAllowed&&tab==='drawing'&&<EngineeringDrawingPanel key={'drawing:'+selected} data={data} initialRecordId={selected} initialData={drawingData} sopSummary={sopSummary} onOpenSop={()=>move('sop')} onDirtyChange={changed}/>}
  {visible&&selectedAllowed&&tab==='sop'&&<EngineeringSopPanel key={'sop:'+selected} data={data} initialSopId={selected} initialData={sopData} initialDrawings={drawings} onDirtyChange={changed}/>}
 </div>;
}
