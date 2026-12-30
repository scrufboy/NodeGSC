'use strict';

// The main process supplies a native folder selection and a trusted catalogue
// row. Hold the instance lock throughout. The selected game must be offline.
// Only read regular files. Never launch an executable or interpret a script.
const fs = require('node:fs/promises');
const { constants, createWriteStream } = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { markStock, distribute } = require('./storage');

class ImportError extends Error {
  constructor(message) { super(message); this.expose = true; }
}
const check = (ok, message) => { if (!ok) throw new ImportError(message); };
const unsafe = 'Choose a local game folder without links, shared files or special paths.';
const changed = 'The selected files changed. Stop all writers before importing.';
const reserved = /^(?:\.lwc(?:[.-]|$)|.*-steam\.receipt$|join\.protected$|mod-links\.protected$|discord-(?:alerts|control)\.dat$)/i;
const invalid = /[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;
const stat = file => fs.lstat(file, { bigint: true });
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
const sameVersion = (a, b) => sameFile(a, b) && a.size === b.size &&
  a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && a.nlink === b.nlink;

async function local(input) {
  check(typeof input === 'string' && path.isAbsolute(input) && !/^[\\/]{2}/.test(input) &&
    !input.split(/[\\/]/).includes('..'), unsafe);
  const base = path.resolve(input);
  let cursor = path.parse(base).root;
  check(base !== cursor && !cursor.startsWith('\\\\'), unsafe);
  for (const name of base.slice(cursor.length).split(path.sep)) {
    check(!invalid.test(name), unsafe);
    cursor = path.join(cursor, name);
    check((await stat(cursor)).isDirectory(), unsafe);
  }
  check(!path.relative(await fs.realpath(base), base), unsafe);
  return base;
}

function separate(a, b) {
  const rel = path.relative(a, b);
  return path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep);
}

async function emptyTarget(root, requireEmptyData) {
  const names = await fs.readdir(root);
  check(!names.some(name => /^\.lwc-(process\.lock|switch)$/i.test(name)),
    'Check process and storage locks before importing.');
  const game = path.join(root, 'game');
  check((await stat(game)).isDirectory() && !(await fs.readdir(game)).length,
    'Import requires an empty game directory in a new instance.');
  if (requireEmptyData) {
    const data = path.join(root, 'data');
    check((await stat(data)).isDirectory() && !(await fs.readdir(data)).length,
      'Import requires an empty data directory in a new instance.');
  }
}

async function copy(source, destination, before) {
  check(before.isFile() && before.nlink === 1n, unsafe);
  const file = await fs.open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await file.stat({ bigint: true });
    check(opened.isFile() && sameVersion(before, opened), changed);
    const hash = createHash('sha256');
    const stream = file.createReadStream({ autoClose: false });
    stream.on('data', bytes => hash.update(bytes));
    await pipeline(stream, createWriteStream(destination, {
      flags: 'wx', mode: 0o600 | Number(before.mode & 0o111n), flush: true,
    }));
    check(sameVersion(before, await file.stat({ bigint: true })), changed);
    await fs.utimes(destination, Number(before.atimeMs) / 1000, Number(before.mtimeMs) / 1000);
    return hash.digest('hex');
  } finally { await file.close(); }
}

async function copyTree(source, destination) {
  const observed = new Map();
  const hashes = new Map();
  async function walk(dir, into, relative, before) {
    observed.set(dir, before);
    const names = await fs.readdir(dir);
    check(new Set(names.map(n => n.toLowerCase())).size === names.length, unsafe);
    for (const name of names) {
      check(!invalid.test(name), unsafe);
      check(!reserved.test(name), 'Choose the original game folder without manager files or receipts.');
      const src = path.join(dir, name), dst = path.join(into, name);
      const key = relative ? relative + '/' + name : name;
      const info = await stat(src);
      if (info.isDirectory()) {
        await fs.mkdir(dst, { mode: 0o700 });
        await walk(src, dst, key, info);
      } else {
        observed.set(src, info);
        hashes.set(key, await copy(src, dst, info));
      }
    }
    check(sameVersion(before, await stat(dir)), changed);
  }
  await walk(source, destination, '', await stat(source));
  return {
    verify(entries) {
      check(entries.length === hashes.size && entries.every(e => hashes.get(e.path) === e.sha256),
        'Game folder copy failed integrity verification.');
    },
    async unchanged() {
      // Parents precede children. Stop before descending into a replaced tree.
      for (const [file, before] of observed) check(sameVersion(before, await stat(file)), changed);
    },
  };
}

function nuclearDawn(profile) {
  return profile?.folderFallback === true && profile.id === 'nucleardawn' &&
    profile.code === 'NuclearDawn' && profile.appId === 111710 && profile.family === 'source' &&
    profile.executable?.win32 === 'ndsrv.exe' && profile.storage === 'installation';
}

async function stageImport({ root, folder, profile, progress, validate, branch }) {
  const fallback = nuclearDawn(profile);
  check((profile?.manual === true || (fallback && branch === '')) && profile.storage === 'installation' &&
    typeof profile.id === 'string' && profile.id && typeof validate === 'function',
    'Select a supported local game profile with a validation rule.');
  const id = profile.id;
  const notify = message => {
    try { Promise.resolve(progress?.(message)).catch(() => {}); } catch { /* Advisory only. */ }
  };
  const target = await local(root);
  const source = await local(folder);
  check(separate(target, source) && separate(source, target),
    'Choose a game folder separate from the managed instance.');
  await emptyTarget(target, fallback);
  const parent = path.dirname(target);
  const stage = await fs.mkdtemp(path.join(parent, '.lwc-install-'));
  const identity = await stat(stage);
  try {
    const destination = path.join(stage, 'game');
    await fs.mkdir(destination, { mode: 0o700 });
    notify('Copying the selected game folder.');
    const tree = await copyTree(source, destination);
    notify('Verifying the private copy.');
    await markStock(stage, { profile: id, async validate(entries) {
      tree.verify(entries);
      if (fallback) {
        // Nuclear Dawn shares content with the retail game. A manually
        // selected copy must contain only the dedicated root launcher.
        check(require('./source-games').complete(destination, profile) &&
          entries.some(e => e.path === 'ndsrv.exe') &&
          !entries.some(e => (/^[^/]+\.exe$/i.test(e.path) && e.path !== 'ndsrv.exe') ||
            /^nucleardawn\/bin\/client\.dll$/i.test(e.path)),
          'Choose a dedicated Nuclear Dawn server with ndsrv.exe as the only root program, the x86 engine, server DLL and downtown map. Client folders are unsupported.');
      }
      check(await validate(destination, profile) === true, 'The selected folder failed game validation.');
    } });
    // Unrecognized IDs must never fall back to a shareable stock transfer.
    const marker = JSON.parse(await fs.readFile(path.join(destination, '.lwc-stock.json'), 'utf8'));
    check(marker.version === 2 && marker.state === 'staged' && marker.layout === 'installation' &&
      marker.profile === id, 'The selected profile does not support full installation imports.');
    await tree.unchanged();
    await emptyTarget(target, fallback);
    notify('Installing the verified copy.');
    return await distribute(stage, target, { profile: id });
  } finally {
    check(path.dirname(stage) === parent && path.basename(stage).startsWith('.lwc-install-') &&
      await local(stage) === stage && sameFile(identity, await stat(stage)),
      'The import staging directory changed. Check storage before retrying.');
    await fs.rm(stage, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function importFolder(input) {
  try { return await stageImport(input); }
  catch (error) {
    if (error instanceof ImportError) throw error;
    // Filesystem, validator and storage errors can include local paths.
    throw new ImportError('Could not verify or install this folder. Check the game files, access and disk space.');
  }
}

module.exports = { importFolder, nuclearDawn };
