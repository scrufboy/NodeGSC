'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createStartup } = require('../engine/windows-startup');

const executable = "D:\\Demo O'Brien & $(ignored)\\新\\Node-GSC.exe";
const fixture = { executable, platform: 'win32', systemRoot: 'C:\\Windows' };
const inactive = { supported: true, enabled: false, conflict: false, stale: false };
const decode = args => Buffer.from(args.at(-1), 'base64').toString('utf16le');
const input = options => JSON.parse(Buffer.from(options.env.NODE_GSC_REQUEST, 'base64').toString());

test('only local packaged Windows targets and explicit booleans can request changes', async () => {
  let calls = 0;
  const execute = async () => { calls++; };
  for (const override of [
    { platform: 'linux' }, ...[
      undefined, 'electron.exe', 'D:\\Dev\\electron.exe', '..\\Node-GSC.exe', '\\\\remote\\x\\Node-GSC.exe',
      'C:\\%TEMP%\\Node-GSC.exe', 'D:\\..\\Node-GSC.exe', 'D:\\x.\\Node-GSC.exe',
      'D:\\x\\Node-GSC.exe --startup', 'D:\\Node-GSC.exe\\', 'D:\\a\nb\\Node-GSC.exe',
    ].map(executable => ({ executable })),
  ]) {
    const app = createStartup({ ...fixture, ...override, execute });
    assert.deepEqual(await app.status(), { ...inactive, supported: false });
    assert.equal((await app.set(true)).supported, false);
  }
  const app = createStartup({ ...fixture, execute });
  for (const value of [0, 1, 'true', null, {}, undefined]) assert.ok((await app.set(value)).error);
  assert.ok((await createStartup({ ...fixture, execute, systemRoot: 'relative' }).set(true)).error);
  assert.equal(calls, 0);
});

test('one hidden bounded system command, separate encoded data and strictly serialized calls', async () => {
  const calls = [];
  let active = 0;
  let peak = 0;
  const app = createStartup({ ...fixture, execute: async (...args) => {
    calls.push(args);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return { stdout: input(args[2]).mode === 'enable' ? 'on\r\n' : 'absent\r\n' };
  } });
  assert.deepEqual(await Promise.all([app.status(), app.set(true), app.set(false)]),
    [inactive, { ...inactive, enabled: true }, inactive]);
  assert.equal(peak, 1);
  assert.deepEqual(calls.map(call => input(call[2]).mode), ['status', 'enable', 'disable']);
  for (const [exe, args, options] of calls) {
    assert.equal(exe, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.deepEqual(args.slice(0, -1), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    assert.ok(options.timeout > 0 && options.timeout <= 20000);
    assert.deepEqual(Object.keys(options.env).sort(), ['NODE_GSC_REQUEST', 'PSModulePath', 'SystemRoot', 'windir']);
    assert.equal(input(options).executable, executable);
    const script = decode(args);
    assert.ok(!script.includes('ignored'));
    assert.match(script, /WindowsIdentity\]::GetCurrent\(\)/);
    assert.doesNotMatch(script, /Start-Process|Invoke-Expression|Stop-Process|\.Stop\(|\.Run\(|-Verb|password/i);
  }
});

test('stale and disabled states, collisions, failed verification and redacted failures', async () => {
  const outputs = ['stale-on', 'stale-off', 'off', 'conflict', 'off', 'on', 'changed', 'private output', null, 'on'];
  const app = createStartup({ ...fixture, execute: async () => {
    const stdout = outputs.shift();
    if (!stdout) throw Error('private timeout log');
    return { stdout };
  } });
  assert.deepEqual(await app.status(), { ...inactive, enabled: true, stale: true });
  assert.deepEqual(await app.status(), { ...inactive, stale: true });
  assert.deepEqual(await app.status(), inactive);
  const conflict = await app.set(false);
  assert.ok(conflict.conflict && conflict.error);
  for (const value of [true, false, true, true, false]) {
    const result = await app.set(value);
    assert.ok(result.error);
    assert.doesNotMatch(JSON.stringify(result), /private|ignored/i);
  }
  assert.deepEqual(await app.set(true), { ...inactive, enabled: true });
});

// Execute only the policy functions, against PowerShell objects in memory.
// The real COM bridge is neither passed to the fixture nor invoked.
test('registration, rebind, ownership and deletion policy against fake scheduler objects',
  { skip: process.platform !== 'win32' }, async () => {
    let powerShell, policy, options;
    await createStartup({ executable, execute: async (exe, args, opts) => {
      powerShell = exe;
      const parts = decode(args).split('# Live bridge');
      if (parts.length === 2) policy = parts[0];
      options = opts;
      return { stdout: 'absent' };
    } }).status();
    assert.ok(policy);
    assert.doesNotMatch(policy, /-ComObject|Schedule\.Service|WindowsIdentity|\.Connect\(/i);
    const fake = String.raw`
function Collection {
  $c = [pscustomobject]@{ Count=0; Row=$null }
  $c | Add-Member ScriptMethod Create {
    param($type)
    $this.Count++
    $this.Row = @{ Type=$type }
    return $this.Row
  }
  $c | Add-Member ScriptMethod Item {
    param($index)
    if ($index -ne 1) { throw 'Invalid index' }
    return $this.Row
  }
  return $c
}
$service = [pscustomobject]@{}
$service | Add-Member ScriptMethod NewTask {
  return @{RegistrationInfo=@{}; Principal=@{}; Triggers=Collection; Actions=Collection; Settings=@{}}
}
$folder = [pscustomobject]@{ Task=$null; Writes=0; Changes=0; Deletes=0; Reads=0; Swap=0; Denied=$false }
$folder | Add-Member ScriptMethod GetTask {
  param($key)
  if ($key -cne 'Node GSC' -or $this.Denied) { throw [UnauthorizedAccessException]::new() }
  $this.Reads++
  if (!$this.Task) { throw [IO.FileNotFoundException]::new() }
  if ($this.Reads -eq $this.Swap) { return @{Xml='different'} }
  return $this.Task
}
$folder | Add-Member ScriptMethod RegisterTaskDefinition {
  param($key,$definition,$flags,$user,$credential,$logon)
  if ($key -cne 'Node GSC' -or $user -ne 'S-1-0-777' -or $null -ne $credential -or $logon -ne 3) { throw 'Bad identity' }
  if ($this.Task) {
    if ($flags -ne 4) { throw 'Expected an update' }
    $this.Changes++
  } elseif ($flags -ne 2) { throw 'Expected create-only' }
  $this.Writes++
  $this.Task=@{Path='\Node GSC'; Definition=$definition; Enabled=$definition.Settings.Enabled; Xml='original'}
}
$folder | Add-Member ScriptMethod DeleteTask {
  param($key,$flags)
  if ($key -cne 'Node GSC' -or $flags -ne 0) { throw 'Bad removal' }
  $this.Deletes++
  $this.Task=$null
}
$identity = @{ User=@{Value='S-1-0-777'}; Name='DOMAIN\Operator' }
$request = @{ executable='D:\Old\Node-GSC.exe' }
function Check($mode, $expected) {
  $request.mode=$mode
  $actual = Set-Startup $service $folder $identity $request
  if ("$actual" -cne $expected) { throw "Expected $expected got $actual" }
}
Check status absent
Check disable absent
Check enable on
Check enable on
if ($folder.Writes -ne 1 -or $folder.Deletes) { throw 'Non-idempotent operation' }
$d = $folder.Task.Definition
if ($d.Triggers.Row.Delay -ne 'PT10S' -or $d.Actions.Row.WorkingDirectory -ne 'D:\Old' -or
    $d.Actions.Row.Arguments -cne '--startup' -or $d.Principal.RunLevel -ne 0 -or
    $d.Settings.AllowHardTerminate -ne $false -or
    $d.Settings.RestartCount -ne 3 -or $d.Settings.RestartInterval -ne 'PT1M' -or
    $d.Settings.MultipleInstances -ne 2 -or $d.Settings.ExecutionTimeLimit -ne 'PT0S' -or
    $d.Settings.DisallowStartIfOnBatteries -or $d.Settings.StopIfGoingOnBatteries) { throw 'Settings' }
function Refuse($item, $property, $value) {
  $save = $item.$property
  $item.$property = $value
  Check status conflict
  Check enable conflict
  Check disable conflict
  $item.$property = $save
}
Refuse $d.RegistrationInfo Description 'unrelated'
Refuse $d.Principal UserId 'Other'
Refuse $d.Principal RunLevel 1
Refuse $d.Principal LogonType 1
Refuse $d.Triggers Count 2
Refuse $d.Triggers.Row Type 1
Refuse $d.Triggers.Row UserId 'Other'
Refuse $d.Triggers.Row Delay 'PT1M'
Refuse $d.Actions Count 2
Refuse $d.Actions.Row Type 5
Refuse $d.Actions.Row Arguments '--startup extra'
Refuse $d.Actions.Row Path 'D:\Old\unrelated.exe'
Refuse $d.Actions.Row Path 'D:\Old\..\Old\Node-GSC.exe'
Refuse $d.Actions.Row WorkingDirectory 'D:\Other'
Refuse $d.Settings MultipleInstances 1
Refuse $d.Settings AllowHardTerminate $true
$savedXml=$folder.Task.Xml
$d.Principal.UserId='Operator'
$folder.Task.Xml='<Task><Principals><Principal><UserId>S-1-0-778</UserId></Principal></Principals></Task>'
Check status conflict
$folder.Task.Xml='<Task><Principals><Principal><UserId>S-1-0-777</UserId></Principal></Principals></Task>'
Check status on
$folder.Task.Xml=$savedXml
$d.Principal.UserId=$identity.Name
Check status on
$request.executable='D:\Next release\Node-GSC.exe'
Check status stale-on
$folder.Task.Enabled=$false
Check status stale-off
$folder.Swap=$folder.Reads+2
Check enable changed
$folder.Swap=$folder.Reads+2
Check disable changed
if ($folder.Writes -ne 1 -or $folder.Deletes) { throw 'Overwrote a different task' }
Check enable on
if ($folder.Changes -ne 1) { throw 'Expected one explicit rebind' }
$folder.Task.Enabled=$false
Check status off
Check enable on
Check disable absent
Check disable absent
if ($folder.Deletes -ne 1) { throw 'Unexpected removal' }
$folder.Denied=$true
$failed=$false
try { Check enable on } catch { $failed=$true }
if (!$failed -or $folder.Writes -ne 3) { throw 'Access denied confused with absent' }
'ok'
`;
    const encoded = Buffer.from(policy + fake, 'utf16le').toString('base64');
    assert.ok(encoded.length < 32000);
    const { stdout } = await promisify(execFile)(powerShell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], options);
    assert.equal(stdout.trim(), 'ok');
  });
