'use strict';

// A mirror of completed modern Valheim saves, never a shared save directory.
// The coordinator owns the launch interlock for the entire transaction. An
// abandoned adjacent lock blocks both reads and writes pending manual review.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { join, dirname } = path;
const messages = {
  PATH: 'Choose separate local world and archive directories without links.',
  INCOMPLETE: 'A complete committed Valheim generation and all chunks are required.',
  UNSTABLE: 'The save changed during verification. Retry after saving finishes.',
  CONFLICT: 'The destination changed independently. Preserve both copies for review.',
  OLDER: 'The source generation is older than the destination.',
  IN_USE: 'The destination must remain stopped throughout synchronization.',
  INTERRUPTED: 'A pending switch requires review. Keep the destination stopped.',
  IO: 'The world could not be copied and verified. Check access and free space.'
};
class WorldError extends Error {
  constructor(code) { super(messages[code]); this.code = code; }
}
function need(condition, code = 'PATH') { if (!condition) throw new WorldError(code); }
function clean(error) { return error instanceof WorldError ? error : new WorldError('IO'); }
const stat = file => fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
const id = s => s.dev + ':' + s.ino;
const stamp = s => [id(s), s.size, s.mtimeNs, s.ctimeNs].join(':');
const marker = dir => join(dirname(dir), '.' + path.basename(dir) + '.nodegsc-sync');
const visible = state => ({ revision: state.revision, digest: state.digest });

function location(dir) {
  need(typeof dir === 'string' && path.isAbsolute(dir) && path.resolve(dir) === dir &&
    dir !== dirname(dir) && !/^[/\\]{2}/.test(dir) &&
    !dir.slice(path.parse(dir).root.length).split(path.sep).some(s => /[:\x00-\x1f]|[. ]$/.test(s)));
}
function directory(dir) {
  let leaf;
  for (let p = dir; ; p = dirname(p)) {
    const info = stat(p);
    need(info?.isDirectory() && !info.isSymbolicLink());
    leaf ||= info;
    if (p === dirname(p)) break;
  }
  need(path.relative(fs.realpathSync.native(dir), dir) === '');
  return leaf;
}
function detached(a, b) {
  for (const [from, to] of [[a,b], [b,a]]) {
    const rel = path.relative(from, to);
    need(path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep));
  }
}
function regular(file) {
  const info = stat(file);
  need(info?.isFile() && !info.isSymbolicLink() && info.nlink === 1n &&
    path.relative(fs.realpathSync.native(file), file) === '');
  return info;
}
function inventory(dir) {
  const root = directory(dir);
  const names = fs.readdirSync(dir).sort();
  need(names.length >= 5 && names.length <= 100004, 'INCOMPLETE');
  const parts = new Set(), coordinates = new Set(), files = [];
  let revision, total = 0;
  for (const name of names) {
    const main = /^_main\.(0|[1-9]\d{0,15})\.(db2|fwl2|ok|chunks)$/.exec(name);
    const chunk = /^([0-9a-f]{2}_[0-9a-f]{2})__\d{1,16}_\d{1,16}\.chunk$/.exec(name);
    if (main) {
      revision ??= Number(main[1]);
      need(Number.isSafeInteger(revision) && revision === Number(main[1]) && !parts.has(main[2]), 'INCOMPLETE');
      parts.add(main[2]);
    } else {
      need(chunk && !coordinates.has(chunk[1]), 'INCOMPLETE');
      coordinates.add(chunk[1]);
    }
    const info = regular(join(dir, name));
    need(info.size > 0n && info.size <= 4n * 1024n ** 3n, 'INCOMPLETE');
    total += Number(info.size);
    need(total <= 64 * 1024 ** 3, 'INCOMPLETE');
    files.push([name, Number(info.size), stamp(info)]);
  }
  need(parts.size === 4 && coordinates.size, 'INCOMPLETE');
  return { revision, coordinates, files, identity: id(root), stamp: JSON.stringify([stamp(root), files]) };
}
function unchanged(dir, expected) {
  need(inventory(dir).stamp === expected.stamp, 'UNSTABLE');
}
async function scan(dir, output) {
  const state = inventory(dir);
  const manifest = createHash('sha256');
  const buffer = Buffer.allocUnsafe(256 * 1024);
  for (const [name, size, signature] of state.files) {
    const file = join(dir, name);
    const input = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    let out;
    try {
      const initial = await input.stat({ bigint: true });
      need(initial.isFile() && initial.nlink === 1n && stamp(initial) === signature, 'UNSTABLE');
      if (output) {
        output.check();
        const target = join(output.dir, name);
        out = await fs.promises.open(target, 'wx', 0o600);
        output.written.set(target, id(await out.stat({ bigint: true })));
      }
      const sum = createHash('sha256');
      for (let offset = 0; offset < size;) {
        const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
        need(bytesRead > 0, 'UNSTABLE');
        const bytes = buffer.subarray(0, bytesRead);
        sum.update(bytes);
        if (out) await out.writeFile(bytes);
        offset += bytesRead;
      }
      if (out) await out.sync();
      need(stamp(regular(file)) === signature, 'UNSTABLE');
      manifest.update(JSON.stringify([name, size, sum.digest('hex')]) + '\n');
    } finally {
      try { await out?.close(); } finally { await input.close(); }
    }
  }
  unchanged(dir, state);
  return { ...state, digest: manifest.digest('hex') };
}
function same(a, b) {
  need(a.stamp === b.stamp && a.digest === b.digest, 'UNSTABLE');
}
async function stable(dir) {
  location(dir);
  need(!stat(marker(dir)), 'INTERRUPTED');
  const state = await scan(dir);
  await delay(100);
  same(state, await scan(dir));
  need(!stat(marker(dir)), 'INTERRUPTED');
  return state;
}
async function fingerprint(dir) {
  try { return visible(await stable(dir)); } catch (error) { throw clean(error); }
}
async function idle(assertIdle) {
  try {
    const ok = await assertIdle();
    need(ok === undefined || ok === true, 'IN_USE');
  } catch { throw new WorldError('IN_USE'); }
}
function create(dir) {
  fs.mkdirSync(dir, { mode: 0o700 });
  const owned = id(directory(dir));
  return () => need(id(directory(dir)) === owned, 'INTERRUPTED');
}
async function transfer({ source, destination, expectedDestination, archiveDir, assertIdle }) {
  for (const p of [source, destination, archiveDir]) location(p);
  detached(source, destination);
  detached(source, archiveDir);
  detached(destination, archiveDir);
  const lock = marker(destination);
  detached(marker(source), archiveDir);
  detached(marker(source), destination);
  detached(lock, archiveDir);
  detached(lock, source);
  need(typeof assertIdle === 'function', 'IN_USE');
  need(typeof expectedDestination === 'string' && /^[0-9a-f]{64}$/.test(expectedDestination), 'CONFLICT');
  directory(dirname(source));
  directory(dirname(destination));
  need(!stat(marker(source)) && !stat(lock), 'INTERRUPTED');
  const destVolume = directory(destination).dev;
  directory(source);
  const archiveParent = stat(archiveDir) ? archiveDir : dirname(archiveDir);
  need(directory(archiveParent).dev === destVolume);
  await idle(assertIdle);
  const prior = await stable(destination);
  need(prior.digest === expectedDestination, 'CONFLICT');
  const next = await stable(source);
  unchanged(destination, prior);
  need(!stat(lock), 'INTERRUPTED');
  if (prior.digest === next.digest) return { ...visible(next), changed: false };
  need(next.revision >= prior.revision, 'OLDER');
  need(next.revision > prior.revision, 'CONFLICT');
  // A missing region can mean an incomplete copy. A deliberate map reset or
  // pruning needs a separate operator decision, never automatic mirroring.
  for (const region of prior.coordinates) need(next.coordinates.has(region), 'INCOMPLETE');
  const verifyLock = create(lock);
  const stage = join(lock, 'pending'), written = new Map();
  const archive = join(archiveDir, 'world-' + prior.revision + '-' + randomUUID());
  let verifyStage, moved = false, published = false, verified = false;
  try {
    verifyStage = create(stage);
    same(next, await scan(source, { dir: stage, written, check() { verifyLock(); verifyStage(); } }));
    const copy = await scan(stage);
    need(copy.digest === next.digest, 'UNSTABLE');
    same(prior, await scan(destination));
    same(next, await scan(source));
    if (!stat(archiveDir)) create(archiveDir);
    const archiveParentId = id(directory(archiveDir));
    need(directory(archiveDir).dev === destVolume);
    await idle(assertIdle);
    verifyLock(); verifyStage();
    unchanged(source, next); unchanged(destination, prior); unchanged(stage, copy);
    need(!stat(marker(source)) && id(directory(archiveDir)) === archiveParentId && !stat(archive), 'UNSTABLE');
    // Adjacent synchronous renames minimize the absent-directory interval.
    // Crash in this interval leaves the prior archive plus the switch lock.
    fs.renameSync(destination, archive);
    moved = true;
    need(!stat(destination), 'INTERRUPTED');
    fs.renameSync(stage, destination);
    published = true;
    const old = await scan(archive), live = await scan(destination);
    need(old.identity === prior.identity && old.digest === prior.digest &&
      live.identity === copy.identity && live.digest === next.digest, 'UNSTABLE');
    unchanged(archive, old);
    unchanged(destination, live);
    verifyLock();
    fs.rmdirSync(lock);
    verified = true;
    return { ...visible(next), changed: true };
  } finally {
    if (!verified) {
      try {
        verifyLock();
        if (moved) {
          await idle(assertIdle);
          need(id(directory(archive)) === prior.identity, 'INTERRUPTED');
          if (published) {
            const installed = await scan(destination);
            need(installed.digest === next.digest && !stat(stage) &&
              installed.files.every(([name]) => id(regular(join(destination, name))) === written.get(join(stage, name))), 'INTERRUPTED');
            unchanged(destination, installed);
            fs.renameSync(destination, stage);
          }
          need(!stat(destination), 'INTERRUPTED');
          fs.renameSync(archive, destination);
          need((await scan(destination)).digest === prior.digest, 'INTERRUPTED');
        }
        if (verifyStage) {
          verifyStage();
          for (const [file, identity] of written) {
            need(id(regular(file)) === identity, 'INTERRUPTED');
            fs.unlinkSync(file);
          }
          fs.rmdirSync(stage);
        }
        verifyLock();
        fs.rmdirSync(lock);
      } catch { throw new WorldError('INTERRUPTED'); }
    }
  }
}
async function syncWorld(options) {
  try {
    need(options && typeof options === 'object');
    return await transfer(options);
  } catch (error) { throw clean(error); }
}
module.exports = { fingerprint, syncWorld };
