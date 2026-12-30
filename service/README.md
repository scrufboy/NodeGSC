# Run Node GSC before sign-in

The Windows x64 service owns the fleet. One Node.js worker handles the servers. The .NET 10 host relays Windows service controls. Electron runs only when you open the local dashboard. Closing it leaves the worker and servers running. Stop games from the dashboard before maintenance.

## Verified copies and the Windows manager

A copied Valheim profile uses a private, authenticated Node GSC worker. The owner can run this worker at Windows sign-in with a limited scheduled task. This is separate from the machine service. The owner task supplies a private local profile directory and the current Windows boot time in Unix milliseconds to `copy-coordinator.cjs`. The dashboard can stay closed. Do not manually run either game's executable or use a separate updater while the coordinator manages the pair.

- **Players** comes from a recent Ravens scout sample. The app checks the world, session, game process, executable, process lock and timestamps. A dash means no reliable reading. A stop needs two fresh empty samples.
- **Synced** means both world folders matched at the last verification. The coordinator copies completed save generations. Gameplay since the last save is still in memory. It rejects a changed standby world, missing chunks and ambiguous or interrupted switches. Previous generations are kept on the destination volume.
- **Switching** starts with a normal stop. Wait for the save, backup and synced status, then request the other host. The coordinator checks both games are stopped, verifies both worlds again and makes only the selected launch path available. Start the game in the selected manager. If the Windows manager is already open, use its Start button. A deliberate stop is respected until the next boot.
- **Discord** uses the existing alert destination with mentions disabled. The game connector handles ordinary player, startup, shutdown and save events. The coordinator handles readiness, backup, update and failure reports. It never transmits player identities, passwords or join codes. Idle means no new manager notification has been attempted since monitoring started.

Only the managed pair is interlocked. Replacing a parked executable outside the managers or forcing an update requires manual reconciliation. On conflict, leave both games stopped. Compare the preserved generations before recovering a world. The coordinator never chooses between independently changed saves.

This service supports practice, Valheim and Valheim crossplay. The wider game catalog, desktop mod tools and connection setup are still available in the standalone application. Do not run the same game, ports or saves under two managers. Disable [portable startup](../docs/Windows-startup.md) before the handoff.

## Build and check from source

Use PowerShell 7.2 or later, signed OpenJS Node 24 x64, the [.NET 10 x64 SDK layout](host/README.md) and a local NTFS workspace. Use a dedicated checkout with a writable parent directory for build output. For Steam installs, pass the path to a Valve-signed SteamCMD executable as `-SteamCmd` when staging.

```powershell
npm ci
npm run build
node --test "service/*.test.js"
.\service\host\Build-Host.ps1 -Test
$stage = .\service\Stage-Service.ps1 -NodeExe (Get-Command node.exe).Source
node .\service\verify-host.cjs $stage
.\service\Install-Service.ps1 -Stage $stage -CheckOnly
```

Check each result before proceeding. The host fixture uses an isolated practice server to exercise authentication, reconnect, saving and shutdown. Keep the stage private. It contains local test credentials. Never publish the stage or the service data directory.

## First installation

From the same operator account and shell, run `.\service\Install-Service.ps1 -Stage $stage` and accept the Windows elevation prompt. Installation targets a new service named `NodeGSC` running under its own virtual account. The installer refuses to replace an existing installation. Check `Get-Service NodeGSC` before opening the dashboard.

The dashboard connects to a local HTTPS endpoint with a pinned certificate and a private operator credential. Leave the endpoint on loopback. Preserve the access restrictions on the program files, operator credentials and service data. Do not expose it through a public proxy.

## Optional first import

Close the portable app and stop its games. Use `.\service\Import-StoppedFleet.ps1` to review eligibility for the default portable profile. Only run it with `-Apply` for a supported, stopped fleet and a fresh service. It copies eligible data into separate storage and leaves the desktop data in place. Subsequent edits do not sync. Desktop passwords are excluded.

## Open the dashboard

Run `npm run dashboard` from the built checkout. Set each Valheim server password in the dashboard and start it manually once to check readiness. Enable automatic startup only for servers that should start with Windows. Confirm game connectivity and backups before retiring the previous manager. The console fixture alone cannot establish startup after a real reboot or compatibility with a live game.

## Monitor an existing WindowsGSM Valheim server

The optional local dashboard card shows the selected server separately from service-owned installations. It never starts, stops, imports or updates that source. Use the original manager to control it. A process match confirms that the saved PID currently belongs to Valheim. It does not prove a successful crossplay connection.

Place a private `external-valheim.json` in the Node GSC folder under local application data. Use the integer `slot`, the absolute `serverRoot` containing the numbered server folders, and the absolute `saveRoot` selected by the server’s savedir option. Do not include a password or launch arguments. The dashboard reads the display name, map, port, crossplay status and counts from the selected installation. It checks for the matching modern world folder, including the db2 and fwl2 pair, and a default BepInEx layout. The source path stays outside the renderer.

For a stopped source, run `./service/Check-ValheimSource.ps1 -Slot 2 -AsJson` with the selected slot number. The inventory supports slots 1 and 2 with local saves or numbered external save folders. Do not attempt a handoff when it reports conflicts. Startup automation, occupied ports and loader patchers require review. Creating a new Node server from the catalog leaves the existing Windows world and mods behind. No live transfer or patcher adoption is offered by this check.

## Update an existing service loader

The new loader is included in fresh builds. For the preceding service build, run `.\service\Update-Loader.ps1` from an elevated, Microsoft-signed PowerShell 7 session to check eligibility. The service must be running, idle and on the expected version. Close the dashboard and disable pending automatic game starts before applying a patch.

Use `.\service\Update-Loader.ps1 -Apply` to replace the one reviewed module. This restarts the idle Node GSC service and checks its local endpoint. It does not import or enable game mods. Leave the service stopped for the separate mod handoff below.

## Approve the ServersideQoL 2.6.2 patcher

Only the exact reviewed DLL pair is supported. This is an optional local operation for an existing Node GSC Valheim service instance that already has a managed BepInEx loader. It leaves world data, settings, passwords and all unrelated mods untouched. Keep both servers stopped throughout the operation. Disable automatic startup, restart and scheduled tasks for the affected instances. Close the original manager and stop the service after saving.

The source is the selected WindowsGSM installation’s second slot, with Gale’s original plugin and patcher folders. The slot number passed on the command line selects the separate **destination**. Use the same operator profile for the preflight and the elevated PowerShell 7 session. Review the result of the first command before using the approval switch.

```powershell
node service/authorize-serversideqol.cjs --slot <destination-number>
node service/authorize-serversideqol.cjs --slot <destination-number> --approve-serversideqol
```

The loader checks both hashes before starting. A new version, a missing companion, an extra patcher or a redirected path blocks launch. Re-review changed files before approving another version. Never start both managers against the same saves or ports. A successful file check alone does not establish game compatibility.
