'use strict';

// Private offline prototype. The owner must stop all writers first and use
// one private local filesystem. Hashes detect damage, not a hostile writer.
// Only the fixed children below are moved. Never swap the entire game tree.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const dirs = ['cfg', 'data', 'save'];
const sidecars = ['sv.db-journal', 'sv.db-wal', 'sv.db-shm'];
const state = [...dirs, 'sv.db', ...sidecars, 'banned_user.cfg', 'banned_ip.cfg'];
const privateDir = { mode: 0o700 };
const exclusive = { flag: 'wx', mode: 0o600, flush: true };
const limit = 16 * 1024 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const identity = stat => [stat.dev, stat.ino].join('/');

function check(ok, message = 'Source state verification failed.') {
  if (!ok) throw new Error(message);
}

function legal(name) {
  return name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
}

async function inspect(file) {
  const s = await fs.lstat(file, { bigint: true });
  check(s.isDirectory() || (s.isFile() && s.nlink === 1n), 'Links and special files are unsupported.');
  return s;
}

async function folder(dir, create = false) {
  if (create) {
    try { await fs.mkdir(dir, privateDir); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const s = await inspect(dir);
  check(s.isDirectory() && path.relative(dir, await fs.realpath(dir)) === '', 'Invalid Source directory.');
  return identity(s);
}

async function validateRoot(root) {
  check(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root &&
    root !== path.parse(root).root && !root.startsWith('\\\\'), 'Invalid instance root.');
  let dir = path.parse(root).root;
  for (const name of root.slice(dir.length).split(path.sep)) {
    check(legal(name), 'Unsafe directory name.');
    await folder(dir = path.join(dir, name));
  }
}

// Compare the open handle and the directory entry before accepting a read.
async function read(file, metadata = false) {
  const first = await inspect(file);
  check(first.isFile() && (!metadata || first.size <= BigInt(limit)), 'Invalid Source file.');
  const stable = s => identity(s) === identity(first) && s.nlink === 1n && s.size === first.size &&
    s.mtimeNs === first.mtimeNs && s.ctimeNs === first.ctimeNs;
  const fd = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    check(stable(await fd.stat({ bigint: true })));
    let result;
    if (metadata) result = await fd.readFile();
    else {
      const hash = createHash('sha256');
      for await (const part of fd.createReadStream({ autoClose: false })) hash.update(part);
      result = { size: Number(first.size), sha256: hash.digest('hex') };
    }
    check(stable(await fd.stat({ bigint: true })) && stable(await inspect(file)), 'Source file changed.');
    return result;
  } finally { await fd.close(); }
}

// Reserve the supervisor's actual launch lock. An incomplete switch blocks
// subsequent operations even if the process lock was manually removed.
async function offline(root, operation) {
  await validateRoot(root);
  const lock = path.join(root, '.lwc-process.lock');
  const work = path.join(root, '.lwc-switch');
  const live = path.join(root, 'game', 'garrysmod');
  const home = path.join(root, 'backups', 'source');
  const token = JSON.stringify({ id: 'source-state', owner: process.pid, nonce: randomUUID() });
  try { await fs.writeFile(lock, token, exclusive); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Source instance locked.');
    throw error;
  }
  const lockId = identity(await inspect(lock));
  let workId, liveId, homeId;
  async function owns() {
    check(identity(await inspect(lock)) === lockId && (await read(lock, true)).toString() === token,
      'Source lock changed. Preserve recovery files.');
    if (workId) check(await folder(work) === workId, 'Source switch changed.');
  }
  async function guard() {
    await owns();
    await folder(path.dirname(live));
    check(await folder(live) === liveId, 'Source directory changed.');
    await folder(path.dirname(home));
    check(await folder(home) === homeId, 'Source archive directory changed.');
  }
  const context = { work, live, home, pending: false, guard };
  try {
    try { await fs.mkdir(work, privateDir); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('Source switch locked. Verify recovery first.');
      throw error;
    }
    workId = await folder(work);
    await folder(path.dirname(live));
    liveId = await folder(live);
    await folder(path.dirname(home), true);
    homeId = await folder(home, true);
    return await operation(context);
  } finally {
    if (!context.pending) {
      await owns();
      if (workId) {
        await fs.rm(work, { recursive: true, maxRetries: 2 });
        workId = undefined;
        await owns();
      }
      await fs.unlink(lock);
    }
  }
}

// Only actual directory entries supply paths. Stored names are comparison
// data. An archive must contain exclusively the selected top-level items.
async function scan(base, { into, live = false } = {}) {
  const entries = [];
  async function walk(dir, prefix) {
    const before = await folder(dir);
    const names = (await fs.readdir(dir)).sort();
    const seen = new Set();
    for (const name of names) {
      const lower = name.toLowerCase();
      if (!prefix && live && !state.includes(lower)) continue;
      check(legal(name) && !seen.has(lower), 'Unsafe or ambiguous Source name.');
      seen.add(lower);
      const key = prefix + name;
      const file = path.join(dir, name);
      const s = await inspect(file);
      if (!prefix) check(state.includes(name) && s.isDirectory() === dirs.includes(name),
        'Unexpected Source state entry.');
      if (s.isDirectory()) {
        if (into) await fs.mkdir(path.join(into, key), privateDir);
        entries.push({ path: key, dir: true });
        await walk(file, key + '/');
      } else {
        const info = await read(file);
        if (into) await fs.copyFile(file, path.join(into, key), constants.COPYFILE_EXCL);
        entries.push({ path: key, ...info });
      }
    }
    check(await folder(dir) === before);
  }
  await walk(base, '');
  const has = name => entries.some(e => e.path === name);
  check(has('sv.db') || !sidecars.some(has), 'Orphaned Source database sidecar.');
  check(entries.some(e => !e.dir), 'No Source state files found.');
  return entries;
}

function info(name, manifest) {
  const files = manifest.entries.filter(e => !e.dir);
  return { name, createdAt: manifest.createdAt, files: files.length, size: files.reduce((n, e) => n + e.size, 0) };
}

async function snapshot(ctx) {
  await ctx.guard();
  const staging = await fs.mkdtemp(path.join(ctx.work, 'snapshot-'));
  const into = path.join(staging, 'state');
  await fs.mkdir(into, privateDir);
  const entries = await scan(ctx.live, { live: true, into });
  check(same(entries, await scan(into)) && same(entries, await scan(ctx.live, { live: true })),
    'Source snapshot changed during copy.');
  const manifest = { version: 1, appId: 4020, id: randomUUID(), createdAt: new Date().toISOString(), entries };
  const raw = JSON.stringify(manifest);
  check(Buffer.byteLength(raw) <= limit, 'Source manifest too large.');
  const name = 'gmod-' + digest(raw);
  await fs.writeFile(path.join(staging, 'manifest.json'), raw, exclusive);
  await ctx.guard();
  await fs.rename(staging, path.join(ctx.home, name));
  return { entries, info: info(name, manifest) };
}

async function stage(ctx, name, into) {
  check(typeof name === 'string' && /^gmod-[0-9a-f]{64}$/.test(name), 'Invalid Source snapshot identifier.');
  await ctx.guard();
  const dir = path.join(ctx.home, name);
  await folder(dir);
  check(same((await fs.readdir(dir)).sort(), ['manifest.json', 'state']), 'Invalid Source snapshot layout.');
  const bytes = await read(path.join(dir, 'manifest.json'), true);
  check('gmod-' + digest(bytes) === name, 'Source manifest checksum mismatch.');
  const manifest = JSON.parse(bytes);
  check(manifest.version === 1 && manifest.appId === 4020 && Array.isArray(manifest.entries) &&
    typeof manifest.createdAt === 'string' && new Date(manifest.createdAt).toISOString() === manifest.createdAt,
    'Invalid Source manifest.');
  const entries = await scan(path.join(dir, 'state'), { into });
  check(same(entries, manifest.entries) && same(entries, await scan(into)), 'Source snapshot integrity failure.');
  return { entries, info: info(name, manifest) };
}

async function backup(root) {
  return offline(root, async ctx => (await snapshot(ctx)).info);
}

async function restore(root, name) {
  return offline(root, async ctx => {
    const next = path.join(ctx.work, 'next');
    const previous = path.join(ctx.work, 'previous');
    await fs.mkdir(next, privateDir);
    await fs.mkdir(previous, privateDir);
    const target = await stage(ctx, name, next);
    const safety = await snapshot(ctx);
    const undo = [];
    async function move(from, to) {
      await ctx.guard();
      await inspect(from);
      try { await fs.lstat(to); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return fs.rename(from, to);
      }
      throw new Error('Refusing to overwrite unexpected Source state.');
    }
    async function transfer(archive, from, to) {
      for (const key of state) {
        if (!archive.entries.some(e => e.path === key)) continue;
        const src = path.join(from, key), dst = path.join(to, key);
        await move(src, dst);
        undo.push([dst, src]);
      }
    }

    // Remove the entire old set first so absent sidecars cannot survive.
    // On an incomplete rollback keep both locks, previous/ and next/.
    ctx.pending = true;
    try {
      await transfer(safety, ctx.live, previous);
      check(same(safety.entries, await scan(previous)), 'Source state changed before switch.');
      await transfer(target, next, ctx.live);
      check(same(target.entries, await scan(ctx.live, { live: true })), 'Source restore verification failed.');
      await ctx.guard();
      ctx.pending = false;
      return { ...target.info, safety: safety.info };
    } catch (error) {
      try {
        for (const [from, to] of undo.reverse()) await move(from, to);
        check(same(safety.entries, await scan(ctx.live, { live: true })));
        await ctx.guard();
        ctx.pending = false;
      } catch (cause) {
        throw new Error('Source rollback incomplete. Locks and recovery files retained.', { cause });
      }
      throw error;
    }
  });
}

module.exports = { backup, restore };
