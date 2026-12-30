'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { definitions, complete, launch } = require('../engine/classic-games');
const { requestWindowClose } = require('../engine/window-close');
const catalogue = require('../engine/builtins.json');

// Header-only fixtures. Never execute a game or send a real window message.
const marker = 'example-private-marker';
const token = 'ab'.repeat(16);
const forest = 'serverPassword ' + marker + '\r\nserverSteamAccount ' + token + '\r\nshowLogs off\r\n';
const brink = 'si_needpass 1\ng_password "' + marker + '"\n';
const blackwake = ['serverName=Local setup', 'port=25001', 'sport=25002', 'hideFromList=1',
  'restartHour=-1', 'gamemode=1', 'password=' + marker, 'friendlyFire=0'].join('\n');
const playlist = ['settings', 'gametype localtdm', 'script tdm', 'playlist 1',
  'rule party_minplayers 1', 'rule party_maxplayers 12', 'mp_apartments,localtdm'].join('\r\n');
const cod = '+set live_steam_server_password "' + marker + '"\r\n';
function header(x86, dll = false) {
  const bytes = Buffer.alloc(512);
  bytes.writeUInt16LE(0x5a4d);
  bytes.writeUInt32LE(64, 60);
  bytes.writeUInt32LE(0x4550, 64);
  bytes.writeUInt16LE(x86 ? 0x14c : 0x8664, 68);
  bytes.writeUInt16LE(dll ? 0x2000 : 0, 86);
  bytes.writeUInt16LE(x86 ? 0x10b : 0x20b, 88);
  return bytes;
}

function fixture(t, id) {
  const base = fs.realpathSync.native(process.cwd());
  const home = fs.mkdtempSync(path.join(base, 'qa-classic-'));
  t.after(() => {
    assert.equal(fs.realpathSync.native(home), home);
    assert.equal(path.dirname(home), base);
    assert.match(path.basename(home), /^qa-classic-[a-z0-9]+$/i);
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const cwd = path.join(home, 'game');
  const def = definitions.find(row => row.id === id);
  const file = key => path.join(cwd, key);
  const read = key => fs.readFileSync(file(key), 'utf8');
  function write(key, value = 'content') {
    fs.mkdirSync(path.dirname(file(key)), { recursive: true });
    fs.writeFileSync(file(key), value);
  }
  const exe = def.executable.win32;
  const x86 = id === 'brink';
  write(exe, header(x86));
  if (id === 'brink') {
    for (const key of ['steam_api.dll', 'gamex86.dll', 'gamescriptx86.dll']) write(key, header(true, true));
    for (const key of ['base/pak000.sdpk2', 'base/pak000.sdmd2', 'base/server_objective_standard_vs.cfg']) write(key);
    write('base/nodegsc-private.cfg', brink);
  } else if (id === 'codbo3') {
    for (const key of ['steam_api64.dll', 'steamclient64.dll']) write(key, header(false, true));
    for (const key of ['core_common.ff', 'mp_common.ff', 'mp_apartments.ff', 'mp_apartments.fd']) write('zone/' + key);
    write('machinecfg/playlists.info', playlist);
    write('nodegsc-private.cfg', cod);
  } else {
    const dir = exe.slice(0, -4) + '_Data/';
    write(dir + 'Managed/Assembly-CSharp.dll');
    write(dir + 'globalgamemanagers');
    write(dir + 'Plugins/steam_api64.dll', header(false, true));
    write('steam_appid.txt', String(def.appId));
    if (id === 'bw') write('Server.cfg', blackwake);
    else write('nodegsc-forest.cfg', forest);
  }
  const spec = (overrides, definition = def) => launch({ cwd, server: {
    name: 'Private setup', port: def.defaultPort, slots: def.defaultSlots, game: id, world: 'unused', ...overrides,
  } }, definition);
  const rejected = () => {
    assert.equal(complete(cwd, def), false);
    assert.throws(() => spec(), error => /incompatible/.test(error.message) &&
      ![cwd, marker, token].some(value => error.message.includes(value)));
  };
  return { cwd, file, write, read, def, spec, rejected, exe, x86 };
}

test('only reviewed standalone Windows images can select these profiles', () => {
  assert.deepEqual(definitions.map(item => item.code), ['BW', 'Brink', 'CodBo3', 'TF']);
  for (const def of definitions) {
    assert.ok(Object.isFrozen(def) && Object.isFrozen(def.shutdown) && Object.isFrozen(def.executable));
    assert.equal(def.id, def.code.toLowerCase());
    assert.equal(def.appId, catalogue.find(row => row.code === def.code).appId);
    assert.equal(def.storage, 'installation');
    assert.equal(def.shutdown.win32, 'window');
    assert.equal(def.shutdown.linux, 'unsupported');
    assert.equal(def.requiresPassword, false);
    assert.equal(def.manual, true);
    assert.ok(def.portSpan > def.queryOffset);
  }
});

for (const def of definitions) {
  test(def.code + ' rejects malformed launch settings and only passes secrets to internal redaction', t => {
    const f = fixture(t, def.id);
    const before = fs.readdirSync(f.cwd);
    assert.equal(complete(f.cwd, def), true);
    for (const patch of [{ id: 'bad' }, { code: 'other' }, { appId: -1 }, { manual: false },
      { executable: { win32: 'Server.exe' } }]) {
      const bad = { ...def, ...patch };
      assert.equal(complete(f.cwd, bad), false);
      assert.throws(() => f.spec({}, bad));
    }
    for (const values of [{ game: 'another' }, { port: 1023 }, { port: 65537 - def.portSpan }, { slots: 0 },
      { slots: 1.75 }, { slots: def.maxSlots + 1 }, { name: 'name +exec' }, { name: marker }, { name: 'bad;quit' }])
      assert.throws(() => f.spec(values));
    assert.deepEqual(fs.readdirSync(f.cwd), before);
    const { redact, ...plan } = f.spec();
    assert.ok(redact.includes(marker));
    assert.ok(!JSON.stringify(plan).includes(marker) && !JSON.stringify(plan).includes(token));
    assert.equal(plan.stopSignal, 'WINDOW_CLOSE');
    assert.equal(plan.stopLine, undefined);
    assert.equal(plan.file, undefined);
    assert.deepEqual(plan.env, {});
    f.write(f.exe, header(!f.x86));
    f.rejected();
    f.write(f.exe, header(f.x86, true));
    f.rejected();
    f.write(f.exe, 'invalid');
    f.rejected();
  });
}

test('Blackwake uses dedicated Unity batch mode, private TDM options and adjacent port', t => {
  const f = fixture(t, 'bw');
  const plan = f.spec();
  assert.deepEqual(plan.args, ['-batchmode', '-nographics', '-logFile', 'nodegsc-player.log']);
  assert.throws(() => f.spec({ port: 26000 }), /configuration/);
  assert.throws(() => f.spec({ slots: 32 }), /slots/);
  assert.equal(f.read('Server.cfg'), blackwake);
  f.write('Server.cfg', blackwake.replace('gamemode=1', 'gamemode=2'));
  assert.deepEqual(f.spec({ slots: 32 }), plan);
  for (const bad of [blackwake.replace('25002', '27015'), blackwake.replace('hideFromList=1', 'hideFromList=0'),
    blackwake.replace('=-1', '=00'), blackwake.replace('gamemode=1', 'gamemode=7'),
    blackwake.replace(marker, ''), blackwake + '\nport=25001', blackwake + '\nother=1']) {
    f.write('Server.cfg', bad);
    f.rejected();
  }
});

test('Blackwake accepts only the literal IPv4 loopback setting when useIp is supplied', t => {
  const f = fixture(t, 'bw');
  const normal = f.spec();
  const local = blackwake + '\nuseIp=127.0.0.1';
  f.write('Server.cfg', local);
  assert.deepEqual(f.spec(), normal);
  assert.equal(f.read('Server.cfg'), local);
  for (const address of ['', 'localhost', '0.0.0.0', '192.0.2.5', '127.0.0.2', '127.1', '127.0.0.1\nuseIp=127.0.0.1']) {
    f.write('Server.cfg', blackwake + '\nuseIp=' + address);
    f.rejected();
  }
});

test('Brink x86 pins local state, Objective versus and Aquarium without wrappers', t => {
  const f = fixture(t, 'brink');
  const profile = f.file('nodegsc-brink').replaceAll('\\', '/');
  assert.deepEqual(f.spec({ port: 65533 }).args, [
    '+set', 'fs_userpath', profile, '+set', 'fs_savepath', profile,
    '+set', 'net_serverDedicated', '1', '+set', 'net_serverPort', '65533',
    '+set', 'net_serverPortMaster', '65534', '+set', 'net_serverPortAuth', '65535',
    '+set', 'si_name', 'Private setup', '+exec', 'server_objective_standard_vs.cfg',
    '+set', 'si_maxPlayers', '16', '+exec', 'nodegsc-private.cfg', '+spawnServer', 'mp/aquarium.entities',
  ]);
  assert.equal(f.read('base/nodegsc-private.cfg'), brink);
  f.write('base/nodegsc-private.cfg', brink + 'exec extra.cfg\n');
  f.rejected();
  f.write('base/nodegsc-private.cfg', brink);
  f.write('gamex86.dll', header(false, true));
  f.rejected();
});

test('Black Ops III requires a prepared unranked server with matching playlist and stock level', t => {
  const f = fixture(t, 'codbo3');
  assert.deepEqual(f.spec().args, ['+set', 'net_port', '27017', '+set', 'live_steam_server_name', 'Private setup',
    '+exec', 'nodegsc-private.cfg', '+set', 'sv_playlist', '1', '+set', 'fs_game', 'usermaps']);
  assert.throws(() => f.spec({ slots: 2 }), /slots/);
  assert.equal(f.read('machinecfg/playlists.info'), playlist);
  for (const bad of [playlist.replace('12', '19'), playlist.replace('mp_apartments', '../other'),
    playlist.replace('script tdm', 'script other'), playlist + '\nplaylist 2']) {
    f.write('machinecfg/playlists.info', bad);
    f.rejected();
  }
  f.write('machinecfg/playlists.info', playlist);
  f.write('nodegsc-private.cfg', cod + '+exec another.cfg\n');
  f.rejected();
  f.write('nodegsc-private.cfg', cod);
  f.write('zone/mp_apartments.ff', '');
  f.rejected();
});

test('The Forest specifies local storage, continuous slot one and no event-log window', t => {
  const f = fixture(t, 'tf');
  const { args, redact } = f.spec();
  assert.ok(redact.includes(token));
  assert.ok(!args.includes('-showlogs') && !args.includes('-batchmode'));
  assert.deepEqual(args.slice(args.indexOf('-configfilepath')), [
    '-configfilepath', f.file('nodegsc-forest.cfg').replaceAll('\\', '/'),
    '-savefolderpath', f.file('nodegsc-saves').replaceAll('\\', '/') + '/', '-serverip', '127.0.0.1',
    '-servergameport', '27015', '-serverqueryport', '27016', '-serversteamport', '27017',
    '-servername', 'Private setup', '-serverplayers', '8', '-enableVAC', '-serverautosaveinterval', '5',
    '-difficulty', 'Normal', '-inittype', 'Continue', '-slot', '1',
  ]);
  assert.equal(f.read('nodegsc-forest.cfg'), forest);
  for (const bad of [forest.replace('off', 'on'), forest.replace(token, ''), forest + 'saveFolderPath other',
    forest.replace(marker, 'x'), 'z'.repeat(65537)]) {
    f.write('nodegsc-forest.cfg', bad);
    f.rejected();
  }
});

test('linked profiles, shared credentials and invalid dependencies are rejected', t => {
  const f = fixture(t, 'tf');
  fs.symlinkSync(f.file('TheForestDedicatedServer_Data'), f.file('nodegsc-saves'), 'junction');
  f.rejected();
  const other = fixture(t, 'brink');
  fs.linkSync(other.file('base/nodegsc-private.cfg'), other.file('duplicate'));
  other.rejected();
  const bw = fixture(t, 'bw');
  bw.write('BlackwakeServer_Data/Plugins/steam_api64.dll', header(true, true));
  bw.rejected();
});

test('window close allows each exact reviewed PE and refuses mismatched images or the CodeHatch wrapper',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' }, async t => {
    const seen = [];
    t.mock.method(childProcess, 'execFile', (_shell, _args, opts, callback) => {
      seen.push(opts.env.NODEGSC_WINDOW_EXE);
      callback(null, 'requested', '');
    });
    const pid = 2147483645;
    for (const def of definitions) {
      const f = fixture(t, def.id);
      const file = f.file(f.exe);
      if (def.code === 'BW') {
        await assert.rejects(requestWindowClose(pid, file), /No forced/);
        const owner = { id: path.basename(path.dirname(f.cwd)), owner: process.pid,
          created: new Date().toISOString(), nonce: require('node:crypto').randomUUID() };
        fs.writeFileSync(path.join(path.dirname(f.cwd), '.lwc-process.lock'),
          JSON.stringify(owner) + '\n' + JSON.stringify({ pid }) + '\n');
      }
      await requestWindowClose(pid, file);
      assert.equal(seen.at(-1), file);
      f.write(f.exe, header(!f.x86));
      await assert.rejects(requestWindowClose(pid, file), /No forced/);
      f.write('Server.exe', header(false));
      await assert.rejects(requestWindowClose(pid, f.file('Server.exe')), /No forced/);
    }
    assert.equal(seen.length, 4);
  });
