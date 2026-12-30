'use strict';

// Sandstorm -log may detach from ConPTY. Send Ctrl+C only to its private,
// currently owned console. No fallback to the desktop or a forced stop.
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const image = 'InsurgencyServer-Win64-Shipping.exe';

const script = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
public static class SandstormConsole {
    [DllImport("kernel32.dll")] static extern bool FreeConsole();
    [DllImport("kernel32.dll")] static extern bool AttachConsole(uint id);
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll")] static extern uint GetConsoleProcessList([Out] uint[] ids, uint count);
    [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
    [DllImport("kernel32.dll")] static extern bool GenerateConsoleCtrlEvent(uint kind, uint group);

    static bool Owned(Process child, Process owner, IntPtr window, string file, string raw) {
        var ids = new uint[4];
        return window!=IntPtr.Zero && !child.HasExited && !owner.HasExited &&
            (File.GetAttributes(file)&FileAttributes.ReparsePoint)==0 && File.ReadAllText(file)==raw &&
            GetConsoleWindow()==window && GetConsoleProcessList(ids,4)==2 &&
            Array.IndexOf(ids,(uint)child.Id)>=0 && Array.IndexOf(ids,(uint)Process.GetCurrentProcess().Id)>=0;
    }

    public static bool Request(Process child, Process owner, string file, string raw) {
        IntPtr ambient=GetConsoleWindow();
        FreeConsole();
        if(!AttachConsole((uint)child.Id))return false;
        try {
            IntPtr window=GetConsoleWindow();
            if(window==ambient || !Owned(child,owner,window,file,raw))return false;
            // Ignore Ctrl+C only in this helper. A console-wide event is
            // allowed only while the helper and child are the sole members.
            if(!SetConsoleCtrlHandler(IntPtr.Zero,true))return false;
            return Owned(child,owner,window,file,raw) && GenerateConsoleCtrlEvent(0,0);
        } finally { FreeConsole(); }
    }
}
'@
$r=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:GSC_SANDSTORM)) | ConvertFrom-Json
$p=Get-Process -Id ([int]$r.pid)
$owner=Get-Process -Id ([int]$r.owner)
$null=$p.Handle
$null=$owner.Handle
$started=([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds()
if($p.ProcessName -ine 'InsurgencyServer-Win64-Shipping' -or $p.Path -ine $r.exe -or
   $p.SessionId -ne $owner.SessionId -or $p.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId -or
   $p.StartTime -lt $owner.StartTime -or $started -lt ($r.created-1000) -or $started -gt ($r.created+30000)){exit 1}
if(![SandstormConsole]::Request($p,$owner,$r.file,$r.raw)){exit 1}
Write-Output 'delivered'
`;

function matches(exe, root, id) {
  return typeof id === 'string' && uuid.test(id) && typeof root === 'string' &&
    /^[a-z]:\\/i.test(root) && !/[\x00-\x1f<>:"|?*]/.test(root.slice(2)) && path.resolve(root) === root &&
    path.basename(root) === id && path.basename(path.dirname(root)) === 'instances' &&
    exe === path.join(root, 'game', 'Insurgency', 'Binaries', 'Win64', image);
}

function check(ok) {
  if (!ok) throw Error();
}

function regular(file) {
  const stat = fs.lstatSync(file);
  check(stat.isFile() && stat.nlink === 1 && stat.size > 0 && !path.relative(fs.realpathSync.native(file), file));
  return stat;
}

async function requestSandstormStop(pid, exe, root, id) {
  try {
    check(process.platform === 'win32' && matches(exe, root, id) &&
      Number.isSafeInteger(pid) && pid > 4 && pid !== process.pid && pid < 0x7fffffff);
    for (let dir = path.dirname(exe); dir !== path.dirname(dir); dir = path.dirname(dir)) {
      check(fs.lstatSync(dir).isDirectory() && !path.relative(fs.realpathSync.native(dir), dir));
    }
    regular(exe);
    const file = path.join(root, '.lwc-process.lock');
    check(regular(file).size <= 2048);
    const raw = fs.readFileSync(file, 'utf8');
    const owner = JSON.parse(raw.split('\n')[0]);
    const created = Date.parse(owner.created);
    check(typeof owner.nonce === 'string' && uuid.test(owner.nonce) && Number.isFinite(created) &&
      raw === JSON.stringify({ id, owner: process.pid, created: new Date(created).toISOString(), nonce: owner.nonce }) +
        '\n' + JSON.stringify({ pid }) + '\n' &&
      created >= Date.now() - process.uptime()*1000 - 2000 && created <= Date.now() + 1000);
    const system = process.env.SystemRoot;
    check(/^[a-z]:\\(?:Windows|WinNT)$/i.test(system));
    const ps = path.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    check(fs.lstatSync(ps).isFile() && !path.relative(fs.realpathSync.native(ps), ps));
    const request = { pid, owner: process.pid, created, exe, file, raw };
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')];
    const options = {
      windowsHide: true, shell: false, cwd: path.dirname(ps), timeout: 30000, maxBuffer: 4096,
      env: { SystemRoot: system, windir: system, PSModulePath: path.join(path.dirname(ps), 'Modules'),
        TEMP: process.env.TEMP, TMP: process.env.TMP, PSModuleAnalysisCachePath: 'NUL',
        GSC_SANDSTORM: Buffer.from(JSON.stringify(request)).toString('base64') },
    };
    await new Promise((resolve, reject) => cp.execFile(ps, args, options, (err, out) => {
      if (err || out.trim() !== 'delivered') reject(Error());
      else resolve();
    }));
  } catch {
    throw Error('Unable to confirm the private Sandstorm console stop. No forced termination.');
  }
}
module.exports = { matches, requestSandstormStop };
