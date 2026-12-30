'use strict';

// Windows dedicated servers. See docs/Hosting-games.md for the exact scope,
// evidence and outstanding live checks. No launcher, shell or custom options.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, expected, executable, options) {
  const rows = catalogue.filter(row => row.code === code);
  if (rows.length !== 1 || rows[0].appId !== expected) throw Error('Hosting catalogue mismatch.');
  const { name, appId } = rows[0];
  const { required, ...properties } = options;
  return Object.freeze({
    id: code.toLowerCase(), code, name, appId, defaultSlots: 8,
    queryOffset: 0, portSpan: 2, slotMode: 'launch', storage: 'installation',
    passwordLabel: 'No managed password', requiresPassword: false,
    ...properties, required: Object.freeze(required),
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    executable: Object.freeze({ win32: executable, linux: 'unsupported' }),
  });
}

const ark = {
  defaultPort: 7777, defaultSlots: 10, maxSlots: 70,
  requiresPassword: true, passwordLabel: 'Join password',
};
const arkNotice = 'May appear in public listings. Use a unique password visible to local process inspection. World selects the save directory.';

const definitions = Object.freeze([
  define('ARKSE', 376030, 'ShooterGame/Binaries/Win64/ShooterGameServer.exe', {
    ...ark, portSpan: 3,
    required: ['ShooterGame/Content/Maps/TheIslandSubMaps/TheIsland.umap'],
    description: 'Experimental Windows server on The Island. Reserve three UDP ports (game, peer, query). ' + arkNotice,
  }),
  define('ArkSurvivalAscended', 2430930, 'ShooterGame/Binaries/Win64/ArkAscendedServer.exe', {
    ...ark,
    required: ['ShooterGame/Content/Paks/pakchunk0-WindowsServer.utoc', 'ShooterGame/Content/Paks/pakchunk0-WindowsServer.ucas'],
    description: 'Experimental Windows server on The Island (Ascended). ' + arkNotice,
  }),
  define('ArkSAwithServerAPI', 2430930, 'ShooterGame/Binaries/Win64/ArkAscendedServer.exe', {
    ...ark, manual:true,
    required:['ShooterGame/Content/Paks/pakchunk0-WindowsServer.utoc','ShooterGame/Content/Paks/pakchunk0-WindowsServer.ucas',
      'ShooterGame/Binaries/Win64/Version.dll','ShooterGame/Binaries/Win64/ArkApi/AsaApi.dll'],
    description:'Import a trusted preconfigured single-process Ascended server with Server API. Verify plugin compatibility and loading in game logs. '+arkNotice,
  }),
  define('CE', 443030, 'ConanSandbox/Binaries/Win64/ConanSandboxServer-Win64-Shipping.exe', {
    defaultPort: 7777, maxSlots: 40, portSpan: 3,
    required: ['ConanSandbox/Content/Paks/pakchunk0-WindowsServer.utoc', 'ConanSandbox/Content/Paks/pakchunk0-WindowsServer.ucas'],
    description: 'Experimental Windows loopback bind. One default database per installation. Name and world are manager labels. Three UDP ports (game, pinger, query).',
  }),
  define('SE', 298740, 'DedicatedServer64/SpaceEngineersDedicated.exe', {
    defaultPort: 27016, maxSlots: 16, storage: 'installation',
    required: ['DedicatedServer64/Sandbox.Game.dll', 'Content/Data/Characters_Npc.sbc'],
    description: 'Experimental Windows loopback console. World selects an isolated configuration and saves folder. Name is a manager label.',
  }),
]);

// Always resolve the launch constants from this module, including when the
// common catalogue has added its own metadata or resolved a stop method.
function trusted(candidate) {
  const def = definitions.find(row => row.id === candidate?.id);
  if (def && def.code === candidate.code && def.appId === candidate.appId &&
      def.executable.win32 === candidate.executable?.win32) return def;
}

function directory(folder) {
  if (!path.isAbsolute(folder) || !fs.lstatSync(folder).isDirectory() ||
      path.relative(folder, fs.realpathSync.native(folder))) throw Error('Check isolated server directory.');
  return folder;
}

// Only read the headers needed to reject truncated files, DLLs masquerading
// as programs and non-Windows payloads. The installer owns provenance.
function program(file, stat) {
  if (stat.size < 512) return false;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size ||
        !opened.isFile() || opened.nlink !== 1) return false;
    const header = Buffer.alloc(64);
    if (fs.readSync(fd, header, 0, 64, 0) !== 64 || header.readUInt16LE(0) !== 0x5a4d) return false;
    const offset = header.readUInt32LE(60);
    if (offset < 64 || offset > stat.size - 64 || fs.readSync(fd, header, 0, 64, offset) !== 64) return false;
    // Space Engineers can ship a managed PE32 AnyCPU host under DedicatedServer64.
    const machine = header.readUInt16LE(4);
    const magic = header.readUInt16LE(24);
    return header.readUInt32LE(0) === 0x4550 && !(header.readUInt16LE(22) & 0x2000) &&
      ((machine === 0x8664 && magic === 0x20b) || (machine === 0x14c && magic === 0x10b));
  } finally { fs.closeSync(fd); }
}

function checkFile(root, relative, executable) {
  const parts = relative.split('/');
  const name = parts.pop();
  for (const part of parts) root = directory(path.join(root, part));
  const file = path.join(root, name);
  const stat = fs.lstatSync(file);
  return stat.isFile() && stat.nlink === 1 && stat.size > 0 && (!executable || program(file, stat));
}

function complete(folder, definition) {
  const def = trusted(definition);
  if (!def) return false;
  try {
    directory(folder);
    return checkFile(folder, def.executable.win32, true) &&
      def.required.every(file => checkFile(folder, file, false));
  } catch { return false; }
}

// The common launcher checks both full trees for special files, junctions
// and hard links. Recheck the directories and settings selected below.
function subdir(parent, part, create = false) {
  const folder = path.join(parent, part);
  if (!fs.lstatSync(folder, { throwIfNoEntry: false })) {
    if (!create) return undefined;
    fs.mkdirSync(folder, { mode: 0o700 });
  }
  return directory(folder);
}

function settings(folder, name) {
  const file = path.join(folder, name);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > 1024 * 1024) {
    throw Error('Check the existing dedicated server settings.');
  }
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function checkSave(saves, file) {
  if (!file) return;
  if (typeof file !== 'string' || !path.isAbsolute(file) || file.includes('\0') ||
      file.split(/[/\\]/).includes('..') || path.dirname(file) !== saves ||
      !path.basename(file) || /[:<>?"|*]|[ .]$/.test(path.basename(file))) {
    throw Error('Existing save must be directly inside this world’s Saves directory.');
  }
}

// Only accept ordinary local paths from stock XML. Reject ambiguous values,
// entities and redirects instead of trying to repair operator configuration.
function checkSession(folder, name, field, saves) {
  const xml = settings(folder, name);
  if (xml === undefined) return;
  const markers = xml.match(new RegExp('<(?:[\\w.-]+:)?' + field + '\\b', 'gi')) || [];
  const value = xml.match(new RegExp('<' + field + '\\s*>([^<&]*)</' + field + '\\s*>', 'i'));
  if (/<!|\0/.test(xml) || markers.length > 1 || (markers.length && !value &&
      !new RegExp('<' + field + '\\s*/>', 'i').test(xml))) {
    throw Error('Check Space Engineers world paths in the existing configuration.');
  }
  if (value) checkSave(saves, value[1]);
}

function engineers(cwd, server) {
  // Keep the stock defaults, configuration and worlds in one installation backup.
  const root = subdir(cwd, 'NodeGSCData', true);
  const folder = subdir(root, server.world, true);
  const saves = subdir(folder, 'Saves', true);
  checkSession(folder, 'SpaceEngineers-Dedicated.cfg', 'LoadWorld', saves);
  for (const base of [folder, saves]) checkSession(base, 'LastSession.sbl', 'Path', saves);
  return {
    args: ['-console', '-path', folder, '-ip', '127.0.0.1', '-port', String(server.port), '-maxPlayers', String(server.slots)],
    env: {}, stopSignal: 'CTRL_C_EVENT',
  };
}

function arkServer(server, password, ascended) {
  if (typeof password !== 'string' || !/^[a-z0-9_][a-z0-9_.-]{7,63}$/i.test(password) ||
      [server.world, server.name].some(v => v.toLowerCase().includes(password.toLowerCase()))) {
    throw Error('Set a distinct join password for ARK.');
  }
  const map = ascended ? 'TheIsland_WP' : 'TheIsland';
  const url = map + '?listen?SessionName=' + server.name + '?ServerPassword=' + password +
    '?AltSaveDirectoryName=' + server.world;
  const args = ascended
    ? [url, '-Port=' + server.port, '-WinLiveMaxPlayers=' + server.slots]
    : [url + '?Port=' + server.port + '?QueryPort=' + (server.port + 2) + '?MaxPlayers=' + server.slots];
  return { args: [...args, '-server', '-log'], env: {}, stopSignal: 'CTRL_C_EVENT' };
}

function launch({ cwd, data, server, password }, definition) {
  const def = trusted(definition);
  if (!def || !complete(cwd, def) || !server || (server.game !== undefined && server.game !== def.id)) {
    throw Error('Check the selected Windows dedicated server installation.');
  }
  if (path.basename(cwd) !== 'game' || directory(data) !== path.join(path.dirname(cwd), 'data')) {
    throw Error('Expected isolated game and data directories.');
  }
  const { port, slots, world, name } = server;
  if (!Number.isInteger(port) || port < 1024 || port + def.portSpan > 65536 ||
      !Number.isInteger(slots) || slots < 1 || slots > def.maxSlots ||
      typeof world !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world) ||
      /^(con|aux|prn|nul|com[1-9]|lpt[1-9])$/i.test(world) ||
      typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(name) || name !== name.trim()) {
    throw Error('Check the server name, save ID, capacity and port range.');
  }
  switch (def.code) {
    case 'SE': return engineers(cwd, server);
    case 'CE':
      subdir(path.join(cwd, 'ConanSandbox'), 'Saved');
      return {
        args: ['-log', '-MULTIHOME=127.0.0.1', '-Port=' + port, '-QueryPort=' + (port + 2), '-MaxPlayers=' + slots],
        env: {}, stopSignal: 'CTRL_C_EVENT',
      };
    case 'ARKSE':
    case 'ArkSAwithServerAPI':
    case 'ArkSurvivalAscended':
      subdir(path.join(cwd, 'ShooterGame'), 'Saved');
      return arkServer(server, password, def.code !== 'ARKSE');
    default: throw Error('Unsupported server.');
  }
}

module.exports = { definitions, launch, complete };
