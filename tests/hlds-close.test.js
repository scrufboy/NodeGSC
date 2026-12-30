'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { requestHldsClose } = require('../engine/hlds-close');

const windows = { skip: process.platform !== 'win32' };
function fixture(t) {
  const parent = fs.realpathSync.native(process.cwd());
  const home = fs.mkdtempSync(path.join(parent, "qa-hlds O'Brien & "));
  t.after(() => {
    assert.equal(path.dirname(home), parent);
    assert.equal(fs.realpathSync.native(home), home);
    fs.rmSync(home, { recursive: true, maxRetries: 3 });
  });
  const id = randomUUID();
  const pid = process.pid + 17;
  const dir = path.join(home, 'instances', id);
  fs.mkdirSync(path.join(dir, 'game'), { recursive: true });
  const exe = path.join(dir, 'game', 'hlds.exe');
  const lock = path.join(dir, '.lwc-process.lock');
  const header = { id, owner: process.pid, created: new Date().toISOString(), nonce: randomUUID() };
  function write(owner = header, child = { pid }) {
    fs.writeFileSync(lock, JSON.stringify(owner) + '\n' + JSON.stringify(child) + '\n');
  }
  fs.writeFileSync(exe, 'synthetic');
  write();
  return { id, pid, dir, lock, header, exe, write, invoke: () => requestHldsClose(pid, exe, dir, id) };
}

test('refuses invalid PIDs and never attempts a platform fallback', async t => {
  const calls = t.mock.method(cp, 'execFile', () => { throw Error(); });
  for (const pid of [0, -1, 1.5, process.pid, null, '7', 2 ** 32]) {
    await assert.rejects(requestHldsClose(pid, 'hlds.exe', '.', randomUUID()), /No forced termination/);
  }
  assert.equal(calls.mock.callCount(), 0);
});

test('requires the exact supervisor record and isolated image', windows, async t => {
  const calls = t.mock.method(cp, 'execFile', () => { throw Error(); });
  const f = fixture(t);
  for (const patch of [
    { owner: process.pid + 1 }, { id: randomUUID() }, { created: 'bad' },
    { created: new Date(0).toISOString() }, { created: new Date(Date.now() + 60000).toISOString() },
    { nonce: null },
  ]) {
    f.write({ ...f.header, ...patch });
    await assert.rejects(f.invoke());
  }
  f.write(f.header, { pid: f.pid + 1 });
  await assert.rejects(f.invoke());
  f.write();
  fs.appendFileSync(f.lock, '{"pid":1}\n');
  await assert.rejects(f.invoke());
  f.write();
  await assert.rejects(requestHldsClose(f.pid, f.exe, f.dir, randomUUID()));
  await assert.rejects(requestHldsClose(f.pid, f.exe + '.other', f.dir, f.id));
  fs.linkSync(f.exe, path.join(f.dir, 'link'));
  await assert.rejects(f.invoke());
  fs.unlinkSync(path.join(f.dir, 'link'));
  fs.linkSync(f.lock, path.join(f.dir, 'alias'));
  await assert.rejects(f.invoke());
  assert.equal(calls.mock.callCount(), 0);
});

test('delivery is a single bounded command with literal credentials-free input and static failures', windows, async t => {
  const f = fixture(t);
  const replies = [Error('private detail'), 'unexpected output', 'delivered\r\n'];
  const calls = t.mock.method(cp, 'execFile', (exe, args, options, callback) => {
    const reply = replies.shift();
    if (reply instanceof Error) callback(reply);
    else callback(null, reply);
  });
  await assert.rejects(f.invoke(), err => !/private detail/.test(err.message) && /HLDS/.test(err.message));
  await assert.rejects(f.invoke());
  await f.invoke();
  assert.equal(calls.mock.callCount(), 3);
  const [ps, args, options] = calls.mock.calls[2].arguments;
  assert.equal(ps, path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'));
  assert.deepEqual(args.slice(0, -1), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
  assert.equal(options.shell, false);
  assert.ok(options.windowsHide && options.timeout <= 20000);
  const request = JSON.parse(Buffer.from(options.env.GSC_HLDS, 'base64').toString('utf8'));
  assert.equal(request.raw, fs.readFileSync(f.lock, 'utf8'));
  assert.equal(request.exe, f.exe);
  assert.equal(request.owner, process.pid);
  const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  assert.match(script, /GetConsoleProcessList\(members, 4\) != 2/);
  assert.match(script, /GetConsoleWindow\(\) != window/);
  assert.match(script, /File.ReadAllText\(file\) != expected/);
  assert.match(script, /child\.Path -ine \$request\.exe/);
  assert.doesNotMatch(script, /SendKeys|TerminateProcess|Stop-Process|\.Kill\(|taskkill|Invoke-Expression|O'Brien/i);
});

test('Windows PowerShell can compile the helper and pack only quit + Enter without attaching', windows, async t => {
  const f = fixture(t);
  const execute = promisify(cp.execFile);
  const calls = t.mock.method(cp, 'execFile', (exe, args, options, callback) => callback(null, 'delivered'));
  await f.invoke();
  const [ps, args, options] = calls.mock.calls[0].arguments;
  calls.mock.restore();
  const source = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  const parts = source.split('$request=[Text.Encoding]');
  assert.equal(parts.length, 2);
  // Compile the real helper, but invoke only the key builder.
  const method = parts[0].match(/static byte\[\] QuitKeys\(\) \{[\s\S]+?return keys;\s*\}/);
  assert.ok(method);
  const probe = parts[0] + "\n$m=[HldsConsole].GetMethod('QuitKeys',[Reflection.BindingFlags]'NonPublic,Static')\n" +
    "[Convert]::ToBase64String($m.Invoke($null,$null))\n";
  assert.doesNotMatch(probe, /::Request\(|Get-Process|GSC_HLDS/);
  const { stdout } = await execute(ps, [...args.slice(0, -1), Buffer.from(probe, 'utf16le').toString('base64')],
    { ...options, env: { ...options.env, GSC_HLDS: '', TMP: f.dir, TEMP: f.dir } });
  const records = Buffer.from(stdout.trim(), 'base64');
  assert.equal(records.length, 200);
  for (let index = 0; index < 10; index++) {
    const offset = index * 20;
    const q = 'quit\r'[Math.floor(index / 2)];
    assert.equal(records.readUInt16LE(offset), 1);
    assert.equal(records.readUInt32LE(offset + 4), 1 - index % 2);
    assert.equal(records.readUInt16LE(offset + 8), 1);
    assert.equal(records.readUInt16LE(offset + 10), q.toUpperCase().charCodeAt(0));
    assert.equal(records.readUInt16LE(offset + 14), q.charCodeAt(0));
  }
});
