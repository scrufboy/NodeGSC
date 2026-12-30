'use strict';

// Experimental Windows foreground servers. The caller validates the entire
// private installation tree and owns process/port locks and backup policy.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, appId, file, defaultPort, defaultSlots, maxSlots, queryOffset, portSpan, transport, manual, description) {
  const rows = catalogue.filter(row => row.code === code);
  if (rows.length !== 1 || rows[0].appId !== appId) throw Error('Unexpected server catalogue identity.');
  return Object.freeze({
    id: code.toLowerCase(), code, name: rows[0].name, appId, family: 'strategy',
    manual, storage: 'installation', requiresPassword: false, passwordLabel: '',
    defaultPort, defaultSlots, maxSlots, queryOffset, portSpan, transport,
    slotMode: ['ONSET', 'DAYZ', 'BT'].includes(code) ? 'display' :
      ['ArmaReforger', 'ARMA3'].includes(code) ? 'initial-config' : 'launch',
    executable: Object.freeze({ win32: file, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: ['ARMA3', 'DAYZ'].includes(code) ? 'window' : 'conpty', linux: 'unsupported' }),
    description,
  });
}

const definitions = Object.freeze([
  define('AVORION', 565060, 'bin/AvorionServer.exe', 27000, 10, 32, 3, 4, 'both', false,
    'World selects a private galaxy. Unlisted with Steam authentication. Reserve four ports and restrict inbound traffic. Stop sends /stop.'),
  define('ArmaReforger', 1874900, 'ArmaReforgerServer.exe', 2001, 16, 128, 1, 2, 'udp', false,
    'Loopback Conflict on Everon. Name, slots and ports are pinned in the first local configuration. Stop sends Ctrl+C.'),
  define('ONSET', 1204170, 'OnsetServer.exe', 7775, 16, 64, 1, 3, 'both', true,
    'Import a prepared Onset folder. Port is the file port. Query is +1 and players join at +2. Use 127.0.0.1 in server_config.json and restrict inbound traffic. Query UDP can bind to every interface. Stop uses a local quit hook.'),
  define('SDK2013', 244310, 'srcds.exe', 27015, 12, 32, 0, 2, 'both', true,
    'Import a complete 32-bit Source SDK Base 2013 server with mod_hl2mp. World selects an installed BSP map by name. Loopback only. Stop sends quit.'),
  define('ARMA3', 233780, 'arma3server_x64.exe', 2302, 16, 64, 1, 5, 'udp', true,
    'Import a licensed vanilla server. Loopback lobby with local profile. Name and slots are pinned on first start. Leave its Windows console visible for Stop.'),
  define('DAYZ', 223350, 'DayZServer_x64.exe', 2302, 16, 60, 3, 5, 'udp', true,
    'Import Chernarus with a private nodegsc-dayz.cfg. Query is +3. Restrict inbound access. Leave the server window visible for Stop. Keep backups private.'),
  define('BT', 1026340, 'DedicatedServer.exe', 27015, 8, 16, 1, 2, 'both', true,
    'Import vanilla Barotrauma with a private server XML and local savepath. UDP can listen on every interface. Finish the current round before Stop sends quit. Verify campaign saves and keep backups private.'),
]);

function check(ok) { if (!ok) throw Error('Invalid server input.'); }
function trusted(candidate) {
  const def = definitions.find(row => row.id === candidate?.id);
  check(def && def.appId === candidate.appId && def.code === candidate.code &&
    candidate.manual === def.manual && candidate.executable?.win32 === def.executable.win32);
  return def;
}
function token(name) {
  return typeof name === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/i.test(name) &&
    !/^(?:nul|prn|con|aux|com[1-9]|lpt[1-9])$/i.test(name);
}
const stat = file => fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });

// Paths are constants or single validated identifiers. Read bounded headers
// only. An executable header check cannot authenticate a publisher.
function local(root) {
  check(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root &&
    !root.startsWith('\\\\') && root !== path.parse(root).root);
  let parent = path.parse(root).root;
  for (const part of root.slice(parent.length).split(path.sep)) {
    parent = path.join(parent, part);
    check(stat(parent)?.isDirectory());
  }
  check(!path.relative(root, fs.realpathSync.native(root)));
  function dir(key, create = false) {
    let here = root;
    for (const part of key ? key.split('/') : []) {
      here = path.join(here, part);
      if (create && !stat(here)) fs.mkdirSync(here, { mode: 0o700 });
      check(stat(here)?.isDirectory());
    }
    return here;
  }
  function file(key) {
    const parts = key.split('/');
    const name = parts.pop();
    return path.join(dir(parts.join('/')), name);
  }
  function inspect(key, validate) {
    const target = file(key);
    const before = stat(target);
    check(before?.isFile() && before.nlink === 1n && before.size > 0n);
    if (!validate) return;
    const fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const after = fs.fstatSync(fd, { bigint: true });
      check(before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
        after.isFile() && after.nlink === 1n);
      const size = Number(after.size);
      return validate((offset, length) => {
        check(length <= 262144 && offset >= 0 && offset + length <= size);
        const bytes = Buffer.alloc(length);
        check(fs.readSync(fd, bytes, 0, length, offset) === length);
        return bytes;
      }, size);
    } finally { fs.closeSync(fd); }
  }
  function text(key) {
    const value = inspect(key, (read, size) => read(0, size).toString('utf8'));
    check(!/[\0\ufffd]/.test(value));
    return value.replace(/^\ufeff/, '');
  }
  function binary(key, x86) {
    inspect(key, (read, size) => {
      const header = read(0, 64);
      const start = header.readUInt32LE(60);
      check(size >= 512 && header.readUInt16LE(0) === 0x5a4d && start >= 64);
      const pe = read(start, 26);
      check(pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === (x86 ? 0x14c : 0x8664) &&
        pe.readUInt16LE(24) === (x86 ? 0x10b : 0x20b) &&
        Boolean(pe.readUInt16LE(22) & 0x2000) === key.endsWith('.dll'));
    });
  }
  // Retain existing content, including edits. Never launch through an altered
  // managed file, or append to a partial write following an interrupted start.
  function pinned(key, contents, create) {
    const target = file(key);
    if (!stat(target)) {
      if (!create) return;
      fs.writeFileSync(target, contents, { flag: 'wx', mode: 0o600, flush: true });
    }
    check(text(key) === contents);
  }
  return { dir, file, inspect, text, binary, pinned };
}

function map(files, name) {
  check(token(name));
  files.inspect('mod_hl2mp/maps/' + name + '.bsp', (read, size) =>
    check(size > 1036 && read(0, 4).equals(Buffer.from('VBSP'))));
}

const hook = 'autostart/nodegsc_stop';
const script = [
  'local function handleRequest(line)',
  '    if line == "quit" then ServerExit() end',
  'end',
  'AddEvent("OnConsoleInput", handleRequest)',
  '',
].join('\n');
function onsetStop(files, create) {
  if (!create && !stat(files.file('autostart'))) return;
  const folder = files.dir('autostart', create);
  check(fs.readdirSync(folder).every(item => item === 'nodegsc_stop'));
  if (!create && !stat(files.file(hook))) return;
  const home = files.dir(hook, create);
  check(fs.readdirSync(home).every(item => item === 'stop.lua' || item === 'package.json'));
  files.pinned(hook + '/stop.lua', script, create);
  files.pinned(hook + '/package.json', '{"server_scripts":["stop.lua"]}\n', create);
}

function onset(files) {
  files.inspect('LICENSE.txt');
  const source = files.text('server_config.json');
  // Avoid conflicting declarations that two JSON parsers may read differently.
  const config = JSON.parse(source);
  const seen = new Set();
  let depth = 0;
  for (const match of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    const value = match[0];
    if (value === '{') ++depth;
    else if (value === '}') --depth;
    else if (depth === 1 && value.endsWith(':')) {
      const key = JSON.parse(value.slice(0, -1)).toLowerCase();
      check(!seen.has(key));
      seen.add(key);
    }
  }
  const { port, maxplayers: slots, packages, plugins } = config;
  check(config.ipaddress === '127.0.0.1' && config.masterlist === false &&
    config.sandbox === true && config.vac === true && Array.isArray(plugins) && !plugins.length);
  check(Number.isInteger(port) && port >= 1026 && port <= 65535);
  check(Number.isInteger(slots) && slots >= 1 && slots <= 64);
  check(Array.isArray(packages) && packages.length < 64);
  const ids = new Set();
  for (const name of packages) {
    check(token(name) && name.toLowerCase() !== 'nodegsc_stop' && !ids.has(name.toLowerCase()));
    ids.add(name.toLowerCase());
    const base = 'packages/' + name + '/';
    files.inspect(base + (stat(files.file(base + 'package.json')) ? 'package.json' : 'index.lua'));
  }
  onsetStop(files, false);
  return { port: port - 2, slots };
}

function bohemia(files, code) {
  files.binary('steam_api64.dll');
  files.binary('battleye/' + (code === 'DAYZ' ? 'BEServer_x64.dll' : 'beserver_x64.dll'));
  check(!fs.readdirSync(files.dir('battleye')).some(name => /^beserver.*\.cfg$/i.test(name)));
  if (stat(files.file('nodegsc-profile'))) files.dir('nodegsc-profile');
  if (code === 'ARMA3') {
    files.inspect('addons/a3.pbo');
    files.inspect('addons/a3.pbo.a3.bisign');
    return {};
  }
  for (const key of ['dta/scripts.pbo', 'keys/dayz.bikey', 'mpmissions/dayzOffline.chernarusplus/init.c',
    'mpmissions/dayzOffline.chernarusplus/db/types.xml']) files.inspect(key);
  // One vanilla mission and a small fixed set of scalar declarations. Reject
  // includes, script fragments, alternate storage directives and duplicate keys.
  const source = files.text('nodegsc-dayz.cfg');
  const mission = /\bclass\s+Missions\s*\{\s*class\s+DayZ\s*\{\s*template\s*=\s*"dayzOffline\.chernarusplus"\s*;\s*\};\s*\};\s*$/;
  check(mission.test(source));
  const lines = source.replace(mission, '').trim().split(/\r?\n/);
  const config = Object.create(null);
  for (const line of lines) {
    const match = /^\s*([A-Za-z]+)\s*=\s*("[A-Za-z0-9 ._-]+"|[1-9][0-9]*)\s*;\s*$/.exec(line);
    check(match && !Object.hasOwn(config, match[1]));
    config[match[1]] = JSON.parse(match[2]);
  }
  const { maxPlayers: slots, steamQueryPort: query, password } = config;
  check(Object.keys(config).length === 7 && typeof config.hostname === 'string' &&
    /^[a-z0-9][a-z0-9 ._-]{0,62}$/i.test(config.hostname) && typeof password === 'string' &&
    /^[a-z0-9_.-]{12,64}$/i.test(password) && !config.hostname.toLowerCase().includes(password.toLowerCase()));
  check(config.verifySignatures === 2 && config.forceSameBuild === 1 && config.instanceId === 1 &&
    Number.isInteger(slots) && slots <= 60 && Number.isInteger(query) && query >= 1027 && query <= 65534);
  return { slots, port: query - 3 };
}

// Narrow XML reader for the vanilla, attribute-based settings format. Reject
// text nodes, DTDs, external entities, comments and unsupported markup. No
// search for attributes inside a comment or an unrelated child element.
function settings(source, root, player = false) {
  source = source.replace(/^<\?xml\s+version="1\.0"(?:\s+encoding="utf-8")?\s*\?>/i, '').trim();
  const stack = [];
  let attributes, index = 0;
  const next = pattern => {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    check(match);
    index = pattern.lastIndex;
    return match;
  };
  while (index < source.length) {
    const [, closing, tag] = next(/<(\/?)([a-zA-Z_][a-zA-Z0-9_.-]*)/y);
    if (closing) {
      check(stack.pop() === tag);
      next(/\s*>\s*/y);
      continue;
    }
    if (!stack.length) check(!attributes && tag === root);
    else check(stack.length < 32 && tag !== root);
    const values = Object.create(null);
    while (/^\s+[a-zA-Z_]/.test(source.slice(index))) {
      const [, key, value] = next(/\s+([a-zA-Z_][a-zA-Z0-9_.-]*)\s*=\s*"([^"<]*)"/y);
      const field = key.toLowerCase();
      check(!Object.hasOwn(values, field) && !/&(?!(?:amp|quot|lt|gt|apos);)/.test(value));
      values[field] = value;
    }
    if (player && stack.length) {
      check(!Object.hasOwn(values, 'savepath'));
      if (values.path !== undefined) check(values.path.replaceAll('\\', '/') === 'Content/ContentPackages/Vanilla.xml');
      check(!/workshop|regularpackage$/i.test(tag));
    }
    if (!attributes) attributes = values;
    if (!next(/\s*(\/?)>\s*/y)[1]) stack.push(tag);
  }
  check(attributes && !stack.length);
  return attributes;
}

function barotrauma(files) {
  for (const key of ['DedicatedServer.dll', 'BarotraumaCore.dll', 'Content/ContentPackages/Vanilla.xml']) files.inspect(key);
  const player = settings(files.text('config_player.xml'), 'config', true);
  check(player.savepath === 'nodegsc-saves');
  files.dir('nodegsc-saves/Multiplayer');
  const config = settings(files.text('serversettings.xml'), 'serversettings');
  check(/^false$/i.test(config.ispublic) && /^false$/i.test(config.enableupnp) &&
    /^true$/i.test(config.requireauthentication) && config.public === undefined &&
    typeof config.password === 'string' && /^[a-z0-9_.-]{12,64}$/i.test(config.password));
  const number = field => {
    check(/^[1-9]\d{0,4}$/.test(field));
    return Number(field);
  };
  const port = number(config.port), slots = number(config.maxplayers);
  check(port >= 1024 && port <= 65534 && number(config.queryport) === port + 1 && slots <= 16);
  return { port, slots };
}

function inspect(files, def) {
  files.binary(def.executable.win32, def.code === 'SDK2013');
  switch (def.code) {
    case 'AVORION':
      files.binary('bin/steam_api64.dll');
      files.inspect('data/checksums.db');
      if (stat(files.file('galaxies'))) files.dir('galaxies');
      break;
    case 'ArmaReforger':
      files.binary('steam_api64.dll');
      files.binary('battleye/BEServer_x64.dll');
      for (const key of ['core/core.gproj', 'core/data.pak', 'data/ArmaReforger.gproj', 'data/worlds.pak'])
        files.inspect('addons/' + key);
      if (stat(files.file('nodegsc-profile'))) files.dir('nodegsc-profile');
      break;
    case 'ONSET': return onset(files);
    case 'ARMA3': case 'DAYZ': return bohemia(files, def.code);
    case 'BT': return barotrauma(files);
    case 'SDK2013': {
      for (const key of ['bin/engine.dll', 'bin/dedicated.dll', 'mod_hl2mp/bin/server.dll'])
        files.binary(key, true);
      const ids = files.text('mod_hl2mp/gameinfo.txt').split(/\r?\n/).filter(line => /^\s*"?SteamAppId"?\s/i.test(line));
      check(ids.length === 1 && /^\s*"?SteamAppId"?\s+"?243750"?\s*(?:\/\/.*)?$/i.test(ids[0]));
      const names = fs.readdirSync(files.dir('mod_hl2mp/maps'));
      check(names.some(name => {
        if (!name.endsWith('.bsp')) return false;
        try { map(files, name.slice(0, -4)); return true; } catch { return false; }
      }));
      break;
    }
    default: check(false);
  }
  return {};
}

function complete(cwd, definition) {
  try { inspect(local(cwd), trusted(definition)); return true; }
  catch { return false; }
}

function launch({ cwd, server }, definition) {
  let files, def, current;
  try {
    def = trusted(definition);
    check(server?.game === def.id);
    files = local(cwd);
    current = inspect(files, def);
  } catch { throw Error('Game files missing or incompatible. Check the prepared installation.'); }
  const { name, world, port, slots } = server;
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9 ._-]{0,62}$/i.test(name) || name !== name.trim())
    throw Error('Choose a display name without console punctuation.');
  if (!token(world)) throw Error('Choose a short, plain world or map name.');
  if (!Number.isSafeInteger(port) || port < 1024 || port + def.portSpan > 65536 ||
      (current.port && current.port !== port)) throw Error('Check the server INI or configuration and reserved port range.');
  if (!Number.isSafeInteger(slots) || slots < 1 || slots > def.maxSlots ||
      (current.slots && current.slots !== slots)) throw Error('Match slots to the server settings and game limit.');
  const base = { env: {}, timeoutMs: 180000, redact: [] };
  const quit = { ...base, stopSignal: 'CONPTY_QUIT', stopLine: 'quit' };
  try {
    switch (def.code) {
      case 'AVORION': {
        const home = files.dir('galaxies', true);
        if (stat(path.join(home, world))) files.dir('galaxies/' + world);
        return { ...base, stopSignal: 'CONPTY_SLASH_STOP', stopLine: '/stop', args: [
          '--datapath', home, '--galaxy-name', world, '--server-name', name, '--max-players', String(slots),
          '--port', String(port), '--steam-master-port', String(port + 1), '--steam-query-port', String(port + 2),
          '--query-port', String(port + 3), '--public', 'false', '--listed', 'false', '--use-steam-networking', 'true',
        ] };
      }
      case 'ArmaReforger': {
        const address = '127.0.0.1';
        const config = {
          bindAddress: address, bindPort: port, publicAddress: address, publicPort: port,
          a2s: { address, port: port + 1 },
          game: { name, scenarioId: '{ECC61978EDCC2B5A}Missions/23_Campaign.conf',
            maxPlayers: slots, visible: false, crossPlatform: false, mods: [] },
        };
        const key = 'nodegsc-reforger.json';
        files.pinned(key, JSON.stringify(config, null, 2) + '\n', true);
        const profile = files.dir('nodegsc-profile', true);
        return { ...base, stopSignal: 'CTRL_C_EVENT', args: [
          '-config', path.join(cwd, key), '-profile', profile, '-backendLocalStorage', '-loadSessionSave', '-maxFPS', '60',
        ] };
      }
      case 'ONSET':
        onsetStop(files, true);
        return { ...quit, args: [], redact: ['password'] };
      case 'BT': return { ...quit, args: [], redact: ['password'] };
      case 'DAYZ': case 'ARMA3': {
        const arma = def.code === 'ARMA3';
        const key = arma ? 'nodegsc-arma3.cfg' : 'nodegsc-dayz.cfg';
        if (arma) files.pinned(key, [
          'hostname = "' + name + '";', 'maxPlayers = ' + slots + ';', 'verifySignatures = 2;',
          'BattlEye = 1;', 'upnp = 0;', '',
        ].join('\n'), true);
        const profile = files.dir('nodegsc-profile', true);
        const args = ['-port=' + port, '-config=' + key, '-profiles=' + profile, '-bePath=' + files.dir('battleye')];
        if (arma) args.push('-ip=127.0.0.1', '-name=NodeGSC', '-world=empty');
        return { ...base, stopSignal: 'WINDOW_CLOSE', args, redact: ['password'] };
      }
      case 'SDK2013':
        map(files, world);
        return { ...quit, args: [
          '-game', 'mod_hl2mp', '-console', '-ip', '127.0.0.1', '-port', String(port),
          '-strictportbind', '-nomaster', '+sv_lan', '1', '+hostname', name,
          '-maxplayers', String(slots), '+map', world,
        ] };
    }
  } catch {
    throw Error(def.code === 'SDK2013' ? 'Game files missing. Set World to an installed BSP map name.' :
      'Check the server INI or configuration. Verify local folders, existing managed files, name, ports and slots.');
  }
  throw Error('Game files missing.');
}

module.exports = { definitions, complete, launch };
