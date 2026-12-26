'use client';
import {today} from '@/lib/business-date';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {normalizeOfferCode,offerState,offerStates} from '@/lib/ie-supplier-lookup';
import {useSourcePage} from './ie-quote-source-shared';
import {Choice,Empty,Field,Input} from './ui';
import {ServiceSearchSelect} from './service-search-select';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import type {Catalog} from './ie-quote-panel';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {businessTeamFetch,downloadBusinessTeamFile} from './business-team-client';
import './styles/ie-price-library.css';
import {IeSupplierEvidencePanel,type SupplierEvidence} from './ie-supplier-evidence-panel';
import {DeskPriceVendor} from './ie-desk-rfq-suppliers';

const labels={material:'BOM 材料',plating:'电镀价格',general:'外发工艺',process:'标准人工单价'};

const numeric=(value:unknown)=>value===null||value===undefined||String(value).trim()===''?null:Number(value);
type Preview={id:string;filename:string;sha256:string;issues:string[];sheets:string[];rows:{rowId:number;sheetName:string;sourceRow:number;status:'new'|'duplicate'|'error';issues:string[];entry:Catalog}[]};
async function request(action:string,body:object|FormData){const r=await businessTeamFetch('/api/workspace/'+action,{method:'POST',headers:body instanceof FormData?undefined:{'Content-Type':'application/json'},body:body instanceof FormData?body:JSON.stringify(body)});const result=await r.json() as {error?:string} & Record<string,unknown>;if(!r.ok)throw Object.assign(new Error(result.error||'操作未完成，请重试。'),{status:r.status});return result;}
type Customer={id:string;customer:string;customerCode:string};
export type DeskPriceActions={
 rows:ReturnType<typeof priceRow>[];open:(item?:Catalog)=>void;showDetails:(item:Catalog,event:React.MouseEvent<HTMLButtonElement>)=>void;
 openImport:()=>void;busy:boolean;
};
type PanelProps={
 catalog:Catalog[];customers?:Customer[];canEdit:boolean;active?:boolean;
 onDirtyChange:(dirty:boolean)=>void;onSaved:()=>Promise<void>;onError:(cause:unknown)=>void;
 renderDesk?:(actions:DeskPriceActions)=>React.ReactNode;
};
const customerLabel=(customer:Customer)=>[customer.customerCode,customer.customer].filter(Boolean).join(' · ');
const codeOf=(value:string)=>value.trim().normalize('NFKC').toUpperCase();
const columns=['名称','物料编码','规格','供应商','基价','单位','币种','税价口径','适用客户','起订量','状态','生效日期','到期日期','类别','税点（比例）','汇率（人民币）','供应商编码','适用架型','工艺类别','颜色','标准秒数','价格来源','版本','核实标记','备注','原表工作表','原表行号','原币模具费'] as const;

function priceRow(item:Catalog,names:Map<string,string>,status:string){
 const scope=item.customerAccountId?'专属价 · '+(names.get(item.customerAccountId)||'客户待核实'):'通用价';
 const values=[
  item.name,item.materialCode,item.specification,item.supplier,item.basePrice,item.unit,item.currency||'CNY',
  item.taxBasis==='inclusive'?'含税':'未税',scope,item.minimumQuantity,status,item.effectiveDate,item.expiresAt,
  labels[item.category],item.taxRate,item.exchangeRateCnyPerUnit,item.supplierCode,item.frameType,item.processType,
  item.color,item.standardSeconds,item.priceSource,item.version,item.hold?'待核实':'',item.notes,item.sourceSheet,item.sourceRow,item.toolPrice,
 ];
 const search=codeOf(values.join(' '));
 return {item,values,status,search,code:normalizeOfferCode(item.materialCode)};
}
const priceValues=(row:ReturnType<typeof priceRow>)=>row.values;

function pricePayload(draft:Catalog){
 const {id,version,category,name,specification,unit,basePrice,standardSeconds,priceSource,effectiveDate,active,
  supplier,frameType,processType,color,currency,taxBasis,taxRate,notes,evidenceId}=draft;
 const price=numeric(basePrice);
 if(!name.trim()||!priceSource.trim()||price===null||!Number.isFinite(price)||price<0)
  throw new Error('请填写名称、价格来源及有效的非负基价。');
 const fields={id,version,category,name,specification,unit,basePrice:price,standardSeconds:numeric(standardSeconds),
  priceSource,effectiveDate,active,supplier,frameType,processType,color,currency,taxBasis,taxRate:taxRate??undefined,notes,evidenceId};
 if(category!=='material')return fields;
 const {materialCode,customerAccountId,supplierCode,minimumQuantity,expiresAt,hold,exchangeRateCnyPerUnit,toolPrice}=draft;
 const hasConditions=['materialCode','customerAccountId','supplierCode','minimumQuantity','expiresAt','hold','exchangeRateCnyPerUnit','toolPrice']
  .some(field=>Object.hasOwn(draft,field));
 if(expiresAt&&expiresAt<effectiveDate)throw new Error('到期日期不能早于生效日期。');
 if(minimumQuantity!==undefined&&minimumQuantity<0)throw new Error('起订量不能为负数。');
 if(exchangeRateCnyPerUnit!==undefined&&exchangeRateCnyPerUnit<=0)throw new Error('请填写大于零的汇率。');
 return {...fields,materialCode:materialCode?.trim()||undefined,customerAccountId:customerAccountId||undefined,
  supplierCode:supplierCode?.trim()||undefined,minimumQuantity,toolPrice,expiresAt:expiresAt||undefined,hold:hasConditions?!!hold:undefined,exchangeRateCnyPerUnit};
}

function PriceFields({item,customers,customerLocked,patch}:{item:Catalog;customers:Customer[];customerLocked:boolean;patch:(v:Partial<Catalog>)=>void}){
 const material=item.category==='material';
 return <>
 <Field wrapLabel label="类别"><select disabled={!!item.id} value={item.category} onChange={e=>patch({category:e.target.value as Catalog['category']})}>{Object.entries(labels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></Field>
 <Field wrapLabel label="名称 / 工序"><Input value={item.name} onChange={e=>patch({name:e.target.value})}/></Field>
 {material&&<>
  <Field wrapLabel label="物料编码"><Input value={item.materialCode||''} onChange={e=>patch({materialCode:e.target.value})}/></Field>
  <Field wrapLabel label="供应商编码"><Input value={item.supplierCode||''} onChange={e=>patch({supplierCode:e.target.value})}/></Field>
  <Field label="适用客户">
   <ServiceSearchSelect aria-label="适用客户" disabled={customerLocked} value={item.customerAccountId||''} onChange={e=>patch({customerAccountId:e.target.value})}>
    <option value="">通用价</option>{customers.map(c=><option key={c.id} value={c.id}>{customerLabel(c)}</option>)}
   </ServiceSearchSelect>
  </Field>
  <Field wrapLabel label="模具费（原币单列）">
   <Input type="number" min="0" step="any" placeholder="未知留空，免收填 0" value={item.toolPrice??''}
    onChange={e=>patch({toolPrice:numeric(e.target.value)??undefined})}/>
  </Field>
  <Field wrapLabel label="起订量（按计价单位）">
   <Input type="number" min="0" step="any" value={item.minimumQuantity??''} onChange={e=>patch({minimumQuantity:numeric(e.target.value)??undefined})}/>
  </Field>
  <Field wrapLabel label="到期日期（含当天）">
   <Input type="date" min={item.effectiveDate} value={item.expiresAt||''} onChange={e=>patch({expiresAt:e.target.value})}/>
  </Field>
  <Field wrapLabel label="核实标记">
   <select value={item.hold?'hold':'normal'} onChange={e=>patch({hold:e.target.value==='hold'})}>
    <option value="normal">正常</option><option value="hold">待核实（不参与取价）</option>
   </select>
  </Field>
  {item.currency&&item.currency!=='CNY'&&<Field wrapLabel label={'汇率（1 '+item.currency+' 兑人民币）'}>
   <Input type="number" min="0" step="any" value={item.exchangeRateCnyPerUnit??''}
    onChange={e=>patch({exchangeRateCnyPerUnit:numeric(e.target.value)??undefined})}/>
  </Field>}
 </>}
 {([['supplier','供应商'],['specification','规格 / 工艺描述'],['unit','计价单位'],['frameType','适用架型 / 产品类型'],['processType','工艺 / 电镀类别'],['color','颜色']] as const).map(([key,label])=><Field wrapLabel label={label} key={key}><Input value={item[key]||''} onChange={e=>patch({[key]:e.target.value})}/></Field>)}
 <Field wrapLabel label="备注"><Textarea rows={2} value={item.notes||''} onChange={e=>patch({notes:e.target.value})}/></Field>
 <Field wrapLabel label="基价"><Input aria-label="目录基价" type="number" min="0" step="any" value={item.basePrice??''} onChange={e=>patch({basePrice:e.target.value})}/></Field>
 <Field wrapLabel label="币种"><select value={item.currency||'CNY'} onChange={e=>patch({currency:e.target.value,exchangeRateCnyPerUnit:undefined})}>{['CNY','USD','EUR','HKD'].map(c=><option key={c}>{c}</option>)}</select></Field>
 <Field wrapLabel label="税价口径"><select value={item.taxBasis||'exclusive'} onChange={e=>patch({taxBasis:e.target.value as 'exclusive'|'inclusive'})}><option value="exclusive">未税</option><option value="inclusive">含税</option></select></Field>
 <Field wrapLabel label="税点（比例，例如 13% 填 0.13）"><Input type="number" min="0" max="1" step="any" value={item.taxRate??''} onChange={e=>patch({taxRate:numeric(e.target.value)})}/></Field>
 <Field wrapLabel label="标准工时（秒，选填）"><Input type="number" min="0" step="any" value={item.standardSeconds??''} onChange={e=>patch({standardSeconds:e.target.value})}/></Field>
 <Field wrapLabel label="价格来源"><Input value={item.priceSource} onChange={e=>patch({priceSource:e.target.value})}/></Field>
 <Field wrapLabel label="生效日期"><Input type="date" value={item.effectiveDate} onChange={e=>patch({effectiveDate:e.target.value})}/></Field>
 <Field wrapLabel label="状态"><select value={item.active?'active':'inactive'} onChange={e=>patch({active:e.target.value==='active'})}><option value="active">启用</option><option value="inactive">停用（历史引用保留）</option></select></Field>
 </>;}
export function IePriceLibraryPanel({catalog,customers=[],canEdit,active=true,onDirtyChange,onSaved,onError,renderDesk}:PanelProps){
 const [viewing,setViewing]=useState<Catalog|null>(null),detailTrigger=useRef<HTMLElement|null>(null);
 const [draft,setDraft]=useState<Catalog|null>(null),[base,setBase]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[category,setCategory]=useState('all'),[search,setSearch]=useState('');
 const [file,setFile]=useState<File|null>(null),[importCategory,setImportCategory]=useState<Catalog['category']>(renderDesk?'material':'plating'),[supplier,setSupplier]=useState(''),[effectiveDate,setDate]=useState(today),[sheetName,setSheetName]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[selected,setSelected]=useState<number[]>([]);
 const editor=useRef<HTMLElement>(null);
 const openImport=()=>{
  const panel=input.current?.closest('details');
  if(!panel)return;
  panel.open=true;
  panel.querySelector('summary')?.focus();
  panel.scrollIntoView({block:'start'});
 };
 const [evidence,setEvidence]=useState<SupplierEvidence[]>([]),[evidenceDirty,setEvidenceDirty]=useState(false);
 const input=useRef<HTMLInputElement>(null),alive=useRef(true),running=useRef(false),access=useRef(canEdit);access.current=canEdit;
 const dirty=evidenceDirty||!!file||!!preview||!!draft&&JSON.stringify(draft)!==base;
 useEffect(()=>{onDirtyChange(dirty);},[dirty,onDirtyChange]);useEffect(()=>{alive.current=true;return()=>{alive.current=false;onDirtyChange(false);};},[onDirtyChange]);
 useEffect(()=>{if(!canEdit){setDraft(null);setFile(null);setPreview(null);setSelected([]);}},[canEdit]);
 const fail=(cause:unknown)=>{setError((cause as Error).message);if([401,403].includes((cause as {status?:number}).status||0))onError(cause);};
 const run=async(fn:()=>Promise<void>)=>{if(running.current)return;running.current=true;setBusy(true);setError('');setNotice('');try{await fn();}catch(cause){if(alive.current)fail(cause);}finally{running.current=false;if(alive.current)setBusy(false);}};
 const open=(item?:Catalog)=>{
  if(draft&&JSON.stringify(draft)!==base&&!window.confirm('放弃未保存的目录修改？'))return;
  const next:Catalog=item?structuredClone(item):{
   category:'material',name:'',specification:'',unit:'',basePrice:null,standardSeconds:null,
   priceSource:'',effectiveDate:today(),active:true,currency:'CNY',taxBasis:'exclusive',
  };
  setDraft(next);setBase(item?JSON.stringify(next):'');setError('');setNotice('');
  if(renderDesk)requestAnimationFrame(()=>editor.current?.focus());
 };
 const names=useMemo(()=>new Map(customers.map(c=>[c.id,customerLabel(c)])),[customers]);
 const existing=draft?.id?catalog.find(item=>item.id===draft.id):undefined;
 const customerLocked=!!existing?.customerAccountId;
 const customerMissing=!!draft?.customerAccountId&&!names.has(draft.customerAccountId);
 useEffect(()=>{if(customerMissing)setDraft(null);},[customerMissing]);
 const save=()=>void run(async()=>{
  if(!draft||!canEdit)return;
  if(customerMissing||customerLocked&&draft.customerAccountId!==existing?.customerAccountId)throw new Error('请重新核实目录价格的适用客户。');
  const result=await request('ie-quote-catalog-save',pricePayload(draft));
  if(!alive.current||!access.current)return;
  setDraft(result.catalog as Catalog);setBase(JSON.stringify(result.catalog));await onSaved();
  setNotice('已保存新版本，历史报价价格保持原样。');
 });
 const resetPreview=()=>{setPreview(null);setSelected([]);};
 const analyze=()=>void run(async()=>{if(!file||!canEdit)return;const body=new FormData();body.set('file',file);body.set('category',importCategory);body.set('supplier',supplier);body.set('effectiveDate',effectiveDate);if(sheetName)body.set('sheetName',sheetName);const result=await request('ie-quote-catalog-import-preview',body) as Preview;if(!alive.current||!access.current)return;setPreview(result);setSelected(result.rows.filter(r=>r.status==='new').map(r=>r.rowId));});
 const commit=()=>void run(async()=>{if(!preview||!selected.length||!canEdit)return;await request('ie-quote-catalog-import-commit',{id:preview.id,selected});if(!alive.current||!access.current)return;resetPreview();setFile(null);if(input.current)input.current.value='';await onSaved();setNotice('已导入选中报价。原表保留，已有价格及历史报价未覆盖。');});
 const showDetails=(item:Catalog,event:React.MouseEvent<HTMLButtonElement>)=>{detailTrigger.current=event.currentTarget;setViewing(item);};
 const date=today();
 const allRows=useMemo(()=>{
  if(!active)return [];
  const permitted=catalog.filter(item=>!item.customerAccountId||names.has(item.customerAccountId));
  const states=offerStates(permitted,date);
  return permitted.map(item=>priceRow(item,names,states.get(item.id??'')??offerState(item,date)));
 },[active,catalog,names,date]);
 const customerOptions=useMemo(()=>{
  const linked=new Set(allRows.map(({item})=>item.customerAccountId).filter(Boolean));
  return [{value:'',label:'全部客户'},{value:'common',label:'仅通用价'},{value:'scoped',label:'仅专属价'},
   ...customers.filter(c=>linked.has(c.id)).map(c=>({value:'customer:'+c.id,label:customerLabel(c)}))];
 },[customers,allRows]);
 const [scope,setScope]=useState(''),[state,setState]=useState('');
 const filtered=useMemo(()=>{
  const terms=codeOf(search).split(/\s+/).filter(Boolean).map(term=>({term,code:normalizeOfferCode(term)}));
  return allRows.filter(({item,status,search:content,code:materialCode})=>{
   if(category!=='all'&&category!==item.category||state&&state!==status)return false;
   if(scope==='common'&&item.customerAccountId||scope==='scoped'&&!item.customerAccountId)return false;
   if(scope.startsWith('customer:')&&item.customerAccountId&&scope!=='customer:'+item.customerAccountId)return false;
   return terms.every(({term,code})=>content.includes(term)||materialCode.includes(code));
  });
 },[allRows,category,state,scope,search]);
 const model=useSortedExcelColumnFilters(filtered,priceValues);
 const {visible,pager}=useSourcePage(model,JSON.stringify([scope,category,state,search]));
 const selectedRow=viewing&&allRows.find(({item})=>item.id===viewing.id&&item.version===viewing.version);
 useEffect(()=>{if(viewing&&!selectedRow)setViewing(null);},[viewing,selectedRow]);
 useEffect(()=>{if(active&&scope&&!customerOptions.some(c=>c.value===scope))setScope('');},[customerOptions,scope,active]);
 const clear=()=>{setCategory('all');setState('');setSearch('');setScope('');model.clearFilters();};
 return <section className={renderDesk?'ieq-price-library desk-prices':'panel section-pad ieq-card ieq-price-library'}>
  {!renderDesk&&<div className="ieq-section-title">
   <div><h2>供应商价格速查</h2><p className="ieq-help">查材料、电镀、外发与人工单价。表中为原币基价，按标注的单位和税价口径显示。</p></div>
   {canEdit&&<Button disabled={busy} variant="outline" onClick={()=>open()}>＋ 新增价格 / 工艺</Button>}
  </div>}
 {error&&<p className="ieq-alert error" role="alert">{error}</p>}{notice&&<p className="ieq-alert success" role="status">{notice}</p>}
 {draft&&canEdit&&!customerMissing&&<section className="ieq-row-card" ref={editor} tabIndex={-1}>
  <h3>{draft.id?'修改并保存新版本':'新增价格 / 工艺'}</h3>
  <fieldset disabled={busy}><div className="ieq-form-grid">
   {renderDesk&&draft.category==='material'&&<DeskPriceVendor catalog={catalog} item={draft} patch={v=>setDraft({...draft,...v})}/>}
   <PriceFields item={draft} customers={customers} customerLocked={customerLocked} patch={v=>setDraft({...draft,...v})}/>
   <Field wrapLabel label="关联供应商手写 / 扫描报价原件">
    <select value={draft.evidenceId||''} onChange={e=>setDraft({...draft,evidenceId:e.target.value})}>
     <option value="">无关联原件</option>
     {evidence.map(item=><option key={item.id} value={item.id}>{item.supplier||'供应商待核对'} · {item.drawingNo} · {item.filename}</option>)}
    </select>
   </Field>
  </div></fieldset>
  <div className="row-actions ieq-actions">
   <Button disabled={busy||JSON.stringify(draft)===base} onClick={save}>保存目录版本</Button>
   <Button variant="outline" disabled={busy} onClick={()=>{if(JSON.stringify(draft)===base||window.confirm('放弃未保存的目录修改？'))setDraft(null);}}>关闭编辑</Button>
  </div>
 </section>}
 {active&&renderDesk?.({rows:allRows,open,showDetails,openImport,busy})}
 {active&&!renderDesk&&<>
  <div className="ieq-catalog-filter">
   <Input aria-label="搜索价格与工艺库" type="search" value={search} placeholder="物料编码、名称、规格、供应商或工艺" onChange={e=>setSearch(e.target.value)}/>
   <Choice label="价格库类别" value={category} onChange={setCategory}
    options={[{value:'all',label:'全部类别'},...Object.entries(labels).map(([value,label])=>({value,label}))]}/>
   <ServiceSearchSelect aria-label="按客户筛选价格" value={scope} onChange={e=>setScope(e.target.value)}>
    {customerOptions.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
   </ServiceSearchSelect>
   <Choice label="按状态筛选价格" value={state} onChange={setState}
    options={[{value:'',label:'全部状态'},...['启用','待核实','未生效','已过期','历史价','已停用'].map(label=>({value:label,label}))]}/>
   <Button variant="outline" size="sm" onClick={clear}>清空筛选</Button>
   <span className="muted" role="status">匹配 {model.rows.length} / {allRows.length} 项</span>
  </div>
  {scope.startsWith('customer:')&&<p className="ieq-help">当前显示该客户的专属价和通用价。</p>}
  <div className="ieq-price-scroll">
   <ExcelTable aria-label="价格与工艺库" filterModel={model}>
    <thead><tr>{columns.map(v=><th key={v}>{v}</th>)}<th data-excel-no-filter="">原件</th><th data-excel-no-filter="">详情</th></tr></thead>
    <tbody>{visible.map(({item,values,status})=><tr key={item.id}>
     {values.map((value,i)=><td key={columns[i]} className={columns[i]==='基价'?'ieq-num':undefined} data-filter-value={value??''}>
      {columns[i]==='名称'?<div className="flex items-center gap-2"><Button type="button" variant="link" size="sm" className="px-0" onClick={event=>showDetails(item,event)}>
       <span className="max-w-40 truncate">{item.name||'查看详情'}</span>
      </Button>
       {canEdit&&<Button variant="ghost" size="xs" disabled={busy} onClick={()=>open(item)}>修改</Button>}
      </div>:columns[i]==='状态'?<span className={'ieq-pill '+(status==='启用'?'good':status==='待核实'?'warning':'neutral')}>{status}</span>
       :columns[i]==='基价'?<strong>{value??'—'}</strong>:typeof value==='string'&&value.length>18?
        <span title={value} className="block max-w-48 truncate">{value}</span>:value??'—'}
     </td>)}
     <td>{item.sourceImportId&&canEdit&&<Button variant="ghost" size="sm" disabled={busy}
      onClick={()=>void run(()=>downloadBusinessTeamFile('/api/workspace/ie-quote-catalog-source?id='+encodeURIComponent(item.sourceImportId!),item.sourceSheet||'供应商报价.xlsx'))}>下载原件</Button>}</td>
     <td><Button variant="ghost" size="sm" onClick={event=>showDetails(item,event)}>查看详情</Button></td>
    </tr>)}</tbody>
   </ExcelTable>
  </div>
  {!model.rows.length&&<Empty title={allRows.length?'没有匹配的价格或工艺':'暂无价格或工艺'}
   detail={allRows.length?'请调整关键词或清空筛选。':canEdit?'可新增价格或上传供应商报价表。':'当前授权范围内还没有价格记录。'}/>}
  {pager}
 </>}
 <IeSupplierEvidencePanel canEdit={canEdit} onChanged={setEvidence} onDirtyChange={setEvidenceDirty} onError={onError}/>
 {canEdit&&<details className="ieq-price-import" open={!!preview||!!file}><summary>上传供应商报价表 / 标准人工单价表</summary><p className="ieq-help">支持 .xlsx，BOM 材料也可导入 .csv。先读取预览，再确认选中行入库。可选择“5、电镀基础报价表”或“4、标准单位人工成本”等原子表；供应商留空时使用表内名称。不同原表格式可按列名识别，无法识别的行会提示。</p><fieldset disabled={busy}><div className="ieq-form-grid"><Field wrapLabel label="报价类别"><select value={importCategory} onChange={e=>{setImportCategory(e.target.value as Catalog['category']);resetPreview();}}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field wrapLabel label="供应商（表内没有时填写）"><Input value={supplier} onChange={e=>{setSupplier(e.target.value);resetPreview();}}/></Field><Field wrapLabel label="报价生效日期"><Input type="date" value={effectiveDate} onChange={e=>{setDate(e.target.value);resetPreview();}}/></Field><Field wrapLabel label="工作表名称（空白自动识别）"><Input list="ie-price-import-sheets" value={sheetName} onChange={e=>{setSheetName(e.target.value);resetPreview();}}/><datalist id="ie-price-import-sheets">{preview?.sheets.map(s=><option key={s}>{s}</option>)}</datalist></Field><Field wrapLabel label="供应商原始 Excel 报价表"><Input ref={input} type="file" accept={importCategory==='material'?'.xlsx,.csv':'.xlsx'} onChange={e=>{setFile(e.target.files?.[0]||null);resetPreview();}}/></Field></div><div className="row-actions ieq-actions"><Button disabled={!file||!effectiveDate} onClick={analyze}>读取并预览</Button>{(file||preview)&&<Button variant="outline" onClick={()=>{setFile(null);resetPreview();if(input.current)input.current.value='';}}>取消本次上传</Button>}</div></fieldset>
 {preview&&<><p>原件：{preview.filename} · 待导入 {selected.length} 行 <Button variant="outline" size="sm" disabled={busy} onClick={()=>void run(()=>downloadBusinessTeamFile('/api/workspace/ie-quote-catalog-source?id='+encodeURIComponent(preview.id),preview.filename))}>下载原件</Button></p>{preview.issues.length>0&&<ul>{preview.issues.map((v,i)=><li key={i}>{v}</li>)}</ul>}<div className="ieq-price-scroll"><ExcelTable aria-label="供应商价格导入预览"><thead><tr><th data-excel-no-filter><input aria-label="选择全部可导入行" type="checkbox" disabled={busy} checked={selected.length>0&&selected.length===preview.rows.filter(r=>r.status==='new').length} onChange={e=>setSelected(e.target.checked?preview.rows.filter(r=>r.status==='new').map(r=>r.rowId):[])}/></th>{['工作表','原行号','状态','供应商','名称','规格','单位','基价','币种','税价口径','税点','架型','工艺类别','颜色','标准秒数','生效日期','价格来源','备注','物料编码','供应商编号','适用客户','汇率','模具费','起订量','有效期至','问题'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{preview.rows.map(r=><tr key={r.rowId}><td><input aria-label={'选择原表第'+r.sourceRow+'行'} type="checkbox" disabled={busy||r.status!=='new'} checked={selected.includes(r.rowId)} onChange={e=>setSelected(old=>e.target.checked?[...old,r.rowId]:old.filter(n=>n!==r.rowId))}/></td>{[r.sheetName,r.sourceRow,{new:'可导入',duplicate:'已存在',error:'需核对'}[r.status],r.entry.supplier,r.entry.name,r.entry.specification,r.entry.unit,r.entry.basePrice===-1?null:r.entry.basePrice,r.entry.currency,r.entry.taxBasis==='inclusive'?'含税':'未税',r.entry.taxRate,r.entry.frameType,r.entry.processType,r.entry.color,r.entry.standardSeconds,r.entry.effectiveDate,r.entry.priceSource,r.entry.notes,r.entry.materialCode,r.entry.supplierCode,r.entry.customerAccountId?names.get(r.entry.customerAccountId):'通用',r.entry.exchangeRateCnyPerUnit,r.entry.toolPrice,r.entry.minimumQuantity,r.entry.expiresAt,r.issues.join('；')].map((v,i)=><td key={i}>{v??''}</td>)}</tr>)}</tbody></ExcelTable></div><Button disabled={busy||!selected.length} onClick={commit}>确认导入选中 {selected.length} 行</Button></>}
 </details>}
 <Dialog open={!!selectedRow} onOpenChange={open=>{if(!open)setViewing(null);}}>
  <DialogContent className="ieq-price-detail-dialog" onCloseAutoFocus={event=>{event.preventDefault();detailTrigger.current?.focus();}}>
   <DialogHeader>
    <DialogTitle>{selectedRow?.item.name||'价格 / 工艺详情'}</DialogTitle>
    <DialogDescription>查看此目录版本的完整资料。查看详情不会修改价格或历史报价。</DialogDescription>
   </DialogHeader>
   {selectedRow&&<>
    <dl className="ieq-price-detail-fields">{columns.map((label,i)=>{
     const value=selectedRow.values[i];
     return <div key={label}><dt>{label}</dt><dd>{value===null||value===undefined||value===''?'未填写':String(value)}</dd></div>;
    })}</dl>
    <div className="ieq-price-detail-actions">
     {canEdit&&selectedRow.item.sourceImportId&&<Button variant="outline" disabled={busy}
      onClick={()=>void run(()=>downloadBusinessTeamFile('/api/workspace/ie-quote-catalog-source?id='+encodeURIComponent(selectedRow.item.sourceImportId!), '供应商报价.xlsx'))}>下载报价原表</Button>}
     <Button variant="outline" onClick={()=>setViewing(null)}>关闭详情</Button>
    </div>
   </>}
  </DialogContent>
 </Dialog>
 </section>;
}
