# Windows dedicated servers

These experimental profiles run the Windows server executable directly. Fixture tests cover file checks, launch arguments, configuration and stop requests. They do not verify a live game, client join, transfer of an existing world or restore. Check a disposable world through a full save, stop and restore before depending on a profile.

Use a separate, trusted copy for each instance. Windows private consoles require the manager’s ConPTY support. A request to quit is only the first step. The supervisor waits for a successful process exit and checks ownership before creating an offline backup. If a server fails to stop, inspect its console and keep the instance in place.

## Which files to prepare

| Profile | Windows installation | Port and access | World and backup scope | Stop request |
| --- | --- | --- | --- | --- |
| Terraria | Import the directory containing `TerrariaServer.exe` | TCP and UDP 7777, join password. Check the firewall. | Small world created as `NodeGSCData/<World>.wld` if missing. Full installation backup. | `exit` |
| Factorio | Import a licensed standalone Windows build with `bin/x64/factorio.exe` | UDP 34197, loopback | Supply `saves/<World>.zip` before importing. Full installation backup. | `/quit` |
| Vintage Story | Import a Windows server build with its matching .NET runtime | 42420, loopback | `NodeGSCData/Saves/<World>.vcdbs`. Full installation backup. | `/stop` |
| Rust | Steam 258550 | UDP 28015 and 28016, loopback | The world field selects `server/<World>/`. Full installation backup. | `quit` |
| Enshrouded | Steam 2278520 | Query port 15637, loopback | One game-managed world under `savegame` per copy. Full installation backup. | Ctrl+C |
| Eco | Steam 739590 | Game UDP 3000 on loopback, web TCP 3001 | `Storage` with a named save. Full installation backup. | Ctrl+C |
| 7 Days to Die | Steam 294420, `public` | 26900–26904, unlisted game | Navezgane, named save in `game/NodeGSCData`. Full installation backup including stock files. | Local `saveworld` then `shutdown` |
| 7 Days to Die Experimental Beta | Steam 294420, `latest_experimental` | Same port layout, choose a different range | Separate installation and data folder. Keep the branch with its own world. | Same verified local console |

The ports shown are defaults. The manager reserves consecutive ports, so choose nonoverlapping ranges. A loopback bind targets clients on this computer. It does not guarantee the game makes no outgoing connections to platform services. Verify the actual listeners and Windows firewall before relying on a private setup. Full installation backups can require substantial free disk space and can include private configuration. Keep them private.

## Terraria on Windows

We imported the Windows files from the [official dedicated server](https://terraria.org/) package 1462. The first launch stopped with a missing assembly. With [Microsoft XNA 4.0 Refresh](https://www.microsoft.com/en-us/download/details.aspx?id=27598) available in the private test installation, two fresh instances generated small worlds and shut down through the manager. Neither dependency is included in Node GSC.

The server opened one TCP listener and two UDP sockets on the requested port. At least one socket used a wildcard address despite the loopback argument. Review inbound access before launching. The manager now checks both transports for port conflicts.

A 22-file snapshot and a 13,619,917-byte ZIP were created after shutdown. Restoring the snapshot recovered a missing 2,991,308-byte world with its original SHA-256 digest and retained the intervening change in a safety snapshot. The trial stopped before relaunching the restored world. Client joins and network isolation remain unverified.

## Setup notes and references

### Windows imports

- **Terraria** uses the [dedicated server parameters](https://terraria.wiki.gg/wiki/Guide%3ASetting_up_a_Terraria_server) to select a world file, capacity, password, ban list and disabled automatic port forwarding. The [IP argument](https://terraria.wiki.gg/wiki/Command-line_parameters) requests loopback. **Do not assume local-only access.** The Windows trial observed wildcard sockets. Use a distinct game password because local process inspection can reveal the argument. The [server console reference](https://terraria.wiki.gg/wiki/Server) describes the save behavior of exit.
- **Factorio** uses [headless multiplayer](https://wiki.factorio.com/Multiplayer) from the Windows game distribution. The catalogue’s game ID 427520 does not grant access. The adapter selects an existing archive, supplies [explicit config, bind and settings arguments](https://wiki.factorio.com/Command_line_parameters), sets the [write directory](https://forums.factorio.com/viewtopic.php?t=49550) to the isolated copy and requests [clean server termination](https://wiki.factorio.com/Console). Use a clean portable tree without player login data. Generated launch settings in the separate data folder are rebuilt on each start.
- **Vintage Story** uses [startup overrides](https://wiki.vintagestory.at/Server_startup_parameters) for the data folder, listener and [world configuration](https://wiki.vintagestory.at/Server_Config). Verify runtime requirements and operating instructions in the [dedicated server guide](https://wiki.vintagestory.at/Guide%3ADedicated_Server).

### Steam installations

- **Rust** follows [Facepunch’s server guide](https://wiki.facepunch.com/rust/Creating-a-server) and [console reference](https://wiki.facepunch.com/rust/useful_commands). The adapter rejects a custom `server.cfg` because that file can override startup restrictions. The [companion server guide](https://wiki.facepunch.com/rust/Rust-Companion-Server) explains the unusual trailing minus in the argument that disables Rust+. The profile does not enable RCON.
- **Enshrouded** uses the vendor’s [JSON configuration](https://enshrouded.zendesk.com/hc/en-us/articles/16055441447709-Dedicated-Server-Configuration) and the [Windows console shutdown procedure](https://hub.tcno.co/games/enshrouded/steam_dedicated_server/). Verify role settings and the loaded world after the first start. Player characters remain on clients.
- **Eco** uses [server network fields](https://wiki.play.eco/en/Server_Configuration/Network.eco), [storage settings](https://wiki.play.eco/en/Server_Configuration/Storage.eco) and the documented [Ctrl+C shutdown](https://wiki.play.eco/en/Server_Management). The [installation guide](https://wiki.play.eco/en/Setting_Up_a_Server) covers separate game and web ports. Restrict the web service independently.

For Eco and Enshrouded, initial setup creates missing game settings. Later launches keep additional game settings intact and check that managed fields still match. Changing the port, name or slot count may require matching changes in the stopped instance’s configuration.

### 7 Days to Die

Use only on a trusted network and a machine with trusted local users. These profiles do not set a join password. Unlisted games can still accept direct connections. The local administration port is intentionally accessible to other users on this computer.

The profiles select a [specific Steam branch](https://steamdb.info/app/294420/depots/). The [Windows launch parameters](https://zap-hosting.com/en/help/articles/how-to-set-up-7-days-to-die-dedicated-server-on-your-vps) point to a generated XML file. [Server settings](https://7daystodie.wiki.gg/wiki/Server%3A_serverconfig.xml) select the game name, Navezgane, a private user data directory and unlisted visibility. Version-specific gameplay options retain the game defaults. Avoid editing the generated XML because each launch rebuilds it. Test a branch upgrade separately before using an existing save.

Reserve four positions for game traffic and the fifth for the [local Telnet console](https://7daystodie.wiki.gg/wiki/Server). A blank Telnet password restricts the game’s management listener to loopback. The adapter connects only to IPv4 loopback. It checks both ends of that exact established connection with [Windows Get-NetTCPConnection](https://learn.microsoft.com/en-us/powershell/module/nettcpip/get-nettcpconnection) and compares the owning PID with the attached game. Only a match permits the two fixed [save and shutdown commands](https://wiki.7d2d.net/guides/scheduling-automated-restarts.html). If local ownership cannot be confirmed, stop fails without sending commands or forcing termination.

## Remaining control gaps

The [Core Keeper Windows launcher](https://corekeeper.atma.gg/en/How_to_setup_a_dedicated_server) handles its own quit key and invokes a process-management utility. This does not establish a save-and-exit key for a direct game process. The [Arma 3 named pipe](https://community.bohemia.net/wiki/Arma_3%3A_Named_Pipe) excludes dedicated servers. [Arma Reforger administration](https://community.bohemia.net/wiki/Arma_Reforger%3AServer_Management) requires authorized access. These profiles still need a verified way to close the owned Windows game safely.
