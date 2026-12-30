'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { requestWindowClose } = require('../engine/window-close');

// Never send a real request. Mock execFile before constructing any fixture.
const win = process.platform === 'win32' && process.arch === 'x64';
function fixture(t, result = [null, 'requested', '']) {
  const calls = [];
  t.mock.method(childProcess, 'execFile', (file, args, options, callback) => {
    calls.push({ file, args, options });
    callback(...result);
  });
  const parent = fs.realpathSync.native(process.cwd());
  const cwd = fs.mkdtempSync(path.join(parent, 'qa-winclose-'));
  t.after(() => {
    assert.equal(fs.realpathSync.native(cwd), cwd);
    assert.equal(path.dirname(cwd), parent);
    assert.match(path.basename(cwd), /^qa-winclose-[a-z0-9]+$/i);
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  });
  const game = path.join(cwd, "Folder ' & test", 'game');
  fs.mkdirSync(game, { recursive: true });
  const bytes = Buffer.alloc(512);
  bytes.writeUInt16LE(0x5a4d);
  bytes.writeUInt32LE(64, 60);
  bytes.writeUInt32LE(0x4550, 64);
  bytes.writeUInt16LE(0x8664, 68);
  bytes.writeUInt16LE(0x20b, 88);
  const file = path.join(game, 'DayZServer_x64.exe');
  const other = path.join(game, 'arma3server_x64.exe');
  for (const key of [file, other, path.join(game, 'unknown.exe'), path.join(cwd, 'DayZServer_x64.exe')])
    fs.writeFileSync(key, bytes);
  return { calls, game, file, other, cwd };
}

const fakePid = 2147483645;
test('only active, known server windows receive the literal close request', { skip: !win }, async t => {
  const { calls, file, other, game } = fixture(t);
  await requestWindowClose(fakePid, file);
  await requestWindowClose(fakePid, other);
  for (const key of ['Over_The_Top_WWI.exe', 'TABG.exe', 'CoreKeeperServer.exe']) {
    const target = path.join(game, key);
    fs.copyFileSync(file, target);
    await requestWindowClose(fakePid, target);
    assert.equal(calls.at(-1).options.env.NODEGSC_WINDOW_EXE, target);
  }
  const core = path.join(game, 'CoreKeeperServer.exe');
  const x86 = fs.readFileSync(core);
  x86.writeUInt16LE(0x14c, 68);
  x86.writeUInt16LE(0x10b, 88);
  fs.writeFileSync(core, x86);
  await assert.rejects(requestWindowClose(fakePid, core), /No forced/);
  assert.equal(calls.length, 5);
  assert.deepEqual(calls[0].args, calls[1].args);
  assert.equal(calls[1].options.env.NODEGSC_WINDOW_EXE, other);
  const { file: shell, args, options } = calls[0];
  assert.equal(shell, path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  assert.deepEqual(args.slice(0, -1), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command']);
  const script = args.at(-1);
  assert.ok(!script.includes(file) && !script.includes(String(fakePid)));
  assert.match(script, /GetProcessById.*\.Handle.*HasExited.*SessionId.*MainModule.FileName.*OrdinalIgnoreCase.*MainWindowHandle.*HasExited.*CloseMainWindow\(\)/s);
  assert.doesNotMatch(script, /Stop-Process|taskkill|\.Kill\(|Invoke-Expression|ExecutionPolicy/i);
  assert.equal(options.shell, false);
  assert.equal(options.windowsHide, true);
  assert.ok(options.timeout > 0 && options.timeout <= 10000);
  assert.equal(options.env.NODEGSC_WINDOW_PID, String(fakePid));
  assert.equal(options.env.NODEGSC_WINDOW_EXE, file);
  assert.equal(Object.keys(options.env).length, 4);
});

test('the helper never starts for invalid identities, aliases or corrupt headers', async t => {
  const { calls, game, file, other, cwd } = fixture(t);
  for (const pid of [undefined, 0, 4, 2147483648, -3, 10.1, '100', process.pid])
    await assert.rejects(requestWindowClose(pid, file), /No forced/);
  for (const name of [undefined, 'server.exe', path.join(cwd, 'DayZServer_x64.exe'), path.join(game, 'unknown.exe'),
    file + ':other', path.join(cwd, 'missing', 'game', 'DayZServer_x64.exe')])
    await assert.rejects(requestWindowClose(fakePid, name), /No forced/);
  fs.writeFileSync(other, 'invalid');
  await assert.rejects(requestWindowClose(fakePid, other), /No forced/);
  const alias = path.join(cwd, 'linked');
  fs.symlinkSync(path.dirname(game), alias, 'junction');
  await assert.rejects(requestWindowClose(fakePid, path.join(alias, 'game', path.basename(file))), /No forced/);
  fs.linkSync(file, path.join(game, 'copy'));
  await assert.rejects(requestWindowClose(fakePid, file), /No forced/);
  assert.equal(calls.length, 0);
});

test('missing windows, blocked requests or helper faults fail closed without retries or output leaks', { skip: !win }, async t => {
  const result = [];
  const { calls, file } = fixture(t, result);
  for (const args of [[Error('private detail'), '', ''], [null, 'private detail', ''],
    [null, 'requested', 'private detail'], [null, '', '']]) {
    result.splice(0, result.length, ...args);
    await assert.rejects(requestWindowClose(fakePid, file), error =>
      /No forced/.test(error.message) && !error.message.includes(file) && !error.message.includes('private'));
  }
  assert.equal(calls.length, 4);
});
