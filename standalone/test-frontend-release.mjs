import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {API_VERSION, openFrontend, verifyActiveFrontend, verifyClient, writeClientManifest} from './frontend-release.mjs';

const output = path.resolve('test-output');
await fs.mkdir(output, {recursive:true});
assert.equal(await fs.realpath(output), output);
const temp = await fs.mkdtemp(path.join(output, 'split-check-'));
const root = path.join(temp, 'frontend');
const data = path.join(temp, 'data');
const client = path.join(temp, 'client');
const manifest = path.join(client, 'frontend-build.json');
const index = path.join(client, 'index.html');
const asset = 'assets/app-00000000.js';
const active = async () => (await verifyActiveFrontend(root)).version;
const run = (version, publish = true) => execFileSync(process.execPath, [
  'standalone/frontend-release.mjs', publish ? 'publish' : 'activate', '--root', root,
  '--version', version, ...publish ? ['--client-dir',client] : [],
], {env:{...process.env, DOON_DATA_DIR:data}, stdio:'pipe', windowsHide:true});
try {
  await fs.mkdir(root);
  await fs.mkdir(path.join(client, 'assets'), {recursive:true});
  await fs.writeFile(index, '<script src="/' + asset + '"></script>');
  await fs.writeFile(path.join(client, asset), 'console.log(1)');
  await writeClientManifest(client);
  const original = await verifyClient(client);
  run('one');
  const file = await openFrontend(root, data);
  assert.equal(await active(), 'one');
  assert.equal((await file('index.html')).version, 'one');
  await assert.rejects(() => file('../index.html'));
  await assert.rejects(() => file('frontend-release.json'));
  await assert.rejects(() => openFrontend(root, root), /独立/);
  assert.throws(() => run('one'));
  assert.throws(() => run('../invalid'));
  assert.throws(() => run('absent', false));
  assert.throws(() => run('bundled', false));
  await fs.writeFile(manifest, JSON.stringify({...original, apiVersion:API_VERSION+1}));
  assert.throws(() => run('wrong-api'));
  await fs.writeFile(manifest, JSON.stringify(original));
  await fs.writeFile(path.join(client, 'extra.txt'), 'unexpected');
  assert.throws(() => run('unexpected-file'));
  await fs.unlink(path.join(client, 'extra.txt'));
  await fs.writeFile(path.join(client, asset), 'console.log(2)');
  assert.throws(() => run('modified'));
  await fs.unlink(manifest);
  await writeClientManifest(client);
  assert.throws(() => run('collision'));
  assert.equal(await active(), 'one');
  assert.equal(await fs.readFile((await file(asset)).target, 'utf8'), 'console.log(1)');
  await fs.unlink(manifest);
  const next = 'assets/app-11111111.js';
  await fs.rename(path.join(client, asset), path.join(client, next));
  await fs.writeFile(index, '<script src="/' + next + '"></script>');
  await writeClientManifest(client);
  run('two');
  assert.equal((await file('index.html')).version, 'two');
  assert.equal(await fs.readFile((await file(asset)).target, 'utf8'), 'console.log(1)');
  run('one', false);
  assert.equal(await active(), 'one');
  assert.equal(await fs.readFile((await file(next)).target, 'utf8'), 'console.log(2)');
  await fs.writeFile(path.join(root, next), 'tampered');
  assert.throws(() => run('two', false));
  assert.equal(await active(), 'one');
  await fs.writeFile(path.join(root, 'current.json'), JSON.stringify({apiVersion:API_VERSION+1, version:'one'}));
  await assert.rejects(() => file('index.html'), /API/);
  await assert.rejects(() => verifyActiveFrontend(root), /API/);
  console.log('PASS independent frontend publication, version compatibility, integrity, retained assets and rollback');
} finally {
  if (path.dirname(await fs.realpath(temp)) !== output || !path.basename(temp).startsWith('split-check-')) throw Error('Unexpected test path');
  await fs.rm(temp, {recursive:true, force:true});
}
