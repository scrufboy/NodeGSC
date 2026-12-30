'use strict';

// Private-copy dashboard only. Neither the worker nor the renderer receives
// the scout document, session, process lock, filesystem paths or player names.
const fs = require('node:fs');
const path = require('node:path');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const check = ok => { if (!ok) throw Error('Unavailable'); };
function document(base, parts, limit) {
  let dir = base;
  check(path.isAbsolute(base) && !/^[/\\]{2}/.test(base) && path.resolve(base) === base);
  for (let i = 0; i < parts.length; i++) {
    const stat = fs.lstatSync(dir);
    check(stat.isDirectory() && !stat.isSymbolicLink());
    dir = path.join(dir, parts[i]);
  }
  const file = dir;
  const before = fs.lstatSync(file, { bigint: true });
  check(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n &&
    before.size > 0n && before.size <= BigInt(limit) && !path.relative(file, fs.realpathSync.native(file)));
  const same = s => s.isFile() && s.nlink === 1n && s.ino === before.ino && s.dev === before.dev &&
    s.size === before.size && s.mtimeNs === before.mtimeNs && s.ctimeNs === before.ctimeNs;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    check(same(fs.fstatSync(fd, { bigint: true })));
    const buf = Buffer.alloc(Number(before.size));
    check(fs.readSync(fd, buf, 0, buf.length, 0) === buf.length &&
      same(fs.fstatSync(fd, { bigint: true })) && same(fs.lstatSync(file, { bigint: true })));
    return { text: buf.toString('utf8').replace(/^\uFEFF/, ''), mtime: Number(before.mtimeMs) };
  } finally { fs.closeSync(fd); }
}

// Fixed read-only query. Arguments are data only. No process command line,
// private names or executable path are included in the result.
async function runningImage({pid, file, started}) {
  const system = process.env.SystemRoot;
  if (process.platform !== 'win32' || !/^[A-Za-z]:\\Windows$/i.test(system)) return false;
  const ps = path.join(system, 'System32', 'WindowsPowerShell', 'v1.0');
  const query = "$ErrorActionPreference='Stop';$p=[Diagnostics.Process]::GetProcessById([int]$env:GSC_PID);" +
    "$time=[DateTimeOffset]::new($p.StartTime).ToUnixTimeMilliseconds();" +
    "if(!$p.HasExited -and $p.MainModule.FileName -ieq $env:GSC_IMAGE -and " +
    "[Math]::Abs($time-[long]$env:GSC_STARTED) -le 15000){[Console]::Write('1')}";
  const {stdout} = await execute(path.join(ps, 'powershell.exe'),
    ['-NoLogo','-NoProfile','-NonInteractive','-Command',query], {
      windowsHide: true, shell: false, timeout: 5000, maxBuffer: 2048, cwd: ps,
      env: { SystemRoot: system, windir: system, PSModuleAnalysisCachePath: 'NUL',
        PSModulePath: path.join(ps, 'Modules'), GSC_PID: String(pid), GSC_IMAGE: file, GSC_STARTED: String(started) }
    });
  return stdout === '1';
}

function roster(base, { now = Date.now, probe = runningImage,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let cached, last;
  function identity(s) {
    check(s?.running === true && s.confirmed === true && !s.stopping && !s.blocked && !s.archived &&
      s.game === 'valheim-crossplay' && typeof s.id === 'string' && uuid.test(s.id) &&
      Number.isSafeInteger(s.pid) && s.pid > 0 && s.pid < 4294967296 &&
      typeof s.world === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(s.world) &&
      Number.isSafeInteger(s.slots) && s.slots >= 1 && s.slots <= 254);
    const parts = ['fleet', 'instances', s.id];
    const lines = document(base, [...parts, '.lwc-process.lock'], 2048).text.trim().split(/\r?\n/);
    check(lines.length === 2);
    const lock = JSON.parse(lines[0]), started = Date.parse(s.startedAt);
    check(lock.id === s.id && uuid.test(lock.nonce) && JSON.parse(lines[1]).pid === s.pid &&
      started <= now() + 1000 && Math.abs(started - Date.parse(lock.created)) <= 30000);
    const file = path.join(base, ...parts, 'game', 'valheim_server.exe');
    const info = fs.lstatSync(file);
    check(info.isFile() && info.nlink === 1 && !path.relative(file, fs.realpathSync.native(file)));
    return { parts, file, pid: s.pid, started, key: [s.id, s.pid, started, lock.nonce, s.world].join('/') };
  }
  async function sample(s, independent = false) {
    const process = identity(s);
    // Only the image lookup is cached. Always check the live worker, lock and
    // scout. Each stop sample requires an independent OS identity check.
    if (independent || cached?.key !== process.key || now() >= cached.until) {
      cached = { key: process.key, until: now() + 15000, result: probe(process) };
    }
    check(await cached.result);
    const { text, mtime } = document(base, [...process.parts,'game','BepInEx','config','lwc-ravens','scout.json'], 65536);
    const { session, world, players, updated } = JSON.parse(text);
    const at = now();
    check(typeof session === 'string' && /^[a-f0-9]{32}$/i.test(session) && world === s.world &&
      Number.isSafeInteger(players) && players >= 0 && players <= s.slots &&
      Number.isSafeInteger(updated) && updated >= Math.floor(process.started / 1000) &&
      updated * 1000 >= at - 15000 && updated * 1000 <= at + 1000 &&
      mtime >= process.started && mtime >= at - 15000 && mtime <= at + 1000 &&
      Math.abs(mtime - updated * 1000) <= 3000 && identity(s).key === process.key);
    if (last?.key === process.key) {
      check(session === last.session && updated >= last.updated &&
        (updated !== last.updated || players === last.players));
    }
    last = { key: process.key, session, players, updated };
    return last;
  }
  async function display(s) {
    if (s?.game !== 'valheim-crossplay') return s;
    let players = null;
    try {
      const fresh = await sample(s);
      players = Number.isSafeInteger(s.players) && s.players >= 0 && s.players <= s.slots
        ? s.players : fresh.players;
    } catch { /* Unknown is never zero. */ }
    return { ...s, players };
  }
  async function guardStop(getRow, revision) {
    try {
      async function empty() {
        const s = await getRow();
        check(s?.revision === revision && !s.task && (s.players == null || s.players === 0));
        const value = await sample(s, true);
        check(value.players === 0);
        return value;
      }
      const a = await empty();
      await wait(4800);
      const b = await empty();
      check(a.key === b.key && a.session === b.session && b.updated > a.updated &&
        a.updated * 1000 >= now() - 15000);
    } catch {
      throw Object.assign(Error('No fresh empty roster. The game is still running.'), { expose: true });
    }
  }
  return { display, guardStop };
}
function coordinator(base, now = Date.now) {
  try {
    const {text, mtime} = document(base, ['status.json'], 4096);
    const {at, owner, discord, sync} = JSON.parse(text);
    const time = now();
    check(Number.isSafeInteger(at) && at >= time - 90000 && at <= time + 1000 &&
      mtime >= time - 90000 && mtime <= time + 1000 && ['node', 'windows'].includes(owner));
    check(discord?.supported === true && typeof discord.enabled === 'boolean' &&
      ['idle', 'sent', 'limited', 'failed', 'rejected', 'disabled', 'unavailable'].includes(discord.status));
    check(Number.isSafeInteger(sync?.revision) && sync.revision >= 0 &&
      ['synced', 'copying', 'waiting', 'conflict', 'blocked'].includes(sync.status));
    return { at, owner, discord: { supported: true, enabled: discord.enabled, status: discord.status },
      sync: { revision: sync.revision, status: sync.status } };
  } catch { return null; }
}

function selectionPaths(base) {
  const dir = path.join(base, 'private');
  const stat = fs.lstatSync(dir);
  check(stat.isDirectory() && !stat.isSymbolicLink() && !path.relative(dir, fs.realpathSync.native(dir)));
  const file = path.join(dir, 'select.json');
  return { dir, file, temp: file + '.tmp' };
}
function pending(base) {
  try {
    const {file, temp} = selectionPaths(base);
    return [file, temp].some(p => fs.lstatSync(p, {throwIfNoEntry:false}));
  } catch { return true; }
}
function stopped(base, fleet) {
  return fleet?.service === true && fleet.servers?.length === 1 && fleet.servers.every(s => {
    if (s.running !== false || s.pid != null || s.stopping || s.blocked || s.task || s.archived ||
        s.game !== 'valheim-crossplay' || !uuid.test(s.id)) return false;
    const root = path.join(base, 'fleet', 'instances', s.id);
    return !path.relative(root, fs.realpathSync.native(root)) &&
      ['.lwc-process.lock', '.lwc-switch'].every(name => !fs.lstatSync(path.join(root, name), {throwIfNoEntry:false}));
  }) && !fleet.host?.external?.some(p => p.name === 'Valheim');
}
// The coordinator alone changes authority. The dashboard can only submit a
// request after a local confirmation and a new stopped-state check.
async function selectOwner(base, readFleet, body, confirm, now = Date.now) {
  try {
    const {id, owner, revision} = body;
    check(['node','windows'].includes(owner) && Number.isSafeInteger(revision));
    async function inspect() {
      const fleet = await readFleet();
      const status = coordinator(base, now);
      check(stopped(base, fleet) && fleet.servers[0].id === id && fleet.servers[0].revision === revision &&
        status && status.owner !== owner && ['waiting','synced'].includes(status.sync.status) && !pending(base));
      return status.sync.revision;
    }
    const initial = await inspect();
    if (await confirm(owner) !== true) return {cancelled:true};
    check(await inspect() === initial);
    const {file, temp} = selectionPaths(base);
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify({owner, at:now()}));
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    check(!fs.lstatSync(file, {throwIfNoEntry:false}));
    fs.renameSync(temp, file);
    return {id, requested:true};
  } catch {
    throw Object.assign(Error('Could not request a host change. Check that both servers are stopped and sync is ready.'), { expose:true });
  }
}
module.exports = { roster, coordinator, pending, stopped, selectOwner };
