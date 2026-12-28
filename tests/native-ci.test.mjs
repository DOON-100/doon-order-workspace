import assert from 'node:assert/strict';
import {test} from 'node:test';
import {existsSync, readFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {changedFiles, commandsFor, plan, previousRun, selectTests, suites} from '../scripts/native-ci.mjs';

const env = {GITHUB_REF_NAME:'main', GITHUB_RUN_ID:'15', GITHUB_REPOSITORY:'example/synthetic', DOON_RELEASE_MODE:'frontend'};
const run = {id:14, head_repository:{full_name:env.GITHUB_REPOSITORY}, head_branch:'main', event:'workflow_dispatch',
  conclusion:'success', head_sha:'a'.repeat(40), display_title:'Native release v2 / frontend'};

test('只采用同源、同分支、有相应产物的成功运行', () => {
  for (const delta of [{id:15}, {head_branch:'other'}, {head_repository:null}, {conclusion:'failure'}, {event:'push'},
    {head_sha:'bad'}, {display_title:'Native middle-platform CI'}, {display_title:'Native release v2 / backend'}]) {
    assert.equal(previousRun([{...run,...delta}],env),undefined);
  }
  const combined={...run,display_title:'Native release v2 / combined'};
  for (const mode of ['combined','backend','frontend']) {
    assert.equal(previousRun([combined],{...env,DOON_RELEASE_MODE:mode}),run.head_sha);
  }
  assert.equal(previousRun([run],{...env,DOON_RELEASE_MODE:'combined'}),undefined);
  assert.equal(previousRun([run],env),run.head_sha);
});

test('按整个提交区间选择模块，重命名不会漏测旧模块，拒绝倒序基线', () => {
  const dir=mkdtempSync(path.join(tmpdir(),'native-plan-'));
  const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
  const commit=()=>{
    git('add','-A');
    git('-c','user.name=fixture','-c','user.email=fixture@users.noreply.github.com','-c','commit.gpgsign=false','commit','-qm','fixture');
    return git('rev-parse','HEAD');
  };
  const previous=process.cwd();
  try {
    git('init','-q');
    writeFileSync(path.join(dir,'original'),'A');
    const base=commit();
    git('mv','original','renamed');
    commit();
    writeFileSync(path.join(dir,'new'),'B');
    const head=commit();
    process.chdir(dir);
    assert.deepEqual(changedFiles(base,head),['new','original','renamed']);
    assert.throws(()=>changedFiles(head,base));
    assert.throws(()=>changedFiles('invalid',head));
  } finally {
    process.chdir(previous);
    rmSync(dir,{recursive:true,force:true});
  }
});

test('单一域、交叉依赖、两域并集与测试文件变动', () => {
  assert.deepEqual(selectTests(['app/styles/mes-dashboard.css','lib/mes-dashboard-api.ts','tests/mes-dashboard.mjs']).modules,['mes']);
  assert.deepEqual(selectTests(['lib/pmc-accessory-sync.ts']).modules,['mes','planning']);
  assert.deepEqual(selectTests(['lib/mes-pmc-metrics.ts']).modules,['mes','planning']);
  assert.deepEqual(selectTests(['app/excel-clipboard.ts']).modules,['quotes','sales']);
  assert.deepEqual(selectTests(['app/customer-followup-queue.tsx','app/customer-directory-shared.tsx']).modules,['projects','service']);
  assert.deepEqual(selectTests(['app/customer-directory-panel.tsx','app/customer-dossier-panel.tsx']).modules,['service']);
  assert.deepEqual(selectTests(['lib/customer-project-finance-api.ts']).modules,['projects','receivables']);
  assert.deepEqual(selectTests(['app/styles/purchase.css','lib/pmc.ts','README.md']).modules,['planning','purchasing']);
  assert.deepEqual(selectTests(['app/ar-history-maintenance-panel.tsx']).modules,['receivables']);
  assert.deepEqual(selectTests(['app/engineering-drawing-panel.tsx']).modules,['engineering']);
  assert.deepEqual(selectTests(['app/quote-tasks-panel.tsx','app/quote-request-shared.tsx']).modules,['quotes']);
  assert.deepEqual(selectTests(['lib/customer-srm-history-api.ts','lib/customer-rfq-history.ts','tests/cases/quotes/srm-cases.mjs','tests/customer-rfq-history.mjs']).modules,['quotes']);
  assert.equal(selectTests(['app/ie-desk-access.ts']).scope,'full');
  assert.deepEqual(selectTests(['lib/customer-quote-engineering-api.ts','app/customer-quote-engineering-panel.tsx','tests/customer-quote-engineering.mjs']).modules,['quotes']);
  assert.deepEqual(selectTests(['tests/ie-desk-access.mjs','tests/ie-desk-entry.mjs']).modules,['quotes']);
  assert.deepEqual(selectTests(['docs/development/native-ci.md','docs/cli/cli-employee-guide.txt','docs/mes/mes-dashboard-metrics-spec.md']).modules,[]);
  assert.deepEqual(selectTests(['lib/sales-order-entry-api.ts','docs/api-inventory/workspace-endpoints.json','docs/api-inventory/department-tools.json']).modules,['sales']);
  assert.equal(selectTests(['docs/api-inventory/department-mapping.json']).scope,'full');
  assert.deepEqual(selectTests(['tests/cases/projects/customer-project-recycle-cases.mjs','app/styles/ie-quotes.css']).modules,['projects','quotes']);
  assert.deepEqual(selectTests(['tests/cases/purchasing/kingdee-readonly-cases.mjs']).modules,['purchasing']);
  assert.equal(selectTests([]).scope,'modules');
});

test('销售开单界面、接口、草稿和三单导出在销售模块及完整回归中均有覆盖', () => {
  const tests = ['sales-order-entry','sales-order-entry-api','sales-entry-drafts'];
  const full = readFileSync('tests/run.mjs','utf8');
  const commands = commandsFor(['sales']).map(([path])=>path);
  for (const id of tests) {
    assert.ok(commands.includes('tests/'+id+'.mjs'));
    assert.ok(full.includes("await import('./"+id+".mjs')"));
  }
  for (const file of ['app/sales-order-entry-panel.tsx','app/sales-order-entry-sync.tsx','app/styles/sales-order-entry.css',
    'app/sales-order-entry-live.tsx','app/sales-order-entry-page.ts','app/sales-order-entry-personal-sync.ts',
    'lib/sales-entry-draft-live.ts','lib/sales-entry-draft-page.ts','lib/sales-entry-draft-rules.ts',
    'lib/sales-order-entry-api.ts','lib/sales-entry-draft-api.ts','lib/sales-entry-draft-cells.ts',
    'lib/sales-order-translate.ts','lib/sales-order-workbooks.ts',
    'lib/sales-order-kingdee-fields.ts','lib/kingdee-sales-template.ts',...tests.map(id=>'tests/'+id+'.mjs')]) {
    assert.deepEqual(selectTests([file]).modules,['sales'],file);
  }
});

test('公共、安全敏感、未知路径和三域以上均升级全量', () => {
  for (const file of ['app/globals.css','app/api/workspace/[action]/route.ts','lib/ar-module-access.ts',
    'components/ui/button.tsx','app/dashboard-grid.tsx','standalone/server.mjs','lib/domain.ts',
    'drizzle/0005.sql','package-lock.json','tests/run.mjs','lib/new-feature.ts','scripts/native-ci.mjs',
    'app/styles/excel-table.css','app/styles/mes-unexpected.ts','tests/helpers/domain-cases.mjs',
    'tests/cases/quotes/unregistered-cases.mjs','tests/cases/constructor/unknown-cases.mjs',
    'tests/pmc-cases.mjs','lib/kingdee-pending-scope.ts','.github/workflows/native-ci.yml'])
    assert.equal(selectTests([file]).scope,'full',file);
  assert.equal(selectTests(['lib/pmc.ts','app/styles/mes-dashboard.css','lib/ie-quotes.ts']).scope,'full');
});

test('所有已登记命令可定位且无任意命令入口', () => {
  assert.throws(()=>commandsFor(['__proto__']));
  assert.throws(()=>commandsFor(['../../other']));
  assert.deepEqual(commandsFor(['mes','mes']),commandsFor(['mes']));
  for (const key of Object.keys(suites)) {
    assert.ok(commandsFor([key]).length);
    for (const [file] of commandsFor([key])) assert.ok(existsSync(file),file);
  }
  const workflow=readFileSync('.github/workflows/native-ci.yml','utf8');
  assert.ok(workflow.includes('run-name: Native release v2 / ${{ inputs.mode }}'));
  assert.match(workflow,/default: auto/);
  assert.match(workflow,/DOON_NATIVE_TEST_SCOPE: \$\{\{ steps\.plan\.outputs\.scope \}\}/);
});

test('自动计划使用完整基线，手动全量不请求历史，读取异常自动扩大范围',async () => {
  const context={...env,GITHUB_REF_TYPE:'branch',GITHUB_SHA:'b'.repeat(40),GITHUB_API_URL:'https://synthetic.invalid',GITHUB_TOKEN:'synthetic',TEST_POLICY:'auto'};
  let calls=0;
  const request=async url=>{
    calls++;
    assert.equal(url.searchParams.get('branch'),'main');
    assert.equal(url.searchParams.get('status'),'success');
    return {ok:true,json:async()=>({workflow_runs:[run]})};
  };
  const result=await plan(context,request,(base,head)=>{
    assert.equal(base,run.head_sha);
    assert.equal(head,context.GITHUB_SHA);
    return ['lib/mes-dashboard.ts','app/mes-dashboard-panel.tsx'];
  });
  assert.deepEqual(result.modules,['mes']);
  assert.equal(result.count,2);
  assert.equal((await plan({...context,TEST_POLICY:'full'},request)).scope,'full');
  assert.equal(calls,1);
  assert.equal((await plan(context,async()=>({ok:false}))).scope,'full');
  assert.equal((await plan(context,request,()=>{throw Error('missing')})).scope,'full');
  assert.equal((await plan({...context,GITHUB_TOKEN:''},request)).scope,'full');
});
