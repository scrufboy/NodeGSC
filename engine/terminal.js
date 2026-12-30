'use strict';

const { EventEmitter } = require('node:events');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const EXIT_GRACE_MS = 100;

function enabled() {
  // node-pty 1.1.0 falls back to winpty on older Windows builds. A fallback
  // would no longer provide the tested console isolation and interrupt path.
  if (process.platform !== 'win32' || process.env.LWC_VALHEIM_CONPTY !== '1' ||
      !(Number(os.release().split('.')[2]) >= 18309)) return false;
  try { return require('node-pty/package.json').version === '1.1.0'; }
  catch { return false; }
}

// A child_process-shaped view of a private Windows pseudoconsole. No shell,
// forwarding of interactive input, broadcast console event or forced stop.
function spawnTerminal(file, args, { cwd, env, gmod, goldsrc }) {
  if (!enabled()) throw new Error('Windows console support is disabled or unavailable.');
  if (!path.isAbsolute(file) || !path.isAbsolute(cwd) || !Array.isArray(args) || !env || env === process.env) {
    throw new Error('Explicit game executable, directory, arguments and filtered environment required.');
  }

  // Delay loading the optional native binding until a console is requested.
  // This interface uses 1.1.0's synchronous inner PID. Recheck on upgrades.
  const pty = require('node-pty');
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough(); // ConPTY merges both streams.
  child.stdin = Object.assign(new EventEmitter(), { writable: false });

  const terminal = pty.spawn(file, args, {
    env: { ...env }, cwd, useConpty: true, useConptyDll: false, cols: goldsrc ? 80 : 4096, rows: goldsrc ? 25 : 30,
  });
  child.pid = terminal.pid;
  let disconnected = false;
  let streamError = false;

  function report() {
    if (streamError) return;
    streamError = true;
    child.emit('error', new Error('Console transport unavailable.'));
  }

  // Only signal the process attached to this pseudoconsole. Node's Windows
  // child.kill('SIGINT') would terminate the server without a save.
  child.interrupt = () => {
    if (disconnected || streamError) throw new Error('Console interrupt unavailable.');
    terminal.write('\x03');
    return true;
  };

  // U3DS reads Windows console events. Offer only its fixed save-and-exit
  // command here. Generic stdin stays unavailable on this transport.
  child.shutdownUnturned = () => {
    if (disconnected || streamError) throw new Error('Private console unavailable.');
    terminal.write('Shutdown\r');
    return true;
  };

  const probe=gmod?require('./gmod-status').monitor(terminal,gmod):null;
  if(probe)child.gmodPlayers=()=>disconnected||streamError?null:probe.read();
  // The fixed quit command requests a clean save and shutdown.
  // Receiving it is not evidence of an exit. The supervisor waits for the PID.
  child.quitSource = () => {
    if (disconnected || streamError) throw new Error('Private console unavailable.');
    terminal.write('quit\r');
    return true;
  };

  terminal.on('error', report);
  child.finishGame = signal => {
    const line = new Map([['CONPTY_EXIT','exit'],['CONPTY_SLASH_QUIT','/quit'],['CONPTY_SLASH_STOP','/stop'],['CONPTY_STOP','stop']]).get(signal);
    if (!line || disconnected || streamError) throw Error('Private console unavailable.');
    terminal.write(line+'\r');
    return true;
  };
  terminal.onData(data => { if (!disconnected && !probe?.swallow(data)) child.stdout.write(data); });
  terminal.onExit(({ exitCode }) => {
    if (disconnected) return;
    disconnected = true;
    probe?.cancel();
    child.stdout.end();
    child.stderr.end();
    // A lost transport alone isn't proof the game has stopped. Never release
    // ownership, allow a backup or launch again while the PID may still exist.
    let outlivedConsole = false;
    const check = (afterGrace = false) => {
      if (!Number.isInteger(child.pid) || child.pid <= 0) return report();
      try {
        process.kill(child.pid, 0); // liveness only, never delivers a signal
      } catch (error) {
        if (error.code === 'ESRCH') {
          // Version 1.1.0 keeps its pipe worker alive after natural exit.
          // Release only the I/O resources. The public kill()/destroy()
          // methods enumerate and terminate PIDs and are unsafe here.
          try { terminal._agent?.inSocket?.destroy(); } catch { /* child already exited */ }
          try { terminal._agent?._conoutSocketWorker?.dispose(); } catch { /* independent pipe cleanup */ }
          // A detached console's earlier success cannot attest to the game
          // process's later exit. Keep a real failure code for diagnostics.
          const known = !streamError && Number.isInteger(exitCode) && !(outlivedConsole && exitCode === 0);
          child.emit('close', known ? exitCode : null, null);
          return;
        }
        report();
      }
      // Windows can still report the PID for a few milliseconds during
      // normal teardown. After that grace, keep ownership until it is gone.
      if (afterGrace) outlivedConsole = true;
      setTimeout(() => check(true), afterGrace ? 500 : EXIT_GRACE_MS).unref();
    };
    check();
  });
  process.nextTick(() => child.emit('spawn'));
  return child;
}

module.exports = { enabled, spawnTerminal };
