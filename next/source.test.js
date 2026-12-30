'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const fs = require('node:fs/promises');
const terminal = require('../engine/terminal');
const { markStock } = require('../engine/storage');
const { prepare, bindQuit } = require('./source');

const server = Object.freeze({ name: 'Source QA', port: 38151, slots: 8 });
const password = 'inert_fixture_only';
const exe = 'srcds_console_win64.exe';
const map = 'garrysmod/maps/gm_construct.bsp';

async function fixture(t) {
  const dir = await fs.realpath(__dirname);
  const root = await fs.mkdtemp(path.join(dir, 'source-fixture-'));
  t.after(async () => {
    assert.equal(path.dirname(root), dir);
    assert.match(path.basename(root), /^source-fixture-[a-z0-9]{6}$/i);
    assert.equal(await fs.realpath(root), root);
    await fs.rm(root, { recursive: true, maxRetries: 3 });
  });
  const game = path.join(root, 'game');
  await fs.mkdir(game);
  await fs.mkdir(path.join(root, 'data'));
  t.mock.method(terminal, 'enabled', () => true);
  const plan = await prepare(root);
  const file = key => path.join(game, key);
  async function write(key, bytes) {
    await fs.mkdir(path.dirname(file(key)), { recursive: true });
    await fs.writeFile(file(key), bytes);
  }
  // Dummy headers only, no executable sections or real game assets.
  async function stage({ appId = 4020, branch = '', subsystem = 3, validMap = true, skip } = {}) {
    const binary = Buffer.alloc(512);
    binary.write('MZ');
    binary.writeUInt32LE(64, 0x3c);
    binary.write('PE', 64);
    binary.writeUInt16LE(0x8664, 68);
    binary.writeUInt16LE(0x20b, 88);
    binary.writeUInt16LE(subsystem, 88 + 68);
    const bsp = Buffer.alloc(1036);
    if (validMap) bsp.write('VBSP');
    const files = {
      [exe]: binary, [map]: bsp, 'bin/win64/dedicated.dll': 'dummy',
      'bin/win64/engine.dll': 'dummy', 'garrysmod/bin/win64/server.dll': 'dummy',
      'garrysmod/gamemodes/sandbox/gamemode/init.lua': '-- dummy',
      'garrysmod/cfg/server.cfg': '//\r\n', 'garrysmod/cfg/autoexec.cfg': '\uFEFF',
      'Serves-U-Right-Steam.receipt': JSON.stringify({ appId, branch, buildId: '123456' }),
    };
    for (const [key, value] of Object.entries(files)) if (key !== skip) await write(key, value);
    await markStock(root);
  }
  return { root, game, write, file, stage, ...plan };
}

test('one isolated anonymous installation yields a private, password-protected LAN test plan', async t => {
  const { root, game, file, stage, installArgs, buildLaunch } = await fixture(t);
  assert.deepEqual(installArgs, ['+@ShutdownOnFailedCommand', '1', '+@NoPromptForPassword', '1',
    '+force_install_dir', game, '+login', 'anonymous', '+app_update', '4020', 'validate', '+quit']);
  assert.ok(Object.isFrozen(installArgs));
  await stage();
  await assert.rejects(prepare(root));
  const launch = await buildLaunch(server, password);
  assert.equal(launch.file, file(exe));
  assert.equal(launch.lockRoot, root);
  assert.equal(launch.cwd, game);
  assert.deepEqual(launch.redact, [password]);
  assert.deepEqual(launch.env, {});
  assert.equal(launch.stopLine, 'quit');
  assert.equal(launch.stopSignal, 'CONPTY_QUIT');
  assert.deepEqual(launch.args, ['-game', 'garrysmod', '-console', '-ip', '127.0.0.1', '-port', '38151',
    '-strictportbind', '-nomaster', '-noaddons', '-noworkshop', '-noconclr',
    '+sv_lan', '1', '+hide_server', '1', '+sv_password', password, '+hostname', 'Source QA',
    '+maxplayers', '8', '+gamemode', 'sandbox', '+map', 'gm_construct']);
  await assert.rejects(buildLaunch(server, password), /already/);
});

test('no arbitrary Source commands, tokens, addresses, weak credentials or non-ConPTY launch', async t => {
  const { stage, buildLaunch } = await fixture(t);
  await stage();
  for (const patch of [{ name: 'QA;quit' }, { name: 'QA\n' }, { name: 'QA +exec' }, { name: password },
    { port: '38151' }, { port: 0 }, { port: 65536 }, { slots: 33 }, { slots: 1 },
    { slots: 1.5 }, { token: 'fake' }, { host: '0.0.0.0' }, { args: [] }, { map: '../other' }]) {
    await assert.rejects(buildLaunch({ ...server, ...patch }, password));
  }
  for (const bad of [null, '', 'short', password + ';quit', password + '\r', password.repeat(2)]) {
    await assert.rejects(buildLaunch(server, bad));
  }
  terminal.enabled.mock.mockImplementation(() => false);
  await assert.rejects(buildLaunch(server, password), /ConPTY/);
});

test('only the verified console build, matching sandbox map and stable receipt qualify', async t => {
  for (const invalid of [{ skip: exe }, { skip: map }, { skip: 'garrysmod/bin/win64/server.dll' },
    { appId: 4000 }, { branch: 'dev' }, { subsystem: 2 }, { validMap: false }]) {
    const { stage, buildLaunch } = await fixture(t);
    await stage(invalid);
    await assert.rejects(buildLaunch(server, password));
  }
});

test('locks, shared paths, addons, state, custom config and changed map block the test', async t => {
  const { root, file, stage, write, buildLaunch } = await fixture(t);
  await stage();
  for (const lock of ['.lwc-process.lock', '.lwc-switch']) {
    const marker = path.join(root, lock);
    await fs.writeFile(marker, 'held');
    await assert.rejects(buildLaunch(server, password), /lock/);
    await fs.unlink(marker);
  }
  const alias = file('garrysmod/linked');
  await fs.symlink(path.join(root, 'data'), alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(buildLaunch(server, password));
  await fs.unlink(alias);
  await fs.link(file(exe), file('other.exe'));
  await assert.rejects(buildLaunch(server, password));
  await fs.unlink(file('other.exe'));
  for (const key of ['garrysmod/addons/example', 'garrysmod/data/example', 'garrysmod/sv.db',
    'garrysmod/cfg/autoexec.cfg', 'garrysmod/cfg/server.cfg']) {
    await write(key, 'sv_lan 0');
    await assert.rejects(buildLaunch(server, password));
    await fs.unlink(file(key));
  }
  await fs.appendFile(file(map), 'changed');
  await assert.rejects(buildLaunch(server, password), /changed/);
});

test('the proposed console hook has exactly one command and no force-stop fallback', () => {
  const writes = [];
  const make = () => Object.assign(new EventEmitter(), {
    pid: 12345, onExit(fn) { this.once('exit', fn); }, write(line) { writes.push(line); },
    kill() { assert.fail('must never terminate'); },
  });
  const live = make();
  const quit = bindQuit(live);
  assert.equal(quit('ignored'), true);
  assert.throws(quit);
  for (const change of [p => p.emit('exit'), p => p.emit('error'), p => { p.pid++; }]) {
    const pty = make();
    const stop = bindQuit(pty);
    change(pty);
    assert.throws(stop);
  }
  assert.throws(() => bindQuit({ write() {} }));
  assert.deepEqual(writes, ['quit\r']);
});
