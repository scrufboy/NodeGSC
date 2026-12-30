'use strict';

// Stock server arguments and one tightly scoped, operator-provided Oxide
// installation. See docs/Legacy-games.md for edition and stop requirements.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, appId, image, required, settings) {
  const matches = catalogue.filter(row => row.code === code);
  if (matches.length !== 1 || matches[0].appId !== appId) throw Error('Legacy server catalogue mismatch.');
  return Object.freeze({
    id: code.toLowerCase(), code, appId, name: matches[0].name, storage: 'installation',
    queryOffset: 1, slotMode: 'launch', passwordLabel: settings.requiresPassword ? 'Join password' : 'No managed password',
    executable: Object.freeze({ win32: image, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    required: Object.freeze(required), ...settings,
  });
}

const definitions = Object.freeze([
  define('OLOW', 915070, 'Outlaws/Binaries/Win64/OutlawsServer-Win64-Shipping.exe',
    ['Outlaws/Content/Paks/Outlaws-WindowsServer.pak'], {
      requiresPassword: true, defaultPort: 27016, defaultSlots: 10, maxSlots: 150, portSpan: 3, queryOffset: 0,
      description: 'Experimental Windows PvE server on MainMap. May advertise publicly. Players use the next port. Use a distinct password visible to local process inspection.',
    }),
  define('ROR2', 1180760, 'Risk of Rain 2.exe',
    ['Risk of Rain 2_Data/globalgamemanagers', 'Risk of Rain 2_Data/Managed/RoR2.dll'], {
      requiresPassword: false, defaultPort: 27015, defaultSlots: 4, maxSlots: 4, portSpan: 3, slotMode: 'initial-config',
      description: 'Experimental Windows dedicated build. Local bind with Steam heartbeat off. Existing server.cfg must match the initial settings.',
    }),
  define('UT2004', 13230, 'System/UCC.exe',
    ['System/Core.dll', 'System/Engine.dll', 'System/XGame.u', 'System/Default.ini', 'Maps/DM-Rankin.ut2'], {
      manual: true, requiresPassword: true, defaultPort: 7777, defaultSlots: 8, maxSlots: 32, portSpan: 11,
      description: 'Import an authorized original Windows installation. Local UCC deathmatch on Rankin. Use a distinct password visible to local process inspection. Check LAN discovery separately.',
    }),
  define('Hurtworld', 405100, 'Hurtworld.exe',
    ['Hurtworld_Data/Managed/Assembly-CSharp.dll', 'Hurtworld_Data/Managed/Oxide.Core.dll', 'oxide/oxide.config.json'], {
      manual: true, requiresPassword: false, defaultPort: 12871, defaultSlots: 20, maxSlots: 60, portSpan: 2,
      description: 'Requires a trusted Windows Oxide installation with its local console enabled. May list publicly without a password. Use an isolated network. Verify a current autosave before stopping.',
    }),
]);

function trusted(game) {
  const d = definitions.find(item => item.id === game?.id);
  if (d && d.code === game.code && d.appId === game.appId && d.executable.win32 === game.executable?.win32) return d;
}

function directory(dir) {
  return fs.lstatSync(dir).isDirectory() && !path.relative(dir, fs.realpathSync.native(dir));
}

function entry(root, key) {
  const parts = key.split('/');
  const name = parts.pop();
  for (const part of parts) {
    root = path.join(root, part);
    if (!directory(root)) throw Error('Check the dedicated server directory.');
  }
  return path.join(root, name);
}

// Small reads only. An inert header can pass structural checks, so always
// verify the distributor independently before importing an installation.
function inspect(file, reader) {
  const st = fs.lstatSync(file, { bigint: true });
  if (!st.isFile() || !st.size || st.nlink !== 1n) return false;
  if (!reader) return true;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const current = fs.fstatSync(fd, { bigint: true });
    if (!current.isFile() || current.nlink !== 1n || current.ino !== st.ino ||
        current.dev !== st.dev || current.size !== st.size) return false;
    return reader(fd, Number(st.size));
  } finally { fs.closeSync(fd); }
}

function windowsImage(def) {
  return (fd, size) => {
    const bytes = Buffer.alloc(96);
    const read = pos => fs.readSync(fd, bytes, 0, bytes.length, pos) === bytes.length;
    if (size < 512 || !read(0) || bytes.readUInt16LE(0) !== 0x5a4d) return false;
    const pe = bytes.readUInt32LE(60);
    if (pe < 64 || pe > size - bytes.length || !read(pe) || bytes.readUInt32LE(0) !== 0x4550 ||
        (bytes.readUInt16LE(22) & 0x2000)) return false;
    const x64 = bytes.readUInt16LE(4) === 0x8664 && bytes.readUInt16LE(24) === 0x20b;
    if (def.code !== 'UT2004') return x64;
    const x86 = bytes.readUInt16LE(4) === 0x14c && bytes.readUInt16LE(24) === 0x10b;
    return (x86 || x64) && bytes.readUInt16LE(92) === 3;
  };
}

const optional = file => fs.lstatSync(file, { throwIfNoEntry: false });

function oxideReady(root) {
  // No unattended command list, third-party server plugins or remote console.
  if (optional(path.join(root, 'autoexec.cfg'))) return false;
  const plugins = entry(root, 'oxide/plugins');
  if (optional(plugins) && (!directory(plugins) || fs.readdirSync(plugins).length)) return false;
  return inspect(entry(root, 'oxide/oxide.config.json'), (fd, size) => {
    if (size > 65536) return false;
    const config = JSON.parse(fs.readFileSync(fd, 'utf8').replace(/^\uFEFF/, ''));
    return config?.OxideConsole?.Enabled === true && config?.OxideRcon?.Enabled === false;
  });
}

function complete(root, game) {
  try {
    const d = trusted(game);
    if (!d || !path.isAbsolute(root) || path.resolve(root) !== root || /^[\\/]{2}/.test(root) ||
        root === path.parse(root).root || !directory(root) ||
        !inspect(entry(root, d.executable.win32), windowsImage(d)) ||
        !d.required.every(key => inspect(entry(root, key)))) return false;
    if (d.code === 'Hurtworld') return oxideReady(root);
    if (d.code === 'OLOW') {
      const saves = entry(root, 'Outlaws/Saved');
      return !optional(saves) || directory(saves);
    }
    if (d.code === 'ROR2') {
      const folder = entry(root, 'Risk of Rain 2_Data/Config');
      if (!directory(folder)) return false;
      const cfg = path.join(folder, 'server.cfg');
      return !optional(cfg) || inspect(cfg);
    }
    return ['System/UT2004.ini', 'System/User.ini', 'System/server.log'].every(key => {
      const item = optional(entry(root, key));
      return !item || (item.isFile() && item.nlink === 1);
    });
  } catch { return false; }
}

function rain(cwd, { name, port, slots }) {
  // Stock RoR2DS reads this exact file on startup. Keep the grammar closed:
  // no typed console commands, credentials, user additions or config chaining.
  const expected = [
    'sv_ip "127.0.0.1";',
    'sv_port ' + port + ';',
    'steam_server_query_port ' + (port + 1) + ';',
    'steam_server_steam_port ' + (port + 2) + ';',
    'steam_server_heartbeat_enabled 0;',
    'sv_maxplayers ' + slots + ';',
    'sv_hostname "' + name + '";', '',
  ].join('\r\n');
  const file = entry(cwd, 'Risk of Rain 2_Data/Config/server.cfg');
  if (!optional(file)) {
    fs.writeFileSync(file, expected, { flag: 'wx', mode: 0o600, flush: true });
  } else if (!inspect(file, (fd, size) => size <= 4096 && fs.readFileSync(fd, 'utf8') === expected)) {
    throw Error('Existing server.cfg differs. Match the original settings or use a fresh instance.');
  }
  return { args: ['-logFile', '-'], env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit' };
}

function launch({ cwd, server, password }, game) {
  const d = trusted(game);
  if (!d || server?.game !== d.id || !complete(cwd, d)) throw Error('Check the dedicated Windows installation and console requirements.');
  const { name, slots, port, world } = server;
  if (!Number.isSafeInteger(port) || port < 1024 || port + d.portSpan > 65536 ||
      !Number.isSafeInteger(slots) || slots < 1 || slots > d.maxSlots ||
      typeof name !== 'string' || !/^[a-z0-9][a-z0-9 _.-]{0,62}$/i.test(name) || name.trim() !== name ||
      typeof world !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world)) {
    throw Error('Choose a simple ASCII name, world label, supported port range and slot count.');
  }
  if (d.requiresPassword && (typeof password !== 'string' || !/^[a-z0-9_][a-z0-9_.-]{7,63}$/i.test(password) ||
      [name, world].some(value => value.toLowerCase().includes(password.toLowerCase())))) {
    throw Error('Set a distinct 8–64 character join password.');
  }
  switch (d.code) {
    case 'OLOW':
      return {
        args: ['/Game/Maps/MainMap/MainMap', '-log', '-port=' + port, '-queryport=' + (port + 2),
          '-servername=' + name, '-PlayerCount=' + slots, '-Type=PVE', '-ServerPassword=' + password],
        env: {}, stopSignal: 'CTRL_C_EVENT', redact: [password],
      };
    case 'UT2004':
      return {
        args: ['server', 'DM-Rankin.ut2?Game=XGame.xDeathMatch?MaxPlayers=' + slots + '?GamePassword=' + password,
          '-lanplay', '-multihome=127.0.0.1', '-port=' + port, 'ini=UT2004.ini', 'log=server.log'],
        env: {}, stopSignal: 'CTRL_C_EVENT', redact: [password],
      };
    case 'ROR2': return rain(cwd, server);
    case 'Hurtworld':
      return {
        args: ['-batchmode', '-nographics', '-exec',
          'host ' + port + ';queryport ' + (port + 1) + ';maxplayers ' + slots + ';servername ' + name,
          '-logfile', 'gamelog.txt'],
        env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit',
      };
    default: throw Error('Unsupported legacy game.');
  }
}

module.exports = { definitions, launch, complete };
