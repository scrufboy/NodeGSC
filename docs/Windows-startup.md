# Windows startup and safe exit

For unattended startup before sign-in, see the [Windows service](../service/README.md). The portable instructions below run the desktop manager at sign-in. Use one manager per server. Disable portable startup before moving a server to the service.

## Set up automatic starts

1. Extract the entire Windows x64 portable build to a stable local folder. Launch Node-GSC.exe under the Windows account that will manage the games. Leave that account signed in to keep the desktop session running.
2. Install and test each desired game and configure its password, ports and backups. Edit each stopped server and enable **Start when Node GSC opens**. This also applies to manual launches.
3. In **Preferences**, review the selected names and enable **Start Node GSC in the tray when I sign in**. Wait for the status to confirm the change. The switch is off by default. It is unavailable in development and source builds.
4. When ready to test, use **Stop and exit**, check backups and sign out. Sign in again. Look for Node GSC in the notification area, open it and check Activity, server status and game readiness. Windows automatic sign-in also triggers this task. The app never sets up automatic sign-in or stores your Windows password.

The Windows Task Scheduler entry **Node GSC** runs under the current user with standard privileges, a ten-second logon delay, no time limit and no battery stop. Windows can retry a failed task up to three times, one minute apart. A normal exit remains closed. The manager attempts each eligible game once, skips active, blocked or changed servers and continues past failures. A start request does not guarantee a game is ready for players. Review game logs and readiness.

Opening the shortcut again shows the existing window for this profile. Choose **Tray** to leave servers running. To disable automatic startup, clear the sign-in switch. This removes only the recognized task and leaves active processes alone. After moving or upgrading the portable folder, open the new copy and use **Use this copy at sign-in**. Keep only one manager responsible for any given world and port.

## Tray memory

The Windows portable app can start in the tray without loading the dashboard. **Show Node GSC** opens one dashboard for the whole fleet. The games run in their own dedicated processes. The scheduler and supervisor continue to run while the dashboard is hidden.

On the default Servers view, choose **Tray** to hide the window. After a minute of inactivity the manager can discard that dashboard and recreate it on demand. Other views, drafts, selections or work in progress can keep it in memory. Minimizing to the taskbar keeps the existing window. **Stop and exit** begins shutdown instead.

### Windows test on 30 December 2026

One isolated run used Electron 45.8.2 and the actual desktop interface with simulated manager services. Each sample counts the Electron processes only. Summed working sets can count shared memory more than once. No dedicated game was running in this measurement.

| Dashboard state | Renderers | Private MiB | Summed working sets in MiB |
| --- | ---: | ---: | ---: |
| Sign-in before opening | 0 | 39 | 108 |
| First open | 1 | 207 | 314 |
| Newly hidden | 1 | 264 | 318 |
| After the 60-second idle release | 0 | 224 | 231 |
| Reopened | 1 | 257 | 323 |

Releasing the hidden dashboard reduced private memory by 40 MiB in this run. Chromium retained allocations after the first open. For the smallest measured overhead, start in the tray and leave the dashboard unopened. Use a representative fleet to measure long-term memory and CPU before sizing a host.

The [headless experiment](#headless-experiment) used 34 MiB private and a 70 MiB working set for the Node worker alone at READY. That separate sample excludes its practice child process. The fixture completed PRESHUTDOWN, checked the saved world and verified the snapshot and ZIP. The two experiments exercised different workloads.

## Stop and restart

**Restart backup** shows the outcome of the most recent restart attempt. **Latest snapshot** shows the newest listed snapshot with a readable manifest. A previous snapshot may still be available after a failed backup. Check Activity for the full restart result, including any update or launch failure.

The manager records an interruption marker before it asks the server to stop. If that write fails the restart leaves the running process alone. If power fails mid-operation, **Unconfirmed** means the manager could not establish the final result. Verify the server and backup before attempting a restore.

For planned shutdowns, choose **Exit Node GSC** in the tray and confirm **Stop and exit**. Allow games to save, exit and finish configured backups before signing out. Check Activity and backups after any error. Avoid ending the task or killing game processes.

On a Windows shutdown request the app attempts to delay shutdown, block new starts and stop owned games without a confirmation prompt. Windows can override the delay, especially when the window is hidden. You may need to retry shutdown. A forced shutdown or loss of power can interrupt a save.

This build runs after sign-in. It does not register a system service or start games before sign-in. Windows services run separately from the desktop. Any future service must handle game ownership, protected credentials, stop timing and control of the worker independently of the tray.

## Headless experiment

In a source checkout with dependencies installed, run `node --test service/worker.test.js`. The tests use a child Node process, a temporary practice world and simulated stop requests. To exercise the worker directly run `node service/worker.cjs --console-test`. After READY, type STOP or PRESHUTDOWN on a line of its own. STOPPED reports a verified save, snapshot, ZIP and cleanup. An error returns a nonzero exit.

This experiment accepts no desktop profiles or games. It tests the manager without Electron. It cannot receive Windows service controls, run in Session 0 on its own, or manage your desktop credentials. It is excluded from the portable app.
