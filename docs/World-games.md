# Prepared Windows world servers

These three adapters are experimental. Tests use synthetic executables and settings. A successful file check does not verify the publisher, networking, persistence, the presence of a usable window or clean shutdown.

Import a trusted, stopped Windows x64 installation into a private instance. Paths below are relative to its `game/` directory. Use a disposable world and keep automatic startup and restarts off while verifying the exact build. Check listening addresses and online discovery before letting anyone join. A loopback setting alone cannot exclude discovery or relays. The manager makes no firewall changes.

A stopped installation backup includes the entire private game folder. Protect it like a credential because it includes configuration, logs, join details and saves. Check that new saves actually appear inside this folder. A path outside it is excluded. Verify a normal exit, a backup, a restored world and a clean relaunch before relying on any of these profiles.

## Core Keeper

Use the [Windows depot](https://steamdb.info/depot/1963721/) for app `1963720`. Keep `CoreKeeperServer.exe`, `UnityPlayer.dll` and the stock `CoreKeeperServer_Data` tree together. Prepare a `keeper/` folder. For a fresh world leave it empty. For an existing world prepare the correct slot and associated data there.

- `-datapath` points to `keeper/`. The server uses slot 0, the World field as its world name and a conservative cap of eight players. Changing a label does not select a different slot.
- The direct endpoint requests `127.0.0.1`, UDP 27015 by default. Reserve the next UDP port too. Keep the native Game ID, game info file and `keeper/server.log` private. Game ID access can still work through Steam. Review the [launch settings](https://dedicatedgaming.co.uk/news/core-keeper-dedicated-server-setup/) and [direct-connection options](https://www.gameserverkings.com/knowledge-base/core-keeper/core-keeper-dedicated-server/).
- The shipped Windows launcher uses batch mode. Keep graphics enabled for world generation. After an autosave, use **Stop**. For its hidden window, Node GSC checks the image, creation time, parent, session and exact instance lock, then requests a normal PID-only close. It keeps a process handle open during the check. A timeout leaves the process supervised. The [Q shortcut](https://corekeeper.atma.gg/en/How_to_setup_a_dedicated_server) belongs to the stock PowerShell wrapper.

Build 27381648 loaded a previously saved 44,293-byte test world from slot zero. The protected direct endpoint used loopback. The query port and an additional dynamic UDP socket used all interfaces. One manager stop returned code zero and released the lock and all sockets. The game wrote a 44,543-byte save and its previous-world backup matched the original SHA-256. This was a direct server test without a client join.

## RuneScape Dragonwilds

Use the [Windows server files](https://steamdb.info/depot/4019831/) for app `4019830`. The adapter starts `RSDragonwilds/Binaries/Win64/RSDragonwildsServer-Win64-Shipping.exe` with `-log -NewConsole` and the chosen game port, default UDP 7777. The displayed capacity is fixed at six. The game can appear in public search.

Prepare `RSDragonwilds/Saved/Config/WindowsServer/DedicatedServer.ini` as UTF-8. Under `[/Script/Dominion.DedicatedServerSettings]` specify each key once, without spaces around the equals sign. Use your in-game `OwnerId`, matching `ServerName` and `DefaultWorldName`, and distinct `AdminPassword` and `WorldPassword` values. The adapter accepts 8–32 letters, digits, underscores, periods or hyphens for passwords, starting with a letter, digit or underscore.

[Jagex's guide](https://dragonwilds.runescape.com/news/how-to-dedicated-servers) explains the owner ID and save selection. The newest save in `RSDragonwilds/Saved/SaveGames/` takes priority over the default world name. See the [INI reference](https://guavahost.com/help/article/dragonwilds-dedicatedserver-ini) for key names. After players leave, confirm an up-to-date save and close the dedicated server's own visible console normally. Wait for the manager to confirm exit. The adapter never sends Ctrl+C.

## Echoes of Elysium

The [Windows launch entry](https://steamdb.info/app/2915100/config/) for app `2915100` starts `ElysiumServer.exe` directly. Keep `steam_api64.dll`, the full `GameData/` tree and a prepared root `config.json` together. Create `world/` and `logs/` in advance.

Match `name`, numeric `port` and numeric `maxConnections` to the manager. Set `address` to `127.0.0.1`, use a password following the rules above, and choose `saveFreqMins` of 1, 2, 5, 10, 15 or 30. Set `gameDataDir`, `worldDataDir` and `logsDir` to `GameData`, `world` and `logs` respectively. The native config controls world selection. The World field is a manager label. The profile allows up to six players and reserves adjacent UDP ports, default 27015 and 27016.

The [configuration reference](https://zap-hosting.com/en/help/articles/echoes-of-elysium-server-configuration) and [Windows hosting guide](https://zap-hosting.com/en/help/articles/echoes-of-elysium-vps-installation) describe a hosted setup. Confirm your standalone build reads that layout and provides an operator exit control before using it. Let the game save, use the server's native shutdown control and wait for confirmed exit. No automatic stop command has been verified.

## Verification

Run `node --test tests/world-games.test.js` from the application source folder. These offline checks cover catalogue identity, native executable headers, folder and link safety, lock handling, private configuration and launch arguments. All three still require hands-on Windows validation with disposable data.
