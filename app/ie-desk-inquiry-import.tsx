'use client';

import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {setStandardPrice} from '@/lib/ie-desk-inquiry-edit';
import {bomKey} from '@/lib/ie-production-bom';
import {appendInquiry,inquiryCandidates,reviewCandidates,type InquiryCandidate} from '@/lib/ie-desk-inquiry-import';
import {editableBom,type DeskMaterial} from '@/lib/ie-desk-materials';
import type {IncomingMaterial} from '@/lib/ie-desk-bom-io';
import {getBusinessTeamScope} from './business-team-client';
import type {useDeskCatalog} from './ie-desk-material-editor';
import type {DeskEditorProps} from './ie-desk-types';

export function useInquiryImport(editor:DeskEditorProps,state:ReturnType<typeof useDeskCatalog>){
 const {detail:{source,bomRouting},input}=editor;
 const [files,setFiles]=useState<File[]>([]);
 const [items,setItems]=useState<InquiryCandidate[]>();
 const [errors,setErrors]=useState<string[]>([]);
 const [ignored,setIgnored]=useState(new Set<string>());
 const [issue,setIssue]=useState('');
 const dxf=useRef<HTMLInputElement>(null),sheet=useRef<HTMLInputElement>(null);
 const team=getBusinessTeamScope(),catalog=state.value?.catalog;
 const extract=(next:File[])=>{
  setErrors([]);setIssue('');setIgnored(new Set());setItems(undefined);setFiles(next);
 };
 const close=()=>extract([]);
 useEffect(()=>{
  if(!files.length||!catalog||items)return;
  let cancelled=false;
  const active=()=>!cancelled&&team===getBusinessTeamScope();
  async function read(){
   if(!catalog)return;
   const {readBomFile}=await import('@/lib/ie-desk-bom-io');
   const incoming:IncomingMaterial[]=[],failures:string[]=[];
   for(const file of files){
    if(!active())return;
    try{
     const limit=/\.dxf$/i.test(file.name)?40:10;
     if(file.size>limit*1024*1024)throw Error('单个文件不能超过 '+limit+' MB。');
     const data=readBomFile(file.name,new Uint8Array(await file.arrayBuffer()),source.model,source.color,catalog);
     if(data.length+incoming.length>1000)throw Error('本批超过 1000 行，请单独导入此文件。');
     for(const item of data){
      if(files.length>1)item.row.note=(file.name+' · '+(item.row.note??'')).slice(0,500);
      incoming.push(item);
     }
    }catch(e){failures.push(file.name+' · '+(e instanceof Error?e.message:'读取失败'));}
   }
   if(active()){setErrors(failures);setItems(inquiryCandidates(incoming,catalog));}
  }
  void read().catch(()=>{if(active()){setErrors(['无法解析文件，请重新选择或在询价表中手工录入。']);setItems([]);}});
  return ()=>{cancelled=true;};
 },[files,catalog,items,source.model,source.color,team]);
 const bom=editableBom(source,input,bomRouting);
 const reasons=reviewCandidates(bom,items??[],input.units);
 const chosen=items?.filter(({row},i)=>!reasons[i]&&!ignored.has(row.id))??[];
 function apply(){
  try{
   if(team!==getBusinessTeamScope()||editor.saving||editor.editing)return;
   editor.patch({bom:appendInquiry(bom,chosen)});
   close();editor.go('inquiry');
  }catch(e){setIssue(e instanceof Error?e.message:'请检查要追加的配件。');}
 }
 function change(index:number,values:Partial<DeskMaterial>){
  setIssue('');
  setItems(prev=>prev?.map((item,i)=>{
   if(i!==index)return item;
   const row={...item.row,...values};
   if(values.unit!==undefined)row.unitStatus=row.unit.trim()?'confirmed':'unknown';
   setStandardPrice(row,catalog?.standards.find(m=>bomKey(m.name)===bomKey(row.name)));
   return {...item,row,route:{...item.route,unit:row.unit}};
  }));
 }
 const picker=(name:string,accept:string,ref:typeof dxf)=><>
  <input type="file" aria-label={name} ref={ref} hidden accept={accept}
   onChange={e=>{const file=e.target.files?.[0];if(file)extract([file]);e.target.value='';}}/>
  <button type="button" className="small soft" disabled={editor.saving||!!editor.editing} onClick={()=>ref.current?.click()}>{name}</button>
 </>;
 const tools=<>
  {picker(editor.tab==='art'?'读取 DXF 建立询价 BOM':'从 DXF 提取','.dxf',dxf)}
  {picker('从供应商 BOM 追加','.xlsx,.csv',sheet)}
 </>;
 const dialog=files.length>0&&<Dialog open onOpenChange={open=>{if(!open)close();}}>
  <DialogContent className="ie-desk desk-dialog desk-bom-edit desk-inquiry-preview">
   <DialogHeader><DialogTitle>询价清单预览</DialogTitle>
    <DialogDescription>只追加外购配件，保留已有用量、价格和回价。缺单位或用量的项目可先追加，补齐后再询价。</DialogDescription>
   </DialogHeader>
   {state.error?<p role="alert">{state.error} <button type="button" onClick={state.retry}>重试</button></p>:
    !items&&<p role="status">{catalog?'正在识别配件…':'正在读取配件清单…'}</p>}
   {errors.map((err,i)=><p key={i} role="alert">{err}</p>)}
   {!!items?.length&&<>
    <div className="wrap">
     <b>识别 {items.length} 项，选中 {chosen.length} 项</b>
     <button type="button" className="link small" onClick={()=>setIgnored(new Set(chosen.length?items.map(c=>c.row.id):[]))}>
      {chosen.length?'取消全选':'全部选择'}</button>
    </div>
    <div className="scroll"><table aria-label="识别配件">
     <thead><tr>{['追加','物料名称','编码','规格','单位','用量 / 副','核对结果','来源标注'].map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody>{items.map(({row,warning},i)=>{
      const label=(name:string)=>name+'，识别第 '+(i+1)+' 行';
      return <tr key={row.id}>
       <td><input type="checkbox" aria-label={label('追加')} disabled={!!reasons[i]} checked={!reasons[i]&&!ignored.has(row.id)}
        onChange={()=>{const next=new Set(ignored);if(!next.delete(row.id))next.add(row.id);setIgnored(next);}}/></td>
       {(['name','materialCode','specification','unit'] as const).map((key,j)=><td key={key}>
        <input aria-label={label(['物料名称','编码','规格','单位'][j])} value={row[key]??''} maxLength={[500,240,500,40][j]}
         onChange={e=>change(i,{[key]:e.target.value})}/></td>)}
       <td><input type="number" min="0" step="any" aria-label={label('用量')} value={row.usage??''}
        onChange={e=>change(i,{usage:e.target.value===''?null:Number(e.target.value)})}/></td>
       <td>{reasons[i]||(!row.unit.trim()||!row.usage?'待核对单位或用量':'可询价')}</td>
       <td>{row.note||warning||'—'}</td>
      </tr>;
     })}</tbody>
    </table></div>
   </>}
   {issue&&<p role="alert">{issue}</p>}
   <div className="btnrow">
    <button type="button" className="primary" disabled={!chosen.length||editor.saving||!!editor.editing} onClick={apply}>确认追加</button>
    <button type="button" onClick={close}>取消</button>
    {!items?.length&&!!errors.length&&<button type="button" onClick={()=>{close();editor.go('inquiry');}}>手工录入</button>}
   </div>
  </DialogContent>
 </Dialog>;
 return {tools,dialog,extract};
}
