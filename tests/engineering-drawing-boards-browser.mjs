import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const prefix='doon:engineering-drawing-dashboard-layout:v1:';
const bundle=await build({bundle:true,write:false,jsx:'automatic',minify:true,alias:{'@':process.cwd()},define:{'process.env.NODE_ENV':'"production"'},stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {EngineeringDrawingBoards,boardToday} from './app/engineering-drawing-boards';
 const records=[{id:'synthetic',customerCode:'A',drawingType:'',requestedDate:boardToday(),newCount:2,revisionCount:1,requester:'合成申请人',assignee:'',deadline:boardToday(),status:'待办'}];
 function Fixture(){
  const [user,setUser]=useState('A'),[filter,setFilter]=useState({});
  return <><button onClick={()=>setUser(user==='A'?'B':'A')}>切换成员</button><output>{JSON.stringify(filter)}</output>
   <EngineeringDrawingBoards userId={user} records={records} onApplyFilter={setFilter}/></>;
 }
 createRoot(document.querySelector('main')).render(<Fixture/>);`}});
const styles=await Promise.all(['app/design-tokens.css','app/styles/core-modules-obsidian.css','app/styles/excel-table.css'].map(file=>readFile(file,'utf8')));
const browser=await chromium.launch({headless:true,executablePath:process.env.DOON_CHROMIUM_PATH||undefined});
try{
 const page=await browser.newPage({viewport:{width:1400,height:1100}});
 page.setDefaultTimeout(7000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><main></main>'}));
 const open=async()=>{
  await page.goto('https://synthetic.invalid/');
  await page.addStyleTag({content:styles.join('\n')});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByLabel('画图看板设置栏').waitFor();
 };
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const cards=page.locator('.pmc-dash-widget');
 const requester=cards.filter({hasText:'需求者提单分布'});
 const selected=async()=>JSON.parse(await page.locator('output').innerText());
 await open();
 assert.equal(await cards.count(),6);
 assert.equal(await requester.count(),0);
 assert.equal(await page.getByRole('button',{name:'恢复默认布局'}).count(),0);
 await click('看板模块 (6/7)');
 await click('全部显示');
 await page.keyboard.press('Escape');
 await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key))?.some(w=>w.id==='requester'&&!w.hidden),prefix+'A');
 await open();
 await requester.locator('.pmc-dash-hbar').click();
 assert.deepEqual(await selected(),{queue:'未完成',requesterFilter:'合成申请人'});
 await click('按新款+改图款数');
 assert.equal(await page.locator('.pmc-dash-donut-center').textContent(),'3未完成款');
 await page.locator('.pmc-dash-donut-item').click();
 assert.deepEqual(await selected(),{queue:'未完成',boardFocus:'due-soon'});
 assert(await cards.filter({hasText:'画图类型分布'}).locator('.pmc-dash-hbar').isDisabled());
 await click('收起看板');
 assert.equal(await cards.count(),0);
 await click('切换成员');
 await cards.first().waitFor();
 assert.equal(await cards.count(),6);
 await click('切换成员');
 await click('展开看板');
 await requester.waitFor();
 await click('恢复默认布局');
 await page.waitForFunction(key=>localStorage.getItem(key)===null,prefix+'A');
 assert.equal(await requester.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS engineering dashboard default visibility, member layout, collapse, reset, ranks, metrics and deadline filters.');
}finally{await browser.close();}
