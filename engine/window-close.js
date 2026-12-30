'use strict';

// Only the supervisor may initiate this request, using its live child PID and
// the absolute file used at spawn. A successful request is not proof of exit.
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

// Core Keeper's shipped Windows launcher uses a PID-only close request for
// its hidden Unity window. Limit this to the two batch-mode Unity servers.
// Keep the live handle open until the helper exits.
// Verify the parent, lock bytes, and creation time again before dispatch.
const batchClose = [
  '  if ([IO.Path]::GetFileName($image) -notin @("CoreKeeperServer.exe", "BlackwakeServer.exe")) { exit 17 }',
  '  $lock = [IO.Path]::Combine([IO.Directory]::GetParent([IO.Path]::GetDirectoryName($image)).FullName, ".lwc-process.lock")',
  '  $created = ([DateTimeOffset]$target.StartTime).ToUnixTimeMilliseconds()',
  '  if ($created -lt [long]$env:NODEGSC_CREATED -or $created -gt [long]$env:NODEGSC_CREATED + 120000) { exit 18 }',
  '  $instance = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId=" + $target.Id) -Property ParentProcessId',
  '  if (!$instance -or $instance.ParentProcessId -ne [int]$env:NODEGSC_OWNER) { exit 19 }',
  '  $tool = [IO.Path]::Combine($env:SystemRoot, "System32", "taskkill.exe")',
  '  if ([IO.File]::ReadAllText($lock) -cne $env:NODEGSC_LOCK -or $target.HasExited) { exit 20 }',
  '  & $tool /PID $target.Id | Out-Null',
  '  if ($LASTEXITCODE -ne 0) { exit 21 }',
].join('\n');

function batchIdentity(file, pid) {
  const root = path.dirname(path.dirname(file));
  const lock = path.join(root, '.lwc-process.lock');
  const stat = fs.lstatSync(lock, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || stat.size > 2048n ||
      path.relative(lock, fs.realpathSync.native(lock))) throw Error();
  const fd = fs.openSync(lock, 'r');
  try {
    const current = fs.fstatSync(fd, { bigint: true });
    if (stat.dev !== current.dev || stat.ino !== current.ino || stat.size !== current.size ||
        current.nlink !== 1n || !current.isFile()) throw Error();
    const text = fs.readFileSync(fd, 'utf8');
    const [line, child] = text.split('\n');
    const { id, owner, created, nonce } = JSON.parse(line);
    const stamp = Date.parse(created);
    if (id !== path.basename(root) || owner !== process.pid || !Number.isFinite(stamp) ||
        new Date(stamp).toISOString() !== created || !/^[a-f0-9-]{36}$/.test(nonce) ||
        JSON.stringify({ id, owner, created, nonce }) !== line ||
        JSON.stringify({ pid }) !== child || text !== line + '\n' + child + '\n') throw Error();
    return { NODEGSC_OWNER: String(owner), NODEGSC_CREATED: String(stamp), NODEGSC_LOCK: text };
  } finally { fs.closeSync(fd); }
}

// Hold the process handle across identity checks. No caller data is a script,
// command-line switch, window title, wildcard, or process-name selector.
const command = batch => [
  "$ErrorActionPreference = 'Stop'",
  '$target = $null',
  'try {',
  '  $target = [System.Diagnostics.Process]::GetProcessById([int]$env:NODEGSC_WINDOW_PID)',
  '  $handle = $target.Handle',
  '  if ($target.HasExited -or $handle -eq [IntPtr]::Zero) { exit 11 }',
  '  if ($target.SessionId -ne [System.Diagnostics.Process]::GetCurrentProcess().SessionId) { exit 12 }',
  '  $image = [System.IO.Path]::GetFullPath($target.MainModule.FileName)',
  '  if (![string]::Equals($image, $env:NODEGSC_WINDOW_EXE, [System.StringComparison]::OrdinalIgnoreCase)) { exit 13 }',
  '  $target.Refresh()',
  '  if ($target.HasExited) { exit 14 }',
  batch ? batchClose : '  if ($target.MainWindowHandle -eq [IntPtr]::Zero -or $target.HasExited -or !$target.CloseMainWindow()) { exit 15 }',
  "  [Console]::Out.Write('requested')",
  '} catch { exit 16 } finally { if ($null -ne $target) { $target.Dispose() } }',
].join('\n');

function verified(file) {
  if (typeof file !== 'string' || !/^[a-z]:\\/i.test(file) || file !== path.resolve(file) ||
      path.basename(path.dirname(file)).toLowerCase() !== 'game' ||
      !/^(?:DayZServer_x64|arma3server_x64|Over_The_Top_WWI|TABG|BlackwakeServer|BlackOps3_UnrankedDedicatedServer|TheForestDedicatedServer|CoreKeeperServer|brink)\.exe$/i.test(path.basename(file))) return false;
  const x86 = path.basename(file).toLowerCase() === 'brink.exe';
  let here = path.parse(file).root;
  for (const part of path.dirname(file).slice(here.length).split(path.sep)) {
    if (/[.: ]$|:/.test(part)) return false;
    here = path.join(here, part);
    if (!fs.lstatSync(here).isDirectory()) return false;
  }
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || stat.size < 512n ||
      path.relative(file, fs.realpathSync.native(file))) return false;
  const fd = fs.openSync(file, 'r');
  try {
    const current = fs.fstatSync(fd, { bigint: true });
    if (current.ino !== stat.ino || current.dev !== stat.dev || current.size !== stat.size ||
        current.nlink !== 1n || !current.isFile()) return false;
    const header = Buffer.alloc(64);
    if (fs.readSync(fd, header, 0, 64, 0) !== 64 || header.readUInt16LE(0) !== 0x5a4d) return false;
    const offset = header.readUInt32LE(60);
    return offset >= 64 && fs.readSync(fd, header, 0, 26, offset) === 26 &&
      header.readUInt32LE(0) === 0x4550 && header.readUInt16LE(4) === (x86 ? 0x14c : 0x8664) &&
      !(header.readUInt16LE(22) & 0x2000) && header.readUInt16LE(24) === (x86 ? 0x10b : 0x20b);
  } finally { fs.closeSync(fd); }
}

async function requestWindowClose(pid, file) {
  const fail = () => Error('Verified window close unavailable. Check the game window. No forced termination.');
  try {
    const root = process.env.SystemRoot;
    if (process.platform !== 'win32' || process.arch !== 'x64' || !Number.isSafeInteger(pid) ||
        pid < 5 || pid > 2147483647 || pid === process.pid || !verified(file) ||
        !/^[a-z]:\\(?:Windows|WinNT)$/i.test(root)) throw fail();
    const system = path.join(root, 'System32');
    const shell = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (!fs.lstatSync(shell).isFile() || path.relative(shell, fs.realpathSync.native(shell))) throw fail();
    const batch = /^(?:CoreKeeperServer|BlackwakeServer)\.exe$/i.test(path.basename(file));
    const env = { SystemRoot: root, WINDIR: root, PSModuleAnalysisCachePath: 'NUL',
      NODEGSC_WINDOW_PID: String(pid), NODEGSC_WINDOW_EXE: file };
    if (batch) {
      const tool = path.join(system, 'taskkill.exe');
      if (!fs.lstatSync(tool).isFile() || path.relative(tool, fs.realpathSync.native(tool))) throw fail();
      // Windows PowerShell classifies even an absolute .exe as a document
      // without PATHEXT. Keep the extension and module locations fixed.
      Object.assign(env, batchIdentity(file, pid), { PATHEXT: '.EXE',
        PSModulePath: path.join(path.dirname(shell), 'Modules') });
    }
    await new Promise((resolve, reject) => {
      childProcess.execFile(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command(batch)], {
        cwd: system, windowsHide: true, shell: false, encoding: 'utf8', maxBuffer: 4096,
        timeout: batch ? 25000 : 8000, env,
      }, (error, stdout, stderr) => {
        if (error || stderr || stdout !== 'requested') reject(fail());
        else resolve();
      });
    });
  } catch { throw fail(); }
}

// Unity can write a report even if its launcher returns exit code zero.
// Compare directory entries and file metadata only. Never read a crash dump
// or copy its path, username, arguments or memory into the manager log.
function watchBlackwakeReports(file) {
  if (path.basename(file).toLowerCase() !== 'blackwakeserver.exe') return null;
  const root = path.dirname(file);
  function reports() {
    if (!fs.lstatSync(root).isDirectory() || path.relative(root, fs.realpathSync.native(root))) throw Error();
    const found = new Map();
    for (const name of fs.readdirSync(root)) {
      if (!/^\d{4}-\d{2}-\d{2}_\d{6}(?:_\d+)?$/.test(name)) continue;
      const dir = path.join(root, name);
      if (!fs.lstatSync(dir).isDirectory() || path.relative(dir, fs.realpathSync.native(dir))) throw Error();
      for (const leaf of ['error.log','crash.dmp']) {
        const st = fs.lstatSync(path.join(dir, leaf), {bigint:true, throwIfNoEntry:false});
        if (!st) continue;
        if (!st.isFile() || st.nlink !== 1n) throw Error();
        found.set(name + '/' + leaf, [st.dev,st.ino,st.ctimeNs,st.size].join(':'));
      }
    }
    return found;
  }
  let original;
  try { original = reports(); }
  catch { throw Error('Cannot verify the Blackwake crash report folders.'); }
  return () => {
    try {
      for (const [file, stamp] of reports()) {
        if (original.get(file) !== stamp) return 'Blackwake wrote a crash report. Check the private server folder before restarting.';
      }
      return '';
    } catch { return 'Blackwake crash report checks failed. Verify the server folder before restarting.'; }
  };
}

module.exports = { requestWindowClose, watchBlackwakeReports };
