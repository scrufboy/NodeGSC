'use strict';

// Windows foreground launches only. The manager owns startup approval,
// instance isolation, SteamCMD, locks, port checks and the ConPTY lifecycle.
// File and launch references are in docs/Source-games.md.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, expected, gameDir, map, slots, maxSlots, options = {}) {
  const matches = catalogue.filter(p => p.code === code);
  if (matches.length !== 1 || matches[0].appId !== expected) throw Error('Source catalogue mismatch.');
  const { name, appId } = matches[0];
  const gold = appId === 90;
  const file = options.file || (gold ? 'hlds.exe' : 'srcds.exe');
  const bin = options.bin || 'bin';
  const customConfig = ['ZPS','TF2','TF2_64bit','NMRIH','L4D2','INS'].includes(code);
  const required = gold
    ? ['swds.dll', 'valve/dlls/hl.dll', gameDir + '/liblist.gam', gameDir + '/dlls/' + options.library]
    : [bin + '/engine.dll', bin + '/dedicated.dll', gameDir + '/' + bin + '/server.dll', gameDir + '/gameinfo.txt'];
  if (code === 'GMOD') required.push('garrysmod/gamemodes/sandbox/gamemode/init.lua');
  return Object.freeze({
    id: code.toLowerCase(), code, name, appId, gameDir, map,
    ...(code === 'NuclearDawn' ? { folderFallback: true } : {}),
    ...(code === 'INS' ? { portSpan: 3 } : {}),
    nativeSourceConsole: customConfig || ['CSS','DODS','HL2DM','NuclearDawn'].includes(code),
    serverConfig: customConfig ? 'node-gsc.cfg' : 'server.cfg',
    family: gold ? 'goldsrc' : 'source', arch: options.bin ? 'x64' : 'ia32',
    defaultPort: 27015, defaultSlots: slots, maxSlots, queryOffset: 0,
    passwordLabel: 'Join password', slotMode: code === 'L4D2' ? 'display' : 'launch',
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    executable: Object.freeze({ win32: file, linux: 'unsupported' }),
    required: Object.freeze(required),
    description: (code === 'INS' ? 'Use an isolated network. Reserve three consecutive ports. Node GSC holds TCP without listening on the game port to prevent a wildcard listener. TCP administration is unavailable. Requests loopback UDP for ' : 'Requests loopback hosting on ') + map + '. ' +
      (code === 'L4D2' ? 'Co-op has four player slots. ' : '') +
      (gold?'Stop requests quit through the verified HLDS console. ':'Stop sends quit to the private console. ') +
      'Use a unique password visible to local process inspection.',
  });
}

const definitions = Object.freeze([
  define('GMOD', 4020, 'garrysmod', 'gm_construct', 8, 32, { file: 'srcds_console_win64.exe', bin: 'bin/win64' }),
  define('CSS', 232330, 'cstrike', 'de_dust2', 16, 32),
  define('DODS', 232290, 'dod', 'dod_anzio', 16, 32),
  define('HL2DM', 232370, 'hl2mp', 'dm_lockdown', 12, 16),
  define('TF2', 232250, 'tf', 'ctf_2fort', 24, 32),
  define('TF2_64bit', 232250, 'tf', 'ctf_2fort', 24, 32, { file: 'srcds_win64.exe', bin: 'bin/x64' }),
  define('L4D2', 222860, 'left4dead2', 'c1m1_hotel', 4, 4),
  define('INS', 237410, 'insurgency', 'market', 16, 32),
  define('NMRIH', 317670, 'nmrih', 'nmo_broadway', 8, 8),
  define('NuclearDawn', 111710, 'nucleardawn', 'downtown', 16, 32, { file: 'ndsrv.exe' }),
  define('ZPS', 17505, 'zps', 'zps_cinema', 16, 24),
  define('CS', 90, 'cstrike', 'de_dust2', 16, 32, { library: 'mp.dll' }),
  define('CSCZ', 90, 'czero', 'de_dust2_cz', 16, 32, { library: 'mp.dll' }),
  define('DOD', 90, 'dod', 'dod_anzio', 16, 32, { library: 'dod.dll' }),
  define('DMC', 90, 'dmc', 'dmc_dm2', 8, 16, { library: 'dmc.dll' }),
  define('HLOF', 90, 'gearbox', 'op4_bootcamp', 12, 16, { library: 'opfor.dll' }),
  define('RCC', 90, 'ricochet', 'rc_arena', 8, 16, { library: 'mp.dll' }),
  define('TFC', 90, 'tfc', '2fort', 16, 32, { library: 'tfc.dll' }),
]);

// A manager profile may have its shutdown field resolved for the platform.
// Resolve all filesystem and console tokens against the original constants.
// Resolve both status and stop against the same reviewed executable and map.
function consoleProfile(image, map) {
  return definitions.find(def => def.nativeSourceConsole && def.executable.win32 === image && def.map === map);
}

function trusted(candidate) {
  const def = definitions.find(d => d.id === candidate?.id);
  if (def && def.code === candidate.code && def.appId === candidate.appId &&
      def.family === candidate.family && def.gameDir === candidate.gameDir &&
      def.map === candidate.map && def.executable.win32 === candidate.executable?.win32) return def;
}

function directory(dir) {
  return fs.lstatSync(dir).isDirectory() && !path.relative(dir, fs.realpathSync.native(dir));
}

// Read only small headers. Manifest validation and publisher provenance
// remain the installer's responsibility. Never execute a probe binary.
function inspect(dir, key, validate) {
  const parts = key.split('/');
  const name = parts.pop();
  for (const part of parts) {
    dir = path.join(dir, part);
    if (!directory(dir)) return false;
  }
  const file = path.join(dir, name);
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || !stat.size) return false;
  if (!validate) return true;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const current = fs.fstatSync(fd, { bigint: true });
    if (current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size ||
        current.nlink !== 1n || !current.isFile()) return false;
    function read(offset, size) {
      const data = Buffer.alloc(size);
      if (fs.readSync(fd, data, 0, size, offset) !== size) throw Error('Truncated game file.');
      return data;
    }
    return validate(read, Number(stat.size));
  } finally { fs.closeSync(fd); }
}

function windowsBinary(def, dll) {
  return (read, size) => {
    if (size < 512) return false;
    const dos = read(0, 64);
    const offset = dos.readUInt32LE(60);
    if (dos.readUInt16LE(0) !== 0x5a4d || offset < 64 || offset > size - 94) return false;
    const pe = read(offset, 94);
    const x64 = def.arch === 'x64';
    return pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === (x64 ? 0x8664 : 0x14c) &&
      pe.readUInt16LE(24) === (x64 ? 0x20b : 0x10b) && !!(pe.readUInt16LE(22) & 0x2000) === dll &&
      (dll || def.code !== 'GMOD' || pe.readUInt16LE(92) === 3);
  };
}

function complete(dir, definition) {
  try {
    const def = trusted(definition);
    if (!def || !path.isAbsolute(dir) || path.resolve(dir) !== dir || dir.startsWith('\\\\') ||
        dir === path.parse(dir).root || !directory(dir)) return false;
    if (!inspect(dir, def.executable.win32, windowsBinary(def, false))) return false;
    for (const key of def.required) {
      if (!inspect(dir, key, key.endsWith('.dll') ? windowsBinary(def, true) : null)) return false;
    }
    return inspect(dir, def.gameDir + '/maps/' + def.map + '.bsp', (read, size) => {
      if (def.family === 'goldsrc') return size > 124 && read(0, 4).readUInt32LE(0) === 30;
      return size > 1036 && read(0, 4).equals(Buffer.from('VBSP'));
    });
  } catch { return false; }
}

// SteamCMD installs every HLDS variant as app 90. On a fresh Windows
// installation the engine can exit after creating this file for its mod.
// Prepare it once, exclusively, in the private game directory. Never write
// the installation ID or overwrite an operator's existing selection.
function prepareGoldSrc(cwd, definition) {
  const def = trusted(definition);
  const { clientIds } = require('./goldsrc-status');
  if (def?.family !== 'goldsrc' || !Object.hasOwn(clientIds, def.code) || !complete(cwd, def)) {
    throw Error('Game files missing or incompatible. Verify the Windows HLDS installation.');
  }
  const key = 'steam_appid.txt';
  const id = String(clientIds[def.code]);
  const file = path.join(cwd, key);
  try {
    if (!fs.lstatSync(file, { throwIfNoEntry: false })) {
      fs.writeFileSync(file, id, { flag: 'wx', mode: 0o600, flush: true });
    }
    if (inspect(cwd, key, (read, size) => size <= id.length + 2 &&
        [id, id + '\n', id + '\r\n'].includes(read(0, size).toString('latin1')))) return;
  } catch { /* Report a fixed message without paths or file contents. */ }
  throw Error('Check HLDS steam_appid.txt. Expected a private file containing ' + id + ' for ' + def.name + '.');
}

// These SRCDS builds can reset +hostname when the first map is loaded.
// Use the standard map-start file only inside a private server install.
// Server passwords must stay out of the file and its snapshots.
function prepareSource(cwd, definition, name) {
  const def=trusted(definition);
  if(!def?.nativeSourceConsole || !complete(cwd,def) || typeof name!=='string' ||
     name!==name.trim() || !/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,62}$/.test(name)){
    throw Error('Game files missing or incompatible. Verify this Source installation and name.');
  }
  const dir=path.join(cwd,def.gameDir,'cfg');
  const file=path.join(dir,def.serverConfig);
  const content=Buffer.from('// Node GSC local server\r\nhostname "'+name+'"\r\nsv_lan 1\r\n','ascii');
  try {
    if(!fs.lstatSync(dir,{throwIfNoEntry:false}))fs.mkdirSync(dir,{mode:0o700});
    if(!directory(dir))throw Error();
    if(!fs.lstatSync(file,{throwIfNoEntry:false})){
      fs.writeFileSync(file,content,{flag:'wx',flush:true,mode:0o600});
    }
    if(inspect(cwd,def.gameDir+'/cfg/'+def.serverConfig,(read,size)=>size===content.length&&read(0,size).equals(content)))return;
  }catch{}
  throw Error('Check Source server.cfg. Preserve custom files and match the configured name and LAN mode in '+def.serverConfig+', or use a fresh instance.');
}

// Read only the narrow, reviewed Source recipe. The manager still owns
// executable selection, console dialect, binding policy and private options.
function serverSettings(def, port, slots) {
  const ip = '127.0.0.1';
  const map = def.code === 'INS' ? [def.map, 'skirmish'] : [def.map];
  if (def.code === 'NuclearDawn') {
    return { game: def.gameDir, ip, port: String(port), slots: String(slots), map };
  }
  const ports = require('./game-ports');
  const plugin = require('./game-ports.json').plugins.find(p => p.code === def.id);
  const mismatch = () => { throw Error('Source plugin does not match the managed game profile.'); };
  if (!plugin || plugin.target !== def.code || plugin.steam !== def.appId ||
      plugin.platform !== 'win32' || plugin.executable !== def.executable.win32) mismatch();
  const args = ports.plan(def.id, {
    ip, port, maxPlayers: slots, map: map.length === 1 ? map[0] : [...map], gslt: '', param: [],
  });
  // The published TF2 x64 template omits its player limit. Keep the
  // existing, validated instance value for that edition. L4D2 co-op still
  // uses its fixed capacity and omits the launch flag below.
  const hasSlots = def.code !== 'TF2_64bit';
  const expected = ['-console', '-game', def.gameDir, '-ip', ip, '-port', String(port)];
  if (hasSlots) expected.push('-maxplayers', String(slots));
  expected.push('+map', ...map);
  if (!Array.isArray(args) || args.length !== expected.length ||
      expected.some((word, index) => word !== args[index])) mismatch();
  return {
    game: args[2], ip: args[4], port: args[6], slots: hasSlots ? args[8] : String(slots),
    map: args.slice(-map.length),
  };
}

function launch({ cwd, server, password }, definition) {
  const def = trusted(definition);
  if (!def || server?.game !== def.id || !complete(cwd, def)) {
    throw Error('Game files missing or incompatible. Verify this Windows installation, game directory and map.');
  }
  const { name, slots, port } = server;
  // SRCDS and HLDS parse console tokens again after Windows argv splitting.
  // Forbid console separators, quotes, option prefixes and line breaks.
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,62}$/.test(name) || name !== name.trim()) {
    throw Error('Choose a short Source server name with letters, digits, spaces, periods, underscores or hyphens.');
  }
  if (typeof password !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{7,63}$/.test(password) ||
      name.toLowerCase().includes(password.toLowerCase())) {
    throw Error('Set a distinct 8–64 character game credential.');
  }
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65536 - (def.portSpan || 2)) throw Error('Choose a valid game port.');
  if (!Number.isSafeInteger(slots) || slots < 1 || slots > def.maxSlots) {
    throw Error('Match slots to the game limit of ' + def.maxSlots + '.');
  }
  const recipe = serverSettings(def, port, slots);
  const args = ['-game', recipe.game, '-console'];
  if (def.family === 'goldsrc') {
    args.push('-nomaster', '+ip', recipe.ip, '+port', recipe.port);
  } else {
    args.push('-ip', recipe.ip, '-port', recipe.port, '-strictportbind', '-nomaster');
  }
  if (def.code === 'GMOD') args.push('-noaddons', '-noworkshop', '-noconclr');
  if (def.code === 'NMRIH') args.push('-nocrashdialog');
  // Nuclear Dawn reserves UDP 27020 for SourceTV even in LAN mode.
  // Keep TV off so independent instances can use their own port pairs.
  if (def.code === 'NuclearDawn') args.push('-nohltv');
  if (def.code === 'INS') {
    // Keep the engine's IP setting aligned with the validated plugin bind.
    // Disable SourceTV and give the client and Steam distinct reserved ports.
    // The supervisor also holds TCP at the base port before spawn.
    args.push('-nohltv', '-steamport', String(port + 2), '+ip', recipe.ip, '+clientport', String(port + 1));
  }
  // Keep vendor server.cfg files intact. Select a separate configuration
  // before the first map loads.
  if (def.serverConfig !== 'server.cfg') args.push('+servercfgfile', def.serverConfig);
  args.push('+sv_lan', '1');
  if (def.code === 'GMOD') args.push('+hide_server', '1');
  // The password must be active when the map opens. A generated server.cfg
  // would leave it in the full instance snapshots. Never echo these args.
  args.push('+sv_password', password, '+hostname', name);
  if (def.code === 'L4D2') {
    args.push('+sv_allow_lobby_connect_only', '0', '+mp_gamemode', 'coop');
  } else {
    args.push((def.nativeSourceConsole && !['ZPS','NuclearDawn'].includes(def.code)) ? '-maxplayers' : '+maxplayers', recipe.slots);
  }
  if (def.code === 'GMOD') args.push('+gamemode', 'sandbox');
  args.push('+map', ...recipe.map);
  return { args, env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit', timeoutMs: 60000, redact: [password] };
}

module.exports = { definitions, complete, launch, prepareGoldSrc, prepareSource, consoleProfile };
