'use strict';

// Private, one-shot candidate for an empty Windows QA instance. No game is
// downloaded or started here. Keep this out of the catalogue until startup,
// binding, quit and backup of garrysmod/{cfg,data,sv.db,...} are verified.
// https://wiki.facepunch.com/gmod/Downloading_a_Dedicated_Server
// https://wiki.facepunch.com/gmod/Command_Line_Parameters
// https://commits.facepunch.com/598794
// https://steamdb.info/depot/4022/  https://steamdb.info/depot/4021/
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const terminal = require('../engine/terminal');
const { validBuild } = require('../engine/branches');
const game = require('../engine/builtins.json').find(p => p.code === 'GMOD');
const launcher = 'srcds_console_win64.exe';
const map = 'garrysmod/maps/gm_construct.bsp';
const receipt = 'Serves-U-Right-Steam.receipt';
const required = [launcher, map, receipt, 'bin/win64/dedicated.dll', 'bin/win64/engine.dll',
  'garrysmod/bin/win64/server.dll', 'garrysmod/gamemodes/sandbox/gamemode/init.lua'];

function check(ok, message = 'A clean, isolated Garry’s Mod installation is required.') {
  if (!ok) throw new Error(message);
}

async function directory(dir) {
  const info = await fs.lstat(dir, { bigint: true });
  check(info.isDirectory() && !info.isSymbolicLink());
  return [info.dev, info.ino].join('/');
}

async function isolated(root) {
  check(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root &&
    root !== path.parse(root).root && !root.startsWith('\\\\'));
  let dir = path.parse(root).root;
  for (const part of root.slice(dir.length).split(path.sep)) {
    check(!/[<>:"|?*\x00-\x1f]|[. ]$/.test(part));
    await directory(dir = path.join(dir, part));
  }
  check(!path.relative(root, await fs.realpath(root)));
  const entries = await fs.readdir(root);
  check(entries.length === 2 && entries.includes('game') && entries.includes('data'),
    'Use an empty QA instance with no process or storage lock.');
  const data = path.join(root, 'data');
  const identity = [await directory(root), await directory(path.join(root, 'game')), await directory(data)];
  check(!(await fs.readdir(data)).length);
  return identity.join(':');
}

// Inspect every directory entry, including ones normally excluded from
// stock. SRCDS writes under game/ and must never reach a shared location.
async function inspectTree(cwd) {
  const entries = new Map();
  async function walk(dir, prefix) {
    for (const name of await fs.readdir(dir)) {
      const key = prefix + name;
      const file = path.join(dir, name);
      const stat = await fs.lstat(file, { bigint: true });
      check(!stat.isSymbolicLink());
      if (stat.isDirectory()) {
        await walk(file, key + '/');
      } else {
        check(stat.isFile() && stat.nlink === 1n);
        check(!/^garrysmod\/(?:addons\/|data\/|save\/|sv\.db$|cfg\/config\.cfg$)/i.test(key),
          'Garry’s Mod requires a fresh installation without existing server state.');
        entries.set(key, { file, stat });
      }
    }
  }
  await walk(cwd, '');
  return entries;
}

async function read(entry, limit) {
  check(entry && entry.stat.size > 0n && entry.stat.size <= BigInt(limit));
  const stable = s => s.isFile() && s.nlink === 1n && s.dev === entry.stat.dev && s.ino === entry.stat.ino &&
    s.size === entry.stat.size && s.mtimeNs === entry.stat.mtimeNs && s.ctimeNs === entry.stat.ctimeNs;
  const handle = await fs.open(entry.file, 'r');
  try {
    check(stable(await handle.stat({ bigint: true })));
    const bytes = await handle.readFile();
    check(stable(await handle.stat({ bigint: true })) && stable(await fs.lstat(entry.file, { bigint: true })));
    return bytes;
  } finally { await handle.close(); }
}

function isConsole64(bytes) {
  if (bytes.length < 512 || bytes.readUInt16LE(0) !== 0x5a4d) return false;
  const pe = bytes.readUInt32LE(0x3c);
  return pe >= 64 && pe + 94 <= bytes.length && bytes.readUInt32LE(pe) === 0x4550 &&
    bytes.readUInt16LE(pe + 4) === 0x8664 && bytes.readUInt16LE(pe + 24) === 0x20b &&
    !(bytes.readUInt16LE(pe + 22) & 0x2000) && bytes.readUInt16LE(pe + 24 + 68) === 3;
}

async function verify(cwd) {
  const entries = await inspectTree(cwd);
  const stock = JSON.parse(await read(entries.get('.lwc-stock.json'), 32 * 1024 ** 2));
  check(stock.version === 1 && Array.isArray(stock.entries) &&
    createHash('sha256').update(JSON.stringify(stock.entries)).digest('base64url') === stock.checksum);
  for (const key of required) {
    const matches = stock.entries.filter(e => e.path === key);
    check(matches.length === 1, 'Missing required Garry’s Mod stock file.');
    const bytes = await read(entries.get(key), key === receipt ? 512 : 128 * 1024 ** 2);
    check(matches[0].size === bytes.length && matches[0].sha256 === createHash('sha256').update(bytes).digest('hex'),
      'Garry’s Mod stock file changed.');
    if (key === receipt) {
      const saved = JSON.parse(bytes);
      check(saved.appId === game.appId && saved.branch === '' && validBuild(saved.buildId),
        'A stable dedicated server receipt is required.');
    }
    if (key === launcher) check(isConsole64(bytes), 'A Windows x64 console executable is required.');
    if (key === map) check(bytes.length >= 1036 && bytes.toString('ascii', 0, 4) === 'VBSP', 'Invalid gm_construct map.');
  }
  // A fresh depot may have empty or comment-only placeholders. Do not
  // allow startup commands to override local binding or load credentials.
  for (const key of ['garrysmod/cfg/server.cfg', 'garrysmod/cfg/autoexec.cfg']) {
    const entry = entries.get(key);
    if (!entry?.stat.size) continue;
    const text = (await read(entry, 4096)).toString('utf8');
    check(text.split(/\r?\n/).every(line => !line.trim() || line.trimStart().startsWith('//')),
      'Custom Source startup commands are disabled.');
  }
}

// The trusted test runner creates empty game/ and data/ first. It must verify
// SteamCMD, run this exact argv, verify completion and record the stable build
// receipt before calling storage.markStock(root). A digest detects edits,
// it cannot prove the publisher or replace the trusted installer.
async function prepare(root) {
  check(game?.id === 'builtin-gmod' && game.appId === 4020 && game.source === 'builtin');
  const identity = await isolated(root);
  const cwd = path.join(root, 'game');
  check(!(await fs.readdir(cwd)).length);
  const installArgs = Object.freeze(['+@ShutdownOnFailedCommand', '1', '+@NoPromptForPassword', '1',
    '+force_install_dir', cwd, '+login', 'anonymous', '+app_update', String(game.appId), 'validate', '+quit']);
  let issued = false;
  async function buildLaunch(server, password) {
    check(!issued, 'This test instance already issued a launch.');
    check(terminal.enabled() && process.arch === 'x64', 'Windows x64 private ConPTY support is required.');
    check(server && Object.keys(server).every(key => ['port', 'slots', 'name'].includes(key)),
      'No custom Source launch settings are permitted.');
    const { port, slots, name } = server;
    check(Number.isInteger(port) && port >= 1024 && port <= 65534 && Number.isInteger(slots) &&
      slots >= 2 && slots <= 32, 'Invalid QA port or slot count.');
    check(typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _]{0,47}$/.test(name) && name === name.trim(),
      'Invalid Source server name.');
    check(typeof password === 'string' && /^[A-Za-z0-9_]{16,30}$/.test(password) &&
      !name.toLowerCase().includes(password.toLowerCase()), 'A distinct private game password is required.');
    check(await isolated(root) === identity);
    await verify(cwd);
    check(await isolated(root) === identity && !issued);
    issued = true;
    // Explicitly unsupported by the released supervisor. An unknown stop
    // signal fails closed and cannot silently fall through to ordinary stdin.
    return {
      file: path.join(cwd, launcher), cwd, lockRoot: root, env: {}, redact: [password],
      stopSignal: 'CONPTY_QUIT', stopLine: 'quit', timeoutMs: 60000,
      args: ['-game', 'garrysmod', '-console', '-ip', '127.0.0.1', '-port', String(port),
        '-strictportbind', '-nomaster', '-noaddons', '-noworkshop', '-noconclr',
        '+sv_lan', '1', '+hide_server', '1', '+sv_password', password, '+hostname', name,
        '+maxplayers', String(slots), '+gamemode', 'sandbox', '+map', 'gm_construct'],
    };
  }
  return Object.freeze({ installArgs, buildLaunch });
}

// Proposed extension inside the private terminal adapter. Only bind the
// exact node-pty returned from its own ConPTY spawn. Delivery is not exit:
// the supervisor must still await a clean close and confirmed PID departure.
function bindQuit(pty) {
  check(Number.isSafeInteger(pty?.pid) && pty.pid > 0 && typeof pty.write === 'function' &&
    typeof pty.onExit === 'function' && typeof pty.on === 'function', 'Private Source console required.');
  const owner = pty.pid;
  let available = true;
  const disable = () => { available = false; };
  pty.onExit(disable);
  pty.on('error', disable);
  return () => {
    check(available && pty.pid === owner, 'Private Source console unavailable.');
    disable();
    pty.write('quit\r');
    return true;
  };
}

module.exports = { prepare, bindQuit };
