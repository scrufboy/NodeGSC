'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { join } = path;
const { fingerprint, syncWorld } = require('./world-sync.cjs');

function generate(dir, rev, content) {
  fs.mkdirSync(dir, { recursive: true });
  for (const ext of ['db2', 'fwl2', 'chunks', 'ok']) fs.writeFileSync(join(dir, '_main.' + rev + '.' + ext), content + ext);
  fs.writeFileSync(join(dir, '00_00__0_' + rev + '.chunk'), Buffer.alloc(615577, content.charCodeAt(0)));
  fs.writeFileSync(join(dir, '1e_10__1_0.chunk'), content + '-chunk');
}
async function fixture(t, revision = 102, value = 'new') {
  const base = fs.realpathSync.native(join(__dirname, '..', '..', 'obj'));
  const root = fs.mkdtempSync(join(base, 'world-sync-test-'));
  const ino = fs.lstatSync(root, { bigint: true }).ino;
  t.after(() => {
    assert.equal(path.dirname(root), base);
    assert.equal(fs.realpathSync.native(root), root);
    assert.equal(fs.lstatSync(root, { bigint: true }).ino, ino);
    fs.rmSync(root, { recursive: true, maxRetries: 2 });
  });
  const destination = join(root, 'dst', 'World'), source = join(root, 'src', 'World');
  generate(destination, 101, 'old');
  generate(source, revision, value);
  const expectedDestination = (await fingerprint(destination)).digest;
  return { root, source, destination, expectedDestination, archiveDir: join(root, 'archive'), assertIdle: async () => true };
}
const failure = code => error => error.code === code && !/World\\|World\/|world-sync-test-/.test(error.message);

test('multi-buffer SHA copy retains the old generation, no-op replay leaves one archive', async t => {
  const f = await fixture(t);
  const head = await fingerprint(f.source);
  assert.equal(head.revision, 102);
  assert.match(head.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(await syncWorld(f), { ...head, changed: true });
  assert.deepEqual(await fingerprint(f.destination), head);
  assert.deepEqual(await fingerprint(f.source), head);
  const [archive] = fs.readdirSync(f.archiveDir);
  assert.equal((await fingerprint(join(f.archiveDir, archive))).digest, f.expectedDestination);
  assert.deepEqual(await syncWorld({ ...f, expectedDestination: head.digest }), { ...head, changed: false });
  assert.deepEqual(fs.readdirSync(f.archiveDir), [archive]);
});
test('old and equal-revision divergent copies are never promoted', async t => {
  for (const [rev, reason] of [[100, 'OLDER'], [101, 'CONFLICT']]) {
    const f = await fixture(t, rev);
    await assert.rejects(syncWorld(f), failure(reason));
    assert.equal((await fingerprint(f.destination)).digest, f.expectedDestination);
  }
});
test('expected digest is mandatory and protects unacknowledged destination edits', async t => {
  const f = await fixture(t);
  await assert.rejects(syncWorld({ ...f, expectedDestination: undefined }), failure('CONFLICT'));
  const file = join(f.destination, '1e_10__1_0.chunk');
  fs.writeFileSync(file, 'independent');
  await assert.rejects(syncWorld(f), failure('CONFLICT'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'independent');
});
test('reject missing, empty, mixed, duplicate and temporary saves, including a vanished region', async t => {
  const f = await fixture(t);
  for (const file of ['_main.102.ok', '_main.102.db2', '_main.102.fwl2', '_main.102.chunks']) {
    const name = join(f.source, file), content = fs.readFileSync(name);
    fs.unlinkSync(name);
    await assert.rejects(fingerprint(f.source), failure('INCOMPLETE'));
    fs.writeFileSync(name, Buffer.alloc(0));
    await assert.rejects(fingerprint(f.source), failure('INCOMPLETE'));
    fs.writeFileSync(name, content);
  }
  for (const file of ['_main.103.ok', '00_00__0_9.chunk', 'save.tmp']) {
    fs.writeFileSync(join(f.source, file), 'temporary');
    await assert.rejects(fingerprint(f.source), failure('INCOMPLETE'));
    fs.unlinkSync(join(f.source, file));
  }
  fs.unlinkSync(join(f.source, '1e_10__1_0.chunk'));
  await assert.rejects(syncWorld(f), failure('INCOMPLETE'));
});
test('no hard links, redirected ancestors, nested archives, shared directories or linked archive', async t => {
  const f = await fixture(t);
  const linked = join(f.root, 'linked');
  fs.symlinkSync(path.dirname(f.source), linked, 'junction');
  await assert.rejects(fingerprint(join(linked, 'World')), failure('PATH'));
  await assert.rejects(syncWorld({ ...f, archiveDir: linked }), failure('PATH'));
  await assert.rejects(syncWorld({ ...f, archiveDir: join(f.destination, 'archives') }), failure('PATH'));
  await assert.rejects(syncWorld({ ...f, destination: f.source }), failure('PATH'));
  fs.linkSync(join(f.source, '_main.102.ok'), join(f.root, 'extra'));
  await assert.rejects(fingerprint(f.source), failure('PATH'));
});
test('the launch gate vetoes a busy destination at either check and does not leak errors', async t => {
  const f = await fixture(t);
  await assert.rejects(syncWorld({ ...f, assertIdle: null }), failure('IN_USE'));
  await assert.rejects(syncWorld({ ...f, assertIdle: async () => false }), failure('IN_USE'));
  let checks = 0;
  await assert.rejects(syncWorld({ ...f, assertIdle: async () => {
    if (++checks === 2) throw Error('private world-sync-test-data');
  } }), failure('IN_USE'));
  assert.equal(checks, 2);
  assert.equal((await fingerprint(f.destination)).digest, f.expectedDestination);
  assert.deepEqual(fs.readdirSync(f.archiveDir), []);
});
test('writes to either copy at the last gate invalidate the planned exchange', async t => {
  for (const side of ['source', 'destination']) {
    const f = await fixture(t);
    let checks = 0;
    await assert.rejects(syncWorld({ ...f, assertIdle: async () => {
      if (++checks === 2) fs.writeFileSync(join(f[side], '1e_10__1_0.chunk'), 'new save during check');
    } }), failure('UNSTABLE'));
    assert.equal((await fingerprint(f.destination)).revision, 101);
    assert.equal(fs.readFileSync(join(f[side], '1e_10__1_0.chunk'), 'utf8'), 'new save during check');
  }
});
test('an interrupted lock or concurrent call blocks both fingerprint and new publication', async t => {
  const f = await fixture(t);
  let checks = 0;
  await syncWorld({ ...f, assertIdle: async () => {
    if (++checks === 2) {
      await assert.rejects(fingerprint(f.destination), failure('INTERRUPTED'));
      await assert.rejects(syncWorld(f), failure('INTERRUPTED'));
    }
  } });
  assert.equal(checks, 2);
  fs.mkdirSync(join(path.dirname(f.source), '.World.nodegsc-sync'));
  await assert.rejects(fingerprint(f.source), failure('INTERRUPTED'));
});
test('rollback on a failed second directory rename restores the old digest and frees the lock', async t => {
  const f = await fixture(t);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(from) === 'pending' && to === f.destination) throw Error('fixture');
    return rename(from, to);
  });
  await assert.rejects(syncWorld(f), failure('IO'));
  assert.equal((await fingerprint(f.destination)).digest, f.expectedDestination);
  assert.deepEqual(fs.readdirSync(f.archiveDir), []);
});
test('failed rollback retains the original archive and prevents automatic recovery', async t => {
  const f = await fixture(t);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === f.destination) throw Error('fixture');
    return rename(from, to);
  });
  await assert.rejects(syncWorld(f), failure('INTERRUPTED'));
  await assert.rejects(fingerprint(f.destination), failure('INTERRUPTED'));
  await assert.rejects(syncWorld(f), failure('INTERRUPTED'));
  const [archive] = fs.readdirSync(f.archiveDir);
  assert.equal((await fingerprint(join(f.archiveDir, archive))).digest, f.expectedDestination);
});
test('a failed commit after both renames rolls back only the copy made by this transaction', async t => {
  const f = await fixture(t);
  const remove = fs.rmdirSync;
  let failed = false;
  t.mock.method(fs, 'rmdirSync', dir => {
    if (!failed && dir === join(path.dirname(f.destination), '.World.nodegsc-sync')) {
      failed = true;
      throw Error('fixture fail during commit');
    }
    return remove(dir);
  });
  await assert.rejects(syncWorld(f), failure('IO'));
  assert(failed);
  assert.equal((await fingerprint(f.destination)).digest, f.expectedDestination);
  assert.deepEqual(fs.readdirSync(f.archiveDir), []);
  assert.deepEqual(fs.readdirSync(path.dirname(f.destination)), ['World']);
});
