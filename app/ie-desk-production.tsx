'use client';

import {memo,useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Download,Plus} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {
 bomKey,destination,emptyLine,netQuantity,productionDifferences,productionPlan,productionSlots,reviewProduction,slotTitle,
 type BomDifference,type BomLine,type ProductionData,type ProductionView,type SemiGroup
} from '@/lib/ie-production-bom';
import type {BomExport,BomImport} from '@/lib/ie-production-bom-workbook';
import {getBusinessTeamScope} from './business-team-client';
import {money,useSourceRead} from './ie-quote-source-shared';
import type {DeskEditorProps} from './ie-desk-types';
import {request} from './ui';
import './styles/ie-desk-production.css';

type Props=DeskEditorProps&{onBack:()=>void};
type Modal='lock'|'rebase'|'issues'|BomImport;
const amount=(n:number|null)=>n===null?'—':money.format(n);
const numberValue=(el:HTMLInputElement)=>el.value===''||!Number.isFinite(el.valueAsNumber)?null:el.valueAsNumber;
const fileTitles={template:'生产BOM',pack:'包装备料',kingdee:'金蝶BOM'};

function sameMaterial(row:BomLine,quote:BomLine){
 return !!row.name.trim()&&bomKey(row.name)===bomKey(quote.name)&&bomKey(row.pos)===bomKey(quote.pos)&&
  (!row.code.trim()||!quote.code.trim()||bomKey(row.code)===bomKey(quote.code))&&
  (!row.unit.trim()||!quote.unit.trim()||bomKey(row.unit)===bomKey(quote.unit));
}
function routingSummary(data:ProductionData,view:ProductionView){
 const sources=new Map(view.quote.rows.map(row=>[row.id,row]));
 const saved=new Map(view.data.rows.map(row=>[row.id,row]));
 const reasons=new Map<string,string>(),fill=new Map<string,BomLine['slot']>();
 let matched=0,pending=0;
 for(const row of data.rows){
  if(row.skip)continue;
  if(!row.slot)pending++;
  const quote=sources.get(row.id);
  if(!quote?.slot||quote.skip||!sameMaterial(row,quote))continue;
  if(row.slot===quote.slot){
   matched++;
   const rule=view.routing?.[row.id];
   if(!view.locked&&rule?.slot===row.slot&&rule.reason)reasons.set(row.id,rule.reason);
  }else if(!row.slot&&!view.locked&&view.version&&view.originChanged){
   const previous=saved.get(row.id);
   if(previous&&!previous.skip&&!previous.slot&&sameMaterial(previous,quote))fill.set(row.id,quote.slot);
  }
 }
 return {matched,pending,reasons,fill};
}

function Table({titles,children}: {titles:string[];children:ReactNode}){
 return <div className="scroll"><table><thead><tr>{titles.map((title,i)=>
  <th key={i} className={title.startsWith('#')?'num':''}>{title.replace(/^#/,'')}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function Differences({rows}:{rows:BomDifference[]}){
 return <Table titles={['物料','类型','核对内容']}>{rows.map(([name,type,info],i)=>
  <tr key={i}><td>{name}</td><td>{type}</td><td>{info}</td></tr>)}</Table>;
}
function NumberCell({label,value,change,readonly,placeholder}:{label:string;value:number|null;
 change:(value:number|null)=>void;readonly:boolean;placeholder?:string}){
 return <input aria-label={label} value={value??''} className="bom-number" type="number" min="0" step="any"
  readOnly={readonly} placeholder={placeholder} onChange={e=>change(numberValue(e.currentTarget))}/>;
}
const LineRow=memo(function LineRow({item,index,readonly,patch,reason}:{
 item:BomLine;index:number;readonly:boolean;patch:(index:number,change:Partial<BomLine>)=>void;reason?:string;
}){
 const name=item.name||'第 '+(index+1)+' 行';
 const text=(key:'code'|'name'|'launch'|'unit',title:string)=><input value={item[key]} placeholder={title}
  aria-label={name+title} maxLength={key==='unit'?40:500} data-name={key==='name'?item.id:undefined}
  readOnly={readonly} className={key==='unit'?'bom-number':''} onChange={e=>patch(index,{[key]:e.target.value})}/>;
 const numeric=(key:'qty'|'out'|'loss',title:string)=><NumberCell label={name+title} value={item[key]} readonly={readonly}
  change={value=>patch(index,{[key]:value})} placeholder={title}/>;
 if(item.skip)return <tr className="muted"><td><span className="tag w">已移除</span></td>
  <td>{item.name}</td><td colSpan={6}>{item.code}</td><td>{!readonly&&<button type="button" className="small"
   onClick={()=>patch(index,{skip:false})}>恢复</button>}</td></tr>;
 return <tr className={item.slot==='pack'?'bom-direct':item.slot?'':'bom-unknown'}>
  <td><select value={item.slot} aria-label={name+'生产层级'} disabled={readonly}
   onChange={e=>patch(index,{slot:e.target.value as BomLine['slot']})}>
   {productionSlots.map(slot=><option key={slot} value={slot}>{slotTitle(slot)}</option>)}</select>
   {reason&&<small>{reason}</small>}</td>
  <td>{text('name','名称')}{item.pos&&<small>{item.pos}</small>}</td>
  <td>{text('code','编码')}</td><td>{text('unit','单位')}</td>
  <td>{numeric('qty','用量')}</td><td>{numeric('out','产量')}</td><td>{numeric('loss','损耗')}</td>
  <td>{text('launch','选填')}</td>
  <td>{!readonly&&<button type="button" className="small" onClick={()=>patch(index,{skip:true})}>移除</button>}</td>
 </tr>;
});

export default function DeskProduction(props:Props){
 if(props.dirty||props.editing)return <section className="card sp wrap">
  <span>请先保存报价草稿，再从已核对的材料建立生产 BOM。</span>
  <button type="button" className="soft" onClick={props.onBack}>返回报价 BOM</button>
 </section>;
 const team=getBusinessTeamScope();
 return <ProductionPage {...props} team={team} key={[team,props.detail.source.id,props.detail.basisKey,props.detail.draft?.version].join('/')}/>;
}

function ProductionPage(props:Props&{team:string}){
 const {detail,team,setAuxDirty,auxDirty,setBomSaving}=props;
 const {id,customerCode}=detail.source;
 const action='ie-production-bom?id='+encodeURIComponent(id);
 const [denied,setDenied]=useState('');
 const {value,setValue,error,retry}=useSourceRead<ProductionView>(action,team,setDenied);
 const [edited,setEdited]=useState<ProductionData|null>(null);
 const [past,setPast]=useState<ProductionView|null>(null);
 const [busy,setBusy]=useState('');
 const [failure,setFailure]=useState('');
 const [message,setMessage]=useState('');
 const [modal,setModal]=useState<Modal>();
 const [drop,setDrop]=useState(false);
 const file=useRef<HTMLInputElement>(null);
 const section=useRef<HTMLElement>(null);
 const operation=useRef<AbortController|null>(null);
 useEffect(()=>()=>{operation.current?.abort();},[]);
 const view=past??value;
 const data=past?.data??edited??value?.data;
 const plan=useMemo(()=>data&&productionPlan(data),[data]);
 const routing=useMemo(()=>data&&view&&routingSummary(data,view),[data,view]);
 const issues=useMemo(()=>data&&view?reviewProduction(data,view.quote):[],[data,view?.quote]);
 const differences=useMemo(()=>data&&view?productionDifferences(data,view.quote):[],[data,view?.quote]);
 const change=useCallback((update:(d:ProductionData)=>ProductionData)=>{
  if(!value||past||operation.current)return;
  setEdited(d=>update(d??value.data));setAuxDirty(true);setMessage('');setFailure('');
 },[value,past,setAuxDirty]);
 const patchLine=useCallback((index:number,patch:Partial<BomLine>)=>change(d=>{
  const rows=d.rows.slice();
  rows[index]={...rows[index],...patch};
  return {...d,rows};
 }),[change]);

 async function run(label:string,task:(signal:AbortSignal,active:()=>boolean)=>Promise<void>,save=false){
  if(operation.current||team!==getBusinessTeamScope()||props.saving)return;
  const controller=new AbortController();
  operation.current=controller;
  const active=()=>!controller.signal.aborted&&team===getBusinessTeamScope();
  setFailure('');setMessage('');setBusy(label);
  if(save)setBomSaving(true);
  try{await task(controller.signal,active);}
  catch(cause){
   if(active()){
    const reason=cause instanceof Error?cause.message:'操作失败，请重试。';
    if([401,403].includes((cause as {status?:number}).status??0)){
     setDenied(reason);setModal(undefined);setEdited(null);setPast(null);setValue(null);setAuxDirty(false);
    }else setFailure(reason);
   }
  }finally{
   if(save)setBomSaving(false);
   operation.current=null;
   if(active())setBusy('');
  }
 }

 function persist(lock:boolean){
  if(!data||!value||past||props.dirty||props.editing)return;
  setModal(undefined);
  void run(lock?'正在锁定投产版…':'正在保存生产草稿…',async(_signal,active)=>{
   const saved:ProductionView=await request('ie-production-bom-save',{
    id,version:value.version,basisKey:value.basisKey,action:lock?'lock':'save',data
   });
   if(!active())return;
   setValue({...saved,locked:null});
   setPast(saved.locked?saved:null);
   setAuxDirty(false);setEdited(null);
   setMessage(saved.locked?'已生成投产 V'+saved.locked:'生产草稿已保存');
   if(lock)section.current?.scrollIntoView({block:'start'});
  },true);
 }

 const saveShortcut=useRef<()=>void>(()=>{});
 saveShortcut.current=()=>{if(auxDirty&&!past&&!modal&&!busy&&!denied)persist(false);};
 useEffect(()=>{
  const save=(event:KeyboardEvent)=>{
   if(!event.isComposing&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'&&auxDirty){
    event.preventDefault();saveShortcut.current();
   }
  };
  window.addEventListener('keydown',save);
  return ()=>window.removeEventListener('keydown',save);
 },[auxDirty]);

 if(denied)return <div className="card sp orange" role="alert">{denied}</div>;
 if(error)return <div className="card sp wrap" role="alert">{error}<button type="button" onClick={retry}>重新读取</button></div>;
 if(!data||!value||!view||!plan||!routing)return <div className="card sp muted" role="status">正在读取生产 BOM…</div>;
 if(value.draftVersion!==(detail.draft?.version??0))return <div className="card sp orange" role="alert">报价草稿已变化，请刷新报价工作台后重新核对。</div>;
 const readonly=!!past;
 const {finish,groups,rows,orderQty}=data;
 const {active,used,raw,direct,returned,packing}=plan;
 const {matched,pending,reasons,fill}=routing;
 const assigned=active.length-pending-matched;
 const fillDestinations=()=>change(d=>({...d,rows:d.rows.map(line=>{
  const slot=fill.get(line.id);
  return slot&&!line.skip&&!line.slot?{...line,slot}:line;
 })}));
 const batch=past?past.batch:orderQty??value.quoteQuantity;
 const title=data.model+' · '+data.color;
 const lockedBy=view.history.find(version=>version.version===view.locked)?.updatedBy;
 function parentRow(group?:SemiGroup){
  const item=group?groups[group]:finish;
  const label=group?group+'半成品':'成品';
  const update=(patch:Partial<typeof item>&{qty?:number|null})=>change(d=>group?
   {...d,groups:{...d.groups,[group]:{...d.groups[group],...patch}}}:{...d,finish:{...d.finish,...patch}});
  const input=(key:'code'|'unit'|'number',name:string,placeholder=name)=><input value={item[key]}
   readOnly={readonly} maxLength={key==='unit'?40:500} aria-label={label+name} placeholder={placeholder}
   className={key==='unit'?'bom-number':''} onChange={e=>update({[key]:e.target.value})}/>;
  return <tr key={group??'finish'}>
   <td><span className={group?'tag':'tag g'}>{group?'二级':'三级'}</span></td>
   <td><b>{label}</b></td><td>{input('code','编号',label+'编号')}</td><td>{input('unit','单位')}</td>
   <td>{group?<NumberCell label={label+'每副用量'} value={groups[group].qty} change={qty=>update({qty})} readonly={readonly}/>:1}</td>
   <td>{input('number',' BOM 单编号','按金蝶编号规则')}</td>
   <td>{group?raw.filter(item=>item.slot===group).length+' 种原料':packing.length+' 项'}</td>
  </tr>;
 }
 function addLine(){
  if(rows.length>=1500){setFailure('单个配色最多 1500 行。');return;}
  const line=emptyLine(crypto.randomUUID());
  change(d=>({...d,rows:[...d.rows,line]}));
  requestAnimationFrame(()=>section.current?.querySelector<HTMLInputElement>('[data-name="'+line.id+'"]')?.focus());
 }
 function upload(selected:File){
  void run('正在读取投产清单…',async(_signal,active)=>{
   if(selected.size>12*1024*1024)throw new Error('文件不能超过 12 MB。');
   const [{importProduction},buffer]=await Promise.all([import('@/lib/ie-production-bom-workbook'),selected.arrayBuffer()]);
   if(active()&&data){setDrop(false);setModal(importProduction(new Uint8Array(buffer),selected.name,data));}
  });
 }
 function download(type:BomExport){
  void run('正在生成下载文件…',async(signal,active)=>{
   const {exportProduction}=await import('@/lib/ie-production-bom-workbook');
   if(!active()||!data||!view)return;
   const snapshot:ProductionView=past?await request(action+'&version='+past.locked,undefined,{signal}):{...view,data,batch};
   if(!active())return;
   const bytes=exportProduction(snapshot,type);
   const link=document.createElement('a');
   const suffix=snapshot.locked?'V'+snapshot.locked:'草稿';
   link.download=[customerCode,data.model,data.color,fileTitles[type],suffix].join('_').replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   link.href=url;link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  });
 }
 const showVersion=(version:number)=>void run('正在读取投产版…',async(signal,active)=>{
  const locked:ProductionView=await request(action+'&version='+version,undefined,{signal});
  if(active())setPast(locked);
 });
 const exportButton=<button type="button" className="primary" onClick={()=>download('kingdee')}><Download size={16}/>导出金蝶 BOM</button>;
 const steps=[
  ['一级原料',raw.length,'发至对应半成品'],['二级半成品',used.length+returned.length,'回货后交包装'],
  ['二级直发',direct.length,'直接发包装组装'],['三级成品',1,finish.code||title]
 ];
 const confirmTitle=modal==='lock'?'确认锁定 '+title:modal==='rebase'?'按报价重建草稿':
  modal==='issues'?'还需复核 '+issues.length+' 项':'复核投产清单 · '+title;
 const importDraft=(result:BomImport)=>{
  const missing=new Set(result.missing);
  change(()=>drop?{...result.data,rows:result.data.rows.map(line=>missing.has(line.id)?{...line,skip:true}:line)}:result.data);
  setModal(undefined);
 };
 const status=<>{busy&&<span className="muted" role="status">{busy}</span>}
  {failure&&<span className="orange" role="alert">{failure}</span>}
  {message&&<span className="green" role="status">{message}</span>}</>;
 return <fieldset className="desk-edit stack desk-production" disabled={!!busy} aria-busy={!!busy}
  onKeyDown={event=>{
   if(event.nativeEvent.isComposing||!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s')return;
   event.preventDefault();event.stopPropagation();saveShortcut.current();
  }}>
  <section className="card sp stack" ref={section}>
   <div className="wrap"><div>
    <h2>生产 BOM　<span className={readonly?'tag g':'tag w'}>{readonly?'已锁定 V'+view.locked:'投产草稿'}</span></h2>
    <span className="hint">{title}{data.file&&' · '+data.file}</span>
   </div><div className="btnrow">
    {!readonly&&<>
     <button type="button" className="primary" onClick={()=>file.current?.click()}><Plus size={16}/>上传正式 BOM</button>
     <input type="file" ref={file} hidden accept=".xlsx,.csv" aria-label="上传正式 BOM"
      onChange={e=>{const selected=e.target.files?.[0];e.target.value='';if(selected)upload(selected);}}/>
    </>}
    <button type="button" className="small" onClick={()=>download('template')}><Download size={15}/>下载回填表</button>
    <button type="button" className="small" onClick={()=>download('pack')}><Download size={15}/>包装备料表</button>
    {!readonly&&<button type="button" className="soft small" onClick={()=>persist(false)} disabled={!edited&&!!value.version}>保存生产草稿</button>}
   </div></div>
   {(message||failure||busy)&&<div className="wrap">{status}</div>}
   {!!value.history.length&&<div className="btnrow bom-versions">
    <button type="button" aria-pressed={!readonly} onClick={()=>{setPast(null);setFailure('');setMessage('');}}>当前草稿{edited?' · 未保存':''}</button>
    {value.history.slice().reverse().map(version=><button type="button" key={version.version} aria-pressed={version.version===past?.locked}
     onClick={()=>showVersion(version.version)}>投产 V{version.version} · {version.updatedAt.slice(0,10)}</button>)}
   </div>}
   {readonly?<div className="wrap bom-info">已由 {lockedBy} 锁定。修改请回到当前草稿。{exportButton}</div>:
    value.originChanged&&edited!==value.quote&&<div className="wrap bom-alert">报价物料或归属已变化，生产草稿保留了原用量。请展开差异后确认，或重新从报价建立。
     <button type="button" className="small" onClick={()=>setModal('rebase')}>按报价重建草稿</button></div>}
   <div className="bom-steps">{steps.map(([name,count,hint])=><div key={name}><span>{name}</span><b>{count}</b><small>{hint}</small></div>)}</div>
   <p className="hint">投产前补齐各级商品编号和 BOM 单编号。可上传 Excel 或 CSV，也可在本页填写。生产用量、损耗、版本与报价独立保存。</p>
   <div className="wrap"><h3>成品与半成品</h3><label>本色投产副数　<NumberCell label="本色投产副数" value={orderQty}
    change={qty=>change(d=>({...d,orderQty:qty}))} readonly={readonly} placeholder="选填"/></label></div>
   <Table titles={['层级','生产项目','商品编号','单位','每副用量','BOM 单编号','直接领料']}>
    {parentRow()}{used.map(group=>parentRow(group))}
   </Table>
   <div className="wrap"><div className="btnrow">
    <h3>投产物料 · {active.length} 行</h3>
    {!readonly&&<span className="hint" aria-live="polite">去向已带出 {matched} 行{assigned>0&&' · 另行指定 '+assigned+' 行'} · 待核对 {pending} 行</span>}
   </div>{!readonly&&<div className="btnrow">
    {!!fill.size&&<button type="button" className="soft small" onClick={fillDestinations}
     title={'仅补齐 '+fill.size+' 行空白去向，保存生产草稿后生效'}>补齐空白去向</button>}
    <button type="button" className="soft small" onClick={addLine}><Plus size={15}/>增加生产物料</button>
    <button type="button" className="small" onClick={()=>setModal('rebase')}>按报价重建草稿</button>
   </div>}</div>
   <p className="hint">一级填写每批半成品的材料用量与对应产量。二级填写成品用量。已由一级原料生成的半成品将自动加入成品，勿重复录入。</p>
   <Table titles={['去向','物料名称 / 部位','正式物料编码','单位','材料用量','产品产量','损耗 %','投产计划','']}>
    {rows.map((item,index)=><LineRow key={item.id} item={item} index={index} readonly={readonly}
     reason={reasons.get(item.id)} patch={patchLine}/>)}
    {!rows.length&&<tr><td colSpan={9}>选择报价物料，或直接上传投产清单。</td></tr>}
   </Table>
   <div>{issues.length?<details className="bom-alert"><summary>投产前需核对 {issues.length} 项 · 点击展开</summary>
    <ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul></details>:<div className="bom-info">已通过层级、编号、用量和重复领料检查。</div>}
    {!!differences.length&&<details><summary>和报价 BOM 的差异 · {differences.length} 项</summary><Differences rows={differences}/></details>}
   </div>
  </section>
  <section className="card">
   <div className="head wrap"><h2>包装装配清单</h2><span className="tag g">成品直接领用 · {packing.length} 项</span></div>
   <p className="hint foot">直发物料先交包装，待半成品回货后一起装配。净需求按{orderQty===null?'报价基数试算 ':'本色投产量 '}{batch??'待补'} 副计算，不重复展开一级原料。</p>
   <Table titles={['交接方式','物料名称','编码','单位','#每副净用量','#订单净需求']}>
    {packing.map((line,i)=><tr key={i}><td><span className={line.slot==='pack'?'tag g':'tag'}>{destination(line.slot)}</span></td>
     <td>{line.name}</td><td>{line.code||'待补'}</td><td>{line.unit}</td>
     <td className="num">{amount(netQuantity(line))}</td><td className="num">{amount(netQuantity(line,batch))}</td></tr>)}
    {!packing.length&&<tr><td colSpan={6}>请先指定物料去向</td></tr>}
   </Table>
   <div className="foot wrap"><span className="muted">金蝶导入表按每个父项单独组单，不含供应商价格及客户报价。</span>
    {readonly?exportButton:<div className="btnrow">
     <button type="button" className="soft" onClick={()=>persist(false)} disabled={!edited&&!!value.version}>保存生产草稿</button>
     <button type="button" className="primary" onClick={()=>setModal(issues.length?'issues':'lock')}>审核并锁定投产版</button>
    </div>}
    {failure&&<span className="orange">{failure}</span>}
   </div>
  </section>
  {modal&&<Dialog open onOpenChange={open=>{if(!open)setModal(undefined);}}>
   <DialogContent className="ie-desk desk-dialog desk-production">
    <DialogHeader><DialogTitle>{confirmTitle}</DialogTitle><DialogDescription className="sr-only">生产 BOM · {title}</DialogDescription></DialogHeader>
    {modal==='lock'?<>
     <p>已核对 {active.length} 行物料、{used.length} 类半成品、{direct.length} 行直发包装物料。与报价有 {differences.length} 项差异。确认后保留独立投产版本，金蝶表仅供下载，不会自动下单。</p>
     <button type="button" className="primary" onClick={()=>persist(true)}>确认已核对并锁定</button>
    </>:modal==='rebase'?<>
     <p>当前草稿的编码和用量将由报价明细重新生成。锁定的投产版保持不变。</p>
     <button type="button" className="primary" onClick={()=>{change(()=>value.quote);setModal(undefined);}}>重建草稿</button>
    </>:modal==='issues'?<ul className="bom-alert">{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>:<>
     <p className="bom-info">读入 {modal.count} 行，发现 {modal.changes.length} 项物料差异。只更新生产草稿，原报价和采购选商保持不变。</p>
     {!!modal.changes.length&&<Differences rows={modal.changes}/>}
     {!!modal.missing.length&&<label><input type="checkbox" checked={drop} onChange={e=>setDrop(e.target.checked)}/> 按完整清单导入，将本次缺少的 {modal.missing.length} 行从生产草稿移除</label>}
     <button type="button" className="primary" onClick={()=>importDraft(modal)}>确认导入草稿</button>
    </>}
    <button type="button" onClick={()=>setModal(undefined)}>{modal==='issues'?'返回补充':'取消'}</button>
   </DialogContent>
  </Dialog>}
 </fieldset>;
}
