'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { backup, restore } = require('./source-state');

const absent = file => assert.rejects(fs.lstat(file), { code: 'ENOENT' });
const text = file => fs.readFile(file, 'utf8');
async function put(file, bytes) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, bytes);
}

async function fixture(t) {
  const base = await fs.realpath(__dirname);
  const root = await fs.mkdtemp(path.join(base, 'source-state-'));
  t.after(async () => {
    assert.equal(path.dirname(root), base);
    assert.match(path.basename(root), /^source-state-[a-z0-9]{6}$/i);
    assert.equal(await fs.realpath(root), root);
    assert.ok((await fs.lstat(root)).isDirectory());
    await fs.rm(root, { recursive: true, maxRetries: 3 });
  });
  const live = path.join(root, 'game', 'garrysmod');
  const file = key => path.join(live, key);
  const home = path.join(root, 'backups', 'source');
  const archive = (name, key = '') => path.join(home, name, key);
  const lock = path.join(root, '.lwc-process.lock'), work = path.join(root, '.lwc-switch');
  async function unlocked() { await absent(lock); await absent(work); }
  await fs.mkdir(live, { recursive: true });
  return { root, live, file, home, archive, lock, work, unlocked };
}

function database(file, fn) {
  const db = new DatabaseSync(file);
  try { return fn(db); } finally { db.close(); }
}

test('offline SQLite, config, saves and bans round trip without replacing vendor or unrelated files', async t => {
  const { root, file, archive, unlocked } = await fixture(t);
  const db = file('sv.db');
  database(db, d => d.exec("CREATE TABLE sample(value TEXT); INSERT INTO sample VALUES ('initial')"));
  const original = await fs.readFile(db);
  const selected = ['cfg/server.vdf', 'cfg/mountdepots.txt', 'cfg/banned_user.cfg', 'cfg/banned_ip.cfg',
    'banned_user.cfg', 'banned_ip.cfg', 'data/nested/fixture.bin', 'save/first.sav'];
  const ignored = ['maps/stock.bsp', 'addons/demo/script.lua', 'logs/server.log', 'gameinfo.txt', 'sv.db.bak'];
  for (const key of selected) await put(file(key), Buffer.from([0, 255, 13, 10]));
  for (const key of ignored) await put(file(key), 'before');
  await fs.mkdir(file('data/empty'));
  await put(path.join(root, 'data', 'unrelated'), 'private');
  const saved = await backup(root);
  assert.equal(saved.files, 1 + selected.length);
  assert.equal(saved.size, original.length + selected.length * 4);
  for (const key of ignored) await absent(archive(saved.name, 'state/' + key));
  await unlocked();

  database(db, d => d.exec("UPDATE sample SET value = 'later'"));
  for (const key of [...selected, ...ignored]) await put(file(key), 'later');
  await fs.rmdir(file('data/empty'));
  await fs.unlink(file('banned_ip.cfg'));
  await put(file('save/later.sav'), 'later');
  const result = await restore(root, saved.name);
  assert.equal(result.name, saved.name);
  assert.notEqual(result.safety.name, saved.name);
  assert.deepEqual(await fs.readFile(db), original);
  database(db, d => {
    assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(d.prepare('SELECT value FROM sample').get().value, 'initial');
  });
  for (const key of selected) assert.deepEqual(await fs.readFile(file(key)), Buffer.from([0, 255, 13, 10]));
  for (const key of ignored) assert.equal(await text(file(key)), 'later');
  assert.equal(await text(path.join(root, 'data', 'unrelated')), 'private');
  assert.deepEqual(await fs.readdir(file('data/empty')), []);
  await absent(file('save/later.sav'));
  await restore(root, result.safety.name);
  database(db, d => assert.equal(d.prepare('SELECT value FROM sample').get().value, 'later'));
  assert.equal(await text(file('save/later.sav')), 'later');
  await absent(file('banned_ip.cfg'));
  await unlocked();
});

test('raw sidecar fixtures follow sv.db in both directions, including absence', async t => {
  const { root, file, unlocked } = await fixture(t);
  await assert.rejects(backup(root), /No Source state/);
  await put(file('sv.db-wal'), 'wal');
  await assert.rejects(backup(root), /Orphaned/);
  await put(file('sv.db'), 'old');
  await put(file('sv.db-shm'), 'shm');
  const wal = await backup(root);
  await fs.unlink(file('sv.db-wal'));
  await fs.unlink(file('sv.db-shm'));
  await put(file('sv.db'), 'new');
  await put(file('sv.db-journal'), 'rollback');
  const { safety } = await restore(root, wal.name);
  assert.equal(await text(file('sv.db')), 'old');
  assert.equal(await text(file('sv.db-wal')), 'wal');
  assert.equal(await text(file('sv.db-shm')), 'shm');
  await absent(file('sv.db-journal'));
  await restore(root, safety.name);
  assert.equal(await text(file('sv.db')), 'new');
  assert.equal(await text(file('sv.db-journal')), 'rollback');
  await absent(file('sv.db-wal'));
  await absent(file('sv.db-shm'));
  await unlocked();
});

test('foreign process locks and unfinished switches block both operations and survive intact', async t => {
  const { root, file, lock, work, unlocked } = await fixture(t);
  await put(file('sv.db'), 'fixture');
  const saved = await backup(root);
  await put(lock, 'foreign');
  await assert.rejects(backup(root), /locked/);
  await assert.rejects(restore(root, saved.name), /locked/);
  assert.equal(await text(lock), 'foreign');
  await fs.unlink(lock);
  await unlocked();
  const marker = path.join(work, 'recovery');
  await put(marker, 'preserve');
  await assert.rejects(backup(root), /switch locked/);
  await assert.rejects(restore(root, saved.name), /switch locked/);
  assert.equal(await text(marker), 'preserve');
  await absent(lock);
});

test('snapshot holds the launch lock and excludes a concurrent backup and restore', async t => {
  const { root, file, lock, unlocked } = await fixture(t);
  await put(file('sv.db'), 'fixture');
  const first = await backup(root);
  const copy = fs.copyFile;
  let checked = false;
  t.mock.method(fs, 'copyFile', async (...args) => {
    assert.equal(JSON.parse(await text(lock)).owner, process.pid);
    await assert.rejects(fs.writeFile(lock, 'launch', { flag: 'wx' }), { code: 'EEXIST' });
    await assert.rejects(backup(root), /locked/);
    await assert.rejects(restore(root, first.name), /locked/);
    checked = true;
    return copy(...args);
  });
  await backup(root);
  assert.ok(checked);
  await unlocked();
});

test('a replaced lock is never cleared or used to publish a snapshot', async t => {
  const { root, file, home, lock, work } = await fixture(t);
  await put(file('sv.db'), 'fixture');
  const copy = fs.copyFile;
  t.mock.method(fs, 'copyFile', async (...args) => {
    await copy(...args);
    await fs.writeFile(lock, 'foreign');
  });
  await assert.rejects(backup(root), /lock changed/);
  assert.equal(await text(lock), 'foreign');
  assert.ok((await fs.lstat(work)).isDirectory());
  assert.deepEqual(await fs.readdir(home), []);
});

test('rejects relative, noncanonical and traversing paths, including a rehashed manifest', async t => {
  const { root, file, archive, unlocked } = await fixture(t);
  await put(file('sv.db'), 'fixture');
  const saved = await backup(root);
  for (const bad of ['..', '../' + saved.name, saved.name + '/state', saved.name + '\\..', root, null])
    await assert.rejects(restore(root, bad), /identifier/);
  await assert.rejects(backup('.'), /root/);
  await assert.rejects(backup(root + path.sep + '..' + path.sep + path.basename(root)), /root/);
  const manifest = archive(saved.name, 'manifest.json');
  const forged = JSON.parse(await text(manifest));
  forged.entries[0].path = '../../outside';
  const raw = JSON.stringify(forged);
  const name = 'gmod-' + createHash('sha256').update(raw).digest('hex');
  await fs.writeFile(manifest, raw);
  await fs.rename(archive(saved.name), archive(name));
  await put(file('sv.db'), 'current');
  await assert.rejects(restore(root, name), /integrity/);
  await absent(path.join(root, 'outside'));
  assert.equal(await text(file('sv.db')), 'current');
  await unlocked();
});

test('refuses shared files and directory links in live, backup and ancestor paths', async t => {
  const { root, file, archive, unlocked } = await fixture(t);
  await put(file('sv.db'), 'fixture');
  const saved = await backup(root);
  const outside = path.join(root, 'outside');
  const other = path.join(outside, 'keep');
  await put(other, 'untouched');
  await fs.link(other, file('banned_user.cfg'));
  await assert.rejects(backup(root), /Links/);
  await assert.rejects(restore(root, saved.name), /Links/);
  await fs.unlink(file('banned_user.cfg'));
  await fs.symlink(outside, file('data'), 'junction');
  await assert.rejects(backup(root), /Links/);
  await fs.unlink(file('data'));
  await fs.symlink(outside, archive(saved.name, 'state/cfg'), 'junction');
  await assert.rejects(restore(root, saved.name), /Links/);
  await assert.rejects(backup(archive(saved.name, 'state/cfg')), /Links/);
  assert.equal(await text(other), 'untouched');
  await unlocked();
});

test('a redirected backup parent cannot receive data or be used for restore', async t => {
  const { root, file, unlocked } = await fixture(t);
  const outside = path.join(root, 'outside');
  await fs.mkdir(outside);
  await fs.symlink(outside, path.join(root, 'backups'), 'junction');
  await put(file('sv.db'), 'fixture');
  await assert.rejects(backup(root), /Links/);
  await assert.rejects(restore(root, 'gmod-' + '0'.repeat(64)), /Links/);
  assert.deepEqual(await fs.readdir(outside), []);
  await unlocked();
});

test('rejects damaged manifest, missing, changed or additional content before any switch', async t => {
  const { root, file, home, archive, unlocked } = await fixture(t);
  await put(file('sv.db'), 'original');
  const saved = await backup(root);
  const db = archive(saved.name, 'state/sv.db');
  await put(file('sv.db'), 'current');
  await put(db, 'tampered');
  await assert.rejects(restore(root, saved.name), /integrity/);
  await fs.unlink(db);
  await assert.rejects(restore(root, saved.name), /No Source state/);
  await put(db, 'original');
  await put(archive(saved.name, 'state/addons/extra'), 'unexpected');
  await assert.rejects(restore(root, saved.name), /Unexpected/);
  await fs.appendFile(archive(saved.name, 'manifest.json'), ' ');
  await assert.rejects(restore(root, saved.name), /checksum/);
  assert.deepEqual(await fs.readdir(home), [saved.name]);
  assert.equal(await text(file('sv.db')), 'current');
  await unlocked();
});

test('a change while copying cannot publish a snapshot', async t => {
  const { root, file, home, unlocked } = await fixture(t);
  await put(file('sv.db'), 'initial');
  const copy = fs.copyFile;
  t.mock.method(fs, 'copyFile', async (...args) => {
    await copy(...args);
    await fs.writeFile(file('sv.db'), 'changed');
  });
  await assert.rejects(backup(root), /changed/);
  assert.deepEqual(await fs.readdir(home), []);
  assert.equal(await text(file('sv.db')), 'changed');
  await unlocked();
});

for (const failure of ['move', 'verify', 'rollback']) {
  test('restore fault during ' + failure + ' preserves the pre-restore state or blocks recovery', async t => {
    const { root, file, work, lock, unlocked } = await fixture(t);
    const cfg = file('cfg/server.vdf');
    await put(file('sv.db'), 'saved-db');
    await put(cfg, 'saved-cfg');
    const saved = await backup(root);
    await put(file('sv.db'), 'current-db');
    await put(cfg, 'current-cfg');
    const rename = fs.rename;
    const next = path.join(work, 'next');
    const previous = path.join(work, 'previous');
    let hit = false;
    t.mock.method(fs, 'rename', async (from, to) => {
      if (from === path.join(next, 'sv.db')) {
        hit = true;
        if (failure !== 'verify') throw new Error('injected move failure');
        await rename(from, to);
        await fs.writeFile(to, 'damaged');
        return;
      }
      if (failure === 'rollback' && from === path.join(previous, 'sv.db')) throw new Error('blocked');
      return rename(from, to);
    });
    const message = { move: /injected move/, verify: /restore verification/, rollback: /rollback incomplete/ };
    await assert.rejects(restore(root, saved.name), message[failure]);
    assert.ok(hit);
    if (failure === 'rollback') {
      assert.equal(await text(path.join(previous, 'sv.db')), 'current-db');
      assert.equal(await text(path.join(previous, 'cfg', 'server.vdf')), 'current-cfg');
      assert.ok((await fs.lstat(lock)).isFile());
      await assert.rejects(backup(root), /locked/);
      await assert.rejects(restore(root, saved.name), /locked/);
    } else {
      await unlocked();
      assert.equal(await text(file('sv.db')), 'current-db');
      assert.equal(await text(cfg), 'current-cfg');
    }
  });
}
