'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const games = require('../engine/games');
const storage = require('../engine/storage');
const { importFolder } = require('../engine/folder-import');

const profile = Object.freeze({ id: 'fixture-local', manual: true, storage: 'installation' });
const text = file => fs.readFile(file, 'utf8');
const marker = '.lwc-stock.json';
const config = 'cfg/server.cfg';

async function fixture(t) {
  const previous = games.profiles;
  games.profiles = [...previous, profile];
  t.after(() => { games.profiles = previous; });
  const parent = await fs.realpath(process.cwd());
  const home = await fs.mkdtemp(path.join(parent, 'qa-folder-import-'));
  t.after(async () => {
    assert.equal(await fs.realpath(home), home);
    assert.equal(path.dirname(home), parent);
    assert.match(path.basename(home), /^qa-folder-import-[a-z0-9]+$/i);
    await fs.rm(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const root = path.join(home, 'instance');
  const game = path.join(root, 'game');
  const folder = path.join(home, 'private-source');
  await fs.mkdir(game, { recursive: true });
  await fs.mkdir(path.join(root, 'data'));
  await fs.writeFile(path.join(root, 'data', 'unrelated'), 'keep');
  await fs.mkdir(path.join(folder, 'cfg'), { recursive: true });
  await fs.mkdir(path.join(folder, 'empty'));
  await fs.writeFile(path.join(folder, config), 'custom');
  await fs.writeFile(path.join(folder, 'server.exe'), 'inert test fixture');
  await fs.writeFile(path.join(folder, 'notes.txt'), '');
  const reports = [];
  const input = { root, folder, profile, progress: message => reports.push(message), validate: () => true };
  const clean = async () => {
    assert.ok(!(await fs.readdir(home)).some(name => name.startsWith('.lwc-install-')));
    assert.deepEqual(await fs.readdir(game), []);
    assert.equal(await text(path.join(root, 'data', 'unrelated')), 'keep');
    assert.doesNotMatch(JSON.stringify(reports), /private-source|credential|[/\\]/i);
  };
  return { root, game, home, folder, input, clean, reports };
}

async function refused(input, pattern = /./) {
  await assert.rejects(importFolder(input), error => {
    assert.equal(error.expose, true);
    assert.match(error.message, pattern);
    assert.doesNotMatch(error.message, /private-source|credential|qa-folder|[/\\]/i);
    return true;
  });
}

test('seven unprepared Windows server folders report specific missing setup before staging',async t=>{
  const { input, clean, reports }=await fixture(t);
  for(const [code, key] of [
    ['Automobilista2','server.cfg'], ['BT','config_player.xml'], ['CoreKeeper','keeper'],
    ['SDK2013','mod_hl2mp'], ['SCPSL','hoster_policy.txt'], ['Windrose','R5/ServerDescription.json'], ['Riftbreaker','bin/config.cfg']
  ]) {
    const game=games.profiles.find(g=>g.code===code);
    assert.ok(game?.manual,code);
    await assert.rejects(importFolder({...input, profile:game}),err=>
      err.expose===true && err.message.includes(key) && !err.message.includes(input.folder),code);
    assert.equal(reports.length,0,code);
    await clean();
  }
});

test('a staged import never follows a linked setup directory',async t=>{
  const {input,folder,root,reports,clean}=await fixture(t);
  await fs.symlink(root,path.join(folder,'R5'),process.platform==='win32'?'junction':'dir');
  const game=games.profiles.find(g=>g.code==='Windrose');
  await assert.rejects(importFolder({...input,profile:game}),/without links/);
  assert.equal(reports.length,0);
  await clean();
});

test('the asynchronous validator sees only the verified stage and import preserves the entire relative tree', async t => {
  const { root, game, folder, home, input, reports } = await fixture(t);
  let seen = false, stagedFile;
  const payload = Buffer.alloc(300000, 0x35);
  await fs.writeFile(path.join(folder, 'world.bin'), payload);
  const result = await importFolder({ ...input, validate: async (destination, row) => {
    seen = true;
    stagedFile = await fs.stat(path.join(destination, 'world.bin'), { bigint: true });
    assert.equal(row, profile);
    assert.equal(path.dirname(path.dirname(destination)), home);
    assert.match(path.basename(path.dirname(destination)), /^\.lwc-install-/);
    assert.equal(await text(path.join(destination, config)), 'custom');
    assert.deepEqual(await fs.readdir(game), []);
    await assert.rejects(fs.stat(path.join(destination, marker)), { code: 'ENOENT' });
    return true;
  } });
  assert.equal(seen, true);
  // The private copy is promoted in place. The selected original stays independent.
  const installed = await fs.stat(path.join(game, 'world.bin'), { bigint: true });
  assert.equal(installed.ino, stagedFile.ino);
  assert.equal(installed.dev, stagedFile.dev);
  assert.notEqual(installed.ino, (await fs.stat(path.join(folder, 'world.bin'), { bigint: true })).ino);
  assert.equal(result.files, 4);
  assert.equal(result.size, payload.length + Buffer.byteLength('custominert test fixture'));
  assert.deepEqual(await fs.readFile(path.join(game, 'world.bin')), payload);
  assert.deepEqual(await fs.readdir(path.join(game, 'empty')), []);
  assert.equal(await text(path.join(game, config)), 'custom');
  assert.equal(await text(path.join(root, 'data', 'unrelated')), 'keep');
  assert.equal(JSON.parse(await text(path.join(game, marker))).profile, profile.id);
  await assert.rejects(fs.stat(path.join(folder, marker)), { code: 'ENOENT' });
  await fs.writeFile(path.join(game, config), 'new config');
  assert.equal(await text(path.join(folder, config)), 'custom');
  assert.equal((await storage.backup(root, profile.id)).profile, profile.id);
  await refused(input, /empty/);
  assert.equal(await text(path.join(game, config)), 'new config');
  assert.equal(reports.length, 3);
  assert.doesNotMatch(JSON.stringify(reports), /private-source|server\.exe|world\.bin|[/\\]/);
  assert.ok(!(await fs.readdir(home)).some(name => name.startsWith('.lwc-install-')));
});

test('synchronous validation succeeds despite a failing advisory progress callback', async t => {
  const { input } = await fixture(t);
  const result = await importFolder({ ...input, progress() { throw Error('ignored'); } });
  assert.equal(result.files, 3);
});

test('unrecognized profiles, missing validators and false or throwing validation never publish', async t => {
  const { input, clean, folder } = await fixture(t);
  for (const patch of [
    { profile: null }, { profile: { ...profile, manual: false } },
    { profile: { ...profile, storage: 'data' } }, { profile: { ...profile, id: 'unknown' } },
    { validate: undefined }, { validate: () => 'true' }, { validate: async () => false },
    { validate: () => { throw Object.assign(Error('credential ' + folder), { expose: true }); } },
    { folder: path.join(folder, 'missing') },
  ]) {
    await refused({ ...input, ...patch });
    await clean();
  }
});

test('refuses overlaps, active locks, manager metadata, shared files and junctions', async t => {
  const { root, home, game, folder, input, clean } = await fixture(t);
  for (const value of [root, game, home, '.', path.parse(root).root, path.join(root, 'data')]) {
    await refused({ ...input, folder: value });
  }
  for (const name of ['.lwc-process.lock', '.lwc-switch']) {
    const lock = path.join(root, name);
    await fs.writeFile(lock, 'lock');
    await refused(input, /lock/);
    await fs.unlink(lock);
  }
  for (const name of [marker, '.LWC-process.lock', 'join.protected', 'Example-Steam.receipt', '.lwc-loader.json']) {
    const file = path.join(folder, 'cfg', name);
    await fs.writeFile(file, 'credential');
    await refused(input, /manager/);
    await fs.unlink(file);
  }
  const alias = path.join(folder, 'link');
  await fs.link(path.join(root, 'data', 'unrelated'), alias);
  await refused(input, /links/);
  await fs.unlink(alias);
  await fs.symlink(path.join(root, 'data'), alias, process.platform === 'win32' ? 'junction' : 'dir');
  await refused(input, /links/);
  await refused({ ...input, folder: alias }, /links/);
  await fs.unlink(alias);
  await clean();
});

test('import promotion refuses an unrelated stage identity and Steam-only games', async t => {
  const {home, root, clean} = await fixture(t);
  const stage = await fs.mkdtemp(path.join(home, '.lwc-install-'));
  const game = path.join(stage, 'game');
  await fs.mkdir(game);
  await fs.writeFile(path.join(game, 'server.exe'), 'fixture');
  await storage.markStock(stage, {profile:profile.id});
  const wrong = await fs.stat(root, {bigint:true});
  await assert.rejects(storage.adoptImportStage(stage, root, profile.id, wrong), /stage changed/);
  await assert.rejects(storage.adoptImportStage(stage, root, profile.id), /identity/);
  await assert.rejects(storage.adoptImportStage(stage, root, 'eco', wrong), /profile/);
  assert.equal(await text(path.join(game,'server.exe')), 'fixture');
  await fs.rm(stage, { recursive:true });
  await clean();
});

test('source changes, changed staged bytes and a late process lock all cancel promotion', async t => {
  const { input, folder, root, clean } = await fixture(t);
  await refused({ ...input, validate: async () => {
    await fs.writeFile(path.join(folder, config), 'changed during validation');
    return true;
  } }, /changed/);
  await clean();
  await refused({ ...input, validate: async destination => {
    await fs.writeFile(path.join(destination, config), 'changed after hashing');
    return true;
  } });
  await clean();
  await refused({ ...input, validate: async () => {
    await fs.writeFile(path.join(root, '.lwc-process.lock'), 'lock');
    return true;
  } }, /lock/);
  await clean();
});
