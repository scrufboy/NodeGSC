'use strict';

// A separate, read-only preflight for a previously approved private copy.
// Only the launcher supplies the external manifest and its trust anchor.
// This has no fallback to a receipt or a digest from the copied tree.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { TextDecoder } = require('node:util');
const loader = require('./loader');

const required = ['valheim_server.exe', 'UnityPlayer.dll', 'winhttp.dll', 'doorstop_config.ini'];
const trees = ['BepInEx/plugins', 'BepInEx/patchers', 'BepInEx/core'];
const proxies = new Set([
  'version.dll', 'winmm.dll', 'doorstop.dll', 'dinput8.dll', 'bepinex.preloader.dll',
  'doorstop_config.ini.disabled', 'dobby.dll', 'melonloader', 'dxgi.dll', 'd3d9.dll',
  'd3d11.dll', 'dsound.dll', 'wininet.dll', 'xinput1_3.dll', 'opengl32.dll',
]);
const maxFiles = 65536;
const maxManifest = 16 * 1024 * 1024;
const hex = /^[0-9a-f]{64}$/;
function check(ok) { if (!ok) throw Error(); }
function part(name) {
  check(name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name) &&
    !/^(?:CON|NUL|PRN|AUX|COM[0-9¹²³]|LPT[0-9¹²³])(?:\.|$)/i.test(name));
}
function absolute(value) {
  check(typeof value === 'string' && path.isAbsolute(value) && path.resolve(value) === value &&
    !/^[/\\]{2}/.test(value) && value !== path.parse(value).root);
  for (const name of value.slice(path.parse(value).root.length).split(path.sep)) part(name);
}
function same(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.isDirectory() === b.isDirectory() &&
    (a.isDirectory() || (a.size === b.size && a.mtimeNs === b.mtimeNs &&
      a.ctimeNs === b.ctimeNs && b.isFile() && b.nlink === 1n));
}
async function plain(file, directory) {
  const info = await fs.lstat(file, { bigint: true });
  check(!info.isSymbolicLink() && (directory ? info.isDirectory() : info.isFile() && info.nlink === 1n));
  return info;
}
async function parents(dir) {
  let current = path.parse(dir).root, last;
  for (const name of dir.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, name);
    last = await plain(current, true);
  }
  check(!path.relative(dir, await fs.realpath(dir)));
  return last;
}
async function digest(file, before, expected, manifest = false) {
  const hash = createHash('sha256');
  const parts = [];
  if (manifest) check(before.size > 0n && before.size <= BigInt(maxManifest));
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    check(same(before, await handle.stat({ bigint: true })));
    let bytes = 0n;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += BigInt(chunk.length);
      check(bytes <= before.size);
      hash.update(chunk);
      if (manifest) parts.push(chunk);
    }
    check(bytes === before.size && hash.digest('hex') === expected &&
      same(before, await handle.stat({ bigint: true })) && same(before, await plain(file, false)));
    if (manifest) return Buffer.concat(parts);
  } finally { await handle.close(); }
}
function parse(bytes) {
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  check(doc?.schema === 1 && Object.keys(doc).length === 2 && Array.isArray(doc.files) &&
    doc.files.length <= maxFiles);
  const files = new Map(), names = new Set();
  for (const item of doc.files) {
    check(typeof item?.path === 'string' && Object.keys(item).length === 2 &&
      typeof item.sha256 === 'string' && hex.test(item.sha256));
    const pieces = item.path.split('/');
    check(pieces.length <= 32);
    pieces.forEach(part);
    const key = item.path.toLowerCase();
    check(!names.has(key));
    names.add(key);
    files.set(item.path, item.sha256);
  }
  for (const name of required) check(files.has(name));
  for (const dir of trees) check([...files.keys()].some(name => name.startsWith(dir + '/')));
  return files;
}

// Walk using actual directory names, never an unchecked manifest pathname.
// A second pass catches swaps or new unreviewed code during hashing.
async function inventory(game, files, previous) {
  let count = 0;
  const observed = new Map();
  const directories = new Map();
  async function walk(dir, rel, pinned, depth) {
    check(depth < 32);
    const before = await plain(dir, true);
    check(!path.relative(dir, await fs.realpath(dir)));
    if (previous?.directories.has(rel)) check(same(previous.directories.get(rel), before));
    directories.set(rel, before);
    const names = new Set();
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      part(entry.name);
      const name = entry.name.toLowerCase();
      check(++count <= maxFiles && !names.has(name) && !entry.isSymbolicLink());
      names.add(name);
      if (!rel) check(!proxies.has(name) && (!name.endsWith('.dll') || files.has(entry.name)));
      const key = rel ? rel + '/' + entry.name : entry.name;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(file, key, pinned || trees.includes(key), depth + 1);
      } else {
        check(entry.isFile());
        const info = await plain(file, false);
        if (!files.has(key)) {
          check(!pinned);
          continue;
        }
        if (required.includes(key)) check(info.size > 0n);
        if (previous) check(same(previous.observed.get(key), info));
        else await digest(file, info, files.get(key));
        observed.set(key, info);
      }
    }
    check(same(before, await plain(dir, true)));
  }
  await walk(game, '', false, 0);
  check(observed.size === files.size);
  return { observed, directories };
}

async function verifyCopy(root, manifestFile, manifestSha256) {
  try {
    absolute(root);
    absolute(manifestFile);
    const relative = path.relative(root, manifestFile);
    check(path.isAbsolute(relative) || relative.startsWith('..' + path.sep));
    check(typeof manifestSha256 === 'string' && hex.test(manifestSha256.toLowerCase()));
    const instance = await parents(root);
    const parent = path.dirname(manifestFile);
    await parents(parent);
    const manifest = await plain(manifestFile, false);
    const files = parse(await digest(manifestFile, manifest, manifestSha256.toLowerCase(), true));
    const game = path.join(root, 'game');
    const initial = await inventory(game, files);
    await loader.inspectServersideQoL(path.join(game, 'BepInEx'));
    await inventory(game, files, initial);
    await parents(parent);
    check(same(manifest, await plain(manifestFile, false)) && same(instance, await parents(root)));
    return true;
  } catch {
    throw Error('Valheim copy verification failed. Keep this copy stopped and review its approved files.');
  }
}

module.exports = { verifyCopy };
