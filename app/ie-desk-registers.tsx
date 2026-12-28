'use client';
import {deskNumber as fmt} from '@/lib/ie-desk-format';

import {useEffect,useMemo,useRef,useState,type Ref} from 'react';
import {BookOpen,Download,FileText,FolderOpen,List,Plus} from 'lucide-react';
import {Dialog,DialogContent} from '@/components/ui/dialog';
import type {CustomerAccount} from '@/lib/domain';
import type {IeQuoteLibraryRow} from '@/lib/ie-quote-library';
import type {IeSourceDetail,IeSourceInput,IeSourceSummary} from '@/lib/ie-quote-source';
import {materialPriceChoices,rfqCatalogTools,rfqKey} from '@/lib/ie-source-rfq';
import {ieCostSum} from '@/lib/ie-quote-calculation';
import {convertedPrice,normalizeOfferCode} from '@/lib/ie-supplier-lookup';
import {getBusinessTeamScope} from './business-team-client';
import {ExcelTable,useSortedExcelColumnFilters} from './excel-table';
import {IePriceLibraryPanel,type DeskPriceActions} from './ie-price-library-panel';
import type {Catalog} from './ie-quote-panel';
import {ReadFailure,show,useSourcePage,useSourceRead} from './ie-quote-source-shared';
import {Pager} from './pager';
import {ServiceSearchSelect} from './service-search-select';
import {DeskSupplierDirectory,supplierChoices,useSupplierDirectory} from './ie-desk-rfq-suppliers';
import {deskSource,excludedFor} from '@/lib/ie-desk-materials';
import {useDeskChange} from './ie-desk-change';
import {dateTime,request} from './ui';
import {adoptSourceOffers,SupplierPricePicker,type LookupSelection} from './ie-supplier-price-picker';
import type {SupplierOfferChoice} from '@/lib/ie-supplier-price-api';
import './styles/ie-desk-registers.css';
import './styles/ie-desk-rfq.css';

type Customer=Pick<CustomerAccount,'id'|'customer'|'customerCode'>;
type Props={
 view:'list'|'clients'|'vendor';sources:IeSourceSummary[];library:IeQuoteLibraryRow[];
 select:(id:string)=>void;openTools:(page:'library'|'catalog'|'engineering',id?:string)=>void;revision:number;
 customers:Customer[];accounts?:CustomerAccount[];catalog:Catalog[];canEdit:boolean;
 currentId?:string;openBom?:()=>void;newQuote?:(customerAccountId?:string)=>void;openCustomers?:()=>void;
 archive?:{saving:boolean;setSaving:(saving:boolean)=>void;done:(sourceId:string)=>void};
 onSaved:()=>Promise<void>;onDirtyChange:(dirty:boolean)=>void;onError:(cause:unknown)=>void;
};
type Cell=string|number|null|undefined;
const norm=(value:string)=>value.normalize('NFKC').trim().toUpperCase();
const pct=(v:number|null|undefined)=>v==null?'—':fmt(v)+'%';
const distinct=(values:string[])=>Array.from(new Set(values.filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
const valuesOf=(row:{values:Cell[]})=>row.values;
const single=<T extends string|number>(values:(T|null|undefined)[])=>{
 const distinct=new Set(values.filter((v):v is T=>v!=null&&v!==''));
 return distinct.size===1?[...distinct][0]:null;
};

function ExportSheet({name,headers,rows,template=false}:{name:string;headers:string[];rows:Cell[][];template?:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 async function save(){
  const team=getBusinessTeamScope();
  setBusy(true);setError(false);
  try{
   const xlsx=await import('xlsx');
   if(getBusinessTeamScope()!==team)return;
   const sheet=xlsx.utils.aoa_to_sheet([headers,...rows]);
   sheet['!cols']=headers.map(text=>({wch:Math.max(16,text.length*2+4)}));
   const book=xlsx.utils.book_new();
   xlsx.utils.book_append_sheet(book,sheet,template?'供应商价格库':name);
   xlsx.writeFile(book,(template?'BOM 材料报价导入模板':name)+'.xlsx');
  }catch{setError(true);}
  finally{setBusy(false);}
 }
 return <>
  <button type="button" disabled={busy||(!template&&!rows.length)} onClick={save}>
   {!template&&<Download size={17}/>}{busy?'正在生成…':template?'导入模板':'导出'+name}
  </button>
  {error&&<span role="alert">未能生成工作簿，请重试。</span>}
 </>;
}

function registerQuotes(sources:IeSourceSummary[],items:IeQuoteLibraryRow[]){
 const current=new Map<string,IeQuoteLibraryRow>();
 const versions=new Map(sources.map(source=>[source.id,source.version]));
 for(const row of items){
  const id=row.kind==='source'?row.id:row.kind==='draft'?row.sourceId:undefined;
  if(!id||row.sourceVersion!==undefined&&row.sourceVersion!==versions.get(id))continue;
  const old=current.get(id);
  if(!old||row.kind==='draft'&&(old.kind==='source'||row.version>old.version))current.set(id,row);
 }
 return sources.map(source=>{
  const row=current.get(source.id),b=row?.breakdown;
  const material=b?.material!=null&&b.loss!=null?ieCostSum([b.material,b.loss]):null;
  const status=row?.kind==='draft'?'核价草稿':source.basisOnly?'待补全':'待核价';
  const unit=b?.unitPrice!=null?[b.currency,fmt(b.unitPrice)].join(' '):'';
  const values=[source.customerCode,source.rfq,source.model,[source.color,source.description].filter(Boolean).join('　'),material,b?.plating,b?.labor,b?.outsourcing,
   b?.fixed,b?.toolingShareCny,row?.cost,b?.marginPercent,b?.targetCny,unit,status];
  const search=norm([source.customerName,source.customerCode,source.model,source.color,source.description,source.rfq,source.drawingNo,row?.number].join(' '));
  return {source,row,values,search,status};
 });
}
type Quote=ReturnType<typeof registerQuotes>[number];
const plateHeaders=['客户','款号','色号','询价单号','电镀供应商','工艺','数量','首次或核定成本','一次合格率%','核算模型',
 '返电','打磨','滚桶','脱电','其他返工','整单其他费用','整单报废补件','返电付次','电镀总成本','电镀单位成本','单报毛利率%',
 '建议单报','单报审批价','参数来源','复核人','复核状态'];
function plateValues({source:s,row}:Quote){
 const b=row?.breakdown,p=b?.plate;
 return [s.customerCode,s.model,s.color,s.rfq,p?.vendor,p?.spec,row?row.quantity:s.quantity,p?.first,p?.yieldPercent,p?.model,
  ...(p?.rates??[null,null,null,null,null]),p?.extra,p?.scrap,p?.count,p?.total,b?.plating,p?.margin,p?.suggested,p?.price,
  p?.source,p?.reviewer,p?.status];
}
const costHeaders=['客户','询价单号','款号','配色','描述','数量','材料含损耗','电镀','人工','外发','固定','模具分摊','总成本CNY','目标毛利率%',
 '出厂价CNY','币种','汇率','建议单价','业务单价','实际毛利率%','单列模具费','报价总额','状态','待核事项','业务负责人','来源','版本'];
function costValues({source:s,row,values,status}:Quote){
 const b=row?.breakdown;
 return [s.customerCode,s.rfq,s.model,s.color,s.description,row?row.quantity:s.quantity,values[4],b?.plating,b?.labor,b?.outsourcing,
  b?.fixed,b?.toolingShareCny,row?.cost,b?.marginPercent,b?.targetCny,b?.currency,b?.fx,b?.targetPrice,b?.unitPrice,
  b?.grossMarginPercent,b?.tooling,b?.total,status,b?.issues,b?.sales,row?.number,row?.version];
}
const engineeringHeaders=['工程报价单号','日期','客户编码','客户名称','款号','配色','明细数','版本','状态','经办人'];
function engineeringRegister(library:IeQuoteLibraryRow[]){
 const current=new Map<string,IeQuoteLibraryRow[]>();
 for(const row of library){
  if(row.kind!=='engineering')continue;
  const group=current.get(row.id);
  if(!group||row.version>group[0].version)current.set(row.id,[row]);
  else if(row.version===group[0].version)group.push(row);
 }
 return [...current.values()].map(lines=>{
  const row=lines[0];
  const date=row.date.includes('T')?dateTime(row.date).split(' ')[0]:row.date;
  const models=distinct(lines.map(line=>line.model)).join('、');
  const colors=distinct(lines.map(line=>line.color)).join('、');
  const values=[row.number,date,row.customerCode,row.customerName,models,colors,lines.length,row.version,row.status,row.updatedBy];
  return {id:row.id,values,search:norm([...values,...lines.map(line=>line.drawingNo)].join(' '))};
 });
}

function EngineeringRegister({rows,openTools,searchRef}:Pick<Props,'openTools'>&{
 rows:ReturnType<typeof engineeringRegister>;searchRef:Ref<HTMLInputElement>;
}){
 const [query,setQuery]=useState('');
 const results=useMemo(()=>{
  const terms=norm(query).split(/\s+/).filter(Boolean);
  return rows.filter(row=>terms.every(term=>row.search.includes(term)));
 },[query,rows]);
 const model=useSortedExcelColumnFilters(results,valuesOf);
 const {visible,pager}=useSourcePage(model,query);
 return <section className="card">
  <div className="wrap desk-reg-head">
   <div className="row tools">
    <h2>工程报价原单</h2>
    <input ref={searchRef} type="search" aria-label="搜索工程报价原单" placeholder="单号、客户、款号、色号或图号"
     value={query} onChange={e=>setQuery(e.target.value)}/>
    <button type="button" className="flat small" onClick={()=>{setQuery('');model.clearFilters();}}>清空筛选</button>
   </div>
   <span className="muted" role="status">共 {model.rows.length} 份 · 每单显示最新版本</span>
  </div>
  <div className="desk-reg-scroll">
   <ExcelTable aria-label="工程报价原单" filterModel={model}>
    <thead><tr>{engineeringHeaders.map(label=><th key={label}>{label}</th>)}<th className="desk-quote-actions" data-excel-no-filter="">操作</th></tr></thead>
    <tbody>{visible.map(row=><tr key={row.id}>
     {row.values.map((value,i)=><td key={engineeringHeaders[i]} data-filter-value={value}
      className={i===0||i>=3&&i<=5?'desk-reg-desc':i===6?'num':''}>
      {i===0?<button type="button" className="link" onClick={()=>openTools('engineering',row.id)}>{value||'未编号'}</button>:
       i===7?'V'+value:show(value)}
     </td>)}
     <td className="desk-quote-actions">
      <button type="button" className="link small" onClick={()=>openTools('engineering',row.id)}>查看原单</button>
     </td>
    </tr>)}</tbody>
   </ExcelTable>
   {!visible.length&&<p className="desk-reg-empty">没有符合条件的工程报价原单</p>}
  </div>
  {pager}
 </section>;
}

const quoteLabels=['客户','询价单号','款号','配色','材料','电镀','人工','外发','固定','模具分摊','总成本','毛利率','出厂价 ¥','对客单价','状态'];
function Ledger({quotes,library,select,openTools,currentId,archive,customerId,back}:Pick<Props,'select'|'openTools'|'currentId'|'archive'>&{
 quotes:Quote[];library?:IeQuoteLibraryRow[];customerId?:string;back?:()=>void;
}){
 const originals=useMemo(()=>library?engineeringRegister(library):[],[library]);
 const searchRef=useRef<HTMLInputElement>(null);
 const [customer,setCustomer]=useState(customerId??''),[query,setQuery]=useState(''),[stage,setStage]=useState('');
 const {archiveColor,failure}=useDeskChange(archive?.setSaving??(()=>{}));
 const customers=useMemo(()=>new Map(quotes.map(({source:s})=>[s.customerAccountId,[s.customerCode,s.customerName].filter(Boolean).join(' · ')])),[quotes]);
 const results=useMemo(()=>quotes.filter(q=>(!customer||customer===q.source.customerAccountId)&&
  (!stage||q.status===stage)&&q.search.includes(norm(query))),[quotes,customer,query,stage]);
 const model=useSortedExcelColumnFilters(results,valuesOf);
 const {visible,pager}=useSourcePage(model,JSON.stringify([customer,query,stage]));
 const models=new Set(model.rows.map(q=>JSON.stringify([q.source.customerAccountId,q.source.model])));
 return <div className="stack desk-register">
  <div className="wrap">
   <h1>报价台账</h1>
   <div className="btnrow">
    {back&&<button onClick={back}>返回客户档案</button>}
    {!!originals.length&&<button type="button" onClick={()=>{
     searchRef.current?.focus({preventScroll:true});
     searchRef.current?.scrollIntoView({block:'center'});
    }}>工程报价原单（{originals.length}）</button>}
    <ExportSheet name="电镀核价表" headers={plateHeaders} rows={model.rows.map(plateValues)}/>
    <ExportSheet name="内部核价表" headers={costHeaders} rows={model.rows.map(costValues)}/>
    <button className="primary" onClick={()=>openTools('library')}><FileText size={17}/>报价库与历史版本</button>
   </div>
  </div>
  <section className="card">
   <div className="wrap desk-reg-head">
    <div className="row tools">
     <ServiceSearchSelect aria-label="按客户筛选台账" value={customer} onChange={e=>setCustomer(e.target.value)}>
      <option value="">全部客户</option>
      {[...customers].map(([id,label])=><option key={id} value={id}>{label}</option>)}
     </ServiceSearchSelect>
     <input type="search" aria-label="搜索报价台账" placeholder="搜索客户、询价单号或款号" value={query} onChange={e=>setQuery(e.target.value)}/>
     <select aria-label="按状态筛选台账" value={stage} onChange={e=>setStage(e.target.value)}>
      <option value="">全部状态</option>{['待核价','核价草稿','待补全'].map(s=><option key={s}>{s}</option>)}
     </select>
    </div>
    <span className="muted" role="status">{models.size} 款　{model.rows.length} 条报价</span>
   </div>
   {failure&&<p className="desk-error" role="alert">{failure}</p>}
   <div className="desk-reg-scroll">
    <ExcelTable aria-label="报价台账" filterModel={model}>
     <thead><tr>{quoteLabels.map((title,i)=><th key={title} className={i>=4&&i<=13?'num':''}>{title}</th>)}<th className="desk-quote-actions" data-excel-no-filter="">操作</th></tr></thead>
     <tbody>{visible.map(({source:s,values,status})=><tr key={s.id} className={currentId===s.id?'desk-reg-current':''}>
      {values.map((v,i)=><td key={quoteLabels[i]} data-filter-value={v??''} className={i>=4&&i<=13?'num':''}>
       {i===2?<button className="link" onClick={()=>select(s.id)}>{s.model||'查看详情'}</button>:i===3?<><b>{show(s.color)}</b>{s.description&&'　'+s.description}</>:
        i===14?<span className={'tag '+(status==='待补全'?'w':'g')}>{status}</span>:
         i===11?pct(typeof v==='number'?v:null):typeof v==='number'?
          i===12?<b className="green">{fmt(v)}</b>:i===10?<b>{fmt(v,s.basisOnly?3:2)}</b>:fmt(v):show(v)}
      </td>)}
      <td className="desk-quote-actions"><div className="row tight">
       <button type="button" className="link small" onClick={()=>select(s.id)}>打开</button>
       {archive&&<button type="button" className="link small desk-archive" disabled={archive.saving}
        onClick={async()=>{if(await archiveColor(s))archive.done(s.id);}}>删除</button>}
      </div></td>
     </tr>)}</tbody>
    </ExcelTable>
    {!visible.length&&<p className="desk-reg-empty">没有符合条件的记录</p>}
   </div>
   {pager}
   <div className="desk-reg-foot hint">成本及出厂价均为元 / 副。材料含损耗，对客单价沿用历史报价或核价草稿，不代表已批准。</div>
  </section>
  {!!originals.length&&<EngineeringRegister rows={originals} openTools={openTools} searchRef={searchRef}/>}
 </div>;
}

const clientHeaders=['客户编码','客户名称','业务负责人','报价币种','汇率','毛利率','款式 / 配色','有客价'];
function Clients({customers,accounts,quotes,select,openTools,currentId,archive,newQuote,openCustomers}:Props&{quotes:Quote[]}){
 const [search,setSearch]=useState(''),[scope,setScope]=useState(''),[owner,setOwner]=useState(''),[selected,setSelected]=useState('');
 const [page,setPage]=useState(0);
 const directory=useMemo(()=>{
  const byId=new Map(accounts?.filter(a=>a.active).map(a=>[a.id,a]));
  const byClient=new Map<string,Quote[]>();
  for(const q of quotes){
   const id=q.source.customerAccountId;
   if(!byClient.has(id))byClient.set(id,[]);
   byClient.get(id)!.push(q);
  }
  return customers.map(c=>{
   const account=byId.get(c.id),sales=account?.salesName,country=account?.directory?.country;
   const records=byClient.get(c.id)??[];
   const prices=records.map(r=>r.row?.breakdown);
   const models=new Set(records.map(q=>q.source.model));
   const values=[c.customerCode,c.customer,sales,single(prices.map(p=>p?.currency)),single(prices.map(p=>p?.fx)),
    single(prices.map(p=>p?.marginPercent)),models.size+' / '+records.length,prices.filter(p=>p?.unitPrice!=null).length];
   const search=norm([c.customerCode,c.customer,sales,country,account?.serviceName,account?.pmcName].join(' '));
   return {c,sales,country,values,search,hasRecords:records.length>0};
  }).sort((a,b)=>a.c.customerCode.localeCompare(b.c.customerCode,'en',{numeric:true}));
 },[accounts,customers,quotes]);
 const results=useMemo(()=>directory.filter(r=>r.search.includes(norm(search))&&(!owner||r.sales===owner)&&
   (!scope||(scope==='quote'?r.hasRecords:scope==='name'?!r.c.customer:!r.sales))),[directory,search,scope,owner]);
 const model=useSortedExcelColumnFilters(results,valuesOf);
 useEffect(()=>setPage(0),[search,scope,owner,model.filters,model.sort?.value]);
 const current=Math.min(page,Math.max(0,Math.ceil(model.rows.length/25)-1));
 const visible=model.rows.slice(current*25,current*25+25);
 if(selected&&directory.some(r=>r.c.id===selected))return <Ledger customerId={selected} back={()=>setSelected('')}
  quotes={quotes} select={select} openTools={openTools} currentId={currentId} archive={archive}/>;
 return <div className="stack desk-register">
  <div className="wrap">
   <div><h1>客户档案</h1><p className="hint sm">共 {directory.length} 家 · 有报价 {directory.filter(r=>r.hasRecords).length} 家 · 中台授权客户</p></div>
   <div className="row">
    {openCustomers&&<button className="soft" onClick={openCustomers}><BookOpen size={17}/>客户清单</button>}
    {newQuote&&<button className="primary" onClick={()=>newQuote()}><Plus size={17}/>新建报价</button>}
   </div>
  </div>
  <section className="card">
   <div className="row tools desk-client-head">
    <input type="search" aria-label="搜索客户" placeholder="搜索编号、客户、国家或联系人" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="档案范围" value={scope} onChange={e=>setScope(e.target.value)}>
     <option value="">全部档案 {directory.length}</option>
     <option value="quote">有报价 {directory.filter(r=>r.hasRecords).length}</option>
     <option value="name">名称待补 {directory.filter(r=>!r.c.customer).length}</option>
     <option value="sales">业务待补 {directory.filter(r=>!r.sales).length}</option>
    </select>
    <ServiceSearchSelect aria-label="业务筛选" value={owner} onChange={e=>setOwner(e.target.value)}>
     <option value="">全部业务</option>
     {distinct(directory.map(r=>r.sales??'')).map(v=><option key={v}>{v}</option>)}
    </ServiceSearchSelect>
    <button className="flat small" onClick={()=>{setSearch('');setScope('');setOwner('');model.clearFilters();}}>重置</button>
   </div>
   <div className="desk-reg-scroll">
    <ExcelTable aria-label="报价客户档案" filterModel={model}>
     <thead><tr>{clientHeaders.map((title,i)=><th key={title} className={i>3?'num':''}>{title}</th>)}<th data-excel-no-filter="">操作</th></tr></thead>
     <tbody>{visible.map(({c,country,values})=><tr key={c.id}>
      {values.map((v,i)=><td key={clientHeaders[i]} data-filter-value={v??''} className={i>3?'num':i===1?'desk-reg-desc':''}>
       {i===0?<b>{show(v)}</b>:i===1?<><button className="link" onClick={()=>setSelected(c.id)}>{v||'名称待补'}</button>
         {country&&<small>{country}</small>}</>:i===4?fmt(typeof v==='number'?v:null,4):i===5?pct(typeof v==='number'?v:null):show(v)}
      </td>)}
      <td><div className="row tight">
       <button className="small link" onClick={()=>setSelected(c.id)}>报价记录</button>
       {newQuote&&<button className="small soft" onClick={()=>newQuote(c.id)}><Plus size={15}/>新建报价</button>}
      </div></td>
     </tr>)}</tbody>
    </ExcelTable>
    {!visible.length&&<p className="desk-reg-empty">没有符合条件的档案</p>}
   </div>
   <Pager page={current} setPage={setPage} count={model.rows.length} size={25}/>
  </section>
  <p className="hint">币种、汇率和毛利率取自本客户已有的报价。缺少数据或存在多个取值时显示「—」。</p>
 </div>;
}

const templateHeaders=['供应商','供应商编号','物料编码','配件名称','规格','单位','单价','含税率%','汇率','币种','模具费','适用客户','起订量','生效日期','有效期至','备注'];
const offerLabels=['供应商','物料编码','品名 / 规格','适用客户','状态','原单价','税率','未税人民币','模具费','起订量','有效区间','备注'];
const net=(item:Catalog)=>{
 if(typeof item.basePrice!=='number')return null;
 return convertedPrice({basePrice:item.basePrice,currency:item.currency,exchangeRateCnyPerUnit:item.exchangeRateCnyPerUnit,
  taxBasis:item.taxBasis,taxRate:item.taxRate??undefined},1);
};
function offerRows(rows:DeskPriceActions['rows'],customers:Customer[]){
 const codes=new Map(customers.map(c=>[c.id,c.customerCode]));
 return rows.filter(({item})=>item.category==='material').map(({item,status,code,search})=>{
  const state=status==='启用'?'可用':status;
  const client=item.customerAccountId?codes.get(item.customerAccountId):'通用';
  const description=[item.name,item.specification].filter(Boolean).join(' · ');
  const base=item.basePrice==null?'':(item.currency||'CNY')+' '+item.basePrice+' / '+item.unit;
  const span=(item.effectiveDate||'未注明')+' 至 '+(item.expiresAt||'长期');
  const values=[item.supplier,item.materialCode,description,client,state,base,item.taxRate==null?null:pct(item.taxRate*100),
   net(item),item.toolPrice,item.minimumQuantity,span,item.notes];
  return {item,state,code,search,values};
 });
}
type Offer=ReturnType<typeof offerRows>[number];
function SupplierMatrix({id,offers,openBom,onSaved,canEdit}:{id:string;offers:Offer[]}&Pick<Props,'openBom'|'onSaved'|'canEdit'>){
 const [error,setError]=useState('');
 const [lookup,setLookup]=useState<LookupSelection|null>(null),[saving,setSaving]=useState(false);
 const [notice,setNotice]=useState('');
 const team=getBusinessTeamScope();
 const result=useSourceRead<IeSourceDetail>('ie-quote-sources?id='+encodeURIComponent(id),team,setError);
 const detail=result.value;
 const {materials,prices,excluded,priceLines}=useMemo(()=>{
  const materials=detail?deskSource(detail.source,detail.input).materials:[];
  const prices=detail?materialPriceChoices(materials,detail.input):[];
  const edits=new Map(detail?.input.materialEdits.map(r=>[r.id,r]));
  const excluded=new Set(detail&&excludedFor(detail.input,detail.inquiryExcluded));
  const units=new Map(detail?.input.units.map(r=>[r.id,r.unit]));
  const priceLines=materials.map(r=>{
   const edit=edits.get(r.id);
   return {code:edit?.offer?.code||r.materialCode||'',name:r.name,specification:r.specification,
    usage:edit?.usage===undefined?r.usage:edit.usage,unit:units.get(r.id)??(r.unitStatus==='confirmed'?r.unit:'')};
  });
  return {materials,prices,excluded,priceLines};
 },[detail]);
 const tooling=useMemo(()=>detail&&rfqCatalogTools(detail.input,offers.filter(o=>o.state==='可用').map(o=>o.item)),[detail,offers]);
 const targets=materials.flatMap((r,index)=>!excluded.has(r.id)&&priceLines[index].code&&priceLines[index].unit&&prices[index].fillable?[index]:[]);
 const variants=useMemo(()=>{
  const codes=new Set(priceLines.map(r=>normalizeOfferCode(r.code)));
  const map=new Map<string,Map<string,Offer[]>>();
  for(const row of offers){
   if(!row.code||!codes.has(row.code)||row.item.customerAccountId&&row.item.customerAccountId!==detail?.source.customerAccountId)continue;
   if(!map.has(row.code))map.set(row.code,new Map());
   const group=map.get(row.code)!;
   const supplier=row.item.supplier||row.item.supplierCode||'供应商待核实';
   if(!group.has(supplier))group.set(supplier,[]);
   group.get(supplier)!.push(row);
  }
  return map;
 },[detail,offers,priceLines]);
 const suppliers=distinct([...variants.values()].flatMap(byVendor=>[...byVendor.keys()]));
 const headers=['序号','物料编码','品名','规格','计价单位','当前单价',...suppliers];
 const lines=materials.map((r,index)=>{
  const {code,unit}=priceLines[index];
  const group=variants.get(normalizeOfferCode(code));
  return {id:r.id,index,values:[index+1,code,r.name,r.specification,unit,prices[index].price,...suppliers.map(supplier=>
    group?.get(supplier)?.map(row=>{
     const v=row.values[7];
     const price=row.state==='可用'&&typeof v==='number'?fmt(v,4)+' / '+row.item.unit:row.state;
     const tool=row.item.toolPrice!=null?'模具费 '+(row.item.currency||'CNY')+' '+row.item.toolPrice:'';
     return [price,row.item.specification,row.item.minimumQuantity?'起订 '+row.item.minimumQuantity:'',tool].filter(Boolean).join(' · ');
    }).join('；'))]};
 });
 const model=useSortedExcelColumnFilters(lines,valuesOf);
 const {visible,pager}=useSourcePage(model,id);
 function adopt(choices:SupplierOfferChoice[]){
  if(!detail||!canEdit||saving||getBusinessTeamScope()!==team||!lookup||!choices.length)return;
  const materialEdits=adoptSourceOffers(materials,detail.input.materialEdits,choices,lookup.targets?targets:undefined);
  if(JSON.stringify(materialEdits)===JSON.stringify(detail.input.materialEdits)){setNotice('已是当前报价。');return;}
  void save({materialEdits},'将所选 '+choices.length+' 条未税价写入当前款色并保存新草稿？原报价版本保留。');
 }
 async function save(patch:Partial<IeSourceInput>,prompt:string){
  if(!detail||!canEdit||saving||getBusinessTeamScope()!==team||!window.confirm(prompt))return;
  setSaving(true);setNotice('');
  try{
   const updated:IeSourceDetail=await request('ie-quote-source-save',{
    input:{...detail.input,...patch},draftVersion:detail.draft?.version??0,basisKey:detail.basisKey
   });
   if(getBusinessTeamScope()!==team)return;
   if(updated?.source?.id!==id||updated.source.customerAccountId!==detail.source.customerAccountId||
     updated.basisKey!==detail.basisKey||!updated.draft?.version||!updated.trial)
    throw Error('未收到完整草稿回执，请重新读取核对。');
   result.setValue(updated);setNotice('已保存新草稿并保留原报价版本。');await onSaved();
  }catch(cause){if(getBusinessTeamScope()===team)setError(cause instanceof Error?cause.message:'选价保存失败，请重新读取核对。');}
  finally{setSaving(false);}
 }
 if(error||result.error)return <ReadFailure message={error||result.error} retry={()=>{setError('');result.retry();}}/>;
 if(!detail)return <p role="status">正在读取当前款 BOM…</p>;
 return <section className="card">
  <div className="wrap desk-reg-head">
   <h2>{detail.source.model} · {detail.source.color}</h2>
   <div className="btnrow">
    {canEdit&&<button className="small primary" disabled={saving||!targets.length} onClick={()=>setLookup({targets})}>批量补齐空价（{targets.length}）</button>}
    <ExportSheet name="当前 BOM 横向比价" headers={headers} rows={model.rows.map(row=>row.values)}/>
    {openBom&&<button className="soft small" disabled={saving} onClick={openBom}>返回 BOM 材料</button>}
   </div>
  </div>
  {(saving||notice)&&<p role="status" className="hint">{saving?'正在保存选价…':notice}</p>}
  <div className="desk-reg-scroll">
   <ExcelTable aria-label="当前 BOM 横向比价" filterModel={model}>
    <thead><tr>{headers.map((title,i)=><th key={i}>{title}</th>)}{canEdit&&<th data-excel-no-filter="">操作</th>}</tr></thead>
    <tbody>{visible.map(r=><tr key={r.id}>
     {r.values.map((v,i)=><td key={i} className={i>=6?'desk-reg-desc':''}>{show(v)}</td>)}
     {canEdit&&<td>{!excluded.has(r.id)&&!prices[r.index].skip&&<button className="small link" disabled={saving||!priceLines[r.index].unit}
      onClick={()=>setLookup({index:r.index})}>{priceLines[r.index].unit?'选价':'待确认单位'}</button>}</td>}
    </tr>)}</tbody>
   </ExcelTable>
   {!visible.length&&<p className="desk-reg-empty">当前没有可比价的材料</p>}
  </div>
  {pager}
  <p className="hint desk-reg-foot">按完整物料编码列出本客户和通用报价。表中为人民币未税价 / 供应商原单位，选价时再核对规格、计价单位和起订量。批量仅补已确认单位的空价。</p>
  {tooling&&!!(tooling.pending||tooling.items.length)&&<div className="sp stack">
   <div className="wrap">
    <h3>选用供应商模具费 · 未税人民币</h3>
    {canEdit&&<button className="small" disabled={saving||!!tooling.pending||tooling.total===null}
     onClick={()=>void save({toolMode:detail.input.toolMode??detail.source.tooling?.mode??'off',toolingCny:tooling.total},
      '按已选供应商报价去重，合计 ¥ '+fmt(tooling.total)+'。替换此配色本轮模具总额并保存新草稿？请先核对共用模具及返还条件。')}>按选用供应商更新模具费</button>}
   </div>
   {tooling.items.map((row,i)=><div key={i} className="wrap"><span>{row.name}</span><b>¥ {fmt(row.amount)}</b></div>)}
   {tooling.pending?<p className="orange">{tooling.pending} 条采用的报价已变更或待核实，请重新选价后再更新。</p>:
    <p className="hint">同一报价只计一次，合计 ¥ {fmt(tooling.total)}。采用后仍按本轮模具费处理方式核算。</p>}
  </div>}
  {lookup&&<SupplierPricePicker source customerAccountId={detail.source.customerAccountId} quantity={detail.input.quantity}
   lines={priceLines} selection={lookup} onChoose={adopt} onClose={()=>setLookup(null)}/>}
 </section>;
}

function Offers({actions,customers,canEdit,currentId,sources,openTools,openBom,revision,onSaved}:Props&{actions:DeskPriceActions}){
 const [view,setView]=useState<'prices'|'matrix'>('prices'),[directory,setDirectory]=useState(false);
 const [query,setQuery]=useState(''),[supplier,setSupplier]=useState(''),[scope,setScope]=useState(''),[state,setState]=useState('');
 const {rows,open,openImport,showDetails,busy}=actions;
 const offers=useMemo(()=>offerRows(rows,customers),[rows,customers]);
 const supplierDirectory=useSupplierDirectory();
 const directoryRows=useMemo(()=>supplierChoices(offers.map(row=>row.item),[],supplierDirectory.value??undefined),[offers,supplierDirectory.value]);
 const vendors=useMemo(()=>{
  const names=new Map<string,string>();
  for(const {item} of offers)if(item.supplier)names.set(rfqKey(item.supplier),item.supplier.trim());
  return distinct([...names.values()]);
 },[offers]);
 const source=sources.find(s=>s.id===currentId);
 const filtered=useMemo(()=>{
  const terms=norm(query).split(/\s+/).filter(Boolean);
  const name=rfqKey(supplier);
  return offers.filter(r=>(!name||rfqKey(r.item.supplier||'')===name)&&(!state||r.state===state)&&
   (!scope||!r.item.customerAccountId||scope===r.item.customerAccountId)&&
   terms.every(term=>r.search.includes(term)||r.code.includes(normalizeOfferCode(term))));
 },[offers,supplier,state,scope,query]);
 const model=useSortedExcelColumnFilters(filtered,valuesOf);
 const {visible,pager}=useSourcePage(model,JSON.stringify([query,supplier,state,scope]));
 const matrix=view==='matrix'&&source;
 return <div className="stack desk-register">
  <div className="wrap">
   <div>
    <h1>配件报价库</h1>
    <p className="muted sm">{vendors.length} 家供应商　·　{offers.length} 条报价记录　·　价格更新保留旧版本</p>
   </div>
   <div className="btnrow">
    <button className="soft" onClick={()=>setDirectory(true)}><BookOpen size={17}/>供应商清单 · {directoryRows.length}</button>
    {canEdit&&<>
     <ExportSheet template name="导入模板" headers={templateHeaders} rows={[]}/>
     <button disabled={busy} onClick={openImport}><FolderOpen size={17}/>Excel / CSV 导入</button>
     <button className="primary" disabled={busy} onClick={()=>open()}><Plus size={17}/>新增供应商报价</button>
    </>}
   </div>
  </div>
  <div className="wrap">
   <div className="chips">
    <button className={!matrix?'on':''} onClick={()=>setView('prices')}>供应商价格</button>
    {source&&<button className={matrix?'on':''} onClick={()=>setView('matrix')}>当前 BOM 横向比价</button>}
    <button onClick={()=>openTools('catalog')}>价格与工艺目录</button>
   </div>
   <div className="btnrow">
    {!matrix&&<ExportSheet name="报价明细" headers={[...templateHeaders,'税价口径','核实标记','版本','价格来源','状态','未税人民币']}
     rows={model.rows.map(({item,state,values})=>[item.supplier,item.supplierCode,item.materialCode,item.name,item.specification,
      item.unit,item.basePrice,item.taxRate==null?item.taxBasis==='inclusive'?null:0:Number((item.taxRate*100).toFixed(8)),
      item.exchangeRateCnyPerUnit,item.currency||'CNY',item.toolPrice,item.customerAccountId?values[3]||'待核对':null,
      item.minimumQuantity,item.effectiveDate,item.expiresAt,item.notes,item.taxBasis==='inclusive'?'含税':'未税',
      item.hold?'待核实':'正常',item.version,item.priceSource,state,values[7]])}/>}
    {source&&openBom&&<button className="small soft" onClick={openBom}><List size={17}/>当前款 BOM · {source.model}</button>}
   </div>
  </div>
  {matrix?<SupplierMatrix key={matrix.id+':'+revision} id={matrix.id} offers={offers} openBom={openBom} canEdit={canEdit} onSaved={onSaved}/>:<>
   <section className="card">
    <div className="wrap desk-reg-head">
     <div className="row tools">
      <input className="desk-offer-search" type="search" aria-label="搜索供应商报价" placeholder="搜索供应商、编码、品名或规格" value={query} onChange={e=>setQuery(e.target.value)}/>
      <ServiceSearchSelect aria-label="按供应商筛选" value={supplier} onChange={e=>setSupplier(e.target.value)}>
       <option value="">全部供应商</option>
       {supplier&&!vendors.includes(supplier)&&<option value={supplier}>{supplier}</option>}
       {vendors.map(name=><option key={name} value={name}>{name}</option>)}
      </ServiceSearchSelect>
      <ServiceSearchSelect aria-label="适用范围" value={scope} onChange={e=>setScope(e.target.value)}>
       <option value="">全部适用范围</option>
       <option value="*">仅通用价格</option>
       {customers.map(c=><option key={c.id} value={c.id}>{[c.customerCode,c.customer].filter(Boolean).join(' · ')} 可用范围</option>)}
      </ServiceSearchSelect>
      <select aria-label="按供应商价格状态筛选" value={state} onChange={e=>setState(e.target.value)}>
       <option value="">全部状态</option>
       {['可用','待核实','已过期','未生效','历史价','已停用'].map(label=><option key={label}>{label}</option>)}
      </select>
     </div>
     <span role="status" className="hint">共 {model.rows.length} 条</span>
    </div>
    <div className="desk-reg-scroll">
     <ExcelTable aria-label="配件报价库" filterModel={model}>
      <thead><tr>{offerLabels.map((title,i)=><th key={title} className={i>=5&&i<=9?'num':''}>{title}</th>)}<th data-excel-no-filter="">管理</th></tr></thead>
      <tbody>{visible.map(({item,values,state})=><tr key={item.id}>
       {values.map((v,i)=><td key={offerLabels[i]} data-filter-value={v??''} className={i===2||i===11?'desk-reg-desc':i>=5&&i<=9?'num':''}>
        {i===1?<button className="link" onClick={event=>showDetails(item,event)}><b>{v||'查看详情'}</b></button>:
         i===2?<button className="link" onClick={event=>showDetails(item,event)}>{show(v)}</button>:
         i===4?<span className={'tag '+(state==='可用'?'':state==='待核实'?'w':'g')}>{state}</span>:
         i===7&&typeof v==='number'?fmt(v,4):show(v)}
       </td>)}
       <td>
        {canEdit&&<button className="link small" disabled={busy} onClick={()=>open(item)}>修订</button>}
        <button className="flat small" onClick={event=>showDetails(item,event)}>详情</button>
       </td>
      </tr>)}</tbody>
     </ExcelTable>
     {!visible.length&&<p className="desk-reg-empty">没有对应的配件记录</p>}
    </div>
    {pager}
   </section>
   <p className="desk-reg-info">适用客户留空表示通用。相同供应商、编码、规格、单位、客户范围和起订量的报价，取生效日最近的版本。更新报价不改变已经取价的 BOM。模具费另计。</p>
  </>}
  <Dialog open={directory} onOpenChange={setDirectory}>
   <DialogContent className="ie-desk desk-dialog desk-rfq desk-page desk-rfq-wide">
    <DeskSupplierDirectory directory={supplierDirectory} options={directoryRows} label="查看报价" pick={({vendor})=>{
     setSupplier(vendors.find(name=>rfqKey(name)===rfqKey(vendor))??vendor);
     setQuery('');setScope('');setState('');model.clearFilters();setView('prices');setDirectory(false);
    }}/>
   </DialogContent>
  </Dialog>
 </div>;
}

export default function IeDeskRegisters(props:Props){
 const {view,sources,library,select,openTools,customers,catalog,canEdit,onDirtyChange,onSaved,onError}=props;
 const quotes=useMemo(()=>registerQuotes(sources,library),[sources,library]);
 if(view==='list')return <Ledger quotes={quotes} library={library} select={select} openTools={openTools} currentId={props.currentId} archive={props.archive}/>;
 if(view==='clients')return <Clients {...props} quotes={quotes}/>;
 return <IePriceLibraryPanel catalog={catalog} customers={customers} canEdit={canEdit} onDirtyChange={onDirtyChange}
  onSaved={onSaved} onError={onError} renderDesk={actions=><Offers {...props} actions={actions}/>}/>;
}
