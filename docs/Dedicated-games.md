# Windows dedicated servers

These profiles run the Windows server executable directly. See [live test results](Compatibility.md) for the specific modes tested. Fixture tests cover file checks, launch arguments, configuration and stop requests. They do not verify a live game, client join, transfer of an existing world or restore. Check a disposable world through a full save, stop and restore before depending on a profile.

Use a separate, trusted copy for each instance. Windows private consoles require the manager’s ConPTY support. A request to quit is only the first step. The supervisor waits for a successful process exit and checks ownership before creating an offline backup. If a server fails to stop, inspect its console and keep the instance in place.

## Which files to prepare

| Profile | Windows installation | Port and access | World and backup scope | Stop request |
| --- | --- | --- | --- | --- |
| Terraria | Import the directory containing `TerrariaServer.exe` | TCP 7777 on loopback with `-nogns`. Reserve UDP too. Use a join password. | Small world created as `NodeGSCData/<World>.wld` if missing. Full installation backup. | `exit` |
| Factorio | Import a licensed standalone Windows build with `bin/x64/factorio.exe` | UDP 34197, loopback | Supply `saves/<World>.zip` before importing. Full installation backup. | `/quit` |
| Vintage Story | Windows x64 server and matching .NET runtime | TCP and UDP 42420, loopback | `NodeGSCData/Saves/`, including SQLite companion files. Full installation backup. | `/stop` |
| Rust | Steam 258550 | UDP 28015 and 28016, loopback | The world field selects `server/<World>/`. Full installation backup. | `quit` |
| Enshrouded | Steam 2278520 | Query port 15637, loopback | One game-managed world under `savegame` per copy. Full installation backup. | Ctrl+C |
| Eco | Steam 739590 | Game UDP 3000 on loopback, web TCP 3001 | `Storage` with a named save. Full installation backup. | Ctrl+C |
| 7 Days to Die | Steam 294420, `public` | 26900–26904, unlisted game | Navezgane, named save in `game/NodeGSCData`. Full installation backup including stock files. | Local `saveworld` then `shutdown` |
| 7 Days to Die Experimental Beta | Steam 294420, `latest_experimental` | Same port layout, choose a different range | Separate installation and data folder. Keep the branch with its own world. | Same verified local console |

The ports shown are defaults. The manager reserves consecutive ports, so choose nonoverlapping ranges. A loopback bind targets clients on this computer. It does not guarantee the game makes no outgoing connections to platform services. Verify the actual listeners and Windows firewall before relying on a private setup. Full installation backups can require substantial free disk space and can include private configuration. Keep them private.

## Terraria on Windows

We imported the Windows files from the [official dedicated server](https://terraria.org/) package 1462. The first launch stopped with a missing assembly. With [Microsoft XNA 4.0 Refresh](https://www.microsoft.com/en-us/download/details.aspx?id=27598) available in the private test installation, two fresh instances generated small worlds and shut down through the manager. Neither dependency is included in Node GSC.

The original test opened one TCP listener and two UDP sockets on the requested port. At least one used a wildcard address despite the loopback argument. The first recovery restored the 2,991,308-byte world with its original SHA-256 digest.

**Retest with direct TCP.** The plugin now adds [`-nogns`](https://forums.terraria.org/index.php?threads/linux-dedicated-server-crash-on-startup-dllnotfoundexception-for-gns_wrapper-v1-4-6.152689/) once. On Windows 1.4.6.2, Node GSC made a 20-file snapshot and a 12,492,695-byte ZIP. Restoring the world preserved the intervening change in a safety snapshot. The restored world started with one TCP listener on loopback. Ten follow-up checks found no UDP or wildcard sockets. One `exit` saved the world and released the process, lock and port. The new backup file matched the restored world's hash. No client joined.

## Setup notes and references

### Windows imports

- **Terraria** uses the [dedicated server parameters](https://terraria.wiki.gg/wiki/Guide%3ASetting_up_a_Terraria_server) to select a world file, capacity, password, ban list and disabled automatic port forwarding. The [IP argument](https://terraria.wiki.gg/wiki/Command-line_parameters) requests loopback. Check listeners again after changing the server version. Node GSC keeps both transports reserved for versions that ignore `-nogns`. Use a distinct game password because local process inspection can reveal the argument. The [server console reference](https://terraria.wiki.gg/wiki/Server) describes the save behavior of exit.
- **Factorio** uses [headless multiplayer](https://wiki.factorio.com/Multiplayer) from the Windows game distribution. The catalogue’s game ID 427520 does not grant access. The adapter selects an existing archive, supplies [explicit config, bind and settings arguments](https://wiki.factorio.com/Command_line_parameters), sets the [write directory](https://forums.factorio.com/viewtopic.php?t=49550) to the isolated copy and requests [clean server termination](https://wiki.factorio.com/Console). Use a clean portable tree without player login data. Generated launch settings in the separate data folder are rebuilt on each start.

### Vintage Story on Windows

1. Extract the publisher’s [Windows x64 server-only package](https://api.vintagestory.at/stable.json) into a new folder. Keep `VintagestoryServer.exe`, the server libraries, `assets`, `Lib` and `Mods` together. Import the folder containing the executable.
2. For 1.22.8, the server runtime file requests `Microsoft.NETCore.App` 10.0.0. A matching installed .NET 10 runtime works with the standard .NET host lookup. For a private runtime, extract the [Microsoft .NET 10 Windows x64 runtime ZIP](https://dotnet.microsoft.com/en-us/download/dotnet/10.0) into `NodeGSCRuntime` beside the server executable **before importing**. Keep `dotnet.exe`, `host` and `shared` directly inside that folder. Use one runtime patch version. Node GSC sets [DOTNET_ROOT_X64](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-environment-variables) for this server process only.
3. Select a new world and a free port. The [server arguments](https://wiki.vintagestory.at/Server_startup_parameters) point at `NodeGSCData`, bind to `127.0.0.1`, and enable the whitelist and player authentication. Advertising and automatic port forwarding are disabled. Keep [startup commands](https://wiki.vintagestory.at/Server_Config) empty and mod searches confined to the bundled `Mods` and `NodeGSCData/Mods` folders. Review imported files before launch. Mods can execute code.
4. Stop through the manager and wait for exit before copying or restoring. Keep the `.vcdbs` database together with any `-wal` and `-shm` files. Treat backups as private because they contain the full installation, including configuration, player records, logs and any local runtime.

**Windows recovery trial.** The test used server 1.22.8 and a private .NET runtime 10.0.16. The manager imported 9,825 files. An initial check treated an outbound TCP connection to port 443 as a listener and stopped the test cleanly. A second check separated established connections from listening sockets. Both TCP and UDP listeners used `127.0.0.1` on the selected port. No client joined or signed in.

After `/stop`, the manager backed up 9,846 files totaling 399,041,863 bytes and verified a 101,857,189-byte ZIP. The test moved the entire synthetic save folder aside inside the instance, restored the snapshot and compared SHA-256 hashes of the database and both SQLite companion files. Each matched in the restored folder and in the safety snapshot. The restored server reopened both loopback listeners and exited with code 0 after `/stop`.

**Follow-up launch.** The initial adapter supplied `ModPaths` on every start, which appended duplicate local entries. The revised adapter checks existing paths and lets the game supply its defaults. A further launch of the same restored instance left the existing path list unchanged. It loaded the save, reported that the dedicated server was running, and listened on loopback over TCP and UDP. `/stop` saved an 11,194,368-byte database, returned exit code 0 and released the instance lock. A read-only SQLite `PRAGMA quick_check` returned `ok`. This follow-up tested the revised launch and save behavior. The backup and restore measurements above came from the earlier run.

### Steam installations

- **Rust** follows [Facepunch’s server guide](https://wiki.facepunch.com/rust/Creating-a-server) and [console reference](https://wiki.facepunch.com/rust/useful_commands). The adapter rejects a custom `server.cfg` because that file can override startup restrictions. The [companion server guide](https://wiki.facepunch.com/rust/Rust-Companion-Server) explains the unusual trailing minus in the argument that disables Rust+. The profile does not enable RCON.
- **Enshrouded** uses the vendor’s [JSON configuration](https://enshrouded.zendesk.com/hc/en-us/articles/16055441447709-Dedicated-Server-Configuration) and the [Windows console shutdown procedure](https://hub.tcno.co/games/enshrouded/steam_dedicated_server/). Verify role settings and the loaded world after the first start. Player characters remain on clients.
- **Eco** enables [automatic port mapping](https://wiki.play.eco/en/Server_Configuration/Network.eco) by default. Node GSC disables it in new configurations. For an existing server, stop it and set `"UPnPEnabled": false` once in `Configs/Network.eco`. Launch checks this setting and leaves the file intact. Restrict the [web service](https://wiki.play.eco/en/Setting_Up_a_Server) independently. Review [storage settings](https://wiki.play.eco/en/Server_Configuration/Storage.eco) and use [Ctrl+C for shutdown](https://wiki.play.eco/en/Server_Management).

For Eco and Enshrouded, initial setup creates missing game settings. Later launches keep additional game settings intact and check that managed fields still match. Changing the port, name or slot count may require matching changes in the stopped instance’s configuration.

### 7 Days to Die

Use only on a trusted network and a machine with trusted local users. These profiles do not set a join password. Unlisted games can still accept direct connections. The local administration port is intentionally accessible to other users on this computer.

The profiles select a [specific Steam branch](https://steamdb.info/app/294420/depots/). The [Windows launch parameters](https://zap-hosting.com/en/help/articles/how-to-set-up-7-days-to-die-dedicated-server-on-your-vps) point to a generated XML file. [Server settings](https://7daystodie.wiki.gg/wiki/Server%3A_serverconfig.xml) select the game name, Navezgane, a private user data directory and unlisted visibility. Version-specific gameplay options retain the game defaults. Avoid editing the generated XML because each launch rebuilds it. Test a branch upgrade separately before using an existing save.

Reserve four positions for game traffic and the fifth for the [local Telnet console](https://7daystodie.wiki.gg/wiki/Server). A blank Telnet password restricts the game’s management listener to loopback. The adapter connects only to IPv4 loopback. It checks both ends of that exact established connection with [Windows Get-NetTCPConnection](https://learn.microsoft.com/en-us/powershell/module/nettcpip/get-nettcpconnection) and compares the owning PID with the attached game. Only a match permits the two fixed [save and shutdown commands](https://wiki.7d2d.net/guides/scheduling-automated-restarts.html). If local ownership cannot be confirmed, stop fails without sending commands or forcing termination.

## Remaining control gaps

The [Core Keeper Windows launcher](https://corekeeper.atma.gg/en/How_to_setup_a_dedicated_server) handles its own quit key and invokes a process-management utility. This does not establish a save-and-exit key for a direct game process. The [Arma 3 named pipe](https://community.bohemia.net/wiki/Arma_3%3A_Named_Pipe) excludes dedicated servers. [Arma Reforger administration](https://community.bohemia.net/wiki/Arma_Reforger%3AServer_Management) requires authorized access. These profiles still need a verified way to close the owned Windows game safely.
