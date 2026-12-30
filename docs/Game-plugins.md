# Game plugins

Open **Game profiles → Game plugins** and search by title, plugin code or Steam ID. Use **Verify files** to check a trusted server folder without launching it. A file check does not establish that a world loads or a player can join.

| Plugin type | Count | How to use it |
|---|---:|---|
| Managed Windows profiles | 94 | Configure the matching built-in server. Read its Windows trial result and choose the correct edition. |
| Attended Windows profiles | 96 | Install via SteamCMD for 76 games or import a prepared server for 20. Stay at the console and save and exit in the game itself. |
| Linux server | 1 | Check the staged Pavlov files from the desktop. Start on a Linux x64 host with the source runner below. |

The 191 entries overlap the [99 bundled profiles](Compatibility.md). Some describe the same game or another edition. No published plugin can grant itself a tested badge. SCUM, Source SDK Base 2013 and Unreal Tournament 2004 remain in Bundled with their own implementations.

See the [complete plugin list and Steam checks](Plugin-verification.md) for each game, installation method and build number.

## Finding tested plugins

Open the **Plugin details** filter and choose **Plugin tested locally**. Each result identifies the mode, console or network observations and shutdown evidence for that plugin. The results are tied to the source manifest digest and Steam app ID. An untested conversion can show the linked game's earlier trial separately.

File verification now checks the executable type and the installed engine or game files for Valheim, Unturned and both Project Zomboid plugins. A Java executable without the game JAR or Build 42 scripts fails the check. An incomplete server may still appear in the catalogue so its operator can review the requirements.

## Before starting

- Use an isolated machine or network and a new world for first launch. An IP option cannot guarantee private hosting. Configure access, passwords, ports, listings and your firewall for the particular game. Review the server's logs and listeners.
- The new attended profiles are experimental. They disable schedules, startup and automated shutdown. The manager cannot infer all the places these games save data. Back up the game and any external state separately. Close the server normally before exiting the manager.
- The installer pins the selected application ID and checks server files. Steam branch visibility does not imply download permission. Some games require a licensed account, an additional runtime or a publisher service.
- For folder imports, supply trusted server files for the correct edition. Use a local Java runtime at `jre/bin/java.exe` for the additional Java plugins. Fabric expects `fabric-server-launch.jar`. Fabric and Spigot require the operator to accept the game's EULA independently. CryoFall expects a prepared local .NET runtime with `dotnet.exe` next to `Binaries/Server/CryoFall_Server.dll`.
- Command previews show individual template arguments. The managed adapter applies supported map, credential, binding, storage and shutdown rules at launch. Imported credentials, scripts, registry actions and free-form command text are excluded.

## Pavlov on Linux

Use a dedicated non-root Linux x64 game account and trusted server files for Steam app 622970. Prepare the server configuration and Steam runtime using the game's server instructions. Check permissions on the launcher and the Linux binary. For a default base port of 7777, plan for UDP 7777 and 8177. Run from the source package and substitute your absolute installation directory.

```sh
node engine/pavlov.js --check /srv/pavlov 7777
node engine/pavlov.js --start /srv/pavlov 7777
```

See the [Pavlov dedicated server instructions](https://pavlovwiki.com/index.php?title=Setting_up_a_dedicated_server) for setup. The foreground runner uses the installed launcher. The Windows desktop only verifies the files. A Linux game session and client joins remain unverified.

## Converted launch fixes

- Eleven attended Half-Life and Source plugins use fixed local network settings and validate the game DLL. Each requests loopback, LAN mode and no master registration. Verify actual listeners before use. Other game settings can override these requests.
- [IOSoccer](https://steamdb.info/depot/673992/) and [Pirates, Vikings and Knights II](https://steamdb.info/depot/331031/) use the direct Windows x64 launcher and their own x64 game libraries. Install matching content with `8v8_vienna` and `bt_island` respectively.
- The original [Insurgency mod](https://steamdb.info/depot/17702/) needs `ins_sinjar.bsp`, its matching `.imc2` and `.sps` files. The standalone Insurgency profile uses `market`.
- [Dystopia](https://steamdb.info/app/17585/config/) uses the [Win32 server depot](https://steamdb.info/depot/806640/) in `bin/win32`. Install its content depot alongside the server files.
- Half-Life Deathmatch needs its own `valve` game installation with Crossfire. HLDS is Steam app 90. The game ID is 70. The manager checks the existing ID and creates a missing `steam_appid.txt` in the private instance only at startup. It refuses conflicting IDs.

- The two Project Zomboid B42 entries share the managed launcher. Valheim keeps its separate Steam and crossplay settings. The credential is added at launch and excluded from previews.
- Terraria uses `-nogns` for direct TCP, a save directory and an explicit world path. The restored Windows world passed a [local relaunch](Dedicated-games.md#terraria-on-windows). An existing world is never passed the new-world generator. A missing primary file beside recovery files stops startup for review.
- Insurgency keeps the map and game mode separate. It [reserves TCP without listening](Source-games.md) at the game port and requests UDP on loopback. Rising World reserves the preceding port and disables its HTTP server, RCON and plugin exposure. [Rising World](Frontier-games.md#rising-world-trial) opened two wildcard UDP sockets despite its loopback setting. Use an isolated network.
- The [Outworlder dedicated package](https://steamdb.info/app/1738800/config/) uses Steam app 1738800 and Outworlder.exe. The original entry referenced its parent game and contained a placeholder file path. Public depot availability remains unconfirmed.

## Conversion and test coverage

The catalogue snapshot comes from ✪Ohmcodes™✪ and the plugin authors. Its revision is `4271ba7486391f4c5eea80f61a2f67f51eeb0b8f`. The [converted data](../engine/game-ports.json) includes the original MIT notice, authors, versions and individual manifest digests. Each downloaded archive was checked against the published digest before conversion. Icons and external installation scripts are excluded.

Packaged application tests visited all 191 plugin entries. They opened 94 linked and 96 attended configuration forms, checked the Linux runner preview and confirmed that cancelling left the fleet unchanged. These checks did not start any of the games.

Of the original records, 114 were marked for review. Tests render all 191 entries, validate identity and reserved ports, and exercise the additional Windows launch plans with inert file fixtures. Installation tests simulate the Steam download step and use isolated temporary folders. Only [recorded game trials](Compatibility.md) count as live starts.
