'use strict';

// Inert local fixtures only. No executable, game, network or installer runs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { definitions, complete, launch } = require('../engine/minecraft-games');
const builtins = require('../engine/builtins.json');
const def = id => definitions.find(row => row.id === id);
const codes = ['MC', 'PaperMC', 'ForgeMC', 'NeoForge', 'ATM10', 'MCBE', 'MCPE'];

// Synthetic header with no executable code.
function image(dll = false) {
  const bytes = Buffer.alloc(512);
  bytes.write('MZ');
  bytes.writeUInt32LE(64, 60);
  bytes.write('PE', 64);
  bytes.writeUInt16LE(0x8664, 68);
  bytes.writeUInt16LE(1, 70);
  bytes.writeUInt16LE(240, 84);
  bytes.writeUInt16LE(dll ? 0x2002 : 2, 86);
  bytes.writeUInt16LE(0x20b, 88);
  bytes.writeUInt16LE(3, 156);
  return bytes;
}

function fixture(t, id) {
  const base = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(base, 'minecraft-unit-'));
  t.after(() => {
    assert.equal(fs.realpathSync.native(root), root);
    assert.ok(fs.lstatSync(root).isDirectory());
    assert.equal(path.dirname(root), base);
    assert.match(path.basename(root), /^minecraft-unit-[A-Za-z0-9]{6}$/);
    fs.rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cwd = path.join(root, 'game'), data = path.join(root, 'data');
  fs.mkdirSync(data);
  const game = def(id);
  const server = { game: id, port: 31234, slots: 7, world: 'Test_1', name: 'Synthetic Server' };
  const at = file => path.join(cwd, file);
  function put(file, body = 'inert') {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), body);
  }
  const read = file => fs.readFileSync(at(file), 'utf8');
  const run = changes => launch({ cwd, data, server: { ...server, ...changes }, password: 'unused' }, game);
  const valid = () => complete(cwd, game);
  put(game.executable.win32, image());
  let argFile;
  if (game.transport === 'tcp') {
    put('jre/bin/server/jvm.dll', image(true));
    put('jre/lib/modules');
    put('eula.txt', '# Synthetic Java fixture\r\neula=true\r\n');
    if (id === 'mc' || id === 'papermc') put(id === 'mc' ? 'server.jar' : 'paper.jar', Buffer.from('PK\x03\x04'));
    else {
      const forge = id === 'forgemc';
      const version = forge ? 'minecraftforge/forge/1.20.1-47.2.17' : 'neoforged/neoforge/21.1.256';
      argFile = 'libraries/net/' + version + '/win_args.txt';
      const bootstrap = 'libraries/cpw/mods/bootstraplauncher/2.0.2/bootstraplauncher-2.0.2.jar';
      const legacy = 'libraries/net/example/core/1.0/core-1.0.jar';
      put(bootstrap);
      put(legacy);
      put(argFile, [
        '-p ' + bootstrap, '--add-modules ALL-MODULE-PATH',
        '--add-opens java.base/java.util.jar=cpw.mods.securejarhandler',
        '--add-exports java.base/sun.security.util=cpw.mods.securejarhandler',
        '-DignoreList=bootstraplauncher,securejarhandler', '-DlibraryDirectory=libraries',
        '-DlegacyClassPath=' + legacy, 'cpw.mods.bootstraplauncher.BootstrapLauncher',
        '--launchTarget forgeserver',
        forge ? '--fml.forgeVersion 47.2.17 --fml.mcVersion 1.20.1 --fml.forgeGroup net.minecraftforge --fml.mcpVersion 20230612.114412'
          : '--fml.neoForgeVersion 21.1.256 --fml.fmlVersion 4.0.42 --fml.mcVersion 1.21.1 --fml.neoFormVersion 20240808.144430',
      ].join('\r\n'));
      put('user_jvm_args.txt', '-javaagent:ignored.jar');
      put('run.bat', 'never executed');
      if (id === 'atm10') {
        put('mods/synthetic.jar');
        put('config/synthetic.toml');
      }
    }
  } else {
    const common = 'server-port=31234\nmax-players=7\nlevel-name=Test_1\n';
    if (id === 'mcbe') {
      put('behavior_packs/fixture/manifest.json');
      put('resource_packs/fixture/manifest.json');
      put('allowlist.json', '[]');
      put('server.properties', common + 'allow-list=true\nonline-mode=true\nenable-lan-visibility=false\nserver-portv6=31235\n');
    } else {
      put('bin/php/php.ini');
      put('PocketMine-MP.phar');
      put('pocketmine.yml');
      put('server.properties', common + 'server-ip=127.0.0.1\nenable-query=off\nenable-ipv6=off\nxbox-auth=on\n');
    }
  }
  return { root, cwd, data, at, put, read, valid, run, argFile, server };
}

test('seven manual profiles retain catalog identities, full storage and fixed Windows stdin', () => {
  assert.deepEqual(definitions.map(row => row.code), codes);
  for (const row of definitions) {
    const source = builtins.find(item => item.code === row.code);
    assert.equal(row.id, row.code.toLowerCase());
    assert.equal(row.name, source.name);
    assert.equal(row.appId, source.appId);
    assert.equal(row.appId, null);
    assert.equal(row.manual, true);
    assert.equal(row.requiresPassword, false);
    assert.equal(row.storage, 'installation');
    assert.deepEqual(row.shutdown, { win32: 'stdin', linux: 'unsupported' });
    assert.equal(row.executable.linux, 'unsupported');
    assert.ok(Object.isFrozen(row));
  }
});

for (const id of ['mc', 'papermc', 'forgemc', 'neoforge', 'atm10']) {
  test(id + ' launches only the prescribed Java target and seeds private properties once', async t => {
    const f = fixture(t, id);
    assert.equal(f.valid(), true);
    assert.equal(def(id).executable.win32, 'jre/bin/java.exe');
    const original = f.read('eula.txt');
    const result = await f.run({ args: ['-jar', 'other.jar'], stopLine: 'other', host: '0.0.0.0' });
    const target = f.argFile ? ['@' + f.argFile, 'nogui'] :
      id === 'mc' ? ['-jar', 'server.jar', 'nogui'] : ['-jar', 'paper.jar', '--nogui', '--nojline'];
    assert.deepEqual(result, { env: {}, stopLine: 'stop',
      args: ['-Djava.awt.headless=true', '-Xms1G', id === 'atm10' ? '-Xmx8G' : '-Xmx4G', ...target] });
    const seeded = f.read('server.properties');
    for (const key of ['online-mode=true', 'server-ip=127.0.0.1', 'max-players=7', 'level-name=Test_1',
      'enable-query=false', 'enable-rcon=false', 'management-server-enabled=false', 'server-port=31234']) {
      assert.ok(seeded.split('\r\n').includes(key));
    }
    const existing = seeded + '# owner comment\r\ndifficulty=hard\r\n';
    f.put('server.properties', existing);
    assert.deepEqual(await f.run(), result);
    assert.equal(f.read('server.properties'), existing);
    assert.equal(f.read('eula.txt'), original);
    assert.deepEqual(fs.readdirSync(f.data), []);
  });
}

test('never creates, updates, overrides or guesses EULA acceptance', async t => {
  const f = fixture(t, 'mc');
  fs.unlinkSync(f.at('eula.txt'));
  assert.equal(f.valid(), false);
  await assert.rejects(f.run());
  assert.equal(fs.existsSync(f.at('eula.txt')), false);
  for (const raw of ['eula=false', '# eula=true', 'eula=true\neula=false', 'eula=tr\\\nue', 'eula=true\nother=1']) {
    f.put('eula.txt', raw);
    assert.equal(f.valid(), false);
    await assert.rejects(f.run());
    assert.equal(f.read('eula.txt'), raw);
  }
  assert.equal(fs.existsSync(f.at('server.properties')), false);
});

test('rejects malformed identities, traversal, line injection and locks before creating settings', async t => {
  const f = fixture(t, 'papermc');
  for (const settings of [{ game: 'mc' }, { world: '../escape' }, { world: 'CON' }, { world: 'bad:stream' },
    { name: 'ok\nenable-rcon=true' }, { slots: 0 }, { slots: 255 }, { port: 65535 }, { port: 25565.5 }]) {
    await assert.rejects(f.run(settings));
  }
  for (const marker of ['.lwc-process.lock', '.lwc-switch']) {
    const target = path.join(f.root, marker);
    fs.writeFileSync(target, 'foreign');
    await assert.rejects(f.run(), /locked/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'foreign');
    fs.unlinkSync(target);
  }
  assert.equal(fs.existsSync(f.at('server.properties')), false);
  assert.equal(complete(f.cwd, { id: 'papermc', code: 'MC' }), false);
});

test('preserves conflicting settings and rejects Java property aliases and extra listeners', async t => {
  const f = fixture(t, 'mc');
  await f.run();
  const original = f.read('server.properties');
  for (const raw of [
    original.replace('127.0.0.1', '0.0.0.0'), original.replace('31234', '31235'),
    original.replace('max-players=7', 'max-players=8'), original.replace('Test_1', 'other'),
    original.replace('online-mode=true', 'online-mode=false'),
    original.replace('enable-rcon=false', 'enable-rcon=true'),
    original.replace('management-server-enabled=false', 'management-server-enabled=true'),
    original + 'server-ip=\n', original + 'server\\u002dip=0.0.0.0\n', original + 'key=foo\\\nserver-ip=\n',
    original + 'server-ip:0.0.0.0\n', original + 'enable-query=true\n',
  ]) {
    f.put('server.properties', raw);
    await assert.rejects(f.run());
    assert.equal(f.read('server.properties'), raw);
  }
});

test('loader selection rejects extra versions, remote or missing libraries and altered bootstrap options', async t => {
  const f = fixture(t, 'neoforge');
  const source = f.read(f.argFile);
  for (const body of [
    '@user_jvm_args.txt\n' + source, '-javaagent:other.jar\n' + source,
    '-Dcom.mojang.eula.agree=true\n' + source, source + '\n--port 1234',
    source.replace('cpw.mods.bootstraplauncher.BootstrapLauncher', 'unrelated.Main'),
    source.replace('forgeserver', 'forgeclient'), source.replace('21.1.256', '21.1.100'),
    source.replace('libraries/net/', 'libraries/../'), source.replace('libraries/net/', 'https://invalid/'),
    source.replace('core-1.0.jar', 'missing.jar'),
  ]) {
    f.put(f.argFile, body);
    assert.equal(f.valid(), false);
    await assert.rejects(f.run());
  }
  f.put(f.argFile, source);
  f.put(f.argFile.replace('21.1.256', '21.1.257'), source);
  assert.equal(f.valid(), false);
  await assert.rejects(f.run(), /one installed/);
  assert.equal(fs.existsSync(f.at('server.properties')), false);
});

test('refuses GUI, x86, DLL and truncated launchers or a mislabeled Java archive', async t => {
  const f = fixture(t, 'mc');
  const gui = image(), x86 = image();
  gui.writeUInt16LE(2, 156);
  x86.writeUInt16LE(0x14c, 68);
  for (const binary of [gui, x86, image(true), image().subarray(0, 80)]) {
    f.put('jre/bin/java.exe', binary);
    assert.equal(f.valid(), false);
    await assert.rejects(f.run());
  }
  f.put('jre/bin/java.exe', image());
  f.put('server.jar', 'not a jar');
  assert.equal(f.valid(), false);
  await assert.rejects(f.run());
  assert.equal(complete(f.cwd, { ...def('mc'), appId: 4020 }), false);
});

test('incomplete installations refuse startup, including a plain NeoForge tree selected as ATM10', async t => {
  for (const [id, name] of [['mc', 'server.jar'], ['papermc', 'paper.jar'], ['forgemc', 'jre/lib/modules'],
    ['neoforge', 'jre/bin/server/jvm.dll'], ['atm10', 'mods/synthetic.jar'],
    ['mcbe', 'bedrock_server.exe'], ['mcpe', 'PocketMine-MP.phar']]) {
    const f = fixture(t, id);
    fs.unlinkSync(f.at(name));
    assert.equal(f.valid(), false);
    await assert.rejects(f.run());
  }
});

test('rejects redirected runtime directories, shared executables and linked world files', async t => {
  const f = fixture(t, 'mc');
  const moved = path.join(f.root, 'runtime');
  fs.renameSync(f.at('jre'), moved);
  fs.symlinkSync(moved, f.at('jre'), 'junction');
  assert.equal(f.valid(), false);
  await assert.rejects(f.run());
  fs.unlinkSync(f.at('jre'));
  fs.renameSync(moved, f.at('jre'));
  const link = path.join(f.data, 'alias');
  fs.linkSync(f.at('jre/bin/java.exe'), link);
  assert.equal(f.valid(), false);
  await assert.rejects(f.run());
  fs.unlinkSync(link);
  f.put('Test_1/region/data', 'private');
  fs.linkSync(f.at('Test_1/region/data'), link);
  await assert.rejects(f.run(), /Shared/);
  assert.equal(fs.existsSync(f.at('server.properties')), false);
});

test('Bedrock reserves TCP signaling and UDP, preserving explicit NetherNet configuration', async t => {
  const f=fixture(t,'mcbe');
  assert.equal(def('mcbe').transport, 'both');
  const common=f.read('server.properties').replace('server-portv6=31235\n','');
  const config=common+'transport=nethernet\nserver-ip=127.0.0.1\nserver-udp-ports=31235\n';
  f.put('server.properties',config);
  assert.equal((await f.run()).stopLine,'stop');
  assert.equal(f.read('server.properties'),config);
  for (const broken of [
    config.replace('31235','31337'), config.replace('31235','31235-31238'),
    config.replace('nethernet','unknown'), config.replace('127.0.0.1','not an IP'),
    config.replace('server-udp-ports=31235\n',''), config+'Transport=raknet\n',
    config.replace('transport=nethernet','server-portv6=31235'),
  ]) {
    f.put('server.properties',broken);
    await assert.rejects(f.run(),/server.properties/);
    assert.equal(f.read('server.properties'),broken);
  }
});

test('Bedrock requires owner-supplied private controls and both UDP ports, with no fabricated EULA', async t => {
  const f = fixture(t, 'mcbe');
  assert.equal(f.valid(), true);
  assert.equal(def('mcbe').executable.win32, 'bedrock_server.exe');
  assert.deepEqual(await f.run(), { args: [], env: {}, stopLine: 'stop' });
  const raw = f.read('server.properties');
  for (const [key, value] of [['allow-list=true', 'allow-list=false'], ['online-mode=true', 'online-mode=false'],
    ['enable-lan-visibility=false', 'enable-lan-visibility=true'], ['31235', '19133']]) {
    f.put('server.properties', raw.replace(key, value));
    await assert.rejects(f.run(), /server.properties/);
  }
  f.put('server.properties', raw);
  f.put('allowlist.json', '{}');
  assert.equal(f.valid(), false);
  await assert.rejects(f.run());
  assert.equal(fs.existsSync(f.at('eula.txt')), false);
});

test('PocketMine uses local PHP and preconfigured server only, with no setup bypass', async t => {
  const f = fixture(t, 'mcpe');
  assert.equal(f.valid(), true);
  assert.equal(def('mcpe').executable.win32, 'bin/php/php.exe');
  assert.deepEqual(await f.run(), { args: ['-c', 'bin/php/php.ini', 'PocketMine-MP.phar'], env: {}, stopLine: 'stop' });
  const raw = f.read('server.properties');
  for (const [key, value] of [['enable-ipv6=off', 'enable-ipv6=on'], ['127.0.0.1', '0.0.0.0'],
    ['xbox-auth=on', 'xbox-auth=off'], ['enable-query=off', 'enable-query=on']]) {
    f.put('server.properties', raw.replace(key, value));
    await assert.rejects(f.run(), /server.properties/);
  }
  f.put('server.properties', raw);
  fs.unlinkSync(f.at('pocketmine.yml'));
  assert.equal(f.valid(), false);
  await assert.rejects(f.run());
});
