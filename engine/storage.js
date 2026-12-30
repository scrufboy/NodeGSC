'use strict';

// Private instance roots only. The manager must hold the instance locks, stop
// all writers, and keep game/, data/ and backups/ on one local filesystem.
// No user-supplied paths or shell commands. Preserve file bytes, empty folders,
// timestamps and executable bits. NTFS ACLs, alternate streams and links are
// outside the supported data model. Manifests detect damage, not a malicious
// writer with access to the service account.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const STOCK = '.lwc-stock.json';
const SWITCH = '.lwc-switch';
const META_LIMIT = 64 * 1024 * 1024;
const SNAPSHOT = /^\d{17}-[A-Za-z0-9_-]{43}$/;
const PRIVATE = { mode: 0o700 };
const digest = bytes => createHash('sha256').update(bytes).digest('base64url');
const stamp = iso => iso.replace(/\D/g, '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function check(ok, message) {
  if (!ok) throw new Error(message);
}

async function inspect(file) {
  const stat = await fs.lstat(file, { bigint: true });
  check(stat.isDirectory() || (stat.isFile() && stat.nlink === 1n),
    'Storage refuses links, shared files and special devices.');
  return stat;
}

async function folder(dir, create = false) {
  if (create) {
    try { await fs.mkdir(dir, PRIVATE); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  check((await inspect(dir)).isDirectory(), 'Expected a storage directory.');
  return dir;
}

async function rootPath(root) {
  check(typeof root === 'string' && path.isAbsolute(root), 'An absolute instance root is required.');
  const base = path.resolve(root);
  const drive = path.parse(base).root;
  check(base !== drive && !base.startsWith('\\\\'), 'Use a dedicated local instance directory.');
  let dir = drive;
  for (const name of base.slice(drive.length).split(path.sep)) {
    dir = await folder(path.join(dir, name));
  }
  const canonical = await fs.realpath(dir);
  check(path.relative(canonical, base) === '', 'Storage root cannot use aliases.');
  return canonical;
}

async function offline(root) {
  const base = await rootPath(root);
  for (const marker of ['.lwc-process.lock', SWITCH]) {
    try { await fs.lstat(path.join(base, marker)); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    throw new Error('Storage locked. Verify process ownership and recovery state first.');
  }
  return base;
}

// Walk actual directory entries only. Manifest strings never become path arguments.
function legalName(name) {
  return !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
}

async function handleFile(file, read) {
  const stat = await inspect(file);
  check(stat.isFile(), 'Expected a single regular file.');
  const fd = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await fd.stat({ bigint: true });
    check(opened.ino === stat.ino && opened.dev === stat.dev, 'File changed while opening.');
    const result = await read(fd, stat);
    const after = await fd.stat({ bigint: true });
    check(after.size === stat.size && after.mtimeNs === stat.mtimeNs,
      'File changed during operation. Stop all writers first.');
    return result;
  } finally {
    await fd.close();
  }
}

async function metadata(file) {
  return handleFile(file, (fd, stat) => {
    check(stat.size <= META_LIMIT, 'Manifest is too large.');
    return fd.readFile('utf8');
  });
}

async function writeManifest(file, raw) {
  check(Buffer.byteLength(raw) <= META_LIMIT, 'Manifest is too large.');
  await fs.writeFile(file, raw, { flag: 'wx', mode: 0o600, flush: true });
}

// No extra walk to estimate totals. Count streamed bytes, including a large
// file still in flight, and only count a file after its identity checks pass.
function scanProgress(progress) {
  if (typeof progress !== 'function') return;
  let bytes = 0, files = 0, next = performance.now() + 500;
  function publish(final = false) {
    const now = performance.now();
    if (!final && now < next) return;
    next = now + 500;
    try { Promise.resolve(progress({ files, bytes })).catch(() => {}); }
    catch { /* Notifications cannot change the verification result. */ }
  }
  return {
    read(length) { bytes += length; publish(); },
    checked() { files++; },
    finish() { publish(true); },
  };
}

async function hashFile(file, meter) {
  return handleFile(file, async (fd, stat) => {
    const hash = createHash('sha256');
    // At most four readers per scan. Avoid large buffers for small assets.
    const highWaterMark = stat.size >= 1048576n ? 1024 * 1024 : Math.max(1, Math.min(65536, Number(stat.size)));
    for await (const chunk of fd.createReadStream({ autoClose: false, highWaterMark })) {
      hash.update(chunk);
      meter?.read(chunk.length);
    }
    return hash.digest('hex');
  });
}

async function copyFile(file, to, stat) {
  await fs.copyFile(file, to, constants.COPYFILE_EXCL);
  await fs.utimes(to, Number(stat.atimeMs) / 1000, Number(stat.mtimeMs) / 1000);
}

// Deterministic pre-order, independent of locale. Paths are relative to base.
async function scan(base, { into, include = () => true, skipMarker = false, progress } = {}) {
  const entries = [];
  const meter = scanProgress(progress);
  async function walk(dir, rel) {
    const names = (await fs.readdir(dir)).sort();
    check(new Set(names.map(name => name.toLowerCase())).size === names.length,
      'Storage refuses paths that differ only in case.');
    // Work on at most four siblings at a time. Wait for all writes in the
    // batch before descending into any subdirectory or unwinding to cleanup.
    // Consume results in name order to keep existing manifest hashes stable.
    const width = 4;
    for (let i=0; i<names.length; i+=width) {
      const results = await Promise.allSettled(names.slice(i,i+width).map(async name => {
        check(legalName(name), 'Unsafe storage entry name.');
        const src = path.join(dir, name);
        const key = rel ? rel + '/' + name : name;
        const stat = await inspect(src);
        if (skipMarker && key.toLowerCase() === STOCK) {
          check(key === STOCK && stat.isFile(), 'Invalid stock marker.');
          return;
        }
        if (stat.isDirectory()) return { path: key, dir: true };
        if (!include(key)) return;
        if (into) await copyFile(src, path.join(into, key), stat);
        const sha256 = await hashFile(src, meter);
        meter?.checked();
        return { path: key, size: Number(stat.size), sha256 };
      }));
      const failure = results.find(result=>result.status==='rejected');
      if (failure) throw failure.reason;
      for (const {value} of results) {
        if (!value) continue;
        entries.push(value);
        if (value.dir) {
          if (into) await fs.mkdir(path.join(into,value.path), PRIVATE);
          await walk(path.join(base,value.path),value.path);
        }
      }
    }
  }
  await walk(await folder(base), '');
  meter?.finish();
  return entries;
}

function totals(entries) {
  const files = entries.filter(e => !e.dir);
  return { files: files.length, size: files.reduce((sum, file) => sum + file.size, 0) };
}

// Only reviewed game definitions may select a whole installation. Resolve
// lazily so that game adapters can use storage without a module-load cycle.
function saveLayout(game) {
  if (game === 'unturned') return 'unturned';
  if (game && game !== 'practice' &&
      [...require('./games').profiles,...require('./plugin-games').definitions].find(p => p.id === game)?.storage === 'installation') return 'installation';
  return 'data';
}

// The initial inventory can include operator files. Its digest records the
// original import only. Nothing in this layout is reusable distribution stock.
// A snapshot has its own manifest of the actual (possibly modified) tree.
function installationMarker(profile, state, initialDigest) {
  const record = { version: 2, layout: 'installation', profile, state, initialDigest };
  return JSON.stringify({ ...record, checksum: digest(JSON.stringify(record)) });
}

async function installationIdentity(dir, profile, state, entries) {
  const raw = await metadata(path.join(dir, STOCK));
  const { initialDigest } = JSON.parse(raw);
  check(typeof initialDigest === 'string' && /^[A-Za-z0-9_-]{43}$/.test(initialDigest) &&
    raw === installationMarker(profile, state, initialDigest),
    'Installation manifest is invalid or belongs to a different profile.');
  if (entries) {
    const marker = entries.find(e => e.path === STOCK);
    check(marker?.sha256 === createHash('sha256').update(raw).digest('hex'),
      'Installation manifest failed snapshot verification.');
  }
  return initialDigest;
}

async function saveTree(base, game) {
  const layout = saveLayout(game);
  if (layout === 'data') return { layout, data: await folder(path.join(base, 'data')) };
  const install = await folder(path.join(base, 'game'));
  if (layout === 'installation') {
    await installationIdentity(install, game, 'installed');
    return { layout, data: install };
  }
  const exe = process.platform === 'win32' ? 'Unturned.exe' : 'Unturned_Headless.x86_64';
  check((await inspect(path.join(install, exe))).isFile(), 'Unturned installation is incomplete.');
  return { layout, data: await folder(path.join(install, 'Servers'), true) };
}

async function snapshot(base, game) {
  const { layout, data } = await saveTree(base, game);
  const home = await folder(path.join(base, 'backups'), true);
  const staging = await fs.mkdtemp(path.join(home, '.partial-'));
  try {
    const into = await folder(path.join(staging, 'data'), true);
    const entries = await scan(data, { into });
    check(same(entries, await scan(into)), 'Snapshot verification failed.');
    const profile = layout === 'installation' ? game : undefined;
    if (profile) await installationIdentity(into, profile, 'installed', entries);
    const createdAt = new Date().toISOString();
    const manifest = JSON.stringify({ version: 1, id: randomUUID(), createdAt, layout, profile, entries });
    const name = stamp(createdAt) + '-' + digest(manifest);
    await writeManifest(path.join(staging, 'manifest.json'), manifest);
    await fs.rename(staging, path.join(home, name));
    return { name, createdAt, ...totals(entries), ...(profile ? { profile } : {}) };
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

async function readBackup(home, name) {
  check(typeof name === 'string' && SNAPSHOT.test(name), 'Invalid backup identifier.');
  const dir = await folder(path.join(home, name));
  const raw = await metadata(path.join(dir, 'manifest.json'));
  check(digest(raw) === name.slice(18), 'Backup manifest checksum mismatch.');
  const { version, createdAt, entries, layout = 'data', profile } = JSON.parse(raw);
  check(version === 1 && ['data', 'unturned', 'installation'].includes(layout) &&
    stamp(createdAt) === name.slice(0, 17) && Array.isArray(entries),
    'Invalid backup manifest.');
  if (layout === 'installation') {
    check(typeof profile === 'string' && saveLayout(profile) === layout, 'Invalid backup profile.');
    await installationIdentity(await folder(path.join(dir, 'data')), profile, 'installed', entries);
  } else check(profile === undefined, 'Invalid backup profile.');
  return { dir, entries, layout, info: { name, createdAt, ...totals(entries), ...(profile ? { profile } : {}) } };
}

async function listBackups(root, game) {
  const base = await rootPath(root);
  const home = path.join(base, 'backups');
  try { await folder(home); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const list = [];
  for (const name of (await fs.readdir(home)).filter(n => SNAPSHOT.test(n)).sort().reverse()) {
    // A single damaged snapshot must not hide the other recovery points.
    // This is a metadata check. Restore separately verifies every file.
    try {
      const { dir, info, layout } = await readBackup(home, name);
      if (game !== undefined) check(layout === saveLayout(game) &&
        (layout !== 'installation' || info.profile === game), 'Incompatible save layout or profile.');
      await folder(path.join(dir, 'data'));
      list.push(info);
    } catch {
      list.push({ name, invalid: true });
    }
  }
  return list;
}

// Windows file scanners can briefly hold a just-read tree open. Only retry
// a sharing error while ownership and both directory identities still match.
async function renameTree(base,src,dst){
  const work=path.join(base,SWITCH);
  const original=await inspect(src);
  const marker=await inspect(work);
  const sameDir=(a,b)=>a.isDirectory()&&b.isDirectory()&&a.dev===b.dev&&a.ino===b.ino;
  const pauses=[125,250,500,1000,2000,3000];
  for(let attempt=0;;attempt++){
    if(attempt){
      await new Promise(resolve=>setTimeout(resolve,pauses[attempt-1]));
      await rootPath(base);
      check(sameDir(marker,await inspect(work))&&sameDir(original,await inspect(src)),
        'Storage switch identity changed.');
      for(const item of [dst,path.join(base,'.lwc-process.lock')]){
        try{await fs.lstat(item);}catch(e){if(e.code==='ENOENT')continue;throw e;}
        throw Error('Storage switch blocked by a new target or process lock.');
      }
    }
    try{await fs.rename(src,dst);return;}
    catch(e){
      if(process.platform!=='win32'||!['EBUSY','EACCES','EPERM'].includes(e.code))throw e;
      if(attempt===pauses.length)throw Error('Storage switch blocked by a persistent file lock.',{cause:e});
    }
  }
}

// Windows cannot atomically replace a nonempty directory in one rename.
// Each rename is atomic. Roll back on a failed second rename. Leave the
// switch marker and trees intact if recovery itself fails or power is lost.
// Never start a server with this marker present until manually reconciled.
async function replaceTree(base, kind, prepare, beforePublish) {
  const target = await folder(path.join(base, kind));
  const work = path.join(base, SWITCH);
  const next = path.join(work, 'next');
  const previous = path.join(work, 'previous');
  await fs.mkdir(work, PRIVATE);
  let safeToClean = true;
  try {
    await fs.mkdir(next, PRIVATE);
    const result = await prepare(target, next);
    await renameTree(base, target, previous);
    safeToClean = false;
    try {
      if (beforePublish) await beforePublish(previous, next);
      await renameTree(base, next, target);
    }
    catch (error) {
      await renameTree(base, previous, target);
      safeToClean = true;
      throw error;
    }
    safeToClean = true;
    return result;
  } finally {
    if (safeToClean) await fs.rm(work, { recursive: true, force: true, maxRetries: 2 });
  }
}

async function backup(root, game) {
  return snapshot(await offline(root), game);
}

async function restore(root, name, game) {
  const base = await offline(root);
  const home = await folder(path.join(base, 'backups'));
  const { dir, entries, info, layout } = await readBackup(home, name);
  // Reject a mismatch before saveTree can create an empty Servers directory.
  check(layout === saveLayout(game), 'Backup belongs to a different save layout.');
  if (layout === 'installation') check(info.profile === game, 'Backup belongs to a different game profile.');
  const tree = await saveTree(base, game);
  return replaceTree(base, path.relative(base, tree.data), async (_, into) => {
    const copied = await scan(path.join(dir, 'data'), { into });
    check(same(entries, copied) && same(entries, await scan(into)),
      'Backup contents failed integrity verification.');
    const safety = await snapshot(base, game);
    return { ...info, safety };
  });
}

// Only mark a clean, trusted installation before any customisations. Private
// configs, world data and mods belong under data/. Unknown files are never
// promoted into the stock set during distribution, even inside game/.
function isFactoryDefault(key) {
  // Install-only. A changed default must never become another server's data.
  return /^(steam_appid\.txt|projectzomboid(?:32|64)?\.json|(?:[a-z0-9_-]+\.)?defaults?\.(?:cfg|ini|json|properties))$/i.test(key);
}

function isStockPath(key, unturned = false) {
  // A Windows mod bootstrap belongs to one instance and must never be
  // transferred as vendor stock, even when a staging tree contains one.
  if (/^winhttp\.dll$/i.test(key)) return false;
  if (/^servers(?:\/|$)/i.test(key)) return false;
  if (/(^|\/)(?:\.|bepinex|doorstop|(?:mods?|oxide|umod|workshop|saves?|saved|worlds(?:_local)?|userdata|steamapps|cache|logs?|backups?|secrets?)(?:[._/ -]|$))/i.test(key)) return false;
  // Directories from a clean U3DS depot contain Unity native plugins,
  // localization, map settings and bundle manifests. User state, including
  // per-server Workshop content, lives exclusively in Servers/.
  if (unturned && /^(?:Unturned(?:_Headless)?_Data|Bundles|Maps|Localization|MonoBleedingEdge)\//i.test(key)) {
    return !/(?:^|\/)(?:settings|users?|owner|private|secrets?|passwords?|tokens?)(?:[._/ -]|$)/i.test(key)
      && !/\.(?:log|env|key|pem|db|sqlite3?|sav|pfx|bak|old|bat|cmd|ps1|sh)$/i.test(key);
  }
  // Project Zomboid's clean depot includes XML animation definitions in
  // actiongroups/player, Lua translations, nested text scripts and static
  // world_X_Y.lotpack map tiles. They are inputs to the engine. A private
  // save or configuration is never eligible merely because it is in media/.
  if (/^media\//i.test(key)) {
    if (/(^|\/)(?:private|personal|owner|users?|configs?|settings|profiles?|plugins?)(?:[._/ -]|$)/i.test(key)
      || /(^|[._/ -])(?:credentials?|passwords?|secrets?|tokens?|api[_-]?key)(?:[._/ -]|$)/i.test(key)) return false;
    if (/^media\/maps\/(?:[^/]+\/)+world_\d+_\d+\.lotpack$/i.test(key)) return true;
    if (/^media\/(?:scripts|lua|maps)\/.+\.(?:txt|json|xml|lua)$/i.test(key)) return true;
    if (/\.xml$/i.test(key)) return true;
  }
  if (/(^|\/)world(?:_local)?(?:[._/ -]|$)/i.test(key)) return false;
  // These vendor trees contain required Unity native plugins, boot.config,
  // runtime JSON and JRE defaults. Only include entries from a clean install.
  if (/^(valheim_server_Data|jre(?:32|64)?)\//i.test(key) || isFactoryDefault(key)) return true;
  return !/(^|\/)(?:plugins?|configs?|settings|profiles?|players?)(?:[._/ -]|$)/i.test(key)
    && !/\.(cfg|conf|config|ini|json5?|ya?ml|toml|xml|txt|db|sqlite3?|fwl|sav[e]?|log|env|key|pem|pfx|bat|cmd|ps1|sh|vdf|acf|properties|bak|old)$/i.test(key);
}

async function writeStock(game, entries) {
  const data = JSON.stringify(entries);
  await writeManifest(path.join(game, STOCK),
    JSON.stringify({ version: 1, entries, checksum: digest(data) }));
}

async function markStock(root, { validate, profile, progress } = {}) {
  const base = await offline(root);
  const game = await folder(path.join(base, 'game'));
  if (saveLayout(profile) === 'installation') {
    check(isInstallStage(base), 'A fresh installation stage is required.');
    const entries = await scan(game, { progress });
    check(!entries.some(e => e.path.toLowerCase() === STOCK), 'Unexpected installation stock marker.');
    const files = entries.filter(e => !e.dir);
    check(files.some(e => e.size > 0), 'No installation files found.');
    const initial = digest(JSON.stringify(entries));
    if (validate) await validate(files);
    await writeManifest(path.join(game, STOCK), installationMarker(profile, 'staged', initial));
    return totals(files);
  }
  const entries = (await scan(game, { include: key => isStockPath(key, profile === 'unturned'), progress })).filter(e => !e.dir);
  check(entries.some(e => !isFactoryDefault(e.path)), 'No distributable game files found.');
  // Check the exact set that will be copied, before publishing a stock marker.
  if (validate) await validate(entries);
  await writeStock(game, entries);
  return totals(entries);
}

async function stock(game, allowEmpty = false) {
  if (allowEmpty && !(await fs.readdir(game)).length) return [];
  let raw;
  try { raw = await metadata(path.join(game, STOCK)); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('No trusted stock manifest for game files.');
    throw error;
  }
  const { version, entries, checksum } = JSON.parse(raw);
  const unturned = Array.isArray(entries) && entries.some(e =>
    e?.path === 'Unturned.exe' || e?.path === 'Unturned_Headless.x86_64');
  check(version === 1 && Array.isArray(entries) && entries.length > 0
    && checksum === digest(JSON.stringify(entries))
    && entries.every(e => !e.dir && typeof e.path === 'string' && isStockPath(e.path, unturned)),
    'Invalid stock manifest.');
  return entries;
}

function verifyStock(expected, current) {
  const entries = new Map(current.map(e => [e.path, e]));
  check(expected.every(e => same(e, entries.get(e.path))),
    'Game files differ from trusted stock. Distribution cancelled.');
}

function isInstallStage(root) {
  return /^\.lwc-install-[a-z0-9_-]+$/i.test(path.basename(root));
}

// Consume only a fresh private copy. Ordinary distribution preserves its source.
async function adoptSteamStage(stage, root, profile, { progress } = {}) {
  const def = [...require('./games').profiles,...require('./plugin-games').definitions].find(p => p.id === profile);
  check(def?.storage === 'installation' && !def.manual && def.appId,
    'A whole-installation Steam profile is required.');
  return publishStage(stage, root, profile, progress);
}

// Importers own a private sibling directory created with mkdtemp. Never move
// the selected folder. Pin that temporary directory through the transition.
async function adoptImportStage(stage, root, profile, identity) {
  const def = [...require('./games').profiles,...require('./plugin-games').definitions].find(p => p.id === profile);
  check(def?.storage === 'installation' && (def.manual === true ||
    (profile === 'nucleardawn' && def.appId === 111710 && def.folderFallback === true)),
    'A folder import profile is required.');
  check(identity?.isDirectory?.() && typeof identity.ino === 'bigint' && typeof identity.dev === 'bigint',
    'Missing import stage identity.');
  return publishStage(stage, root, profile, undefined, identity);
}

async function publishStage(stage, root, profile, progress, identity) {
  const from = await offline(stage);
  const to = await offline(root);
  check(isInstallStage(from) && !isInstallStage(to) && path.dirname(from) === path.dirname(to),
    'Installation requires a sibling staging directory.');
  const source = await folder(path.join(from, 'game'));
  const initial = await installationIdentity(source, profile, 'staged');
  const sourceId = await inspect(source);
  const targetId = await inspect(path.join(to, 'game'));
  const sameDirectory = (a, b) => a.isDirectory() && b.isDirectory() && a.dev === b.dev && a.ino === b.ino;
  const checkStage = async () => {
    if (identity) check(sameDirectory(identity, await inspect(from)), 'Import stage changed.');
  };
  await checkStage();
  async function vacant(target) {
    await rootPath(to);
    check(sameDirectory(targetId, await inspect(target)) && !(await fs.readdir(target)).length,
      'Installation requires an empty, unchanged game directory.');
    try { await fs.lstat(path.join(to, '.lwc-process.lock')); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    throw Error('Storage locked. Check process ownership before installing.');
  }
  return replaceTree(to, 'game', async (target, next) => {
    await vacant(target);
    await offline(from);
    await checkStage();
    check(sameDirectory(sourceId, await inspect(source)), 'Installation stage changed.');
    await fs.rmdir(next); // Only the empty directory just created by replaceTree.
    await renameTree(to, source, next);
    check(sameDirectory(sourceId, await inspect(next)), 'Moved installation changed.');
    // Rehash in its new location, including defaults, receipts and empty
    // directories. A changed marker cannot replace the pinned inventory.
    const entries = await scan(next, { skipMarker: true, progress });
    check(digest(JSON.stringify(entries)) === initial &&
      await installationIdentity(next, profile, 'staged') === initial,
      'Installation files differ from their verified inventory.');
    const marker = path.join(next, STOCK);
    await fs.unlink(marker);
    await writeManifest(marker, installationMarker(profile, 'installed', initial));
    await vacant(target);
    return totals(entries);
  }, async (previous, next) => {
    // Recheck after moving the empty target. A late writer or process lock
    // requires rollback before the verified files become visible.
    await vacant(previous);
    check(sameDirectory(sourceId, await inspect(next)) &&
      await installationIdentity(next, profile, 'installed') === initial,
      'Installed game identity changed.');
  });
}

async function firstInstallation(from, to, source, profile) {
  check(isInstallStage(from) && !isInstallStage(to) && path.dirname(from) === path.dirname(to),
    'Installation requires a sibling staging directory.');
  const initial = await installationIdentity(source, profile, 'staged');
  return replaceTree(to, 'game', async (target, into) => {
    check(!(await fs.readdir(target)).length, 'Installation requires an empty game directory.');
    // Copy every relative file and empty folder, including launch scripts,
    // optional Steam receipt, game defaults, maps and operator configurations.
    const entries = await scan(source, { into, skipMarker: true });
    check(digest(JSON.stringify(entries)) === initial && same(entries, await scan(into)),
      'Installation files differ from their verified inventory.');
    await writeManifest(path.join(into, STOCK), installationMarker(profile, 'installed', initial));
    await installationIdentity(into, profile, 'installed');
    check(!(await fs.readdir(target)).length, 'The installation target changed.');
    return totals(entries);
  });
}

async function distribute(sourceRoot, targetRoot, { profile } = {}) {
  const from = await offline(sourceRoot);
  const to = await offline(targetRoot);
  const inside = (a, b) => {
    const rel = path.relative(a, b);
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
  };
  check(!inside(from, to) && !inside(to, from), 'Choose disjoint source and target instances.');
  const source = await folder(path.join(from, 'game'));
  if (saveLayout(profile) === 'installation') return firstInstallation(from, to, source, profile);
  const trusted = await stock(source);
  const allowed = new Map(trusted.map(e => [e.path, e]));
  const files = (await scan(source, { include: key => allowed.has(key), skipMarker: true }))
    .filter(e => !e.dir && (!isFactoryDefault(e.path) || same(e, allowed.get(e.path))));
  const required = entries => entries.filter(e => !isFactoryDefault(e.path));
  verifyStock(required(trusted), files);
  return replaceTree(to, 'game', async (target, into) => {
    const prior = await stock(target, true);
    const current = await scan(target, { into, skipMarker: true });
    verifyStock(required(prior), current);
    const expected = new Map(current.filter(e => !e.dir).map(e => [e.path, e]));
    const originals = new Map(prior.map(e => [e.path, e]));
    const changed = [];
    for (const file of files) {
      const key = file.path; // Only the freshly scanned path, never the manifest string.
      if (prior.length && isFactoryDefault(key)) continue;
      check(!expected.has(key) || originals.has(key), 'Update conflicts with a local file.');
      if (same(file, originals.get(key))) continue;
      const src = path.join(source, key);
      const dst = path.join(into, key);
      await fs.mkdir(path.dirname(dst), { ...PRIVATE, recursive: true });
      if (originals.has(key)) await fs.unlink(dst); // Only the verified staged copy.
      await copyFile(src, dst, await inspect(src));
      expected.set(key, file);
      originals.set(key, file);
      changed.push(file);
    }
    const verified = await scan(into);
    verifyStock([...expected.values()], verified);
    await writeStock(into, [...originals.values()]);
    return totals(changed);
  });
}

module.exports = { backup, listBackups, restore, markStock, distribute, adoptSteamStage, adoptImportStage };
