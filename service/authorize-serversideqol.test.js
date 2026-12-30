'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { hash } = require('node:crypto');
const { createRequire } = require('node:module');
const { compileFunction } = require('node:vm');
const { join } = path;
const sha = bytes => hash('sha256', bytes, 'hex');
const pkg = 'ArgusMagnus-ServersideQoL';
const plugin = 'ServersideQoL.dll', patcher = 'ServersideQoL.Patchers.dll';
const dll = Buffer.alloc(343040, 71), preloader = Buffer.alloc(20480, 83);
const apply = ['--slot', '3', '--approve-serversideqol'];
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
// Load isolated module copies with fixture roots, synthetic byte pins and an
// inert stopped-state probe. Production has no test switches or path options.
function moduleCopy(file, transform, mocks = {}) {
  const filename = require.resolve(file), local = createRequire(filename);
  const source = transform(fs.readFileSync(filename, 'utf8'));
  const instance = { exports: {} };
  compileFunction(source, ['require', 'module', '__dirname'], { filename })(
    key => mocks[key] || local(key), instance, path.dirname(filename));
  return instance.exports;
}
function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir());
  const dir = fs.mkdtempSync(join(tmp, 'pair-fixture-'));
  const identity = fs.lstatSync(dir, { bigint: true });
  t.after(() => {
    assert.equal(path.dirname(dir), tmp);
    assert.equal(fs.realpathSync.native(dir), dir);
    assert.equal(fs.lstatSync(dir, { bigint: true }).ino, identity.ino);
    fs.rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const origin = join(dir, 'slot2', 'BepInEx'), fleet = join(dir, 'fleet');
  const server = { id: ['bbbbbbbb','aaaa','ffff','aaaa','bbbbbbbbbbbb'].join('-'), slot: 3, port: 5099,
    game: 'valheim-crossplay', autoStart: false, revision: 1, name: 'PrivateCanary' };
  const save = () => write(join(fleet, 'fleet.json'), JSON.stringify({ version: 1, servers: [server] }));
  save();
  const root = join(fleet, 'instances', server.id), game = join(root, 'game'), bep = join(game, 'BepInEx');
  const srcPlugin = join(origin, 'plugins', 'gale', pkg, plugin);
  const srcPatch = join(origin, 'patchers', 'gale', pkg, patcher);
  write(srcPlugin, dll);
  write(srcPatch, preloader);
  write(join(path.dirname(srcPlugin), 'metadata.json'), 'PrivateCanary');
  write(join(origin, 'config', 'local.cfg'), 'PrivateCanary');
  const entries = [{ path: 'valheim_server.exe', sha256: sha('fixture') }];
  write(join(game, 'valheim_server.exe'), 'fixture');
  write(join(game, '.lwc-stock.json'), JSON.stringify({ version: 1, entries,
    checksum: hash('sha256', JSON.stringify(entries), 'base64url') }));
  const libraries = ['0Harmony.dll', 'BepInEx.dll', 'BepInEx.Preloader.dll',
    'Mono.Cecil.dll', 'MonoMod.RuntimeDetour.dll', 'MonoMod.Utils.dll'].map(name => {
    write(join(bep, 'core', name), name);
    return [name, sha(name)];
  });
  const receipt = join(root, '.lwc-loader.json'), addons = join(root, '.lwc-addons.json');
  write(receipt, JSON.stringify({ schema: 2, libraries, bootstrap: sha('inert loader') }));
  write(join(game, 'winhttp.dll'), 'inert loader');
  write(join(game, 'doorstop_config.ini'), ['[General]', 'enabled=true',
    'target_assembly=BepInEx\\core\\BepInEx.Preloader.dll', 'redirect_output_log=false',
    'boot_config_override=', 'ignore_disable_switch=false', '[UnityMono]', 'dll_search_path_override=',
    'debug_enabled=false', 'debug_suspend=false', ''].join('\r\n'));
  write(join(bep, 'config', 'BepInEx.cfg'),
    '[Preloader.Entrypoint]\nAssembly=UnityEngine.CoreModule.dll\nType=GameObject\nMethod=.cctor');
  const loader = moduleCopy('../engine/loader', s => s
    .replace(/pluginSha256: '[0-9a-f]{64}'/, "pluginSha256: '" + sha(dll) + "'")
    .replace(/patcherSha256: '[0-9a-f]{64}'/, "patcherSha256: '" + sha(preloader) + "'"));
  const probe = { calls: 0 };
  const tool = moduleCopy('./authorize-serversideqol.cjs', s => {
    s = s.replace(/^const origin = .+;/m, 'const origin = ' + JSON.stringify(origin) + ';')
      .replace(/^const fleet = .+;/m, 'const fleet = ' + JSON.stringify(fleet) + ';')
      .replace("process.platform === 'win32'", 'true');
    assert(s.includes(JSON.stringify(origin)) && s.includes(JSON.stringify(fleet)));
    return s;
  }, { '../engine/loader': loader, 'node:child_process': { execFileSync(file, args) {
    assert.match(args.at(-1), /-Slot 2 -HandoffPort 5099;/);
    if (++probe.calls === probe.fail) throw Error('fixture became busy');
    return 'READY\n';
  } } });
  return { run: tool.run, loader, root, receipt, addons, bep, server, save, probe, srcPlugin, srcPatch,
    companion: join(bep, 'plugins', pkg, plugin), patch: join(bep, 'patchers', 'gale', pkg, patcher) };
}

test('review is read-only and consent installs only the DLL pair and redacted receipts', async t => {
  const f = fixture(t);
  const old = fs.readFileSync(f.receipt);
  assert.match(await f.run(apply.slice(0, 2)), /Ready/);
  assert.deepEqual(fs.readFileSync(f.receipt), old);
  assert(!fs.existsSync(f.companion) && !fs.existsSync(f.patch) && !fs.existsSync(f.addons));
  assert.match(await f.run(apply), /approved/);
  assert.deepEqual(fs.readFileSync(f.companion), dll);
  assert.deepEqual(fs.readFileSync(f.patch), preloader);
  assert.deepEqual(fs.readdirSync(path.dirname(f.companion)), [plugin]);
  assert.deepEqual(fs.readdirSync(join(f.bep, 'config')), ['BepInEx.cfg']);
  const info = JSON.parse(fs.readFileSync(f.receipt));
  assert.deepEqual(info.serversideQoL, { schema: 1, approved: true, pluginSha256: sha(dll), patcherSha256: sha(preloader) });
  assert.doesNotMatch(fs.readFileSync(f.receipt) + fs.readFileSync(f.addons), /PrivateCanary|path|slot2/);
  assert(await f.loader.verifyStart(f.root));
  assert.match(await f.run(apply), /already approved/);
  write(f.patch, 'changed');
  await assert.rejects(() => f.run(apply));
  assert.equal(fs.readFileSync(f.patch, 'utf8'), 'changed');
});
test('a tracked companion can receive the patcher without rewriting the DLL or addon metadata', async t => {
  const f = fixture(t);
  write(f.companion, dll);
  const current = JSON.stringify({ schema: 1, items: [{ id: pkg, version: '2.6.2',
    hash: sha(JSON.stringify([[plugin, sha(dll)]])) }] });
  write(f.addons, current);
  const before = fs.statSync(f.companion, { bigint: true });
  await f.run(apply);
  assert.equal(fs.statSync(f.companion, { bigint: true }).ino, before.ino);
  assert.equal(fs.readFileSync(f.addons, 'utf8'), current);
  assert(await f.loader.verifyStart(f.root));
});
test('tampered, ambiguous and linked sources cannot be adopted', async t => {
  const f = fixture(t);
  for (const [file, bytes] of [[f.srcPatch, preloader], [f.srcPlugin, dll]]) {
    write(file, Buffer.alloc(bytes.length));
    await assert.rejects(() => f.run(apply));
    write(file, bytes);
  }
  const extra = join(path.dirname(f.srcPlugin), 'unrelated.dll');
  write(extra, 'blocked');
  await assert.rejects(() => f.run(apply));
  fs.unlinkSync(extra);
  fs.linkSync(f.srcPatch, join(path.dirname(f.bep), 'linked'));
  await assert.rejects(() => f.run(apply));
  assert(!fs.existsSync(f.patch) && !fs.existsSync(f.companion));
});
test('wrong game, timers, locks, custom content, unsupported options and busy hosts fail closed', async t => {
  const f = fixture(t);
  for (const args of [[], ['--slot', '2'], [...apply, '--source'], ['--slot', '3', '--yes']])
    await assert.rejects(() => f.run(args));
  for (const [key, value] of [['game', 'practice'], ['schedule', 'timer'], ['autoStart', true], ['archived', true]]) {
    const before = f.server[key];
    f.server[key] = value; f.save();
    await assert.rejects(() => f.run(apply));
    f.server[key] = before; f.save();
  }
  for (const marker of ['.lwc-switch', '.lwc-process.lock']) {
    write(join(f.root, marker), 'held');
    await assert.rejects(() => f.run(apply));
    fs.unlinkSync(join(f.root, marker));
  }
  f.probe.fail = 1;
  await assert.rejects(() => f.run(apply));
  write(f.companion, 'operator copy');
  await assert.rejects(() => f.run(apply));
  assert.equal(fs.readFileSync(f.companion, 'utf8'), 'operator copy');
  assert(!fs.existsSync(f.patch));
});
test('a changed guard or failed final loader review reverses both receipts and all additions', async t => {
  const f = fixture(t);
  const old = fs.readFileSync(f.receipt);
  const previous = '{ "schema": 1, "items": [] }';
  write(f.addons, previous);
  f.probe.fail = 2;
  for (const fault of ['guard', 'review']) {
    if (fault === 'review') {
      const verify = f.loader.reviewServersideQoL;
      let calls = 0;
      f.loader.reviewServersideQoL = async (...args) => {
        if (++calls === 2) throw Error('fixture failed final review');
        return verify(...args);
      };
    }
    await assert.rejects(() => f.run(apply), /fixture/);
    assert.deepEqual(fs.readFileSync(f.receipt), old);
    assert.equal(fs.readFileSync(f.addons, 'utf8'), previous);
    assert(!fs.existsSync(f.patch) && !fs.existsSync(f.companion) && !fs.existsSync(join(f.root, '.lwc-switch')));
    assert(await f.loader.verifyStart(f.root));
  }
});
test('ordinary verifyStart failure after unlocking restores receipts and removes only new DLLs', async t => {
  const f = fixture(t);
  const original = fs.readFileSync(f.receipt), verify = f.loader.verifyStart;
  let calls = 0;
  f.loader.verifyStart = async root => {
    assert(await verify(root));
    if (++calls === 2) throw Error('fixture post-release failure');
    return true;
  };
  await assert.rejects(() => f.run(apply), /post-release/);
  assert.equal(calls, 2);
  assert.deepEqual(fs.readFileSync(f.receipt), original);
  assert.deepEqual(fs.readdirSync(f.root).sort(), ['.lwc-loader.json', 'game']);
  assert.deepEqual(fs.readdirSync(f.bep).sort(), ['config', 'core']);
  assert(await verify(f.root));
});
