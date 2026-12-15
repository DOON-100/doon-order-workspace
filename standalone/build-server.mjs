import {build} from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import {buildNative, direct} from './build-output.mjs';

const entries = {
  'workspace-api': 'standalone/workspace-api-entry.ts',
  'mes-configuration': 'lib/mes-dashboard-config.ts',
  'supplier-catalog-worker': 'lib/kingdee-supplier-catalog.ts',
  'kingdee-pending-worker': 'lib/kingdee-pending-worker.ts',
  'agent-schedules': 'standalone/agent-schedules.mjs',
};
const bindings = {
  name: 'standalone-bindings',
  setup(b) {
    b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/}, () => ({path:'./runtime.mjs', external:true}));
  },
};
const runtime = ['runtime','ie-mail','auth','personnel','server','manage','frontend-release','cli-audit',
  'supplier-gateway','employee-gateway','supplier-catalog-job','kingdee-pending-job','fixed-scheduler',
  'fixed-schedule','mes-dashboard-job','mes-config-check','deepseek-config','integration-settings','integration-vault'];

export async function buildServer({root, out}) {
  await build({entryPoints:entries, outdir:out, outExtension:{'.js':'.mjs'}, bundle:true,
    format:'esm', platform:'node', packages:'external', alias:{'@':root}, plugins:[bindings]});
  for (const name of runtime) {
    await fs.copyFile(path.join(root, 'standalone', name + '.mjs'), path.join(out, name + '.mjs'));
  }
}

if (direct(import.meta.url)) await buildNative('server', buildServer);
