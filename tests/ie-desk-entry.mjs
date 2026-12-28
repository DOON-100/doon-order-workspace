import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
import {build} from 'esbuild';
import {cloneElement,createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

// 渲染真实工作区与侧栏。SSR 会丢弃事件属性，先保留 React 元素，以便执行相同的点击回调。
const require=createRequire(import.meta.url);
const {toast}=require('sonner');
const jsx=require('react/jsx-runtime');
const mod={exports:{}},entries=[],loaded=[];
let navigation;
const capture=render=>(type,props,key)=>{
 const element=render(type,props,key);
 if(type===mod.exports.DepartmentWorkspaceNavigation)navigation=element;
 if(typeof type==='string'&&props?.['data-nav-view']==='ie-quotes')entries.push(element);
 return element;
};
const runtime={...jsx,jsx:capture(jsx.jsx),jsxs:capture(jsx.jsxs)};
const result=await build({
 stdin:{contents:`
  export {default as Workspace} from './app/workspace';
  export {prepareWorkspaceView} from './app/workspace-routes';
  export {DepartmentWorkspaceNavigation} from './app/department-workspace-navigation';
  export {canOpenIeDesk,showIeDeskEntry} from './app/ie-desk-access';
  export {workspaceEntryRoute} from './app/workspace-start';
  export {ieDeskHref} from './lib/handoff-navigation';
 `,resolveDir:process.cwd()},
 platform:'node',format:'cjs',bundle:true,packages:'external',write:false,
 alias:{'@':process.cwd()},loader:{'.css':'empty'},jsx:'automatic',supported:{'dynamic-import':false},
 plugins:[{name:'track-lazy-pages',setup(builder){
  builder.onResolve({filter:/.*/},args=>args.kind==='dynamic-import'?{path:'lazy:'+args.path,external:true}:undefined);
 }}],
});
compileFunction(result.outputFiles[0].text,['module','exports','require'])(mod,mod.exports,id=>{
 if(id==='react/jsx-runtime')return runtime;
 if(id.startsWith('lazy:')){
  loaded.push(id.slice(5));
  return {IeQuotePanel:()=>null,default:()=>null};
 }
 return require(id);
});
const {Workspace,prepareWorkspaceView,canOpenIeDesk,showIeDeskEntry,workspaceEntryRoute,ieDeskHref}=mod.exports;
const member={id:'m1',userId:'u1',name:'合成成员',role:'sales',active:true,personnelType:'internal',customers:[],departments:[]};
const admin={...member,role:'admin'};
const calls=[];
async function render(path,me,ieDeskAccess){
 globalThis.location=new URL(path,'https://workspace.invalid');
 // 让旧权限与新准入相反，防止混用。
 const data={me,ieDeskAccess,ieQuoteAccess:!ieDeskAccess,customerQuoteAccess:true,orders:[],reports:[],
  members:[me],comments:[],corrections:[],attachments:[],revision:1,asOf:'2026-01-01T00:00:00Z'};
 const start={matches:()=>true,ready:()=>data,clear(){}};
 const identity={id:me.userId,name:me.name,role:me.role,personnelType:me.personnelType};
 entries.length=0;loaded.length=0;navigation=undefined;
 const html=renderToStaticMarkup(createElement(Workspace,{start,identity,signInUrl:'/login'}));
 await new Promise(setImmediate);
 return html;
}

function flyoutEntry(){
 // 复用工作区传下的导航回调。仅校验折叠时的菜单项，不模拟浮层定位或悬停。
 entries.length=0;
 renderToStaticMarkup(cloneElement(navigation,{collapsed:true}));
 return entries.find(element=>element.props.role==='menuitem');
}

function deniedClick(entry){
 assert.equal(entry.type,'button');
 const count=toast.getHistory().length;
 globalThis.window={open:()=>calls.push('open')};
 entry.props.onClick();
 delete globalThis.window;
 assert.deepEqual(toast.getHistory().slice(count).map(t=>[t.type,t.title]),[['error','未授权']]);
 assert.deepEqual(calls,[],'未授权点击必须留在原页面');
}

const globals=['fetch','location','history','window'];
const before=globals.map(key=>Object.getOwnPropertyDescriptor(globalThis,key));
try{
 globalThis.fetch=async()=>{calls.push('fetch');throw Error('unexpected network request');};
 globalThis.history={pushState:()=>calls.push('pushState'),replaceState:()=>calls.push('replaceState')};
 await prepareWorkspaceView('ie-quotes');
 assert.deepEqual(loaded,[],'等待导航权限时不得预加载工程报价面板');
 for(const me of [{...admin,personnelType:'external'},{...member,role:'supplier'},{...member,active:false}]){
  assert.equal(showIeDeskEntry(me),false);
  assert.equal(canOpenIeDesk({me,ieDeskAccess:true}),false);
 }
 for(const [me,flag] of [[member,false],[member,undefined],[admin,false]]){
  const home=await render('/customer-quotes',me,flag);
  assert.match(home,/data-nav-id="customer-quotes"/);
  assert.match(home,/<button\b[^>]*data-nav-id="ie-quotes"/);
  assert.doesNotMatch(home,/href="\/ie-quotes/);
  assert.equal(entries.length,1);
  deniedClick(entries[0]);
  deniedClick(flyoutEntry());
  assert.ok(!loaded.includes('./ie-quote-panel'));
  for(const path of ['/ie-quotes','/ie-quotes?tab=desk','/ie-quotes?recordId=qa&customerId=c']){
   const html=await render(path,me,flag);
   assert.match(html,/>未授权</,path);
   assert.doesNotMatch(html,/href="\/ie-quotes/);
   assert.deepEqual(loaded,[],path);
  }
 }
 console.log('PASS 未授权成员保留菜单，点击提示未授权，直达和旧链接均不加载报价工作台');

 await render('/personal-tasks',member,false);
 assert.ok(!loaded.includes('./quote-tasks-panel'),'未授权用户不加载工程报价待办');
 await render('/personal-tasks',member,true);
 assert.ok(loaded.includes('./quote-tasks-panel'),'指定成员保留工程报价待办');
 console.log('PASS 个人待办按工作台授权加载工程报价任务');

 for(const [me,flag] of [[member,true],[admin,true],[admin,undefined]]){
  const html=await render('/customer-quotes',me,flag);
  const link=html.match(/<a\b[^>]*data-nav-id="ie-quotes"[^>]*>/)?.[0];
  assert.ok(link,'授权成员应有独立的报价工作台链接');
  assert.match(link,/href="\/ie-quotes\?tab=desk"/);
  assert.match(link,/target="_blank"/);
  assert.match(link,/rel="noopener noreferrer"/);
  const flyout=flyoutEntry();
  assert.equal(flyout.type,'a');
  assert.equal(flyout.props.href,'/ie-quotes?tab=desk');
  assert.equal(flyout.props.target,'_blank');
  assert.equal(flyout.props.rel,'noopener noreferrer');
 }
 const desk=await render('/ie-quotes?tab=desk',member,true);
 assert.doesNotMatch(desk,/>未授权</);
 assert.ok(loaded.includes('./ie-quote-panel'),'授权后应加载报价工作台');
 assert.deepEqual(calls,[]);
 console.log('PASS 管理员和指定成员保留独立链接，兼容旧服务缺少授权字段的管理员');

 for(const [path,context] of [
  ['/ie-quotes',{tab:'desk'}],
  ['/ie-quotes?tab=work&recordId=qa&customerId=c',{tab:'desk',recordId:'qa',customerId:'c'}],
  ['/ie-quotes?sourceId=s%2B1&customerId=c&orderId=o',{tab:'desk',sourceId:'s+1',customerId:'c'}],
  ['/ie-quotes?recordId=q&sourceId=s',{tab:'desk',recordId:'q'}],
 ]){
  const html=await render(path,member,true);
  assert.equal(navigation,undefined,'旧地址不得挂载中台侧栏 '+path);
  assert.doesNotMatch(html,/workspace-navigation|>未授权</);
  assert.deepEqual(workspaceEntryRoute(),{view:'ie-quotes',context});
  globalThis.location=new URL(ieDeskHref(context),'https://workspace.invalid');
  assert.deepEqual(workspaceEntryRoute(),{view:'ie-quotes',context},'刷新保留单据类别和客户');
 }
 console.log('PASS 旧链接统一独立页，工程单和款色来源分别定位，刷新保留客户');

 await render('/personal-tasks',member,true);
 globalThis.window={open:(...args)=>calls.push(args)};
 navigation.props.onNavigate('ie-quotes',{recordId:'a+b',customerId:'c/d'});
 navigation.props.onNavigate('ie-quotes',{sourceId:'s & t',customerId:'c'});
 navigation.props.onNavigate('ie-quotes');
 delete globalThis.window;
 assert.deepEqual(calls,[
  ['/ie-quotes?tab=desk&recordId=a%2Bb&customerId=c%2Fd','_blank','noopener,noreferrer'],
  ['/ie-quotes?tab=desk&sourceId=s+%26+t&customerId=c','_blank','noopener,noreferrer'],
  ['/ie-quotes?tab=desk','_blank','noopener,noreferrer'],
 ]);
 assert.equal(location.pathname,'/personal-tasks');
 console.log('PASS 站内报价跳转在新标签页打开，不替换原页和历史记录');
}finally{
 globals.forEach((key,i)=>{
  if(before[i])Object.defineProperty(globalThis,key,before[i]);
  else delete globalThis[key];
 });
}
