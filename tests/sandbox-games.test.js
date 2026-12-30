'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, complete, launch } = require('../engine/sandbox-games');
const catalogue = require('../engine/builtins.json');

// Hand-made header fixtures only. No functional binaries, game content,
// network, real configuration, process startup or authentication.
function header(dll = false) {
  const bytes = Buffer.alloc(512);
  bytes.writeUInt16LE(0x5a4d);
  bytes.writeUInt32LE(64, 60);
  bytes.writeUInt32LE(0x4550, 64);
  bytes.writeUInt16LE(0x8664, 68);
  bytes.writeUInt16LE(dll ? 0x2000 : 0, 86);
  bytes.writeUInt16LE(0x20b, 88);
  return bytes;
}
const fakeArchive = Buffer.from([80, 75, 3, 4, 0]);
const privateMarker = 'synthetic'.repeat(4);
function fixture(t, id) {
  const parent = fs.realpathSync.native(process.cwd());
  const cwd = fs.mkdtempSync(path.join(parent, 'qa-sandbox-'));
  t.after(() => {
    assert.equal(fs.realpathSync.native(cwd), cwd);
    assert.equal(path.dirname(cwd), parent);
    assert.match(path.basename(cwd), /^qa-sandbox-[a-z0-9]+$/i);
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  });
  const def = definitions.find(d => d.id === id);
  function write(name, value) {
    const file = path.join(cwd, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
  }
  write(def.executable.win32, header());
  const server = { game: id, name: 'Test arena', slots: def.defaultSlots, port: def.defaultPort };
  const spec = patch => launch({ cwd, server: { ...server, ...patch }, password: privateMarker }, def);
  function rejected() {
    assert.equal(complete(cwd, def), false);
    assert.throws(() => spec(), err => {
      assert.match(err.message, /incompatible/);
      assert.ok(!err.message.includes(privateMarker) && !err.message.includes(cwd));
      return true;
    });
  }
  return { cwd, def, write, server, spec, rejected };
}

test('sandbox launch records correspond to manual Windows-only catalogue rows', () => {
  assert.deepEqual(definitions.map(d => d.code), ['JediAcademy', 'GTA5', 'REDM', 'Hytale']);
  for (const def of definitions) {
    assert.equal(def.id, def.code.toLowerCase());
    assert.equal(def.appId, catalogue.find(row => row.code === def.code).appId);
    assert.equal(def.manual, true);
    assert.equal(def.requiresPassword, false);
    assert.equal(def.shutdown.win32, 'conpty');
    assert.equal(def.shutdown.linux, 'unsupported');
    assert.equal(def.storage, 'installation');
    assert.ok(Object.isFrozen(def) && Object.isFrozen(def.executable));
  }
});

test('OpenJK uses the imported base, private home, loopback and a fixed FFA map', t => {
  const { cwd, def, spec, write, rejected } = fixture(t, 'jediacademy');
  write('base/jampgamex86_64.dll', header(true));
  for (let i = 0; i < 3; i++) write('base/assets' + i + '.pk3', fakeArchive);
  rejected();
  write('base/assets3.pk3', fakeArchive);
  assert.equal(complete(cwd, def), true);
  const plan = spec({ port: 29777, slots: 20 });
  assert.deepEqual(plan.args, [
    '+set', 'fs_basepath', '.', '+set', 'fs_homepath', '.', '+set', 'dedicated', '1',
    '+set', 'net_ip', '127.0.0.1', '+set', 'net_port', '29777',
    '+set', 'sv_hostname', 'Test arena', '+set', 'sv_maxclients', '20',
    '+set', 'g_gametype', '0', '+map', 'mp/ffa1',
  ]);
  assert.deepEqual([plan.stopSignal, plan.stopLine], ['CONPTY_QUIT', 'quit']);
  assert.ok(!JSON.stringify(plan).includes(privateMarker));
  for (const name of ['bad;+quit', ' #', 'test\nexec', 'a+b', 'a"b']) assert.throws(() => spec({ name }));
  for (const patch of [{ game: 'gta5' }, { port: 0 }, { port: 65535 }, { slots: 33 }, { slots: '1' }])
    assert.throws(() => spec(patch));
  write('base/autoexec.cfg', 'fixture');
  rejected();
});

for (const id of ['gta5', 'redm']) {
  test(id + ' uses the vanilla config without exporting its contents, and enforces one private port', t => {
    const { cwd, def, write, spec, rejected } = fixture(t, id);
    write('server/citizen-server-impl.dll', header(true));
    write('server/citizen/fixture', 'fixture');
    write('resources/[managers]/mapmanager/fxmanifest.lua', 'fixture');
    write('resources/[managers]/spawnmanager/fxmanifest.lua', 'fixture');
    const cfg = [
      '# fixture', 'endpoint_add_tcp "127.0.0.1:30120"', 'endpoint_add_udp "127.0.0.1:30120"',
      'sv_maxclients 16', 'sv_master1 ""', 'set onesync on', 'sv_hostname "Local game"',
      'sets sv_projectName "Test game"', 'sets sv_projectDesc "Private testing"',
      'ensure mapmanager', 'ensure spawnmanager', 'ensure sessionmanager',
      'set gamename ' + (id === 'redm' ? 'rdr3' : 'gta5'), 'sv_licenseKey "' + privateMarker + '"',
    ].join('\r\n');
    write('server.cfg', cfg);
    rejected();
    write('resources/[system]/sessionmanager/fxmanifest.lua', 'fixture');
    assert.equal(complete(cwd, def), true);
    assert.equal(complete(cwd, definitions.find(d => d.id === (id === 'gta5' ? 'redm' : 'gta5'))), false);
    const plan = spec();
    assert.deepEqual(plan.args, ['+exec', 'server.cfg']);
    assert.equal(def.transport, 'both');
    assert.deepEqual([plan.stopSignal, plan.stopLine], ['CONPTY_QUIT', 'quit']);
    assert.ok(!JSON.stringify(plan).includes(privateMarker));
    assert.equal(fs.readFileSync(path.join(cwd, 'server.cfg'), 'utf8'), cfg);
    assert.throws(() => spec({ port: 30121 }), /port/);
    assert.throws(() => spec({ slots: 8 }), /slots/);
    for (const incompatible of [
      cfg.replace('127.0.0.1', '0.0.0.0'), cfg.replace('30120', '30121'),
      cfg.replace(privateMarker, 'changeme'), cfg.replace('sv_master1 ""', ''),
      cfg.replace('set onesync on', '').replace('16', '32'),
      ...['sv_lan true', 'exec extra.cfg', 'sv_maxclients 16', 'ensure unreviewed', 'set gamename rdr3',
        'endpoint_add_udp "127.0.0.1:30120"', 'sv_hostname "x";quit'].map(s => cfg + '\n' + s),
    ]) {
      write('server.cfg', incompatible);
      rejected();
    }
    write('server.cfg', cfg);
    write('resources/mapmanager/fxmanifest.lua', 'duplicate');
    rejected();
  });
}

test('Hytale requires pre-authentication and Java 25, then uses a fixed authenticated launch and /stop', t => {
  const { cwd, def, write, spec, rejected } = fixture(t, 'hytale');
  write('jre/bin/server/jvm.dll', header(true));
  write('jre/lib/modules', 'fixture');
  write('jre/release', 'JAVA_VERSION="25.0.1"\r\n');
  write('HytaleServer.jar', fakeArchive);
  write('Assets.zip', fakeArchive);
  write('config.json', JSON.stringify({ MaxPlayers: 16 }));
  rejected();
  write('auth.enc', privateMarker);
  rejected();
  write('auth.key', privateMarker);
  assert.equal(complete(cwd, def), true);
  const plan = spec({ port: 5530 });
  assert.deepEqual(plan.args, ['-Duser.home=.', '-jar', 'HytaleServer.jar', '--assets', 'Assets.zip',
    '--bind', '127.0.0.1:5530', '--auth-mode', 'authenticated', '--disable-sentry']);
  assert.deepEqual([plan.stopSignal, plan.stopLine], ['CONPTY_SLASH_STOP', '/stop']);
  assert.ok(!JSON.stringify(plan).includes(privateMarker));
  assert.throws(() => spec({ slots: 17 }), /slots/);
  write('jre/release', 'JAVA_VERSION="21"');
  rejected();
  write('jre/release', 'JAVA_VERSION="25"');
  write('config.json', privateMarker);
  rejected();
});

test('unrecognized executables, wrong architectures, truncated headers and redirected files fail closed', t => {
  const { cwd, def, write, rejected } = fixture(t, 'jediacademy');
  write('base/jampgamex86_64.dll', header(true));
  for (let i = 0; i < 4; ++i) write('base/assets' + i + '.pk3', fakeArchive);
  assert.equal(complete(cwd, def), true);
  assert.equal(complete(cwd, { ...def, executable: { win32: 'other.exe' } }), false);
  assert.equal(complete('.', def), false);
  assert.equal(complete(cwd, { ...def, code: 'unknown' }), false);
  const wrongArch = header();
  wrongArch.writeUInt16LE(0x14c, 68);
  for (const content of [Buffer.alloc(12), wrongArch, header(true)]) {
    write(def.executable.win32, content);
    rejected();
  }
  write(def.executable.win32, header());
  fs.linkSync(path.join(cwd, def.executable.win32), path.join(cwd, 'alias'));
  rejected();
  fs.unlinkSync(path.join(cwd, 'alias'));
  fs.renameSync(path.join(cwd, 'base'), path.join(cwd, 'moved'));
  fs.symlinkSync(path.join(cwd, 'moved'), path.join(cwd, 'base'), process.platform === 'win32' ? 'junction' : 'dir');
  rejected();
});
