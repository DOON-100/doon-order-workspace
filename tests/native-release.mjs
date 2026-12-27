import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {inventory, writeRuntimePackage, verifyPackage, syntheticClient, sha256} from '../scripts/package-native-release.mjs';
import {archiveName,checkLayout,evidence,modes,serverFiles,validatePackage} from '../deploy-tool/package.mjs';
import {API_VERSION} from '../standalone/frontend-release.mjs';
import {pythonCommand,unpackProgram} from '../deploy-tool/safety.mjs';

const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(await fs.readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
for (const [name, range] of Object.entries(pkg.dependencies)) {
  assert.equal(lock.packages[''].dependencies[name], range, 'Stale dependency range: ' + name);
  const entry = lock.packages['node_modules/' + name];
  assert(entry && !entry.dev && !entry.devOptional, 'Runtime dependency omitted by production install: ' + name);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'doon-release-test-'));
try {
  await fs.mkdir(path.join(root, 'lan-dist'));
  await fs.writeFile(path.join(root, 'lan-dist/server.mjs'), '// Synthetic runtime only\n');
  const mailModule = path.join(root, 'lan-dist/ie-mail.mjs');
  const mailSource = 'export const configured = false; // Synthetic mail adapter; never sends\n';
  await fs.writeFile(mailModule, mailSource);
  for (const name of ['supplier-catalog-worker.mjs', 'supplier-catalog-job.mjs', 'kingdee-pending-worker.mjs', 'kingdee-pending-job.mjs', 'fixed-scheduler.mjs', 'fixed-schedule.mjs','mes-configuration.mjs','mes-dashboard-job.mjs','mes-config-check.mjs']) await fs.writeFile(path.join(root, 'lan-dist', name), '// Synthetic supplier runtime\n');
  await fs.writeFile(path.join(root, 'package.json'), '{"private":true}\n');
  await fs.writeFile(path.join(root, 'release.json'), JSON.stringify({format: 'doon-native-release-v1', files: await inventory(root)}));
  const packaged = await verifyPackage(root);
  await assert.rejects(verifyPackage(root, {...packaged, mode:'frontend'}), /manifest mismatch/);
  assert.equal(packaged.files['lan-dist/ie-mail.mjs'].type, 'file');
  for (const name of ['supplier-catalog-worker.mjs', 'supplier-catalog-job.mjs', 'kingdee-pending-worker.mjs', 'kingdee-pending-job.mjs', 'fixed-scheduler.mjs', 'fixed-schedule.mjs','mes-configuration.mjs','mes-dashboard-job.mjs','mes-config-check.mjs']) {
    assert.equal(packaged.files['lan-dist/' + name].type, 'file');
    const filename = path.join(root, 'lan-dist', name);
    await fs.appendFile(filename, '// changed\n');
    await assert.rejects(verifyPackage(root), /integrity mismatch/);
    await fs.writeFile(filename, '// Synthetic supplier runtime\n');
  }
  await fs.appendFile(mailModule, '// changed\n');
  await assert.rejects(verifyPackage(root), /integrity mismatch/);
  await fs.unlink(mailModule);
  await assert.rejects(verifyPackage(root), /integrity mismatch/);
  await fs.writeFile(mailModule, mailSource);
  await verifyPackage(root);
  await fs.appendFile(path.join(root, 'lan-dist/server.mjs'), '// changed\n');
  await assert.rejects(verifyPackage(root), /integrity mismatch/);
  await fs.writeFile(path.join(root, 'lan-dist/server.mjs'), '// Synthetic runtime only\n');
  await fs.unlink(path.join(root, 'package.json'));
  await assert.rejects(verifyPackage(root), /integrity mismatch/);
  await fs.writeFile(path.join(root, 'package.json'), '{"private":true}\n');
  await fs.writeFile(path.join(root, 'lan-dist/auth.mjs'), '// unexpected extra file\n');
  await assert.rejects(verifyPackage(root), /integrity mismatch/);
  await fs.unlink(path.join(root, 'lan-dist/auth.mjs'));
  await verifyPackage(root);
  await fs.writeFile(path.join(root, '.env'), 'SYNTHETIC=not-a-secret');
  await assert.rejects(inventory(root), /Unexpected package path/);
  await fs.unlink(path.join(root, '.env'));
  await fs.mkdir(path.join(root, 'lan-data'));
  await assert.rejects(inventory(root), /Unexpected package path/);
  await fs.rmdir(path.join(root, 'lan-data'));
  await fs.writeFile(path.join(root, 'lan-dist/workspace.sqlite'), 'synthetic');
  await assert.rejects(inventory(root), /Unexpected runtime file/);
  await fs.unlink(path.join(root, 'lan-dist/workspace.sqlite'));
  if (process.platform !== 'win32') {
    await fs.mkdir(path.join(root, 'node_modules'));
    await fs.symlink('../../', path.join(root, 'node_modules/escape'));
    await assert.rejects(inventory(root), /Unsafe package link/);
    await fs.unlink(path.join(root, 'node_modules/escape'));
    await fs.symlink('../package.json', path.join(root, 'node_modules/safe'));
    assert.equal((await inventory(root))['node_modules/safe'].type, 'symlink');
  }
  console.log('PASS release hashes reject tampering; package allowlist excludes configuration, data and unsafe links');

  const slim = await fs.mkdtemp(path.join(root, 'runtime-'));
  const dist = path.join(slim, 'dist');
  await fs.mkdir(dist);
  for (const name of serverFiles) await fs.writeFile(path.join(dist, name), '');
  const api = path.join(dist,'workspace-api.mjs');
  await fs.writeFile(api, "import 'not-in-the-lock';");
  await assert.rejects(writeRuntimePackage(process.cwd(), dist, slim), /Unpinned runtime/);
  await fs.writeFile(api, "import 'node:sqlite'; import './runtime.mjs'; import 'xlsx/dist/cpexcel.full.mjs'; import('zod');");
  await writeRuntimePackage(process.cwd(), dist, slim);
  const reduced = JSON.parse(await fs.readFile(path.join(slim,'package-lock.json'),'utf8'));
  assert.deepEqual(Object.keys(reduced.packages).sort(), ['', 'node_modules/xlsx', 'node_modules/zod']);
  assert.deepEqual(reduced.packages['node_modules/xlsx'],lock.packages['node_modules/xlsx']);
  await fs.rm(slim, {recursive:true,force:true});
  for (const mode of modes) {
    const stage=path.join(root,mode),dist=path.join(stage,'lan-dist');
    await fs.mkdir(dist,{recursive:true});
    await fs.writeFile(path.join(dist,evidence),'{}');
    if(mode!=='backend')await syntheticClient(path.join(dist,'client'));
    if(mode!=='frontend'){
      await fs.mkdir(path.join(stage,'node_modules'));
      await fs.writeFile(path.join(stage,'node_modules/fixture.js'),'void 0');
      for(const file of ['package.json','package-lock.json'])await fs.writeFile(path.join(stage,file),'{}');
      for(const file of serverFiles)await fs.writeFile(path.join(dist,file),'void 0');
    }
    const release={format:'doon-native-release-v2',mode,commit:'c'.repeat(40),platform:'linux',architecture:'x64',apiVersion:API_VERSION,files:await inventory(stage)};
    const manifest=path.join(stage,'release.json'),archive=path.join(root,archiveName(release));
    for(const apiVersion of [3,4]){
      await fs.writeFile(manifest,JSON.stringify({...release,apiVersion}));
      await assert.rejects(verifyPackage(stage),/Incompatible API version/);
    }
    await fs.writeFile(manifest,JSON.stringify(release));
    assert.equal((await verifyPackage(stage)).mode,mode);
    assert.throws(()=>checkLayout({...release,mode:mode==='frontend'?'combined':'frontend'}));
    assert.throws(()=>checkLayout({...release,mode:'invalid'}));
    assert.throws(()=>checkLayout({...release,apiVersion:null}));
    if(mode!=='frontend'){
      const files={...release.files};
      delete files['lan-dist/integration-vault.mjs'];
      assert.throws(()=>checkLayout({...release,files}),/Missing artifact: integration-vault/);
      delete files['lan-dist/integration-settings.mjs'];
      assert.equal(checkLayout({...release,files}),mode);
    }
    const py=process.platform==='win32'?'python':'python3';
    const zip=path.join(root,mode+'.zip');
    const pack=async()=>{
      execFileSync('tar',['-czf',archive,'-C',stage,'.'],{windowsHide:true});
      const sums=path.join(root,'SHA256SUMS');
      await fs.writeFile(sums,await sha256(archive)+'  '+path.basename(archive)+'\n');
      execFileSync(py,['-m','zipfile','-c',zip,archive,manifest,sums],{windowsHide:true});
    };
    await pack();
    const result=await validatePackage(zip);
    assert.equal(result.mode,mode);
    assert.equal(result.zipSha,await sha256(zip));
    const unpack=zipSha=>{
      const command=pythonCommand(unpackProgram,{uploadZip:zip,stageDir:path.join(root,'incoming-'+mode),tarName:result.tarName,tarSha:result.tarSha,zipSha});
      return execFileSync(py,['-c',Buffer.from(command.split(' ')[1],'base64').toString()],{encoding:'utf8',windowsHide:true,stdio:'pipe'});
    };
    assert.throws(()=>unpack('f'.repeat(64)),/Uploaded ZIP mismatch/);
    assert.match(unpack(result.zipSha),/UPLOAD_VERIFIED/);
    await fs.appendFile(path.join(dist,evidence),'changed');
    await pack();await assert.rejects(validatePackage(zip),/Unexpected archive member|checksum mismatch/);
    await assert.rejects(verifyPackage(stage),/integrity mismatch/);
  }
  console.log('PASS independent and combined archives verify layout, contents and tamper detection');
} finally {
  const resolved = await fs.realpath(root), tempRoot = await fs.realpath(os.tmpdir());
  assert.equal(path.dirname(resolved), tempRoot);
  assert(path.basename(resolved).startsWith('doon-release-test-'));
  await fs.rm(resolved, {recursive: true, force: true});
}
