'use strict';

// Synthetic fixtures only. No server processes, external data or network access.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('../engine/builtins.json');
const { definitions, complete, launch } = require('../engine/world-games');

const admin = 'FakeAdmin123', join = 'FakeEntry123', owner = 'DemoPlayer12345';
const configIni = 'RSDragonwilds/Saved/Config/WindowsServer/DedicatedServer.ini';
const ini = [
  '[/Script/Dominion.DedicatedServerSettings]', 'OwnerId=' + owner, 'ServerName=Fixture',
  'DefaultWorldName=Cavern', 'AdminPassword=' + admin, 'WorldPassword=' + join, '',
].join('\r\n');
const config = {
  name: 'Fixture', port: 27015, address: '127.0.0.1', password: join, maxConnections: 6,
  gameDataDir: 'GameData', worldDataDir: './world/', logsDir: 'logs', saveFreqMins: 5,
};

function image() {
  const pe = Buffer.alloc(512);
  pe.write('MZ');
  pe.writeUInt32LE(64, 60);
  pe.write('PE', 64);
  for (const [offset, value] of [[68, 0x8664], [70, 1], [84, 240], [86, 2], [88, 0x20b], [156, 3]]) {
    pe.writeUInt16LE(value, offset);
  }
  return pe;
}

function fixture(t, code) {
  const base = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(base, 'world-fixture-'));
  t.after(() => {
    assert.equal(path.dirname(root), base);
    assert.match(path.basename(root), /^world-fixture-[a-z0-9]{6}$/i);
    assert.equal(fs.realpathSync.native(root), root);
    assert.ok(fs.lstatSync(root).isDirectory());
    fs.rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cwd = path.join(root, 'game');
  const at = relative => path.join(cwd, relative);
  const folder = relative => fs.mkdirSync(at(relative), { recursive: true });
  function write(relative, value = 'demo') {
    folder(path.dirname(relative));
    fs.writeFileSync(at(relative), value);
  }
  const def = definitions.find(item => item.code === code);
  write(def.executable.win32, image());
  switch (code) {
    case 'CoreKeeper':
      write('UnityPlayer.dll');
      write('CoreKeeperServer_Data/Managed/Assembly-CSharp.dll');
      folder('keeper');
      break;
    case 'RunescapeDragonwilds':
      write('RSDragonwilds/Content/Paks/RSDragonwilds-WindowsServer.pak');
      write(configIni, '\ufeff' + ini);
      break;
    case 'EchoesofElysium':
      write('steam_api64.dll');
      write('GameData/ActionConfig.json');
      write('config.json', JSON.stringify(config));
      folder('world');
      folder('logs');
      break;
  }
  const server = { game: def.id, name: 'Fixture', world: 'Cavern', port: def.defaultPort, slots: def.defaultSlots };
  const run = (patch, profile = def) => launch({ cwd, server: { ...server, ...patch }, password: 'IgnoredInput' }, profile);
  return { def, run, cwd, root, write, at };
}

test('world server identities match all three local catalogue records', () => {
  assert.deepEqual(definitions.map(d => [d.id, d.appId]), [
    ['corekeeper', 1963720], ['runescapedragonwilds', 4019830], ['echoesofelysium', 2915100],
  ]);
  for (const d of definitions) {
    assert.equal(catalogue.find(row => row.code === d.code).appId, d.appId);
    assert.ok(d.manual && !d.requiresPassword && d.storage === 'installation');
    assert.equal(d.shutdown.linux, 'unsupported');
    assert.equal(d.executable.linux, 'unsupported');
    assert.ok(Object.isFrozen(d) && Object.isFrozen(d.executable));
  }
});

for (const d of definitions) {
  test(d.code + ' checks identity, image, lock state and private launch data', t => {
    const { def, run, cwd, root, write } = fixture(t, d.code);
    assert.ok(complete(cwd, def));
    const { args, env, stopSignal, stopLine } = run();
    assert.equal(stopLine, undefined);
    assert.equal(stopSignal, d.shutdown.win32 === 'window' ? 'WINDOW_CLOSE' : 'OPERATOR_EXIT');
    assert.deepEqual(env, {});
    assert.doesNotMatch(JSON.stringify(args), /FakeEntry|FakeAdmin|DemoPlayer|IgnoredInput/);
    for (const patch of [{ game: 'other' }, { world: 'nul' }, { world: '../escape' }, { name: 'bad\nname' },
      { name: 'bad;quit' }, { port: 65535 }, { port: '27015' }, { slots: 0 }, { slots: d.maxSlots + 1 }]) {
      assert.throws(() => run(patch));
    }
    for (const patch of [{ id: 'x' }, { appId: 1 }, { code: 'x' }, { executable: { win32: '../other.exe' } }]) {
      assert.equal(complete(cwd, { ...d, ...patch }), false);
      assert.throws(() => run({}, { ...d, ...patch }));
    }
    fs.mkdirSync(path.join(root, '.lwc-switch'));
    assert.throws(() => run(), /locked/);
    fs.renameSync(path.join(root, '.lwc-switch'), path.join(root, '.lwc-process.lock'));
    assert.throws(() => run(), /locked/);
    for (const [offset, value] of [[68, 0x14c], [86, 0x2002], [156, 4]]) {
      const pe = image();
      pe.writeUInt16LE(value, offset);
      write(def.executable.win32, pe);
      assert.equal(complete(cwd, def), false);
    }
    write(def.executable.win32, 'MZ');
    assert.equal(complete(cwd, def), false);
  });
}

test('Core Keeper requests GPU-capable batch mode, slot zero and direct loopback', t => {
  const { run, at, write } = fixture(t, 'CoreKeeper');
  assert.deepEqual(run({ slots: 4, port: 30258 }).args, [
    '-batchmode', '-datapath', at('keeper'), '-world', '0', '-worldname', 'Cavern',
    '-maxplayers', '4', '-ip', '127.0.0.1', '-port', '30258', '-logfile', at('keeper/server.log'),
  ]);
  write('keeper/ServerConfig.json', JSON.stringify({ gameId: owner, password: join, nested: [{ value: 3 }] }));
  assert.ok([owner, join].every(value => run().redact.includes(value)));
  write('keeper/ServerConfig.json', '{"dataPath":"untrusted"}');
  assert.throws(() => run(), /overrides/);
});

test('Core Keeper keeps batch mode and verified window stop independent of imported options', t => {
  const { def, run, write } = fixture(t, 'CoreKeeper');
  write('keeper/ServerConfig.json', JSON.stringify({ gameId: owner, password: join }));
  const plan = run({ args: ['-nographics'], stopLine: 'quit', stopSignal: 'CTRL_C_EVENT' });
  assert.equal(plan.args.filter(arg => arg === '-batchmode').length, 1);
  assert.ok(!plan.args.includes('-nographics'));
  assert.ok(!plan.args.includes(owner) && !plan.args.includes(join));
  assert.equal(def.shutdown.win32, 'window');
  assert.equal(plan.stopSignal, 'WINDOW_CLOSE');
  assert.equal(plan.stopLine, undefined);
  assert.equal(plan.requestStop, undefined);
});

test('Core Keeper rejects hard-linked output and redirected world folders', t => {
  const { at, cwd, def, root, write } = fixture(t, 'CoreKeeper');
  write('demo');
  fs.linkSync(at('demo'), at('GameInfo.txt'));
  assert.equal(complete(cwd, def), false);
  fs.unlinkSync(at('GameInfo.txt'));
  fs.mkdirSync(path.join(root, 'redirect'));
  fs.symlinkSync(path.join(root, 'redirect'), at('keeper/worlds'), 'junction');
  assert.equal(complete(cwd, def), false);
});

test('Dragonwilds matches the prepared INI and avoids command-line secrets', t => {
  const { run, write } = fixture(t, 'RunescapeDragonwilds');
  assert.deepEqual(run({ port: 30322 }).args, ['-log', '-NewConsole', '-Port=30322']);
  assert.deepEqual(run().redact, [owner, admin, join]);
  assert.throws(() => run({ slots: 4 }), /six-player/);
  assert.throws(() => run({ name: 'Renamed' }));
  assert.throws(() => run({ world: 'Elsewhere' }));
  for (const invalid of [ini.replace(owner, ''), ini.replace('Dominion', 'Other'), ini.replace(admin, join),
    ini.replace(join, ''), ini + '+OwnerId=x', ini + 'worldpassword=other', ini + 'DefaultWorldPassword=other']) {
    write(configIni, invalid);
    assert.throws(() => run(), error => !/DemoPlayer|FakeAdmin|FakeEntry/.test(error.message));
  }
});

test('Echoes reads only the matching private config, rejects duplicate and escaped overrides', t => {
  const { write, run } = fixture(t, 'EchoesofElysium');
  assert.deepEqual(run().args, []);
  assert.deepEqual(run().redact, [join]);
  for (const patch of [{ name: 'Other' }, { password: '' }, { address: '0.0.0.0' }, { port: 27016 },
    { maxConnections: 1 }, { worldDataDir: '../world' }, { logsDir: 'C:\\logs' },
    { gameDataDir: '\\\\remote\\GameData' }, { backupPath: 'elsewhere' }, { saveFreqMins: 0 }]) {
    write('config.json', JSON.stringify({ ...config, ...patch }));
    assert.throws(() => run());
  }
  for (const raw of ['{"password":"FakeEntry123",', '{"pass\\u0077ord":"",', '{"PASSWORD":"",']) {
    write('config.json', raw + (raw.includes('FakeEntry') ? '' : JSON.stringify(config).slice(1)));
    assert.throws(() => run(), error => /JSON/.test(error.message) && !error.message.includes(join));
  }
});

test('Oversized or shared configuration files fail before launch', t => {
  const { def, write, cwd, at } = fixture(t, 'EchoesofElysium');
  write('config.json', 'x'.repeat(1024 * 1024 + 1));
  assert.equal(complete(cwd, def), false);
  write('config.json', JSON.stringify(config));
  fs.linkSync(at('config.json'), at('duplicate'));
  assert.equal(complete(cwd, def), false);
});
