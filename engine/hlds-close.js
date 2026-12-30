'use strict';

// HLDS and selected SRCDS builds open a new Windows console. Never send input to the
// foreground window or infer ownership from a process name alone.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// Only the helper attaches to the console. The manager retains its normal
// handles and continues waiting for the supervised process and lock release.
const script = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class HldsConsole {
    [DllImport("kernel32.dll")] static extern bool FreeConsole();
    [DllImport("kernel32.dll")] static extern bool AttachConsole(uint processId);
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll")] static extern uint GetConsoleProcessList([Out] uint[] pids, uint count);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr attr, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll")]
    static extern bool WriteConsoleInputW(SafeFileHandle input, byte[] records, uint count, out uint sent);

    [DllImport("kernel32.dll")]
    static extern bool ReadConsoleOutputCharacterW(SafeFileHandle output, [Out] byte[] bytes, uint count, uint start, out uint read);
    [DllImport("kernel32.dll")]
    static extern bool GetConsoleScreenBufferInfo(SafeFileHandle output, [Out] short[] info);

    static int ParseHeader(string row, string map, int slots) {
        var match = System.Text.RegularExpressions.Regex.Match(row.TrimEnd(' ', '\0'),
            @"^\s*\d{1,5}(?:\.\d{1,2})?\s+fps\s+(\d{1,2})\s*/\s*(\d{1,2})\s+on\s+([a-zA-Z0-9_]{1,32})\s*$");
        if (!match.Success || !String.Equals(match.Groups[3].Value, map, StringComparison.OrdinalIgnoreCase) ||
            Int32.Parse(match.Groups[2].Value) != slots) return -1;
        int players = Int32.Parse(match.Groups[1].Value);
        return players <= slots ? players : -1;
    }

    // Read only the fixed top row. No commands, scrollback, chat or raw
    // screen text cross the process boundary. Unknown counts stay unknown.
    public static int Players(Process child, IntPtr window, string file, string expected, string map, int slots) {
        uint pid = (uint)child.Id;
        uint self = (uint)Process.GetCurrentProcess().Id;
        if (window == IntPtr.Zero || child.HasExited || pid == self) return -1;
        FreeConsole();
        if (!AttachConsole(pid)) return -1;
        try {
            using (var output = CreateFile("CONOUT$", 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
                uint[] members = new uint[4];
                var info = new short[11];
                if (output.IsInvalid || GetConsoleWindow() != window ||
                    (File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0 ||
                    File.ReadAllText(file) != expected || child.HasExited ||
                    GetConsoleProcessList(members, 4) != 2 ||
                    Array.IndexOf(members, pid) < 0 || Array.IndexOf(members, self) < 0 ||
                    !GetConsoleScreenBufferInfo(output, info) || info[0] < 32 || info[0] > 256) return -1;
                var bytes = new byte[info[0] * 2];
                uint read;
                if (!ReadConsoleOutputCharacterW(output, bytes, (uint)info[0], 0, out read) ||
                    read != info[0] || child.HasExited || GetConsoleWindow() != window) return -1;
                return ParseHeader(System.Text.Encoding.Unicode.GetString(bytes), map, slots);
            }
        } finally { FreeConsole(); }
    }

    static byte[] QuitKeys() {
        // Win32 INPUT_RECORD has a 4-byte header and a 16-byte event union.
        // Emit key down and up for each character, including Enter.
        const string text = "quit\r";
        byte[] scans = { 16, 22, 23, 20, 28 };
        byte[] keys = new byte[20 * 10];
        for (int i = 0; i < 10; i++) {
            int offset = i * 20;
            keys[offset] = 1;
            keys[offset + 4] = (byte)(1 - i % 2);
            keys[offset + 8] = 1;
            keys[offset + 10] = (byte)Char.ToUpperInvariant(text[i / 2]);
            keys[offset + 12] = scans[i / 2];
            keys[offset + 14] = (byte)text[i / 2];
        }
        return keys;
    }

    public static bool Request(Process child, IntPtr window, string file, string expected) {
        uint pid = (uint)child.Id;
        uint self = (uint)Process.GetCurrentProcess().Id;
        if (window == IntPtr.Zero || child.HasExited || pid == self) return false;
        FreeConsole();
        if (!AttachConsole(pid)) return false;
        try {
            using (var input = CreateFile("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
                if (input.IsInvalid || GetConsoleWindow() != window) return false;
                byte[] keys = QuitKeys();
                uint[] members = new uint[4];
                uint sent;
                if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0 ||
                    File.ReadAllText(file) != expected || child.HasExited ||
                    GetConsoleProcessList(members, 4) != 2 ||
                    Array.IndexOf(members, pid) < 0 || Array.IndexOf(members, self) < 0) return false;
                return WriteConsoleInputW(input, keys, 10, out sent) && sent == 10;
            }
        } finally { FreeConsole(); }
    }
}
'@
$request=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:GSC_HLDS)) | ConvertFrom-Json
$child=Get-Process -Id ([int]$request.pid)
$owner=Get-Process -Id ([int]$request.owner)
$null=$child.Handle
$started=([DateTimeOffset]$child.StartTime).ToUnixTimeMilliseconds()
if ($request.image -cnotin @('hlds','srcds','ndsrv','srcds_win64') -or $child.ProcessName -ine $request.image -or $child.Path -ine $request.exe -or
    $child.SessionId -ne $owner.SessionId -or $child.StartTime -lt $owner.StartTime -or
    $started -lt ($request.created - 1000) -or $started -gt ($request.created + 30000)) {exit 1}
if ($request.action -ceq 'read') {
    $count=[HldsConsole]::Players($child,$child.MainWindowHandle,$request.file,$request.raw,$request.map,$request.slots)
    if ($count -lt 0) {exit 1}
    Write-Output $count
} elseif ($request.action -ceq 'quit') {
    if (![HldsConsole]::Request($child,$child.MainWindowHandle,$request.file,$request.raw)) {exit 1}
    Write-Output 'delivered'
} else {exit 1}
`;

function check(ok) {
  if (!ok) throw Error();
}

function local(dir) {
  check(typeof dir === 'string' && /^[a-z]:\\/i.test(dir) && path.resolve(dir) === dir &&
    !/[\x00-\x1f<>:"|?*]/.test(dir.slice(2)) && fs.lstatSync(dir).isDirectory() &&
    !path.relative(dir, fs.realpathSync.native(dir)));
  return dir;
}

function regular(file) {
  const stat = fs.lstatSync(file);
  check(stat.isFile() && stat.nlink === 1 && stat.size > 0 && !path.relative(file, fs.realpathSync.native(file)));
  return stat;
}

async function consoleAction(pid, exe, lockRoot, id, operation) {
  try {
    check(process.platform === 'win32' && Number.isSafeInteger(pid) && pid > 0 &&
      pid < 0x7fffffff && pid !== process.pid && typeof id === 'string' && uuid.test(id));
    check(path.basename(local(lockRoot)) === id && path.basename(path.dirname(lockRoot)) === 'instances');
    const game = local(path.join(lockRoot, 'game'));
    let image = 'hlds';
    if (operation.srcds) {
      image = 'srcds';
      if (operation.map !== undefined) {
        const def = require('./source-games').consoleProfile(path.basename(exe), operation.map);
        check(def);
        image = path.basename(def.executable.win32, '.exe');
      }
    }
    check(exe === path.join(game, image + '.exe'));
    regular(exe);
    const file = path.join(lockRoot, '.lwc-process.lock');
    check(regular(file).size <= 2048);
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split('\n');
    check(lines.length === 3 && lines[2] === '');
    const owner = JSON.parse(lines[0]);
    const child = JSON.parse(lines[1]);
    const created = Date.parse(owner.created);
    check(owner.id === id && owner.owner === process.pid && uuid.test(owner.nonce) &&
      child.pid === pid && Number.isFinite(created) && created <= Date.now() + 1000 &&
      created >= Date.now() - process.uptime() * 1000 - 2000);
    const root = local(process.env.SystemRoot);
    const ps = path.join(root, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    check(fs.lstatSync(ps).isFile() && !path.relative(ps, fs.realpathSync.native(ps)));
    const input = { pid, owner: process.pid, created, exe, file, raw, image, ...operation };
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')];
    // SRCDS shutdown has a 60 s deadline. A pending player read may
    // consume 20 s. Leave time for one console attach under load and
    // the game to finish. Never send a second quit on uncertain delivery.
    const timeout = operation.srcds && operation.action === 'quit' ? 30000 : 20000;
    const options = {
      windowsHide: true, shell: false, timeout, maxBuffer: 8192, cwd: path.dirname(ps),
      env: { SystemRoot: root, windir: root, PSModulePath: path.join(path.dirname(ps), 'Modules'),
        TEMP: process.env.TEMP, TMP: process.env.TMP,
        GSC_HLDS: Buffer.from(JSON.stringify(input)).toString('base64') },
    };
    const output = await new Promise((resolve, reject) => {
      cp.execFile(ps, args, options, (err, stdout) => err ? reject(err) : resolve(stdout));
    });
    if (operation.action === 'read') {
      const value = output.trim();
      check(/^(?:0|[1-9]\d?)$/.test(value) && Number(value) <= operation.slots);
      return Number(value);
    }
    check(output.trim() === 'delivered');
  } catch {
    throw Error('Unable to verify the dedicated ' + (operation.srcds?'SRCDS':'HLDS') + ' console. No forced termination.');
  }
}

function requestHldsClose(pid, exe, lockRoot, id) {
  return consoleAction(pid, exe, lockRoot, id, { action: 'quit' });
}

async function readHldsPlayers(pid, exe, lockRoot, id, map, slots) {
  const game = require('./source-games').definitions.find(g => g.family === 'goldsrc' && g.map === map);
  if (!game || !Number.isInteger(slots) || slots < 1 || slots > game.maxSlots) return null;
  try { return await consoleAction(pid, exe, lockRoot, id, { action: 'read', map, slots }); }
  catch { return null; }
}

function requestSrcdsClose(pid, exe, lockRoot, id, map) {
  return consoleAction(pid, exe, lockRoot, id, { action:'quit', srcds:true, map });
}

module.exports = { requestHldsClose, readHldsPlayers, requestSrcdsClose };
