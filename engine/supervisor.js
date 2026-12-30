'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { stripVTControlCharacters, promisify } = require('node:util');
const { cpus } = require('node:os');
const queryOS = promisify(execFile);

const LOCK = '.lwc-process.lock';
const MAX_LINE = 2048;
const terminalStops=new Map([['CONPTY_EXIT','exit'],['CONPTY_SLASH_QUIT','/quit'],['CONPTY_SLASH_STOP','/stop'],['CONPTY_STOP','stop']]);
const MAX_LINES = 200;
const now = () => new Date().toISOString();
// Cubic Odyssey can print a standalone DS- lobby key without a label.
const sensitive = /pass(?:word|phrase|wd)|credential|token|secret|(?:join|lobby|invite)[\s_-]*(?:code|key)|\bds-[a-z0-9_-]{4,}|api.?key|private.?key|authorization|bearer\s|webhooks?\/|cookie:|:\/\/[^/\s]+:[^/\s]+@/i;

// Pass only basic host settings to a game. In particular don't inherit host
// keys, database credentials, injected Node options or cloud/registry tokens.
function environment(overrides) {
  const env = Object.create(null);
  const allowed = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|programdata|programfiles(?:\(x86\))?|public|lang|lc_all|tz)$/i;
  for (const [key, value] of Object.entries(process.env)) {
    if (allowed.test(key)) env[key] = value;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!/^[a-z_][a-z_0-9]*$/i.test(key) || typeof value !== 'string' || value.includes('\0')) {
      throw new Error('Invalid game environment.');
    }
    env[key] = value;
  }
  return env;
}

function locked(cwd) {
  try {
    return Boolean(fs.lstatSync(path.join(cwd, LOCK), { throwIfNoEntry: false }));
  } catch {
    return true; // Inaccessible metadata isn't proof a server is offline.
  }
}

// Acquire before spawn. Even a host crash between spawn and writing the child
// PID leaves a lock. Never infer ownership from an old PID or signal it.
function acquire(cwd, id) {
  const file = path.join(cwd, LOCK);
  const identity = { id, owner: process.pid, created: now(), nonce: randomUUID() };
  let fd;
  try {
    fd = fs.openSync(file, 'wx', 0o600);
  } catch {
    throw new Error('Server directory is locked or unavailable. Verify process ownership before retrying.');
  }
  try {
    fs.writeFileSync(fd, JSON.stringify(identity) + '\n');
    fs.fsyncSync(fd);
  } catch {
    throw new Error('Could not persist server ownership. Check the process lock.');
  } finally {
    fs.closeSync(fd);
  }
  return {
    record(pid) {
      // Append only to our original identity. An interrupted append can't
      // invalidate the first line.
      if (!this.owns()) throw new Error('Process lock changed.');
      fs.appendFileSync(file, JSON.stringify({ pid }) + '\n', { flush: true });
    },
    owns() {
      try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.size > 2048 || stat.nlink !== 1) return false;
        return JSON.parse(fs.readFileSync(file, 'utf8').split('\n')[0]).nonce === identity.nonce;
      } catch {
        return false;
      }
    },
    release() {
      if (!this.owns()) return false;
      try {
        fs.unlinkSync(file);
        return true;
      } catch {
        return false;
      }
    },
  };
}

function log(entry, label, line) {
  entry.lines.push(now() + ' [' + label + '] ' + line);
  if (entry.lines.length > MAX_LINES) entry.lines.shift();
}

// Redact complete lines, even when a credential spans pipe chunks. Drop
// oversized lines in their entirety so a truncated credential cannot leak.
const {createCrossplay}=require('./crossplay');
function capture(stream, entry, label, redact) {
  let pending = '';
  let tooLong = false;
  function flush() {
    let line = stripVTControlCharacters(pending).replace(/[\x00-\x1f\x7f]/g, '');
    if (tooLong) line = '[oversized line omitted]';
    else if (entry.crossplay?.accept(line) || sensitive.test(line) || redact.some(value => line.includes(value))) line = '[redacted]';
    if (entry.zomboid) {
      // Build 42 logs socket initialization well before the world is ready.
      if (label === 'out' && /^LOG\s+:\s+Network\s+f:\d+\s+st:\d+,\d+,\d+>\s+\*{3} SERVER STARTED \*{4}$/.test(line.trim())) entry.ready=true;
    } else if (!entry.crossplay && /game server connected|server is now connected|server started successfully|server is listening/i.test(line)) entry.ready=true;
    if (line) log(entry, label, line);
    pending = '';
    tooLong = false;
  }
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    let from = 0;
    while (from < chunk.length) {
      const newline = chunk.indexOf('\n', from);
      const end = newline === -1 ? chunk.length : newline;
      if (pending.length + end - from > MAX_LINE) tooLong = true;
      if (!tooLong) pending += chunk.slice(from, end);
      if (newline === -1) break;
      flush();
      from = newline + 1;
    }
  });
  stream.once('end', flush);
  stream.on('error', () => log(entry, 'manager', 'Console stream unavailable.'));
}

function validLine(line) {
  return typeof line === 'string' && line.trim().length > 0 &&
    line.length <= MAX_LINE && !/[\x00-\x1f\x7f\u2028\u2029]/.test(line);
}

// file, cwd, arguments, stopLine and environment come from trusted game
// definitions. The caller is responsible for restricting them to its own
// isolated directories. Launch the foreground server directly, never a shim
// that detaches its game process and exits.
function createSupervisor({ onExit = () => {} } = {}) {
  const active = new Map();
  const history = new Map();
  let closing = false;

  function status(id, cwd) {
    const entry = active.get(id);
    const previous = history.get(id);
    const directory = cwd || previous?.cwd;
    return {
      running: Boolean(entry),
      confirmed: Boolean(entry?.crossplay ? !entry.stopping && entry.crossplay.code : entry?.ready),
      pid: entry?.child.pid ?? null,
      startedAt: entry?.startedAt ?? null,
      uptimeMs: entry ? Math.max(0, Date.now() - Date.parse(entry.startedAt)) : 0,
      stopping: Boolean(entry?.stopping),
      blocked: !entry && Boolean(directory && locked(directory)),
      lastExit: previous?.lastExit ? { ...previous.lastExit } : null,
    };
  }

  async function start(id, {
    file, args = [], cwd, lockRoot = cwd, env = {}, stopLine, stopSignal, sandstorm = false,
    timeoutMs = 30000, redact = [], crossplay = false, zomboid = false, requestStop, gmod, goldsrc, srcds, launcherJob, reserveTcp,
  }) {
    if (closing) throw new Error('The supervisor is shutting down.');
    if (active.has(id)) throw new Error('Server already running.');
    const operator = process.platform==='win32' && stopSignal==='OPERATOR_EXIT';
    if(launcherJob&&(!operator||args.length||path.basename(file)!=='Server.exe'||path.dirname(file)!==cwd))
      throw Error('Invalid launch settings.');
    if(operator){
      if(requestStop!=null||stopLine)throw Error('Invalid launch settings.');
      stopSignal=undefined;
    }
    const windowClose = process.platform==='win32' && stopSignal==='WINDOW_CLOSE';
    if(windowClose){
      if(requestStop!=null||stopLine)throw Error('Invalid launch settings.');
      stopSignal=undefined;
      requestStop=pid=>{
        const current=active.get(id);
        if(current?.child!==child || child.exitCode!==null || pid!==child.pid)throw Error('Server process changed.');
        return require('./window-close').requestWindowClose(pid,file);
      };
    }
    const privateShutdown = process.platform === 'win32' && stopSignal === 'CONPTY_SHUTDOWN';
    const privateQuit = process.platform === 'win32' && stopSignal === 'CONPTY_QUIT';
    const fixed=process.platform==='win32' && terminalStops.get(stopSignal);
    const useTerminal = !!fixed || privateQuit || privateShutdown || (process.platform === 'win32' && stopSignal === 'CTRL_C_EVENT');
    const useInterrupt = process.platform !== 'win32' && stopSignal === 'SIGINT';
    if (sandstorm && (sandstorm !== true || process.platform !== 'win32' || stopSignal !== 'CTRL_C_EVENT' ||
        cwd !== path.join(lockRoot, 'game') || !require('./sandstorm-stop').matches(file, lockRoot, id))) {
      throw Error('Invalid Sandstorm launch settings.');
    }
    if (!id || String(id).length > 200 || !path.isAbsolute(file) || !path.isAbsolute(cwd) || !path.isAbsolute(lockRoot) ||
        !Array.isArray(args) || args.some(arg => typeof arg !== 'string' || arg.includes('\0')) ||
        !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000 ||
        (stopLine != null && stopLine !== '' && !validLine(stopLine)) ||
        (requestStop!=null&&(typeof requestStop!=='function'||stopLine||stopSignal)) ||
        (fixed ? stopLine!==fixed : privateQuit ? stopLine !== 'quit' : privateShutdown ? stopLine !== 'Shutdown' : (stopSignal && (stopLine || !(useTerminal || useInterrupt)))) ||
        !Array.isArray(redact) || redact.some(value => typeof value !== 'string')) {
      throw new Error('Invalid launch settings.');
    }
    const childEnv = environment(env);
    const secrets = [...new Set(redact.filter(Boolean))];
    const checkCrash = require('./window-close').watchBlackwakeReports(file);
    const lock = acquire(lockRoot, id);
    let child, guard;
    if (reserveTcp) {
      try {
        guard = await reserveTcp();
        if (!guard.held() || closing || active.has(id) || !lock.owns()) throw Error();
      } catch {
        try { await guard?.release(); } finally { lock.release(); }
        throw Object.assign(Error('Cannot reserve the Insurgency TCP port. Startup cancelled.'), {expose:true});
      }
    }
    try {
      child = launcherJob ? require('./launcher-job').spawnLauncher(file,cwd,childEnv) : useTerminal
        ? require('./terminal').spawnTerminal(file, args, { cwd, env: childEnv, gmod:privateQuit?gmod:null, goldsrc:privateQuit&&goldsrc===true })
        : spawn(file, args, {
          cwd, env: childEnv, stdio: operator ? 'inherit' : 'pipe', shell: false, detached: false, windowsHide: !(windowClose || operator),
        });
    } catch {
      try { await guard?.release(); } finally { lock.release(); }
      throw new Error('Unable to launch the server executable.');
    }
    // These servers detach their consoles after startup. Never route a stop
    // through generic keyboard input, a title match or the desktop.
    let readPlayers;
    if (sandstorm) {
      requestStop = pid => {
        if (active.get(id)?.child !== child || pid !== child.pid || !lock.owns()) throw Error('Server process changed.');
        return require('./sandstorm-stop').requestSandstormStop(pid, file, lockRoot, id);
      };
    }
    if(privateQuit && (goldsrc===true || srcds)){
      readPlayers=(map,slots)=>{
        if(!lock.owns())return null;
        if(srcds)return require('./srcds-status').readSrcdsPlayers(child.pid,file,lockRoot,id,srcds);
        return require('./hlds-close').readHldsPlayers(child.pid,file,lockRoot,id,map,slots);
      };
      requestStop=async pid=>{
        // A read and a quit must never attach at the same time. No new read
        // may begin once the stop promise has been assigned.
        if(entry.probe)await entry.probe;
        const current=active.get(id);
        if(current?.child!==child||pid!==child.pid||!lock.owns())throw Error('Server process changed.');
        const helper=require('./hlds-close');
        return srcds ? helper.requestSrcdsClose(pid,file,lockRoot,id,srcds.map)
          : helper.requestHldsClose(pid,file,lockRoot,id);
      };
    }
    const previous = history.get(id);
    const record = { cwd: lockRoot, lines: previous?.lines ?? [], lastExit: previous?.lastExit };
    history.set(id, record);
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    const entry = { child, readPlayers, zomboid: zomboid === true, crossplay:crossplay ? createCrossplay(crossplay) : null, startedAt: now(), lines: record.lines, stopLine, stopSignal, requestStop, timeoutMs, done };
    active.set(id, entry);
    let spawned = false;
    if(launcherJob){
      // Drain watcher diagnostics without exposing configuration or secrets.
      child.stdout.on('error',()=>{}).resume();
      child.stderr.on('error',()=>{}).resume();
    }
    if(!operator)capture(child.stdout, entry, 'out', secrets);
    if(!operator)capture(child.stderr, entry, 'err', secrets);
    child.stdin?.on('error', () => log(entry, 'manager', 'Console input unavailable.'));

    return new Promise((resolve, reject) => {
      child.once('spawn', () => {
        spawned = true;
        try {
          lock.record(child.pid);
        } catch {
          // The process is live. Keep supervising it even if the disk filled.
          log(entry, 'manager', 'Unable to record PID. Verify lock before restarting.');
        }
        if (guard) {
          const lost = () => {
            if (entry.exited || active.get(id)!==entry || entry.stopping) return;
            log(entry, 'manager', 'TCP reservation lost. Requesting graceful shutdown.');
            stop(id).catch(()=>log(entry, 'manager', 'Verify the server manually. Graceful shutdown was not confirmed.'));
          };
          if (guard.held()) guard.lost.then(lost, lost);
          else lost();
        }
        log(entry, 'manager', 'Process started.');
        resolve(status(id));
      });
      child.on('error', () => {
        log(entry, 'manager', 'Process error.');
        // Spawn failure also emits close. Only release ownership there.
      });
      child.once('close', async (code, signal) => {
        entry.exited = true;
        // Keep ownership until the reservation is gone so immediate restarts
        // cannot race a delayed helper exit.
        let unbound = true;
        if (guard) {
          try { await guard.release(); }
          catch {
            unbound = false;
            log(entry, 'manager', 'TCP port release could not be confirmed.');
          }
        }
        const report = spawned && checkCrash ? checkCrash() : '';
        if (report) log(entry, 'manager', report);
        active.delete(id);
        // A failed launcher monitor is not evidence that its descendants stopped.
        const released = launcherJob && spawned && (code!==0||signal) ? false : lock.release();
        if (!released) log(entry, 'manager', 'Ownership lock changed or unavailable.');
        // A timed-out request no longer accounts for a subsequent exit.
        const exit = { expected: !report && (Boolean(entry.stopping)||(operator&&released&&code===0&&!signal)), code, signal };
        if (report) exit.unverifiedBlackwakeExit = true;
        record.lastExit = { ...exit, at: now() };
        log(entry, 'manager', 'Process closed.');
        finish({ released, clean: !report && unbound && code === 0 && !signal, report });
        if (!spawned) {
          reject(new Error('Unable to launch the server executable.'));
          return;
        }
        Promise.resolve().then(() => onExit(id, exit)).catch(() => {
          log(entry, 'manager', 'Exit handler failed.');
        });
      });
    });
  }

  function send(id, line) {
    const entry = active.get(id);
    if (!entry) throw new Error('Server is offline.');
    if (entry.stopping) throw new Error('Server is stopping.');
    if (!validLine(line)) throw new Error('A single console line is required.');
    const input = entry.child.stdin;
    if (!input?.writable || input.writableNeedDrain) throw new Error('Console input unavailable.');
    input.write(line + '\n');
    return true;
  }

  async function stop(id) {
    const entry = active.get(id);
    if (!entry) {
      if (status(id).blocked) throw new Error('Unresolved server process lock.');
      return status(id);
    }
    if (entry.stopping) return entry.stopping;
    if (entry.exited) {
      const {released, clean, report}=await entry.done;
      if (report) throw Object.assign(Error(report), {expose:true});
      if (!released || !clean) throw Error('Could not confirm a clean server exit.');
      return status(id);
    }
    // On Windows Node maps SIGINT to abrupt termination. Never use it there.
    if (entry.requestStop) {
      // The adapter checks ownership before sending its fixed stop request.
      // Count this operation as pending until both transport and exit finish.
    } else if (terminalStops.has(entry.stopSignal) && process.platform==='win32') {
      if(entry.child.finishGame(entry.stopSignal)!==true)throw Error('Private console unavailable.');
    } else if (entry.stopSignal === 'CONPTY_QUIT' && process.platform === 'win32') {
      try {
        if (entry.child.quitSource() !== true) throw new Error();
      } catch {
        throw new Error('Private quit command unavailable. Server left running.');
      }
    } else if (entry.stopSignal === 'CONPTY_SHUTDOWN' && process.platform === 'win32') {
      try {
        if (entry.child.shutdownUnturned() !== true) throw new Error();
      } catch {
        throw new Error('Private shutdown command unavailable. Server left running.');
      }
    } else if (entry.stopSignal === 'CTRL_C_EVENT' && process.platform === 'win32') {
      try {
        if (entry.child.interrupt() === false) throw new Error();
      } catch {
        throw new Error('Console interrupt unavailable. No forced termination.');
      }
    } else if (entry.stopSignal === 'SIGINT' && process.platform !== 'win32') {
      if (!entry.child.kill('SIGINT')) throw new Error('Graceful interrupt unavailable.');
    } else {
      if (!entry.stopLine) throw new Error('No graceful stop command configured. Server left running.');
      send(id, entry.stopLine);
    }
    entry.stopping = (async () => {
      let timer;
      try {
        const { released, clean, report } = await Promise.race([
          entry.requestStop
            ? Promise.all([entry.done,Promise.resolve().then(()=>entry.requestStop(entry.child.pid))]).then(([result])=>result)
            : entry.done,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Graceful stop timed out. No forced termination.')), entry.timeoutMs);
          }),
        ]);
        if (!released) throw new Error('Could not release the server process lock.');
        if (report) throw Object.assign(Error(report), {expose:true});
        if (!clean) throw new Error('Server exited abnormally during graceful stop.');
        return status(id);
      } finally {
        clearTimeout(timer);
        entry.stopping = null;
      }
    })();
    return entry.stopping;
  }

  async function shutdown() {
    closing = true;
    const results = await Promise.allSettled([...active.keys()].map(stop));
    const failed = results.filter(result => result.status === 'rejected');
    if (failed.length) throw new AggregateError(failed.map(result => result.reason), 'Some servers could not be stopped gracefully.');
  }

  // Read only PIDs obtained directly from currently attached children. No
  // command lines or game settings reach the OS query. Each cold sample has
  // unknown CPU until we can measure a delta, as a share of the whole host.
  let pendingSample;
  function sampleUsage() {
    // Slow OS queries must not accumulate when a scheduler ticks faster.
    return pendingSample ??= readUsage().finally(() => { pendingSample = null; });
  }

  async function readUsage() {
    const usage = Object.create(null);
    if (process.platform !== 'win32' || !active.size) return usage;
    const snapshot = new Map();
    for (const [id, entry] of active) {
      const pid = entry.child.pid;
      if (Number.isSafeInteger(pid) && pid > 0) snapshot.set(pid, { id, entry });
    }
    if (!snapshot.size) return usage;
    try {
      const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const script = 'Get-Process -Id ' + [...snapshot.keys()].join(',') +
        ' -ErrorAction SilentlyContinue | Select-Object Id, CPU, WorkingSet64 | ConvertTo-Json -Compress';
      const { stdout } = await queryOS(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
        shell: false, windowsHide: true, env: environment({}), timeout: 20000, maxBuffer: 128 * 1024,
      });
      const sample = JSON.parse(stdout.trim());
      const at = performance.now();
      const cores = Math.max(1, cpus().length);
      for (const row of Array.isArray(sample) ? sample : [sample]) {
        const match = snapshot.get(row.Id);
        if (!match || active.get(match.id) !== match.entry) continue;
        const previous = match.entry.sample;
        let cpuPercent = null;
        if (Number.isFinite(row.CPU)) {
          if (previous && row.CPU >= previous.cpu && at > previous.at) {
            cpuPercent = Math.min(100, Math.round((row.CPU - previous.cpu) * 1000000 / (at - previous.at) / cores) / 10);
          }
          match.entry.sample = { at, cpu: row.CPU };
        }
        const memoryMB = Number.isFinite(row.WorkingSet64) ? Math.round(row.WorkingSet64 / 1048576) : null;
        usage[match.id] = { cpuPercent, memoryMB };
      }
    } catch {
      // OS counters are optional. Missing samples must not be shown as zero.
    }
    return usage;
  }

  return {
    start, stop, status, send, shutdown, sampleUsage,
    discardConsoleSample(id,pid) {
      // A successful A2S query supersedes older console observations.
      const e=active.get(id);
      if(e && e.child.pid===pid)e.display=null;
    },
    async consolePlayers(id,pid,map,slots) {
      const e=active.get(id);
      const valid=()=>e && active.get(id)===e && !e.stopping && !closing && e.child.pid===pid && e.readPlayers;
      if(!valid())return null;
      // Reuse only a recent sample for this exact attached process. Neither
      // this display value nor the cache participates in restart decisions.
      if(e.display && performance.now()-e.display.at<30000)return e.display.count;
      if(!e.probe)e.probe=Promise.resolve().then(()=>valid()?e.readPlayers(map,slots):null)
        .catch(()=>null).finally(()=>{e.probe=null;});
      const count=await e.probe;
      if(!valid())return null;
      e.display={at:performance.now(),count};
      return count;
    },
    async gmodPlayers(id,pid) {
      const e=active.get(id);
      if(!e||e.stopping||closing||e.child.pid!==pid||!e.child.gmodPlayers)return null;
      const count=await e.child.gmodPlayers();
      return e===active.get(id)&&!e.stopping&&!closing?count:null;
    },
    joinCode(id,pid) {
      const e=active.get(id);
      return e && e.child.pid===pid && !e.stopping ? e.crossplay?.code ?? null : null;
    },
    logs: id => history.get(id)?.lines.slice() ?? [],
  };
}

module.exports = { createSupervisor };
