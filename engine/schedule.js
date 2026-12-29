'use strict';

// Evaluate only. The manager persists the cursors before dispatch, owns the
// instance and SteamCMD locks, and checks shutdown state before touching files.
// Policy references:
// https://github.com/GameServerManagers/LinuxGSM/releases/tag/v26.4.0
//   Avoid overlapping maintenance and consider connected players.
// https://github.com/GameServerManagers/LinuxGSM/releases/tag/v26.5.0
//   Check the port separately when a query fails. Silence alone is not proof
//   of a stopped process, an empty server or a free port.
// https://github.com/GameServerManagers/LinuxGSM/releases/tag/v26.6.0
//   Update requests belong at the restart boundary.
// https://discourse.cubecoders.com/t/amp-proteus-2-8-0-release-notes/40953
//   An active game without a quiesce adapter cannot be snapshotted safely.
// Here a missed or player-deferred job waits for the next configured slot.
// Standalone backups never initiate a shutdown.

const { CronExpressionParser } = require('cron-parser');
const minute = ms => Math.floor(ms / 60000);

function invalid(message) {
  throw Object.assign(new Error(message), { expose: true });
}

function nextTime(schedule, at = new Date()) {
  if (!schedule) return null;
  if (typeof schedule !== 'string' || schedule.length > 70 || !/^[\d/*,-]+( [\d/*,-]+){4}$/.test(schedule)) {
    invalid('Enter five cron fields, e.g. 0 6 * * *.');
  }
  if (!/^\d+$/.test(schedule.split(' ')[0])) {
    invalid('Select one minute per hour to avoid overlapping jobs.');
  }
  try {
    return CronExpressionParser.parse(schedule, { currentDate: at }).next().toISOString();
  } catch {
    invalid('Check the schedule. No valid next occurrence.');
  }
}

function playerGate(info, at) {
  if (!Number.isSafeInteger(info.players) || info.players < 0) {
    return 'Player count unavailable. Deferred to the next restart slot.';
  }
  // Pass a fresh count directly or include the timestamp of the observation.
  if (info.playersAt !== undefined) {
    const sampled = new Date(info.playersAt).getTime();
    if (!Number.isFinite(sampled) || sampled > at || at - sampled > 30000) {
      return 'Player count is stale. Deferred to the next restart slot.';
    }
  }
  return info.players > 0 ? 'Players are online. Deferred to the next restart slot.' : '';
}

function gate(action, server, info, at, context, restartPlanned) {
  if (context.paused) return 'Manager paused. Skipped this occurrence.';
  if (info.blocked) return 'Instance locked. Skipped this occurrence.';
  if (info.task || info.stopping || info.busy) return 'Instance busy. Skipped this occurrence.';
  if (action === 'backup') {
    if (restartPlanned) return 'The scheduled restart already includes a backup.';
    if (info.running !== false) return 'Standalone backups require a stopped server.';
    return '';
  }
  if (info.running !== true) return 'Server offline. Skipped this restart.';
  if (info.reason) return 'Restart prerequisites are unavailable.';
  if (server.backupOnStop !== true) return 'Scheduled restarts require backup on stop.';
  if (server.updateOnRestart === true) {
    if (server.game === 'practice' || context.steamReady !== true) return 'SteamCMD unavailable. Skipped the update and restart.';
    if (context.steamBusy) return 'SteamCMD busy. Skipped the update and restart.';
  }
  return server.deferIfPlayers === true ? playerGate(info, at) : '';
}

// Immutable input. At most one action has run=true, even when schedules
// coincide. A skipped action is for the activity log only. Always recheck
// locks and revision when dispatching the persisted decision.
function schedulePlan(server, info, at = new Date(), context = {}) {
  const patch = {};
  const actions = [];
  if (server.archived) return { patch, actions };
  const time = at.getTime();
  if (!Number.isFinite(time)) invalid('Invalid schedule evaluation time.');

  function decide(action, expression, cursor) {
    if (!expression) return;
    const due = Date.parse(server[cursor]);
    if (due > time) return;
    let reason = '';
    try {
      patch[cursor] = nextTime(expression, at);
    } catch {
      // An invalid stored expression must not prevent other jobs running.
      if (server[cursor] === null) return;
      patch[cursor] = null;
      reason = 'Invalid saved schedule. Edit the schedule to resume.';
    }
    if (!reason && !Number.isFinite(due)) reason = 'No valid due time. Scheduled the next occurrence.';
    if (!reason && minute(due) !== minute(time)) reason = 'Missed the scheduled minute. No catch-up run.';
    if (!reason) reason = gate(action, server, info, time, context, actions.some(item => item.run));
    const run = !reason;
    const update = run && action === 'restart' && server.updateOnRestart === true;
    actions.push({ action, run, update, reason });
  }

  decide('restart', server.schedule, 'next');
  decide('backup', server.backupSchedule, 'nextBackup');
  return { patch, actions };
}

module.exports = { nextTime, schedulePlan };
