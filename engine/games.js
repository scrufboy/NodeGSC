'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dgram = require('node:dgram');
const { networkInterfaces } = require('node:os');
const conpty = require('./terminal');
const additional = require('./adapters');
const { trial } = require('./verification');
const { goldsrcCount } = require('./goldsrc-status');
const net = require('node:net');

const isPort = n => Number.isInteger(n) && n >= 1024 && n <= 65534;
const isSlots = n => Number.isInteger(n) && n > 0 && n <= 254;
const adapters = new Map([
  ['valheim', { appId: 896660, launch: valheim }],
  ['valheim-crossplay', { appId: 896660, launch: valheimCrossplay }],
  ['zomboid', { appId: 380870, launch: zomboid }],
  ['unturned', { appId: 1110390, launch: unturned }],
]);

// The catalogue is shipped as data. Only a reviewed adapter builds argv. An
// instance record cannot pick an executable, command, query host or save path.
function evidence(def) {
  const result = trial(def);
  return { trial: result, experimental: result?.result !== 'tested' };
}

const baseProfiles = require('./games.json').map(def => {
  if (adapters.get(def.id)?.appId !== def.appId || !def.appId ||
      !isPort(def.defaultPort) || !isSlots(def.defaultSlots) ||
      ![0, 1].includes(def.queryOffset) ||
      !['linux', 'win32'].every(platform =>
        typeof def.executable?.[platform] === 'string' &&
        /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*(?:\.[a-z0-9_]+)?$/i.test(def.executable[platform]) &&
        ['manual', 'sigint', 'stdin'].includes(def.shutdown?.[platform]))) {
    throw new Error('Invalid game catalogue.');
  }
  return Object.freeze({
    ...def, ...evidence(def), executable: Object.freeze(def.executable),
    shutdown: ['valheim', 'valheim-crossplay', 'unturned'].includes(def.id) && conpty.enabled() ? 'conpty' : def.shutdown[process.platform] || 'unsupported',
  });
});
const profiles = Object.freeze([...baseProfiles,...additional.definitions.map(def=>{
  if(!isPort(def.defaultPort)||def.defaultPort+def.portSpan>65536||!isSlots(def.defaultSlots))throw Error('Invalid adapter defaults for '+def.code);
  const method=def.shutdown[process.platform] || 'unsupported';
  return Object.freeze({...def,...evidence(def),executable:Object.freeze(def.executable),
    shutdown:method==='conpty'&&!conpty.enabled()?'manual':method});
})]);
if (new Set(profiles.map(p => p.id)).size !== profiles.length) throw new Error('Duplicate game ID.');

function profile(server) {
  const game = profiles.find(p => p.id === server?.game);
  if (!game) throw new Error('Unknown game profile.');
  if (!isPort(server.port)||server.port+(game.portSpan||2)>65536) throw new Error('Select a game port from 1024 through 65534.');
  return game;
}

function directory(folder) {
  if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Expected an isolated game directory without links.');
  }
  return folder;
}

function stockFile(cwd, relative, executable = true) {
  const parts = relative.split('/');
  const name = parts.pop();
  for (const part of parts) cwd = directory(path.join(cwd, part));
  const file = path.join(cwd, name);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1) throw new Error('Game files missing or linked. Check the installation.');
  if (!executable && !stat.size) throw new Error('Game files missing. Verify the PlayFab installation.');
  fs.accessSync(file, executable ? fs.constants.X_OK : fs.constants.R_OK);
  return file;
}

async function validateData(dir) {
  // Never follow a junction or symlink into a shared world. Walk by directory
  // rather than constructing a list of every map chunk in memory.
  const stack = [dir];
  while (stack.length) {
    const parent = stack.pop();
    const entries = await fs.promises.opendir(parent);
    const pending = [];
    const checkFile = async file => {
      const stat = await fs.promises.lstat(file);
      if (!stat.isFile() || stat.nlink !== 1) {
        throw new Error('Linked or special file in server data.');
      }
    };
    for await (const item of entries) {
      const file = path.join(parent, item.name);
      if (item.isDirectory()) stack.push(file);
      else pending.push(file);
      if (pending.length === 32) await Promise.all(pending.splice(0).map(checkFile));
    }
    await Promise.all(pending.map(checkFile));
  }
}

async function buildLaunch(instanceRoot, server, password) {
  const game = profile(server);
  if (game.shutdown === 'unsupported' || process.arch !== 'x64') throw new Error('Requires Windows or Linux x64.');
  const { name, world, slots } = server;
  if (typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,63}$/u.test(name) || name.trim() !== name) {
    throw new Error('Choose a display name up to 64 characters, starting with a letter or number.');
  }
  if (typeof world !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(world) ||
      /^(con|aux|prn|nul|com[1-9]|lpt[1-9])$/i.test(world)) {
    throw new Error('Use 1–48 letters, digits, hyphens or underscores in the world name. Start with a letter or number.');
  }
  if (!isSlots(slots)) throw new Error('Slots must be an integer from 1 through 254.');
  if (game.maxSlots && slots > game.maxSlots) throw new Error('Match slots to the game limit of ' + game.maxSlots + '.');
  if (game.requiresPassword!==false && (typeof password !== 'string' || !/^[a-z0-9_][a-z0-9_.-]{7,63}$/i.test(password) ||
      [name, world].some(value => value.toLowerCase().includes(password.toLowerCase())))) {
    throw new Error('Set a distinct 8–64 character game credential starting with a letter, digit or underscore.');
  }
  if (!path.isAbsolute(instanceRoot) || path.relative(instanceRoot, fs.realpathSync.native(instanceRoot))) {
    throw new Error('Instance path must be absolute and free of redirects.');
  }
  const root = directory(instanceRoot);
  if (fs.lstatSync(path.join(root, '.lwc-process.lock'), { throwIfNoEntry: false })) {
    throw new Error('Check the existing process lock before launching.');
  }
  const cwd = directory(path.join(root, 'game'));
  const data = directory(path.join(root, 'data'));
  const file = stockFile(cwd, game.executable[process.platform]);
  await validateData(data);
  if (game.code) {
    if (game.shutdown==='manual') throw Error('Requires Windows private console support.');
    await validateData(cwd);
    const options={cwd,data,server,password:game.requiresPassword===false?undefined:password};
    const spec=await additional.launch(options,game);
    if (fs.lstatSync(path.join(root,'.lwc-process.lock'),{throwIfNoEntry:false}))throw Error('Process ownership changed.');
    return {...spec,cwd:spec.programDirectory?path.dirname(file):cwd,file,lockRoot:root,timeoutMs:spec.timeoutMs||120000,
      redact:[...new Set([options.password,...(spec.redact||[])].filter(Boolean))]};
  }
  if (game.id === 'unturned') {
    // U3DS always places mutable worlds underneath the installation. Storage
    // snapshots this whole private directory and excludes it from stock.
    const saves = path.join(cwd, 'Servers');
    if (!fs.lstatSync(saves, { throwIfNoEntry: false })) fs.mkdirSync(saves, { mode: 0o700 });
    await validateData(directory(saves));
    const commands = path.join(saves, world, 'Server', 'Commands.dat');
    const stat = fs.lstatSync(commands, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.size > 65536 || fs.readFileSync(commands, 'utf8')
      .split(/\r?\n/).some(line => line.trim() && !line.trimStart().startsWith('//')))) {
      throw new Error('Check the server INI or Commands.dat. Managed Unturned settings cannot override custom startup commands.');
    }
  }
  if (fs.lstatSync(path.join(root, '.lwc-process.lock'), { throwIfNoEntry: false })) {
    throw new Error('Process ownership changed during validation.');
  }
  return {
    cwd, file, lockRoot: root, timeoutMs: 120000, redact: [password],
    ...adapters.get(game.id).launch({ cwd, data, server, password }),
  };
}

function unturned({ cwd, server, password }) {
  // Smartly Dressed Games, U3DS SteamCMD setup and Server Hosting guide.
  // Run the foreground executable without a shell. Keep the credential out
  // of Commands.dat and backups. No public listing, GSLT or Workshop setup.
  const env = process.platform === 'linux' ? { LD_LIBRARY_PATH: path.join(cwd, 'linux64') } : {};
  const windows = process.platform === 'win32';
  if (windows && profile(server).shutdown !== 'conpty') {
    throw new Error('Requires Windows private console support for Unturned shutdown.');
  }
  return {
    env, stopLine: 'Shutdown',
    ...(windows ? { stopSignal: 'CONPTY_SHUTDOWN' } : {}),
    args: [
      '-batchmode', '-nographics', '-ThreadedConsole', '-OfflineOnly', '-NoDefaultLog', '-logFile', '-',
      '-Port', String(server.port), '-MaxPlayers', String(server.slots), '-Map', 'PEI',
      '-Name', server.name, '-Password', password, '+LanServer/' + server.world,
    ],
  };
}

function valheimCrossplay(options) {
  const spec = valheim(options);
  if (!spec.stopSignal) throw new Error('Requires Windows private console support for Valheim Crossplay.');
  for (const file of ['Managed/PlayFab.dll', 'Managed/PlayFabParty.dll']) {
    stockFile(options.cwd, 'valheim_server_Data/' + file, false);
  }
  if (process.platform === 'win32') {
    stockFile(options.cwd, 'valheim_server_Data/Plugins/x86_64/Party.dll', false);
  }
  // Only this reviewed profile can opt into the relay. Steam availability
  // alone does not indicate that a PlayFab session is ready.
  spec.args.push('-crossplay');
  return spec;
}

function valheim({ cwd, data, server, password }) {
  // https://www.valheimgame.com/support/a-guide-to-dedicated-servers/
  // The download ID differs from the client ID expected at runtime.
  const env = { SteamAppId: '892970' };
  if (process.platform === 'linux') env.LD_LIBRARY_PATH = path.join(cwd, 'linux64');
  return {
    env,
    args: [
      '-nographics', '-batchmode', '-name', server.name, '-world', server.world,
      '-port', String(server.port), '-savedir', data, '-password', password, '-public', '0',
      '-logFile', '-',
    ],
    // The manager gates Windows starts unless a private console is enabled.
    stopSignal: process.platform === 'linux' ? 'SIGINT' : profile(server).shutdown === 'conpty' ? 'CTRL_C_EVENT' : undefined,
  };
}

function prepareZomboid(data, { name, world, slots, port }) {
  // Seed a closed, unlisted account-based world. The administrator password is
  // separate from player credentials and never belongs in the server INI.
  const folder = path.join(data, 'Server');
  if (!fs.existsSync(folder)) fs.mkdirSync(folder, { mode: 0o700 });
  const file = path.join(directory(folder), world + '.ini');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) {
    const text = [
      'Public=false', 'Open=false', 'UPnP=false', 'PublicName=' + name,
      'DefaultPort=' + port, 'UDPPort=' + (port + 1), 'MaxPlayers=' + slots, '',
    ].join('\r\n');
    fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600, flush: true });
    return;
  }
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024) throw new Error('Check the server INI.');
  const ini = fs.readFileSync(file, 'utf8');
  const values = ini.split(/\r?\n/).filter(line => /^\s*MaxPlayers\s*=/i.test(line));
  if (values.length !== 1 || Number(values[0].split('=')[1]) !== slots) {
    throw new Error('Match slots to MaxPlayers in the existing world INI. Existing settings were preserved.');
  }
}

function zomboid({ cwd, data, server, password }) {
  // Build 42 uses a bundled JRE. Run the foreground JVM without a batch file,
  // shell or pause prompt, keeping the stdin "quit" path available.
  const win = process.platform === 'win32';
  const natives = win ? 'natives/;natives/win64/;.' : 'linux64/:natives/:.';
  const env = win ? {} : { LD_LIBRARY_PATH: natives };
  const jar = path.join(directory(path.join(cwd, 'java')), 'projectzomboid.jar');
  const stat = fs.lstatSync(jar, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1) throw new Error('Project Zomboid Build 42 game archive missing or linked.');
  prepareZomboid(data, server);
  return {
    env, stopLine: 'quit',
    args: [
      '-Djava.awt.headless=true', '-Dzomboid.steam=1', '-Dzomboid.znetlog=1',
      '-XX:+UseZGC', '-XX:-CreateCoredumpOnCrash', '-XX:-OmitStackTraceInFastThrow',
      '-Xms1g', '-Xmx8g', '-Djava.library.path=' + natives,
      '-cp', 'java/' + path.delimiter + 'java/projectzomboid.jar', 'zombie.network.GameServer',
      '-statistic', '0', '-cachedir=' + data, '-servername', server.world, '-port', String(server.port),
      '-udpport', String(server.port + 1), '-adminusername', 'admin', '-adminpassword', password,
    ],
  };
}

// Windows allows wildcard and interface-specific UDP bindings to coexist.
// Check each local IPv4 address separately before testing the wildcard bind.
// This is a preflight only. The actual bind remains the game's responsibility.
async function checkPorts(server) {
  const game=profile(server);
  const addresses = new Set(['127.0.0.1', '0.0.0.0']);
  for (const nic of Object.values(networkInterfaces()).flat()) {
    if (nic?.family === 'IPv4') addresses.add(nic.address);
  }
  for (const address of addresses) {
    for (let port=server.port; port<server.port+(game.portSpan||2); port++) {
      if (['tcp','both'].includes(game.transport)) {
        await new Promise((resolve,reject)=>{
          const probe=net.createServer({pauseOnConnect:true},client=>client.destroy());
          probe.once('error',()=>reject(Error('TCP port '+port+' is unavailable.')));
          probe.listen({port,host:address,exclusive:true},()=>probe.close(resolve));
        });
        if(game.transport==='tcp') continue;
      }
      const socket = dgram.createSocket('udp4');
      try {
        await new Promise((resolve, reject) => {
          socket.once('error', () => reject(new Error('UDP port ' + port + ' is unavailable.')));
          socket.bind({ port, address, exclusive: true }, resolve);
        });
      } finally {
        await new Promise(resolve => socket.close(resolve));
      }
    }
  }
}

// A2S_INFO single-datagram format. Unknown or partial reports are never zero.
const INFO = Buffer.from('\xff\xff\xff\xffTSource Engine Query\0', 'latin1');
function playerCount(packet) {
  if (packet[4] !== 0x49 || packet.length < 20) return null;
  let pos = 6;
  for (let i = 0; i < 4; i++) {
    const end = packet.indexOf(0, pos);
    if (end < 0) return null;
    pos = end + 1;
  }
  if (packet.indexOf(0, pos + 9) < 0) return null;
  return packet[pos + 2];
}

async function queryPlayers(server) {
  let port, goldsrc;
  try {
    const game=profile(server);
    if(game.code&&!['source','goldsrc'].includes(game.family)&&game.a2s!==true)return null;
    if (game.family === 'goldsrc') goldsrc = { game, slots: server.slots };
    port = server.port + game.queryOffset;
  } catch { return null; }
  return new Promise(resolve => {
    const socket = dgram.createSocket('udp4');
    let done = false;
    let challenged = false;
    function finish(count) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      resolve(count);
    }
    const timer = setTimeout(() => finish(null), 800);
    socket.once('error', () => finish(null));
    socket.on('message', packet => {
      if (done || packet.length < 5 || packet.readInt32LE(0) !== -1) return finish(null);
      if (packet[4] === 0x41 && packet.length === 9 && !challenged) {
        challenged = true;
        socket.send(Buffer.concat([INFO, packet.subarray(5)]));
      } else finish(goldsrc ? goldsrcCount(packet, goldsrc.game, goldsrc.slots, port) : playerCount(packet));
    });
    // Connected UDP ignores responses from unrelated addresses and ports.
    socket.connect(port, '127.0.0.1', () => { if (!done) socket.send(INFO); });
  });
}

module.exports = { profiles, buildLaunch, queryPlayers, checkPorts };
