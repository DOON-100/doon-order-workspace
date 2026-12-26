'use client';

import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {unitTypes} from '@/lib/sales-order-entry';
import {defaultPlatingUnit,entryKey,processEntrySchema,processLabels,processList,
 type ProcessEntry,type ProcessKind,type ProcessSettings,type ProcessCommand} from '@/lib/ie-process-settings';
import {getBusinessTeamScope} from './business-team-client';
import {useSourceRead} from './ie-quote-source-shared';
import type {DeskEditorProps} from './ie-desk-types';
import {Field,Input,request} from './ui';
import type {ListTable} from '@/lib/ie-list-tables';
import {processColumns} from '@/lib/ie-process-columns';
import {useDeskCatalog} from './ie-desk-material-editor';
import {DeskPartsList} from './ie-desk-parts-list';
import {ServiceSearchSelect} from './service-search-select';

export function PlatingUnitSelect({label,value,units,onChange}:{
 label:string;value?:string;units:string[];onChange:(unit:string)=>void;
}){
 return <ServiceSearchSelect aria-label={label} placeholder="选单位" value={value??''}
  allowCustom onChange={e=>onChange(e.target.value)}>
  {units.map(unit=><option key={unit} value={unit}>{unit}</option>)}
 </ServiceSearchSelect>;
}
export function platingUnits(entries:ProcessEntry[]){
 const units=new Set(unitTypes);
 for(const e of entries)if(e.kind==='rate'&&!e.disabled&&e.unit)units.add(e.unit);
 return [...units];
}

export function useProcessSettings({detail,saving}:DeskEditorProps){
 const team=getBusinessTeamScope(),id=detail.source.id,draftVersion=detail.draft?.version??0;
 const [notice,setNotice]=useState(''),[failure,setFailure]=useState('');
 const {value,setValue,error,retry}=useSourceRead<ProcessSettings>(
  'ie-process-settings?id='+encodeURIComponent(id)+'&draft='+draftVersion,team,setFailure);
 const entries=useMemo(()=>processList(detail.processCatalog??value?.inheritedCatalog,value?.entries??[]),[detail.processCatalog,value]);
 const [busy,setBusy]=useState(false);
 const operation=useRef<AbortController|null>(null);
 useEffect(()=>()=>{operation.current?.abort();},[]);
 async function save(cmd:ProcessCommand){
  if(saving||operation.current||!value||team!==getBusinessTeamScope())return false;
  const controller=new AbortController();
  operation.current=controller;
  const active=()=>!controller.signal.aborted&&getBusinessTeamScope()===team;
  setBusy(true);setFailure('');setNotice('');
  try{
   const result:ProcessSettings=await request('ie-process-settings-save',
    {...cmd,id,draftVersion,version:value.version,basisKey:detail.basisKey});
   if(!active())return false;
   setValue({...result,inheritedCatalog:value.inheritedCatalog});
   setNotice({catalog:'已更新本客户清单，历史报价未改动。',defaults:'已保存本客户常用参数。',actual:'结案复盘已保存。',
    review:'已复核当前电镀单报。',approve:'已批准当前电镀单报。'}[cmd.action]);
   return true;
  }catch(cause){
   if(active()){
    if([401,403].includes((cause as {status?:number})?.status??0))setValue(null);
    setFailure(cause instanceof Error?cause.message:'保存失败，请重试。');
   }
   return false;
  }finally{
   operation.current=null;
   if(active())setBusy(false);
  }
 }
 const problem=failure||error;
 const status=problem?<div className="desk-note warning wrap" role="alert">{problem}
  <button type="button" className="small" onClick={()=>{setFailure('');retry();}}>重新读取</button></div>:
  busy?<p className="hint" role="status">正在保存…</p>:notice?<p className="hint" role="status">{notice}</p>:null;
 return {value,entries,save,status,busy};
}
export type SettingsEditor=ReturnType<typeof useProcessSettings>;
type Props={kind:ProcessKind;settings:SettingsEditor;close:()=>void;add?:boolean;initial?:ProcessEntry[]};

const bookNames={part:'配件清单',plate:'颜色编号',labor:'工序 / 工艺路线',difficulty:'难度系数',out:'外发项目'} as const;
type Book=keyof typeof bookNames;
type CatalogState=ReturnType<typeof useDeskCatalog>;
type ListsProps={addPart?:boolean;catalogState:CatalogState;close:()=>void};

export function InquiryLists({editor,...props}:ListsProps&{editor:DeskEditorProps}){
 const settings=useProcessSettings(editor);
 return <BasicLists {...props} settings={settings} first="part"/>;
}

export function ProcessManager(props:Props){
 const {kind,settings,close}=props;
 if(props.add||props.initial||kind==='fixed'||kind==='rate'||kind==='condition')return <ProcessEditor {...props}/>;
 return <ProcessLists first={kind} settings={settings} close={close}/>;
}
function ProcessLists(props:{first:Book;settings:SettingsEditor;close:()=>void}){
 const catalogState=useDeskCatalog();
 return <BasicLists {...props} catalogState={catalogState}/>;
}

function BasicLists({first,catalogState,settings,close,addPart}:ListsProps&{first:Book;settings:SettingsEditor}){
 const [kind,setKind]=useState(first),[busy,setBusy]=useState(false);
 const {value,error,retry,setValue}=catalogState;
 const tabs=<nav className="btnrow" aria-label="IE 基础清单分类">
  {(Object.keys(bookNames) as Book[]).map(k=>{
   const count=k==='part'?value?.catalog.standards.length:
    settings.value?settings.entries.filter(entry=>entry.kind===k&&!entry.disabled).length:undefined;
   return <button key={k} type="button" className={kind===k?'small soft':'small'} aria-pressed={kind===k}
    disabled={busy||settings.busy} onClick={()=>setKind(k)}>{bookNames[k]}{count!==undefined?' · '+count:''}</button>;
  })}
 </nav>;
 if(kind!=='part')return <ProcessEditor key={kind} kind={kind} settings={settings} close={close} tabs={tabs}/>;
 return <Dialog open onOpenChange={next=>{if(!next&&!busy)close();}}>
  <DialogContent className="ie-desk desk-dialog desk-process-manager" showCloseButton={!busy} onEscapeKeyDown={e=>{
   if(document.activeElement?.hasAttribute('data-editing-price'))e.preventDefault();
  }}>
   <DialogHeader><DialogTitle>IE 基础清单</DialogTitle>
    <DialogDescription>配件清单与报价 BOM 共用。修改清单不会改写历史报价。</DialogDescription>
   </DialogHeader>
   {tabs}
   {value?<DeskPartsList addPart={addPart} value={value} onSaved={setValue} close={close} setBusy={setBusy}/>:
    error?<div role="alert">{error} <button type="button" onClick={retry}>重新读取</button></div>:<p role="status">正在读取配件清单…</p>}
  </DialogContent>
 </Dialog>;
}

function ProcessEditor({kind,settings,close,add,initial,tabs}:Props&{tabs?:ReactNode}){
 const {entries,value,busy,save,status}=settings;
 const canEdit=!!value?.canEdit;
 const list=entries.filter(item=>item.kind===kind),labels=processColumns[kind];
 const [query,setQuery]=useState('');
 const [error,setError]=useState('');
 const [preview,setPreview]=useState<ProcessEntry[]|undefined>(initial);
 const blank:ProcessEntry={kind,name:'',...(kind==='rate'?{tax:0,unit:defaultPlatingUnit}:kind==='labor'?{factor:1}:{})};
 const [focus,setFocus]=useState<ProcessEntry|undefined>(add?blank:undefined);
 const [reading,setReading]=useState(false);
 const [sheets,setSheets]=useState<ListTable[]>();
 const [sheet,setSheet]=useState('');
 const [chosen,setChosen]=useState<Set<string>>(new Set((initial??[]).map(entryKey)));
 const previous=new Map(list.map(item=>[entryKey(item),item]));
 const [offset,setOffset]=useState(0);
 const matching=(preview??list).filter(item=>Object.values(item).join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const start=Math.min(offset,Math.floor(Math.max(matching.length-1,0)/50)*50);
 const title=processLabels[kind];
 const priceText=(r:ProcessEntry)=>r.price===undefined?'':String(r.price)+(r.tax===13?'（含税）':'');
 const send=async(rows:ProcessEntry[])=>{
  if(!rows.length)return;
  if(new Set(rows.map(entryKey)).size<rows.length){setError('存在重复项目，请合并相同工序或报价、核对单价后再保存。');return;}
  const changing=rows.filter(item=>previous.has(entryKey(item)));
  if(changing.length){
   const diffs=changing.filter(item=>item.price!==previous.get(entryKey(item))?.price||item.tax!==previous.get(entryKey(item))?.tax);
   if(!window.confirm('将更新 '+changing.length+' 项已有清单。'+(diffs.length?'其中 '+diffs.length+' 项价格或税别变化。\n'+
    diffs.slice(0,8).map(item=>item.name+'　'+priceText(previous.get(entryKey(item))!)+' → '+priceText(item)).join('\n'):'')+'\n历史报价不变，确认保存？'))return;
  }
  if(await save({action:'catalog',entries:rows}))close();
 };
 const patch=(change:Partial<ProcessEntry>)=>setFocus(current=>current&&{...current,...change});
 const read=async(file?:File,selected?:string)=>{
  if(reading||(!file&&!sheets))return;
  setReading(true);setError('');setPreview(undefined);
  try{
   const {processTableRows}=await import('@/lib/ie-process-workbook');
   let tables=sheets;
   if(file){
    setSheets(undefined);setSheet('');
    if(!file.size||file.size>12*1024*1024)throw Error('请选择 12 MB 以内的清单。');
    const {readNamedListTables}=await import('@/lib/ie-list-tables');
    tables=readNamedListTables(file.name,new Uint8Array(await file.arrayBuffer()));
    if(tables.length>1){setSheets(tables);return;}
   }
   if(!tables)return;
   const rows=processTableRows(kind,tables,selected).map(row=>
    previous.get(entryKey(row))?.disabled?{...row,disabled:true}:row);
   setPreview(rows);setChosen(new Set(rows.filter(r=>!previous.has(entryKey(r))).map(entryKey)));
   setOffset(0);setQuery('');
  }catch(cause){setError(cause instanceof Error?cause.message:'导入失败，请检查文件格式。');}
  finally{setReading(false);}
 };
 const download=async(template=false)=>{
  const team=getBusinessTeamScope();
  setError('');
  try{
   const {saveProcessList}=await import('@/lib/ie-process-workbook');
   if(team===getBusinessTeamScope())saveProcessList(kind,template?[]:list);
  }catch{setError('下载失败，请重试。');}
 };
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)close();}}>
  <DialogContent className="ie-desk desk-dialog desk-process-manager">
   <DialogHeader><DialogTitle>{focus?(add?'新增':'维护')+title:preview?'确认'+title+'清单':tabs?'IE 基础清单':title+'清单管理'}</DialogTitle>
    <DialogDescription>当前客户专用。新增和调价不会回写已保存的报价。名称、编号或规格变更按新项目登记。</DialogDescription>
   </DialogHeader>
   <fieldset disabled={busy||reading} className="desk-edit stack">
    {!focus&&!preview&&tabs}
    {focus?<><div className="desk-cols three">
     {labels.map(([key,label])=>{
      if(kind==='rate'&&key==='unit')return <Field label={label} key={key}>
       <PlatingUnitSelect label={label} value={focus.unit} units={platingUnits(entries)} onChange={unit=>patch({unit})}/>
      </Field>;
      if(key==='tax')return <Field label={label} key={key}><select aria-label={label} value={focus.tax??0}
       onChange={e=>patch({tax:e.target.value==='13'?13:0})}><option value="0">未税</option><option value="13">含税 13%</option></select></Field>;
      if(key==='bespoke')return <label key={key}><input type="checkbox" checked={!!focus.bespoke} onChange={e=>patch({
       bespoke:e.target.checked,price:undefined,tax:0})}/> 按款询价，不带单价</label>;
      const numeric=key==='price'||key==='factor';
      return <Field label={label} key={key}><Input aria-label={label} type={numeric?'number':'text'} step={numeric?'any':undefined}
       min={numeric?0:undefined} maxLength={key==='remark'?500:240} value={String(focus[key]??'')} disabled={key==='price'&&focus.bespoke}
       onChange={e=>patch({[key]:numeric?e.target.value===''?undefined:Number(e.target.value):e.target.value})}/></Field>;
     })}
    </div>
    <div className="btnrow"><button type="button" className="primary" onClick={()=>{
     const result=processEntrySchema.safeParse(focus);
     if(!result.success)return setError(result.error.issues[0].code==='custom'?result.error.issues[0].message:'请核对名称、单位和价格，单价最多保留六位小数。');
     void send([result.data]);
    }}>保存到清单</button><button type="button" onClick={()=>{setFocus(undefined);setError('');}}>返回清单</button></div></>:
    <>
     <div className="btnrow">
      <Input aria-label="搜索清单" type="search" placeholder="搜索名称、编号或说明" value={query} onChange={e=>{setQuery(e.target.value);setOffset(0);}}/>
      {!preview&&<>
       {canEdit&&<button type="button" onClick={()=>setFocus(blank)}>新增{title}</button>}
       <button type="button" className="small" onClick={()=>download()} disabled={!value}>导出清单</button>
       {canEdit&&<><button type="button" className="small" onClick={()=>download(true)}>下载模板</button>
        <label>导入清单 <input type="file" accept=".xlsx,.csv,.tsv" aria-label="导入清单" onChange={e=>{
         const file=e.target.files?.[0];e.target.value='';void read(file);
        }}/></label></>}
      </>}
     </div>
     {sheets&&<ServiceSearchSelect aria-label="清单工作表" placeholder="选择需要导入的工作表" value={sheet}
      onChange={e=>{setSheet(e.target.value);void read(undefined,e.target.value);}}>
      {sheets.map(({name})=><option key={name} value={name}>{name}</option>)}
     </ServiceSearchSelect>}
     {preview&&<p className="hint">默认勾选新增项目，勾选已有项目会更新原清单。请核对供应商、计价单位和价格。</p>}
     <div className="scroll"><table><thead><tr><th>状态</th>{labels.map(([key,label])=><th key={key}>{label}</th>)}<th>操作</th></tr></thead>
      <tbody>{matching.slice(start,start+50).map((row,i)=>{
       const key=entryKey(row),original=previous.get(key);
       return <tr key={i}><td>{preview?original?row.disabled?'已有 · 停用':'已有':'新增':row.disabled?'停用':'启用'}</td>
        {labels.map(([field])=><td key={field}>{field==='tax'?row.tax===13?'含税 13%':'未税':field==='bespoke'?row.bespoke?'按款':'通用':
         <>{!row[field]&&(kind==='plate'&&field==='name'||kind==='out'&&field==='unit')?'待补':String(row[field]??'')}{preview&&field==='price'&&original&&priceText(original)!==priceText(row)&&<small> 原 {priceText(original)}</small>}</>}</td>)}
        <td>{preview?<input type="checkbox" aria-label={'选择 '+(row.name||row.code)} checked={chosen.has(key)} onChange={e=>{
         const ids=new Set(chosen);if(e.target.checked)ids.add(key);else ids.delete(key);setChosen(ids);
        }}/>:canEdit&&<div className="btnrow">
         <button type="button" className="small" onClick={()=>setFocus(row)}>修改</button>
         <button type="button" className="small" onClick={()=>send([{...row,disabled:!row.disabled}])}>{row.disabled?'启用':'停用'}</button>
        </div>}</td></tr>;
      })}
      {!matching.length&&<tr><td colSpan={labels.length+2}>暂无匹配记录</td></tr>}</tbody></table></div>
     <div className="wrap"><span>共 {matching.length} 项</span>
      {matching.length>50&&<div className="btnrow">
       <button type="button" disabled={!start} onClick={()=>setOffset(start-50)}>上一页</button>
       <button type="button" disabled={start+50>=matching.length} onClick={()=>setOffset(start+50)}>下一页</button></div>}
      {preview&&canEdit&&<button type="button" disabled={!chosen.size} className="primary"
       onClick={()=>send(preview.filter(r=>chosen.has(entryKey(r))))}>确认保存 {chosen.size} 项</button>}
     </div>
    </>}
    {error&&<p role="alert" className="orange">{error}</p>}{status}
    <button type="button" onClick={close}>关闭</button>
   </fieldset>
  </DialogContent>
 </Dialog>;
}
