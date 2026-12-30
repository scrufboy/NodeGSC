# Windows startup and safe exit

## Set up automatic starts

1. Extract the entire Windows x64 portable build to a stable local folder. Launch Node-GSC.exe under the Windows account that will manage the games. Leave that account signed in to keep the desktop session running.
2. Install and test each desired game and configure its password, ports and backups. Edit each stopped server and enable **Start when Node GSC opens**. This also applies to manual launches.
3. In **Preferences**, review the selected names and enable **Start Node GSC in the tray when I sign in**. Wait for the status to confirm the change. The switch is off by default. It is unavailable in development and source builds.
4. When ready to test, use **Stop and exit**, check backups and sign out. Sign in again. Look for Node GSC in the notification area, open it and check Activity, server status and game readiness. Windows automatic sign-in also triggers this task. The app never sets up automatic sign-in or stores your Windows password.

The Windows Task Scheduler entry **Node GSC** runs under the current user with standard privileges, a ten-second logon delay, no time limit and no battery stop. Windows can retry a failed task up to three times, one minute apart. A normal exit remains closed. The manager attempts each eligible game once, skips active, blocked or changed servers and continues past failures. A start request does not guarantee a game is ready for players. Review game logs and readiness.

Opening the shortcut again shows the existing window for this profile. Choose **Tray** to leave servers running. To disable automatic startup, clear the sign-in switch. This removes only the recognized task and leaves active processes alone. After moving or upgrading the portable folder, open the new copy and use **Use this copy at sign-in**. Keep only one manager responsible for any given world and port.

## Stop and restart

For planned shutdowns, choose **Exit Node GSC** in the tray and confirm **Stop and exit**. Allow games to save, exit and finish configured backups before signing out. Check Activity and backups after any error. Avoid ending the task or killing game processes.

On a Windows shutdown request the app attempts to delay shutdown, block new starts and stop owned games without a confirmation prompt. Windows can override the delay, especially when the window is hidden. You may need to retry shutdown. A forced shutdown or loss of power can interrupt a save.

This build runs after sign-in. It does not register a system service or start games before sign-in. Windows services run separately from the desktop. Any future service must handle game ownership, protected credentials, stop timing and control of the worker independently of the tray.

## Headless experiment

In a source checkout with dependencies installed, run `node --test service/worker.test.js`. The tests use a child Node process, a temporary practice world and simulated stop requests. To exercise the worker directly run `node service/worker.cjs --console-test`. After READY, type STOP or PRESHUTDOWN on a line of its own. STOPPED reports a verified save, snapshot, ZIP and cleanup. An error returns a nonzero exit.

This experiment accepts no desktop profiles or games. It tests the manager without Electron. It cannot receive Windows service controls, run in Session 0 on its own, or manage your desktop credentials. It is excluded from the portable app.
