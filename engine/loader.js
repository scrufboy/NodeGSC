'use strict';

// Optional Windows x64 installer. Only user-selected local files from a
// trusted BepInExPack_Valheim are eligible. This module never runs them.
// Structure and hashes detect wrong files or edits, not publisher identity.
const fs = require('node:fs/promises');
const path = require('node:path');
const { constants } = require('node:fs');
const { createHash } = require('node:crypto');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const MB = 1024 * 1024;
const marker = '.lwc-loader.json';
const work = '.lwc-switch';
const bootstrap = 'winhttp.dll';
const required = [
  '0Harmony.dll', 'BepInEx.dll', 'BepInEx.Preloader.dll', 'Mono.Cecil.dll',
  'MonoMod.RuntimeDetour.dll', 'MonoMod.Utils.dll',
];
const allowed = new Set([...required, 'BepInEx.Harmony.dll', '0Harmony20.dll',
  'HarmonyXInterop.dll', 'Mono.Cecil.Mdb.dll', 'Mono.Cecil.Pdb.dll', 'Mono.Cecil.Rocks.dll',
  'MonoMod.Backports.dll', 'MonoMod.ILHelpers.dll', 'MonoMod.Core.dll',
  'MonoMod.Iced.dll', 'MonoMod.RuntimeDetour.HookGen.dll', 'MonoMod.Utils.Cil.dll',
]);
const generated = {
  'doorstop_config.ini': [
    '[General]', 'enabled=true', 'target_assembly=BepInEx\\core\\BepInEx.Preloader.dll',
    'redirect_output_log=false', 'boot_config_override=', 'ignore_disable_switch=false',
    '[UnityMono]', 'dll_search_path_override=', 'debug_enabled=false', 'debug_suspend=false', '',
  ].join('\r\n'),
  'BepInEx/config/BepInEx.cfg': [
    '[Preloader.Entrypoint]', 'Assembly = UnityEngine.CoreModule.dll', 'Type = GameObject',
    'Method = .cctor', '', '[Logging.Console]', 'Enabled = false', '',
  ].join('\r\n'),
};

class LoaderError extends Error {
  constructor(message) { super(message); this.expose = true; }
}
const unavailable = 'Choose the local Windows BepInExPack_Valheim folder with winhttp.dll and BepInEx/core.';
const review = 'Loader files or the server changed. Review the profile again.';
const conflict = 'A loader, startup settings or unmanaged files already exist. Nothing was replaced.';
function check(value, reason = review) { if (!value) throw new LoaderError(reason); }
function clean(error) {
  return error instanceof LoaderError ? error : new LoaderError('Cannot verify the local loader. Check the folder and access permissions.');
}
async function stat(file) {
  try {
    const info = await fs.lstat(file, { bigint: true });
    check(!info.isSymbolicLink() && (info.isFile() || info.isDirectory()), 'Loader paths cannot use links or special files.');
    return info;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
async function directory(dir, optional = false) {
  const info = await stat(dir);
  if (!info && optional) return false;
  check(info?.isDirectory() && !path.relative(dir, await fs.realpath(dir)), 'Select an ordinary local directory without links.');
  return true;
}
async function absolute(dir) {
  check(typeof dir === 'string' && path.isAbsolute(dir) && dir === path.resolve(dir) && !dir.startsWith('\\\\'));
  let current = path.parse(dir).root;
  check(dir !== current);
  for (const name of dir.slice(current.length).split(path.sep)) {
    check(name && !/[<>:"|?*\x00-\x1f]|[. ]$/.test(name));
    current = path.join(current, name);
    await directory(current);
  }
}
async function read(file, source = false, limit = 16 * MB) {
  const initial = await stat(file);
  check(initial?.isFile() && (source || initial.nlink === 1n) && initial.size > 0n && initial.size <= BigInt(limit));
  // Gale may share source file bytes through a hard link. The destination
  // always gets a private file with a separate inode.
  const stable = s => s && s.ino === initial.ino && s.dev === initial.dev &&
    s.size === initial.size && s.mtimeNs === initial.mtimeNs && s.ctimeNs === initial.ctimeNs;
  const fd = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    check(stable(await fd.stat({ bigint: true })));
    const bytes = await fd.readFile();
    check(bytes.length === Number(initial.size) && stable(await fd.stat({ bigint: true })) && stable(await stat(file)));
    return bytes;
  } finally { await fd.close(); }
}
function checkDll(bytes, native) {
  const reason = native ? 'Select a Windows x64 Doorstop 4 loader.' : 'The BepInEx 5 managed library set is incomplete or incompatible.';
  check(bytes.length >= 512 && bytes.readUInt16LE(0) === 0x5a4d, reason);
  const pe = bytes.readUInt32LE(0x3c);
  check(pe >= 64 && pe + 264 <= bytes.length && bytes.readUInt32LE(pe) === 0x4550 &&
    (bytes.readUInt16LE(pe + 22) & 0x2000), reason);
  const machine = bytes.readUInt16LE(pe + 4);
  const plus = bytes.readUInt16LE(pe + 24) === 0x20b;
  check((plus && machine === 0x8664) || (!plus && bytes.readUInt16LE(pe + 24) === 0x10b && machine === 0x14c), reason);
  const cli = pe + 24 + (plus ? 112 : 96) + 14 * 8;
  if (native) {
    const supports = ['target_assembly', '--doorstop-target-assembly']
      .some(s => bytes.includes(s) || bytes.includes(Buffer.from(s, 'utf16le')));
    check(plus && !bytes.readUInt32LE(cli) && supports, reason);
  } else {
    check(bytes.readUInt32LE(cli) && bytes.readUInt32LE(cli + 4) >= 72 && bytes.includes('BSJB'), reason);
  }
}

// Optional, explicitly reviewed managed assemblies. Never import configuration,
// credentials, native binaries or the profile's startup scripts.
async function assemblies(bep) {
  const files = new Map();
  let bytes = 0;
  async function walk(dir, prefix, depth) {
    check(depth <= 8 && files.size <= 512, review);
    if (!await directory(dir, true)) return;
    for (const name of (await fs.readdir(dir)).sort()) {
      check(!/[<>:"|?*\x00-\x1f]|[. ]$/.test(name));
      const file = path.join(dir, name);
      const info = await stat(file);
      if (info.isDirectory()) await walk(file, prefix + name + '/', depth + 1);
      else if (/\.dll$/i.test(name)) {
        const data = await read(file, true, 64 * MB);
        checkDll(data, false);
        check((bytes += data.length) <= 256 * MB && files.size < 512);
        files.set(prefix + name, data);
      } else if (!/\.(?:json|md|txt|png|pdb|mdb|xml|disabled)$/i.test(name)) {
        throw new LoaderError('This profile contains unsupported files. Choose a dedicated server profile.');
      }
    }
  }
  for (const dir of ['plugins','patchers']) await walk(path.join(bep,dir), 'BepInEx/' + dir + '/', 0);
  return files;
}

async function sourceFiles(profile, includeAssemblies) {
  const direct = await stat(path.join(profile, bootstrap));
  const base = direct ? profile : path.join(profile, 'BepInExPack_Valheim');
  check(await directory(base, true), unavailable);
  const bep = path.join(base, 'BepInEx'), core = path.join(bep, 'core');
  check(await directory(bep, true) && await directory(core, true), unavailable);
  check((await stat(path.join(base, bootstrap)))?.isFile(), unavailable);
  const names = (await fs.readdir(core)).filter(name => /\.dll$/i.test(name)).sort();
  check(names.every(name => allowed.has(name)) && required.every(name => names.includes(name)), unavailable);
  const files = new Map();
  let size = 0;
  for (const name of names) {
    const bytes = await read(path.join(core, name), true);
    check((size += bytes.length) <= 64 * MB);
    checkDll(bytes, false);
    if (name === 'BepInEx.dll') {
      check(bytes.includes('BepInEx') && /\b5\.4\.\d+/.test(bytes.toString('utf16le')),
        'Only BepInEx 5.4 for Valheim is supported.');
    }
    files.set('BepInEx/core/' + name, bytes);
  }
  for (const [file, data] of Object.entries(generated)) files.set(file, Buffer.from(data));
  if (includeAssemblies) {
    const additions = await assemblies(bep);
    check(additions.size, "No managed plugin or patcher DLLs found.");
    for (const [file, data] of additions) files.set(file, data);
  }
  const loader = await read(path.join(base, bootstrap), true);
  checkDll(loader, true);
  files.set(bootstrap, loader);
  return files;
}
async function idle(root, switching = false) {
  check(!await stat(path.join(root, '.lwc-process.lock')) &&
    (switching || !await stat(path.join(root, work))), 'Stop the server and resolve outstanding operations first.');
}
const integrity = 'The managed loader changed. Keep the instance stopped and review its files.';
async function verifyInstalled(root, game, bep, core, known) {
  check(known?.schema === 2 && Array.isArray(known.libraries) &&
    known.libraries.length <= allowed.size, integrity);
  const hashes = new Map(known.libraries);
  check(hashes.size === known.libraries.length && required.every(name => hashes.has(name)), integrity);
  const files = (await fs.readdir(core)).filter(name => /\.dll$/i.test(name));
  check(files.length === hashes.size, integrity);
  for (const name of files) {
    check(allowed.has(name) && hashes.get(name) === sha(await read(path.join(core, name))), integrity);
  }
  check(sha(await read(path.join(game, bootstrap))) === known.bootstrap, integrity);
  check((await read(path.join(game, 'doorstop_config.ini'), false, 65536)).toString() ===
    generated['doorstop_config.ini'], integrity);
  // BepInEx writes defaults and comments on first run. Compare only the
  // three entry point settings, allowing formatting changes and other keys.
  const cfg = (await read(path.join(bep, 'config', 'BepInEx.cfg'), false, MB))
    .toString('utf8').replace(/^\uFEFF/, '');
  const found = new Map();
  let active = false;
  for (const raw of cfg.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) active = /^\[Preloader\.Entrypoint\]$/i.test(line);
    if (!active) continue;
    const match = /^(assembly|type|method)\s*=\s*(.*?)$/i.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    check(!found.has(key), integrity);
    found.set(key, match[2]);
  }
  check(found.get('assembly') === 'UnityEngine.CoreModule.dll' && found.get('type') === 'GameObject' &&
    found.get('method') === '.cctor', integrity);
  if (known.assemblies !== undefined) {
    check(Array.isArray(known.assemblies) && known.assemblies.length > 0, integrity);
    const actual = await assemblies(bep);
    check(JSON.stringify([...actual].map(([key, data]) => [key, sha(data)])) ===
      JSON.stringify(known.assemblies), integrity);
    return;
  }
  const patchers = path.join(bep, 'patchers');
  check(!await directory(patchers, true) || !(await fs.readdir(patchers)).length, integrity);
  check(await require('./mods').verifyManagedPlugins(root), integrity);
}
async function target(root, switching = false) {
  await absolute(root);
  await idle(root, switching);
  const game = path.join(root, 'game');
  await directory(game);
  const stock = JSON.parse((await read(path.join(game, '.lwc-stock.json'), false, 64 * MB)).toString());
  const exe = 'valheim_server.exe';
  check(stock.version === 1 && Array.isArray(stock.entries) &&
    createHash('sha256').update(JSON.stringify(stock.entries)).digest('base64url') === stock.checksum);
  const match = stock.entries.filter(entry => entry.path === exe);
  check(match.length === 1 && match[0].sha256 === sha(await read(path.join(game, exe), false, 64 * MB)),
    'Install a verified Windows Valheim server first.');
  const receipt = path.join(root, marker);
  const bep = path.join(game, 'BepInEx');
  const core = path.join(bep, 'core');
  const config = path.join(bep, 'config');
  const plugins = path.join(bep, 'plugins');
  const exists = await directory(bep, true);
  for (const file of ['version.dll', 'winmm.dll', 'doorstop.dll', 'dinput8.dll', 'BepInEx.Preloader.dll',
    'doorstop_config.ini.disabled', '.doorstop_version', 'dobby.dll', 'MelonLoader']) {
    check(!await stat(path.join(game, file)), conflict);
  }
  if (await stat(receipt)) {
    // Only a managed installation opts into this validation. Never rewrite
    // an existing file or expose its settings.
    const known = JSON.parse((await read(receipt, false, 65536)).toString());
    check(exists && await directory(core) && await directory(config), conflict);
    await verifyInstalled(root, game, bep, core, known);
    return { installed: true };
  }
  check(!await stat(path.join(game, bootstrap)) && !await stat(path.join(game, 'doorstop_config.ini')), conflict);
  if (exists) {
    check((await fs.readdir(bep)).every(name => name === 'plugins'), conflict);
    if (await directory(plugins, true) && (await fs.readdir(plugins)).length) {
      const { verifyManagedPlugins } = require('./mods');
      check(typeof verifyManagedPlugins === 'function' && await verifyManagedPlugins(root), conflict);
    }
  }
  const state = path.join(root, '.lwc-addons.json');
  const addons = await stat(state) ? sha(await read(state, false, 4 * MB)) : null;
  return { game, bep, core, config, receipt, exists, checksum: stock.checksum, addons };
}

async function inspect(root, profile, switching = false, includeAssemblies = false) {
  const dest = await target(root, switching);
  if (dest.installed) return { output: { available: false, installed: true, revision: null, files: 0, bytes: 0,
    reason: 'A managed loader is installed. Confirm startup in the server log.' } };
  await absolute(profile);
  check([path.relative(root, profile), path.relative(profile, root)].every(p =>
    path.isAbsolute(p) || p.startsWith('..' + path.sep)), 'Choose a profile outside the instance.');
  check(!includeAssemblies || !dest.exists, conflict);
  const files = await sourceFiles(profile, includeAssemblies);
  const hashes = [...files].map(([key, bytes]) => [key, sha(bytes)]);
  const revision = sha(JSON.stringify([root, profile, dest.checksum, dest.addons, hashes]));
  const assemblies = hashes.filter(([key]) => /^BepInEx\/(?:plugins|patchers)\//.test(key));
  const output = { available: true, installed: false, revision, files: files.size,
    assemblies: assemblies.map(([key]) => key),
    bytes: [...files.values()].reduce((n, bytes) => n + bytes.length, 0),
    reason: 'Only install a trusted loader. Its code and installed plugins run when the server starts.' };
  return { dest, files, output, assemblies };
}

async function preview({ root, profile, includeAssemblies }) {
  try { return (await inspect(root, profile, false, includeAssemblies === true)).output; }
  catch (error) {
    return { available: false, installed: false, revision: null, files: 0, bytes: 0, reason: clean(error).message };
  }
}

async function commit(root, profile, revision, includeAssemblies) {
  const lock = path.join(root, work);
  const dirs = [], created = [];
  let safe = false;
  await fs.mkdir(lock, { mode: 0o700 });
  async function create(file, bytes) {
    await idle(root, true);
    await directory(path.dirname(file));
    const fd = await fs.open(file, 'wx', 0o600);
    try {
      const identity = await fd.stat({ bigint: true });
      created.push({ file, identity, hash: sha(bytes) });
      await fd.writeFile(bytes);
      await fd.sync();
    } finally { await fd.close(); }
    check(sha(await read(file)) === sha(bytes));
  }
  try {
    const { dest, files, output, assemblies } = await inspect(root, profile, true, includeAssemblies);
    check(output.available && output.revision === revision);
    for (const dir of [...(dest.exists ? [] : [dest.bep]), dest.core, dest.config]) {
      await directory(path.dirname(dir));
      await fs.mkdir(dir, { mode: 0o700 });
      dirs.push(dir);
    }
    // Create the native bootstrap last. Never rename over another file,
    // read server configs as installation inputs or execute a package.
    const native = files.get(bootstrap);
    for (const [key, bytes] of files) {
      if (key === bootstrap) continue;
      const file = path.join(dest.game, key);
      let parent = dest.game;
      for (const part of key.split('/').slice(0,-1)) {
        parent = path.join(parent,part);
        if (!await directory(parent,true)) {
          await fs.mkdir(parent,{mode:0o700});
          dirs.push(parent);
        }
      }
      await create(file, bytes);
    }
    await create(dest.receipt, Buffer.from(JSON.stringify({
      schema: 2, bootstrap: sha(native),
      ...(assemblies.length ? {assemblies} : {}),
      libraries: [...files].filter(([key]) => key.startsWith('BepInEx/core/'))
        .map(([key, data]) => [path.basename(key), sha(data)]),
    })));
    if (!assemblies.length) {
      check(await require('./mods').verifyManagedPlugins(root), conflict);
      check(!await stat(path.join(dest.bep, 'patchers')), conflict);
    }
    await create(path.join(dest.game, bootstrap), native);
    check((await target(root, true)).installed);
    safe = true;
    return { installed: true, files: output.files, bytes: output.bytes };
  } catch (error) {
    try {
      for (const { file, identity, hash } of created.reverse()) {
        await directory(path.dirname(file));
        const now = await stat(file);
        check(now?.ino === identity.ino && now.dev === identity.dev && sha(await read(file)) === hash);
        await fs.unlink(file);
      }
      for (const dir of dirs.reverse()) await fs.rmdir(dir);
      safe = true;
    } catch {
      throw new LoaderError('Loader recovery required. Keep the server stopped and preserve the storage lock.');
    }
    throw error;
  } finally {
    if (safe) await fs.rmdir(lock);
  }
}

async function apply({ root, profile, revision, stopped, authorized, includeAssemblies }) {
  try {
    check(stopped === true && authorized === true, 'Stop the server and confirm trust in this loader first.');
    check(typeof revision === 'string' && /^[a-f0-9]{64}$/.test(revision));
    const { output } = await inspect(root, profile, false, includeAssemblies === true);
    check(output.available && output.revision === revision);
    return await commit(root, profile, revision, includeAssemblies === true);
  } catch (error) { throw clean(error); }
}

async function verifyStart(root) {
  try {
    await absolute(root);
    await idle(root);
    if (!await stat(path.join(root, marker))) {
      // The manager also calls here for an unmodified stock installation.
      const game = path.join(root, 'game');
      if (await directory(game, true)) {
        check(!await stat(path.join(game, bootstrap)) && !await stat(path.join(game, 'doorstop_config.ini')),
          'An unmanaged loader is present. Review it before starting this instance.');
      }
      return true;
    }
    check((await target(root)).installed, integrity);
    return true;
  } catch (error) { throw clean(error); }
}

module.exports = { preview, apply, verifyStart };
