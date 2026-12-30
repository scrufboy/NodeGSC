# Node GSC Windows survival servers

## Operator requirements

These are experimental launch profiles for trusted, manually prepared Windows x64 installations. Import the **complete stopped folder** with its compatible runtime, game content, operator configuration and any existing world. The manager selects installation storage, so `game/` is the working directory and the unit for offline backup and restore. Do not share these archives. They include the private configuration.

Match the selected name, port and slot count to each prepared configuration. Keep a private game password of 8–64 letters, digits, dots, underscores or hyphens in the native settings. The adapter checks the existing value without returning it or passing it on the command line. These are network servers. Password protection does not restrict listening addresses. No firewall change, registration, download, license acceptance, shell command or credential generation is part of these adapters.

## What each profile does

### Empyrion – Galactic Survival · EGS

Use `DedicatedServer/EmpyrionDedicated.exe`, `DedicatedServer/EmpyrionDedicated_Data/`, `PlayfieldServer/EmpyrionPlayfieldServer.exe`, `dedicated.yaml` and `Saves/`. [FireDaemon’s Windows guide](https://kb.firedaemon.com/support/solutions/articles/4000216207) documents the direct headless launch and Ctrl+C. The [dedicated server guide](https://steamcommunity.com/sharedfiles/filedetails/?id=3321555415) identifies the separate playfield executable. Reserve five consecutive ports starting at 30000 by default. The [save layout](https://dedicatedgaming.co.uk/news/empyrion-dedicated-server-setup/) includes `Saves/Games/` followed by the configured game name.

Use simple two-space-indented scalar settings in the [two standard YAML sections](https://empyriononline.com/threads/alpha-11-dedicated-server-setup-help-please.91476/). Under `ServerConfig`, match `Srv_Name`, `Srv_Port` and `Srv_MaxPlayers`. Set `Srv_Password`, `Srv_Public: false`, `Tel_Enabled: false` and `SaveDirectory: Saves`. Under `GameConfig`, set `GameName` to the chosen world. No YAML aliases, merges, multiline values or custom save paths. The adapter starts the dedicated process without an automatic restart tool. **Confirm every playfield writer has exited before backup or restore.** Parent exit alone cannot prove that.

### Stormworks · SW

Supply a licensed installation containing `server64.exe` and `rom/data/`. The adapter passes [`+server_dir`](https://steamcommunity.com/sharedfiles/filedetails/?id=1995371855) with the absolute path of the imported `server_data/` folder. This avoids the default roaming profile. Prepare `server_data/server_config.xml` with a `server_data` root and double-quoted `name`, `port`, `max_players`, `password` and `save_name` attributes. Include the full existing `server_data/saves/` world directory with its `scene.xml`. Match the selected world to that directory. Use only local game content. The default port range is 25564–25566.

[Save explicitly in game with the named world](https://knowledge.wslatl.com/article/stormworks/admins-and-saves) before requesting [Ctrl+C](https://new.hebergtonserv.com/en/tutoriels/install-stormworks-server-steamcmd/). The supervisor cannot send an in-game save request. Do not assume the final changes are written on exit or rely on unattended restart for this profile.

### Voyagers of Nera · VoyagersOfNera

The [Windows shipping image](https://steamdb.info/patchnotes/20642072/) runs directly with `-log` and the selected port, default 7777. Use the [host INI](https://nodecraft.com/support/games/voyagers-of-nera/using-a-password-with-your-voyagers-of-nera-server) at `BoatGame/Saved/PersistedData/CustomConfig/CustomHostServerUserSettings.ini`. Its `[/Script/BoatGame.BGCustomHostServerSettings]` section must contain `HostServerDisplayName`, `HostServerPassword`, `MaxPlayers` (up to ten) and a positive `AutosaveTimerSeconds`. The native [PersistedData directory](https://nodecraft.com/support/games/voyagers-of-nera/how-to-upload-a-world-in-voyagers-of-nera) owns the island identity. The manager does not rename it.

[Pelican’s hosting profile](https://pelican.dev/eggs/voyagers-of-nera?category=games) runs the Windows binary under Wine and requests an interrupt. The Windows adapter requests Ctrl+C on its private console. Native Windows handling and final-save behavior remain unverified. Wait for a confirmed autosave and use only an attended test instance.

### Plains of Pain · PlanesOfPain

The catalog code retains its original spelling. Import [PlainsOfPain.exe and Unity support files](https://steamdb.info/depot/2227362/), `configs/server.json` and `worlds/`. Match `serverName`, `maxPlayers`, `port`, `queryPort` and `password`. Use consecutive game and query ports starting at 7777 by default. Supply numeric `worldId`, `seed`, `mapId`, `difficulty` (0–4) and `worldSize` (11, 21, 31, 41 or 51). Do not supply path overrides. The [server parameters](https://pingperfect.com/knowledgebase/1255/Plains-of-Pain--Server-Configuration.html) select `worlds/` as the user directory and the chosen world as the namespace.

The [hosted JSON launch profile](https://eggs.pterodactyl.io/egg/games-plains-of-pain) documents an interrupt for Linux. That evidence does not establish Windows shutdown. The [Windows launch target](https://steamdb.info/app/2227360/config/) receives a private Ctrl+C request. Test only after a confirmed save with an operator in attendance. Verify the selected directory and a successful reload before using an existing world.

## Additional validation

The current Windows profiles include attended servers and operator-supplied installations. These findings describe outstanding live checks. See the [current compatibility table](Compatibility.md) for setup guides and live status.

| Game | Why it remains outside this provider |
| --- | --- |
| [Core Keeper](https://corekeeper.atma.gg/en/How_to_setup_a_dedicated_server) | The documented Q key belongs to the PowerShell wrapper. The example wrapper uses process termination. A direct graceful server command remains unverified. |
| [ASKA](https://www.ghostcap.com/guides/games/aska/upload-save) | The Windows save location can be outside the installation. Need a supported per-instance save override and a direct stop. |
| [Echoes of Elysium](https://zap-hosting.com/en/help/articles/echoes-of-elysium-server-configuration) | Configurable world paths are promising. A direct Windows stop and final save remain unverified. |
| [Dragonhold](https://steamdb.info/app/3555820/config/) | The published launch configuration uses EOS authentication parameters. No fabricated authentication, private persistence or shutdown behavior is assumed. |
| [RuneScape Dragonwilds](https://runescapedragonwilds.help.jagex.com/hc/en-gb/articles/45365343055249-Dedicated-Servers-How-to-Guide) | The Windows instructions use a new console. [Foreground interrupt advice](https://berrybyte.net/wiki/games/dragonwilds/update-server) conflicts with [Windows operator reports](https://www.reddit.com/r/RSDragonwilds/comments/1wgw3xa/how_to_host_a_runescape_dragonwilds_10_dedicated/). Verify direct ownership and stop first. |
| [The Riftbreaker](https://www.exorstudios.com/blog/rb-dedicated-setup) | The publisher documents CLI mode and a configuration file. Local save isolation and the graceful local exit command still need confirmation. |

## Verification

Run `node --test tests/survival-games.test.js` in the Electron project. Tests create synthetic files under the test directory and remove them afterward. They verify file prerequisites, arguments, bounded ports, operator settings, redirected paths and lock exclusion. No game was installed or run. A live pilot needs to prove process and child ownership, listener scope, autosave and shutdown behavior, normal exit, no surviving writers, backup, restore and successful world reload. Never force a stop to satisfy that test.
