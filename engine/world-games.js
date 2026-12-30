'use strict';

// Prepared Windows servers only. Never evaluate launch scripts, pass native
// credentials in command arguments or select an executable from the import.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function profile(code, appId, binary, defaultPort, slots, slotMode, shutdown, description) {
  const identity = catalogue.find(item => item.code === code && item.appId === appId);
  if (!identity) throw Error('Invalid world server identity.');
  return Object.freeze({
    id: code.toLowerCase(), code, appId, name: identity.name, family: 'world',
    executable: Object.freeze({ win32: binary, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: shutdown, linux: 'unsupported' }),
    manual: true, storage: 'installation', requiresPassword: false, passwordLabel: '',
    defaultPort, portSpan: 2, transport: 'udp', queryOffset: code === 'RunescapeDragonwilds' ? 0 : 1,
    defaultSlots: slots, maxSlots: slots, slotMode, description,
  });
}

const definitions = Object.freeze([
  profile('CoreKeeper', 1963720, 'CoreKeeperServer.exe', 27015, 8, 'launch', 'window',
    'Prepare keeper/ for slot 0. Batch mode needs a GPU. Direct play uses loopback. The query port and an extra UDP socket can bind to all interfaces. Stop requests a normal close by verified PID. Keep GameInfo.txt private.'),
  profile('RunescapeDragonwilds', 4019830, 'RSDragonwilds/Binaries/Win64/RSDragonwildsServer-Win64-Shipping.exe',
    7777, 6, 'display', 'operator',
    'Prepare a password-protected DedicatedServer.ini. Public discovery may apply. Loads the latest save. Six slots shown. Manually close the game console after saving.'),
  profile('EchoesofElysium', 2915100, 'ElysiumServer.exe', 27015, 6, 'initial-config', 'operator',
    'Prepare a protected loopback config.json with local world/ and logs/. Slots must match maxConnections. Save and shut down from the native server.'),
]);

function requireValid(condition, message = 'Check the prepared Windows world server files.') {
  if (!condition) throw Error(message);
}
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const safePart = name => name && !/[<>:"/\\|?*\x00-\x1f]|[ .]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
const secret = value => typeof value === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{7,31}$/.test(value);
const dragonConfig = 'RSDragonwilds/Saved/Config/WindowsServer/DedicatedServer.ini';

function verifyImage(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const mz = Buffer.alloc(64), pe = Buffer.alloc(94);
    requireValid(fs.readSync(fd, mz, 0, mz.length, 0) === mz.length && mz.readUInt16LE(0) === 0x5a4d);
    const offset = mz.readUInt32LE(60);
    requireValid(offset >= 64 && fs.readSync(fd, pe, 0, pe.length, offset) === pe.length);
    const flags = pe.readUInt16LE(22), sections = pe.readUInt16LE(6), size = pe.readUInt16LE(20);
    requireValid(pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === 0x8664 &&
      pe.readUInt16LE(24) === 0x20b && (flags & 2) && !(flags & 0x2000) &&
      [2, 3].includes(pe.readUInt16LE(92)) && size >= 70 && sections > 0 &&
      offset + 24 + size + sections * 40 <= fs.fstatSync(fd).size, 'Expected a native Windows x64 world server.');
  } finally { fs.closeSync(fd); }
}

function inspect(cwd, candidate) {
  const def = definitions.find(row => row.id === candidate?.id);
  requireValid(def && def.code === candidate.code && def.appId === candidate.appId &&
    def.executable.win32 === candidate.executable?.win32, 'Unrecognized world server profile.');
  requireValid(typeof cwd === 'string' && path.isAbsolute(cwd) && cwd === path.resolve(cwd) &&
    cwd !== path.parse(cwd).root && !cwd.startsWith('\\\\'));
  let current = path.parse(cwd).root;
  for (const part of cwd.slice(current.length).split(path.sep)) {
    requireValid(safePart(part) && stat(current = path.join(current, part))?.isDirectory());
  }
  requireValid(!path.relative(cwd, fs.realpathSync.native(cwd)));
  function entry(relative, dir = false, optional = false) {
    const pieces = relative.split('/');
    let target = cwd;
    for (const [i, part] of pieces.entries()) {
      requireValid(safePart(part));
      const info = stat(target = path.join(target, part));
      if (!info && optional && i === pieces.length - 1) return null;
      requireValid(dir || i < pieces.length - 1 ? info?.isDirectory() :
        info?.isFile() && info.nlink === 1 && (optional || info.size > 0));
    }
    return target;
  }
  verifyImage(entry(def.executable.win32));
  let settings;
  switch (def.id) {
    case 'corekeeper':
      entry('UnityPlayer.dll');
      entry('CoreKeeperServer_Data/Managed/Assembly-CSharp.dll');
      entry('keeper', true);
      entry('keeper/worlds', true, true);
      for (const prefix of ['', 'keeper/']) {
        for (const file of ['GameInfo.txt', 'GameID.txt']) entry(prefix + file, false, true);
      }
      entry('keeper/server.log', false, true);
      settings = entry('keeper/ServerConfig.json', false, true);
      break;
    case 'runescapedragonwilds':
      entry('RSDragonwilds/Content/Paks/RSDragonwilds-WindowsServer.pak');
      entry('RSDragonwilds/Saved/SaveGames', true, true);
      settings = entry(dragonConfig);
      break;
    case 'echoesofelysium':
      entry('steam_api64.dll');
      entry('GameData/ActionConfig.json');
      entry('world', true);
      entry('logs', true);
      settings = entry('config.json');
      break;
  }
  if (!settings) return { def };
  requireValid(fs.statSync(settings).size <= 1024 * 1024, 'Server configuration is too large.');
  const text = fs.readFileSync(settings, 'utf8').replace(/^\ufeff/, '');
  requireValid(text.trim() && !/[\0\ufffd]/.test(text), 'Use a nonempty UTF-8 server configuration.');
  return { def, text };
}

// Strict top-level keys prevent ambiguous duplicate settings. Never expose
// JSON parse diagnostics, which can contain passwords or other private text.
function parseConfig(text) {
  const error = 'Invalid or ambiguous world server JSON.';
  let config;
  try { config = JSON.parse(text); } catch { throw Error(error); }
  requireValid(config && typeof config === 'object' && !Array.isArray(config), error);
  const names = new Set();
  let depth = 0;
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]]/g)) {
    const token = match[0];
    if (token === '{' || token === '[') ++depth;
    else if (token === '}' || token === ']') --depth;
    else if (depth === 1 && /^\s*:/.test(text.slice(match.index + token.length))) {
      const name = JSON.parse(token).toLowerCase();
      requireValid(!names.has(name) && !['constructor', '__proto__', 'prototype'].includes(name), error);
      names.add(name);
    }
  }
  return config;
}

function keeper(cwd, server, text) {
  const redact = ['GameID', 'Game ID', 'GameInfo'];
  if (text) {
    const config = parseConfig(text);
    for (const [key, value] of Object.entries(config)) {
      requireValid(!/(?:dir|directory|path|file)$/i.test(key), 'Remove Core Keeper path overrides.');
      if (/^(password|gameid)$/i.test(key) && value) {
        requireValid(typeof value === 'string' && value.length <= 28);
        redact.push(value);
      }
    }
  }
  const folder = path.join(cwd, 'keeper');
  return {
    // The Windows distribution requires batch mode and uses the GPU for world generation.
    args: ['-batchmode', '-datapath', folder, '-world', '0', '-worldname', server.world,
      '-maxplayers', String(server.slots), '-ip', '127.0.0.1', '-port', String(server.port),
      '-logfile', path.join(folder, 'server.log')],
    redact, stopSignal: 'WINDOW_CLOSE',
  };
}

function dragonwilds(server, text) {
  const reason = 'Check DedicatedServer.ini, owner, protected world, distinct admin password, server name and default world.';
  const values = new Map();
  let section = false, seen = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || /^[;#]/.test(line)) continue;
    if (line.startsWith('[')) {
      section = line === '[/Script/Dominion.DedicatedServerSettings]';
      requireValid(!section || !seen, reason);
      seen ||= section;
      continue;
    }
    if (!/^[.!+-]?\s*(?:OwnerId|ServerName|DefaultWorldName|AdminPassword|(?:Default)?WorldPassword)\s*=/i.test(line)) continue;
    const entry = /^(OwnerId|ServerName|DefaultWorldName|AdminPassword|WorldPassword)=(.+)$/.exec(line);
    requireValid(section && entry && !values.has(entry[1]), reason);
    values.set(entry[1], entry[2]);
  }
  const owner = values.get('OwnerId'), admin = values.get('AdminPassword'), join = values.get('WorldPassword');
  requireValid(typeof owner === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(owner) &&
    !/^your[_-]player[_-]id/i.test(owner) && secret(admin) && secret(join) && admin !== join &&
    values.get('ServerName') === server.name && values.get('DefaultWorldName') === server.world, reason);
  requireValid(server.slots === 6, 'Dragonwilds uses the native six-player setting.');
  return { args: ['-log', '-NewConsole', '-Port=' + server.port], redact: [owner, admin, join], stopSignal: 'OPERATOR_EXIT' };
}

function echoes(server, text) {
  const config = parseConfig(text);
  const local = (value, dir) => typeof value === 'string' &&
    [dir, './' + dir, dir + '/', './' + dir + '/'].includes(value.replaceAll('\\', '/'));
  requireValid(config.name === server.name && secret(config.password) && config.address === '127.0.0.1' &&
    config.port === server.port && config.maxConnections === server.slots &&
    [1, 2, 5, 10, 15, 30].includes(config.saveFreqMins) &&
    local(config.gameDataDir, 'GameData') && local(config.worldDataDir, 'world') && local(config.logsDir, 'logs') &&
    Object.keys(config).every(key => !/(?:dir|directory|path|file)$/i.test(key) ||
      ['gameDataDir', 'worldDataDir', 'logsDir'].includes(key)),
    'Match Echoes name, port, capacity, password, loopback address, autosave and local game, world and log folders.');
  return { args: [], redact: [config.password], stopSignal: 'OPERATOR_EXIT' };
}

function complete(dir, candidate) {
  try { inspect(dir, candidate); return true; } catch { return false; }
}

function launch({ cwd, server }, candidate) {
  const { def, text } = inspect(cwd, candidate);
  requireValid(server && (!server.game || server.game === def.id) &&
    typeof server.name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(server.name) &&
    server.name.trim() === server.name && typeof server.world === 'string' && safePart(server.world) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(server.world), 'Invalid server name or world label.');
  requireValid(Number.isInteger(server.port) && server.port >= 1024 && server.port <= 65534 &&
    Number.isInteger(server.slots) && server.slots > 0 && server.slots <= def.maxSlots, 'Invalid ports or slots.');
  for (const lock of ['.lwc-process.lock', '.lwc-switch']) {
    requireValid(!stat(path.join(path.dirname(cwd), lock)), 'World server instance is locked.');
  }
  const spec = def.id === 'corekeeper' ? keeper(cwd, server, text)
    : def.id === 'runescapedragonwilds' ? dragonwilds(server, text) : echoes(server, text);
  return { env: {}, ...spec };
}

module.exports = { definitions, complete, launch };
