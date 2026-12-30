'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { definitions, complete, launch } = require('../engine/hosting-games');
const catalogue = require('../engine/builtins.json');

// Deliberately inert header bytes and tiny sentinel files. No executable
// payload, subprocess, game, Steam client, credentials or network required.
function header() {
  const bytes = Buffer.alloc(512);
  bytes.writeUInt16LE(0x5a4d, 0);
  bytes.writeUInt32LE(128, 60);
  bytes.writeUInt32LE(0x4550, 128);
  bytes.writeUInt16LE(0x8664, 132);
  bytes.writeUInt16LE(0x20b, 152);
  return bytes;
}

const programs = {
  ARKSE: 'ShooterGame/Binaries/Win64/ShooterGameServer.exe',
  ArkSurvivalAscended: 'ShooterGame/Binaries/Win64/ArkAscendedServer.exe',
  ArkSAwithServerAPI: 'ShooterGame/Binaries/Win64/ArkAscendedServer.exe',
  CE: 'ConanSandbox/Binaries/Win64/ConanSandboxServer-Win64-Shipping.exe',
  SE: 'DedicatedServer64/SpaceEngineersDedicated.exe',
};
const byCode = code => definitions.find(def => def.code === code);

function put(file, bytes = 'fixture') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

function fixture(t, def) {
  const tmp = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(tmp, 'gsc hosting '));
  t.after(() => {
    assert.equal(path.dirname(root), tmp);
    assert.match(path.basename(root), /^gsc hosting [a-zA-Z0-9]+$/);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const cwd = path.join(root, 'game');
  const data = path.join(root, 'data');
  fs.mkdirSync(data);
  put(path.join(cwd, programs[def.code]), header());
  for (const relative of def.required) put(path.join(cwd, relative));
  return {
    cwd, data,
    server: { game: def.id, name: 'Synthetic Lab', world: 'Test_World-2', slots: 6, port: 31000 },
    password: def.requiresPassword ? 'Fixture_123' : undefined,
  };
}

test('each reviewed Windows profile retains the exact catalogue identity and storage policy', () => {
  assert.deepEqual(definitions.map(d => d.code), Object.keys(programs));
  assert.ok(Object.isFrozen(definitions));
  for (const def of definitions) {
    const found = catalogue.filter(row => row.code === def.code);
    assert.equal(found.length, 1);
    assert.equal(def.id, def.code.toLowerCase());
    assert.equal(def.appId, found[0].appId);
    assert.equal(def.name, found[0].name);
    assert.equal(def.executable.win32, programs[def.code]);
    assert.equal(def.executable.linux, 'unsupported');
    assert.equal(def.shutdown.linux, 'unsupported');
    assert.equal(def.shutdown.win32, 'conpty');
    assert.equal(def.storage, 'installation');
    assert.equal(def.portSpan, ['ARKSE', 'CE'].includes(def.code) ? 3 : 2);
    assert.equal(def.requiresPassword, ['ARKSE', 'ArkSurvivalAscended', 'ArkSAwithServerAPI'].includes(def.code));
    assert.equal(Boolean(def.manual), def.appId === null || def.code==='ArkSAwithServerAPI');
    assert.ok(def.defaultSlots > 0 && def.defaultSlots <= def.maxSlots);
    assert.ok(Object.isFrozen(def) && Object.isFrozen(def.executable) && Object.isFrozen(def.required));
  }
});

for (const def of definitions) {
  test(def.code + ' checks the Windows image, catalogue identity and every required file', t => {
    const options = fixture(t, def);
    const { cwd } = options;
    assert.equal(complete(cwd, def), true);
    assert.equal(complete(cwd, { ...def, shutdown: def.shutdown.win32 }), true);
    for (const bad of [{ appId: -1 }, { code: 'other' }, { id: 'other' }, { executable: { win32: 'fake.exe' } }]) {
      const spoofed = { ...def, ...bad };
      assert.equal(complete(cwd, spoofed), false);
      assert.throws(() => launch(options, spoofed));
    }
    const exe = path.join(cwd, programs[def.code]);
    for (const bytes of [Buffer.alloc(0), Buffer.alloc(512), header().subarray(0, 64)]) {
      put(exe, bytes);
      assert.equal(complete(cwd, def), false);
    }
    for (const [offset, value] of [[60, 0xffffffff], [128, 0], [132, 0], [150, 0x2000]]) {
      const bytes = header();
      bytes.writeUInt32LE(value, offset);
      put(exe, bytes);
      assert.equal(complete(cwd, def), false);
    }
    put(exe, header());
    for (const relative of def.required) {
      const file = path.join(cwd, relative);
      fs.unlinkSync(file);
      assert.equal(complete(cwd, def), false);
      put(file, '');
      assert.equal(complete(cwd, def), false);
      put(file);
    }
    assert.equal(complete(cwd, def), true);
    fs.linkSync(exe, path.join(options.data, 'alias'));
    assert.equal(complete(cwd, def), false);
    assert.throws(() => launch(options, def));
  });

  test(def.code + ' rejects redirected roots and save folders', t => {
    const options = fixture(t, def);
    const { cwd } = options;
    const alias = path.join(path.dirname(cwd), 'redirect');
    fs.symlinkSync(cwd, alias, 'junction');
    assert.equal(complete(alias, def), false);
    assert.throws(() => launch({ ...options, data: alias }, def));
    fs.unlinkSync(alias);
    const folder = def.code === 'SE' ? path.join(cwd, 'NodeGSCData')
      : path.join(cwd, def.code === 'CE' ? 'ConanSandbox' : 'ShooterGame', 'Saved');
    const other = path.join(path.dirname(cwd), 'other');
    fs.mkdirSync(other);
    fs.symlinkSync(other, folder, 'junction');
    assert.throws(() => launch(options, def));
    assert.deepEqual(fs.readdirSync(other), []);
    fs.unlinkSync(folder);
  });

  test(def.code + ' rejects invalid fields before setting up any world', t => {
    const options = fixture(t, def);
    const original = fs.readdirSync(options.cwd);
    for (const bad of [
      { port: 1023 }, { port: 65537 - def.portSpan }, { port: '31000' }, { slots: 0 },
      { slots: 1.5 }, { slots: def.maxSlots + 1 }, { game: 'other' }, { world: '../save' },
      { world: 'A\\B' }, { world: 'COM1' }, { world: 'W?Config' }, { name: 'Lab?Password' },
      { name: 'Lab\nquit' }, { name: 'Lab" -log' },
    ]) assert.throws(() => launch({ ...options, server: { ...options.server, ...bad } }, def));
    assert.deepEqual(fs.readdirSync(options.cwd), original);
    assert.deepEqual(fs.readdirSync(options.data), []);
  });
}

test('The Island has separate ASE and ASA port and player switches with fixed argv', t => {
  for (const code of ['ARKSE', 'ArkSurvivalAscended', 'ArkSAwithServerAPI']) {
    const def = byCode(code);
    const options = fixture(t, def);
    options.server.extraArgs = ['-something'];
    options.server.env = { UNREVIEWED: 'unsafe' };
    const url = '?listen?SessionName=Synthetic Lab?ServerPassword=Fixture_123?AltSaveDirectoryName=Test_World-2';
    const args = code === 'ARKSE'
      ? ['TheIsland' + url + '?Port=31000?QueryPort=31002?MaxPlayers=6', '-server', '-log']
      : ['TheIsland_WP' + url, '-Port=31000', '-WinLiveMaxPlayers=6', '-server', '-log'];
    assert.deepEqual(launch(options, def), { args, env: {}, stopSignal: 'CTRL_C_EVENT' });
    for (const password of ['', 'invalid?', 'extra?Parameter=1', 'Synthetic', 'Test_World', 'abc\nquit', 'a'.repeat(65)]) {
      assert.throws(() => launch({ ...options, password }, def), err => err.message === 'Set a distinct join password for ARK.');
    }
  }
});

test('Conan binds the shipping process to loopback, reserves pinger and preserves the database', t => {
  const def = byCode('CE');
  const options = fixture(t, def);
  const db = path.join(options.cwd, 'ConanSandbox', 'Saved', 'game.db');
  put(db);
  assert.deepEqual(launch(options, def), {
    args: ['-log', '-MULTIHOME=127.0.0.1', '-Port=31000', '-QueryPort=31002', '-MaxPlayers=6'],
    env: {}, stopSignal: 'CTRL_C_EVENT',
  });
  assert.equal(fs.readFileSync(db, 'utf8'), 'fixture');
  fs.unlinkSync(path.join(options.cwd, programs.CE));
  put(path.join(options.cwd, 'ConanSandboxServer.exe'), header());
  assert.equal(complete(options.cwd, def), false);
});

test('Space Engineers validates incoming data and keeps each world inside the installation', t => {
  const def = byCode('SE');
  const options = fixture(t, def);
  const root = path.join(options.cwd, 'NodeGSCData');
  assert.throws(() => launch({ ...options, data: options.cwd }, def), /isolated game and data/);
  assert.equal(fs.existsSync(root), false);
  const first = path.join(root, options.server.world);
  assert.equal(launch(options, def).args[2], first);
  const save = path.join(first, 'Saves', 'Earth', 'Sandbox.sbc');
  put(save);
  options.server.world = 'Second';
  const second = path.join(root, 'Second');
  assert.equal(launch(options, def).args[2], second);
  assert.deepEqual(fs.readdirSync(path.join(second, 'Saves')), []);
  assert.equal(fs.readFileSync(save, 'utf8'), 'fixture');
  assert.deepEqual(fs.readdirSync(options.data), []);
  options.server.world = 'Linked';
  const linked = path.join(root, 'Linked');
  fs.symlinkSync(options.data, linked, 'junction');
  assert.throws(() => launch(options, def));
  fs.unlinkSync(linked);
  assert.deepEqual(fs.readdirSync(options.data), []);
});

test('Space Engineers confines both configuration and the resumed session to the managed save root', t => {
  const def = byCode('SE');
  const options = fixture(t, def);
  const folder = path.join(options.cwd, 'NodeGSCData', options.server.world);
  const cfg = path.join(folder, 'SpaceEngineers-Dedicated.cfg');
  const last = path.join(folder, 'Saves', 'LastSession.sbl');
  const world = path.join(folder, 'Saves', 'Earth');
  const spec = {
    args: ['-console', '-path', folder, '-ip', '127.0.0.1', '-port', '31000', '-maxPlayers', '6'],
    env: {}, stopSignal: 'CTRL_C_EVENT',
  };
  assert.deepEqual(launch(options, def), spec);
  put(cfg, '<Config><LoadWorld>' + world + '</LoadWorld></Config>');
  put(last, '<Session><Path>' + world + '</Path></Session>');
  assert.deepEqual(launch(options, def), spec);
  put(last, '<Session><Path>' + options.cwd + '</Path></Session>');
  assert.throws(() => launch(options, def));
  fs.unlinkSync(last);
  for (const value of ['<LoadWorld>../external</LoadWorld>', '<LoadWorld>&other;</LoadWorld>',
    '<LoadWorld/><LoadWorld/>', '<!DOCTYPE Config>', '<LoadWorld>outside</LoadWorld>']) {
    put(cfg, value);
    assert.throws(() => launch(options, def));
    assert.equal(fs.readFileSync(cfg, 'utf8'), value);
  }
});
