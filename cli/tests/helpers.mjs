import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {StateStore} from '../dist/state.js';

export const root = fileURLToPath(new URL('../../', import.meta.url));
const generated=new Set();
process.on('beforeExit',()=>{
  if(!generated.size)return;
  const targets=[...generated];generated.clear();
  Promise.all(targets.map(async directory=>{
    const base=path.resolve(root,'test-output'),target=path.resolve(directory);
    if(path.dirname(target)!==base||!path.basename(target).startsWith('cli-test-'))throw Error('Unsafe generated fixture cleanup');
    await fs.rm(target,{recursive:true,force:true});
  })).catch(()=>{process.stderr.write('Failed to remove generated CLI test fixtures.\n');process.exitCode=1;});
});
export async function temporary() {
  const base = path.join(root, 'test-output'); await fs.mkdir(base, {recursive: true});
  const directory=await fs.mkdtemp(path.join(base,'cli-test-'));generated.add(directory);return directory;
}
export function testCodec() {
  const values = new Map();
  return {async protect(text) { const id = randomUUID(); values.set(id, text); return id; }, async unprotect(id) { if (!values.has(id)) throw Error('Invalid synthetic vault entry'); return values.get(id); }};
}
export async function store() { return new StateStore(await temporary(), testCodec()); }
export const user = {username: 'synthetic', role: 'viewer', personnelType: 'internal', mustChange: false, identity: {id: 'synthetic_member', name: 'Synthetic Employee', email: 'synthetic@example.test'}};
export const token = 'X'.repeat(43);
export const signed = (value = user, secure = true) => Response.json({user: value}, {headers: {'Set-Cookie': `${secure ? 'doon_employee_session' : 'doon_session'}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure ? '; Secure' : ''}`}});
export const cliSigned = (value = user, secure = true) => Response.json({user: value, sessionPolicy: {kind: 'cli', maxAgeSeconds: 7776000, idleTimeoutSeconds: null}}, {headers: {'Set-Cookie': `${secure ? 'doon_employee_cli_session' : 'doon_cli_session'}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000${secure ? '; Secure' : ''}`}});
export const session = origin => ({origin, cookie: `${origin.startsWith('https:') ? 'doon_employee_session' : 'doon_session'}=${token}`, expiresAt: Date.now() + 3600000});

export function withFixtureDatabase(file, work) {
  const db = new DatabaseSync(file, {timeout: 5000});
  try { return work(db); } finally { db.close(); }
}

export async function stageNativeRuntime(target, builtRuntime) {
  const source = builtRuntime ?? path.join(root, 'standalone');
  const modules = ['runtime', 'ie-mail', 'auth', 'personnel', 'server', 'cli-audit', 'supplier-gateway',
    'employee-gateway', 'agent-schedules', 'supplier-catalog-job', 'fixed-scheduler', 'fixed-schedule',
    'kingdee-pending-job', 'integration-settings', 'integration-vault', 'mes-dashboard-job', 'deepseek-config'];
  await fs.mkdir(path.join(target, 'client'), {recursive: true});
  if (builtRuntime) modules.push('workspace-api', 'mes-configuration');
  else await build({absWorkingDir:root, entryPoints:['lib/mes-dashboard-config.ts'],
    outfile:path.join(target, 'mes-configuration.mjs'), bundle:true, format:'esm', platform:'node', alias:{'@':root}});
  for (const name of modules) await fs.copyFile(path.join(source, name + '.mjs'), path.join(target, name + '.mjs'));
  await fs.cp(path.join(source, 'schedule-engine'), path.join(target, 'schedule-engine'), {recursive: true});
}
