'use strict';

// Only the supervisor may initiate this request, using its live child PID and
// the absolute file used at spawn. A successful request is not proof of exit.
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

// Hold the process handle across identity checks. No caller data is a script,
// command-line switch, window title, wildcard, or process-name selector.
const command = [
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
  '  if ($target.HasExited -or $target.MainWindowHandle -eq [IntPtr]::Zero) { exit 14 }',
  '  if ($target.HasExited -or !$target.CloseMainWindow()) { exit 15 }',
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
    await new Promise((resolve, reject) => {
      childProcess.execFile(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
        cwd: system, windowsHide: true, shell: false, encoding: 'utf8', maxBuffer: 4096, timeout: 8000,
        env: { SystemRoot: root, WINDIR: root, NODEGSC_WINDOW_PID: String(pid), NODEGSC_WINDOW_EXE: file },
      }, (error, stdout, stderr) => {
        if (error || stderr || stdout !== 'requested') reject(fail());
        else resolve();
      });
    });
  } catch { throw fail(); }
}

module.exports = { requestWindowClose };
