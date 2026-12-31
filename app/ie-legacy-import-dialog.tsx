'use client';

import {useEffect,useRef,useState} from 'react';
import {Download,FileUp} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {ieLegacyMaxBytes,type IeLegacyImportResult,type IeLegacyImportRow} from '@/lib/ie-legacy-import';
import type {IeSourceDetail} from '@/lib/ie-quote-source';
import {request} from './ui';
import {downloadBusinessTeamFile,getBusinessTeamScope} from './business-team-client';
import {IeSrmTable} from './ie-srm-table';

const statusText={ready:'可导入',existing:'已导入',unmatched:'未匹配客户',conflict:'存在冲突'};
const amount=(n:number|null)=>n===null?'待核':String(Number(n.toFixed(6)));

export function LegacyOriginal({detail}:{detail:IeSourceDetail}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const {source,legacyWorkbook}=detail;
 const {original}=source;
 const pending=useRef<AbortController|null>(null);
 const team=getBusinessTeamScope();
 useEffect(()=>{
  setBusy(false);setError('');
  return ()=>pending.current?.abort();
 },[team,source.id,source.version,legacyWorkbook?.canDownload]);
 async function download(){
  if(busy||!legacyWorkbook?.canDownload||team!==getBusinessTeamScope())return;
  const controller=new AbortController();
  pending.current=controller;
  setBusy(true);setError('');
  try{
   const params=new URLSearchParams({id:source.id,legacy:'1'});
   await downloadBusinessTeamFile('/api/workspace/ie-quote-sources?'+params,source.filename,controller.signal);
  }catch(e){
   if(!controller.signal.aborted)setError(e instanceof Error?e.message:'原件下载失败，请重试。');
  }finally{if(!controller.signal.aborted)setBusy(false);}
 }
 return <section className="card sp desk-basis" aria-label="原表报价">
  <div className="wrap">
   <div><h3>原表报价 · {source.sheet}</h3><small>{source.filename} · 第 {source.sheetIndex} 个页签</small></div>
   <div className="row sm">
    <span>成本（元） <b>{amount(original.cost)}</b></span>
    <span>人民币 <b>{amount(original.cny)}</b></span>
    <span>美元 <b>{amount(original.usd)}</b></span>
   </div>
   {legacyWorkbook?.canDownload&&<button className="small" disabled={busy} onClick={download}>
    <Download size={15}/>{busy?'下载中…':'下载整本原件'}
   </button>}
  </div>
  <p className="hint">以上为原表留存值。下方按工作台规则重新试算，报价可能有差异。{source.basisOnly&&source.quantity!=null&&
   '原表按 '+source.quantity+' 副计价。'}{!!source.unpricedCount&&'原表另有 '+source.unpricedCount+' 行未计价参考材料，详见原件。'}</p>
  {error&&<p role="alert" className="desk-error">{error}</p>}
 </section>;
}

type Props={
 close:()=>void;changed:boolean;setSaving:(value:boolean)=>void;open:(id:string,count:number)=>void;
};
type LegacyPreview=IeLegacyImportResult&{splitDuplicates:boolean};

export function LegacyImportDialog({close,changed,setSaving,open}:Props){
 const [file,setFile]=useState<File>();
 const [preview,setPreview]=useState<LegacyPreview>();
 const [selected,select]=useState<number[]>([]);
 const [phase,setPhase]=useState<'preview'|'commit'>();
 const [error,setError]=useState('');
 const input=useRef<HTMLInputElement>(null);
 const running=useRef<AbortController|null>(null);
 const team=getBusinessTeamScope();
 useEffect(()=>()=>running.current?.abort(),[team]);
 const ready=preview?.rows.filter(r=>r.status==='ready').map(r=>r.sheetIndex)??[];
 const duplicate=preview?.rows.find(r=>r.distinguishable&&r.status==='conflict');
 const commonWarnings=preview?.rows[0]?.warnings.filter(w=>preview.rows.every(r=>r.warnings.includes(w)))??[];
 const commit=phase==='commit';
 async function upload(next:File,splitDuplicates=false,confirm?:LegacyPreview){
  if(changed||running.current||getBusinessTeamScope()!==team)return;
  setError('');
  const skipped=next===file?ready.filter(index=>!selected.includes(index)):[];
  if(!confirm){setFile(next);setPreview(undefined);select([]);}
  if(!/\.xlsx$/i.test(next.name)||!next.size||next.size>ieLegacyMaxBytes){
   setError('请选择一份非空且不超过 12 MB 的 .xlsx 旧报价表。');return;
  }
  const data=new FormData();
  data.set('file',next);
  if(splitDuplicates)data.set('splitDuplicates','1');
  if(confirm){
   data.set('previewKey',confirm.previewKey);
   data.set('sheetIndexes',JSON.stringify(selected));
   setSaving(true);
  }
  const controller=new AbortController();
  running.current=controller;setPhase(confirm?'commit':'preview');
  const current=()=>!controller.signal.aborted&&team===getBusinessTeamScope();
  try{
   const result:IeLegacyImportResult=await request('ie-quote-source-import',data,{signal:controller.signal});
   if(!current())return;
   if(confirm){
    const ids=result.rows.filter(r=>selected.includes(r.sheetIndex)).map(r=>r.id);
    if(result.preview||!ids.length||ids.length!==selected.length||
       (result.insertedIds.length?ids.some(id=>!result.insertedIds.includes(id)):
        result.rows.some(r=>selected.includes(r.sheetIndex)&&r.status!=='existing'))){
     throw new Error('导入结果未确认，请重新预览。');
    }
    open(ids[0],ids.length);
   }else{
    if(!result.preview)throw new Error('没有取得预览，请重试。');
    setPreview({...result,splitDuplicates});
    select(result.rows.filter(r=>r.status==='ready'&&!skipped.includes(r.sheetIndex)).map(r=>r.sheetIndex));
   }
  }catch(e){
   if(!current())return;
   setError(e instanceof Error?e.message:'无法读取旧报价，请重试。');
   setPreview(undefined);select([]);
  }finally{
   running.current=null;
   if(current()){setPhase(undefined);if(confirm)setSaving(false);}
  }
 }
 function row(r:IeLegacyImportRow){
  const index=r.sheetIndex,checked=selected.includes(index);
  const status=statusText[r.status],customer=[r.customerCode,r.customerName].filter(Boolean).join(' · ');
  const warnings=r.warnings.filter(w=>!commonWarnings.includes(w)).join(' ');
  const values=[index,r.sheet,customer,r.model,r.color,r.materials,r.cost,r.cny,r.usd,r.artwork?'有':'无',status,warnings];
  return {key:String(index),values,cells:[
   <input type="checkbox" aria-label={'导入第 '+index+' 页'} checked={checked} disabled={r.status!=='ready'}
    onChange={()=>select(checked?selected.filter(n=>n!==index):[...selected,index])}/>,
   '第 '+index+' 页',r.sheet,customer,r.model,r.color,r.materials,amount(r.cost),amount(r.cny),amount(r.usd),r.artwork?'有':'无',
   r.status==='existing'?<button className="small" onClick={()=>open(r.id,0)}>打开已有报价</button>:status,warnings||'—'
  ]};
 }
 return <Dialog open onOpenChange={v=>{if(!v&&!commit)close();}}>
  <DialogContent className="ie-desk desk-dialog desk-legacy-import" showCloseButton={!commit}>
   <DialogHeader>
    <DialogTitle>导入旧报价</DialogTitle>
    <DialogDescription>每个选中的明细页生成一份可编辑的核价草稿 V1。相同客户、款号和配色的已有报价不会被覆盖。</DialogDescription>
   </DialogHeader>
   {changed?<p role="alert">请先保存或撤销当前修改，再导入旧报价。</p>:
    <fieldset className="desk-edit stack" disabled={!!phase} aria-busy={!!phase}>
     <div className="btnrow">
      <input type="file" aria-label="旧报价 Excel 文件" hidden accept=".xlsx" ref={input}
       onChange={e=>{const next=e.target.files?.[0];e.target.value='';if(next)void upload(next);}}/>
      <button onClick={()=>input.current?.click()}><FileUp size={16}/>{file?'更换文件':'选择旧报价表'}</button>
      <span className="muted">{file?.name??'旧版「产品物料清单及报价明细」工作簿 · .xlsx · 最大 12 MB'}</span>
      {file&&error&&<button onClick={()=>void upload(file)}>重新预览</button>}
     </div>
     {phase==='preview'&&<p role="status">正在识别明细页并核对已有报价…</p>}
     {error&&<p role="alert" className="desk-error">{error}</p>}
     {preview&&<>
      {file&&(duplicate||preview.splitDuplicates)&&<div className="btnrow">
       <button type="button" onClick={()=>void upload(file,!preview.splitDuplicates)}>
        {preview.splitDuplicates?'取消按页码区分':'按页码区分同名页'}
       </button>
       <span className="hint">{preview.splitDuplicates?
        '同名页已按原页码分别预览。请核对工作台配色，再勾选要导入的明细。':
        '同名页的报价明细不同。区分后，工作台配色会标注页码，如“'+duplicate?.color+'（第'+duplicate?.sheetIndex+'页）”。'
       }原件和页签名不变。</span>
      </div>}
      <div className="wrap">
       <b role="status">共 {preview.sheetCount} 页，识别 {preview.rows.length} 张报价明细，已选 {selected.length} 张</b>
       <label className="row"><input type="checkbox" disabled={!ready.length} checked={!!ready.length&&ready.length===selected.length}
        onChange={e=>select(e.target.checked?ready:[])}/>全选可导入的明细</label>
      </div>
      <IeSrmTable label="旧报价导入预览" records={preview.rows} actions={[0]} row={row}
       headings={['选择','页码','页签','客户','款号','配色','物料行','原成本（元）','原人民币价','原美元价','彩图','状态','核对提示']}/>
      <div className="hint">
       {commonWarnings.map(w=><p key={w}>{w}</p>)}
       <p>导入后按工作台规则试算。整本原件将留存，包括未勾选的页签，仅报价配置管理员可下载。</p>
      </div>
     </>}
    </fieldset>}
   <div className="btnrow">
    <button onClick={close} disabled={commit}>取消</button>
    {preview&&file&&!changed&&<button className="primary" disabled={!!phase||!selected.length}
     onClick={()=>void upload(file,preview.splitDuplicates,preview)}>{commit?'正在导入…':'确认导入 '+selected.length+' 份报价'}</button>}
   </div>
  </DialogContent>
 </Dialog>;
}
