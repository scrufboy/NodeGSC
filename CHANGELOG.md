# Node GSC release history

## 0.1.3

- Added the two-server icon and color accents for the dashboard and tray.
- Added explicit review and installation of trusted BepInEx assemblies and patchers for fresh Valheim desktop instances.

These notes record past changes and test results. Use the [current release](https://github.com/scrufboy/NodeGSC/releases/latest) for downloads.

## Serves-U-Right 0.1.0-dev.5 · Valheim Crossplay, mods and Discord
### Windows x64 developer preview

### What changed

- Valheim Crossplay now waits for the active PlayFab session before offering Join details. An isolated Windows server registered, saved, stopped, restored and relaunched with a new code. Multiplayer client joins remain unverified.
- Mod management reads Gale and r2modman profiles. Enable monitoring to compare installed, staged and published versions. Download updates in your profile manager. Approve trusted packages and the optional BepInEx loader on a stopped server. The manager leaves pinned and unmanaged files alone.
- Discord alerts support per-server destinations, event filters. The optional Discord bot restricts /sur status, start, stop, restart and backup by server, channel, user, instance and action. Both integrations start disabled. Gameplay chat requires a separate integration.

### Verification and limits

149 automated tests passed from a clean source installation. The packaged app passed practice backup and restore, profile checks and selective mod updates with synthetic packages. The public Thunderstore catalog responded. Live Discord delivery and real mod compatibility remain unverified.

Five of 99 profiles have launch adapters. Both Project Zomboid profiles share an experimental Build 42 adapter. A separate 42.23.0 loopback test passed save, quit and a 74-file backup and restore. Steam-enabled hosting still needs verification. The remaining 94 profiles have no launch controls.
## Serves-U-Right 0.1.0-dev.6 · Valheim mod profiles
### Windows x64 preview

Valheim mod review now handles large files and both JSON and YAML lists in r2modman’s `mods.yml`. Disabled, duplicate and unlisted packages stay out of the selection. File checks run in blocks of up to 1 MiB and verify the contents again before switching folders.

2. Choose your Valheim server and open **Manage mods**. Link a trusted Gale or r2modman profile and opt into monitoring to receive alerts. Profile guide
3. Stage updates in the profile manager. Check server and client compatibility, stop the server and back it up before applying your selection. No player device is changed.

### Verification and limits

All 152 tests passed in a clean source installation. The renderer matched the portable build. Packaged checks covered the practice server, backup, restore and selective mod review. Both checksum manifests and 157 portable entries passed.

Five of the 99 profiles map to four adapters across three games. Garry’s Mod remains disabled. Multiplayer joins, live Discord delivery and individual mod compatibility remain unverified.
## Node GSC 0.1.0 Beta 1 · Windows x64
### Node Game Server Control

### Upgrading from Serves-U-Right

Stop managed servers cleanly and exit the previous preview before starting the beta under the same Windows account. Keep the existing folders in place. Node GSC reuses the profile, server data, Steam receipts and encrypted settings. The Discord command remains `/sur`.

- Exit identifies affected servers. Choose **Keep running** and then **Tray** to hide the window. Selected servers can start when the app opens. This build runs in a desktop session.
- A failed practice launch leaves the manager usable. The exit check includes Steam branch lookups.
- Review Gale or r2modman profiles, receive optional Thunderstore alerts and approve updates on a stopped Valheim server.

### Tested scope

Five profiles have controls across Valheim Steam and Crossplay, Unturned LAN and experimental Project Zomboid Build 42. The other 94 are catalogue entries. See compatibility. PlayFab registration passed. Multiplayer joins, live Discord delivery and individual mods remain unverified.

153 automated tests and 18 separate Source prototype checks passed. The packaged app passed isolated backup, restore, exit cancellation and selective mod tests. All 157 portable entries matched the manifests.
## Node GSC 0.1.0 Beta 2 — Windows sign-in and safe shutdown
**Windows x64 portable beta**

### What changed

- Use Preferences to enable tray startup ten seconds after Windows sign-in. Select **Start when Node GSC opens** on each server you want to launch. Opening the shortcut again brings the existing window forward.
- Each selected instance is checked again before launch. Locked, changed and running instances are skipped. A failed launch does not block later servers.
- Shutdown now starts clean stops on available servers while unrelated jobs finish. It also prevents a pending maintenance restart from launching a server during exit.
- The desktop attempts saves and configured backups at sign-out. Windows can override shutdown delays. Use **Stop and exit** before a planned restart. If you move the portable folder, update the sign-in task in Preferences.

### Verification and limits

The exported source passed 170 main tests, 18 Source prototype checks and six headless worker tests. The packaged app passed an isolated tray launch, window activation, simulated sign-out and backup check. A physical reboot and pre-login service operation remain untested. The separate headless experiment runs practice worlds only.

Five of 99 catalogue entries have game controls, including two experimental Project Zomboid variants. Test multiplayer joins, mods and restores with a disposable instance first.

Windows startup guide
## Node GSC 0.1.0-beta.3 · Windows x64 · 99 game profiles
### Windows x64 preview

All 99 catalog profiles now have launch configurations. The two Project Zomboid entries share a Build 42 adapter, bringing the total to 98 adapters. 47 profiles use SteamCMD and 52 require a trusted local installation. The download includes no games, accounts or SteamCMD.

**Five profiles passed isolated Windows server checks** covering Valheim Steam, Valheim Crossplay, Unturned LAN, Garry’s Mod and Deathmatch Classic. The other 94 profiles remain experimental. Multiplayer joins are unverified. Read the compatibility table before setting up a server.

- Garry’s Mod and Deathmatch Classic both passed backup, restore, relaunch and clean shutdown checks. Neither server responded to UDP player queries during testing. Garry’s Mod can report the player count through a private console.
- GoldSrc servers can now shut down through the native console. Heat and Reign of Kings gained Windows job tracking. Restore retries brief Windows file locks and rechecks ownership before retrying.
- Seven profiles require an operator to save and exit in the game window. ASKA, Dragonhold and The Riftbreaker require separate backups for external saves.
- All 413 automated checks passed. The portable build also passed startup, single-window activation, backup and restore checks.

## Node GSC 0.1.0-beta.4 · Windows x64 · Keep all 99 profiles after import
### Game profiles

Open **Game profiles → Bundled** to see all 99 launch profiles after reading a WindowsGSM plugin folder. From an installed entry, choose **View bundled profile** to open the original setup. Node GSC keeps imported metadata separate and never runs imported C#.

All 99 setup forms passed checks in the packaged Windows app. **Five profiles passed live Windows server checks** covering Valheim Steam, Valheim Crossplay, Unturned LAN, Garry’s Mod and Deathmatch Classic. No multiplayer client joins were verified. The compatibility table lists installation and testing requirements.

### What still needs work

- Terraria and the two Project Zomboid entries have partial results. Terraria generated worlds, shut down and recovered a test save. **Check your firewall before starting Terraria.** The Windows server opened wildcard sockets despite the loopback setting. The manager now checks TCP and UDP for conflicts.
- Six GoldSrc profiles installed but failed before map loading could be confirmed. The app shows launch failures in setup. GoldSrc player counts now validate classic and modern replies. Unknown counts remain unknown.
- The remaining 85 profiles await live tests. Seven games require an operator to save and exit. ASKA, Dragonhold and The Riftbreaker require separate backups for external saves.

### Verification and setup

422 automated checks passed. Synthetic storage tests covered 96 recoveries and three external-save refusals. The portable build passed single-window activation, sign-in simulation, practice server shutdown and recovery tests.

## Node GSC 0.1.0-beta.5 · Windows x64
**18 of 99 profiles passed local Windows launch and shutdown tests, up from 5.** These cover 17 distinct launch adapters. The other 81 profiles remain experimental. Multiplayer joins are unverified.

### What changed

- Fixed all six failed GoldSrc first launches. Counter-Strike 1.6, Condition Zero, Day of Defeat, Opposing Force, Ricochet and Team Fortress Classic now prepare the correct game ID on fresh installs. All six loaded their assigned maps and quit cleanly.
- Verified private startup and shutdown for Half-Life 2 Deathmatch, Day of Defeat Source and Counter-Strike Source. Player counts now discard stale console readings after a fresh network response.
- Verified Zombie Panic! Source on zps_cinema. Player polling stays off because the tested server exited during active checks. An unknown count cannot authorize an empty-only restart.
- Added a local-only Project Zomboid option and verified save and recovery for the shared Build 42 runtime. Steam hosting remains untested. Verified Vintage Story backup, restore and relaunch.
- Added a dedicated-folder option for Nuclear Dawn after an incomplete anonymous SteamCMD download. A live run is still pending. Improved Windrose configuration checks and disabled automatic UPnP mapping in new Eco configurations.

### Checks and installation

All 452 automated tests passed. The packaged app selected the expected runtime for every profile and passed single-instance, tray activation, practice process, backup and restore checks.

Per-game results · All 99 test scenarios
## Node GSC 0.1.0-beta.6 · Windows x64
**18 of 99 game profiles** have passed local Windows server startup and clean shutdown across 17 launch adapters. Both Project Zomboid profiles share an adapter. The remaining 81 profiles are experimental. Multiplayer client joins still need testing, including Valheim crossplay.

### Changes and test results

- Includes the beta 5 fixes for six GoldSrc servers. Each loaded its test map and stopped cleanly.
- Checked the executable paths in six dedicated server downloads and added checks for missing configuration before staging. These cover Automobilista 2, Barotrauma, Core Keeper, SCP Secret Laboratory, Windrose and The Riftbreaker. Prepared copies of Automobilista 2, Barotrauma, Core Keeper and Windrose passed import and launch command checks. All six still need live server tests.
- Automobilista 2 now checks the loopback bind address, disabled HTTP and three consecutive ports for isolated tests.
- Rising World build 27483588 created a world folder and exited cleanly, but the local socket check failed before HTTP readiness. The new port check and web server flags still need a live retest. Keep Rising World and Terraria in isolated testing.
- All 455 automated tests passed. The packaged app passed checks for 99 profile forms, single-instance startup, tray controls and a practice server backup and restore.

Per-game results · Windows installation checks

## Node GSC 0.1.0-beta.7 · Windows x64
**21 of 99 game profiles** have passed local Windows startup and clean shutdown across 20 launch adapters. The two Project Zomboid profiles share one adapter. The other 78 profiles remain experimental. Multiplayer joins still need testing, including Valheim crossplay.

### Live Windows results

- Left 4 Dead 2 loaded c1m1_hotel and confirmed zero of four co-op slots. Node GSC now recognizes the idle lobby status reply and checks the host, local endpoint and map.
- Team Fortress 2 passed separate 32-bit and 64-bit trials on ctf_2fort. Each confirmed zero of 24 slots. Both used independent folders from one verified download.
- Each of these three servers exited after one quit and released all ports and the instance lock. Player counts came from the private console. UDP queries did not supply a count.
- Insurgency opened a socket beyond loopback. The trial stopped cleanly before map verification. Terraria and Rising World also need isolated network testing. No More Room in Hell exited before its map was ready after reporting a Steam library error.

### Installation and verification

- New whole-installation SteamCMD servers move the staged folder on the same volume, avoiding a second full copy. Both verification passes report files checked and MiB read.
- Core Keeper now requests batch mode with graphics enabled. Its Windows shutdown still needs a live test.
- 471 automated tests passed. The packaged app passed all 99 profile form checks, a practice server backup and restore, single-instance activation, tray startup and simulated session shutdown.

Per-game results · Live test queue

## Node GSC v0.1.0-beta.8 — 191 game plugins and No More Room in Hell fix
### Game plugins

Open **Game profiles → Game plugins** to search 191 converted plugins, verify files and check public Steam builds. The catalog includes 94 entries linked to managed profiles, 96 experimental Windows entries and one Linux x64 runner for Pavlov in the source archive. The converted data includes upstream credits and the MIT notice.

For the 96 experimental entries, configure access, back up external saves and use the server console to save and exit. Automatic shutdown, scheduled starts and managed backups are disabled for those entries.

### Fixes and testing

- Fresh No More Room in Hell installs check for affected vendor libraries and stage a matching Valve-signed runtime from local SteamCMD. Broadway loaded on loopback with 0 of 8 players and quit cleanly. Use a fresh instance for this fix.
- Counter-Strike 1.6 and Team Fortress Classic passed local starts and shutdowns through the converted plugins.
- Terraria recovery now protects existing worlds. The port picker checks separate query and fixed ports. Steam branch lookup handles nested depot IDs.
- All 785 automated checks passed. The packaged desktop passed checks for all 99 original profile forms. **22 of those 99 profiles have passed local server trials.** Insurgency, Rising World and Terraria remain partial. The other 74 still need live testing. Multiplayer joins remain unverified.

Plugin list and Steam checks · Windows results

## Node GSC v0.1.0-beta.9 — 191 plugins, Windows server trials and startup fixes
### Game plugins

Open **Game profiles → Game plugins** to browse all 191 converted plugins. In **Plugin details**, select **Plugin tested locally** to see the 18 entries that have passed local startup and shutdown trials. Both Project Zomboid entries use the same runtime.

- Automobilista 2 passed Sports Play startup, settings recovery and a second clean shutdown on loopback. No More Room in Hell loaded Broadway with the corrected runtime. All seven GoldSrc profiles passed local trials.
- TF2 x64 needed a separate normal stop after an initial timeout. With a longer startup window for the shutdown helper, the next trial stopped cleanly on one quit.
- Valheim, Unturned and Project Zomboid now check required runtime files. Half-Life Deathmatch rejects other games’ Steam IDs. Ten additional Source and Half-Life plugins request local LAN settings and verify game libraries.
- Dystopia now uses the Win32 server directory. Steam build 27317830 passed the file and launch-plan checks. A live start is still pending.

### What was tested

All 793 automated tests passed. The packaged desktop opened 94 linked and 96 attended Windows plugin forms, the Linux Pavlov preview and all 99 original profile forms. The 96 attended entries need an operator for access controls, backups and shutdown. The Pavlov runner requires Linux x64.

Of the original 99 profiles, 23 passed local server trials, 3 are partial and 73 await a live trial. These totals overlap the plugin results. Insurgency, Terraria and Rising World still need isolated network testing. Multiplayer joins remain unverified.

Plugin results · Profile compatibility

## Node GSC 0.1.0-beta.10 · Terraria recovery and Insurgency startup
### Windows x64 prerelease

- **Terraria 1.4.6.2** uses direct TCP with `-nogns`. A restored world loaded on loopback, saved and shut down cleanly.
- **Insurgency** now reserves TCP on the game port without listening. TCP administration on that port is unavailable. The guarded Windows trial observed only loopback listeners and a clean quit. The status reply omitted the map, so the player count remains unknown. The trial also used temporary network reservations. Check bindings before hosting.
- **Rising World remains experimental.** The manager checks server.properties before launch. Two UDP sockets still bound to all interfaces despite the loopback configuration. Use an isolated network.

### Test results

806 automated checks passed. Desktop tests exercised all 191 plugin entries and 99 bundled profile forms. Local server startup and shutdown passed for **25 bundled profiles and 20 overlapping plugin entries**. One bundled profile is partial and 73 await live trials. Client joins remain unverified.

Windows trial results · Plugin results · Test queue
## Node GSC 0.1.0-beta.11 · Dedicated server files and Windows startup fixes
### Windows x64 preview

Extract the Windows ZIP into a new folder and run Node-GSC.exe. Use a separate test instance and review network exposure before starting any game. Server software, credentials, saves and private configurations are excluded.

### What changed

- Nuclear Dawn accepts a complete dedicated folder when SteamCMD supplies only support files. Local testing loaded downtown and released the server ports on quit.
- Rising World now requires permission for its additional network listeners. A restore check matched all 15 world databases. The original Insurgency server reported market.bsp and 0 of 16 players.
- Onset now requires numeric loopback. Keep the supplied dotnet folder. The game and file ports used loopback, while the query port bound to all interfaces.
- Source plugins check the game libraries and map files. IOSoccer and Pirates, Vikings and Knights II use the direct x64 server. The original Insurgency mod uses ins_sinjar.
- Blackwake prepares missing access lists. Sandstorm has a dedicated console stop handler. Both changes still need live retesting.

### Verification and limitations

826 automated tests passed. Packaged Windows checks covered all 99 profile forms and navigation across 191 plugins. Actual local start and stop checks passed for 33 profiles and 28 overlapping plugin entries. Multiplayer joins remain unverified. The public Risk of Rain 2 server download returned no game content.

## Node GSC 0.1.0 · Windows x64
Node GSC 0.1.0 is the first regular release of the Windows x64 desktop manager. Game support is tracked separately.

Upgrading from a beta? Stop managed servers cleanly, exit the old app and extract into a new folder. Use the same Windows account. Keep your existing profile and instance folders in place.

### Changes since beta 11

- **Add server** starts with practice and locally tested profiles. Experimental configurations require explicit selection. The editor shows the Windows trial result and its limits.
- Eligible stopped Steam installations can be backed up and restored locally even when SteamCMD is unavailable.
- If a game outlives its Windows console, the manager keeps tracking it and no longer accepts a stale success code as proof of a clean shutdown.
- Interrupted password writes no longer block future password changes.

### Validation and limits

828 automated checks passed. Packaged testing covered the 99 profile forms, the 191 plugin entries, selected mod updates, practice backup and restore, tray startup and shutdown.

33 of 99 bundled profiles passed local Windows server trials. Two were partial, two failed and 62 still await a first live trial. Of 191 plugin recipes, 28 have live evidence overlapping those trials. Multiplayer joins remain unverified. See the compatibility table and plugin test record.
