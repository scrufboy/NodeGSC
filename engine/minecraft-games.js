'use strict';

// Manual Windows imports only. The supervisor owns cwd, the executable and
// stdin. No wrapper scripts, installers, PATH fallback or custom JVM options.
const fs = require('node:fs');
const path = require('node:path');
const catalog = require('./builtins.json');

const java = 'jre/bin/java.exe';
const choices = [
  ['MC', java, 'Vanilla server.jar'],
  ['PaperMC', java, 'Paper paper.jar'],
  ['ForgeMC', java, 'Installed Forge server'],
  ['NeoForge', java, 'Installed NeoForge server'],
  ['ATM10', java, 'Prepared All the Mods 10 server pack, 8 GiB maximum heap'],
  ['MCBE', 'bedrock_server.exe', 'Bedrock Dedicated Server'],
  ['MCPE', 'bin/php/php.exe', 'Configured PocketMine-MP server'],
];

const definitions = Object.freeze(choices.map(([code, file, label]) => {
  const { name, appId } = catalog.find(row => row.code === code);
  const jvm = file === java;
  return Object.freeze({
    id: code.toLowerCase(), code, name, appId, manual: true, storage: 'installation',
    defaultPort: jvm ? 25565 : 19132, defaultSlots: jvm ? 20 : 10, maxSlots: 254,
    queryOffset: 0, transport: jvm ? 'tcp' : code === 'MCBE' ? 'both' : 'udp',
    requiresPassword: false, passwordLabel: 'No join password', slotMode: 'initial-config',
    executable: Object.freeze({ win32: file, linux: 'unsupported' }),
    shutdown: Object.freeze({ win32: 'stdin', linux: 'unsupported' }),
    description: label + '. Import a trusted Windows folder. ' +
      (code === 'MCBE' ? 'Require an authenticated allowlist. Current Bedrock uses NetherNet with TCP signaling and network-wide UDP sockets.' :
        'Loopback only. ' + (jvm ? 'Include a local Java runtime and your accepted eula.txt.' : 'Complete setup first.')) +
      ' Stop sends stop.',
  });
}));

function check(ok, message = 'Incomplete or unsafe Minecraft server folder.') {
  if (!ok) throw new Error(message);
}

function profile(definition) {
  const def = definitions.find(d => d.id === definition?.id && d.code === definition.code);
  check(def && definition.appId === def.appId && definition.executable?.win32 === def.executable.win32,
    'Unknown Minecraft profile.');
  return def;
}

const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const legal = part => part && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part);

function root(dir) {
  check(typeof dir === 'string' && path.isAbsolute(dir) && path.resolve(dir) === dir &&
    dir !== path.parse(dir).root && !dir.startsWith('\\\\'));
  let current = path.parse(dir).root;
  for (const part of dir.slice(current.length).split(path.sep)) {
    check(legal(part) && stat(current = path.join(current, part))?.isDirectory());
  }
  check(!path.relative(dir, fs.realpathSync.native(dir)));
}

// Only validated, relative components within this import. Cache checked
// directories for long installer class paths within this inspection only.
function files(dir) {
  root(dir);
  const seen = new Set();
  function folder(key) {
    let current = dir;
    for (const part of key.split('/')) {
      check(legal(part));
      current = path.join(current, part);
      if (!seen.has(current)) {
        check(stat(current)?.isDirectory(), 'Minecraft directory missing or linked.');
        seen.add(current);
      }
    }
    return current;
  }
  function file(key, limit = Infinity) {
    const slash = key.lastIndexOf('/');
    const name = key.slice(slash + 1);
    check(legal(name));
    const target = path.join(slash === -1 ? dir : folder(key.slice(0, slash)), name);
    const s = stat(target);
    check(s?.isFile() && s.nlink === 1 && s.size > 0 && s.size <= limit, 'Required Minecraft file missing, linked or invalid.');
    return target;
  }
  function read(key, limit = 1024 * 1024) {
    const value = fs.readFileSync(file(key, limit), 'utf8');
    check(!/[\x00\ufffd]/.test(value), 'Expected UTF-8 server files.');
    return value;
  }
  return { file, folder, read };
}

// Inspect only headers. A matching format cannot establish provenance.
function header(file, size, offset = 0) {
  const data = Buffer.alloc(size);
  const fd = fs.openSync(file, 'r');
  try { check(fs.readSync(fd, data, 0, size, offset) === size); }
  finally { fs.closeSync(fd); }
  return data;
}

function windowsImage(file, dll = false) {
  const mz = header(file, 64);
  const offset = mz.readUInt32LE(60);
  check(mz.readUInt16LE(0) === 0x5a4d && offset >= 64);
  const pe = header(file, 94, offset);
  const flags = pe.readUInt16LE(22), optional = pe.readUInt16LE(20), sections = pe.readUInt16LE(6);
  check(pe.readUInt32LE(0) === 0x4550 && pe.readUInt16LE(4) === 0x8664 && pe.readUInt16LE(24) === 0x20b &&
    optional >= 70 && sections > 0 && offset + 24 + optional + 40 * sections <= stat(file).size &&
    (flags & 2) && Boolean(flags & 0x2000) === dll && (dll || pe.readUInt16LE(92) === 3),
    'Expected a Windows x64 console runtime and matching libraries.');
}

function eula(local) {
  // Java Properties permits escapes, alternative separators, continuations
  // and last-key-wins. Accept only the unambiguous stock owner-edited form.
  const active = local.read('eula.txt', 16384).split(/\r\n?|\n/)
    .filter(line => line.trim() && !/^[ \t]*[#!]/.test(line));
  check(active.length === 1 && active[0] === 'eula=true',
    'Supply your own accepted Java server eula.txt. Node GSC cannot accept it for you.');
}

// Recognize the BootstrapLauncher Windows installer layout only. The
// installer file is executable input from the trusted server distribution.
// No user_jvm_args.txt, nested argument files, agents or arbitrary mains.
function loader(local, id) {
  const forge = id === 'forgemc';
  const base = 'libraries/net/' + (forge ? 'minecraftforge/forge' : 'neoforged/neoforge');
  const pattern = forge ? /^1\.\d+(?:\.\d+)?-\d+\.\d+\.\d+$/ : /^\d+\.\d+\.\d+(?:-beta)?$/;
  const versions = fs.readdirSync(local.folder(base)).filter(v => pattern.test(v) &&
    stat(path.join(local.folder(base + '/' + v), 'win_args.txt')));
  check(versions.length === 1, 'Import one installed Windows loader version with win_args.txt.');
  const version = versions[0];
  const relative = base + '/' + version + '/win_args.txt';
  const args = local.read(relative).split(/\r\n?|\n/).filter(line => !/^\s*#/.test(line))
    .join(' ').trim().split(/\s+/);
  const main = args.indexOf('cpw.mods.bootstraplauncher.BootstrapLauncher');
  const invalid = 'Unsupported Windows loader arguments. Use an unedited, fully installed server distribution.';
  check(main > 0, invalid);
  let legacy = false, modules = false;
  function classpath(value) {
    for (const jar of value.split(';')) {
      check(/^libraries\/(?:[\w.+-]+\/)+[\w.+-]+\.jar$/.test(jar), invalid);
      local.file(jar);
    }
  }
  for (let i = 0; i < main; ++i) {
    const token = args[i];
    if (token === '-p' || token === '--module-path') {
      check(!modules && ++i < main, invalid);
      classpath(args[i]);
      modules = true;
    } else if (token.startsWith('-DlegacyClassPath=')) {
      check(!legacy, invalid);
      classpath(token.slice('-DlegacyClassPath='.length));
      legacy = true;
    } else if (token === '--add-modules') {
      check(args[++i] === 'ALL-MODULE-PATH', invalid);
    } else if (token === '--add-opens' || token === '--add-exports') {
      check(++i < main && /^[\w.]+\/[\w.]+=[\w.,-]+$/.test(args[i]), invalid);
    } else {
      check(token === '-DlibraryDirectory=libraries' || token === '-Djava.net.preferIPv6Addresses=system' ||
        /^-D(?:ignoreList|mergeModules)=[\w.,+;-]+$/.test(token), invalid);
    }
  }
  const options = new Map();
  for (let i = main + 1; i < args.length; i += 2) {
    const option = args[i], value = args[i + 1];
    check(!options.has(option) && /^(?:--launchTarget|--fml\.(?:mcVersion|forgeVersion|forgeGroup|mcpVersion|neoForgeVersion|neoFormVersion|fmlVersion))$/.test(option)
      && value && /^[\w][\w.+-]*$/.test(value), invalid);
    options.set(option, value);
  }
  const mc = options.get('--fml.mcVersion');
  check(modules && legacy && /^1\.\d+(?:\.\d+)?$/.test(mc) &&
    ['forgeserver', 'neoforgeserver'].includes(options.get('--launchTarget')) &&
    (forge ? mc + '-' + options.get('--fml.forgeVersion') : options.get('--fml.neoForgeVersion')) === version, invalid);
  if (id === 'atm10') {
    check(mc === '1.21.1' && version.startsWith('21.1.'), 'ATM10 requires its Minecraft 1.21.1 NeoForge server pack.');
    local.folder('config');
    const mods = fs.readdirSync(local.folder('mods')).filter(name => /\.jar$/i.test(name));
    check(mods.length > 0, 'ATM10 requires the prepared server mods.');
    for (const jar of mods) local.file('mods/' + jar);
  }
  return '@' + relative;
}

function installation(dir, def) {
  const local = files(dir);
  windowsImage(local.file(def.executable.win32));
  if (def.id === 'mcbe') {
    local.file('server.properties');
    local.folder('behavior_packs');
    local.folder('resource_packs');
    const list = JSON.parse(local.read('allowlist.json'));
    check(Array.isArray(list) && list.every(entry => typeof entry?.name === 'string' && entry.name.trim()),
      'Supply a valid Bedrock allowlist.json.');
    return [];
  }
  if (def.id === 'mcpe') {
    for (const key of ['bin/php/php.ini', 'PocketMine-MP.phar', 'pocketmine.yml', 'server.properties']) local.file(key);
    return ['-c', 'bin/php/php.ini', 'PocketMine-MP.phar'];
  }

  windowsImage(local.file('jre/bin/server/jvm.dll'), true);
  local.file('jre/lib/modules');
  eula(local);
  if (stat(path.join(dir, 'server.properties'))) local.file('server.properties');
  const args = ['-Djava.awt.headless=true', '-Xms1G', def.id === 'atm10' ? '-Xmx8G' : '-Xmx4G'];
  if (def.id === 'mc' || def.id === 'papermc') {
    const jar = def.id === 'mc' ? 'server.jar' : 'paper.jar';
    check(header(local.file(jar), 4).readUInt32LE(0) === 0x04034b50, 'Expected a server JAR archive.');
    return [...args, '-jar', jar, ...(def.id === 'mc' ? ['nogui'] : ['--nogui', '--nojline'])];
  }
  return [...args, loader(local, def.id), 'nogui'];
}

function complete(dir, definition) {
  try { installation(dir, profile(definition)); return true; }
  catch { return false; }
}

// Walk the full private installation at launch, including saved worlds and
// unselected mod files. Keep the synchronous catalogue check to required paths.
async function isolated(cwd) {
  const todo = [cwd];
  while (todo.length) {
    const dir = todo.pop();
    const entries = await fs.promises.opendir(dir);
    let batch = [];
    for await (const item of entries) {
      check(legal(item.name) && !item.isSymbolicLink(), 'Unsafe or linked Minecraft entry.');
      const entry = path.join(dir, item.name);
      if (item.isDirectory()) todo.push(entry);
      else {
        batch.push(entry);
        if (batch.length === 32) { await verify(batch); batch = []; }
      }
    }
    await verify(batch);
  }
  async function verify(names) {
    const list = await Promise.all(names.map(file => fs.promises.lstat(file)));
    check(list.every(s => s.isFile() && s.nlink === 1), 'Shared or special file in Minecraft installation.');
  }
}

function properties(raw) {
  const values = new Map();
  for (const line of raw.split(/\r\n?|\n/)) {
    if (!line.trim() || /^[ \t]*[#!]/.test(line)) continue;
    const match = /^([a-zA-Z0-9_.-]+)=(.*)$/.exec(line);
    check(match && !values.has(match[1].toLowerCase()) && !line.endsWith('\\'),
      'Use unambiguous key=value entries in server.properties without duplicates or continuations.');
    values.set(match[1].toLowerCase(), { key: match[1], value: match[2] });
  }
  return values;
}

function settings(cwd, id, { port, slots, world, name }) {
  const file = path.join(cwd, 'server.properties');
  const common = { 'server-port': port, 'max-players': slots, 'level-name': world };
  const loopback = { ...common, 'server-ip': '127.0.0.1', 'enable-query': false };
  const required = id === 'mcbe'
    ? { ...common, 'server-portv6': port + 1, 'allow-list': true, 'online-mode': true, 'enable-lan-visibility': false }
    : id === 'mcpe'
      ? { ...loopback, 'enable-ipv6': false, 'xbox-auth': true }
      : { ...loopback, 'online-mode': true, 'enable-rcon': false };
  const optional = id === 'mcbe' ? ['allow-inbound-script-debugging', 'allow-outbound-script-debugging']
    : id === 'mcpe' ? ['enable-rcon'] : ['management-server-enabled', 'enable-jmx-monitoring'];

  // Only a new Java instance may be seeded. The other products must
  // already have their own operator-reviewed setup in place.
  if (!stat(file)) {
    check(id !== 'mcbe' && id !== 'mcpe', 'Supply your configured server.properties.');
    const initial = { ...required, 'management-server-enabled': false, 'enable-jmx-monitoring': false, motd: name };
    const raw = Object.entries(initial).map(([key, value]) => key + '=' + value).join('\r\n') + '\r\n';
    fs.writeFileSync(file, raw, { flag: 'wx', mode: 0o600, flush: true });
  }
  const parsed = properties(files(cwd).read('server.properties'));
  if (id === 'mcbe') {
    const transport = parsed.get('transport');
    if (transport) {
      check(transport.key === 'transport' && ['raknet','nethernet'].includes(transport.value),
        'Check transport in server.properties. Use nethernet on current Bedrock servers.');
    }
    // Modern servers use TCP signaling. Older servers use the additional
    // port for IPv6. Never overwrite the operator's transport or bind address.
    if (transport?.value === 'nethernet') {
      delete required['server-portv6'];
      required['server-udp-ports'] = port + 1;
      const ip = parsed.get('server-ip');
      if (ip) check(ip.key === 'server-ip' && (!ip.value || require('node:net').isIP(ip.value)),
        'Check server-ip in server.properties. Use a numeric signaling address.');
    } else if (parsed.has('server-udp-ports')) {
      check(transport?.value === 'raknet',
        'Set transport=nethernet explicitly in server.properties when configuring server-udp-ports.');
    }
  }
  for (const key of optional) if (parsed.has(key)) required[key] = false;
  for (const [key, expected] of Object.entries(required)) {
    const entry = parsed.get(key);
    const pmBool = id === 'mcpe' && typeof expected === 'boolean' && entry?.value === (expected ? 'on' : 'off');
    check(entry?.key === key && (entry.value === String(expected) || pmBool),
      'Check ' + key + ' in your existing server.properties. Settings were preserved.');
  }
}

async function launch({ cwd, server }, definition) {
  const def = profile(definition);
  check(server && (!server.game || server.game === def.id), 'Mismatched Minecraft profile.');
  const { port, slots, world, name } = server;
  check(Number.isInteger(port) && port >= 1024 && port <= 65534 &&
    Number.isInteger(slots) && slots >= 1 && slots <= def.maxSlots, 'Invalid Minecraft port or slots.');
  check(typeof world === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world) && legal(world) &&
    typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(name) && name === name.trim(),
    'Invalid Minecraft world or server name.');
  function unlocked() {
    for (const marker of ['.lwc-process.lock', '.lwc-switch']) {
      check(!stat(path.join(path.dirname(cwd), marker)), 'Minecraft instance locked.');
    }
  }
  root(cwd);
  unlocked();
  await isolated(cwd);
  const args = installation(cwd, def);
  unlocked();
  settings(cwd, def.id, { port, slots, world, name });
  return { args, env: {}, stopLine: 'stop' };
}

module.exports = { definitions, launch, complete };
