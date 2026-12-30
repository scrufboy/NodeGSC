'use strict';

// Foreground bridge experiment only. No profile argument, service registration,
// Electron runtime, credentials or native game access. Use Node 24 to run
//   node service/worker.cjs --console-test
// Wait for READY, then send STOP or PRESHUTDOWN on its own line. EOF also
// drains the worker. STOPPED means both backup formats passed verification.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

function check(ok) {
  if (!ok) throw Error('Worker check failed.');
}

function localDirectory(dir) {
  check(path.isAbsolute(dir) && !dir.startsWith('\\\\'));
  let current = path.parse(dir).root;
  for (const name of dir.slice(current.length).split(path.sep)) {
    current = path.join(current, name);
    const stat = fs.lstatSync(current);
    check(stat.isDirectory() && !stat.isSymbolicLink());
  }
  const canonical = fs.realpathSync.native(dir);
  check(!path.relative(dir, canonical));
  return canonical;
}

function sandbox() {
  const parent = localDirectory(os.tmpdir());
  const home = fs.mkdtempSync(path.join(parent, 'node-gsc-test-'));
  const original = fs.lstatSync(home, { bigint: true });
  function verify() {
    check(path.dirname(home) === parent && /^node-gsc-test-[a-z0-9]{6}$/i.test(path.basename(home)));
    check(localDirectory(home) === home);
    const current = fs.lstatSync(home, { bigint: true });
    check(current.dev === original.dev && current.ino === original.ino);
  }
  verify();
  return { home, remove() {
    verify();
    fs.rmSync(home, { recursive: true, maxRetries: 3 });
  } };
}

function stopRequest() {
  const { promise, resolve } = Promise.withResolvers();
  let line = '';
  const stop = () => resolve();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    for (const c of chunk) {
      if (c === '\n') {
        if (/^(STOP|PRESHUTDOWN)\r?$/.test(line)) return stop();
        line = '';
      } else if (line.length < 32) line += c;
    }
  });
  process.stdin.once('end', stop);
  process.stdin.once('close', stop);
  process.stdin.once('error', stop);
  process.stdout.on('error', stop);
  return promise;
}

function practiceStore(home) {
  const file = path.join(home, 'fleet.json');
  let created = false;
  return {
    home, live: false, timers: false, credentials: () => undefined,
    logger: { warn() {}, error() {} },
    read() {
      if (!created) return null;
      const stat = fs.lstatSync(file);
      check(stat.isFile() && stat.nlink === 1);
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    },
    write(state) {
      fs.writeFileSync(file + '.new', JSON.stringify(state), { flag: 'wx', mode: 0o600 });
      fs.renameSync(file + '.new', file);
      created = true;
    },
  };
}

async function exercise() {
  check(process.argv.length === 3 && process.argv[2] === '--console-test' && !process.versions.electron);
  const { createManager } = require('../engine/manager');
  const { runStartup } = require('../engine/startup-plan');
  const requested = stopRequest();
  const { home, remove } = sandbox();
  const store = practiceStore(home);
  let manager;
  let closed = false;
  try {
    // Seed the same store shape the manager will read after a cold start.
    manager = await createManager(store);
    const practice = { action: 'create', game: 'practice', slots: 8, backupOnStop: true };
    await manager.act({ ...practice, name: 'Manual', world: 'Manual', port: 27015, autoStart: false });
    const { id } = await manager.act({ ...practice, name: 'Selected', world: 'Selected', port: 27017, autoStart: true });
    await manager.close();
    manager = await createManager(store);
    const fleet = () => manager.fleet();
    const results = await runStartup({
      fleet,
      start: row => manager.act({ action: 'start', id: row.id, revision: row.revision }, 'Startup'),
      onSkip: (row, reason) => manager.startupSkipped(row, reason),
    });
    check(results.length === 1 && results[0].id === id && results[0].status === 'started');
    const instance = path.join(home, 'instances', id);
    const world = dir => path.join(dir, 'data', 'practice-world.json');
    const selected = () => fleet().servers.find(s => s.id === id);
    const healthy = () => {
      const { servers, live } = fleet();
      check(!live && servers.length === 2 && servers.every(s =>
        s.game === 'practice' && !s.blocked && s.running === (s.id === id)));
    };
    // A successful spawn alone does not prove that the world initialized.
    const deadline = Date.now() + 15000;
    while (!fs.existsSync(world(instance))) {
      healthy();
      check(Date.now() < deadline);
      await wait(25);
    }
    healthy();
    check(JSON.parse(fs.readFileSync(world(instance), 'utf8')).saves === 1);
    process.stdout.write('READY\n');
    const monitor = setInterval(() => {
      try { healthy(); } catch { process.stdin.destroy(); }
    }, 1000);
    try {
      await requested;
      healthy();
    } finally { clearInterval(monitor); }
    process.stdout.write('STOPPING\n');
    await manager.close();
    closed = true;

    const row = selected();
    check(!row.running && !row.blocked && row.lastExit?.expected && row.lastExit.code === 0);
    const { backups, zips } = await manager.detail(id);
    check(backups.length === 1 && backups[0].files === 1 && backups[0].createdAt === row.latest);
    check(zips.length === 1 && zips[0].size > 0 && zips[0].name === row.latestZip);
    const saved = fs.readFileSync(world(path.join(instance, 'backups', backups[0].name)));
    check(JSON.parse(saved).saves === 2 && saved.equals(fs.readFileSync(world(instance))));
  } finally {
    process.stdin.destroy();
    if (manager && !closed) await manager.close();
    remove();
  }
  process.stdout.write('STOPPED\n');
}

if (require.main === module) exercise().catch(() => {
  process.stdin.destroy();
  process.exitCode = 1;
  process.stdout.write('ERROR\n');
});
