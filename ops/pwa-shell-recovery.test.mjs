import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(
  new URL('../apps/web/public/runtime-config.js', import.meta.url),
  'utf8',
);
const version = '9.9.9-test';
const sessionKey = 'openclockwork.shellReload';

// Execute the actual parser-blocking resource. The old bundle cannot provide
// any new recovery APIs, and other tabs may still be using the same worker.
async function openShell({
  shellVersion,
  webVersion = version,
  profile = {},
  controller = {},
  pathname = '/',
  session = new Map(),
  blocked = false,
  earlyActivation = false,
  offline = false,
} = {}) {
  const workers = new EventTarget();
  workers.controller = controller;
  const activate = () => {
    workers.controller = {};
    workers.dispatchEvent(new Event('controllerchange'));
  };
  const calls = { reads: 0, updates: 0, reloads: 0 };
  workers.getRegistration = async () => ({
    update: async () => calls.updates++,
  });
  let expire;
  runInNewContext(source, {
    document: {
      currentScript: {
        dataset: { ocwSecurity: '1', ocwVersion: shellVersion },
      },
    },
    window: {
      __OPENClockwork_CONFIG__: { securityRelay: true, webVersion },
      location: { pathname, reload: () => calls.reloads++ },
    },
    navigator: { serviceWorker: workers },
    sessionStorage: {
      getItem(key) {
        if (blocked) throw Error('Storage disabled');
        return session.get(key);
      },
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    },
    setTimeout: (callback) => {
      expire = callback;
    },
    clearTimeout: () => {
      expire = undefined;
    },
    fetch: async (url, options) => {
      assert.equal(url, '/runtime-security.json');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      calls.reads++;
      if (offline) throw Error('Offline');
      if (earlyActivation) activate();
      return Response.json({
        version,
        protectedBrowser: false,
        strongPasswords: false,
        passkeys: false,
        ...profile,
      });
    },
  });
  await setImmediate();
  return { calls, activate, expire, session };
}

test('a cached 2.10 shell reloads only after the new worker takes control', async () => {
  const { calls, activate, session } = await openShell();
  assert.deepEqual(calls, { reads: 1, updates: 1, reloads: 0 });
  activate();
  activate();
  assert.equal(calls.reloads, 1);
  assert.equal(session.get(sessionKey), version);
});

test('a worker that takes over during the profile read is not missed', async () => {
  const { calls } = await openShell({
    shellVersion: '9.9.8-test',
    earlyActivation: true,
    profile: { protectedBrowser: true, passkeys: true },
  });
  assert.deepEqual(calls, { reads: 1, updates: 0, reloads: 1 });
});

test('a second stale response cannot loop and a current shell re-arms recovery', async () => {
  const session = new Map([
    [sessionKey, version],
    ['another-key', 'keep'],
  ]);
  const stale = await openShell({ session });
  stale.activate();
  assert.deepEqual(stale.calls, { reads: 0, updates: 0, reloads: 0 });
  const current = await openShell({ session, shellVersion: version });
  current.activate();
  assert.deepEqual(current.calls, { reads: 0, updates: 0, reloads: 0 });
  assert.deepEqual([...session], [['another-key', 'keep']]);
});

test('a genuine mismatch, invalid profile or outage stays on manual retry', async () => {
  for (const options of [
    { profile: { version: '9.9.7-test' } },
    { profile: { passkeys: true, protectedBrowser: false } },
    { profile: { strongPasswords: null } },
    { offline: true },
  ]) {
    const { calls, activate } = await openShell(options);
    activate();
    assert.deepEqual(calls, { reads: 1, updates: 0, reloads: 0 });
  }
});

test('no intervention in a kiosk, uncontrolled tab or without loop protection', async () => {
  for (const options of [
    { pathname: '/kiosk' },
    { pathname: '/kiosk/' },
    { pathname: '/kiosk.html' },
    { controller: null },
    { blocked: true },
    { webVersion: '2.10.1' },
  ]) {
    const { calls, activate } = await openShell(options);
    activate();
    assert.deepEqual(calls, { reads: 0, updates: 0, reloads: 0 });
  }
});

test('a later update cannot reload an expired startup attempt', async () => {
  const { calls, activate, expire } = await openShell();
  expire();
  activate();
  assert.deepEqual(calls, { reads: 1, updates: 1, reloads: 0 });
});
