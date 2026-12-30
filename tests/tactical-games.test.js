'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, complete, launch } = require('../engine/tactical-games');
const catalogue = require('../engine/builtins.json');

test('legacy CS:GO restricts its native console to the reviewed SRCDS image and map', () => {
  const {consoleProfile} = require('../engine/source-games');
  const def = definitions.find(g => g.code === 'CSGO');
  assert.equal(def.nativeSourceConsole, true);
  assert.equal(def.map, 'de_dust2');
  // Both Counter-Strike games use the same executable, map and console protocol.
  const protocol = consoleProfile(def.executable.win32,def.map);
  assert.equal(protocol.code,'CSS');
  assert.equal(protocol.maxSlots,def.maxSlots);
  assert.deepEqual(protocol.executable,def.executable);
  for (const image of ['srcds_win64.exe','ndsrv.exe','../srcds.exe','cs2.exe']) {
    assert.equal(consoleProfile(image,def.map),undefined);
  }
  assert.equal(consoleProfile('srcds.exe','de_dust2;quit'),undefined);
  assert.equal(definitions.filter(g => g.nativeSourceConsole).length,1);
});

const local = 'MultiHome=127.0.0.1';
const argv = {
  CSGO: ['-game', 'csgo', '-console', '-ip', '127.0.0.1', '-port', '31000', '-strictportbind', '-nomaster',
    '-nohltv', '-maxplayers_override', '6', '+sv_lan', '1', '+sv_password', 'Synthetic_42',
    '+hostname', 'Fixture Server', '+game_type', '0', '+game_mode', '0', '+mapgroup', 'mg_active', '+map', 'de_dust2'],
  INSS: ['Farmhouse?Scenario=Scenario_Farmhouse_Checkpoint_Security?MaxPlayers=6', '-' + local, '-Port=31000', '-QueryPort=31001', '-log'],
  MORDHAU: ['FFA_ThePit', '-' + local, '-Port=31000', '-QueryPort=31001', '-BeaconPort=31002', '-log'],
  PS: [local, 'Port=31000', 'QueryPort=31001', 'FIXEDMAXPLAYERS=6', '-log'],
  SQ: [local, 'Port=31000', 'QueryPort=31002', 'beaconport=31004', 'FIXEDMAXPLAYERS=6', 'RANDOM=NONE', '-log'],
  GroundBranch: ['?MaxPlayers=6', local, 'Port=31000', 'QueryPort=31001', '-log'],
  ConanExilesLegacy: ['-' + local, '-Port=31000', '-QueryPort=31002', '-MaxPlayers=6', '-log'],
  AstroColony: ['-' + local, '-SteamServerName=Fixture Server', '-QueryPort=7778', '-log'],
};

function image(source, dll) {
  // Inert test bytes, with only the inspected DOS and PE fields populated.
  const h = Buffer.alloc(512);
  h.writeUInt16LE(0x5a4d);
  h.writeUInt32LE(128, 60);
  h.writeUInt32LE(0x4550, 128);
  h.writeUInt16LE(source ? 0x14c : 0x8664, 132);
  h.writeUInt16LE(dll ? 0x2000 : 0, 150);
  h.writeUInt16LE(source ? 0x10b : 0x20b, 152);
  return h;
}

function put(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

function fixture(t, d) {
  const root = fs.mkdtempSync(path.join(__dirname, 'tactical-'));
  t.after(() => {
    assert.equal(path.dirname(root), __dirname);
    assert.match(path.basename(root), /^tactical-[a-z0-9]{6}$/i);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const cwd = path.join(root, 'game');
  const data = path.join(root, 'data');
  fs.mkdirSync(data);
  const source = d.code === 'CSGO';
  const files = [d.executable.win32, ...d.required];
  if (source) files.push('bin/dedicated.dll', 'bin/engine.dll');
  for (const rel of files) {
    const bytes = /\.(exe|dll)$/.test(rel) ? image(source, rel.endsWith('.dll')) :
      rel.endsWith('.bsp') ? Buffer.concat([Buffer.from('VBSP'), Buffer.alloc(1036)]) : 'fixture';
    put(path.join(cwd, rel), bytes);
  }
  const server = {
    name: 'Fixture Server', game: d.id, world: 'Label_1', slots: 6, port: d.code === 'AstroColony' ? 7777 : 31000,
    extraArgs: ['-exec=bad'], env: { CUSTOM: 'bad' }, map: 'bad', stopLine: 'bad',
  };
  return { cwd, data, server, password: source ? 'Synthetic_42' : undefined };
}

test('only the eight matching Windows catalogue rows are offered', () => {
  assert.deepEqual(definitions.map(d => d.code), Object.keys(argv));
  for (const d of definitions) {
    const row = catalogue.find(item => item.code === d.code);
    assert.equal(d.name, row.name);
    assert.equal(d.appId, row.appId);
    assert.equal(d.id, d.code.toLowerCase());
    assert.equal(d.storage, 'installation');
    assert.equal(d.executable.linux, 'unsupported');
    assert.equal(d.shutdown.win32, 'conpty');
    assert.equal(Boolean(d.manual), ['ConanExilesLegacy', 'CSGO'].includes(d.code));
    assert.equal(d.requiresPassword, d.code === 'CSGO');
    assert.equal(d.portSpan, ({ MORDHAU: 3, SQ: 5, PS: 3, ConanExilesLegacy: 3 })[d.code] || 2);
    assert.ok(d.defaultSlots >= 1 && d.defaultSlots <= d.maxSlots);
    assert.ok(Object.isFrozen(d) && Object.isFrozen(d.executable) && Object.isFrozen(d.required));
  }
});

test('Sandstorm warns about wildcard query sockets and online sessions without a token', () => {
  const { description } = definitions.find(d => d.code === 'INSS');
  assert.match(description, /loopback for gameplay/);
  assert.match(description, /Query and other UDP sockets may bind to all network interfaces/);
  assert.match(description, /Online sessions are possible without a server token/);
});

for (const d of definitions) {
  test(d.code + ' uses the fixed foreground launch and private stop action', t => {
    const options = fixture(t, d);
    assert.equal(complete(options.cwd, d), true);
    const expected = { args: argv[d.code], env: {}, stopSignal: 'CTRL_C_EVENT' };
    if (d.code === 'INSS') expected.sandstorm = true;
    if (d.code === 'CSGO') Object.assign(expected, { stopSignal: 'CONPTY_QUIT', stopLine: 'quit', redact: [options.password] });
    assert.deepEqual(launch(options, { ...d, shutdown: 'conpty' }), expected);
    assert.deepEqual(fs.readdirSync(options.data), []);
    for (const bad of [{ game: 'foreign' }, { port: 1023 }, { port: 65537 - d.portSpan },
      { slots: 1.5 }, { slots: d.maxSlots + 1 }, { name: 'Test;quit' }, { name: 'A\nB' }, { world: '../x' }]) {
      assert.throws(() => launch({ ...options, server: { ...options.server, ...bad } }, d));
    }
    for (const bad of [{ appId: -1 }, { id: 'foreign' }, { code: 'Other' }, { executable: { win32: 'bad.exe' } }]) {
      assert.equal(complete(options.cwd, { ...d, ...bad }), false);
      assert.throws(() => launch(options, { ...d, ...bad }));
    }
  });

  test(d.code + ' checks executable, required payload, hard links and directory redirects', t => {
    const options = fixture(t, d);
    const { cwd, data } = options;
    const exe = path.join(cwd, d.executable.win32);
    for (const payload of [Buffer.alloc(0), Buffer.alloc(512), image(d.code !== 'CSGO', false), image(d.code === 'CSGO', true)]) {
      put(exe, payload);
      assert.equal(complete(cwd, d), false);
    }
    put(exe, image(d.code === 'CSGO', false));
    for (const rel of d.required) {
      const file = path.join(cwd, rel);
      const bytes = fs.readFileSync(file);
      fs.unlinkSync(file);
      assert.equal(complete(cwd, d), false);
      put(file, '');
      assert.equal(complete(cwd, d), false);
      put(file, bytes);
    }
    const link = path.join(data, 'linked');
    fs.linkSync(exe, link);
    assert.equal(complete(cwd, d), false);
    fs.unlinkSync(link);
    fs.symlinkSync(cwd, link, 'junction');
    assert.equal(complete(link, d), false);
    fs.unlinkSync(link);
    assert.equal(complete(cwd, d), true);
    if (d.code !== 'CSGO') {
      const config = path.join(cwd, d.root, 'Config');
      fs.symlinkSync(data, config, 'junction');
      assert.throws(() => launch(options, d));
      fs.unlinkSync(config);
    }
  });
}

const find = code => definitions.find(d => d.code === code);

test('CS:GO rejects CS2, wrong map data, console injection and invalid credentials', t => {
  const def = find('CSGO');
  const opts = fixture(t, def);
  for (const password of ['', 'Fixture Server', 'password;quit', 'test\nquit', 'Synthetic 42']) {
    assert.throws(() => launch({ ...opts, password }, def));
  }
  const map = path.join(opts.cwd, 'csgo/maps/de_dust2.bsp');
  put(map, Buffer.alloc(1100));
  assert.equal(complete(opts.cwd, def), false);
  put(map, Buffer.concat([Buffer.from('VBSP'), Buffer.alloc(1100)]));
  assert.equal(complete(opts.cwd, def), true);
  put(path.join(opts.cwd, 'game/bin/win64/cs2.exe'), image(false, false));
  assert.equal(complete(opts.cwd, def), false);
});

test('Legacy rejects mixed Conan Enhanced containers', t => {
  const def = find('ConanExilesLegacy');
  const opts = fixture(t, def);
  put(path.join(opts.cwd, 'ConanSandbox/Content/Paks/pakchunk0-WindowsServer.utoc'), 'fixture');
  assert.equal(complete(opts.cwd, def), false);
  assert.throws(() => launch(opts, def));
});

test('Astro Colony keeps the stock port and name length guard and preserves settings', t => {
  const def = find('AstroColony');
  const opts = fixture(t, def);
  for (const bad of [{ port: 7778 }, { name: 'A'.repeat(30) }]) {
    assert.throws(() => launch({ ...opts, server: { ...opts.server, ...bad } }, def));
  }
  launch(opts, def);
  assert.equal(fs.readFileSync(path.join(opts.cwd, 'AstroColony/Saved/Config/WindowsServer/ServerSettings.ini'), 'utf8'), 'fixture');
});
