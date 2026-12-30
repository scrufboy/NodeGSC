'use strict';

// These profiles accept prepared, trusted Windows server folders only.
// No scripts, installers, mod tools, hidden launchers or RCON commands.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const catalogue = require('./builtins.json');

function define(code, appId, file, defaultPort, defaultSlots, maxSlots, queryOffset, portSpan, description) {
  const matches = catalogue.filter(row => row.code === code);
  if (matches.length !== 1 || matches[0].appId !== appId) throw Error('Classic server catalogue mismatch.');
  return Object.freeze({
    code, id: code.toLowerCase(), name: matches[0].name, appId, family: 'classic',
    storage: 'installation', manual: true, requiresPassword: false, passwordLabel: '',
    defaultPort, defaultSlots, maxSlots, queryOffset, portSpan, transport: 'both',
    slotMode: ['BW', 'CodBo3'].includes(code) ? 'display' : 'launch',
    executable: Object.freeze({ win32: file, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: 'window', linux: 'unsupported' }),
    description: description + (code === 'BW' ? ' Keep backups private.' : ' Keep the game window visible for Stop and backups private.'),
  });
}

const definitions = Object.freeze([
  define('BW', 423410, 'BlackwakeServer.exe', 25001, 16, 32, 1, 2,
    'Blackwake bound game and Steam query UDP on all interfaces despite useIp=127.0.0.1. Isolate the host before launch. Use hidden TDM and a password in Server.cfg, 16 or 32 slots and adjacent ports. The last stop ended in a crash.'),
  define('Brink', 72780, 'brink.exe', 27015, 16, 16, 1, 3,
    'Import 32-bit Brink Dedicated Server with base/nodegsc-private.cfg. Objective on Aquarium. May list publicly.'),
  define('CodBo3', 545990, 'BlackOps3_UnrankedDedicatedServer.exe', 27017, 12, 18, 0, 2,
    'Import the inner UnrankedServer folder with a private configuration and TDM playlist 1. May list publicly.'),
  define('TF', 556450, 'TheForestDedicatedServer.exe', 27015, 8, 8, 1, 3,
    'Import The Forest with a local server configuration. Continue slot 1. Save in game and wait for writes to finish before Stop.'),
]);

function check(ok) { if (!ok) throw Error('Invalid prepared server.'); }
const stat = file => fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
const title = value => typeof value === 'string' && /^[a-z0-9][a-z0-9 ._-]{0,62}$/i.test(value) && value === value.trim();
const credential = value => typeof value === 'string' && /^[a-z0-9_.-]{12,64}$/i.test(value);
function trusted(candidate) {
  const def = definitions.find(row => row.id === candidate?.id);
  check(def && def.code === candidate.code && def.appId === candidate.appId && candidate.manual === true &&
    candidate.executable?.win32 === def.executable.win32);
  return def;
}

// Header reads only. The import and launch paths separately validate the full
// installation. No caller-supplied path component selects a binary or map.
function local(root) {
  check(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root &&
    root !== path.parse(root).root && !root.startsWith('\\\\'));
  let parent = path.parse(root).root;
  for (const part of root.slice(parent.length).split(path.sep)) {
    parent = path.join(parent, part);
    check(stat(parent)?.isDirectory());
  }
  check(!path.relative(root, fs.realpathSync.native(root)));
  function dir(key) {
    let target = root;
    for (const name of key ? key.split('/') : []) {
      target = path.join(target, name);
      check(stat(target)?.isDirectory());
    }
    return target;
  }
  function inspect(key, read) {
    const parts = key.split('/');
    const name = parts.pop();
    const target = path.join(dir(parts.join('/')), name);
    const before = stat(target);
    check(before?.isFile() && before.nlink === 1n && before.size > 0n);
    if (!read) return;
    const fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const current = fs.fstatSync(fd, { bigint: true });
      check(before.dev === current.dev && before.ino === current.ino && current.size === before.size &&
        current.nlink === 1n && current.isFile());
      return read((offset, length) => {
        check(offset >= 0 && length <= 65536 && offset + length <= Number(current.size));
        const data = Buffer.alloc(length);
        check(fs.readSync(fd, data, 0, length, offset) === length);
        return data;
      }, Number(current.size));
    } finally { fs.closeSync(fd); }
  }
  function binary(key, x86) {
    inspect(key, (read, length) => {
      const dos = read(0, 64);
      const offset = dos.readUInt32LE(60);
      check(length >= 512 && dos.readUInt16LE(0) === 0x5a4d && offset >= 64);
      const pe = read(offset, 26);
      check(pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === (x86 ? 0x14c : 0x8664) &&
        pe.readUInt16LE(24) === (x86 ? 0x10b : 0x20b) &&
        Boolean(pe.readUInt16LE(22) & 0x2000) === key.endsWith('.dll'));
    });
  }
  function text(key) {
    const value = inspect(key, (read, size) => read(0, size).toString('utf8'));
    check(!/[\0\ufffd]/.test(value));
    return value.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  }
  function folder(key, create) {
    const target = path.join(root, key);
    if (!stat(target)) {
      if (!create) return;
      fs.mkdirSync(target, { mode: 0o700 });
    }
    return dir(key);
  }
  // Empty files are valid here. Never read existing privilege records into
  // the manager, and check both targets before creating either one.
  function roles(create = false) {
    const missing = [];
    for (const name of ['Admin.txt', 'Mod.txt']) {
      const target = path.join(root, name);
      const file = stat(target);
      if (!file) missing.push(target);
      else check(file.isFile() && file.nlink === 1n);
    }
    if (create) for (const target of missing) {
      fs.writeFileSync(target, '', { flag: 'wx', mode: 0o600 });
    }
  }
  return { binary, inspect, text, folder, roles };
}

function blackwake(files) {
  files.roles();
  const options = Object.create(null);
  for (const raw of files.text('Server.cfg').split('\n')) {
    const line = raw.split('//')[0].trim();
    if (!line) continue;
    const match = /^([a-zA-Z]+)=([a-zA-Z0-9 ._-]+)$/.exec(line);
    check(match && !Object.hasOwn(options, match[1]));
    const [, key, value] = match;
    if (key === 'useIp') {
      check(value === '127.0.0.1');
    } else if (key === 'useBots') {
      // The publisher requires a password to disable bots. Keep the credential
      // and private-listing checks below mandatory for this mode too.
      check(value === '0');
    } else if (!['serverName', 'port', 'sport', 'hideFromList', 'restartHour', 'gamemode', 'password'].includes(key)) {
      check(/^(?:friendlyPlayerCollision|friendlySpreadFires|friendlyFire|friendlyShipDamage|forceEqualFactions|shipSpeedFactor|playerUpdateRate|allowGlobalVoice)$/.test(key));
      check(/^\d+(?:\.\d+)?$/.test(value));
    }
    options[key] = value;
  }
  check(title(options.serverName) && credential(options.password) &&
    !options.serverName.toLowerCase().includes(options.password.toLowerCase()));
  check(options.hideFromList === '1' && options.restartHour === '-1' && /^[12]$/.test(options.gamemode));
  check(/^[1-9]\d{3,4}$/.test(options.port) && /^[1-9]\d{3,4}$/.test(options.sport));
  const port = Number(options.port);
  check(port >= 1024 && port <= 65534 && Number(options.sport) === port + 1);
  return { port, slots: options.gamemode === '1' ? 16 : 32, redact: [options.password] };
}

function forest(files) {
  // Never close the separate log console. Use the Unity application window
  // with logs off and a local, explicit, forward-slash save path.
  const cfg = files.text('nodegsc-forest.cfg').trimEnd();
  const fields = /^serverPassword ([a-z0-9_.-]{12,64})\nserverSteamAccount ([a-f0-9]{32})\nshowLogs off$/i.exec(cfg);
  check(fields && cfg === 'serverPassword ' + fields[1] + '\nserverSteamAccount ' + fields[2] + '\nshowLogs off');
  files.folder('nodegsc-saves', false);
  return { redact: [fields[1], fields[2]] };
}

function brink(files) {
  for (const key of ['gamex86.dll', 'gamescriptx86.dll', 'steam_api.dll']) files.binary(key, true);
  for (const key of ['base/pak000.sdpk2', 'base/pak000.sdmd2', 'base/server_objective_standard_vs.cfg']) files.inspect(key);
  const cfg = files.text('base/nodegsc-private.cfg');
  const fields = /^si_needpass 1\ng_password "([A-Za-z0-9_.-]{12,64})"\n?$/.exec(cfg);
  check(fields);
  files.folder('nodegsc-brink', false);
  return { redact: [fields[1]] };
}

function blackOps(files) {
  for (const key of ['steam_api64.dll', 'steamclient64.dll']) files.binary(key);
  for (const key of ['core_common.ff', 'mp_common.ff', 'mp_apartments.ff', 'mp_apartments.fd'])
    files.inspect('zone/' + key);
  // Accept a deliberately small unranked, stock team deathmatch playlist.
  const playlist = files.text('machinecfg/playlists.info').split('\n')
    .map(line => line.trim()).filter(line => line && !line.startsWith('//')).join('\n');
  const rules = /^settings\ngametype localtdm\nscript tdm\nplaylist 1\nrule party_minplayers 1\nrule party_maxplayers ([1-9]\d?)\nmp_apartments,localtdm$/.exec(playlist);
  check(rules && Number(rules[1]) <= 18);
  const settings = /^\+set live_steam_server_password "([A-Za-z0-9_.-]{12,64})"\n$/.exec(files.text('nodegsc-private.cfg'));
  check(settings);
  return { slots: Number(rules[1]), redact: [settings[1]] };
}

function inspect(files, def) {
  const exe = def.executable.win32;
  files.binary(exe, def.code === 'Brink');
  if (def.code === 'Brink') return brink(files);
  if (def.code === 'CodBo3') return blackOps(files);
  const base = exe.slice(0, -4) + '_Data/';
  files.binary(base + 'Plugins/steam_api64.dll');
  files.inspect(base + 'Managed/Assembly-CSharp.dll');
  files.inspect(base + 'globalgamemanagers');
  files.inspect('steam_appid.txt');
  return def.code === 'BW' ? blackwake(files) : forest(files);
}

function complete(cwd, definition) {
  try { inspect(local(cwd), trusted(definition)); return true; }
  catch { return false; }
}

// The first host reads its newly created Admin.txt and Mod.txt before its
// writers close. Prepare only empty, missing files in the installed copy.
// Plain folder verification and a standalone plan never change the source.
function prepareRoles(files, cwd, data, id) {
  const root = path.dirname(cwd);
  check(typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id) && path.basename(root) === id &&
    path.basename(path.dirname(root)) === 'instances' && cwd === path.join(root, 'game') &&
    data === path.join(root, 'data') && stat(data)?.isDirectory() &&
    !stat(path.join(root, '.lwc-process.lock')) && !stat(path.join(root, '.lwc-switch')));
  const raw = files.text('.lwc-stock.json');
  const { initialDigest } = JSON.parse(raw);
  check(typeof initialDigest === 'string' && /^[a-z0-9_-]{43}$/i.test(initialDigest));
  const record = { version: 2, layout: 'installation', profile: 'bw', state: 'installed', initialDigest };
  const checksum = createHash('sha256').update(JSON.stringify(record)).digest('base64url');
  check(raw === JSON.stringify({ ...record, checksum }));
  files.roles(true);
}

function launch({ cwd, data, server }, definition) {
  let def, files, cfg;
  try {
    def = trusted(definition);
    check(server?.game === def.id);
    files = local(cwd);
    cfg = inspect(files, def);
  } catch { throw Error('Game files missing or incompatible. Check the prepared server folder and private settings.'); }
  const { port, slots, name } = server;
  if (!title(name) || cfg.redact.some(value => name.toLowerCase().includes(value.toLowerCase())))
    throw Error('Choose a display name using simple characters and no credentials.');
  if (!Number.isSafeInteger(port) || port < 1024 || port + def.portSpan > 65536 ||
      (cfg.port && port !== cfg.port)) throw Error('Check the server INI or configuration and reserved port range.');
  if (!Number.isSafeInteger(slots) || slots < 1 || slots > def.maxSlots ||
      (cfg.slots && slots !== cfg.slots)) throw Error('Match slots to the prepared game mode and game limit.');
  const spec = { stopSignal: 'WINDOW_CLOSE', env: {}, timeoutMs: 180000, redact: cfg.redact };
  try {
    const privatePath = key => files.folder(key, true).replaceAll('\\', '/');
    const windowed = ['-screen-fullscreen', '0', '-screen-width', '800', '-screen-height', '600',
      '-logFile', 'nodegsc-player.log'];
    switch (def.code) {
      // The Windows dedicated depot requires batch mode. A windowed process
      // can enter the client loading screen without starting a server.
      case 'BW':
        if (data !== undefined) prepareRoles(files, cwd, data, server.id);
        return { ...spec, args: ['-batchmode', '-nographics', '-logFile', 'nodegsc-player.log'] };
      case 'TF': return { ...spec, args: [
        ...windowed, '-configfilepath', path.join(cwd, 'nodegsc-forest.cfg').replaceAll('\\', '/'),
        '-savefolderpath', privatePath('nodegsc-saves') + '/', '-serverip', '127.0.0.1',
        '-servergameport', String(port), '-serverqueryport', String(port + 1), '-serversteamport', String(port + 2),
        '-servername', name, '-serverplayers', String(slots), '-enableVAC', '-serverautosaveinterval', '5',
        '-difficulty', 'Normal', '-inittype', 'Continue', '-slot', '1',
      ] };
      case 'Brink': {
        const profile = privatePath('nodegsc-brink');
        return { ...spec, args: [
          '+set', 'fs_userpath', profile, '+set', 'fs_savepath', profile,
          '+set', 'net_serverDedicated', '1', '+set', 'net_serverPort', String(port),
          '+set', 'net_serverPortMaster', String(port + 1), '+set', 'net_serverPortAuth', String(port + 2),
          '+set', 'si_name', name, '+exec', 'server_objective_standard_vs.cfg',
          '+set', 'si_maxPlayers', String(slots), '+exec', 'nodegsc-private.cfg', '+spawnServer', 'mp/aquarium.entities',
        ] };
      }
      case 'CodBo3': return { ...spec, args: [
        '+set', 'net_port', String(port), '+set', 'live_steam_server_name', name,
        '+exec', 'nodegsc-private.cfg', '+set', 'sv_playlist', '1', '+set', 'fs_game', 'usermaps',
      ] };
    }
  } catch { throw Error('Check the server INI or configuration and local profile folders.'); }
  throw Error('Game files missing.');
}

module.exports = { definitions, complete, launch };
