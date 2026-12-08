import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';

const versionPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const assetPattern = /^assets\/[\w-][\w.-]*-[\w-]{8,}\.(?:js|css)$/;
const brandPattern = /^brand\/[\w-]+\.(svg|png|jpg|jpeg)$/;
const manifestName = 'frontend-release.json';
const isArtifact = name => name === 'index.html' || assetPattern.test(name) || brandPattern.test(name);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function isInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function plainDirectory(directory) {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || path.relative(directory, await fs.realpath(directory)) !== '') {
    throw Error('Expected a real directory: ' + directory);
  }
  return directory;
}

async function readPlainFile(filename) {
  if (!(await fs.lstat(filename)).isFile()) throw Error('Expected a regular file: ' + filename);
  return fs.readFile(filename);
}

async function ensureDirectory(directory) {
  try { await fs.mkdir(directory); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  return plainDirectory(directory);
}

async function artifactFiles(directory) {
  const names = [];
  for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
    if (entry.isDirectory() && ['assets', 'brand'].includes(entry.name)) {
      const folder = await plainDirectory(path.join(directory, entry.name));
      for (const file of await fs.readdir(folder, {withFileTypes: true})) {
        const name = `${entry.name}/${file.name}`;
        if (!file.isFile() || !isArtifact(name)) throw Error('Unexpected frontend artifact: ' + name);
        names.push(name);
      }
    } else if (entry.isFile() && entry.name === 'index.html') {
      names.push(entry.name);
    } else {
      throw Error('Unexpected frontend artifact: ' + entry.name);
    }
  }
  return names.sort();
}

function verifyEntry(html, hashes) {
  const assets = [...html.matchAll(/(?:src|href)="\/(assets\/[^"<>]+)"/g)].map(match => match[1]);
  if (!assets.some(name => name.endsWith('.js')) || assets.some(name => !assetPattern.test(name) || !hashes[name])) {
    throw Error('The frontend entry must reference included fingerprinted assets.');
  }
}

async function verifyRelease(releaseDir, assetsDir, version) {
  await plainDirectory(releaseDir);
  const {version: recordedVersion, files} = JSON.parse(await readPlainFile(path.join(releaseDir, manifestName)));
  if (recordedVersion !== version || typeof files !== 'object' || !files || !Object.hasOwn(files, 'index.html')) {
    throw Error('Invalid frontend release manifest for ' + version);
  }
  for (const [name, expected] of Object.entries(files)) {
    if (!isArtifact(name) || !/^[a-f0-9]{64}$/.test(expected)) throw Error('Invalid artifact in frontend release manifest.');
    const filename = assetPattern.test(name) ? path.join(assetsDir, path.basename(name)) : path.join(releaseDir, name);
    if (brandPattern.test(name)) await plainDirectory(path.join(releaseDir, 'brand'));
    if (digest(await readPlainFile(filename)) !== expected) throw Error('Frontend artifact checksum mismatch: ' + name);
  }
  verifyEntry(await fs.readFile(path.join(releaseDir, 'index.html'), 'utf8'), files);
}

async function installRelease(source, releaseDir, releasesDir, assetsDir, version) {
  const names = await artifactFiles(source);
  if (!names.includes('index.html')) throw Error('Missing frontend index.html.');
  const stage = await fs.mkdtemp(path.join(releasesDir, '.stage-'));
  try {
    const hashes = {};
    for (const name of names) {
      const bytes = await readPlainFile(path.join(source, name));
      hashes[name] = digest(bytes);
      const target = path.join(stage, name);
      await fs.mkdir(path.dirname(target), {recursive: true});
      await fs.writeFile(target, bytes, {flag: 'wx'});
    }
    verifyEntry(await fs.readFile(path.join(stage, 'index.html'), 'utf8'), hashes);
    const assets = names.filter(name => assetPattern.test(name));
    for (const name of assets) {
      const target = path.join(assetsDir, path.basename(name));
      try { await fs.link(path.join(stage, name), target); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    await fs.writeFile(path.join(stage, manifestName), JSON.stringify({version, files: hashes}) + '\n', {flag: 'wx'});
    await verifyRelease(stage, assetsDir, version);
    for (const name of assets) await fs.unlink(path.join(stage, name));
    await fs.rmdir(path.join(stage, 'assets'));
    await fs.rename(stage, releaseDir);
  } finally {
    if (!isInside(releasesDir, stage)) throw Error('Unexpected frontend staging directory.');
    await fs.rm(stage, {recursive: true, force: true});
  }
}

async function switchVersion(root, version) {
  const pending = path.join(root, '.publish-lock', 'current.json');
  await fs.writeFile(pending, JSON.stringify({version}) + '\n', {flag: 'wx'});
  await fs.rename(pending, path.join(root, 'current.json'));
}

async function main() {
  const {positionals, values} = parseArgs({allowPositionals: true, options: {
    root: {type: 'string'}, version: {type: 'string'}, 'client-dir': {type: 'string'},
  }});
  const [command] = positionals;
  const {root: rootOption, version, 'client-dir': clientOption} = values;
  if (positionals.length !== 1 || !['publish', 'activate'].includes(command) || !rootOption || !version || !versionPattern.test(version)
      || (command === 'publish' ? !clientOption || version === 'bundled' : clientOption !== undefined)) {
    throw Error('Usage: frontend-release.mjs publish --root DIR --version ID --client-dir DIR | activate --root DIR --version ID');
  }
  const testOutput = await plainDirectory(path.resolve('test-output'));
  const root = await plainDirectory(path.resolve(rootOption));
  const source = clientOption ? await plainDirectory(path.resolve(clientOption)) : null;
  if (!isInside(testOutput, root) || (source && (!isInside(testOutput, source) || source === root || isInside(root, source) || isInside(source, root)))) {
    throw Error('The local trial needs separate release and client directories inside this checkout’s test-output.');
  }

  const lock = path.join(root, '.publish-lock');
  await fs.mkdir(lock);
  try {
    if (version !== 'bundled') {
      const releasesDir = await ensureDirectory(path.join(root, 'releases'));
      const assetsDir = await ensureDirectory(path.join(root, 'assets'));
      const releaseDir = path.join(releasesDir, version);
      if (source) {
        const existing = await fs.lstat(releaseDir).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (existing) throw Error('Frontend version already exists: ' + version);
        await installRelease(source, releaseDir, releasesDir, assetsDir, version);
      } else {
        await verifyRelease(releaseDir, assetsDir, version);
      }
    }
    await switchVersion(root, version);
    console.log(`Active frontend version: ${version}`);
  } finally {
    await fs.unlink(path.join(lock, 'current.json')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await fs.rmdir(lock);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
