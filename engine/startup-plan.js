'use strict';

// One pass per application startup. The manager owns all state, queues,
// process locks and startup diagnostics. Never persist changes to autoStart.
const selected = row => row?.autoStart === true && !row.archived;
const cancelled = 'Startup cancelled.';
const changed = 'Server settings changed during startup.';
const running = 'Server already running.';
const unavailable = 'Unable to verify server status.';

function blocker(row) {
  if (row.blocked) return 'Check the process or storage lock.';
  if (row.task || row.stopping || row.busy) return 'Another operation is in progress.';
  if (row.running === true) return running;
  if (row.running !== false || row.pid != null) return unavailable;
  if (row.installed !== true) return 'Install the server before starting it.';
  if (row.game==='risingworld' && row.allowRisingWorldNetwork!==true) return 'Rising World needs external network permission.';
  if (row.reason) return 'Check the server’s startup requirements.';
  return '';
}

function sameSettings(a, b) {
  // Older stores can lack a revision. Never approve a replacement instance
  // or an edited launch configuration using the initial snapshot.
  return ['revision', 'game', 'world', 'name', 'port', 'slots', 'branch', 'allowRisingWorldNetwork']
    .every(key => a[key] === b[key]);
}

function decision(original, matches) {
  if (!matches.length) return 'Server no longer available.';
  if (matches.some(row => !selected(row))) return 'Server no longer selected for startup.';
  if (matches.some(row => !sameSettings(original, row))) return changed;
  // Do not resurrect a server stopped by the operator or one that failed
  // while a previous server was starting. No retries in this pass.
  for (const current of matches) {
    const reason = blocker(current);
    if (reason) return reason;
    if (current.lastExit?.at !== original.lastExit?.at) return 'Server exited during startup.';
  }
  return blocker(original);
}

async function runStartup({ fleet, start, paused = () => false, onSkip = () => {} }) {
  async function read() {
    const state = await fleet();
    if (!Array.isArray(state?.servers)) throw new Error(unavailable);
    return state.servers;
  }
  let initial;
  try { initial = await read(); }
  catch { throw new Error('Unable to read the startup list.'); }

  const plan = new Map();
  for (const row of initial) {
    if (!selected(row) || typeof row.id !== 'string' || !row.id.trim() || plan.has(row.id)) continue;
    plan.set(row.id, { ...row, lastExit: row.lastExit && { ...row.lastExit } });
  }
  const results = [];
  let exiting = false;
  for (const [id, original] of plan) {
    const record = (status, reason) => results.push({ id, status, reason });
    // Cancellation is final for this pass, even if exit is later aborted.
    let matches;
    try {
      exiting ||= paused();
      if (!exiting) matches = (await read()).filter(row => row?.id === id);
      exiting ||= paused();
    } catch {
      record('failed', unavailable);
      continue;
    }
    if (exiting) {
      record('skipped', cancelled);
      continue;
    }
    const reason = decision(original, matches);
    const current = matches[0];
    if (reason) {
      record('skipped', reason);
      if (matches.length === 1 && selected(current) && reason !== running) {
        try { await onSkip(current, reason); }
        catch { /* A logging failure must not block other servers. */ }
      }
      continue;
    }
    // No await between revalidation and dispatch. The caller also checks
    // exit state inside its queue and passes current.revision to manager.act.
    try {
      await start(current);
      record('started', '');
    } catch {
      record('failed', 'Server start failed. Check Activity.');
    }
  }
  return results;
}

module.exports = { runStartup };
