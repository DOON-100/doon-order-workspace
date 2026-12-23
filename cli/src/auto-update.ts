import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {version} from './catalog.js';
import {CliInvocation, cliInvocation} from './client.js';
import {CliError} from './errors.js';
import {StateStore} from './state.js';
import {UpdateService, type UpdateIdentity} from './update.js';

const script = fileURLToPath(import.meta.url);
const packageDir = path.dirname(path.dirname(script));
const root = path.dirname(path.dirname(packageDir));
const source = path.join(root, '.update-source');
const status = path.join(root, '.auto-update.json');
const lock = path.join(root, '.auto-update.lock');
const minute = 60_000;

async function read(file: string) {
  const stat = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 65536) throw Error('Invalid update state');
  return (await fs.readFile(file, 'utf8')).trim();
}

async function activeInstallation() {
  if (process.platform !== 'win32' || process.arch !== 'x64' ||
      process.env.DOON_CLI_AUTO_UPDATE === '0' || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
      path.basename(path.dirname(packageDir)) !== 'programs' ||
      path.relative(packageDir, process.execPath).toLowerCase() !== 'node.exe') return false;
  for (const dir of [root, path.dirname(packageDir), packageDir, path.join(root, 'bin')]) {
    const stat = await fs.lstat(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
  }
  const installed = JSON.parse(await read(path.join(packageDir, 'release.json')) || 'null');
  if (installed?.format !== 'doon-cli-windows-v1' || installed.platform !== 'win32-x64' ||
      installed.version !== version || installed.sourceDirty !== false || !/^[a-f0-9]{40}$/.test(installed.commit)) return false;
  const id = version + '-' + installed.commit.slice(0, 12);
  const shim = await read(path.join(root, 'bin', 'doon.cmd'));
  return path.basename(packageDir) === id && shim?.replaceAll('\r\n','\n') === '@echo off\n@call "%~dp0..\\programs\\' + id + '\\doon.cmd" %*';
}

export function due(previous: {checkedAt: number} | null, now = Date.now()) {
  return !previous || !Number.isSafeInteger(previous.checkedAt) ||
    new Date(previous.checkedAt).toDateString() !== new Date(now).toDateString();
}

async function ready() {
  const record = await read(status);
  if (!record) return true;
  try { return due(JSON.parse(record)); } catch { return true; }
}

export function canSchedule(command: string, operations: string[]) {
  return !['setup', 'logout', 'doctor', 'update check', 'update install', 'unknown'].includes(command) &&
    operations.some(action => action !== 'local');
}

async function trusted(store: StateStore, login: boolean) {
  if (!await activeInstallation() || (await store.config()).localHttp) return null;
  const identity = await store.updateIdentity();
  if (!identity) return null;
  if (login && await read(source) === null)
    await fs.writeFile(source, identity.configHash, {flag: 'wx', mode: 0o600});
  return await read(source) === identity.configHash ? identity : null;
}

export async function schedule(store: StateStore, login: boolean) {
  const identity = await trusted(store, login);
  if (!identity || !await ready()) return;
  const running = await fs.lstat(lock).catch(() => null);
  if (running && Date.now() - running.mtimeMs < 30 * minute) return;
  // Windows PowerShell 5 can leave inherited output pipes open in a detached Node child.
  // Start-Process releases those handles before the worker contacts the server.
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const launch = "$env:PSModulePath=[IO.Path]::Combine($PSHOME,'Modules'); $dir=[Environment]::CurrentDirectory; Start-Process -FilePath ([IO.Path]::Combine($dir,'node.exe')) -WorkingDirectory $dir -ArgumentList 'dist\\auto-update.js' -WindowStyle Hidden";
  const child = spawn(shell, ['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',launch], {
    cwd: packageDir, windowsHide: true, stdio: 'ignore',
    env: {...process.env, DOON_CLI_HOME: store.directory, DOON_CLI_AUTO_GUARD: JSON.stringify(identity)}
  });
  child.on('error', () => {});
}

export async function singleFlight(directory: string, task: () => Promise<void>) {
  try { await fs.mkdir(directory, {mode: 0o700}); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || Date.now() - stat.mtimeMs < 30 * minute) return;
    await fs.rmdir(directory);
    await fs.mkdir(directory, {mode: 0o700});
  }
  try { await task(); } finally { await fs.rmdir(directory); }
}

async function record(receipt: {status: string; version: string; checkedAt: number; errorCode?: string}) {
  const temp = status + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temp, JSON.stringify(receipt), {flag:'wx', mode:0o600});
    await fs.rename(temp, status);
  } finally { await fs.rm(temp, {force:true}); }
}

async function perform(store: StateStore, identity: UpdateIdentity) {
  const invocation = new CliInvocation();
  invocation.select('update install');
  let exitCode = 0;
  const checkedAt = Date.now();
  await record({status:'checking', version, checkedAt});
  const receipt: {status: string; version: string; errorCode?: string} = {status:'current', version};
  try {
    const result = await cliInvocation.run(invocation, () => new UpdateService(store).install(identity));
    if (result.updated) {
      receipt.status = 'updated';
      receipt.version = result.installedVersion;
    }
  } catch (error) {
    exitCode = error instanceof CliError ? error.exitCode : 1;
    receipt.status = 'failed';
    receipt.errorCode = error instanceof CliError ? error.code : 'UPDATE_FAILED';
  }
  await store.logOperation(invocation, exitCode).catch(() => {});
  await record({...receipt, checkedAt});
}

async function background() {
  const guard = process.env.DOON_CLI_AUTO_GUARD;
  delete process.env.DOON_CLI_AUTO_GUARD;
  if (!guard || !await activeInstallation()) return;
  const store = new StateStore();
  await singleFlight(lock, async () => {
    const identity = await trusted(store, false);
    if (identity && JSON.stringify(identity) === guard && await ready()) await perform(store, identity);
  });
}

// Separate entry point. The worker never parses or replays the user's command.
if (process.argv[1] && path.resolve(process.argv[1]) === script) await background().catch(() => {});
