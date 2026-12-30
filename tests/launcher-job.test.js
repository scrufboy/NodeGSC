'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync, ChildProcess } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const { spawnLauncher } = require('../engine/launcher-job');
const windows = process.platform === 'win32' && process.arch === 'x64';

// Entire fixture source. Three bounded, silent Windows GUI-subsystem programs
// share one local image. They only leave test markers and start this same
// fixture. The Windows subsystem avoids opening any visible test consoles.
const compiler = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -OutputType WindowsApplication -OutputAssembly $env:JOB_TEST_IMAGE -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Threading;
using System.IO;

public class Fixture {
  static void Launch(string role) {
    string exe = File.Exists("Heat.exe") ? "Heat.exe" : "ROK.exe";
    var info = new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, exe), role);
    info.UseShellExecute = false;
    info.WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory;
    using (Process child = Process.Start(info)) { }
  }

  static bool AwaitRelease(string role) {
    File.WriteAllText(role + ".ready", "ready");
    for (int i = 0; i < 300; ++i) {
      if (File.Exists(role + ".release")) return true;
      Thread.Sleep(50);
    }
    return false;
  }

  [STAThread]
  public static int Main(string[] args) {
    try {
      if (Environment.GetEnvironmentVariable("NODEGSC_JOB_FOLDER") != null ||
          Environment.GetEnvironmentVariable("FIXTURE_UNTRUSTED") != null) return 17;
      if (args.Length == 0) {
        Launch("child");
        File.WriteAllText("controller.done", "done");
        return File.Exists("fail.fixture") ? 9 : 0;
      }
      if (args.Length != 1) return 18;
      if (args[0] == "child") {
        if (!AwaitRelease("child")) return 19;
        Launch("grandchild");
        File.WriteAllText("child.done", "done");
        return 0;
      }
      if (args[0] != "grandchild" || !AwaitRelease("grandchild")) return 20;
      File.WriteAllText("grandchild.done", "done");
      return 0;
    } catch { return 21; }
  }
}
'@
`;

function workspace(t) {
  const parent = fs.realpathSync.native(__dirname);
  const root = fs.mkdtempSync(path.join(parent, 'qa-job-'));
  const cwd = path.join(root, "test space ' & $()", 'game');
  fs.mkdirSync(cwd, { recursive: true });
  t.after(() => {
    assert.equal(path.dirname(root), parent);
    assert.match(path.basename(root), /^qa-job-[a-z0-9]{6}$/i);
    assert.equal(fs.realpathSync.native(root), root);
    fs.rmSync(root, { recursive: true, maxRetries: 4, retryDelay: 200 });
  });
  return { root, cwd, file: path.join(cwd, 'Server.exe') };
}

function compile(file) {
  const win = process.env.SystemRoot;
  assert.match(win, /^[a-z]:\\(?:Windows|WinNT)$/i);
  const system = path.join(win, 'System32');
  const ps = path.join(system, 'WindowsPowerShell', 'v1.0');
  const host = path.join(ps, 'powershell.exe');
  assert.equal(path.relative(host, fs.realpathSync.native(host)), '');
  const result = spawnSync(host, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', compiler], {
    shell: false, windowsHide: true, cwd: system, encoding: 'utf8',
    env: { SystemRoot: win, WINDIR: win, PATH: system, PSModulePath: path.join(ps, 'Modules'),
      TEMP: process.env.TEMP, TMP: process.env.TMP, JOB_TEST_IMAGE: file },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.statSync(file).size > 512);
}

test('refuses missing and noncanonical controller locations', () => {
  assert.throws(() => spawnLauncher('Server.exe', 'game', {}), /Unverified/);
  assert.throws(() => spawnLauncher('other.exe', __dirname, {}), /Unverified/);
});

test('rejects aliases, substituted binaries, missing and ambiguous game images before spawn', { skip: !windows }, t => {
  const { cwd, file, root } = workspace(t);
  const heat = path.join(cwd, 'Heat.exe');
  const rok = path.join(cwd, 'ROK.exe');
  compile(file);
  assert.throws(() => spawnLauncher(file, cwd, {}));
  fs.writeFileSync(heat, 'invalid');
  assert.throws(() => spawnLauncher(file, cwd, {}));
  fs.copyFileSync(file, heat);
  fs.copyFileSync(file, rok);
  assert.throws(() => spawnLauncher(file, cwd, {}));
  fs.unlinkSync(rok);
  assert.throws(() => spawnLauncher(heat, cwd, {}));
  assert.throws(() => spawnLauncher(file, cwd, {}, '-extra'));
  assert.throws(() => spawnLauncher(file, cwd + '\\.', {}));
  const alias = path.join(root, 'game');
  fs.symlinkSync(cwd, alias, 'junction');
  assert.throws(() => spawnLauncher(path.join(alias, 'Server.exe'), alias, {}));
  fs.unlinkSync(alias);
  for (const image of [heat, file]) {
    const linked = path.join(root, 'linked');
    fs.linkSync(image, linked);
    assert.throws(() => spawnLauncher(file, cwd, {}));
    fs.unlinkSync(linked);
  }
  fs.writeFileSync(file, Buffer.alloc(512));
  assert.throws(() => spawnLauncher(file, cwd, {}));
  assert.ok(!fs.existsSync(path.join(cwd, 'controller.done')));
});

for (const game of ['Heat.exe', 'ROK.exe']) {
  test(game + ' fixture holds watcher until a grandchild exits, including controller failure', { skip: !windows }, async t => {
    const { file, cwd } = workspace(t);
    const marker = name => path.join(cwd, name);
    const failure = game === 'ROK.exe';
    compile(file);
    fs.copyFileSync(file, marker(game));
    if (failure) fs.writeFileSync(marker('fail.fixture'), 'yes');
    const child = spawnLauncher(file, cwd, {
      FIXTURE_UNTRUSTED: 'ignored', PATH: cwd, NODEGSC_JOB_FOLDER: 'invalid',
      PSModulePath: cwd, SystemRoot: cwd,
    });
    const closed = once(child, 'close');
    const events = [];
    let output = '';
    for (const event of ['spawn', 'exit', 'close']) child.once(event, () => events.push(event));
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data.toString(); });
    assert.ok(child instanceof ChildProcess && child.stdin.writable && child.pid > 0);
    async function watch(name) {
      const until = Date.now() + 20000;
      while (!fs.existsSync(marker(name))) {
        assert.equal(child.exitCode, null, 'Watcher exited ' + child.exitCode + ' before ' + name + '. ' + output);
        assert.ok(Date.now() < until, 'Missing fixture marker ' + name);
        await delay(50);
      }
    }
    try {
      await watch('controller.done');
      await watch('child.ready');
      await delay(550);
      assert.deepEqual(events, ['spawn']);
      fs.writeFileSync(marker('child.release'), 'ok');
      await watch('child.done');
      await watch('grandchild.ready');
      await delay(550);
      assert.equal(child.exitCode, null);
      assert.deepEqual(events, ['spawn']);
    } finally {
      for (const role of ['child', 'grandchild']) fs.writeFileSync(marker(role + '.release'), 'ok');
      await closed;
    }
    assert.ok(fs.existsSync(marker('grandchild.done')));
    assert.deepEqual(events, ['spawn', 'exit', 'close']);
    assert.equal(child.exitCode, failure ? 40 : 0);
    assert.equal(child.signalCode, null);
    assert.equal(output, '');
  });
}
