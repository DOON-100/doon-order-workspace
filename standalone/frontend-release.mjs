import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

export const API_VERSION = 7;
const here = fileURLToPath(import.meta.url);
const runtime = path.dirname(here);
const bundled = path.join(runtime, 'client');
const clientManifest = 'frontend-build.json';
const releaseManifest = 'frontend-release.json';
const validVersion = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
const asset = /^assets\/[\w-][\w.-]*-[\w-]{8,}\.(?:js|css|wasm)$/;
const brand = /^brand\/[\w-]+\.(?:svg|png|jpg|jpeg)$/;
const artifact = name => name === 'index.html' || asset.test(name) || brand.test(name);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const missing = error => { if (error.code !== 'ENOENT') throw error; };
const writeJson = (filename, data) => fs.writeFile(filename, JSON.stringify(data) + '\n', {flag:'wx'});

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

async function directory(folder, create = false) {
  if (create) await fs.mkdir(folder).catch(error => { if (error.code !== 'EEXIST') throw error; });
  if (!(await fs.lstat(folder)).isDirectory() || path.relative(folder, await fs.realpath(folder))) throw Error('前端目录不能包含重定向。');
  return folder;
}

async function plainFile(filename, limit = Infinity) {
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.size > limit || path.relative(filename, await fs.realpath(filename))) throw Error('前端文件无效。');
  return filename;
}

async function readJson(filename, limit) {
  const item = JSON.parse(await fs.readFile(await plainFile(filename, limit), 'utf8'));
  if (item?.apiVersion !== API_VERSION) throw Error('前端与后端 API 版本不兼容。');
  return item;
}

function verifyEntry(html, files) {
  const refs = [...html.matchAll(/(?:src|href)="\/(assets|brand)\/([^"<>]+)"/g)].map(m => m[1] + '/' + m[2]);
  if (!refs.some(name => name.endsWith('.js')) || refs.some(name => !files[name])) throw Error('前端入口引用了缺失资源。');
}

async function clientFiles(folder, checkManifest) {
  await directory(folder);
  const names = [];
  for (const file of await fs.readdir(folder, {withFileTypes:true})) {
    if (file.isFile() && file.name === clientManifest && checkManifest) continue;
    if (file.isDirectory() && ['assets','brand'].includes(file.name)) {
      for (const name of await fs.readdir(await directory(path.join(folder, file.name)))) names.push(file.name + '/' + name);
    } else names.push(file.name);
  }
  const files = {};
  for (const name of names.sort()) {
    if (!artifact(name)) throw Error('前端包包含额外文件 ' + name);
    files[name] = digest(await fs.readFile(await plainFile(path.join(folder, name))));
  }
  if (!files['index.html']) throw Error('缺少前端入口。');
  verifyEntry(await fs.readFile(path.join(folder, 'index.html'), 'utf8'), files);
  return files;
}

export async function writeClientManifest(folder) {
  const files = await clientFiles(folder, false);
  await writeJson(path.join(folder, clientManifest), {apiVersion:API_VERSION, files});
}

export async function verifyClient(folder) {
  const manifest = await readJson(path.join(folder, clientManifest), 4 * 1024 * 1024);
  const files = await clientFiles(folder, true);
  if (JSON.stringify(files) !== JSON.stringify(manifest.files)) throw Error('前端构建清单校验失败。');
  return manifest;
}

async function verifyRelease(folder, root, version) {
  const manifest = await readJson(path.join(folder, releaseManifest), 4 * 1024 * 1024);
  const {files} = manifest;
  if (manifest.version !== version || !files?.['index.html']) throw Error('前端版本清单无效。');
  for (const [name, expected] of Object.entries(files)) {
    if (!artifact(name)) throw Error('前端文件名无效。');
    const filename = path.join(asset.test(name) ? root : folder, name);
    if (digest(await fs.readFile(await plainFile(filename))) !== expected) throw Error('前端资源校验失败 ' + name);
  }
  verifyEntry(await fs.readFile(path.join(folder, 'index.html'), 'utf8'), files);
}

async function current(root) {
  const pointer = await readJson(path.join(root, 'current.json'), 1024).catch(missing);
  if (!pointer) return {version:'bundled', apiVersion:API_VERSION};
  if (!validVersion(pointer.version)) throw Error('当前前端版本无效。');
  return pointer;
}

async function checkVersion(root, version) {
  if (version === 'bundled') await verifyClient(bundled);
  else await verifyRelease(path.join(root, 'releases', version), root, version);
}

export async function verifyActiveFrontend(root) {
  const pointer = await current(await directory(root));
  await checkVersion(root, pointer.version);
  return pointer;
}

async function checkRoot(root, data, source) {
  if (!path.isAbsolute(root) || root === path.parse(root).root) throw Error('前端发布目录必须是独立绝对路径。');
  await directory(root);
  for (const folder of [runtime, data, source].filter(Boolean)) {
    const protectedPath = await fs.realpath(folder).catch(missing) || path.resolve(folder);
    if (contains(root, protectedPath) || contains(protectedPath, root)) throw Error('前端发布目录需独立于服务、业务数据和待发布的静态包。');
  }
}

export async function openFrontend(root, data) {
  if (!root) return null;
  await checkRoot(root, data);
  await verifyActiveFrontend(root);
  return async relative => {
    if (!artifact(relative)) throw Object.assign(Error('文件不存在。'), {status:404});
    if (asset.test(relative)) {
      const published = await plainFile(path.join(root, relative)).catch(missing);
      return {target:published || await plainFile(path.join(bundled, relative))};
    }
    const {version} = await current(root);
    const folder = version === 'bundled' ? bundled : path.join(root, 'releases', version);
    return {version, target:await plainFile(path.join(folder, relative))};
  };
}

async function publish(source, root, version) {
  const manifest = await verifyClient(source);
  const releases = await directory(path.join(root, 'releases'), true);
  await directory(path.join(root, 'assets'), true);
  const target = path.join(releases, version);
  if (await fs.lstat(target).catch(missing)) throw Error('前端版本已存在。');
  const stage = await fs.mkdtemp(path.join(releases, '.stage-'));
  try {
    for (const [name, expected] of Object.entries(manifest.files)) {
      const bytes = await fs.readFile(await plainFile(path.join(source, name)));
      if (digest(bytes) !== expected) throw Error('前端文件在发布期间发生变更。');
      if (asset.test(name)) {
        const pending = path.join(stage, path.basename(name));
        await fs.writeFile(pending, bytes, {flag:'wx'});
        await fs.link(pending, path.join(root, name)).catch(error => { if (error.code !== 'EEXIST') throw error; });
        await fs.unlink(pending);
      } else {
        if (brand.test(name)) await directory(path.join(stage, 'brand'), true);
        await fs.writeFile(path.join(stage, name), bytes, {flag:'wx'});
      }
    }
    await writeJson(path.join(stage, releaseManifest), {version, apiVersion:API_VERSION, files:manifest.files});
    await verifyRelease(stage, root, version);
    await fs.rename(stage, target);
  } finally {
    if (path.dirname(stage) !== releases || !path.basename(stage).startsWith('.stage-')) throw Error('无效前端暂存路径。');
    await fs.rm(stage, {recursive:true, force:true});
  }
}

async function main() {
  const {positionals, values} = parseArgs({allowPositionals:true, options:{
    root:{type:'string'}, version:{type:'string'}, 'client-dir':{type:'string'},
  }});
  const [action] = positionals;
  const {version, 'client-dir':client} = values;
  if (positionals.length !== 1 || !['publish','activate'].includes(action) || !values.root || !validVersion(version)
      || (action === 'publish' ? !client || version === 'bundled' : client !== undefined)) {
    throw Error('frontend-release.mjs publish --root DIR --version ID --client-dir DIR | activate --root DIR --version ID');
  }
  const root = path.resolve(values.root);
  const source = client && path.resolve(client);
  await checkRoot(root, process.env.DOON_DATA_DIR || 'lan-data', source);
  const lock = path.join(root, '.publish-lock');
  await fs.mkdir(lock);
  const pending = path.join(lock, 'current.json');
  try {
    await current(root);
    if (source) await publish(source, root, version);
    else await checkVersion(root, version);
    await writeJson(pending, {version, apiVersion:API_VERSION});
    await fs.rename(pending, path.join(root, 'current.json'));
    console.log('当前前端版本 ' + version);
  } finally {
    await fs.unlink(pending).catch(missing);
    await fs.rmdir(lock);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === here) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
