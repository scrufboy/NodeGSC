'use strict';

// No native code is started. PE headers below contain no executable sections.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, complete, launch } = require('../engine/frontier-games');
const catalogue = require('../engine/builtins.json');

const pwd = 'SyntheticFixtureOnly';
const scum = 'SCUM/Saved/Config/WindowsServer/ServerSettings.ini';
const windrose = 'R5/ServerDescription.json';
const playlist = 'Bin.Release.Dedicated/game_server_config.json';
const cubic = 'config/server_config.txt';
const expected = {
  cubicodyssey: ['-Port=31000', '-MaxPort=31014', '-MaxNumPlayers=4', '-Gamemode=adventure'],
  nightingale: ['-log', '-multihome=127.0.0.1', '-port=31000', '-ini:Game:[/Script/Engine.GameSession]:MaxPlayers=4'],
  risingworld: ['+Server_IP=127.0.0.1', '+Server_Port=31001', '+Server_Name=Test Realm',
    '+Settings_MaxPlayers=4', '+World_Name=Realm_1', '+Server_Visible=False', '+RCON_Enabled=False', '+Server_NoAbort=True',
    '+Server_EnablePortCheck=False', '+Server_WebserverEnabled=False', '+Server_WebserverExposePlugins=False',
    '+Server_RestartEnabled=False', '+Server_Input=True'],
  scum: ['-log', '-port=31000', '-MaxPlayers=4'],
  shatterline: ['+sv_port', '31000', '--server_config', 'game_server_config.json'],
  soulmask: ['Level01_Main', '-server', '-log', '-UTF8Output', '-forcepassthrough',
    '-MULTIHOME=127.0.0.1', '-Port=31000', '-QueryPort=31001', '-EchoPort=31002',
    '-SteamServerName=Test Realm', '-MaxPlayers=4'],
  windrose: ['-log', '-MULTIHOME=127.0.0.1', '-PORT=31000', '-QUERYPORT=31001'],
};

function image() {
  const b = Buffer.alloc(512);
  b.write('MZ');
  b.writeUInt32LE(64, 60);
  b.write('PE', 64);
  b.writeUInt16LE(0x8664, 68);
  b.writeUInt16LE(1, 70);
  b.writeUInt16LE(240, 84);
  b.writeUInt16LE(2, 86);
  b.writeUInt16LE(0x20b, 88);
  b.writeUInt16LE(3, 156);
  return b;
}

function fixture(t, id) {
  const base = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(base, 'frontier-unit-'));
  t.after(() => {
    assert.equal(fs.realpathSync.native(root), root);
    assert.equal(path.dirname(root), base);
    assert.match(path.basename(root), /^frontier-unit-[a-z0-9]{6}$/i);
    assert.ok(fs.lstatSync(root).isDirectory());
    fs.rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cwd = path.join(root, 'game'), data = path.join(root, 'data');
  fs.mkdirSync(data);
  const at = key => path.join(cwd, key);
  const put = (key, body = 'fixture') => {
    fs.mkdirSync(path.dirname(at(key)), { recursive: true });
    fs.writeFileSync(at(key), body);
  };
  const read = key => fs.readFileSync(at(key), 'utf8');
  const def = definitions.find(d => d.id === id);
  const exe = def.executable.win32;
  put(exe, image());
  const server = { game: id, port: 31000, slots: 4, name: 'Test Realm', world: 'Realm_1' };
  if (id==='risingworld') server.allowRisingWorldNetwork=true;
  const project = { nightingale: 'NWX', windrose: 'R5', scum: 'SCUM', soulmask: 'WS' }[id];
  if (project) put(project + '/Content/Paks/world.pak');
  if (id === 'cubicodyssey') put(cubic + '.sample');
  if (id === 'nightingale') put('NWX/Config/ExampleServerSettings.ini');
  if (id === 'risingworld') {
    for (const file of ['UnityPlayer.dll','GameAssembly.dll','Data/globalgamemanagers']) put(file);
  }
  if (id === 'scum') put(scum, '[General]\r\nscum.ServerName=Test Realm\r\nscum.MaxPlayers=4\r\nscum.ServerPassword=' + pwd);
  if (id === 'windrose') put(windrose, JSON.stringify({
    Version: 1, DeploymentId: 'synthetic', ServerDescription_Persistent: {
      ServerName: server.name, MaxPlayerCount: 4, UseDirectConnection: true, DirectConnectionServerPort: 31000,
      DirectConnectionServerAddress: '', DirectConnectionProxyAddress: '127.0.0.1', P2pProxyAddress: '127.0.0.1',
      IsPasswordProtected: true, Password: pwd, CanLaunchMultipleServerInstances: false,
    },
  }));
  if (id === 'shatterline') put(playlist, JSON.stringify({
    server_name: server.name, server_port: 31000, server_region: 'EU', server_password: pwd, auto_start: true,
    playlist: [{ mission: 'conq_highpick', max_players_count: 4, min_players_to_start: 2 }],
  }));
  function run(overrides = {}, definition = def) {
    return launch({ cwd, data, password: pwd, server: { ...server, ...overrides } }, definition);
  }
  return { root, cwd, data, exe, at, put, read, def, run, valid: () => complete(cwd, def) };
}

test('all seven match the catalog and select whole-installation storage', () => {
  assert.deepEqual(definitions.map(d => d.id).sort(), Object.keys(expected).sort());
  for (const d of definitions) {
    const row = catalogue.find(r => r.code === d.code);
    assert.equal(d.id, d.code.toLowerCase());
    assert.equal(d.appId, row.appId);
    assert.equal(d.name, row.name);
    assert.equal(d.storage, 'installation');
    assert.equal(d.shutdown.win32, 'conpty');
    assert.equal(d.shutdown.linux, 'unsupported');
    assert.equal(d.executable.linux, 'unsupported');
    assert.equal(d.requiresPassword, false);
    assert.ok(Object.isFrozen(d) && Object.isFrozen(d.executable));
  }
});

for (const [id, args] of Object.entries(expected)) {
  test(id + ' selects fixed foreground arguments, private stop and local state only', t => {
    const f = fixture(t, id);
    assert.equal(f.valid(), true);
    const plan = f.run({ command: 'other', args: ['+extra'], stopLine: 'extra', ip: '0.0.0.0' });
    const quit = ['cubicodyssey', 'shatterline', 'risingworld'].includes(id);
    assert.deepEqual(plan, { args, env: {}, ...(quit ? { stopSignal: 'CONPTY_QUIT', stopLine: 'quit' }
      : { stopSignal: 'CTRL_C_EVENT' }) });
    assert.ok(!JSON.stringify(plan).includes(pwd));
    assert.deepEqual(fs.readdirSync(f.data), []);
    assert.throws(() => f.run({ port: 65537 - f.def.portSpan }));
    assert.throws(() => f.run({ slots: f.def.maxSlots + 1 }));
    fs.unlinkSync(f.at(f.exe));
    assert.equal(f.valid(), false);
    assert.throws(() => f.run());
  });
}

test('Rising World permission is required before creating or inspecting owner settings', t => {
  const f = fixture(t,'risingworld');
  for(const allowRisingWorldNetwork of [undefined,null,'true',1,{},false]){
    assert.throws(()=>f.run({allowRisingWorldNetwork}),/network permission/);
    assert.equal(fs.existsSync(f.at('server.properties')),false);
  }
  f.put('server.properties','ExtraOwnerSetting='+pwd+'\r\nServer_IP=0.0.0.0\r\n');
  const original=f.read('server.properties');
  assert.throws(()=>f.run({allowRisingWorldNetwork:false}),/network permission/);
  assert.throws(()=>f.run({allowRisingWorldNetwork:true}),/Server_IP/);
  assert.equal(f.read('server.properties'),original);
});

test('Rising World agrees on loopback and port in both settings and launch arguments', t => {
  const f = fixture(t, 'risingworld'), file = 'server.properties';
  assert.match(f.def.description,/wildcard UDP sockets on the base port and a dynamic port/);
  assert.match(f.def.description,/dynamic loopback TCP listener/);
  const plan = f.run({port:44220});
  const raw = f.read(file);
  assert.ok(raw.includes('Server_IP=127.0.0.1\r\n') && raw.includes('Server_Port=44221\r\n'));
  assert.equal(raw.includes('Server_QueryPort'),false);
  assert.equal(raw.includes(pwd),false);
  for (const line of raw.trim().split('\r\n')) assert.ok(plan.args.includes('+'+line),line);
  const custom = '# private\r\nExtraProperty='+pwd+'=more\r\n'+raw.replace('Server_NoAbort=True\r\n','');
  f.put(file,custom);
  f.run({port:44220});
  assert.equal(f.read(file),custom);
  assert.throws(()=>f.run({port:44250}),/Server_Port=44251/);
  for(const value of [custom.replace('127.0.0.1','0.0.0.0'),custom.replace('127.0.0.1',''),
    custom.replace('Server_IP','server_ip'),custom.replace('Server_Port','Other'),
    custom+'server_ip=127.0.0.1\n',custom+'server_port='+pwd+'\n',custom+'junk\n',
    ...['Server_Visible','Server_WebserverEnabled','RCON_Enabled','Server_RestartEnabled',
      'Server_WebserverExposePlugins','Server_EnablePortCheck'].map(key=>custom.replace(key+'=False',key+'=True')),
    custom.replace('Server_Input=True','Server_Input=False')]){
    f.put(file,value);
    assert.throws(()=>f.run({port:44220}),err=>err.expose&&err.message.includes(file)&&!err.message.includes(pwd));
    assert.equal(f.read(file),value);
  }
});

test('Rising World refuses incomplete Unity copies, locked instances and linked settings', t => {
  const f = fixture(t,'risingworld');
  const file = f.at('server.properties');
  for(const key of ['GameAssembly.dll','Data/globalgamemanagers','UnityPlayer.dll']){
    fs.unlinkSync(f.at(key));
    assert.equal(f.valid(),false);
    assert.throws(()=>f.run());
    f.put(key);
  }
  for(const marker of ['.lwc-process.lock','.lwc-switch']){
    fs.writeFileSync(path.join(f.root,marker),'held');
    assert.throws(()=>f.run(),/locked/);
    fs.unlinkSync(path.join(f.root,marker));
  }
  assert.equal(fs.existsSync(file),false);
  f.run();
  fs.linkSync(file,path.join(f.data,'hardlink'));
  assert.throws(()=>f.run());
});

test('Cubic Odyssey seeds only a missing private lobby, then preserves owner settings', t => {
  const f = fixture(t, 'cubicodyssey');
  f.run();
  const initial = f.read(cubic);
  assert.match(initial, /privateServer TRUE/);
  assert.match(initial, /endingPort 31014/);
  assert.equal(initial.includes(pwd), false);
  f.run();
  assert.equal(f.read(cubic), initial);
  for (const bad of [initial.replace('TRUE', 'FALSE'), initial + 'privateServer FALSE\n',
    initial.replace('31014', '31015'), initial.replace('Test Realm', 'Different')]) {
    f.put(cubic, bad);
    assert.throws(() => f.run());
    assert.equal(f.read(cubic), bad);
  }
});

test('Windrose checks both documented loopback fields inside the persistent settings block', t => {
  const f = fixture(t, 'windrose');
  const input = JSON.parse(f.read(windrose));
  const settings = input.ServerDescription_Persistent;
  const body = change => JSON.stringify({ ...input, ServerDescription_Persistent: { ...settings, ...change } });
  const reject = raw => {
    f.put(windrose, raw);
    assert.throws(() => f.run(), error => /Windrose/.test(error.message) && !error.message.includes(pwd));
    assert.equal(f.read(windrose), raw);
  };
  for (const key of ['DirectConnectionProxyAddress', 'P2pProxyAddress']) {
    for (const value of [undefined, null, false, '', '0.0.0.0', '::', '192.0.2.1', 'localhost', '127.0.0.1 ']) {
      reject(body({ [key]: value, DirectConnectionServerAddress: '127.0.0.1' }));
    }
  }
  for (const change of [{ IsPasswordProtected: false }, { CanLaunchMultipleServerInstances: 'false' },
    { ServerName: 'Other' }, { MaxPlayerCount: 5 }]) reject(body(change));
  reject(JSON.stringify(settings));
  reject(JSON.stringify({ ...settings, ...input }));
  reject(JSON.stringify({ ...settings, ServerDescription_Persistent: { ...settings, P2pProxyAddress: '0.0.0.0' } }));
  reject(body({ P2PProxyAddress: '0.0.0.0' }));
  reject(body({}).replace('"P2pProxyAddress":', '"\\u00502pProxyAddress":"0.0.0.0","P2pProxyAddress":'));
  for (const raw of [JSON.stringify(input, null, 2), body({ CanLaunchMultipleServerInstances: undefined })]) {
    f.put(windrose, raw);
    assert.deepEqual(f.run().args, expected.windrose);
    assert.equal(f.read(windrose), raw);
  }
});

test('rejects public, unprotected, mismatched or malformed owner configurations without echoing secrets', t => {
  for (const [id, key, changes] of [
    ['windrose', windrose, [{ Password: '' }, { UseDirectConnection: false }, { DirectConnectionProxyAddress: '0.0.0.0' },
      { CanLaunchMultipleServerInstances: true }, { DirectConnectionServerPort: 1234 }]],
    ['shatterline', playlist, [{ server_password: '' }, { auto_start: false }, { server_port: 1234 },
      { playlist: [{ mission: 'test', max_players_count: 6, min_players_to_start: 2 }] }]],
  ]) {
    const f = fixture(t, id);
    const raw = f.read(key);
    const original = JSON.parse(raw);
    const changed = change => JSON.stringify(id === 'windrose'
      ? { ...original, ServerDescription_Persistent: { ...original.ServerDescription_Persistent, ...change } }
      : { ...original, ...change });
    for (const body of [pwd + '[', ...changes.map(changed)]) {
      f.put(key, body);
      assert.throws(() => f.run(), error => !error.message.includes(pwd));
      assert.equal(f.read(key), body);
    }
    f.put(key, raw);
    f.run();
    assert.equal(f.read(key), raw);
  }
  const f = fixture(t, 'scum');
  const config = f.read(scum);
  for (const body of [config.replace(pwd, ''), config + '\nscum.ServerPassword=', config.replace('[General]', '[Other]')]) {
    f.put(scum, body);
    assert.throws(() => f.run(), error => !error.message.includes(pwd));
    assert.equal(f.read(scum), body);
  }
  f.put(scum, config);
  assert.throws(() => f.run({ port: 27018 }), /query port/);
});

test('refuses malformed parameters, altered identity and process or switch locks before creating files', t => {
  const f = fixture(t, 'cubicodyssey');
  for (const item of [{ port: 80 }, { port: 21000.5 }, { slots: 0 }, { game: 'scum' },
    { world: '..' }, { world: 'CON' }, { name: 'lobby"\nprivateServer FALSE' }]) assert.throws(() => f.run(item));
  for (const changes of [{ appId: 1 }, { code: 'SCUM' }, { executable: { win32: 'other.exe' } }]) {
    const changed = { ...f.def, ...changes };
    assert.equal(complete(f.cwd, changed), false);
    assert.throws(() => f.run({}, changed));
  }
  for (const marker of ['.lwc-process.lock', '.lwc-switch']) {
    const target = path.join(f.root, marker);
    fs.writeFileSync(target, 'held');
    assert.throws(() => f.run(), /locked/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'held');
    fs.unlinkSync(target);
  }
  assert.equal(fs.existsSync(f.at(cubic)), false);
});

test('missing game archives, wrong images, hard links and redirected saves prevent startup', t => {
  const f = fixture(t, 'nightingale');
  const dll = image(), x86 = image();
  dll.writeUInt16LE(0x2002, 86);
  x86.writeUInt16LE(0x14c, 68);
  for (const bytes of [Buffer.alloc(0), image().subarray(0, 90), dll, x86]) {
    f.put(f.exe, bytes);
    assert.equal(f.valid(), false);
  }
  f.put(f.exe, image());
  const alias = path.join(f.data, 'copy');
  fs.linkSync(f.at(f.exe), alias);
  assert.equal(f.valid(), false);
  fs.unlinkSync(alias);
  const saves = f.at('NWX/Saved');
  fs.symlinkSync(f.data, saves, 'junction');
  assert.equal(f.valid(), false);
  assert.throws(() => f.run());
  fs.unlinkSync(saves);
  fs.unlinkSync(f.at('NWX/Content/Paks/world.pak'));
  assert.equal(f.valid(), false);
  assert.throws(() => f.run());
});
