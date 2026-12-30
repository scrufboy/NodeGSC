'use strict';

// Both Project Zomboid catalogue entries resolve to this foreground JVM.
// games.buildLaunch validates the instance tree, credentials, world and ports
// before the adapter can create any files.
const fs = require('node:fs');
const path = require('node:path');
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const write = (file, text) => fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600, flush: true });
const markerName = '.zomboid-loopback';
const markerValue = 'Project Zomboid Build 42 - local only\r\n';

function directory(base, leaf, create = false) {
  const dir = path.join(base, leaf);
  if (create && !stat(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  if (!stat(dir)?.isDirectory()) throw Error('Expected an isolated game directory without links.');
  return dir;
}

function mode(value) {
  if (value === undefined || value === 'steam') return 'steam';
  if (value === 'loopback') return value;
  throw Error('Invalid Project Zomboid hosting mode.');
}

function checkOrigin(data, local) {
  // The marker travels with snapshots. Never convert or relabel old data
  // on launch, including when the setting is missing from an older record.
  const file = path.join(data, markerName);
  const info = stat(file);
  if (!local && !info) return;
  if (local && !info && fs.readdirSync(data).length === 0) {
    write(file, markerValue);
    return;
  }
  if (!local || !info?.isFile() || info.nlink !== 1 || info.size !== markerValue.length ||
      fs.readFileSync(file, 'utf8') !== markerValue) {
    throw Error('Check the server INI. Local-only and Steam worlds need separate instances.');
  }
}

function checkPrivateSettings(text, expected) {
  const reason = 'Check the server INI. Local-only mode requires closed access, matching ports and no external services or mods.';
  if (/[\0\ufffd]/.test(text)) throw Error(reason);
  const pending = new Set(expected.keys());
  for (const raw of text.replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || /^(?:#|;|\/\/)/.test(line)) continue;
    const equals = line.indexOf('=');
    if (equals < 1) throw Error(reason);
    const key = line.slice(0, equals).trim().toLowerCase();
    if (!expected.has(key)) continue;
    if (!pending.delete(key) || line.slice(equals + 1) !== expected.get(key)) throw Error(reason);
  }
  if (pending.size) throw Error(reason);
}

function prepare(data, { name, world, slots, port }, local) {
  const file = path.join(directory(data, 'Server', true), world + '.ini');
  const info = stat(file);
  const fields = {
    Public: false, Open: false, UPnP: false, PublicName: name,
    DefaultPort: port, UDPPort: port + 1, MaxPlayers: slots,
    ...(local ? { RCONPassword: '', DiscordEnable: false, Mods: '', WorkshopItems: '' } : {}),
  };
  if (!info) {
    write(file, Object.entries(fields).map(([key, value]) => key + '=' + value + '\r\n').join(''));
    return;
  }
  if (!info.isFile() || info.nlink !== 1 || info.size > 1024 * 1024) throw Error('Check the server INI.');
  const text = fs.readFileSync(file, 'utf8');
  if (local) {
    // PublicName is cosmetic. A display-name edit cannot change access.
    delete fields.PublicName;
    const required = new Map(Object.entries(fields).map(([key,value]) => [key.toLowerCase(), String(value)]));
    checkPrivateSettings(text, required);
  } else {
    const values = text.split(/\r?\n/).filter(line => /^\s*MaxPlayers\s*=/i.test(line));
    if (values.length !== 1 || Number(values[0].split('=')[1]) !== slots) {
      throw Error('Match slots to MaxPlayers in the existing world INI. Existing settings were preserved.');
    }
  }
}

function launch({ cwd, data, server, password }) {
  const local = mode(server.zomboidMode) === 'loopback';
  const win = process.platform === 'win32';
  const natives = win ? 'natives/;natives/win64/;.' : 'linux64/:natives/:.';
  const jar = stat(path.join(directory(cwd, 'java'), 'projectzomboid.jar'));
  if (!jar?.isFile() || jar.nlink !== 1) throw Error('Project Zomboid Build 42 game archive missing or linked.');
  if (local) {
    if (!win || process.arch !== 'x64') throw Error('Local-only Project Zomboid requires Windows x64.');
    if (server.slots !== 1) throw Error('Match slots to one player for local-only Project Zomboid.');
    const offline = stat(path.join(directory(cwd, 'natives'), 'ZNetNoSteam64.dll'));
    if (!offline?.isFile() || offline.nlink !== 1 || !offline.size || !jar.size) {
      throw Error('Game files missing or linked. Verify the Build 42 non-Steam runtime.');
    }
  }
  checkOrigin(data, local);
  prepare(data, server, local);
  const env = win ? {} : { LD_LIBRARY_PATH: natives };
  const jvm = [];
  if (local) {
    const temp = directory(data, 'LocalRuntime', true);
    for (const key of ['TEMP','TMP','USERPROFILE','HOME','APPDATA','LOCALAPPDATA']) env[key] = temp;
    jvm.push('-Duser.home=' + temp, '-Djava.io.tmpdir=' + temp, '-Djava.net.preferIPv4Stack=true',
      '-XX:ActiveProcessorCount=2');
  }
  return {
    env, stopLine: 'quit',
    args: [
      ...jvm, '-Djava.awt.headless=true', local ? '-Dzomboid.steam=0' : '-Dzomboid.steam=1', '-Dzomboid.znetlog=1',
      '-XX:+UseZGC', '-XX:-CreateCoredumpOnCrash', '-XX:-OmitStackTraceInFastThrow',
      '-Xms1g', local ? '-Xmx2g' : '-Xmx8g', '-Djava.library.path=' + natives,
      '-cp', 'java/' + path.delimiter + 'java/projectzomboid.jar', 'zombie.network.GameServer',
      ...(local ? [] : ['-statistic', '0']), '-cachedir=' + data, '-servername', server.world, '-port', String(server.port),
      '-udpport', String(server.port + 1), '-adminusername', 'admin', '-adminpassword', password,
      ...(local ? ['-nosteam', '-ip', '127.0.0.1'] : []),
    ],
  };
}

module.exports = { launch, mode };
