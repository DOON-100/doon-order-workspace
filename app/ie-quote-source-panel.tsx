'use client';
import {deskSource} from '@/lib/ie-desk-materials';
import {patchProcessFees} from '@/lib/ie-source-process';
import type {IeRfqTarget} from '@/lib/ie-quote-source';

import {useCallback,useEffect,useMemo,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Tabs,TabsContent,TabsList,TabsTrigger} from '@/components/ui/tabs';
import type {
 IeQuoteSource,IeSourceAmounts,IeSourceDetail,IeSourceInput,IeSourceSummary,IeSourceTrial,
} from '@/lib/ie-quote-source';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {money,ReadFailure,reportFailure,show,useSourcePage,useSourceRead,type RejectSource} from './ie-quote-source-shared';
import {MaterialUnits,suggestion} from './ie-source-materials';
import {TrialFields} from './ie-source-trial-fields';
import {dateTime,Empty,Input,request} from './ui';
import './styles/ie-quote-source.css';

type Props={revision:number;onDirtyChange:(dirty:boolean)=>void};
type UnitChange=IeSourceInput['units'][number];
const listHeaders=['款号','色号','客户编号','客户名称','图号','图纸版次','数量','类别','待核单位','同款候选','文件名','来源版本','核价草稿'];
const sourceType=(row:IeSourceSummary|IeQuoteSource)=>row.basisOnly?'仅供参考':'待核价';
const listValues=(row:IeSourceSummary)=>[
 row.model,row.color,row.customerCode,row.customerName,row.drawingNo,row.drawingVersion,row.quantity,
 sourceType(row),row.pendingUnits,row.candidateCount,row.filenameMismatch?'有差异':'无差异',row.version,
 row.draftVersion?'草稿 v'+row.draftVersion:'未保存',
];
const colorLabels={exact:'相同',possible:'可能相同',different:'未知或未匹配'};
const comparisonRows:[keyof IeSourceAmounts,string][]=[
 ['material','材料净额'],['loss','材料损耗'],['plating','电镀费'],['cost','工程成本'],['cny','人民币报价'],['usd','美元报价'],
];
const discard=()=>window.confirm('放弃本轮单位确认及试算参数修改？');

export default function IeQuoteSourcePanel({revision,onDirtyChange}:Props){
 const team=getBusinessTeamScope();
 return <SourceSession key={JSON.stringify([team,revision])} team={team} onDirtyChange={onDirtyChange}/>;
}

function SourceSession({team,onDirtyChange}:{team:string;onDirtyChange:Props['onDirtyChange']}){
 const [invalid,setInvalid]=useState('');
 return <section className="panel section-pad ieq-card ieq-source">
  <h2>来源核对</h2>
  <p className="ieq-help">按客户、款色和图纸查找来源。保存核价草稿可保留单位、单价和试算参数，不会修改原件或发布正式报价。</p>
  {invalid?<ReadFailure message={invalid} retry={()=>setInvalid('')}/>:<SourceList team={team} reject={setInvalid} onDirtyChange={onDirtyChange}/>}
 </section>;
}

function SourceList({team,reject,onDirtyChange}:{team:string;reject:RejectSource;onDirtyChange:Props['onDirtyChange']}){
 const {value,setValue,error,retry}=useSourceRead<{items:IeSourceSummary[]}>('ie-quote-sources',team,reject);
 const [search,setSearch]=useState('');
 const [selected,setSelected]=useState<IeSourceSummary|null>(null);
 const [dirty,setDirty]=useState(false);
 const [saving,setSaving]=useState(false);
 const trigger=useRef<HTMLButtonElement|null>(null);
 useEffect(()=>{onDirtyChange(dirty);},[dirty,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange(false),[onDirtyChange]);
 const records=useMemo(()=>{
  const items=value?.items??[],key=search.trim().toLowerCase();
  return key?items.filter(item=>listValues(item).some(v=>String(v??'').toLowerCase().includes(key))):items;
 },[value,search]);
 const model=useSortedExcelColumnFilters(records,listValues);
 const {visible,pager}=useSourcePage(model,search);
 const open=(row:IeSourceSummary,event:MouseEvent<HTMLButtonElement>)=>{
  trigger.current=event.currentTarget;
  setSelected(row);
 };
 const close=()=>{
  if(saving||(dirty&&!discard()))return;
  setSelected(null);setDirty(false);
 };
 const updateSummary=useCallback((detail:IeSourceDetail)=>{
  const {source,draft,trial}=detail;
  setValue(current=>{
   const row=current?.items.find(item=>item.id===source.id),draftVersion=draft?.version??null;
   if(!current||!row||(row.draftVersion===draftVersion&&row.pendingUnits===trial.pendingUnits))return current;
   return {items:current.items.map(item=>item===row?{...item,pendingUnits:trial.pendingUnits,draftVersion}:item)};
  });
 },[setValue]);
 if(error)return <ReadFailure message={error} retry={retry}/>;
 if(!value)return <p role="status">正在读取报价来源…</p>;
 if(!value.items.length)return <Empty title="暂无可核对的来源" detail="当前授权范围内没有报价来源记录。"><Button variant="outline" onClick={retry}>重新读取</Button></Empty>;
 return <>
  <div className="row-actions ieq-source-search">
   <Input type="search" aria-label="搜索报价来源" placeholder="搜索客户、款号、色号或图号" value={search} onChange={event=>setSearch(event.target.value)}/>
   <span className="muted">匹配 {model.rows.length} / {value.items.length} 条</span>
   <Button size="sm" variant="outline" disabled={!search&&!Object.keys(model.filters).length} onClick={()=>{setSearch('');model.clearFilters();}}>清空筛选</Button>
  </div>
  <div className="ieq-source-scroll">
   <ExcelTable aria-label="报价来源清单" filterModel={model}>
    <thead><tr>{listHeaders.map(label=><th key={label}>{label}</th>)}<th data-excel-no-filter>操作</th></tr></thead>
    <tbody>{visible.map(row=><tr key={row.id}>
     {listValues(row).map((v,i)=><td key={listHeaders[i]}>{i===0
      ?<Button variant="link" size="sm" className="px-0" onClick={event=>open(row,event)}>{v||'查看来源'}</Button>
      :show(v)}</td>)}
     <td><Button variant="ghost" size="sm" onClick={event=>open(row,event)}>查看详情</Button></td>
    </tr>)}</tbody>
   </ExcelTable>
  </div>
  {model.rows.length?pager:<Empty title="没有匹配的来源" detail="请调整搜索词或清空筛选。"/>}
  <Dialog open={!!selected} onOpenChange={next=>{if(!next)close();}}>
   <DialogContent className="ieq-source-dialog" showCloseButton={!saving} onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus();}}>
    <DialogHeader>
     <DialogTitle>来源核对详情</DialogTitle>
     <DialogDescription>{[selected?.customerName,selected?.model,selected?.color].filter(Boolean).join(' · ')}{dirty?' · 本轮有修改':''}</DialogDescription>
    </DialogHeader>
    {selected&&<SourceRead key={selected.id} selected={selected} team={team} reject={reject} onDirtyChange={setDirty}
     saving={saving} setSaving={setSaving} updateSummary={updateSummary}/>}
    <div className="row-actions justify-end"><Button variant="outline" disabled={saving} onClick={close}>关闭详情</Button></div>
   </DialogContent>
  </Dialog>
 </>;
}

type DetailProps={
 team:string;reject:RejectSource;onDirtyChange:Props['onDirtyChange'];
 saving:boolean;setSaving:(value:boolean)=>void;
};
function SourceRead({selected,updateSummary,...props}:DetailProps&{selected:IeSourceSummary;updateSummary:(detail:IeSourceDetail)=>void}){
 const {value,setValue,error,retry}=useSourceRead<IeSourceDetail>('ie-quote-sources?id='+encodeURIComponent(selected.id),props.team,props.reject);
 const changed=value&&(value.source.id!==selected.id||value.source.version!==selected.version||
  value.source.customerAccountId!==selected.customerAccountId);
 useEffect(()=>{
  if(changed)props.reject('来源版本或客户已变更，请重新读取。');
  else if(value)updateSummary(value);
 },[value,changed,props.reject,updateSummary]);
 if(error)return <ReadFailure message={error} retry={retry}/>;
 return value&&!changed?<SourceReview {...props} detail={value} reload={retry} accept={setValue}/>:<p role="status">正在读取来源详情…</p>;
}

function SourceFacts({values}:{values:[string,string|number|null][]}){
 return <div className="ieq-record-context">{values.map(([name,value])=><div key={name}><span>{name}</span><strong>{show(value)}</strong></div>)}</div>;
}

function SourceIdentity({source:s,candidates}:IeSourceDetail){
 return <>
  <SourceFacts values={[
   ['客户名称',s.customerName],['客户编号',s.customerCode],['款号',s.model],['色号',s.color],
   ['图号',s.drawingNo],['图纸版次',s.drawingVersion],['原数量',s.quantity],['类别',sourceType(s)],
   ['原件文件名',s.filename],['内嵌文件名',s.sourceFilename],['工作表',s.sheet],['页签序号',s.sheetIndex],
   ['来源版本',s.version],['材料行精度',s.precision+' 位小数'],['材料损耗率',s.lossPercent===null?null:s.lossPercent+'%'],['原件摘要',s.sha256],
  ]}/>
  {s.sourceFilename!==s.filename&&<p className="ieq-alert warning">{s.sourceFilename?'内嵌文件名与原件不一致':'来源未提供内嵌文件名'}，请按页签和原件摘要核对。</p>}
  <h3>同款候选</h3>
  {candidates.length?<div className="ieq-source-scroll">
   <ExcelTable aria-label="同款报价候选">
    <thead><tr>{['报价单号','版本','款号','色号','色号比对','图号','图纸版次','数量下限','数量上限'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{candidates.map(row=><tr key={JSON.stringify([row.id,row.lineId])}>
     {[row.quoteNo,row.version,row.model,row.color,colorLabels[row.colorMatch],row.drawingNo,row.drawingVersion,row.quantityMin??row.quantity,row.quantityMax??row.quantity].map((v,i)=><td key={i}>{show(v)}</td>)}
    </tr>)}</tbody>
   </ExcelTable>
  </div>:<p className="ieq-help">当前授权范围内没有同款报价候选。</p>}
 </>;
}

function pricingKey(input:IeSourceInput){
 const {units,...pricing}=input;
 if(input.materialEdits.some(edit=>edit.offer))return JSON.stringify([pricing,units.map(v=>[v.id,v.unit])]);
 return JSON.stringify(pricing);
}

export function useSourceTrial(input:IeSourceInput,detail:IeSourceDetail,team:string,reject:RejectSource){
 const [attempt,setAttempt]=useState(0);
 const [result,setResult]=useState<{key:string;trial?:IeSourceTrial;error?:string}|null>(null);
 const latest=useRef(input);
 useEffect(()=>{latest.current=input;},[input]);
 // 普通单位确认只改变待核行数。引用供应商价格时还要校验折算单位和起订量。
 const key=useMemo(()=>pricingKey(input),[input]);
 const savedKey=useMemo(()=>pricingKey(detail.input),[detail.input]);
 const sourceKey=useMemo(()=>detail.initial&&pricingKey(detail.initial.input),[detail.initial]);
 const known=key===savedKey?detail.trial:key===sourceKey?detail.initial.trial:undefined;
 useEffect(()=>{
  setResult(null);
  if(known)return;
  const controller=new AbortController();
  const active=()=>!controller.signal.aborted&&team===getBusinessTeamScope();
  const timer=setTimeout(async()=>{
   if(!active())return;
   try{
    const trial:IeSourceTrial=await request('ie-quote-source-preview',latest.current,{signal:controller.signal});
    if(active())setResult({key,trial});
   }catch(cause){
    if(active())reportFailure(cause,reject,error=>setResult({key,error}));
   }
  },250);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[key,team,reject,attempt,known]);
 const current=result?.key===key?result:null;
 return {trial:known??current?.trial,error:known?undefined:current?.error,retry:()=>setAttempt(n=>n+1)};
}

export type SourceEditor={
 saveRfq:(next:IeSourceInput,file?:File,targets?:IeRfqTarget[])=>Promise<boolean>;
 saveForSync:()=>Promise<IeSourceDetail|undefined>;
 input:IeSourceInput;trial?:IeSourceTrial;patch:(fields:Partial<IeSourceInput>)=>void;
 editing:UnitChange|null;edit:(value:UnitChange|null)=>void;
 dirty:boolean;canSave:boolean;save:()=>Promise<void>;saved:boolean;
 trialError?:string;retry:()=>void;failure?:string;reset:()=>void;restore:()=>void;
};
export function SourceReview({detail,team,reject,onDirtyChange,saving,setSaving,accept,reload,children}:DetailProps&{
 detail:IeSourceDetail;accept:(value:IeSourceDetail)=>void;reload:()=>void;
 children?:(editor:SourceEditor)=>ReactNode;
}){
 const {input:baseline,draft}=detail;
 const [input,setInput]=useState(baseline);
 const s=useMemo(()=>deskSource(detail.source,input),[detail.source,input]);
 const [editing,setEditing]=useState<UnitChange|null>(null);
 const [failure,setFailure]=useState<{message:string;conflict:boolean}|null>(null);
 const [saved,setSaved]=useState(false);
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
 const trial=useSourceTrial(input,detail,team,reject);
 const changes=useMemo(()=>new Map(input.units.map(unit=>[unit.id,unit])),[input.units]);
 const pending=s.materials.filter(m=>m.unitStatus!=='confirmed'&&!changes.has(m.id));
 const edited=s.materials.find(m=>m.id===editing?.id);
 const inputKey=useMemo(()=>JSON.stringify(input),[input]);
 const baselineKey=useMemo(()=>JSON.stringify(baseline),[baseline]);
 const sourceKey=useMemo(()=>JSON.stringify(detail.initial?.input),[detail.initial]);
 const different=inputKey!==baselineKey;
 const dirty=different||!!(editing&&edited&&(editing.reason||editing.unit!==suggestion(edited)));
 useEffect(()=>{onDirtyChange(dirty||saving);},[dirty,saving,onDirtyChange]);
 const replace=(next:IeSourceInput)=>{
  if(lock.current)return;
  setInput(next);setSaved(false);
  setFailure(previous=>previous?.conflict?previous:null);
 };
 const patch=(fields:Partial<IeSourceInput>)=>replace({...input,...patchProcessFees(input,fields)});
 const canSave=!!detail.basisKey&&!!trial.trial&&!editing&&!failure?.conflict&&(!draft||different||detail.needsReview===true);
 const persist=async(next:IeSourceInput,file?:File,targets?:IeRfqTarget[])=>{
  if(!detail.basisKey||editing||failure?.conflict||saving||lock.current||getBusinessTeamScope()!==team)return;
  const active=()=>alive.current&&getBusinessTeamScope()===team;
  lock.current=true;setSaving(true);setFailure(null);setSaved(false);
  try{
   const payload={input:next,basisKey:detail.basisKey,draftVersion:draft?.version??0,targets};
   const form=file?new FormData():undefined;
   if(form&&file){form.set('payload',JSON.stringify(payload));form.set('file',file);}
   const result:IeSourceDetail=await request('ie-quote-source-save',form??payload);
   if(!active())return;
   if(result?.source?.id!==s.id||result.source.customerAccountId!==s.customerAccountId||
      result.source.version!==s.version||!result.draft?.version||result.basisKey!==detail.basisKey||
      !result.initial?.input||!result.initial.trial||!result.trial||result.input?.id!==s.id||result.input.version!==s.version)
    throw new Error('未收到完整的草稿回执，请重新读取核对。');
   accept(result);setInput(result.input);setSaved(true);return result;
  }catch(cause){
   if(!active())return;
   const status=(cause as {status?:number}).status;
   const message=cause instanceof Error?cause.message:'未能确认保存结果，请重新读取核对。';
   if(status===401||status===403)reject(message);
   else setFailure({message,conflict:status===409});
  }finally{
   lock.current=false;
   if(active())setSaving(false);
  }
 };
 const save=async()=>{if(canSave)await persist(input);};
 const restored=baseline.rfq?{...detail.initial.input,rfq:{...baseline.rfq,applied:[]}}:detail.initial.input;
 if(children)return children({
  saveRfq:async(...args)=>!!await persist(...args),saveForSync:()=>persist(input),
  input,trial:trial.trial,patch,editing,edit:setEditing,dirty,canSave,save,saved,trialError:trial.error,
  retry:trial.retry,failure:failure?.message,reset:()=>{replace(baseline);setEditing(null);},
  restore:()=>{replace(restored);setEditing(null);}
 });
 return <fieldset className="ieq-source-editor" disabled={saving} aria-busy={saving}>
 <Tabs defaultValue="source" className="ieq-source-tabs">
  <TabsList aria-label="来源核对内容">
   <TabsTrigger value="source">来源与同款</TabsTrigger>
   <TabsTrigger value="units">材料单位</TabsTrigger>
   <TabsTrigger value="trial">费用与差异</TabsTrigger>
  </TabsList>
  <div className="row-actions">
   <span className={'ieq-pill '+(pending.length?'warning':'good')}>待核单位 {pending.length} / {s.materials.length} 行</span>
   {trial.error?<div className="row-actions" role="alert">{trial.error}<Button size="sm" variant="outline" onClick={trial.retry}>重新试算</Button></div>
    :<span className="muted" role="status">{trial.trial?'已自动试算':'正在试算…'}</span>}
   <Button size="sm" onClick={save} disabled={!canSave||saving}>{saving?'保存中…':'保存核价草稿'}</Button>
   <Button size="sm" variant="ghost" disabled={!dirty} onClick={()=>{if(discard()){replace(baseline);setEditing(null);}}}>重置本轮修改</Button>
   {draft&&<Button size="sm" variant="ghost" disabled={!detail.initial||(!editing&&inputKey===sourceKey)}
    onClick={()=>{
     if(window.confirm('恢复本来源的初始试算参数和材料单位？再次保存后才会更新草稿。')){
      replace(restored);setEditing(null);
     }
    }}>恢复来源参数</Button>}
  </div>
  {draft&&<div className="row-actions" role="status">
   <span className="ieq-pill neutral">草稿 v{draft.version}</span>
   <span className="muted">{draft.updatedBy} · {dateTime(draft.updatedAt)}</span>
   {saved&&!dirty?<span>已保存，未发布正式报价。</span>:<span className="muted">{dirty?'本轮修改未保存':'核价草稿，未发布正式报价。'}</span>}
  </div>}
  {editing&&<span className="muted">请先确认或取消正在编辑的单位，再保存草稿。</span>}
  {failure&&<div className="row-actions error" role="alert">
   <span>{failure.message}{failure.conflict?' 本轮输入已保留，请核对后重新读取。':''}</span>
   <Button size="sm" variant="outline" onClick={()=>{if(!dirty||discard()){onDirtyChange(false);reload();}}}>重新读取</Button>
  </div>}
  <TabsContent value="source"><SourceIdentity {...detail}/></TabsContent>
  <TabsContent value="units">
   {!!s.unpricedCount&&<p className="ieq-alert warning">原表另有 {s.unpricedCount} 行未定价参考材料，未计入本轮金额。请按来源工作表核对。</p>}
   <MaterialUnits input={input} customerAccountId={s.customerAccountId} quantity={input.quantity} materials={s.materials} changes={changes} editing={editing} edit={setEditing} rfq={input.rfq}
    edits={input.materialEdits} onEdits={materialEdits=>patch({materialEdits})}
    amounts={trial.trial?.materialAmounts} onChange={units=>patch({units})}/>
  </TabsContent>
  <TabsContent value="trial">
   <TrialFields detail={detail} input={input} patch={patch} trial={trial.trial}/>
   {pending.length>0&&<p className="ieq-help">仍有 {pending.length} 行单位待核。试算按本轮用量和单价计算，单位未换算，仅供比对。</p>}
   {trial.trial?.issues.length?<ul className="ieq-alert warning">{trial.trial.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>:null}
   <AmountComparison original={s.original} amounts={trial.trial?.amounts}/>
  </TabsContent>
 </Tabs>
 </fieldset>;
}

function AmountComparison({original,amounts}:{original:IeSourceAmounts;amounts?:IeSourceAmounts}){
 return <div className="ieq-source-scroll">
  <ExcelTable aria-label="原价与试算差异">
   <thead><tr>{['项目','原值','试算值','差额'].map(label=><th key={label}>{label}</th>)}</tr></thead>
   <tbody>{comparisonRows.map(([key,name])=>{
    const before=original[key],after=amounts?.[key];
    const delta=before!==null&&after!=null?Number((after-before).toFixed(6)):null;
    return <tr key={key}>
     <td>{name}</td>
     <td data-filter-value={before??''}>{before===null?'—':money.format(before)}</td>
     <td data-filter-value={after??''}>{!amounts?'未试算':after==null?'待核':money.format(after)}</td>
     <td data-filter-value={delta??''}>{delta? <strong className="ieq-source-delta">{money.format(delta)}</strong>:show(delta)}</td>
    </tr>;
   })}</tbody>
  </ExcelTable>
 </div>;
}
