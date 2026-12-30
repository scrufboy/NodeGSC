'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

// A diagnostic snapshot only. Resolve neither executables nor paths supplied
// by the renderer. The main process provides its private home, current fleet
// and an optional signature verifier. Never forward names, raw errors, file
// locations, console text, game arguments or credential values to the UI.
function local(value) {
  return typeof value === 'string' && path.isAbsolute(value) && !/^[\\/]{2}/.test(value) &&
    !/[\0\r\n]/.test(value) && path.resolve(value) === value &&
    (process.platform !== 'win32' || /^[a-z]:\\/i.test(value));
}

async function localDirectory(dir) {
  if (!local(dir)) return false;
  let current = path.parse(dir).root;
  for (const name of dir.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, name);
    if (!(await fs.lstat(current)).isDirectory()) return false;
  }
  return true;
}

async function storage(home, add) {
  const label = 'Storage headroom';
  try {
    if (!await localDirectory(home)) return add('fail', label, 'Choose a local workspace without redirects.');
    const { bavail, bsize } = await fs.statfs(home, { bigint: true });
    if (bavail < 0n || bsize <= 0n) throw new Error();
    const bytes = bavail * bsize;
    if (bytes === 0n) return add('fail', label, 'No space is available. Free space before installing or backing up.');
    const gib = Number(bytes) / (1024 ** 3);
    const free = gib < 0.1 ? 'Under 0.1 GiB' : gib.toFixed(1) + ' GiB';
    // Advisory only. Neither the game's size nor the backup size is inferred.
    add(gib < 10 ? 'warn' : 'pass', label, free + ' free. Allow space for a staged game copy, a snapshot and a ZIP.');
  } catch {
    add('warn', label, 'Could not read free space. Check workspace access before large operations.');
  }
}

async function steamCheck(steam, verifySteam, needsUpdate, add) {
  const label = 'SteamCMD signature';
  if (!steam) {
    return add(needsUpdate ? 'fail' : 'warn', label, 'Select SteamCMD before installing or updating dedicated servers.');
  }
  try {
    if (local(steam) && /^steamcmd(?:\.exe|\.sh)?$/i.test(path.basename(steam)) &&
        await localDirectory(path.dirname(steam)) && typeof verifySteam === 'function' &&
        await verifySteam(steam) === true) {
      return add('pass', label, 'The configured SteamCMD passed signature verification.');
    }
  } catch {
    // Some signature errors contain private paths. Emit a fixed message.
  }
  add('fail', label, 'Signature unavailable or invalid. Select a trusted local SteamCMD installation.');
}

const validDate = stamp => typeof stamp === 'string' && Number.isFinite(Date.parse(stamp));

async function readiness({ home, fleet, steam, verifySteam, encryption } = {}) {
  const checks = [];
  const add = (level, label, detail) => checks.push({ level, label, detail });
  const valid = Array.isArray(fleet?.servers) && fleet.servers.every(item => item && typeof item === 'object');
  const all = valid ? fleet.servers : [];
  const active = all.filter(s => !s.archived);
  const dedicated = active.filter(s => s.game !== 'practice');
  const requiresNative = dedicated.length > 0 && fleet.live === true;
  const needsUpdate = dedicated.some(s => s.schedule && s.updateOnRestart === true);
  const supported = process.arch === 'x64' && ['win32', 'linux'].includes(process.platform);
  if (!supported) {
    add(requiresNative ? 'fail' : 'warn', 'Host platform', 'Dedicated adapters require 64-bit x86 Windows or Linux. Use practice mode here.');
  } else {
    add('pass', 'Host platform', 'Host architecture matches the dedicated adapters.');
  }
  if (encryption === true) {
    add('pass', 'Credential storage', 'Operating-system credential encryption is available.');
  } else {
    add(requiresNative ? 'fail' : 'warn', 'Credential storage', 'Enable operating-system credential encryption before saving passwords.');
  }
  await steamCheck(steam, verifySteam, needsUpdate, add);
  await storage(home, add);
  if (!valid) {
    add('fail', 'Server inventory', 'Instance status unavailable. Refresh the server list before continuing.');
    return checks;
  }

  const games = new Map((Array.isArray(fleet.games) ? fleet.games : []).filter(Boolean).map(g => [g.id, g]));
  const methods = new Set(['stdin', process.platform === 'win32' ? 'conpty' : 'sigint']);
  if(process.platform==='win32')methods.add('window');
  if(process.platform==='win32' && dedicated.some(s=>games.get(s.game)?.shutdown==='operator')){
    methods.add('operator');
    add('warn','Attended servers','Save and exit in the native server window. Games with external saves require their own backup.');
  }
  const unsupported = dedicated.filter(s => !methods.has(games.get(s.game)?.shutdown));
  const incomplete = dedicated.filter(s => !s.installed || s.reason);
  if (unsupported.length) {
    add(requiresNative ? 'fail' : 'warn', 'Game adapters', unsupported.length + ' dedicated profiles lack a supported shutdown method. Review the game profiles.');
  } else if (dedicated.some(s=>!games.get(s.game)?.manual) && !fleet.live) {
    add('warn', 'Game adapters', 'Practice mode is active. Connect a verified installation before running dedicated servers.');
  } else if (incomplete.length) {
    add('warn', 'Game adapters', incomplete.length + ' dedicated instances need setup. Check game files, passwords and locks.');
  } else {
    add('pass', 'Game adapters', dedicated.length ? 'Configured dedicated profiles report a supported stop method and completed setup.' : 'No active dedicated instances require setup.');
  }

  // Port pairs stay reserved for archived entries, matching the manager's
  // configuration rules. This deliberately does not probe or bind sockets.
  const reservations = new Set();
  let overlaps = false;
  for (const { port, game } of all) {
    const count=games.get(game)?.portSpan||2;
    if (!Number.isInteger(port) || port < 1024 || port+count>65536 ||
        Array.from({length:count},(_,i)=>port+i).some(n=>reservations.has(n))) {
      overlaps = true;
      break;
    }
    for(let i=0;i<count;i++)reservations.add(port+i);
  }
  if (overlaps) {
    add('fail', 'Port reservations', 'Use base ports from 1024 to 65534 at least two apart, including archived entries.');
  } else {
    add('pass', 'Port reservations', 'Configured port pairs do not overlap. Actual port availability is checked at startup.');
  }

  const settingsConflict = all.some(s => typeof s.name !== 'string' || !s.name.trim() ||
    !Number.isInteger(s.slots) || s.slots < 1 || s.slots > 254) ||
    new Set(all.map(s => String(s.name ?? '').trim().toLowerCase())).size !== all.length;
  if (settingsConflict) {
    add('fail', 'Server settings', 'Give each instance a distinct name and set its capacity from 1 to 254 slots.');
  } else {
    add('pass', 'Server settings', 'Configured names are distinct and slot counts are in range.');
  }

  const blocked = all.filter(s => s.blocked);
  if (blocked.length) {
    add('fail', 'Process and file locks', blocked.length + ' instances need review. Confirm process ownership and unfinished file operations before retrying.');
  } else if (all.some(s => s.task || s.stopping)) {
    add('warn', 'Process and file locks', 'A job is in progress. Let it finish before starting another operation on that instance.');
  } else {
    add('pass', 'Process and file locks', 'The manager reports no unresolved instance locks.');
  }

  if (active.some(s => (s.schedule && (!s.backupOnStop || !validDate(s.next))) ||
      (s.backupSchedule && !validDate(s.nextBackup)))) {
    add('fail', 'Backup coverage', 'Check scheduled times and enable backup on stop for scheduled restarts.');
  } else if (active.some(s => !s.backupOnStop && !s.backupSchedule)) {
    add('warn', 'Backup coverage', 'Enable backup on stop or configure a standalone backup schedule for unprotected instances.');
  } else if (!active.length) {
    add('warn', 'Backup coverage', 'Add an active instance to check backup coverage.');
  } else if (active.some(s => !validDate(s.latest))) {
    add('warn', 'Backup coverage', 'No snapshot is recorded for one or more active instances. Create a backup after a clean stop.');
  } else {
    add('pass', 'Backup coverage', 'Every active instance reports a snapshot. File integrity is checked separately on restore.');
  }
  return checks;
}

module.exports = { readiness };
