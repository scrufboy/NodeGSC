'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const loader = require('../engine/loader');
const { markStock, distribute } = require('../engine/storage');
const mods = require('../engine/mods');

// Inert byte arrays. No executable sections, game files or plugin execution.
function fixtureBytes(native = false) {
  const bytes = Buffer.alloc(1024);
  const pe = 64;
  bytes.write('MZ');
  bytes.writeUInt32LE(pe, 0x3c);
  bytes.writeUInt32LE(0x4550, pe);
  bytes.writeUInt16LE(native ? 0x8664 : 0x14c, pe + 4);
  bytes.writeUInt16LE(0x2000, pe + 22);
  bytes.writeUInt16LE(native ? 0x20b : 0x10b, pe + 24);
  if (native) bytes.write('target_assembly', 300 + pe);
  else {
    const cli = pe + 24 + 96 + 14 * 8;
    bytes.writeUInt32LE(1024, cli);
    bytes.writeUInt32LE(72, cli + 4);
    bytes.write('BSJB BepInEx', 360);
    bytes.write('5.4.23.6', 600, 'utf16le');
  }
  return bytes;
}
function write(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

async function fixture(t, nested = false) {
  const base = fs.realpathSync.native(os.tmpdir());
  const temp = fs.mkdtempSync(path.join(base, 'loader-fixture-'));
  t.after(() => {
    assert.equal(path.dirname(temp), base);
    assert.equal(fs.realpathSync.native(temp), temp);
    assert.match(path.basename(temp), /^loader-fixture-[a-z0-9]+$/i);
    fs.rmSync(temp, { recursive: true, maxRetries: 3 });
  });
  const root = path.join(temp, 'instance');
  const game = path.join(root, 'game');
  const profile = path.join(temp, 'selected');
  const pack = nested ? path.join(profile, 'BepInExPack_Valheim') : profile;
  const source = path.join(pack, 'BepInEx', 'core');
  const native = path.join(pack, 'winhttp.dll');
  const target = path.join(game, 'winhttp.dll');
  for (const name of ['0Harmony.dll', 'BepInEx.dll', 'BepInEx.Preloader.dll',
    'Mono.Cecil.dll', 'MonoMod.RuntimeDetour.dll', 'MonoMod.Utils.dll']) {
    write(path.join(source, name), fixtureBytes());
  }
  write(native, fixtureBytes(true));
  write(path.join(pack, 'BepInEx/config/BepInEx.cfg'), 'untrusted profile config');
  write(path.join(pack, 'doorstop_config.ini'), 'target_assembly=untrusted.dll');
  write(path.join(pack, 'BepInEx/patchers/other.dll'), 'never import');
  write(path.join(pack, 'BepInEx/plugins/test.dll'), 'never import');
  write(path.join(game, 'valheim_server.exe'), 'test-only-valheim');
  await markStock(root);
  const input = { root, profile };
  const initial = await loader.preview(input);
  assert.equal(initial.available, true, initial.reason);
  return { temp, game, source, pack, native, target, initial, input,
    consent: { ...input, revision: initial.revision, stopped: true, authorized: true } };
}

test('only approved DLLs and fixed loader settings are installed on a stopped instance', async t => {
  const { temp, input, game, initial, consent, native, target } = await fixture(t, true);
  assert.equal(JSON.stringify(initial).includes(temp), false);
  assert.ok(initial.bytes > 0);
  assert.equal(initial.files, 9);
  assert.deepEqual(await loader.apply(consent), { installed: true, files: initial.files, bytes: initial.bytes });
  assert.equal((await loader.preview(input)).installed, true);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(native));
  assert.notEqual(fs.statSync(target, { bigint: true }).ino, fs.statSync(native, { bigint: true }).ino);
  const ini = fs.readFileSync(path.join(game, 'doorstop_config.ini'), 'utf8');
  assert.match(ini, /target_assembly=BepInEx\\core\\BepInEx\.Preloader\.dll/);
  assert.doesNotMatch(ini, /untrusted/);
  assert.match(fs.readFileSync(path.join(game, 'BepInEx/config/BepInEx.cfg'), 'utf8'), /Type = GameObject/);
  for (const folder of ['plugins', 'patchers']) assert.equal(fs.existsSync(path.join(game, 'BepInEx', folder)), false);
  await assert.rejects(loader.apply(consent));
  const other = path.join(temp, 'other');
  fs.mkdirSync(path.join(other, 'game'), { recursive: true });
  await distribute(input.root, other);
  for (const name of ['winhttp.dll', 'doorstop_config.ini', 'BepInEx']) {
    assert.equal(fs.existsSync(path.join(other, 'game', name)), false);
  }
  await distribute(other, input.root);
  assert.equal(await loader.verifyStart(input.root), true);
});

test('start preflight accepts stock and normal BepInEx defaults but rejects a changed loader, entrypoint or plugins', async t => {
  const { input, consent, game } = await fixture(t);
  assert.equal(await loader.verifyStart(input.root), true);
  await loader.apply(consent);
  const cfg = path.join(game, 'BepInEx/config/BepInEx.cfg');
  fs.appendFileSync(cfg, '\n# Defaults recorded by the loader\n[Logging.Disk]\nEnabled = true\n');
  assert.equal(await loader.verifyStart(input.root), true);
  for (const key of ['winhttp.dll', 'BepInEx/core/Mono.Cecil.dll', 'doorstop_config.ini',
    'BepInEx/config/BepInEx.cfg', 'BepInEx/core/extra.dll', 'BepInEx/patchers/other.dll',
    'BepInEx/plugins/unknown.dll', 'version.dll']) {
    const file = path.join(game, key);
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
    write(file, file === cfg ? before.toString().replace('.cctor', 'other') : 'unmanaged');
    await assert.rejects(loader.verifyStart(input.root), undefined, key);
    if (before) write(file, before);
    else fs.unlinkSync(file);
  }
  assert.equal(await loader.verifyStart(input.root), true);
  fs.unlinkSync(path.join(input.root, '.lwc-loader.json'));
  await assert.rejects(loader.verifyStart(input.root), /unmanaged/);
});

test('the installation grant cannot be applied to another game', async t => {
  const { input, consent, temp } = await fixture(t);
  const root = path.join(temp, 'other-game');
  write(path.join(root, 'game', 'Unturned.exe'), 'test-only-other');
  await markStock(root);
  assert.equal((await loader.preview({ ...input, root })).available, false);
  await assert.rejects(loader.apply({ ...consent, root }), /Valheim/);
  assert.equal(fs.existsSync(path.join(root, 'game', 'winhttp.dll')), false);
});

test('opt-in, process and storage locks, changed bytes and server integrity are required', async t => {
  const { consent, input, native, target, game } = await fixture(t);
  for (const patch of [{ stopped: false }, { authorized: false }, { revision: null }]) {
    await assert.rejects(loader.apply({ ...consent, ...patch }));
  }
  for (const key of ['.lwc-process.lock', '.lwc-switch']) {
    const lock = path.join(input.root, key);
    write(lock, 'held');
    assert.equal((await loader.preview(input)).available, false);
    await assert.rejects(loader.apply(consent));
    assert.equal(fs.readFileSync(lock, 'utf8'), 'held');
    fs.unlinkSync(lock);
  }
  fs.appendFileSync(native, 'changed');
  await assert.rejects(loader.apply(consent), /changed/);
  write(path.join(game, 'valheim_server.exe'), 'modified');
  assert.equal((await loader.preview(input)).available, false);
  assert.equal(fs.existsSync(target), false);
});

test('pre-existing configuration, foreign bootstraps and unmanaged plugins are preserved', async t => {
  for (const name of ['winhttp.dll', 'version.dll', 'doorstop_config.ini', 'BepInEx/core/BepInEx.dll',
    'BepInEx/patchers/untrusted.dll', 'BepInEx/config/BepInEx.cfg', 'BepInEx/plugins/old.dll']) {
    const { game, consent, input } = await fixture(t);
    const file = path.join(game, name);
    write(file, 'existing');
    assert.equal((await loader.preview(input)).available, false);
    await assert.rejects(loader.apply(consent));
    assert.equal(fs.readFileSync(file, 'utf8'), 'existing');
    assert.equal(fs.existsSync(path.join(input.root, '.lwc-loader.json')), false);
  }
});

test('wrong architectures, unexpected core libraries and linked source folders are rejected', async t => {
  const { source, native, input, temp, target } = await fixture(t);
  write(native, fixtureBytes());
  assert.equal((await loader.preview(input)).available, false);
  write(native, fixtureBytes(true));
  const extra = path.join(source, 'unknown.dll');
  write(extra, fixtureBytes());
  assert.equal((await loader.preview(input)).available, false);
  fs.unlinkSync(extra);
  const alias = path.join(temp, 'alias');
  fs.symlinkSync(input.profile, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await loader.preview({ ...input, profile: alias })).available, false);
  assert.equal(fs.existsSync(target), false);
});

test('Gale source hard links are read only and a late ownership failure rolls back new files', async t => {
  const { native, temp, input, consent, target, game } = await fixture(t);
  fs.linkSync(native, path.join(temp, 'cached-file'));
  assert.equal((await loader.preview(input)).available, true);
  t.mock.method(mods, 'verifyManagedPlugins', async () => false);
  await assert.rejects(loader.apply(consent), /unmanaged/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(path.join(game, 'BepInEx')), false);
  assert.equal(fs.existsSync(path.join(input.root, '.lwc-switch')), false);
  assert.deepEqual(fs.readFileSync(native), fixtureBytes(true));
});

const qosId = 'ArgusMagnus-ServersideQoL';
const proof = {
  schema: 1,
  pluginSha256: 'da1c62dd401fc333f1a7a32b55d97b3a984e514ec108ae38a9ac55e5e2087ec2',
  patcherSha256: '5bcd52c436ad4fa8af7f01d4fa8d896792ada0fb7e686a8985a02a2400124964',
};
const grant = { ...proof, approved: true };
async function qosFixture(t) {
  const f = await fixture(t);
  const { root, profile } = f.input;
  await loader.apply(f.consent);
  const selected = path.join(profile, 'BepInEx', 'plugins', qosId);
  const pluginBytes = Buffer.alloc(343040, 0x51);
  const patcherBytes = Buffer.alloc(20480, 0x52);
  write(path.join(selected, 'manifest.json'), JSON.stringify({
    name: 'ServersideQoL', version_number: '2.6.2', dependencies: [],
  }));
  write(path.join(selected, 'ServersideQoL.dll'), pluginBytes);
  const plan = await mods.preview(f.input);
  await mods.apply({ ...f.input, packages: [qosId], revision: plan.revision, stopped: true });
  const bep = path.join(f.game, 'BepInEx');
  const plugin = path.join(bep, 'plugins', qosId, 'ServersideQoL.dll');
  const patcher = path.join(bep, 'patchers', 'gale', qosId, 'ServersideQoL.Patchers.dll');
  write(patcher, patcherBytes);
  const receipt = path.join(root, '.lwc-loader.json');
  const original = fs.readFileSync(receipt);
  const approve = (value = grant) => write(receipt, JSON.stringify({ ...JSON.parse(original), serversideQoL: value }));
  // Only the two exact inert sentinels stand for reviewed bytes. Every other
  // hash, including the actual add-on and loader receipts, uses real SHA-256.
  const crypto = require('node:crypto'), hash = crypto.hash;
  const stub = t.mock.method(crypto, 'hash', (algorithm, bytes, encoding) => {
    if (algorithm === 'sha256' && encoding === 'hex' && Buffer.isBuffer(bytes)) {
      if (bytes.equals(pluginBytes)) return proof.pluginSha256;
      if (bytes.equals(patcherBytes)) return proof.patcherSha256;
    }
    return hash(algorithm, bytes, encoding);
  });
  return { ...f, root, bep, plugin, patcher, receipt, original, approve, stub };
}

test('ServersideQoL review is read-only and launch requires explicit per-instance paired approval', async t => {
  const { root, bep, input, receipt, original, approve } = await qosFixture(t);
  assert.deepEqual(await loader.inspectServersideQoL(bep), proof);
  assert.equal(await loader.verifyServersideQoL(bep, grant), true);
  assert.deepEqual(await loader.reviewServersideQoL(root), proof);
  assert.deepEqual(fs.readFileSync(receipt), original);
  await assert.rejects(loader.verifyStart(root, grant), /managed loader/);
  for (const invalid of [null, true, proof, { ...grant, approved: false }, { ...grant, approved: 1 },
    { ...grant, schema: 2 }, { ...grant, pluginSha256: proof.patcherSha256 },
    { ...grant, patcherSha256: proof.pluginSha256 }, { ...grant, path: '../alternate' }]) {
    approve(invalid);
    await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
    await assert.rejects(loader.reviewServersideQoL(root), /ServersideQoL/);
  }
  approve();
  assert.equal(await loader.verifyStart(root), true);
  assert.equal((await loader.preview(input)).installed, true);
});

test('ServersideQoL checks both files on every launch including same-size changes and hard links', async t => {
  const { root, temp, plugin, patcher, approve, stub } = await qosFixture(t);
  approve();
  for (const file of [plugin, patcher]) {
    const bytes = fs.readFileSync(file);
    write(file, Buffer.alloc(bytes.length, 1));
    await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
    fs.unlinkSync(file);
    await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
    write(file, bytes);
    const link = path.join(temp, 'alias');
    fs.linkSync(file, link);
    await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
    fs.unlinkSync(link);
  }
  assert.equal(await loader.verifyStart(root), true);
  stub.mock.restore();
  await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
});

test('ServersideQoL rejects patcher siblings, additional DLLs, duplicates and linked paths', async t => {
  const { root, bep, plugin, patcher, approve, temp } = await qosFixture(t);
  approve();
  for (const extra of ['patchers/other.txt', 'patchers/gale/other.dll',
    'patchers/gale/' + qosId + '/extra.dll', 'plugins/' + qosId + '/extra.dll',
    'plugins/ServersideQoL.dll', 'plugins/ServersideQoL.Patchers.dll']) {
    const file = path.join(bep, extra);
    write(file, fs.readFileSync(plugin));
    await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
    fs.unlinkSync(file);
  }
  const duplicate = path.join(bep, 'plugins', 'gale', qosId, 'ServersideQoL.dll');
  write(duplicate, fs.readFileSync(plugin));
  await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
  fs.unlinkSync(duplicate);
  fs.rmdirSync(path.dirname(duplicate));
  fs.rmdirSync(path.dirname(path.dirname(duplicate)));
  for (const folder of [path.dirname(patcher), path.dirname(plugin)]) {
    const moved = path.join(temp, 'moved');
    fs.renameSync(folder, moved);
    fs.symlinkSync(moved, folder, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(loader.verifyStart(root), /ServersideQoL/);
    fs.unlinkSync(folder);
    fs.renameSync(moved, folder);
  }
  assert.equal(await loader.verifyStart(root), true);
});

test('Gale source pair evidence cannot substitute for managed plugin receipts or trusted paths', async t => {
  const { root, bep, plugin, temp, approve } = await qosFixture(t);
  approve();
  const gale = path.join(bep, 'plugins', 'gale');
  fs.mkdirSync(gale);
  fs.renameSync(path.dirname(plugin), path.join(gale, qosId));
  write(path.join(gale, qosId, 'README.md'), 'metadata');
  assert.deepEqual(await loader.inspectServersideQoL(bep), proof);
  await assert.rejects(loader.reviewServersideQoL(root), /managed loader/);
  await assert.rejects(loader.verifyStart(root), /managed loader/);
  await assert.rejects(loader.inspectServersideQoL(bep + path.sep + '..' + path.sep + 'BepInEx'),
    error => /ServersideQoL/.test(error.message) && !error.message.includes(temp));
  fs.renameSync(path.join(gale, qosId), path.join(gale, 'other'));
  await assert.rejects(loader.inspectServersideQoL(bep), /ServersideQoL/);
});

test('ServersideQoL locked review still enforces stopped state, stock, bootstrap and add-on integrity', async t => {
  const { root, game, target, approve } = await qosFixture(t);
  const work = path.join(root, '.lwc-switch');
  const running = path.join(root, '.lwc-process.lock');
  await assert.rejects(loader.reviewServersideQoL(root, true));
  fs.mkdirSync(work);
  await assert.rejects(loader.reviewServersideQoL(root), /Stop the server/);
  assert.deepEqual(await loader.reviewServersideQoL(root, true), proof);
  write(running, 'held');
  await assert.rejects(loader.reviewServersideQoL(root, true), /Stop the server/);
  fs.unlinkSync(running);
  approve();
  await assert.rejects(loader.verifyStart(root), /Stop the server/);
  for (const file of [target, path.join(game, 'valheim_server.exe'), path.join(root, '.lwc-addons.json')]) {
    const bytes = fs.readFileSync(file);
    write(file, '{}');
    await assert.rejects(loader.reviewServersideQoL(root, true));
    write(file, bytes);
  }
  fs.rmdirSync(work);
  assert.equal(await loader.verifyStart(root), true);
});
