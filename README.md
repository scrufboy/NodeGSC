# NodeGSC

Node Game Server Control for Windows x64

Install and run dedicated game servers from one dashboard. Choose a game, configure its ports and storage, and decide when to update, restart or back up each instance. Each server keeps its own files and settings.

**WindowsGSM is optional.** NodeGSC includes 99 profiles. Use the bundled catalog on a fresh machine or import existing plugin metadata. Check the compatibility table for each game’s requirements.

## Start here

1. [Build the desktop app](#run-from-source) and open it. Try a practice server first to explore the controls without downloading a game.
2. Choose a game in the [compatibility table](docs/Compatibility.md). Check its install method, port requirements and testing status. Some games require existing server files or a separate account.
3. Create an instance, review the proposed ports, then install or import the server. Start it and check readiness and the console before sharing connection details.
4. Configure backups before enabling scheduled maintenance. [Discord alerts](docs/Discord.md), [remote controls](docs/Control.md) and [mod management](docs/Mods.md) are optional. Bring your own integrations and profiles.

## Server controls

- Start and stop dedicated servers, watch process usage and inspect logs in a local desktop window.
- Inspect public branch names and build IDs for 84 profiles with a bundled Steam ID. Results depend on what Steam exposes to anonymous clients.
- Choose a public Steam branch for each new instance. Stage installs and share verified stock files across compatible instances without distributing personal saves.
- Use one dashboard for the fleet. [Start in the tray](docs/Windows-startup.md#tray-memory) to defer the dashboard, or return an idle dashboard to the tray to release memory.
- Schedule offline backups and restarts. Check the last restart backup separately from the latest snapshot. Require a recent empty-server reading before maintenance, or install an update between backup and relaunch.
- Read WindowsGSM plugin metadata without running imported C#. Open **Bundled** or **Mapped** for all 99 bundled launch profiles, even when an installed plugin uses the same code.
- Check readiness and follow each operation in the activity log. [Discord settings](docs/Discord.md) control event alerts and routing. Use [bot commands](docs/Control.md) for strictly scoped remote actions.
- Manage supported [mod profiles](docs/Mods.md) with Gale and r2modman. [Valheim Crossplay](docs/Crossplay.md) includes optional loader support and a private connection dialog.
- Check [Discord event coverage](docs/Integration-gaps.md) before enabling alerts.

## Upgrade an existing installation

Stop managed servers cleanly and exit the previous version. Extract the entire ZIP into a new directory and then open `Node-GSC.exe`. The Windows release uses the existing profile, server folders, saved Steam branch receipts and encrypted settings on the same Windows account. Keep those folders in place. Existing server names and custom alert templates remain available. Use **Save and connect** in Discord to upgrade the bot command to `/nodegsc`.

Click **Tray** to hide the window while your games continue running. Exit identifies the servers managed by that window and asks before stopping them.

## Desktop support and experimental games

- **Add server** starts with practice and locally tested adapters. **Show experimental profiles** includes the rest. The editor shows the Windows test result and asks for confirmation before creating an experimental configuration. Existing servers keep their settings.
- You can back up and restore eligible stopped installations without reconnecting SteamCMD. Installation and updates still require the verified tool.
- The Windows package is unsigned. Compare the ZIP with the SHA-256 checksums on the release page before running it.
- Follow the [live-test queue for all 99 profiles](docs/Live-test-queue.md). See [GoldSrc startup](docs/HLDS.md) for the first-launch fix and [Terraria networking notes](docs/Dedicated-games.md) before hosting.
- 99 profiles use 98 launch adapters. 33 profiles on 32 distinct adapters passed local Windows checks. 66 are experimental. The two Project Zomboid entries share one runtime.
- [Seven attended profiles](docs/Attended-games.md) need a person at the game console. ASKA, Dragonhold and The Riftbreaker require separate backups of external saves.
- GoldSrc checks legacy and modern player replies against the selected mod, map and capacity. Incomplete replies leave player counts unknown.
- [GoldSrc](docs/HLDS.md) prepares the selected game’s ID on first launch. Console player counts are display-only. Restart protection requires a fresh network query matching the configured Source or GoldSrc server.
- [Game plugins](docs/Game-plugins.md) contains 191 converted recipes. 94 link to managed profiles, 96 open experimental attended Windows servers and one provides a Linux runner. The plugin catalogue is derived from ✪Ohmcodes™✪ and community contributions. See [attribution and license](engine/game-ports.json).
- Windows profiles include [Source and GoldSrc](docs/Source-games.md), [Minecraft](docs/Minecraft-games.md), [ARK, Conan and Space Engineers](docs/Hosting-games.md) and [eight other dedicated servers](docs/Dedicated-games.md). Check each profile for installer, port and shutdown requirements.
- [Jedi Academy, FiveM, RedM and Hytale](docs/Sandbox-games.md) use prepared local server folders.
- [Windows installation checks](docs/Live-test-queue.md#windows-installation-results) include the original six dedicated downloads and subsequent file checks. The folder picker reports missing setup before copying the installation. Rising World requires per-server networking permission and passed world recovery.
- Local imports use a native folder picker. Import only trusted, licensed software. A full installation backup includes the running software, mods, state and possibly private configuration. Keep archives private. New full-install profiles require a fresh instance for version changes.
- [Windows startup](docs/Windows-startup.md) in the portable build. Enable tray startup at sign-in from Preferences. Choose which servers start in each server editor.
- On sign-out the app attempts graceful stops and configured backups. For a planned restart use Stop and exit first. Windows can override shutdown delays.
- Keep the manager open if the first practice launch fails. Exit now waits for the operator to finish a Steam branch lookup and retry.

- Read YAML and JSON package lists in r2modman profiles. Duplicate, unlisted and disabled packages stay out of the install selection.
- Stream large Valheim assets through a bounded buffer and recheck their identity and checksum before switching folders. The review allows files up to 512 MiB within a 4 GiB total.
- Forward a fixed quit command through a private Windows console for the isolated Source test harness.

## Verification
- The [Windows service](service/README.md) runs practice and Valheim servers before sign-in. Open the service dashboard on demand and close it independently of the servers.

- [Project Zomboid 42.23.0](docs/Zomboid-verification.md) passed a local save and recovery test with Steam disabled.
- [Garry’s Mod verification](docs/Source-verification.md) records the original Windows pilot. The new [game profile](docs/Source-games.md) passed a full installation restore, relaunch and local status checks. The isolated prototype lives in `next`. Run `node --test next/source.test.js next/source-state.test.js` for fixture checks. The new Windows adapter is separate from that prototype.

## Run from source

Use a current Windows x64 machine with Node.js 24 x64 and npm 11. Open PowerShell in this folder. The dependency install needs internet access for npm packages and the Electron runtime. Stop if any step fails.

~~~powershell
npm ci --ignore-scripts --no-fund --no-audit
npm rebuild esbuild electron --no-fund --no-audit
if (-not (Test-Path -LiteralPath .\node_modules\electron\dist\electron.exe)) { node .\node_modules\electron\install.js }
npm test
npm run build
npm start
~~~

The lockfile pins the packages. The setup enables installation scripts for esbuild and Electron only. The Windows terminal adapter uses the x64 prebuilt module from node-pty. Tests use temporary fixtures, local sockets and synthetic child processes. The build bundles the renderer into ui/app.js and ui/app.css. Repeat the build after editing the interface.

## First launch

1. Start with the local practice server. Try a clean stop, create a backup and check the activity log before trying a real game.
2. Choose a separate Valve-signed SteamCMD executable in the desktop interface to enable native installations. Allow enough disk space for a fresh staged game copy and backups.
3. Create a new isolated instance. Use vacant ports and set a unique password. Keep production game directories separate. Check the log and verify a clean save and stop before inviting players.

NodeGSC keeps profiles, server data and backups under local application data. Source and portable builds use separate folders. Existing installations keep their original storage paths. Keep both folders private. Existing servers and plugins stay outside this source tree.

The manager keeps its own snapshots and ZIPs inside the instance storage. Test a restore on a disposable world before relying on the backup. Cross-restoring these archives in WindowsGSM has not been verified.

## Scope

See [Windows test results](docs/Compatibility.md) for the tested mode of each profile. Multiplayer joins remain untested. Project Zomboid Build 42 passed in local-only mode. Steam hosting is experimental. The catalogue includes 99 profiles, including variants. Use the compatibility filters to identify which games can run. A listing alone does not provide an installer or a working game adapter. Optional WindowsGSM plugin inspection reads declarations without running plugin code.

This source package contains no game depots, SteamCMD, game saves, credentials, third-party executable plugin scripts, desktop runtime or installed application binaries. Obtain games and tools separately under their respective terms.

## Preparing a public source release

Keep server installs, plugins, webhook settings, local automation and game data outside this checkout. Use a clean checkout with Git and Node.js 24. Review the complete diff and update only the corresponding entries in `public-source.sha256` with the SHA-256 of each reviewed file (LF line endings). Never regenerate the inventory from an installation directory.

After committing, run `npm run release:check` and the test suite. Use `npm run release:source` to export a ZIP of the checked commit. Untracked files and build output stay out of the archive. The check covers this source tree only. Audit packaged binaries and release notes separately before publishing.

## License

No open-source license has been selected for this release. Third-party packages and game names remain subject to their respective licenses and rights.
