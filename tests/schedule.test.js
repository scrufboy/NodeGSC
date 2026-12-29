'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextTime, schedulePlan } = require('../engine/schedule');

const slot = new Date(2027, 0, 12, 6, 0, 0, 0);
const start = slot.getTime();
const next = slot.toISOString();
const tomorrow = new Date(2027, 0, 13, 6, 0, 0, 0).toISOString();
const server = Object.freeze({ game: 'valheim', schedule: '0 6 * * *', next, backupOnStop: true });
const backup = Object.freeze({ backupSchedule: '0 6 * * *', nextBackup: next });
const online = Object.freeze({ running: true });
const offline = Object.freeze({ running: false });
const none = { patch: {}, actions: [] };
const restart = { action: 'restart', run: true, update: false, reason: '' };

test('five-field local schedules preserve one minute per hour and reject unsafe expressions', () => {
  assert.equal(nextTime('', slot), null);
  assert.equal(nextTime(server.schedule, slot), tomorrow);
  assert.equal(nextTime('15 */6 * * *', slot), new Date(2027, 0, 12, 6, 15).toISOString());
  for (const expression of ['* * * * *', '0,15 6 * * *', '0 25 * * *', '0 12 * *', '0 0 1 13 *', '*/5 * * * *', '@hourly', 123]) {
    assert.throws(() => nextTime(expression, slot), error => error.expose === true);
  }
});

test('future, disabled, archived and duplicate ticks do nothing, missed slots do not replay', () => {
  assert.deepEqual(schedulePlan({}, online, slot), none);
  assert.deepEqual(schedulePlan({ ...server, ...backup, archived: true }, online, slot), none);
  assert.deepEqual(schedulePlan(server, online, new Date(start - 1)), none);
  const plan = schedulePlan(server, online, new Date(start + 59999));
  assert.deepEqual(plan, { patch: { next: tomorrow }, actions: [restart] });
  assert.deepEqual(schedulePlan({ ...server, ...plan.patch }, online, slot), none);
  const missed = schedulePlan({ ...server, ...backup }, offline, new Date(start + 60000));
  assert.deepEqual(missed.patch, { next: tomorrow, nextBackup: tomorrow });
  assert.equal(missed.actions.length, 2);
  for (const action of missed.actions) {
    assert.equal(action.run, false);
    assert.match(action.reason, /missed/i);
  }
});

test('a free offline slot permits an independent backup without triggering stop or update', () => {
  const s = { ...backup, backupOnStop: false, updateOnRestart: true };
  const plan = schedulePlan(s, offline, slot, { steamBusy: true });
  assert.deepEqual(plan, {
    patch: { nextBackup: tomorrow },
    actions: [{ action: 'backup', run: true, update: false, reason: '' }],
  });
  assert.deepEqual(schedulePlan({ ...s, ...plan.patch }, offline, slot), none);
  for (const state of [online, {}, { running: null }]) {
    assert.equal(schedulePlan(s, state, slot).actions[0].run, false);
  }
});

test('coincident backup and restart run once regardless of server state', () => {
  const s = { ...server, ...backup, updateOnRestart: true };
  const options = { steamReady: true };
  const whileRunning = schedulePlan(s, online, slot, options);
  assert.deepEqual(whileRunning.actions[0], { ...restart, update: true });
  assert.equal(whileRunning.actions[1].run, false);
  assert.match(whileRunning.actions[1].reason, /includes a backup/);
  const stopped = schedulePlan(s, offline, slot, options);
  assert.deepEqual(stopped.actions.filter(item => item.run).map(item => item.action), ['backup']);
  assert.match(stopped.actions[0].reason, /offline/);
  for (const state of [online, offline]) {
    for (const [extra, context] of [[{ task: 'update' }, {}], [{ stopping: true }, {}],
      [{ busy: true }, {}], [{ blocked: true }, {}], [{}, { paused: true }]]) {
      const plan = schedulePlan(s, { ...state, ...extra }, slot, { ...options, ...context });
      assert.equal(plan.actions.some(item => item.run || item.update), false);
      assert.deepEqual(plan.patch, { next: tomorrow, nextBackup: tomorrow });
    }
  }
});

test('only explicitly configured scheduled restarts may request the installer', () => {
  for (const setting of [false, undefined, 1, 'true']) {
    const s = { ...server, updateOnRestart: setting };
    assert.deepEqual(schedulePlan(s, online, slot, { steamBusy: true }).actions[0], restart);
  }
  const s = { ...server, updateOnRestart: true };
  const available = { steamReady: true };
  assert.deepEqual(schedulePlan(s, online, slot, available).actions[0], { ...restart, update: true });
  for (const [changes, extra, context] of [
    [{}, {}, {}], [{}, {}, { steamReady: true, steamBusy: true }],
    [{ game: 'practice' }, {}, available], [{ backupOnStop: false }, {}, available],
    [{}, { reason: 'missing credential' }, available],
  ]) {
    const action = schedulePlan({ ...s, ...changes }, { ...online, ...extra }, slot, context).actions[0];
    assert.equal(action.run, false);
    assert.equal(action.update, false);
    assert.ok(action.reason);
  }
});

test('empty-only restarts require a fresh numeric zero, unknown is never zero', () => {
  const s = { ...server, deferIfPlayers: true };
  for (const players of [1, 20, -1, null, undefined, NaN, Infinity, '0', false]) {
    const plan = schedulePlan(s, { ...online, players }, slot);
    assert.equal(plan.actions[0].run, false);
    assert.match(plan.actions[0].reason, /deferred/i);
    assert.equal(plan.patch.next, tomorrow);
  }
  for (const playersAt of [start - 30001, start + 1, 'invalid']) {
    const decision = schedulePlan(s, { ...online, players: 0, playersAt }, slot).actions[0];
    assert.equal(decision.run, false);
    assert.match(decision.reason, /stale/);
  }
  for (const playersAt of [start, slot.toISOString(), undefined]) {
    assert.deepEqual(schedulePlan(s, { ...online, players: 0, playersAt }, slot).actions[0], restart);
  }
  assert.deepEqual(schedulePlan(server, { ...online, players: null }, slot).actions[0], restart);
});

test('malformed cursor and damaged schedule stay isolated from independent work', () => {
  const malformed = schedulePlan({ ...server, next: 'invalid' }, online, slot);
  assert.equal(malformed.actions[0].run, false);
  assert.equal(malformed.patch.next, tomorrow);
  const bad = { ...server, ...backup, schedule: 'invalid' };
  const plan = schedulePlan(bad, offline, slot);
  assert.equal(plan.actions[0].run, false);
  assert.equal(plan.patch.next, null);
  assert.equal(plan.actions[1].run, true);
  assert.deepEqual(schedulePlan({ ...bad, ...plan.patch }, offline, slot), none);
});
