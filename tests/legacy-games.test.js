'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, launch, complete } = require('../engine/legacy-games');
const catalogue = require('../engine/builtins.json');
const find = code => definitions.find(item => item.code === code);

const targets = {
  OLOW: ['Outlaws/Binaries/Win64/OutlawsServer-Win64-Shipping.exe', 3],
  ROR2: ['Risk of Rain 2.exe', 3],
  UT2004: ['System/UCC.exe', 11],
  Hurtworld: ['Hurtworld.exe', 2],
};
const commands = {
  OLOW: ['/Game/Maps/MainMap/MainMap', '-log', '-port=31000', '-queryport=31002', '-servername=Fixture Server',
    '-PlayerCount=4', '-Type=PVE', '-ServerPassword=Fixture_42'],
  ROR2: ['-logFile', '-'],
  UT2004: ['server', 'DM-Rankin.ut2?Game=XGame.xDeathMatch?MaxPlayers=4?GamePassword=Fixture_42',
    '-lanplay', '-multihome=127.0.0.1', '-port=31000', 'ini=UT2004.ini', 'log=server.log'],
  Hurtworld: ['-batchmode', '-nographics', '-exec', 'host 31000;queryport 31001;maxplayers 4;servername Fixture Server',
    '-logfile', 'gamelog.txt'],
};
const oxide = { OxideConsole: { Enabled: true }, OxideRcon: { Enabled: false } };

// Only header fields are populated. Nothing in these fixtures is executable.
function image(ut = false) {
  const bytes = Buffer.alloc(512);
  bytes.writeUInt16LE(0x5a4d, 0);
  bytes.writeUInt32LE(128, 60);
  bytes.writeUInt32LE(0x4550, 128);
  bytes.writeUInt16LE(ut ? 0x14c : 0x8664, 132);
  bytes.writeUInt16LE(ut ? 0x10b : 0x20b, 152);
  bytes.writeUInt16LE(ut ? 3 : 2, 220);
  return bytes;
}

function put(file, data = 'fixture') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function fixture(t, d) {
  const parent = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(parent, 'legacy-'));
  t.after(() => {
    assert.equal(path.dirname(root), parent);
    assert.match(path.basename(root), /^legacy-[a-z0-9]{6}$/i);
    assert.equal(fs.realpathSync.native(root), root);
    fs.rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cwd = path.join(root, 'game');
  const data = path.join(root, 'data');
  fs.mkdirSync(data);
  put(path.join(cwd, targets[d.code][0]), image(d.code === 'UT2004'));
  for (const relative of d.required) put(path.join(cwd, relative));
  if (d.code === 'Hurtworld') put(path.join(cwd, 'oxide/oxide.config.json'), JSON.stringify(oxide));
  if (d.code === 'ROR2') fs.mkdirSync(path.join(cwd, 'Risk of Rain 2_Data/Config'));
  const server = { game: d.id, port: 31000, slots: 4, world: 'Label', name: 'Fixture Server',
    map: 'ignored', command: 'ignored', args: ['ignored'], stopLine: 'ignored', env: { BAD: 'ignored' } };
  return { cwd, data, server, password: d.requiresPassword ? 'Fixture_42' : undefined };
}

test('only reviewed Windows editions can use these adapters', () => {
  assert.deepEqual(definitions.map(d => d.code), Object.keys(targets));
  for (const d of definitions) {
    const row = catalogue.find(item => item.code === d.code);
    assert.equal(d.id, row.code.toLowerCase());
    assert.equal(d.name, row.name);
    assert.equal(d.appId, row.appId);
    assert.equal(Boolean(d.manual), ['UT2004', 'Hurtworld'].includes(d.code));
    assert.equal(d.storage, 'installation');
    assert.equal(d.portSpan, targets[d.code][1]);
    assert.equal(d.executable.win32, targets[d.code][0]);
    assert.equal(d.executable.linux, 'unsupported');
    assert.equal(d.shutdown.win32, 'conpty');
    assert.equal(d.shutdown.linux, 'unsupported');
    assert.ok(d.defaultSlots <= d.maxSlots);
    assert.ok(Object.isFrozen(d) && Object.isFrozen(d.required) && Object.isFrozen(d.executable));
  }
});

for (const d of definitions) {
  test(d.code + ' builds the exact arguments and stop request from trusted settings', t => {
    const options = fixture(t, d);
    assert.equal(complete(options.cwd, d), true);
    const action = ['UT2004', 'OLOW'].includes(d.code)
      ? { stopSignal: 'CTRL_C_EVENT', redact: ['Fixture_42'] }
      : { stopSignal: 'CONPTY_QUIT', stopLine: 'quit' };
    assert.deepEqual(launch(options, { ...d, shutdown: 'conpty' }), { args: commands[d.code], env: {}, ...action });
    assert.deepEqual(fs.readdirSync(options.data), []);
    for (const bad of [{ code: 'unknown' }, { appId: -1 }, { executable: { win32: 'other.exe' } }]) {
      assert.equal(complete(options.cwd, { ...d, ...bad }), false);
      assert.throws(() => launch(options, { ...d, ...bad }));
    }
  });

  test(d.code + ' refuses unsafe commands, labels, slot and port boundaries', t => {
    const opts = fixture(t, d);
    for (const bad of [{ game: 'foreign' }, { slots: 0 }, { slots: 1.2 }, { slots: d.maxSlots + 1 }, { port: 1023 },
      { port: 65537 - d.portSpan }, { port: '65534' }, { name: 'X;host 5555' }, { name: 'X" -exec' },
      { name: '-exec' }, { name: 'A\nquit' }, { world: '../save' }, { world: 'x?Game=other' }]) {
      assert.throws(() => launch({ ...opts, server: { ...opts.server, ...bad } }, d));
    }
    if (d.requiresPassword) {
      for (const password of ['tiny', 'Fixture Server', 'BadCred?Name', 'a'.repeat(65), 'aaaaa\nquit']) {
        assert.throws(() => launch({ ...opts, password }, d));
      }
    }
    if (d.code === 'ROR2') assert.deepEqual(fs.readdirSync(path.join(opts.cwd, 'Risk of Rain 2_Data/Config')), []);
    assert.doesNotThrow(() => launch({ ...opts, server: { ...opts.server, slots: d.maxSlots, port: 65536 - d.portSpan } }, d));
  });

  test(d.code + ' rejects incomplete installs, DLL substitution, hard links and redirected roots', t => {
    const opts = fixture(t, d);
    const { cwd, data } = opts;
    const program = path.join(cwd, d.executable.win32);
    const dll = image(d.code === 'UT2004');
    dll.writeUInt16LE(0x2000, 150);
    for (const bytes of [Buffer.alloc(1), Buffer.alloc(512), dll, image(d.code !== 'UT2004')]) {
      put(program, bytes);
      assert.equal(complete(cwd, d), false);
    }
    put(program, image(d.code === 'UT2004'));
    for (const key of d.required) {
      const file = path.join(cwd, key);
      const bytes = fs.readFileSync(file);
      fs.unlinkSync(file);
      assert.equal(complete(cwd, d), false);
      put(file, '');
      assert.equal(complete(cwd, d), false);
      put(file, bytes);
    }
    const link = path.join(data, 'alias');
    fs.linkSync(program, link);
    assert.equal(complete(cwd, d), false);
    fs.unlinkSync(link);
    fs.symlinkSync(cwd, link, 'junction');
    assert.equal(complete(link, d), false);
    fs.unlinkSync(link);
    assert.equal(complete(cwd, d), true);
  });
}

test('Risk of Rain 2 refuses a folder import even when a client layout carries server labels', async t => {
  const { importFolder } = require('../engine/folder-import');
  const profile = require('../engine/games').profiles.find(p => p.id === 'ror2');
  assert.equal(profile.appId, 1180760);
  assert.ok(!profile.manual);
  const opts = fixture(t, find('ROR2'));
  // These are inert files. Preparing the launch plan only seeds a matching
  // server.cfg. Neither the filenames nor editable metadata establish origin.
  launch(opts, profile);
  const { cwd: folder } = opts;
  put(path.join(folder, 'Risk of Rain 2_Data/Config/server_startup.cfg'));
  put(path.join(folder, 'Risk of Rain 2_Data/boot.config'), 'headless=\r\n');
  put(path.join(folder, 'steam_appid.txt'), '1180760');
  put(path.join(folder, 'steamapps/appmanifest_1180760.acf'),
    '"AppState" { "appid" "1180760" "StateFlags" "4" "buildid" "20759278" }');
  const root = path.join(path.dirname(folder), 'empty-instance');
  fs.mkdirSync(path.join(root, 'game'), {recursive:true});
  fs.mkdirSync(path.join(root, 'data'));
  let checked = false;
  await assert.rejects(importFolder({
    root, folder, profile,
    validate() { checked = true; return true; },
  }), /supported local game profile/);
  assert.equal(checked, false);
  assert.deepEqual(fs.readdirSync(path.join(root, 'game')), []);
  assert.deepEqual(fs.readdirSync(path.join(root, 'data')), []);
});

test('Risk of Rain 2 seeds a fixed private configuration and preserves all different content', t => {
  const d = find('ROR2');
  const opts = fixture(t, d);
  const cfg = path.join(opts.cwd, 'Risk of Rain 2_Data/Config/server.cfg');
  launch(opts, d);
  const content = fs.readFileSync(cfg, 'utf8');
  assert.equal(content, [
    'sv_ip "127.0.0.1";', 'sv_port 31000;', 'steam_server_query_port 31001;', 'steam_server_steam_port 31002;',
    'steam_server_heartbeat_enabled 0;', 'sv_maxplayers 4;', 'sv_hostname "Fixture Server";', '',
  ].join('\r\n'));
  assert.doesNotThrow(() => launch(opts, d));
  assert.throws(() => launch({ ...opts, server: { ...opts.server, slots: 3 } }, d));
  assert.equal(fs.readFileSync(cfg, 'utf8'), content);
  put(cfg, content + 'exec unexpected.cfg;');
  assert.throws(() => launch(opts, d));
  assert.equal(fs.readFileSync(cfg, 'utf8'), content + 'exec unexpected.cfg;');
  fs.linkSync(cfg, path.join(opts.data, 'alias'));
  assert.equal(complete(opts.cwd, d), false);
});

test('Hurtworld needs a local console with remote console, autoexec and plugins absent or disabled', t => {
  const d = find('Hurtworld');
  const opts = fixture(t, d);
  const cfg = path.join(opts.cwd, 'oxide/oxide.config.json');
  for (const text of ['{', '{}', JSON.stringify({ ...oxide, OxideConsole: { Enabled: false } }),
    JSON.stringify({ ...oxide, OxideRcon: { Enabled: true } }), ' '.repeat(65537)]) {
    put(cfg, text);
    assert.equal(complete(opts.cwd, d), false);
    assert.throws(() => launch(opts, d));
  }
  put(cfg, JSON.stringify(oxide));
  for (const key of ['autoexec.cfg', 'oxide/plugins/unapproved.txt']) {
    const file = path.join(opts.cwd, key);
    put(file);
    assert.throws(() => launch(opts, d));
    fs.unlinkSync(file);
    assert.equal(complete(opts.cwd, d), true);
  }
});

test('Outlaws rejects an external Saved folder and UT2004 rejects a linked INI', t => {
  const ol = find('OLOW');
  const o = fixture(t, ol);
  const saved = path.join(o.cwd, 'Outlaws/Saved');
  fs.symlinkSync(o.data, saved, 'junction');
  assert.throws(() => launch(o, ol));
  fs.unlinkSync(saved);
  const ut = find('UT2004');
  const u = fixture(t, ut);
  fs.linkSync(path.join(u.cwd, 'System/Default.ini'), path.join(u.cwd, 'System/UT2004.ini'));
  assert.throws(() => launch(u, ut));
});
