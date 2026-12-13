import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {deploymentPaths,pythonCommand,reserveReleaseProgram,snapshotProgram,writeDropinProgram,effectiveReleaseProgram,verifyReleaseProgram,switchFrontendProgram,unpackProgram} from './safety.mjs';
import {loadConfig,validateConfig} from './config.mjs';
import {archiveName,checkLayout,validatePackage} from './package.mjs';

const deploymentConfig=loadConfig();
const WB=deploymentConfig.workbench;
const DEFAULT_INSTANCE=deploymentConfig.instance||'';
const DEFAULT_REGION=deploymentConfig.region||'';
const RELEASES_DIR=deploymentConfig.releasesDir;
const DROPIN_DIR=deploymentConfig.dropinDir;
const NODE_BIN=deploymentConfig.nodeBin;
const ENV_FILE=deploymentConfig.envFile;
const SERVICE=deploymentConfig.service;
const DATA_DIR=deploymentConfig.dataDir;

const C = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m', gray: '\x1b[90m',
};
const ok = (s) => console.log(C.green + '✓ ' + s + C.reset);
const bad = (s) => console.log(C.red + '✗ ' + s + C.reset);
const warn = (s) => console.log(C.yellow + '⚠ ' + s + C.reset);
const info = (s) => console.log(C.cyan + '• ' + s + C.reset);
const head = (s) => console.log(C.bold + C.blue + '\n== ' + s + ' ==' + C.reset);
const dim = (s) => console.log(C.dim + s + C.reset);
const title = (s) => console.log(C.bold + C.magenta + s + C.reset);

let rl;
function ask(q) {
  rl ||= createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => {
    rl.question(C.cyan + q + C.reset + ' ', (a) => res(a.trim()));
  });
}
let stdinClosed = false;
process.stdin.on('end', () => { stdinClosed = true; });
process.stdin.on('close', () => {
  if (!stdinClosed) { stdinClosed = true; console.log(C.gray + '\n已退出。' + C.reset); }
  rl?.close();
});
process.on('SIGINT', () => {
  console.log(C.gray + '\n已取消。' + C.reset);
  process.exit(130);
});
async function confirm(q, def = false) {
  const hint = def ? '[Y/n]' : '[y/N]';
  const a = await ask(q + ' ' + hint);
  if (a === '') return def;
  return /^(y|yes)$/i.test(a);
}

function runWb(args, { onLine, timeoutMs = 0 } = {}) {
  return new Promise((res, rej) => {
    const p = spawn(WB, args, { windowsHide: true, env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
    let buf = '';
    let timedOut = false;
    const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; p.kill(); }, timeoutMs) : null;
    p.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        if (line.trim()) onLine?.(line);
      }
    });
    p.stderr.on('data', (d) => onLine?.(d.toString().replace(/\r?\n$/, '')));
    p.on('error', (e) => { if (timer) clearTimeout(timer); rej(e); });
    p.on('close', (c) => {
      if (timer) clearTimeout(timer);
      if (buf.trim()) onLine?.(buf.replace(/\r?\n$/, ''));
      if (timedOut) rej(new Error('超时 ' + timeoutMs + 'ms'));
      else res(c);
    });
  });
}

async function wbExec(instance, region, command, { onLine = () => {}, timeoutMs = 60000 } = {}) {
  const code = await runWb(['exec', '--instance-id', instance, '--region', region, '--command', command,
    '--timeout', String(Math.max(30, Math.ceil(timeoutMs / 1000)))], { onLine, timeoutMs });
  if (code !== 0) throw new Error('workbench exec 退出码 ' + code);
}

function printValidation(v) {
  head('包校验结果');
  console.log('  文件        ' + path.basename(v.zipPath));
  console.log('  大小        ' + (v.zipSize / 1048576).toFixed(1) + ' MB');
  console.log('  commit      ' + (v.commit || '(无)'));
  console.log('  格式        ' + (v.release.format || '(无)'));
  console.log('  更新范围    ' + ({frontend:'前端热更新',backend:'后端更新',combined:'前后端联合更新',legacy:'旧版整包'})[v.mode]);
  console.log('  平台/架构   ' + (v.release.platform || '?') + ' / ' + (v.release.architecture || v.release.arch || '?'));
  console.log('  Node 版本   ' + (v.release.nodeVersion || '?'));
  console.log('  构建时间    ' + (v.release.builtAt || '?'));
  console.log('  CI run      ' + (v.release.runId || '?') + ' (attempt ' + (v.release.runAttempt || '?') + ')');
  console.log('  tar 文件    ' + v.tarName);
  console.log('  清单文件数  ' + v.fileCount + ' 文件 / ' + v.symlinks + ' 符号链接');
  console.log('  tar SHA256  ' + v.tarSha.slice(0, 16) + '…');

  ok('压缩包与文件清单一致');
}

async function verifyRunning(instance, region, target) {
  const config = {service:SERVICE, origin:'http://127.0.0.1:8787', host:deploymentConfig.healthHost,
    proxyHttps:deploymentConfig.proxyHttps===true, ...target};
  let verified=false;
  await wbExec(instance,region,pythonCommand(verifyReleaseProgram,config),{
    onLine:line=>{if(line==='DEPLOYMENT_VERIFIED')verified=true;},timeoutMs:120000});
  if(!verified)throw Error('未确认运行版本和 HTTP 健康状态，不能报告部署成功');
}

async function switchFrontend(v, instance, region, restore) {
  const {mode, deployment, release:{apiVersion}} = v;
  const config = {mode,apiVersion,releaseDir:deployment.releaseDir,root:RELEASES_DIR,service:SERVICE,node:NODE_BIN,restore};
  let frontendVersion;
  await wbExec(instance, region, pythonCommand(switchFrontendProgram, config), {timeoutMs:120000, onLine:line=>{
    let item;
    try {item=JSON.parse(line);} catch {return;}
    if (item.prior) deployment.prior=item.prior;
    if (item.frontendVersion) frontendVersion=item.frontendVersion;
  }});
  if (!frontendVersion || (mode==='frontend' && !deployment.prior)) throw Error('前端切换状态不明，请核对当前版本');
  if (mode==='frontend') await verifyRunning(instance,region,{...deployment.prior,frontendVersion,apiVersion});
  return frontendVersion;
}

async function deploy(v, instance, region) {
  if (!v.overallOk || v.mode !== checkLayout(v.release) || v.tarName!==archiveName(v.release) || v.commit!==v.release.commit)
    throw Error('版本包未通过校验');
  validateConfig({...deploymentConfig,instance,region});
  const {stamp,releaseDir,stageDir,uploadZip}=deploymentPaths(v.commit,RELEASES_DIR);
  v.deployment={stamp,releaseDir,dropinPath:null};
  const tarName = v.tarName;

  const echo = (l) => dim('    ' + l);

  head('0. 连接服务器');
  await wbExec(instance, region, 'hostname && systemctl is-active ' + SERVICE + ' && df -h ' + RELEASES_DIR, { onLine: echo });
  ok('服务器可达');

  head('1. 上传已校验部署包');
  const upCode = await runWb(['upload', v.zipPath, uploadZip, '--instance-id', instance, '--region', region],
    { onLine: echo, timeoutMs: 20 * 60 * 1000 });
  if (upCode !== 0) throw new Error('上传失败，退出码 ' + upCode);
  ok('上传完成');

  head('2. 核对上传文件及压缩包 SHA-256');
  let verified=false;
  await wbExec(instance,region,pythonCommand(unpackProgram,{uploadZip,stageDir,tarName,tarSha:v.tarSha,zipSha:v.zipSha}),
    {onLine:line=>{if(line==='UPLOAD_VERIFIED')verified=true;},timeoutMs:120000});
  if (!verified) throw Error('服务器未确认上传包及归档摘要');
  ok('ZIP 和 tar SHA-256 一致');

  head('3. 解压到版本目录 ' + releaseDir);
  await wbExec(instance,region,pythonCommand(reserveReleaseProgram,{root:RELEASES_DIR,target:releaseDir}),{onLine:echo});
  await wbExec(instance, region,
    'tar -xzf ' + stageDir + '/' + tarName + ' -C ' + releaseDir + ' && chown -R doon:doon ' + releaseDir + ' && echo EXTRACT_OK',
    { onLine: echo, timeoutMs: 180000 });
  ok('解压完成');

  head('4. 核对文件数');
  let files = null, symlinks = null;
  await wbExec(instance, region,
    'echo FILES=$(find ' + releaseDir + ' -type f | wc -l); echo SYMLINKS=$(find ' + releaseDir + ' -type l | wc -l)',
    { onLine: (l) => { echo(l); const f = l.match(/FILES=(\d+)/); const s = l.match(/SYMLINKS=(\d+)/); if (f) files = Number(f[1]); if (s) symlinks = Number(s[1]); }, timeoutMs: 120000 });
  const expectedDiskFiles = v.fileCount + 1;
  if (files !== expectedDiskFiles || symlinks !== v.symlinks) {
    bad('文件数不匹配：清单文件 ' + v.fileCount + ' + release.json(1) = ' + expectedDiskFiles + '，实际 ' + files);
    throw new Error('file count mismatch');
  }
  ok('文件数一致（' + files + ' 文件，含 release.json / ' + symlinks + ' 符号链接）');

  head('5. 发布前在线快照');
  const snapName = 'predeploy-' + stamp + '.sqlite';
  let verifiedSnapshot=false;
  await wbExec(instance,region,pythonCommand(snapshotProgram,{source:DATA_DIR+'/workspace.sqlite',target:DATA_DIR+'/backups/'+snapName}),{onLine:line=>{echo(line);try{const report=JSON.parse(line);verifiedSnapshot=report.snapshot==='verified'&&/^[0-9a-f]{64}$/.test(report.sha256);}catch{}},timeoutMs:120000});
  if(!verifiedSnapshot)throw Error('未取得完整性校验通过的在线备份，停止切换服务');
  ok('在线快照及完整性校验通过');

  let frontendVersion,frontendEnv='';
  if (v.mode !== 'legacy') {
    head('6. 核验接口版本并准备前端资源');
    frontendVersion=await switchFrontend(v,instance,region);
    if (v.mode==='frontend') {
      ok('前端已切换至 '+frontendVersion+'，后端进程及 HTTP 验证通过');
      console.log('  前一版本  '+v.deployment.prior.version);
      console.log('  版本目录  '+RELEASES_DIR+'/frontend-'+path.posix.basename(v.deployment.prior.releaseDir));
      return;
    }
    frontendEnv='Environment=DOON_FRONTEND_RELEASE_DIR='+RELEASES_DIR+'/frontend-'+stamp+'\n';
  }
  head('7. 切换服务（写 drop-in + 重启）');
  const dropin = '[Service]\nWorkingDirectory=' + releaseDir + '\nExecStart=\nExecStart=' + NODE_BIN + ' ' + releaseDir + '/lan-dist/server.mjs\nEnvironmentFile=' + ENV_FILE + '\n'+frontendEnv;
  let dropinPath='';
  await wbExec(instance,region,pythonCommand(writeDropinProgram,{directory:DROPIN_DIR,stamp,content:dropin}),{onLine:line=>{echo(line);try{const value=JSON.parse(line).dropin;if(typeof value==='string'&&value.startsWith(DROPIN_DIR+'/')&&/^[a-zA-Z0-9_.-]+$/.test(value.slice(DROPIN_DIR.length+1)))dropinPath=value;}catch{}}});
  if(!dropinPath)throw Error('未确认本次服务配置路径，请人工核查；未重启服务');
  v.deployment.dropinPath=dropinPath;
  await wbExec(instance,region,'systemctl daemon-reload',{onLine:echo});
  await wbExec(instance,region,pythonCommand(effectiveReleaseProgram,{service:SERVICE,releaseDir}),{onLine:echo});
  await wbExec(instance, region,
    'systemctl restart ' + SERVICE + ' && echo RESTART_OK',
    { onLine: echo, timeoutMs: 120000 });
  ok('服务已切换');

  head('8. 验证上线');
  await verifyRunning(instance,region,{releaseDir,commit:v.commit,frontendVersion,apiVersion:v.release.apiVersion});
  ok('验证完成');

  console.log('');
  title('✅ 部署完成');
  console.log('  版本目录  ' + releaseDir);
  console.log('  drop-in   ' + dropinPath);
  console.log('  commit    ' + v.commit);
  console.log('  快照      ' + DATA_DIR + '/backups/' + snapName);
  console.log(C.gray + '  回退：删除 ' + dropinPath + ' 后 systemctl daemon-reload && restart' + C.reset);
}

async function rollback(v, instance, region) {
  if (v.mode === 'frontend' && v.deployment?.prior) {
    await switchFrontend(v,instance,region,v.deployment.prior);
    ok('已验证前端回退，后端进程保持不变');
    return;
  }
  const dropinPath=v.deployment?.dropinPath;
  if(!dropinPath){info('本次尚未写入已确认的服务配置，没有可自动撤销的切换。');return;}
  head('回退：删除新 drop-in 并重启');
  await wbExec(instance, region,
    'rm -f ' + dropinPath + ' && systemctl daemon-reload && systemctl restart ' + SERVICE + ' && echo ROLLBACK_OK',
    { onLine: (l) => dim('    ' + l), timeoutMs: 120000 });
  ok('回退完成，服务已回到上一版本');
}

async function main() {
  title('\nDOON 一键部署工具（交互式向导）\n');

  let zipPath = process.argv[2];
  if (!zipPath) {
    zipPath = await ask('请输入 CI 下载的 .zip 包路径（可直接拖入）：');
    zipPath = zipPath.replace(/^["']|["']$/g, '');
  }
  if (!zipPath) { bad('未提供包路径'); process.exit(1); }

  let v;
  try {
    v = await validatePackage(zipPath);
  } catch (e) {
    bad('包校验失败：' + e.message);
    process.exit(1);
  }

  printValidation(v);

  let instance, region;
  if (AUTO) {
    instance = DEFAULT_INSTANCE;
    region = DEFAULT_REGION;
  } else {
    instance = (await ask('服务器实例 ID [' + DEFAULT_INSTANCE + ']：')) || DEFAULT_INSTANCE;
    region = (await ask('区域 [' + DEFAULT_REGION + ']：')) || DEFAULT_REGION;
  }

  if (AUTO) {
    console.log('  实例  ' + instance + '  区域  ' + region + '   (--yes 自动确认)');
  } else {
    console.log('');
    if (!await confirm('确认部署 ' + v.mode + ' ' + v.commit.slice(0, 7) + ' 到 ' + instance + (v.mode==='frontend'?' 并热更新页面？':' 并切换服务？'))) {
      warn('已取消');
      process.exit(0);
    }
  }

  try {
    await deploy(v, instance, region);
  } catch (e) {
    bad('部署中断：' + e.message);
    if (await confirm('是否立即回退到上一版本？')) {
      try { await rollback(v, instance, region); }
      catch (e2) { bad('回退失败：' + e2.message); }
    }
    process.exit(1);
  } finally {
    rl?.close();
  }
}

const AUTO = process.argv.includes('--yes') || process.argv.includes('-y');

export { validatePackage, deploy, rollback, printValidation, DEFAULT_INSTANCE, DEFAULT_REGION };

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
