import {isBuiltin} from 'node:module';
import ts from 'typescript';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifyCustomerPriceBuildEvidence} from './customer-price-build-evidence.mjs';
import {archiveName,checkLayout,clientFile,evidence,modes,serverFiles} from '../deploy-tool/package.mjs';
import {API_VERSION,verifyClient,writeClientManifest} from '../standalone/frontend-release.mjs';

const allowedRoots = new Set(['lan-dist', 'node_modules', 'package.json', 'package-lock.json']);

export async function sha256(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

function inside(root, filename) {
  const relative = path.relative(root, filename);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export async function inventory(root) {
  root = await fs.realpath(root);
  const files = {};
  async function visit(folder, prefix = '') {
    for (const entry of (await fs.readdir(folder, {withFileTypes: true})).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const relative = prefix + entry.name;
      if (!prefix && relative === 'release.json') continue;
      if (!allowedRoots.has(relative.split('/')[0])) throw new Error('Unexpected package path: ' + relative);
      const filename = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) {
        const target = await fs.readlink(filename);
        if (!relative.startsWith('node_modules/') || path.isAbsolute(target) ||
            !inside(root, await fs.realpath(filename))) throw new Error('Unsafe package link: ' + relative);
        files[relative] = {type: 'symlink', target};
      } else if (entry.isDirectory()) {
        await visit(filename, relative + '/');
      } else if (entry.isFile()) {
        if (relative.startsWith('lan-dist/')) {
          const distPath = relative.slice('lan-dist/'.length);
          if (!serverFiles.has(distPath) && distPath !== evidence && !clientFile.test(distPath)) {
            throw new Error('Unexpected runtime file: ' + relative);
          }
        }
        files[relative] = {type: 'file', bytes: (await fs.stat(filename)).size, sha256: await sha256(filename)};
      } else throw new Error('Unsupported package entry: ' + relative);
    }
  }
  await visit(root);
  return files;
}

export async function verifyPackage(root, expected) {
  if (!(await fs.lstat(path.join(root, 'release.json'))).isFile()) throw new Error('Release manifest must be a regular file');
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'release.json'), 'utf8'));
  if (expected && JSON.stringify(expected) !== JSON.stringify(manifest)) throw Error('Release manifest mismatch');
  if (JSON.stringify(manifest.files) !== JSON.stringify(await inventory(root))) {
    throw new Error('Package integrity mismatch');
  }
  const mode = checkLayout(manifest);
  if (mode !== 'legacy' && manifest.apiVersion !== API_VERSION) throw Error('Incompatible API version');
  if (mode === 'frontend' || mode === 'combined') await verifyClient(path.join(root, 'lan-dist/client'));
  return manifest;
}

export async function syntheticClient(directory) {
  await fs.mkdir(directory);
  await fs.mkdir(path.join(directory, 'assets'));
  await fs.mkdir(path.join(directory, 'brand'));
  await fs.writeFile(path.join(directory, 'index.html'), '<script type="module" src="/assets/fixture-00000000.js"></script>');
  await fs.writeFile(path.join(directory, 'assets/fixture-00000000.js'), 'void 0;'.repeat(4096));
  await fs.writeFile(path.join(directory, 'brand/doon-eyewear-manufacturing.jpg'), 'synthetic');
  await writeClientManifest(directory);
}

export async function writeRuntimePackage(root, dist, stage) {
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(await fs.readFile(path.join(root, 'package-lock.json'), 'utf8'));
  const dependencies = {}, packages = {};
  for (const name of serverFiles) {
    const source = await fs.readFile(path.join(dist, name), 'utf8');
    for (const {fileName} of ts.preProcessFile(source, true, true).importedFiles) {
      if (fileName.startsWith('.') || isBuiltin(fileName)) continue;
      const id = fileName.split('/').slice(0, fileName.startsWith('@') ? 2 : 1).join('/');
      const key = 'node_modules/' + id, pinned = lock.packages[key];
      if (!Object.hasOwn(pkg.dependencies, id) || !pinned?.integrity || lock.packages[''].dependencies[id] !== pkg.dependencies[id])
        throw Error('Unpinned runtime import ' + id);
      if (pinned.dependencies || pinned.peerDependencies || pinned.optionalDependencies)
        throw Error('Review the runtime dependency tree for ' + id);
      dependencies[id] = pkg.dependencies[id];
      packages[key] = pinned;
    }
  }
  const {name, version, engines} = pkg;
  const runtime = {name, version, engines, dependencies};
  const save = (file, value) => fs.writeFile(path.join(stage, file), JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
  await save('package.json', {...runtime, private:true, type:'module'});
  await save('package-lock.json', {name, version, lockfileVersion:lock.lockfileVersion, requires:true, packages:{'':runtime, ...packages}});
}

async function main() {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Package on the Linux x64 CI runner');
  const mode = process.env.DOON_RELEASE_MODE || 'combined';
  if (!modes.includes(mode)) throw Error('Expected combined, frontend or backend');
  const testScope = process.env.DOON_NATIVE_TEST_SCOPE || 'full';
  if (!['modules','full'].includes(testScope)) throw Error('Expected DOON_NATIVE_TEST_SCOPE=modules or full');
  const root = process.cwd();
  const buildDir = path.resolve(process.env.DOON_BUILD_DIR || '');
  const testRoot = await fs.realpath(path.join(root, 'test-output'));
  if (!inside(testRoot, await fs.realpath(buildDir))) throw new Error('DOON_BUILD_DIR must be inside test-output');
  const proof = await verifyCustomerPriceBuildEvidence(buildDir);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Invalid source commit');
  const changes = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {encoding: 'utf8'});
  if (changes.trim()) throw new Error('Packaging requires a clean checkout');
  const output = path.join(testRoot, 'native-release');
  await fs.mkdir(output);
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'doon-native-package-'));
  const stage = path.join(temporary, 'stage');
  const extracted = path.join(temporary, 'extracted');
  const run = (command, args, options = {}) => execFileSync(command, args, {cwd: root, stdio: 'inherit', ...options});
  try {
    await fs.mkdir(stage);
    await fs.cp(buildDir, path.join(stage, 'lan-dist'), {recursive: true});
    await inventory(stage);
    if (mode !== 'frontend') {
      await writeRuntimePackage(root, buildDir, stage);
      run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd: stage});
    }
    const manifest = {
      format: 'doon-native-release-v2', mode, testScope, apiVersion: API_VERSION,
      commit,
      builtAt: new Date().toISOString(),
      platform: 'linux', architecture: 'x64', nodeVersion: process.version,
      runner: 'ubuntu-22.04',
      sourceBuildManifestSha256: proof.manifestSha256,
      runId: process.env.GITHUB_RUN_ID || null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT || null,
      entrypoint: mode === 'frontend' ? 'lan-dist/client/index.html' : 'lan-dist/server.mjs',
      deploymentApproved: false,
      files: await inventory(stage),
    };
    checkLayout(manifest);
    await fs.writeFile(path.join(stage, 'release.json'), JSON.stringify(manifest, null, 2) + '\n');
    const name = archiveName(manifest);
    const archive = path.join(output, name);
    run('tar', ['-czf', archive, '-C', stage, '.']);
    await fs.mkdir(extracted);
    run('tar', ['-xzf', archive, '-C', extracted]);
    await verifyPackage(extracted, manifest);
    const dist = path.join(extracted, 'lan-dist'), env = {...process.env, DOON_BUILD_DIR: dist, DOON_NATIVE_TEST_SCOPE: testScope};
    delete env.DOON_FRONTEND_RELEASE_DIR;
    if (mode !== 'combined') {
      const client = mode === 'frontend' ? path.join(dist, 'client') : path.join(temporary, 'fixture');
      if (mode === 'backend') await syntheticClient(client);
      env.DOON_FRONTEND_RELEASE_DIR = path.join(temporary, 'preview');
      await fs.mkdir(env.DOON_FRONTEND_RELEASE_DIR);
      const publisher = mode === 'frontend' ? 'standalone/frontend-release.mjs' : path.join(dist, 'frontend-release.mjs');
      run(process.execPath, [publisher, 'publish', '--root', env.DOON_FRONTEND_RELEASE_DIR, '--version', 'ci-test', '--client-dir', client], {env});
    }
    const started = performance.now();
    if (mode !== 'frontend') run(process.execPath, ['standalone/test.mjs'], {env});
    const checks = mode === 'frontend' ? 'Static assets and isolated publication verified.' :
      'Extracted runtime passed synthetic HTTP ' + (testScope === 'modules' ? 'smoke checks' : 'regression tests') + ' in ' + Math.round(performance.now() - started) + ' ms.';
    await verifyPackage(extracted, manifest);
    await fs.copyFile(path.join(stage, 'release.json'), path.join(output, 'release.json'));
    await fs.writeFile(path.join(output, 'SHA256SUMS'), `${await sha256(archive)}  ${name}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,
      `## Validated ${mode} package\n\nCommit \`${commit}\` on Linux x64, Node ${process.version}. Test scope ${testScope}.\n\n${checks} No deployment performed.\n`);
    console.log('Validated package: ' + name);
  } finally {
    const resolved = await fs.realpath(temporary);
    const tempRoot = await fs.realpath(os.tmpdir());
    if (!inside(tempRoot, resolved) || !path.basename(resolved).startsWith('doon-native-package-')) throw new Error('Unsafe cleanup path');
    await fs.rm(resolved, {recursive: true, force: true});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
