'use strict';

// Called only for a stopped, locked, private LWC instance. The caller supplies
// the instance root and its assigned slot. Legacy history is a separate,
// read-only operation. No paths from an existing ZIP are ever extracted.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const yazl = require('yazl');
const yauzl = require('yauzl');

const SLOT = /^(?:0|[1-9]\d{0,8})$/;
const NAME = /^WGSM-Backup-Server-(\d{1,9})-(\d{14})\.zip$/i;
const SNAPSHOT = /^\d{17}-[A-Za-z0-9_-]{43}$/;
const LEGAL = /[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const hash = data => createHash('sha256').update(data);

class BackupError extends Error {}
function check(condition, message = 'Invalid or changed snapshot.') {
  if (!condition) throw new BackupError(message);
}

async function info(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function directory(dir) {
  check((await info(dir))?.isDirectory(), 'Use a private directory without junctions or links.');
  return dir;
}

async function localRoot(input) {
  check(typeof input === 'string' && path.isAbsolute(input), 'A local directory is required.');
  const resolved = path.resolve(input);
  let dir = path.parse(resolved).root;
  check(dir !== resolved && !dir.startsWith('\\\\'), 'A local directory is required.');
  for (const part of resolved.slice(dir.length).split(path.sep)) {
    dir = await directory(path.join(dir, part));
  }
  check(path.relative(await fs.realpath(dir), resolved) === '', 'Directory aliases are unsupported.');
  return dir;
}

function localStamp(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(),
    date.getMinutes(), date.getSeconds()].map(n => String(n).padStart(2, '0')).join('');
}

function parseStamp(stamp) {
  const date = new Date(Number(stamp.slice(0, 4)), Number(stamp.slice(4, 6)) - 1,
    Number(stamp.slice(6, 8)), Number(stamp.slice(8, 10)), Number(stamp.slice(10, 12)),
    Number(stamp.slice(12)));
  return localStamp(date) === stamp ? date.toISOString() : null;
}

// Accept just a backup parent or a slot folder. Match only the observed
// numeric convention. Never open ZIPs or return custom names, paths or IDs
// from unknown files. Ignore links, other folders and slot mismatches.
async function listLegacy(authorisedPath) {
  const history = [];
  try {
    const root = await localRoot(authorisedPath);
    async function read(folder, slotId, allowChildren) {
      for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (allowChildren && entry.isDirectory() && SLOT.test(entry.name)) {
          if ((await info(file))?.isDirectory()) await read(file, entry.name, false);
          continue;
        }
        if (!entry.isFile()) continue;
        const match = NAME.exec(entry.name);
        if (!match || !SLOT.test(match[1]) || (slotId && match[1] !== slotId)) continue;
        const createdAt = parseStamp(match[2]);
        if (!createdAt) continue;
        const stat = await info(file);
        if (!stat?.isFile() || stat.nlink !== 1) continue;
        history.push({ name: entry.name, slotId: match[1], createdAt, size: stat.size });
      }
    }
    const basename = path.basename(root);
    await read(root, SLOT.test(basename) ? basename : null, true);
    return history.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name));
  } catch {
    throw new BackupError('The selected backup directory could not be inspected.');
  }
}

async function regular(file, expected) {
  const stat = await info(file);
  check(stat?.isFile() && stat.nlink === 1);
  if (expected) check(stat.dev === expected.dev && stat.ino === expected.ino &&
    stat.size === expected.size && stat.mtimeMs === expected.mtimeMs);
  return stat;
}

async function openSource(file, expected) {
  const stat = await regular(file, expected);
  const fd = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const actual = await fd.stat();
    check(actual.isFile() && actual.nlink === 1 && actual.dev === stat.dev &&
      actual.ino === stat.ino && actual.size === stat.size);
    return fd;
  } catch (error) {
    await fd.close();
    throw error;
  }
}

async function plan(root, snapshot, slot) {
  const slotId = String(slot ?? snapshot?.slotId ?? path.basename(root));
  check(SLOT.test(slotId), 'A numeric backup slot is required.');
  check(typeof snapshot?.name === 'string' && SNAPSHOT.test(snapshot.name));
  const base = await localRoot(root);
  check(!await info(path.join(base, '.lwc-process.lock')) && !await info(path.join(base, '.lwc-switch')),
    'Storage locked. Complete shutdown or recovery first.');
  const home = await directory(path.join(base, 'backups'));
  const folder = await directory(path.join(home, snapshot.name));
  const data = await directory(path.join(folder, 'data'));
  const meta = path.join(folder, 'manifest.json');
  const stat = await regular(meta);
  check(stat.size <= 64 * 1024 * 1024);
  const fh = await openSource(meta, stat);
  const raw = await fh.readFile().finally(() => fh.close());
  check(hash(raw).digest('base64url') === snapshot.name.slice(18), 'Snapshot manifest checksum mismatch.');
  const { version, createdAt, entries, layout = 'data', profile } = JSON.parse(raw.toString('utf8'));
  const date = new Date(createdAt);
  check(version === 1 && Array.isArray(entries) && createdAt === snapshot.createdAt &&
    date.toISOString() === createdAt && createdAt.replace(/\D/g, '') === snapshot.name.slice(0, 17));
  // A complete installation is one private save tree. Preserve the relative
  // game layout and its marker. Never derive paths from the profile name.
  if (layout === 'installation') {
    check(typeof profile === 'string' && profile === snapshot.profile &&
      require('./games').profiles.find(p => p.id === profile)?.storage === 'installation' &&
      entries.some(e => e?.path === '.lwc-stock.json' && !e.dir && e.size > 0),
      'Invalid installation snapshot profile or manifest.');
  } else {
    check(['data', 'unturned'].includes(layout) && profile === undefined && snapshot.profile === undefined);
  }

  // The snapshot is authoritative. Never read from the live data tree. Walk
  // the actual tree to avoid using manifest paths as filesystem arguments.
  const records = [];
  let files = 0;
  let total = 0;
  async function walk(dir, relative) {
    const names = (await fs.readdir(dir)).sort();
    check(new Set(names.map(name => name.toLowerCase())).size === names.length);
    for (const name of names) {
      check(!LEGAL.test(name));
      const file = path.join(dir, name);
      const key = relative ? relative + '/' + name : name;
      const expected = entries[records.length];
      const current = await info(file);
      check(current && expected?.path === key && Buffer.byteLength(key) < 65520);
      if (current.isDirectory()) {
        check(expected.dir === true);
        records.push({ zipName: 'save_0/' + key + '/', dir: true, stat: current });
        await walk(file, key);
      } else {
        check(current.isFile() && current.nlink === 1 && !expected.dir &&
          Number.isSafeInteger(expected.size) && current.size === expected.size && /^[a-f0-9]{64}$/.test(expected.sha256));
        records.push({ zipName: 'save_0/' + key, file, stat: current, digest: expected.sha256 });
        files++;
        total += current.size;
      }
    }
  }
  await walk(data, '');
  check(records.length === entries.length && (snapshot.files == null || files === snapshot.files) &&
    (snapshot.size == null || total === snapshot.size));
  const stamp = localStamp(date);
  const name = 'WGSM-Backup-Server-' + slotId + '-' + stamp + '.zip';
  return { target: path.join(home, slotId), name, slotId, createdAt: parseStamp(stamp), date, raw, records, files };
}

// One snapshot tree = one save_N root. backup_manifest.txt is LWC's own
// versioned UTF-8 JSON manifest with relative paths. Legacy manifest contents
// are intentionally unknown, so original-manager restore is unverified.
async function encode(job, output) {
  const zip = new yazl.ZipFile();
  let current;
  zip.on('error', error => zip.outputStream.destroy(error));
  const writing = pipeline(zip.outputStream, output);
  try {
    zip.addBuffer(job.raw, 'backup_manifest.txt', { mode: 0o100600, mtime: job.date });
    zip.addEmptyDirectory('save_0/', { mode: 0o40700, mtime: job.date });
    for (const record of job.records) {
      const options = { mtime: record.stat.mtime, mode: record.stat.mode };
      if (record.dir) {
        zip.addEmptyDirectory(record.zipName, options);
        continue;
      }
      // yazl automatically uses ZIP64 when required. Open one file at a time
      // and validate the handle again before streaming its contents.
      zip.addReadStreamLazy(record.zipName, { ...options, size: record.stat.size }, callback => {
        openSource(record.file, record.stat).then(fd => {
          if (zip.outputStream.destroyed) return fd.close();
          current = fd.createReadStream();
          current.on('error', error => zip.outputStream.destroy(error));
          callback(null, current);
        }).catch(callback);
      });
    }
    zip.end();
  } catch (error) {
    zip.outputStream.destroy(error);
  }
  try { await writing; }
  finally { current?.destroy(); }
}

async function inspectZip(file, job) {
  const expected = new Map(job.records.map(item => [item.zipName, item]));
  expected.set('backup_manifest.txt', { stat: { size: job.raw.length }, digest: hash(job.raw).digest('hex') });
  expected.set('save_0/', { dir: true });
  const zip = await yauzl.openPromise(file, { strictFileNames: true });
  try {
    for await (const entry of zip.eachEntry()) {
      const record = expected.get(entry.fileName);
      check(record && !entry.isEncrypted(), 'Unexpected ZIP entry.');
      expected.delete(entry.fileName);
      if (record.dir) {
        check(entry.uncompressedSize === 0);
        continue;
      }
      check(entry.uncompressedSize === record.stat.size, 'ZIP entry size mismatch.');
      const digest = createHash('sha256');
      const input = await zip.openReadStreamPromise(entry);
      for await (const chunk of input) digest.update(chunk);
      check(digest.digest('hex') === record.digest, 'ZIP entry checksum mismatch.');
    }
    check(expected.size === 0, 'Incomplete ZIP archive.');
  } finally {
    zip.close();
  }
}

async function writeZip(root, snapshot, slotId) {
  let staged;
  try {
    const job = await plan(root, snapshot, slotId);
    try { await fs.mkdir(job.target, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    await directory(job.target);
    const final = path.join(job.target, job.name);
    check(!await info(final), 'A ZIP already exists in this slot for this second.');
    const temp = path.join(job.target, '.partial-' + randomUUID());
    const fd = await fs.open(temp, 'wx', 0o600);
    staged = temp;
    await encode(job, fd.createWriteStream({ flush: true }));
    await inspectZip(staged, job);
    const stat = await regular(staged);
    // Atomic publication without replacing an existing ZIP, including a
    // competing writer that finished while this archive was being verified.
    await fs.link(staged, final);
    return { name: job.name, slotId: job.slotId, createdAt: job.createdAt, size: stat.size, files: job.files };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError('Unable to write or verify the private ZIP archive.');
  } finally {
    if (staged) await fs.unlink(staged).catch(() => { throw new BackupError('Private ZIP staging cleanup failed.'); });
  }
}

module.exports = { writeZip, listLegacy };
