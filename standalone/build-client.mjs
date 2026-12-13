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
    plugins: [react()],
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
              {name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30},
              {name: 'vendor-ui', test: /node_modules[\\/](radix-ui|@radix-ui|@base-ui|lucide-react|sonner|cmdk|vaul)[\\/]/, priority: 20},
              {name: 'vendor-data', test: /node_modules[\\/](@tanstack|recharts|date-fns|zod)[\\/]/, priority: 15},
            ],
          },
        },
      },
    },
  });
  await writeClientManifest(outDir);
}

if (direct(import.meta.url)) await buildNative('client', buildClient);
