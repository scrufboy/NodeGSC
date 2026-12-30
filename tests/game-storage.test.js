'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const yauzl = require('yauzl');
const games = require('../engine/games');
const { backup, restore, listBackups, distribute, markStock, adoptSteamStage } = require('../engine/storage');
const { writeZip } = require('../engine/zip');

const profile = 'fixture-install';
const other = profile + '-other';
const marker = '.lwc-stock.json';
const receipt = 'Serves-U-Right-Steam.receipt';
const config = 'server/cfg/server.cfg';
const world = 'server/save/map.db';
const data = {
  'server.exe': 'factory', 'steam_appid.txt': '987',
  'server/gameinfo.txt': 'default', 'server/addons/plugin.dll': 'custom',
  'server/maps/level.dat': 'map', 'server/config/settings.ini': 'settings',
  [config]: 'initial', [world]: 'world',
};
const game = (base, key = '') => path.join(base, 'game', key);
const text = file => fs.readFile(file, 'utf8');
async function put(file, bytes) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, bytes);
}

async function fixture(t) {
  const profiles = games.profiles;
  games.profiles = [...profiles, ...[profile, other].map(id => ({ id, storage: 'installation', appId: 987 }))];
  t.after(() => { games.profiles = profiles; });
  const parent = await fs.realpath(process.cwd());
  const base = await fs.mkdtemp(path.join(parent, 'qa-game-storage-'));
  t.after(async () => {
    assert.equal(await fs.realpath(base), base);
    assert.equal(path.dirname(base), parent);
    assert.match(path.basename(base), /^qa-game-storage-[a-z0-9]+$/i);
    await fs.rm(base, { recursive: true, force: true, maxRetries: 3 });
  });
  async function instance(label) {
    const root = path.join(base, label);
    await fs.mkdir(game(root), { recursive: true });
    await put(path.join(root, 'data', 'unrelated'), 'separate');
    await put(path.join(root, 'join.protected'), 'outside');
    return root;
  }
  const root = await instance('instance');
  const stage = await fs.mkdtemp(path.join(base, '.lwc-install-'));
  for (const [key, content] of Object.entries(data)) await put(game(stage, key), content);
  await fs.mkdir(game(stage, 'server/empty'));
  return { root, stage, instance };
}

test('Steam inventory reads are bounded and advisory progress counts only files and bytes', async t => {
  const { root, stage } = await fixture(t);
  const large = Buffer.alloc(4 * 1024 * 1024 + 31, 0x52);
  await put(game(stage, 'big.bin'), large);
  await put(game(stage, 'blank.bin'), '');
  const reads = [];
  const open = fs.open;
  t.mock.method(fs, 'open', async (file, ...args) => {
    const fd = await open(file, ...args);
    const stream = fd.createReadStream.bind(fd);
    fd.createReadStream = options => {
      reads.push([path.basename(file), options.highWaterMark]);
      return stream(options);
    };
    return fd;
  });
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 100));
  const events = [[], []];
  const progress = index => sample => {
    events[index].push({ ...sample, clock });
    if (index === 0) throw Error('synchronous progress error');
    return Promise.reject(Error('asynchronous progress error'));
  };
  const totals = await markStock(stage, { profile, progress: progress(0) });
  assert.deepEqual(await adoptSteamStage(stage, root, profile, { progress: progress(1) }), totals);
  for (const rows of events) {
    assert.ok(rows.length > 1);
    const final = rows.at(-1);
    assert.deepEqual(final, { clock: final.clock, files: totals.files, bytes: totals.size });
    rows.forEach((row, i) => {
      assert.deepEqual(Object.keys(row).sort(), ['bytes', 'clock', 'files']);
      if (!i) return;
      assert.ok(row.bytes >= rows[i-1].bytes && row.files >= rows[i-1].files);
      if (row !== final) assert.ok(row.clock - rows[i-1].clock >= 500);
    });
  }
  assert.deepEqual(reads.filter(([name]) => name === 'big.bin').map(([, n]) => n), [1048576, 1048576]);
  assert.ok(reads.every(([name, n]) => n > 0 && n <= (name === 'big.bin' ? 1048576 : 65536)));
  assert.deepEqual(await fs.readFile(game(root, 'big.bin')), large);
});

test('a disposable Steam tree moves intact, with two independent hash passes and no file copy', async t => {
  const { root, stage } = await fixture(t);
  const identity = await fs.stat(game(stage), { bigint: true });
  await put(game(stage, receipt), 'build 1');
  const readPaths = [];
  const open = fs.open;
  t.mock.method(fs, 'open', async (file, ...args) => {
    if (path.basename(file) === 'server.exe') readPaths.push(file);
    return open(file, ...args);
  });
  t.mock.method(fs, 'copyFile', async () => assert.fail('No payload copy expected'));
  const counts = await markStock(stage, { profile });
  assert.deepEqual(await adoptSteamStage(stage, root, profile), counts);
  assert.deepEqual(readPaths, [game(stage, 'server.exe'), path.join(root, '.lwc-switch/next/server.exe')]);
  assert.equal((await fs.stat(game(root), { bigint: true })).ino, identity.ino);
  assert.equal(JSON.parse(await text(game(root, marker))).state, 'installed');
  assert.deepEqual(await fs.readdir(game(root, 'server/empty')), []);
  assert.equal(await text(game(root, receipt)), 'build 1');
  for (const [key, value] of Object.entries(data)) assert.equal(await text(game(root, key)), value);
  assert.equal(await text(path.join(root, 'data/unrelated')), 'separate');
  assert.deepEqual(await fs.readdir(stage), []);
  await assert.rejects(fs.stat(path.join(root, '.lwc-switch')), { code: 'ENOENT' });
});

test('Steam adoption requires a sibling, an empty target and a matching Steam installation marker', async t => {
  const { stage, root, instance } = await fixture(t);
  await markStock(stage, { profile });
  await assert.rejects(adoptSteamStage(stage, root, other), /manifest/);
  await assert.rejects(adoptSteamStage(stage, root, 'valheim'), /profile/);
  await assert.rejects(adoptSteamStage(stage, root, 'factorio'), /profile/);
  await assert.rejects(adoptSteamStage(stage, await instance('other/nested'), profile), /sibling/);
  await put(game(root, 'existing'), 'preserve');
  await assert.rejects(adoptSteamStage(stage, root, profile), /empty/);
  assert.equal(await text(game(root, 'existing')), 'preserve');
  assert.equal(await text(game(stage, 'server.exe')), 'factory');
});

for (const cause of ['bytes', 'marker', 'hardlink', 'new file', 'lost directory', 'process lock', 'late write', 'publish failure']) {
  test('fresh Steam installation refuses ' + cause + ' and keeps original target', async t => {
    const { stage, root } = await fixture(t);
    await markStock(stage, { profile });
    const original = await fs.stat(game(root), { bigint: true });
    const next = path.join(root, '.lwc-switch', 'next');
    const rename = fs.rename;
    let injected = false;
    t.mock.method(fs, 'rename', async (src, dest) => {
      if (cause === 'publish failure' && src === next) {
        injected = true;
        throw Error('simulated publish failure');
      }
      await rename(src, dest);
      if (src === game(stage) && !['process lock', 'late write', 'publish failure'].includes(cause)) {
        injected = true;
        if (cause === 'bytes') await put(path.join(next, 'server.exe'), 'changed');
        if (cause === 'marker') await put(path.join(next, marker), '{}');
        if (cause === 'hardlink') await fs.link(path.join(next, config), path.join(next, 'linked'));
        if (cause === 'new file') await put(path.join(next, 'unexpected'), 'changed');
        if (cause === 'lost directory') await fs.rmdir(path.join(next, 'server/empty'));
      }
      if (src === game(root) && ['process lock', 'late write'].includes(cause)) {
        injected = true;
        if (cause === 'process lock') await put(path.join(root, '.lwc-process.lock'), 'stay');
        else await put(path.join(dest, 'new'), 'stay');
      }
    });
    await assert.rejects(adoptSteamStage(stage, root, profile));
    assert.equal(injected, true);
    assert.equal((await fs.stat(game(root), { bigint: true })).ino, original.ino);
    assert.deepEqual(await fs.readdir(game(root)), cause === 'late write' ? ['new'] : []);
    if (cause === 'late write') assert.equal(await text(game(root, 'new')), 'stay');
    if (cause === 'process lock') assert.equal(await text(path.join(root, '.lwc-process.lock')), 'stay');
    assert.equal(await text(path.join(root, 'data/unrelated')), 'separate');
    await assert.rejects(fs.stat(path.join(root, '.lwc-switch')), { code: 'ENOENT' });
  });
}

test('first install includes defaults, empty folders and operator files without a Steam receipt', async t => {
  const { root, stage, instance } = await fixture(t);
  let validated;
  const marked = await markStock(stage, { profile, validate(files) { validated = files.map(f => f.path); } });
  assert.deepEqual(validated.sort(), Object.keys(data).sort());
  assert.equal(marked.files, Object.keys(data).length);
  await assert.rejects(distribute(stage, root, { profile: other }), /profile/);
  await assert.rejects(distribute(stage, root), /stock manifest/);
  assert.deepEqual(await fs.readdir(game(root)), []);
  assert.deepEqual(await distribute(stage, root, { profile }), marked);
  for (const [key, content] of Object.entries(data)) assert.equal(await text(game(root, key)), content);
  assert.deepEqual(await fs.readdir(game(root, 'server/empty')), []);
  const meta = JSON.parse(await text(game(root, marker)));
  assert.equal(meta.state, 'installed');
  assert.equal(meta.profile, profile);
  assert.equal(meta.entries, undefined);
  await assert.rejects(distribute(stage, root, { profile }), /empty/);
  const target = await instance('target');
  await assert.rejects(distribute(root, target), /stock manifest/);
  await assert.rejects(distribute(root, target, { profile }), /stag/);
  await assert.rejects(distribute(root, target, { profile: other }), /stag/);
  await assert.rejects(markStock(root, { profile }), /stage/);
  assert.deepEqual(await fs.readdir(game(target)), []);
});

test('modded tree, receipt and marker round-trip without changing the initial inventory or unrelated data', async t => {
  const { stage, root, instance } = await fixture(t);
  await put(game(stage, receipt), 'build 1');
  await markStock(stage, { profile });
  await distribute(stage, root, { profile });
  const original = await text(game(root, marker));
  await put(game(root, 'server.exe'), 'modded');
  await put(game(root, config), 'custom');
  await put(game(root, 'server/user.txt'), 'new');
  const snap = await backup(root, profile);
  assert.equal(snap.profile, profile);
  assert.equal(snap.files, Object.keys(data).length + 3);
  assert.deepEqual(await listBackups(root, profile), [snap]);
  assert.deepEqual(await listBackups(root, other), [{ name: snap.name, invalid: true }]);
  for (const wrong of [other, 'unturned', 'valheim', undefined]) {
    await assert.rejects(restore(root, snap.name, wrong), /layout|profile/);
  }
  await assert.rejects(backup(root, other), /profile/);
  await put(game(root, world), 'changed');
  await put(game(root, 'server.exe'), 'newer');
  await put(game(root, receipt), 'build 2');
  await put(game(root, 'later.txt'), 'later');
  await fs.unlink(game(root, config));
  await assert.rejects(writeZip(root, { ...snap, profile: other }, 9), /profile/);
  const archive = await writeZip(root, snap, 9);
  const contents = new Map();
  const zip = await yauzl.openPromise(path.join(root, 'backups', '9', archive.name));
  try {
    for await (const entry of zip.eachEntry()) {
      const bytes = [];
      if (!entry.fileName.endsWith('/')) {
        for await (const chunk of await zip.openReadStreamPromise(entry)) bytes.push(chunk);
      }
      contents.set(entry.fileName, Buffer.concat(bytes).toString());
    }
  } finally { zip.close(); }
  const manifest = JSON.parse(contents.get('backup_manifest.txt'));
  assert.equal(manifest.layout, 'installation');
  assert.equal(manifest.profile, profile);
  assert.equal(contents.get('save_0/' + marker), original);
  assert.equal(contents.get('save_0/' + receipt), 'build 1');
  assert.equal(contents.get('save_0/' + config), 'custom');
  assert.equal(contents.get('save_0/server.exe'), 'modded');
  assert.equal(contents.get('save_0/server/empty/'), '');
  assert.equal(contents.get('save_0/' + world), 'world');
  assert.equal(archive.files, snap.files);
  assert.deepEqual([...contents.keys()].sort(), ['backup_manifest.txt', 'save_0/',
    ...manifest.entries.map(e => 'save_0/' + e.path + (e.dir ? '/' : ''))].sort());
  const { safety } = await restore(root, snap.name, profile);
  assert.equal(await text(game(root, marker)), original);
  assert.equal(await text(game(root, config)), 'custom');
  assert.equal(await text(game(root, 'server.exe')), 'modded');
  assert.equal(await text(game(root, receipt)), 'build 1');
  assert.equal(await text(game(root, world)), 'world');
  await assert.rejects(fs.stat(game(root, 'later.txt')), { code: 'ENOENT' });
  assert.equal(await text(path.join(root, 'data', 'unrelated')), 'separate');
  assert.equal(await text(path.join(root, 'join.protected')), 'outside');
  await assert.rejects(distribute(root, await instance('empty')), /stock manifest/);
  await restore(root, safety.name, profile);
  assert.equal(await text(game(root, receipt)), 'build 2');
  assert.equal(await text(game(root, 'later.txt')), 'later');
  assert.equal(await text(game(root, world)), 'changed');
  await assert.rejects(fs.stat(game(root, config)), { code: 'ENOENT' });
});

test('staging rejects preexisting markers, invalid inventory, added files and nonempty targets', async t => {
  const { root, stage } = await fixture(t);
  await put(game(stage, marker), 'foreign');
  await assert.rejects(markStock(stage, { profile }), /marker/);
  await fs.unlink(game(stage, marker));
  await assert.rejects(markStock(stage, { profile, validate() { throw Error('rejected'); } }), /rejected/);
  await fs.access(game(stage, marker)).then(() => assert.fail('unexpected marker'), e => assert.equal(e.code, 'ENOENT'));
  await markStock(stage, { profile });
  await put(game(stage, 'foreign.cfg'), 'added');
  await assert.rejects(distribute(stage, root, { profile }), /inventory/);
  await fs.unlink(game(stage, 'foreign.cfg'));
  await put(game(stage, config), 'post-validation change');
  await assert.rejects(distribute(stage, root, { profile }), /inventory/);
  assert.deepEqual(await fs.readdir(game(root)), []);
  await put(game(stage, config), data[config]);
  await put(game(root, 'local.txt'), 'keep');
  await assert.rejects(distribute(stage, root, { profile }), /empty/);
  assert.equal(await text(game(root, 'local.txt')), 'keep');
  await assert.rejects(fs.stat(path.join(root, '.lwc-switch')), { code: 'ENOENT' });
});

test('installation snapshots reject locks, shared files, links and corrupt backups without replacing current data', async t => {
  const { root, stage } = await fixture(t);
  await markStock(stage, { profile });
  await distribute(stage, root, { profile });
  const point = await backup(root, profile);
  await put(game(root, world), 'current');
  const lock = path.join(root, '.lwc-process.lock');
  await put(lock, 'fixture');
  await assert.rejects(backup(root, profile), /locked/);
  await assert.rejects(restore(root, point.name, profile), /locked/);
  await fs.unlink(lock);
  const link = game(root, 'linked');
  await fs.link(game(root, world), link);
  await assert.rejects(backup(root, profile), /links/);
  await fs.unlink(link);
  await fs.symlink(game(stage), link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(restore(root, point.name, profile), /links/);
  await fs.unlink(link);
  const saved = path.join(root, 'backups', point.name, 'data');
  await put(path.join(saved, config), 'tampered');
  await assert.rejects(restore(root, point.name, profile), /integrity/);
  await put(path.join(saved, marker), '{}');
  await assert.rejects(restore(root, point.name, profile), /profile/);
  assert.deepEqual(await listBackups(root, profile), [{ name: point.name, invalid: true }]);
  assert.equal(await text(game(root, world)), 'current');
  await assert.rejects(fs.stat(path.join(root, '.lwc-switch')), { code: 'ENOENT' });
});

test('installation switch failure restores the exact interrupted tree and leaves a safety snapshot', async t => {
  const { root, stage } = await fixture(t);
  await markStock(stage, { profile });
  await distribute(stage, root, { profile });
  const snap = await backup(root, profile);
  await put(game(root, world), 'current');
  const rename = fs.rename;
  t.mock.method(fs, 'rename', async (from, to) => {
    if (from === path.join(root, '.lwc-switch', 'next')) throw Error('simulated failure');
    return rename(from, to);
  });
  await assert.rejects(restore(root, snap.name, profile), /simulated/);
  assert.equal(await text(game(root, world)), 'current');
  assert.equal((await listBackups(root, profile)).length, 2);
  await assert.rejects(fs.stat(path.join(root, '.lwc-switch')), { code: 'ENOENT' });
});
