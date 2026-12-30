'use strict';

// Synthetic files only. The tests never start a game, install software or
// import an actual operator configuration.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('../engine/builtins.json');
const { definitions, launch, complete } = require('../engine/survival-games');

const marker = 'SyntheticOnly123';
const configs = {
  egs: 'dedicated.yaml',
  sw: 'server_data/server_config.xml',
  voyagersofnera: 'BoatGame/Saved/PersistedData/CustomConfig/CustomHostServerUserSettings.ini',
  planesofpain: 'configs/server.json',
};

function pe() {
  const bytes = Buffer.alloc(512);
  bytes.write('MZ');
  bytes.writeUInt32LE(64, 60);
  bytes.write('PE', 64);
  bytes.writeUInt16LE(0x8664, 68);
  bytes.writeUInt16LE(1, 70);
  bytes.writeUInt16LE(240, 84);
  bytes.writeUInt16LE(2, 86);
  bytes.writeUInt16LE(0x20b, 88);
  bytes.writeUInt16LE(3, 156);
  return bytes;
}

function instance(t, id) {
  const base = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(base, 'survival-fixture-'));
  t.after(() => {
    assert.equal(path.dirname(root), base);
    assert.match(path.basename(root), /^survival-fixture-[a-z0-9]{6}$/i);
    assert.equal(fs.realpathSync.native(root), root);
    assert.ok(fs.lstatSync(root).isDirectory());
    fs.rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cwd = path.join(root, 'game'), data = path.join(root, 'data');
  fs.mkdirSync(data);
  const def = definitions.find(game => game.id === id);
  const server = { game: id, name: 'Synthetic World', world: 'World_1', port: 31230, slots: 6 };
  const key = configs[id];
  const at = file => path.join(cwd, file);
  const put = (file, body = 'fixture') => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), body);
  };
  const config = body => put(key, body);
  const read = () => fs.readFileSync(at(key), 'utf8');
  const run = (overrides, game = def) => launch({
    cwd, data, password: marker, server: { ...server, ...overrides },
  }, game);
  const valid = () => complete(cwd, def);
  put(def.executable.win32, pe());
  switch (id) {
    case 'egs':
      put('PlayfieldServer/EmpyrionPlayfieldServer.exe', pe());
      put('DedicatedServer/EmpyrionDedicated_Data/fixture');
      put('Saves/Games/World_1/fixture');
      config(['# Isolated fixture', 'ServerConfig:', '  Srv_Name: "Synthetic World"', '  Srv_Port: 31230',
        '  Srv_MaxPlayers: 6', '  Srv_Public: false', '  Tel_Enabled: false # disabled', '  SaveDirectory: Saves',
        '  Srv_Password: ' + marker, 'GameConfig:', '  GameName: World_1', '  Mode: Survival',
        '  CustomScenario: Default Multiplayer', ''].join('\r\n'));
      break;
    case 'sw':
      put('rom/data/fixture');
      put('server_data/saves/World_1/scene.xml');
      config('<?xml version="1.0" encoding="UTF-8"?>\r\n<server_data port="31230" name="Synthetic World"\n' +
        '  max_players="6" save_name="World_1" password="' + marker + '">\n' +
        '<playlists><path path="rom/data/missions/default_mission" /></playlists></server_data>');
      break;
    case 'voyagersofnera':
      put('BoatGame/Content/Paks/pakchunk0-WindowsServer.pak');
      config(['[/Script/BoatGame.BGCustomHostServerSettings]', 'HostServerDisplayName=Synthetic World',
        'HostServerPassword=' + marker, 'MaxPlayers=6', 'AutosaveTimerSeconds=300'].join('\n'));
      break;
    case 'planesofpain':
      put('UnityPlayer.dll');
      put('PlainsOfPain_Data/fixture');
      put('worlds/World_1/fixture');
      config(JSON.stringify({ serverName: 'Synthetic World', maxPlayers: 6, password: marker, port: 31230,
        queryPort: 31231, worldId: 1, seed: 12345, mapId: 768, worldSize: 11, difficulty: 2 }));
      break;
  }
  return { root, cwd, data, server, def, key, read, config, at, put, run, valid };
}

test('catalog profiles are trusted Windows imports with installation storage and private Ctrl+C', () => {
  assert.deepEqual(definitions.map(d => d.id).sort(), Object.keys(configs).sort());
  for (const d of definitions) {
    const ref = catalogue.find(item => item.code === d.code);
    assert.equal(d.id, ref.code.toLowerCase());
    assert.equal(d.appId, ref.appId);
    assert.equal(d.name, ref.name);
    assert.equal(d.manual, true);
    assert.equal(d.storage, 'installation');
    assert.equal(d.requiresPassword, false);
    assert.deepEqual(d.shutdown, { win32: 'conpty', linux: 'unsupported' });
    assert.equal(d.executable.linux, 'unsupported');
    assert.ok(Object.isFrozen(d) && Object.isFrozen(d.executable));
  }
});

for (const id of Object.keys(configs)) {
  test(id + ' supplies fixed local arguments only, leaves settings intact and refuses conflicts', t => {
    const f = instance(t, id);
    const before = f.read();
    assert.ok(f.valid());
    const spec = f.run({ args: ['custom'], stopLine: 'other', env: { NODE_OPTIONS: 'other' } });
    const expected = {
      egs: ['-batchmode', '-nographics', '-logFile', 'NodeGSC-Empyrion.log'],
      sw: ['+server_dir', f.at('server_data')],
      voyagersofnera: ['-log', '-Port=31230'],
      planesofpain: ['-nographics', '-batchmode', '-ignorecompilererrors', '-cc', '-config', 'configs/server.json',
        '-port', '31230', '-queryPort', '31231', '-userdir', f.at('worlds'), '-namespace', 'World_1'],
    };
    assert.deepEqual(spec, { env: {}, args: expected[id], stopSignal: 'CTRL_C_EVENT' });
    assert.equal(JSON.stringify(spec).includes(marker), false);
    for (const change of [{ name: 'Other' }, { slots: 7 }, { port: 65537 - f.def.portSpan },
      { slots: f.def.maxSlots + 1 }, { world: 'NUL' }, { world: '../escape' }, { name: 'ok\nexit' }]) {
      assert.throws(() => f.run(change));
    }
    assert.equal(f.read(), before);
    assert.deepEqual(fs.readdirSync(f.data), []);
    f.config(before.replace(marker, ''));
    assert.throws(() => f.run());
    fs.unlinkSync(f.at(f.key));
    assert.equal(f.valid(), false);
    assert.throws(() => f.run());
  });
}

test('Empyrion refuses redirected saves, YAML aliases, public settings and a missing playfield binary', t => {
  const f = instance(t, 'egs');
  const raw = f.read();
  for (const bad of [raw.replace(': Saves', ': ../world'), raw.replace('false', 'true'), raw.replace('Srv_Public', 'srv_public'),
    raw.replace('Tel_Enabled: false', 'Tel_Enabled: true'), raw.replace('World_1', '*world'),
    raw.replace('Default Multiplayer', '../scenario'), raw.replace('GameConfig:', '  SaveDirectory: Saves\nGameConfig:')]) {
    f.config(bad);
    assert.throws(() => f.run());
  }
  f.config(raw);
  const log = 'NodeGSC-Empyrion.log';
  f.put(log, '');
  assert.equal(f.valid(), true);
  const shared = path.join(f.data, 'alias');
  fs.linkSync(f.at(log), shared);
  assert.equal(f.valid(), false);
  fs.unlinkSync(shared);
  fs.unlinkSync(f.at('PlayfieldServer/EmpyrionPlayfieldServer.exe'));
  assert.equal(f.valid(), false);
});

test('Stormworks requires a matching named save and rejects alternate XML structures', t => {
  const f = instance(t, 'sw');
  const raw = f.read();
  for (const bad of [raw.replace('World_1', 'Other'), raw.replace('rom/', '../'), raw.replace('rom/', '/other/'), '<!DOCTYPE data>' + raw,
    raw.replace('port="31230"', 'port="31230" port="1234"')]) {
    f.config(bad);
    assert.throws(() => f.run());
  }
  f.config(raw);
  fs.unlinkSync(f.at('server_data/saves/World_1/scene.xml'));
  assert.throws(() => f.run());
});

test('Nera validates the exact host section, rejects ambiguous keys and requires autosave', t => {
  const f = instance(t, 'voyagersofnera');
  const raw = f.read();
  for (const bad of [raw.replace('BGCustom', 'Other'), raw + '\nMaxPlayers=6', raw.replace('300', '0'),
    raw + '\n-HostServerPassword=']) {
    f.config(bad);
    assert.throws(() => f.run());
  }
});

test('Plains fixes the save directory, rejects bad values and never exposes a JSON parse fragment', t => {
  const f = instance(t, 'planesofpain');
  const settings = JSON.parse(f.read());
  for (const change of [{ userdir: '../' }, { Namespace: 'other' }, { worldId: 0 }, { queryPort: 31230 },
    { mapId: 'bad' }, { seed: [] }, { worldSize: -2 }, { difficulty: 9 }]) {
    f.config(JSON.stringify({ ...settings, ...change }));
    assert.throws(() => f.run());
  }
  f.config(marker + '{');
  assert.throws(() => f.run(), error => !error.message.includes(marker));
});

test('save folders under the selected world cannot redirect writes to another directory', t => {
  for (const [id, dir] of [['egs', 'Saves/Games/World_1'], ['planesofpain', 'worlds/World_1']]) {
    const f = instance(t, id);
    fs.renameSync(f.at(dir), path.join(f.root, 'held'));
    fs.symlinkSync(f.data, f.at(dir), 'junction');
    assert.throws(() => f.run(), /redirected/);
    assert.deepEqual(fs.readdirSync(f.data), []);
  }
});

test('foreign lock markers, redirected directories, shared files and invalid Windows headers fail closed', t => {
  const f = instance(t, 'sw');
  for (const name of ['.lwc-process.lock', '.lwc-switch']) {
    const lock = path.join(f.root, name);
    fs.writeFileSync(lock, 'foreign');
    assert.throws(() => f.run(), /locked/);
    assert.equal(fs.readFileSync(lock, 'utf8'), 'foreign');
    fs.unlinkSync(lock);
  }
  const changed = { ...f.def, executable: { win32: 'other.exe' } };
  assert.equal(complete(f.cwd, changed), false);
  assert.throws(() => f.run({}, changed));
  const alias = path.join(f.data, 'alias');
  fs.linkSync(f.at(f.key), alias);
  assert.equal(f.valid(), false);
  fs.unlinkSync(alias);
  const moved = path.join(f.data, 'settings');
  fs.renameSync(f.at('server_data'), moved);
  fs.symlinkSync(moved, f.at('server_data'), 'junction');
  assert.equal(f.valid(), false);
  fs.unlinkSync(f.at('server_data'));
  fs.renameSync(moved, f.at('server_data'));
  const x86 = pe(), dll = pe();
  x86.writeUInt16LE(0x14c, 68);
  dll.writeUInt16LE(0x2002, 86);
  for (const bytes of [Buffer.alloc(0), x86, dll, pe().subarray(0, 80)]) {
    f.put('server64.exe', bytes);
    assert.equal(f.valid(), false);
    assert.throws(() => f.run());
  }
});
