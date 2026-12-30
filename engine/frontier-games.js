'use strict';

// Windows foreground processes only. The manager verifies the whole game tree,
// holds its process lock and snapshots the entire installation while offline.
// See docs/Frontier-games.md for the accepted distribution and save layouts.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, appId, executable, defaultPort, defaultSlots, maxSlots, description, options = {}) {
  const builtin = catalogue.find(row => row.code === code);
  if (!builtin || builtin.appId !== appId) throw Error('Frontier catalogue identity changed.');
  return Object.freeze({
    id: code.toLowerCase(), code, name: builtin.name, appId, family: 'frontier',
    defaultPort, defaultSlots, maxSlots, queryOffset: 0, passwordLabel: '', requiresPassword: false,
    slotMode: 'launch', storage: 'installation', transport: 'udp', portSpan: 2,
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    executable: Object.freeze({ win32: executable, linux: 'unsupported' }),
    description, ...options,
  });
}

const definitions = Object.freeze([
  define('CubicOdyssey', 3858450, 'server/CubicOdysseyServer.exe', 27001, 10, 20,
    'Private Adventure lobby. Reserve 15 UDP ports. Keep the lobby key private. Stop sends quit.', { portSpan: 15 }),
  define('Nightingale', 3796810, 'NWX/Binaries/Win64/NWXServer-Win64-Shipping.exe', 7777, 6, 6,
    'Loopback realm. The first joining player can import realms. Stop sends Ctrl+C.'),
  define('RisingWorld', 339010, 'RisingWorldServer.exe', 4254, 16, 64,
    'Use an isolated network. Even with loopback requested, Windows opened wildcard UDP sockets on the base port and a dynamic port, plus a dynamic loopback TCP listener. The game uses base + 1. Keep visibility, HTTP and RCON off in server.properties. Offline LAN play requires the in-game host. Stop sends quit.', { transport: 'both' }),
  define('SCUM', 3792580, 'SCUM/Binaries/Win64/SCUMServer.exe', 7777, 64, 64,
    'Import a password-protected server. Network listener. Match the name and slots in ServerSettings.ini. Reserve three ports. Stop sends Ctrl+C.',
    { manual: true, portSpan: 3 }),
  define('Shatterline', 4167970, 'Bin.Release.Dedicated/Shatterline_Server.exe', 30090, 10, 12,
    'Import a private playlist with a password. Match its name, port and player limits. Bans expire on restart. Stop sends quit.',
    { manual: true, slotMode: 'initial-config' }),
  define('Soulmask', 3017310, 'WS/Binaries/Win64/WSServer-Win64-Shipping.exe', 8777, 20, 60,
    'Level01_Main. Request loopback binding. Reserve three ports including the maintenance port. Stop sends Ctrl+C.',
    { portSpan: 3, queryOffset: 1, transport: 'both' }),
  define('Windrose', 4129620, 'R5/Binaries/Win64/WindroseServer-Win64-Shipping.exe', 7777, 8, 8,
    'Import a prepared password-protected direct server on loopback. Match ServerDescription.json. Stop sends Ctrl+C.',
    { manual: true, transport: 'both', queryOffset: 1, slotMode: 'initial-config' }),
]);

function check(ok, msg = 'Missing, linked or invalid Frontier installation file.') {
  if (!ok) throw new Error(msg);
}
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const safe = name => name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
function trusted(definition) {
  const def = definitions.find(row => row.id === definition?.id);
  check(def && def.code === definition.code && def.appId === definition.appId &&
    def.executable.win32 === definition.executable?.win32, 'Unknown Frontier server.');
  return def;
}

function installation(dir) {
  check(typeof dir === 'string' && path.isAbsolute(dir) && path.resolve(dir) === dir &&
    !dir.startsWith('\\\\') && dir !== path.parse(dir).root);
  let cursor = path.parse(dir).root;
  for (const part of dir.slice(cursor.length).split(path.sep)) {
    check(safe(part) && stat(cursor = path.join(cursor, part))?.isDirectory());
  }
  check(!path.relative(dir, fs.realpathSync.native(dir)));
  function folder(key) {
    let current = dir;
    if (key) for (const part of key.split('/')) {
      check(safe(part) && stat(current = path.join(current, part))?.isDirectory());
    }
    return current;
  }
  function file(key, limit = Infinity) {
    const parts = key.split('/'), name = parts.pop();
    check(safe(name));
    const absolute = path.join(folder(parts.join('/')), name);
    const s = stat(absolute);
    check(s?.isFile() && s.nlink === 1 && s.size > 0 && s.size <= limit);
    return absolute;
  }
  function read(key) {
    const raw = fs.readFileSync(file(key, 1024 * 1024), 'utf8').replace(/^\ufeff/, '');
    check(!/[\0\ufffd]/.test(raw));
    return raw;
  }
  function json(key) {
    // Never relay parser errors containing operator settings to the UI.
    try { return JSON.parse(read(key)); }
    catch { throw Error('Invalid or missing private server JSON.'); }
  }
  return { folder, file, read, json };
}

// Unreal's small launcher can hand off to another PID. Select the in-tree
// shipping image explicitly. UE servers can use either PE subsystem with -log.
function image(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const mz = Buffer.alloc(64), pe = Buffer.alloc(94);
    check(fs.readSync(fd, mz, 0, mz.length, 0) === mz.length && mz.readUInt16LE(0) === 0x5a4d);
    const pos = mz.readUInt32LE(60);
    check(pos >= 64 && fs.readSync(fd, pe, 0, pe.length, pos) === pe.length && pe.readUInt32LE(0) === 0x4550);
    const flags = pe.readUInt16LE(22), size = pe.readUInt16LE(20), sections = pe.readUInt16LE(6);
    check(pe.readUInt16LE(4) === 0x8664 && pe.readUInt16LE(24) === 0x20b && (flags & 2) && !(flags & 0x2000) &&
      size >= 70 && sections > 0 && pos + 24 + size + sections * 40 <= fs.fstatSync(fd).size &&
      [2, 3].includes(pe.readUInt16LE(92)), 'Expected a Windows x64 server executable.');
  } finally { fs.closeSync(fd); }
}

const cubic = 'config/server_config.txt';
const scum = 'SCUM/Saved/Config/WindowsServer/ServerSettings.ini';
const playlist = 'Bin.Release.Dedicated/game_server_config.json';
const windrose = 'R5/ServerDescription.json';
const projects = { nightingale: 'NWX', scum: 'SCUM', soulmask: 'WS', windrose: 'R5' };
function inspect(dir, def) {
  const local = installation(dir);
  image(local.file(def.executable.win32));
  const project = projects[def.id];
  if (project) {
    const paks = project + '/Content/Paks';
    const archives = fs.readdirSync(local.folder(paks)).filter(name => /\.pak$/i.test(name));
    check(archives.length, 'Missing server content archives.');
    for (const name of archives) local.file(paks + '/' + name);
    if (stat(path.join(dir, project, 'Saved'))) local.folder(project + '/Saved');
  }
  switch (def.id) {
    case 'cubicodyssey': local.file(cubic + '.sample'); break;
    case 'nightingale': local.file('NWX/Config/ExampleServerSettings.ini'); break;
    case 'risingworld':
      for (const key of ['UnityPlayer.dll', 'GameAssembly.dll', 'Data/globalgamemanagers']) local.file(key);
      break;
    case 'scum': local.file(scum); break;
    case 'shatterline': local.file(playlist); break;
    case 'windrose': local.file(windrose); break;
  }
  return local;
}

function complete(dir, definition) {
  try { inspect(dir, trusted(definition)); return true; }
  catch { return false; }
}

// Seed only a missing private lobby. Never edit an existing galaxy or
// convert a public operator config silently. CLI ports also pin the range.
function cubicSettings(local, { name, port, slots }) {
  const file = path.join(local.folder('config'), 'server_config.txt');
  if (!stat(file)) {
    const lines = ['GameParams {', '  m_server ServerParams {',
      '    startingPort ' + port, '    endingPort ' + (port + 14),
      '    serverName "' + name + '"', '    serverPassword ""',
      '    maxPlayers ' + slots, '    galaxySeed 0', '    allowRelaying FALSE',
      '    privateServer TRUE', '    enableCrashDumps FALSE', '    enableLogging FALSE', '  }', '}', ''];
    fs.writeFileSync(file, lines.join('\r\n'), { flag: 'wx', mode: 0o600, flush: true });
  }
  const raw = local.read(cubic);
  const field = key => {
    const lines = raw.split(/\r\n?|\n/).map(line => line.trim())
      .filter(line => line.split(/\s+/)[0].toLowerCase() === key.toLowerCase());
    check(lines.length === 1 && lines[0].startsWith(key + ' '), 'Check the Cubic Odyssey server configuration.');
    return lines[0].slice(key.length).trim();
  };
  check(field('privateServer') === 'TRUE' && field('serverName') === '"' + name + '"' &&
    field('startingPort') === String(port) && field('endingPort') === String(port + 14) &&
    field('maxPlayers') === String(slots), 'Match the private lobby name, slots and 15-port range in config/server_config.txt.');
}

const protectedByOwner = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{8,64}$/.test(value);
function scumSettings(local, { name, slots }) {
  let general = false;
  const values = new Map();
  for (const raw of local.read(scum).split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || /^[;#]/.test(line)) continue;
    if (line.startsWith('[')) { general = line === '[General]'; continue; }
    const pair = /^[+.!-]?\s*scum\.(ServerPassword|ServerName|MaxPlayers)\s*=(.*)$/i.exec(line);
    if (!pair) continue;
    const key = pair[1].toLowerCase();
    check(general && !values.has(key) && line.startsWith('scum.' + pair[1] + '='), 'Ambiguous SCUM server setting.');
    values.set(key, pair[2]);
  }
  check(values.get('servername') === name && values.get('maxplayers') === String(slots) &&
    protectedByOwner(values.get('serverpassword')), 'Supply a protected SCUM ServerSettings.ini with matching name and slots.');
}

function shatterlineSettings(local, { name, port, slots }) {
  const config = local.json(playlist);
  check(config?.server_name === name && config.server_port === port && protectedByOwner(config.server_password) &&
    config.auto_start === true && ['EU', 'NA', 'SA', 'ASIA'].includes(config.server_region),
    'Use a password-protected Shatterline playlist with matching server name and port.');
  // Limits are per mission, never an invented global command-line flag.
  const entries = Object.values(config).filter(Array.isArray).flat().filter(item => typeof item?.mission === 'string');
  check(entries.length && entries.every(item => item.max_players_count === slots &&
    Number.isInteger(item.min_players_to_start) && item.min_players_to_start > 0 && item.min_players_to_start <= slots),
    'Use a Shatterline playlist with a consistent player limit.');
}

function windroseSettings(local, { name, port, slots }) {
  const raw = local.read(windrose);
  let document;
  try { document = JSON.parse(raw); }
  catch { throw Error('Invalid private Windrose server JSON.'); }
  const config = document?.ServerDescription_Persistent;
  check(config && typeof config === 'object' && !Array.isArray(config), 'Missing Windrose ServerDescription_Persistent settings.');
  // The server reads a nested block. Never let flat or duplicate fields mask
  // a different binding. JSON.parse alone silently takes the last duplicate.
  const fields = ['ServerDescription_Persistent', 'ServerName', 'MaxPlayerCount', 'UseDirectConnection',
    'DirectConnectionServerPort', 'DirectConnectionProxyAddress', 'P2pProxyAddress',
    'CanLaunchMultipleServerInstances', 'IsPasswordProtected', 'Password'];
  const keys = new Map(fields.map(field => [field.toLowerCase(), field]));
  const seen = new Set();
  for (const [, token, colon] of raw.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?/g)) {
    if (!colon) continue;
    const key = JSON.parse(token);
    const expected = keys.get(key.toLowerCase());
    if (!expected) continue;
    check(key === expected && !seen.has(key) && (key === 'ServerDescription_Persistent' || Object.hasOwn(config, key)),
      'Ambiguous Windrose server settings.');
    seen.add(key);
  }
  check(config.ServerName === name && config.MaxPlayerCount === slots && config.UseDirectConnection === true &&
    config.DirectConnectionServerPort === port && config.IsPasswordProtected === true && protectedByOwner(config.Password) &&
    (!Object.hasOwn(config, 'CanLaunchMultipleServerInstances') || config.CanLaunchMultipleServerInstances === false),
    'Use a protected direct Windrose server with matching name, port and slots in ServerDescription_Persistent.');
  check(config.DirectConnectionProxyAddress === '127.0.0.1' && config.P2pProxyAddress === '127.0.0.1',
    'Set both Windrose addresses in ServerDescription_Persistent to 127.0.0.1 (DirectConnectionProxyAddress and P2pProxyAddress).');
}

// The Unity server reads server.properties even when it receives command
// line overrides. Keep network settings consistent in both places. The
// web query port is derived from Server_Port and is disabled here.
function risingSettings(local, port) {
  const file = path.join(local.folder(''), 'server.properties');
  const expected = {
    Server_IP: '127.0.0.1', Server_Port: String(port + 1), Server_Visible: 'False',
    Server_WebserverEnabled: 'False', Server_WebserverExposePlugins: 'False',
    RCON_Enabled: 'False', Server_RestartEnabled: 'False', Server_Input: 'True',
    Server_EnablePortCheck: 'False', Server_NoAbort: 'True',
  };
  if (!stat(file)) {
    const lines = Object.entries(expected).map(([key,value]) => key + '=' + value + '\r\n');
    fs.writeFileSync(file, lines.join(''), { flag: 'wx', mode: 0o600, flush: true });
  }
  const settings = new Map();
  for (const line of local.read('server.properties').split(/\r\n?|\n/)) {
    if (/^\s*(?:#|;|$)/.test(line)) continue;
    const item = /^\s*([\w.-]+)\s*=(.*)$/.exec(line);
    if (!item || settings.has(item[1].toLowerCase())) {
      throw Object.assign(Error('Check server.properties for malformed or duplicate settings.'), {expose:true});
    }
    settings.set(item[1].toLowerCase(), {key:item[1], value:item[2].trim()});
  }
  for (const [key,value] of Object.entries(expected)) {
    const current = settings.get(key.toLowerCase());
    // Server_NoAbort is a documented optional override absent from stock
    // templates. Never assume an absent network control means disabled.
    if (!current && key === 'Server_NoAbort') continue;
    if (current?.key !== key || current.value.toLowerCase() !== value.toLowerCase()) {
      throw Object.assign(Error('Set ' + key + '=' + value + ' in server.properties before starting Rising World.'), {expose:true});
    }
  }
}

function launch({ cwd, server }, definition) {
  const def = trusted(definition);
  check(server && (!server.game || server.game === def.id), 'Frontier game mismatch.');
  const { port, slots, name, world } = server;
  check(Number.isInteger(port) && port >= 1024 && port + def.portSpan <= 65536 &&
    Number.isInteger(slots) && slots > 0 && slots <= def.maxSlots, 'Invalid Frontier ports or slots.');
  check(typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(name) && name.trim() === name &&
    typeof world === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world) && safe(world), 'Invalid server or world name.');
  const local = inspect(cwd, def);
  for (const marker of ['.lwc-process.lock', '.lwc-switch']) {
    check(!stat(path.join(path.dirname(cwd), marker)), 'Frontier instance locked.');
  }
  const interrupt = args => ({ args, env: {}, stopSignal: 'CTRL_C_EVENT' });
  const quit = args => ({ args, env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit' });
  switch (def.id) {
    case 'cubicodyssey':
      cubicSettings(local, server);
      return quit(['-Port=' + port, '-MaxPort=' + (port + 14), '-MaxNumPlayers=' + slots, '-Gamemode=adventure']);
    case 'nightingale':
      return interrupt(['-log', '-multihome=127.0.0.1', '-port=' + port,
        '-ini:Game:[/Script/Engine.GameSession]:MaxPlayers=' + slots]);
    case 'risingworld':
      if (server.allowRisingWorldNetwork !== true) {
        throw Object.assign(Error('Rising World requires external network permission for this server.'),{expose:true});
      }
      // The plugin reserves the base port and keeps HTTP, RCON and visibility off.
      risingSettings(local,port);
      return quit(require('./game-ports').plan('risingworld',{
        name,port,ip:'127.0.0.1',maxPlayers:slots,map:world,
      }));
    case 'scum':
      check(port + 2 < 27020 || port + 2 > 27050, 'Choose a SCUM query port outside the Steam range.');
      scumSettings(local, server);
      return interrupt(['-log', '-port=' + port, '-MaxPlayers=' + slots]);
    case 'shatterline':
      shatterlineSettings(local, server);
      return quit(['+sv_port', String(port), '--server_config', 'game_server_config.json']);
    case 'soulmask':
      return interrupt(['Level01_Main', '-server', '-log', '-UTF8Output', '-forcepassthrough',
        '-MULTIHOME=127.0.0.1', '-Port=' + port, '-QueryPort=' + (port + 1), '-EchoPort=' + (port + 2),
        '-SteamServerName=' + name, '-MaxPlayers=' + slots]);
    case 'windrose':
      windroseSettings(local, server);
      return interrupt(['-log', '-MULTIHOME=127.0.0.1', '-PORT=' + port, '-QUERYPORT=' + (port + 1)]);
    default: throw Error('Unsupported Frontier server.');
  }
}

module.exports = { definitions, launch, complete };
