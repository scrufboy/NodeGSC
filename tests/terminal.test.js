'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { enabled, spawnTerminal } = require('../engine/terminal');
const { createSupervisor } = require('../engine/supervisor');

function optIn(t, value) {
  const initial = process.env.LWC_VALHEIM_CONPTY;
  process.env.LWC_VALHEIM_CONPTY = value;
  t.after(() => {
    if (initial === undefined) delete process.env.LWC_VALHEIM_CONPTY;
    else process.env.LWC_VALHEIM_CONPTY = initial;
  });
}

test('native terminal is off until explicitly enabled', t => {
  optIn(t, '0');
  assert.equal(enabled(), false);
  assert.throws(() => spawnTerminal(process.execPath, [], { cwd: process.cwd(), env: {} }), /disabled/);
});

test('Windows console exit waits for the PID and rejects stale success after detachment', {
  skip: process.platform !== 'win32' && 'Requires Windows ConPTY',
}, t => {
  optIn(t, '1');
  if (!enabled()) return t.skip('Requires Windows build 18309+ and optional node-pty 1.1.0');
  const pty = require('node-pty');
  let terminal, alive;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(pty, 'spawn', () => {
    terminal = Object.assign(new EventEmitter(), {
      pid: 2147483602, onData() {}, onExit(cb) { this.once('exit', cb); },
    });
    return terminal;
  });
  t.mock.method(process, 'kill', (pid, signal) => {
    assert.equal(pid, terminal.pid);
    assert.equal(signal, 0);
    if (!alive) throw Object.assign(new Error('Gone'), { code: 'ESRCH' });
    return true;
  });
  for (const [code, lifetime, expected] of [[0, 0, 0], [0, 10, 0], [0, 120, null], [0, 2200, null], [7, 120, 7]]) {
    const child = spawnTerminal(process.execPath, [], { cwd: process.cwd(), env: {} });
    const closed = [];
    child.on('close', (code, signal) => closed.push([code, signal]));
    alive = lifetime !== 0;
    terminal.emit('exit', { exitCode: code });
    if (alive) {
      assert.deepEqual(closed, []);
      t.mock.timers.tick(lifetime);
      assert.deepEqual(closed, []);
      alive = false;
      t.mock.timers.tick(500);
    }
    assert.deepEqual(closed, [[expected, null]]);
  }
});

test('Windows private console delivers Ctrl+C to a synthetic child with no shell or forced exit', {
  timeout: 35000,
  skip: process.platform !== 'win32' && 'Requires Windows ConPTY',
}, async t => {
  optIn(t, '1');
  if (!enabled()) return t.skip('Requires Windows build 18309+ and optional node-pty 1.1.0');
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'lwc-conpty-'));
  const lock = path.join(root, '.lwc-process.lock');
  const manager = createSupervisor();
  t.after(async () => {
    if (manager.status('test').running) await manager.shutdown();
    const target = fs.realpathSync.native(root);
    if (target !== root || path.dirname(target) !== parent || !path.basename(target).startsWith('lwc-conpty-')) {
      throw new Error('Unexpected test directory.');
    }
    assert.equal(fs.existsSync(lock), false);
    fs.rmSync(target, { recursive: true });
  });

  // A control event triggers the save sentinel. This child also self-exits
  // after 12 seconds if the transport fails so a failed test leaves no server.
  const child = [
    "const fs = require('node:fs');",
    "process.once('SIGINT', () => { fs.writeFileSync('saved', String(process.pid)); process.exit(0); });",
    "setTimeout(() => process.exit(31), 12000);",
    "console.log('synthetic-only-value');",
    "console.log('READY_FOR_CONTROL_EVENT');",
  ].join(' ');
  const status = await manager.start('test', {
    file: process.execPath, args: ['-e', child], cwd: root, env: {},
    timeoutMs: 18000, stopSignal: 'CTRL_C_EVENT', redact: ['synthetic-only-value'],
  });
  assert.ok(status.running && status.pid > 0);
  assert.equal(fs.existsSync(lock), true);
  const started = Date.now();
  while (!manager.logs('test').some(line => line.includes('READY_FOR_CONTROL_EVENT'))) {
    if (Date.now() - started > 10000 || !manager.status('test').running) assert.fail('Synthetic child did not report readiness.');
    await wait(50);
  }
  assert.ok(!manager.logs('test').join('').includes('synthetic-only-value'));
  assert.throws(() => manager.send('test', 'no input'), /unavailable|disabled/i);
  const stopped = await manager.stop('test');
  assert.equal(stopped.running, false);
  assert.equal(stopped.lastExit.code, 0);
  assert.equal(stopped.lastExit.expected, true);
  assert.equal(fs.readFileSync(path.join(root, 'saved'), 'utf8'), String(status.pid));
  assert.equal(fs.existsSync(lock), false);
});

for (const [signal,command] of [['CONPTY_SHUTDOWN','Shutdown'],['CONPTY_QUIT','quit'],['CONPTY_EXIT','exit'],['CONPTY_STOP','stop'],['CONPTY_SLASH_STOP','/stop'],['CONPTY_SLASH_QUIT','/quit']])
test('fixed private '+command+' saves in the console child and rejects unrelated input', {
  timeout: 35000, skip: process.platform !== 'win32' && 'Requires Windows ConPTY',
}, async t => {
  optIn(t, '1');
  if (!enabled()) return t.skip('Windows console unavailable');
  const base=fs.realpathSync.native(os.tmpdir());
  const root=fs.mkdtempSync(path.join(base,'lwc-console-command-'));
  const manager=createSupervisor();
  t.after(async()=>{
    if(manager.status('u').running)await manager.shutdown();
    assert.equal(fs.realpathSync.native(root),root);
    assert.equal(path.dirname(root),base);
    assert.match(path.basename(root),/^lwc-console-command-[a-z0-9]{6}$/i);
    assert.equal(fs.existsSync(path.join(root,'.lwc-process.lock')),false);
    fs.rmSync(root,{recursive:true,force:true,maxRetries:2});
  });
  const child = [
    "const fs = require('node:fs');",
    "const rl = require('node:readline').createInterface({input:process.stdin,terminal:false});",
    "rl.once('line', line => {fs.writeFileSync('exit-command',line);process.exit(line==='"+command+"'?0:32);});",
    "setTimeout(()=>process.exit(31),12000);",
    "console.log('CAN_ACCEPT_COMMAND');",
  ].join(' ');
  const spec={file:process.execPath,args:['-e',child],cwd:root,env:{},stopSignal:signal,timeoutMs:16000};
  await assert.rejects(manager.start('u',{...spec,stopLine:'other'}),/Invalid launch/);
  await assert.rejects(manager.start('u',{...spec,stopLine:command==='quit'?'Shutdown':'quit'}),/Invalid launch/);
  await manager.start('u',{...spec,stopLine:command});
  const began=Date.now();
  while(!manager.logs('u').some(line=>line.includes('CAN_ACCEPT_COMMAND'))){
    if(Date.now()-began>9000||!manager.status('u').running)assert.fail('No readiness marker');
    await wait(60);
  }
  assert.throws(()=>manager.send('u','untrusted input'),/unavailable|disabled/i);
  const end=await manager.stop('u');
  assert.equal(end.running,false);
  assert.equal(end.lastExit.expected,true);
  assert.equal(end.lastExit.code,0);
  assert.equal(fs.readFileSync(path.join(root,'exit-command'),'utf8'),command);
});
