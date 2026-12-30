'use strict';

// This module is a private supervisor boundary, never a generic command runner.
// The game adapter verifies the specific installation and controller settings.
// No caller data is substituted into the fixed PowerShell or C# source.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');

const command = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  $here = [Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
  $expected = [IO.Path]::Combine([Environment]::SystemDirectory, 'WindowsPowerShell\v1.0\powershell.exe')
  if ($here -ine $expected -or ![Environment]::Is64BitProcess) { exit 31 }
  $sig = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $here
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') { exit 32 }
  Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class LauncherJob {
  [StructLayout(LayoutKind.Sequential)]
  struct Accounting {
    public long User, Kernel, PeriodUser, PeriodKernel;
    public uint Faults, Total, Active, Terminated;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct FileInfoNative {
    public uint Attributes, CreatedLow, CreatedHigh, AccessLow, AccessHigh, WriteLow, WriteHigh;
    public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
  }

  [DllImport("kernel32.dll", ExactSpelling=true)]
  static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
  [DllImport("kernel32.dll")]
  static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")]
  static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")]
  static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting info, uint size, out uint used);
  [DllImport("kernel32.dll")]
  static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfoNative info);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")]
  static extern bool FreeConsole();

  static Accounting Counts(IntPtr job) {
    Accounting info;
    uint used;
    uint size = (uint)Marshal.SizeOf(typeof(Accounting));
    // 1 = JobObjectBasicAccountingInformation. Always query our own handle.
    if (!QueryInformationJobObject(job, 1, out info, size, out used) ||
        used != size || info.Active == 0) throw new InvalidOperationException();
    return info;
  }

  static string Take(string name) {
    string value = Environment.GetEnvironmentVariable(name);
    Environment.SetEnvironmentVariable(name, null);
    return value;
  }

  static bool Verified(FileStream stream, string digest) {
    FileInfoNative info;
    if ((File.GetAttributes(stream.Name) & FileAttributes.ReparsePoint) != 0 ||
        !GetFileInformationByHandle(stream.SafeFileHandle, out info) || info.Links != 1) return false;
    using (SHA256 sha = SHA256.Create())
      return Convert.ToBase64String(sha.ComputeHash(stream)) == digest;
  }

  public static int Run() {
    string folder = Take("NODEGSC_JOB_FOLDER");
    string game = Take("NODEGSC_JOB_GAME");
    string serverHash = Take("NODEGSC_JOB_SERVER_HASH");
    string gameHash = Take("NODEGSC_JOB_GAME_HASH");
    if (Path.GetFullPath(folder) != folder || Path.GetFileName(folder) != "game" ||
        (game != "Heat.exe" && game != "ROK.exe")) return 33;
    for (DirectoryInfo dir = new DirectoryInfo(folder); dir != null; dir = dir.Parent)
      if ((dir.Attributes & FileAttributes.ReparsePoint) != 0) return 34;
    string launcher = Path.Combine(folder, "Server.exe");
    string image = Path.Combine(folder, game);
    string other = Path.Combine(folder, game == "Heat.exe" ? "ROK.exe" : "Heat.exe");
    if (Directory.GetFileSystemEntries(folder, Path.GetFileName(other)).Length != 0) return 35;

    using (FileStream server = File.OpenRead(launcher))
    using (FileStream payload = File.OpenRead(image)) {
      if (!Verified(server, serverHash) || !Verified(payload, gameHash)) return 36;
      // A fresh, unnamed default job has no breakaway or kill-on-close flags.
      IntPtr job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
      if (job == IntPtr.Zero) return 37;
      try {
        if (!AssignProcessToJobObject(job, GetCurrentProcess()) || Counts(job).Active != 1) return 38;
        // Detach only this hidden watcher from any inherited console. The
        // controller gets its own visible console and unredirected input.
        FreeConsole();
        var start = new ProcessStartInfo(launcher) {
          WorkingDirectory = folder, UseShellExecute = false,
          CreateNoWindow = false, WindowStyle = ProcessWindowStyle.Normal
        };
        int result;
        using (Process controller = Process.Start(start)) {
          if (controller == null) return 39;
          controller.WaitForExit();
          result = controller.ExitCode;
        }
        // The controller can exit before its child. Do not use a PID list,
        // a sleep deadline or process names as evidence of job completion.
        for (;;) {
          Accounting info = Counts(job);
          if (info.Active == 1)
            return result == 0 && info.Total >= 2 && info.Terminated == 0 ? 0 : 40;
          Thread.Sleep(200);
        }
      } finally { CloseHandle(job); }
    }
  }
}
'@
  exit ([LauncherJob]::Run())
} catch { exit 41 }
`;

function check(ok) {
  if (!ok) throw Error('Unverified Windows launcher or installation.');
}

function directory(dir) {
  check(typeof dir === 'string' && /^[a-z]:\\/i.test(dir) && dir === path.resolve(dir));
  let part = path.parse(dir).root;
  for (const name of dir.slice(part.length).split(path.sep)) {
    check(name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name));
    part = path.join(part, name);
    check(fs.lstatSync(part).isDirectory());
  }
  check(!path.relative(dir, fs.realpathSync.native(dir)));
}

// Recheck both files in the watcher after PowerShell startup. Hashing only
// detects replacement between checks, it does not authenticate the vendor.
function approvedImage(file) {
  const st = fs.lstatSync(file, { bigint: true });
  check(st.isFile() && st.nlink === 1n && st.size >= 512n && st.size <= 256n * 1024n * 1024n &&
    !path.relative(file, fs.realpathSync.native(file)));
  const fd = fs.openSync(file, 'r');
  try {
    const current = fs.fstatSync(fd, { bigint: true });
    check(current.isFile() && current.nlink === 1n && current.ino === st.ino &&
      current.dev === st.dev && current.size === st.size);
    const h = Buffer.alloc(64);
    check(fs.readSync(fd, h, 0, 64, 0) === 64 && h.readUInt16LE(0) === 0x5a4d);
    const offset = h.readUInt32LE(60);
    check(offset >= 64 && offset <= Number(st.size) - 64 &&
      fs.readSync(fd, h, 0, 64, offset) === 64 && h.readUInt32LE(0) === 0x4550 &&
      !(h.readUInt16LE(22) & 0x2000));
    const machine = h.readUInt16LE(4);
    const magic = h.readUInt16LE(24);
    check((machine === 0x8664 && magic === 0x20b) || (machine === 0x14c && magic === 0x10b));
    const hash = createHash('sha256');
    const block = Buffer.alloc(256 * 1024);
    for (let pos = 0; pos < Number(st.size);) {
      const n = fs.readSync(fd, block, 0, Math.min(block.length, Number(st.size) - pos), pos);
      check(n > 0);
      hash.update(block.subarray(0, n));
      pos += n;
    }
    return hash.digest('base64');
  } finally { fs.closeSync(fd); }
}

function spawnLauncher(file, cwd, env) {
  let host, options;
  try {
    check(process.platform === 'win32' && process.arch === 'x64' && arguments.length === 3 &&
      env && typeof env === 'object' && !Array.isArray(env));
    directory(cwd);
    check(path.basename(cwd) === 'game' && file === path.join(cwd, 'Server.exe'));
    const choices = ['Heat.exe', 'ROK.exe'].filter(name =>
      fs.lstatSync(path.join(cwd, name), { throwIfNoEntry: false }));
    check(choices.length === 1);

    const root = process.env.SystemRoot;
    check(/^[a-z]:\\(?:Windows|WinNT)$/i.test(root) && !path.relative(root, process.env.windir));
    const system = path.join(root, 'System32');
    const ps = path.join(system, 'WindowsPowerShell', 'v1.0');
    directory(ps);
    host = path.join(ps, 'powershell.exe');
    // Windows system images commonly have a servicing hard link in WinSxS.
    check(fs.lstatSync(host).isFile() && !path.relative(host, fs.realpathSync.native(host)));
    const clean = Object.create(null);
    for (const [key, value] of Object.entries(env)) {
      if (/^(TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(?:\(X86\))?|PUBLIC|LANG|TZ)$/i.test(key) &&
          typeof value === 'string' && value === process.env[key]) clean[key] = value;
    }
    for (const key of ['TEMP', 'TMP']) if (process.env[key]) clean[key] = process.env[key];
    Object.assign(clean, {
      SystemRoot: root, WINDIR: root, PATH: [system, root, ps].join(';'),
      COMSPEC: path.join(system, 'cmd.exe'), PSModulePath: path.join(ps, 'Modules'),
      NODEGSC_JOB_FOLDER: cwd, NODEGSC_JOB_GAME: choices[0],
      NODEGSC_JOB_SERVER_HASH: approvedImage(file),
      NODEGSC_JOB_GAME_HASH: approvedImage(path.join(cwd, choices[0])),
    });
    options = { cwd: system, env: clean, windowsHide: true, shell: false, detached: false, stdio: 'pipe' };
  } catch { throw Error('Unverified Windows launcher or installation.'); }
  return spawn(host, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], options);
}

module.exports = { spawnLauncher };
