'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const { createSupervisor } = require('../engine/supervisor');

const childSource = String.raw`
  const readline = require('node:readline');
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const deadline = setTimeout(() => process.exit(8), 90000);
  process.on('SIGINT', () => process.exit(0));
  lines.on('line', line => {
    if (line === 'quit') process.exit(0);
    if (line === 'error') process.exit(7);
    if (line === 'flood') {
      for (let i = 0; i < 300; i++) console.log('line-' + i);
    }
    console.log('read:' + line);
  });
  console.log('inherited:' + (process.env.STRAPI_ADMIN_FAKE_KEY || 'none'));
  console.log('custom:' + process.env.FIXTURE);
  console.error('password: sample-hidden');
  process.stdout.write('spli');
  setTimeout(() => {
    console.log('t-pattern');
    console.log('oversized-secret' + 'x'.repeat(5000));
    console.log('ready');
  }, 15);
`;

test('private session codes stay out of stdout and stderr history even across chunks', async t => {
  const { supervisor, options, has } = fixture(t);
  const script = childSource.replace("console.log('ready');", `
    process.stdout.write('BACKEND : Direct Join ');
    console.error('LobbyKey=private-test-value');
    setTimeout(() => {
      console.log('Code: synthetic-session');
      console.log('invite_code=example-only');
      console.log('ordinary message');
    }, 20);`);
  await supervisor.start('alpha', { ...options, args:['-e',script] });
  await waitUntil(() => has('ordinary message'));
  await supervisor.stop('alpha');
  for (const value of ['private-test-value','synthetic-session','example-only']) assert.equal(has(value),false);
  assert.ok(supervisor.logs('alpha').filter(line=>line.includes('[redacted]')).length >= 5);
});

test('bare Cubic lobby keys are redacted across chunks and terminal colors before readiness checks',async t=>{
  const {supervisor,options,has}=fixture(t);
  const script=childSource.replace("console.log('ready');",String.raw`
    console.log('HLDS-server has loaded');
    console.error('ds-' + 'SYN000');
    process.stdout.write('server is listening [D');
    setTimeout(() => {
      console.log('S-\x1b[31mFAKE01\x1b[0m]');
      console.log('plain: DS-' + 'FAKE02');
      console.log('lobby created.');
    }, 25);`);
  await supervisor.start('alpha',{...options,args:['-e',script]});
  await waitUntil(()=>has('lobby created.'));
  assert.equal(supervisor.status('alpha').confirmed,false);
  await supervisor.stop('alpha');
  for(const marker of ['SYN000','FAKE01','FAKE02','server is listening'])assert.equal(has(marker),false);
  assert.equal(has('HLDS-server has loaded'),true);
  assert.ok(supervisor.logs('alpha').filter(line=>line.includes('[redacted]')).length>=5);
});

test('Project Zomboid waits for the Build 42 world marker from its own stdout',async t=>{
  const {supervisor,options,has}=fixture(t);
  const marker='LOG  : Network      f:18 st:123,456,789> *** SERVER STARTED ****';
  await supervisor.start('alpha',{...options,zomboid:true,args:['-e',
    childSource.replace("console.log('read:' + line);","if(line==='world')console.log("+JSON.stringify(marker)+");else console.log('read:' + line);")]});
  supervisor.send('alpha','server is listening');
  supervisor.send('alpha',marker);
  await waitUntil(()=>has('read:'+marker));
  assert.equal(supervisor.status('alpha').confirmed,false);
  supervisor.send('alpha','world');
  await waitUntil(()=>supervisor.status('alpha').confirmed);
  await supervisor.stop('alpha');
  assert.equal(supervisor.status('alpha').confirmed,false);
});

async function waitUntil(check) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (check()) return;
    await delay(20);
  }
  assert.fail('Timed out waiting for simulated process.');
}

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(__dirname, '.supervisor-'));
  const exits = [];
  const supervisor = createSupervisor({ onExit: (id, event) => { exits.push({ id, ...event }); } });
  const options = {
    file: process.execPath, cwd, args: ['-e', childSource], stopLine: 'quit',
    timeoutMs: 20000, env: { FIXTURE: 'present' }, redact: ['split-pattern'],
  };
  const lock = path.join(cwd, '.lwc-process.lock');
  t.after(async () => {
    if (supervisor.status('alpha').running) {
      supervisor.send('alpha', 'quit');
      await waitUntil(() => !supervisor.status('alpha').running);
    }
    if (fs.existsSync(lock)) fs.unlinkSync(lock);
    fs.rmdirSync(cwd);
  });
  const has = line => supervisor.logs('alpha').some(log => log.includes(line));
  return { cwd, supervisor, options, lock, exits, has };
}

test('a new Unity crash report vetoes a clean exit even on code zero and releases the lock', async t=>{
  const {supervisor,options,has,lock}=fixture(t);
  const watcher=require('../engine/window-close');
  t.mock.method(watcher,'watchBlackwakeReports',()=>()=> 'Blackwake wrote a crash report.');
  await supervisor.start('alpha',options);
  await waitUntil(()=>has('ready'));
  await assert.rejects(supervisor.stop('alpha'),e=>e.expose===true&&/crash report/.test(e.message));
  const after=supervisor.status('alpha');
  assert.equal(after.lastExit.code,0);
  assert.equal(after.lastExit.expected,false);
  assert.equal(after.lastExit.unverifiedBlackwakeExit,true);
  assert.equal(after.running,false);
  assert.equal(fs.existsSync(lock),false);
  assert.ok(has('Blackwake wrote a crash report.'));
});

test('TCP reservation blocks launch if unavailable, stays through stop and releases on failure', async t=>{
  const {supervisor,options,lock,cwd}=fixture(t);
  let releases=0;
  const reserveTcp=async()=>({held:()=>true,lost:new Promise(()=>{}),release:async()=>{releases++;}});
  await assert.rejects(supervisor.start('alpha',{...options,reserveTcp:async()=>{throw Error('busy');}}),/Cannot reserve/);
  assert.equal(fs.existsSync(lock),false);
  await assert.rejects(supervisor.start('alpha',{...options,file:path.join(cwd,'missing.exe'),reserveTcp}),/Unable to launch/);
  assert.equal(releases,1);
  assert.equal(fs.existsSync(lock),false);
  await supervisor.start('alpha',{...options,reserveTcp});
  assert.equal(releases,1);
  await supervisor.stop('alpha');
  assert.equal(releases,2);
  assert.equal(fs.existsSync(lock),false);
});

test('loss of a TCP reservation requests a normal stop of the owning process',async t=>{
  const {supervisor,options,has,lock}=fixture(t);
  const {promise,resolve}=Promise.withResolvers();
  let held=true,released=false;
  const reserveTcp=async()=>({held:()=>held,lost:promise,release:async()=>{released=true;}});
  await supervisor.start('alpha',{...options,reserveTcp});
  await waitUntil(()=>has('ready'));
  held=false;
  resolve();
  await waitUntil(()=>!supervisor.status('alpha').running);
  assert.ok(has('TCP reservation lost'));
  assert.ok(released);
  assert.equal(supervisor.status('alpha').lastExit.code,0);
  assert.equal(fs.existsSync(lock),false);
});

test('launch, console, redaction, isolation, exclusive lock and graceful stop', async t => {
  const { supervisor, options, cwd, exits, lock, has } = fixture(t);
  const prior = process.env.STRAPI_ADMIN_FAKE_KEY;
  process.env.STRAPI_ADMIN_FAKE_KEY = 'private-test';
  let starting;
  try {
    starting = supervisor.start('alpha', options);
  } finally {
    if (prior === undefined) delete process.env.STRAPI_ADMIN_FAKE_KEY;
    else process.env.STRAPI_ADMIN_FAKE_KEY = prior;
  }
  await assert.rejects(supervisor.start('alpha', options), /already running/);
  const started = await starting;
  assert.equal(started.running, true);
  assert.ok(started.pid > 0);
  assert.ok(Date.parse(started.startedAt));
  assert.ok(fs.readFileSync(lock, 'utf8').includes(String(started.pid)));
  const second = createSupervisor();
  assert.equal(second.status('alpha', cwd).blocked, true);
  await assert.rejects(second.start('other', options), /locked/);
  await waitUntil(() => has('ready') && has('[err]'));
  assert.equal(has('inherited:none'), true);
  assert.equal(has('custom:present'), true);
  assert.equal(has('sample-hidden'), false);
  assert.equal(has('split-pattern'), false);
  assert.equal(has('oversized-secret'), false);
  assert.equal(has('[redacted]'), true);
  assert.equal(has('[oversized line omitted]'), true);
  assert.throws(() => supervisor.send('alpha', 'hello\nquit'), /single console/);
  supervisor.send('alpha', 'hello | echo test');
  await waitUntil(() => has('read:hello | echo test'));
  supervisor.send('alpha', 'flood');
  await waitUntil(() => has('line-299'));
  assert.equal(supervisor.logs('alpha').length, 200);
  supervisor.logs('alpha').pop();
  assert.equal(supervisor.logs('alpha').length, 200);
  const stopping = supervisor.stop('alpha');
  assert.equal(supervisor.status('alpha').stopping, true);
  assert.throws(() => supervisor.send('alpha', 'hello'), /stopping/);
  await Promise.all([stopping, supervisor.stop('alpha')]);
  assert.equal(fs.existsSync(lock), false);
  assert.equal(supervisor.status('alpha').running, false);
  assert.deepEqual(exits, [{ id: 'alpha', code: 0, signal: null, expected: true }]);
  assert.throws(() => supervisor.send('alpha', 'hello'), /offline/);
});

test('timeouts and unsupported stop never terminate a running process', async t => {
  const { supervisor, options, has, lock } = fixture(t);
  await supervisor.start('alpha', { ...options, stopLine: 'ignore', timeoutMs: 100 });
  await waitUntil(() => has('ready'));
  await assert.rejects(supervisor.stop('alpha'), /timed out/);
  assert.equal(supervisor.status('alpha').running, true);
  assert.equal(fs.existsSync(lock), true);
  supervisor.send('alpha', 'quit');
  await waitUntil(() => !supervisor.status('alpha').running);
  await supervisor.start('alpha', { ...options, stopLine: null });
  await assert.rejects(supervisor.stop('alpha'), /No graceful/);
  await assert.rejects(supervisor.shutdown(), AggregateError);
  assert.equal(supervisor.status('alpha').running, true);
  supervisor.send('alpha', 'quit');
  await waitUntil(() => !supervisor.status('alpha').running);
  await assert.rejects(supervisor.start('alpha', options), /shutting down/);
});

test('an ignored stop cannot mask a later crash', async t => {
  const { supervisor, options, lock, exits, has } = fixture(t);
  await supervisor.start('alpha', { ...options, stopLine: 'ignore', timeoutMs: 100 });
  await waitUntil(() => has('ready'));
  await assert.rejects(supervisor.stop('alpha'), /timed out/);
  assert.equal(supervisor.status('alpha').stopping, false);
  assert.equal(fs.existsSync(lock), true);
  supervisor.send('alpha', 'error');
  await waitUntil(() => exits.length === 1);
  assert.deepEqual(exits[0], { id: 'alpha', code: 7, signal: null, expected: false });
  assert.equal(fs.existsSync(lock), false);
});

test('unexpected exit is reported and spawn failure safely unlocks', async t => {
  const { supervisor, cwd, options, lock, exits } = fixture(t);
  await assert.rejects(supervisor.start('alpha', { ...options, file: path.join(cwd, 'absent.exe') }), /Unable to launch/);
  assert.deepEqual(exits, []);
  assert.equal(fs.existsSync(lock), false);
  await supervisor.start('alpha', options);
  supervisor.send('alpha', 'error');
  await waitUntil(() => exits.length > 0);
  assert.deepEqual(exits, [{ id: 'alpha', code: 7, signal: null, expected: false }]);
  assert.equal(supervisor.status('alpha').lastExit.code, 7);
  assert.equal(fs.existsSync(lock), false);
  await supervisor.start('alpha', { ...options, stopLine: 'error' });
  await assert.rejects(supervisor.stop('alpha'), /exited abnormally/);
  assert.deepEqual(exits[1], { id: 'alpha', code: 7, signal: null, expected: true });
  assert.equal(fs.existsSync(lock), false);
});

test('preserves foreign or corrupt ownership records and honors an explicit lockRoot', async t => {
  const { supervisor, cwd, options, lock } = fixture(t);
  fs.writeFileSync(lock, 'unresolved owner');
  await assert.rejects(supervisor.start('alpha', options), /locked/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'unresolved owner');
  fs.unlinkSync(lock);
  await supervisor.start('alpha', { ...options, lockRoot: cwd, cwd: __dirname });
  assert.equal(fs.existsSync(lock), true);
  fs.writeFileSync(lock, 'different owner');
  await assert.rejects(supervisor.stop('alpha'), /release/);
  assert.equal(supervisor.status('alpha').blocked, true);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'different owner');
});

test('SIGINT only on POSIX, Windows counters read attached child only', async t => {
  const { supervisor, options, has } = fixture(t);
  const interrupt = { ...options, stopLine: null, stopSignal: 'SIGINT' };
  if (process.platform === 'win32') {
    await assert.rejects(supervisor.start('alpha', interrupt), /Invalid/);
    await supervisor.start('alpha', options);
    await waitUntil(() => has('ready'));
    const first = await supervisor.sampleUsage();
    assert.ok(first.alpha?.memoryMB > 0);
    assert.equal(first.alpha.cpuPercent, null);
    const next = await supervisor.sampleUsage();
    assert.ok(Number.isFinite(next.alpha.cpuPercent) && next.alpha.cpuPercent >= 0 && next.alpha.cpuPercent <= 100);
  } else {
    await supervisor.start('alpha', interrupt);
    await waitUntil(() => has('ready'));
  }
  await supervisor.shutdown();
  assert.equal(supervisor.status('alpha').running, false);
  assert.equal(supervisor.status('alpha').lastExit.code, 0);
  assert.deepEqual(Object.keys(await supervisor.sampleUsage()), []);
});
