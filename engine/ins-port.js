'use strict';

// Insurgency requests its game port over UDP but also binds TCP to every
// interface, even in LAN mode with an explicit loopback address. Reserve
// that TCP port without listening. No firewall or interface changes.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const script = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$port=[int]$env:GSC_INS_TCP
if($port -lt 1024 -or $port -gt 65533){exit 1}
$socket=$null
try {
    $socket=[Net.Sockets.Socket]::new([Net.Sockets.AddressFamily]::InterNetworkV6,
        [Net.Sockets.SocketType]::Stream,[Net.Sockets.ProtocolType]::Tcp)
    $socket.DualMode=$true
    $socket.ExclusiveAddressUse=$true
    $socket.Bind([Net.IPEndPoint]::new([Net.IPAddress]::IPv6Any,$port))
    if(!$socket.IsBound -or !$socket.DualMode -or !$socket.ExclusiveAddressUse -or
        $socket.LocalEndPoint.Port -ne $port){throw 'unavailable'}
    # Confirm that neither family can take the TCP port. These probes never listen.
    foreach($address in @([Net.IPAddress]::Any,[Net.IPAddress]::IPv6Any,[Net.IPAddress]::Loopback)){
        $probe=[Net.Sockets.Socket]::new($address.AddressFamily,
            [Net.Sockets.SocketType]::Stream,[Net.Sockets.ProtocolType]::Tcp)
        try {
            $probe.Bind([Net.IPEndPoint]::new($address,$port))
            throw 'unexpected bind'
        } catch [Net.Sockets.SocketException] {
            if($_.Exception.ErrorCode -notin @(10048,10013)){throw 'unverified'}
        } finally {$probe.Dispose()}
    }
    [Console]::Out.WriteLine('HELD')
    [Console]::Out.Flush()
    # Release on explicit completion or EOF if the manager disappears.
    [void][Console]::ReadLine()
} catch {exit 1}
finally {if($null -ne $socket){$socket.Dispose()}}
`;

async function reserveInsTcp(port) {
  if (process.platform !== 'win32' || !Number.isSafeInteger(port) || port < 1024 || port > 65533) {
    throw Error('Choose a valid Windows Insurgency port from 1024 through 65533.');
  }
  const failure = () => Error('TCP port ' + port + ' could not be reserved for Insurgency. Check the port and Windows PowerShell.');
  let child;
  try {
    const root = process.env.SystemRoot;
    if (!/^[A-Za-z]:\\/.test(root) || path.resolve(root) !== root || path.relative(root, fs.realpathSync.native(root))) throw Error();
    const exe = path.join(root, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    if (!fs.lstatSync(exe).isFile() || path.relative(exe, fs.realpathSync.native(exe))) throw Error();
    child = cp.spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], {
      cwd: path.dirname(exe), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'],
      env: { SystemRoot: root, windir: root, PSModulePath: path.join(path.dirname(exe), 'Modules'),
        TEMP: process.env.TEMP, TMP: process.env.TMP, GSC_INS_TCP: String(port) },
    });
  } catch { throw failure(); }

  let confirmed = false, closed = false, failed = false, releasing;
  let announceLoss, resolveClose, accept, reject;
  const lost = new Promise(resolve => { announceLoss = resolve; });
  const done = new Promise(resolve => { resolveClose = resolve; });
  const ready = new Promise((ok, fail) => { accept = ok; reject = fail; });
  function held() {
    return confirmed && !failed && !releasing && !closed && child.stdin.writable &&
      child.exitCode === null && child.signalCode === null;
  }
  function invalidate() {
    if (failed || releasing) return;
    failed = true;
    if (confirmed) announceLoss();
    else reject(failure());
  }
  function release() {
    if (releasing) return releasing;
    releasing = new Promise((resolve, rejectRelease) => {
      const timer = setTimeout(() => rejectRelease(failure()), 10000);
      done.then(() => { clearTimeout(timer); resolve(); });
    });
    if (!closed && child.stdin.writable) child.stdin.end('\n');
    return releasing;
  }
  child.once('error', invalidate);
  child.stdin.on('error', invalidate);
  child.stdout.on('error', invalidate);
  child.once('exit', invalidate);
  child.once('close', () => {
    closed = true;
    invalidate();
    resolveClose();
  });
  // Accept exactly one fixed response, even if split across pipe reads.
  let response = '';
  child.stdout.on('data', data => {
    if (failed || releasing) return;
    if (confirmed || data.length > 6) return invalidate();
    response += data.toString('utf8');
    if (!'HELD\r\n'.startsWith(response) && !'HELD\n'.startsWith(response)) return invalidate();
    if (response.endsWith('\n')) {
      confirmed = true;
      accept();
    }
  });
  const timer = setTimeout(invalidate, 30000);
  try {
    await ready;
    if (!held()) throw failure();
    return Object.freeze({ held, lost, release });
  } catch {
    await release();
    throw failure();
  } finally { clearTimeout(timer); }
}

module.exports = { reserveInsTcp };
