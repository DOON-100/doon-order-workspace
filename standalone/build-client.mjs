import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import react from '@vitejs/plugin-react';
import {build as viteBuild} from 'vite';

export function buildStandaloneClient({root, outDir}) {
  return viteBuild({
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
}

function inside(parent, target) {
  const relative = path.relative(parent, target);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function main() {
  const [, , option, destination, ...extra] = process.argv;
  if (option !== '--out-dir' || !destination || extra.length) {
    throw new Error('用法：node standalone/build-client.mjs --out-dir test-output/<新目录>');
  }
  const root = await fs.realpath(process.cwd());
  const testRoot = path.join(root, 'test-output');
  const requested = path.resolve(root, destination);
  if (!inside(testRoot, requested)) throw new Error('前端构建目录必须位于 test-output 内。');

  await fs.mkdir(testRoot, {recursive: true});
  if (path.relative(testRoot, await fs.realpath(testRoot))) throw new Error('test-output 不能重定向到其他目录。');
  const parent = await fs.realpath(path.dirname(requested));
  if (path.relative(testRoot, parent) && !inside(testRoot, parent)) {
    throw new Error('前端构建目录必须位于 test-output 内。');
  }
  const outDir = path.join(parent, path.basename(requested));
  await fs.mkdir(outDir);
  await buildStandaloneClient({root, outDir});
  console.log('独立前端构建完成：' + outDir);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
