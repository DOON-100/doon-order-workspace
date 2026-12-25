import assert from 'node:assert/strict';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const output=path.resolve('test-output','ie-price-library-ui-'+process.pid);await fs.mkdir(output,{recursive:true});
const H={slots:[],index:0,effects:[],calls:[],dirty:[],saved:0,errors:[],response:null};
globalThis.__iePriceLibraryUi=H;
const previousWindow=globalThis.window;globalThis.window={confirm:()=>false};
const modules={
 react:`const H=globalThis.__iePriceLibraryUi;export function useState(initial){const i=H.index++;if(!H.slots[i])H.slots[i]={value:typeof initial==='function'?initial():initial};return [H.slots[i].value,v=>{H.slots[i].value=typeof v==='function'?v(H.slots[i].value):v}]}export function useRef(initial){const i=H.index++;return H.slots[i]||(H.slots[i]={current:initial})}export function useEffect(fn,deps){const i=H.index++,old=H.slots[i];if(!old||!deps||deps.some((v,j)=>!Object.is(v,old.deps?.[j]))){H.slots[i]={deps,cleanup:old?.cleanup};H.effects.push(()=>{H.slots[i].cleanup?.();H.slots[i].cleanup=fn()})}}export const useMemo=fn=>fn();export const useCallback=fn=>fn;`,
 button:`export const Button='button';`,
 ui:`export const Input='input';export function Choice({label,options,value,disabled,onChange}){return <select aria-label={label} disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}export function Empty({title,detail}){return <div>{title} {detail}</div>}export function request(){throw Error('Unexpected request')}export function Field({wrapLabel,label,children}){return wrapLabel?<label><span>{label}</span>{children}</label>:<div><label>{label}</label>{children}</div>}`,
 textarea:`export const Textarea='textarea';`,
 dialog:`export function Dialog({open,children}){return open?<div role="dialog">{children}</div>:null}export function DialogContent({children}){return <section>{children}</section>}export const DialogHeader='header',DialogTitle='h2',DialogDescription='p';`,
 table:`export function ExcelTable({filterModel,...props}){return <table {...props}/>};export function useSortedExcelColumnFilters(rows,values){return {rows,values,clearFilters(){}}}`,
 evidence:`export function IeSupplierEvidencePanel(){return null}`,
 team:`export const getBusinessTeamScope=()=>'';export async function businessTeamFetch(url,options){const h=globalThis.__iePriceLibraryUi;h.calls.push({url,options});return {ok:true,json:async()=>h.response}}export async function downloadBusinessTeamFile(){throw Error('No network permitted in synthetic test')}`,
};
const outfile=path.join(output,'ui.mjs');
await build({entryPoints:['app/ie-price-library-panel.tsx'],outfile,bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':process.cwd()},jsx:'automatic',loader:{'.css':'empty'},plugins:[{name:'synthetic-ui',setup(b){for(const [re,name] of [[/^react$/,'react'],[/^\.\/ui$/,'ui'],[/components\/ui\/textarea$/,'textarea'],[/components\/ui\/button$/,'button'],[/components\/ui\/dialog$/,'dialog'],[/^\.\/excel-table$/,'table'],[/^\.\/business-team-client$/,'team'],[/^\.\/ie-supplier-evidence-panel$/,'evidence']])b.onResolve({filter:re},()=>({path:name,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:modules[a.path],loader:'jsx',resolveDir:process.cwd()}));}}]});
const {IePriceLibraryPanel}=await import(pathToFileURL(outfile).href);
const catalog=[{id:'synthetic-price',version:1,category:'process',name:'合成工序',supplier:'合成供应商',specification:'合成规格',unit:'副',basePrice:0,standardSeconds:30,priceSource:'合成来源',effectiveDate:'2026-11-09',active:true,currency:'CNY',taxBasis:'exclusive',taxRate:0,frameType:'合成架型',processType:'合成类别',color:'合成颜色',notes:'合成备注'}];
const callbacks={onDirtyChange:v=>H.dirty.push(v),onSaved:async()=>{H.saved++},onError:cause=>H.errors.push(cause)};
let tree,canEdit=false,active=true,customers=[];
function render(){H.index=0;tree=IePriceLibraryPanel({catalog,canEdit,active,customers,...callbacks});const html=renderToStaticMarkup(tree);H.effects.splice(0).forEach(fn=>fn());return html;}
function nodes(n=tree,out=[]){if(Array.isArray(n)){n.forEach(x=>nodes(x??null,out));return out;}if(n&&typeof n==='object'){out.push(n);if(typeof n.type==='function')nodes(n.type(n.props)??null,out);else nodes(n.props?.children??null,out);}return out;}
const text=n=>typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(text).join(''):n?.props?text(n.props.children):'';
const button=label=>nodes().find(n=>n.type==='button'&&text(n)===label);
const field=label=>nodes().find(n=>n.type==='label'&&text(n.props.children?.[0])===label);
function controlFor(label,type){
 const wrapper=field(label);
 assert(wrapper,'未找到字段标签 '+label);
 const control=nodes(wrapper).find(node=>node.type===type);
 assert(control,label+' 缺少 '+type);
 return control;
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
try{
 let html=render();assert(html.includes('合成供应商'));assert(html.includes('标准秒数'));assert(!button('＋ 新增价格 / 工艺'));assert(!button('修改'));assert(!html.includes('上传供应商报价表 / 标准人工单价表'));assert.equal(H.calls.length,0);
 button('查看详情').props.onClick({currentTarget:{focus(){}}});html=render();assert(html.includes('role="dialog"'));assert(html.includes('合成来源'));assert(html.includes('查看此目录版本的完整资料'));assert(!button('修改'));assert.equal(H.calls.length,0,'只读查看不发送写入请求');button('关闭详情').props.onClick();html=render();assert(!html.includes('role="dialog"'));
 canEdit=true;html=render();button('＋ 新增价格 / 工艺').props.onClick();html=render();assert(html.includes('新增价格 / 工艺'));assert.equal(H.dirty.at(-1),true);
 const basePrice=nodes().find(n=>n.type==='input'&&n.props['aria-label']==='目录基价');basePrice.props.onChange({target:{value:'0'}});html=render();assert.equal(nodes().find(n=>n.type==='input'&&n.props['aria-label']==='目录基价').props.value,'0');
 const notes='合成目录备注\n第二行核价说明';
 controlFor('备注','textarea').props.onChange({target:{value:notes}});
 render();
 button('关闭编辑').props.onClick();html=render();assert(html.includes('新增价格 / 工艺'),'拒绝放弃草稿时应保留编辑');
 assert.equal(controlFor('备注','textarea').props.value,notes);
 globalThis.window.confirm=()=>true;button('关闭编辑').props.onClick();html=render();assert(!html.includes('<h3>新增价格 / 工艺</h3>'));assert.equal(H.dirty.at(-1),false);
 const upload=controlFor('供应商原始 Excel 报价表','input');assert.equal(upload.props.accept,'.xlsx');const source=new File(['synthetic'],'synthetic.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 upload.props.ref.current={value:'synthetic.xlsx'};upload.props.onChange({target:{files:[source]}});html=render();assert.equal(H.dirty.at(-1),true);
 H.response={id:'synthetic-import',filename:'synthetic.xlsx',sha256:'synthetic-only',issues:[],sheets:['合成表'],rows:[{rowId:1,sheetName:'合成表',sourceRow:2,status:'new',issues:[],entry:catalog[0]},{rowId:2,sheetName:'合成表',sourceRow:3,status:'error',issues:['合成错误'],entry:catalog[0]}]};
 button('读取并预览').props.onClick();await tick();html=render();assert.equal(H.calls.length,1);assert(H.calls[0].url.endsWith('ie-quote-catalog-import-preview'));assert.equal(H.calls[0].options.body.get('file').name,'synthetic.xlsx');assert(button('确认导入选中 1 行'));assert.equal(nodes().find(n=>n.type==='input'&&n.props['aria-label']==='选择原表第3行').props.disabled,true);
 button('取消本次上传').props.onClick();html=render();assert(!button('确认导入选中 1 行'));assert.equal(upload.props.ref.current.value,'');assert.equal(H.dirty.at(-1),false);assert(!H.calls.some(c=>c.url.endsWith('ie-quote-catalog-import-commit')),'取消只清理本次草稿，不提交入库');assert.equal(H.saved,0);
 canEdit=false;render();html=render();assert(!button('修改'));assert(!button('读取并预览'));assert.equal(H.errors.length,0);
 console.log('PASS IE price library component/SSR: read-only controls, typed zero, discard refusal, upload preview selection, cancel without commit, permission removal. Browser/E2E not exercised.');
 customers=[{id:'syn-a',customer:'合成客户甲',customerCode:'SYN-A'},{id:'syn-b',customer:'合成客户乙',customerCode:'SYN-B'}];
 const candidate={...catalog[0],category:'material',name:'合成铰链',materialCode:'LH-073',supplierCode:'SYN-METAL',specification:'合成薄款',
  minimumQuantity:200,customerAccountId:customers[0].id,expiresAt:'2099-01-01',currency:'USD',exchangeRateCnyPerUnit:7.1,taxBasis:'inclusive',taxRate:0.13};
 catalog.push(...Array.from({length:21},(_,i)=>({...catalog[0],id:'synthetic-extra-'+i,name:'合成工序'+i})),
  {...candidate,id:'syn-history',name:'合成旧版价',effectiveDate:'2020-02-01'},
  {...candidate,id:'syn-held',hold:true},{...candidate,id:'syn-future',effectiveDate:'2098-01-01'},
  {...candidate,id:'syn-past',customerAccountId:customers[1].id,expiresAt:'2021-02-13',effectiveDate:'2021-02-12',name:'合成过期品'},
  {...candidate,id:'syn-disabled',customerAccountId:customers[1].id,active:false,name:'合成已停用品'});
 const control=label=>nodes().find(node=>['select','input'].includes(node.type)&&node.props['aria-label']===label);
 const enter=(label,value)=>{control(label).props.onChange({target:{value}});return render()};
 const body=()=>text(nodes().find(n=>n.type==='tbody'));
 render();assert(!body().includes('合成铰链'),'首屏不含末页材料');
 enter('搜索价格与工艺库','lh073 合成薄款');assert(body().includes('合成铰链'));assert(body().includes('合成过期品'));
 assert(body().includes('历史价')&&body().includes('已过期')&&body().includes('已停用')&&body().includes('未生效')&&body().includes('待核实'));
 enter('按客户筛选价格','customer:syn-a');assert(!body().includes('合成过期品'));
 enter('按状态筛选价格','待核实');assert(body().includes('专属价 · SYN-A · 合成客户甲'));
 assert(!body().includes('未生效'));assert(body().includes('SYN-METAL'));assert(body().includes('7.1'));
 button('合成铰链').props.onClick({currentTarget:{focus(){}}});html=render();
 assert(html.includes('role="dialog"'));assert(html.includes('起订量'));assert(html.includes('到期日期'));assert(!button('修改'));
 active=false;html=render();assert(!html.includes('role="dialog"'));active=true;render();
 assert.equal(H.calls.length,1,'筛选、翻页和只读查看均不写入');
 button('清空筛选').props.onClick();render();enter('价格库类别','material');enter('按状态筛选价格','待核实');
 canEdit=true;render();button('修改').props.onClick();render();
 assert.equal(control('适用客户').props.value,customers[0].id);
 assert.equal(control('适用客户').props.disabled,true);
 controlFor('到期日期（含当天）','input').props.onChange({target:{value:'2024-01-01'}});render();
 button('保存目录版本').props.onClick();await tick();html=render();assert(html.includes('到期日期不能早于生效日期'));assert.equal(H.calls.length,1);
 controlFor('到期日期（含当天）','input').props.onChange({target:{value:'2099-12-31'}});render();
 controlFor('起订量（按计价单位）','input').props.onChange({target:{value:'0'}});render();
 controlFor('核实标记','select').props.onChange({target:{value:'normal'}});render();
 H.response={catalog:{...candidate,id:'syn-held',hold:false,version:2,expiresAt:'2099-12-31',minimumQuantity:0}};
 button('保存目录版本').props.onClick();await tick();render();
 const saved=JSON.parse(H.calls.at(-1).options.body);assert(H.calls.at(-1).url.endsWith('ie-quote-catalog-save'));
 assert.deepEqual([saved.customerAccountId,saved.hold,saved.minimumQuantity,saved.materialCode,saved.supplierCode,saved.expiresAt,saved.taxRate,saved.exchangeRateCnyPerUnit],
  ['syn-a',false,0,'LH-073','SYN-METAL','2099-12-31',0.13,7.1]);
 button('关闭编辑').props.onClick();render();button('清空筛选').props.onClick();render();button('修改').props.onClick();render();
 assert(!field('物料编码'));assert(!control('适用客户'));assert(!field('起订量（按计价单位）'));
 control('目录基价').props.onChange({target:{value:'1.5'}});render();
 H.response={catalog:{...catalog[0],version:2,basePrice:1.5}};button('保存目录版本').props.onClick();await tick();render();
 const oldPayload=JSON.parse(H.calls.at(-1).options.body);
 assert.deepEqual(oldPayload,{...catalog[0],basePrice:1.5},'修改既有非材料目录不增加供应商价格新字段');
 button('关闭编辑').props.onClick();render();button('＋ 新增价格 / 工艺').props.onClick();render();
 enter('适用客户','syn-a');assert.equal(control('适用客户').props.disabled,false,'新增目录保存前允许调整专属客户');
 const editField=(label,value)=>{controlFor(label,'input').props.onChange({target:{value}});render();};
 editField('名称 / 工序','合成新材料');editField('物料编码','SYN-090');editField('供应商编码','SUP-9');editField('计价单位','副');
 editField('价格来源','合成样本');enter('目录基价','0');editField('起订量（按计价单位）','12');
 H.response={catalog:{...candidate,id:'new-id',name:'合成新材料',supplierCode:'SUP-9',materialCode:'SYN-090',minimumQuantity:12}};
 button('保存目录版本').props.onClick();await tick();render();
 const added=JSON.parse(H.calls.at(-1).options.body);
 assert.deepEqual([added.materialCode,added.supplierCode,added.customerAccountId,added.minimumQuantity,added.basePrice],
  ['SYN-090','SUP-9','syn-a',12,0]);
 customers=customers.slice(1);render();html=render();assert(!button('保存目录版本'),'失去专属客户权限时撤下原有编辑');
 assert(!html.includes('合成新材料'));assert(!body().includes('合成铰链'),'清单同步撤回失权客户的专属价格');
 console.log('PASS 速查按全目录检索后分页，筛选客户、状态和工艺，保留专价客户、零起订量与原税率，非材料旧接口不变。');
}finally{delete globalThis.__iePriceLibraryUi;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}

const comparisonFile=path.join(output,'comparison.mjs');
await build({entryPoints:['app/ie-catalog-comparison.tsx'],outfile:comparisonFile,bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':process.cwd()},jsx:'automatic',loader:{'.css':'empty'}});
const {IeCatalogComparison}=await import(pathToFileURL(comparisonFile).href);
const base={...catalog[0],category:'material',name:'合成材料',specification:'合成规格',unit:'件',basePrice:0};
const offers=[
 {...base,id:'same',supplier:'同口径供应商'},
 {...base,id:'wrong-spec',supplier:'异规格供应商',specification:'其他规格'},
 {...base,id:'wrong-unit',supplier:'异单位供应商',unit:'千件'},
 {...base,id:'wrong-name',supplier:'异物料供应商',name:'其他物料'},
 {...base,id:'inactive',supplier:'停用供应商',active:false},
 {...base,id:'waiting',supplier:'未生效供应商',effectiveDate:'2099-01-01'},
 {...base,id:'usd',supplier:'外币供应商',currency:'USD'},
 {...base,id:'inclusive',supplier:'含税供应商',taxBasis:'inclusive'},
 {...base,id:'missing-price',supplier:'待填价供应商',basePrice:null},
 {...base,id:'legacy',supplier:'旧目录供应商',currency:undefined,taxBasis:undefined},
];
const props={row:{name:'合成材料',specification:'合成规格',unit:'件',catalogId:'old-version',catalogVersion:2},category:'material',catalog:offers,onChange(){}};
const comparisonHtml=renderToStaticMarkup(React.createElement(IeCatalogComparison,props));
for(const supplier of ['同口径供应商','外币供应商','含税供应商','待填价供应商','旧目录供应商'])assert(comparisonHtml.includes(supplier));
for(const supplier of ['异规格供应商','异单位供应商','异物料供应商','停用供应商','未生效供应商'])assert(!comparisonHtml.includes(supplier));
for(const header of ['供应商','名称','规格','单位','基价','币种','税口径','加收税点','架型','工艺类别','颜色','生效日期','版本','价格来源','备注'])assert(comparisonHtml.includes('>'+header+'<'));
assert(comparisonHtml.includes('保留历史价格'));assert(comparisonHtml.includes('未税（旧目录）'));assert(comparisonHtml.includes('>0<'),'明确零报价必须显示为零');
const rows=comparisonHtml.match(/<tr[^>]*>.*?<\/tr>/g)||[];
for(const supplier of ['外币供应商','含税供应商','待填价供应商'])assert(rows.find(row=>row.includes(supplier))?.includes('disabled=""'),'不可直接采用：'+supplier);
for(const supplier of ['同口径供应商','旧目录供应商'])assert(!rows.find(row=>row.includes(supplier))?.includes('disabled=""'),'可选人民币未税报价：'+supplier);
const selectedHtml=renderToStaticMarkup(React.createElement(IeCatalogComparison,{...props,
 referenceCatalog:[...offers,{...base,id:'old-version',version:2,supplier:'速查选用供应商',materialCode:'SYN-CODE'}]}));
assert(selectedHtml.includes('速查选用供应商')&&!selectedHtml.includes('保留历史价格'));
const readonlyHtml=renderToStaticMarkup(React.createElement(IeCatalogComparison,{...props,disabled:true}));
const readonlyRows=readonlyHtml.match(/<tr[^>]*>.*?<\/tr>/g)||[];
assert(readonlyRows.filter(row=>row.includes('<td')).every(row=>row.includes('disabled=""')),'只读时所有选用按钮禁用');
console.log('PASS IE comparison SSR: material/spec/unit identity, inactive exclusion, all comparison fields, zero/legacy prices, foreign/inclusive/missing-price and read-only restrictions, historical reference. Browser/E2E not exercised.');
