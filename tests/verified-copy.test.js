'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const loader = require('../engine/loader');
const { verifyCopy } = require('../engine/verified-copy');

const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const plugin = 'BepInEx/plugins/gale/ArgusMagnus-ServersideQoL/ServersideQoL.dll';
const patcher = 'BepInEx/patchers/gale/ArgusMagnus-ServersideQoL/ServersideQoL.Patchers.dll';
const core = 'BepInEx/core/BepInEx.dll';
const extra = 'valheim_server_Data/Managed/extra.dll';
const required = ['valheim_server.exe', 'UnityPlayer.dll', 'winhttp.dll', 'doorstop_config.ini'];
const denied = /^Valheim copy verification failed\. Keep this copy stopped and review its approved files\.$/;
function write(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}
function fixture(t) {
  const parent = fs.realpathSync.native(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(parent, 'verified-copy-fixture-'));
  t.after(() => {
    assert.equal(path.dirname(dir), parent);
    assert.equal(fs.realpathSync.native(dir), dir);
    assert.match(path.basename(dir), /^verified-copy-fixture-[a-z0-9]+$/i);
    fs.rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const root = path.join(dir, 'instance');
  const manifest = path.join(dir, 'approved', 'copy.json');
  const file = key => path.join(root, 'game', key);
  // The two inert sentinel buffers use the paired loader fixture's pins only
  // for its one-shot hashes. The manifest and file hashes always use SHA-256.
  const a = Buffer.alloc(343040, 0x51), b = Buffer.alloc(20480, 0x52);
  const hash = crypto.hash;
  const pins = t.mock.method(crypto, 'hash', (algorithm, bytes, encoding) => {
    if (algorithm === 'sha256' && encoding === 'hex' && Buffer.isBuffer(bytes)) {
      if (bytes.equals(a)) return 'da1c62dd401fc333f1a7a32b55d97b3a984e514ec108ae38a9ac55e5e2087ec2';
      if (bytes.equals(b)) return '5bcd52c436ad4fa8af7f01d4fa8d896792ada0fb7e686a8985a02a2400124964';
    }
    return hash(algorithm, bytes, encoding);
  });
  const keys = [...required, plugin, patcher, core, extra, 'BepInEx/plugins/gale/Other/readme.txt'];
  const files = keys.map(key => {
    const bytes = key === plugin ? a : key === patcher ? b : Buffer.from('inert ' + key);
    write(file(key), bytes);
    return { path: key, sha256: sha(bytes) };
  });
  const save = (value = { schema: 1, files }) => {
    const bytes = Buffer.from(JSON.stringify(value));
    write(manifest, bytes);
    return sha(bytes);
  };
  const expected = save();
  const verify = (hash = expected) => verifyCopy(root, manifest, hash);
  const reject = fn => assert.rejects(fn, err => denied.test(err.message));
  return { dir, root, file, manifest, expected, files, save, verify, reject, pins };
}

test('an approved copy needs neither managed receipts nor frozen server logs and runtime settings', async t => {
  const { file, manifest, verify, expected } = fixture(t);
  assert.equal(await verify(expected.toUpperCase()), true);
  write(file('BepInEx/config/generated.cfg'), 'mutable setting');
  write(file('BepInEx/LogOutput.log'), 'mutable log');
  write(file('runtime.log'), '');
  assert.equal(await verify(), true);
  assert.equal(sha(fs.readFileSync(manifest)), expected);
});

test('the immutable external digest is mandatory and the manifest cannot come from the copy', async t => {
  const { root, file, manifest, expected, verify, reject } = fixture(t);
  const local = file('self-approved.json');
  write(local, fs.readFileSync(manifest));
  await reject(verifyCopy(root, local, expected));
  await reject(verifyCopy(root, manifest, undefined));
  await reject(verifyCopy(root, 'relative.json', expected));
  await reject(verify('0'.repeat(64)));
  fs.appendFileSync(manifest, ' ');
  await reject(verify());
  write(manifest, 'malformed-json');
  await reject(verify(sha('malformed-json')));
});

test('malformed, ambiguous, omitted and traversal entries fail even with a matching manifest digest', async t => {
  const { files, save, verify, reject } = fixture(t);
  for (const wrong of [{ schema: 2, files }, { schema: 1, files, grant: true }, { schema: 1, files: null }]) {
    await reject(verify(save(wrong)));
  }
  for (const key of [...required, core, plugin, patcher, 'BepInEx/plugins/gale/Other/readme.txt']) {
    await reject(verify(save({ schema: 1, files: files.filter(x => x.path !== key) })));
  }
  const row = files[0];
  for (const entry of [row, { ...row, extra: 0 }, { ...row, sha256: '00' },
    ...['', 'winHTTP.dll', 'sub/../winhttp.dll', '/file', 'C:/file', 'test//file', '../secret',
      'NUL.txt', 'winhttp.dll:other', 'dir\\file', 'file. ', './file'].map(key => ({ ...row, path: key }))]) {
    await reject(verify(save({ schema: 1, files: [...files, entry] })));
  }
});

test('missing, changed or additional code, non-DLL assets and unexpected proxies fail closed', async t => {
  const { file, verify, reject } = fixture(t);
  for (const key of [...required, core, plugin, patcher, extra]) {
    const before = fs.readFileSync(file(key));
    write(file(key), Buffer.alloc(before.length, 1));
    await reject(verify());
    fs.unlinkSync(file(key));
    await reject(verify());
    write(file(key), before);
  }
  for (const key of ['BepInEx/plugins/extra.txt', 'BepInEx/core/extra.dll', 'BepInEx/patchers/extra.json',
    'Version.DLL', 'winmm.dll', 'doorstop.dll', 'dinput8.dll', 'dxgi.dll', 'unknown.DLL']) {
    write(file(key), 'unapproved');
    await reject(verify());
    fs.unlinkSync(file(key));
  }
  assert.equal(await verify(), true);
});

test('only explicitly pinned non-proxy vendor DLLs may extend the game root', async t => {
  const { file, files, save, verify, reject } = fixture(t);
  for (const name of ['vendor.dll', 'version.dll']) {
    write(file(name), 'reviewed');
    const approved = save({ schema: 1, files: [...files, { path: name, sha256: sha('reviewed') }] });
    if (name === 'vendor.dll') assert.equal(await verify(approved), true);
    else await reject(verify(approved));
    fs.unlinkSync(file(name));
  }
});

test('copy approval cannot override the existing trusted QoL binary pins', async t => {
  const { verify, reject, pins } = fixture(t);
  pins.mock.restore();
  await reject(verify());
});

test('hard links and redirected components are rejected for code, data and external evidence', async t => {
  const { dir, root, file, manifest, verify, reject } = fixture(t);
  const alias = path.join(dir, 'alias');
  write(file('BepInEx/config/runtime.cfg'), 'mutable');
  for (const source of [manifest, file(extra), file(core), file('BepInEx/config/runtime.cfg')]) {
    fs.linkSync(source, alias);
    await reject(verify());
    fs.unlinkSync(alias);
  }
  for (const original of [path.dirname(manifest), root, file(''), path.dirname(file(core)),
    path.dirname(file(extra)), file('BepInEx/config')]) {
    fs.renameSync(original, alias);
    fs.symlinkSync(alias, original, process.platform === 'win32' ? 'junction' : 'dir');
    try { await reject(verify()); } finally {
      fs.unlinkSync(original);
      fs.renameSync(alias, original);
    }
  }
  assert.equal(await verify(), true);
});

test('a second check catches swaps, manifest edits or unapproved arrivals during review', async t => {
  const { manifest, file, verify, reject } = fixture(t);
  const inspect = loader.inspectServersideQoL;
  let change;
  t.mock.method(loader, 'inspectServersideQoL', async bep => {
    const result = await inspect(bep);
    change();
    return result;
  });
  const late = file('BepInEx/plugins/late.dll');
  change = () => write(late, 'changed');
  await reject(verify());
  fs.unlinkSync(late);
  const bytes = fs.readFileSync(file(core));
  change = () => write(file(core), Buffer.alloc(bytes.length));
  await reject(verify());
  write(file(core), bytes);
  change = () => fs.appendFileSync(manifest, ' ');
  await reject(verify());
});
