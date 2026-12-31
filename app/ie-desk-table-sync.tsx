'use client';

import {useRef,useState} from 'react';
import {Copy,Undo2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {deskModelKey,deskRef,detailRef,type SyncTable} from '@/lib/ie-desk-management';
import type {IeSourceDetail,IeSourceSummary} from '@/lib/ie-quote-source';
import type {SourceEditor} from './ie-quote-source-panel';
import type {DeskEditorProps} from './ie-desk-types';
import {getBusinessTeamScope} from './business-team-client';
import {useDeskChange} from './ie-desk-change';

const titles:Record<SyncTable,string>={materials:'BOM 材料',labor:'直接人工',outsourcing:'外发工序',fixed:'固定成本',plating:'电镀'};
type Receipt={scope:string;undoId:string;label:string;source:string};
type Context=Pick<DeskEditorProps,'siblings'|'saving'|'auxDirty'|'dirty'>&{
 active?:IeSourceSummary;setSaving:(busy:boolean)=>void;refresh:(ids:string[])=>void;
};

export function useDeskTableSync({active,siblings,saving,setSaving,auxDirty,dirty,refresh}:Context){
 const scope=active?JSON.stringify([getBusinessTeamScope(),active.customerAccountId,deskModelKey(active.model)]):'';
 const {apply,failure,setFailure}=useDeskChange(setSaving);
 const [receipt,setReceipt]=useState<Receipt>();
 const [notice,setNotice]=useState<{scope:string;text?:string}>();
 const undo=receipt?.scope===scope?receipt:undefined;
 const message=notice?.scope===scope?notice.text:undefined;
 const error=notice?.scope===scope?failure:'';
 const running=useRef(false);
 async function sync(table:SyncTable,rowIds:string[],detail:IeSourceDetail,editor:SourceEditor,matchedBom=false){
  if(!active||active.id!==detail.source.id||saving||running.current)return;
  setNotice({scope});setFailure('');
  if(auxDirty||editor.editing)return setFailure('请先确认当前编辑内容，再复制。');
  if(detail.needsReview)return setFailure('请先复核并保存更新后的核价草稿。');
  const targets=siblings.filter(row=>row.id!==active.id).map(deskRef);
  if(!targets.length)return setFailure('此款没有其他可复制的配色。');
  running.current=true;
  try{
   // 历史表自动匹配的 BOM 可能只存在于页面，使用本次保存的版本回执复制。
   const source=editor.dirty||table==='materials'&&matchedBom?await editor.saveForSync():detail;
   if(!source){setFailure('当前配色未能保存，未复制到其他配色。');return;}
   const result=await apply({action:'syncTable',from:detailRef(source),targets,table,rowIds});
   if(!result)return;
   if(result.changed===0){setNotice({scope,text:titles[table]+'已一致，无需重复复制。'});return;}
   if(!result.undoId||!result.changed){setFailure('复制回执不完整，请重新读取并核对。');return;}
   const label=active.color+' · '+titles[table]+(rowIds.length?'选中 '+rowIds.length+' 行':'整表');
   setReceipt({scope,source:active.id,undoId:result.undoId,label});
   setNotice({scope,text:label+'已复制至 '+result.changed+' 个配色。'});
   refresh(result.ids);
  }finally{running.current=false;}
 }
 async function reverse(){
  if(!undo||saving||running.current)return;
  setNotice({scope});
  if(undo.source!==active?.id&&(dirty||auxDirty))return setFailure('当前配色有未保存的修改，请先处理后再撤销。');
  running.current=true;
  try{
   const result=await apply({action:'undoSync',undoId:undo.undoId});
   if(!result)return;
   setReceipt(undefined);
   setNotice({scope,text:'已撤销复制，恢复 '+result.ids.length+' 个配色。'});
   refresh(result.ids);
  }finally{running.current=false;}
 }
 const feedback=(error||message||undo)&&<div className={'wrap desk-feedback'+(error?'':' desk-imported')}>
  <span role={error?'alert':'status'}>{error||message}</span>
  <div className="btnrow">
   {undo&&<>{!message?.startsWith(undo.label)&&<small>上次复制 · {undo.label}</small>}
    <Button type="button" size="sm" variant="outline" disabled={saving} onClick={reverse}><Undo2/>撤销复制</Button></>}
   {!undo&&<button className="small flat" type="button" onClick={()=>setNotice(undefined)}>知道了</button>}
  </div>
 </div>;
 return {sync,feedback};
}

export function SyncTableButton({editor,table,rowIds=[],stale=false}:{
 editor:DeskEditorProps;table:SyncTable;rowIds?:string[];stale?:boolean;
}){
 const targets=editor.siblings.length-1;
 return <Button type="button" variant="outline" size="sm" className="small soft" disabled={targets<=0||stale||editor.saving}
  title={targets>0?'复制到同款其他 '+targets+' 个配色，复制后各配色可独立修改':'此款没有其他配色'}
  onClick={()=>editor.syncTable(table,rowIds)}>
  <Copy/>{stale||rowIds.length?'复制选中行到其他配色':'复制整表到其他配色'}
 </Button>;
}

export function useSyncRows(editor:DeskEditorProps,table:SyncTable,ids:string[],filtered:string[]){
 const [selected,setSelected]=useState(new Set<string>());
 const rowIds=ids.filter(id=>selected.has(id));
 const stale=rowIds.length!==selected.size;
 const count=filtered.filter(id=>selected.has(id)).length;
 function toggle(keys:string[],checked:boolean){
  setSelected(prev=>{
   const next=new Set(prev);
   for(const key of keys)if(checked)next.add(key);else next.delete(key);
   return next;
  });
 }
 const all=<input className="desk-sync-check" type="checkbox" aria-label="全选筛选结果用于复制" title="全选筛选结果用于复制"
  ref={node=>{if(node)node.indeterminate=count>0&&count<filtered.length;}}
  checked={!!count&&count===filtered.length} disabled={!filtered.length}
  onChange={e=>toggle(filtered,e.target.checked)}/>;
 const checkbox=(id:string,index:number,fresh=false)=><input className="desk-sync-check" type="checkbox" disabled={fresh}
  aria-label={'复制第 '+(index+1)+' 行'} checked={selected.has(id)} onChange={e=>toggle([id],e.target.checked)}/>;
 const tools=<>
  {!stale&&rowIds.length>0&&<small className="hint">已选 {rowIds.length} 行</small>}
  {stale&&<span role="alert" className="hint">已选行有变化，请清空后重选。</span>}
  {!!selected.size&&<button type="button" className="link small" onClick={()=>setSelected(new Set())}>清空勾选</button>}
  <SyncTableButton editor={editor} table={table} rowIds={rowIds.length===ids.length?[]:rowIds} stale={stale}/>
 </>;
 return {all,checkbox,tools};
}
