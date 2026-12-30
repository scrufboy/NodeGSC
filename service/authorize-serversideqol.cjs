'use strict';

// From an elevated Microsoft PowerShell 7 session, with both managers stopped:
// node service/authorize-serversideqol.cjs --slot <destination-number>
// Repeat with --approve-serversideqol to add the two reviewed DLLs.
// This operation never transfers the world, settings, credentials or another package.
const fs = require('node:fs');
const path = require('node:path');
const { hash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const loader = require('../engine/loader');
const origin = path.join(JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA,'Node GSC','external-valheim.json'),'utf8')).serverRoot,'2','serverfiles','BepInEx');
const fleet = path.join(process.env.ProgramData,'NodeGSC','fleet');
const pkg = 'ArgusMagnus-ServersideQoL';
const plugin = 'ServersideQoL.dll', patcher = 'ServersideQoL.Patchers.dll';
const digest = data => hash('sha256', data, 'hex');
const check = ok => { if (!ok) throw Error('Stopped handoff refused.'); };
const join = path.join;
const missing = file => !fs.lstatSync(file, { throwIfNoEntry: false });

function directory(dir) {
  for (let p = dir; ; p = path.dirname(p)) {
    const info = fs.lstatSync(p);
    check(info.isDirectory() && !info.isSymbolicLink());
    if (path.dirname(p) === p) break;
  }
  check(path.relative(fs.realpathSync.native(dir), dir) === '');
}
function read(file, limit) {
  directory(path.dirname(file));
  const before = fs.lstatSync(file, { bigint: true });
  check(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n && before.size <= limit);
  const fd = fs.openSync(file, 'r');
  try {
    const info = fs.fstatSync(fd, { bigint: true });
    check(info.dev === before.dev && info.ino === before.ino && info.size === before.size && info.nlink === 1n);
    const bytes = fs.readFileSync(fd);
    check(bytes.length === Number(before.size) && fs.fstatSync(fd, { bigint: true }).mtimeNs === before.mtimeNs);
    return bytes;
  } finally { fs.closeSync(fd); }
}
function selection(slot) {
  const doc = JSON.parse(read(join(fleet, 'fleet.json'), 8 * 1024 * 1024));
  check(doc.version === 1 && Array.isArray(doc.servers));
  const rows = doc.servers.filter(s => s.slot === slot);
  check(rows.length === 1);
  const server = rows[0];
  check(['valheim', 'valheim-crossplay'].includes(server.game) && !server.archived &&
    !server.schedule && !server.backupSchedule && !server.autoStart &&
    Number.isInteger(server.port) && server.port >= 1024 && server.port <= 65534 &&
    typeof server.id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(server.id) &&
    doc.servers.filter(s => String(s.id).toLowerCase() === server.id).length === 1);
  const root = join(fleet, 'instances', server.id);
  directory(root);
  check(missing(join(root, '.lwc-process.lock')));
  return { root, port: server.port, revision: server.revision, game: server.game };
}
function stopped(port) {
  // Do not resolve a program through PATH or use a profile to authorize writes.
  check(process.platform === 'win32' && Number.isInteger(process.ppid) && process.ppid > 0);
  const command = "$ErrorActionPreference='Stop';$p=(Get-Process -Id " + process.ppid + ").Path;" +
    "$s=Get-AuthenticodeSignature -LiteralPath $p;" +
    "if([IO.Path]::GetFileName($p) -ine 'pwsh.exe' -or $s.Status -ne 'Valid' -or " +
    "$s.SignerCertificate.Subject -notmatch 'Microsoft Corporation' -or " +
    "[Environment]::GetFolderPath('CommonApplicationData') -ine $env:ProgramData){exit 1};" +
    "& $p -NoProfile -NonInteractive -File .\\Check-ValheimSource.ps1 -Slot 2 -HandoffPort " + port +
    ";exit $LASTEXITCODE";
  const result = execFileSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', command], { cwd: __dirname, windowsHide: true,
      encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4096 });
  check(result.trim() === 'READY');
}
async function sourcePair() {
  const evidence = await loader.inspectServersideQoL(origin);
  const dll = read(join(origin, 'plugins', 'gale', pkg, plugin), 343040);
  const preloader = read(join(origin, 'patchers', 'gale', pkg, patcher), 20480);
  check(digest(dll) === evidence.pluginSha256 && digest(preloader) === evidence.patcherSha256);
  return { dll, preloader, evidence };
}
async function run(args) {
  const approve = args.length === 3 && args[2] === '--approve-serversideqol';
  check((args.length === 2 || approve) && args[0] === '--slot' && /^[1-9]\d{0,2}$/.test(args[1]));
  const slot = Number(args[1]), target = selection(slot);
  const { root, port } = target;
  const lock = join(root, '.lwc-switch'), receipt = join(root, '.lwc-loader.json');
  const addons = join(root, '.lwc-addons.json'), bep = join(root, 'game', 'BepInEx');
  const plugins = join(bep, 'plugins'), patchers = join(bep, 'patchers'), companion = join(plugins, pkg);
  const unchanged = () => check(JSON.stringify(selection(slot)) === JSON.stringify(target));
  check(missing(lock));
  stopped(port);
  const { dll, preloader, evidence } = await sourcePair();
  const previous = read(receipt, 65536), known = JSON.parse(previous);
  check(known.schema === 2 && await loader.verifyStart(root));
  if (Object.hasOwn(known, 'serversideQoL')) {
    await loader.verifyServersideQoL(bep, known.serversideQoL);
    return 'The verified pair is already approved. No files changed.';
  }
  const existing = !missing(companion);
  if (existing) {
    directory(companion);
    check(read(join(companion, plugin), 343040).equals(dll));
  }
  const prior = missing(addons) ? null : read(addons, 4 * 1024 * 1024);
  const state = prior ? JSON.parse(prior) : { schema: 1, items: [] };
  const same = state.items.filter(item => item.id.toLowerCase() === pkg.toLowerCase());
  check(existing ? same.length === 1 && same[0].id === pkg && same[0].version === '2.6.2' :
    !same.length && state.items.length < 1024);
  if (!existing) state.items.push({ id: pkg, version: '2.6.2',
    hash: digest(JSON.stringify([[plugin, evidence.pluginSha256]])) });
  if (!approve) return existing ? 'Verified companion installed. Ready to add the patcher. No files changed.' :
    'Ready to add the verified ServersideQoL 2.6.2 plugin and patcher. No files changed.';

  // Block manager starts throughout publication. Each rollback removes only
  // bytes written by this operation and restores only its own receipt changes.
  unchanged();
  const pending = join(root, '.lwc-qol-' + randomUUID());
  fs.mkdirSync(lock);
  const owner = fs.lstatSync(lock, { bigint: true });
  function owned(dir) {
    directory(dir);
    const current = fs.lstatSync(dir, { bigint: true });
    check(current.dev === owner.dev && current.ino === owner.ino);
  }
  const undo = [];
  function create(dir) {
    directory(path.dirname(dir));
    fs.mkdirSync(dir);
    undo.push(() => { directory(dir); fs.rmdirSync(dir); });
  }
  function add(file, bytes) {
    directory(path.dirname(file));
    const fd = fs.openSync(file, 'wx', 0o600);
    const id = fs.fstatSync(fd, { bigint: true });
    let written = false;
    undo.push(() => {
      directory(path.dirname(file));
      const current = fs.lstatSync(file, { bigint: true });
      check(current.dev === id.dev && current.ino === id.ino && current.nlink === 1n && current.isFile());
      if (written) check(read(file, bytes.length).equals(bytes));
      fs.unlinkSync(file);
    });
    try { fs.writeFileSync(fd, bytes); written = true; fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    check(read(file, bytes.length).equals(bytes));
  }
  function publish(file, old, doc) {
    if (old) {
      const saved = join(lock, path.basename(file));
      check(read(file, old.length).equals(old) && missing(saved));
      fs.renameSync(file, saved);
      undo.push(() => { check(missing(file) && read(saved, old.length).equals(old)); fs.renameSync(saved, file); });
      check(read(saved, old.length).equals(old));
    }
    add(file, Buffer.from(JSON.stringify(doc)));
  }
  let released = false;
  try {
    owned(lock);
    unchanged();
    if (!existing) {
      if (missing(plugins)) create(plugins);
      create(companion);
      add(join(companion, plugin), dll);
      publish(addons, prior, state);
    }
    if (missing(patchers)) create(patchers);
    create(join(patchers, 'gale'));
    create(join(patchers, 'gale', pkg));
    add(join(patchers, 'gale', pkg, patcher), preloader);
    const pair = await loader.reviewServersideQoL(root, true);
    check(pair.pluginSha256 === evidence.pluginSha256 && pair.patcherSha256 === evidence.patcherSha256);
    stopped(port);
    unchanged();
    await sourcePair();
    owned(lock);
    publish(receipt, previous, { ...known, serversideQoL: { ...pair, approved: true } });
    await loader.reviewServersideQoL(root, true);
    unchanged();
    // verifyStart rejects every switch lock. Retain the original receipts
    // off the active path until the ordinary, unlocked startup check passes.
    owned(lock);
    check(missing(pending));
    fs.renameSync(lock, pending);
    released = true;
    check(await loader.verifyStart(root));
  } catch (error) {
    if (released) {
      owned(pending);
      check(missing(lock));
      fs.renameSync(pending, lock);
      unchanged();
    }
    owned(lock);
    for (const revert of undo.reverse()) revert();
    fs.rmdirSync(lock);
    throw error;
  }
  owned(pending);
  for (const [file, bytes] of [[receipt, previous], [addons, !existing && prior]]) if (bytes) {
    const saved = join(pending, path.basename(file));
    check(read(saved, bytes.length).equals(bytes));
    fs.unlinkSync(saved);
  }
  fs.rmdirSync(pending);
  return 'Verified and approved the ServersideQoL pair. The service and game remain stopped.';
}

if (require.main === module) run(process.argv.slice(2)).then(message => console.log(message), () => {
  console.error('Handoff refused or interrupted. Keep both managers stopped. Check the slot, signed PowerShell 7, ' +
    'source preflight, startup settings, managed loader and storage locks before continuing.');
  process.exitCode = 1;
});
module.exports = { run };
