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

test('only fresh Blackwake report metadata marks a crash, without reading either file', t => {
  const {game, file}=fixture(t);
  const {watchBlackwakeReports}=require('../engine/window-close');
  const exe=path.join(game, 'BlackwakeServer.exe');
  const previous=path.join(game, '2025-12-03_142000');
  fs.mkdirSync(previous);
  fs.writeFileSync(path.join(previous,'error.log'),'private test');
  assert.equal(watchBlackwakeReports(file),null);
  const read=t.mock.method(fs,'readFileSync',()=>{throw Error('No dump contents');});
  const check=watchBlackwakeReports(exe);
  assert.equal(check(),'');
  fs.writeFileSync(path.join(previous,'error.log'),'changed report metadata');
  assert.match(check(),/wrote a crash report/);
  const next=watchBlackwakeReports(exe);
  const current=path.join(game,'2025-12-03_151203');
  fs.mkdirSync(current);
  assert.equal(next(),'');
  fs.writeFileSync(path.join(current,'crash.dmp'),'private');
  assert.match(next(),/wrote a crash report/);
  assert.doesNotMatch(next(),/private test|qa-winclose|2025-/);
  assert.equal(read.mock.callCount(),0);
  read.mock.restore();
});

const fakePid = 2147483645;
function lockFixture(game, changes = {}, pid = fakePid) {
  const root = path.dirname(game);
  const lock = path.join(root, '.lwc-process.lock');
  const state = { id: path.basename(root), owner: process.pid, created: new Date().toISOString(),
    nonce: require('node:crypto').randomUUID(), ...changes };
  fs.writeFileSync(lock, JSON.stringify(state) + '\n' + JSON.stringify({ pid }) + '\n');
  return lock;
}
for (const image of ['CoreKeeperServer.exe', 'BlackwakeServer.exe']) {
test(image + ' requests a PID-only close with process, owner, creation, image and lock checks', { skip: !win }, async t => {
  const { calls, game, file } = fixture(t);
  const target = path.join(game, image);
  fs.copyFileSync(file, target);
  await requestWindowClose(fakePid, file);
  const lock = lockFixture(game);
  await requestWindowClose(fakePid, target);
  assert.doesNotMatch(calls[0].args.at(-1), /taskkill|\/PID/i);
  const { args, options } = calls[1];
  const script = args.at(-1);
  assert.equal(options.env.NODEGSC_WINDOW_EXE, target);
  assert.equal(options.env.NODEGSC_WINDOW_PID, String(fakePid));
  assert.equal(options.shell, false);
  assert.equal(options.env.NODEGSC_OWNER, String(process.pid));
  assert.equal(options.env.PATHEXT, '.EXE');
  assert.equal(options.env.PSModuleAnalysisCachePath, 'NUL');
  assert.equal(options.env.PATH, undefined);
  assert.equal(options.env.NODEGSC_LOCK, fs.readFileSync(lock, 'utf8'));
  assert.match(script, /GetProcessById.*\.Handle.*SessionId.*MainModule.FileName.*OrdinalIgnoreCase.*CoreKeeperServer\.exe.*StartTime.*ParentProcessId.*NODEGSC_OWNER.*taskkill\.exe.*ReadAllText.*NODEGSC_LOCK.*HasExited.*\/PID.*LASTEXITCODE.*Dispose\(\)/s);
  assert.match(script, /-notin @\("CoreKeeperServer.exe", "BlackwakeServer.exe"\)/);
  assert.equal(script.split('\n').filter(l => l.includes('&')).join('').trim(), '& $tool /PID $target.Id | Out-Null');
  assert.doesNotMatch(script, /Stop-Process|\/(?:F|T|IM)\b|\.Kill\(|Invoke-Expression|ExecutionPolicy|TerminateProcess/i);
  assert.ok(!script.includes(target) && !script.includes(String(fakePid)));
});

test(image + ' refuses missing, malformed, unrelated and aliased process locks', { skip: !win }, async t => {
  const { calls, game, file } = fixture(t);
  const target = path.join(game, image);
  fs.copyFileSync(file, target);
  const rejected = () => assert.rejects(requestWindowClose(fakePid, target), /No forced/);
  await rejected();
  for (const edit of [{ id: 'other' }, { owner: process.pid + 1 }, { created: 'invalid' }, { nonce: '' }]) {
    lockFixture(game, edit);
    await rejected();
  }
  lockFixture(game, {}, fakePid - 1);
  await rejected();
  fs.appendFileSync(lockFixture(game), '{"pid":1}\n');
  await rejected();
  fs.linkSync(lockFixture(game), path.join(game, 'alias'));
  await rejected();
  assert.equal(calls.length, 0);
});
}

test('only active, known server windows receive the literal close request', { skip: !win }, async t => {
  const { calls, file, other, game } = fixture(t);
  await requestWindowClose(fakePid, file);
  await requestWindowClose(fakePid, other);
  for (const key of ['Over_The_Top_WWI.exe', 'TABG.exe', 'CoreKeeperServer.exe']) {
    const target = path.join(game, key);
    fs.copyFileSync(file, target);
    if (key === 'CoreKeeperServer.exe') lockFixture(game);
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
  assert.equal(options.env.PSModuleAnalysisCachePath, 'NUL');
  assert.equal(Object.keys(options.env).length, 5);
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
