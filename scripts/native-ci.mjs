import {execFileSync} from 'node:child_process';
import {appendFileSync, mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {domainCases} from '../tests/helpers/domain-cases.mjs';

export const suites = {
  mes: ['mes-dashboard-history', 'mes-dashboard', 'mes-dashboard-analytics', 'mes-admin-query', 'pmc-accessories'],
  receivables: ['ar-module-access', 'ar-ledger-foundation', 'ar-workspace-cases', 'ar-record-guards', 'ar-master-ledger', 'ar-invoice-ledger', 'ar-pi-statements', 'ar-order-pi', 'ar-order-pi-payments', 'ar-order-pi-due', 'ar-customer-profiles', 'ar-field-options', 'ar-legacy-pi', 'collection-matching', 'collection-workspace', 'payment-terms'],
  purchasing: ['run-domain purchase', 'purchase-change', 'kingdee-pending-dashboard', 'kingdee-pending-details-ui', 'kingdee-sync'],
  planning: ['run-domain pmc', 'production-planning', 'planning-control', 'process-change', 'production-history-access'],
  materials: ['run-domain materials'],
  projects: ['run-domain projects', 'customer-project-followup-cases', 'customer-project-list-filters', 'customer-project-list-filters-ui', 'customer-project-navigation', 'customer-project-personal', 'customer-project-trash-workflow', 'customer-project-attachment-preview-ui', 'customer-project-attachment-upload-ui'],
  engineering: ['run-domain engineering', 'drawing-deadline', 'original-file-preview-dialog', 'pdf-original-preview'],
  quotes: ['run-ie', 'ie-legacy-workbook', 'ie-desk-access', 'ie-desk-entry', 'ie-supplier-lookup', 'customer-quote-template-cases', 'customer-quote-write-grants', 'customer-service-quote-readonly', 'quote-request-cases', 'ie-quote-selection', 'ie-source-formula', 'customer-price-archive-ui', 'customer-rfq-history', 'customer-quote-engineering'],
  suppliers: ['supplier-import', 'supplier-operations', 'supplier-workspace', 'supplier-workspace-preservation', 'kingdee-supplier-catalog', 'kingdee-supplier-catalog-ui'],
  service: ['service-order-customer-keys', 'customer-directory', 'customer-master-scope', 'customer-workflow-tasks-ui', 'customer-workflow', 'customer-workflow-json', 'customer-workflow-quote-files', 'customer-workflow-tasks', 'unified-communication'],
  collaboration: ['business-followup', 'handoff-business', 'handoff-audit-isolation', 'project-collaboration-ui'],
  finished: ['finished-supplier', 'finished-department-ui'],
  sales: ['sales-order-entry', 'sales-order-entry-api', 'sales-entry-drafts', 'sales-order-sources-cases', 'sales-color-fields', 'kingdee-sales-cases', 'kingdee-sales-source-import'],
  outsourcing: ['metal-outsourcing-cases', 'metal-statement-reconciliation', 'outsourcing-catalog-cases', 'outsourcing-workbook-cases', 'outsourcing-workspace'],
  tools: ['fixed-data-tools', 'fixed-tool-fees', 'fixed-tool-workbook', 'fixed-schedule'],
};

const areas = {
  mes: /^mes-/,
  receivables: /^(ar-|collection-|payment-)/,
  purchasing: /^(purchase(?:s|-|$)|kingdee-(pending|sync|readonly))/,
  planning: /^(pmc(?:-|$)|planning-control|production-planning|process-change)/,
  materials: /^acetate-/,
  projects: /^(simple-customer-projects|customer-project)/,
  engineering: /^(engineering-(drawing|sop)|drawing-deadline)/,
  quotes: /^(ie-|customer-(quote|price|srm-|rfq-)|quote-request|quote-tasks-panel$|excel-clipboard$)/,
  suppliers: /^(supplier-(import|operations|workspace)|kingdee-supplier)/,
  service: /^(customer-(workflow|directory|dossier|followup-queue)|unified-communication|service-(followup|workspace|order))/,
  collaboration: /^(business-followup|project-collaboration|handoff-business)/,
  finished: /^finished-(supplier|department)/,
  sales: /^(sales-(color|order|entry-draft)|kingdee-sales|excel-clipboard$)/,
  outsourcing: /^(metal-(outsourcing|statement)|outsourcing-)/,
  tools: /^fixed-(data-tools|tool-)/,
};
const full = reason => ({scope:'full', modules:[], reason});

export function selectTests(files) {
  const selected = new Set();
  for (const file of files) {
    if (/^(?:docs\/.*\.(?:md|txt)|docs\/api-inventory\/(?:workspace-endpoints|department-tools)\.json|README\.md|AGENTS\.md)$/.test(file)) continue;
    const testCase = /^tests\/cases\/([a-z]+)\/([a-z0-9-]+)-cases\.mjs$/.exec(file);
    if (testCase) {
      const [, domain, name] = testCase;
      if (!Object.hasOwn(domainCases, domain) || !domainCases[domain].includes(name))
        return full('该用例尚未纳入模块测试');
      selected.add(domain);
      continue;
    }
    if (/^tests\/[^/]+\.mjs$/.test(file)) {
      const id = file.slice(6, -4);
      const matches = Object.keys(suites).filter(key => suites[key].includes(id));
      if (!matches.length) return full('测试入口或共用夹具发生变化');
      matches.forEach(key => selected.add(key));
      continue;
    }
    const name = /^(?:app|lib)\/([a-z0-9-]+)\.(?:ts|tsx|css)$/.exec(file)?.[1]
      ?? /^app\/styles\/([a-z0-9-]+)\.css$/.exec(file)?.[1];
    if (!name || /(?:^|-)(?:auth|access|scope|policy|permission|permissions|authorization|identity|guards?)(?:-|$)/.test(name))
      return full('涉及公共入口、权限、基础设施或模块目录以外的文件');
    const matches = Object.keys(areas).filter(key => areas[key].test(name));
    if (!matches.length) return full('公共代码或尚未登记模块');
    matches.forEach(key => selected.add(key));
    if (name.startsWith('pmc-accessor')) selected.add('mes');
    if (name === 'mes-pmc-metrics') selected.add('planning');
    if (name === 'customer-followup-queue') selected.add('projects');
    if (name.startsWith('customer-project-finance')) selected.add('receivables');
    if (name.startsWith('ie-quote-handoff')) selected.add('engineering');
  }
  if (selected.size > 2) return full('跨三个或更多模块');
  return {scope:'modules', modules:[...selected].sort(), reason:selected.size ? '命中已登记模块' : '没有业务源码变化，保留版本和成品检查'};
}

const sha = value => /^[0-9a-f]{40}$/.test(value);
export function previousRun(runs, env) {
  const allowed = new Set([env.DOON_RELEASE_MODE, 'combined']);
  return runs.find(run =>
    run.conclusion === 'success' && run.event === 'workflow_dispatch' &&
    run.head_branch === env.GITHUB_REF_NAME && run.head_repository?.full_name === env.GITHUB_REPOSITORY &&
    String(run.id) !== env.GITHUB_RUN_ID && sha(run.head_sha) &&
    [...allowed].some(mode => run.display_title === 'Native release v2 / ' + mode)
  )?.head_sha;
}

function git(...args) {
  return execFileSync('git', args, {encoding:'utf8', stdio:['ignore','pipe','pipe']});
}

export function changedFiles(base, head) {
  if (!sha(base) || !sha(head)) throw Error('无效的基线或目标版本');
  git('merge-base', '--is-ancestor', base, head);
  return git('diff', '--no-renames', '--name-only', '-z', base, head, '--').split('\0').filter(Boolean);
}

export async function plan(env, request = fetch, compare = changedFiles) {
  if (env.TEST_POLICY !== 'auto') return full('指定全量或未选择自动判断');
  if (env.GITHUB_REF_TYPE !== 'branch' || !env.GITHUB_TOKEN) return full('没有可验证的分支或读取权限');
  try {
    const url = new URL(env.GITHUB_API_URL + '/repos/' + env.GITHUB_REPOSITORY + '/actions/workflows/native-ci.yml/runs');
    url.search = new URLSearchParams({branch:env.GITHUB_REF_NAME, event:'workflow_dispatch', status:'success', per_page:'100'});
    const response = await request(url, {headers:{Authorization:'Bearer '+env.GITHUB_TOKEN}, signal:AbortSignal.timeout(12000), redirect:'error'});
    if (!response.ok) return full('不能核验历史构建');
    const base = previousRun((await response.json()).workflow_runs, env);
    if (!base) return full('没有同分支、同类包或联合包的成功基线');
    const files = compare(base, env.GITHUB_SHA);
    return {...selectTests(files), base, count:files.length};
  } catch {
    return full('基线不可达、历史不足或对比失败');
  }
}

export function commandsFor(names) {
  const list = names.flatMap(name => {
    if (!Object.hasOwn(suites, name)) throw Error('无效模块 ' + name);
    return suites[name];
  });
  return [...new Set(list)].map(command => {
    const [test, ...args] = command.split(' ');
    return ['tests/' + test + '.mjs', ...args];
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const env = process.env;
  if (process.argv[2] === 'plan') {
    const result = await plan(env);
    const modules = result.modules.join(',');
    const summary = [
      '## 本次发版测试', '', '- 范围 ' + result.scope + ' · ' + result.reason,
      '- 模块 ' + (modules || (result.scope === 'full' ? '全部' : '仅基础校验')),
      ...(result.base ? ['- 比较 '+result.base.slice(0,12)+' 到 '+env.GITHUB_SHA.slice(0,12)+'，共 '+result.count+' 个文件'] : []),
      ...commandsFor(result.modules).map(command => '- node ' + command.join(' ')), '',
    ].join('\n');
    console.log(summary);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, 'scope='+result.scope+'\nmodules='+(modules || 'none')+'\n');
  } else if (process.argv[2] === 'run') {
    const names = env.DOON_TEST_MODULES;
    const commands = env.DOON_NATIVE_TEST_SCOPE === 'modules' && names
      ? commandsFor(names === 'none' ? [] : names.split(','))
      : [['tests/run.mjs']];
    mkdirSync('test-output', {recursive:true});
    for (const args of commands) {
      console.log('node ' + args.join(' '));
      execFileSync(process.execPath, args, {stdio:'inherit', windowsHide:true});
    }
  } else throw Error('使用 plan 或 run');
}
