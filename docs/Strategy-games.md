# Windows dedicated server profiles

These seven experimental profiles run one foreground process per private installation. All file names below are relative to the instance’s `game/` folder. Tests used synthetic files and mocked Windows requests. No game, Steam session, public listener, shutdown save or restore has been exercised here.

| Profile | Installation | Default ports | Stop request |
| --- | --- | --- | --- |
| Avorion | Steam app 565060 | 27000–27003 TCP and UDP | `/stop` |
| Arma Reforger | Steam app 1874900 | 2001–2002 UDP | Ctrl+C |
| Onset | Prepared 1204170 folder | 7775 TCP files, 7776 UDP query, **7777 UDP join** | `quit` via local hook |
| Source SDK Base 2013 | Prepared 244310 folder with mod and map | 27015 TCP and UDP | `quit` |
| Arma 3 | Prepared 233780 folder | 2302–2306 UDP | Native window close |
| DayZ | Prepared 223350 folder | 2302–2306 UDP, query 2305 | Native window close |
| Barotrauma | Prepared 1026340 folder | 27015–27016 TCP + UDP | `quit` after the round |

Start on an isolated test machine with inbound traffic blocked. These are reservation ranges. Check actual sockets and exposure before allowing connections. Steam, BattlEye and publisher services can contact external systems. Unlisted servers can still be reachable. Use trusted licensed installations, complete publisher setup yourself and check game terms. The file checks cover selected binaries, content and settings. They cannot certify a publisher or sandbox executable code.

**Keep full backups private.** A snapshot or ZIP can include licensed game files, passwords, identity tokens, player data and logs. Restrict access to the instance, exports and restore staging. Never put those files in a public release. Use unique join credentials. No credential is added to these launch arguments. Use a simple ASCII display name of at most 63 characters. Only Avorion and SDK2013 use World to select content.

## Avorion

On build 27407071 the console reported startup complete and the galaxy log confirmed a Steam connection. The unlisted four-slot test used UDP on all interfaces at +2 and +3 and a dynamic TCP listener on loopback. A second run with the same galaxy accepted `/stop` and released all sockets. A client join and game port traffic remain unverified.

The manager starts `bin/AvorionServer.exe` directly with a dedicated data path under `galaxies/`. World selects a galaxy. The manager supplies the name, 1–32 slots, Steam authentication, private and unlisted flags. It pins master, Steam query and game query to the next three ports. Some clients check 27003 specifically. Verify the generated galaxy’s `server.ini`, actual ports and join policy on first use. Keep existing game settings under review when changing profiles.

See the [Windows depot](https://steamdb.info/depot/565062/), [shared content](https://steamdb.info/depot/565061/), [launch settings](https://nodecraft.com/support/games/avorion/avorion-console-commands-and-configuration-settings), [port switches](https://steamcommunity.com/app/445220/discussions/4/135508031947508617/) and [console stop discussion](https://steamcommunity.com/app/445220/discussions/0/143388511227851134/).

## Arma Reforger

**Windows trial on build 26634883.** The game failed to open a relative configuration path. Node GSC now passes the absolute path to the checked file. The game validated the JSON, created the session and registered with its backend. Both UDP ports listened on loopback. Ctrl+C returned code zero and released the instance. Engine logs also reported resource loading errors. The test covered neither a client connection nor a resumed game.

The first start creates `nodegsc-reforger.json` for Conflict on Everon, loopback gameplay and A2S, an unlisted server, no mods and 1–128 slots. The profile is rooted at `nodegsc-profile/`. The launcher requests local backend storage and session loading. Check the actual save point after shutdown. If settings differ on another start, the manager leaves the existing configuration intact and refuses the mismatch. Match the original name, ports and slots or prepare a new instance.

See Bohemia’s [server settings](https://community.bohemia.net/wiki/Arma_Reforger%3AServer_Config) and [startup switches](https://community.bohemia.net/wiki/Arma_Reforger%3AStartup_Parameters?useskin=vector), [Windows binaries](https://steamdb.info/depot/1874903/), [world data](https://steamdb.info/depot/1874901/) and [shutdown and persistence checks](https://langame.cn/en/articles/langame-arma-reforger-server-guide/).

## Onset

Keep `OnsetServer.exe`, `LICENSE.txt`, `server_config.json`, the shipped libraries and the `dotnet` directory together. In the existing JSON set `ipaddress` to `127.0.0.1`, `masterlist` to false, `vac` and `sandbox` to true and `plugins` to an empty array. Set `port` to **manager port plus two** and `maxplayers` to the manager slot count, 1–64. The displayed server name comes from the file. The Windows dedicated server rejected the hostname `localhost` during startup. The engine can fall back to all addresses when binding fails. Keep the firewall restriction in place.

Use a `packages` array of trusted local names with a manifest or index script in each `packages/<name>/` folder. Leave `autostart/` empty. On launch, the manager adds `autostart/nodegsc_stop/package.json` and a short local Lua handler for `quit`. It calls the game’s exit API. Altered files or other autostart packages block launch. Test any package-specific saving separately.

See [Windows setup](https://dev.playonset.com/wiki/DedicatedServer), [depot](https://steamdb.info/depot/1204171/), [server options and port offsets](https://dev.playonset.com/wiki/server_config), [package startup](https://dev.playonset.com/wiki/packages), [console events](https://dev.playonset.com/wiki/OnConsoleInput) and [ServerExit](https://dev.playonset.com/wiki/ServerExit).

### Windows trial

The first installation omitted `dotnet` and logged a C# initialization error. With the runtime included, the server reached listening state without startup errors. TCP file transfers and UDP gameplay used loopback. A dynamic TCP listener also used loopback. The Steam query port bound to all interfaces. The local Lua quit hook exited with code zero and freed every listener. No client joined or transferred files.

## Source SDK Base 2013

Prepare the 32-bit `srcds.exe`, `bin/engine.dll`, `bin/dedicated.dll`, a compatible `mod_hl2mp/bin/server.dll`, `mod_hl2mp/gameinfo.txt` with SteamAppId 243750 and all licensed content required by that mod. Put a compatible BSP under `mod_hl2mp/maps/` and set World to its base name without the extension. The launcher checks the selected map header and requests loopback, LAN mode, strict binding and 1–32 slots. Check the mod’s own limits, scripts and dependencies.

See [Windows runtime](https://steamdb.info/depot/244312/), [base content](https://steamdb.info/depot/244311/), Valve’s [SDK guide](https://github.com/ValveSoftware/source-sdk-2013), [mod identity](https://github.com/ValveSoftware/source-sdk-2013/blob/master/game/mod_hl2mp/gameinfo.txt) and [dedicated server documentation](https://developer.valvesoftware.com/wiki/Source_Dedicated_Server).

## Arma 3 and DayZ

Use the official x64 Windows dedicated files, including BattlEye and vanilla data. Both launchers specify `nodegsc-profile/` and the local `battleye/` folder. Omit custom BEServer configuration and remote administration. Keep the native game server window visible in the same signed-in desktop session.

**Arma 3** opens the loopback lobby with `arma3server_x64.exe` and 1–64 slots. Its first start pins name and slots in `nodegsc-arma3.cfg` with signature checks and BattlEye enabled and UPnP off. Select a compatible mission in the lobby. To change pinned settings, prepare a new instance. See Bohemia’s [Windows setup, ports and console close](https://community.bohemia.net/wiki/Arma_3_Dedicated_Server), [arguments](https://community.bohemia.net/wiki/Arma_3%3A_Startup_Parameters), [configuration](https://community.bohemia.net/wiki/Arma_3%3A_Server_Security), [binaries](https://steamdb.info/depot/233782/) and [content](https://steamdb.info/depot/233781/).

**DayZ** starts `DayZServer_x64.exe` with Chernarus, including `mpmissions/dayzOffline.chernarusplus/init.c` and `db/types.xml` within that mission. Restrict inbound access before launch. Prepare `nodegsc-dayz.cfg` using exactly these settings with one scalar per line and the mission last. Replace the placeholder with a fresh 12–64 character join password using letters, digits, periods, underscores or hyphens. The file controls the name. Match slots (1–60) and set the query port to the manager port plus three.

```text
hostname = "Private test";
password = "<replace locally>";
maxPlayers = 16;
verifySignatures = 2;
forceSameBuild = 1;
instanceId = 1;
steamQueryPort = 2305;
class Missions { class DayZ { template = "dayzOffline.chernarusplus"; }; };
```

See [DayZ server configuration and graceful shutdown guidance](https://community.bohemia.net/wiki/DayZ%3AServer_Configuration), [Windows depot](https://steamdb.info/depot/223353/), [server content](https://steamdb.info/depot/223351/), [mission files](https://github.com/BohemiaInteractive/DayZ-Central-Economy/tree/master/dayzOffline.chernarusplus) and the [operator discussion on orderly Windows termination](https://steamcommunity.com/app/221100/discussions/0/1640927858844241031/). Check game logs for completed shutdown and verify player persistence in a disposable world before relying on scheduled restarts.

### Window-close safeguards

The supervisor checks the tracked child is still active. The helper accepts only the two server names above and the separately supported `Over_The_Top_WWI.exe` and `TABG.exe`. It checks the local x64 image in `game/`, then uses a fixed Windows PowerShell request to check the live PID, desktop session, full image path and window handle. [Process.CloseMainWindow](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.closemainwindow) asks the program to close. A missing, disabled or mismatched window fails the request. There is no force fallback. A successful request alone cannot establish a completed save. Wait for clean exit and lock release. Resolve modal prompts in person.

## Barotrauma

On build 27568457, a passworded, authenticated lobby with public listing and UPnP off reached server startup. Two UDP sockets on the game port bound to all interfaces and one TCP socket on that port bound to loopback. No listener appeared on the query port. A single `quit` returned code zero and released the process and ports. Campaign saves and player joins remain unverified.

Use a prepared vanilla `DedicatedServer.exe` folder. In `config_player.xml` set the `config` root’s `savepath` attribute to `nodegsc-saves` and create `nodegsc-saves/Multiplayer/` inside the installation. Retain the local vanilla content package. The adapter supports simple attribute-based XML with double quotes and no comments, DTDs or custom entities.

In `serversettings.xml` set `port` and `queryport` to the managed port and its successor, `MaxPlayers` to the slot count (1–16), `IsPublic` and `enableupnp` to false and `RequireAuthentication` to true. Set `password` to a new 12–64 character join password using the DayZ character set above. The server file controls the name. Finish a round and verify the local campaign and character files before stopping. Check what the game rewrites after first run.

**Verify the save override first.** Windows normally stores campaigns in the user profile. The custom folder is described by [a hosting guide](https://primcast.com/workloads/barotrauma-dedicated-server) and [a campaign guide](https://www.sleepingbag.app/guides/barotrauma-multiplayer-campaign-guide). Confirm a disposable campaign updates the private folder and survives restore. If it writes elsewhere, keep that build out of service. Whole-installation snapshots cannot protect external files.

See [official hosting instructions](https://barotraumagame.com/wiki/Hosting_a_Dedicated_Server), [settings](https://barotraumagame.com/wiki/Serversettings.xml), [content configuration](https://www.barotraumagame.com/wiki/Enabling_Mods_on_a_Dedicated_Server), [Windows files](https://steamdb.info/depot/1026341/), [manifest history](https://steamdb.info/patchnotes/20219913/) and [server exit commands](https://slashplay.gg/commands/barotrauma/exit).

## Coverage and gaps

Run `node --test tests/strategy-games.test.js tests/window-close.test.js` in the desktop source tree. Fixtures check identity, architecture, links, content, rejection of bad settings, port math, stop plans and helper failures. Before production use, verify a real join, a saved change, graceful exit, offline snapshot, isolated restore and second launch on the same game build.

This provider leaves BW, EGS, HEAT, OLOW, ROK, ROR2, SW, TF, SCPSL, ASKA, Automobilista2, BoB, Brink and CodBo3 out of its launcher list. A verified foreground Windows process, isolated save and configuration paths, and an orderly stop with persistence evidence are still needed for each. In particular, check [SCP’s LocalAdmin workflow](https://techwiki.scpslgame.com/books/server-guides/page/1-how-to-create-a-dedicated-server) and [Stormworks profile storage](https://steamcommunity.com/app/573090/discussions/0/2448217690501884918/) before assuming a complete folder backup.
