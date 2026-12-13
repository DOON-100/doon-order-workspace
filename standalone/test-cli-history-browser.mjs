import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import {build} from 'esbuild';

const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const globals='app/globals.css';
const theme=await postcss([tailwind()]).process(await readFile(globals,'utf8'),{from:globals});
const ui=await build({
 bundle:true,write:false,outdir:'test-output/cli-history-fixture',jsx:'automatic',minify:true,alias:{'@':process.cwd()},
 define:{'process.env.NODE_ENV':'"production"'},
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {AuthHistoryPanel} from './standalone/auth-history-panel';
  import {BusinessTeamProvider} from './app/business-team-context';
  function Fixture(){
   const [teamId,changeTeam]=useState('one'),[version,update]=useState(1);
   return <BusinessTeamProvider value={{teamId,changeTeam}}>
    <button onClick={()=>changeTeam('two')}>切换团队</button>
    <button onClick={()=>update(v=>v+1)}>切换版本</button>
    <AuthHistoryPanel key={version} accounts={[{username:'alice'},{username:'bob'}]}/>
   </BusinessTeamProvider>;
  }
  createRoot(document.querySelector('main')).render(<Fixture/>);`},
});
const trace='12345678-abcd-4def-8abc-123456789abc';
const first={id:'12345678-abcd-4def-8abc-123456789aaa',invocationId:trace,createdAt:'2026-12-01T02:03:04.000Z',username:'alice',accountId:'account-a',
 actor:'合成甲',actorId:'member-a',command:'sales orders list',method:'GET',path:'/api/workspace/orders?ignored=UNEXPECTED_VALUE',operation:'view',
 result:'success',status:200,durationMs:43,version:'1.2.3',source:'cli',phase:''};
const second={...first,id:'12345678-abcd-4def-8abc-123456789bbb',command:'sales orders update',method:'POST',operation:'change',phase:'apply',result:'failure',status:409};
const browser=await chromium.launch({headless:true,executablePath:process.env.DOON_CHROMIUM_PATH||undefined});
try{
 const page=await browser.newPage({viewport:{width:1250,height:920}});
 page.setDefaultTimeout(7000);
 const errors=[],requests=[],login=[];
 let failure=0,hold=false,release;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),query=Object.fromEntries(url.searchParams);
  if(url.origin!=='https://synthetic.invalid'||req.method()!=='GET')return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><main class="handoff-shell space-y-5"></main>'});
  if(url.pathname==='/api/auth/history'){
   login.push(query);
   return route.fulfill({json:{events:[{id:'login-'+login.length,createdAt:first.createdAt,username:'login-synthetic',action:'登录',source:'browser'}],nextBefore:query.before?null:'older'}});
  }
  if(url.pathname!=='/api/auth/cli-history')return route.abort();
  requests.push(query);
  if(hold){
   hold=false;
   await new Promise(resolve=>{release=resolve;});
   return route.fulfill({json:{events:[{...first,command:'late response'}],nextBefore:null}});
  }
  if(failure)return route.fulfill({status:failure,json:{error:'UNEXPECTED_VALUE'}});
  if(query.username==='bob')return route.fulfill({json:{events:[],nextBefore:null}});
  if(query.trace===trace&&!query.operation)return route.fulfill({json:{events:[second,first],nextBefore:null}});
  const filtered=query.before||query.operation==='change';
  return route.fulfill({json:{events:[filtered?second:first],nextBefore:filtered?null:'cursor/+='}});
 });
 await page.goto('https://synthetic.invalid/');
 await page.addStyleTag({content:[theme.css,...ui.outputFiles.filter(f=>f.path.endsWith('.css')).map(f=>f.text),await readFile('app/styles/core-modules-obsidian.css','utf8')].join('\n')});
 await page.addScriptTag({content:ui.outputFiles.find(f=>f.path.endsWith('.js')).text});
 const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
 const click=name=>button(name).click();
 const choose=async(name,label)=>{
  await page.getByRole('combobox',{name,exact:true}).click();
  await page.getByRole('option',{name:label,exact:true}).click();
 };
 const records=page.getByRole('list',{name:'CLI 请求列表'}),dialog=page.getByRole('dialog',{name:'CLI 操作详情'});
 const open=async()=>{await click('查看 CLI 操作记录');await records.waitFor();};
 await click('加载更早登录记录');
 await page.getByText('login-synthetic',{exact:true}).nth(1).waitFor();
 assert.equal(login[1].before,'older');
 assert.equal(requests.length,0);
 await open();
 assert.deepEqual(requests,[{limit:'50'}]);
 const detail=button(/doon sales orders list/);
 await detail.click();
 await dialog.waitFor();
 const summary=await dialog.innerText();
 for(const text of ['合成甲','account-a','member-a','10:03:04','GET /api/workspace/orders','43 毫秒',first.id,trace,'1.2.3'])assert(summary.includes(text),text);
 assert(!summary.includes('UNEXPECTED_VALUE'));
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.activeElement.textContent.includes('doon sales orders list'));
 await click('加载更早 CLI 记录');
 await button(/doon sales orders update/).waitFor();
 assert.equal(requests.at(-1).before,'cursor/+=');
 assert.equal(await records.getByRole('listitem').count(),2);
 await choose('筛选 CLI 账号','alice');
 await choose('操作类别','修改');
 await choose('请求结果','失败');
 const command=page.getByLabel('指令前缀',{exact:true}),tracking=page.getByLabel('追踪号',{exact:true});
 await command.fill('doon sales orders update --flag');
 await click('查询记录');
 await page.getByRole('alert').waitFor();
 await command.fill('doon sales orders update');
 await tracking.fill('invalid');
 await click('查询记录');
 await page.getByText('请填写完整的请求 ID 或调用 ID。').waitFor();
 assert.equal(requests.length,2);
 await tracking.fill(trace);
 await click('查询记录');
 await records.waitFor();
 assert.deepEqual(requests.at(-1),{username:'alice',operation:'change',result:'failure',command:'sales orders update',trace,limit:'50'});
 assert.equal(await records.getByRole('listitem').count(),1);
 await page.setViewportSize({width:390,height:820});
 await click(/doon sales orders update/);
 await dialog.waitFor();
 assert.match(await dialog.innerText(),/失败 · HTTP 409/);
 assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await click('查看同次调用');
 await dialog.waitFor({state:'hidden'});
 await detail.waitFor();
 assert.deepEqual(requests.at(-1),{trace,limit:'50'});
 assert.equal(await records.getByRole('listitem').count(),2);
 await detail.click();
 await click('关闭');
 await dialog.waitFor({state:'hidden'});
 await choose('筛选 CLI 账号','bob');
 await click('查询记录');
 await page.getByText('当前范围暂无 CLI 操作记录。').waitFor();
 await click('重置筛选');
 await records.waitFor();
 await click('切换团队');
 await button('查看 CLI 操作记录').waitFor();
 assert.equal(await records.count(),0);
 await open();
 hold=true;
 const pending=page.waitForRequest(r=>r.url().includes('/api/auth/cli-history?'));
 await click('刷新记录');
 await pending;
 await page.getByText('正在读取历史记录…').first().waitFor();
 await click('切换版本');
 await button('查看 CLI 操作记录').waitFor();
 release();
 await open();
 assert(!await page.getByText('doon late response').count());
 failure=503;
 await click('刷新记录');
 await page.getByText('历史记录读取失败，请稍后重试。').waitFor();
 assert(!await page.getByText('UNEXPECTED_VALUE').count());
 failure=0;
 await click('刷新记录');
 await records.waitFor();
 failure=403;
 await click('加载更早 CLI 记录');
 await page.getByRole('alert').getByText('仅管理员可查看历史记录。').waitFor();
 assert.equal(await records.count(),0);
 assert.equal(await page.getByText('login-synthetic',{exact:true}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS CLI history browser fixture: on demand, login pagination, filters, validation, cursor, mobile details, Escape focus, stale requests and access denial.');
}finally{await browser.close();}
