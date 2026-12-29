'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const yauzl = require('yauzl');
const storage = require('../engine/storage');
const { writeZip, listLegacy } = require('../engine/zip');

async function fixture(t) {
  const base = await fs.realpath(__dirname);
  const root = await fs.mkdtemp(path.join(base, '.zip-fixture-'));
  t.after(async () => {
    assert.equal(path.dirname(await fs.realpath(root)), base);
    assert.ok(path.basename(root).startsWith('.zip-fixture-'));
    await fs.rm(root, { recursive: true, maxRetries: 2 });
  });
  const data = path.join(root, 'data');
  const home = path.join(root, 'backups');
  await fs.mkdir(data);
  await fs.mkdir(home);
  return { root, data, home };
}

test('private ZIP streams a verified snapshot with one save tree and matches legacy history', async t => {
  const { root, data, home } = await fixture(t);
  await fs.mkdir(path.join(data, 'empty'));
  await fs.mkdir(path.join(data, 'nested'));
  await fs.writeFile(path.join(data, 'nested', 'résumé.txt'), 'before');
  await fs.writeFile(path.join(data, 'blank'), '');
  const large = await fs.open(path.join(data, 'payload.bin'), 'wx');
  const original = createHash('sha256');
  try {
    for (let i = 0; i < 128; i++) {
      const part = Buffer.alloc(64 * 1024, i);
      original.update(part);
      await large.writeFile(part);
    }
  } finally {
    await large.close();
  }
  const snapshot = await storage.backup(root);
  await fs.writeFile(path.join(data, 'nested', 'résumé.txt'), 'after');
  const { files, ...zip } = await writeZip(root, snapshot, 12);
  assert.equal(files, 3);
  assert.equal(zip.slotId, '12');
  assert.match(zip.name, /^WGSM-Backup-Server-12-\d{14}\.zip$/);
  assert.equal(zip.createdAt, snapshot.createdAt.replace(/\.\d{3}Z$/, '.000Z'));
  assert.ok(zip.size > 0 && zip.size < snapshot.size);
  assert.deepEqual(await listLegacy(home), [zip]);
  const slot = path.join(home, '12');
  assert.deepEqual(await listLegacy(slot), [zip]);
  const archive = await yauzl.openPromise(path.join(slot, zip.name));
  const names = [];
  for await (const entry of archive.eachEntry()) {
    names.push(entry.fileName);
    if (entry.fileName.endsWith('/')) continue;
    const stream = await archive.openReadStreamPromise(entry);
    if (entry.fileName === 'save_0/payload.bin') {
      const check = createHash('sha256');
      for await (const chunk of stream) check.update(chunk);
      assert.equal(check.digest('hex'), original.digest('hex'));
    } else {
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      if (entry.fileName === 'backup_manifest.txt') {
        assert.equal(text, await fs.readFile(path.join(home, snapshot.name, 'manifest.json'), 'utf8'));
        assert.ok(!text.includes(root));
      } else if (entry.fileName.endsWith('résumé.txt')) assert.equal(text, 'before');
      else assert.equal(text, '');
    }
  }
  assert.deepEqual(names, ['backup_manifest.txt', 'save_0/', 'save_0/blank', 'save_0/empty/',
    'save_0/nested/', 'save_0/nested/résumé.txt', 'save_0/payload.bin']);
  await assert.rejects(writeZip(root, snapshot, 12), /already exists/);
  assert.deepEqual(await fs.readdir(slot), [zip.name]);
});

test('rejects malformed slots, forged metadata, changed bytes, extra files and active writers', async t => {
  const { root, home, data } = await fixture(t);
  await fs.writeFile(path.join(data, 'test.bin'), 'abcd');
  const snapshot = await storage.backup(root);
  const stored = path.join(home, snapshot.name);
  for (const slot of ['../', 'x', '-2', '1/1', '01']) {
    await assert.rejects(writeZip(root, snapshot, slot), /numeric backup slot/);
  }
  await assert.rejects(writeZip(root, { ...snapshot, name: '../' }, 3), /Invalid/);
  await assert.rejects(writeZip(root, { ...snapshot, files: 9 }, 3), /Invalid/);
  await fs.writeFile(path.join(root, '.lwc-process.lock'), '');
  await assert.rejects(writeZip(root, snapshot, 3), /Storage locked/);
  await fs.unlink(path.join(root, '.lwc-process.lock'));
  await fs.writeFile(path.join(stored, 'data', 'test.bin'), 'dcba');
  await assert.rejects(writeZip(root, snapshot, 3), /checksum mismatch/);
  assert.deepEqual(await fs.readdir(path.join(home, '3')), []);
  await fs.writeFile(path.join(stored, 'data', 'extra'), '');
  await assert.rejects(writeZip(root, snapshot, 3), /Invalid/);
  await fs.appendFile(path.join(stored, 'manifest.json'), ' ');
  await assert.rejects(writeZip(root, snapshot, 3), /manifest checksum/);
  assert.deepEqual(await listLegacy(home), []);
});

test('legacy listing is metadata-only and excludes nonmatching, custom, nested and shared files', async t => {
  const { root, home } = await fixture(t);
  const slot = path.join(home, '7');
  await fs.mkdir(slot);
  const name = 'WGSM-Backup-Server-7-20250203123456.zip';
  const valid = path.join(slot, name);
  await fs.writeFile(valid, 'not zip data');
  await fs.writeFile(path.join(slot, 'WGSM-Backup-Server-7-20250230121212.zip'), '');
  await fs.writeFile(path.join(slot, 'WGSM-Backup-Server-8-20250303121212.zip'), '');
  await fs.writeFile(path.join(slot, 'WGSM-Backup-Server-7-private.zip'), '');
  await fs.writeFile(path.join(slot, 'other.zip'), '');
  await fs.mkdir(path.join(slot, '8'));
  await fs.writeFile(path.join(slot, '8', 'WGSM-Backup-Server-8-20250303121212.zip'), '');
  await fs.mkdir(path.join(home, 'misc'));
  await fs.writeFile(path.join(home, 'misc', name), '');
  const copy = path.join(root, 'shared');
  await fs.writeFile(copy, 'test');
  await fs.link(copy, path.join(slot, 'WGSM-Backup-Server-7-20250901000000.zip'));
  const actual = await listLegacy(home);
  assert.deepEqual(actual, [{ name, slotId: '7', createdAt: new Date(2025, 1, 3, 12, 34, 56).toISOString(), size: 12 }]);
  assert.equal(await fs.readFile(valid, 'utf8'), 'not zip data');
  await assert.rejects(listLegacy('./relative'), /could not be inspected/);
});

test('an empty snapshot is valid and two simultaneous writers cannot replace each other', async t => {
  const { root, home } = await fixture(t);
  const snapshot = await storage.backup(root);
  const results = await Promise.allSettled([writeZip(root, snapshot, 5), writeZip(root, snapshot, 5)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await listLegacy(home)).length, 1);
  assert.equal((await fs.readdir(path.join(home, '5'))).length, 1);
});
