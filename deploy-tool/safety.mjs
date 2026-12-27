import {randomUUID} from 'node:crypto';

export function pythonCommand(program,config){
 const data=Buffer.from(JSON.stringify(config)).toString('base64');
 const source=`import json,base64\ncfg=json.loads(base64.b64decode('${data}'))\n${program}`;
 return `printf ${Buffer.from(source).toString('base64')} | base64 -d | python3`;
}
export function deploymentPaths(commit,releasesDir='/opt/app/releases'){
 if(!/^[0-9a-f]{40}$/.test(commit))throw Error('Invalid release commit');
 if(!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(releasesDir)||releasesDir.split('/').some(part=>part==='.'||part==='..'))throw Error('Invalid releases directory');
 const stamp=new Date().toISOString().replace(/[-:.]/g,'')+'-main-'+commit.slice(0,7)+'-'+randomUUID().slice(0,8);
 const parent=releasesDir.slice(0,releasesDir.lastIndexOf('/'));
 return {stamp,releaseDir:releasesDir+'/'+stamp,stageDir:parent+'/stage-'+stamp,uploadZip:parent+'/'+stamp+'.zip'};
}
export const unpackProgram=String.raw`
import hashlib,zipfile
from pathlib import Path
def digest(source):
 h=hashlib.sha256()
 with source.open('rb') as stream:
  for data in iter(lambda:stream.read(1024*1024),b''): h.update(data)
 return h.hexdigest()
source=Path(cfg['uploadZip'])
stage=Path(cfg['stageDir'])
if digest(source)!=cfg['zipSha']: raise ValueError('Uploaded ZIP mismatch')
stage.mkdir()
with zipfile.ZipFile(source) as z: z.extractall(stage)
if digest(stage/cfg['tarName'])!=cfg['tarSha']: raise ValueError('Uploaded archive mismatch')
print('UPLOAD_VERIFIED')
`;
export const reserveReleaseProgram=String.raw`
from pathlib import Path
import os
root=Path(cfg['root']).resolve(strict=True)
target=Path(cfg['target'])
assert target.parent.resolve(strict=True)==root, 'Release outside expected root'
assert not target.is_symlink(), 'Release cannot be a symlink'
target.mkdir(mode=0o755)
print('RELEASE_RESERVED')
`;
export const snapshotProgram=String.raw`
import sqlite3,hashlib,os,time
from pathlib import Path
source=Path(cfg['source']).resolve(strict=True)
target=Path(cfg['target'])
assert target.parent.resolve(strict=True)!=source, 'Invalid backup destination'
deadline=time.monotonic()+90
def progress(status,remaining,total):
 if time.monotonic()>deadline: raise TimeoutError('Online backup timed out')
fd=os.open(str(target),os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
os.close(fd)
with sqlite3.connect(source.as_uri()+'?mode=ro',uri=True,timeout=10) as live:
 with sqlite3.connect(str(target)) as backup:
  live.backup(backup,pages=256,progress=progress,sleep=0.05)
  assert backup.execute('PRAGMA integrity_check').fetchall()==[('ok',)], 'Invalid backup'
with target.open('rb') as stream:
 digest=hashlib.file_digest(stream,'sha256').hexdigest() if hasattr(hashlib,'file_digest') else None
if digest is None:
 h=hashlib.sha256()
 with target.open('rb') as stream:
  for chunk in iter(lambda:stream.read(1024*1024),b''): h.update(chunk)
 digest=h.hexdigest()
print(json.dumps({'snapshot':'verified','sha256':digest}))
`;
export const writeDropinProgram=String.raw`
from pathlib import Path
import os,re
directory=Path(cfg['directory']).resolve(strict=True)
names=[p.name for p in directory.glob('*.conf')]
assert all(re.fullmatch(r'[A-Za-z0-9_.-]+',name) for name in names), 'Review nonstandard service config filenames first'
prefix='z'*(max([len(re.match(r'z*',name).group()) for name in names],default=0)+1)
name=prefix+'-doon-'+cfg['stamp']+'.conf'
assert len(name.encode())<=255, 'Drop-in filename too long; reconcile old configuration first'
target=directory/name
with target.open('x',encoding='utf8') as stream: stream.write(cfg['content'])
os.chmod(target,0o600)
print(json.dumps({'dropin':str(target)}))
`;
export const effectiveReleaseProgram=String.raw`
import subprocess
from pathlib import Path
actual=subprocess.check_output(['systemctl','show',cfg['service'],'--property=WorkingDirectory','--value'],text=True).strip()
assert Path(actual).resolve(strict=True)==Path(cfg['releaseDir']).resolve(strict=True), 'Effective service release mismatch'
print('EFFECTIVE_RELEASE_OK')
`;
export const switchFrontendProgram=String.raw`
import re, shutil, os, subprocess, pwd
from pathlib import Path
releases=Path(cfg['root']).resolve(strict=True)
incoming=Path(cfg['releaseDir']).resolve(strict=True)
assert incoming.parent==releases
mode=cfg['mode']
assert mode in ('combined','frontend','backend')
api=cfg['apiVersion']
assert type(api) is int and api>0
def property(name):
 return subprocess.check_output(['systemctl','show',cfg['service'],'--property='+name,'--value'],text=True).strip()
active=Path(property('WorkingDirectory')).resolve(strict=True)
pid=int(property('MainPID'))
assert pid>0 and Path('/proc/'+str(pid)+'/cwd').resolve(strict=True)==active, 'Active backend changed'
old=releases/('frontend-'+active.name)
new=releases/('frontend-'+incoming.name)
version=incoming.name.lower()
assert re.fullmatch('[a-z0-9-]{1,64}',version)
if mode!='combined':
 assert active.parent==releases and not old.is_symlink() and old.is_dir(), 'Install a combined split-capable release first'
 back=json.loads((active/'release.json').read_text())
 current=json.loads((old/'current.json').read_text())
 assert back.get('mode') in ('combined','backend') and back['apiVersion']==current['apiVersion']==api, 'Incompatible API version'
 assert re.fullmatch('[a-z0-9-]{1,64}',current['version']) and current['version']!='bundled'
 assert re.fullmatch('[a-f0-9]{40}',back['commit'])
 if mode=='frontend':
  new=old
  if 'restore' in cfg:
   assert current['version']==version and cfg['restore']['releaseDir']==str(active), 'Newer release detected'
   version=cfg['restore']['version']
  else:
   print(json.dumps({'prior':{'version':current['version'],'pid':pid,'releaseDir':str(active),'commit':back['commit']}}),flush=True)
 else:
  version=current['version']
if mode!='frontend':
 new.mkdir()
 shutil.chown(new,user='doon',group='doon')
account=pwd.getpwnam('doon')
os.setgroups([])
os.setgid(account.pw_gid)
os.setuid(account.pw_uid)
if mode!='frontend' and active.parent==releases and old.exists():
 assert not old.is_symlink()
 # API 6 起，旧供应商门户脚本及其样式只留在原回退目录。
 def retired_portal_assets(folder,names):
  return [name for name in names if re.fullmatch(r'supplier-portal-[A-Za-z0-9_-]{8}\.(?:js|css)',name)]
 lock=old/'.publish-lock'
 lock.mkdir()
 try:
  for part in (['assets','releases'] if mode=='backend' else ['assets']):
   src=old/part
   assert src.is_dir() and not src.is_symlink()
   for entry in src.rglob('*'):
    assert not entry.is_symlink() and (entry.is_dir() or entry.is_file())
   ignore=retired_portal_assets if mode=='combined' and api>=6 else None
   shutil.copytree(src,new/part,copy_function=os.link,ignore=ignore)
 finally:
  lock.rmdir()
publisher=(active if mode=='frontend' else incoming)/'lan-dist'/'frontend-release.mjs'
publish=mode!='backend' and 'restore' not in cfg
args=[cfg['node'],str(publisher),'publish' if publish else 'activate','--root',str(new),'--version',version]
if publish: args.extend(['--client-dir',str(incoming/'lan-dist'/'client')])
subprocess.run(args,check=True,cwd=publisher.parent)
assert json.loads((new/'current.json').read_text())['version']==version
print(json.dumps({'frontendVersion':version}))
`;
export const verifyReleaseProgram=String.raw`
import subprocess,urllib.request,time
from pathlib import Path
release=Path(cfg['releaseDir']).resolve(strict=True)
assert json.loads((release/'release.json').read_text())['commit']==cfg['commit'], 'Release manifest mismatch'
actual=subprocess.check_output(['systemctl','show',cfg['service'],'--property=WorkingDirectory','--value'],text=True).strip()
assert Path(actual).resolve(strict=True)==release, 'Effective service release mismatch'
pid=int(subprocess.check_output(['systemctl','show',cfg['service'],'--property=MainPID','--value'],text=True).strip())
assert pid>0 and Path('/proc/'+str(pid)+'/cwd').resolve(strict=True)==release, 'Running process release mismatch'
if cfg.get('pid'): assert pid==cfg['pid'], 'Backend restarted during frontend update'
assert str(release/'lan-dist'/'server.mjs').encode() in Path('/proc/'+str(pid)+'/cmdline').read_bytes().split(bytes([0])), 'Running entrypoint mismatch'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def probe():
 for endpoint in ['/health','/']:
  url=cfg['origin']+endpoint
  headers={'Host':cfg['host']}
  if cfg.get('proxyHttps'):
   assert cfg['origin'].startswith('http://127.0.0.1:'), 'Proxy health probe must use loopback'
   headers.update({'X-Forwarded-Host':cfg['host'],'X-Forwarded-Proto':'https','X-Forwarded-For':'127.0.0.1'})
  request=urllib.request.Request(url,headers=headers)
  with opener.open(request,timeout=5) as response:
   assert response.status==200 and response.geturl()==url, 'HTTP verification failed'
   if endpoint=='/health': assert json.load(response).get('ok') is True, 'Unhealthy response'
   if endpoint=='/' and cfg.get('frontendVersion'):
    assert response.getheader('X-DOON-Frontend-Version')==cfg['frontendVersion'], 'Unexpected frontend version'
    assert response.getheader('X-DOON-API-Version')==str(cfg['apiVersion']), 'Unexpected API version'
attempts=cfg.get('attempts',15)
for attempt in range(attempts):
 try:
  probe()
  break
 except Exception:
  if attempt==attempts-1: raise RuntimeError('HTTP verification failed; deployment not confirmed') from None
  time.sleep(1)
print('DEPLOYMENT_VERIFIED')
`;
