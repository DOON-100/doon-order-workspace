import {buildNative, direct} from './build-output.mjs';
import path from 'node:path';
import {writeClientManifest} from './frontend-release.mjs';
import react from '@vitejs/plugin-react';
import {build as viteBuild} from 'vite';

export async function buildClient({root, out}) {
  const outDir = path.join(out, 'client');
  await viteBuild({
    configFile: false,
    root: path.join(root, 'standalone'),
    plugins: [react(), {
      name: 'preload-native-runtime',
      transformIndexHtml(html, {bundle}) {
        // 登录页和工作区共用的依赖随 HTML 下载，不预取未打开的业务页面。
        return Object.values(bundle ?? {}).filter(file => file.type === 'chunk' &&
          ['main','vendor-react','vendor-ui','vendor-data','controls'].includes(file.name))
          .map(file => ({tag:'link',injectTo:'head',attrs:{rel:'modulepreload',crossorigin:true,href:'/'+file.fileName}}));
      },
    }],
    resolve: {alias: {'@': root}},
    publicDir: path.join(root, 'public'),
    css: {postcss: path.join(root, 'postcss.config.mjs')},
    build: {
      outDir,
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // 同一阶段总是一起请求的公共依赖合并，页面和编辑器仍按入口拆分。
              {name: 'session', test: /[\\/](?:app[\\/](?:workspace-(?:start|request|read-queue)|customer-directory-start|business-team-client)|lib[\\/](?:engineering-drawing-todos|domain|fixed-data-tools-access|handoff-navigation|mes-admin-pages)|standalone[\\/](?:auth-client|session-start|personnel))\.(?:ts|mjs)$/, priority: 14},
              {name: 'controls', test: /[\\/](?:app[\\/](?:ui|ui-feedback|excel-table|business-followup-panel|workspace-routes)|components[\\/](?:company-logo|ui[\\/](?:alert-dialog|button|input|label|popover|select|table)))\.tsx?$/, priority: 13},
              {name: 'workspace-core', test: /[\\/](?:app[\\/](?:workspace|business-team-context|access-notice)|components[\\/]ui[\\/](?:card|dialog|dropdown-menu|progress|sidebar)|lib[\\/](?:ledger|business-date|losses|departments|pmc|production-planning|supplier-workspace))\.tsx?$/, priority: 12},
              {name: 'personal-tasks', test: /[\\/]app[\\/](?:project-collaboration-panel|customer-project-personal-panel)\.tsx$/, priority: 11},
              {name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30},
              {name: 'vendor-ui', test: /node_modules[\\/](radix-ui|@radix-ui|@base-ui|lucide-react|sonner|cmdk|vaul)[\\/]/, priority: 20},
              {name: 'vendor-data', test: /node_modules[\\/]@tanstack[\\/]/, priority: 15},
            ],
          },
        },
      },
    },
  });
  await writeClientManifest(outDir);
}

if (direct(import.meta.url)) await buildNative('client', buildClient);
