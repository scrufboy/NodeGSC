'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Duplex } = require('node:stream');
const childProcess = require('node:child_process');
const net = require('node:net');
const { definitions, complete, launch } = require('../engine/dedicated-games');

const seven = ['UnityPlayer.dll', '7DaysToDieServer_Data/Managed/Assembly-CSharp.dll', 'serverconfig.xml'];
const assets = {
  terraria: [],
  factorio: ['data/base/info.json', 'data/server-settings.example.json', 'saves/Crater.zip'],
  vts: ['VintagestoryServer.dll', 'VintagestoryServer.runtimeconfig.json', 'VintagestoryServer.deps.json',
    'VintagestoryAPI.dll', 'VintagestoryLib.dll', 'Lib/Newtonsoft.Json.dll', 'Lib/e_sqlite3.dll',
    'Mods/VSEssentials.dll', 'Mods/VSSurvivalMod.dll', 'Mods/VSCreativeMod.dll', 'assets/game/lang/en.json'],
  rust: ['UnityPlayer.dll', 'RustDedicated_Data/Managed/Assembly-CSharp.dll'],
  enshrouded: ['steam_api64.dll'],
  eco: [],
  sdtd: seven, sdtd_experimentalbeta: seven,
};
const get = id => definitions.find(d => d.id === id);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function value(args, key) {
  const i = args.indexOf(key);
  assert.ok(i >= 0);
  return args[i + 1];
}

function fixture(t, id) {
  const parent = fs.realpathSync.native(process.cwd());
  const home = fs.mkdtempSync(path.join(parent, 'qa-dedicated & '));
  const cwd = path.join(home, 'game');
  const data = path.join(home, 'data');
  fs.mkdirSync(cwd);
  fs.mkdirSync(data);
  t.after(() => {
    assert.equal(path.dirname(home), parent);
    assert.equal(fs.realpathSync.native(home), home);
    fs.rmSync(home, { recursive: true, maxRetries: 3 });
  });
  const d = get(id);
  for (const file of [d.executable.win32, ...assets[id]]) {
    const full = path.join(cwd, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'synthetic fixture');
  }
  const server = { game: id, name: "Crater's Edge", world: 'Crater', slots: d.defaultSlots,
    port: d.defaultPort, branch: d.defaultBranch || '' };
  const options = { cwd, data, server, password: 'Synthetic_8' };
  return { cwd, data, d, server, run: () => launch(options, d), options };
}

test('only an unexpected Eco exit 1000 suggests a possible canceled sign-in', async t => {
  const home=path.dirname(fixture(t,'eco').cwd);
  const supervisor=require('../engine/supervisor');
  let exit;
  t.mock.method(supervisor,'createSupervisor',({onExit})=>{
    exit=onExit;
    return {status:()=>({running:false}),shutdown:async()=>{}};
  });
  const file=require.resolve('../engine/manager'),prior=require.cache[file];
  delete require.cache[file];
  let createManager;
  try { ({createManager}=require(file)); }
  finally { if(prior)require.cache[file]=prior; else delete require.cache[file]; }
  const records=[];
  const m=await createManager({home,timers:false,read:()=>null,write:data=>records.push(data.events[0])});
  const add=(game,port)=>m.act({action:'create',game,name:'Test '+game,world:'Fixture',port,slots:4});
  try {
    const eco=await add('eco',31100), other=await add('factorio',31110);
    exit(eco.id,{expected:true,code:1000});
    exit(other.id,{expected:false,code:1000});
    exit(eco.id,{expected:false,code:1});
    exit(eco.id,{expected:false,code:1000,message:'private console value'});
  } finally { await m.close(); }
  const exits=records.filter(row=>row.action==='exit');
  assert.equal(exits.length,3);
  for(const row of exits.slice(0,2))assert.equal(row.note,'Unexpected exit. Check the console before starting again.');
  assert.equal(exits[2].result,'failed');
  assert.match(exits[2].note,/Eco exited with code 1000.*sign-in may have been canceled/);
  assert.doesNotMatch(JSON.stringify(exits),/private console value/);
});

test('exact catalogue identity and Windows-only commands, no executable chosen by a profile edit', t => {
  const catalogue = require('../engine/builtins.json');
  assert.deepEqual(definitions.map(d => d.id).sort(), Object.keys(assets).sort());
  for (const d of definitions) {
    const entry = catalogue.find(row => row.code === d.code);
    assert.equal(entry.appId, d.appId);
    assert.equal(d.id, d.code.toLowerCase());
    assert.equal(d.shutdown.linux, 'unsupported');
    const { cwd, run, server } = fixture(t, d.id);
    assert.equal(complete(cwd, d), true);
    assert.equal(complete(cwd, { ...d, appId: -1 }), false);
    assert.equal(complete(cwd, { ...d, executable: { win32: 'other.exe' } }), false);
    server.executable = 'other.exe';
    server.args = ['-untrusted'];
    const spec = run();
    assert.ok(!spec.file && !spec.shell && !spec.args.includes('-untrusted'));
    assert.equal(JSON.stringify(spec).includes('Synthetic_8'), !!d.requiresPassword);
    assert.ok(spec.stopSignal || typeof spec.requestStop === 'function');
    assert.ok(spec.args.every(arg => typeof arg === 'string' && !arg.includes('\0')));
    const executable = path.join(cwd, d.executable.win32);
    fs.linkSync(executable, path.join(cwd, 'hardlink'));
    assert.equal(complete(cwd, d), false);
    assert.throws(run);
  }
});

test('rejects unsafe arguments, unsupported slots, and directories redirected to another tree', t => {
  const { server, run, cwd, data, d } = fixture(t, 'factorio');
  for (const [key, value] of [['world', '..'], ['world', 'CON'], ['world', 'a/escape'], ['name', 'World\nquit'],
    ['slots', 0], ['slots', 255], ['port', 12], ['port', 65535], ['game', 'rust']]) {
    const saved = server[key];
    server[key] = value;
    assert.throws(run);
    server[key] = saved;
  }
  fs.renameSync(path.join(cwd, 'bin'), path.join(data, 'bin'));
  fs.symlinkSync(path.join(data, 'bin'), path.join(cwd, 'bin'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(complete(cwd, d), false);
  assert.throws(run);
});

test('Terraria places the world and bans in the installation and never writes a password file', t => {
  const { cwd, run, options, d } = fixture(t, 'terraria');
  assert.equal(d.transport, 'both');
  assert.match(d.description, /all interfaces/);
  const spec = run();
  assert.equal(spec.stopSignal, 'CONPTY_EXIT');
  assert.equal(spec.stopLine, 'exit');
  assert.equal(value(spec.args, '-pass'), options.password);
  assert.equal(value(spec.args, '-ip'), '127.0.0.1');
  assert.equal(value(spec.args, '-savedirectory'), path.join(cwd, 'NodeGSCData'));
  assert.equal(value(spec.args, '-world'), path.join(cwd, 'NodeGSCData', 'Crater.wld'));
  assert.equal(value(spec.args, '-banlist'), path.join(cwd, 'NodeGSCData', 'banlist.txt'));
  assert.equal(value(spec.args, '-autocreate'), '1');
  assert.ok(spec.args.includes('-noupnp'));
  assert.equal(spec.args.filter(arg => arg === '-nogns').length, 1);
  assert.ok(!spec.args.some(arg => ['-steam', '-lobby'].includes(arg)));
  assert.deepEqual(fs.readdirSync(path.join(cwd, 'NodeGSCData')), []);
  options.password = 'invalid --arg';
  assert.throws(run);
});

test('Terraria renders only controlled plugin fields and rejects a modified launch recipe', t => {
  const { run, cwd, server, options } = fixture(t, 'terraria');
  const ports = require('../engine/game-ports');
  const plan = t.mock.method(ports, 'plan');
  Object.assign(server, { args: ['-steam'], param: ['-config', 'untrusted'], ip: '0.0.0.0', serverFiles: 'elsewhere' });
  const fresh = run();
  const fields = { serverFiles: cwd, map: 'Crater', ip: '127.0.0.1', port: 7777, maxPlayers: 8 };
  assert.deepEqual(plan.mock.calls[0].arguments, ['terraria', { ...fields, param: ['-autocreate', '1', '-worldname', 'Crater'] }]);
  assert.ok(!JSON.stringify(plan.mock.calls[0].arguments).includes(options.password));
  assert.equal(fresh.args.includes('-steam'), false);
  fs.writeFileSync(value(fresh.args, '-world'), 'restored');
  run();
  assert.deepEqual(plan.mock.calls[1].arguments, ['terraria', { ...fields, param: [] }]);
  const original = plan.mock.calls[1].result;
  assert.ok(!original.includes('-pass') && !original.includes(options.password));
  for (const changed of [[...original, '-steam'], original.with(1, '0.0.0.0'), original.with(5, 'other.wld'),
    original.with(-1, '-steam'), original.filter(arg => arg !== '-nogns'), [...original, '-nogns']]) {
    plan.mock.mockImplementationOnce(() => changed);
    assert.throws(run, /Terraria launch recipe/);
  }
  plan.mock.mockImplementationOnce((_, opts) => {
    opts.param.push('-steam');
    return original.toSpliced(6, 0, ...opts.param);
  });
  assert.throws(run, /Terraria launch recipe/);
});

test('Terraria loads a restored world without requesting generation or changing private files', t => {
  const { cwd, run, options } = fixture(t, 'terraria');
  const initial = run();
  const file = value(initial.args, '-world');
  const bans = value(initial.args, '-banlist');
  fs.writeFileSync(file, 'synthetic world');
  fs.writeFileSync(file + '.bak', 'previous world');
  fs.writeFileSync(bans, '');
  const plan = run();
  assert.deepEqual(plan.args, ['-ip', '127.0.0.1', '-savedirectory', path.join(cwd, 'NodeGSCData'), '-world', file,
    '-port', '7777', '-players', '8', '-nogns', '-pass', options.password, '-banlist', bans, '-noupnp']);
  assert.equal(plan.stopSignal, 'CONPTY_EXIT');
  assert.equal(plan.stopLine, 'exit');
  assert.equal(fs.readFileSync(file, 'utf8'), 'synthetic world');
  assert.equal(fs.readFileSync(file + '.bak', 'utf8'), 'previous world');
  assert.equal(fs.statSync(bans).size, 0);
});

test('Terraria refuses incomplete restores and linked saves or ban lists before launch', t => {
  const { run, data } = fixture(t, 'terraria');
  const { args } = run();
  const file = value(args, '-world');
  const bans = value(args, '-banlist');
  for (const suffix of ['.bak', '.BAK2', '.tmp', '.moved']) {
    fs.writeFileSync(file + suffix, 'recovery candidate');
    assert.throws(run, /Restore.*Terraria/);
    assert.equal(fs.existsSync(file), false);
    assert.equal(fs.readFileSync(file + suffix, 'utf8'), 'recovery candidate');
    fs.unlinkSync(file + suffix);
  }
  fs.writeFileSync(file, '');
  assert.throws(run, /Terraria world/);
  fs.unlinkSync(file);
  const other = path.join(data, 'other');
  fs.writeFileSync(other, 'outside');
  for (const target of [file, bans]) {
    fs.linkSync(other, target);
    assert.throws(run, /Terraria/);
    fs.unlinkSync(target);
  }
  assert.equal(fs.readFileSync(other, 'utf8'), 'outside');
});

test('Factorio uses the explicit save and local read/write paths, failing closed if missing', t => {
  const { cwd, run } = fixture(t, 'factorio');
  const spec = run();
  assert.equal(spec.stopLine, '/quit');
  assert.equal(spec.stopSignal, 'CONPTY_SLASH_QUIT');
  const save = value(spec.args, '--start-server');
  assert.equal(save, path.join(cwd, 'saves', 'Crater.zip'));
  assert.equal(value(spec.args, '--bind'), '127.0.0.1');
  const ini = fs.readFileSync(value(spec.args, '--config'), 'utf8');
  assert.ok(ini.includes('write-data=' + cwd.replaceAll('\\', '/')));
  assert.equal(json(value(spec.args, '--server-settings')).visibility.public, false);
  fs.unlinkSync(save);
  assert.throws(run);
});

test('Vintage Story keeps world, data path and console stop private to the selected copy', t => {
  const { cwd, run } = fixture(t, 'vts');
  const spec = run();
  assert.equal(spec.stopLine, '/stop');
  assert.equal(spec.stopSignal, 'CONPTY_SLASH_STOP');
  const dir = value(spec.args, '--dataPath');
  assert.equal(dir, path.join(cwd, 'NodeGSCData'));
  assert.equal(value(spec.args, '--ip'), '127.0.0.1');
  const config = JSON.parse(value(spec.args, '--withconfig'));
  assert.deepEqual(spec.env, {});
  assert.equal(config.Ip, '127.0.0.1');
  assert.equal(config.Port, 42420);
  assert.equal(config.WhitelistMode, 2);
  assert.equal(config.VerifyPlayerAuth, true);
  assert.equal(config.Upnp, false);
  assert.equal(config.StartupCommands, null);
  assert.equal(Object.hasOwn(config, 'ModPaths'), false);
  assert.equal(config.AdvertiseServer, false);
  assert.equal(config.WorldConfig.SaveFileLocation, path.join(dir, 'Saves', 'Crater.vcdbs'));
  const file = path.join(dir, 'serverconfig.json');
  fs.writeFileSync(file, JSON.stringify({ ...config, ModPaths: ['Mods', path.join(dir, 'Mods')] }));
  assert.deepEqual(run(), spec);
  for (const changed of [{ ModPaths: ['../other'] }, { StartupCommands: '/stop' }, { startupcommands: 'other' },
    { Ip: '0.0.0.0' }, { Upnp: true }, { AdvertiseServer: true }, { VerifyPlayerAuth: false },
    { WhitelistMode: 1 }, { WorldConfig: { SaveFileLocation: '../other' } }]) {
    const raw = JSON.stringify({ ...config, ...changed });
    fs.writeFileSync(file, raw);
    assert.throws(run, /Vintage Story settings/);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
  fs.writeFileSync(file, '{"StartupCommands":"command","StartupCommands":null}');
  assert.throws(run, /Vintage Story settings/);
});

test('Vintage Story verifies SDK files and directs only its own apphost to an optional local runtime', t => {
  const { cwd, run, d } = fixture(t, 'vts');
  const runtime = path.join(cwd, 'NodeGSCRuntime');
  const shared = 'shared/Microsoft.NETCore.App/10.0.16/';
  for (const name of ['dotnet.exe', 'host/fxr/10.0.16/hostfxr.dll', shared + 'coreclr.dll',
    shared + 'System.Private.CoreLib.dll', shared + 'hostpolicy.dll']) {
    const file = path.join(runtime, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'synthetic fixture');
  }
  const conf = path.join(cwd, 'VintagestoryServer.runtimeconfig.json');
  const runtimePolicy = version => JSON.stringify({ runtimeOptions: { framework: { name: 'Microsoft.NETCore.App', version } } });
  fs.writeFileSync(conf, runtimePolicy('10.0.17'));
  assert.throws(run);
  fs.writeFileSync(conf, runtimePolicy('10.0.0'));
  assert.deepEqual(run().env, { DOTNET_ROOT_X64: runtime });
  fs.unlinkSync(path.join(runtime, shared + 'coreclr.dll'));
  assert.throws(run);
  fs.unlinkSync(path.join(cwd, 'Lib/e_sqlite3.dll'));
  assert.equal(complete(cwd, d), false);
});

test('Rust binds a dedicated identity and unique query port, never silently allowing server.cfg overrides', t => {
  const { cwd, run } = fixture(t, 'rust');
  const spec = run();
  assert.equal(spec.stopSignal, 'CONPTY_QUIT');
  assert.equal(spec.stopLine, 'quit');
  assert.equal(value(spec.args, '+server.port'), '28015');
  assert.equal(value(spec.args, '+server.queryport'), '28016');
  assert.equal(value(spec.args, '+server.ip'), '127.0.0.1');
  assert.equal(value(spec.args, '+app.port'), '1-');
  assert.doesNotMatch(spec.args.join(' '), /rcon/i);
  fs.writeFileSync(path.join(cwd, 'server', 'Crater', 'cfg', 'server.cfg'), 'custom');
  assert.throws(run, /server\.cfg/);
});

test('Eco and Enshrouded start only with consistent local configuration and retain vendor additions', t => {
  for (const id of ['eco', 'enshrouded']) {
    const { cwd, run, server } = fixture(t, id);
    assert.equal(run().stopSignal, 'CTRL_C_EVENT');
    const file = path.join(cwd, id === 'eco' ? 'Configs/Network.eco' : 'enshrouded_server.json');
    const config = json(file);
    assert.equal(config.ip || config.IPAddress, '127.0.0.1');
    if (id === 'eco') {
      assert.equal(config.UPnPEnabled, false);
      assert.equal(config.PublicServer, false);
      assert.equal(config.WebServerPort, server.port + 1);
      assert.equal(json(path.join(cwd, 'Configs/Storage.eco')).SaveName, 'Crater');
    } else {
      assert.equal(config.queryPort, server.port);
      assert.equal(config.saveDirectory, './savegame');
    }
    config.extra = 123;
    fs.writeFileSync(file, JSON.stringify(config));
    run();
    server.port += 2;
    assert.throws(run, /configuration/);
    assert.deepEqual(json(file), config);
  }
});

test('Eco requires explicit UPnP opt-out and preserves existing network settings', t => {
  const { run, cwd } = fixture(t, 'eco');
  const spec = run();
  const file = path.join(cwd, 'Configs/Network.eco');
  const config = json(file);
  const body = (change = {}) => JSON.stringify({ ...config, Extra: 'Synthetic_8', ...change });
  const initial = body();
  for (const raw of [
    ...[undefined, true, null, 0, 'false'].map(UPnPEnabled => body({ UPnPEnabled })),
    body({ upnpenabled: true }),
    initial.replace('"UPnPEnabled":', '"UPnPEnabled":true,"UPnPEnabled":'),
    initial.replace('"UPnPEnabled":', '"\\u0055PnPEnabled":true,"UPnPEnabled":'),
    'Synthetic_8' + initial,
  ]) {
    fs.writeFileSync(file, raw);
    assert.throws(run, error => /configuration/.test(error.message) && !error.message.includes('Synthetic_8'));
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
  fs.writeFileSync(file, initial);
  assert.deepEqual(run(), spec);
  assert.equal(fs.readFileSync(file, 'utf8'), initial);
});

test('7 Days stable and experimental stay separate and reserve the local control port', t => {
  for (const id of ['sdtd', 'sdtd_experimentalbeta']) {
    const { run, d, cwd, server } = fixture(t, id);
    const data = path.join(cwd, 'NodeGSCData');
    assert.equal(d.storage, 'installation');
    if (id === 'sdtd') server.branch = '';
    assert.equal(d.portSpan, 5);
    const spec = run();
    assert.equal(spec.args.at(-1), '-dedicated');
    assert.equal(typeof spec.requestStop, 'function');
    const file = spec.args.find(arg => arg.startsWith('-configfile=')).slice(12);
    assert.equal(path.dirname(file), data);
    const raw = fs.readFileSync(file, 'utf8');
    assert.ok(raw.includes(data.replaceAll('&', '&amp;')));
    assert.match(raw, /name="TelnetPort" value="26904"/);
    assert.match(raw, /name="TelnetPassword" value=""/);
    assert.match(raw, /name="ServerVisibility" value="0"/);
    assert.doesNotMatch(raw, /Synthetic_8/);
    server.branch = id === 'sdtd' ? 'latest_experimental' : 'public';
    assert.throws(run, /branch/);
    server.branch = d.defaultBranch;
    server.port = 65532;
    assert.throws(run);
  }
});

test('7 Days writes only fixed commands after confirming the exact connected PID and endpoint',
  { skip: process.platform !== 'win32' }, async t => {
    const { run } = fixture(t, 'sdtd');
    const { requestStop } = run();
    const writes = [];
    let proof = '';
    const connections = t.mock.method(net, 'createConnection', options => {
      assert.deepEqual(options, { host: '127.0.0.1', family: 4, port: 26904, localAddress: '127.0.0.1' });
      const socket = new Duplex({ read() {}, write(chunk, encoding, done) { writes.push(chunk.toString()); done(); } });
      Object.assign(socket, { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1', remotePort: 26904, localPort: 54321 });
      queueMicrotask(() => socket.emit('connect'));
      return socket;
    });
    const commands = t.mock.method(childProcess, 'execFile', (exe, args, options, callback) => {
      assert.match(exe, /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
      assert.match(args.at(-1), /Get-NetTCPConnection.*Established.*RemotePort.*OwningProcess/);
      assert.equal(options.shell, false);
      assert.ok(options.windowsHide && options.timeout <= 10000);
      assert.equal(options.env.GSC_OWNER, '2345');
      assert.equal(options.env.GSC_PORT, '26904');
      assert.equal(options.env.GSC_CLIENT, '54321');
      callback(null, proof);
    });
    await assert.rejects(requestStop(0));
    assert.equal(connections.mock.callCount(), 0);
    await assert.rejects(requestStop(2345));
    assert.deepEqual(writes, []);
    proof = 'owned\r\n';
    await requestStop(2345);
    assert.equal(commands.mock.callCount(), 2);
    assert.deepEqual(writes, ['saveworld\r\nshutdown\r\n']);
  });
