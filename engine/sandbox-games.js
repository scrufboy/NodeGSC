'use strict';

// Operator-prepared Windows folders only. Never write a server configuration,
// run setup scripts or supply credentials on the command line. The manager
// validates the entire tree and holds the process lock through shutdown.
const fs = require('node:fs');
const path = require('node:path');
const catalogue = require('./builtins.json');

function define(code, file, defaultPort, defaultSlots, maxSlots, description, transport = 'udp') {
  const row = catalogue.find(item => item.code === code);
  if (!row || row.appId != null) throw Error('Unexpected manual game catalogue entry.');
  return Object.freeze({
    id: code.toLowerCase(), code, name: row.name, appId: row.appId, family: 'sandbox',
    manual: true, storage: 'installation', requiresPassword: false, passwordLabel: '',
    defaultPort, defaultSlots, maxSlots, transport, portSpan: 2, queryOffset: 0,
    slotMode: code === 'JediAcademy' ? 'launch' : 'display',
    executable: Object.freeze({ win32: file, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    description,
  });
}

const fxDescription = 'Import a licensed vanilla FXServer data folder with server/ binaries. ' +
  'Use matching loopback endpoints and slots in server.cfg. Cfx.re still receives server information. Stop sends quit. Keep backups private.';
const definitions = Object.freeze([
  define('JediAcademy', 'openjkded.x86_64.exe', 29070, 8, 32,
    'Import OpenJK x64 and licensed GameData assets. Loopback free-for-all on mp/ffa1. Stop sends quit.'),
  define('GTA5', 'server/FXServer.exe', 30120, 16, 48, fxDescription, 'both'),
  define('REDM', 'server/FXServer.exe', 30120, 16, 48, fxDescription + ' Requires gamename rdr3.', 'both'),
  define('Hytale', 'jre/bin/java.exe', 5520, 16, 254,
    'Import an authenticated Hytale server with Java 25 and Assets.zip. Loopback only. Match MaxPlayers. Keep backups private.'),
]);

const check = ok => { if (!ok) throw Error('Incomplete game installation.'); };
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false, bigint: true });

function trusted(candidate) {
  const def = definitions.find(item => item.id === candidate?.id);
  check(def && candidate.code === def.code && candidate.appId === def.appId &&
    candidate.manual === true && candidate.executable?.win32 === def.executable.win32);
  return def;
}

// Only fixed paths below, with no path components taken from configuration.
function files(root) {
  check(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root &&
    !root.startsWith('\\\\') && root !== path.parse(root).root);
  let current = path.parse(root).root;
  for (const name of root.slice(current.length).split(path.sep)) {
    current = path.join(current, name);
    check(stat(current)?.isDirectory());
  }
  check(!path.relative(root, fs.realpathSync.native(root)));
  function dir(key) {
    let here = root;
    for (const part of key ? key.split('/') : []) {
      here = path.join(here, part);
      check(stat(here)?.isDirectory());
    }
    return here;
  }
  function inspect(key, read) {
    const parts = key.split('/');
    const name = parts.pop();
    const file = path.join(dir(parts.join('/')), name);
    const before = stat(file);
    check(before?.isFile() && before.nlink === 1n && before.size > 0n);
    if (!read) return;
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const after = fs.fstatSync(fd, { bigint: true });
      check(before.dev === after.dev && before.ino === after.ino && after.nlink === 1n &&
        before.size === after.size && after.isFile());
      return read((offset, size) => {
        check(offset >= 0 && size <= 1024 * 1024 && offset + size <= Number(after.size));
        const bytes = Buffer.alloc(size);
        check(fs.readSync(fd, bytes, 0, size, offset) === size);
        return bytes;
      }, Number(after.size));
    } finally { fs.closeSync(fd); }
  }
  function text(key) {
    const value = inspect(key, (read, size) => read(0, size).toString('utf8'));
    check(!/[\0\ufffd]/.test(value));
    return value.replace(/^\ufeff/, '');
  }
  function binary(key, dll = false) {
    inspect(key, (read, size) => {
      const dos = read(0, 64);
      const offset = dos.readUInt32LE(60);
      check(size >= 512 && dos.readUInt16LE(0) === 0x5a4d && offset >= 64);
      const pe = read(offset, 26);
      check(pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === 0x8664 &&
        pe.readUInt16LE(24) === 0x20b && Boolean(pe.readUInt16LE(22) & 0x2000) === dll);
    });
  }
  const archive = key => inspect(key, read => check(read(0, 4).readUInt32LE(0) === 0x04034b50));
  return { dir, inspect, text, binary, archive };
}

// Accept a single, deliberately small vanilla configuration. Ignore full-line
// comments only. No nested exec, alternate bindings, remote console or modes
// that suppress licence checks. Resource code remains an operator trust choice.
function fx(local, def) {
  local.binary('server/citizen-server-impl.dll', true);
  local.dir('server/citizen');
  const seen = new Set();
  const resources = new Set();
  let tcp, udp, slots, mode, sync = false;
  for (const raw of local.text('server.cfg').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    check(!/[;\x00-\x08\x0b-\x1f\x7f\\$]/.test(line));
    const match = /^(?:([a-z]+)[ \t]+)?([a-z0-9_]+)[ \t]+(?:"([^"]*)"|([^"\s]+))$/i.exec(line);
    check(match);
    const command = ((match[1] ? match[1] + ' ' : '') + match[2]).toLowerCase();
    const value = match[3] ?? match[4];
    if (command === 'ensure') {
      check(/^(?:mapmanager|chat|spawnmanager|sessionmanager(?:-rdr3)?|basic-gamemode|hardcap|baseevents|rconlog|redm-map-one|fivem-map-(?:skater|hipster))$/.test(value));
      resources.add(value);
      continue;
    }
    check(!seen.has(command));
    seen.add(command);
    switch (command) {
      case 'endpoint_add_tcp': tcp = value; break;
      case 'endpoint_add_udp': udp = value; break;
      case 'sv_maxclients': check(/^[1-9]\d?$/.test(value)); slots = Number(value); break;
      case 'sv_licensekey': check(/^[a-z0-9_-]{16,256}$/i.test(value) && !/licensekeygoeshere/i.test(value)); break;
      case 'set gamename': mode = value; break;
      case 'set onesync': check(value === 'on'); sync = true; break;
      case 'sv_master1': check(value === ''); break;
      case 'sv_scripthookallowed': check(value === '0' || value === 'false'); break;
      case 'sv_endpointprivacy': check(value === '1' || value === 'true'); break;
      case 'sv_hostname': case 'sets sv_projectname': case 'sets sv_projectdesc':
      case 'sets locale': case 'sets tags': check(value.length <= 256); break;
      default: check(false);
    }
  }
  check(seen.has('sv_licensekey') && seen.has('sv_master1') && resources.has('mapmanager') &&
    resources.has('spawnmanager') && (resources.has('sessionmanager') || resources.has('sessionmanager-rdr3')));
  check(def.id === 'redm' ? mode === 'rdr3' : mode === undefined || mode === 'gta5');
  check(slots > 0 && slots <= def.maxSlots && (slots < 32 || sync));
  check(tcp === udp && /^127\.0\.0\.1:[1-9]\d{3,4}$/.test(tcp));
  const port = Number(tcp.split(':')[1]);
  check(port >= 1024 && port <= 65534);
  // Resolve resource names from disk only. A vanilla resource can sit at
  // the top level or in one bracketed category. Reject ambiguous copies.
  const found = new Set();
  function inspectResources(key, categories) {
    for (const name of fs.readdirSync(local.dir(key))) {
      const sub = key + '/' + name;
      if (categories && /^\[[a-z0-9_-]+\]$/i.test(name)) inspectResources(sub, false);
      if (!resources.has(name)) continue;
      check(!found.has(name));
      found.add(name);
      const folder = local.dir(sub);
      const manifest = stat(path.join(folder, 'fxmanifest.lua')) ? 'fxmanifest.lua' : '__resource.lua';
      local.inspect(sub + '/' + manifest);
    }
  }
  inspectResources('resources', true);
  check(found.size === resources.size);
  return { slots, port };
}

function inspect(cwd, def) {
  const local = files(cwd);
  local.binary(def.executable.win32);
  if (def.id === 'jediacademy') {
    local.binary('base/jampgamex86_64.dll', true);
    for (let i = 0; i <= 3; ++i) local.archive('base/assets' + i + '.pk3');
    check(!stat(path.join(cwd, 'base', 'autoexec.cfg')));
    return {};
  }
  if (def.id !== 'hytale') return fx(local, def);
  local.binary('jre/bin/server/jvm.dll', true);
  local.inspect('jre/lib/modules');
  check(/^JAVA_VERSION="25(?:\.[0-9]+)*(?:[+-][0-9a-z.-]+)?"\r?$/im.test(local.text('jre/release')));
  local.archive('HytaleServer.jar');
  local.archive('Assets.zip');
  // Authentication is performed in advance by the operator. Never read the
  // credential files into the launch request or start a device-code flow.
  local.inspect('auth.enc');
  local.inspect('auth.key');
  const { MaxPlayers: slots } = JSON.parse(local.text('config.json'));
  check(Number.isInteger(slots) && slots >= 1 && slots <= def.maxSlots);
  return { slots };
}

function complete(dir, definition) {
  try { inspect(dir, trusted(definition)); return true; }
  catch { return false; }
}

function launch({ cwd, server }, definition) {
  let def, config;
  try {
    def = trusted(definition);
    check(server?.game === def.id);
    config = inspect(cwd, def);
  } catch {
    throw Error('Game files missing or incompatible. Check the prepared server configuration.');
  }
  const { port, slots } = server;
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65534 || (config.port && config.port !== port))
    throw Error('Check the server INI or configuration. Match both local endpoints to the selected port.');
  if (!Number.isSafeInteger(slots) || slots < 1 || slots > def.maxSlots || (config.slots && config.slots !== slots))
    throw Error('Match slots to the game configuration and supported limit.');
  const stop = { env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit', timeoutMs: 120000 };
  if (def.id === 'jediacademy') {
    if (typeof server.name !== 'string' || !/^[a-z0-9][a-z0-9 _.-]{0,62}$/i.test(server.name) ||
        server.name !== server.name.trim()) throw Error('Choose a short name without console punctuation.');
    return { ...stop, args: [
      '+set', 'fs_basepath', '.', '+set', 'fs_homepath', '.', '+set', 'dedicated', '1',
      '+set', 'net_ip', '127.0.0.1', '+set', 'net_port', String(port),
      '+set', 'sv_hostname', server.name, '+set', 'sv_maxclients', String(slots),
      '+set', 'g_gametype', '0', '+map', 'mp/ffa1',
    ] };
  }
  if (def.id === 'hytale') return {
    env: {}, stopSignal: 'CONPTY_SLASH_STOP', stopLine: '/stop', timeoutMs: 180000,
    args: ['-Duser.home=.', '-jar', 'HytaleServer.jar', '--assets', 'Assets.zip',
      '--bind', '127.0.0.1:' + port, '--auth-mode', 'authenticated', '--disable-sentry'],
    redact: ['auth.enc', 'auth.key', 'device code', 'accounts.hytale.com'],
  };
  return { ...stop, args: ['+exec', 'server.cfg'], redact: ['cfxk_', 'sv_licenseKey', 'license key'] };
}

module.exports = { definitions, complete, launch };
