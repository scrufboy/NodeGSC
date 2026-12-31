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

test('a complete profile requires separate approval and rejects changed assemblies', async t => {
  const {input, pack, game, consent} = await fixture(t);
  const plugin = path.join(pack, 'BepInEx/plugins/group/test.dll');
  const patcher = path.join(pack, 'BepInEx/patchers/other.dll');
  write(plugin, fixtureBytes());
  write(patcher, fixtureBytes());
  fs.unlinkSync(path.join(pack, 'BepInEx/plugins/test.dll'));
  const options = {...input, includeAssemblies:true};
  const preview = await loader.preview(options);
  assert.equal(preview.available, true);
  assert.deepEqual(preview.assemblies, ['BepInEx/plugins/group/test.dll','BepInEx/patchers/other.dll']);
  await assert.rejects(loader.apply({...consent,includeAssemblies:true}));
  const approved = {...options,revision:preview.revision,stopped:true,authorized:true};
  const changed = fixtureBytes();
  changed[900] = 1;
  write(patcher,changed);
  await assert.rejects(loader.apply(approved));
  write(patcher,fixtureBytes());
  await loader.apply(approved);
  assert.equal(await loader.verifyStart(input.root),true);
  write(path.join(game,'BepInEx/patchers/other.dll'),changed);
  await assert.rejects(loader.verifyStart(input.root));
});
