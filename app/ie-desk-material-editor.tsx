'use client';
import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {deskCatalog,certainUnit,baseItem,checkedStandard,emptyStandard,standardLabel,type DeskCatalogResponse,type DeskCatalog,type DeskPart,type DeskStandard} from '@/lib/ie-desk-catalog';
import {productionSlots,bomKey,slotTitle,type BomRouting} from '@/lib/ie-production-bom';
import {defaultBomLineLoss,deskLinePrice,editableBom,routeFor,type DeskBom,type DeskMaterial} from '@/lib/ie-desk-materials';
import type {IncomingMaterial} from '@/lib/ie-desk-bom-io';
import {appliedRfqQuotes,rfqToolByMaterial} from '@/lib/ie-source-rfq';
import type {DeskEditorProps} from './ie-desk-types';
import {getBusinessTeamScope} from './business-team-client';
import {useSourceRead} from './ie-quote-source-shared';
import {Field,request} from './ui';
import {ServiceSearchSelect} from './service-search-select';
import {planned,supply} from '@/lib/ie-desk-inquiry-import';
import {addInquiryStandards,inquiryLineLock,keepLegacyPrice,setStandardPrice} from '@/lib/ie-desk-inquiry-edit';
import {DeskMaterialName} from './ie-desk-material-name';
import {InquiryPicker} from './ie-desk-inquiry-table';
import {deskNumber} from '@/lib/ie-desk-format';

export function useDeskCatalog(){
 const [failure,setFailure]=useState('');
 const read=useSourceRead<DeskCatalogResponse>('ie-desk-catalog',getBusinessTeamScope(),setFailure);
 return {...read,error:failure||read.error,retry:()=>{setFailure('');read.retry();}};
}
type Props=DeskEditorProps&{applyPrice:(fields:Parameters<DeskEditorProps['patch']>[0],edited:Set<string>)=>void;scope:'art'|'inquiry'|'mat';catalogState:ReturnType<typeof useDeskCatalog>};
const title={art:'从工程图建立 BOM',inquiry:'追加询价配件',mat:'调整报价 BOM'};
const blank:DeskCatalog={plans:[],parts:[],standards:[],edition:'',sha256:''};
const newId=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(36)).join('-');
const identity=(name:string,pos:string)=>JSON.stringify([bomKey(name),bomKey(pos)]);
function material(name:string,unit=''):DeskMaterial{
 return {id:'part-'+newId(),name,materialCode:'',specification:'',unit,unitStatus:unit?'confirmed':'unknown',
  candidateUnit:'',alternateUnit:'',usage:1,basePrice:null,coefficient:1,lossPercent:defaultBomLineLoss};
}
function amount(value:string){return value===''?null:Number(value);}
export function DeskMaterialEditor(props:Props){
 const {input,detail,scope}=props;
 const legacyMaterials=detail.legacyWorkbook?props.originalSource.materials:undefined;
 const manualPrices=useRef(new Set<string>());
 const team=getBusinessTeamScope();
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const {value,error:readError,setValue}=props.catalogState;
 const c=value?.catalog??blank;
 const applied=rfqToolByMaterial(input);
 const initial=editableBom(detail.source,input,detail.bomRouting);
 const [draft,setDraft]=useState<DeskBom|null>(null);
 const quotes=appliedRfqQuotes({...input,bom:draft??initial});
 const [picking,setPicking]=useState(false);
 const [product,setProduct]=useState(''),[planId,setPlan]=useState(initial.plan??'');
 const plan=c.plans.find(p=>p.id===planId);
 const choices=[...new Set(c.plans.map(p=>p.code+' · '+p.kind))];
 const [checked,setChecked]=useState(new Set<number>());
 const [incoming,setIncoming]=useState<IncomingMaterial[]|null>(null);
 const [replace,setReplace]=useState(false);
 const [manage,setManage]=useState<DeskCatalog|null>(null);
 const [rule,setRule]=useState(emptyStandard);
 const [part,setPart]=useState<DeskPart>({name:'',position:'',abbr:'',group:'基础',unit:'',hint:'',source:'IE 增补'});
 const file=useRef<HTMLInputElement>(null);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
 const show=!!draft||!!manage||!!incoming;
 const active=()=>mounted.current&&team===getBusinessTeamScope();
 const close=()=>{manualPrices.current.clear();setPicking(false);setDraft(null);setManage(null);setRule(emptyStandard());setIncoming(null);setError('');setReplace(false);};
 function select(id:string){
  setPlan(id);const plan=c.plans.find(p=>p.id===id);
  setChecked(new Set(plan?.parts.filter(i=>baseItem(c.parts[i]))));
 }
 function fromPlan(){
  if(!plan)return;
  const next=structuredClone(initial);
  next.plan=plan.id;
  const used=new Set<string>();
  for(const i of checked){
   const p=c.parts[i];
   const old=next.rows.find((m,j)=>!used.has(m.id)&&identity(m.name,next.routes[j].pos)===identity(p.name,p.position));
   if(old){used.add(old.id);continue;}
   const row=material(p.name,certainUnit(p.unit));row.usage=null;row.abbr=p.abbr==='—'?'':p.abbr;
   const {line,route}=planned(row,c,p.position);
   next.rows.push(line);next.routes.push(route);
  }
  setDraft(next);
 }
 function update(index:number,m:Partial<DeskMaterial>,r?:Partial<BomRouting>){
  setDraft(prev=>{
   if(!prev)return prev;
   const rows=prev.rows.slice(),routes=prev.routes.slice();
   rows[index]={...rows[index],...m};routes[index]={...routes[index],...r};
   const row=rows[index];
   if(m.name===undefined&&(m.unit!==undefined||m.materialCode!==undefined)&&
     (row.priceBasis==='standard'||row.basePrice===null&&row.bidA==null&&row.bidB==null))
    setStandardPrice(row,finding(row.name));
   return {...prev,rows,routes};
  });
 }
 function apply(){
  if(!draft)return;
  if(draft.rows.length>1000||draft.rows.some(m=>!m.name.trim())){setError('请补齐物料名称，每份报价最多 1000 行。');return;}
  const ids=new Set(draft.rows.map(m=>m.id)),changed=new Set<string>();
  const original=new Map(initial.rows.map(m=>[m.id,m]));
  for(const m of draft.rows){
   const old=original.get(m.id);
   if(old&&(m.name!==old.name||m.materialCode!==old.materialCode||old.unit!==m.unit||m.specification!==old.specification))changed.add(m.id);
  }
  const bound=new Set(input.rfq?.sheets.flatMap(s=>s.items.map(r=>r.id)));
  if([...bound].some(id=>!ids.has(id)||changed.has(id)||draft.routes.some(r=>r.id===id&&(r.slot==='semi'||r.supply!=='外购')))){
   setError('相关配件已有回价，改名、改单位、变更供应方式或移除前，请先撤回对应回价。');return;
  }
  const current=(row:{id:string})=>ids.has(row.id)&&!changed.has(row.id);
  props.applyPrice({bom:draft,units:input.units.filter(current),materialEdits:input.materialEdits.filter(edit=>{
   const row=draft.rows.find(r=>r.id===edit.id);
   return row&&(current(edit)||!edit.offer&&keepLegacyPrice(row,legacyMaterials))&&
    (row.usage===original.get(edit.id)?.usage||edit.usage===undefined);
  })},manualPrices.current);
  close();
 }
 async function upload(f:File){
  setError('');setBusy(true);
  try{
   const io=await import('@/lib/ie-desk-bom-io');
   const data=io.readBomFile(f.name,new Uint8Array(await f.arrayBuffer()),detail.source.model,detail.source.color,c);
   if(active())setIncoming(data);
  }catch(e){if(active())setError((e as Error).message);}
  finally{if(active())setBusy(false);}
 }
 function append(){
  if(!incoming)return;
  const next=structuredClone(initial);
  if(replace){next.rows=[];next.routes=[];}
  for(const r of incoming){
   const {line,route}=planned({...r.row,id:'part-'+newId()},c,r.position,r);
   next.rows.push(line);next.routes.push(route);
  }
  if(incoming.some(r=>r.row.bidA!=null||r.row.bidB!=null))next.mode='pair';
  setIncoming(null);setDraft(next);
 }
 async function publish(){
  if(!manage)return;
  setBusy(true);
  try{
   const updated=await request('ie-desk-catalog',{catalog:manage,version:value?.version});
   if(active()){setValue(updated);select('');setProduct('');close();}
  }catch(e){if(active())setError((e as Error).message);}
  finally{if(active())setBusy(false);}
 }
 async function exportAll(){
  const x=await import('xlsx');
  if(!active())return;
  const book=x.utils.book_new();
  x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([['商品编码','商品类型','结构','部位','物料','简称','单位','分组','提示'],
   ...c.plans.flatMap(p=>p.parts.map(i=>{const m=c.parts[i];return [p.code,p.kind,p.variant,m.position,m.name,m.abbr,m.unit,m.group,m.hint];}))]),'用料总表');
  x.utils.book_append_sheet(book,x.utils.json_to_sheet(c.standards),'标准件');
  x.writeFile(book,'商品编码与IE用料总表.xlsx');
 }
 const finding=(name:string)=>c.standards.find(m=>bomKey(m.name)===bomKey(name));
 return <>
  <section className="card sp stack">
   <div className="wrap"><h3>按商品编码带出用料</h3><small>{c.edition}</small></div>
   <div className="desk-cols two">
    <Field label="商品类别">
     <ServiceSearchSelect aria-label="商品类别" value={product} onChange={e=>{setProduct(e.target.value);select('');}}>
      <option value="">选择商品编码</option>{choices.map(k=><option key={k}>{k}</option>)}
     </ServiceSearchSelect>
    </Field>
    <Field label="结构与拼料方式">
     <ServiceSearchSelect aria-label="结构与拼料方式" value={planId} onChange={e=>select(e.target.value)}>
      <option value="">按结构选择用料方案</option>{c.plans.filter(p=>!product||product===p.code+' · '+p.kind)
       .map(p=><option key={p.id} value={p.id}>{p.title||p.variant}</option>)}
     </ServiceSearchSelect>
    </Field>
   </div>
   {plan&&<div className="stack"><small>{plan.hint}</small><div className="btnrow">
    {plan.parts.map(i=>{const p=c.parts[i];return <label key={i} title={p.hint}><input type="checkbox" checked={checked.has(i)} onChange={()=>{
     const next=new Set(checked);if(!next.delete(i))next.add(i);setChecked(next);
    }}/>{p.position} {p.name} · {p.group}</label>;})}
   </div><button className="soft" type="button" disabled={!checked.size} onClick={fromPlan}>按图增减并预览用料（{checked.size}）</button></div>}
   <div className="btnrow">
    <button type="button" className="small soft" onClick={()=>{setError('');setDraft(structuredClone(initial));}}>{title[scope]}</button>
    <input type="file" ref={file} hidden accept=".xlsx,.csv,.dxf" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value='';}}/>
    <button type="button" disabled={busy} onClick={()=>file.current?.click()}>{scope==='inquiry'?'导入 BOM':'导入 BOM / DXF'}</button>
    <button type="button" className="small" disabled={!c.plans.length} onClick={exportAll}>导出用料总表</button>
    {value?.manage&&<button type="button" className="small" onClick={()=>setManage(structuredClone(c))}>维护用料及标准件</button>}
   </div>
   {!c.plans.length&&value&&<small>尚未载入商品结构总表，可手工添加材料或导入 BOM。</small>}
   {!show&&(error||readError)&&<p role="alert">{error||readError}</p>}
  </section>
  <Dialog open={show} onOpenChange={v=>{if(!v&&!busy)close();}}>
   <DialogContent className="ie-desk desk-dialog desk-bom-edit">
    <DialogHeader><DialogTitle>{draft?'核对报价材料':manage?'维护用料及标准件':'导入预览'}</DialogTitle>
     <DialogDescription>{manage?'通用清单修改后只影响以后带出的资料。':'核对材料、部位及用量后应用。保存核价草稿才会写入。'}</DialogDescription></DialogHeader>
    {incoming&&<>
     <p>本次识别 {incoming.length} 行。请核对图纸标注，缺少单位、数量、价格的项目仍需确认。</p>
     <div className="scroll"><table><thead><tr>{['名称','编码','部位','规格','单位','用量','单价','备注'].map(x=><th key={x}>{x}</th>)}</tr></thead>
      <tbody>{incoming.map(({row:r,position})=><tr key={r.id}>{[r.name,r.materialCode,position,r.specification,r.unit,r.usage,r.basePrice,r.note].map((v,i)=><td key={i}>{v??'—'}</td>)}</tr>)}</tbody></table></div>
     <label><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>替换原报价清单（默认追加）</label>
     <button type="button" className="primary" onClick={append}>继续核对明细</button>
    </>}
    {manage&&<>
     <label>导入 V21 用料方案 JSON<input type="file" accept=".json" onChange={async e=>{
      const f=e.target.files?.[0];if(!f)return;
      try{
       if(f.size>4000000)throw Error();
       const parsed=deskCatalog.parse(JSON.parse(await f.text()));
       if(!parsed.standards.length)parsed.standards=manage.standards;
       setManage(parsed);setError('');
      }catch{setError('请使用 V21 商品结构总表。');}
     }}/></label>
     <p>{manage.plans.length} 个结构，{manage.parts.length} 项用料，{manage.standards.length} 项标准件</p>
     <div className="btnrow">
      <ServiceSearchSelect aria-label="标准件清单" value={rule.name} onChange={e=>setRule(manage.standards.find(r=>r.name===e.target.value)??emptyStandard())}>
       <option value="">新增标准件</option>{manage.standards.map(r=><option key={r.name} value={r.name}>{standardLabel(r)}</option>)}
      </ServiceSearchSelect>
      {(['name','abbr','unit','code','launch'] as const).map((key,i)=><input key={key} value={rule[key]??''} placeholder={['名称','简称','单位','物料编码','投产计划'][i]}
       onChange={e=>setRule({...rule,[key]:e.target.value})}/>)}
      <input type="number" aria-label="标准件固定价格" min="0" max="1000000000" step="any" placeholder="固定价格（未税）"
       value={rule.fixedPrice??''} onChange={e=>setRule({...rule,fixedPrice:amount(e.target.value)})}/>
      <select value={rule.slot} onChange={e=>setRule({...rule,slot:e.target.value as BomRouting['slot']})}>
       {productionSlots.map(s=><option key={s} value={s}>{slotTitle(s)}</option>)}
      </select>
      <button type="button" disabled={!rule.name.trim()} onClick={()=>{
       try{
        const item=checkedStandard(rule);
        setManage({...manage,standards:[...manage.standards.filter(r=>r.name!==item.name),item]});setError('');
       }catch(cause){setError((cause as Error).message);}
      }}>加入或更新标准件</button>
     </div>
     {plan&&<div className="btnrow">
      <b>{plan.title}</b>
      {(['position','name','abbr','unit'] as const).map((key,i)=><input key={key} placeholder={['部位','名称','简称','单位'][i]}
       value={part[key]} onChange={e=>setPart({...part,[key]:e.target.value})}/>)}
      <button type="button" disabled={!part.name||!part.unit||!part.abbr} onClick={()=>{
       setManage({...manage,parts:[...manage.parts,part],plans:manage.plans.map(p=>p.id===plan.id?{...p,parts:[...p.parts,manage.parts.length]}:p)});
       setPart({...part,name:''});
      }}>设为本结构基础用料</button>
     </div>}
     <button className="primary" type="button" disabled={busy} onClick={publish}>确认保存通用清单</button>
    </>}
    {draft&&<>
     <div className="btnrow">
      {(['ie','pair','library'] as const).map((v,i)=><button key={v} className={draft.mode===v?'soft':''} aria-pressed={draft.mode===v}
       type="button" onClick={()=>setDraft({...draft,mode:v})}>{['IE 核价明细','双供应商表','多供应商取价'][i]}</button>)}
      <button type="button" onClick={()=>{const line=material('');setDraft({...draft,rows:[...draft.rows,line],routes:[...draft.routes,routeFor(line)]});}}>增加一行</button>
      {!!c.standards.length&&<button type="button" onClick={()=>setPicking(true)}>从清单选配件</button>}
      {picking&&<InquiryPicker standards={c.standards} mode={scope==='inquiry'?'inquiry':'buy'} close={()=>setPicking(false)}
       choose={items=>{setDraft(addInquiryStandards(draft,items,scope==='inquiry'?'inquiry':'buy'));setPicking(false);}}/>}
     </div>
     {draft.mode==='pair'&&<div className="btnrow">{(['A','B'] as const).map(k=><label key={k}>供应商 {k}
      <input value={draft['supplier'+k as 'supplierA'|'supplierB']??''} placeholder="供应商名称" onChange={e=>setDraft({...draft,['supplier'+k]:e.target.value})}/>
      税率 % <input type="number" min="0" max="100" value={draft['tax'+k as 'taxA'|'taxB']??13} onChange={e=>setDraft({...draft,['tax'+k]:Number(e.target.value)})}/>
     </label>)}</div>}
     <div className="scroll">
      <table><thead><tr>{['物料名称','简称','物料编码','部位','规格','单位','用量','单价','系数','模具费',
       ...(draft.mode==='pair'?['供应商 A','供应商 B']:[]),...(draft.mode!=='ie'?['采用','未税价']:[]),
       '层级与去向','供应方式','投产计划','备注',''].map((h,i)=><th key={i}>{h}</th>)}</tr></thead>
       <tbody>{draft.rows.map((r,i)=>{
        const route=draft.routes[i],edit=input.materialEdits.find(e=>e.id===r.id);
        const price=deskLinePrice({...input,bom:draft},r,edit?.basePrice===undefined?r.basePrice:edit.basePrice,quotes.get(r.id),edit);
        const field=(key:'usage'|'coefficient'|'basePrice'|'bidA'|'bidB'|'tool')=>{
         const linkedRfq=key==='basePrice'&&draft.mode==='pair'&&input.rfq?.applied.some(a=>a.id===r.id&&a.pair&&a.price===edit?.basePrice);
         const previous=linkedRfq?undefined:(key==='usage'||key==='basePrice'||key==='coefficient')?edit?.[key]:undefined;
         const linked=previous!==undefined||key==='tool'&&applied.has(r.id)||!!linkedRfq&&r.pick!=='manual';
         return <td><input type="number" aria-label={r.name+key} min="0" step="any" readOnly={linked}
           title={linked?'已采用回价或调整，请在核价明细修改':''} value={(key==='tool'&&applied.has(r.id)?applied.get(r.id):linkedRfq&&r.pick!=='manual'?price.price:previous===undefined?r[key]:previous)??''}
           onChange={e=>{
            if(key==='basePrice'){
             manualPrices.current.add(r.id);
             update(i,{basePrice:amount(e.target.value),priceBasis:undefined});
            }else update(i,{[key]:amount(e.target.value)});
           }}/></td>;
        };
        const lock=inquiryLineLock(input,r.id);
        function choosePart(ref:DeskStandard){
          const original=initial.rows.find(m=>m.id===r.id)??r;
          const replacing=bomKey(original.name)!==bomKey(ref.name)||
           !!ref.code&&!!original.materialCode&&bomKey(ref.code)!==bomKey(original.materialCode);
          const fresh=replacing&&!keepLegacyPrice(r,legacyMaterials)?
           {id:'part-'+newId(),priceBasis:undefined,basePrice:null,bidA:null,bidB:null,tool:null,pick:undefined}:{};
          const {line,route:next}=planned({...r,...fresh,name:ref.name,materialCode:ref.code??'',unit:'',candidateUnit:'',alternateUnit:'',abbr:''},c,route.pos);
          update(i,line,next);
        }
        return <tr key={r.id}>
         <td>{lock?<input value={r.name} readOnly title={lock} aria-label={'物料名称，第 '+(i+1)+' 行'}/>:
          <DeskMaterialName label={'物料名称，第 '+(i+1)+' 行'} value={r.name} options={c.standards}
           onChange={name=>update(i,r.priceBasis&&name!==r.name?{name,priceBasis:undefined,basePrice:null}:{name})}
           onPick={choosePart} onFinish={()=>{
            const ref=finding(r.name);
            if(ref&&initial.rows.find(m=>m.id===r.id)?.name!==r.name)choosePart(ref);
           }}/>}</td>
         <td><input value={r.abbr??''} onChange={e=>update(i,{abbr:e.target.value})}/></td>
         <td><input value={r.materialCode??''} onChange={e=>update(i,{materialCode:e.target.value})}/></td>
         <td><input value={route.pos} onChange={e=>update(i,{},{pos:e.target.value})}/></td>
         <td><input value={r.specification} onChange={e=>update(i,{specification:e.target.value})}/></td>
         <td><input value={r.unit||input.units.find(u=>u.id===r.id)?.unit||''} onChange={e=>update(i,{unit:e.target.value,
          candidateUnit:'',alternateUnit:'',unitStatus:e.target.value?'confirmed':'unknown'},{unit:e.target.value})}/></td>
         {field('usage')}{field('basePrice')}{field('coefficient')}{field('tool')}
         {draft.mode==='pair'&&<>{field('bidA')}{field('bidB')}</>}
         {draft.mode!=='ie'&&<><td><select value={r.pick??'high'} onChange={e=>update(i,{pick:e.target.value as DeskMaterial['pick']})}>
          <option value="high">{draft.mode==='pair'?'自动取高':'价格库'}</option>
          {draft.mode==='pair'&&<><option value="low">自动取低</option><option value="a">A</option><option value="b">B</option></>}
          <option value="manual">手填</option><option value="skip">不计入</option></select></td>
          <td>{price.price==null?'—':deskNumber(price.price,4)}{quotes.has(r.id)&&!price.vendor&&<small>采用回价</small>}</td></>}
         <td><select value={route.slot} aria-label={r.name+'层级与领料去向'} onChange={e=>update(i,{},{slot:e.target.value as BomRouting['slot']})}>
          {productionSlots.map(s=><option key={s} value={s}>{slotTitle(s)}</option>)}</select></td>
         <td><select aria-label={r.name+'供应方式'} value={route.supply} onChange={e=>update(i,{},{supply:e.target.value as BomRouting['supply']})}>
          {supply.map(v=><option key={v}>{v}</option>)}</select></td>
         <td><input value={route.launch} onChange={e=>update(i,{},{launch:e.target.value})}/></td>
         <td><input value={r.note??''} onChange={e=>update(i,{note:e.target.value})}/></td>
         <td><button type="button" onClick={()=>setDraft({...draft,rows:draft.rows.filter((_,j)=>j!==i),routes:draft.routes.filter((_,j)=>j!==i)})}>删除行</button></td>
        </tr>;
       })}</tbody></table></div>
       <div className="btnrow"><button className="primary" type="button" onClick={apply}>应用至当前报价</button>
       <button type="button" onClick={close}>取消</button></div>
    </>}
    {error&&<p role="alert">{error}</p>}
   </DialogContent>
  </Dialog>
 </>;
}
