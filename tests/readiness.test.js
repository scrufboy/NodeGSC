'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { readiness } = require('../engine/readiness');

const simulatedHome = __dirname;
const tool = path.join(simulatedHome, 'steamcmd.exe');
const date = '2027-01-01T00:00:00Z';
const profile = Object.freeze({ id: 'valheim', shutdown: process.platform === 'win32' ? 'conpty' : 'sigint' });
const server = Object.freeze({
  game: 'valheim', name: 'hidden-server', world: 'hidden-world', port: 2456, slots: 10,
  password: 'hidden-credential', installed: true, backupOnStop: true, latest: date,
});
function fixture(t, bytes = 20n * (1024n ** 3n)) {
  const statfs = t.mock.method(fs, 'statfs', async () => ({ bsize: 4096n, bavail: bytes / 4096n }));
  const verifySteam = t.mock.fn(async () => true);
  const fleet = Object.freeze({ live: true, games: Object.freeze([profile]), servers: Object.freeze([server]) });
  const opts = Object.freeze({ home: simulatedHome, steam: tool, verifySteam, encryption: true, fleet });
  async function run(changes = {}) {
    const rows = await readiness({ ...opts, ...changes });
    assert.ok(Array.isArray(rows));
    for (const row of rows) {
      assert.deepEqual(Object.keys(row).sort(), ['detail', 'label', 'level']);
      assert.ok(['pass', 'warn', 'fail'].includes(row.level));
      assert.ok(row.label && row.detail);
    }
    assert.equal(new Set(rows.map(row => row.label)).size, rows.length);
    assert.doesNotMatch(JSON.stringify(rows), /hidden-|steamcmd\.exe|\\\\|https?:/i);
    return Object.fromEntries(rows.map(row => [row.label, row]));
  }
  return { run, statfs, verifySteam, fleet };
}

test('uses only the supplied verifier and free-space metadata, leaving a frozen fleet intact', async t => {
  const { run, statfs, verifySteam } = fixture(t);
  const rows = await run();
  assert.equal(Object.keys(rows).length, 9);
  assert.equal(rows['Game adapters'].level, 'pass');
  assert.equal(rows['Credential storage'].level, 'pass');
  assert.equal(rows['SteamCMD signature'].level, 'pass');
  assert.equal(rows['Backup coverage'].level, 'pass');
  assert.match(rows['Storage headroom'].detail, /20\.0 GiB/);
  assert.deepEqual(statfs.mock.calls[0].arguments, [simulatedHome, { bigint: true }]);
  assert.deepEqual(verifySteam.mock.calls[0].arguments, [tool]);
  assert.equal(verifySteam.mock.calls.length, 1);
});

test('a missing or unverified tool, encryption failure and low space are actionable', async t => {
  const { run, verifySteam, fleet } = fixture(t, 1024n ** 3n);
  const partial = await run({ encryption: false, steam: '' });
  assert.equal(partial['Storage headroom'].level, 'warn');
  assert.equal(partial['Credential storage'].level, 'fail');
  assert.equal(partial['SteamCMD signature'].level, 'warn');
  assert.equal(verifySteam.mock.calls.length, 0);
  const pending = { ...fleet, servers: [{ ...server, updateOnRestart: true, schedule: '0 6 * * *', next: date }] };
  assert.equal((await run({ fleet: pending, steam: null }))['SteamCMD signature'].level, 'fail');
  for (const verifier of [undefined, async () => false, async () => 'yes', async () => { throw Error('hidden-path'); }]) {
    assert.equal((await run({ verifySteam: verifier }))['SteamCMD signature'].level, 'fail');
  }
});

test('blocks remote path checks before calling any verifier or filesystem query', async t => {
  const { run, verifySteam, statfs } = fixture(t);
  const inspect = t.mock.method(fs, 'lstat', async () => { throw Error('hidden-read'); });
  for (const remote of ['\\\\host\\share\\hidden-path', '//host/share/hidden-path', 'relative']) {
    const rows = await run({ home: remote, steam: remote + '/steamcmd.exe' });
    assert.equal(rows['Storage headroom'].level, 'fail');
    assert.equal(rows['SteamCMD signature'].level, 'fail');
  }
  assert.equal(inspect.mock.calls.length, 0);
  assert.equal(verifySteam.mock.calls.length, 0);
  assert.equal(statfs.mock.calls.length, 0);
});

test('conflicts include archived reservations, blocked instances and unknown profiles', async t => {
  const { run, fleet } = fixture(t, 0n);
  const rows = await run({ fleet: {
    ...fleet, servers: [
      { ...server, game: 'hidden-unknown', reason: 'hidden-setup', blocked: true, schedule: '0 6 * * *', backupOnStop: false },
      { ...server, name: server.name.toUpperCase(), archived: true, port: 2457 },
    ],
  } });
  for (const label of ['Game adapters', 'Storage headroom', 'Server settings', 'Port reservations', 'Process and file locks', 'Backup coverage']) {
    assert.equal(rows[label].level, 'fail');
  }
});

test('practice mode, missing snapshots, pending work and damaged inventory remain distinguishable', async t => {
  const { run, fleet, statfs } = fixture(t);
  statfs.mock.mockImplementation(async () => { throw new Error('hidden-volume'); });
  const rows = await run({ fleet: {
    ...fleet, live: false, servers: [{ ...server, latest: null, task: 'hidden-job' }],
  } });
  for (const label of ['Storage headroom', 'Game adapters', 'Process and file locks', 'Backup coverage']) {
    assert.equal(rows[label].level, 'warn');
  }
  assert.equal((await run({ fleet: null }))['Server inventory'].level, 'fail');
});
