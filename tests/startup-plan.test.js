'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runStartup } = require('../engine/startup-plan');

const row = (id, fields) => ({
  id, revision: 1, game: 'practice', autoStart: true, installed: true,
  running: false, stopping: false, blocked: false, task: null, reason: '', pid: null,
  ...fields,
});

test('Rising World requires approval on both sign-in snapshots, even on older stores',async()=>{
  const start=[], reasons=[];
  const make=(id,allow)=>row(id,{game:'risingworld',revision:undefined,allowRisingWorldNetwork:allow});
  let first=true;
  const results=await runStartup({
    fleet:()=>{const initial=first;first=false;
      return {servers:[make('legacy'),make('invalid','true'),make('denied',false),
        make('revoked',initial),make('late',!initial),make('approved',true)]};
    },
    start:s=>start.push(s.id),onSkip:(_,why)=>reasons.push(why),
  });
  assert.deepEqual(start,['approved']);
  assert.deepEqual(results.map(x=>x.status),['skipped','skipped','skipped','skipped','skipped','started']);
  assert.equal(reasons.filter(s=>s.includes('network permission')).length,3);
  assert.equal(reasons.filter(s=>s.includes('changed')).length,2);
});

test('only explicit active selections run, once per ID, serially in initial fleet order', async () => {
  const servers = [
    row('manual', { autoStart: false }), row('archived', { archived: true }),
    row('text', { autoStart: 'true' }), row('number', { autoStart: 1 }),
    row('missing', { autoStart: undefined }), row(''), null,
    row('b'), row('b'), row('a', { game: 'valheim' }),
  ];
  const before = structuredClone(servers);
  const calls = [];
  let reads = 0;
  const results = await runStartup({
    fleet: () => ({ servers: servers.map(s => s && { ...s, tick: reads }).concat(reads++ ? [row('late')] : []) }),
    start: async s => {
      calls.push('start ' + s.id + ' ' + s.tick);
      await Promise.resolve();
      calls.push('finish ' + s.id);
    },
  });
  assert.deepEqual(results, [
    { id: 'b', status: 'started', reason: '' }, { id: 'a', status: 'started', reason: '' },
  ]);
  assert.equal(reads, 3);
  assert.deepEqual(calls, ['start b 1', 'finish b', 'start a 2', 'finish a']);
  assert.deepEqual(servers, before);
});

test('blocked instances get safe reasons and a broken skip logger cannot interrupt the next server', async () => {
  const servers = [
    row('locked', { blocked: true, installed: false }), row('busy', { task: 'restoring private file' }),
    row('stopping', { stopping: true, running: true }), row('pid', { pid: 42 }),
    row('waiting', { installed: false }), row('unavailable', { reason: 'private details' }),
    row('unknown', { running: undefined }), row('up', { running: true }), row('ready'),
  ];
  const skipped = [];
  const started = [];
  const results = await runStartup({
    fleet: () => ({ servers }),
    start: s => started.push(s.id),
    onSkip: async (s, reason) => {
      skipped.push([s.id, reason]);
      if (s.id === 'busy') throw new Error('private logging error');
    },
  });
  assert.deepEqual(started, ['ready']);
  assert.deepEqual(skipped, results.slice(0, 7).map(r => [r.id, r.reason]));
  assert.match(skipped[0][1], /lock/);
  assert.equal(results.slice(0, 8).every(r => r.status === 'skipped' && r.reason), true);
  assert.doesNotMatch(JSON.stringify(results), /private/);
});

test('a previous start cannot authorize stale settings, newly opted-in instances, dead servers or conflicts', async () => {
  const servers = ['first', 'changed', 'removed', 'disabled', 'archived', 'locked', 'running',
    'busy', 'missing', 'exited', 'renamed', 'last'].map(id => row(id));
  servers.push(row('manual', { autoStart: false }));
  const update = (id, patch) => Object.assign(servers.find(s => s.id === id), patch);
  const calls = [];
  const results = await runStartup({
    fleet: () => ({ servers }),
    start: async s => {
      calls.push(s.id);
      if (s.id !== 'first') return;
      update('changed', { revision: 2 });
      servers.splice(servers.findIndex(s => s.id === 'removed'), 1);
      update('manual', { autoStart: true });
      update('disabled', { autoStart: false });
      update('archived', { archived: true });
      update('locked', { blocked: true });
      update('running', { running: true });
      update('busy', { task: 'backup' });
      update('missing', { installed: false });
      update('exited', { lastExit: { at: 'today', expected: false } });
      update('renamed', { name: 'other' });
    },
  });
  assert.deepEqual(calls, ['first', 'last']);
  assert.equal(results.length, 12);
  assert.ok(results.slice(1, -1).every(r => r.status === 'skipped'));
});

test('abort during recheck prevents dispatch even if the manager then resumes', async () => {
  let reads = 0;
  let exiting = false;
  const calls = [];
  const results = await runStartup({
    fleet: async () => {
      if (++reads === 3) exiting = true;
      return { servers: [row('one'), row('two'), row('three')] };
    },
    paused: () => {
      const result = exiting;
      exiting = false;
      return result;
    },
    start: s => calls.push(s.id),
  });
  assert.deepEqual(calls, ['one']);
  assert.equal(reads, 3);
  assert.ok(results.slice(1).every(r => r.status === 'skipped' && /cancelled/.test(r.reason)));
});

test('start failure and refresh errors retain per-instance results without retry or diagnostic leakage', async () => {
  const servers = [row('a'), row('a'), row('b'), row('c')];
  const calls = [];
  let reads = 0;
  const results = await runStartup({
    fleet: () => {
      if (++reads === 3) throw new Error('private read failure');
      return { servers };
    },
    start: async s => {
      calls.push(s.id);
      if (s.id === 'a') throw new Error('private launch failure');
    },
  });
  assert.deepEqual(calls, ['a', 'c']);
  assert.deepEqual(results.map(r => [r.id, r.status]), [['a', 'failed'], ['b', 'failed'], ['c', 'started']]);
  assert.doesNotMatch(JSON.stringify(results), /private/);
});

test('ambiguous IDs, stopped tasks and invalid startup lists fail closed', async () => {
  const servers = [row('changed'), row('changed', { revision: 2 }), row('up', { running: true }), row('held', { task: 'restore' })];
  let reads = 0;
  const calls = [];
  const results = await runStartup({
    fleet: () => ({ servers: reads++ ? servers.map(s => ({ ...s, task: null, running: false })) : servers }),
    start: s => calls.push(s.id),
  });
  assert.deepEqual(calls, []);
  assert.equal(results.length, 3);
  assert.ok(results.every(r => r.status === 'skipped'));
  await assert.rejects(runStartup({ fleet: () => null }), /startup list/);
  await assert.rejects(runStartup({ fleet: async () => { throw new Error('sensitive detail'); } }),
    { message: 'Unable to read the startup list.' });
});
