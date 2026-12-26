'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {checkedStandard,emptyStandard,parseFixedPrice,standardConflict,type DeskCatalogResponse,type DeskStandard} from '@/lib/ie-desk-catalog';
import type {PartsPreview} from '@/lib/ie-desk-parts-io';
import {bomKey,productionSlots,slotTitle} from '@/lib/ie-production-bom';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {show,useSourcePage} from './ie-quote-source-shared';
import {ServiceSearchSelect} from './service-search-select';
import {Field,Input,request} from './ui';

type Props={addPart?:boolean;value:DeskCatalogResponse;onSaved:(data:DeskCatalogResponse)=>void;close:()=>void;setBusy:(busy:boolean)=>void};
type Page=({edit:DeskStandard;index:number;price?:string}|{remove:number}|{sheets:PartsPreview[];index:number})&{version:number};
const labels=['物料名称','字母简称','单位','固定价格（元，未税）','物料编码','BOM 层级与领料去向','投产计划'];
const fields=(r:DeskStandard)=>[r.name,r.abbr,r.unit,r.fixedPrice??null,r.code??'',slotTitle(r.slot),r.launch];
const inputs=[['name','物料名称',120],['abbr','字母简称',40],['unit','单位',40],['code','物料编码',240],['launch','投产计划',500]] as const;

function PriceCell({row,commit}:{row:DeskStandard;commit:(raw:string)=>void}){
 const [draft,setDraft]=useState<string>();
 return <Input className="min-w-24" aria-label={'固定价格，'+row.name} inputMode="decimal" placeholder="未设置"
  data-editing-price={draft!==undefined||undefined} value={draft??row.fixedPrice??''} onChange={e=>setDraft(e.target.value)}
  onBlur={()=>{if(draft!==undefined){commit(draft);setDraft(undefined);}}}
  onKeyDown={e=>{
   if(e.nativeEvent.isComposing)return;
   if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}
   if(e.key==='Escape'&&draft!==undefined){e.preventDefault();e.stopPropagation();setDraft(undefined);}
  }}/>;
}

function ImportPreview({changes}:{changes:PartsPreview['changes']}){
 const model=useSortedExcelColumnFilters(changes,({line,item,before})=>[line,before?'更新':'新增',...fields(item)]);
 const {visible,pager}=useSourcePage(model);
 return <>
  <div className="scroll"><ExcelTable aria-label="配件清单导入预览" filterModel={model}>
   <thead><tr><th>源行</th><th>操作</th>{labels.map(label=><th key={label}>{label}</th>)}</tr></thead>
   <tbody>{visible.map(({line,item,before})=>{
    const old=before&&fields(before);
    return <tr key={line}><td>{line}</td><td>{before?'更新':'新增'}</td>{fields(item).map((value,i)=>
     <td key={i}>{old&&old[i]!==value&&<><s>{show(old[i])}</s> </>}{show(value)}</td>)}</tr>;
   })}{!visible.length&&<tr data-excel-ui><td colSpan={labels.length+2}>没有匹配记录。</td></tr>}</tbody>
  </ExcelTable></div>
  <div className="wrap">{pager}<span>筛选只影响预览，确认后合并全部 {changes.length} 项。</span></div>
 </>;
}

export function DeskPartsList({value,addPart,onSaved,close,setBusy}:Props){
 const {catalog:{standards},version,manage}=value;
 const [query,setQuery]=useState(''),[page,setPage]=useState<Page|undefined>(()=>addPart&&manage?{version,edit:emptyStandard(),index:-1}:undefined);
 const [failure,setFailure]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState(false);
 const file=useRef<HTMLInputElement>(null),mounted=useRef(true),lock=useRef(false);
 const team=getBusinessTeamScope();
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
 const active=()=>mounted.current&&getBusinessTeamScope()===team;
 const matching=useMemo(()=>{
  const terms=bomKey(query).split(/\s+/).filter(Boolean);
  return terms.length?standards.filter(row=>{
   const content=bomKey(fields(row).join(' '));
   return terms.every(term=>content.includes(term));
  }):standards;
 },[standards,query]);
 const model=useSortedExcelColumnFilters(matching,fields);
 const {visible,pager}=useSourcePage(model,query);
 const open=(next?:Page)=>{setPage(next);setFailure('');setNotice('');};
 async function run(operation:()=>Promise<void>){
  if(lock.current||!active())return;
  lock.current=true;setBusy(true);setPending(true);setFailure('');setNotice('');
  try{await operation();}
  catch(error){
   if(active()){
    if([401,403].includes((error as {status?:number}).status??0)){close();return;}
    setFailure(error instanceof Error?error.message:'操作失败，请重试。');
   }
  }finally{
   lock.current=false;
   if(mounted.current){setBusy(false);setPending(false);}
  }
 }
 const save=(rows:DeskStandard[],message:string)=>run(async()=>{
  if(!manage)return;
  if(page&&page.version!==version)throw Error('配件清单已更新，请返回清单重新核对。');
  const updated:DeskCatalogResponse=await request('ie-desk-catalog',{version,standards:rows});
  if(!active())return;
  onSaved(updated);
  if(page){open();setQuery('');model.clearFilters();}
  setNotice(message);
 });
 function changePrice(row:DeskStandard,raw:string){
  setFailure('');setNotice('');
  try{
   const fixedPrice=parseFixedPrice(raw);
   if(fixedPrice===(row.fixedPrice??null))return;
   void save(standards.map(r=>r===row?{...r,fixedPrice}:r),row.name+'的固定价格已'+(fixedPrice===null?'清空':'保存')+'。');
  }catch(cause){setFailure(row.name+'未保存。'+(cause as Error).message);}
 }
 const read=(upload:File)=>run(async()=>{
  if(!manage)return;
  if(upload.size>12*1024*1024)throw Error('请选择 12 MB 以内的文件。');
  const {readPartsSheets}=await import('@/lib/ie-desk-parts-io');
  const sheets=readPartsSheets(upload.name,new Uint8Array(await upload.arrayBuffer()),standards);
  if(active())open({sheets,index:0,version});
 });
 const download=(template=false)=>run(async()=>{
  const {savePartsList}=await import('@/lib/ie-desk-parts-io');
  if(active())savePartsList(template?[]:model.rows,template);
 });
 const back=<button type="button" onClick={()=>open()}>取消</button>;
 const status=<>{failure&&<div role="alert" className="desk-error">{failure}</div>}
  {pending?<p role="status">正在处理…</p>:notice&&<p role="status">{notice}</p>}</>;
 if(manage&&page&&'edit' in page){
  const {edit,index}=page;
  let problem='',item:DeskStandard|undefined;
  try{
   item=checkedStandard(page.price===undefined?edit:{...edit,fixedPrice:parseFixedPrice(page.price)});
   problem=standardConflict(standards,item,index);
  }
  catch(cause){problem=(cause as Error).message;}
  return <fieldset className="desk-edit stack" disabled={pending}>
   <h3>{index<0?'新增配件':'编辑配件'}</h3>
   <div className="grid2">
    {inputs.map(([key,title,max])=><Field key={key} label={title+(key==='code'||key==='launch'?'（选填）':' *')}>
     <Input aria-label={title} value={edit[key]??''} maxLength={max} list={key==='unit'?'desk-standard-units':undefined}
      placeholder={key==='abbr'?'仅填写英文字母':key==='unit'?'选择或输入单位':''}
      onChange={e=>open({...page,edit:{...edit,[key]:e.target.value}})}/>
    </Field>)}
    <datalist id="desk-standard-units">{[...new Set(standards.map(r=>r.unit).filter(Boolean))].map(unit=><option key={unit} value={unit}/>)}</datalist>
    <Field label={labels[3]+'（选填）'}>
     <Input aria-label="固定价格" inputMode="decimal" placeholder="留空不带价" value={page.price??edit.fixedPrice??''}
      onChange={e=>open({...page,price:e.target.value})}/>
    </Field>
    <Field label={labels[5]}>
     <select aria-label={labels[5]} value={edit.slot} onChange={e=>open({...page,edit:{...edit,slot:e.target.value as DeskStandard['slot']}})}>
      {productionSlots.map(slot=><option key={slot} value={slot}>{slotTitle(slot)}</option>)}
     </select>
    </Field>
   </div>
   <p className="hint">简称自动转为大写。固定价格按人民币未税单价填写，最多 6 位小数。修改只影响之后选入的配件。</p>
   <span role="status">{problem||'必填资料齐全，可以保存'}</span>
   {status}
   <div className="btnrow"><button type="button" className="primary" disabled={!!problem} onClick={()=>{
    if(!item)return;
    const next=[...standards];next[index<0?next.length:index]=item;
    void save(next,'已保存配件 '+item.name+'。');
   }}>保存</button>{back}</div>
  </fieldset>;
 }
 if(manage&&page&&'remove' in page)return <fieldset className="desk-edit stack" disabled={pending}>
  <h3>从配件清单中删除记录</h3>
  <p>{standards[page.remove]&&fields(standards[page.remove]).filter(v=>v!=null&&v!=='').join(' · ')}</p>
  <p className="hint">已填入报价单的记录会保留。商品结构用料方案不受影响。</p>
  {status}
  <div className="btnrow"><button type="button" className="primary" onClick={()=>
   save(standards.filter((_,i)=>i!==page.remove),'已从清单中删除该配件。')}>确认删除</button>{back}</div>
 </fieldset>;
 if(manage&&page&&'sheets' in page){
  const p=page.sheets[page.index];
  return <fieldset className="desk-edit stack" disabled={pending}>
   <h3>导入预览 · 配件清单</h3>
   {page.sheets.length>1?<ServiceSearchSelect aria-label="选择工作表" value={String(page.index)} onChange={e=>open({...page,index:Number(e.target.value)})}>
    {page.sheets.map((s,i)=><option key={s.name} value={i}>{s.name}</option>)}
   </ServiceSearchSelect>:<span>工作表 {p.name}</span>}
   <p>新增 {p.added}　更新 {p.updated}　相同 {p.same}　重复跳过 {p.duplicates}　空值保留 {p.preserved}</p>
   <p className="hint">按完整名称或物料编码匹配，只合并当前工作表，选填项空白时保留原值。</p>
   {!!p.issues.length&&<div role="alert" className="desk-error">有 {p.issues.length} 项需修正，本次未写入。
    {p.issues.slice(0,8).map((message,i)=><div key={i}>{message}</div>)}</div>}
   {p.changes.length?<ImportPreview key={page.index} changes={p.changes}/>:<p>没有可新增或更新的记录。</p>}
   {status}
   <div className="btnrow"><button type="button" className="primary" disabled={!p.changes.length||!!p.issues.length}
    onClick={()=>save(p.next,'已导入 '+p.changes.length+' 条配件。')}>确认导入 {p.changes.length} 条</button>{back}</div>
  </fieldset>;
 }
 return <fieldset className="desk-edit stack" disabled={pending}>
  <div className="wrap">
   <Input type="search" aria-label="搜索配件清单" placeholder="搜索配件清单" value={query} onChange={e=>setQuery(e.target.value)}/>
   <div className="btnrow">
    <button type="button" onClick={()=>download(true)}>下载空模板</button>
    <button type="button" disabled={!model.rows.length} onClick={()=>download()}>导出清单</button>
    {manage&&<>
     <input hidden type="file" accept=".xlsx,.csv,.tsv" aria-label="导入配件清单" ref={file} onChange={e=>{
      const upload=e.target.files?.[0];e.target.value='';if(upload)void read(upload);
     }}/>
     <button type="button" onClick={()=>file.current?.click()}>导入清单</button>
     <button type="button" className="primary" onClick={()=>open({version,edit:emptyStandard(),index:-1})}>新增配件</button>
    </>}
   </div>
  </div>
  <p className="hint">共 {standards.length} 项标准配件，支持 XLSX、CSV 和 TSV。一级按半成品分类领料，二级直发包装或半成品回货。
   {manage&&'固定价格按 Enter 或离开单元格保存，Esc 取消，清空后不再带价。'}</p>
  {status}
  <div className="scroll"><ExcelTable aria-label="配件清单" filterModel={model}>
   <thead><tr>{labels.map(label=><th key={label}>{label}</th>)}{manage&&<th data-excel-no-filter="">操作</th>}</tr></thead>
   <tbody>{visible.map(row=>{
    const index=standards.indexOf(row);
    return <tr key={row.name}>{fields(row).map((value,i)=><td key={i}>
     {i===3&&manage?<PriceCell row={row} commit={raw=>changePrice(row,raw)}/>:!value&&(i===1||i===2)?'待补':show(value)}
    </td>)}
     {manage&&<td><div className="btnrow">
      <button type="button" className="small" onClick={()=>open({edit:row,index,version})}>{!row.abbr||!row.unit?'补全资料':'编辑'}</button>
      <button type="button" className="small" onClick={()=>open({remove:index,version})}>删除</button>
     </div></td>}
    </tr>;
   })}{!visible.length&&<tr><td colSpan={labels.length+(manage?1:0)}>没有匹配记录。</td></tr>}</tbody>
  </ExcelTable></div>
  <div className="wrap">{pager}<button type="button" onClick={close}>关闭</button></div>
 </fieldset>;
}
