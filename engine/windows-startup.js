'use strict';

const path = require('node:path').win32;
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

// One bounded operation per invocation. The renderer never provides paths,
// task names, flags, account names or PowerShell source. Only return states.
const script = String.raw`
$ErrorActionPreference = 'Stop'
$name = 'Node GSC'
$description = 'Node GSC managed interactive logon. Owner: Node-GSC.exe / startup-v1.'

function Read-Task($folder) {
  try { return $folder.GetTask($name) }
  catch {
    # Only ERROR_FILE_NOT_FOUND authorizes a new registration.
    if ($_.Exception.GetBaseException().HResult -ne -2147024894) { throw }
    return $null
  }
}

function Task-State($task, $identity, $target) {
  if ($null -eq $task) { return 'absent' }
  $d = $task.Definition
  $users = @($identity.User.Value, $identity.Name)
  # Task Scheduler may shorten a local principal to its unqualified name.
  # Only accept that display form when the registered XML proves the SID.
  $principal = $d.Principal.UserId
  if ($principal -notin $users) {
    if (!$principal -or $principal -ne ($identity.Name -split '\\')[-1]) { return 'conflict' }
    try {
      $xml = [xml]$task.Xml
      $ids = @($xml.Task.Principals.Principal.UserId)
      if ($ids.Count -ne 1 -or $ids[0] -ne $identity.User.Value) { return 'conflict' }
    } catch { return 'conflict' }
  }
  if ($task.Path -cne ('\' + $name) -or $d.RegistrationInfo.Description -cne $description -or
      $d.Principal.LogonType -ne 3 -or
      $d.Principal.RunLevel -ne 0 -or $d.Triggers.Count -ne 1 -or
      $d.Actions.Count -ne 1) { return 'conflict' }
  $t = $d.Triggers.Item(1)
  $a = $d.Actions.Item(1)
  if ($t.Type -ne 9 -or $t.UserId -notin $users -or !$t.Enabled -or
      $t.Delay -ne 'PT10S' -or $t.StartBoundary -or $t.EndBoundary -or $t.Repetition.Interval -or
      $a.Type -ne 0 -or $a.Arguments -cne '--startup' -or
      $a.Path -notmatch '^[a-z]:\\(?:[^\\/:*?"<>|%\x00-\x1f]+\\)*Node-GSC\.exe$' -or
      $a.Path -ne [IO.Path]::GetFullPath($a.Path) -or
      $a.WorkingDirectory -ne [IO.Path]::GetDirectoryName($a.Path)) { return 'conflict' }
  $s = $d.Settings
  if ($s.AllowHardTerminate -or $s.ExecutionTimeLimit -ne 'PT0S' -or $s.MultipleInstances -ne 2 -or
      $s.DisallowStartIfOnBatteries -or $s.StopIfGoingOnBatteries -or
      !$s.StartWhenAvailable -or $s.RestartCount -ne 3 -or $s.RestartInterval -ne 'PT1M' -or
      $s.RunOnlyIfIdle -or $s.RunOnlyIfNetworkAvailable) { return 'conflict' }
  if ($a.Path -ne $target) {
    if ($task.Enabled) { return 'stale-on' }
    return 'stale-off'
  }
  if ($task.Enabled) { return 'on' }
  return 'off'
}

function Set-Startup($service, $folder, $identity, $request) {
  $target = $request.executable
  $old = Read-Task $folder
  $state = Task-State $old $identity $target
  if ($request.mode -eq 'status' -or $state -eq 'conflict') { return $state }
  if ($old) { $expectedXml = $old.Xml }
  if ($request.mode -eq 'disable') {
    if ($state -eq 'absent') { return $state }
    # Removing a registration never calls Stop on any running instance.
    $again = Read-Task $folder
    if (!$again -or $again.Xml -cne $expectedXml -or
        (Task-State $again $identity $target) -ne $state) { return 'changed' }
    $folder.DeleteTask($name, 0)
  } elseif ($request.mode -eq 'enable') {
    if ($state -eq 'on') { return $state }
    $sid = $identity.User.Value
    $d = $service.NewTask(0)
    $d.RegistrationInfo.Description = $description
    $d.Principal.UserId = $sid
    $d.Principal.LogonType = 3  # TASK_LOGON_INTERACTIVE_TOKEN
    $d.Principal.RunLevel = 0   # TASK_RUNLEVEL_LUA
    $t = $d.Triggers.Create(9) # TASK_TRIGGER_LOGON
    $t.UserId = $sid
    $t.Delay = 'PT10S'
    $t.Enabled = $true
    $a = $d.Actions.Create(0)  # TASK_ACTION_EXEC
    $a.Path = $target
    $a.WorkingDirectory = [IO.Path]::GetDirectoryName($target)
    $a.Arguments = '--startup'
    $s = $d.Settings
    $s.Enabled = $true
    $s.AllowHardTerminate = $false
    $s.ExecutionTimeLimit = 'PT0S'
    $s.MultipleInstances = 2   # TASK_INSTANCES_IGNORE_NEW
    $s.DisallowStartIfOnBatteries = $false
    $s.StopIfGoingOnBatteries = $false
    $s.StartWhenAvailable = $true
    $s.RestartInterval = 'PT1M'
    $s.RestartCount = 3
    $s.RunOnlyIfIdle = $false
    $s.RunOnlyIfNetworkAvailable = $false
    # CREATE never overwrites. UPDATE only follows a second ownership check.
    $flags = 2
    if ($old) {
      $again = Read-Task $folder
      if (!$again -or $again.Xml -cne $expectedXml -or
          (Task-State $again $identity $target) -ne $state) { return 'changed' }
      $flags = 4
    }
    $null = $folder.RegisterTaskDefinition($name, $d, $flags, $sid, $null, 3)
  } else { throw 'Invalid operation' }
  return Task-State (Read-Task $folder) $identity $target
}

# Live bridge
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:NODE_GSC_REQUEST)) | ConvertFrom-Json
if ($request.mode -eq 'enable' -and ![IO.File]::Exists($request.executable)) { throw 'Unavailable target' }
$service = New-Object -ComObject 'Schedule.Service'
$service.Connect()
Set-Startup $service ($service.GetFolder('\')) ([Security.Principal.WindowsIdentity]::GetCurrent()) $request
`;

const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
  Buffer.from(script, 'utf16le').toString('base64')];
const base = { supported: true, enabled: false, stale: false, conflict: false };
const failure = 'Windows could not verify the Node GSC logon task. Check Task Scheduler and try again.';
const conflict = 'Another or modified task uses the name Node GSC. It was left unchanged.';

function absoluteLocal(file) {
  return typeof file === 'string' && /^[a-z]:\\/i.test(file) && !/[\x00-\x1f/:*?"<>|%]/.test(file.slice(2)) &&
    !/[ .](?:\\|$)/.test(file) && path.normalize(file) === file;
}

function createStartup({ executable, platform = process.platform, systemRoot = process.env.SystemRoot,
  execute = promisify(execFile) } = {}) {
  const supported = platform === 'win32' && absoluteLocal(executable) &&
    path.basename(executable).toLowerCase() === 'node-gsc.exe' && !executable.endsWith('\\');
  let tail = Promise.resolve();

  async function run(mode) {
    if (!supported) return { ...base, supported: false };
    if (!absoluteLocal(systemRoot) || mode === 'invalid') return { ...base, error: failure };
    const binary = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      const { stdout } = await execute(binary, args, {
        shell: false, windowsHide: true, timeout: 15000, maxBuffer: 4096,
        env: {
          SystemRoot: systemRoot, windir: systemRoot,
          PSModulePath: path.join(path.dirname(binary), 'Modules'),
          NODE_GSC_REQUEST: Buffer.from(JSON.stringify({ mode, executable })).toString('base64'),
        },
      });
      const state = stdout.trim();
      if (state === 'conflict') return { ...base, conflict: true, error: conflict };
      if (!['absent', 'on', 'off', 'stale-on', 'stale-off'].includes(state)) throw Error();
      const result = { ...base, enabled: state === 'on' || state === 'stale-on', stale: state.startsWith('stale-') };
      if ((mode === 'enable' && state !== 'on') || (mode === 'disable' && state !== 'absent')) {
        result.error = failure;
      }
      return result;
    } catch { return { ...base, error: failure }; }
  }

  function enqueue(mode) {
    tail = tail.then(() => run(mode));
    return tail;
  }
  return {
    status: () => enqueue('status'),
    set: value => enqueue(value === true ? 'enable' : value === false ? 'disable' : 'invalid'),
  };
}

module.exports = { createStartup };
