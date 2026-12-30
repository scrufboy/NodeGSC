'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, complete, launch } = require('../engine/strategy-games');
const catalogue = require('../engine/builtins.json');

// These tiny header records are intentionally nonfunctional. The tests never
// launch a process, connect to a game, or load an actual operator installation.
function header(dll, x86) {
  const bytes = Buffer.alloc(512);
  bytes.writeUInt16LE(0x5a4d);
  bytes.writeUInt32LE(64, 60);
  bytes.writeUInt32LE(0x4550, 64);
  bytes.writeUInt16LE(x86 ? 0x14c : 0x8664, 68);
  bytes.writeUInt16LE(dll ? 0x2000 : 0, 86);
  bytes.writeUInt16LE(x86 ? 0x10b : 0x20b, 88);
  return bytes;
}
const marker = 'fixture-marker-private';
const onset = {
  servername: 'Local test', port: 7777, ipaddress: '127.0.0.1', maxplayers: 16, masterlist: false,
  sandbox: true, vac: true, plugins: [], packages: ['arena'], password: marker,
};
const dayz = [
  'hostname = "Local test";', 'password = "' + marker + '";', 'maxPlayers = 16;', 'verifySignatures = 2;',
  'forceSameBuild = 1;', 'instanceId = 1;', 'steamQueryPort = 2305;',
  'class Missions { class DayZ { template = "dayzOffline.chernarusplus"; }; };',
].join('\n');
const bt = '<serversettings port="27015" queryport="27016" MaxPlayers="8" password="' + marker +
  '" IsPublic="False" enableupnp="false" RequireAuthentication="True" />';
const player = '<?xml version="1.0" encoding="utf-8"?>\n<config savepath="nodegsc-saves"><contentpackages>' +
  '<corepackage path="Content/ContentPackages/Vanilla.xml" /><regularpackages /></contentpackages></config>';
function fixture(t, id) {
  const parent = fs.realpathSync.native(process.cwd());
  const cwd = fs.mkdtempSync(path.join(parent, 'qa-strategy-'));
  t.after(() => {
    assert.equal(fs.realpathSync.native(cwd), cwd);
    assert.equal(path.dirname(cwd), parent);
    assert.match(path.basename(cwd), /^qa-strategy-[a-z0-9]+$/i);
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  });
  const def = definitions.find(item => item.id === id);
  const server = { game: id, name: 'Local test', slots: def.defaultSlots, port: def.defaultPort, world: 'arena' };
  const file = key => path.join(cwd, key);
  function write(key, value = 'data') {
    fs.mkdirSync(path.dirname(file(key)), { recursive: true });
    fs.writeFileSync(file(key), value);
  }
  const read = key => fs.readFileSync(file(key), 'utf8');
  const spec = (overrides, definition = def) =>
    launch({ cwd, server: { ...server, ...overrides }, password: marker }, definition);
  function incompatible() {
    assert.equal(complete(cwd, def), false);
    assert.throws(() => spec(), error => {
      assert.match(error.message, /incompatible/);
      return !error.message.includes(marker) && !error.message.includes(cwd);
    });
  }
  write(def.executable.win32, header(false, id === 'sdk2013'));
  if (id === 'avorion') {
    write('bin/steam_api64.dll', header(true));
    write('data/checksums.db');
  } else if (id === 'armareforger') {
    write('steam_api64.dll', header(true));
    write('battleye/BEServer_x64.dll', header(true));
    for (const key of ['core/core.gproj', 'core/data.pak', 'data/ArmaReforger.gproj', 'data/worlds.pak'])
      write('addons/' + key);
  } else if (id === 'onset') {
    write('LICENSE.txt');
    write('server_config.json', JSON.stringify(onset));
    write('packages/arena/package.json', '{}');
  } else if (id === 'sdk2013') {
    for (const key of ['bin/engine.dll', 'bin/dedicated.dll', 'mod_hl2mp/bin/server.dll'])
      write(key, header(true, true));
    write('mod_hl2mp/gameinfo.txt', 'GameInfo\n{\n\tSteamAppId 243750\n}\n');
    write('mod_hl2mp/maps/arena.bsp', Buffer.concat([Buffer.from('VBSP'), Buffer.alloc(1036)]));
  } else if (id === 'arma3' || id === 'dayz') {
    write('steam_api64.dll', header(true));
    write('battleye/' + (id === 'dayz' ? 'BEServer_x64.dll' : 'beserver_x64.dll'), header(true));
    if (id === 'arma3') {
      write('addons/a3.pbo');
      write('addons/a3.pbo.a3.bisign');
    } else {
      for (const key of ['dta/scripts.pbo', 'keys/dayz.bikey', 'mpmissions/dayzOffline.chernarusplus/init.c',
        'mpmissions/dayzOffline.chernarusplus/db/types.xml']) write(key);
      write('nodegsc-dayz.cfg', dayz);
    }
  } else if (id === 'bt') {
    for (const key of ['DedicatedServer.dll', 'BarotraumaCore.dll', 'Content/ContentPackages/Vanilla.xml',
      'nodegsc-saves/Multiplayer/arena.save']) write(key);
    write('config_player.xml', player);
    write('serversettings.xml', bt);
  }
  return { cwd, def, file, write, read, spec, incompatible };
}

test('strategy definitions pin Windows paths, app identities and private installation storage', () => {
  assert.deepEqual(definitions.map(item => item.code), ['AVORION', 'ArmaReforger', 'ONSET', 'SDK2013', 'ARMA3', 'DAYZ', 'BT']);
  for (const def of definitions) {
    assert.equal(def.appId, catalogue.find(item => item.code === def.code).appId);
    assert.equal(def.id, def.code.toLowerCase());
    assert.equal(def.storage, 'installation');
    assert.equal(def.requiresPassword, false);
    assert.equal(def.shutdown.linux, 'unsupported');
    assert.ok(Object.isFrozen(def) && Object.isFrozen(def.executable));
    assert.ok(def.queryOffset < def.portSpan);
    assert.equal(def.manual, ['onset', 'sdk2013', 'arma3', 'dayz', 'bt'].includes(def.id));
  }
});

for (const def of definitions) {
  test(def.code + ' checks identities, architecture, argv and port boundaries', t => {
    const f = fixture(t, def.id);
    const before = fs.readdirSync(f.cwd);
    assert.equal(complete(f.cwd, def), true);
    assert.deepEqual(fs.readdirSync(f.cwd), before);
    for (const overrides of [{ code: 'other' }, { id: 'other' }, { appId: 0 },
      { manual: !def.manual }, { executable: { win32: 'another.exe' } }]) {
      assert.equal(complete(f.cwd, { ...def, ...overrides }), false);
      assert.throws(() => f.spec({}, { ...def, ...overrides }));
    }
    for (const overrides of [{ game: 'other' }, { world: 'a/../../b' }, { world: 'CON' },
      { name: 'Server +exec' }, { name: 'server;quit' }, { world: 'world.cfg' },
      { port: 1023 }, { port: 65537 - def.portSpan }, { slots: 0 },
      { slots: def.maxSlots + 1 }, { slots: 2.5 }]) assert.throws(() => f.spec(overrides));
    assert.deepEqual(fs.readdirSync(f.cwd), before);
    const plan = f.spec();
    assert.ok(!JSON.stringify(plan).includes(marker));
    assert.deepEqual(plan.env, {});
    assert.equal(plan.file, undefined);
    f.write(def.executable.win32, header(false, def.id !== 'sdk2013'));
    f.incompatible();
    f.write(def.executable.win32, header(true, def.id === 'sdk2013'));
    f.incompatible();
    f.write(def.executable.win32, 'bad');
    f.incompatible();
  });
}

test('Avorion keeps the selected galaxy below the installation and pins all four listeners', t => {
  const f = fixture(t, 'avorion');
  f.write('galaxies/arena/server.ini', marker);
  assert.deepEqual(f.spec({ port: 65532, slots: 8 }).args, [
    '--datapath', f.file('galaxies'), '--galaxy-name', 'arena', '--server-name', 'Local test', '--max-players', '8',
    '--port', '65532', '--steam-master-port', '65533', '--steam-query-port', '65534',
    '--query-port', '65535', '--public', 'false', '--listed', 'false', '--use-steam-networking', 'true',
  ]);
  assert.equal(f.read('galaxies/arena/server.ini'), marker);
  assert.equal(f.spec().stopSignal, 'CONPTY_SLASH_STOP');
  assert.equal(f.spec().stopLine, '/stop');
  f.write('data/checksums.db', '');
  f.incompatible();
});

test('Reforger pins the first local configuration and refuses to replace edits', t => {
  const f = fixture(t, 'armareforger');
  const plan = f.spec();
  assert.deepEqual(plan.args, ['-config', f.file('nodegsc-reforger.json'), '-profile', f.file('nodegsc-profile'),
    '-backendLocalStorage', '-loadSessionSave', '-maxFPS', '60']);
  assert.equal(plan.stopSignal, 'CTRL_C_EVENT');
  assert.equal(plan.stopLine, undefined);
  assert.deepEqual(f.spec(), plan);
  const key = 'nodegsc-reforger.json';
  const config = JSON.parse(f.read(key));
  assert.equal(config.bindAddress, '127.0.0.1');
  assert.equal(config.publicPort, 2001);
  assert.deepEqual(config.a2s, { address: '127.0.0.1', port: 2002 });
  assert.equal(config.game.maxPlayers, 16);
  assert.equal(config.game.visible, false);
  assert.equal(config.rcon, undefined);
  assert.throws(() => f.spec({ slots: 12 }), /configuration/);
  assert.throws(() => f.spec({ port: 2300 }), /configuration/);
  assert.throws(() => f.spec({ name: 'changed' }), /configuration/);
  f.write(key, marker);
  assert.throws(() => f.spec(), /configuration/);
  assert.equal(f.read(key), marker);
  f.write('addons/data/worlds.pak', '');
  f.incompatible();
});

test('Onset matches file port and slots, preserves operator settings and only loads the pinned stop hook', t => {
  const f = fixture(t, 'onset');
  assert.throws(() => f.spec({ port: 7777 }), /configuration/);
  assert.throws(() => f.spec({ slots: 17 }), /slots/);
  assert.ok(!fs.existsSync(f.file('autostart')));
  const plan = f.spec();
  assert.deepEqual(plan.args, []);
  assert.equal(plan.stopSignal, 'CONPTY_QUIT');
  assert.equal(plan.stopLine, 'quit');
  assert.deepEqual(f.spec(), plan);
  const home = 'autostart/nodegsc_stop/';
  assert.deepEqual(JSON.parse(f.read(home + 'package.json')), { server_scripts: ['stop.lua'] });
  assert.match(f.read(home + 'stop.lua'), /if line == "quit" then ServerExit\(\) end/);
  assert.equal(f.read('server_config.json'), JSON.stringify(onset));
  f.write(home + 'stop.lua', marker);
  f.incompatible();
  assert.equal(f.read(home + 'stop.lua'), marker);
});

test('Onset rejects unapproved bindings, unsafe packages, unknown startup files and malformed config', t => {
  const f = fixture(t, 'onset');
  for (const fields of [{ ipaddress: 'localhost' }, { ipaddress: '0.0.0.0' }, { masterlist: true }, { plugins: ['other'] },
    { packages: ['../other'] }, { packages: ['arena', 'ARENA'] }, { packages: ['missing'] },
    { packages: ['nodegsc_stop'] }, { sandbox: false }, { vac: false }, { maxplayers: 100 }, { port: 1025 }]) {
    f.write('server_config.json', JSON.stringify({ ...onset, ...fields }));
    f.incompatible();
  }
  f.write('server_config.json', marker);
  f.incompatible();
  f.write('server_config.json', 'x'.repeat(262145));
  f.incompatible();
  f.write('server_config.json', '{"ipaddress":"0.0.0.0",' + JSON.stringify(onset).slice(1));
  f.incompatible();
  f.write('server_config.json', JSON.stringify(onset));
  f.write('autostart/nodegsc_stop/index.lua', marker);
  f.incompatible();
});

test('Arma 3 starts a local lobby with a pinned private profile and requests window close', t => {
  const f = fixture(t, 'arma3');
  const plan = f.spec();
  assert.equal(f.def.shutdown.win32, 'window');
  assert.equal(plan.stopSignal, 'WINDOW_CLOSE');
  assert.equal(plan.stopLine, undefined);
  assert.deepEqual(plan.args, ['-port=2302', '-config=nodegsc-arma3.cfg', '-profiles=' + f.file('nodegsc-profile'),
    '-bePath=' + f.file('battleye'), '-ip=127.0.0.1', '-name=NodeGSC', '-world=empty']);
  assert.match(f.read('nodegsc-arma3.cfg'), /maxPlayers = 16;\nverifySignatures = 2;\nBattlEye = 1;\nupnp = 0;/);
  assert.deepEqual(f.spec(), plan);
  assert.throws(() => f.spec({ slots: 12 }));
  f.write('nodegsc-arma3.cfg', marker);
  assert.throws(() => f.spec());
  assert.equal(f.read('nodegsc-arma3.cfg'), marker);
  f.write('battleye/beserver_x64.cfg', marker);
  f.incompatible();
});

test('DayZ never puts join credentials in argv or changes the prepared local mission', t => {
  const f = fixture(t, 'dayz');
  const plan = f.spec();
  assert.equal(f.def.shutdown.win32, 'window');
  assert.equal(plan.stopSignal, 'WINDOW_CLOSE');
  assert.equal(plan.stopLine, undefined);
  assert.deepEqual(plan.args, ['-port=2302', '-config=nodegsc-dayz.cfg', '-profiles=' + f.file('nodegsc-profile'),
    '-bePath=' + f.file('battleye')]);
  assert.equal(f.read('nodegsc-dayz.cfg'), dayz);
  assert.throws(() => f.spec({ port: 2402 }), /configuration/);
  assert.throws(() => f.spec({ slots: 18 }), /slots/);
  for (const bad of ['#include "other"\n' + dayz, dayz + '\npasswordAdmin = "anything";',
    dayz.replace(marker, 'abc'), dayz.replace('verifySignatures = 2', 'verifySignatures = 1'),
    dayz.replace('forceSameBuild = 1', 'forceSameBuild = 0'), dayz.replace('chernarusplus', 'other'),
    dayz.replace('2305', '65535'), 'instanceId = 1;\n' + dayz]) {
    f.write('nodegsc-dayz.cfg', bad);
    f.incompatible();
  }
  f.write('nodegsc-dayz.cfg', dayz);
  f.write('mpmissions/dayzOffline.chernarusplus/db/types.xml', '');
  f.incompatible();
});

test('Barotrauma requires local vanilla campaign storage and coherent authenticated UDP settings', t => {
  const f = fixture(t, 'bt');
  assert.equal(definitions.find(d=>d.id==='bt').transport,'both');
  const plan = f.spec();
  assert.deepEqual(plan.args, []);
  assert.equal(plan.stopSignal, 'CONPTY_QUIT');
  assert.equal(plan.stopLine, 'quit');
  assert.throws(() => f.spec({ port: 28015 }), /configuration/);
  assert.throws(() => f.spec({ slots: 9 }), /slots/);
  assert.equal(f.read('config_player.xml'), player);
  assert.equal(f.read('serversettings.xml'), bt);
  assert.equal(f.read('nodegsc-saves/Multiplayer/arena.save'), 'data');
  for (const bad of [bt.replace('27016', '27018'), bt.replace('True', 'False'), bt.replace('False', 'True'),
    bt.replace('false', 'true'), bt.replace(marker, ''), bt.replace('MaxPlayers', 'maxplayers="8" MaxPlayers'),
    '<!DOCTYPE test>' + bt, '<!-- ' + bt + ' -->', bt + bt, bt.slice(0, -1), bt.replace(' />', '></config>')]) {
    f.write('serversettings.xml', bad);
    f.incompatible();
  }
  f.write('serversettings.xml', bt);
  for (const bad of [player.replace('nodegsc-saves', '../other'), player.replace('savepath', 'other'),
    player.replace('Vanilla.xml', 'Elsewhere.xml'), player.replace('</config>', ''), player.replace('<config ', '<config savepath="bad" ')]) {
    f.write('config_player.xml', bad);
    f.incompatible();
  }
});

test('SDK2013 requires the actual selected map and 32-bit server mod libraries', t => {
  const f = fixture(t, 'sdk2013');
  assert.deepEqual(f.spec().args, ['-game', 'mod_hl2mp', '-console', '-ip', '127.0.0.1', '-port', '27015',
    '-strictportbind', '-nomaster', '+sv_lan', '1', '+hostname', 'Local test', '-maxplayers', '12', '+map', 'arena']);
  assert.equal(f.spec().stopLine, 'quit');
  assert.throws(() => f.spec({ world: 'unavailable' }), /map/);
  f.write('mod_hl2mp/maps/broken.bsp', 'VBSP');
  assert.throws(() => f.spec({ world: 'broken' }), /map/);
  f.write('mod_hl2mp/gameinfo.txt', '"SteamAppId" "243750"\nSteamAppId 1');
  f.incompatible();
  f.write('mod_hl2mp/gameinfo.txt', '"SteamAppId" "243750"');
  assert.equal(complete(f.cwd, f.def), true);
  f.write('mod_hl2mp/bin/server.dll', header(true, false));
  f.incompatible();
});

test('linked state directories and multiply linked configuration files fail closed', t => {
  const f = fixture(t, 'avorion');
  fs.symlinkSync(f.file('data'), f.file('galaxies'), 'junction');
  f.incompatible();
  const g = fixture(t, 'armareforger');
  g.write('other', marker);
  fs.linkSync(g.file('other'), g.file('nodegsc-reforger.json'));
  assert.throws(() => g.spec(), /configuration/);
  assert.equal(g.read('other'), marker);
  const h = fixture(t, 'onset');
  fs.linkSync(h.file('server_config.json'), h.file('config-link'));
  h.incompatible();
});
