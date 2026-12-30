'use strict';

// Some Windows SRCDS builds detach from the initial pseudoconsole.
// Never address the foreground window. Fixed status and INS host_map reads only.
// Console text and player identities stay inside the short-lived helper.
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
using System.Text.RegularExpressions;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class SrcdsStatus {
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

    [DllImport("kernel32.dll")] static extern bool GetNumberOfConsoleInputEvents(SafeFileHandle input, out uint pending);

    const int NeedCurrentMap = -2;
    // Require a single complete response from the new rows.
    static int Parse(string text, string name, string address, string map, int slots) {
        int state=0, count=-1;
        foreach(var raw in text.Split('\n')) {
            var field=Regex.Match(raw.TrimEnd(' ','\0','\r').TrimStart(' '),
                @"^(hostname|udp/ip|map|players)\s*:\s*(.*)$",RegexOptions.IgnoreCase);
            if(!field.Success)continue;
            string value=field.Groups[2].Value;
            switch(field.Groups[1].Value.ToLowerInvariant()) {
                case "hostname":
                    if(state!=0 || value!=name)return -1;
                    state=1; break;
                case "udp/ip":
                    if(map=="market" && value!=address)return -1;
                    if(map=="c1m1_hotel" && slots==4) {
                        var detail=Regex.Match(value,@"^"+Regex.Escape(address)+@" \[ public ([0-9]{1,3}(?:\.[0-9]{1,3}){3}):([0-9]{1,5}) \]$");
                        if(detail.Success) {
                            System.Net.IPAddress ip;
                            if(!System.Net.IPAddress.TryParse(detail.Groups[1].Value,out ip) ||
                               Int32.Parse(detail.Groups[2].Value)>65535)return -1;
                            value=address;
                        }
                    }
                    if(state!=1 || !Regex.IsMatch(value,"^"+Regex.Escape(address)+@"(?:\s+\(public [^()]*\))?$"))return -1;
                    state=2; break;
                case "map":
                    if(state!=2 || !Regex.IsMatch(value,"^"+Regex.Escape(map)+@"(?:\s+at:\s*[-0-9., xyz]+)?$"))return -1;
                    state=3; break;
                case "players":
                    // INS omits the map while hibernating. Require a second
                    // fresh response from the same locked console.
                    if(state==2 && map=="market" && slots==16 && text.StartsWith("status\n") &&
                       value=="0 humans, 0 bots (16/0 max) (hibernating)") {
                        count=NeedCurrentMap; state=4; break;
                    }
                    // Only the observed four-player L4D2 lobby may carry this suffix.
                    const string idle=" (hibernating) (unreserved)";
                    if(map=="c1m1_hotel" && slots==4 && value=="0 humans, 0 bots (4 max)"+idle)
                        value=value.Substring(0,value.Length-idle.Length);
                    var m=Regex.Match(value,@"^([0-9]{1,2})\s+humans?,\s*([0-9]{1,2})\s+bots?\s*\(([0-9]{1,2})\s+max\)$");
                    if(state!=3 || !m.Success || Int32.Parse(m.Groups[3].Value)!=slots)return -1;
                    count=Int32.Parse(m.Groups[1].Value);
                    if(count+Int32.Parse(m.Groups[2].Value)>slots)return -1;
                    state=4; break;
            }
        }
        return state==4 ? count : -1;
    }

    static bool Owned(Process child, IntPtr window, string file, string expected) {
        uint[] members=new uint[4];
        return !child.HasExited && GetConsoleWindow()==window &&
            GetConsoleProcessList(members,4)==2 && Array.IndexOf(members,(uint)child.Id)>=0 &&
            Array.IndexOf(members,(uint)Process.GetCurrentProcess().Id)>=0 &&
            (File.GetAttributes(file)&FileAttributes.ReparsePoint)==0 && File.ReadAllText(file)==expected;
    }

    static string[] Rows(SafeFileHandle output,out int y,out int height) {
        var info=new short[11];
        if(!GetConsoleScreenBufferInfo(output,info) || info[0]<60 || info[0]>512 ||
            info[3]<0 || info[3]>=info[1])throw new IOException();
        y=info[3]; height=info[1];
        int width=info[0], n=Math.Min(y+1,Math.Min(80,16384/width));
        var bytes=new byte[n*width*2];
        uint read;
        if(!ReadConsoleOutputCharacterW(output,bytes,(uint)(n*width),(uint)(y+1-n)<<16,out read)
            || read!=n*width)throw new IOException();
        var rows=new string[n];
        for(int i=0;i<n;i++)rows[i]=System.Text.Encoding.Unicode.GetString(bytes,i*width*2,width*2).TrimEnd(' ','\0');
        return rows;
    }

    static string Fresh(string[] before,int oldY,string[] after,int y,int height) {
        if(y<oldY)return "";
        if(y<height-1) {
            if(y==oldY)return "";
            int start=Math.Max(0,after.Length-1-(y-oldY));
            return String.Join("\n",after,start,after.Length-start);
        }
        // At the scroll limit require a matching suffix of previous rows.
        // Exclude the dynamic header and current command prompt.
        for(int n=Math.Min(before.Length-2,after.Length-2);n>=2;n--) {
            bool same=true,anchor=false;
            for(int i=0;i<n;i++){
                string row=after[i+1];
                if(before[before.Length-1-n+i]!=row){same=false;break;}
                if(row.Length>0)anchor=true;
            }
            if(same && anchor)return String.Join("\n",after,n+1,after.Length-n-1);
        }
        return "";
    }

    static byte[] StatusKeys(bool currentMap) {
        // Win32 INPUT_RECORD has a 4-byte header and a 16-byte event union.
        // Emit key down and up for each character, including Enter.
        string text = currentMap ? "host_map\r" : "status\r";
        var scans = currentMap ? new byte[]{35,24,31,20,12,50,30,25,28} : new byte[]{31,20,30,20,22,31,28};
        byte[] keys = new byte[40 * text.Length];
        for (int i = 0; i < text.Length * 2; i++) {
            int offset = i * 20;
            keys[offset] = 1;
            keys[offset + 4] = (byte)(1 - i % 2);
            keys[offset + 8] = 1;
            keys[offset + 10] = (byte)Char.ToUpperInvariant(text[i / 2]);
            keys[offset + 12] = scans[i / 2];
            keys[offset + 14] = (byte)text[i / 2];
            if (text[i / 2]=='_') { keys[offset+10]=189; keys[offset+16]=16; } // Shift + minus
        }
        return keys;
    }

    static bool Market(string fresh) {
        return Regex.IsMatch(fresh,@"\Ahost_map\n""host_map"" = ""market\.bsp"" \( def\. """" \)\s+- Current map name\.\s*\z");
    }

    public static int Read(Process child, IntPtr window, string file, string expected,
                           string name, string address, string map, int slots) {
        if(window==IntPtr.Zero || child.HasExited || child.Id==Process.GetCurrentProcess().Id)return -1;
        FreeConsole();
        if(!AttachConsole((uint)child.Id))return -1;
        try {
            using(var input=CreateFile("CONIN$",0xC0000000,3,IntPtr.Zero,3,0,IntPtr.Zero))
            using(var output=CreateFile("CONOUT$",0x80000000,3,IntPtr.Zero,3,0,IntPtr.Zero)) {
                if(input.IsInvalid || output.IsInvalid || !Owned(child,window,file,expected))return -1;
                for(int pass=0;pass<2;pass++) {
                    int oldY,height;
                    var before=Rows(output,out oldY,out height);
                    uint pending,sent;
                    if(!Regex.IsMatch(before[before.Length-1],@"^\s*[\]>]?\s*$") ||
                        !GetNumberOfConsoleInputEvents(input,out pending) || pending!=0 ||
                        !Owned(child,window,file,expected))return -1;
                    var keys=StatusKeys(pass==1);
                    uint n=(uint)(keys.Length/20);
                    if(!WriteConsoleInputW(input,keys,n,out sent) || sent!=n)return -1;
                    int count=-1;
                    for(int i=0;i<12;i++){
                        System.Threading.Thread.Sleep(120);
                        if(!Owned(child,window,file,expected))return -1;
                        int y,h;
                        var after=Rows(output,out y,out h);
                        if(height!=h)return -1;
                        string fresh=Fresh(before,oldY,after,y,h);
                        count=pass==1 ? (Market(fresh)?0:-1) : Parse(fresh,name,address,map,slots);
                        if(count==NeedCurrentMap)break;
                        if(count>=0 && Owned(child,window,file,expected))return count;
                    }
                    if(count!=NeedCurrentMap)return -1;
                }
                return -1;
            }
        } finally { FreeConsole(); }
    }
}
'@
$request=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:GSC_SRCDS)) | ConvertFrom-Json
$child=Get-Process -Id ([int]$request.pid)
$owner=Get-Process -Id ([int]$request.owner)
$null=$child.Handle
$started=([DateTimeOffset]$child.StartTime).ToUnixTimeMilliseconds()
if ($request.image -cnotin @('srcds','ndsrv','srcds_win64') -or $child.ProcessName -ine $request.image -or $child.Path -ine $request.exe -or
    $child.SessionId -ne $owner.SessionId -or $child.StartTime -lt $owner.StartTime -or
    $started -lt ($request.created - 1000) -or $started -gt ($request.created + 30000)) {exit 1}
$count=[SrcdsStatus]::Read($child,$child.MainWindowHandle,$request.file,$request.raw,$request.name,$request.address,$request.map,$request.slots)
if ($count -lt 0) {exit 1}
Write-Output $count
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

const active = new Set();

async function readSrcdsPlayers(pid, exe, lockRoot, id, game) {
  if (active.has(pid)) return null;
  active.add(pid);
  try {
    const { name, port, map, slots } = game;
    const def = require('./source-games').consoleProfile(path.basename(exe), map);
    check(def && def.code !== 'ZPS' && Number.isInteger(slots) && slots > 0 && slots <= def.maxSlots &&
      Number.isInteger(port) && port >= 1024 && port <= 65534 &&
      typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,62}$/.test(name) && name.trim() === name);
    check(process.platform === 'win32' && Number.isSafeInteger(pid) && pid > 0 &&
      pid < 0x7fffffff && pid !== process.pid && typeof id === 'string' && uuid.test(id));
    check(path.basename(local(lockRoot)) === id && path.basename(path.dirname(lockRoot)) === 'instances');
    const folder = local(path.join(lockRoot, 'game'));
    const image = path.basename(def.executable.win32, '.exe');
    check(def.executable.win32 === image + '.exe' && exe === path.join(folder, def.executable.win32));
    regular(exe);
    const file = path.join(lockRoot, '.lwc-process.lock');
    check(regular(file).size <= 2048);
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split('\n');
    check(lines.length === 3 && lines[2] === '');
    const owner = JSON.parse(lines[0]);
    const child = JSON.parse(lines[1]);
    const created = Date.parse(owner.created);
    check(owner.id === id && owner.owner === process.pid && typeof owner.nonce === 'string' &&
      uuid.test(owner.nonce) && Object.keys(owner).length === 4 && JSON.stringify(owner) === lines[0] &&
      JSON.stringify({pid}) === lines[1] && child.pid === pid && Number.isFinite(created) &&
      new Date(created).toISOString() === owner.created && created <= Date.now() + 1000 &&
      created >= Date.now() - process.uptime() * 1000 - 2000);
    const root = local(process.env.SystemRoot);
    const ps = path.join(root, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    check(fs.lstatSync(ps).isFile() && !path.relative(ps, fs.realpathSync.native(ps)));
    const input = { pid, owner: process.pid, created, exe, image, file, raw, name, map, address: '127.0.0.1:' + port, slots };
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')];
    const options = {
      windowsHide: true, shell: false, timeout: 20000, maxBuffer: 8192, cwd: path.dirname(ps),
      env: { SystemRoot: root, windir: root, PSModulePath: path.join(path.dirname(ps), 'Modules'),
        TEMP: process.env.TEMP, TMP: process.env.TMP,
        GSC_SRCDS: Buffer.from(JSON.stringify(input)).toString('base64') },
    };
    const output = await new Promise((resolve, reject) => {
      cp.execFile(ps, args, options, (err, stdout) => err ? reject(err) : resolve(stdout));
    });
    const value = output.trim();
    check(/^(?:0|[1-9]\d?)$/.test(value) && Number(value) <= slots && regular(file).size <= 2048 &&
      fs.readFileSync(file, 'utf8') === raw);
    return Number(value);
  } catch {
    return null;
  } finally {
    active.delete(pid);
  }
}

module.exports = { readSrcdsPlayers };
