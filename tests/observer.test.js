'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createObserver } = require('../engine/observer');

const MiB = 1024 * 1024;
const row = (ProcessName, Id, CPU = 1, Birth = '123') => ({
  ProcessName, Id, CPU, Birth, WorkingSet64: 64 * MiB, Path: 'private', CommandLine: 'private',
});

function fixture(reply) {
  const calls = [];
  let time = 0;
  let reads = 0;
  const observer = createObserver({
    platform: 'win32',
    systemRoot: 'C:\\Windows',
    now: () => time,
    system: {
      totalmem: () => 1024 * MiB,
      freemem: () => 256 * MiB,
      cpus: () => {
        reads++;
        return Array.from({ length: 4 }, () => ({
          times: { user: time / 4, sys: 0, nice: 0, irq: 0, idle: time * 3 / 4 },
        }));
      },
    },
    execute: async (...args) => {
      calls.push(args);
      return { stdout: JSON.stringify(await reply(calls.length)) };
    },
  });
  return { ...observer, calls, reads: () => reads, tick: millis => { time += millis; } };
}

test('one hidden, bounded, allowlisted process query and no extra output fields', async () => {
  const f = fixture(() => [
    row('WindowsGSM.exe', 10), row('Valheim_Server', 40), row('ProjectZomboidServer64', 30),
    row('java', 50), row('javaw.exe', 51), row('ProjectZomboid64', 52), row('valheim', 53),
    row('rustdedicated', 20), row('not_valheim_server', 21), row('terrariaserver', -1),
    row('valheim_server', 40), null,
  ]);
  const data = await f.sample();
  assert.deepEqual(data, {
    cpuPercent: null, memoryMB: 768, totalMB: 1024, managerRunning: true,
    sampledAt: '1970-01-01T00:00:00.000Z',
    external: [
      { name: 'Project Zomboid', pid: 30, memoryMB: 64, cpuPercent: null },
      { name: 'Rust', pid: 20, memoryMB: 64, cpuPercent: null },
      { name: 'Valheim', pid: 40, memoryMB: 64, cpuPercent: null },
    ],
  });
  const [exe, args, options] = f.calls[0];
  assert.match(exe, /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
  assert.ok(args.includes('-NoProfile') && args.includes('-NonInteractive'));
  assert.match(args.at(-1), /Get-Process -Name/);
  assert.doesNotMatch(args.at(-1), /-ComputerName|CommandLine|UserName|Path|kill|Stop-Process|java|Invoke-/i);
  assert.equal(options.windowsHide, true);
  assert.equal(options.shell, false);
  assert.ok(options.timeout > 0 && options.timeout < 20000);
  assert.deepEqual(Object.keys(options.env).sort(), ['PSModulePath', 'SystemRoot', 'windir']);
  data.external[0].pid = 1;
  assert.equal((await f.sample()).external[0].pid, 30);
  f.close();
});

test('rate limit, shared requests, CPU normalized to host capacity, PID reuse protection', async () => {
  const f = fixture(n => [row('valheim_server.exe', 77, n * 20, n > 2 ? '456' : '123')]);
  await Promise.all([f.sample(), f.sample(), f.sample()]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.reads(), 1);
  f.tick(19999);
  const early = await f.sample();
  assert.equal(f.calls.length, 1);
  assert.equal(early.cpuPercent, 25);
  assert.equal(early.external[0].cpuPercent, null);
  f.tick(1);
  assert.equal((await f.sample()).external[0].cpuPercent, 25);
  assert.equal(f.calls.length, 2);
  f.tick(20000);
  assert.equal((await f.sample()).external[0].cpuPercent, null);
  f.close();
});

test('timeouts preserve the last successful process list and timestamp without retry storms', async () => {
  const f = fixture(n => {
    if (n === 2) throw new Error('unavailable');
    if (n === 3) return null;
    if (n > 3) return [];
    return [row('windowsgsm', 1), row('bedrock_server', 2)];
  });
  const previous = await f.sample();
  for (let i = 0; i < 2; i++) {
    f.tick(20000);
    const stale = await f.sample();
    assert.equal(stale.managerRunning, true);
    assert.equal(stale.sampledAt, previous.sampledAt);
    assert.deepEqual(stale.external, previous.external);
    await f.sample();
  }
  assert.equal(f.calls.length, 3);
  f.tick(20000);
  const cleared = await f.sample();
  assert.equal(cleared.managerRunning, false);
  assert.deepEqual(cleared.external, []);
  f.close();
});

test('close cancels the outstanding query and prevents any further collection', async () => {
  let release;
  const f = fixture(() => new Promise(resolve => { release = resolve; }));
  const pending = f.sample();
  f.close();
  assert.equal(f.calls[0][2].signal.aborted, true);
  release([row('valheim_server', 123)]);
  assert.deepEqual((await pending).external, []);
  f.tick(100000);
  await f.sample();
  assert.equal(f.calls.length, 1);
  assert.equal(f.reads(), 1);
});

test('failed host counters do not trigger a process query off Windows', async () => {
  let calls = 0;
  const observer = createObserver({
    platform: 'linux',
    execute: async () => { calls++; },
    system: { totalmem: () => { throw new Error('missing'); } },
  });
  const sample = await observer.sample();
  assert.equal(calls, 0);
  assert.equal(sample.memoryMB, null);
  assert.equal(sample.cpuPercent, null);
  assert.deepEqual(sample.external, []);
  observer.close();
});
