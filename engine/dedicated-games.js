'use strict';

// Only fixed Windows entry points belong here. The catalogue and renderer
// cannot supply executables, console commands, management hosts or paths.
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const childProcess = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const catalogue = require('./builtins.json');
const loopback = '127.0.0.1';
const appIds = Object.freeze({
  Terraria: null, Factorio: 427520, VTS: null, RUST: 258550, Enshrouded: 2278520, ECO: 739590,
  SDTD: 294420, SDTD_ExperimentalBeta: 294420,
});

function profile(code, exe, assets, port, slots, description, options = {}) {
  const matches = catalogue.filter(row => row.code === code);
  if (matches.length !== 1 || matches[0].appId !== appIds[code]) throw Error('Dedicated catalogue mismatch.');
  const { name, appId } = matches[0];
  const id = code.toLowerCase();
  return Object.freeze({
    id, code, name, appId, family: 'dedicated', defaultPort: port, defaultSlots: slots,
    maxSlots: 254, queryOffset: 0, slotMode: 'launch', requiresPassword: false,
    passwordLabel: '', description, storage: 'data', required: Object.freeze(assets),
    executable: Object.freeze({ win32: exe, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: 'conpty', linux: 'unsupported' }),
    ...options,
  });
}

function sevenDays(code, defaultBranch) {
  return profile(code, '7DaysToDieServer.exe',
    ['UnityPlayer.dll', '7DaysToDieServer_Data/Managed/Assembly-CSharp.dll', 'serverconfig.xml'],
    26900, 8, 'Unlisted Navezgane server without a join password. Use a trusted network. ' +
      'The world field names the save. Reserve five ports. Local users can administer this server.',
    { defaultBranch, portSpan: 5, transport: 'both', storage: 'installation',
      shutdown: Object.freeze({ win32: 'stdin', linux: 'unsupported' }) });
}

const definitions = Object.freeze([
  profile('Terraria', 'TerrariaServer.exe', [], 7777, 8,
    'Import the Windows dedicated server with XNA 4.0. It can open sockets on all interfaces despite the loopback setting. Check your firewall. Creates a small world if missing. UPnP is disabled.',
    { manual: true, storage: 'installation', transport: 'both', requiresPassword: true, passwordLabel: 'Join password' }),
  profile('Factorio', 'bin/x64/factorio.exe', ['data/base/info.json', 'data/server-settings.example.json'],
    34197, 8, 'Localhost only. Import the standalone Windows build with saves/<World>.zip. Uses the named existing save.',
    { manual: true, storage: 'installation' }),
  profile('VTS', 'VintagestoryServer.exe', [
    'VintagestoryServer.dll', 'VintagestoryServer.runtimeconfig.json', 'VintagestoryServer.deps.json',
    'VintagestoryAPI.dll', 'VintagestoryLib.dll', 'Lib/Newtonsoft.Json.dll', 'Lib/e_sqlite3.dll',
    'Mods/VSEssentials.dll', 'Mods/VSSurvivalMod.dll', 'Mods/VSCreativeMod.dll', 'assets/game/lang/en.json',
  ], 42420, 16,
    'Private Windows server with a dedicated save folder. Use .NET 10 for 1.22 or include the official x64 runtime under NodeGSCRuntime. Local mods only. Startup commands are disabled.',
    { manual: true, storage: 'installation', transport: 'both' }),
  profile('RUST', 'RustDedicated.exe', ['UnityPlayer.dll', 'RustDedicated_Data/Managed/Assembly-CSharp.dll'],
    28015, 10, 'Localhost only. The world field selects the server identity. Uses a procedural map, separate query port, no RCON or Rust+.',
    { storage: 'installation', queryOffset: 1 }),
  profile('Enshrouded', 'enshrouded_server.exe', ['steam_api64.dll'], 15637, 16,
    'Localhost only. Enter the query port. One world per installation. Uses the game’s default world settings.',
    { storage: 'installation', maxSlots: 16, slotMode: 'initial-config' }),
  profile('ECO', 'EcoServer.exe', [], 3000, 8,
    'Localhost game server. Web traffic uses the following TCP port. Keep the web interface private. Check Windows runtime prerequisites.',
    { storage: 'installation', transport: 'both', slotMode: 'initial-config' }),
  sevenDays('SDTD', 'public'),
  sevenDays('SDTD_ExperimentalBeta', 'latest_experimental'),
]);

function requireSafe(ok, message = 'Game files missing or linked. Check the installation.') {
  if (!ok) throw Error(message);
}

function directory(dir) {
  requireSafe(path.isAbsolute(dir) && !dir.startsWith('\\\\') && fs.lstatSync(dir).isDirectory() &&
    !path.relative(fs.realpathSync.native(dir), dir));
  return dir;
}

function regular(file) {
  const stat = fs.lstatSync(file);
  requireSafe(stat.isFile() && stat.nlink === 1 && stat.size > 0);
  return file;
}

function checkFile(root, relative) {
  const names = relative.split('/');
  const leaf = names.pop();
  for (const name of names) root = directory(path.join(root, name));
  return regular(path.join(root, leaf));
}

function registered(definition) {
  const def = definitions.find(d => d.id === definition?.id);
  requireSafe(def && def.code === definition.code && def.appId === definition.appId &&
    def.executable.win32 === definition.executable?.win32);
  return def;
}

function complete(dir, definition) {
  try {
    const def = registered(definition);
    directory(dir);
    for (const file of [def.executable.win32, ...def.required]) checkFile(dir, file);
    return true;
  } catch { return false; }
}

function subdir(parent, name) {
  const dir = path.join(parent, name);
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })) fs.mkdirSync(dir, { mode: 0o700 });
  return directory(dir);
}

// The manager owns these derived files exclusively. Never open an existing
// file for writing, follow links, or put credentials in the generated files.
function generated(dir, name, content) {
  const file = path.join(dir, name);
  if (fs.lstatSync(file, { throwIfNoEntry: false })) regular(file);
  const temp = path.join(dir, '.pending-' + randomUUID());
  fs.writeFileSync(temp, content, { flag: 'wx', mode: 0o600 });
  try { fs.renameSync(temp, file); }
  catch (err) { fs.unlinkSync(temp); throw err; }
  return file;
}

// Vendor JSON files may acquire additional gameplay fields after launch.
// Accept compatible settings, never overwrite an operator's custom config.
function initialConfig(dir, name, fields) {
  const file = path.join(dir, name);
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) {
    fs.writeFileSync(file, JSON.stringify(fields, null, 2), { flag: 'wx', mode: 0o600 });
    return;
  }
  requireSafe(info.size <= 1024 * 1024);
  const raw = fs.readFileSync(regular(file), 'utf8').replace(/^\uFEFF/, '');
  let current;
  try { current = JSON.parse(raw); }
  catch { throw Error('Check the server INI or JSON. Invalid private configuration.'); }
  if (name === 'Network.eco') {
    // Eco defaults to automatic port mapping. Reject ambiguous spellings
    // even when JSON.parse would keep only the final, safe-looking value.
    let count = 0;
    for (const [, token, colon] of raw.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?/g)) {
      if (colon && JSON.parse(token).toLowerCase() === 'upnpenabled') ++count;
    }
    requireSafe(count === 1 && current?.UPnPEnabled === false,
      'Set UPnPEnabled to false exactly once in the stopped server’s Configs/Network.eco configuration.');
  }
  requireSafe(current && Object.entries(fields).every(([key, expected]) => current[key] === expected) &&
    !current.Password && !current.RconPassword && !current.password,
  'Check the server INI or JSON. Match the existing private configuration before starting.');
}

function factorio({ cwd, data, server }) {
  const save = checkFile(cwd, 'saves/' + server.world + '.zip');
  const gamePath = cwd.replaceAll('\\', '/');
  requireSafe(!/[\r\n;]/.test(gamePath));
  const config = generated(data, 'node-gsc-factorio.ini',
    '[path]\nread-data=' + gamePath + '/data\nwrite-data=' + gamePath + '\n');
  const settings = generated(data, 'node-gsc-factorio.json', JSON.stringify({
    name: server.name, max_players: server.slots, visibility: { public: false, lan: false },
  }));
  return {
    args: ['--config', config, '--start-server', save, '--server-settings', settings,
      '--bind', loopback, '--port', String(server.port)],
    env: {}, stopSignal: 'CONPTY_SLASH_QUIT', stopLine: '/quit',
  };
}

// Optional operator-supplied .NET x64 binary archive, expanded alongside
// the trusted game. This affects only the server process, never the host.
function vintageRuntime(cwd) {
  const dir = path.join(cwd, 'NodeGSCRuntime');
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })) return {};
  directory(dir);
  const policy = checkFile(cwd, 'VintagestoryServer.runtimeconfig.json');
  requireSafe(fs.statSync(policy).size <= 65536);
  const framework = JSON.parse(fs.readFileSync(policy, 'utf8').replace(/^\uFEFF/, '')).runtimeOptions?.framework;
  requireSafe(framework?.name === 'Microsoft.NETCore.App' && /^10\.0\.\d+$/.test(framework.version));
  const fxr = directory(path.join(directory(path.join(dir, 'host')), 'fxr'));
  const versions = fs.readdirSync(fxr);
  const version = versions[0];
  requireSafe(versions.length === 1 && /^10\.0\.\d+$/.test(version) &&
    Number(version.split('.')[2]) >= Number(framework.version.split('.')[2]));
  const shared = 'shared/Microsoft.NETCore.App/' + version + '/';
  for (const file of ['dotnet.exe', 'host/fxr/' + version + '/hostfxr.dll',
    shared + 'coreclr.dll', shared + 'hostpolicy.dll', shared + 'System.Private.CoreLib.dll']) checkFile(dir, file);
  return { DOTNET_ROOT_X64: dir };
}

// --withconfig overlays existing settings. Never let an imported server
// silently extend the mod search path, run commands or change save roots.
function vintageConfig(data, settings) {
  const config = path.join(data, 'serverconfig.json');
  const info = fs.lstatSync(config, { throwIfNoEntry: false });
  if (!info) return;
  const message = 'Check the server INI or Vintage Story settings. Use private saves and mod folders with no startup commands.';
  requireSafe(info.size <= 1024 * 1024, message);
  const raw = fs.readFileSync(regular(config), 'utf8').replace(/^\uFEFF/, '');
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw Error(message); }
  requireSafe(parsed && typeof parsed === 'object' && !Array.isArray(parsed), message);
  // Newtonsoft's case-insensitive member lookup can disagree with JS on
  // duplicate or differently cased keys. Treat ambiguous input as unsafe.
  const guarded = new Map([...Object.keys(settings), 'ModPaths', 'SaveFileLocation'].map(key => [key.toLowerCase(), key]));
  const seen = new Set();
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"(?=\s*:)/g)) {
    const name = JSON.parse(token);
    const expected = guarded.get(name.toLowerCase());
    if (!expected) continue;
    requireSafe(expected === name && !seen.has(name), message);
    seen.add(name);
  }
  const paths = parsed.ModPaths;
  const allowed = ['Mods', path.join(data, 'Mods'), path.join(path.dirname(data), 'Mods')];
  requireSafe((parsed.StartupCommands == null || parsed.StartupCommands === '') &&
    (paths === undefined || (Array.isArray(paths) && paths.every(p => allowed.includes(p)))) &&
    (parsed.WorldConfig === undefined || (parsed.WorldConfig && typeof parsed.WorldConfig === 'object' &&
      !Array.isArray(parsed.WorldConfig) && (!Object.hasOwn(parsed.WorldConfig, 'SaveFileLocation') ||
        parsed.WorldConfig.SaveFileLocation === settings.WorldConfig.SaveFileLocation))) &&
    (parsed.Ip == null || parsed.Ip === loopback) && !parsed.AdvertiseServer && !parsed.Upnp &&
    !parsed.UpnpInfiniteLifetime && !parsed.DisableModSafetyCheck &&
    (parsed.VerifyPlayerAuth === undefined || parsed.VerifyPlayerAuth === true) &&
    [undefined, 0, 2, 'Default', 'On'].includes(parsed.WhitelistMode), message);
}

function vintage({ cwd, server }) {
  const env = vintageRuntime(cwd);
  const data = subdir(cwd, 'NodeGSCData');
  const saves = subdir(data, 'Saves');
  // 1.22 appends every --withconfig ModPaths entry on every start.
  // Keep the two server defaults relative to cwd and --dataPath.
  subdir(data, 'Mods');
  const settings = {
    ServerName: server.name, Ip: loopback, Port: server.port, AdvertiseServer: false,
    Upnp: false, UpnpInfiniteLifetime: false, MaxClients: server.slots,
    WhitelistMode: 2, VerifyPlayerAuth: true, DisableModSafetyCheck: false,
    StartupCommands: null,
    WorldConfig: { WorldName: server.world, SaveFileLocation: path.join(saves, server.world + '.vcdbs') },
  };
  vintageConfig(data, settings);
  return {
    args: ['--dataPath', data, '--ip', loopback, '--port', String(server.port),
      '--maxclients', String(server.slots), '--withconfig', JSON.stringify(settings)],
    env, stopSignal: 'CONPTY_SLASH_STOP', stopLine: '/stop',
  };
}

function rust({ cwd, server }) {
  const identity = subdir(subdir(cwd, 'server'), server.world);
  const config = path.join(subdir(identity, 'cfg'), 'server.cfg');
  requireSafe(!fs.lstatSync(config, { throwIfNoEntry: false }),
    'Check the server INI or server.cfg. Custom Rust configuration overrides private launch settings.');
  return {
    args: ['-batchmode', '+server.ip', loopback, '+server.port', String(server.port),
      '+server.queryport', String(server.port + 1), '+server.identity', server.world,
      '+server.level', 'Procedural Map', '+server.maxplayers', String(server.slots),
      '+server.hostname', server.name, '+app.port', '1-'],
    env: {}, stopSignal: 'CONPTY_QUIT', stopLine: 'quit',
  };
}

function terraria({ cwd, server, password }) {
  requireSafe(typeof password === 'string' && /^[a-z0-9_][a-z0-9_.-]{7,63}$/i.test(password));
  const saves = subdir(cwd, 'NodeGSCData');
  const world = server.world + '.wld';
  const file = path.join(saves, world);
  const banlist = path.join(saves, 'banlist.txt');
  const selected = fs.lstatSync(file, { throwIfNoEntry: false });
  const bans = fs.lstatSync(banlist, { throwIfNoEntry: false });
  requireSafe(!bans || (bans.isFile() && bans.nlink === 1), 'Game files missing or linked. Check the Terraria ban list.');
  const param = [];
  if (selected) {
    requireSafe(selected.isFile() && selected.nlink === 1 && selected.size > 0,
      'Game files missing or linked. Check the selected Terraria world.');
  } else {
    // A failed save or interrupted restore can leave only .wld.bak or a
    // temporary file. Do not silently replace that world with a new one.
    const prefix = world.toLowerCase();
    requireSafe(!fs.readdirSync(saves).some(name => {
      const lower = name.toLowerCase();
      return lower === prefix || lower.startsWith(prefix + '.');
    }), 'Game files missing. Restore the selected Terraria world before starting.');
    param.push('-autocreate', '1', '-worldname', server.world);
  }
  // Request direct TCP without the 1.4.6 GameNetworkingSockets transport.
  // Keep both transports reserved in case an imported build ignores the flag.
  const approved = ['-ip', loopback, '-savedirectory', saves, '-world', file, ...param,
    '-port', String(server.port), '-players', String(server.slots), '-nogns', '-banlist', banlist, '-noupnp'];
  const rendered = require('./game-ports').plan('terraria', {
    serverFiles: cwd, map: server.world, ip: loopback, port: server.port, maxPlayers: server.slots, param,
  });
  const message = 'Check the Terraria launch recipe. Expected private world, ports and ban list.';
  requireSafe(Array.isArray(rendered) && rendered.length === approved.length && rendered.every(arg => typeof arg === 'string'), message);
  const args = rendered.slice();
  // Resolve the catalogue's portable separators only on its three fixed paths.
  for (const index of [3, 5, args.length - 2]) args[index] = path.normalize(args[index]);
  requireSafe(approved.every((word, i) => word === args[i]), message);
  // The plugin renderer and command preview must never receive the credential.
  args.splice(args.length - 3, 0, '-pass', password);
  return { args, env: {}, stopSignal: 'CONPTY_EXIT', stopLine: 'exit' };
}

function nativeJson({ cwd, server }, id) {
  if (id === 'enshrouded') {
    subdir(cwd, 'savegame');
    subdir(cwd, 'logs');
    initialConfig(cwd, 'enshrouded_server.json', {
      name: server.name, ip: loopback, saveDirectory: './savegame', logDirectory: './logs',
      queryPort: server.port, slotCount: server.slots,
    });
  } else {
    const configs = subdir(cwd, 'Configs');
    subdir(cwd, 'Storage');
    initialConfig(configs, 'Storage.eco', { StorageDirectory: 'Storage', SaveName: server.world });
    initialConfig(configs, 'Network.eco', {
      Name: server.name, PublicServer: false, UPnPEnabled: false, IPAddress: loopback, GameServerPort: server.port,
      WebServerPort: server.port + 1, DefaultSlots: server.slots,
    });
  }
  return { args: [], env: {}, stopSignal: 'CTRL_C_EVENT' };
}

// 7 Days has no supported stdin command in Windows batch mode. Authenticate
// the server-side endpoint of this precise connection before sending bytes.
const ownerCheck = [
  "$ErrorActionPreference='Stop'",
  "$row=@(NetTCPIP\\Get-NetTCPConnection -State Established -LocalAddress '127.0.0.1' " +
    "-LocalPort ([uint16]$env:GSC_PORT) -RemoteAddress '127.0.0.1' -RemotePort ([uint16]$env:GSC_CLIENT))",
  "if ($row.Count -ne 1 -or $row[0].OwningProcess -ne [uint32]$env:GSC_OWNER) {exit 1}",
  "Write-Output 'owned'",
].join(';');

async function stopSevenDays(port, pid) {
  const root = process.env.SystemRoot;
  const error = 'No verified local game console. Server left running.';
  requireSafe(process.platform === 'win32' && Number.isSafeInteger(pid) && pid > 0 &&
    typeof root === 'string' && /^[a-z]:\\/i.test(root) && path.normalize(root) === root, error);
  const ps = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const socket = net.createConnection({ host: loopback, family: 4, port, localAddress: loopback });
  const timeout = setTimeout(() => socket.destroy(Error(error)), 15000);
  socket.on('error', () => socket.destroy());
  try {
    await once(socket, 'connect');
    socket.resume();
    const client = socket.localPort;
    requireSafe(Number.isInteger(client) && client > 0 && socket.remoteAddress === loopback &&
      socket.remotePort === port && socket.localAddress === loopback, error);
    const stdout = await new Promise((resolve, reject) => childProcess.execFile(ps,
      ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', ownerCheck], {
        shell: false, windowsHide: true, timeout: 10000, maxBuffer: 4096,
        env: { SystemRoot: root, windir: root, PSModulePath: path.join(path.dirname(ps), 'Modules'),
          GSC_PORT: String(port), GSC_CLIENT: String(client), GSC_OWNER: String(pid) },
      }, (err, output) => err ? reject(err) : resolve(output)));
    requireSafe(stdout.trim() === 'owned' && !socket.destroyed && socket.writable, error);
    socket.end('saveworld\r\nshutdown\r\n');
    await once(socket, 'finish');
  } catch { throw Error(error); }
  finally { clearTimeout(timeout); socket.destroy(); }
}

function sdtd({ cwd, server }, definition) {
  const branch = server.branch || 'public';
  requireSafe(branch === definition.defaultBranch, 'Steam branch must match the selected 7 Days profile.');
  const data = subdir(cwd, 'NodeGSCData');
  const telnet = server.port + 4;
  const fields = {
    ServerName: server.name, ServerPort: server.port, ServerMaxPlayerCount: server.slots,
    ServerVisibility: 0, ServerDisabledNetworkProtocols: 'SteamNetworking',
    GameWorld: 'Navezgane', GameName: server.world, UserDataFolder: data,
    WebDashboardEnabled: false, TelnetEnabled: true, TelnetPort: telnet, TelnetPassword: '',
  };
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const xml = Object.entries(fields).map(([name, value]) =>
    '  <property name="' + name + '" value="' + escape(value) + '"/>').join('\n');
  const config = generated(data, 'node-gsc-7days.xml', '<ServerSettings>\n' + xml + '\n</ServerSettings>\n');
  return {
    args: ['-logfile', path.join(data, 'server.log'), '-quit', '-batchmode', '-nographics',
      '-configfile=' + config, '-dedicated'],
    env: { SteamAppId: '251570', SteamGameId: '251570' },
    requestStop: pid => stopSevenDays(telnet, pid),
  };
}

function launch(context, definition) {
  const def = registered(definition);
  const { server, cwd, data } = context;
  requireSafe(complete(cwd, def));
  directory(data);
  requireSafe(path.dirname(cwd) === path.dirname(data) && path.basename(cwd) === 'game' &&
    path.basename(data) === 'data');
  requireSafe(server.game === def.id && typeof server.world === 'string' &&
    /^[a-z0-9][a-z0-9_-]{0,47}$/i.test(server.world) &&
    !/^(con|aux|prn|nul|com[1-9]|lpt[1-9])$/i.test(server.world) &&
    typeof server.name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(server.name) &&
    Number.isInteger(server.port) && server.port >= 1024 && server.port + (def.portSpan || 2) <= 65536 &&
    Number.isInteger(server.slots) && server.slots >= 1 && server.slots <= def.maxSlots);
  switch (def.id) {
    case 'terraria': return terraria(context);
    case 'factorio': return factorio(context);
    case 'vts': return vintage(context);
    case 'rust': return rust(context);
    case 'eco':
    case 'enshrouded': return nativeJson(context, def.id);
    case 'sdtd':
    case 'sdtd_experimentalbeta': return sdtd(context, def);
    default: throw Error('Unknown dedicated game profile.');
  }
}

module.exports = { definitions, launch, complete };
