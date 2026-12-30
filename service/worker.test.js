'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

const script = path.join(__dirname, 'worker.cjs');
const parent = fs.realpathSync.native(path.join(__dirname, '..'));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(parent, 'qa-worker-'));
  const original = fs.lstatSync(dir, { bigint: true });
  t.after(() => {
    assert.equal(path.dirname(dir), parent);
    assert.equal(fs.realpathSync.native(dir), dir);
    assert.equal(fs.lstatSync(dir, { bigint: true }).ino, original.ino);
    fs.rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  return dir;
}

function worker(temp, args = ['--console-test']) {
  const env = { TEMP: temp, TMP: temp, TMPDIR: temp };
  for (const name of ['SystemRoot', 'windir', 'NODE_PATH']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const child = spawn(process.execPath, [script, ...args], {
    cwd: path.dirname(temp), env, shell: false, windowsHide: true, stdio: 'pipe',
  });
  const output = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
  const exit = once(child, 'close');
  let error = '';
  child.stderr.on('data', chunk => { error += chunk; });
  async function expect(line) {
    assert.deepEqual(await output.next(), { value: line, done: false });
  }
  async function finished(code) {
    assert.deepEqual(await exit, [code, null]);
    assert.equal((await output.next()).done, true);
    assert.equal(error, '');
  }
  return { child, expect, finished, exit };
}

function inspect(dir) {
  const entries = fs.readdirSync(dir);
  assert.equal(entries.length, 1);
  assert.match(entries[0], /^node-gsc-test-[a-z0-9]{6}$/i);
  const home = path.join(dir, entries[0]);
  assert.equal(fs.realpathSync.native(home), home);
  const { servers, events } = read(path.join(home, 'fleet.json'));
  assert.equal(servers.length, 2);
  const [manual, selected] = servers;
  assert.equal(manual.autoStart, false);
  assert.equal(selected.autoStart, true);
  assert.equal(selected.backupOnStop, true);
  assert.ok(servers.every(row => row.game === 'practice'));
  const starts = events.filter(event => event.action === 'start');
  assert.deepEqual(starts.map(e => [e.id, e.actor, e.result]), [[selected.id, 'Startup', 'ok']]);
  const base = row => path.join(home, 'instances', row.id);
  assert.deepEqual(fs.readdirSync(path.join(base(manual), 'data')), []);
  assert.deepEqual(fs.readdirSync(path.join(base(selected), 'backups')), []);
  assert.deepEqual(read(path.join(base(selected), 'data', 'practice-world.json')), { saves: 1 });
  return base(selected);
}

for (const request of ['STOP', 'PRESHUTDOWN', 'EOF']) {
  test('a fresh Node worker drains a selected practice server on ' + request, { timeout: 40000 }, async t => {
    const dir = fixture(t);
    const { child, expect, finished, exit } = worker(dir);
    try {
      await expect('READY');
      inspect(dir);
      if (request === 'EOF') child.stdin.end();
      else {
        child.stdin.write('UNKNOWN\n' + request.slice(0, 2));
        await wait(20);
        child.stdin.write(request.slice(2) + '\r\n' + (request === 'STOP' ? 'STOP\n' : ''));
      }
      await expect('STOPPING');
      await expect('STOPPED');
      await finished(0);
      assert.deepEqual(fs.readdirSync(dir), []);
    } finally {
      child.stdin.end();
      await exit;
    }
  });
}

test('a rejected backup prevents a successful shutdown acknowledgement', { timeout: 40000 }, async t => {
  const dir = fixture(t);
  const { child, expect, finished, exit } = worker(dir);
  try {
    await expect('READY');
    const selected = inspect(dir);
    // Both ends of this link belong to the disposable practice fixture.
    fs.symlinkSync(path.join(selected, 'game'), path.join(selected, 'data', 'redirect'),
      process.platform === 'win32' ? 'junction' : 'dir');
    child.stdin.write('STOP\n');
    await expect('STOPPING');
    await expect('ERROR');
    await finished(1);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    child.stdin.end();
    await exit;
  }
});

test('refuses profile arguments and never uses the supplied directory', async t => {
  const dir = fixture(t);
  const { expect, finished } = worker(dir, ['--console-test', '--home', dir]);
  await expect('ERROR');
  await finished(1);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('refuses redirected temporary storage before creating a profile', async t => {
  const dir = fixture(t);
  const link = path.join(dir, 'redirect');
  const real = path.join(dir, 'storage');
  fs.mkdirSync(real);
  fs.symlinkSync(real, link, process.platform === 'win32' ? 'junction' : 'dir');
  const { expect, finished } = worker(link);
  await expect('ERROR');
  await finished(1);
  assert.deepEqual(fs.readdirSync(real), []);
});
