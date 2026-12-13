import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import {build} from 'esbuild';

const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright');
const globals='app/globals.css';
const theme=await postcss([tailwind()]).process(await readFile(globals,'utf8'),{from:globals});
const styles=await Promise.all(['standalone/style.css','app/styles/core-modules-obsidian.css','app/styles/excel-table.css'].map(file=>readFile(file,'utf8')));
const bundle=await build({bundle:true,write:false,jsx:'automatic',minify:true,alias:{'@':process.cwd()},define:{'process.env.NODE_ENV':'"production"'},stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {DashboardGrid,useDashboardLayout} from './app/dashboard-grid';
 const defaults=[{id:'a',span:6},{id:'b',span:6}],labels={a:'合成订单',b:'合成交付'};
 function Fixture(){
  const [user,setUser]=useState('甲'),[size,setSize]=useState('standard'),key=size+user;
  const dashboard=useDashboardLayout(key,defaults,labels,size);
  return <div className="pmc-dash"><section className="pmc-dash-bar">
   <button onClick={()=>setUser(user==='甲'?'乙':'甲')}>切换成员</button>
   <select aria-label="尺寸" value={size} onChange={e=>setSize(e.target.value)}>{['standard','mes','ar'].map(v=><option key={v}>{v}</option>)}</select>
   {dashboard.controls}</section>
   <DashboardGrid key={key} dashboard={dashboard} renderWidgetBody={id=><p>{user} · {labels[id]}</p>}/>
  </div>;
 }
 createRoot(document.querySelector('main')).render(<Fixture/>);`}});
const browser=await chromium.launch({headless:true,executablePath:process.env.DOON_CHROMIUM_PATH||undefined});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1500}});
 page.setDefaultTimeout(8000);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><main></main>'}));
 const cards=page.locator('.pmc-dash-widget'),titles=cards.locator('h3');
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const open=async()=>{
  await page.goto('https://synthetic.invalid/');
  await page.addStyleTag({content:[theme.css,...styles].join('\n')});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await titles.first().waitFor();
 };
 await open();
 assert.deepEqual(await cards.first().evaluate(el=>{
  const s=getComputedStyle(el);
  return [s.getPropertyValue('--brand').trim(),s.backgroundColor,s.borderRadius,s.borderTopColor];
 }),['#0071e3','rgb(255, 255, 255)','14px','rgb(229, 229, 234)']);
 await click('合成订单 菜单');
 await click('隐藏此看板');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('standard甲'))?.[0].hidden);
 await open();
 assert.deepEqual(await titles.allTextContents(),['合成交付']);
 await click('切换成员');
 assert.deepEqual(await titles.allTextContents(),['合成订单','合成交付']);
 await click('切换成员');
 await click('看板模块 (1/2)');
 await click('全部显示');
 await page.keyboard.press('Escape');
 await titles.first().dragTo(titles.nth(1));
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('standard甲'))?.[0].id==='b');
 await open();
 assert.deepEqual(await titles.allTextContents(),['合成交付','合成订单']);
 await click('恢复默认布局');
 const resize=async(x,y,span,height)=>{
  const box=await cards.first().locator('.pmc-dash-resize-se').boundingBox();
  await page.mouse.move(box.x+7,box.y+7);
  await page.mouse.down();
  await page.mouse.move(x,y,{steps:5});
  await page.mouse.up();
  assert.deepEqual(await cards.first().evaluate(el=>[el.style.gridColumnStart,el.style.height]),['span '+span,height+'px']);
 };
 for(const [size,cols,min,max] of [['standard',3,150,920],['mes',4,180,1100],['ar',3,140,720]]){
  await page.getByLabel('尺寸').selectOption(size);
  await resize(5,5,cols,min);
  await resize(1438,1498,12,max);
  await click('恢复默认布局');
  await page.waitForFunction(()=>!localStorage.length);
 }
 await page.setViewportSize({width:720,height:900});
 assert.equal(await cards.first().evaluate(el=>getComputedStyle(el).gridColumnStart),'span 1');
 assert.deepEqual(errors,[]);
 console.log('PASS shared dashboard: theme, hide/show, drag, persistence, user isolation, standard/MES/AR sizing, reset and narrow layout.');
}finally{await browser.close();}
