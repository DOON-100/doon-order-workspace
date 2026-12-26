'use client';

import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import type {DeskCatalogResponse} from '@/lib/ie-desk-catalog';
import {deskLinePrice,editableBom} from '@/lib/ie-desk-materials';
import {fixedPriceChanges,type PriceChange} from '@/lib/ie-desk-inquiry-edit';
import type {IeSourceInput} from '@/lib/ie-quote-source';
import {getBusinessTeamScope} from './business-team-client';
import type {useDeskCatalog} from './ie-desk-material-editor';
import type {DeskEditorProps} from './ie-desk-types';
import {request} from './ui';

type Pending={catalog:DeskCatalogResponse;changes:PriceChange[]};
export function useFixedPrices(editor:DeskEditorProps,state:ReturnType<typeof useDeskCatalog>){
 const [pending,setPending]=useState<Pending>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const team=getBusinessTeamScope(),active=useRef(true),lock=useRef(false);
 useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[editor.input.id,team]);
 useEffect(()=>{
  if(!pending)return;
  editor.setAuxDirty(true);
  return ()=>editor.setAuxDirty(false);
 },[pending,editor.setAuxDirty]);
 function applyPrice(fields:Partial<IeSourceInput>,edited?:Set<string>){
  const {input,detail}=editor,catalog=state.value;
  const bom=fields.bom??editableBom(detail.source,input,detail.bomRouting);
  const changes=catalog?.manage?fixedPriceChanges(input,fields,bom,catalog.catalog.standards,edited):[];
  editor.patch(fields);
  if(catalog&&changes.length){setError('');setPending({catalog,changes});}
 }
 function reviewPrice(id:string){
  const {input,detail}=editor,catalog=state.value;
  const edit=input.materialEdits.find(e=>e.id===id);
  if(!catalog?.manage||!edit||edit.offer||edit.basePrice==null)return;
  const bom=editableBom(detail.source,input,detail.bomRouting);
  const changes=fixedPriceChanges({...input,materialEdits:[]},{materialEdits:[edit]},bom,catalog.catalog.standards);
  if(changes.length){setError('');setPending({catalog,changes});}
 }
 function close(){if(!lock.current)setPending(undefined);}
 async function update(){
  if(!pending||lock.current||team!==getBusinessTeamScope())return;
  const {catalog,changes}=pending;
  const indexes=new Map(changes.map(item=>[item.index,item.price]));
  const standards=catalog.catalog.standards.map((item,index)=>indexes.has(index)?{...item,fixedPrice:indexes.get(index)}:item);
  lock.current=true;setBusy(true);setError('');
  const valid=()=>active.current&&team===getBusinessTeamScope();
  try{
   const saved:DeskCatalogResponse=await request('ie-desk-catalog',{version:catalog.version,standards});
   if(!valid())return;
   state.setValue(saved);
   const byId=new Map(changes.flatMap(c=>c.ids.map(id=>[id,c.price] as const)));
   const {input,detail}=editor;
   const bom=editableBom(detail.source,input,detail.bomRouting);
   const automatic=new Set<string>();
   const rows=bom.rows.map(row=>{
    const price=byId.get(row.id);
    if(price===undefined)return row;
    const next={...row,basePrice:price,priceBasis:'standard' as const};
    if(deskLinePrice(input,next,price).picked==='standard')automatic.add(row.id);
    return next;
   });
   // 仍有回价或 A/B 选择的行继续保留本单手调，以免切回其他价格。
   for(const item of input.rfq?.applied??[])automatic.delete(item.id);
   const materialEdits=input.materialEdits.flatMap(edit=>{
    if(!automatic.has(edit.id)||edit.offer||edit.basePrice!==byId.get(edit.id))return [edit];
    const next={...edit};
    delete next.basePrice;
    return next.usage!==undefined||next.coefficient!==undefined?[next]:[];
   });
   editor.patch({bom:{...bom,rows},materialEdits});
   setPending(undefined);
  }catch(cause){
   if(!valid())return;
   setError((cause instanceof Error?cause.message:'更新固定价格失败。')+' 本次报价已保留手填价格。');
   if([401,403,409].includes((cause as {status?:number}).status??0))state.retry();
  }finally{
   lock.current=false;if(valid())setBusy(false);
  }
 }
 const prompt=pending&&<Dialog open onOpenChange={open=>{if(!open)close();}}>
  <DialogContent className="ie-desk desk-dialog" showCloseButton={!busy}>
   <DialogHeader><DialogTitle>是否更新配件清单的固定价格？</DialogTitle>
    <DialogDescription>手填单价已用于本次报价。更新固定价格后，以后选用这些配件会带入新价，其他已保存报价保持原价。</DialogDescription>
   </DialogHeader>
   <div className="scroll">
    <table aria-label="固定价格变更"><thead><tr><th>配件</th><th>单位</th><th>原固定价（元）</th><th>本次未税价（元）</th></tr></thead>
     <tbody>{pending.changes.map(({index,price})=>{
      const part=pending.catalog.catalog.standards[index];
      return <tr key={index}><td>{part.name}</td><td>{part.unit}</td><td>{part.fixedPrice}</td><td>{price}</td></tr>;
     })}</tbody>
    </table>
   </div>
   {error&&<p role="alert">{error}</p>}
   <DialogFooter>
    <Button type="button" variant="outline" disabled={busy} onClick={close}>仅本次使用</Button>
    <Button type="button" disabled={busy||state.value?.version!==pending.catalog.version} onClick={update}>{busy?'更新中…':'更新固定价格'}</Button>
   </DialogFooter>
  </DialogContent>
 </Dialog>;
 return {applyPrice,prompt,reviewPrice};
}
