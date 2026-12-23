import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {canSchedule, due, singleFlight} from '../dist/auto-update.js';
import {session, store, temporary} from './helpers.mjs';

test('one automatic check per local calendar day, even across a failed update or a version switch', () => {
  const start = new Date(2026, 11, 31, 0, 1).getTime();
  const end = new Date(2026, 11, 31, 23, 59).getTime();
  const midnight = new Date(2027, 0, 1, 0, 0).getTime();
  assert.equal(due(null, start), true);
  assert.equal(due({checkedAt:'invalid'}, start), true);
  for (const status of ['checking', 'failed', 'updated', 'current']) {
    assert.equal(due({status,checkedAt:start}, end), false);
    assert.equal(due({status,checkedAt:end}, midnight), true);
  }
});

test('local, diagnostic, logout and manual update commands never schedule background work', () => {
  for (const command of ['setup','logout','doctor','update check','update install','unknown'])
    assert.equal(canSchedule(command,['auth']), false);
  for (const command of ['commands','modules','version','help'])
    assert.equal(canSchedule(command,['local']), false);
  for (const command of ['login','whoami','sales entry rules','sales entry fill-apply'])
    assert.equal(canSchedule(command,['view']), true);
});

test('concurrent invocations share a lock and stale empty locks recover safely', async () => {
  const lock = path.join(await temporary(), '.auto-update.lock');
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const owner = singleFlight(lock, async () => {entered.resolve(); await gate.promise;});
  await entered.promise;
  await Promise.all(Array.from({length:10}, () => singleFlight(lock, async () => assert.fail('overlapping worker'))));
  gate.resolve();
  await owner;
  await fs.mkdir(lock);
  await fs.utimes(lock, new Date(0), new Date(0));
  let invoked = 0;
  await singleFlight(lock, async () => {invoked++;});
  assert.equal(invoked, 1);
  await assert.rejects(singleFlight(lock, async () => {throw Error('fixture');}), /fixture/);
  await assert.rejects(fs.stat(lock), {code:'ENOENT'});
});

test('background identity follows encrypted state, never clears an expired session or stores its value',async () => {
  const state = await store(), origin = 'https://employee.test';
  await state.setup(origin,false);
  assert.equal(await state.updateIdentity(), null);
  await state.saveSession({...session(origin), expiresAt:1});
  const a = await state.updateIdentity();
  assert.match(a.sessionHash, /^[0-9a-f]{64}$/);
  assert.equal(await state.session(await state.config(), {clearExpired:false}), null);
  assert.equal(await state.hasSession(), true);
  await state.saveSession(session(origin));
  const b = await state.updateIdentity();
  assert.equal(a.configHash,b.configHash);
  assert.notEqual(a.sessionHash,b.sessionHash);
  await state.clearSession();
  assert.equal(await state.updateIdentity(), null);
});
