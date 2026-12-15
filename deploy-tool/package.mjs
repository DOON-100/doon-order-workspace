import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

export const modes = ['combined', 'frontend', 'backend'];
export const serverFiles = new Set([
  'workspace-api.mjs', 'agent-schedules.mjs', 'runtime.mjs', 'ie-mail.mjs', 'auth.mjs', 'personnel.mjs',
  'server.mjs', 'manage.mjs', 'supplier-gateway.mjs', 'employee-gateway.mjs', 'frontend-release.mjs','cli-audit.mjs',
  'supplier-catalog-worker.mjs', 'supplier-catalog-job.mjs', 'fixed-scheduler.mjs', 'fixed-schedule.mjs',
  'kingdee-pending-worker.mjs', 'kingdee-pending-job.mjs', 'mes-configuration.mjs', 'mes-dashboard-job.mjs', 'mes-config-check.mjs',
  'deepseek-config.mjs','integration-settings.mjs','integration-vault.mjs',
]);
export const evidence = 'customer-price-build-evidence.json';
export const clientFile = /^client\/(?:index\.html|frontend-build\.json|assets\/[a-zA-Z0-9_.-]+\.(?:js|css)|brand\/doon-eyewear-manufacturing\.jpg)$/;

export function archiveName({commit, mode = 'combined'}) {
  return `doon-native-${mode === 'combined' ? '' : mode + '-'}${commit}-linux-x64-node24.tar.gz`;
}

export function checkLayout(manifest) {
  const {mode, apiVersion, files} = manifest;
  if (manifest.format === 'doon-native-release-v1' && !Object.hasOwn(manifest, 'mode')) return 'legacy';
  if (manifest.format !== 'doon-native-release-v2' || !modes.includes(mode) || !Number.isSafeInteger(apiVersion) || apiVersion < 1)
    throw Error('Invalid release format, mode or API version');
  const client = mode !== 'backend', server = mode !== 'frontend';
  for (const name of Object.keys(files)) {
    if (name === 'lan-dist/' + evidence) continue;
    if (server && (['package.json', 'package-lock.json'].includes(name) || name.startsWith('node_modules/'))) continue;
    if (name.startsWith('lan-dist/')) {
      const part = name.slice('lan-dist/'.length);
      if ((client && clientFile.test(part)) || (server && serverFiles.has(part))) continue;
    }
    throw Error('Unexpected ' + mode + ' package file: ' + name);
  }
  const required = [evidence, ...client ? ['client/index.html','client/frontend-build.json'] : [], ...server ? serverFiles : []];
  for (const part of required) {
    const filename = 'lan-dist/' + part;
    if (part === 'deepseek-config.mjs' && !Object.hasOwn(files, filename)) continue;
    if (part.startsWith('integration-') && !files['lan-dist/integration-settings.mjs'] && !files['lan-dist/integration-vault.mjs']) continue;
    if (files[filename]?.type !== 'file') throw Error('Missing artifact: ' + part);
  }
  if (server && (!files['package.json'] || !files['package-lock.json'] || !Object.keys(files).some(k => k.startsWith('node_modules/'))))
    throw Error('Missing runtime dependencies');
  return mode;
}

const inspectZip = String.raw`
import hashlib, json, posixpath, sys, tarfile, re, zipfile, tempfile
from pathlib import Path
def digest(path):
 h=hashlib.sha256()
 with path.open('rb') as stream:
  for chunk in iter(lambda:stream.read(1024*1024),b''): h.update(chunk)
 return h.hexdigest()
source=Path(sys.argv[1])
zipSha=digest(source)
tmp=tempfile.TemporaryDirectory()
root=Path(tmp.name)
with zipfile.ZipFile(source) as z:
 names=z.namelist()
 if len(names)!=3 or not {'release.json','SHA256SUMS'}.issubset(names): raise ValueError('Unexpected ZIP layout')
 name=next(n for n in names if n.endswith('.tar.gz'))
 if not re.fullmatch(r'doon-native-(?:(frontend|backend)-)?[a-f0-9]{40}-linux-x64-node24\.tar\.gz',name): raise ValueError('Unexpected archive name')
 z.extractall(root)
archive=root/name
tarSha=digest(archive)
if (root/'SHA256SUMS').read_text().strip()!=tarSha+'  '+name: raise ValueError('SHA256SUMS mismatch')
release = (root/'release.json').read_bytes()
manifest=json.loads(release)
files = manifest['files']
seen = set()
with tarfile.open(archive,'r|gz') as tar:
 for f in tar:
  key = f.name[2:] if f.name.startswith('./') else f.name
  if f.isdir() and key in ('', '.'): continue
  if not key or '\\' in key or any(s in ('', '.', '..') for s in key.split('/')) or key in seen: raise ValueError('Unsafe archive entry')
  if f.isdir(): continue
  seen.add(key)
  if key == 'release.json':
   if not f.isfile() or f.size != len(release) or tar.extractfile(f).read() != release: raise ValueError('Manifest mismatch')
   continue
  item = files[key]
  if f.issym() and key.startswith('node_modules/') and item['type']=='symlink':
   target = posixpath.normpath(posixpath.join(posixpath.dirname(key),f.linkname))
   if f.linkname!=item['target'] or target.startswith(('/','../')) or target not in files: raise ValueError('Unsafe dependency link')
  elif f.isfile() and item['type']=='file' and f.size==item['bytes']:
   h = hashlib.sha256()
   with tar.extractfile(f) as stream:
    for chunk in iter(lambda:stream.read(1024*1024),b''): h.update(chunk)
   if h.hexdigest()!=item['sha256']: raise ValueError('File checksum mismatch')
  else: raise ValueError('Unexpected archive member')
if seen != set(files) | {'release.json'}: raise ValueError('Incomplete archive')
tmp.cleanup()
print(json.dumps({'tarName':name,'release':manifest,'tarSha':tarSha,'zipSha':zipSha,'zipSize':source.stat().st_size},separators=(',',':')))
`;


export async function validatePackage(zipPath) {
  const python=process.env.DOON_DEPLOY_PYTHON || (process.platform==='win32'?'python':'python3');
  const {stdout}=await promisify(execFile)(python,['-c',inspectZip,zipPath],{windowsHide:true,maxBuffer:64*1024*1024});
  const result=JSON.parse(stdout), {release,tarName}=result;
  const mode=checkLayout(release), {commit,files,platform,architecture,arch}=release;
  if (!/^[a-f0-9]{40}$/.test(commit) || tarName!==archiveName(release)) throw Error('压缩包名称与提交号不符');
  if (platform!=='linux' || (architecture || arch)!=='x64') throw Error('仅支持 Linux x64 目标包');
  const count=Object.keys(files).length,symlinks=Object.values(files).filter(f=>f.type==='symlink').length;
  return {...result,zipPath,mode,commit,fileCount:count-symlinks,symlinks,overallOk:true};
}
