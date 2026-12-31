'use client';

import {useId,useMemo,useState} from 'react';
import {List,Plus,Settings2,Trash2} from 'lucide-react';
import {clientId} from '@/lib/client-id';
import {ieIndirectCosts} from '@/lib/ie-quote-calculation';
import {ieProcessAmount,ieProcessTotal,type IeProcessGroup,type IeProcessKey,type IeProcessRow} from '@/lib/ie-source-process';
import type {DeskEditorProps} from './ie-desk-types';
import {useSyncRows} from './ie-desk-table-sync';
import {ProcessPicker,HistoryPicker,processOptions,type PickerMode,type ProcessOption} from './ie-desk-process-picker';
import {useProcessOrder} from './ie-desk-process-order';
import {defaultPlatingUnit,entryKey,rateEntry,platingUsage,processLabels,type ProcessEntry,type ProcessKind} from '@/lib/ie-process-settings';
import {platingNet} from '@/lib/ie-plating-plan';
import {PlatingUnitSelect,platingUnits,ProcessManager,type SettingsEditor} from './ie-desk-process-settings';
import {DeskFiles} from './ie-desk-files';
import {LaborTemplateTools} from './ie-desk-labor-templates';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {formatIeAmount,IeCellNumber} from './ie-manual-cost-cell';
import {pageSize,useSourcePage} from './ie-quote-source-shared';
import {Field,Input} from './ui';
import {ServiceSearchSelect} from './service-search-select';
import {supplierChoices,useSupplierDirectory} from './ie-desk-rfq-suppliers';
import './styles/ie-desk-process.css';

const tables={
 labor:{title:'直接人工',pick:'选择工序',hint:'选择工序后自动填入基准人工。难度按实际倍数计费，可逐行选档、填次数。'},
 outsourcing:{title:'外发工序',pick:'选择外发项目',hint:'选择外发项目后带入货物名称、计数单位和一般报价。用量按计数单位填写，实际单价可以调整。'},
 plating:{title:'电镀工序',pick:'批量选部位',hint:'报价单位按供应商单价填写。每副按 1 副、1 对或 2 支带出，用量可改。其他单位按实际用量填写。'},
 fixed:{title:'固定成本',pick:'添加项目',hint:'挂具费在下方单列，按当前配色的计价依据计入。'}
};
type Column=[keyof IeProcessRow|'amount',string];
const columns:Record<IeProcessKey,Column[]>={
 labor:[['name','工序 / 工艺路线'],['remark','工艺分析 / 难度说明'],['price','基准人工'],['factor','难度系数'],['quantity','次数'],['amount','金额 / 副']],
 outsourcing:[['name','加工项目'],['unit','计数单位'],['part','货物名称'],['vendor','供应商'],['quantity','用量'],['price','未税单价'],['amount','金额 / 副']],
 fixed:[['name','费用项目'],['price','金额 / 副']],
 plating:[['colorCode','颜色编号'],['name','电镀部位'],['vendor','供应商'],['finish','颜色 / 工艺要求'],['condition','电镀条件'],['unit','报价单位'],
  ['gross','含税原价'],['price','未税单价'],['quantity','用量 / 副'],['amount','金额 / 副']]
};
const currency=(n:number|null)=>n===null?'—':'¥'+formatIeAmount(n,2);
function newRow(kind:IeProcessKey,values:Partial<IeProcessRow>={}):IeProcessRow{
 const defaults=kind==='plating'?{unit:defaultPlatingUnit,quantity:platingUsage(values.unit??defaultPlatingUnit)}:
  kind==='fixed'?{}:kind==='labor'?{factor:1,quantity:1}:{quantity:1};
 return {name:'',price:null,...defaults,...values,id:clientId()};
}
function pickedRate({values,defaultPart}:ProcessOption,old?:IeProcessRow):Partial<IeProcessRow>{
 const name=values.name||old?.name||defaultPart||'';
 const same=old&&old.unit===values.unit&&old.name===name;
 return {...values,name,quantity:same&&old.quantity!=null?old.quantity:values.quantity,
  ...(old&&old.name!==name?{colorCode:''}:{})};
}
type Picker={mode:PickerMode;row?:string};

function VendorNames({id}:{id:string}){
 const {value,error,retry}=useSupplierDirectory();
 const options=useMemo(()=>supplierChoices([],[],value??undefined).filter(row=>row.active)
  .map(row=><option key={row.vendor} value={row.vendor}/>),[value]);
 if(error)return <div role="alert" className="hint">供应商清单未读取，可直接填写名称。<button type="button" className="link small" onClick={retry}>重新读取</button></div>;
 return <datalist id={id}>{options}</datalist>;
}

function VendorCell({label,value,list,onChange,setPending}:{label:string;value:string;list:string;onChange:(name:string)=>boolean;setPending:(pending:boolean)=>void}){
 const [draft,setDraft]=useState(value);
 return <div className="desk-plate-supplier">
  <Input aria-label={label} maxLength={240} value={draft} list={list} autoComplete="off" placeholder="搜索或填写供应商"
  onChange={e=>{setDraft(e.target.value);setPending(e.target.value!==value);}} onBlur={()=>{
   setPending(false);
   const next=draft.trim();
   if(next===value||!onChange(next))setDraft(value);
  }} onKeyDown={e=>{
   if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.blur();}
   if(e.key==='Escape'){setDraft(value);setPending(false);}
  }}/>
  {value&&<output aria-label={'当前'+label}>{value}</output>}
 </div>;
}

export function DeskProcessGrid({kind,editor,settings}:{kind:IeProcessKey;editor:DeskEditorProps;settings:SettingsEditor}){
 const {input,detail,patch,openProcessCatalog}=editor;
 const saved=input.processes?.[kind],original=detail.processes?.[kind],initial=detail.initial.input.fees;
 const group=saved??original,rows=group?.rows??[];
 const total=ieProcessTotal(kind,rows),fee=input.fees[kind];
 const labor=kind==='labor',plate=kind==='plating',fixed=kind==='fixed';
 const manual=saved?saved.manual===true:!!original?.manual||fee!==initial[kind]||!!original&&fee!==total||
  plate&&!original&&input.plating.mode==='net';
 const mode=plate?'part':'name';
 const {title,pick,hint}=tables[kind],cols=columns[kind];
 const [picker,setPicker]=useState<Picker|null>(null);
 const [custom,setCustom]=useState('');
 const [manager,setManager]=useState<{kind:ProcessKind;add?:boolean;initial?:ProcessEntry[]}>();
 const [feedback,setFeedback]=useState('');
 const listKind=plate?'plate':labor?'labor':fixed?'fixed':'out';
 const {entries}=settings;
 const units=useMemo(()=>plate?platingUnits(entries):[],[plate,entries]);
 const options=useMemo(()=>processOptions(editor,kind,mode,entries),[editor.catalog,detail.source,input.quantity,entries,kind,mode]);
 const grades=useMemo(()=>labor?processOptions(editor,kind,'grade',entries):[],[labor,kind,entries]);
 const pickerOptions=picker?.mode==='vendor'?processOptions(editor,kind,'vendor',entries):picker?.mode==='grade'?grades:options;
 const currentRate=plate&&picker?.row?rows.find(row=>row.id===picker.row):undefined;
 const incomplete=plate&&rows.some(row=>!row.unit?.trim()||row.quantity==null&&platingUsage(row.unit)!=null||
  row.condition?.trim()&&row.surchargePercent==null);
 function conditionRule(row:IeProcessRow,value:string){
  return entries.find(r=>!r.disabled&&r.kind==='condition'&&r.vendor===row.vendor&&r.name===value.trim());
 }
 function completePlating(){
  const rates=processOptions(editor,kind,'vendor',entries).map(option=>option.values);
  const next=rows.map(row=>{
   let unit=row.unit?.trim();
   if(!unit){
    const matched=rates.filter(rate=>row.vendor&&rate.vendor===row.vendor&&row.finish&&rate.finish===row.finish&&
     (!rate.name||rate.name===row.name));
    const units=new Set(matched.map(rate=>rate.unit).filter(Boolean));
    if(units.size>1)return row;
    unit=units.values().next().value||defaultPlatingUnit;
   }
   const result={...row,unit,quantity:row.quantity??platingUsage(unit)};
   if(row.condition?.trim()&&row.surchargePercent==null)
    result.surchargePercent=row.defaultSurcharge??conditionRule(row,row.condition)?.factor??0;
   return result;
  });
  if(next.some((row,i)=>row.unit!==rows[i].unit||row.quantity!==rows[i].quantity||row.surchargePercent!==rows[i].surchargePercent))change({rows:next});
  setFeedback(next.some(row=>!row.unit?.trim()||row.quantity==null)?'仍有单位不唯一或用量待核，请按实际报价补齐。':'已补齐空白单位、用量和加价率，请核对。');
 }
 const manage=()=>setManager({kind:picker?.mode==='grade'?'difficulty':picker?.mode==='vendor'?'rate':listKind});
 const model=useSortedExcelColumnFilters(rows,r=>[null,...cols.map(([key])=>key==='amount'?ieProcessAmount(kind,r):r[key])]);
 const sync=useSyncRows(editor,kind,rows.map(row=>row.id),model.rows.map(row=>row.id));
 const {visible,pager,setPage}=useSourcePage(model);
 const canReorder=labor&&model.rows.length>1&&!model.sort.value;
 const sequence=useProcessOrder(model.rows,(ordered,to)=>{
  // 未匹配的行保留原位，只按新顺序填回筛选命中的位置。
  const included=new Set(model.rows);
  let i=0;
  change({rows:rows.map(row=>included.has(row)?ordered[i++]:row)});
  setPage(Math.floor(to/pageSize));
 });
 function change(values:Partial<IeProcessGroup>){
  const override=plate&&manual?{override:fee}:{};
  patch({processes:{...input.processes,[kind]:{rows,...group,manual,...override,...values}}});
 }
 function update(id:string,values:Partial<IeProcessRow>){
  change({rows:rows.map(row=>row.id===id?{...row,...values}:row)});
 }
 function append(items:Partial<IeProcessRow>[]){
  if(rows.length+items.length>500){setFeedback('单类工序最多 500 行，请减少所选项目。');return;}
  model.clearFilters();
  change({rows:[...rows,...items.map(item=>newRow(kind,item))]});
 }
 function choose(items:ProcessOption[]){
  const history=picker?.mode==='history';
  const selected=(item:ProcessOption)=>plate&&history&&!item.values.unit?.trim()?
   {...item.values,unit:defaultPlatingUnit}:item.values;
  if(picker?.row){
   const old=rows.find(r=>r.id===picker.row);
   const values=selected(items[0]);
   if(!old)return;
   if(plate&&(history||picker.mode==='vendor')&&(old.price!=null||old.vendor||old.finish||old.condition||
    old.name&&(history||values.name&&values.name!==old.name))&&
    !window.confirm('切换至「'+(values.vendor||'未指定供应商')+'」的电镀报价？请重新核对单位和用量。'))return;
   if(plate&&history){
    // 历史明细中缺少的字段不能继承当前供应商的税价和加价条件。
    const replacement={name:'',price:null,...values,id:old.id};
    change({rows:rows.map(row=>row.id===old.id?replacement:row)});
   }else update(picker.row,plate&&picker.mode==='vendor'?pickedRate(items[0],old):values);
  }
  else append(items.map(item=>plate&&picker?.mode==='vendor'?pickedRate(item):selected(item)));
  setPicker(null);
 }
 function reviewRates(){
  const next=new Map<string,ProcessEntry>();
  for(const row of rows){
   const entry=rateEntry(row);
   if(!entry||!row.name.trim()||ieProcessAmount('plating',row)===null)continue;
   const key=entryKey(entry),previous=next.get(key);
   if(previous&&(previous.tax!==entry.tax||previous.price!==entry.price)){
    setFeedback('同一供应商、部位、工艺及单位的报价不一致，请先复核。');return;
   }
   next.set(key,entry);
  }
  if(!next.size){setFeedback('请先补全供应商、工艺、单位、用量及单价。按款询价仅保留在当前配色。');return;}
  setFeedback('');setManager({kind:'rate',initial:[...next.values()]});
 }
 function restore(){
  const processes={...input.processes};
  delete processes[kind];
  patch({processes:Object.keys(processes).length?processes:undefined,
   fees:{...input.fees,[kind]:initial[kind],...(fixed?{rack:initial.rack}:{})},
   ...(fixed?{includeRack:detail.initial.input.includeRack}:{})});
 }
 function standardFixed(){
  if((rows.length||fee!==null)&&!window.confirm('用中台六项标准替换当前固定明细和核定合计？挂具费仍单列，保留当前选择。'))return;
  model.clearFilters();
  change({rows:ieIndirectCosts.map(([,name,price])=>newRow('fixed',{name,price})),manual:false});
 }
 const add=<button type="button" className="small" disabled={rows.length>=500} onClick={()=>append([{}])}>
  <Plus size={15}/>{fixed?'添加项目':'新增一行'}</button>;
 const select=<button type="button" className="small soft" onClick={()=>setPicker({mode})}><List size={15}/>{pick}</button>;
 const vendorList=useId();
 function cell(row:IeProcessRow,[key,label]:Column,index:number){
  const title=label+'，第 '+(index+1)+' 行',edit=(values:Partial<IeProcessRow>)=>update(row.id,values);
  if(key==='amount'){
   if(plate&&row.condition?.trim()&&row.surchargePercent==null){
    const base=ieProcessAmount('plating',{...row,surchargePercent:0});
    if(base!=null)return <><b>{currency(base)}</b><small>未含加价</small></>;
   }
   return <b>{currency(ieProcessAmount(kind,row))}</b>;
  }
  if(key==='price'||key==='quantity'||key==='gross'||key==='factor'){
   const numeric=<IeCellNumber label={title} value={row[key]??null} placeholder="待填" onChange={v=>{
    const value=v===''?null:Number(v);
    if(plate&&key==='gross')edit({gross:value,tax:value===null?0:13,price:platingNet(value,13)});
    else if(plate&&key==='price')edit({price:value,tax:0,gross:null});
    else if(plate&&key==='quantity'&&value!==null&&!row.unit?.trim())edit({quantity:value,unit:defaultPlatingUnit});
    else edit({[key]:value});
   }}/>;
   if(plate&&key==='gross')return <>{numeric}<small>含税 13% 自动折算</small></>;
   if(plate&&key==='price')return <>{numeric}{row.bespoke&&<small>按款询价 · 仅本行</small>}</>;
   if(key!=='factor'||!grades.length)return numeric;
   const matched=grades.findIndex(g=>g.values.factor===row.factor&&(!row.grade||row.grade===g.values.grade));
   if(custom===row.id||matched<0)return <div className="row tight">{numeric}
    <button type="button" aria-label={'选择难度系数，第 '+(index+1)+' 行'} onClick={()=>{setCustom('');setPicker({mode:'grade',row:row.id});}}><List size={15}/></button></div>;
   return <ServiceSearchSelect aria-label={title} value={String(matched)} onChange={e=>{
    if(e.target.value==='custom'){setCustom(row.id);edit({grade:''});}
    else edit(grades[Number(e.target.value)].values);
   }}>{grades.map((g,i)=><option key={i} value={i}>{g.label}</option>)}<option value="custom">自定义本行系数…</option></ServiceSearchSelect>;
  }
  if(plate&&key==='unit')return <PlatingUnitSelect label={title} value={row.unit} units={units} onChange={unit=>{
   if(unit!==row.unit)edit({unit,quantity:unit.trim()===row.unit?.trim()?row.quantity:platingUsage(unit)});
  }}/>;
  const reset={condition:'',conditionRule:undefined,conditionVendor:undefined,defaultSurcharge:undefined,surchargePercent:null};
  const text=plate&&key==='vendor'?<VendorCell key={row.vendor} list={vendorList} label={title} value={row.vendor??''} setPending={editor.setAuxDirty} onChange={value=>{
   if(row.vendor&&(row.price!=null||row.condition||row.finish)){
    if(!window.confirm('供应商变更会清除原工艺、单价、单位、用量和条件。确认更换？'))return false;
    edit({...reset,vendor:value,finish:'',price:null,unit:defaultPlatingUnit,gross:null,quantity:platingUsage(defaultPlatingUnit),tax:0,bespoke:false});
   }else edit({vendor:value});
   return true;
  }}/>:<Input aria-label={title} maxLength={key==='remark'||key==='part'||key==='finish'?1000:240}
   list={key==='vendor'?vendorList:undefined} autoComplete={key==='vendor'?'off':undefined}
   value={String(row[key]??'')} placeholder={key==='vendor'?'搜索或填写供应商':label} onChange={e=>{
    const value=e.target.value;
    if(key==='condition'){
     if(!value.trim())return edit(reset);
     const rule=conditionRule(row,value);
     if(rule)edit({condition:value,conditionVendor:rule.vendor,conditionRule:rule.remark,defaultSurcharge:rule.factor,surchargePercent:rule.factor});
     else edit({...reset,condition:value,surchargePercent:row.defaultSurcharge!=null?0:row.surchargePercent??0});
    }else edit({[key]:value});
   }}/>;
  if(key==='condition'){
   const rules=entries.filter(x=>x.kind==='condition'&&!x.disabled&&x.vendor===row.vendor);
   const current=rules.findIndex(x=>x.name===row.condition);
   return <>{rules.length&&custom!=='cond-'+row.id?<ServiceSearchSelect aria-label={title} value={current<0?'':String(current)}
    onChange={e=>{
     if(!e.target.value)return edit(reset);
     if(e.target.value==='custom'){setCustom('cond-'+row.id);edit(reset);return;}
     const rule=rules[Number(e.target.value)];
     edit({condition:rule.name,conditionVendor:rule.vendor,conditionRule:rule.remark,defaultSurcharge:rule.factor,surchargePercent:rule.factor});
    }}>
    <option value="">{current<0&&row.condition?row.condition:'不加价'}</option>
    {rules.map((rule,i)=><option key={i} value={i}>{rule.name} +{rule.factor}% · {rule.remark}</option>)}
    <option value="custom">手动录入…</option>
   </ServiceSearchSelect>:text}
   {row.conditionRule&&<small>{row.conditionRule}</small>}
   {row.condition?.trim()&&<><IeCellNumber label={'加价率 %，第 '+(index+1)+' 行'}
    placeholder="加价 %" value={row.surchargePercent??null} onChange={v=>edit({surchargePercent:v===''?null:Number(v)})}/>
    {row.surchargePercent===0&&row.defaultSurcharge==null&&<small>默认 0%，可修改</small>}
    {row.surchargePercent==null&&<button type="button" className="link small" onClick={()=>edit({surchargePercent:row.defaultSurcharge??0})}>
     {row.defaultSurcharge==null?'不加价（0%）':'采用清单加价率'}</button>}
    {row.surchargePercent!=null&&row.defaultSurcharge!=null&&row.defaultSurcharge!==row.surchargePercent&&<button type="button" className="link small"
     onClick={()=>edit({surchargePercent:row.defaultSurcharge})}>恢复 {row.defaultSurcharge}%</button>}</>}</>;
  }
  if(fixed||!(plate?key==='colorCode'||key==='vendor':key==='name'))return text;
  const pickMode=key==='vendor'?'vendor':mode;
  const hit=options.findIndex(o=>o.values.name===row.name&&(labor||
   (o.values.unit??'')===(row.unit??'')&&(o.values.part??'')===(row.part??'')&&(o.values.vendor??'')===(row.vendor??'')));
  return <div className="row tight">
   {canReorder&&sequence.handle(model.rows.indexOf(row))}
   {plate||!options.length||custom==='name-'+row.id?text:<ServiceSearchSelect aria-label={title} value={hit<0?'':String(hit)}
    onChange={e=>e.target.value==='custom'?setCustom('name-'+row.id):edit(options[Number(e.target.value)].values)}>
    {hit<0&&<option value="" disabled>{row.name||pick}</option>}
    {options.map((o,i)=><option key={i} value={i}>{o.label}</option>)}
    <option value="custom">手动录入…</option>
   </ServiceSearchSelect>}
   <button type="button" aria-label={'选择'+title} title={plate&&key==='vendor'?'从电镀供应商报价库选择':undefined}
    onClick={()=>setPicker({mode:pickMode,row:row.id})}><List size={15}/></button>
  </div>;
 }
 return <>
  {labor&&<section className="card sp stack"><div><h2>工艺与难度核算</h2>
   <p className="muted sm">工序人工 = 基准人工 × 难度系数 × 次数。原表金额已包含工序系数。</p></div>
   <Field label="生产工艺及难点说明"><Input aria-label="生产工艺及难点说明" placeholder="填写焊点、精度、打磨与装配要求等"
    maxLength={2000} value={group?.description??''} onChange={e=>change({description:e.target.value,manual:manual||!rows.length})}/></Field>
  </section>}
  {cols.some(([key])=>key==='vendor')&&<VendorNames id={vendorList}/>}
  <section className="card desk-process">
   <div className="sp wrap"><div className="row tight"><h2>{title}</h2><span className="tag">{rows.length} 项</span></div>
    <div className="btnrow">
     {plate&&<button type="button" className="small soft" onClick={()=>setPicker({mode:'vendor'})}>电镀供应商报价库</button>}
     {!fixed&&<DeskFiles detail={detail} area={plate?'plate':labor?'labor':'out'}/>}
     {labor&&<><button type="button" className="small" onClick={()=>setManager({kind:'difficulty'})}>难度系数 · {grades.length}</button>
      {settings.value?.canEdit&&<button type="button" className="small" onClick={()=>setManager({kind:'difficulty',add:true})}>新增难度系数</button>}</>}
     {plate&&<button type="button" className="small" onClick={()=>setManager({kind:'condition'})}>电镀条件</button>}
     {settings.value?.canEdit&&!plate&&<button type="button" className="small" onClick={()=>setManager({kind:listKind,add:true})}>新增{processLabels[listKind]}</button>}
     <button type="button" className="small" onClick={()=>setManager({kind:listKind})}><Settings2 size={15}/>清单管理 · {options.length}</button>
     {!fixed?select:!!options.length&&<button type="button" className="small" onClick={()=>setPicker({mode})}>选择固定项目</button>}
     {fixed&&(original?<button type="button" className="small" onClick={restore}>{initial.rack!==null?'恢复七项标准':'恢复原表标准'}</button>:
      <button type="button" className="small" onClick={standardFixed}>带入中台六项标准</button>)}
     {add}
     {sync.tools}
    </div>
   </div>
   <p className="desk-tip">{hint}
    {canReorder&&' 拖动工序左侧手柄调整顺序。'}
    {labor&&model.rows.length>1&&model.sort.value&&<button type="button" className="link small" onClick={()=>model.sort.set(null)}>取消列排序后拖动工序</button>}
   </p>
   {labor&&<div className="desk-foot wrap"><div className="btnrow">
    <LaborTemplateTools editor={editor} rows={rows} description={group?.description??''} complete={total!==null}
     canEdit={settings.value?.canEdit===true} apply={next=>{
      model.clearFilters();model.sort.set(null);setCustom('');setFeedback('');
      change(next);
     }}/>
   </div></div>}
   {plate&&<div className="desk-foot wrap">
    <button type="button" className="soft" aria-haspopup="dialog" onClick={()=>setPicker({mode:'part'})}>
     <List size={15}/>从颜色编号添加电镀部位
    </button>
    <span className="hint">共 {options.length} 项，可搜索并批量勾选</span>
    {incomplete&&<button type="button" className="small" onClick={completePlating}>补齐电镀空项</button>}
    {incomplete&&<small>优先按清单补单位和加价率，无匹配时用「副」和 0%。保留已填值。</small>}
   </div>}
   <div className="ieq-source-scroll scroll">
    <ExcelTable aria-label={title+'明细'} filterModel={model} className={plate?'desk-plating-table':undefined}>
     <thead><tr><th data-excel-no-filter>{sync.all}</th>{cols.map(([key,label])=><th key={key}>{label}</th>)}<th aria-label="操作"/></tr></thead>
     <tbody>{visible.map(row=>{
      const index=rows.indexOf(row);
      return <tr key={row.id} {...(canReorder&&sequence.position(model.rows.indexOf(row)))}>
       <td className="desk-sync-cell">{sync.checkbox(row.id,index)}</td>
       {cols.map(col=><td key={col[0]} data-field={col[0]}>{cell(row,col,index)}</td>)}
       <td><button type="button" aria-label={'删除'+title+'，第 '+(index+1)+' 行'} title="删除此项"
        onClick={()=>change({rows:rows.filter(r=>r.id!==row.id)})}><Trash2 size={15}/></button></td>
      </tr>;
     })}
     {!visible.length&&<tr><td colSpan={cols.length+2} className="muted">{rows.length?'没有符合条件的明细。':group?'还没有项目，可新增一行。':'原表只提供合计，可新增明细或保留原金额。'}</td></tr>}
     </tbody>
    </ExcelTable>
   </div>
   {model.rows.length>pageSize&&pager}
   <div className="desk-foot wrap"><div className="btnrow">{fixed?add:select}
    {(!fixed||!original)&&(saved||fee!==initial[kind])&&<button type="button" className="link small" onClick={restore}>恢复原明细及金额</button>}
   </div><div>明细合计　<b>{group?currency(total):'—'}</b></div></div>
   <div className="desk-foot wrap">
    <span>{manual?'已手动核定':group?'按明细计入':'沿用原合计'} · {currency(fee)} / 副</span>
    {manual&&group&&<button type="button" className="small soft" disabled={total===null}
     onClick={()=>change({manual:false})}>{plate?'按部位明细合计':'按明细合计'}</button>}
   </div>
   {group&&total===null&&<p className="desk-tip" role="status">明细待补，请核对名称、单价、用量和系数。{manual?'当前保留手动金额。':''}</p>}
   <div className="desk-foot wrap"><div className="btnrow">
    <button type="button" className="small" onClick={()=>setPicker({mode:'history'})}>{plate?'历史单价':'历史参考'}</button>
    {plate&&settings.value?.canEdit&&<button type="button" className="small soft" onClick={reviewRates}>IE 审核保存</button>}
    {!fixed&&<button type="button" className="link small" onClick={openProcessCatalog}>价格与工艺目录</button>}
   </div><span className="hint">{plate?'审核后仅将通用原价保存至本客户清单，按款询价与条件加价留在本单。':'价格修改只影响本配色。'}</span></div>
   {feedback&&<p role="alert" className="desk-tip">{feedback}</p>}
   {!plate&&settings.status}
  </section>
  {manager&&<ProcessManager {...manager} settings={settings} close={()=>setManager(undefined)}/>}
  {picker&&(picker.mode==='history'?<HistoryPicker sourceId={detail.source.id} kind={kind} multiple={!picker.row} remaining={500-rows.length}
   currentRate={currentRate} close={()=>setPicker(null)} manage={manage} choose={choose}/>:
   <ProcessPicker title={picker.mode==='vendor'?'电镀供应商报价库':picker.mode==='grade'?'选择难度系数':pick}
    labor={labor&&picker.mode==='name'}
    rates={picker.mode==='vendor'} currentRate={picker.mode==='vendor'?currentRate:undefined}
    multiple={!picker.row} plating={plate} remaining={500-rows.length} close={()=>setPicker(null)} manage={manage} options={pickerOptions} choose={choose}
    history={picker.mode==='grade'?undefined:()=>setPicker({...picker,mode:'history'})}/>)}
 </>;
}
