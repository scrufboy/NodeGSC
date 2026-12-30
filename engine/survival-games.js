'use strict';

// Prepared, stopped Windows installations. Never run launchers, import a
// script, or copy a password into argv, the environment or an error.
// The supervisor checks the entire private installation and owns the PID.
// See docs/Survival-games.md for the limits of each stop request.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, appId, exe, defaultPort, defaultSlots, maxSlots, portSpan, description, extra = {}) {
  const row = catalogue.find(item => item.code === code);
  if (row?.appId !== appId) throw Error('Unexpected survival catalogue identity.');
  return Object.freeze({
    id: code.toLowerCase(), code, name: row.name, appId, family: 'survival',
    executable: Object.freeze({ win32: exe, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    defaultPort, defaultSlots, maxSlots, portSpan, transport: 'udp', queryOffset: 0,
    manual: true, storage: 'installation', slotMode: 'initial-config',
    requiresPassword: false, passwordLabel: '', description, ...extra,
  });
}

const definitions = Object.freeze([
  define('EGS', 530870, 'DedicatedServer/EmpyrionDedicated.exe', 30000, 8, 64, 5,
    'Import an unlisted password-protected server. Match dedicated.yaml. Ctrl+C requests shutdown. Verify child playfields before backup.',
    { transport: 'both' }),
  define('SW', 1247090, 'server64.exe', 25564, 8, 32, 3,
    'Import a licensed Stormworks server with a named save under server_data. Save in game before Ctrl+C. Stop alone does not guarantee a save.'),
  define('VoyagersOfNera', 3937860, 'BoatGame/Binaries/Win64/BoatGameServer-Win64-Shipping.exe', 7777, 10, 10, 2,
    'Prepared password-protected island. Match the host INI. Wait for autosave before Ctrl+C. Native save-on-exit is unverified.'),
  define('PlanesOfPain', 2227360, 'PlainsOfPain.exe', 7777, 10, 200, 2,
    'Prepared private Plains of Pain JSON. World selects the save namespace. Verify autosave before Ctrl+C. Native save-on-exit is unverified.',
    { queryOffset: 1 }),
]);

const config = {
  egs: 'dedicated.yaml',
  sw: 'server_data/server_config.xml',
  voyagersofnera: 'BoatGame/Saved/PersistedData/CustomConfig/CustomHostServerUserSettings.ini',
  planesofpain: 'configs/server.json',
};

function check(ok, message = 'Missing or invalid survival server files.') {
  if (!ok) throw Error(message);
}
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const simple = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(name) &&
  !/^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])$/i.test(name);
const protectedGame = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{8,64}$/.test(value);
const legal = part => part && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part);

function trusted(definition) {
  const d = definitions.find(item => item.id === definition?.id);
  check(d && d.code === definition.code && d.appId === definition.appId &&
    d.executable.win32 === definition.executable?.win32, 'Unexpected survival profile.');
  return d;
}

function checkImage(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const mz = Buffer.alloc(64), pe = Buffer.alloc(94);
    check(fs.readSync(fd, mz, 0, 64, 0) === 64 && mz.readUInt16LE(0) === 0x5a4d);
    const offset = mz.readUInt32LE(60);
    check(offset >= 64 && fs.readSync(fd, pe, 0, pe.length, offset) === pe.length);
    const flags = pe.readUInt16LE(22), count = pe.readUInt16LE(6), size = pe.readUInt16LE(20);
    check(pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === 0x8664 &&
      pe.readUInt16LE(24) === 0x20b && (flags & 2) && !(flags & 0x2000) &&
      size >= 70 && count && offset + 24 + size + count * 40 <= fs.fstatSync(fd).size &&
      [2, 3].includes(pe.readUInt16LE(92)), 'A Windows x64 server executable is required.');
  } finally { fs.closeSync(fd); }
}

function inspect(cwd, def) {
  check(typeof cwd === 'string' && path.isAbsolute(cwd) && path.resolve(cwd) === cwd &&
    cwd !== path.parse(cwd).root && !cwd.startsWith('\\\\'));
  let dir = path.parse(cwd).root;
  for (const part of cwd.slice(dir.length).split(path.sep)) {
    check(legal(part) && stat(dir = path.join(dir, part))?.isDirectory());
  }
  check(!path.relative(cwd, fs.realpathSync.native(cwd)));
  function folder(relative) {
    let parent = cwd;
    if (relative) for (const part of relative.split('/')) {
      check(legal(part) && stat(parent = path.join(parent, part))?.isDirectory(), 'Missing or redirected server directory.');
    }
    return parent;
  }
  function file(relative, max = Infinity) {
    const parts = relative.split('/');
    const leaf = parts.pop();
    check(legal(leaf));
    const full = path.join(folder(parts.join('/')), leaf);
    const info = stat(full);
    check(info?.isFile() && info.nlink === 1 && info.size && info.size <= max);
    return full;
  }
  checkImage(file(def.executable.win32));
  switch (def.id) {
    case 'egs': {
      checkImage(file('PlayfieldServer/EmpyrionPlayfieldServer.exe'));
      folder('DedicatedServer/EmpyrionDedicated_Data');
      folder('Saves');
      if (stat(path.join(cwd, 'Saves', 'Games'))) folder('Saves/Games');
      const log = stat(path.join(cwd, 'NodeGSC-Empyrion.log'));
      check(!log || (log.isFile() && log.nlink === 1), 'Invalid Empyrion log target.');
      break;
    }
    case 'sw':
      folder('rom/data');
      folder('server_data/saves');
      break;
    case 'voyagersofnera':
      file('BoatGame/Content/Paks/pakchunk0-WindowsServer.pak');
      break;
    case 'planesofpain':
      file('UnityPlayer.dll');
      folder('PlainsOfPain_Data');
      folder('worlds');
      break;
  }
  const settings = file(config[def.id], 1024 * 1024);
  return { file, folder, checkExisting(relative) {
    if (stat(path.join(cwd, relative))) folder(relative);
  }, read() {
    const raw = fs.readFileSync(settings, 'utf8').replace(/^\ufeff/, '');
    check(!/[\0\ufffd]/.test(raw), 'Use a UTF-8 server configuration.');
    return raw;
  } };
}

function complete(dir, definition) {
  try { inspect(dir, trusted(definition)); return true; }
  catch { return false; }
}

function unique(map, key, value) {
  check(!map.has(key), 'Duplicate server option.');
  map.set(key, value);
}

// Deliberately small YAML subset. Only flat, plain/quoted scalar values in
// the two stock sections. Reject aliases, merges and external save roots.
function empyrion(local, server) {
  let section;
  const sections = new Map();
  const managed = ['Srv_Name', 'Srv_Port', 'Srv_MaxPlayers', 'Srv_Public', 'Tel_Enabled', 'SaveDirectory',
    'Srv_Password', 'GameName', 'CustomScenario'];
  const error = 'Use a private dedicated.yaml with local Saves, Telnet off and matching server settings.';
  for (const line of local.read().split(/\r\n?|\n/)) {
    if (!line.trim() || /^ *#/.test(line)) continue;
    const group = /^(ServerConfig|GameConfig): *(?:#.*)?$/.exec(line);
    if (group) {
      section = new Map();
      unique(sections, group[1], section);
      continue;
    }
    const match = /^ {2}([A-Za-z][\w]*): *(?:"([^"\\]*)"|'([^']*)'|([a-zA-Z0-9_ .-]*?)) *(?:#.*)?$/.exec(line);
    check(section && match, error);
    const key = managed.find(item => item.toLowerCase() === match[1].toLowerCase());
    if (key) check(key === match[1], error);
    const value = match[2] ?? match[3] ?? match[4];
    unique(section, match[1].toLowerCase(), value);
    if (/^(SaveDirectory|CustomScenario)$/i.test(match[1])) {
      check(match[1] === 'SaveDirectory' ? value === 'Saves' : legal(value) && !value.includes('..'), error);
    }
  }
  const options = sections.get('ServerConfig'), game = sections.get('GameConfig');
  check(options?.get('srv_name') === server.name && options.get('srv_port') === String(server.port) &&
    options.get('srv_maxplayers') === String(server.slots) && options.get('srv_public') === 'false' &&
    options.get('tel_enabled') === 'false' && options.get('savedirectory') === 'Saves' &&
    protectedGame(options.get('srv_password')) && game?.get('gamename') === server.world, error);
  local.checkExisting('Saves/Games/' + server.world);
  return ['-batchmode', '-nographics', '-logFile', 'NodeGSC-Empyrion.log'];
}

function stormworks(local, server) {
  const error = 'Match server_data/server_config.xml to the selected name, port, slots and protected named save.';
  const xml = local.read().trim().replace(/^<\?xml\s+[^?]*\?>\s*/, '');
  check(!/<!|&#|\.{2}[/\\]|[a-z]:[/\\]|\\\\/i.test(xml) && xml.endsWith('</server_data>'), error);
  const root = /^<server_data\s+([^<>]*)>/.exec(xml);
  check(root && xml.lastIndexOf('<server_data') === 0, error);
  const values = new Map();
  const rest = root[1].replace(/(?:^|\s+)([a-z][\w]*)="([^"]*)"/g, (_, key, value) => {
    unique(values, key, value);
    return '';
  });
  check(!rest.trim() && values.get('port') === String(server.port) && values.get('name') === server.name &&
    values.get('max_players') === String(server.slots) && values.get('save_name') === server.world &&
    protectedGame(values.get('password')), error);
  for (const match of xml.matchAll(/\bpath\s*=\s*(['"])(.*?)\1/gi)) {
    const parts = match[2].split(/[\\/]/);
    check(parts[0] === 'rom' && parts.length > 1 && parts.every(legal), error);
  }
  local.file('server_data/saves/' + server.world + '/scene.xml');
  return ['+server_dir', local.folder('server_data')];
}

function nera(local, server) {
  const options = new Map();
  const error = 'Match the private Voyagers of Nera host settings to the server name and slots.';
  let section = false;
  for (const text of local.read().split(/\r\n?|\n/)) {
    const line = text.trim();
    if (!line || /^[;#]/.test(line)) continue;
    if (line.startsWith('[')) { section = line === '[/Script/BoatGame.BGCustomHostServerSettings]'; continue; }
    if (!/^[+.!-]?\s*(HostServerDisplayName|HostServerPassword|MaxPlayers|AutosaveTimerSeconds)\s*=/i.test(line)) continue;
    const entry = /^(HostServerDisplayName|HostServerPassword|MaxPlayers|AutosaveTimerSeconds)=(.*)$/.exec(line);
    check(section && entry, error);
    unique(options, entry[1], entry[2]);
  }
  check(options.get('HostServerDisplayName') === server.name && protectedGame(options.get('HostServerPassword')) &&
    options.get('MaxPlayers') === String(server.slots) && /^[1-9]\d*$/.test(options.get('AutosaveTimerSeconds')), error);
  return ['-log', '-Port=' + server.port];
}

function plains(local, server) {
  let raw;
  // Do not forward syntax errors that could include a password.
  try { raw = JSON.parse(local.read()); }
  catch { throw Error('Check the Plains of Pain server JSON.'); }
  check(raw && raw.serverName === server.name && raw.maxPlayers === server.slots && raw.port === server.port &&
    raw.queryPort === server.port + 1 && protectedGame(raw.password) &&
    Number.isSafeInteger(raw.worldId) && raw.worldId > 0 && Number.isSafeInteger(raw.seed) &&
    Number.isSafeInteger(raw.mapId) && raw.mapId >= 0 && [11, 21, 31, 41, 51].includes(raw.worldSize) &&
    Number.isInteger(raw.difficulty) && raw.difficulty >= 0 && raw.difficulty <= 4 &&
    !Object.keys(raw).some(key => /^(?:userdir|namespace|config)$/i.test(key)),
    'Use a protected Plains of Pain server.json with matching slots and ports and no path overrides.');
  local.checkExisting('worlds/' + server.world);
  return ['-nographics', '-batchmode', '-ignorecompilererrors', '-cc', '-config', 'configs/server.json',
    '-port', String(server.port), '-queryPort', String(server.port + 1),
    '-userdir', local.folder('worlds'), '-namespace', server.world];
}

const builders = { egs: empyrion, sw: stormworks, voyagersofnera: nera, planesofpain: plains };

function launch({ cwd, server }, definition) {
  const def = trusted(definition);
  check(server && (!server.game || server.game === def.id) && simple(server.world) &&
    typeof server.name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(server.name) &&
    server.name.trim() === server.name, 'Invalid server identity or world.');
  check(Number.isInteger(server.port) && server.port >= 1024 && server.port + def.portSpan <= 65536 &&
    Number.isInteger(server.slots) && server.slots > 0 && server.slots <= def.maxSlots, 'Invalid ports or slots.');
  const local = inspect(cwd, def);
  for (const marker of ['.lwc-process.lock', '.lwc-switch']) {
    check(!stat(path.join(path.dirname(cwd), marker)), 'Survival instance locked.');
  }
  const args = builders[def.id](local, server);
  return { args, env: {}, stopSignal: 'CTRL_C_EVENT' };
}

module.exports = { definitions, launch, complete };
