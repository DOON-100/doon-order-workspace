import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const samples=Number(process.env.DOON_PERF_SAMPLES??20);
assert(Number.isInteger(samples)&&samples>=1&&samples<=100);
const output=path.resolve('test-output');
await fs.mkdir(output,{recursive:true});
const dir=await fs.mkdtemp(path.join(output,'perf-excel-mes-'));
const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const variants=['current'];
if(process.env.DOON_PERF_BASELINE)variants.unshift('before');
const results={},times=new Map();
const record=(name,ms)=>{const list=times.get(name)??[];list.push(ms);times.set(name,list);};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const range=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const accounts=range(120,i=>({id:'account'+i,kind:'customer_account',customer:'Synthetic '+i,customerCode:'C'+i,active:i!==6,salesMemberIds:i===3?['reader']:[]}));
accounts.push({...accounts[2],id:'duplicate',customerCode:' c2 '},{...accounts[4],id:'inactive',active:false});
const orders=range(840,i=>({id:'order'+i,kind:'order',customer:'Synthetic '+i%120,ownerUsername:i%2?'other':'reader',orderNo:'SO'+i,quantity:10}));
const workorders=range(3000,i=>({customerNo:'c'+i%120,workorderNo:'WO'+i,orderNumber:'SO'+i%840}));
const reader={id:'reader',active:true,role:'sales',username:'reader',customers:[],personnelType:'internal'};
const state={revision:1,records:[reader,...accounts,...orders,{kind:'mes_dashboard_snapshot',id:'mes_dashboard_snapshot_current',binding:'',workorders}]};
const settings={DOON_MES_MEMBER_SCOPES:JSON.stringify({reader:range(110,i=>' C'+i+' ')})};
const original=digest(state);
async function checkRowMarks(page){
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const row=page.locator('#visible tr').first();
 const cell=row.locator('td').first();
 const mark=async title=>{
  await cell.click({button:'right'});
  await page.getByRole('menu').getByTitle(title,{exact:true}).click();
 };
 await click('筛选状态');
 await click('隐藏');
 await mark('浅红 · 紧急');
 assert.equal(await row.getAttribute('data-excel-mark'),'red');
 await mark('无底色');
 assert.equal(await row.getAttribute('data-excel-mark'),null);
 assert(await row.locator('td').nth(1).isHidden());
 await click('底色规则');
 await page.getByLabel('规则字段').selectOption({label:'单号'});
 await page.getByLabel('规则条件').selectOption('equals');
 await page.getByPlaceholder(/输入关键词或数值/).fill('SYN-0');
 await click('添加');
 await page.keyboard.press('Escape');
 assert.equal(await row.getAttribute('data-excel-cond'),'yellow');
 await mark('浅蓝 · 沟通中');
 await mark('无底色');
 assert.equal(await row.getAttribute('data-excel-mark'),null);
 assert.equal(await row.getAttribute('data-excel-cond'),'yellow');
 await click('底色规则 (1)');
 await click('清空规则');
 await page.keyboard.press('Escape');
 assert.equal(await row.getAttribute('data-excel-cond'),null);
 assert(await row.locator('td').nth(1).isHidden());
 await click('重置视图');
 await click('筛选单号');
 await click('冻结至此列');
 await mark('浅绿 · 已核对');
 await click('筛选单号');
 await click('取消冻结');
 assert.equal(await cell.getAttribute('data-excel-sticky'),null);
 assert.equal(await row.getAttribute('data-excel-mark'),'green');
 await mark('无底色');
 assert.equal(await row.getAttribute('data-excel-mark'),null);
 console.log('PASS 行标色与隐藏、冻结可独立取消，清除手工标色保留生效的条件底色');
}
const browser=await chromium.launch({headless:true,executablePath:process.env.DOON_CHROMIUM_PATH||undefined});
try{
 for(const variant of variants){
  const plugins=[{name:'synthetic',setup(b){
   if(variant==='before')b.onLoad({filter:/[\\/](excel-table\.tsx|mes-dashboard-api\.ts)$/},async({path:file})=>{
    const source=await fs.realpath(path.join(process.env.DOON_PERF_BASELINE,path.relative(process.cwd(),file)));
    assert(source.startsWith(await fs.realpath(output)+path.sep));
    return {contents:await fs.readFile(source,'utf8'),loader:file.endsWith('tsx')?'tsx':'ts',resolveDir:path.dirname(file)};
   });
   b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'mock'}));
   b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export function getChatGPTUser(){throw Error()} export const env='+JSON.stringify(settings)}));
  }}];
  const options={bundle:true,alias:{'@':process.cwd()},plugins};
  const outfile=path.join(dir,variant+'.mjs');
  await build({...options,stdin:{contents:"export {mesDashboardGet} from './lib/mes-dashboard-api';export {indexReadState} from './lib/domain';",resolveDir:process.cwd()},outfile,platform:'node',format:'esm',packages:'external'});
  const {mesDashboardGet,indexReadState}=await import(pathToFileURL(outfile).href);
  indexReadState(state);
  const request=new Request('https://synthetic.invalid/api/workspace/mes-dashboard-data');
  const read=async()=>{const start=performance.now();const response=await mesDashboardGet('mes-dashboard-data',request,state,reader);const ms=performance.now()-start;return {ms,payload:await response.json()};};
  const {payload}=await read();
  assert.deepEqual(payload.workorders,workorders);
  assert.equal(payload.canRefresh,false);
  assert.ok(payload.pmc.orders.length>0);
  assert.ok(payload.pmc.orders.every(row=>orders.some(o=>o.orderNo===row.orderNo&&o.ownerUsername===reader.username)));
  const responseHash=digest(payload);
  const bundle=await build({...options,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},minify:true,write:false,outdir:dir,stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
   import {createRoot} from 'react-dom/client';
   import {ExcelTable,useExcelColumnFilters} from './app/excel-table';
   const headers=['单号','状态','客户','物料','规格','颜色','数量','工序','部门','车间','计划','进度'];
   const rows=Array.from({length:1500},(_,i)=>headers.map((_,j)=>j===0?'SYN-'+i:j===1?i%2:j===2?i%120:j===3?i%500:i%31));
   const root=createRoot(document.querySelector('main'));
   let count=0;
   const extract=row=>{count++;return row;};
   function Sheet({sample}){
    const model=useExcelColumnFilters(rows,extract);
    return <ExcelTable data-sample={sample} filterModel={sample<0?undefined:model}><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody id="visible">{model.rows.slice(0,50).map(row=><tr key={row[0]}>{row.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></ExcelTable>;
   }
   window.mount=async key=>{
    count=0;
    const start=performance.now();
    root.render(<Sheet key={key} sample={key}/>);
    while(document.querySelector('table')?.dataset.sample!==String(key)||document.querySelectorAll('.excel-filter-trigger').length!==headers.length){
     if(performance.now()-start>15000)throw Error('Excel filter controls did not mount');
     await new Promise(requestAnimationFrame);
    }
    await new Promise(requestAnimationFrame);
    return {ms:performance.now()-start,count};
   };`}});
  const page=await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}));
  await page.goto('https://synthetic.invalid/');
  await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.css')).text});
  await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
  const mount=i=>page.evaluate(key=>window.mount(key),i);
  await mount(0);
  const run=async i=>{
   const {ms,payload}=await read();
   assert.equal(digest(payload),responseHash);
   record(variant+' mes',ms);
   const sheet=await mount(i);
   if(variant==='current')assert.equal(sheet.count,0);
   record(variant+' excel',sheet.ms);
  };
  results[variant]={run,page,responseHash};
 }
 for(let i=1;i<=samples;i++)for(const name of i%2?variants:[...variants].reverse())await results[name].run(i);
 if(results.before)assert.equal(results.before.responseHash,results.current.responseHash);
 assert.equal(digest(state),original);
 for(const {page} of Object.values(results)){
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await click('筛选单号');
  await page.getByRole('searchbox').fill('SYN-1499');
  await click('仅选搜索结果');
  await click('确定');
  await page.locator('#visible tr:only-child').waitFor();
  assert.equal(await page.locator('#visible td').first().innerText(),'SYN-1499');
  await click('筛选状态');
  await click('反选');
  await click('确定');
  await page.locator('#visible tr').waitFor({state:'detached'});
  await click('清除全部筛选');
  assert.equal(await page.locator('#visible tr').count(),50);
  await page.evaluate(()=>window.mount(-1));
  await click('筛选状态');
  await page.getByRole('checkbox',{name:'0',exact:true}).uncheck();
  await click('确定');
  assert.equal(await page.locator('#visible tr:visible').count(),25);
  await click('清除全部筛选');
  assert.equal(await page.locator('#visible tr:visible').count(),50);
 }
 await checkRowMarks(results.current.page);
 const summary={};
 for(const [name,values] of times){
  values.sort((a,b)=>a-b);
  summary[name]={samples,medianMs:values[Math.ceil(samples/2)-1],p95Ms:values[Math.ceil(samples*.95)-1]};
  console.log(name,JSON.stringify(summary[name]));
 }
 const report=path.join(dir,'measurements.json');
 await fs.writeFile(report,JSON.stringify({summary,ms:Object.fromEntries(times),responseHash:results.current.responseHash},null,2));
 console.log(path.relative(process.cwd(),report));
}finally{await browser.close();}
