# Classic Windows server profiles

Use a licensed, clean, operator-prepared folder for each experimental profile. Select the directory containing the exact dedicated executable below. Complete any publisher setup or account registration outside the manager. No launcher runs a batch file, Steam updater, remote console or service installer. The manager copies the selected installation into private storage. Keep originals offline during the trial.

| Game | Required Windows image | Reserved range | Slots |
| --- | --- | --- | --- |
| Blackwake | `BlackwakeServer.exe` x64 | 25001 game, 25002 Steam | 16 or 32 per mode |
| Brink | `brink.exe` x86 | 27015 game, 27016 master, 27017 auth | 1–16 |
| Black Ops III Unranked | `BlackOps3_UnrankedDedicatedServer.exe` x64 | 27017 and following port reserved | 1–18 per playlist |
| The Forest | `TheForestDedicatedServer.exe` x64 | 27015 game, 27016 query, 27017 Steam | 1–8 |

The manager port is the first number. Remaining ports move with it. These are manager defaults. Avoid overlapping ranges and confirm the actual TCP and UDP listeners before allowing inbound access. Start with inbound traffic blocked. A password can protect joining while a server still appears in a public list. Do not assume any current matchmaking service is available.

**Treat the entire installation and all backups as private.** They can contain join credentials, a Steam server token, identifiers, licensed game content and logs. Protect them from redistribution or public uploads. The adapter passes credential values to internal output redaction only. The game can still write sensitive files. Use a different strong join password per server, 12–64 letters, digits, periods, underscores or hyphens. Replace all placeholders below in the local operator copy. Use a short ASCII display name. World is a manager label in these profiles.

## Blackwake

**Isolate the host before launching.** Windows build 5059939 bound both the gameplay and Steam query UDP ports on all interfaces despite `useIp=127.0.0.1`. It also opened a temporary high UDP port. Keep inbound access restricted. The password and `hideFromList=1` settings were present throughout the test. Public listing and client access remain unverified.

Prepare the [dedicated depot](https://steamdb.info/depot/423411/) with a local `Server.cfg`. Follow the [publisher’s guide](https://steamcommunity.com/app/420290/discussions/0/133258092252748163/) to generate settings separately if necessary. Select hidden team deathmatch. Mode 1 is 16 players and mode 2 is 32. Use adjacent ports and disable the game’s automatic restart so that the manager owns the lifetime. The displayed name comes from this file.

```ini
serverName=Private trial
port=25001
sport=25002
hideFromList=1
useIp=127.0.0.1
restartHour=-1
gamemode=1
password=<replace locally>
useBots=0
```

Use `useBots=0` for a private test. The publisher’s [State of bots & Siege announcement](https://steamcommunity.com/app/420290/announcements/) requires a password to disable bots. Existing imports without this setting remain unchanged. The first trial recorded repeated failures in `BotPlayer.OnEnable` and `BotHandler.Update` before a native access violation. A second early shutdown with bots disabled still produced a native access violation. No bot exceptions occurred in that run.

The adapter also accepts the documented numeric friendly-fire, collision, fire spread, ship damage, team balance, ship speed, player update and global voice options. See [configuration examples](https://pingperfect.com/knowledgebase/583/Blackwake--Server-Configuration.html). Remove launcher scripts from the operational workflow. Use regular manager maintenance windows to accommodate long-session timing issues.

The launcher passes `-batchmode -nographics` as specified in the shipped guide. Node GSC creates empty `Admin.txt` and `Mod.txt` files only when missing from the managed copy. It preserves existing access lists and the original import folder. Both files stayed empty in the retest and the earlier sharing violations did not recur.

The test requested a controlled stop as soon as the unexpected high UDP port appeared. During shutdown the game opened its configured ports and reported server and Steam startup. Unity then crashed and its error dialog required manual closure. The manager checks for new or updated Unity reports on exit. A new report blocks the backup and restart for that stop even if the exit code was zero. It checks file metadata only. Keep reports private and automated restarts disabled. A successful match, save and clean exit still need verification.

## Brink

Use the [32-bit dedicated files](https://steamdb.info/depot/72782/), original `base/server_objective_standard_vs.cfg` and base archives. Put just the following two lines in `base/nodegsc-private.cfg`. Leave the managed `nodegsc-brink/` directory free of overriding scripts.

```text
si_needpass 1
g_password "<replace locally>"
```

The launcher assigns three adjacent ports, requests local user and save paths, loads the stock Objective versus preset and private settings, and starts Aquarium. Check `fs_userpath` and `fs_savepath` in the game console after launch and confirm generated configuration lands under `nodegsc-brink/`. A build that still writes its authoritative settings under the Windows profile needs further integration before backups can be relied on.

See the [Windows dedicated guide](https://www.nfoservers.com/brink%20-%20windows%20dedicated%20server%201.1.pdf), [direct launch discussion](https://forums.splashdamage.com/t/game-server-doesnt-appear-on-browser-list/135875) and [dedicated configuration locations](https://forums.splashdamage.com/t/stats-not-recording-for-my-server/137864).

## Black Ops III Unranked

Import the inner `UnrankedServer/` folder of the [dedicated depot](https://steamdb.info/depot/545991/). The [Steam launch metadata](https://steamdb.info/app/545990/config/) identifies that working directory. Keep the original runtime DLLs and zone files. Use a vanilla installation without custom scripts or Workshop content. Put one line in `nodegsc-private.cfg` beside the executable. End it with a newline.

```text
+set live_steam_server_password "<replace locally>"
```

Use the following restricted layout for `machinecfg/playlists.info`. Change the player limit to match the manager. The selected rotation uses a stock team deathmatch script and Apartments. The manager supplies the game port, server name, private settings file, playlist number and publisher’s `usermaps` mode. It never configures remote administration. Confirm the join password is enforced before permitting network access.

```text
settings
gametype localtdm
script tdm
playlist 1
rule party_minplayers 1
rule party_maxplayers 12
mp_apartments,localtdm
```

See the [publisher’s dedicated server and playlist guide](https://steamcommunity.com/sharedfiles/filedetails/?id=814090509), [server port discussion](https://steamcommunity.com/app/311210/discussions/0/152391920352529149/) and [operator configuration examples](https://steamcommunity.com/app/311210/discussions/0/152391995420688698/?ctp=3).

## The Forest

Use the [official dedicated build](https://steamdb.info/depot/556451/) with its Steam files intact. Register a dedicated token through [Steam Game Server Account Management](https://steamcommunity.com/dev/managegameservers) as described in the [server setup guide](https://steamcommunity.com/sharedfiles/filedetails/?id=907906289). Put these three lines in `nodegsc-forest.cfg` beside the executable. The second placeholder requires the actual 32-character hexadecimal token.

```text
serverPassword <replace locally>
serverSteamAccount <replace locally>
showLogs off
```

The launcher requests loopback, VAC, normal difficulty, five-minute autosaves, slot 1 in Continue mode and the [custom save folder](https://store.steampowered.com/news/posts/?appgroupname=The+Forest&appids=242760&enddate=1527008130&feed=steam_community_announcements) `nodegsc-saves/`. The server configuration and save folder are passed as absolute forward-slash paths. Check the actual multiplayer slot after the first disposable session. Preserve any existing slot data when preparing the operator copy.

**Save before stopping.** Have players save their inventories and confirm the world save has finished. Leave the separate [event log window disabled](https://steamcommunity.com/sharedfiles/filedetails/?id=1531534849). Closing it can corrupt saves. The manager requests close on the visible Unity player window and does not issue a save command. Confirm a restored world and player state before using automated actions.

## Verification and limits

Stop uses [Process.CloseMainWindow](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.closemainwindow) on the verified local image, active PID and interactive session. Keep the main window available without modal prompts. Only `brink.exe` accepts a 32-bit header. The helper refuses mismatched images and missing windows. Wait for actual exit and lock release. A successful close request cannot prove the last save completed.

Run `node --test tests/classic-games.test.js tests/window-close.test.js` in the desktop source tree. Synthetic fixtures exercise paths, architectures, settings, redaction, slot and port matching, and a mocked close transport. No live server has been run. Verify a disposable join, a rejected wrong password, orderly exit, restoration and second start on each supported build.

**Heat and Reign of Kings use [attended launchers](Attended-games.md).** [Heat’s instructions](https://steamcommunity.com/sharedfiles/filedetails/?id=1640027839) and [Steam metadata](https://steamdb.info/app/996600/config/) use a supervising `Server.exe` that can update and restart the game. [Reign of Kings](https://steamdb.info/app/381690/config/) similarly uses a wrapper whose [documented behavior](https://steamcommunity.com/sharedfiles/filedetails/?id=435654886) can include terminating a stalled child. Neither wrapper is in the close allowlist. Both need verified game-child ownership, isolated save locations and an orderly shutdown path before the manager can safely unlock an instance.
