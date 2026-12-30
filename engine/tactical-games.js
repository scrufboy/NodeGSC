'use strict';

// Direct Windows server images only. No shell, launcher, plug-in or service.
// The caller verifies the complete instance tree, takes the lock, checks
// the port span and owns the private console. See docs/Tactical-games.md.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, appId, root, image, defaultPort, defaultSlots, maxSlots, description, extra = {}) {
  const matches = catalogue.filter(row => row.code === code);
  if (matches.length !== 1 || matches[0].appId !== appId) throw Error('Tactical catalogue mismatch.');
  const source = code === 'CSGO';
  const { files = ['Content/Paks/pakchunk0-WindowsServer.pak'], ...options } = extra;
  return Object.freeze({
    id: code.toLowerCase(), code, name: matches[0].name, appId, defaultPort, defaultSlots, maxSlots,
    storage: 'installation', slotMode: 'launch', portSpan: 2, queryOffset: 1,
    requiresPassword: source, passwordLabel: source ? 'Join password' : 'No managed password',
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    executable: Object.freeze({ win32: source ? image : root + '/Binaries/Win64/' + image, linux: 'unsupported' }),
    root, required: Object.freeze(files.map(file => root + '/' + file)),
    description: 'Experimental Windows server. ' + description,
    ...options,
  });
}

const definitions = Object.freeze([
  define('CSGO', 740, 'csgo', 'srcds.exe', 27015, 10, 32,
    'Import original CS:GO SRCDS for a loopback game on Dust II. Use a compatible legacy client and a distinct password visible to local process inspection.', {
      manual: true, transport: 'both', queryOffset: 0, a2s: true,
      nativeSourceConsole: true, map: 'de_dust2',
      files: ['gameinfo.txt', 'bin/server.dll', 'maps/de_dust2.bsp', 'steam.inf'],
    }),
  define('INSS', 581330, 'Insurgency', 'InsurgencyServer-Win64-Shipping.exe', 27102, 8, 12,
    'Farmhouse Checkpoint Security requests loopback for gameplay. Query and other UDP sockets may bind to all network interfaces. Online sessions are possible without a server token.'),
  define('MORDHAU', 629800, 'Mordhau', 'MordhauServer-Win64-Shipping.exe', 7777, 16, 64,
    'Loopback bind on FFA The Pit. Slots are display only. Configure capacity in Game.ini.', {
      portSpan: 3, slotMode: 'display',
    }),
  define('PS', 746200, 'PostScriptum', 'PostScriptumServer.exe', 10027, 40, 80,
    'Squad 44 loopback bind with server rotation. Reserve game and both query ports.', {
      portSpan: 3, transport: 'both',
      files: ['Content/Paks/pakchunk0-WindowsServer.pak', 'ServerConfig/Server.cfg'],
    }),
  define('SQ', 403240, 'SquadGame', 'SquadGameServer.exe', 7787, 40, 100,
    'Squad loopback bind with server rotation. Reserve game and query pairs plus beacon. Custom server only.', {
      portSpan: 5, transport: 'both', queryOffset: 0,
      files: ['Content/Paks/pakchunk0-WindowsServer.pak', 'ServerConfig/Server.cfg'],
    }),
  define('GroundBranch', 476400, 'GroundBranch', 'GroundBranchServer-Win64-Shipping.exe', 7777, 8, 16,
    'Loopback bind using the installed server rotation.', {
      files: ['Content/Paks/pakchunk0-GroundBranch.pak'],
    }),
  define('ConanExilesLegacy', 443030, 'ConanSandbox', 'ConanSandboxServer-Win64-Shipping.exe', 7777, 10, 40,
    'Import the original conan-exiles-legacy Windows UE4 branch. Loopback bind. One database per installation.', {
      manual: true, portSpan: 3, queryOffset: 0,
      files: ['Content/Paks/Base.pak', 'Content/Paks/Assets.pak', 'Content/Paks/Characters.pak'],
    }),
  define('AstroColony', 2662210, 'AstroColony', 'AstroColonyServer.exe', 7777, 4, 8,
    'Fixed game port 7777. Server name may appear in the browser. Slots are display only. Review ServerSettings.ini before starting.', {
      slotMode: 'display', files: ['Content/Paks/AstroColony-WindowsServer.pak', 'Saved/Config/WindowsServer/ServerSettings.ini'],
    }),
]);

function trusted(game) {
  const d = definitions.find(row => row.id === game?.id);
  if (d && d.code === game.code && d.appId === game.appId && d.executable.win32 === game.executable?.win32) return d;
}

function directory(dir) {
  return fs.lstatSync(dir).isDirectory() && !path.relative(dir, fs.realpathSync.native(dir));
}

// Check only local headers and layout here. A matching PE header cannot
// authenticate the publisher or replace installer verification.
function check(base, relative, source) {
  const parts = relative.split('/');
  const name = parts.pop();
  for (const part of parts) {
    base = path.join(base, part);
    if (!directory(base)) return false;
  }
  const file = path.join(base, name);
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || !stat.size) return false;
  if (!/\.(exe|dll|bsp)$/i.test(name)) return true;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n || stat.ino !== opened.ino ||
        stat.dev !== opened.dev || stat.size !== opened.size) return false;
    const h = Buffer.alloc(64);
    const read = pos => fs.readSync(fd, h, 0, h.length, pos) === h.length;
    if (!read(0)) return false;
    if (name.endsWith('.bsp')) return stat.size > 1036n && h.toString('ascii', 0, 4) === 'VBSP';
    if (stat.size < 512n || h.readUInt16LE() !== 0x5a4d) return false;
    const offset = h.readUInt32LE(60);
    return offset >= 64 && offset <= Number(stat.size) - 64 && read(offset) &&
      h.readUInt32LE() === 0x4550 && h.readUInt16LE(4) === (source ? 0x14c : 0x8664) &&
      h.readUInt16LE(24) === (source ? 0x10b : 0x20b) && Boolean(h.readUInt16LE(22) & 0x2000) === name.endsWith('.dll');
  } finally { fs.closeSync(fd); }
}

function complete(folder, game) {
  try {
    const d = trusted(game);
    if (!d || !path.isAbsolute(folder) || folder !== path.resolve(folder) || folder === path.parse(folder).root ||
        /^[\\/]{2}/.test(folder) || !directory(folder)) return false;
    const source = d.code === 'CSGO';
    if (!check(folder, d.executable.win32, source) || !d.required.every(f => check(folder, f, source))) return false;
    const has = rel => fs.lstatSync(path.join(folder, rel), { throwIfNoEntry: false });
    if (source) {
      return !has('game') && !has('cs2.exe') && check(folder, 'bin/engine.dll', true) &&
        check(folder, 'bin/dedicated.dll', true);
    }
    if (d.code === 'ConanExilesLegacy') {
      const packs = path.join(folder, d.root, 'Content', 'Paks');
      if (fs.readdirSync(packs).some(name => /\.(ucas|utoc)$/i.test(name))) return false;
    }
    for (const sub of ['Saved', 'ServerConfig', 'Config']) {
      const rel = path.join(d.root, sub);
      if (has(rel) && !directory(path.join(folder, rel))) return false;
    }
    return true;
  } catch { return false; }
}

function source({ name, port, slots, world }, password) {
  if (!/^[a-z0-9][a-z0-9 _.-]{0,62}$/i.test(name) ||
      typeof password !== 'string' || !/^[a-z0-9_][a-z0-9_.-]{7,63}$/i.test(password) ||
      [name, world].some(value => value.toLowerCase().includes(password.toLowerCase()))) {
    throw Error('Choose a simple ASCII CS:GO name and a distinct 8–64 character password.');
  }
  return {
    args: ['-game', 'csgo', '-console', '-ip', '127.0.0.1', '-port', String(port),
      '-strictportbind', '-nomaster', '-nohltv', '-maxplayers_override', String(slots),
      '+sv_lan', '1', '+sv_password', password, '+hostname', name, '+game_type', '0',
      '+game_mode', '0', '+mapgroup', 'mg_active', '+map', 'de_dust2'],
    env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit', redact: [password],
  };
}

function launch({ cwd, server, password }, definition) {
  const d = trusted(definition);
  if (!d || server?.game !== d.id || !complete(cwd, d)) throw Error('Check the Windows server edition and installation.');
  const { name, port, slots, world } = server;
  if (!Number.isInteger(port) || port < 1024 || port + d.portSpan > 65536 ||
      !Number.isInteger(slots) || slots < 1 || slots > d.maxSlots ||
      typeof world !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world) ||
      typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(name) || name.trim() !== name) {
    throw Error('Check the server name, label, slots and port range.');
  }
  // These are fixed stock maps or native rotations. The world label can
  // never select a map, directory, configuration file or console command.
  const bind = 'MultiHome=127.0.0.1';
  const game = 'Port=' + port;
  const query = 'QueryPort=' + (port + 1);
  const players = 'MaxPlayers=' + slots;
  const unreal = (...args) => ({ args: [...args, '-log'], env: {}, stopSignal: 'CTRL_C_EVENT' });
  switch (d.code) {
    case 'CSGO': return source(server, password);
    case 'INSS':
      return { ...unreal('Farmhouse?Scenario=Scenario_Farmhouse_Checkpoint_Security?' + players,
        '-' + bind, '-' + game, '-' + query), sandstorm: true };
    case 'MORDHAU':
      return unreal('FFA_ThePit', '-' + bind, '-' + game, '-' + query, '-BeaconPort=' + (port + 2));
    case 'PS': return unreal(bind, game, query, 'FIXEDMAXPLAYERS=' + slots);
    case 'SQ':
      return unreal(bind, game, 'QueryPort=' + (port + 2), 'beaconport=' + (port + 4),
        'FIXEDMAXPLAYERS=' + slots, 'RANDOM=NONE');
    case 'GroundBranch': return unreal('?' + players, bind, game, query);
    case 'ConanExilesLegacy':
      return unreal('-' + bind, '-' + game, '-QueryPort=' + (port + 2), '-' + players);
    case 'AstroColony':
      if (port !== 7777 || !/^[a-z0-9][a-z0-9 _.-]{0,28}$/i.test(name)) {
        throw Error('Astro Colony requires game port 7777 and a short ASCII server name under 30 characters.');
      }
      return unreal('-' + bind, '-SteamServerName=' + name, '-' + query);
    default: throw Error('Unrecognized Windows server.');
  }
}

module.exports = { definitions, launch, complete };
