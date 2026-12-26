'use client';
import {deskNumber as money} from '@/lib/ie-desk-format';

import {useRef,useState} from 'react';
import {Copy,Save} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {IeSourceDetail,IeSourceSummary} from '@/lib/ie-quote-source';
import type {IeQuoteLibraryDetail,IeQuoteLibraryRow} from '@/lib/ie-quote-library';
import {ieCostSum} from '@/lib/ie-quote-calculation';
import {deskRef,detailRef,type DeskList,type DeskChangeResult} from '@/lib/ie-desk-management';
import type {DeskEditorProps} from './ie-desk-types';
import {useSourceTrial,type SourceEditor} from './ie-quote-source-panel';
import {useSourceRead,ReadFailure} from './ie-quote-source-shared';
import type {DeskProps} from './ie-desk';
import {useDeskChange} from './ie-desk-change';
import {ServiceSearchSelect} from './service-search-select';
import {DeskQuoteSheet} from './ie-desk-quote-sheet';
import {downloadBusinessTeamFile,getBusinessTeamScope} from './business-team-client';

const titles={color:'新增配色',copy:'复制为其他款号',new:'新建报价',history:'报价版本',factory:'工厂出厂报价单',preview:'客户报价单',data:'数据管理'};
export type DeskModal=keyof typeof titles;
type Props=Pick<DeskProps,'customers'|'openTools'>&{
 modal:DeskModal;close:()=>void;active?:IeSourceSummary;customer:string;
 editor?:SourceEditor;context?:DeskEditorProps;library:IeQuoteLibraryRow[];
 list:DeskList;refreshSource:(id:string)=>void;saving:boolean;setSaving:(v:boolean)=>void;changed:boolean;
};
type ActionProps=Props&ReturnType<typeof useDeskChange>;
const key=(v:string)=>v.normalize('NFKC').trim().toUpperCase();

function suggestColors(source:IeSourceSummary,others:IeSourceSummary[],count=1){
 const existing=new Set(others.map(row=>key(row.color)));
 const suffix=/^(.*?)(\d+)$/.exec(source.color.trim());
 const prefix=suffix?.[1]??'C',digits=suffix?.[2]??'0';
 const start=Number(digits);
 let n=Number.isSafeInteger(start)&&start<1e8?start:0;
 const result=[];
 while(result.length<count){
  const color=prefix+String(++n).padStart(digits.startsWith('0')?Math.min(16,digits.length):1,'0');
  if(!existing.has(key(color)))result.push(color);
 }
 return result.join('、');
}

const yuan=(value:number|null|undefined)=>value==null?'—':'¥ '+money(value);
const customerPrice=(row:IeQuoteLibraryRow)=>row.breakdown?.unitPrice==null?'—':
 (row.breakdown.currency==='USD'?'$ ':'¥ ')+money(row.breakdown.unitPrice);
function QuickFacts({items}:{items:[string,string][]}){
 return <div className="desk-quick-facts">{items.map(([label,amount])=>
  <div key={label}>{label}<b>{amount}</b></div>)}</div>;
}
function CopyPreview({detail,quantity}:{detail:IeSourceDetail;quantity:number}){
 const [failure,reject]=useState('');
 const valid=Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=1e9;
 const state=useSourceTrial(valid?{...detail.input,quantity}:detail.input,detail,getBusinessTeamScope(),reject);
 if(!valid)return <p className="hint">请填写有效的每色数量。</p>;
 if(failure||state.error)return <p role="alert" className="desk-error">{failure||state.error}</p>;
 if(!state.trial)return <p role="status">正在试算新色成本…</p>;
 const {amounts:{material,loss,cost},sale}=state.trial;
 return <QuickFacts items={[
  ['源配色',detail.source.color||'未填色号'],
  ['材料成本 / 副',yuan(material==null||loss==null?null:ieCostSum([material,loss]))],
  ['整架成本 / 副',yuan(cost)],['预计出厂价 / 副',sale.targetCny==null?'待补价':yuan(sale.targetCny)]
 ]}/>;
}
function OtherColorPreview({source,quantity}:{source:IeSourceSummary;quantity:number}){
 const [failure,reject]=useState('');
 const {value,error,retry}=useSourceRead<IeSourceDetail>('ie-quote-sources?id='+encodeURIComponent(source.id),getBusinessTeamScope(),reject);
 if(failure||error)return <ReadFailure message={failure||error} retry={()=>{reject('');retry();}}/>;
 if(!value)return <p role="status">正在读取配色…</p>;
 if(value.source.id!==source.id||value.source.version!==source.version||(value.draft?.version??null)!==source.draftVersion||
    detailRef(value).profileVersion!==deskRef(source).profileVersion)return <p role="alert">来源配色已变化，请重新读取。</p>;
 return <CopyPreview detail={value} quantity={quantity}/>;
}

function NewQuote(props:ActionProps){
 const {active,apply,close,customer,customers,modal,refreshSource,context,list,setFailure}=props;
 const clone=(modal==='color'||modal==='copy')&&!!active;
 const siblings=clone?list.items.filter(row=>row.customerAccountId===active.customerAccountId&&row.model===active.model):[];
 const [sourceId,setSourceId]=useState(active?.id);
 const source=clone?siblings.find(row=>row.id===sourceId)??active:undefined;
 const [copyModel,setCopyModel]=useState(modal==='copy');
 const [names,setNames]=useState(()=>source?copyModel?source.color:suggestColors(source,siblings):'C1');
 const [model,setModel]=useState(copyModel?'':source?.model??'');
 const [customerId,setCustomerId]=useState(source?.customerAccountId??customer);
 const [manual,setManual]=useState(false);
 const [prospect,setProspect]=useState('');
 const search=useRef('');
 const outside=manual&&!clone;
 const namesRef=useRef<HTMLTextAreaElement>(null);
 const quantities=new Map(props.library.filter(row=>row.kind==='draft').map(row=>[row.sourceId+':'+row.version,row.quantity]));
 const quantityOf=(row:IeSourceSummary)=>row.id===active?.id?context?.input.quantity??row.quantity:
  quantities.get(row.id+':'+row.draftVersion)??row.quantity;
 const [quantity,setQuantity]=useState(()=>source?String(quantityOf(source)??''):'300');
 async function submit(fields:FormData){
  if(outside?!prospect.trim():!customerId){setFailure(outside?'请填写客户名称。':'请从搜索结果选择客户，或填写清单外客户。');return;}
  const colors=names.split(/[,，、;；\r\n]+/).map(s=>s.trim()).filter(Boolean);
  if(!colors.length||colors.length>50||colors.some(v=>v.length>120)){setFailure('请填写 1 至 50 个色号，每个最多 120 个字符。');return;}
  const used=new Set(list.items.filter(row=>!outside&&row.customerAccountId===customerId&&key(row.model)===key(model)).map(row=>key(row.color)));
  for(const color of colors){
   if(used.has(key(color))){setFailure('色号 '+color+' 已存在或重复，请核对。');return;}
   used.add(key(color));
  }
  if(copyModel&&source&&key(model)===key(source.model)){setFailure('请填写新的款号。');return;}
  const result=await apply({action:'create',model:model.trim(),colors,
   quantity:Number(fields.get('quantity')),rfq:String(fields.get('rfq')??'').trim(),
   ...(outside?{prospectName:prospect.trim()}:{customerAccountId:customerId,from:source?deskRef(source):undefined})});
  if(result)refreshSource(result.ids[0]);
 }
 const qty=<label>{clone?'每色数量 / 副':'订单数量 / 副'}<input name="quantity" type="number" required min={1} max={1000000000} step={1}
  value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>;
 return <form className="stack desk-create-form" onSubmit={e=>{e.preventDefault();void submit(new FormData(e.currentTarget));}}>
  <div className="grid2">
   {source&&<div className="desk-picker">复制哪个配色<ServiceSearchSelect aria-label="复制哪个配色" value={source.id} onChange={e=>{
    const next=siblings.find(s=>s.id===e.target.value);
    if(next){setFailure('');setSourceId(next.id);setQuantity(String(quantityOf(next)??''));setNames(copyModel?next.color:suggestColors(next,siblings));}
   }}>{siblings.map(v=><option key={v.id} value={v.id}>{v.color||'未填色号'}　{quantityOf(v)??'—'} 副</option>)}</ServiceSearchSelect></div>}
   {clone&&qty}
   <div className="desk-picker">
    <div className="between"><span>{outside?'清单外客户':'客户编码'}</span>
     {!clone&&list.customers&&<button type="button" className="small link" onClick={()=>{
      if(!outside&&search.current)setProspect(search.current.trim().slice(0,120));
      setFailure('');setManual(!manual);
     }}>{outside?'返回客户清单':'填写清单外客户'}</button>}
    </div>
    {outside?<><input autoFocus required aria-label="清单外客户名称" placeholder="客户名称或简称" maxLength={120}
     value={prospect} onChange={e=>{setProspect(e.target.value);setFailure('');}}/>
     <p className="hint">仅用于报价，自动分配临时编码，不新增正式客户。</p></>:
     <ServiceSearchSelect aria-label="客户编码" required disabled={clone} value={customerId} placeholder="输入客户编码或名称"
      emptyText="未找到客户，可选择上方的「填写清单外客户」。"
      onSearch={value=>{search.current=value;setCustomerId('');setFailure('');}}
      onChange={e=>{search.current='';setCustomerId(e.target.value);setFailure('');}}>
      {customers.map(c=><option key={c.id} value={c.id}>{[c.customerCode,c.customer,c.prospect?'清单外':''].filter(Boolean).join(' · ')}</option>)}
     </ServiceSearchSelect>}
   </div>
   <label>询价单号 / RFQ<input key={'rfq'+source?.id} name="rfq" maxLength={500} defaultValue={source?.rfq??''}/></label>
   <label>款号<input required placeholder="度昂款号" maxLength={120} readOnly={clone&&!copyModel} value={model} onChange={e=>setModel(e.target.value)}/></label>
   {!clone&&<label>色号<input required value={names} onChange={e=>setNames(e.target.value)} placeholder="输入新色号"/></label>}
   {!clone&&qty}
  </div>
  {source&&<>
   <div>
    <div className="wrap"><label htmlFor="desk-color-names">新色号</label><div className="btnrow">
     {[1,3].map(n=><button type="button" key={n} className="small link" onClick={()=>{
      setFailure('');setNames(suggestColors(source,siblings,n));namesRef.current?.focus();
     }}>{n===1?'新增一个':'连续新增三个'}</button>)}
    </div></div>
    <textarea ref={namesRef} id="desk-color-names" rows={2} required value={names} onChange={e=>{setNames(e.target.value);setFailure('');}}
     onFocus={e=>e.currentTarget.select()} placeholder="例如 C2、C3、C4"/>
    <p className="hint">可填写多个色号，用逗号、顿号或换行分隔。已有色号不会被覆盖。</p>
   </div>
   {source.id===context?.detail.source.id?<CopyPreview detail={context.detail} quantity={Number(quantity)}/>:
    <OtherColorPreview key={source.id} source={source} quantity={Number(quantity)}/>}
  </>}
  <p className="hint">{clone?(copyModel?'复制材料、工序和核价条件。图纸、询价回执、业务定价和审批需重新确认。':
   '复制已保存的材料、工序、费用、彩图、附件和回价。业务定价与投产版本不复制，请核对新色资料。'):'创建后直接在报价工作台填写资料、材料和工序。'}</p>
  <div className="btnrow"><button className="primary" type="submit">{clone&&!copyModel?<><Copy size={16}/>创建配色</>:'创建报价'}</button>
   <button type="button" onClick={close}>取消</button>
   {source&&<button type="button" className="small link" onClick={()=>{
    setFailure('');setModel(copyModel?source.model:'');setNames(copyModel?suggestColors(source,siblings):source.color);setCopyModel(!copyModel);
   }}>{copyModel?'返回同款配色':'复制为其他款号'}</button>}
  </div>
 </form>;
}

function VersionDetail({selected,back}:{selected:IeQuoteLibraryRow;back:()=>void}){
 const [failure,reject]=useState('');
 const {kind,id,version,lineId}=selected;
 const query=new URLSearchParams({kind,id,version:String(version),lineId});
 const {value,error,retry}=useSourceRead<IeQuoteLibraryDetail>('ie-quote-library?'+query,getBusinessTeamScope(),reject);
 const row=value?.row;
 const mismatch=row&&(row.id!==id||row.kind!==kind||row.version!==version||row.lineId!==lineId);
 return <div className="stack">
  <div className="wrap"><h3>{selected.status} v{version} · {selected.model} / {selected.color}</h3>
   <button className="small soft" onClick={back}>返回版本列表</button></div>
  {(failure||error||mismatch)?<ReadFailure message={failure||error||'版本不一致，请重新核对。'} retry={()=>{reject('');retry();}}/>:
   !value||!row?<p role="status">正在读取报价版本…</p>:<>
    <QuickFacts items={[[ '原始数量',String(row.quantity??'—')],['整架成本',yuan(row.cost)],
     ['出厂价',yuan(row.breakdown?.targetCny)],['业务单价',customerPrice(row)]]}/>
    <p className="hint">电镀 {yuan(row.breakdown?.plating)} / 副　保存日期 {row.date.slice(0,10)||'—'}　经办人 {row.updatedBy||'—'}</p>
    <h3>材料取价快照</h3>
    <div className="scroll"><table aria-label="材料取价快照"><thead><tr>
     {['物料','规格','编码','价格依据','用量','单价','系数','单位','金额'].map(k=><th key={k}>{k}</th>)}
    </tr></thead>
     <tbody>{value.materials.map((m,index)=><tr key={index}>
      <td>{m.name}</td><td>{m.specification||'—'}</td><td>{m.materialCode||'—'}</td><td>{m.priceSource||'—'}</td>
      <td>{m.usage??'—'}</td><td>{m.basePrice??'—'}</td><td>{m.coefficient??'—'}</td><td>{m.unit||'—'}</td><td>{m.amount??'—'}</td>
     </tr>)}</tbody>
    </table></div>
    <details><summary>计价依据与费用</summary><dl className="desk-version-facts">
     {value.fields.map(({label,value})=><div key={label}><dt>{label}</dt><dd>{value??'—'}</dd></div>)}
    </dl></details>
   </>}
 </div>;
}
function Versions({active,library,apply,refreshSource,openTools,list,editor,close,changed,context}:ActionProps){
 const [selected,select]=useState<IeQuoteLibraryRow>();
 const rows=library.filter(v=>v.sourceId===active?.id&&v.kind!=='engineering')
  .sort((a,b)=>a.kind===b.kind?b.version-a.version:a.kind==='source'?1:-1);
 if(selected)return <VersionDetail selected={selected} back={()=>select(undefined)}/>;
 async function restore(version:number){
  if(!active||!window.confirm('将所选版本恢复为新的核价草稿，历史版本与图纸附件保留。确认继续？'))return;
  const result=await apply({action:'restore',target:deskRef(active),version});
  if(result)refreshSource(active.id);
 }
 return <div className="stack">
  <p className="hint">版本保留保存时的材料取价、费用和对客单价。恢复后会生成新的待核价草稿，图纸附件保持不变。</p>
  <div className="btnrow">
   {editor&&<button type="button" className="soft" disabled={!editor.canSave||context?.auxDirty} onClick={()=>{close();void editor.save();}}>
    <Save size={16}/>保存当前版本</button>}
   <button onClick={()=>openTools('library')}>查看报价库</button>
   {active?.rfq&&<span className="hint">当前询价单号　{active.rfq}</span>}
  </div>
  <div className="scroll"><table aria-label="报价版本"><thead><tr>
   {['版本','保存日期','经办人','电镀','总成本','出厂价','对客单价','操作'].map(k=><th key={k}>{k}</th>)}
  </tr></thead>
   <tbody>{rows.map(v=><tr key={v.kind+v.id+':'+v.version}><td>{v.status} v{v.version}</td><td>{v.date.slice(0,10)||'—'}</td>
    <td>{v.updatedBy||'—'}</td><td className="num">{yuan(v.breakdown?.plating)}</td><td className="num">{yuan(v.cost)}</td>
    <td className="num">{yuan(v.breakdown?.targetCny)}</td><td className="num">{customerPrice(v)}</td>
    <td><div className="btnrow"><button className="link small" onClick={()=>select(v)}>明细</button>
     {list.canManage&&active&&v.sourceVersion===active.version&&active.draftVersion&&!(v.kind==='draft'&&active.draftVersion===v.version)?
     <button className="small" disabled={changed} onClick={()=>void restore(v.kind==='source'?0:v.version)}>恢复为草稿</button>:null}
    </div></td>
   </tr>)}</tbody></table></div>
  {!rows.length&&<p className="hint">暂无历史版本</p>}
  {changed&&<p className="hint">恢复历史版本前，请先保存本轮修改。</p>}
 </div>;
}

function Management(props:ActionProps){
 const {active,editor,close,openTools,list,refreshSource,apply,setFailure,setSaving,changed}=props;
 const [preview,setPreview]=useState<{file:unknown;result:DeskChangeResult}>();
 async function download(all=false){
  if(!active&&!all)return;
  setSaving(true);setFailure('');
  try{await downloadBusinessTeamFile('/api/workspace/ie-desk-package?'+(all?'all=1':'id='+encodeURIComponent(active!.id)),'报价资料.json');}
  catch(error){setFailure(error instanceof Error?error.message:'导出失败。');}
  finally{setSaving(false);}
 }
 async function inspect(file:File){
  setPreview(undefined);setFailure('');
  if(file.size>10*1024*1024){setFailure('文件过大，请选择不超过 10 MB 的报价文件。');return;}
  let value:unknown;
  try{value=JSON.parse(await file.text());}catch{setFailure('文件无法读取，请选择工作台导出的 JSON 文件。');return;}
  const result=await apply({action:'import',package:value});
  if(result?.previewKey)setPreview({file:value,result});
 }
 async function restore(){
  if(!preview?.result.previewKey)return;
  const result=await apply({action:'import',package:preview.file,previewKey:preview.result.previewKey});
  if(result)refreshSource(result.ids[0]);
 }
 async function archive(){
  if(active&&await props.archiveColor(active))refreshSource('');
 }
 return <div className="stack">
  <div className="btnrow">
   <button onClick={()=>openTools('engineering')}>工程核价与资料</button>
   <button onClick={()=>openTools('library')}>报价库</button>
   <button onClick={()=>openTools('catalog')}>价格速查与维护</button>
  </div>
  {editor&&<div className="line btnrow">
   <button disabled={!editor.dirty} onClick={()=>{if(window.confirm('放弃本轮修改？')){editor.reset();close();}}}>重置本轮修改</button>
   <button disabled={props.context?.auxDirty} onClick={()=>{if(window.confirm('恢复初始来源参数？再次保存后才会更新草稿。')){editor.restore();close();}}}>恢复来源参数</button>
  </div>}
  <h3>内部交接与备份</h3>
  <p className="hint">包含授权范围内已保存的报价资料和成本。原件、审批和历史版本仍保留在中台，文件仅供内部使用。</p>
  <div className="btnrow">
   <button disabled={!active||changed} onClick={()=>void download()}>导出当前配色交接包</button>
   {list.canManage&&<button disabled={!list.items.length||changed} onClick={()=>void download(true)}>备份授权报价</button>}
  </div>
  {list.canManage&&<>
   <label>导入交接包或报价备份<input type="file" disabled={changed} accept=".json" onChange={e=>{
    const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void inspect(file);
   }}/></label>
   <p className="hint">仅恢复本中台可核验的核价参数和明细，另存为新版本。客户资料、图纸与审批不变。</p>
   {preview&&<div className="wrap"><span>将恢复 {preview.result.added} 个配色，{preview.result.existing} 个保持原样。</span>
    <button className="primary" disabled={!preview.result.added||changed} onClick={()=>void restore()}>确认恢复</button>
   </div>}
   <h3>配色管理</h3>
   {active&&<button disabled={changed} onClick={()=>void archive()}>删除当前配色 · {active.model} {active.color}</button>}
   <details><summary>已删除配色（{list.deleted?.length??0}）</summary>
    {list.deleted?.map(row=><div key={row.id} className="wrap"><span>{row.customerCode} · {row.model} · {row.color}</span>
     <button disabled={changed} onClick={async()=>{
      const result=await apply({action:'undelete',target:deskRef(row)});if(result)refreshSource(row.id);
     }}>恢复配色</button></div>)}
   </details>
  </>}
 </div>;
}

export function DeskDialog(props:Props){
 const {modal,close,context,changed,saving}=props;
 const action=useDeskChange(props.setSaving);
 const all={...props,...action},creating=modal==='new'||modal==='color'||modal==='copy';
 return <Dialog open onOpenChange={v=>{if(!v&&!saving)close();}}>
  <DialogContent className={'ie-desk desk-dialog'+(['factory','preview','history'].includes(modal)?' desk-sheet-dialog':'')}>
   <DialogHeader><DialogTitle>{titles[modal]}
    {modal==='color'&&<span aria-hidden="true"> · {props.active?.model}</span>}
    {modal==='history'&&<span aria-hidden="true"> · {props.active?.customerCode} / {props.active?.model} / {props.active?.color}</span>}
   </DialogTitle>
    <DialogDescription className="sr-only">报价工作台 · {titles[modal]}</DialogDescription>
   </DialogHeader>
   <fieldset disabled={saving} className="stack desk-edit" aria-busy={saving}>
    {creating&&(changed&&!saving?<p className="hint">请先保存或撤销本轮修改，再创建报价。</p>:<NewQuote {...all}/>)}
    {modal==='data'&&<Management {...all}/>}
    {modal==='history'&&<Versions {...all}/>}
    {(modal==='factory'||modal==='preview')&&context&&<DeskQuoteSheet internal={modal==='factory'} context={context}/>}
    {action.failure&&<p role="alert" className="desk-error">{action.failure}</p>}
   </fieldset>
  </DialogContent>
 </Dialog>;
}
