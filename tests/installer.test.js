'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const os = require('node:os');
const path = require('node:path');
const { install, ready, listBranches, catalogBranches, checkDistribution } = require('../engine/installer.js');
const { markStock, distribute, backup, restore } = require('../engine/storage.js');
const { profiles } = require('../engine/games.js');

const profile = profiles.find(game => game.id === 'valheim');
const exe = profile.executable[process.platform];
const write = (file, data) => fs.writeFileSync(file, data, { mode: 0o700 });
const read = file => fs.readFileSync(file, 'utf8');

function setup(t) {
  const base = fs.realpathSync.native(os.tmpdir());
  const parent = fs.mkdtempSync(path.join(base, 'lwc-installer-'));
  t.after(() => {
    assert.equal(path.dirname(parent), base);
    assert.match(path.basename(parent), /^lwc-installer-[a-z0-9]+$/i);
    assert.equal(fs.realpathSync.native(parent), parent);
    fs.rmSync(parent, { recursive: true, force: true, maxRetries: 2 });
  });
  const root = path.join(parent, 'new world');
  const steam = path.join(parent, process.platform === 'win32' ? 'steamcmd.exe' : 'steamcmd.sh');
  const dir = path.join(root, 'game');
  const world = path.join(root, 'data', 'world.fwl');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.dirname(world));
  write(world, 'keep');
  write(steam, 'test fixture only');
  const events = [];
  const runs = [];
  const lookups = [];
  const response = {
    info: '"896660" { "depots" { "branches" { "public" { "buildid" "100" } ' +
      '"test" { "buildid" "200" } "private" { "buildid" "201" "pwdrequired" "1" } } } }',
    app: profile.appId,
    code: 0,
    signal: null,
    error: '',
    binary: 'initial',
    success: true,
  };
  t.mock.method(childProcess, 'execFile', (file, args, execOptions, callback) => {
    lookups.push({ file, args, options: execOptions });
    queueMicrotask(() => callback(response.lookupError || null, response.info, 'sensitive fixture diagnostic'));
    return { stdin: { end() {} } };
  });
  t.mock.method(childProcess, 'spawn', (file, args, spawnOptions) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    const destination = args[args.indexOf('+force_install_dir') + 1];
    runs.push({ file, args, options: spawnOptions, destination });
    if (response.binary) {
      const binary = path.join(destination, options.profile.executable[process.platform]);
      fs.mkdirSync(path.dirname(binary), { recursive: true });
      write(binary, response.binary);
    }
    for (const [key, value] of Object.entries(response.media || {})) {
      const file = path.join(destination, key);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      write(file, value);
    }
    queueMicrotask(() => {
      child.stderr.write('sensitive test log ' + destination + ' ' + response.error);
      child.stdout.write('x'.repeat(4096) + '\nUpdate state (0x61) downloading, progress: 39.75');
      if (response.success) {
        child.stdout.write('\nSuccess! App ' + "'" + response.app + "' ful");
        child.stdout.write('ly installed.\n');
      }
      child.stdout.end();
      child.stderr.end();
      child.emit('close', response.code, response.signal);
    });
    return child;
  });
  const options = { root, profile, steam, progress: message => events.push(message) };
  const clean = () => {
    assert.equal(read(world), 'keep');
    assert.ok(!fs.readdirSync(parent).some(item => item.startsWith('.lwc-install-')));
  };
  return { options, root, steam, dir, events, runs, lookups, response, clean, world };
}

const manifestPath = 'steamapps/appmanifest_896660.acf';
const receiptName = 'Serves-U-Right-Steam.receipt';
function branchMedia(name = 'test', buildId = '200') {
  return { [manifestPath]: '"AppState" { "appid" "896660" "StateFlags" "4" "buildid" "' +
    buildId + '" "UserConfig" { "BetaKey" "' + name + '" } }' };
}

test('public catalogue branch reads are limited to bundled IDs and cannot unlock game installation', async t => {
  const { options, steam, runs, lookups, response, clean } = setup(t);
  const { local } = await require('../engine/library').collect();
  const allowed = local.filter(p => p.steamLookup);
  assert.equal(allowed.length, 84);
  assert.equal(new Set(allowed.map(p=>p.appId)).size, 72);
  const item = {steam, code:'RUST', appId:258550};
  await assert.rejects(catalogBranches(item), /verified SteamCMD/);
  item.verifySteam = async file => file === steam;
  for(const bad of [{appId:896660}, {appId:'258550'}, {code:'custom'}, {code:'RUST +quit'}, {code:'MCBE',appId:null}]) {
    await assert.rejects(catalogBranches({...item, ...bad}), /matching catalogue/);
  }
  assert.equal(lookups.length,0);
  for(const {code,appId} of allowed) {
    response.info = '"' + appId + '" { "depots" { "branches" { "public" { "buildid" "900" } "hidden" { "buildid" "901" "pwdrequired" "1" } } } }';
    assert.deepEqual(await catalogBranches({...item, code, appId}),[{name:'public',buildId:'900'}]);
    assert.deepEqual(lookups.at(-1).args.slice(-3), ['+app_info_print',String(appId),'+quit']);
  }
  await assert.rejects(install({...options,profile:item}),/supported/);
  assert.equal(runs.length,0);
  clean();
});

test('branch lookup requires a verified dedicated tool and only passes a trusted app ID', async t => {
  const { options, steam, runs, lookups, clean } = setup(t);
  await assert.rejects(listBranches(options), /verified SteamCMD/);
  options.verifySteam = async file => file === steam;
  await assert.rejects(listBranches({ ...options, steam: process.execPath }), /dedicated/);
  await assert.rejects(listBranches({ ...options, profile: { appId: '896660 +quit' } }), /supported/);
  await assert.rejects(install({ ...options, branch: 'test -beta foo' }), /Steam branch/);
  assert.equal(lookups.length, 0);
  assert.deepEqual(await listBranches(options), [{ name: 'public', buildId: '100' }, { name: 'test', buildId: '200' }]);
  assert.equal(lookups.length, 1);
  const first = lookups[0];
  assert.equal(first.file, steam);
  assert.equal(first.options.shell, false);
  assert.equal(first.options.env.APP_KEYS, undefined);
  assert.equal(first.options.cwd, path.dirname(steam));
  assert.deepEqual(first.args.slice(first.args.indexOf('+login')), [
    '+login', 'anonymous', '+app_info_update', '1', '+app_info_print', '896660', '+quit',
  ]);
  assert.equal(runs.length, 0);
  clean();
});

test('missing or protected branches, failed discovery and changed signatures cannot start a download', async t => {
  const { options, runs, response, clean } = setup(t);
  options.verifySteam = async () => true;
  for (const branch of ['missing', 'private']) {
    await assert.rejects(install({ ...options, branch }), /missing or requires private access/);
  }
  options.branch = 'test';
  response.lookupError = new Error('sensitive test log');
  await assert.rejects(install(options), { message: 'Steam branch lookup failed. Check anonymous access and try again.' });
  delete response.lookupError;
  let signatures = 0;
  options.verifySteam = async () => ++signatures === 1;
  await assert.rejects(install(options), /verified SteamCMD/);
  assert.equal(signatures, 2);
  assert.equal(runs.length, 0);
  clean();
});

test('named downloads never promote missing, fallback or incorrectly versioned builds', async t => {
  const { options, dir, response, events, clean } = setup(t);
  options.branch = 'test';
  options.verifySteam = async () => true;
  for (const media of [{}, branchMedia('public'), branchMedia('test', '199'), branchMedia('test', '201')]) {
    response.media = media;
    await assert.rejects(install(options), /manifest|metadata/);
    assert.deepEqual(fs.readdirSync(dir), []);
    clean();
  }
  response.media = branchMedia();
  response.error = 'invalid beta';
  await assert.rejects(install(options), /SteamCMD/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.ok(events.every(message => !message.includes('sensitive')));
  clean();
});

test('named installs keep branch and monotonic build receipts during update and distribution', async t => {
  const { options, root, dir, runs, response, clean } = setup(t);
  options.branch = 'test';
  options.verifySteam = async () => true;
  response.media = branchMedia();
  await install(options);
  const args = runs[0].args;
  assert.deepEqual(args.slice(args.indexOf('+app_update')), ['+app_update', '896660 -beta test', 'validate', '+quit']);
  const receipt = path.join(dir, receiptName);
  assert.deepEqual(JSON.parse(read(receipt)), { appId: 896660, branch: 'test', buildId: '200' });
  assert.equal(fs.existsSync(path.join(dir, manifestPath)), false);
  await assert.rejects(install({ ...options, branch: 'public' }), /mismatch/);
  const second = path.join(path.dirname(root), 'second');
  fs.mkdirSync(path.join(second, 'game'), { recursive: true });
  const copy = { sourceRoot: root, targetRoot: second, profile, branch: 'test' };
  assert.throws(() => checkDistribution({ ...copy, branch: 'public' }), /mismatch/);
  assert.equal(checkDistribution(copy), true);
  await distribute(root, second);
  assert.equal(read(path.join(second, 'game', receiptName)), read(receipt));
  const old = response.info;
  response.info = old.replace('"200"', '"205"');
  response.media = branchMedia('test', '205');
  response.binary = 'updated';
  await install(options);
  assert.equal(JSON.parse(read(receipt)).buildId, '205');
  assert.throws(() => checkDistribution({ ...copy, sourceRoot: second, targetRoot: root }), /downgrade/);
  response.info = old;
  await assert.rejects(install(options), /downgrade/);
  assert.equal(runs.length, 2);
  assert.equal(read(path.join(dir, exe)), 'updated');
  clean();
});

test('renamed previews honor branch locks and downgrade protection from older receipts', async t => {
  const {options,dir,response,clean}=setup(t);
  const prior=path.join(dir,'Serverwright-Steam.receipt');
  write(path.join(dir,exe),'old game fixture');
  write(prior,JSON.stringify({appId:896660,branch:'',buildId:'410'}));
  await markStock(options.root);
  response.media=branchMedia('public','408');
  await assert.rejects(install(options),/downgrade/);
  assert.equal(JSON.parse(read(prior)).buildId,'410');
  response.media=branchMedia('public','411');
  await install(options);
  assert.equal(JSON.parse(read(path.join(dir,receiptName))).buildId,'411');
  response.media=branchMedia('public','410');
  await assert.rejects(install(options),/downgrade/);
  clean();
});

test('legacy stable is immutable and needs no lookup, then tracks the first available build receipt', async t => {
  const { options, dir, response, runs, lookups, clean } = setup(t);
  await install(options);
  await assert.rejects(install({ ...options, branch: 'test', verifySteam: () => true }), /separate instance/);
  response.media = branchMedia('public', '201');
  await install({ ...options, branch: 'public' });
  assert.equal(JSON.parse(read(path.join(dir, receiptName))).branch, '');
  response.media = branchMedia('public', '199');
  response.binary = 'old';
  await assert.rejects(install(options), /downgrade/);
  assert.equal(runs.length, 3);
  assert.equal(lookups.length, 0);
  assert.equal(read(path.join(dir, exe)), 'initial');
  clean();
});

test('a fresh Windows Steam Source install adopts its private stage without copying', {
  skip: process.platform !== 'win32',
}, async t => {
  const { options, root, response, dir, runs, events, clean } = setup(t);
  options.profile = profiles.find(p => p.id === 'nmrih');
  response.app = options.profile.appId;
  // Inert x86 headers, without code, loaded only by the static Source validator.
  function image(dll) {
    const b = Buffer.alloc(512);
    b.write('MZ');
    b.writeUInt32LE(64, 60);
    b.write('PE', 64);
    b.writeUInt16LE(0x14c, 68);
    b.writeUInt16LE(dll ? 0x2000 : 0, 86);
    b.writeUInt16LE(0x10b, 88);
    return b;
  }
  response.binary = image(false);
  response.media = {
    'bin/engine.dll': image(true), 'bin/dedicated.dll': image(true), 'nmrih/bin/server.dll': image(true),
    'nmrih/gameinfo.txt': 'fixture', 'nmrih/maps/nmo_broadway.bsp': 'VBSP' + '0'.repeat(1048576),
    'steamapps/appmanifest_317670.acf': '"AppState" { "appid" "317670" "StateFlags" "4" "buildid" "123" }',
  };
  t.mock.method(fs.promises, 'copyFile', async () => assert.fail('Unexpected payload copy'));
  const result = await install(options);
  assert.equal(result.files, 8);
  assert.ok(events.includes('Verifying staged files · 8 files · 1.0 MiB read'));
  assert.ok(events.includes('Rechecking moved files · 8 files · 1.0 MiB read'));
  assert.ok(events.every(message => !/chinatown|broadway|nmrih|sensitive|[\\/]/i.test(message)));
  assert.equal(ready(root), true);
  assert.equal(JSON.parse(read(path.join(dir, receiptName))).buildId, '123');
  assert.equal(JSON.parse(read(path.join(dir, '.lwc-stock.json'))).state, 'installed');
  assert.equal(read(path.join(dir, 'nmrih/gameinfo.txt')), 'fixture');
  await assert.rejects(install(options), /fresh instance/);
  assert.equal(runs.length, 1);
  clean();
});

test('anonymous install and update validate fresh staged files and preserve saved data', async t => {
  const { options, root, steam, dir, events, runs, response, clean } = setup(t);
  assert.equal(ready(root), false);
  assert.deepEqual(await install(options), { files: 1, size: 7 });
  assert.ok(ready(root));
  assert.equal(read(path.join(dir, exe)), 'initial');
  const first = runs[0];
  assert.equal(first.file, steam);
  assert.equal(first.options.shell, false);
  assert.equal(first.options.env.APP_KEYS, undefined);
  assert.notEqual(first.destination, dir);
  assert.equal(path.dirname(path.dirname(first.destination)), path.dirname(root));
  assert.deepEqual(first.args.slice(first.args.indexOf('+force_install_dir')), [
    '+force_install_dir', first.destination, '+login', 'anonymous', '+app_update',
    String(profile.appId), 'validate', '+quit',
  ]);
  assert.ok(events.includes('SteamCMD progress 39%'));
  assert.ok(events.every(msg => !msg.includes('sensitive') && !msg.includes(path.sep)));
  write(path.join(dir, 'owner.ini'), 'unchanged');
  response.binary = 'updated';
  await install(options);
  assert.notEqual(runs[1].destination, first.destination);
  assert.equal(read(path.join(dir, exe)), 'updated');
  assert.equal(read(path.join(dir, 'owner.ini')), 'unchanged');
  clean();
});

test('nonzero exit, wrong app, missing files or completion, errors and termination fail closed', async t => {
  const { options, root, dir, response, clean } = setup(t);
  const normal = { ...response };
  for (const partial of [
    { code: 1 }, { app: 123 }, { success: false }, { error: 'ERROR! Download failed' },
    { binary: '' }, { signal: 'SIGTERM' },
  ]) {
    Object.assign(response, normal, partial);
    await assert.rejects(install(options), /SteamCMD/);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(ready(root), false);
    clean();
  }
});

test('blocked, unapproved, missing and unmarked targets never spawn SteamCMD', async t => {
  const { options, root, dir, runs, clean } = setup(t);
  for (const change of [
    { steam: 'steamcmd.exe' }, { steam: process.execPath }, { profile: { appId: '896660 +quit' } },
  ]) await assert.rejects(install({ ...options, ...change }));
  const lock = path.join(root, '.lwc-process.lock');
  write(lock, 'owner');
  await assert.rejects(install(options), /stopped/);
  fs.unlinkSync(lock);
  write(path.join(dir, 'unmanaged.cfg'), 'local settings');
  await assert.rejects(install(options), /unmarked/);
  assert.equal(runs.length, 0);
  assert.equal(read(path.join(dir, 'unmanaged.cfg')), 'local settings');
  clean();
});

test('failed update and modified target leave the installed game untouched', async t => {
  const { options, dir, response, clean } = setup(t);
  await install(options);
  response.binary = 'new';
  response.success = false;
  await assert.rejects(install(options), /SteamCMD/);
  assert.equal(read(path.join(dir, exe)), 'initial');
  response.success = true;
  write(path.join(dir, exe), 'local edit');
  await assert.rejects(install(options), /differ/);
  assert.equal(read(path.join(dir, exe)), 'local edit');
  clean();
});

test('Unturned verifies its depot and separates private Servers from updates, distribution and generic data', async t => {
  const { options, root, dir, response, clean } = setup(t);
  options.profile = profiles.find(game => game.id === 'unturned');
  response.app = options.profile.appId;
  const unity = process.platform === 'win32' ? 'Unturned_Data' : 'Unturned_Headless_Data';
  response.media = {
    [unity + '/Managed/Assembly-CSharp.dll']: 'dll',
    [unity + '/Plugins/x86_64/native.dll']: 'native',
    'Bundles/core.masterbundle': 'bundle',
    'Bundles/private/settings.json': 'private',
    'Servers/Island/Server/Commands.dat': 'private',
    'Servers/Island/Players/player.dat': 'private',
  };
  await assert.rejects(install(options), /PEI/);
  assert.deepEqual(fs.readdirSync(dir), []);
  response.media['Maps/PEI/Config.json'] = '{}';
  await install(options);
  assert.equal(fs.existsSync(path.join(dir, 'Servers')), false);
  assert.equal(fs.existsSync(path.join(dir, 'Bundles/private/settings.json')), false);
  assert.equal(read(path.join(dir, 'Maps/PEI/Config.json')), '{}');
  assert.equal(read(path.join(dir, unity, 'Plugins/x86_64/native.dll')), 'native');
  const save = path.join(dir, 'Servers', 'Island', 'Players', 'player.dat');
  fs.mkdirSync(path.dirname(save), { recursive: true });
  write(save, 'version one');
  const snap = await backup(root, 'unturned');
  assert.equal(snap.files, 1);
  assert.equal(read(path.join(root, 'backups', snap.name, 'data', 'Island/Players/player.dat')), 'version one');
  await assert.rejects(restore(root, snap.name, 'valheim'), /layout/);
  write(save, 'version two');
  response.binary = 'updated';
  await install(options);
  assert.equal(read(save), 'version two');
  const second = path.join(path.dirname(root), 'second');
  fs.mkdirSync(path.join(second, 'game'), { recursive: true });
  await distribute(root, second);
  assert.equal(fs.existsSync(path.join(second, 'game', 'Servers')), false);
  const restored = await restore(root, snap.name, 'unturned');
  assert.equal(read(save), 'version one');
  assert.equal(read(path.join(dir, options.profile.executable[process.platform])), 'updated');
  await restore(root, restored.safety.name, 'unturned');
  assert.equal(read(save), 'version two');
  clean();
});

test('incomplete dedicated depots give specific recovery guidance and leave saves alone',
  {skip:process.platform!=='win32'}, async t => {
    const { options, dir, response, clean, world, runs } = setup(t);
    for (const [id, reason] of [['nucleardawn',/ndsrv\.exe.*downtown\.bsp.*Import server folder/],
      ['ror2',/1180761.*retail client/]]) {
      options.profile = profiles.find(game => game.id === id);
      response.app = options.profile.appId;
      response.binary = '';
      response.media = id === 'nucleardawn' ? { 'steamclient.dll':'runtime only' } : {};
      await assert.rejects(install(options), reason);
      assert.deepEqual(fs.readdirSync(dir), []);
      assert.equal(read(world), 'keep');
      clean();
    }
    assert.equal(runs.length,2);
  });

test('Project Zomboid requires a JVM, game JAR and distributable scripts before promotion', async t => {
  const { options, root, dir, response, clean } = setup(t);
  options.profile = profiles.find(game => game.id === 'zomboid');
  response.app = options.profile.appId;
  const jar = 'java/projectzomboid.jar';
  const script = 'media/scripts/generated/items/weapon.txt';
  const jvm = options.profile.executable[process.platform];
  for (const [binary, media] of [
    ['', { [jar]: 'jar', [script]: 'script' }],
    ['jvm', { [script]: 'script' }],
    ['jvm', { [jar]: 'jar' }],
    ['jvm', { [jar]: 'jar', [script]: '', 'media/scripts/mods/local.txt': 'private' }],
  ]) {
    Object.assign(response, { binary, media });
    await assert.rejects(install(options), /SteamCMD did not supply/);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(ready(root), false);
    clean();
  }
  response.media = {
    [jar]: 'jar', [script]: 'definition', 'media/lua/server/Items/Test.lua': 'fixture',
    'media/maps/Town, KY/world_1_2.lotpack': 'tiles', 'media/config/local.xml': 'private',
  };
  assert.equal((await install(options)).files, 5);
  assert.equal(read(path.join(dir, jvm)), 'jvm');
  assert.equal(read(path.join(dir, jar)), 'jar');
  assert.equal(read(path.join(dir, script)), 'definition');
  assert.equal(fs.existsSync(path.join(dir, 'media/config/local.xml')), false);
  response.binary = 'staged update';
  delete response.media[script];
  await assert.rejects(install(options), /media scripts/);
  assert.equal(read(path.join(dir, jvm)), 'jvm');
  assert.equal(read(path.join(dir, script)), 'definition');
  clean();
});

test('a verified update repairs an older managed Zomboid installation missing its media scripts', async t => {
  const { options, root, dir, response, clean } = setup(t);
  options.profile = profiles.find(game => game.id === 'zomboid');
  response.app = options.profile.appId;
  const script = 'media/scripts/items.txt';
  response.media = { 'java/projectzomboid.jar': 'current', [script]: 'vendor' };
  const jvm = path.join(dir, options.profile.executable[process.platform]);
  fs.mkdirSync(path.dirname(jvm), { recursive: true });
  fs.mkdirSync(path.join(dir, 'java'));
  write(jvm, 'old');
  write(path.join(dir, 'java', 'projectzomboid.jar'), 'old');
  await markStock(root);
  write(path.join(dir, 'owner.ini'), 'keep');
  await install(options);
  assert.equal(read(path.join(dir, script)), 'vendor');
  assert.equal(read(path.join(dir, 'owner.ini')), 'keep');
  clean();
});
