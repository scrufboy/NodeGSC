'use strict';

const os = require('node:os');
const path = require('node:path').win32;
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const PROCESS_INTERVAL_MS = 20000;
const HOST_INTERVAL_MS = 1000;
const MiB = 1024 * 1024;

// Display hints only. Never use a process name or PID to decide ownership.
// Generic Java hosts and shared client/server launchers are ambiguous.
const hosts = new Map([
  ['valheim_server', 'Valheim'],
  ['projectzomboidserver', 'Project Zomboid'],
  ['projectzomboidserver64', 'Project Zomboid'],
  ['projectzomboidserver32', 'Project Zomboid'],
  ['7daystodieserver', '7 Days to Die'],
  ['arkascendedserver', 'ARK Survival Ascended'],
  ['bedrock_server', 'Minecraft Bedrock'],
  ['dayzserver_x64', 'DayZ'],
  ['enshrouded_server', 'Enshrouded'],
  ['palserver-win64-shipping', 'Palworld'],
  ['palserver-win64-shipping-cmd', 'Palworld'],
  ['rustdedicated', 'Rust'],
  ['shootergameserver', 'ARK Survival Evolved'],
  ['srcds', 'Source Dedicated Server'],
  ['terrariaserver', 'Terraria'],
  ['vrisingserver', 'V Rising'],
]);

// This command is composed exclusively from literals. Request a birth stamp
// to avoid attributing the old process's CPU history to a reused PID.
const names = ['windowsgsm', ...hosts.keys()].map(name => "'" + name + "'").join(',');
const query = 'ConvertTo-Json -Compress -InputObject @(Get-Process -Name ' + names +
  ' -ErrorAction SilentlyContinue | Select-Object ProcessName,Id,WorkingSet64,CPU,' +
  "@{Name='Birth';Expression={try { $_.StartTime.ToFileTimeUtc().ToString() } catch { '' }}})";

const round = value => Math.round(value / MiB);
const percent = ratio => Math.max(0, Math.min(100, Math.round(ratio * 1000) / 10));
const validNumber = value => Number.isFinite(value) && value >= 0;

function cpuTotals(cores) {
  let total = 0;
  let idle = 0;
  for (const { times } of cores) {
    const values = [times.user, times.nice, times.sys, times.idle, times.irq];
    if (!values.every(validNumber)) return null;
    total += values.reduce((a, b) => a + b, 0);
    idle += times.idle;
  }
  return { total, idle, cores: cores.length };
}

function createObserver({
  system = os, platform = process.platform, systemRoot = process.env.SystemRoot,
  now = Date.now, execute = promisify(execFile),
} = {}) {
  const abort = new AbortController();
  let nextProcess = -Infinity;
  let nextHost = -Infinity;
  let pending;
  let previousHost;
  let previousProcesses = new Map();
  let external = [];
  let managerRunning = false;
  let host = { cpuPercent: null, memoryMB: null, totalMB: null };
  let sampledAt = new Date(now()).toISOString();

  function readHost(at) {
    if (at < nextHost) return;
    nextHost = at + HOST_INTERVAL_MS;
    try {
      const total = system.totalmem();
      const free = system.freemem();
      const current = cpuTotals(system.cpus());
      let cpuPercent = null;
      if (current && previousHost && current.cores === previousHost.cores) {
        const elapsed = current.total - previousHost.total;
        const idle = current.idle - previousHost.idle;
        if (elapsed > 0 && idle >= 0 && idle <= elapsed) cpuPercent = percent(1 - idle / elapsed);
      }
      previousHost = current;
      host = {
        cpuPercent,
        memoryMB: validNumber(total) && validNumber(free) && total >= free ? round(total - free) : null,
        totalMB: validNumber(total) ? round(total) : null,
      };
    } catch {
      previousHost = null;
      host = { cpuPercent: null, memoryMB: null, totalMB: null };
    }
  }

  async function readProcesses() {
    if (platform !== 'win32' || !/^[A-Za-z]:\\/.test(systemRoot)) return;
    const ps = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0');
    const { stdout } = await execute(path.join(ps, 'powershell.exe'), [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', query,
    ], {
      windowsHide: true, shell: false, timeout: 10000, maxBuffer: 128 * 1024,
      encoding: 'utf8', signal: abort.signal,
      env: { SystemRoot: systemRoot, windir: systemRoot, PSModulePath: path.join(ps, 'Modules') },
    });
    if (abort.signal.aborted) return;
    const rows = JSON.parse(stdout.trim());
    if (!Array.isArray(rows)) return;
    const at = now();
    const cores = previousHost?.cores;
    const next = new Map();
    const visible = [];
    let manager = false;
    for (const row of rows) {
      const pid = row?.Id;
      if (!Number.isSafeInteger(pid) || pid <= 0 || typeof row.ProcessName !== 'string') continue;
      const key = row.ProcessName.toLowerCase().replace(/\.exe$/, '');
      if (key === 'windowsgsm') { manager = true; continue; }
      const name = hosts.get(key);
      if (!name || next.has(pid)) continue;
      const old = previousProcesses.get(pid);
      const cpu = row.CPU;
      const birth = row.Birth;
      let cpuPercent = null;
      if (cores && old && old.cores === cores && key === old.key && birth && birth === old.birth &&
          at > old.at && validNumber(cpu) && validNumber(old.cpu) && cpu >= old.cpu) {
        cpuPercent = percent((cpu - old.cpu) * 1000 / ((at - old.at) * cores));
      }
      next.set(pid, { at, key, birth, cpu, cores });
      visible.push({ name, pid, memoryMB: validNumber(row.WorkingSet64) ? round(row.WorkingSet64) : null, cpuPercent });
    }
    previousProcesses = next;
    external = visible.sort((a, b) => a.name.localeCompare(b.name) || a.pid - b.pid);
    managerRunning = manager;
    sampledAt = new Date(at).toISOString();
  }

  function snapshot() {
    return { ...host, external: external.map(row => ({ ...row })), managerRunning, sampledAt };
  }

  async function sample() {
    if (!abort.signal.aborted) {
      const at = now();
      readHost(at);
      if (!pending && at >= nextProcess) {
        nextProcess = at + PROCESS_INTERVAL_MS;
        // Preserve the prior process list and its timestamp on failure. A
        // timeout doesn't imply that a server has exited.
        pending = readProcesses().catch(() => {}).finally(() => { pending = null; });
      }
      if (pending) await pending;
    }
    return snapshot();
  }

  return { sample, close: () => abort.abort() };
}

module.exports = { createObserver };
