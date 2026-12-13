import assert from 'node:assert/strict';
import {build} from 'esbuild';

const react=`
export const Fragment='fragment';
export function useState(initial){const H=globalThis.__projectFilterFrame,i=H.index++;if(!H.slots[i])H.slots[i]={value:typeof initial==='function'?initial():initial};return [H.slots[i].value,value=>{const next=typeof value==='function'?value(H.slots[i].value):value;if(!Object.is(next,H.slots[i].value)){H.slots[i].value=next;H.changed=true;}}];}
export function useRef(value){const H=globalThis.__projectFilterFrame,i=H.index++;return H.slots[i]||(H.slots[i]={current:value});}
export function useEffect(fn,deps){const H=globalThis.__projectFilterFrame,i=H.index++,old=H.slots[i];if(!old||deps.some((value,j)=>value!==old.deps[j])){H.slots[i]={deps,cleanup:old?.cleanup};H.effects.push(()=>{old?.cleanup?.();H.slots[i].cleanup=fn();});}}
export function useMemo(fn,deps){const H=globalThis.__projectFilterFrame,i=H.index++,old=H.slots[i];if(!old||deps.some((value,j)=>value!==old.deps[j]))H.slots[i]={deps,value:fn()};return H.slots[i].value;}
export const useCallback=(fn,deps)=>useMemo(()=>fn,deps);`;
const stubs={
 react,
 'react/jsx-runtime':`export const Fragment='fragment';export const jsx=(type,props)=>({type,props:props||{}});export const jsxs=jsx;`,
 'lucide-react':`export const ArrowLeft='icon',ArrowRight='icon',Plus='icon',RefreshCw='icon',RotateCcw='icon',Search='icon',Trash2='icon',Users='icon',Save='icon',X='icon';`,
 button:`export const Button='button';`,
 'client-id':`let n=0;export const clientId=()=>'synthetic-filter-token-'+(++n);`,
 ui:`export const request=(...args)=>globalThis.__projectFilterRequest(...args);export const dateTime=value=>value||'—';`,
 'business-team-context':`export const useBusinessTeamScope=()=>globalThis.__projectFilterBusinessTeam||null;`,
 'customer-project-entry-forms':`export const customerProjectEntryForms=()=>({});`,
 'business-followup-panel':`export const BusinessFollowupProvider='followup-provider';export function BusinessFollowupSlot(){return null;}`,
 'excel-table':`export const ExcelTable='table';`,
 'customer-project-search-select':`export const CPSearchSelect='search-select';`,
 'customer-early-development':`export function CustomerEarlyDevelopment(){}`,
 'customer-project-finance-panel':`export function CustomerProjectFinancePanel(){}`,
 'customer-project-followup-panel':`export function CustomerProjectFollowupPanel(){}`,
 'customer-project-task-board':`export function CustomerProjectTaskBoard(){}export function CustomerProjectTaskTable(){}`,
 'customer-project-attachment-upload':`export function CustomerProjectAttachmentUpload(){}`,
 'customer-project-attachment-preview':`export function CustomerProjectAttachmentPreviewGallery(){}`,
 'project-collaboration-panel':`export function ProjectStepCollaboration(){}`,
 css:''
};
const headers=['客户','项目','最新记录 / 日期与进展','下一步事项','事项跟进人','截止日期','所属组','开发阶段','业务负责人','客服负责人','操作'];
const members=[
 {id:'admin-filter',name:'Synthetic admin',active:true},
 {id:'sales-a',name:'Synthetic sales A',active:true},
 {id:'sales-b',name:'Synthetic sales B',active:true},
 {id:'service-a',name:'Synthetic service A',active:true},
 {id:'service-b',name:'Synthetic service B',active:true},
 {id:'historical-member',name:'Synthetic former member',active:false},
 {id:'owner-a',name:'Synthetic action owner A',active:true},
 {id:'owner-b',name:'Synthetic action owner B',active:true}
];
const makeProject=(letter,overrides={})=>({id:'project-'+letter,code:'FLT-'+letter,title:'Synthetic '+letter+' project',customerId:'customer-a',teamId:'team-a',status:'active',version:1,canWrite:true,canManageAssignments:false,...overrides});
const fixture={
 projects:[
  makeProject('A',{title:'Amber frame',createdAt:'2026-10-12T16:00:00Z',salesMemberId:'sales-a',serviceMemberIds:['service-a','service-b']}),
  makeProject('B',{createdAt:'2026-10-13T15:59:59Z',salesMemberId:'sales-a',serviceMemberId:'service-b'}),
  makeProject('C',{customerId:'customer-b',teamId:'team-b',createdAt:'2026-10-12T15:59:59Z',salesMemberId:'sales-b',serviceMemberIds:[],serviceMemberId:'service-b'}),
  makeProject('D',{customerId:'customer-b',teamId:'team-b',status:'paused',createdAt:'2026-10-13T16:00:00Z',salesMemberId:'sales-b',serviceMemberIds:['service-a']}),
  makeProject('E',{status:'cancelled',createdAt:'',serviceMemberIds:[]}),
  makeProject('F',{customerId:'customer-b',teamId:'team-b',status:'archived',createdAt:'invalid-date',salesMemberId:'historical-member',serviceMemberIds:['historical-member']}),
  makeProject('G',{title:'Amber variant',createdAt:'2026-10-13T04:00:00Z',salesMemberId:'sales-a',serviceMemberIds:['service-b']}),
  makeProject('H',{createdAt:'2026-10-13T04:00:00Z',serviceMemberIds:[]})
 ],
 customers:[{id:'customer-a',customerCode:'SYNCA',customer:'Synthetic Alpha customer',active:true,canWrite:true},{id:'customer-b',customerCode:'SYNCB',customer:'Synthetic Beta customer',active:true,canWrite:true}],
 teams:[{id:'team-a',name:'Synthetic team A',active:true},{id:'team-b',name:'Synthetic team B',active:true}],
 trashedProjects:[makeProject('TRASH',{trashedAt:'2026-10-13T01:00:00Z',trashReason:'Synthetic deleted record'})],
 rounds:[
  {id:'round-a',projectId:'project-A',status:'open'},
  {id:'round-b',projectId:'project-B',status:'transferred'},
  {id:'round-d1',projectId:'project-D',status:'open'},
  {id:'round-d2',projectId:'project-D',status:'transferred'},
  {id:'round-f',projectId:'project-F',status:'transferred'},
  {id:'round-g1',projectId:'project-G',status:'partial'},
  {id:'round-g2',projectId:'project-G',status:'open'}
 ],
 items:[
  {id:'item-a1',projectId:'project-A',model:'SYN-MODEL-SEARCH'},
  {id:'item-a2',projectId:'project-A',color:'Synthetic red'},
  {id:'item-b',projectId:'project-B'},
  {id:'item-d1',projectId:'project-D'},{id:'item-d2',projectId:'project-D'},{id:'item-d3',projectId:'project-D'},
  {id:'item-g1',projectId:'project-G'},{id:'item-g2',projectId:'project-G'},
  {id:'item-h',projectId:'project-H'}
 ],
 communications:[{id:'communication-b',projectId:'project-B',content:'Synthetic communication keyword',occurredAt:'2026-10-13T15:59:59Z'}],
 tasks:[
  {id:'task-a-undated',projectId:'project-A',title:'Unscheduled later keyword',status:'open',ownerId:'owner-b'},
  {id:'task-a-done',projectId:'project-A',title:'Completed hidden keyword',status:'done',dueDate:'2026-10-01',ownerId:'owner-b'},
  {id:'task-a-cancelled',projectId:'project-A',title:'Cancelled hidden keyword',status:'cancelled',dueDate:'2026-10-02',ownerId:'owner-b'},
  {id:'task-a-later',projectId:'project-A',title:'Later customer reminder',status:'open',dueDate:'2026-10-13',ownerId:'owner-b',waitingFor:'customer'},
  {id:'task-a-next',projectId:'project-A',title:'Review amber drawing',status:'service_review',dueDate:'2026-10-12',ownerId:'owner-a'},
  {id:'task-b-next',projectId:'project-B',title:'Confirm blue drawing',status:'open',dueDate:'2026-10-13',ownerId:'owner-b'},
  {id:'task-d-next',projectId:'project-D',title:'Prepare future sample',status:'returned',dueDate:'2026-10-14',ownerId:'owner-a'},
  {id:'task-e-next',projectId:'project-E',title:'Undated assignment',status:'open'},
  {id:'task-g-next',projectId:'project-G',title:'Prepare green sample',status:'open',dueDate:'2026-10-15',ownerId:'owner-b'},
  {id:'task-h-done',projectId:'project-H',title:'Finished only action',status:'done',dueDate:'2026-10-13',ownerId:'owner-a'}
 ],
 samples:[]
};

function nodes(node,result=[]){if(Array.isArray(node))node.forEach(child=>nodes(child,result));else if(node&&typeof node==='object'&&node.type){result.push(node);for(const key of ['children','rows','actions','filters'])nodes(node.props?.[key],result);}return result;}
function text(node){return node==null||typeof node==='boolean'?'':Array.isArray(node)?node.map(text).join(''):typeof node==='object'?text(node.props?.children):String(node);}
const tableFor=model=>{const table=nodes(model.list?.tree).find(node=>node.type?.name==='CPTable');assert.ok(table,'Customer project table is present');return table;};
const control=(model,label)=>{const matches=nodes(model.tree).filter(node=>node.props?.['aria-label']===label);assert.equal(matches.length,1,'Exactly one control: '+label);return matches[0];};
const button=(model,label)=>{const found=nodes(model.tree).find(node=>node.type==='button'&&text(node)===label);assert.ok(found,'Button is present: '+label);return found;};
const testId=(model,id)=>{const found=nodes(model.tree).find(node=>node.props?.['data-testid']===id);assert.ok(found,'Test target is present: '+id);return found;};
const codes=model=>tableFor(model).props.rows.map(row=>text(row[1]).match(/FLT-[A-Z]+/)?.[0]);
const expectCodes=(model,letters,message)=>assert.deepEqual(codes(model),letters.map(letter=>'FLT-'+letter),message);
const unmount=model=>{if(model.list)unmount(model.list);for(const slot of model.slots)slot?.cleanup?.();};

export async function runCustomerProjectListFiltersUiTests(){
 const bundled=await build({entryPoints:['app/customer-project-panel.tsx'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'synthetic-project-list-filters',setup(b){b.onResolve({filter:/.*/},a=>{const key=a.path.endsWith('.css')?'css':a.path.endsWith('/button')?'button':Object.hasOwn(stubs,a.path)?a.path:a.path.split('/').at(-1);return Object.hasOwn(stubs,key)?{path:key,namespace:'synthetic-filter'}:undefined;});b.onLoad({filter:/.*/,namespace:'synthetic-filter'},a=>({contents:stubs[a.path]}));}}]});
 const {CustomerProjectPanel}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
 const globalKeys=['window','requestAnimationFrame','Date','__projectFilterFrame','__projectFilterRequest','__projectFilterBusinessTeam'];
 const originals=new Map(globalKeys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const NativeDate=globalThis.Date;
 globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:['2026-10-13T04:00:00Z']));}static now(){return new NativeDate('2026-10-13T04:00:00Z').getTime();}};
 const listeners=new Map();
 globalThis.window={addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener(name,fn){listeners.get(name)?.delete(fn);},confirm(){confirmCalls++;return true;}};
 globalThis.requestAnimationFrame=fn=>{fn();return 0;};
 let source,model,requests=[],checks=[],dirtyReports=[],confirmCalls=0;
 const pass=description=>{checks.push(description);console.log('PASS '+description);};
 const draw=(frame,component,props)=>{
  for(let i=0;i<20;i++){
   globalThis.__projectFilterFrame=frame;frame.index=0;frame.changed=false;
   frame.tree=component(props);
   for(const effect of frame.effects.splice(0))effect();
   if(!frame.changed)return;
  }
  throw Error('Synthetic filter render did not settle');
 };
 const render=model=>{
  draw(model,CustomerProjectPanel,model.props);
  const list=nodes(model.tree).find(node=>node.type?.name==='SimpleCustomerProjects');
  if(list)draw(model.list??={slots:[],effects:[]},list.type,list.props);
  else if(model.list){unmount(model.list);model.list=null;}
  globalThis.__projectFilterFrame=model;
  return model;
 };
 const settle=async model=>{for(let i=0;i<12;i++){await Promise.resolve();render(model);}return model;};
 const filters=()=>tableFor(model).props.filterModel;
 const change=(column,value)=>{filters().setFilter(column,value);render(model);};
 const clear=()=>{filters().clearFilters();render(model);assert.deepEqual(filters().filters,{});};
 const contains=value=>({kind:'text',operator:'contains',value});
 const rowA=()=>tableFor(model).props.rows.find(row=>text(row[1]).includes('FLT-A'));
 const openTasks=()=>{button({tree:rowA()},'查看待办').props.onClick();render(model);};
 const project='customer-project-data',finance='project-finance-data';
 const reads=(...actions)=>{assert.deepEqual(requests.map(r=>r.action),actions);assert(requests.every(r=>r.values===undefined));};
 globalThis.__projectFilterRequest=async(action,values)=>{
  requests.push({action,values});
  if(action==='customer-project-data')return structuredClone(source);
  if(action==='project-finance-data')return {projects:[makeProject('FINANCE',{customerId:'finance-only'})],customers:[{id:'finance-only',customer:'Synthetic finance-only customer'}],rounds:[]};
  throw Error('Filters must not send a mutation: '+action);
 };
 const mount=async(data=fixture,scope=null,extraProps={})=>{
  if(model)unmount(model);
  source=structuredClone(data);requests=[];dirtyReports=[];confirmCalls=0;globalThis.__projectFilterBusinessTeam=scope;
  model=render({props:{data:{members,me:{id:'admin-filter',role:'admin'},orders:[]},openOrder(){},onDirtyChange:value=>dirtyReports.push(value),...extraProps},slots:[],effects:[],index:0,tree:null});
  await settle(model);
 };
 try{
  await mount();reads(project);
  for(const listener of listeners.get('focus')||[])listener();await settle(model);reads(project);
  const navigate=async name=>{button(model,name).props.onClick();await settle(model);};
  for(const name of ['项目财务','客户项目清单','跟进与审核','客户项目清单','业务客服组','客户项目清单','回收站 1','客户项目清单'])await navigate(name);
  reads(project,finance);
  source.projects[0].title='Synthetic manually refreshed project';
  await navigate('刷新');reads(project,finance,project);
  assert(text(rowA()[1]).includes('Synthetic manually refreshed project'));
  await navigate('项目财务');reads(project,finance,project,finance);
  await navigate('刷新');reads(project,finance,project,finance,project,finance);
  await navigate('客户项目清单');assert(!codes(model).includes('FLT-FINANCE'));
  pass('list loads and refreshes only project data, finance is requested only while open');

  await mount();
  const all=['A','B','C','D','E','F','G','H'];
  expectCodes(model,all);
  const table=tableFor(model),rendered=table.type(table.props);
  assert.deepEqual(table.props.headers,headers);
  const native=nodes(rendered).find(node=>node.type==='table');
  assert.equal(native.props.filterModel,filters());
  const head=nodes(native).find(node=>node.type==='thead');
  assert.equal(nodes(head).filter(node=>node.type==='tr').length,1);
  assert.equal(nodes(head).filter(node=>node.type==='th').length,headers.length);
  for(let column=0;column<headers.length-1;column++)assert(filters().values(column).length>0,headers[column]);
  assert.equal(filters().total,8);
  pass('current list binds every visible business column to the shared Excel controls');

  change(0,contains('SYNCA'));change(1,contains('  AMBER  '));change(3,contains('amber'));
  change(4,['Synthetic action owner A']);change(5,{kind:'date',operator:'before',value:'2026-10-13'});
  change(6,['Synthetic team A']);change(7,['前期跟进中']);change(8,['Synthetic sales A']);change(9,['Synthetic service B']);
  expectCodes(model,['A'],'All column filters combine with AND');
  change(9,['Synthetic former member']);expectCodes(model,[],'Contradictory filters must not be ignored');
  assert(filters().values(9).includes('Synthetic service B'));
  assert(!filters().values(9).some(name=>name.includes('、')));
  assert.equal(filters().total,8);clear();expectCodes(model,all);
  change(1,contains('  flt-b  '));expectCodes(model,['B']);
  change(1,contains('SYNCA'));expectCodes(model,[],'Project text must not search customer fields');
  clear();change(0,contains('syncb'));expectCodes(model,['C','D','F']);
  clear();change(2,contains('communication keyword'));expectCodes(model,['B']);
  assert(text(tableFor(model).props.rows[0][2]).includes('2026-10-13 23:59'));
  clear();pass('combined filters, stable options, title, code, customer and Shanghai progress timestamp');

  for(const [column,value,expected] of [
   [8,'Synthetic sales A',['A','B','G']],[8,'Synthetic former member',['F']],[8,'未配置业务',['E','H']],
   [9,'Synthetic service B',['A','B','G']],[9,'Synthetic service A',['A','D']],[9,'未配置客服',['C','E','H']],
   [7,'待建立开发轮次',['C','H']],[7,'前期跟进中',['A','G']],[7,'本轮前期完成 · 已转内部',['B']],
   [7,'已暂停',['D']],[7,'已取消',['E']],[7,'已归档',['F']],
   [3,'尚未安排下一步',['C','F','H']],[4,'待指派',['E']],[4,'Synthetic action owner B',['A','B','G']],
   [5,'未设日期',['E']],[5,'—',['C','F','H']],[6,'Synthetic team B',['C','D','F']]
  ]){
   change(column,[value]);expectCodes(model,expected,'Filtering '+headers[column]+' by '+value);clear();
  }
  assert.equal(rowA()[3],'Review amber drawing');assert.equal(rowA()[5],'2026-10-12');
  assert(!filters().values(3).some(value=>/Unscheduled|Completed|Cancelled|Finished only/.test(value)));
  for(const [operator,expected] of [['before',['A']],['equals',['B']],['after',['D','G']]]){
   change(5,{kind:'date',operator,value:'2026-10-13'});expectCodes(model,expected);
  }
  clear();expectCodes(model,all);reads(project);
  pass('legacy and multi-service owners, inactive members, development rounds and earliest open tasks retain distinct filters');

  const scoped=structuredClone(fixture);scoped.projects=scoped.projects.filter(p=>p.teamId==='team-a');scoped.teams=scoped.teams.filter(t=>t.id==='team-a');scoped.customers=scoped.customers.filter(c=>c.id==='customer-a');
  const scopedIds=new Set(scoped.projects.map(p=>p.id));for(const key of ['rounds','items','tasks','communications'])scoped[key]=scoped[key].filter(row=>scopedIds.has(row.projectId));
  const scope={teamId:'team-a'};await mount(scoped,scope);
  assert.equal(nodes(model.tree).some(node=>node.props?.['aria-label']==='筛选业务客服组'),false);
  assert.deepEqual(filters().values(6),['Synthetic team A']);
  assert(!filters().values(8).includes('Synthetic sales B'));
  change(1,contains('missing'));change(7,['已归档']);expectCodes(model,[]);clear();
  expectCodes(model,['A','B','E','G','H']);
  assert.equal(globalThis.__projectFilterBusinessTeam,scope);
  assert(!codes(model).some(code=>['FLT-TRASH','FLT-FINANCE','FLT-C','FLT-D','FLT-F'].includes(code)));
  reads(project);
  pass('clearing inside a unified team preserves scope and excludes recycled, finance-only and out-of-group records');

  const collaborationFixture=structuredClone(fixture);
  collaborationFixture.collaborationTasks=[
   {id:'collaboration-earliest',projectId:'project-A',title:'Synthetic engineering collaboration next',ownerId:'owner-b',status:'blocked',dueDate:'2026-10-09'},
   {id:'collaboration-done',projectId:'project-A',title:'Synthetic completed collaboration hidden',ownerId:'owner-b',status:'done',dueDate:'2026-10-07'},
   {id:'collaboration-cancelled',projectId:'project-A',title:'Synthetic cancelled collaboration hidden',ownerId:'owner-b',status:'cancelled',dueDate:'2026-10-06'}
  ];
  const nextAction=()=>text(rowA().slice(3,6));
  await mount(collaborationFixture);
  assert.match(nextAction(),/Synthetic engineering collaboration next/);assert.match(nextAction(),/2026-10-09/);assert.match(nextAction(),/Synthetic action owner B/);
  assert(!/Review amber drawing|completed collaboration hidden|cancelled collaboration hidden/.test(nextAction()));
  change(3,contains('engineering collaboration'));expectCodes(model,['A']);clear();
  const completedCollaboration=structuredClone(collaborationFixture);completedCollaboration.collaborationTasks[0].status='done';
  await mount(completedCollaboration);
  assert.match(nextAction(),/Review amber drawing/);assert.match(nextAction(),/2026-10-12/);assert(!nextAction().includes('collaboration'));
  reads(project);
  pass('project-list next action includes the earliest unfinished cross-department task and falls back to the legacy task once collaboration is complete');

  const integration=structuredClone(collaborationFixture);
  integration.rounds.find(row=>row.id==='round-a').title='Synthetic first round';
  integration.rounds.push({id:'round-a2',projectId:'project-A',status:'open',title:'Synthetic second round',type:'revision',scope:[]});
  await mount(integration);
  const component=name=>{const found=nodes(model.tree).filter(node=>node.type?.name===name);assert.equal(found.length,1,'Exactly one mounted component: '+name);return found[0];};
  const collaboration=()=>component('ProjectStepCollaboration');
  const section=title=>nodes(model.tree).find(node=>node.type?.name==='CPSection'&&node.props.title===title);
  const tab=()=>control(model,'更多项目资料');
  const switchTab=value=>{tab().props.onChange({target:{value}});render(model);};
  const roundSelect=()=>control(model,'新待办所属');
  const chooseRound=value=>{roundSelect().props.onChange({target:{value}});render(model);};
  const assertContext=(roundId='')=>{
   assert.equal(tab().props.value,'directory');
   const {props}=collaboration();
   assert.equal(props.projectId,'project-A');assert.equal(props.stepKey,'directory');
   assert.equal(props.roundId,roundId);assert.equal(roundSelect().props.value,roundId);
  };
  openTasks();assertContext();
  const tabs=['progress','directory','overview','communication','drawings','quotes','samples','finance','documents','orders','after-sales'];
  assert.deepEqual(nodes(tab()).filter(n=>n.type==='option').map(n=>n.props.value),tabs);
  for(const key of tabs){
   switchTab(key);await settle(model);
   assert.equal(tab().props.value,key);assert.equal(model.tree.props.recordId,'project-A');
   assert.equal(model.tree.props.sectionKey,'tab:'+(key==='progress'?'directory':key));
   if(key==='directory')assertContext();
   else assert(!nodes(model.tree).some(n=>n.type?.name==='ProjectStepCollaboration'));
   if(['finance','documents','after-sales'].includes(key)){
    const panel=component('CustomerProjectFinancePanel').props;
    assert.equal(panel.project.id,'project-A');assert.equal(panel.view,key);
   }
   if(key==='drawings')assert(section('项目资料与原件'));
   if(key==='overview')assert(text(nodes(section('项目款色子项')).find(n=>n.type?.name==='CPTable').props.rows).includes('SYN-MODEL-SEARCH'));
  }
  reads(project,finance,finance);
  pass('all project views preserve project and step context, collaboration lives in the task directory, and only visible finance views read finance');

  switchTab('directory');chooseRound('round-a2');assertContext('round-a2');
  button(model,'修改项目').props.onClick();render(model);
  component('CPFormDialog').props.onDirtyChange(true);render(model);
  collaboration().props.onDirtyChange(true);render(model);assert.equal(dirtyReports.at(-1),true);
  component('CPFormDialog').props.onDirtyChange(false);render(model);
  model.tree.props.onDirtyChange(false);render(model);
  assert.equal(dirtyReports.at(-1),true,'Unrelated pristine forms cannot clear collaboration dirty state');
  const dirtyStart=dirtyReports.length,confirmStart=confirmCalls;
  switchTab('drawings');assertContext('round-a2');
  chooseRound('round-a');assertContext('round-a2');
  testId(model,'customer-project-list-nav').props.onClick();render(model);assertContext('round-a2');
  assert.equal(dirtyReports.slice(dirtyStart).includes(false),false,'Blocked navigation never reports clean to the workspace');
  assert.equal(confirmCalls,confirmStart,'Collaboration blocks leaving without a discard prompt');
  assert(nodes(model.tree).some(node=>text(node).includes('跨部门待办还有未保存内容')));
  collaboration().props.onDirtyChange(false);render(model);assert.equal(dirtyReports.at(-1),false);
  component('CPFormDialog').props.onClose();render(model);
  switchTab('overview');
  const historyTable=nodes(section('开发轮次历史')).find(node=>node.type?.name==='CPTable');
  const firstRound=historyTable.props.rows.find(row=>text(row[0])==='Synthetic first round');
  button({tree:firstRound},'查看本轮').props.onClick();render(model);
  switchTab('drawings');switchTab('directory');assertContext('round-a');
  testId(model,'customer-project-list-nav').props.onClick();render(model);
  assert(!nodes(model.tree).some(n=>n.type?.name==='ProjectStepCollaboration'));
  expectCodes(model,all);reads(project,finance,finance);
  pass('dirty collaboration blocks project, round and tab navigation, while clean historical selection restores the same round');

  const linkedFixture=structuredClone(integration);
  linkedFixture.collaborationTasks.push(
   {id:'collaboration-old-round',projectId:'project-A',roundId:'round-a',stepKey:'drawings',title:'Synthetic historical round task',ownerId:'owner-a',status:'open'},
   {id:'collaboration-project-level',projectId:'project-A',roundId:'',stepKey:'drawings',title:'Synthetic project-level task',ownerId:'owner-a',status:'open'},
   {id:'collaboration-other-project',projectId:'project-B',roundId:'round-b',stepKey:'drawings',title:'Synthetic other-project task',ownerId:'owner-a',status:'open'},
   {id:'collaboration-invalid-round',projectId:'project-A',roundId:'round-b',stepKey:'drawings',title:'Synthetic invalid linked round',ownerId:'owner-a',status:'open'}
  );
  const linkedContext=recordId=>({initialContext:{projectId:'project-A',customerId:'customer-a',recordId,tab:'drawings'}});
  for(const [id,expected] of [['collaboration-old-round','round-a'],['collaboration-project-level',''],['collaboration-other-project','round-a2'],['nonexistent-collaboration','round-a2'],['collaboration-invalid-round','']]){
   await mount(linkedFixture,null,linkedContext(id));
   assert.equal(tab().props.value,'drawings');
   switchTab('directory');assertContext(expected);reads(project);
   assert.notEqual(roundSelect().props.value,'round-b');
  }
  assert(nodes(roundSelect()).some(n=>n.type==='option'&&n.props.value===''&&text(n)==='项目整体'));
  chooseRound('round-a2');assertContext('round-a2');chooseRound('');assertContext();
  pass('deep links restore historical or project-wide scope while rejecting round IDs from another project');

  const followupFixture=structuredClone(fixture);
  followupFixture.followups=[
   {id:'linked-followup',projectId:'project-A',title:'Synthetic client followup',nextAction:'Confirm linked client feedback',followUpDate:'2026-10-10',ownerId:'owner-b',status:'waiting_customer'},
   {id:'closed-followup',projectId:'project-B',title:'Closed client action',followUpDate:'2026-10-01',ownerId:'owner-b',status:'completed'},
   {id:'unlinked-followup',projectId:'',title:'Unlinked action',followUpDate:'2026-10-01',status:'pending'}
  ];
  await mount(followupFixture);
  assert(nextAction().includes('Confirm linked client feedback'));
  assert(nextAction().includes('2026-10-10'));assert(nextAction().includes('Synthetic action owner B'));
  assert(!text(tableFor(model).props.rows).includes('Closed client action'));
  change(4,['Synthetic action owner B']);change(3,contains('linked client'));expectCodes(model,['A']);clear();
  openTasks();
  const linkedTable=nodes(section('关联客户跟进')).find(n=>n.type?.name==='CPTable');
  assert.deepEqual(linkedTable.props.recordTargets,[{collection:'followups',recordId:'linked-followup'}]);
  button({tree:linkedTable},'查看 / 更新跟进').props.onClick();render(model);
  const followupPanel=component('CustomerProjectFollowupPanel');
  assert.equal(followupPanel.props.initialFollowupId,'linked-followup');
  source.followups[0].nextAction='Updated linked client feedback';source.followups[0].followUpDate='2026-10-09';
  followupPanel.props.onDataChanged();await settle(model);
  testId(model,'customer-project-list-nav').props.onClick();await settle(model);
  assert(nextAction().includes('Updated linked client feedback'));
  assert(nextAction().includes('2026-10-09'));reads(project,project);
  change(7,['前期跟进中','待建立开发轮次']);expectCodes(model,['A','C','G','H']);
  pass('linked followups share date and owner, open the same source record, and refresh the parent without fetching finance');
  const sharedCustomerFixture=structuredClone(fixture);
  sharedCustomerFixture.teams=[
   {id:'team-a',name:'Synthetic custom development',active:true,customerIds:['customer-a'],salesMemberIds:['sales-a'],leaderIds:[],serviceMemberIds:['service-a']},
   {id:'team-b',name:'Synthetic stock business',active:true,customerIds:['customer-a'],salesMemberIds:['sales-b'],leaderIds:[],serviceMemberIds:['service-b']},
   {id:'team-unrelated',name:'Synthetic unrelated team',active:true,customerIds:['customer-b'],salesMemberIds:['sales-b'],leaderIds:[],serviceMemberIds:['service-b']}
  ];
  await mount(sharedCustomerFixture);button(model,'新建项目').props.onClick();render(model);
  const sharedForm=component('CPFormDialog').props.form;
  let values={...sharedForm.initial,customerId:'customer-a',teamId:'team-a',salesMemberId:'sales-a',serviceMemberIds:['service-a'],serviceReviewerId:'service-a',salesReviewerId:'sales-a'};
  const choices=key=>sharedForm.fields.find(field=>field.key===key).optionsFor(values).map(option=>option.value);
  assert.deepEqual(choices('teamId'),['team-a','team-b']);assert.deepEqual(choices('salesMemberId'),['sales-a']);assert.deepEqual(choices('serviceMemberIds'),['service-a']);
  assert(!sharedForm.fields.some(field=>['serviceReviewerId','salesReviewerId'].includes(field.key)));
  values=sharedForm.onFieldChange('teamId',{...values,teamId:'team-b'});
  assert.equal(values.salesMemberId,'');assert.deepEqual(values.serviceMemberIds,[]);assert.equal(values.serviceReviewerId,'');assert.equal(values.salesReviewerId,'');
  assert.deepEqual(choices('salesMemberId'),['sales-b']);assert.deepEqual(choices('serviceMemberIds'),['service-b']);
  values=sharedForm.onFieldChange('customerId',{...values,customerId:'customer-b'});assert.equal(values.teamId,'');assert.deepEqual(choices('teamId'),['team-unrelated']);
  Object.assign(sharedCustomerFixture.projects[0],{taskServiceReviewerMemberIds:['sales-a','service-a'],taskSalesReviewerMemberIds:['sales-a']});
  await mount(sharedCustomerFixture);openTasks();
  const tasks=component('CustomerProjectTaskTable').props;
  tasks.onEdit(tasks.tasks.find(row=>row.id==='task-a-next'));render(model);
  const taskForm=component('CPFormDialog').props.form;
  const reviewers=(key,ownerId)=>taskForm.fields.find(field=>field.key===key).optionsFor({...taskForm.initial,ownerId}).map(option=>option.value);
  assert.equal(taskForm.initial.projectId,'project-A');
  assert.deepEqual(reviewers('serviceReviewerId','owner-a'),['sales-a','service-a']);
  assert.deepEqual(reviewers('salesReviewerId','owner-a'),['sales-a']);
  assert.deepEqual(reviewers('serviceReviewerId','service-a'),['sales-a']);
  assert.deepEqual(reviewers('salesReviewerId','sales-a'),[]);
  reads(project);
  pass('teams constrain the project owners, team changes clear incompatible roles, and task-level reviewer lists exclude the assignee');
  const navigations=[];
  await mount(sharedCustomerFixture,{teamId:'team-a',changeTeam(){}},{onOpenProjectInTeam:(id,teamId)=>navigations.push({id,teamId})});
  const realRequest=globalThis.__projectFilterRequest;
  globalThis.__projectFilterRequest=async(action,values)=>action==='customer-project-save'?{item:{id:'new-project-b',teamId:'team-b'}}:realRequest(action,values);
  button(model,'新建项目').props.onClick();render(model);component('CPFormDialog').props.onSubmit({customerId:'customer-a',teamId:'team-b'});await settle(model);
  assert.deepEqual(navigations,[{id:'new-project-b',teamId:'team-b'}]);
  globalThis.__projectFilterRequest=realRequest;
  button(model,'我的客户跟进').props.onClick();render(model);component('CustomerProjectFollowupPanel').props.onOpenProject('promoted-project-b','team-b');await settle(model);
  assert.deepEqual(navigations.at(-1),{id:'promoted-project-b',teamId:'team-b'});
  pass('saving or promoting into another scoped group delegates the saved project ID and team together for navigation');

  return checks;
 }finally{
  if(model)unmount(model);
  for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
 }
}

await runCustomerProjectListFiltersUiTests();
